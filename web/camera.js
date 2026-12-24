'use strict';
const controllers=['FPS','FrameAligned','Orbit','ThirdPersonFollower','TopDownOrtho','XYOrbit'];
const orbitMode=t=>['Orbit','ThirdPersonFollower','XYOrbit'].includes(t);
const publishPointCursor='url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'24\' height=\'24\' viewBox=\'0 0 24 24\'%3E%3Ccircle cx=\'12\' cy=\'12\' r=\'5\' fill=\'%232565b2\' stroke=\'white\' stroke-width=\'2\'/%3E%3C/svg%3E") 12 12, crosshair';
const names={Interact:'Interact',MoveCamera:'Move Camera',Select:'Select',FocusCamera:'Focus Camera',
  Measure:'Measure',SetInitialPose:'2D Pose Estimate',SetInitialPose3D:'3D Pose Estimate',
  SetGoal:'2D Nav Goal',PublishPoint:'Publish Point'};
const hints={
  Interact:'<b>Left-Click:</b> Rotate. <b>Middle-Click:</b> Move X/Y. <b>Right-Click/Mouse Wheel:</b> Zoom. <b>Shift:</b> More options.',
  Select:'<b>Left-Click:</b> Select. <b>Shift:</b> Add. <b>Ctrl:</b> Remove. <b>Alt:</b> Move camera.',
  FocusCamera:'Click on a point to focus the camera.',
  Measure:'Click on two points to measure their distance. Right-click to reset.',
  SetInitialPose:'Click and drag to set the initial pose.',
  SetInitialPose3D:'Drag the arrows to move or switch to Rotate. Alt-drag moves the camera.',
  SetGoal:'Click and drag to set the goal.',
  PublishPoint:'Click on a visible point cloud to publish a point.'
};
const poseFields=['x','y','z','roll','pitch','yaw'];
const axisColors=[0xff4747,0x57e45a,0x5595ff];

function poseHandle(index,rotate){
  const axis=new V().setComponent(index,1);
  const material=new T.MeshBasicMaterial({color:axisColors[index],depthTest:false,depthWrite:false});
  const handle=new T.Group();
  if(rotate){
    const ring=new T.Mesh(new T.TorusGeometry(1+index*.13,.032,8,96),material);
    ring.quaternion.setFromUnitVectors(new V(0,0,1),axis);
    handle.add(ring);
  }else{
    const shaft=new T.Mesh(new T.CylinderGeometry(.04,.04,.76,12),material);
    shaft.position.y=.38;
    const tip=new T.Mesh(new T.ConeGeometry(.105,.24,12),material);
    tip.position.y=.88;
    handle.quaternion.setFromUnitVectors(new V(0,1,0),axis);
    handle.add(shaft,tip);
  }
  for(const mesh of handle.children){mesh.renderOrder=101;mesh.userData.poseAxis=index}
  return handle;
}

function defaultView(type='Orbit'){
  const v={Class:'rviz/'+type,Name:'Current View',Value:type+' (rviz)','Near Clip Distance':.01,'Target Frame':fixed};
  if(orbitMode(type))Object.assign(v,{'Invert Z Axis':false,Distance:10,'Focal Shape Size':.05,
    'Focal Shape Fixed Size':true,Yaw:Math.PI/4,Pitch:Math.PI/4,'Field of View':Math.PI/4,'Focal Point':tuple(new V())});
  if(type==='TopDownOrtho')Object.assign(v,{Scale:10,Angle:0,X:0,Y:0});
  if(type==='FPS'||type==='FrameAligned')Object.assign(v,{Position:{X:0,Y:0,Z:1},Yaw:0,Pitch:0,Roll:0,'Field of View':Math.PI/4});
  return v;
}
function message(text,html=false){
  $('message')[html?'innerHTML':'textContent']=text;
}
function setTool(tool){
  state.tool=tool;view.clearGuide();
  for(const b of document.querySelectorAll('#toolbar button[data-tool]'))b.classList.toggle('checked',b.dataset.tool===tool);
  view.pointHover=null;
  view.canvas.style.cursor=['Measure','SetGoal','SetInitialPose'].includes(tool)?'crosshair':'default';
  message(hints[tool]||hints.Interact,true);
  if(tool==='SetInitialPose3D')view.startPoseEstimate();
}
function applyView(v){
  const type=typeOf(v);
  state.current={...defaultView(controllers.includes(type)?type:'Orbit'),...v,Name:'Current View'};
  if(!controllers.includes(type))state.current=defaultView();
  $('viewType').value=typeOf(state.current);
  state.savedIndex=-1;view.project();renderViews();
}

class Viewer {
  constructor(){
    this.scene=new T.Scene();
    this.renderer=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
    this.dirty=true;this.interactive=false;this.viewChanged=false;
    this.canvas=this.renderer.domElement;$('render').append(this.canvas);
    this.guide=new T.Group();this.scene.add(this.guide);
    this.light=new T.DirectionalLight(0xffffff,1.5);
    this.light.position.set(1,-1,2);
    this.scene.add(new T.AmbientLight(0xffffff,.35),this.light);
    this.cam=new T.PerspectiveCamera();this.ortho=new T.OrthographicCamera();
    this.focal=new T.Mesh(new T.SphereGeometry(1,12,8),new T.MeshBasicMaterial({color:0xffff00}));
    this.scene.add(this.focal);this.focal.visible=false;
    this.target=new V();this.measure=[];this.drag=null;this.downKeys=new Set();
    this.resize();
    new ResizeObserver(()=>this.resize()).observe($('render'));
    this.events();this.last=0;this.start=performance.now();this.frames=0;
    this.canvas.addEventListener('webglcontextrestored',()=>this.invalidate(true));
    // Refresh property text separately from input and WebGL submission.
    setInterval(()=>{
      if(this.viewChanged&&!state.finishEdit){this.viewChanged=false;refreshValues('viewTree')}
    },100);
    requestAnimationFrame(t=>this.draw(t));
  }
  resize(){
    this.w=Math.max(1,$('render').clientWidth);this.h=Math.max(1,$('render').clientHeight);
    this.renderer.setSize(this.w,this.h,false);
    for(const l of state.layers.values())if(l.cloud)pointStyle(l);
    this.project();
  }
  invalidate(interactive=false){
    this.dirty=true;this.interactive ||= interactive;
  }
  project(){
    this.invalidate();
    const v=state.current,t=typeOf(v),mat=frameTransform(v['Target Frame']);
    const base=new V().setFromMatrixPosition(mat),q=new T.Quaternion().setFromRotationMatrix(mat);
    const cam=this.camera=t==='TopDownOrtho'?this.ortho:this.cam;
    const {Yaw:y,Pitch:p}=v;
    cam.near=Math.max(.0001,v['Near Clip Distance']);cam.far=10000;
    cam.up.set(0,0,v['Invert Z Axis']?-1:1);
    if(t==='TopDownOrtho'){
      const w=this.w/Math.max(.001,v.Scale)/2,h=this.h/Math.max(.001,v.Scale)/2;
      Object.assign(cam,{left:-w,right:w,top:h,bottom:-h});
      this.target.set(v.X,v.Y,0).add(base);
      cam.position.copy(this.target);cam.position.z+=5000;
      cam.up.set(-Math.sin(v.Angle),Math.cos(v.Angle),0);
    }else{
      cam.aspect=this.w/this.h;
      cam.fov=clamp(v['Field of View']*180/Math.PI,1,178);
      const direction=new V(Math.cos(y)*Math.cos(p),Math.sin(y)*Math.cos(p),Math.sin(p));
      if(orbitMode(t)){
        const focal=xyz(v['Focal Point']);
        if(t==='ThirdPersonFollower'){
          const forward=new V(1,0,0).applyQuaternion(q);
          const angle=Math.atan2(forward.y,forward.x);
          direction.applyAxisAngle(new V(0,0,1),angle);
          focal.applyAxisAngle(new V(0,0,1),angle);
        }
        if(t==='XYOrbit')focal.z=0;
        this.target.copy(focal).add(base);
        cam.position.copy(this.target).addScaledVector(direction,v.Distance);
        if(t!=='Orbit')cam.position.z+=v.Distance*.2;
        this.focal.position.copy(this.target);
        this.focal.scale.setScalar(v['Focal Shape Size']*(v['Focal Shape Fixed Size']?v.Distance*.1:1));
      }else{
        cam.position.copy(xyz(v.Position));
        if(t==='FrameAligned'){cam.position.applyQuaternion(q);direction.applyQuaternion(q);cam.up.applyQuaternion(q)}
        cam.position.add(base);this.target.copy(cam.position).add(direction);
      }
    }
    cam.lookAt(this.target);
    if(v.Roll)cam.rotateZ(v.Roll);
    cam.updateProjectionMatrix();cam.updateMatrixWorld();
    this.sizePoseEstimate();
  }
  draw(t){
    requestAnimationFrame(next=>this.draw(next));
    if(t-this.start>960){
      $('fps').textContent=Math.round(1000*this.frames/(t-this.start))+' fps';
      this.frames=0;this.start=t;
    }
    const moving=this.downKeys.size&&['FPS','FrameAligned'].includes(typeOf(state.current));
    if(!this.dirty&&!moving)return;
    // Data-only repaints obey the config. Input should respond at display speed.
    const rate=state.global['Frame Rate'];
    if(t-this.last<1000/(this.interactive||moving?Math.max(60,rate):rate)-1.8)return;
    const dt=clamp((t-this.last)/1000,0,.1);
    this.last=t;
    if(moving){
      const k=a=>Number(this.downKeys.has(a));
      this.translate(new V(k('d')-k('a'),k('e')-k('q'),k('s')-k('w')).applyQuaternion(this.camera.quaternion).multiplyScalar(dt*3));
      this.change();
    }
    this.dirty=this.interactive=false;
    this.renderer.setClearColor(rgb(state.global['Background Color']));
    this.light.visible=!!state.global['Default Light'];
    this.renderer.render(this.scene,this.camera);
    this.frames++;
  }
  clearGuide(){
    this.invalidate(true);
    clearGroup(this.guide);this.measure=[];this.goal=null;
    if(this.drag?.tool==='PoseHandle'){
      const id=this.drag.pointerId;
      this.drag=null;
      if(this.canvas.hasPointerCapture(id))this.canvas.releasePointerCapture(id);
    }
    if(this.poseEstimate)this.canvas.style.cursor='default';
    this.poseEstimate=null;$('pose3d').hidden=true;
    $('rubber').hidden=true;
  }
  change(){
    this.project();this.invalidate(true);this.viewChanged=true;
  }
  translate(delta){
    const v=state.current,t=typeOf(v);
    if(t==='TopDownOrtho'){v.X+=delta.x;v.Y+=delta.y;return}
    const key=orbitMode(t)?'Focal Point':'Position';
    if(['FrameAligned','ThirdPersonFollower'].includes(t))delta.applyQuaternion(new T.Quaternion().setFromRotationMatrix(frameTransform(v['Target Frame'])).invert());
    Object.assign(v[key],tuple(xyz(v[key]).add(delta)));
  }
  scale(){
    return this.camera.isOrthographicCamera?1/state.current.Scale:
      2*Math.tan(this.cam.fov*Math.PI/360)*(state.current.Distance||4)/this.h;
  }
  zoom(factor){
    const v=state.current;
    if(orbitMode(typeOf(v)))v.Distance=clamp(v.Distance*factor,.01,8000);
    else if(typeOf(v)==='TopDownOrtho')v.Scale=clamp(v.Scale/factor,.001,100000);
    else this.translate(new V(0,0,(factor-1)*2).applyQuaternion(this.camera.quaternion));
    this.change();
  }
  motion(dx,dy,e){
    const v=state.current,t=typeOf(v),b=this.drag.button;
    if(b===2&&!e.shiftKey){this.zoom(Math.exp(-dy*.01));return}
    if(b===1||e.shiftKey||t==='TopDownOrtho'&&b===0&&e.ctrlKey){
      const delta=new V(-dx,dy,0).multiplyScalar(this.scale()).applyQuaternion(this.camera.quaternion);
      if(t==='XYOrbit')delta.z=0;
      this.translate(delta);
    }else if(t==='TopDownOrtho')v.Angle+=dx*.005;
    else {
      v.Yaw=(v.Yaw-dx*.005+Math.PI*2)%(Math.PI*2);
      v.Pitch=clamp(v.Pitch+dy*(orbitMode(t)?.005:-.005),-1.5707,1.5707);
    }
    this.change();
  }
  ray(x,y){
    const r=new T.Raycaster();
    r.setFromCamera(new T.Vector2(x*2/this.w-1,1-y*2/this.h),this.camera);
    return r;
  }
  ground(x,y){
    return this.ray(x,y).ray.intersectPlane(new T.Plane(new V(0,0,1),0),new V());
  }
  pick(x,y){
    const r=this.ray(x,y);
    r.params.Points.threshold=Math.max(.01,this.scale()*4);
    r.params.Line.threshold=this.scale()*3;
    let best=null;
    for(const l of state.layers.values()){
      if(!l.enabled||l.data.Selectable===false||l.type==='Grid')continue;
      for(const obj of l.group.children){
        const hit=r.intersectObject(obj,true)[0];
        if(!hit||best&&best.dist<hit.distance)continue;
        const p=hit.object.isPoints?new V().fromBufferAttribute(hit.object.geometry.attributes.position,hit.index).applyMatrix4(hit.object.matrixWorld):hit.point;
        const strength=hit.object.geometry?.attributes?.strength?.getX(hit.index);
        best={p,label:l.data.Name,dist:hit.distance,index:hit.index,strength};
      }
    }
    return best||{p:this.ground(x,y),label:'Grid'};
  }
  pickCloudPoint(x,y){
    const camera=this.camera;
    camera.updateMatrixWorld();
    const projection=camera.projectionMatrix;
    const viewProjection=new T.Matrix4().multiplyMatrices(projection,camera.matrixWorldInverse);
    const clip=new T.Vector4(), local=new V(), modelViewProjection=new T.Matrix4();
    const ratio=this.renderer.getPixelRatio();
    let nearest=Infinity, point=null;
    for(const layer of state.layers.values()){
      if(!layer.cloud||!layer.enabled||!layer.group.visible||layer.data.Selectable===false)continue;
      for(const obj of layer.group.children){
        const {size,pixels,sphere,opacity}=obj.material.uniforms;
        if(!obj.visible||opacity.value<=0)continue;
        const {attributes,drawRange}=obj.geometry;
        modelViewProjection.multiplyMatrices(viewProjection,obj.matrixWorld);
        const end=Math.min(attributes.position.count,drawRange.start+drawRange.count);
        for(let i=drawRange.start;i<end;i++){
          local.fromBufferAttribute(attributes.position,i);
          clip.set(local.x,local.y,local.z,1).applyMatrix4(modelViewProjection);
          const {w}=clip;
          if(w<=0||Math.abs(clip.x)>w||Math.abs(clip.y)>w||Math.abs(clip.z)>w)continue;
          const depth=clip.z/w;
          if(depth>=nearest)continue;
          // Match the point shader's size and circular mask in canvas pixels.
          const diameter=size.value*(pixels.value>0?1:projection.elements[5]*-pixels.value/w);
          const radius=Math.max(1,diameter)/(2*ratio);
          const dx=Math.abs((clip.x/w+1)*this.w/2-x),dy=Math.abs((1-clip.y/w)*this.h/2-y);
          if(dx>radius||dy>radius)continue;
          if((sphere.value>.5||pixels.value>0)&&dx*dx+dy*dy>radius*radius)continue;
          nearest=depth;point=local.clone().applyMatrix4(obj.matrixWorld);
        }
      }
    }
    return point;
  }
  hoverPoint(){
    if(!this.wantsPointHover()||!this.pointHover)return;
    const p=this.pickCloudPoint(...this.pointHover);
    this.canvas.style.cursor=p?publishPointCursor:'default';
    message(p?'<b>Left-Click:</b> Select this point. ['+p.toArray().map(num).join(', ')+']':hints[state.tool],true);
  }
  wantsPointHover(){
    return state.tool==='PublishPoint';
  }
  startPoseEstimate(){
    const form=$('pose3d');
    form.reset();
    const root=new T.Group(),move=new T.Group(),rotate=new T.Group(),orientation=new T.Group();
    for(let i=0;i<3;i++){
      move.add(poseHandle(i,false));rotate.add(poseHandle(i,true));
      const previewAxis=poseHandle(i,false);
      for(const mesh of previewAxis.children)mesh.renderOrder=100;
      orientation.add(previewAxis);
    }
    orientation.scale.setScalar(.63);
    root.add(move,rotate,orientation);
    root.position.copy(this.target);
    const depth=-root.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    if(depth<=this.camera.near||depth>=this.camera.far){
      const direction=this.camera.getWorldDirection(new V());
      root.position.copy(this.camera.position).addScaledVector(direction,
        clamp(depth,this.camera.near*1.1,this.camera.far*.9));
    }
    this.guide.add(root);
    this.poseEstimate={root,orientation,move,rotate,sending:false};
    $('pose3dFrame').textContent=state.global['Fixed Frame'];
    this.writePoseFields(0,root.position.toArray());
    this.writePoseFields(3,[0,0,0]);
    this.setPoseMode('translate');
    form.hidden=false;
    this.sizePoseEstimate();
  }
  setPoseMode(mode){
    const estimate=this.poseEstimate;
    if(!estimate)return;
    const rotating=mode==='rotate';
    estimate.move.visible=!rotating;
    estimate.rotate.visible=rotating;
    this.updatePoseEstimate();
    this.invalidate(true);
  }
  sizePoseEstimate(){
    const root=this.poseEstimate?.root;
    if(!root)return;
    const camera=this.camera;
    const depth=-root.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
    root.visible=depth>camera.near&&depth<camera.far;
    const viewportHeight=camera.isOrthographicCamera?camera.top-camera.bottom:
      2*Math.tan(camera.fov*Math.PI/360)*depth;
    root.scale.setScalar(Math.max(1e-6,viewportHeight*62/this.h));
    root.updateMatrixWorld(true);
  }
  writePoseFields(start,values){
    const fields=$('pose3d').elements;
    values.forEach((value,i)=>{fields[poseFields[start+i]].value=Number(value.toPrecision(12))});
  }
  readPoseEstimate(){
    const fields=$('pose3d').elements;
    return poseFields.map(name=>fields[name].valueAsNumber);
  }
  updatePoseEstimate(){
    const estimate=this.poseEstimate;
    if(!estimate)return;
    const values=this.readPoseEstimate();
    const [x,y,z]=values;
    if([x,y,z].every(Number.isFinite))estimate.root.position.set(x,y,z);
    const [roll,pitch,yaw]=values.slice(3).map(degrees=>degrees*(Math.PI/180));
    if([roll,pitch,yaw].every(Number.isFinite))
      estimate.orientation.quaternion.setFromEuler(new T.Euler(roll,pitch,yaw,'ZYX'));
    estimate.orientation.visible=estimate.rotate.visible||estimate.orientation.quaternion.angleTo(new T.Quaternion())>.001;
    this.sizePoseEstimate();this.invalidate(true);
  }
  pickPoseHandle(x,y){
    const estimate=this.poseEstimate;
    if(!estimate?.root.visible||estimate.sending)return;
    const group=estimate.rotate.visible?estimate.rotate:estimate.move;
    return this.ray(x,y).intersectObject(group,true)[0];
  }
  poseScreen(point){
    const p=point.clone().project(this.camera);
    return new T.Vector2((1+p.x)*this.w/2,(1-p.y)*this.h/2);
  }
  startPoseDrag(hit,e){
    const {root,orientation,rotate}=this.poseEstimate;
    const axis=new V().setComponent(hit.object.userData.poseAxis,1);
    const origin=root.position.clone();
    const rotating=rotate.visible;
    const radial=hit.point.clone().sub(origin);
    radial.addScaledVector(axis,-radial.dot(axis));
    const tangent=rotating?axis.clone().cross(radial):axis.clone().multiplyScalar(root.scale.x);
    const reference=rotating?hit.point:origin;
    const screenVector=this.poseScreen(reference.clone().addScaledVector(tangent,.05))
      .sub(this.poseScreen(reference)).multiplyScalar(20);
    const normal=this.camera.getWorldDirection(new V()).negate();
    const plane=rotating?new T.Plane().setFromNormalAndCoplanarPoint(axis,origin):null;
    const ray=this.ray(e.offsetX,e.offsetY).ray;
    const start=plane&&Math.abs(axis.dot(ray.direction))>.12?ray.intersectPlane(plane,new V()):null;
    this.drag={tool:'PoseHandle',pointerId:e.pointerId,sx:e.offsetX,sy:e.offsetY,
      axis,origin,rotating,plane,start:start?.sub(origin),screenVector,scale:root.scale.x,
      towardCamera:axis.dot(normal)>=0?1:-1,quaternion:orientation.quaternion.clone()};
    this.canvas.style.cursor='grabbing';
  }
  dragPose(x,y){
    const d=this.drag;
    const delta=new T.Vector2(x-d.sx,y-d.sy);
    const length=d.screenVector.lengthSq();
    const amount=length>=16?delta.dot(d.screenVector)/length:-delta.y*d.towardCamera/62;
    if(d.rotating){
      const end=d.start&&this.ray(x,y).ray.intersectPlane(d.plane,new V());
      let angle=amount;
      if(end){
        end.sub(d.origin);
        angle=Math.atan2(d.axis.dot(new V().crossVectors(d.start,end)),d.start.dot(end));
      }
      const q=new T.Quaternion().setFromAxisAngle(d.axis,angle).multiply(d.quaternion);
      const euler=new T.Euler().setFromQuaternion(q,'ZYX');
      this.writePoseFields(3,[euler.x,euler.y,euler.z].map(rad=>rad*180/Math.PI));
    }else{
      this.writePoseFields(0,d.origin.clone().addScaledVector(d.axis,amount*d.scale).toArray());
    }
    this.updatePoseEstimate();
  }
  async publishPoseEstimate(){
    const estimate=this.poseEstimate;
    if(!estimate||estimate.sending)return;
    const values=this.readPoseEstimate();
    if(!values.every(Number.isFinite))return;
    const [x,y,z,roll,pitch,yaw]=values;
    const rad=Math.PI/180;
    estimate.sending=true;
    const button=$('pose3d').querySelector('[type=submit]');
    button.disabled=true;
    try{
      await publish('SetInitialPose3D',new V(x,y,z),yaw*rad,roll*rad,pitch*rad);
      if(this.poseEstimate===estimate){
        const status=$('message').textContent;
        setTool('Interact');message(status);
      }
    }catch(err){
      if(this.poseEstimate===estimate)message(err.message);
    }finally{
      button.disabled=false;estimate.sending=false;
    }
  }
  focus(p){
    if(!p)return;
    if(orbitMode(typeOf(state.current))||this.camera.isOrthographicCamera)this.translate(p.clone().sub(this.target));
    else {
      const n=p.clone().sub(this.camera.position).normalize();
      state.current.Yaw=Math.atan2(n.y,n.x);state.current.Pitch=Math.asin(n.z);
    }
    this.change();
  }
  selectArea(x,y,sx,sy){
    if(Math.hypot(x-sx,y-sy)<4)return [this.pick(x,y)].filter(a=>a.p&&a.label!=='Grid');
    const out=[],p=new V(),minX=Math.min(x,sx),minY=Math.min(y,sy);
    for(const l of state.layers.values()){
      if(!l.enabled||!l.cloud||!l.data.Selectable)continue;
      for(const obj of l.group.children){
        const attr=obj.geometry.attributes.position;
        for(let i=0;i<Math.min(attr.count,obj.geometry.drawRange.count);i++){
          p.fromBufferAttribute(attr,i).applyMatrix4(obj.matrixWorld).project(this.camera);
          const px=(p.x+1)*this.w/2,py=(1-p.y)*this.h/2;
          if(Math.abs(p.z)<=1&&px>=minX&&px<=Math.max(x,sx)&&py>=minY&&py<=Math.max(y,sy))
            out.push({label:l.data.Name,index:i,p:new V().fromBufferAttribute(attr,i).applyMatrix4(obj.matrixWorld),strength:obj.geometry.attributes.strength.getX(i)});
          if(out.length===10000)return out;
        }
      }
    }
    return out;
  }
  drawSelection(){
    clearGroup(this.guide);
    const geo=new T.BufferGeometry().setFromPoints(state.selection.map(s=>s.p));
    this.guide.add(new T.Points(geo,new T.PointsMaterial({size:6,sizeAttenuation:false,color:0xffff00,depthTest:false})));
    renderSelection();
  }
  async clickAction(tool,x,y,e){
    const {sx,sy}=this.drag;
    if(tool==='Select'){
      const hits=this.selectArea(x,y,sx,sy);
      if(e.ctrlKey)state.selection=state.selection.filter(a=>!hits.some(h=>a.index===h.index&&a.label===h.label));
      else state.selection=e.shiftKey?state.selection.concat(hits):hits;
      this.drawSelection();message(state.selection.length+' selected');return;
    }
    if(tool==='SetGoal'||tool==='SetInitialPose'){
      const p=this.ground(sx,sy),q=this.ground(x,y);
      if(!p||!q)return;
      setTool('Interact');
      await publish(tool,p,Math.atan2(q.y-p.y,q.x-p.x));return;
    }
    if(tool==='PublishPoint'){
      const p=this.pickCloudPoint(x,y);
      if(!p){message('No visible point cloud point at the cursor.');return}
      if(toolData(tool)['Single click'])setTool('Interact');
      await publish(tool,p,0);return;
    }
    const {p}=this.pick(x,y);
    if(!p)return;
    if(tool==='FocusCamera'){this.focus(p);setTool('Interact')}
    if(tool==='Measure'){
      if(this.measure.length===2)this.clearGuide();
      this.measure.push(p);
      const geo=new T.BufferGeometry().setFromPoints(this.measure);
      this.guide.add(new T.Points(geo,new T.PointsMaterial({color:0xffff00,depthTest:false,sizeAttenuation:false,size:6})));
      if(this.measure.length===2){
        const line=new T.Line(geo,new T.LineBasicMaterial({color:0xffff00,depthTest:false}));
        line.renderOrder=99;this.guide.add(line);
        message('Distance: '+this.measure[0].distanceTo(p).toFixed(4)+' m');
      }else message('Click on the second point.');
    }
  }
  events(){
    const c=this.canvas;c.tabIndex=0;
    $('pose3d').oninput=()=>this.updatePoseEstimate();
    $('pose3dMode').onchange=e=>this.setPoseMode(e.target.value);
    $('pose3d').onsubmit=e=>{e.preventDefault();this.publishPoseEstimate()};
    $('cancelPose3d').onclick=()=>setTool('Interact');
    for(const event of ['pointerdown','pointerup','pointermove'])c.addEventListener(event,()=>{
      if(this.drag||event!=='pointermove')this.invalidate(true);
    });
    c.oncontextmenu=e=>e.preventDefault();
    c.onpointerenter=()=>{if(!this.poseEstimate&&this.measure.length!==2)message(hints[state.tool]||hints.Interact,true)};
    c.onpointerdown=e=>{
      if(this.drag||e.button>2)return;
      c.focus();c.setPointerCapture(e.pointerId);
      const hit=e.button===0&&!e.altKey&&this.pickPoseHandle(e.offsetX,e.offsetY);
      if(hit){
        this.startPoseDrag(hit,e);
        e.preventDefault();return;
      }
      const tool=e.altKey||state.tool==='SetInitialPose3D'?'MoveCamera':state.tool;
      if(e.button===2&&tool==='Measure'){this.clearGuide();return}
      this.drag={button:e.button,sx:e.offsetX,sy:e.offsetY,x:e.offsetX,y:e.offsetY,
        tool:e.button===0?tool:'MoveCamera'};
      this.focal.visible=orbitMode(typeOf(state.current))&&['Interact','MoveCamera'].includes(this.drag.tool);
      if(['SetInitialPose','SetGoal'].includes(this.drag.tool)){
        const p=this.ground(e.offsetX,e.offsetY);
        if(p){this.clearGuide();this.goal=arrow(0x00ff00);this.goal.position.copy(p);this.goal.scale.setScalar(2);this.guide.add(this.goal)}
      }
      e.preventDefault();
    };
    c.onpointerleave=()=>{
      this.pointHover=null;
      if(this.wantsPointHover()){
        c.style.cursor='default';message(hints[state.tool]);
      }
    };
    c.onpointermove=e=>{
      if(this.wantsPointHover()&&(!this.drag||this.drag.tool===state.tool)){
        this.pointHover=[e.offsetX,e.offsetY];
        if(!this.pointHoverFrame)this.pointHoverFrame=requestAnimationFrame(()=>{
          this.pointHoverFrame=0;this.hoverPoint();
        });
      }
      if(this.poseEstimate&&!this.drag)
        c.style.cursor=!e.altKey&&this.pickPoseHandle(e.offsetX,e.offsetY)?'grab':'default';
      if(this.drag?.tool==='PoseHandle'){
        if(this.drag.pointerId===e.pointerId)this.dragPose(e.offsetX,e.offsetY);
        return;
      }
      const d=this.drag;if(!d)return;
      const {offsetX:x,offsetY:y}=e;
      if(d.tool==='MoveCamera'||d.tool==='Interact')this.motion(x-d.x,y-d.y,e);
      else if(d.tool==='Select'){
        const box=$('rubber');box.hidden=false;
        Object.assign(box.style,{left:Math.min(x,d.sx)+'px',top:Math.min(y,d.sy)+'px',width:Math.abs(x-d.sx)+'px',height:Math.abs(y-d.sy)+'px'});
      }else if(this.goal){
        const p=this.ground(x,y),o=this.goal.position;if(p)this.goal.rotation.z=Math.atan2(p.y-o.y,p.x-o.x);
      }
      d.x=x;d.y=y;
    };
    c.onpointerup=e=>{
      if(!this.drag)return;
      const t=this.drag.tool;
      if(t==='PoseHandle'){
        if(this.drag.pointerId!==e.pointerId)return;
        c.style.cursor=this.pickPoseHandle(e.offsetX,e.offsetY)?'grab':'default';
      }else if(!['Interact','MoveCamera'].includes(t))this.clickAction(t,e.offsetX,e.offsetY,e).catch(err=>message(err.message));
      this.drag=null;this.focal.visible=false;$('rubber').hidden=true;
    };
    c.onlostpointercapture=e=>{
      if(this.drag?.tool!=='PoseHandle'||this.drag.pointerId!==e.pointerId)return;
      this.drag=null;c.style.cursor='default';
    };
    c.onpointercancel=e=>{
      if(this.drag?.tool==='PoseHandle'&&this.drag.pointerId!==e.pointerId)return;
      this.drag=null;this.focal.visible=false;
      if(this.poseEstimate)c.style.cursor='default';
      else this.clearGuide();
    };
    c.onwheel=e=>{e.preventDefault();if(this.drag?.tool!=='PoseHandle')this.zoom(Math.exp(clamp(e.deltaY,-400,400)*.0015))};
    c.ondblclick=e=>{if(['Interact','MoveCamera'].includes(state.tool))this.focus(this.pick(e.offsetX,e.offsetY).p)};
    window.addEventListener('keyup',e=>this.downKeys.delete(e.key.toLowerCase()));
    window.addEventListener('blur',()=>this.downKeys.clear());
  }
}
