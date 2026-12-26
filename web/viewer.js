'use strict';
const T = THREE, V = T.Vector3, $ = id => document.getElementById(id);
const unit = new V(1,1,1);
function matrix(p) {
  const m = new T.Matrix4();
  if (p) m.compose(new V().fromArray(p),new T.Quaternion().fromArray(p,3).normalize(),unit);
  return m;
}
function applyPose(obj, mat) {
  mat.decompose(obj.position,obj.quaternion,obj.scale);
}
function transformPoints(a, stride, tf) {
  if (!tf) return;
  const e = matrix(tf).elements;
  for (let j=0; j<a.length; j+=stride) {
    const x=a[j], y=a[j+1], z=a[j+2];
    a[j]=x*e[0]+y*e[4]+z*e[8]+e[12];
    a[j+1]=x*e[1]+y*e[5]+z*e[9]+e[13];
    a[j+2]=x*e[2]+y*e[6]+z*e[10]+e[14];
  }
}
function dispose(obj) {
  if(obj.parent)obj.parent.remove(obj);
  obj.traverse(child=>{
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (child.material.map) child.material.map.dispose();
      child.material.dispose();
    }
    if (child.isInstancedMesh) child.dispose();
  });
}
function clearGroup(group) {
  while (group.children.length) dispose(group.children[0]);
}
function textSprite(text, color='#dbeaf8', h=.4) {
  const c=document.createElement('canvas'), ctx=c.getContext('2d');
  c.width=512; c.height=56;
  ctx.font='bold 34px sans-serif';ctx.textAlign='center';ctx.fillStyle=color;
  ctx.fillText(text,256,41,508);
  const sprite=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),depthWrite:false}));
  sprite.scale.set(h*512/56,h,1);
  return sprite;
}
function arrow(color,shape={}) {
  // Local ROS forward direction is +X.
  const length=shape['Shaft Length']??.68,radius=shape['Shaft Radius']??.036;
  const head=shape['Head Length']??.32,headRadius=shape['Head Radius']??.128;
  const g=new T.Group(),mat=new T.MeshLambertMaterial({color,transparent:shape.Alpha<1,opacity:shape.Alpha??1});
  for (const [geo,x] of [[new T.CylinderGeometry(radius,radius,length,12),length/2],[new T.ConeGeometry(headRadius,head,12),length+head/2]]) {
    const obj=new T.Mesh(geo,mat);
    obj.rotation.z=-Math.PI/2;
    obj.position.x=x;
    g.add(obj);
  }
  return g;
}
function polyline(a,color) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(a,3));
  return new T.Line(g,new T.LineBasicMaterial({color}));
}
function billboardPath(positions,color,width,opacity) {
  const count=positions.length/3;
  const vertices=new Float32Array(count*6), tangents=new Float32Array(count*6);
  const sides=new Float32Array(count*2), indices=new Uint32Array(Math.max(0,count-1)*6);
  for(let i=0;i<count;i++){
    const prev=Math.max(0,i-1)*3,next=Math.min(count-1,i+1)*3;
    for(let side=0;side<2;side++){
      const j=i*2+side;
      sides[j]=side?1:-1;
      vertices.set(positions.subarray(i*3,i*3+3),j*3);
      for(let axis=0;axis<3;axis++)tangents[j*3+axis]=positions[next+axis]-positions[prev+axis];
    }
    if(i<count-1)indices.set([i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2],i*6);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(vertices,3));
  geo.setAttribute('tangentDirection',new T.BufferAttribute(tangents,3));
  geo.setAttribute('sideSign',new T.BufferAttribute(sides,1));
  geo.setIndex(new T.BufferAttribute(indices,1));
  const material=new T.ShaderMaterial({
    side:T.DoubleSide,transparent:opacity<1,depthWrite:opacity>=1,
    uniforms:{tint:{value:color},width:{value:width},alpha:{value:opacity}},
    vertexShader:`
      attribute vec3 tangentDirection;
      attribute float sideSign;
      uniform float width;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec3 facing=isOrthographic?vec3(0.,0.,1.):-p.xyz;
        vec3 sideways=cross(facing,mat3(modelViewMatrix)*tangentDirection);
        float magnitude=length(sideways);
        if(magnitude>0.)p.xyz+=sideways/magnitude*(width*.5*sideSign);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:'uniform vec3 tint; uniform float alpha; void main(){gl_FragColor=vec4(tint,alpha);}'
  });
  const mesh=new T.Mesh(geo,material);
  mesh.frustumCulled=false;
  return mesh;
}
function markerObject(m) {
  const g=new T.Group(), color=new T.Color(...m.color);
  const [sx,sy,sz]=m.scale, points=m.points.map(p=>new V(...p));
  const common={color,opacity:m.color[3],transparent:m.color[3]<1};
  applyPose(g,matrix(m.tf).multiply(matrix(m.pose)));
  if (m.type===0) {
    const start=points[0]||new V(), delta=points.length>=2?points[1].clone().sub(start):new V(sx,0,0);
    const obj=arrow(color);
    obj.position.copy(start);
    obj.quaternion.setFromUnitVectors(new V(1,0,0),delta.clone().normalize());
    obj.scale.set(delta.length(),Math.max(.1,(points.length?sx:sy)*10),Math.max(.1,(points.length?sx:sz)*10));
    g.add(obj);
  } else if ([1,2,3,6,7].includes(m.type)) {
    const geo=[1,6].includes(m.type)?new T.BoxGeometry(1,1,1):m.type===3?
      new T.CylinderGeometry(.5,.5,1,12).rotateX(Math.PI/2):new T.SphereGeometry(.5,10,7);
    const list=m.type>=6?points:[new V()];
    const instances=new T.InstancedMesh(geo,new T.MeshBasicMaterial(common),list.length);
    list.forEach((v,i)=>instances.setMatrixAt(i,new T.Matrix4().makeScale(sx,sy,sz).setPosition(v)));
    g.add(instances);
  } else if(m.type===9) {
    g.add(textSprite(m.text,'#'+color.getHexString(),sz||.4));
  } else if ([4,5,8,11].includes(m.type)) {
    const geo=new T.BufferGeometry().setFromPoints(points);
    if (m.type===8) g.add(new T.Points(geo,new T.PointsMaterial({...common,size:sx||.05})));
    else if (m.type===11) g.add(new T.Mesh(geo,new T.MeshBasicMaterial({...common,side:T.DoubleSide})));
    else g.add(new (m.type===4?T.Line:T.LineSegments)(geo,new T.LineBasicMaterial(common)));
  }
  if (m.ttl) g.userData.expires=performance.now()+m.ttl*1000;
  return g;
}


const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const xyz=p=>new V(+p?.X||0,+p?.Y||0,+p?.Z||0);
const tuple=v=>({X:v.x,Y:v.y,Z:v.z});
const rgb=s=>new T.Color(...(String(s||'255;255;255').split(';').map(v=>clamp(+v||0,0,255)/255)));
const fixed='<Fixed Frame>';
const typeOf=d=>(d.Class||'').split('/').pop();
const topicKey=t=>t==='Image'?'Image Topic':t.startsWith('Marker')?'Marker Topic':'Topic';
const topicOf=d=>String(d[topicKey(typeOf(d))]||'').trim().replace(/^([^/])/,'/$1');
const cloudTypes=['PointCloud2','PointCloud','LaserScan'];
function frameTransform(name) {
  return matrix(!name||name===fixed?null:state.transforms[name.replace(/^\//,'')]);
}
function axes(length,radius=.04,opacity=1) {
  const g=new T.Group();
  for(const [axis,color] of [['x',0xff0000],['y',0x00ff00],['z',0x0000ff]]) {
    const m=new T.Mesh(new T.CylinderGeometry(radius,radius,length,10),
      new T.MeshLambertMaterial({color,transparent:opacity<1,opacity}));
    m.position[axis]=length/2;
    if(axis==='x')m.rotation.z=Math.PI/2;
    if(axis==='z')m.rotation.x=Math.PI/2;
    g.add(m);
  }
  return g;
}
function gridGeometry(d) {
  const g=new T.Group(),n=clamp(d['Plane Cell Count']|0,1,1000),z=clamp(d['Normal Cell Count']|0,0,100);
  const size=d['Cell Size'],r=size*n/2,p=[];
  for(let k=0;k<=z;k++){
    const h=(k-z/2)*size;
    for(let i=0;i<=n;i++){
      const v=i*size-r;
      p.push(-r,v,h,r,v,h,v,-r,h,v,r,h);
      if(z&&k===0&&n<=150)for(let j=0;j<=n;j++)p.push(v,j*size-r,h,v,j*size-r,-h);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
  const obj=new T.LineSegments(geo,new T.LineBasicMaterial({color:rgb(d.Color),opacity:d.Alpha,transparent:true,depthWrite:false}));
  if(d.Plane==='XZ')obj.rotation.x=Math.PI/2;
  if(d.Plane==='YZ')obj.rotation.y=Math.PI/2;
  obj.position.copy(xyz(d.Offset));
  g.add(obj);return g;
}

function pointMaterial(d) {
  const u={};
  for(const k of ['mode','size','pixels','opacity','lo','hi','axis','fixedAxis','invert','rainbow','sphere','tint','minCol','maxCol'])u[k]={value:0};
  return new T.ShaderMaterial({
    uniforms:u,vertexShader:`
    attribute float strength;
    attribute vec3 sensor;
    uniform float mode,size,pixels,lo,hi,axis,fixedAxis,invert,rainbow;
    uniform vec3 tint,minCol,maxCol;
    varying vec3 outColor;
    void main() {
      vec3 coord=fixedAxis>.5?(modelMatrix*vec4(position,1.)).xyz:sensor;
      float val=axis<0.?strength:(axis<.5?coord.x:(axis<1.5?coord.y:coord.z));
      float t=clamp((val-lo)/max(hi-lo,0.00001),0.,1.);
      float h=(invert>.5?1.-t:t)*5.;
      vec3 ramp=clamp(vec3(max(h-4.,2.-h),2.-abs(h-2.),2.-abs(h-4.)),0.,1.);
      outColor=mode<.5?tint:(rainbow>.5?ramp:mix(minCol,maxCol,t));
      if(mode>2.5)outColor=mod(floor(strength/vec3(65536.,256.,1.)),256.)/255.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      gl_PointSize=max(1.,size*(pixels>0.?1.:projectionMatrix[1][1]*(-pixels)/gl_Position.w));
    }`,
    fragmentShader:`
    uniform float opacity,sphere,pixels; varying vec3 outColor;
    void main(){
      vec2 q=gl_PointCoord*2.-1.;
      float v=1.-dot(q,q);
      if((sphere>.5||pixels>0.)&&v<0.)discard;
      gl_FragColor=vec4(outColor*(sphere>.5?.45+.55*sqrt(max(v,0.)):1.),opacity);
    }`
  });
}
function pointStyle(layer) {
  const d=layer.data,mat=layer.material,mode=d['Color Transformer'];
  const axisMode=mode==='AxisColor',pixel=d.Style==='Points';
  const axis=axisMode?'XYZ'.indexOf(d.Axis||'Z'):['x','y','z'].indexOf(d['Channel Name']);
  const bounds=d['Autocompute Value Bounds'];
  const auto=axisMode?bounds?.Value!==false:d['Autocompute Intensity Bounds']!==false;
  const range=layer.range||[0,1];
  const props={mode:({FlatColor:0,Intensity:1,AxisColor:2,RGB8:3})[mode]??0,axis,
    size:(pixel?d['Size (Pixels)']:d['Size (m)'])*view.renderer.getPixelRatio(),pixels:pixel?1:-view.h/2,opacity:d.Alpha,
    fixedAxis:+(axisMode&&d['Use Fixed Frame']!==false),
    tint:rgb(d.Color),sphere:+(d.Style==='Spheres'),rainbow:+(axisMode||d['Use rainbow']!==false),
    minCol:rgb(d['Min Color']),maxCol:rgb(d['Max Color']),invert:+(!axisMode&&!!d['Invert Rainbow']),
    lo:auto?range[0]:axisMode?bounds['Min Value']:d['Min Intensity'],
    hi:auto?range[1]:axisMode?bounds['Max Value']:d['Max Intensity']};
  for(const [key,val] of Object.entries(props))mat.uniforms[key].value=val;
  mat.transparent=d.Alpha<1;mat.depthWrite=!mat.transparent;
}

// Each cell has one writable tail. Full blocks remain drawable until their
// last frame expires. A block size limits individual uploads, never retention.
const cellSize=32, blockPoints=65536;
class CloudHistory {
  constructor(group,material){
    this.group=group;this.material=material;
    this.tails=new Map();this.frames=[];
    this.count=0;this.bytes=0;
  }
  allocate(block,capacity){
    const old=block.obj.geometry,prev=old.attributes.position?.data;
    const geo=new T.BufferGeometry(),array=new Float32Array(capacity*block.stride);
    if(prev)array.set(prev.array);
    this.bytes+=array.byteLength-(prev?.array.byteLength||0);
    const buf=new T.InterleavedBuffer(array,block.stride);
    buf.setUsage(T.DynamicDrawUsage);
    const position=new T.InterleavedBufferAttribute(buf,3,0);
    geo.setAttribute('position',position);
    geo.setAttribute('strength',new T.InterleavedBufferAttribute(buf,1,3));
    // Keep sensor axes for coloring when different transforms share a cell.
    geo.setAttribute('sensor',block.stride===4?position:new T.InterleavedBufferAttribute(buf,3,4));
    geo.setDrawRange(old.drawRange.start,0);
    geo.boundingSphere=new T.Sphere();
    old.dispose();block.obj.geometry=geo;
    block.buf=buf;
  }
  create(key,stride,capacity){
    const obj=new T.Points(new T.BufferGeometry(),this.material);
    const block={key,obj,stride,end:0,box:new T.Box3()};
    this.allocate(block,capacity);
    this.group.add(obj);
    if(key!==null)this.tails.set(key,block);
    return block;
  }
  remove(block){
    this.bytes-=block.buf.array.byteLength;
    this.group.remove(block.obj);block.obj.geometry.dispose();
    if(this.tails.get(block.key)===block)this.tails.delete(block.key);
  }
  clear(){
    for(const obj of this.group.children)obj.geometry.dispose();
    this.group.clear();this.tails.clear();this.frames.length=0;
    this.count=this.bytes=0;
  }
  expire(){
    const frame=this.frames.shift();
    for(const {block,count} of frame.spans){
      const range=block.obj.geometry.drawRange;
      range.start+=count;range.count-=count;
      if(!range.count)this.remove(block);
    }
    this.count-=frame.count;
  }
  prune(seconds){
    const n=this.frames.length;
    while(this.frames.length&&(seconds===0?this.frames.length>1:
      state.ros-this.frames[0].time>seconds))this.expire();
    if(n!==this.frames.length)view.invalidate();
  }
  live(frame,a,tf){
    // Most live clouds need only a single buffer upload, even with a moving TF.
    const previous=this.frames.length===1?this.frames[0]:null;
    let block=previous?.live?previous.spans[0]?.block:null;
    if(!block||block.buf.count<frame.count||!frame.count){
      this.clear();
      if(!frame.count)return;
      block=this.create(null,4,2**Math.ceil(Math.log2(frame.count)));
    }else{
      this.frames.length=0;this.count=0;
    }
    block.buf.array.set(a);block.end=frame.count;
    block.box.makeEmpty();
    const p=new V();
    for(let i=0;i<a.length;i+=4)block.box.expandByPoint(p.fromArray(a,i));
    applyPose(block.obj,matrix(tf));block.obj.updateMatrixWorld();
    frame.spans.push({block,count:frame.count});
  }
  spatial(frame,a,tf){
    const transform=tf?matrix(tf):null, stride=tf?7:4, p=new V();
    let lastKey,lastBlock;
    for(let i=0;i<a.length;i+=4){
      p.fromArray(a,i);
      if(transform)p.applyMatrix4(transform);
      const x=Math.round(p.x/cellSize),y=Math.round(p.y/cellSize),z=Math.round(p.z/cellSize);
      // Pack normal cell coordinates into an exact integer. Fall back to a
      // string outside +/- 524 km so distant cells cannot collide.
      const key=Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<16384?
        ((stride*32768+x)*32768+y)*32768+z:stride+':'+x+','+y+','+z;
      let block=key===lastKey?lastBlock:this.tails.get(key);
      if(block&&block.end===block.buf.count){
        const start=block.obj.geometry.drawRange.start;
        if(start>=block.end/2){
          // Reclaim a retired prefix without moving points on every expiry.
          block.buf.array.copyWithin(0,start*stride);
          block.end-=start;block.obj.geometry.drawRange.start=0;
          block.buf.updateRange.offset=0;block.buf.updateRange.count=block.end*stride;
        }else if(block.end<blockPoints)this.allocate(block,2*block.end);
        else block=null;
      }
      if(!block)block=this.create(key,stride,128);
      lastKey=key;lastBlock=block;
      if(!block.pending){
        block.pending={block,count:0};frame.spans.push(block.pending);
      }
      const b=block.buf.array,j=block.end*stride;
      b[j]=p.x;b[j+1]=p.y;b[j+2]=p.z;b[j+3]=a[i+3];
      if(tf){b[j+4]=a[i];b[j+5]=a[i+1];b[j+6]=a[i+2]}
      block.box.expandByPoint(p.fromArray(b,j));
      block.end++;block.pending.count++;
    }
  }
  add(a,tf,seconds){
    const frame={time:state.ros,count:a.length/4,live:seconds===0,spans:[]};
    if(frame.live)this.live(frame,a,tf);
    else this.spatial(frame,a,tf);
    for(const {block,count} of frame.spans){
      block.pending=null;
      const {buf,end,stride,obj}=block,geo=obj.geometry;
      // Multiple messages can arrive between renders, including while culled.
      const range=buf.updateRange,start=(end-count)*stride;
      range.offset=range.count<0?start:Math.min(range.offset,start);
      range.count=end*stride-range.offset;buf.needsUpdate=true;
      geo.drawRange.count=end-geo.drawRange.start;
      block.box.getBoundingSphere(geo.boundingSphere);
    }
    this.frames.push(frame);this.count+=frame.count;
    this.prune(seconds);
  }
}

class Display {
  constructor(data){
    this.data=data;this.type=typeOf(data);this.group=new T.Group();
    this.cloud=cloudTypes.includes(this.type);this.stats={};this.seq=0;
    this.enabled=true;this.stamp=0;
    if(this.type==='Image'){
      this.dock=document.createElement('section');this.dock.className='dock imagePanel';
      this.dock.innerHTML='<header>'+icon('Image')+'<span></span><button>×</button></header><canvas></canvas>';
      this.dock.querySelector('button').onclick=()=>{data.Enabled=data.Value=false;syncLayers();renderDisplays()};
      $('leftDock').append(this.dock);
    }
    view.scene.add(this.group);
    this.reset();
  }
  reset() {
    this.seq=0;this.stamp=0;this.stats={};this.range=null;
    this.previous=null;this.tfObjects=new Map();
    if(this.cloud){
      this.material??=pointMaterial(this.data);
      this.history??=new CloudHistory(this.group,this.material);
      this.history.clear();
    }else clearGroup(this.group);
    if(this.type==='Grid')this.group.add(gridGeometry(this.data));
    if(this.type==='Axes')this.group.add(axes(this.data.Length,this.data.Radius));
    this.updateTF();
  }
  destroy(){
    this.dock?.remove();
    if(this.cloud){this.history.clear();this.material.dispose()}
    else clearGroup(this.group);
    view.scene.remove(this.group);
  }
  async image(m,buffer,offset){
    const c=this.dock.querySelector('canvas'),ctx=c.getContext('2d');
    if(m.mime){
      const b=await createImageBitmap(new Blob([new Uint8Array(buffer,offset,m.length)],{type:m.mime}));
      if(this.seq===m.seq){c.width=b.width;c.height=b.height;ctx.drawImage(b,0,0)}
      b.close();
    }else{
      c.width=m.width;c.height=m.height;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(buffer,offset,m.length),m.width,m.height),0,0);
    }
  }
  updateTF(){
    const d=this.data;
    if(['Grid','Axes'].includes(this.type)){
      applyPose(this.group,frameTransform(d['Reference Frame']));
    }
    if(this.type!=='TF')return;
    for(const [name,g] of this.tfObjects){
      if(!Object.hasOwn(state.transforms,name)){dispose(g);this.tfObjects.delete(name)}
    }
    for(const [name,tf] of Object.entries(state.transforms)){
      if(!this.tfObjects.has(name)){
        const g=new T.Group();
        if(d['Show Axes'])g.add(axes(.5,.035));
        if(d['Show Names']){const text=textSprite(name,'#ffffff',.2);text.position.z=.58;g.add(text)}
        this.group.add(g);this.tfObjects.set(name,g);
      }
      const g=this.tfObjects.get(name);applyPose(g,matrix(tf));g.scale.setScalar(d['Marker Scale']);
    }
  }
  style() {
    if(this.cloud){
      this.bounds();pointStyle(this);this.prune();
    }else this.reset();
  }
  bounds() {
    // Match the latest message's range, independent of how its points split.
    const d=this.data,frame=this.history.frames.at(-1);
    const channel=['x','y','z'].indexOf(d['Channel Name']);
    const axis=d['Color Transformer']==='AxisColor';
    const i=axis?Math.max(0,'XYZ'.indexOf(d.Axis)):channel>=0?channel:3;
    const fixedAxis=axis&&d['Use Fixed Frame']!==false;
    let lo=Infinity,hi=-Infinity;
    for(const {block,count} of frame?.spans||[]){
      const {stride,end,buf,obj}=block,a=buf.array;
      const e=fixedAxis&&frame.live?obj.matrix.elements:null;
      const offset=!fixedAxis&&i<3&&stride===7?4+i:i;
      for(let j=(end-count)*stride;j<end*stride;j+=stride){
        const value=e?a[j]*e[i]+a[j+1]*e[4+i]+a[j+2]*e[8+i]+e[12+i]:a[j+offset];
        lo=Math.min(lo,value);hi=Math.max(hi,value);
      }
    }
    this.range=lo<=hi?[lo,hi]:[0,1];
    if(d['Autocompute Intensity Bounds']&&d['Color Transformer']==='Intensity'){
      [d['Min Intensity'],d['Max Intensity']]=this.range;
    }
  }
  prune(){
    this.history.prune(this.data['Decay Time']);
  }
  points(a,m){
    const d=this.data;
    if(!this.history.count&&d['Color Transformer']==='Intensity'&&!m.intensity){
      d['Color Transformer']=m.rgb?'RGB8':'AxisColor';
    }
    this.history.add(a,m.tf,d['Decay Time']);
    this.bounds();pointStyle(this);
  }

  addPose(p) {
    const d=this.data,pose=new T.Group();
    applyPose(pose,p);
    const prev=this.previous;
    if(this.type==='Odometry'&&prev&&prev.position.distanceTo(pose.position)<d['Position Tolerance']&&
       prev.quaternion.angleTo(pose.quaternion)<d['Angle Tolerance'])return;
    const shape=d.Shape||{},color=rgb(shape.Color||d.Color||'255; 25; 0');
    if(this.type==='PointStamped'){
      pose.add(new T.Mesh(new T.SphereGeometry(d.Radius,14,10),new T.MeshBasicMaterial({color,transparent:true,opacity:d.Alpha})));
    }else if((shape.Value||shape)==='Axes'){
      pose.add(axes(shape['Axes Length']??d['Axes Length']??1,shape['Axes Radius']??d['Axes Radius']??.05));
    }else{
      pose.add(arrow(color,shape));
    }
    this.group.add(pose);this.previous=pose;
    const keep=this.type==='Odometry'?(d.Keep||5000):(d['History Length']||1);
    while(this.group.children.length>Math.min(keep,5000))dispose(this.group.children[0]);
  }
  drawPath(sample) {
    const d=this.data,{poses,stride,tf}=sample.userData;
    const count=poses.length/stride,positions=new Float32Array(count*3);
    for(let i=0;i<count;i++)positions.set(poses.subarray(i*stride,i*stride+3),i*3);
    clearGroup(sample);
    sample.position.copy(xyz(d.Offset));
    const content=new T.Group();
    applyPose(content,matrix(tf));
    sample.add(content);
    const color=rgb(d.Color),alpha=d.Alpha??1;
    const line=d['Line Style']==='Billboards'?billboardPath(positions,color,d['Line Width'],alpha):polyline(positions,color);
    line.material.transparent=alpha<1;line.material.opacity=alpha;
    content.add(line);
    if(!count||stride!==7||d['Pose Style']==='None')return;
    const template=d['Pose Style']==='Axes'?axes(d.Length,d.Radius):arrow(rgb(d['Pose Color']),{
      'Shaft Length':d['Shaft Length'],'Shaft Radius':d['Shaft Diameter']/2,
      'Head Length':d['Head Length'],'Head Radius':d['Head Diameter']/2
    });
    const parts=template.children.map(part=>{
      part.updateMatrix();
      const mesh=new T.InstancedMesh(part.geometry,part.material,count);
      mesh.frustumCulled=false;
      content.add(mesh);
      return {mesh,local:part.matrix};
    });
    const instance=new T.Matrix4();
    for(let i=0;i<count;i++){
      const transform=matrix(poses.subarray(i*7,i*7+7));
      for(const {mesh,local} of parts)mesh.setMatrixAt(i,instance.multiplyMatrices(transform,local));
    }
    for(const {mesh} of parts)mesh.instanceMatrix.needsUpdate=true;
  }
  prunePaths() {
    while(this.group.children.length>this.data['Buffer Length'])dispose(this.group.children[0]);
  }
  stylePath() {
    this.prunePaths();
    for(const sample of this.group.children)this.drawPath(sample);
  }
  receive(m,buffer,offset) {
    if(this.type!=='Image')view.invalidate();
    if(m.stamp&&this.stamp&&m.stamp<this.stamp-.05)this.reset();
    this.seq=m.seq;this.stamp=m.stamp;
    const d=this.data;
    // Transforms vary by fixed frame. Duplicate displays share transport, not buffers.
    const data=()=>new Float32Array(buffer,offset,m.length/4).slice();
    if(this.type==='Image'){this.image(m,buffer,offset).catch(e=>this.stats.error=e.message);return}
    if(this.cloud){this.points(new Float32Array(buffer,offset,m.length/4),m);return}
    if(m.pose&&this.type!=='Map'){this.addPose(matrix(m.tf).multiply(matrix(m.pose)));return}
    if(this.type==='Path'){
      const sample=new T.Group();
      sample.userData={poses:data(),stride:m.stride||3,tf:m.tf};
      this.drawPath(sample);
      this.group.add(sample);
      this.prunePaths();
      return;
    }
    if(this.type==='Polygon'){
      const a=data();transformPoints(a,3,m.tf);
      const line=polyline(a,rgb(d.Color));line.position.copy(xyz(d.Offset));
      line.material.transparent=true;line.material.opacity=d.Alpha??1;
      this.group.add(line);
      while(this.group.children.length>(d['Buffer Length']||1))dispose(this.group.children[0]);
      return;
    }
    clearGroup(this.group);
    if(this.type==='GridCells'){
      const a=data(),base=matrix(m.tf);
      const cells=new T.InstancedMesh(new T.PlaneGeometry(m.width,m.height),
        new T.MeshBasicMaterial({side:T.DoubleSide,color:rgb(d.Color),opacity:d.Alpha,transparent:true}),a.length/3);
      for(let i=0;i<a.length;i+=3)cells.setMatrixAt(i/3,base.clone().multiply(new T.Matrix4().makeTranslation(a[i],a[i+1],a[i+2])));
      this.group.add(cells);
    }
    if(this.type==='PoseArray'){
      const a=data(),tf=matrix(m.tf),lines=new Float32Array(a.length/7*6);
      for(let i=0;i<a.length/7;i++){
        const mat=tf.clone().multiply(matrix(a.subarray(7*i,7*i+7)));
        new V().applyMatrix4(mat).toArray(lines,6*i);
        new V(d['Arrow Length']||.3,0,0).applyMatrix4(mat).toArray(lines,6*i+3);
      }
      this.group.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(lines,3)),new T.LineBasicMaterial({color:rgb(d.Color)})));
    }
    if(m.markers)for(const item of m.markers)this.group.add(markerObject(item));
    if(this.type==='Map'){
      const a=new Uint8Array(m.w*m.h*4);
      new Uint8Array(buffer,offset,m.length).forEach((v,i)=>{
        const c=255-Math.round(2.55*v);
        a.set(v>100?[112,137,144,255]:[c,c,c,255],4*i);
      });
      const tex=new T.DataTexture(a,m.w,m.h,T.RGBAFormat);
      tex.needsUpdate=true;
      const w=m.w*m.res,h=m.h*m.res;
      const obj=new T.Mesh(new T.PlaneGeometry(w,h).translate(w/2,h/2,0),
        new T.MeshBasicMaterial({map:tex,side:T.DoubleSide,transparent:true,opacity:d.Alpha,depthWrite:false}));
      applyPose(obj,matrix(m.tf).multiply(matrix(m.pose)));
      this.group.add(obj);
    }
  }
}
