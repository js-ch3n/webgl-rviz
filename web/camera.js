'use strict';
class Viewer {
  constructor(config) {
    this.cfg=config;
    this.scene=new T.Scene();
    this.renderer=new T.WebGLRenderer({powerPreference:'high-performance',antialias:false});
    $('surface').append(this.renderer.domElement);
    this.tf=new T.Group(); this.labels=new Map();
    this.origin=new T.AxesHelper(2.2);
    this.guide=new T.Group();
    this.scene.add(this.origin,this.tf,this.guide);
    this.displays=new Map();
    this.locks=false;this.centered=false;this.follow=false;this.dirty=true;
    this.tool='move';this.picks=[];this.gizmoDots=[];
    this.drawn=0;this.lastDraw=0;this.lastStats=performance.now();this.fps=0;
    this.resize();
    this.setView('orbit',new V(),30);
    this.configure();
    new ResizeObserver(()=>this.resize()).observe($('surface'));
    this.bindMouse();
    requestAnimationFrame(t=>this.draw(t));
  }
  configure() {
    const c=this.cfg;
    this.renderer.setClearColor(c.bg);
    this.renderer.setPixelRatio(c.hidpi?Math.min(devicePixelRatio,2):1);
    this.origin.visible=c.axes;this.tf.visible=c.tf;
    $('compass').hidden=!c.showGizmo;
    if(this.currentStep!==c.spacing) {
      if(this.grid)dispose(this.grid);
      this.grid=new T.Group();
      for(const [div,col,alpha] of [[200,0x53687f,.27],[40,0x5f7793,.42]]) {
        const g=new T.GridHelper(c.spacing*200,div,col,col);
        g.rotation.x=Math.PI/2;g.material.transparent=true;g.material.opacity=alpha;
        g.material.depthWrite=false;g.renderOrder=-5;
        this.grid.add(g);
      }
      this.currentStep=c.spacing;this.scene.add(this.grid);
    }
    this.grid.visible=c.grid;
    for(const layer of this.displays.values())layer.style();
    this.dirty=true;
  }
  resize() {
    const rect=$('surface').getBoundingClientRect();
    this.w=Math.max(1,rect.width);this.h=Math.max(1,rect.height);
    this.renderer.setSize(this.w,this.h,false);
    if(this.cam)this.project();
  }
  project() {
    const c=this.cam,aspect=this.w/this.h;
    if(c.isPerspectiveCamera)c.aspect=aspect;
    else {c.left=-aspect*15;c.right=aspect*15;c.top=15;c.bottom=-15}
    c.updateProjectionMatrix();this.dirty=true;
  }
  height() {
    return this.cam.isPerspectiveCamera?
      this.cam.position.distanceTo(this.ctrl.target)*2*Math.tan(this.cam.fov*Math.PI/360):30/this.cam.zoom;
  }
  get robot() {
    const chosen=this.displays.get(this.cfg.target);
    if(chosen?.cfg.enabled&&chosen.cfg.kind==='pose'&&chosen.robot)return chosen.robot;
    for(const d of this.displays.values())if(d.cfg.enabled&&d.cfg.kind==='pose'&&d.robot)return d.robot;
    return null;
  }
  setView(mode,target=this.ctrl.target.clone(),height=this.height()) {
    if(mode==='ego'&&!this.robot){notify('请先订阅有数据的里程计或位姿话题');return}
    if(this.ctrl)this.ctrl.dispose();
    this.mode=mode;
    const flat=mode!=='orbit'&&mode!=='ego';
    this.cam=flat?new T.OrthographicCamera(-15,15,15,-15,.01,20000):new T.PerspectiveCamera(55,1,.025,10000);
    const c=this.cam;
    c.up.set(0,0,1);
    if(mode==='top'||mode==='bottom')c.up.set(0,mode==='top'?1:-1,0);
    const d=new V(...(directions[mode]||directions.orbit)).normalize();
    c.position.copy(target).addScaledVector(d,flat?8000:height/(2*Math.tan(55*Math.PI/360)));
    if(flat)c.zoom=30/height;
    this.project();
    const ctrl=this.ctrl=new T.OrbitControls(c,this.renderer.domElement);
    ctrl.target.copy(target);ctrl.enableRotate=!flat;ctrl.enabled=mode!=='ego';
    ctrl.minDistance=.12;ctrl.maxDistance=6500;ctrl.minZoom=.005;ctrl.maxZoom=500;
    ctrl.screenSpacePanning=flat;
    if(flat)ctrl.mouseButtons.LEFT=T.MOUSE.PAN;
    ctrl.addEventListener('change',()=>this.dirty=true);
    ctrl.addEventListener('start',()=>{this.centered=true});
    ctrl.update();
    if(mode==='ego')this.follow=true;
    this.track(); this.updateTools();this.dirty=true;
  }
  recenter(pos) {
    this.cam.position.add(pos.clone().sub(this.ctrl.target));
    this.ctrl.target.copy(pos);
    this.ctrl.update();this.dirty=true;
  }
  track() {
    const target=this.robot;
    if(!target)return;
    if(this.mode==='ego'){
      const c=this.cam,q=target.quaternion;
      c.up.set(0,0,1).applyQuaternion(q);
      c.position.copy(target.position).addScaledVector(c.up,.2);
      this.ctrl.target.set(8,0,0).applyQuaternion(q).add(c.position);
      c.lookAt(this.ctrl.target);this.dirty=true;
    }else if(this.follow||!this.centered){
      this.recenter(target.position);
    }
    this.centered=true;
    const p=target.position;
    $('coords').textContent='X  '+p.x.toFixed(2)+'    Y  '+p.y.toFixed(2)+'    Z  '+p.z.toFixed(2)+'  m';
  }
  toggleFollow(enable=!this.follow) {
    if(enable&&!this.robot) {notify('等待跟随目标的位姿，检查话题与固定坐标系');return}
    this.follow=enable;
    if(!enable&&this.mode==='ego')this.setView('orbit',this.robot?.position.clone()||new V(),30);
    if(enable)this.track();
    this.updateTools();
  }
  home() {
    this.follow=false;this.centered=!!this.robot;
    this.setView('orbit',this.robot?.position.clone()||new V(),30);
  }
  zoom(factor) {
    if(this.mode==='ego') {
      this.cam.fov=T.MathUtils.clamp(this.cam.fov/factor,20,110);
    }else if(this.cam.isOrthographicCamera){
      this.cam.zoom=T.MathUtils.clamp(this.cam.zoom*factor,.005,500);
    }else{
      const d=this.cam.position.sub(this.ctrl.target);
      d.setLength(T.MathUtils.clamp(d.length()/factor,.12,6500)).add(this.ctrl.target);
    }
    this.project();
  }
  bookmark() {
    return {mode:this.mode,target:this.ctrl.target.toArray(),eye:this.cam.position.toArray(),
            height:this.height(),zoom:this.cam.zoom,fov:this.cam.fov,fixed:this.cfg.fixed};
  }
  restore(b) {
    if(b.fixed!==this.cfg.fixed){notify('请切换固定坐标系至 '+b.fixed);return}
    if(b.mode==='ego'&&!this.robot){notify('没有可跟随的位姿');return}
    this.centered=true;this.follow=false;
    this.setView(b.mode,new V(...b.target),b.height);
    if(b.mode!=='ego'){
      this.cam.position.fromArray(b.eye);this.cam.zoom=b.zoom;this.ctrl.update();
    }else this.cam.fov=b.fov;
    this.project();
  }
  fit() {
    const box=new T.Box3(),p=new V();
    for(const d of this.displays.values()){
      if(!d.cfg.enabled)continue;
      for(const obj of [...d.clouds,d.line]){
        if(!obj?.visible)continue;
        const g=obj.geometry,attr=g.attributes.position,n=Math.min(attr.count,g.drawRange.count);
        for(let i=0;i<n;i++)box.expandByPoint(p.fromBufferAttribute(attr,i));
      }
      if(d.robot)box.expandByPoint(d.robot.position);
      if(d.mapImage||d.cfg.kind==='marker')box.expandByObject(d.group);
    }
    if(box.isEmpty()){notify('还没有可以定位的空间数据');return}
    const r=Math.max(1,box.getSize(p).length()*.56),target=box.getCenter(new V());
    const h=2*r*Math.max(1,this.h/this.w);
    this.follow=false;this.centered=true;
    if(this.mode==='ego')this.setView('orbit',target,h);
    else {
      if(this.cam.isOrthographicCamera)this.cam.zoom=30/h;
      else this.cam.position.sub(this.ctrl.target).setLength(h*1.1).add(this.ctrl.target);
      this.recenter(target);this.project();
    }
    this.updateTools();
  }
  tree(axes) {
    for(const [name,g] of this.labels)if(!(name in axes)) {dispose(g);this.labels.delete(name)}
    for(const [name,tf] of Object.entries(axes)){
      if(!this.labels.has(name)){
        const g=new T.Group(),s=textSprite(name);
        s.position.z=1.04;g.add(new T.AxesHelper(.8),s);
        this.tf.add(g);this.labels.set(name,g);
      }
      applyPose(this.labels.get(name),matrix(tf));
    }
    this.dirty=true;
  }
  updateTools() {
    document.querySelectorAll('[data-mode]').forEach(el=>el.classList.toggle('on',el.dataset.mode===this.mode));
    $('more').classList.toggle('on',!['orbit','top','front','side'].includes(this.mode));
    $('follow').classList.toggle('on',this.follow);
    $('modeText').textContent=modes[this.mode]+'  ·  '+(this.cam.isOrthographicCamera?'正交':'透视');
    $('usage').textContent=this.mode==='ego'?'随位姿方向移动，切换其他视角退出':
      (this.mode==='orbit'?'左键旋转　右键平移':'拖动平移')+'　滚轮缩放　双击聚焦';
    for(const id of ['pick','move','measure'])$(id).classList.toggle('on',this.tool===id);
    this.renderer.domElement.style.cursor=this.tool==='move'?'grab':'crosshair';
  }
  toolMode(tool) {
    clearGroup(this.guide);this.picks=[];this.tool=tool;
    $('measureLabel').hidden=true;
    $('hint').hidden=tool==='move';
    $('hint').textContent=tool==='measure'?'点击起点和终点测距 · Esc 退出':'点击读取三维坐标 · Esc 退出';
    this.updateTools();this.dirty=true;
  }
  locate(e) {
    const b=this.renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera({x:2*(e.clientX-b.left)/b.width-1,y:1-2*(e.clientY-b.top)/b.height},this.cam);
    const p=new V(),v=new V(),o=ray.ray.origin,dir=ray.ray.direction;
    let hit=null,best=Infinity;
    const tol=this.height()/this.h*6;
    // Click only. Respect drawRange rather than testing unused ring-buffer capacity.
    for(const layer of this.displays.values())for(const obj of layer.clouds) {
      const g=obj.geometry,attr=g.attributes.position;
      for(let i=0;i<g.drawRange.count;i++){
        p.fromBufferAttribute(attr,i);v.subVectors(p,o);
        const along=v.dot(dir);
        if(along<0||along>best)continue;
        const radius=this.cam.isPerspectiveCamera?tol*along/this.cam.position.distanceTo(this.ctrl.target):tol;
        if(v.lengthSq()-along*along<radius*radius){best=along;hit=p.clone()}
      }
    }
    if(hit)return {p:hit,label:'点云'};
    const flat=['front','back','side','left'].includes(this.mode);
    const plane=new T.Plane().setFromNormalAndCoplanarPoint(flat?dir:new V(0,0,1),flat?this.ctrl.target:new V());
    const pos=ray.ray.intersectPlane(plane,p);
    return pos?{p:pos,label:flat?'视图平面':'Z = 0 平面'}:null;
  }
  select(e) {
    const hit=this.locate(e);
    if(!hit){notify('未命中点云或参考平面');return}
    if(this.tool==='move'){
      if(this.mode!=='ego'){this.follow=false;this.recenter(hit.p);this.updateTools()}
      return;
    }
    if(this.tool==='pick'||this.picks.length===2)this.toolMode(this.tool);
    this.picks.push(hit);
    const pts=this.picks.map(h=>h.p), label=hit.label+'　'+hit.p.toArray().map(n=>n.toFixed(3)).join(' , ')+' m';
    const geo=new T.BufferGeometry().setFromPoints(pts);
    this.guide.add(new T.Points(geo,new T.PointsMaterial({size:9,sizeAttenuation:false,color:0xffcd55,depthTest:false})));
    if(pts.length===2){
      const line=new T.Line(geo,new T.LineBasicMaterial({color:0xffcd55,depthTest:false}));
      line.renderOrder=50;this.guide.add(line);
      const dist=pts[0].distanceTo(pts[1]).toFixed(3)+' m';
      $('measureLabel').textContent=dist;
      $('hint').textContent=this.picks.map(h=>h.label).join(' → ')+'　'+dist+'　再次点击重新测量';
    }else $('hint').textContent=this.tool==='measure'?label+'　请选择终点':label;
    this.dirty=true;
  }
  bindMouse() {
    const canvas=this.renderer.domElement;
    let start;
    canvas.addEventListener('pointerdown',e=>start=[e.clientX,e.clientY]);
    canvas.addEventListener('click',e=>{
      if(start&&this.tool!=='move'&&Math.hypot(start[0]-e.clientX,start[1]-e.clientY)<4)this.select(e);
    });
    canvas.addEventListener('dblclick',e=>{if(this.tool==='move')this.select(e)});
    $('compass').onclick=e=>{
      const b=$('compass').getBoundingClientRect();
      const hit=this.gizmoDots.slice().reverse().find(d=>Math.hypot((e.clientX-b.left)*114/b.width-d.x,(e.clientY-b.top)*114/b.height-d.y)<12);
      if(hit)this.setView(hit.mode);
    };
  }
  overlays() {
    const c=this.cam;
    if(this.cfg.showGizmo){
      const ctx=$('compass').getContext('2d');
      ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,114,114);
      const q=c.quaternion.clone().invert();
      this.gizmoDots=['front','back','left','side','top','bottom'].map((mode,i)=>{
        const p=new V(...directions[mode]).applyQuaternion(q);
        return {x:57+39*p.x,y:57-39*p.y,z:p.z,mode,color:['#ff8385','#74de9f','#70adff'][i>>1],label:(i%2?'−':'')+'XYZ'[i>>1]};
      }).sort((a,b)=>a.z-b.z);
      for(const d of this.gizmoDots){
        ctx.strokeStyle=d.color;ctx.lineWidth=1.4;ctx.globalAlpha=d.label.length===2?.55:1;
        ctx.beginPath();ctx.moveTo(57,57);ctx.lineTo(d.x,d.y);ctx.stroke();
        ctx.fillStyle=d.label.length===2?'#152636':d.color;
        ctx.beginPath();ctx.arc(d.x,d.y,9,0,Math.PI*2);ctx.fill();ctx.stroke();
        ctx.fillStyle=d.label.length===2?d.color:'#081725';ctx.font='bold 11px sans-serif';ctx.textAlign='center';ctx.fillText(d.label,d.x,d.y+4);
      }
      ctx.globalAlpha=1;
    }
    const ratio=this.height()/this.h;
    const size=10**Math.floor(Math.log10(ratio*105));
    const dist=[5,2,1].find(n=>n*size<ratio*106)*size;
    $('scale').hidden=this.mode==='ego';
    $('scale').style.width=dist/ratio+'px';
    $('scale').firstElementChild.textContent=+dist.toPrecision(3)+' m';
    if(this.picks.length===2){
      const p=this.picks[0].p.clone().lerp(this.picks[1].p,.5).project(c);
      $('measureLabel').hidden=Math.abs(p.z)>1;
      $('measureLabel').style.left=(p.x+1)*this.w/2+'px';
      $('measureLabel').style.top=(1-p.y)*this.h/2-31+'px';
    }
  }
  draw(t) {
    requestAnimationFrame(next=>this.draw(next));
    for(const d of this.displays.values())if(d.cfg.kind==='marker'){
      for(const m of [...d.group.children])if(m.userData.expires<t){dispose(m);this.dirty=true}
    }
    if(this.dirty&&t-this.lastDraw>=1000/this.cfg.speed-1.5) {
      this.lastDraw=t;this.dirty=false;this.drawn++;
      const step=this.cfg.spacing*5,target=this.ctrl.target;
      this.grid.position.set(Math.round(target.x/step)*step,Math.round(target.y/step)*step,0);
      this.renderer.render(this.scene,this.cam);
      this.overlays();
    }
    if(t-this.lastStats>=850){
      this.fps=Math.round(this.drawn*1000/(t-this.lastStats));
      $('fps').textContent=this.drawn?this.fps+' FPS':'静止';
      this.drawn=0;this.lastStats=t;
    }
  }
}
