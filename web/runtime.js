'use strict';
let discovering=false, lastTF=0;
async function discover(){
  if(discovering||stopped)return;
  discovering=true;
  try {
    const res=await fetch('/api/topics',{signal:AbortSignal.timeout(4000)});
    if(!res.ok)throw Error(res.status);
    const json=await res.json();
    master=json.master;
    const changed=JSON.stringify(catalog)!==JSON.stringify(json.topics);
    catalog=json.topics;frames=json.frames;
    $('frames').replaceChildren(...framesForMenu().map(f=>new Option(f,f)));
    if(changed&&$('topicDialog').open){
      selected=new Set([...selected].filter(n=>catalog.some(t=>t.name===n)));
      listTopics();
    }
  }catch(e){master=false}
  finally{discovering=false}
}
function schedule(delay){
  clearTimeout(timer);
  if(!stopped&&!inflight)timer=setTimeout(poll,delay);
}
const decoder=new TextDecoder();
async function poll(){
  if(stopped||inflight)return;
  inflight=true;
  const rev=revision,now=performance.now();
  const topics=Object.fromEntries([...displays].filter(([,d])=>d.cfg.enabled).map(([n,d])=>[n,d.seq]));
  const thin=Object.fromEntries(cfg.layers.filter(c=>c.enabled&&c.thin>1).map(c=>[c.name,c.thin]));
  const tf=cfg.tf&&now-lastTF>=120;
  try{
    const res=await fetch('/api/frame',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({client,fixed:cfg.fixed,topics,boot,tf,paused,thin}),signal:AbortSignal.timeout(4500)});
    if(!res.ok)throw Error('HTTP '+res.status);
    const bytes=await res.arrayBuffer();
    if(rev!==revision||stopped)return;
    const n=new DataView(bytes).getUint32(0,true);
    const meta=JSON.parse(decoder.decode(new Uint8Array(bytes,4,n)));
    if(boot&&boot!==meta.boot)resetView(true);
    boot=meta.boot;master=meta.master;online=true;
    if(meta.axes&&cfg.tf){
      lastTF=now;view.tree(meta.axes);
      $('tfInfo').textContent=Object.keys(meta.axes).join(' · ')||'暂无连通的 TF';
    }
    let offset=n+4,poseChanged=false,rebuild=false;
    for(const [name,status] of Object.entries(meta.topics)) {
      const d=displays.get(name);
      if(!d)throw Error('unexpected topic');
      if(status.kind&&(status.kind!==d.cfg.kind||status.type!==d.cfg.type)){
        d.reset();Object.assign(d.cfg,layer({name,type:status.type,kind:status.kind}));rebuild=true;
      }
      for(const sample of status.samples||[]){
        try{
          d.receive(sample,bytes,offset);
          if(d.cfg.kind==='pose')poseChanged=true;
        }catch(e){
          console.error(e);status.error='显示失败：'+e.message;
        }
        offset+=Math.ceil(sample.length/4)*4;
      }
      delete status.samples;d.stats=status;
    }
    if(rebuild){drawLayers();checkTarget();persist()}
    if(poseChanged)view.track();
    if(now-lastPaint>270){paintStatus();lastPaint=now}
  } catch(e) {
    if(online)console.warn('Web RViz',e);
    online=false;paintStatus();
  } finally {
    inflight=false;
    schedule(rev!==revision?0:!online?950:paused?1100:document.hidden?600:
      Object.keys(topics).length?Math.max(5,35-(performance.now()-now)):180);
  }
}
window.addEventListener('pagehide',()=>{
  stopped=true;clearTimeout(timer);
  fetch('/api/frame',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({client,topics:{}})}).catch(()=>{});
});
window.addEventListener('pageshow',e=>{if(e.persisted){stopped=false;client=crypto.randomUUID();discover();schedule(0)}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){discover();schedule(0)}});
$('togglePanel').onclick=()=>document.body.classList.toggle('hidePanel');
$('help').onclick=()=>$('guide').showModal();
$('settings').onclick=()=>$('options').showModal();
$('defaults').onclick=()=>{
  for(const d of displays.values())d.remove();
  displays.clear();
  Object.assign(cfg,defaults(),{bookmarks:cfg.bookmarks});
  $('options').close();syncGlobals();drawLayers();resetView(true);view.home();
};
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch(e){notify('浏览器未允许全屏')}
};
for(const id of ['move','pick','measure'])$(id).onclick=()=>view.toolMode(id);
$('fit').onclick=()=>view.fit();
$('center').onclick=()=>view.home();
$('in').onclick=()=>view.zoom(1.3);
$('out').onclick=()=>view.zoom(1/1.3);
$('clear').onclick=()=>{resetView(false);notify('已清空当前页面的显示缓存')};
$('pause').onclick=()=>{
  paused=!paused;
  $('pause').classList.toggle('on',paused);
  $('pause').innerHTML=icon(paused?'play':'pause')+'<span>'+(paused?'继续':'暂停')+'</span>';
  invalidated();
};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
  view.setView(b.dataset.mode);closeMenus();
});
$('follow').onclick=()=>view.toggleFollow();
$('targets').onclick=()=>{
  const el=$('targetMenu');el.innerHTML='<div class="mini">选择跟随目标</div>';
  for(const c of cfg.layers)if(c.enabled&&c.kind==='pose'){
    const btn=document.createElement('button');btn.textContent=c.name;
    btn.classList.toggle('on',c.name===cfg.target);
    btn.onclick=()=>chooseTarget(c.name);el.append(btn);
  }
  if(el.children.length===1)el.innerHTML+='<div class="mini">请先添加位姿或里程计</div>';
  menu('targetMenu');
};
function bookmarks(){
  const root=$('bookmarks');root.replaceChildren();
  cfg.bookmarks.forEach((b,i)=>{
    const row=document.createElement('div');row.className='row';
    row.innerHTML='<button title="'+esc(b.fixed)+'">'+esc(b.name)+'</button><button class="square" title="删除收藏">'+icon('x')+'</button>';
    row.firstElementChild.onclick=()=>{view.restore(b);closeMenus()};
    row.lastElementChild.onclick=()=>{cfg.bookmarks.splice(i,1);persist();bookmarks()};
    root.append(row);
  });
}
$('more').onclick=()=>{bookmarks();menu('viewMenu')};
$('saveView').onsubmit=e=>{
  e.preventDefault();const input=e.target.querySelector('input'),name=input.value.trim();
  if(!name)return;
  cfg.bookmarks=cfg.bookmarks.filter(b=>b.name!==name);
  cfg.bookmarks.unshift({...view.bookmark(),name});
  input.value='';persist();bookmarks();
};
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,select,textarea'))return;
  const k=e.key.toLowerCase();
  const map={1:'orbit',2:'top',3:'front',4:'side'};
  const actions={a:'add',p:'pick',m:'measure',f:'fit',r:'center',' ':'pause',escape:'move','5':'follow','+':'in','=':'in','-':'out',tab:'togglePanel'};
  if(map[k])view.setView(map[k]);
  else if(actions[k]){e.preventDefault();if(!e.repeat)$(actions[k]).click()}
  if(k==='escape')closeMenus();
});
syncGlobals();drawLayers();discover();setInterval(discover,3000);schedule(0);
