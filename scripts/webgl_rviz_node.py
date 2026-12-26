#!/usr/bin/python3
"""ROS 1 bridge for the RViz Classic WebGL frontend."""
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from pathlib import Path
import json
import os
import secrets
import socket
import struct
import threading
import time

import rosgraph
import rospy
import tf2_ros
import yaml
from webgl_rviz_classic import Tools, resources, load_config, save_config, native_default
from webgl_rviz_messages import KINDS, decode, update_markers, vec
from webgl_rviz_browser import DEFAULT_BIND_ADDRESS, bind_ipv4, show_viewer

ROOT = Path(__file__).resolve().parents[1]/'web'
if not (ROOT/'index.html').is_file():
    import rospkg
    ROOT = Path(rospkg.RosPack().get_path('webgl_rviz'))/'web'
ASSETS = {name:(ROOT/name).read_bytes() for name in (
    'index.html','style.css','viewer.js','camera.js','app.js','runtime.js','tree.js','three.min.js',
    'gaussian.js','gaussian-worker.js')}
ASSETS_LOCAL = resources()
INITIAL = native_default()
BOOT = secrets.token_hex(8)
SERIAL = count(1)
CLOCK = time.monotonic
TF_TOPICS = ('/tf','/tf_static')
MAX_TOPICS = 64


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',',':'), allow_nan=False).encode()


class Stream:
    """Shared once per active topic. Each tab maintains its own read cursor."""
    def __init__(self, name, typ):
        self.typ = typ
        self.kind = KINDS.get(typ,'info')
        self.history = deque(maxlen={'cloud':5,'pose':48,'point':8}.get(self.kind,1))
        self.received = self.bytes = self.rate = self.last = self.sampled = 0
        self.reset_at = CLOCK()
        self.ticks = 0
        self.error = ''
        self.frame = ''
        self.markers = {}
        self.lock = threading.Lock()
        self.sub = rospy.Subscriber(name, rospy.AnyMsg, self.on_msg, queue_size=1,
                                    buff_size=2**24, tcp_nodelay=True)

    def on_msg(self, msg):
        now = CLOCK()
        raw = msg._buff
        with self.lock:
            self.received += 1
            self.ticks += 1
            self.last = now
            self.bytes = len(raw)
            dt = now-self.reset_at
            if dt>=0.7:
                self.rate = round(self.ticks/dt,1)
                self.reset_at,self.ticks = now,0
            gap = {'cloud':.025,'path':.08,'pose':.008,'info':.25,'poses':.05,'image':.033}.get(self.kind,0)
            if now-self.sampled < gap:
                return
            self.sampled = now
            try:
                if msg._connection_header.get('type') != self.typ:
                    raise ValueError('Topic type changed')
                frame,stamp,info,payload = decode(self.typ,raw)
                self.frame = frame.strip('/')
                if self.kind=='marker':
                    update_markers(self.markers,info,now)
                    info = dict(markers=list(self.markers.values()))
                    self.frame = next((e[0] for e in info['markers']), '')
                if self.kind=='marker':
                    encode([item[2] for item in info['markers']])
                elif self.kind not in ('cloud','path','poses'):
                    encode(info)  # Reject NaNs before they could break another layer.
                if self.history and stamp and stamp < self.history[-1][2]:
                    self.history.clear()
                self.history.append((next(SERIAL),self.frame,stamp,info,payload))
                self.error = ''
            except Exception as exc:
                self.error = str(exc)[:150] or '消息解析失败'

    def read(self, after, fixed, now, until=None):
        with self.lock:
            status = dict(frame=self.frame, hz=self.rate if now-self.last<2 else 0,
                          age=round(max(now-self.last,0),2) if self.last else None,
                          received=self.received,bytes=self.bytes,error=self.error)
            entries = [e for e in self.history if e[0]>after and (until is None or e[2].to_sec()<=until)]
        samples = []
        for serial,source,stamp,info,payload in entries:
            meta = dict(seq=serial,stamp=stamp.to_sec(),length=len(payload))
            if self.kind=='marker':
                visible = []
                for frame,ts,item,until in info['markers']:
                    if until and until<=now:
                        continue
                    tf = transform(fixed,frame,ts)
                    if tf is False:
                        status['error'] = frame_error(frame,fixed)
                        continue
                    visible.append(dict(item,tf=tf,ttl=max(0,until-now) if until else 0))
                meta['markers'] = visible
                if status['error'] and not visible and info['markers']:
                    continue
            else:
                tf = None if self.kind in ('info','image') else transform(fixed,source,stamp)
                if tf is False:
                    if not samples:
                        status['error'] = frame_error(source,fixed)
                    continue
                meta.update(info,tf=tf)
                if not self.error:
                    status['error'] = ''
            samples.append((meta,payload))
        return status,samples


def frame_error(source, fixed):
    return 'No transform from [%s] to [%s]' % (source,fixed) if source else 'Empty frame_id'


def transform(target,source,stamp):
    if not source:
        return False
    if source == target:
        return None
    try:
        # Zero timeout, never wait for simulated time while a bag is paused.
        t = buffer.lookup_transform_core(target, source, stamp).transform
        return vec(t.translation)+vec(t.rotation)+[t.rotation.w]
    except (tf2_ros.TransformException, ValueError):
        return False


class Topics:
    def __init__(self):
        self.lock = threading.RLock()
        self.active = {}
        self.clients = {}
        self.available = {}
        self.master_ok = False

    def reconcile(self):
        needed = set()
        for _,names in self.clients.values():
            needed.update(names)
        for name,stream in list(self.active.items()):
            if name not in needed or self.available.get(name,stream.typ)!=stream.typ:
                self.active.pop(name)
                stream.sub.unregister()
        for name in needed:
            typ = self.available.get(name)
            if typ and name not in self.active and name not in TF_TOPICS:
                try:
                    self.active[name] = Stream(name,typ)
                except Exception as exc:
                    rospy.logwarn_throttle(5, 'Web RViz: %s' % exc)

    def discover(self):
        while not rospy.is_shutdown():
            try:
                found = dict(rospy.get_published_topics('/'))
                self.master_ok = True
            except Exception:
                self.master_ok = False
                found = self.available
            with self.lock:
                self.available = found
                self.clients = {k:v for k,v in self.clients.items() if CLOCK()-v[0]<20}
                self.reconcile()
            time.sleep(2)

    def catalog(self):
        with self.lock:
            tf_frames = sorted(buffer._getFrameStrings())
            names = set(tf_frames)
            names.update(s.frame for s in self.active.values() if s.frame)
            topics = [dict(name=k,type=t,kind='tf' if k in TF_TOPICS else KINDS.get(t,'info'))
                      for k,t in sorted(self.available.items())]
            return dict(topics=topics,frames=sorted(names),tf=tf_frames,master=self.master_ok,
                        boot=BOOT,classic=True,bind=bind_address)

    def subscribe(self, client, names):
        with self.lock:
            prev = self.clients.get(client)
            if names:
                self.clients[client] = CLOCK(),names
            else:
                self.clients.pop(client,None)
            if names != (prev[1] if prev else set()):
                self.reconcile()
            return {name:self.active.get(name) for name in names}


def frame_packet(req):
    client = req['client']
    fixed = req.get('fixed','map')
    target_frame = req.get('target_frame','')
    cursors = req['topics']
    if not (isinstance(client,str) and 0<len(client)<80 and isinstance(fixed,str)
            and 0<len(fixed)<=200 and isinstance(target_frame,str) and len(target_frame)<=200
            and isinstance(cursors,dict) and len(cursors)<=MAX_TOPICS
            and all(isinstance(n,int) and n>=0 for n in cursors.values())):
        raise ValueError('invalid subscription')
    streams = registry.subscribe(client,set(cursors))
    meta = dict(boot=BOOT,master=registry.master_ok,topics={},ros=rospy.Time.now().to_sec(),wall=time.time())
    body = []
    now = CLOCK()
    if not req.get('paused'):
        until = None
        mode = req.get('sync')
        ref = streams.get(req.get('source',''))
        if mode in (1,2) and ref:
            with ref.lock:
                if ref.history and ref.history[-1][2]:
                    meta['ros'] = ref.history[-1][2].to_sec()
                    until = meta['ros'] + (0.05 if mode==2 else 0)
        for name,s in streams.items():
            if not s:
                meta['topics'][name] = dict(waiting=True)
                continue
            status,samples = s.read(cursors[name] if req.get('boot')==BOOT else 0,fixed,now,until)
            meta['topics'][name] = dict(status,kind=s.kind,type=s.typ,samples=[a for a,_ in samples])
            for _,binary in samples:
                body.append(binary)
        if req.get('tf'):
            axes = {}
            frames = buffer._getFrameStrings()[:100]
            target_frame = target_frame.lstrip('/')
            if target_frame and target_frame not in frames:
                frames.append(target_frame)
            for frame in frames:
                trans = transform(fixed,frame,rospy.Time.from_sec(meta['ros']) if until is not None else rospy.Time())
                if trans is False and mode==2:
                    trans = transform(fixed,frame,rospy.Time())
                if trans is not False:
                    axes[frame] = trans
            meta['axes'] = axes
    # Length-prefixed JSON padded to 4 bytes, followed by aligned raw blocks.
    # A single HTTP transaction covers all topics, even when many are enabled.
    header = encode(meta)
    header += b' '*(-len(header)%4)
    parts = [struct.pack('<I',len(header)),header]
    for b in body:
        parts.extend((b,b'\x00'*(-len(b)%4)))
    return b''.join(parts)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 10

    def log_message(self,*args):
        pass

    def allowed_origin(self):
        host = self.headers.get('Host','')
        # For a wildcard listener, use the actual destination of this TCP connection.
        address,port = self.connection.getsockname()[:2]
        names = (address,'localhost') if address=='127.0.0.1' else (address,)
        authorities = {f'{name}:{port}' for name in names}
        if port==80:
            authorities.update(names)
        if host not in authorities:
            self.send_error(403)
            return False
        if self.headers.get('Origin','http://'+host) != 'http://'+host:
            self.send_error(403)
            return False
        return True

    def send_body(self,data,mime):
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.end_headers()
        try:
            self.wfile.write(data)
        except OSError:
            pass

    def do_GET(self):
        if not self.allowed_origin():
            return
        path = self.path.split('?',1)[0]
        if path == '/api/topics':
            return self.send_body(encode(registry.catalog()),'application/json')
        if path == '/api/config':
            return self.send_body(encode(INITIAL),'application/json')
        if path.startswith('/resources/') and path[11:] in ASSETS_LOCAL:
            mime,data = ASSETS_LOCAL[path[11:]]
            return self.send_body(data,mime)
        name = 'index.html' if path=='/' else path[1:]
        if name in ASSETS:
            mime = {'html':'text/html','js':'application/javascript','css':'text/css'}[name.split('.')[-1]]
            return self.send_body(ASSETS[name],mime+'; charset=utf-8')
        self.send_error(404)

    def do_POST(self):
        if not self.allowed_origin():
            return
        try:
            if self.path=='/api/tool' and (
                not self.headers.get('Origin') or self.headers.get('X-RViz-Session')!=BOOT or
                (not allow_remote_tools and self.client_address[0] not in ('127.0.0.1',self.connection.getsockname()[0]))
            ):
                return self.send_error(403)
            n = int(self.headers.get('Content-Length','0'))
            if self.headers.get_content_type()!='application/json' or not 0<n<=4194304:
                return self.send_error(400)
            args = json.loads(self.rfile.read(n))
            if self.path=='/api/open':
                return self.send_body(encode(load_config(args['yaml'])),'application/json')
            if self.path=='/api/save':
                return self.send_body(save_config(args).encode(),'text/plain; charset=utf-8')
            if self.path=='/api/tool':
                return self.send_body(encode(tool_server.publish(args)),'application/json')
            if self.path!='/api/frame':
                return self.send_error(404)
            packet = frame_packet(args)
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError,yaml.YAMLError,RecursionError,rospy.ROSException):
            return self.send_error(400)
        self.send_body(packet,'application/octet-stream')


def init_ros():
    # Direct launchers can pass private params that init_node writes to the Master.
    uri = rosgraph.get_master_uri()
    warning = f'[WARN] Cannot contact ROS Master at {uri}. Start roscore or check ROS_MASTER_URI.'
    # Bound the XML-RPC probe before rospy starts any networking threads.
    previous_timeout = socket.getdefaulttimeout()
    try:
        socket.setdefaulttimeout(3.0)
        if not rosgraph.is_master_online(uri):
            raise SystemExit(warning)
    finally:
        socket.setdefaulttimeout(previous_timeout)
    try:
        rospy.init_node('webgl_rviz',anonymous=True)
    except (ConnectionError,socket.timeout,socket.gaierror):
        # The Master may have stopped between the probe and setParam.
        raise SystemExit(warning) from None


if __name__ == '__main__':
    init_ros()
    port = int(rospy.get_param('~port',8766))
    bind_address = bind_ipv4(rospy.get_param('~bind',DEFAULT_BIND_ADDRESS))
    allow_remote_tools = rospy.get_param('~allow_remote_tools',False)
    config = rospy.get_param('~config','') or os.environ.get('WEBGL_RVIZ_CONFIG','')
    if config:
        path = Path(config).expanduser()
        INITIAL = dict(name=path.name,config=load_config(path.read_text()))
    tool_server = Tools()
    server = ThreadingHTTPServer((bind_address,port),Handler)
    buffer = tf2_ros.Buffer(debug=False)
    listener = tf2_ros.TransformListener(buffer,queue_size=100)
    registry = Topics()
    threading.Thread(target=registry.discover,daemon=True).start()
    threading.Thread(target=server.serve_forever,daemon=True).start()
    show_viewer(port,rospy.get_param('~open_browser',True),bind_address)
    rospy.spin()
    server.shutdown()
    server.server_close()
