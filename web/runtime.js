'use strict';
// getRandomValues is also available when opening the viewer over LAN HTTP.
const client=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const decoder=new TextDecoder();
let lastCatalog='',lastStatus='',lastTf=0,nextUpdate=0,stopped=false,discovering=false;
async function post(path,payload){
  const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-RViz-Session':state.boot},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Error('RViz '+path+' failed ('+r.status+').');
  return r;
}
async function publish(tool,p,yaw,roll=0,pitch=0){
  const options=toolData(tool);
  const args={tool,topic:options.Topic,frame:state.global['Fixed Frame'],pose:[p.x,p.y,p.z,yaw],
    stddev:[options['X std deviation'],options['Y std deviation'],options['Theta std deviation']]};
  if(tool==='SetInitialPose3D'){
    args.pose=[p.x,p.y,p.z,roll,pitch,yaw];
    args.stddev=['X','Y','Z','Roll','Pitch','Theta'].map(axis=>options[axis+' std deviation']);
  }
  const result=await (await post('tool',args)).json();
  message('Published to '+result.topic+' at '+fmt(tuple(p))+(result.connected?'':' (no subscribers)'));
}
function statusUpdate(){
  const key=JSON.stringify([state.frames,state.tfFrames,...[...state.layers.values()].map(l=>[l.stats.error,!!l.stats.received])]);
  if(key!==lastStatus&&!state.finishEdit){lastStatus=key;renderDisplays()}
  refreshValues('displayTree');
  let points=0,bytes=0;
  for(const l of state.layers.values())if(l.enabled&&l.cloud){
    points+=l.history.count;bytes+=l.history.bytes;
  }
  const stats=$('cloudStats');
  stats.hidden=!points;
  const capacity=bytes<1048576?(bytes/1024).toFixed(1)+' KiB':(bytes/1048576).toFixed(1)+' MiB';
  stats.textContent=points?points.toLocaleString()+' pts · '+capacity:'';
  stats.title='All enabled point clouds · allocated CPU vertex buffers, excluding GPU memory';
}
async function discover(){
  if(discovering||stopped)return;
  discovering=true;
  try{
    const data=await (await fetch('/api/topics',{signal:AbortSignal.timeout(3500)})).json();
    state.master=data.master;state.frames=data.frames;state.tfFrames=data.tf||[];
    const rev=JSON.stringify(data.topics);
    if(rev!==lastCatalog){state.topics=data.topics;lastCatalog=rev;updateSync()}
    statusUpdate();
  }catch(e){message('Unable to contact ROS. Retrying...')}
  finally{discovering=false}
}
function updateSync(){
  const select=$('source'),source=state.syncSource||select.value;
  select.replaceChildren();
  for(const d of state.layers.values())if(d.enabled&&topicOf(d.data))select.add(new Option(d.data.Name,topicOf(d.data)));
  if([...select.options].some(o=>o.value===source))select.value=source;
  select.hidden=$('sync').selectedIndex===0;
}
$('source').onchange=()=>{state.syncSource=$('source').value;state.revision++};
$('sync').onchange=()=>{updateSync();state.revision++};
function resetScene(){
  state.revision++;state.transforms={};state.selection=[];
  if(view.poseEstimate)setTool('Interact');else view.clearGuide();
  renderSelection();
  for(const layer of state.layers.values()){
    const seq=layer.seq;layer.reset();
    if(state.resetTime)layer.seq=seq;
  }
  view.project();statusUpdate();
}
$('reset').onclick=()=>{
  state.base=null;state.resetTime=true;resetScene();state.resetTime=false;message('Time reset.');
};
$('pause').onclick=()=>{
  state.paused=!state.paused;state.revision++;
  $('pause').textContent=state.paused?'Resume':'Pause';$('pause').classList.toggle('checked',state.paused);
};
function updateTime(meta){
  if(state.paused)return;
  const next=meta.ros;
  if(next<state.ros-.1){state.base=null;resetScene()}
  state.ros=next;state.wall=meta.wall;
  if(!state.base)state.base={ros:state.ros,wall:state.wall};
  for(const k of ['ros','wall']){
    $(k).value=state[k].toFixed(2);
    $(k+'Elapsed').value=Math.max(0,state[k]-state.base[k]).toFixed(2);
  }
}
function subscriptions(){
  const byTopic=new Map();
  for(const layer of state.layers.values()){
    const name=topicOf(layer.data),type=layer.type;
    if(!name||!layer.enabled||!specs[type]?.length)continue;
    if(!byTopic.has(name))byTopic.set(name,[]);
    byTopic.get(name).push(layer);
  }
  return byTopic;
}
async function poll(){
  if(stopped)return;
  const now=performance.now(),rev=state.revision;
  const byTopic=subscriptions(),topics=Object.fromEntries([...byTopic].map(([name,list])=>[name,Math.min(...list.map(l=>l.seq))]));
  const sync=$('sync').selectedIndex,source=$('source').value;
  const targetFrame=state.current['Target Frame'];
  try{
    const tf=now-lastTf>50&&([...state.layers.values()].some(l=>l.enabled&&
        (l.type==='TF'||l.data['Reference Frame']&&l.data['Reference Frame']!==fixed))||state.current['Target Frame']!==fixed);
    const reply=await post('frame',{client,topics,tf,boot:state.boot,paused:state.paused,fixed:state.global['Fixed Frame'],
      target_frame:targetFrame===fixed?'':targetFrame,
      source:sync?source:'',sync});
    const bytes=await reply.arrayBuffer();
    if(rev!==state.revision||stopped)return;
    const n=new DataView(bytes).getUint32(0,true);
    const meta=JSON.parse(decoder.decode(new Uint8Array(bytes,4,n)));
    if(state.boot&&state.boot!==meta.boot){state.base=null;resetScene()}
    state.boot=meta.boot;state.master=meta.master;updateTime(meta);
    if(meta.axes)lastTf=now;
    if(meta.axes&&JSON.stringify(meta.axes)!==JSON.stringify(state.transforms)){
      state.transforms=meta.axes;
      for(const l of state.layers.values())if(l.enabled)l.updateTF();
      view.project();
    }
    let offset=4+n;
    for(const [name,s] of Object.entries(meta.topics)){
      const layers=byTopic.get(name)||[],samples=s.samples||[];delete s.samples;
      for(const layer of layers){
        layer.stats={...s};
        if(s.type&&!specs[layer.type]?.includes(s.type))layer.stats.error='Expected '+specs[layer.type]?.join(', ')+', got '+s.type;
      }
      for(const [index,sample] of samples.entries()){
        for(const l of layers){
          if(index<samples.length-(l.data['Queue Size']||samples.length))continue;
          if(sample.seq<=l.seq||!specs[l.type]?.includes(s.type))continue;
          try {l.receive(sample,bytes,offset)}
          catch(e){l.stats.error=e.message;console.error(e)}
        }
        offset+=Math.ceil(sample.length/4)*4;
      }
    }
    // Time-based expiry must also work while no messages arrive.
    if(!state.paused)for(const l of state.layers.values()){
      if(l.cloud)l.prune();
      if(l.type==='Marker'||l.type==='MarkerArray'){
        for(const obj of [...l.group.children])if(obj.userData.expires<now){dispose(obj);view.invalidate()}
      }
    }
    if(now>nextUpdate){statusUpdate();nextUpdate=now+250}
    if(!meta.master)message('Waiting for ROS Master...');
  }catch(e){message('Connection lost. Retrying...');state.master=false}
  finally{
    const interval=!state.master?850:state.paused||document.hidden?500:
      (byTopic.size||state.current['Target Frame']!==fixed||[...state.layers.values()].some(l=>l.type==='TF'))?30:90;
    if(!stopped)setTimeout(poll,Math.max(5,interval-(performance.now()-now)));
  }
}
function disconnect(){
  if(stopped)return;
  stopped=true;
  fetch('/api/frame',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({client,topics:{}})}).catch(()=>{});
}
window.addEventListener('pagehide',disconnect);
window.addEventListener('pageshow',e=>{if(e.persisted){stopped=false;discover();poll()}});
window.addEventListener('beforeunload',e=>{if(state.modified&&localStorage.getItem('rviz.ask')==='1'){e.preventDefault();e.returnValue=''}});
function quit(){
  window.close();
  if(!window.closed)message('Close this browser tab to exit RViz.');
}
function modelDisplay(o){
  const t=typeOf(o);
  if(!t)throw Error('Missing display Class.');
  const defaults=makeData(t,o.Name||t),d={...defaults,...o};
  for(const [k,val] of Object.entries(defaults)){
    if(val&&typeof val==='object'&&!Array.isArray(val)){
      d[k]=d[k]&&typeof d[k]==='object'?{...val,...d[k]}:{...val,Value:d[k]};
    }
  }
  d.Enabled=d.Value=!!(o.Enabled??o.Value??true);
  if(t==='Group')d.Displays=(o.Displays||[]).map(modelDisplay);
  return d;
}
function loadConfig(config,name){
  const vm=config['Visualization Manager'],panels=config.Panels||[],geometry=config['Window Geometry']||{};
  const displays=(vm.Displays||[]).map(modelDisplay);
  const global={...defaults(),...vm['Global Options']};
  global['Fixed Frame']=String(global['Fixed Frame']).replace(/^\/+/,'')||'map';
  const tools=vm.Tools?.map(o=>({...makeTool(typeOf(o)),...o}))||Object.keys(names).map(makeTool);
  const saved=vm.Views?.Saved||[];
  if(!Array.isArray(saved)||!Array.isArray(panels))throw Error('Invalid Views or Panels.');
  Object.assign(state,{global,displays,tools,saved,config,fileName:name,base:null,selection:[],modified:false,transforms:{}});
  $('description').textContent='';document.title=name+' - RViz';
  state.collapsed.left=!!geometry['Hide Left Dock'];state.collapsed.right=!!geometry['Hide Right Dock'];
  for(const k of Object.keys(panelNames))$(k).hidden=!['Displays','Views','Time'].includes(k);
  $('description').hidden=false;
  for(const panel of panels){
    const id=typeOf(panel).replaceAll(' ','');
    if(id==='Time'){$('sync').selectedIndex=clamp(panel.SyncMode||0,0,2);state.syncSource=panel.SyncSource||''}
    const tree=id==='Displays'?'displayTree':id==='Views'?'viewTree':'';
    if(tree){
      const ratio=panel['Property Tree Widget']?.['Splitter Ratio']||panel['Splitter Ratio']||.5;
      $(tree).style.setProperty('--split',clamp(ratio*100,10,90)+'%');
    }
    if(id==='Displays'){
      document.documentElement.style.setProperty('--help',clamp(panel['Help Height']??78,0,320)+'px');
      $('description').hidden=panel['Help Height']===0;
      const paths=panel['Property Tree Widget']?.Expanded||[];
      if(paths.length){
        expand(global,'global',paths.includes('/Global Options1'));
        expand(global,'status',paths.includes('/Status1'));
      }
      function restore(list,path){
        const counts=new Map();
        for(const d of list){
          const index=(counts.get(d.Name)||0)+1;counts.set(d.Name,index);
          const key=path+'/'+d.Name+index;
          if(paths.includes(key))expand(d,'open',true);
          for(const k of Object.keys(d))if(paths.includes(key+'/'+k+'1'))expand(d,k+'-property',true);
          if(d.Displays)restore(d.Displays,key);
        }
      }
      restore(displays,'');
    }
  }
  if(innerWidth<700)state.collapsed.right=true;
  applyView(vm.Views?.Current||defaultView());refreshAll();docks();
  $('displayTree').scrollTop=0;$('viewTree').scrollTop=0;message(statusHint);
}
function exportConfig(){
  const data=structuredClone(state.config);
  const vm=data['Visualization Manager']||{};
  const paths=[];
  if(isOpen(state.global,'global',true))paths.push('/Global Options1');
  if(isOpen(state.global,'status',true))paths.push('/Status1');
  function remember(list,path){
    const counts=new Map();
    for(const d of list){
      const index=(counts.get(d.Name)||0)+1;counts.set(d.Name,index);
      const key=path+'/'+d.Name+index;
      if(isOpen(d,'open'))paths.push(key);
      if(d.Displays)remember(d.Displays,key);
    }
  }
  remember(state.displays,'');
  const panels=data.Panels||['Displays','Selection','ToolProperties','Views','Time'].map(id=>({Class:'rviz/'+panelNames[id],Name:panelNames[id]}));
  for(const p of panels){
    if(typeOf(p)==='ToolProperties')p.Class='rviz/Tool Properties';
    if(typeOf(p)==='Displays')p['Help Height']=$('description').offsetHeight;
    if(typeOf(p)==='Time'){p.SyncMode=$('sync').selectedIndex;p.SyncSource=$('source').value}
    if(typeOf(p)==='Displays')p['Property Tree Widget']={...p['Property Tree Widget'],Expanded:paths,'Splitter Ratio':parseFloat($('displayTree').style.getPropertyValue('--split')||50)/100};
  }
  return {...data,Panels:panels,'Visualization Manager':{Class:'',Name:'root',Enabled:true,Value:true,...vm,
    'Global Options':state.global,Displays:state.displays,Tools:state.tools,Views:{Current:state.current,Saved:state.saved}},
    'Window Geometry':{...data['Window Geometry'],'Hide Left Dock':state.collapsed.left,'Hide Right Dock':state.collapsed.right}};
}
function recent(){
  try{return JSON.parse(localStorage.getItem('rviz.recent')||'[]')}catch(_){return []}
}
function rememberFile(name,data){
  try{localStorage.setItem('rviz.recent',JSON.stringify([{name,data},...recent().filter(f=>f.name!==name)].slice(0,5)))}catch(_){}
}
function recentMenu(){
  const items=recent().map(f=>[f.name,()=>loadConfig(f.data,f.name)]);
  menuAt(120,100,items.length?items:[['(Empty)',null]]);
}
function openFile(){$('file').value='';$('file').click()}
$('file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const data=await (await post('open',{yaml:await f.text()})).json();
    loadConfig(data,f.name);rememberFile(f.name,data);
  }catch(err){notice('Error loading config',err.message)}
};
function download(data,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(data);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
function saveFile(as){
  const save=async name=>{
    try{
      if(!name.endsWith('.rviz'))name+='.rviz';
      const data=exportConfig(),res=await post('save',data);
      download(await res.blob(),name);state.fileName=name;document.title=name+' - RViz';
      rememberFile(name,data);state.modified=false;
    }catch(err){notice('Error saving config',err.message)}
  };
  if(as)ask('Save Config As',state.fileName,save);else save(state.fileName);
}
function snapshot(){
  view.renderer.render(view.scene,view.camera);
  view.canvas.toBlob(blob=>{if(blob)download(blob,'rviz.png')},'image/png');
}
async function start(){
  try{
    const data=await (await fetch('/api/config')).json();
    if(data.config){
      const tools=data.config['Visualization Manager'].Tools;
      if(data.native_default&&Array.isArray(tools)&&!tools.some(t=>typeOf(t)==='SetInitialPose3D')){
        const index=tools.findIndex(t=>typeOf(t)==='SetInitialPose');
        tools.splice(index<0?tools.length:index+1,0,makeTool('SetInitialPose3D'));
      }
      loadConfig(data.config,data.name);
    }
    else loadConfig({'Visualization Manager':{Displays:[makeData('Grid')]}},'default.rviz');
    await discover();setInterval(discover,2200);poll();
  }catch(e){console.error(e);notice('RViz',e.message)}
}
start();
