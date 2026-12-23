'use strict';
const paths = {
  panel:'M3 4h18v16H3zM9 4v16', cursor:'M4 3l16 10-7 1-4 7z',target:'M12 2v5m0 10v5M2 12h5m10 0h5 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 12h.1',
  ruler:'M3 15 15 3l6 6L9 21zM7 11l3 3m0-6 2 2m1-5 3 3',fit:'M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M9 9h6v6H9z',
  home:'M3 11l9-8 9 8M5 9v11h5v-7h4v7h5V9', pause:'M7 4h3v16H7zM14 4h3v16h-3z',play:'M6 4l13 8-13 8z',
  erase:'M4 16a2 2 0 0 1 0-3L14 3l7 7-10 10H8zM8 10l7 6M10 20h11', full:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',down:'m6 9 6 6 6-6',sliders:'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 4v4m6 2v4M7 16v4',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.1',
  cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',follow:'M3 10 21 3l-7 18-3-8z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',x:'M5 5l14 14M5 19 19 5',
  refresh:'M20 4v6h-6M4 20v-6h6M20 10A8.2 8.2 0 0 0 5 8m-1 6a8.2 8.2 0 0 0 15 2',
  cloud:'M4 7h.5M12 3h.5M20 7h.5M4 16h.5M12 21h.5M20 16h.5M12 12h.5M8 9h.5M16 9h.5M8 14h.5M16 14h.5',
  path:'M7 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M21 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M7 6h9a3 3 0 1 1 0 6H8a3 3 0 1 0 0 6h9',
  grid:'M3 3h18v18H3zM9 3v18m6-18v18M3 9h18M3 15h18',info:'M3 5h18v14H3zM6 9l3 3-3 3m6 0h5',
  tf:'M12 4v9m0 0 8 5m-8-5-8 5M9 7l3-3 3 3M4 14v4h4m8 0h4v-4',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',swap:'M4 7h15l-4-4M20 17H5l4 4'
};
const labels={cloud:'点云',pose:'位姿',point:'单点',poses:'位姿组',path:'路径',marker:'标记',grid:'地图',tf:'坐标系',info:'监视'};
const kinds={pose:'follow',poses:'follow',point:'target',marker:'cube'};
const icon=id=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path '+(id==='cloud'?'stroke-width="2.8"':'')+' d="'+paths[id]+'"/></svg>';
const symbol=k=>'<div class="symbol" style="--tone:'+tones[k]+'">'+icon(kinds[k]||k)+'</div>';
const esc=str=>String(str).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const storeKey='web-rviz.fast-lio.v2';
function layer(topic) {
  const {name,type,kind}=topic;
  return {name,type,kind,enabled:true,expanded:false,color:tones[kind],mode:'height',minZ:-2,maxZ:4,minI:0,maxI:255,
    liveColor:'#e1faff',size:2,thin:1,cap:name==='/cloud_registered'?1200000:300000,live:true,
    accumulate:name==='/cloud_registered',trail:kind==='pose',axes:true,scale:1.6,alpha:kind==='grid'?.85:1};
}
function defaults() {
  const cloud=layer({name:'/cloud_registered',type:'sensor_msgs/PointCloud2',kind:'cloud'});
  cloud.expanded=innerHeight>=850;
  return {fixed:'camera_init',grid:true,axes:true,tf:false,spacing:1,showGizmo:true,bg:'#09111c',hidpi:false,speed:60,
    target:'/Odometry',layers:[cloud,layer({name:'/Odometry',type:'nav_msgs/Odometry',kind:'pose'})],bookmarks:[]};
}
const cfg=defaults();
try {
  const saved=JSON.parse(localStorage.getItem(storeKey));
  if(Array.isArray(saved?.layers)&&saved.layers.every(l=>Object.hasOwn(labels,l.kind)))Object.assign(cfg,saved);
} catch (_) {}
function persist() {
  try {localStorage.setItem(storeKey,JSON.stringify(cfg))}catch(_){}
}
let hideNotice;
function notify(text) {
  $('notice').textContent=text;$('notice').hidden=false;
  clearTimeout(hideNotice);hideNotice=setTimeout(()=>$('notice').hidden=true,3000);
}
function closeMenus() {for(const id of ['viewMenu','targetMenu','frameList'])$(id).hidden=true}
function menu(id) {
  const open=$(id).hidden;closeMenus();$(id).hidden=!open;
}
document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon)));
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.addEventListener('click',e=>{
  if(!e.target.closest('.popup,#frameList,#more,#targets,#framePicker'))closeMenus();
});
if(innerWidth<=780)document.body.classList.add('hidePanel');
let view;
try {view=new Viewer(cfg)}catch(e){
  $('empty').hidden=false;$('empty').textContent='无法创建三维视图，请检查浏览器 WebGL 支持。\n'+e.message;throw e;
}
const displays=view.displays;
let catalog=[],frames=[],master=false,paused=false,online=false,boot='',revision=0;
let changing=null,selected=new Set(),timer,inflight=false,stopped=false,lastPaint=0;
let client=crypto.randomUUID();
const framesForMenu=()=>[...new Set([cfg.fixed,'camera_init',...frames,...Array.from(displays.values(),d=>d.stats.frame)].filter(Boolean))];
function syncGlobals(){
  for(const k of ['grid','axes','tf','hidpi','showGizmo'])$(k).checked=cfg[k];
  for(const k of ['fixed','spacing','speed','bg'])$(k).value=cfg[k];
  $('tfInfo').hidden=!cfg.tf;
  view.configure();
}
function invalidated() {
  revision++;persist();paintStatus();schedule(0);
}
function resetView(resetSeq) {
  for(const d of displays.values()){
    const seq=d.seq;
    d.reset();
    if(!resetSeq)d.seq=seq;
  }
  $('coords').textContent='';
  view.tree({});view.toolMode('move');view.centered=false;
  invalidated();
}
function fixedFrame(value) {
  const fixed=value.trim().replace(/^\/+|\/+$/g,'');
  if(!fixed||/\s/.test(fixed)){$('fixed').value=cfg.fixed;return}
  if(fixed===cfg.fixed)return;
  $('fixed').value=cfg.fixed=fixed;
  resetView(true);view.home();notify('固定坐标系已切换至 '+fixed);
}
$('fixed').onchange=e=>fixedFrame(e.target.value);
$('fixed').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
$('framePicker').onclick=()=>{
  $('frameList').replaceChildren();
  for(const f of framesForMenu()){
    const b=document.createElement('button');b.textContent=f;
    b.classList.toggle('on',cfg.fixed===f);
    b.onclick=()=>{fixedFrame(f);closeMenus()};$('frameList').append(b);
  }
  menu('frameList');
};
for(const k of ['grid','axes','tf','spacing','speed','bg','hidpi','showGizmo']){
  $(k).oninput=()=>{
    cfg[k]=$(k).type==='checkbox'?$(k).checked:k==='bg'?$(k).value:+$(k).value;
    $('tfInfo').hidden=!cfg.tf;view.configure();persist();
    if(k==='tf')invalidated();
  };
}

function field(c,label,k,spec) {
  const attr=' data-key="'+k+'" aria-label="'+label+'"';
  let input;
  if(spec==='bool')input='<input type="checkbox" '+attr+(c[k]?' checked':'')+'>';
  else if(spec==='color')input='<input type="color" '+attr+' value="'+esc(c[k])+'">';
  else if(Array.isArray(spec)){
    input='<div><input type="range" '+attr+' min="'+spec[0]+'" max="'+spec[1]+'" step="'+spec[2]+'" value="'+c[k]+'"><output>'+c[k]+'</output></div>';
  }else{
    input='<select '+attr+'>'+Object.entries(spec).map(([v,t])=>'<option value="'+v+'" '+(String(c[k])===v?'selected':'')+'>'+t+'</option>').join('')+'</select>';
  }
  return '<label class="field">'+label+input+'</label>';
}
function settingsFor(d) {
  const c=d.cfg;
  let html='<div class="desc">'+esc(c.type)+'</div><div class="desc stats"></div>';
  const add=(...args)=>html+=field(c,...args);
  if(c.kind==='cloud'){
    add('当前扫描','live','bool');add('累积地图','accumulate','bool');
    if(c.accumulate)add('累积上限','cap',{100000:'10 万点',300000:'30 万点',600000:'60 万点',1200000:'120 万点',3000000:'300 万点'});
    add('点云抽稀','thin',{1:'默认',2:'保留 1/2',4:'保留 1/4',8:'保留 1/8'});
    add('着色方式','mode',{height:'高度 · Z',intensity:'强度',flat:'固定颜色'});
    if(c.mode!=='flat'){
      const suffix=c.mode==='height'?'Z':'I';
      const bound=k=>'<input type="number" step="any" aria-label="'+(k==='min'?'最小值':'最大值')+'" data-key="'+k+suffix+'" value="'+c[k+suffix]+'">';
      html+='<div class="gradient"></div><div class="limits">'+bound('min')+(suffix==='Z'?'高度 (m)':'强度')+bound('max')+'</div>';
    }else add('点云颜色','color','color');
    if(c.live&&c.accumulate)add('扫描高亮','liveColor','color');
    add('点大小','size',[1,9,1]);add('不透明度','alpha',[.05,1,.05]);
  }else if(['pose','point'].includes(c.kind)){
    add('轨迹','trail','bool');
    if(c.kind==='pose')add('局部坐标轴','axes','bool');
    add('大小','scale',[.1,5,.1]);add('颜色','color','color');
    if(c.kind==='pose')html+='<button data-action="follow">'+icon('follow')+'跟随此话题</button>';
  }else if(c.kind==='grid')add('不透明度','alpha',[.05,1,.05]);
  else if(c.kind==='info')html+='<pre>等待消息…</pre>';
  else if(c.kind!=='marker')add('颜色','color','color');
  return html+'<div class="buttons"><button data-action="change">'+icon('swap')+'切换话题</button><button data-action="clear">'+icon('erase')+'清空</button><button class="remove" data-action="remove">'+icon('trash')+'移除</button></div>';
}
function drawLayers() {
  $('layerCount').textContent=cfg.layers.length;
  $('layers').replaceChildren();
  if(!cfg.layers.length)$('layers').innerHTML='<div class="blank">点击「添加话题」开始订阅</div>';
  for(const c of cfg.layers) {
    let d=displays.get(c.name);
    if(!d){d=new Display(view,c);displays.set(c.name,d)}
    const el=d.el=document.createElement('article');
    el.className='layer'+(c.expanded?' expanded':'')+(c.enabled?'':' disabled');
    el.innerHTML='<div class="layerHead"><input type="checkbox" title="订阅或停订" aria-label="订阅 '+esc(c.name)+'" '+(c.enabled?'checked':'')+'>'+symbol(c.kind)+
      '<button class="title" data-action="expand" title="'+esc(c.name+' · '+c.type)+'"><div class="name">'+esc(c.name)+'</div>'+
      '<div class="subHead">'+labels[c.kind]+'<em></em><small></small></div></button>'+
      '<button class="fold" title="展开或收起图层设置" data-action="expand">'+icon('down')+'</button></div><div class="warnText" hidden></div>'+
      (c.expanded?'<div class="details">'+settingsFor(d)+'</div>':'');
    $('layers').append(el);
    el.querySelector('.layerHead input').onchange=e=>{
      c.enabled=e.target.checked;d.reset();d.style();checkTarget();drawLayers();invalidated();
    };
    el.onclick=e=>{
      const act=e.target.closest('[data-action]')?.dataset.action;
      if(act==='expand'){c.expanded=!c.expanded;drawLayers();persist()}
      if(act==='remove'){removeLayer(c);drawLayers();invalidated()}
      if(act==='change')openTopics(c);
      if(act==='follow')chooseTarget(c.name);
      if(act==='frame')fixedFrame(d.stats.frame);
      if(act==='clear'){const seq=d.seq;d.reset();d.seq=seq;invalidated()}
    };
    el.querySelectorAll('[data-key]').forEach(input=>{
      const k=input.dataset.key;
      input[input.type==='number'?'onchange':'oninput']=()=>{
        const v=input.type==='checkbox'?input.checked:typeof c[k]==='number'?+input.value:input.value;
        if(input.type==='number'&&(!input.value||!Number.isFinite(v)||(k.startsWith('min')?v>=c['max'+k.at(-1)]:v<=c['min'+k.at(-1)]))){
          input.value=c[k];notify('数值范围无效，最小值应小于最大值');return;
        }
        c[k]=v;
        if(k==='thin'){d.reset();invalidated()}
        if(input.type==='range')input.nextElementSibling.textContent=v;
        if(!c.live&&!c.accumulate)c[k==='live'?'accumulate':'live']=true;
        if((k==='cap'||k==='accumulate')&&d.map){
          dispose(d.map);d.map=null;d.head=d.count=0;
        }
        if(k==='accumulate'&&c.accumulate&&d.scan) {
          const a=d.scan.geometry.attributes.position.data.array.slice(0,d.scan.geometry.drawRange.count*4);
          d.addCloud(a,{intensity:d.intensity});
        }
        d.style();persist();
        if(['live','accumulate','mode','cap'].includes(k))drawLayers();
      };
    });
  }
  paintStatus();
}
function removeLayer(c) {
  displays.get(c.name)?.remove();displays.delete(c.name);
  cfg.layers.splice(cfg.layers.indexOf(c),1);checkTarget();
}
function checkTarget() {
  const poses=cfg.layers.filter(c=>c.enabled&&c.kind==='pose');
  if(!poses.some(c=>c.name===cfg.target))cfg.target=poses[0]?.name||'';
  if(!view.robot){
    if(view.follow)view.toggleFollow(false);
    $('coords').textContent='';
  }else view.track();
}
function chooseTarget(name){
  cfg.target=name;persist();view.toggleFollow(true);closeMenus();
}
function paintStatus(){
  let points=0,enabled=0,spatial=0,rendered=0,err='';
  $('connection').className=online&&master?'ok':'warn';
  $('connection').lastElementChild.textContent=!online?'正在重连':!master?'等待 ROS':paused?'显示已暂停':'ROS 已连接';
  for(const d of displays.values()){
    const c=d.cfg,s=d.stats,el=d.el;if(!el)continue;
    const active=c.enabled&&online&&!s.waiting&&s.age!=null;
    const fresh=active&&s.age<2;
    const warning=c.enabled&&(s.error||(c.mode==='intensity'&&d.sample&&d.intensity===false?'此话题没有强度字段':''));
    const status=!c.enabled?'已停订':!online?'连接中断':paused?'已暂停':s.error?'异常':s.waiting?'等待发布':!active?'等待数据':
      fresh?(s.hz?s.hz+' Hz':'已接收'):'最近 '+Math.floor(s.age)+' s 前';
    const dot=el.querySelector('em');dot.className=warning?'warn':fresh?'ok':'';
    el.querySelector('.subHead small').textContent=status+(d.points?' · '+d.points.toLocaleString()+' 点':'');
    const warn=el.querySelector('.warnText');
    if(warn.dataset.msg!==(warning||'')){
      warn.dataset.msg=warning||'';warn.hidden=!warning;warn.textContent=warning||'';
      if(s.error?.startsWith('无 TF')&&s.frame){
        const b=document.createElement('button');b.textContent='切换至 '+s.frame;b.dataset.action='frame';warn.append(' ',b);
      }
    }
    const stats=el.querySelector('.stats');
    if(stats){
      const sampleCount=c.kind==='cloud'&&d.sample?(d.sample.length/16).toLocaleString()+' / '+d.sample.count.toLocaleString()+' 点':'';
      stats.textContent=[s.frame,s.received?s.received.toLocaleString()+' 条':'',sampleCount||(s.bytes?(s.bytes/1024).toFixed(1)+' KiB':'')].filter(Boolean).join(' · ');
      stats.title='坐标系 · 接收消息数 · 每帧显示点数 / 原始点数 或消息大小';
      if(c.kind==='info'&&d.sample){
        const pre=el.querySelector('pre'),txt=JSON.stringify(d.sample.sample,null,2);
        if(pre.textContent!==txt)pre.textContent=txt;
      }
    }
    if(c.enabled){
      enabled++;points+=d.points;
      if(c.kind!=='info'){spatial++;if(d.sample)rendered++;if(s.error&&!err)err=s.error}
    }
  }
  $('sum').textContent=enabled+' 项启用';
  $('counts').textContent=points.toLocaleString()+' 点';
  $('empty').hidden=!!rendered||cfg.tf&&view.labels.size>0;
  $('empty').textContent=!online?'连接本地 Web RViz 服务中…':!master?'等待 ROS Master…':paused?'显示已暂停':
    err?err+'\n请检查左侧图层的固定坐标系':spatial?'等待空间数据\n可播放录包，或添加正在发布的话题':'添加点云、路径或位姿话题以开始显示';
}

function openTopics(replace=null){
  changing=replace;selected.clear();
  $('query').value='';$('filter').value='';
  $('topicTitle').textContent=replace?'切换话题':'添加话题';
  $('topicDialog').showModal();$('query').focus();listTopics();discover();
}
function topicCounter(){
  $('topicCount').textContent=catalog.length+' 个发布话题 · 已选 '+selected.size+' 项';
  $('confirm').textContent=changing?'切换':selected.size?'添加 '+selected.size+' 项':'添加';
  $('confirm').disabled=!selected.size;
}
function listTopics(){
  const q=$('query').value.toLowerCase(),f=$('filter').value,root=$('topicList'),old=root.scrollTop;
  root.replaceChildren();
  const topics=catalog.filter(t=>(!f||f===t.kind||f==='pose'&&['point','poses'].includes(t.kind))&&
    (t.name+' '+t.type+' '+labels[t.kind]).toLowerCase().includes(q));
  topics.sort((a,b)=>Number(a.kind==='info')-Number(b.kind==='info'));
  for(const t of topics){
    const row=document.createElement('label');row.className='topic';row.title=t.name+' · '+t.type;
    const exists=displays.has(t.name)||t.kind==='tf'&&cfg.tf;
    row.innerHTML='<input type="'+(changing?'radio':'checkbox')+'" name="topic">'+symbol(t.kind)+
      '<div class="topicInfo"><div class="name">'+esc(t.name)+'</div><small>'+esc(t.type)+'</small></div><small>'+(exists?'已添加':labels[t.kind])+'</small>';
    const input=row.firstElementChild;
    input.disabled=exists||!!changing&&t.kind==='tf';
    input.checked=selected.has(t.name)||!changing&&exists;
    input.onchange=()=>{
      if(changing)selected.clear();
      if(input.checked)selected.add(t.name);else selected.delete(t.name);
      topicCounter();
    };
    root.append(row);
  }
  if(!topics.length)root.innerHTML='<div class="blank">'+(catalog.length?'没有匹配的话题':master?'暂无发布中的话题':'正在连接 ROS…')+'</div>';
  topicCounter();root.scrollTop=old;
}
$('add').onclick=()=>openTopics();
$('query').oninput=$('filter').onchange=listTopics;
$('refresh').onclick=async()=>{await discover();listTopics()};
$('confirm').onclick=()=>{
  const chosen=catalog.filter(t=>selected.has(t.name));
  if(!chosen.length){notify('话题已停止发布');return}
  if(cfg.layers.length+chosen.filter(t=>t.kind!=='tf').length-(changing?1:0)>16){
    $('topicCount').textContent='最多添加 16 个话题图层';return;
  }
  const index=changing?cfg.layers.indexOf(changing):cfg.layers.length;
  if(changing)removeLayer(changing);
  for(const t of chosen){
    if(t.kind==='tf'){cfg.tf=true;continue}
    const c=changing?.kind===t.kind?{...changing,...t,enabled:true}:layer(t);
    c.expanded=chosen.length===1||c.kind==='info';
    if(changing)cfg.layers.splice(index,0,c);else cfg.layers.push(c);
  }
  $('topicDialog').close();
  syncGlobals();drawLayers();checkTarget();invalidated();
  displays.get(chosen[0].name)?.el.scrollIntoView({block:'nearest'});
};
