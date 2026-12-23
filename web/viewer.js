'use strict';
const T = THREE, V = T.Vector3, $ = id => document.getElementById(id);
const unit = new V(1,1,1);
const modes = {orbit:'轨道',top:'俯视',front:'正视',side:'侧视',back:'后视',left:'左视',bottom:'仰视',ego:'第一人称'};
const directions = {orbit:[15,-22,16],top:[0,0,1],bottom:[0,0,-1],front:[1,0,0],back:[-1,0,0],side:[0,-1,0],left:[0,1,0]};
const tones = {cloud:'#54dfc2',pose:'#ffb363',point:'#ffc072',poses:'#ba97f8',path:'#86adff',marker:'#ed93c0',grid:'#9eabfd',info:'#a2bfd6',tf:'#a4e697'};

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
function arrow(color) {
  // Local ROS forward direction is +X.
  const g=new T.Group(), mat=new T.MeshBasicMaterial({color});
  for (const [geo,x] of [[new T.CylinderGeometry(.036,.036,.68,10),.34],[new T.ConeGeometry(.128,.32,12),.84]]) {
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
function put(buf,a,offset) {
  buf.array.set(a,offset);
  const r=buf.updateRange;
  if (r.count>0) {
    const end=Math.max(r.offset+r.count,offset+a.length);
    r.offset=Math.min(offset,r.offset); r.count=end-r.offset;
  } else {r.offset=offset;r.count=a.length}
  buf.needsUpdate=true;
}
function cloudObject(cap) {
  const buf=new T.InterleavedBuffer(new Float32Array(cap*4),4).setUsage(T.DynamicDrawUsage);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.InterleavedBufferAttribute(buf,3,0));
  geo.setAttribute('strength',new T.InterleavedBufferAttribute(buf,1,3));
  geo.setDrawRange(0,0);
  const mat=new T.ShaderMaterial({
    uniforms:{size:{value:2},alpha:{value:1},mode:{value:0},low:{value:-2},high:{value:4},tint:{value:new T.Color()}},
    vertexShader: [
      'attribute float strength; uniform float size, low, high, mode; uniform vec3 tint; varying vec3 rgb;',
      'void main(){',
      'float h=clamp(((mode<0.5?position.z:strength)-low)/max(high-low,0.0001),0.0,1.0);',
      'vec3 cold=mix(vec3(.30,.41,1.),vec3(.13,.72,1.),smoothstep(.0,.25,h));',
      'vec3 warm=mix(vec3(.99,.87,.37),vec3(1.,.42,.26),smoothstep(.75,1.,h));',
      'rgb=mix(mix(cold,vec3(.13,.91,.68),smoothstep(.25,.5,h)),warm,smoothstep(.5,.75,h));',
      'if(mode>1.5) rgb=tint;',
      'gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=size;}'
    ].join('\n'),
    fragmentShader:'varying vec3 rgb; uniform float alpha; void main(){gl_FragColor=vec4(rgb,alpha);}'
  });
  const points=new T.Points(geo,mat);
  points.frustumCulled=false;
  return points;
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

class Display {
  constructor(view,cfg) {
    this.view=view; this.cfg=cfg;
    this.group=new T.Group();view.scene.add(this.group);
    this.reset();
  }
  reset() {
    clearGroup(this.group);
    this.scan=this.map=this.robot=this.line=this.mapImage=this.sample=null;
    this.head=this.count=this.seq=this.stamp=this.trailCount=0;
    this.stats={};this.view.dirty=true;
  }
  remove() {this.reset();this.view.scene.remove(this.group)}
  style() {
    const c=this.cfg;
    this.group.visible=c.enabled;
    for(const obj of [this.map,this.scan]) {
      if(!obj) continue;
      const live=obj===this.scan, u=obj.material.uniforms;
      obj.visible=live?c.live:c.accumulate;
      u.tint.value.set(live&&c.accumulate?c.liveColor:c.color);
      u.mode.value=live&&c.accumulate?2:({height:0,intensity:1,flat:2})[c.mode];
      u.low.value=c.mode==='height'?c.minZ:c.minI;
      u.high.value=c.mode==='height'?c.maxZ:c.maxI;
      u.size.value=(c.size+(live&&c.accumulate?1:0))*this.view.renderer.getPixelRatio();
      u.alpha.value=c.alpha;
      obj.material.transparent=c.alpha<1;
      obj.material.depthWrite=c.alpha>=1;
    }
    if(this.line){this.line.visible=c.trail!==false;this.line.material.color.set(c.color)}
    if(this.robot){
      this.robot.scale.setScalar(c.scale);
      this.robot.children[0].traverse(o=>{if(o.material)o.material.color.set(c.color)});
      if(this.robot.children[1])this.robot.children[1].visible=c.axes;
    }
    if(this.mapImage)this.mapImage.material.opacity=c.alpha;
    this.view.dirty=true;
  }
  addCloud(a,m) {
    transformPoints(a,4,m.tf);
    const c=this.cfg, n=a.length/4;
    this.intensity=m.intensity;
    if(!this.scan) {
      this.scan=cloudObject(24000);
      this.scan.renderOrder=2;this.group.add(this.scan);
    }
    if(n)put(this.scan.geometry.attributes.position.data,a,0);
    this.scan.geometry.setDrawRange(0,n);
    if(c.accumulate&&n) {
      if(!this.map || this.map.geometry.attributes.position.count!==c.cap) {
        if(this.map)dispose(this.map);
        this.map=cloudObject(c.cap);this.group.add(this.map);this.count=this.head=0;
      }
      const buf=this.map.geometry.attributes.position.data;
      const k=Math.min(c.cap-this.head,n);
      put(buf,a.subarray(0,k*4),this.head*4);
      if(k<n)put(buf,a.subarray(k*4),0);
      this.head=(this.head+n)%c.cap;
      this.count=Math.min(c.cap,this.count+n);
      this.map.geometry.setDrawRange(0,this.count);
    }
    this.style();
  }
  addPose(mat) {
    const c=this.cfg;
    if(!this.robot) {
      this.robot=new T.Group();
      if(c.kind==='point')this.robot.add(new T.Mesh(new T.SphereGeometry(.11,14,10),new T.MeshBasicMaterial({color:c.color})));
      else this.robot.add(arrow(c.color),new T.AxesHelper(.52));
      this.line=polyline(new Float32Array(40000*3),c.color);
      this.line.frustumCulled=false;this.line.geometry.setDrawRange(0,0);
      this.group.add(this.line,this.robot);
    }
    applyPose(this.robot,mat);
    const g=this.line.geometry, buf=g.attributes.position, p=this.robot.position;
    let n=this.trailCount;
    if(!n||new V().fromArray(buf.array,3*n-3).distanceToSquared(p)>.0004) {
      if(n===buf.count) {
        buf.array.copyWithin(0,60000);n=20000;
        buf.updateRange.offset=0;buf.updateRange.count=60000;
      }
      put(buf,p.toArray(),n*3);this.trailCount=n+1;
      g.setDrawRange(0,n+1);
    }
    this.style();
  }
  addGrid(m,bytes) {
    clearGroup(this.group);
    const a=new Uint8Array(m.w*m.h*4);
    bytes.forEach((v,i)=>{
      const c=v>100?92:Math.round(232-v*2.2);
      a[i*4]=c;a[i*4+1]=c+6;a[i*4+2]=c+10;a[i*4+3]=v>100?70:255;
    });
    const tex=new T.DataTexture(a,m.w,m.h,T.RGBAFormat);
    tex.needsUpdate=true;
    const w=m.w*m.res,h=m.h*m.res;
    this.mapImage=new T.Mesh(new T.PlaneGeometry(w,h).translate(w/2,h/2,0),
      new T.MeshBasicMaterial({map:tex,side:T.DoubleSide,transparent:true,opacity:this.cfg.alpha,depthWrite:false}));
    applyPose(this.mapImage,matrix(m.tf).multiply(matrix(m.pose)));
    this.group.add(this.mapImage);
  }
  receive(m,buffer,offset) {
    if(m.stamp && this.stamp && m.stamp<this.stamp-.05)this.reset();
    this.stamp=m.stamp;this.seq=m.seq;this.sample=m;
    const data=()=>new Float32Array(buffer,offset,m.length/4);
    switch(this.cfg.kind) {
      case 'cloud': this.addCloud(data(),m);break;
      case 'pose': case 'point': this.addPose(matrix(m.tf).multiply(matrix(m.pose)));break;
      case 'path': {
        clearGroup(this.group);
        const a=data();transformPoints(a,3,m.tf);
        this.line=polyline(a,this.cfg.color);
        this.group.add(this.line);break;
      }
      case 'poses': {
        clearGroup(this.group);
        const a=data(),tf=matrix(m.tf);
        const lines=new Float32Array(a.length/7*6);
        for(let j=0;j<a.length/7;j++){
          const mat=tf.clone().multiply(matrix(a.subarray(7*j,7*j+7)));
          new V().applyMatrix4(mat).toArray(lines,6*j);
          new V(.38,0,0).applyMatrix4(mat).toArray(lines,6*j+3);
        }
        this.line=new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(lines,3)),
          new T.LineBasicMaterial({color:this.cfg.color}));
        this.group.add(this.line);break;
      }
      case 'marker':
        clearGroup(this.group);
        for(const item of m.markers)this.group.add(markerObject(item));
        break;
      case 'grid':this.addGrid(m,new Uint8Array(buffer,offset,m.length));break;
    }
    this.view.dirty=true;
  }
  get points() {
    if(this.cfg.kind!=='cloud'||!this.cfg.enabled)return 0;
    return this.map?.visible?this.count:this.scan?.geometry.drawRange.count||0;
  }
  get clouds() {return [this.map,this.scan].filter(o=>o&&o.visible&&this.group.visible)}
}
