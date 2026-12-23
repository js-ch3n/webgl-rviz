"""ROS 1 read-only display codecs. Binary output is little-endian float32."""
import math
import struct
import itertools
import numpy as np
import roslib.message
import rospy

KINDS = {
    'sensor_msgs/PointCloud2': 'cloud',
    'livox_ros_driver/CustomMsg': 'cloud',
    'livox_ros_driver2/CustomMsg': 'cloud',
    'sensor_msgs/LaserScan': 'cloud',
    'nav_msgs/Odometry': 'pose',
    'geometry_msgs/PoseStamped': 'pose',
    'geometry_msgs/PoseWithCovarianceStamped': 'pose',
    'geometry_msgs/PointStamped': 'point',
    'geometry_msgs/PoseArray': 'poses',
    'nav_msgs/Path': 'path',
    'nav_msgs/OccupancyGrid': 'grid',
    'visualization_msgs/Marker': 'marker',
    'visualization_msgs/MarkerArray': 'marker',
}
MAX_POINTS = 24000
TYPES = {1:'i1', 2:'u1', 3:'i2', 4:'u2', 5:'i4', 6:'u4', 7:'f4', 8:'f8'}


def vec(v):
    return [v.x, v.y, v.z]


def pose(p):
    q = p.orientation
    return vec(p.position) + vec(q) + [q.w]


def preview(v, depth=0):
    """Bound the size of an inspector sample for non-spatial topics."""
    if isinstance(v, (bytes, bytearray)):
        return '%d bytes' % len(v)
    if isinstance(v, float) and not math.isfinite(v):
        return str(v)
    if isinstance(v, (int, float, bool)):
        return v
    if depth > 4:
        return '…'
    if isinstance(v, (list, tuple)):
        return [preview(x, depth+1) for x in v[:6]] + (['…'] if len(v) > 6 else [])
    if hasattr(v, '__slots__'):
        return {k:preview(getattr(v,k), depth+1) for k in v.__slots__[:32]}
    return str(v)[:320]


def subsample(n):
    return max(1, (n + MAX_POINTS - 1) // MAX_POINTS)


def pack_cloud(x, y, z, intensity, source_size):
    a = np.empty((len(x), 4), dtype='<f4')
    a[:, 0], a[:, 1], a[:, 2] = x, y, z
    a[:, 3] = 0 if intensity is None else intensity
    a = a[np.isfinite(a[:, :3]).all(axis=1)]
    a[~np.isfinite(a[:, 3]), 3] = 0
    return dict(intensity=intensity is not None, count=source_size), a.tobytes()


def cloud2(m):
    fields = {f.name:f for f in m.fields if f.datatype in TYPES and f.count > 0}
    keys = ['x','y','z']
    if not all(k in fields for k in keys):
        raise ValueError('PointCloud2 缺少 x / y / z 字段')
    extra = next((k for k in ('intensity','reflectivity','reflectance','i') if k in fields), None)
    if extra:
        keys.append(extra)
    endian = '>' if m.is_bigendian else '<'
    dt = np.dtype(dict(names=keys, itemsize=m.point_step,
                       offsets=[fields[k].offset for k in keys],
                       formats=[endian+TYPES[fields[k].datatype] for k in keys]))
    data = np.ndarray((m.height,m.width), dt, m.data, strides=(m.row_step,m.point_step))
    a = data.reshape(-1)[::subsample(data.size)]
    return pack_cloud(a['x'], a['y'], a['z'], a[extra] if extra else None, data.size)


def livox(raw):
    # CustomMsg Header, uint64 timebase, uint32 count, 4 bytes lidar_id/reserved,
    # then serialized CustomPoint[] with 19 bytes per point. Avoid 20k Python objects/scan.
    _, sec, ns, size = struct.unpack_from('<4I', raw)
    frame = raw[16:16+size].decode('utf-8')
    n, = struct.unpack_from('<I', raw, 32+size)
    dt = np.dtype([('time','<u4'), ('x','<f4'), ('y','<f4'), ('z','<f4'),
                   ('intensity','u1'), ('tag','u1'), ('line','u1')])
    a = np.frombuffer(raw, dt, n, 36+size)[::subsample(n)]
    info, data = pack_cloud(a['x'],a['y'],a['z'],a['intensity'],n)
    return frame, rospy.Time(sec,ns), info, data


def scan(m):
    ranges = np.asarray(m.ranges, dtype=np.float32)
    i = np.flatnonzero(np.isfinite(ranges) & (ranges >= m.range_min) &
                       (ranges <= m.range_max))[::subsample(len(ranges))]
    angle = m.angle_min + m.angle_increment*i
    intensity = np.asarray(m.intensities)[i] if len(m.intensities)==len(ranges) else None
    return pack_cloud(ranges[i]*np.cos(angle), ranges[i]*np.sin(angle), 0, intensity, len(ranges))


def decode(typ, raw):
    """Return (frame, stamp, metadata, payload). Marker state is handled separately."""
    kind = KINDS.get(typ, 'info')
    if typ.endswith('/CustomMsg') and kind == 'cloud':
        return livox(raw)
    cls = roslib.message.get_message_class(typ)
    if kind == 'info' and (not cls or len(raw)>262144):
        return '', rospy.Time(), {'sample':'未安装该消息类型或消息较大，仅显示接收统计'}, b''
    if not cls:
        raise ValueError('未安装 '+typ)
    m = cls().deserialize(raw)
    h = getattr(m,'header',None)
    frame,stamp = (h.frame_id,h.stamp) if h else ('',rospy.Time())
    data = b''
    if kind == 'cloud':
        info, data = scan(m) if typ.endswith('/LaserScan') else cloud2(m)
    elif kind == 'pose':
        p = m.pose.pose if hasattr(m.pose, 'pose') else m.pose
        info = dict(pose=pose(p), child=getattr(m,'child_frame_id',''))
    elif kind == 'point':
        info = dict(pose=vec(m.point)+[0,0,0,1])
    elif kind in ('path','poses'):
        n = len(m.poses)
        if kind == 'path':
            if n:
                frame = frame or m.poses[0].header.frame_id
            if any(p.header.frame_id and p.header.frame_id.strip('/') != frame.strip('/') for p in m.poses):
                raise ValueError('Path 含多个不同坐标系')
            step = max(1, (n+39999)//40000)
            points = [vec(p.pose.position) for p in m.poses[::step]]
            if n and (n-1)%step:
                points.append(vec(m.poses[-1].pose.position))
        else:
            points = [pose(p) for p in m.poses[:1500]]
        a = np.asarray(points, dtype='<f4')
        if not np.isfinite(a).all():
            raise ValueError('位姿含无效值')
        data = a.tobytes()
        info = dict(count=n)
    elif kind == 'grid':
        w,h = m.info.width,m.info.height
        if not (0 < w <= 4096 and 0 < h <= 4096 and len(m.data)==w*h and m.info.resolution>0):
            raise ValueError('无效地图或尺寸超过 4096 × 4096')
        info = dict(w=w,h=h,res=m.info.resolution,pose=pose(m.info.origin))
        data = np.asarray(m.data, dtype='i1').tobytes()
    elif kind == 'marker':
        info = m.markers if hasattr(m,'markers') else [m]
    else:
        info = dict(sample=preview(m))
    return frame,stamp,info,data


def update_markers(store, items, now):
    """Maintain bounded Marker namespace/id state including DELETE and DELETEALL."""
    for m in items:
        key = (m.ns,m.id)
        if m.action == 3:
            store.clear()
        elif m.action == 2:
            store.pop(key,None)
        elif m.action == 0:
            c = m.color
            pts = [vec(p) for p in itertools.islice(m.points,5000)]
            props = dict(type=m.type,pose=pose(m.pose),scale=vec(m.scale),
                         color=[c.r,c.g,c.b,c.a],points=pts,text=m.text[:160])
            life = m.lifetime.to_sec()
            store[key] = (m.header.frame_id.strip('/'),m.header.stamp,props,now+life if life else 0)
            if len(store)>300:
                store.pop(next(iter(store)))
    total = 0
    for key,(_,_,p,until) in reversed(list(store.items())):
        total += len(p['points'])
        if (until and until<=now) or total>20000:
            store.pop(key,None)
