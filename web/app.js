'use strict';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fallbacks={Interact:'☝',MoveCamera:'✥',Select:'⬚',FocusCamera:'⊕',Measure:'⚊',SetInitialPose:'↗',SetGoal:'↗',
  PublishPoint:'●',Displays:'▣',Views:'◀',Time:'◷',Grid:'◇',options:'⚙',warning:'!',error:'⊖',ok:'✓',plus:'✚',minus:'−',visibility:'◉',package:'▣'};
function icon(k){return '<img class="icon" draggable="false" alt="" data-id="'+esc(k)+'" src="/resources/'+encodeURIComponent(k)+'">'}
document.addEventListener('error',e=>{
  const img=e.target;
  if(img.tagName!=='IMG'||!img.dataset.id)return;
  const b=document.createElement('span');b.className='fallback';b.textContent=fallbacks[img.dataset.id]||'◈';img.replaceWith(b);
},true);
function makeTool(t){
  return {Class:'rviz/'+t,...({
    Interact:{'Hide Inactive Objects':true},SetInitialPose:{Topic:'/initialpose','X std deviation':.5,'Y std deviation':.5,'Theta std deviation':.261799},
    SetInitialPose3D:{Topic:'/initialpose','X std deviation':.5,'Y std deviation':.5,'Z std deviation':.5,
      'Roll std deviation':.261799,'Pitch std deviation':.261799,'Theta std deviation':.261799},
    SetGoal:{Topic:'/move_base_simple/goal'},PublishPoint:{Topic:'/clicked_point','Single click':true}
  })[t]};
}
const toolData=t=>state.tools.find(o=>typeOf(o)===t)||makeTool(t);
const defaults=()=>({'Fixed Frame':'map','Background Color':'48; 48; 48','Frame Rate':30,'Default Light':true});
const state={
  global:defaults(),displays:[makeData('Grid')],tools:Object.keys(names).map(makeTool),tool:'Interact',
  layers:new Map(),selection:[],saved:[],savedIndex:-1,current:defaultView(),selected:null,
  master:false,ros:0,wall:0,boot:'',revision:0,frames:[],tfFrames:[],topics:[],transforms:{},paused:false,
  modified:false,fileName:'default.rviz',config:{},collapsed:{left:false,right:false},syncSource:''
};
const view=new Viewer();
const statusHint='RViz is ready.';
function visit(list,fn,active=true){
  for(const d of list){
    const enabled=active&&!!d.Enabled;fn(d,enabled,list);
    if(Array.isArray(d.Displays))visit(d.Displays,fn,enabled);
  }
}
function syncLayers(){
  view.invalidate(true);
  const kept=new Set();
  visit(state.displays,(d,enabled)=>{
    if(typeOf(d)==='Group')return;
    kept.add(d);
    if(!state.layers.has(d))state.layers.set(d,typeOf(d)==='GaussianSplat'?new GaussianDisplay(d):new Display(d));
    const l=state.layers.get(d);
    if(enabled!==l.enabled)l.reset();
    l.enabled=l.group.visible=enabled;
    if(l.dock){l.dock.hidden=!enabled;l.dock.querySelector('span').textContent=d.Name}
  });
  for(const [d,l] of state.layers)if(!kept.has(d)){l.destroy();state.layers.delete(d)}
  state.revision++;updateSync();docks();
}
function refreshAll(){
  syncLayers();selectDisplay(null);renderDisplays();renderViews();renderTools();renderSelection();toolbar();
}
function siblings(d){
  let found=state.displays;
  visit(state.displays,(o,_,list)=>{if(o===d)found=list});
  return found;
}
function unique(name,list){
  let i=1,s=name;
  while(list.some(d=>d.Name===s))s=name+(++i);
  return s;
}
function insert(d,list){
  list.push(d);expand(d,'open',true);state.modified=true;
  selectDisplay(d);syncLayers();renderDisplays();
  $('displayTree').querySelector('.selected')?.scrollIntoView({block:'nearest'});
}
function duplicate(){
  if(!state.selected)return;
  const d=structuredClone(state.selected),list=siblings(state.selected);d.Name=unique(d.Name,list);insert(d,list);
}
function removeDisplay(){
  if(!state.selected)return;
  const list=siblings(state.selected);list.splice(list.indexOf(state.selected),1);
  selectDisplay(null);state.modified=true;syncLayers();renderDisplays();$('description').textContent='';
}
function renameDisplay(){
  const d=state.selected;
  if(d)ask('Rename Display',d.Name,name=>{d.Name=name;state.modified=true;syncLayers();renderDisplays()});
}
const dialog=$('dialog');
function modal(html,cls=''){
  hideMenu();if(dialog.open)dialog.close();
  dialog.className=cls;dialog.innerHTML=html;dialog.showModal();
  const cancel=$('cancel');if(cancel)cancel.onclick=()=>dialog.close();
}
const buttons=()=>'<div class="dialogButtons"><button class="default" id="accept">OK</button><button id="cancel">Cancel</button></div>';
function ask(title,value,ok){
  modal('<h3>'+esc(title)+'</h3><input id="entry" aria-label="'+esc(title)+'">'+buttons());
  const entry=$('entry');entry.value=value;entry.focus();entry.select();
  $('accept').onclick=()=>{const val=entry.value.trim();if(val){dialog.close();ok(val)}};
  entry.onkeydown=e=>{if(e.key==='Enter')$('accept').click()};
}
function notice(title,msg){
  modal('<h3>'+esc(title)+'</h3><div style="max-width:450px;white-space:pre-wrap">'+esc(msg)+'</div><div class="dialogButtons"><button id="cancel">OK</button></div>');
}
function addDialog(){
  const group=typeOf(state.selected||{})==='Group'?state.selected:null;
  const parent=group?group.Displays:state.displays;
  modal(`<fieldset><div class="tabs"><button id="byType" class="active">By display type</button><button id="byTopic">By topic</button></div>
    <div id="topicTree"></div><label id="addOptions" hidden><input type="checkbox" id="showAll">Show unvisualizable topics</label>
    <div class="caption">Description:</div><div id="addDescription"></div></fieldset>
    <fieldset><legend>Display Name</legend><input id="displayName" aria-label="Display Name"></fieldset>`+buttons(),'addDialog');
  let topicTab=false,choice;
  const fill=()=>{
    const root=$('topicTree');root.replaceChildren();choice=null;$('accept').disabled=true;
    $('displayName').value='';$('addDescription').textContent='';
    $('byType').classList.toggle('active',!topicTab);$('byTopic').classList.toggle('active',topicTab);
    $('addOptions').hidden=!topicTab;
    function add(label,type,indent,topic='',parent=false){
      const el=document.createElement('div');el.className='listrow';el.style.paddingLeft=indent*20+'px';
      if(parent||indent)el.innerHTML='<div class="twist'+(parent?' open':'')+'"></div>';
      if(type)el.insertAdjacentHTML('beforeend',icon(type));
      const name=document.createElement('span');name.textContent=label;el.append(name);root.append(el);
      if(!type&&!parent)el.style.color='#888';
      if(parent)el.querySelector('.twist').onclick=e=>{
        e.stopPropagation();const open=e.target.classList.toggle('open');
        e.target.classList.toggle('folded',!open);
        for(let n=el.nextElementSibling;n&&n.style.paddingLeft!=='0px';n=n.nextElementSibling)n.hidden=!open;
      };
      el.onclick=()=>{
        root.querySelector('.selected')?.classList.remove('selected');el.classList.add('selected');
        choice=type&&!parent?makeData(type,unique(type,parentList()),topic):null;
        $('addDescription').textContent=choice?attrHelp(choice):'';
        $('displayName').value=choice?.Name||'';$('accept').disabled=!choice;
      };
      el.ondblclick=()=>{if(choice)$('accept').click();else if(parent)el.querySelector('.twist').click()};
    }
    function parentList(){return parent}
    if(topicTab){
      for(const t of state.topics){
        const type=kindFor(t);
        if(!type&&!$('showAll').checked)continue;
        add(t.name,null,0,'',!!type);if(type)add(type,type,1,t.name);
      }
    }else{
      add('rviz','Group',0,'',true);
      for(const t of Object.keys(specs).sort())add(t==='GaussianSplat'?'Gaussian Splat':t,t,1);
    }
  };
  $('byType').onclick=()=>{topicTab=false;fill()};
  $('byTopic').onclick=()=>{topicTab=true;fill()};
  $('showAll').onchange=fill;
  $('displayName').oninput=e=>$('accept').disabled=!choice||!e.target.value.trim();
  $('displayName').onkeydown=e=>{if(e.key==='Enter')$('accept').click()};
  $('accept').onclick=()=>{
    if(!choice)return;
    choice.Name=$('displayName').value.trim();dialog.close();
    if(group)expand(group,'open',true);insert(choice,parent);
  };
  fill();
  discover().then(()=>{if(dialog.open&&$('byTopic')&&topicTab&&!choice)fill()});
}
$('add').onclick=addDialog;$('duplicate').onclick=duplicate;$('rename').onclick=renameDisplay;$('remove').onclick=removeDisplay;

function toolbar(){
  const bar=$('toolbar');bar.replaceChildren();
  const widths={Interact:87,MoveCamera:122,Select:79,FocusCamera:123,Measure:91,SetInitialPose:141,SetInitialPose3D:141,SetGoal:116,PublishPoint:108};
  for(const tool of state.tools){
    const type=typeOf(tool);
    if(!Object.hasOwn(names,type))continue;
    const b=document.createElement('button');b.dataset.tool=type;b.title=names[type];
    b.innerHTML=icon(type==='SetInitialPose3D'?'SetInitialPose':type)+names[type];
    b.style.width=widths[type]+'px';b.onclick=()=>setTool(type);bar.append(b);
  }
  bar.insertAdjacentHTML('beforeend','<div class="separator"></div>');
  for(const [id,title] of [['plus','Add Tool'],['minus','Remove Tool'],['visibility','Tool Visibility']]){
    const b=document.createElement('button');b.title=title;b.innerHTML=icon(id);
    if(id!=='plus')b.className='drop';
    bar.append(b);
    b.onclick=()=>{
      if(id==='plus'){
        modal('<h3>Add Tool</h3><select id="pickTool" size="8" style="width:100%;height:180px;background:white">'+
          Object.keys(names).sort().map(k=>'<option>'+k+'</option>').join('')+'</select>'+buttons());
        $('pickTool').selectedIndex=0;
        $('accept').onclick=()=>{const type=$('pickTool').value;dialog.close();if(!state.tools.some(t=>typeOf(t)===type))state.tools.push(makeTool(type));toolbar();renderTools();setTool(type);state.modified=true};
      }else{
        const r=b.getBoundingClientRect();
        menuAt(r.left,r.bottom,state.tools.map((t,i)=>{
          const type=typeOf(t);
          return [names[type]||typeOf(t),()=>{
            if(id==='minus'){state.tools.splice(i,1);toolbar();renderTools();setTool('Interact');state.modified=true}
            else {const tool=bar.querySelector('[data-tool="'+type+'"]');if(tool)tool.hidden=!tool.hidden}
          },id==='minus'?null:!bar.querySelector('[data-tool="'+type+'"]')?.hidden];
        }));
      }
    };
  }
  setTool('Interact');
}
function selectType(t){
  const prev=state.current,v=defaultView(t);
  v['Target Frame']=prev['Target Frame'];v['Near Clip Distance']=prev['Near Clip Distance'];
  if(orbitMode(t)&&orbitMode(typeOf(prev))){
    for(const k of ['Distance','Yaw','Pitch','Focal Point','Field of View'])v[k]=prev[k];
  }else if(t==='TopDownOrtho'){v.Scale=1/view.scale();v.X=view.target.x;v.Y=view.target.y}
  else if(orbitMode(t))v['Focal Point']=tuple(view.target);
  else {
    const dir=view.camera.getWorldDirection(new V());
    v.Position=tuple(view.camera.position);v.Yaw=Math.atan2(dir.y,dir.x);v.Pitch=Math.asin(dir.z);
  }
  applyView(v);state.modified=true;
}
for(const t of controllers)$('viewType').add(new Option(t+' (rviz)',t));
$('viewType').onchange=e=>selectType(e.target.value);
function zeroView(){
  state.finishEdit?.();
  const current=state.current, reset=defaultView(typeOf(current));
  reset['Target Frame']=current['Target Frame'];
  reset['Near Clip Distance']=current['Near Clip Distance'];
  if('Invert Z Axis' in current)reset['Invert Z Axis']=current['Invert Z Axis'];
  applyView(reset);
  state.modified=true;
}
$('zero').onclick=zeroView;
$('saveView').onclick=()=>ask('Save View',unique(typeOf(state.current),state.saved),name=>{
  state.saved.push({...structuredClone(state.current),Name:name});state.savedIndex=state.saved.length-1;renderViews();state.modified=true;
});
$('removeView').onclick=()=>{if(state.savedIndex>=0){state.saved.splice(state.savedIndex,1);state.savedIndex=-1;renderViews();state.modified=true}};
$('renameView').onclick=()=>{
  const v=state.saved[state.savedIndex];if(v)ask('Rename View',v.Name,name=>{v.Name=name;renderViews();state.modified=true});
};

const panelNames={Displays:'Displays',Selection:'Selection',ToolProperties:'Tool Properties',Views:'Views',Time:'Time',Help:'Help'};
function docks(){
  for(const side of ['left','right']){
    const dock=$(side+'Dock');
    const hide=state.collapsed[side]||![...dock.children].some(x=>!x.hidden);
    dock.hidden=$(side+'Split').hidden=hide;
    const rail=$(side==='left'?'hideLeft':'hideRight');
    rail.classList.toggle('closed',hide);rail.title=(hide?'Show ':'Hide ')+side+' dock';
  }
  $('timeSplit').hidden=$('Time').hidden;
}
function panel(id,on){
  $(id).hidden=!on;
  if(on&&id!=='Time')state.collapsed[$(id).parentElement=== $('leftDock')?'left':'right']=false;
  docks();
}
for(const [id,title] of Object.entries(panelNames)){
  const head=$(id).querySelector('header');
  head.innerHTML=icon(id)+title+'<button title="Close '+title+'">×</button>';
  head.querySelector('button').onclick=()=>panel(id,false);
  if(id!=='Time'){
    head.draggable=true;
    head.ondragstart=e=>e.dataTransfer.setData('text/plain',id);
  }
}
$('helpText').innerHTML='<b>RViz</b><p>Use Add in Displays to choose a display type or a ROS topic. Select the Fixed Frame in Global Options.</p><p>Left: rotate. Middle: pan. Right or wheel: zoom. Press F to focus on the selection, Esc to cancel.</p>';
for(const side of ['left','right']){
  const dock=$(side+'Dock');
  dock.ondragover=e=>e.preventDefault();
  dock.ondrop=e=>{
    const id=e.dataTransfer.getData('text/plain');
    if(!Object.hasOwn(panelNames,id)||id==='Time')return;
    e.preventDefault();dock.append($(id));docks();
  };
  $(side==='left'?'hideLeft':'hideRight').onclick=()=>{
    const panels=[...dock.children].filter(p=>!p.hidden);
    if(!panels.length)panel(side==='left'?'Displays':'Views',true);
    else {state.collapsed[side]=!state.collapsed[side];docks()}
  };
}
function splitter(id,axis,start,move){
  $(id).addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const init=start(e);if(init===null)return;
    const mouse=ev=>move(init,ev[axis]-e[axis]);
    window.addEventListener('pointermove',mouse);window.addEventListener('pointerup',()=>window.removeEventListener('pointermove',mouse),{once:true});
    e.preventDefault();
  });
}
for(const [id,k,sign] of [['leftDock','left',1],['rightDock','right',-1],['Time','time',-1],['description','help',-1]]){
  const width=k==='left'||k==='right';
  splitter(k+'Split',width?'clientX':'clientY',()=>width?$(id).offsetWidth:$(id).offsetHeight,(n,dx)=>{
    const val=clamp(n+dx*sign,width?165:40,width?innerWidth*.5:innerHeight*.4);
    document.documentElement.style.setProperty('--'+k,val+'px');
    if(width)$(id).style.width='min('+val+'px, 50vw)';
  });
}
for(const root of document.querySelectorAll('.tree')){
  const near=e=>Math.abs(e.clientX-root.getBoundingClientRect().left-1-
    (root.clientWidth-0)*parseFloat(root.style.getPropertyValue('--split')||50)/100)<3;
  root.onpointermove=e=>root.style.cursor=near(e)?'col-resize':'';
  splitter(root.id,'clientX',e=>near(e)?e.clientX-root.getBoundingClientRect().left:null,
    (x,dx)=>root.style.setProperty('--split',clamp(100*(x+dx)/root.clientWidth,15,85)+'%'));
}

function hideMenu(){
  $('menu').hidden=true;
  document.querySelectorAll('nav .active').forEach(el=>el.classList.remove('active'));
}
function menuAt(x,y,items){
  const box=$('menu');box.replaceChildren();box.hidden=false;
  for(const item of items){
    if(!item){box.append(document.createElement('hr'));continue}
    const [label,fn,mark]=item,b=document.createElement('button');
    b.className='command';b.disabled=!fn;
    b.innerHTML=(typeof mark==='boolean'?'<input type="checkbox" tabindex="-1" '+(mark?'checked':'')+'>':'<i></i>')+
      '<span>'+esc(label)+'</span><span class="key">'+esc(typeof mark==='string'?mark:'')+'</span>';
    b.onclick=()=>{hideMenu();fn?.()};box.append(b);
  }
  box.style.left=Math.max(0,Math.min(innerWidth-box.offsetWidth,x))+'px';
  box.style.top=Math.max(0,Math.min(innerHeight-box.offsetHeight,y))+'px';
}
function preferences(){
  modal('<h3>Preferences</h3><label><input type="checkbox" id="askExit"> Prompt to save changes on exit</label>'+buttons());
  $('askExit').checked=localStorage.getItem('rviz.ask')==='1';
  $('accept').onclick=()=>{localStorage.setItem('rviz.ask',$('askExit').checked?'1':'0');dialog.close()};
}
function fullscreen(){
  (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>message('Fullscreen is unavailable.'));
}
function pickPanel(){
  const items=Object.keys(panelNames).filter(id=>$(id).hidden);
  modal('<h3>Add New Panel</h3><select id="pickPanel" size="5" style="width:100%;height:145px;background:white">'+items.map(id=>'<option value="'+id+'">'+panelNames[id]+'</option>').join('')+'</select>'+buttons());
  $('accept').disabled=!items.length;if(items.length)$('pickPanel').selectedIndex=0;
  $('accept').onclick=()=>{panel($('pickPanel').value,true);dialog.close()};
}
function openMenu(i,b){
  const rect=b.getBoundingClientRect(),x=rect.left,y=rect.bottom;
  hideMenu();b.classList.add('active');
  if(i===0)menuAt(x,y,[
    ['Open Config',openFile,'Ctrl+O'],['Save Config',()=>saveFile(false),'Ctrl+S'],
    ['Save Config As',()=>saveFile(true),'Ctrl+Shift+S'],['Recent Configs',recentMenu,'▶'],
    ['Save Image',snapshot],null,['Preferences',preferences,'Ctrl+P'],['Quit',quit,'Ctrl+Q']]);
  if(i===1)menuAt(x,y,[
    ['Add New Panel',pickPanel],['Delete Panel',()=>menuAt(x,y,Object.keys(panelNames).filter(id=>!$(id).hidden).map(id=>[panelNames[id],()=>panel(id,false)])),'▶'],
    ['Fullscreen',fullscreen,!!document.fullscreenElement],null,['Tools',()=>$('toolbar').hidden=!$('toolbar').hidden,!$('toolbar').hidden],
    ...Object.entries(panelNames).filter(([id])=>id!=='Help').map(([id,label])=>[label,()=>panel(id,$(id).hidden),!$(id).hidden])]);
  if(i===2)menuAt(x,y,[
    ['Show Help panel',()=>panel('Help',true)],['Open rviz wiki in browser',()=>window.open('https://wiki.ros.org/rviz','_blank','noopener')],null,
    ['About',()=>notice('About RViz','RViz Classic\nROS 1 · WebGL\nInterface based on RViz 1.14.26.')]]);
}
document.querySelectorAll('#menubar button').forEach((b,i)=>{
  b.onclick=()=>b.classList.contains('active')?hideMenu():openMenu(i,b);
  b.onmouseenter=()=>{if(document.querySelector('#menubar .active'))openMenu(i,b)};
});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menu,#menubar'))hideMenu()});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&state.tool==='SetInitialPose3D'&&!dialog.open){
    setTool('Interact');return;
  }
  if(dialog.open||e.target.matches('input,select,textarea'))return;
  const k=e.key.toLowerCase();
  if(k==='escape'){hideMenu();setTool('Interact');return}
  if(e.ctrlKey||e.metaKey){
    if(!['o','s','p','q'].includes(k))return;
    e.preventDefault();({o:openFile,s:()=>saveFile(e.shiftKey),p:preferences,q:quit})[k]();return;
  }
  if(k==='f11'){e.preventDefault();fullscreen();return}
  if(k==='z'){zeroView();return}
  if(k==='delete'&&state.selected){removeDisplay();return}
  if(k==='f'&&state.selection.length){
    const box=new T.Box3().setFromPoints(state.selection.map(s=>s.p));
    view.focus(box.getCenter(new V()));return;
  }
  if(['FPS','FrameAligned'].includes(typeOf(state.current))&&'wasdqe'.includes(k)){view.downKeys.add(k);return}
  const t={i:'Interact',m:'MoveCamera',s:'Select',f:'FocusCamera',c:'Measure',p:'SetInitialPose',g:'SetGoal',u:'PublishPoint'}[k];
  if(t&&state.tools.some(o=>typeOf(o)===t))setTool(t);
});
