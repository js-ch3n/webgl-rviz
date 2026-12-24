'use strict';
// Native .rviz property names are the model, including nested display groups.
const specs={
  Axes:[],GaussianSplat:[],Grid:[],Group:[],TF:[],
  GridCells:['nav_msgs/GridCells'],Image:['sensor_msgs/Image','sensor_msgs/CompressedImage'],LaserScan:['sensor_msgs/LaserScan'],
  Map:['nav_msgs/OccupancyGrid'],Marker:['visualization_msgs/Marker'],MarkerArray:['visualization_msgs/MarkerArray'],
  Odometry:['nav_msgs/Odometry'],Path:['nav_msgs/Path'],PointCloud:['sensor_msgs/PointCloud'],
  PointCloud2:['sensor_msgs/PointCloud2'],PointStamped:['geometry_msgs/PointStamped'],
  Polygon:['geometry_msgs/PolygonStamped'],Pose:['geometry_msgs/PoseStamped'],PoseArray:['geometry_msgs/PoseArray'],
  PoseWithCovariance:['geometry_msgs/PoseWithCovarianceStamped']
};
const kindFor=topic=>Object.keys(specs).find(k=>specs[k].includes(topic.type));
const textHelp={
  'Fixed Frame':'Frame into which all data is transformed before being displayed.',
  'Background Color':'Background color of the 3D view.',
  'Frame Rate':'The amount of frames to render per second.',
  'Default Light':'Enable the default light source.',
  'Grid':'Displays a grid along the ground plane, centered at the origin of the reference frame.',
  'PointCloud2':'Displays a point cloud from a sensor_msgs::PointCloud2 message as points in the world, drawn as points, billboards, or cubes.',
  'Decay Time':'Duration, in seconds, to keep each incoming message. A value of 0 means only show the latest message.',
  'Cell Size':'The length, in meters, of the side of each cell.',
  'Topic':'Topic to subscribe to.',
  'Reference Frame':'The frame in which to draw this display.',
  'Axes':'Displays a set of axes, representing the XYZ axes of the reference frame.',
  'TF':'Displays the coordinate transform tree.',
  'Group':'A group of displays.',
  GaussianSplat:'Renders a local 3D Gaussian Splatting PLY in the scene.',
  'Odometry':'Displays the position and orientation of an object from a nav_msgs::Odometry message.',
  'Path':'Displays a path from a nav_msgs::Path message.',
  'LaserScan':'Displays data from a sensor_msgs::LaserScan message as a point cloud.',
  'Map':'Displays an occupancy grid on the ground plane.',
  'Style':'Rendering style to use for each point.',
  'Selectable':'Whether points in this display are selectable.',
  'Alpha':'Amount of transparency to apply. 0 is fully transparent and 1 is fully opaque.'
};
function makeData(type,name=type,topic=''){
  const d={Class:(type==='GaussianSplat'?'webgl_rviz/':'rviz/')+type,Name:name,Enabled:true,Value:true};
  if(specs[type]?.length)Object.assign(d,{[topicKey(type)]:topic,Unreliable:false,'Queue Size':10});
  const color='255; 255; 255';
  const props={
    Grid:{'Reference Frame':fixed,'Plane Cell Count':10,'Normal Cell Count':0,'Cell Size':1,
      'Line Style':{Value:'Lines','Line Width':.03},Color:'160; 160; 164',Alpha:.5,Plane:'XY',Offset:tuple(new V())},
    Axes:{'Reference Frame':fixed,Length:1,Radius:.1},Group:{Displays:[]},
    GaussianSplat:{'Reference Frame':fixed,Position:tuple(new V()),'Rotation (°)':tuple(new V()),Scale:1},
    TF:{'Show Names':true,'Show Axes':true,'Marker Scale':1},
    Odometry:{'Position Tolerance':.1,'Angle Tolerance':.1,Keep:100,Shape:{Value:'Arrow',Color:'255; 25; 0',Alpha:1,
      'Axes Length':1,'Axes Radius':.1,'Shaft Length':.8,'Shaft Radius':.05,'Head Length':.2,'Head Radius':.1}},
    Path:{'Line Style':'Lines','Line Width':.03,Color:'25; 255; 0',Alpha:1,'Buffer Length':1,Offset:tuple(new V()),
      'Pose Style':'None',Length:.3,Radius:.03,'Pose Color':'255; 85; 255',
      'Shaft Length':.1,'Shaft Diameter':.1,'Head Length':.2,'Head Diameter':.3},
    Pose:{Shape:{Value:'Arrow',Color:'255; 25; 0','Axes Length':1,'Axes Radius':.1}},
    PoseArray:{Color:'255; 25; 0','Arrow Length':.3},
    PointStamped:{Color:'204; 41; 204',Alpha:1,Radius:.2,'History Length':1},
    Polygon:{Color:'25; 255; 0',Alpha:1},Map:{Alpha:.7},GridCells:{Color:'25; 255; 0',Alpha:1}
  };
  if(type==='PoseWithCovariance')Object.assign(d,props.Pose);
  if(cloudTypes.includes(type))Object.assign(d,{
    Selectable:true,Style:'Flat Squares','Size (m)':.01,'Size (Pixels)':3,Alpha:1,'Decay Time':0,
    'Position Transformer':'XYZ','Color Transformer':'Intensity',Color:color,Axis:'Z','Channel Name':'intensity',
    'Use rainbow':true,'Invert Rainbow':false,'Autocompute Intensity Bounds':true,
    'Min Intensity':0,'Max Intensity':4096,'Min Color':'0; 0; 0','Max Color':color,
    'Autocompute Value Bounds':{Value:true,'Min Value':-10,'Max Value':10},'Use Fixed Frame':true
  });
  return Object.assign(d,props[type]||{});
}
const attrHelp=data=>textHelp[typeOf(data)]||'Displays '+(specs[typeOf(data)]?.[0]||data.Name)+' messages.';
const num=n=>Number.isFinite(n)?String(Number(n.toPrecision(6))):'0';
const fmt=v=>typeof v==='number'?num(v):v&&typeof v==='object'?
  (v.Value!==undefined?fmt(v.Value):[v.X,v.Y,v.Z].map(num).join('; ')):String(v??'');
const expanded=new WeakMap();
function isOpen(obj,key,initial=false){
  return expanded.get(obj)?.get(key)??initial;
}
function expand(obj,key,on){
  if(!expanded.has(obj))expanded.set(obj,new Map());
  expanded.get(obj).set(key,on);
}
function refreshValues(id){
  for(const row of $(id).querySelectorAll('.item'))if(row.update&&!row.querySelector('.edit'))row.update();
}
function renderTree(id,fn){
  const root=$(id),offset=root.scrollTop;
  root.replaceChildren();fn(root);root.scrollTop=offset;
}
function redrawTree(root){
  ({displayTree:renderDisplays,viewTree:renderViews,toolTree:renderTools,selectedTree:renderSelection})[root.id]?.();
}
function highlight(root,el,title,info){
  for(const other of root.querySelectorAll('.selected,.passive'))other.classList.remove('selected','passive');
  el.classList.add('selected');
  if(root.id==='displayTree'){
    $('description').innerHTML='<strong>'+esc(title)+'</strong>'+esc(info||'');
  }
}
function row(root,depth,title,opt={}){
  const el=document.createElement('div');el.className='item '+(opt.cls||'');el.style.setProperty('--depth',depth);
  if(opt.bold)el.style.fontWeight='bold';
  const name=document.createElement('div');name.className='name';
  const val=document.createElement('div');val.className='val';
  el.append(name,val);
  if(opt.branch||opt.icon){
    const twist=document.createElement('div');twist.className='twist';
    if(opt.branch){
      twist.classList.add(opt.open?'open':'folded');
      twist.onclick=e=>{e.stopPropagation();opt.branch()};
      name.ondblclick=e=>{if(e.target!==twist)opt.branch()};
    }
    name.append(twist);
    if(opt.icon)name.insertAdjacentHTML('beforeend',icon(opt.icon));
  }else name.classList.add('plain');
  const caption=document.createElement('span');
  caption.textContent=title;name.title=title;name.append(caption);
  val.innerHTML='<span></span>';val.firstElementChild.textContent=opt.text??'';
  if(opt.value!==undefined)val.title=String(opt.value);
  el.onclick=e=>{
    highlight(root,el,title,opt.help||textHelp[title]);
    if(root.id==='displayTree')selectDisplay(opt.owner||null);
    if(opt.click)opt.click(e);
  };
  if(opt.dbl)el.ondblclick=opt.dbl;
  if(opt.selected)el.classList.add('selected');
  root.append(el);
  return {el,name,val,caption};
}
function checkbox(value,fn,label){
  const box=document.createElement('input');box.type='checkbox';box.checked=value;box.setAttribute('aria-label',label);
  box.onchange=()=>fn(box.checked);return box;
}
function property(root,depth,obj,key,owner,opt={}){
  const nested=obj[key]&&typeof obj[key]==='object';
  const branch=nested&&!(key==='Autocompute Value Bounds'&&obj[key].Value);
  const hash=key+'-property',open=branch&&isOpen(obj,hash);
  const toggle=branch?()=>{expand(obj,hash,!open);redrawTree(root)}:null;
  const {el,val}=row(root,depth,opt.title||key,{owner,branch:toggle,open,cls:opt.cls,help:opt.help});
  const source=()=>obj[key],get=()=>nested&&'Value' in source()?source().Value:source();
  const onChange=()=>{
    view.invalidate(true);
    if(root.id==='displayTree'){
      if(obj===state.global){
        if(key==='Fixed Frame'){state.global[key]=String(obj[key]).trim().replace(/^\/+/,'')||'map';resetScene()}
      }else if(owner){
        const l=state.layers.get(owner);
        if(l){
          if(l.type==='GaussianSplat')l.updateTF();
          else if(l.type==='Path'&&!['Topic','Queue Size','Unreliable'].includes(key))l.stylePath();
          else if(l.cloud&&!['Topic','Queue Size','Unreliable'].includes(key))l.style();
          else {l.reset();state.revision++}
        }
      }
    }else if(root.id==='viewTree')view.change();
    state.modified=true;
    if(opt.change)opt.change();
    if(opt.rebuild||nested||['Style','Color Transformer','Topic','Marker Topic','Shape','Reference Frame'].includes(key))redrawTree(root);
    if(el.isConnected)el.update();
    refreshValues(root.id);
  };
  const set=v=>{
    if(nested&&'Value' in source())source().Value=v;
    else if(nested)Object.assign(source(),v);
    else obj[key]=v;
    onChange();
  };
  el.update=()=>{
    const v=get(),text=fmt(v);
    if(el.old===text&&val.childNodes.length&&!val.querySelector('.editor'))return;
    el.old=text;val.replaceChildren();val.title=text;
    if(typeof v==='boolean'){
      const box=checkbox(v,set,key);box.disabled=!!opt.readOnly;val.append(box);return;
    }
    if(opt.color){
      const sw=document.createElement('div');sw.className='swatch';
      sw.style.background='#'+rgb(v).getHexString();
      const input=document.createElement('input');input.type='color';input.value='#'+rgb(v).getHexString();
      input.onchange=()=>set(new T.Color(input.value).toArray().map(n=>Math.round(n*255)).join('; '));
      sw.append(input);sw.onclick=e=>e.stopPropagation();val.append(sw);
    }
    const span=document.createElement('span');span.textContent=text;val.append(span);
  };
  el.update();
  if(!opt.readOnly&&typeof get()!=='boolean')val.onclick=e=>{
    if(val.classList.contains('edit')||e.target.closest('.swatch'))return;
    if(state.finishEdit)state.finishEdit();
    const v=get(),opts=typeof opt.choices==='function'?opt.choices():opt.choices;
    const list=!!opts&&!opt.free;
    let input=document.createElement(list?'select':'input');input.className='editor';input.setAttribute('aria-label',opt.title||key);
    val.classList.add('edit');val.replaceChildren(input);
    if(opts){
      const choices=[...new Set([...(opt.free||v===''?[]:[v]),...opts])];
      if(list){
        for(const choice of choices)input.add(new Option(choice,choice));
        if(opt.custom)input.add(new Option('Enter frame…',''));
      }
      else{
        const dl=document.createElement('datalist');dl.id='current-choices';input.setAttribute('list',dl.id);
        for(const choice of choices)dl.append(new Option(choice,choice));
        val.append(dl);
      }
    }
    const original=fmt(v);input.value=original;
    let finished=false;
    const done=(cancel=false)=>{
      if(finished)return;
      finished=true;state.finishEdit=null;
      const str=input.value.trim();
      val.classList.remove('edit');delete el.old;
      if(!cancel&&str!==original){
        let value=str;
        if(typeof v==='number'){
          value=Number(str);
          if(!Number.isFinite(value)||!str)value=v;
          value=clamp(value,opt.min??-1e8,opt.max??1e8);
          if(opt.int)value=Math.round(value);
        }else if(typeof v==='object'||opt.color){
          const a=str.split(/[;,\s]+/).map(Number);
          value=a.length!==3||!a.every(Number.isFinite)?v:opt.color?a.map(n=>clamp(Math.round(n),0,255)).join('; '):tuple(new V(...a));
        }
        set(value);
      }else el.update();
    };
    state.finishEdit=()=>done();
    const bind=()=>{
      input.onblur=()=>done();
      input.onkeydown=ev=>{ev.stopPropagation();if(ev.key==='Enter'&&input.tagName!=='SELECT')done();if(ev.key==='Escape')done(true)};
    };
    bind();
    if(opts)input.onchange=()=>{
      if(!list||!opt.custom||input.value!==''){done();return}
      const select=input;
      select.onblur=null;
      input=document.createElement('input');
      input.className='editor';input.setAttribute('aria-label',opt.title||key);input.value=original;
      select.replaceWith(input);bind();input.focus();input.select();
    };
    input.focus();if(!list)input.select();
    if(list&&e.isTrusted)try{input.showPicker()}catch(_){}
  };
  if(nested&&open){
    for(const k of Object.keys(source()))if(k!=='Value'){
      if(key==='Autocompute Value Bounds'&&source().Value)continue;
      if(key==='Shape'&&(source().Value==='Axes')!==k.startsWith('Axes'))continue;
      property(root,depth+1,source(),k,owner,{color:k==='Color',rebuild:key==='Shape'});
    }
  }
  return el;
}
function frameOptions(){return [state.global['Fixed Frame'],...state.tfFrames]}
const frameSpec={choices:()=>[fixed,...frameOptions()],custom:true};
function displayFields(root,d,depth){
  const prop=(k,opt={})=>property(root,depth,d,k,d,opt);
  const type=typeOf(d);
  if(specs[type]?.length){
    const key=topicKey(type);
    prop(key,{free:true,choices:()=>state.topics.filter(t=>specs[type].includes(t.type)).map(t=>t.name)});
    if(!['Marker','MarkerArray','Map','Image'].includes(type))prop('Unreliable',{readOnly:true,help:'Browser bridge uses TCPROS.'});
    if(!['Map','Odometry','MarkerArray'].includes(type))prop('Queue Size',{int:true,min:1});
  }
  const alpha={min:0,max:1},positive={min:.00001},integer={int:true,min:1};
  if(cloudTypes.includes(type)){
    prop('Selectable');prop('Style',{choices:['Points','Squares','Flat Squares','Spheres','Boxes']});
    prop(d.Style==='Points'?'Size (Pixels)':'Size (m)',positive);
    prop('Alpha',alpha);prop('Decay Time',{min:0});
    prop('Position Transformer',{choices:['XYZ']});
    prop('Color Transformer',{choices:['AxisColor','FlatColor','Intensity','RGB8']});
    switch(d['Color Transformer']){
      case 'Intensity':
        prop('Channel Name',{choices:['intensity','x','y','z']});
        prop('Use rainbow',{rebuild:true});
        prop('Invert Rainbow');prop('Min Color',{color:true});prop('Max Color',{color:true});
        prop('Autocompute Intensity Bounds',{rebuild:true});
        prop('Min Intensity',{readOnly:d['Autocompute Intensity Bounds']});
        prop('Max Intensity',{readOnly:d['Autocompute Intensity Bounds']});
        break;
      case 'FlatColor':prop('Color',{color:true});break;
      case 'AxisColor':prop('Axis',{choices:['X','Y','Z']});prop('Autocompute Value Bounds',{rebuild:true});prop('Use Fixed Frame');break;
    }
  }else switch(type){
    case 'GaussianSplat': {
      const layer=state.layers.get(d);
      const {val}=row(root,depth,'PLY File',{owner:d});
      const choose=document.createElement('button');
      choose.type='button';
      choose.textContent='Choose PLY…';
      const file=document.createElement('input');
      file.type='file';file.accept='.ply';file.hidden=true;
      file.setAttribute('aria-label','Gaussian Splat PLY');
      choose.onclick=()=>file.click();
      file.onchange=()=>{if(file.files.length)layer.load(file.files[0]);file.value=''};
      const status=document.createElement('span');
      status.textContent=layer.loading?'Loading '+layer.filename+'…':
        layer.loadedFile?layer.loadedFile+' ('+layer.count.toLocaleString()+')':'';
      status.title=layer.loadError||status.textContent;
      val.replaceChildren(choose,file,status);
      prop('Reference Frame',frameSpec);prop('Position');prop('Rotation (°)',{help:'Roll, pitch and yaw in degrees.'});
      prop('Scale',positive);
      break;
    }
    case 'Grid':
      prop('Reference Frame',frameSpec);prop('Plane Cell Count',{...integer,max:1000});prop('Normal Cell Count',{min:0,int:true,max:100});
      prop('Cell Size',positive);prop('Line Style',{choices:['Lines','Billboards']});prop('Color',{color:true});prop('Alpha',alpha);
      prop('Plane',{choices:['XY','XZ','YZ']});prop('Offset');break;
    case 'Axes':prop('Reference Frame',frameSpec);prop('Length',positive);prop('Radius',positive);break;
    case 'TF':prop('Show Names');prop('Show Axes');prop('Marker Scale',positive);break;
    case 'Map':prop('Alpha',alpha);break;
    case 'Odometry':
      prop('Position Tolerance',{min:0});prop('Angle Tolerance',{min:0});prop('Keep',{min:0,int:true});
      prop('Shape',{choices:['Arrow','Axes']});break;
    case 'Pose':case 'PoseWithCovariance':prop('Shape',{choices:['Arrow','Axes']});break;
    case 'PoseArray':prop('Color',{color:true});prop('Arrow Length',positive);break;
    case 'Path':
      prop('Line Style',{choices:['Lines','Billboards'],rebuild:true});
      if(d['Line Style']==='Billboards')prop('Line Width',{min:.001});
      prop('Color',{color:true});prop('Alpha',alpha);prop('Buffer Length',integer);prop('Offset');
      prop('Pose Style',{choices:['None','Axes','Arrows'],rebuild:true});
      if(d['Pose Style']==='Axes'){
        prop('Length',{min:0});prop('Radius',{min:0});
      }
      if(d['Pose Style']==='Arrows'){
        prop('Pose Color',{color:true});
        for(const key of ['Shaft Length','Shaft Diameter','Head Length','Head Diameter'])prop(key,{min:0});
      }
      break;
    case 'PointStamped':prop('Color',{color:true});prop('Alpha',alpha);prop('Radius',positive);prop('History Length',integer);break;
    case 'GridCells':case 'Polygon':prop('Color',{color:true});prop('Alpha',alpha);break;
  }
}
function selectDisplay(d){
  state.selected=d;
  for(const k of ['duplicate','remove','rename'])$(k).disabled=!d;
}
function renderDisplays(){
  renderTree('displayTree',root=>{
    const g=state.global,open=isOpen(g,'global',true);
    row(root,0,'Global Options',{open,icon:'options',branch:()=>{expand(g,'global',!open);renderDisplays()}});
    if(open){
      property(root,1,g,'Fixed Frame',null,{choices:frameOptions,custom:true});
      property(root,1,g,'Background Color',null,{color:true});
      property(root,1,g,'Frame Rate',null,{min:1,int:true,max:240});
      property(root,1,g,'Default Light',null);
    }
    const warning=state.tfFrames.length===0,ok=state.tfFrames.includes(g['Fixed Frame']);
    const status=ok?'Ok':warning?'Warn':'Error',cls=ok?'':warning?'warn':'error',ico=ok?'ok':warning?'warning':'error';
    const expandedStatus=isOpen(g,'status',true);
    row(root,0,'Global Status: '+status,{icon:ico,cls,open:expandedStatus,branch:()=>{expand(g,'status',!expandedStatus);renderDisplays()}});
    if(expandedStatus)row(root,1,'Fixed Frame',{icon:ico,cls,text:ok?'OK':warning?'No TF data':'Unknown frame '+g['Fixed Frame']});
    function display(d,depth){
      const type=typeOf(d),open=isOpen(d,'open'),layer=state.layers.get(d),s=layer?.stats||{};
      const problem=layer?.enabled&&(s.error||(!specs[type]?'Unsupported display class: '+d.Class:''));
      const warn=!problem&&layer?.enabled&&(specs[type]?.length||type==='GaussianSplat')&&!s.received;
      const ico=problem?'error':warn?'warning':'ok',cls=problem?'error':warn?'warn':'';
      const toggle=()=>{expand(d,'open',!open);renderDisplays()};
      const {el,val}=row(root,depth,d.Name,{icon:problem||warn?ico:type,branch:toggle,open,owner:d,help:attrHelp(d),cls:'display '+cls,selected:d===state.selected});
      el.dataset.display=d.Name;
      val.replaceChildren(checkbox(d.Enabled,b=>{d.Value=d.Enabled=b;state.modified=true;syncLayers();renderDisplays()},d.Name));
      el.oncontextmenu=e=>{
        e.preventDefault();selectDisplay(d);renderDisplays();
        menuAt(e.clientX,e.clientY,[['Duplicate',duplicate],['Remove',removeDisplay],['Rename',renameDisplay]]);
      };
      if(!open)return;
      if(type==='Group'){for(const child of d.Displays)display(child,depth+1);return}
      if(layer?.enabled){
        const statusOpen=isOpen(d,'status');
        row(root,depth+1,'Status: '+(problem?'Error':warn?'Warn':'Ok'),{owner:d,icon:ico,cls,open:statusOpen,
          branch:()=>{expand(d,'status',!statusOpen);renderDisplays()}});
        if(statusOpen){
          const {el,val}=row(root,depth+2,type==='GaussianSplat'?'PLY File':specs[type]?.length?'Topic':'Transform',{icon:ico,cls,owner:d});
          el.update=()=>{val.firstChild.textContent=val.title=problem||(type==='GaussianSplat'?(layer.loading?'Loading…':warn?'Choose a PLY file':'OK'):
            warn?'No messages received':layer.stats.received?layer.stats.received+' messages received':'OK')};
          el.update();
          if(problem)el.onclick=()=>{$('description').textContent=problem};
        }
      }
      displayFields(root,d,depth+1);
    }
    for(const d of state.displays)display(d,0);
  });
}
function renderViews(){
  renderTree('viewTree',root=>{
    const v=state.current,t=typeOf(v),open=isOpen(v,'open',true);
    row(root,0,'Current View',{bold:true,open,branch:()=>{expand(v,'open',!open);renderViews()},text:t+' (rviz)',click:()=>state.savedIndex=-1});
    const prop=(k,opt)=>property(root,1,v,k,null,opt);
    if(open){
      prop('Near Clip Distance',{min:.0001,max:1000});
      if(orbitMode(t))prop('Invert Z Axis');
      prop('Target Frame',frameSpec);
      if(orbitMode(t)){
        prop('Distance',{min:.001});prop('Focal Shape Size',{min:.001});prop('Focal Shape Fixed Size');
        prop('Yaw');prop('Pitch',{min:-1.5707,max:1.5707});prop('Field of View',{min:.01,max:3.13});prop('Focal Point');
      }else if(t==='TopDownOrtho'){
        prop('Scale',{min:.001});prop('Angle');prop('X');prop('Y');
      }else{prop('Position');prop('Yaw');prop('Pitch');prop('Roll');prop('Field of View',{min:.01,max:3.13})}
    }
    state.saved.forEach((b,i)=>{
      row(root,0,b.Name,{text:typeOf(b)+' (rviz)',selected:i===state.savedIndex,bold:true,
        click:()=>state.savedIndex=i,dbl:()=>applyView(structuredClone(b))});
    });
  });
}
function renderTools(){
  renderTree('toolTree',root=>{
    for(const tool of state.tools){
      const t=typeOf(tool),keys=Object.keys(tool).filter(k=>k!=='Class'&&typeof tool[k]!=='object');
      if(!keys.length)continue;
      const open=isOpen(tool,'open',true);
      row(root,0,names[t]||t,{icon:t,open,branch:()=>{expand(tool,'open',!open);renderTools()}});
      if(open)for(const k of keys)property(root,1,tool,k,null,{min:0});
    }
  });
}
function renderSelection(){
  renderTree('selectedTree',root=>{
    for(const hit of state.selection.slice(0,100)){
      const idx=hit.index===undefined?'':'Point '+hit.index+' ';
      const open=isOpen(hit,'open',true);
      row(root,0,idx+'['+hit.label+']',{open,branch:()=>{expand(hit,'open',!open);renderSelection()}});
      if(open){
        row(root,1,'Position',{text:fmt(tuple(hit.p))});
        if(hit.strength!==undefined)row(root,1,'intensity',{text:num(hit.strength)});
      }
    }
    if(state.selection.length>100)row(root,0,state.selection.length+' selected');
  });
}
