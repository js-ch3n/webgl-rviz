"""Offline interoperability tests for the RViz Classic branch."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from sensor_msgs.msg import Image
from webgl_rviz_messages import image_data
from webgl_rviz_classic import Tools, load_config, save_config, native_default


class ClassicTests(unittest.TestCase):
    def test_roundtrip(self):
        source = {'Panels':[{'Class':'rviz/Tool Properties'}],
                  'Visualization Manager':{'Global Options':{'Fixed Frame':'map'},
                  'Displays':[{'Class':'rviz/Group','Displays':[
                      {'Class':'rviz/PointCloud2','Topic':'/cloud','Decay Time':d} for d in [0,1000]]}]}}
        self.assertEqual(load_config(save_config(source)),source)
        native = native_default()
        if native:
            config = native['config']
            self.assertEqual(load_config(save_config(config)),config)
            self.assertTrue(json.dumps(config,allow_nan=False))

    def test_invalid_config(self):
        for doc in ['not a config','Visualization Manager: &loop [*loop]',
                    'Visualization Manager: {Value: .nan}','Visualization Manager: {__proto__: 1}']:
            with self.assertRaises(ValueError):
                load_config(doc)

    def test_image_stride(self):
        img = Image(width=1,height=2,step=4,encoding='bgr8',data=bytes([10,20,30,0,40,50,60,0]))
        info,payload = image_data(img)
        self.assertEqual(info,dict(width=1,height=2))
        self.assertEqual(list(payload),[30,20,10,255,60,50,40,255])

    @patch('rospy.Time.now',return_value=0)
    @patch('rospy.Publisher')
    def test_mouse_tools(self,publisher,clock):
        sink=Mock(resolved_name='/test')
        sink.get_num_connections.return_value=1
        publisher.return_value=sink
        tools=Tools()
        params=dict(topic='/test',frame='map',pose=[2,1,0,0],stddev=[.5,.5,.25])
        for tool in ['SetGoal','SetInitialPose','PublishPoint']:
            tools.publish(dict(params,tool=tool))
        sent=[c.args[0] for c in sink.publish.call_args_list]
        self.assertEqual(sent[0].pose.orientation.w,1)
        self.assertEqual(sent[1].pose.covariance[35],.0625)
        self.assertEqual(sent[2].point.x,2)
        with self.assertRaises(ValueError):
            tools.publish(dict(params,tool='SetGoal',pose=[float('nan'),0,0,0]))
        self.assertEqual(sink.publish.call_count,3)
