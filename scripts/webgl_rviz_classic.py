"""RViz configuration exchange, local Qt resources and ROS tools."""
from pathlib import Path
import math
import re
import threading
import time

import rospkg
import rospy
import yaml
from geometry_msgs.msg import PointStamped, PoseStamped, PoseWithCovarianceStamped


def native_default():
    try:
        path = Path(rospkg.RosPack().get_path('rviz'))/'default.rviz'
        return dict(name=path.name,config=load_config(path.read_text()),native_default=True)
    except (rospkg.ResourceNotFound,OSError,ValueError,yaml.YAMLError):
        return {}


def resources():
    # Read only this installation's bundled RViz icons, never an HTTP-supplied path.
    result = {}
    try:
        icons = Path(rospkg.RosPack().get_path('rviz'))/'icons'
        for folder in [icons,icons/'classes']:
            for file in folder.iterdir():
                if file.suffix in ('.svg','.png'):
                    mime = 'image/png' if file.suffix=='.png' else 'image/svg+xml'
                    result[file.stem.replace(' ','')] = (mime,file.read_bytes())
    except (rospkg.ResourceNotFound,OSError):
        pass
    for suffix in ('','-Bold'):
        path = Path('/usr/share/fonts/truetype/dejavu/DejaVuSans'+suffix+'.ttf')
        if path.exists():
            result['font'+suffix] = ('font/ttf',path.read_bytes())
    return result


def validate(config):
    if not isinstance(config,dict) or not isinstance(config.get('Visualization Manager'),dict):
        raise ValueError('Missing Visualization Manager')
    nodes = [config]
    seen = set()
    while nodes:
        item = nodes.pop()
        if isinstance(item,(list,dict)):
            if id(item) in seen or len(seen)>10000:
                raise ValueError('Invalid or too large RViz config')
            seen.add(id(item))
            if isinstance(item,dict):
                if any(not isinstance(k,str) or k in ('__proto__','constructor','prototype') for k in item):
                    raise ValueError('Invalid property name')
                nodes.extend(item.values())
            else:
                nodes.extend(item)
        elif not isinstance(item,(str,int,float,type(None))) or (isinstance(item,float) and not math.isfinite(item)):
            raise ValueError('Invalid value')
    return config


def load_config(text):
    if len(text)>2097152:
        raise ValueError('Config larger than 2 MiB')
    return validate(yaml.safe_load(text))


def save_config(config):
    return yaml.safe_dump(validate(config),allow_unicode=True,sort_keys=False,width=100000)


class Tools:
    """Publish only RViz's user-initiated point, pose and navigation tools."""
    classes = {'PublishPoint':PointStamped,'SetGoal':PoseStamped,'SetInitialPose':PoseWithCovarianceStamped,
               'SetInitialPose3D':PoseWithCovarianceStamped}

    def __init__(self):
        self.lock = threading.Lock()
        self.publishers = {}

    def publish(self,args):
        tool = args['tool']
        topic = args['topic']
        frame = args['frame']
        if not re.fullmatch(r'/?[a-zA-Z][a-zA-Z0-9_/]{0,198}',topic) or not frame or len(frame)>200:
            raise ValueError('Invalid topic or frame')
        is_3d = tool=='SetInitialPose3D'
        if is_3d:
            x,y,z,roll,pitch,yaw = map(float,args['pose'])
        else:
            x,y,z,yaw = map(float,args['pose'])
            roll = pitch = 0
        if not all(math.isfinite(n) for n in (x,y,z,roll,pitch,yaw)):
            raise ValueError('Invalid pose')
        cls = self.classes[tool]
        msg = cls()
        msg.header.stamp = rospy.Time.now()
        msg.header.frame_id = frame
        if tool=='PublishPoint':
            msg.point.x,msg.point.y,msg.point.z = x,y,z
        else:
            pose = msg.pose
            if tool in ('SetInitialPose','SetInitialPose3D'):
                stddev = tuple(map(float,args['stddev']))
                indices = (0,7,14,21,28,35) if is_3d else (0,7,35)
                if len(stddev)!=len(indices) or not all(0<=n<1e6 for n in stddev):
                    raise ValueError('Invalid covariance')
                for index,value in zip(indices,stddev):
                    pose.covariance[index] = value*value
                pose = pose.pose
            pose.position.x,pose.position.y = x,y
            if is_3d:
                pose.position.z = z
            sr,sp,sy = (math.sin(a/2) for a in (roll,pitch,yaw))
            cr,cp,cy = (math.cos(a/2) for a in (roll,pitch,yaw))
            pose.orientation.x = sr*cp*cy - cr*sp*sy
            pose.orientation.y = cr*sp*cy + sr*cp*sy
            pose.orientation.z = cr*cp*sy - sr*sp*cy
            pose.orientation.w = cr*cp*cy + sr*sp*sy
        with self.lock:
            old = self.publishers.get(tool)
            if not old or old[0]!=topic:
                if old:
                    old[1].unregister()
                pub = rospy.Publisher(topic,cls,queue_size=1)
                self.publishers[tool] = topic,pub
            else:
                pub = old[1]
            # Give a first TCPROS subscriber time to negotiate before sending.
            until = time.monotonic()+.45
            while not pub.get_num_connections() and time.monotonic()<until:
                time.sleep(.015)
            pub.publish(msg)
            return {'topic':pub.resolved_name,'connected':pub.get_num_connections()}
