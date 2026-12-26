// Run with Node 18+ from the repo root. No ROS master or graphics context needed.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const THREE=require('../web/three.min.js');
const state={ros:0},view={scene:new THREE.Scene(),renderer:{getPixelRatio:()=>1},h:600,invalidate(){}};
const source=['viewer','tree'].map(name=>fs.readFileSync(__dirname+'/../web/'+name+'.js','utf8')).join('\n');
const {Display,makeData}=vm.runInThisContext('(function(THREE,state,view){'+source+'\nreturn {Display,makeData};})')(THREE,state,view);
const d=makeData('PointCloud2'),layer=new Display(d),history=layer.history;
function receive(time,values,tf=null){
  state.ros=time;
  const a=new Float32Array(values);
  layer.receive({seq:layer.seq+1,stamp:time,length:a.byteLength,intensity:true,tf},a.buffer,0);
}
function visible(){
  const values=[];
  for(const obj of layer.group.children){
    const {attributes,drawRange}=obj.geometry;
    assert.ok(obj.frustumCulled);
    for(let i=drawRange.start;i<drawRange.start+drawRange.count;i++){
      const p=new THREE.Vector3().fromBufferAttribute(attributes.position,i);
      assert.ok(obj.geometry.boundingSphere.containsPoint(p));
      values.push([p.applyMatrix4(obj.matrixWorld).x,attributes.strength.getX(i)]);
    }
  }
  assert.equal(values.length,history.count);
  return values.sort((a,b)=>a[1]-b[1]);
}
d['Decay Time']=999;
const scan=new Float32Array(3200*4);
for(let i=0;i<501;i++)receive(1+i/10,scan);
assert.equal(history.count,1603200);
assert.equal(history.frames.length,501);
assert.equal(layer.group.children.length,25);
state.ros=1000.01;layer.prune();
assert.equal(history.count,1600000);
state.ros=1051;layer.prune();
assert.equal(history.bytes,0);
assert.equal(layer.group.children.length,0);

// A moving sensor and two cells, with the oldest prefix retired in both.
d['Decay Time']=1;d['Color Transformer']='AxisColor';d.Axis='X';
receive(1,[1,0,0,1,91,0,0,2],[8,0,0,0,0,0,1]);
receive(1.5,[2,0,0,3,92,0,0,4],[10,0,0,0,0,0,1]);
assert.equal(layer.group.children.length,2);
assert.deepEqual(layer.range,[12,102]);
d['Use Fixed Frame']=false;layer.style();
assert.deepEqual(layer.range,[2,92]);
assert.deepEqual(visible(),[[9,1],[99,2],[12,3],[102,4]]);
state.ros=2.25;layer.prune();
assert.deepEqual(visible(),[[12,3],[102,4]]);
d['Decay Time']=0;layer.style();
assert.deepEqual(visible(),[[12,3],[102,4]]);
receive(3,[5,0,0,5,6,0,0,6],[20,0,0,0,0,0,1]);
receive(4,[7,0,0,7],[30,0,0,0,0,0,1]);
assert.deepEqual(visible(),[[37,7]]);
d['Decay Time']=2;layer.style();
receive(5,[8,0,0,8]);
assert.deepEqual(visible(),[[37,7],[8,8]]);
receive(6.5,[]);
assert.deepEqual(visible(),[[8,8]]);
// Backward stamps reset history. Exercise repeated compaction in a moving window.
for(let i=1;i<=520;i++)receive(i,[1,0,0,i,2,0,0,i]);
assert.deepEqual(visible(),[[1,518],[2,518],[1,519],[2,519],[1,520],[2,520]]);
assert.equal(layer.group.children.length,1);
d['Decay Time']=0;layer.style();
assert.deepEqual(visible(),[[1,520],[2,520]]);
receive(521,[]);
assert.equal(history.bytes,0);
layer.destroy();
assert.equal(view.scene.children.length,0);
