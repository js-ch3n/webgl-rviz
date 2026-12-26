"""Run after sourcing ROS Noetic. Does not connect to a ROS master."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import sys
import threading
import unittest

import numpy as np
from sensor_msgs.msg import PointCloud2, PointField

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
from webgl_rviz_messages import cloud2, livox


class MessageTests(unittest.TestCase):
    def test_padded_big_endian_cloud_with_invalid_point(self):
        fields = [PointField(k,i*4,PointField.FLOAT32,1)
                  for i,k in enumerate(('y','intensity','x','z'))]
        msg = PointCloud2(height=2,width=1,point_step=16,row_step=20,is_bigendian=True,
                          fields=fields,data=struct.pack('>ffff4xffff4x',2,42,1,3,4,50,float('nan'),6))
        info,raw = cloud2(msg)
        self.assertEqual(info,dict(count=2,intensity=True))
        self.assertEqual(np.frombuffer(raw,'<f4').tolist(),[1,2,3,42])

    def test_livox_wire_layout(self):
        raw = struct.pack('<4I4sQI4BI',1,2,3,4,b'body',123,1,0,0,0,0,1)
        raw += struct.pack('<IfffBBB',0,1,2,3,128,0,1)
        frame,stamp,info,data = livox(raw)
        self.assertEqual((frame,stamp.secs,stamp.nsecs,info['count']),('body',2,3,1))
        self.assertEqual(struct.unpack('<4f',data),(1,2,3,128))


class CloudHistoryTests(unittest.TestCase):
    def test_browser_cloud_history(self):
        node = shutil.which('node')
        if not node or int(subprocess.check_output([node, '-p', 'process.versions.node.split(".")[0]'])) < 18:
            self.skipTest('Node.js 18+ required for browser logic tests')
        subprocess.run([node, 'tests/test_cloud.js'], cwd=ROOT, timeout=30, check=True)


class LaunchTests(unittest.TestCase):
    def test_direct_node_without_master(self):
        # Reserve a loopback port without listening. Private args trigger setParam in init_node.
        with socket.socket() as offline:
            offline.bind(('127.0.0.1',0))
            uri = 'http://127.0.0.1:%d' % offline.getsockname()[1]
            result = subprocess.run([sys.executable,'scripts/webgl_rviz_node.py','_open_browser:=false'],
                                    cwd=ROOT,env=dict(os.environ,ROS_MASTER_URI=uri),
                                    capture_output=True,text=True,timeout=10)
        self.assertEqual(result.returncode,1)
        self.assertIn('[WARN] Cannot contact ROS Master',result.stderr)
        self.assertIn(uri,result.stderr)
        self.assertIn('roscore',result.stderr)
        self.assertNotIn('Traceback',result.stderr)

    def test_shell_override_and_reuse(self):
        class Server(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != '/api/topics':
                    return self.send_error(404)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(dict(boot='test',topics=[],frames=[],master=True,classic=True,bind="0.0.0.0")).encode())

            def log_message(self,*args):
                pass

        with HTTPServer(('0.0.0.0',0),Server) as server:
            thread = threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                result = subprocess.run(['bash','--norc','-ec',"""
                    original=$(type -P rviz || true)
                    source shell/rviz.bash
                    test "$(type -t rviz)" = function
                    test "$(type -t rviz-native)" = function
                    rviz --port "$1" --no-browser
                    unset -f rviz rviz-native
                    test "$(type -P rviz || true)" = "$original"
                    """,'test',str(server.server_port)],cwd=ROOT,timeout=8,
                    check=True,stdout=subprocess.PIPE,text=True)
                self.assertIn('Reusing',result.stdout)
                self.assertIn('http://127.0.0.1:%d/'%server.server_port,result.stdout)
            finally:
                server.shutdown()
                thread.join()


if __name__ == '__main__':
    unittest.main()
