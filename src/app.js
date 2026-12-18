(() => {
  'use strict';
  const G=ForgeGame, D=ForgeDB, A=ForgeArt;
  const {items,lookup,base,outputs,byOutput,uses}=D;
  const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], el=id=>document.getElementById(id);
  const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:0});
  const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const iconsRoot=$('#symbols');
  const cleanDoc='<!doctype html>\n'+document.documentElement.outerHTML;
  const artBuiltIn=A.safePack(JSON.parse(el('art-data').textContent));
  const key='relic.forge.v1.';
  const modal=el('modal'), box=el('dialog-body'), tooltip=el('tooltip');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const cache=new WeakMap();
  function put(node,html) {
    if(typeof node==='string')node=el(node);
    if(cache.get(node)!==html){node.innerHTML=html;cache.set(node,html)}
  }
  function get(k,fallback) {
    try{return JSON.parse(localStorage.getItem(key+k))??fallback}catch{return fallback}
  }
  function set(k,v) {
    try{localStorage.setItem(key+k,JSON.stringify(v));return true}catch{return false}
  }
  let prefs={sound:true,mode:'rush',auto:true,...get('prefs',{})};
  let player=null,playing=false,cloudBusy=false,difficulty='guide',pace='rush';
  let best={},s=G.start(),memoryOK=true,previousBest=0;
  const guided=()=>s.difficulty!=='expert';
  const levelName=level=>level==='expert'?'高手模式':'指引模式';
  let art={...artBuiltIn}, localArt={},importMessage='',editId=null,updating=false,previousArt=null;
  let selected=null,drag=null,mutedClick=false,toastTimer=0,tipTimer=0,focusedTip=null;
  let stack=[],page=null,lastFrame=performance.now(),savedSecond=-1;
  let audio=null,screenTime='',timerSecond=-1,blink=null;
  let libraryFilter='all',libraryQuery='',shopSearch='';
  const contextAllowed=()=>playing&&!cloudBusy&&!modal.open && !s.over && !document.hidden;
  const icon=(key,extra='')=>'<svg aria-hidden="true" class="ic '+extra+'"><use href="#i-'+key+'"></use></svg>';
  const coin='<svg aria-hidden="true" class="coin"><use href="#coin"></use></svg>';
  const price=v=>'<span class="price-tag">'+coin+fmt(v)+'</span>';
  const btn=(a,label,cls='secondary',attrs='')=>'<button type="button" class="'+cls+'" data-action="'+a+'" '+attrs+'>'+label+'</button>';
  const itemName=id=>items[id].name;
  const abbr=id=>({tiara_of_selemene:'赛莉蒙妮冠',aghanims_shard:'魔晶',dagon_2:'达贡 2',dagon_3:'达贡 3',dagon_4:'达贡 4',dagon_5:'达贡 5',armlet:'臂章',berserkers_sabatons:'护足',vladmir:'祭品',cyclone:'风杖',ristuls_devotion:'瑞斯图尔',ultimate_scepter_2:'福佑',ultimate_scepter:'神杖',greater_crit:'大炮'}[id]||itemName(id));
  const timeString=t=>Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');
  const seal='<svg class="seal"><use href="#seal-art"></use></svg>';
  const glyphPattern='<svg class="rune-mark" viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="38.5"/><circle cx="55" cy="55" r="43.5" stroke-dasharray=".7 3.57" stroke-width="3"/><circle cx="55" cy="55" r="46"/><path d="m55 5 35 15 15 35-15 35-35 15-35-15L5 55l15-35Z M55 5l35 85L5 55l85-35-35 85-35-85 85 35-85 35Z"/><path fill="currentColor" d="m55 5 3 7-3 7-3-7zM5 55l7-3 7 3-7 3Zm50 50-3-7 3-7 3 7Zm50-50-7 3-7-3 7-3z"/></svg>';
  function image(id) {
    const it=items[id], src=art[id];
    return '<span aria-hidden="true" class="art '+(src?'has-image':'rune')+'" style="--ink:'+it.color+'">'+
      (src?'<img draggable="false" src="'+src+'" alt="">':glyphPattern+'<b>'+it.glyph+'</b>')+'</span>';
  }
  function save() {
    if(!playing||!player)return;
    s.recordAtStart=previousBest;
    if(s.legacy){
      if(!s.over)memoryOK=set('run',s);
      else set('run',null);
    }else{
      const slot=gameKey(s.difficulty,s.mode);
      if(s.over){queueResult(s);set(slot,null)}
      else memoryOK=set(slot,s);
    }
    set('prefs',prefs);
  }
  function dismissNotice(){clearTimeout(toastTimer);el('toast').className='';el('selected-toast').className=''}
  function notify(message,type='') {
    dismissNotice();
    const node=el(selected!==null&&s.board[selected]?'selected-toast':'toast');
    node.className='show '+type;
    node.textContent=message;toastTimer=setTimeout(()=>{node.className=''},2550);
  }
  function unlockAudio() {
    if(!prefs.sound)return;
    try {
      if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();
      if(audio.state==='suspended')audio.resume().catch(()=>{});
    }catch{}
  }
  function note(frequency,delay=0,volume=.035,life=.19,wave='sine',end) {
    if(!prefs.sound || !audio || audio.state!=='running')return;
    const at=audio.currentTime+delay,osc=audio.createOscillator(),amp=audio.createGain();
    osc.type=wave;osc.frequency.setValueAtTime(frequency,at);
    if(end)osc.frequency.exponentialRampToValueAtTime(end,at+life);
    amp.gain.setValueAtTime(.00001,at);amp.gain.exponentialRampToValueAtTime(volume,at+.009);
    amp.gain.exponentialRampToValueAtTime(.00001,at+life);
    osc.connect(amp);amp.connect(audio.destination);osc.start(at);osc.stop(at+life+.03);
  }
  function sound(name) {
    if(!prefs.sound)return;
    if(name==='craft') {
      [392,587.33,784,1174.66].forEach((f,i)=>{note(f,i*.068,.056,.65);note(f*2.01,i*.068,.011,.36)});
    }else if(name==='sell') {
      note(1160,0,.04,.24);note(1736,.052,.033,.3);note(2322,.079,.012,.27);
    }else if(name==='buy'){
      note(255,0,.048,.15,'triangle',85);note(868,.015,.024,.17);note(652,.043,.013,.23);
    }else if(name==='refresh'){[310,392,467].forEach((f,i)=>note(f,i*.036,.042,.18,'triangle'))}
    else if(name==='over'){[294,247,196,147].forEach((f,i)=>note(f,i*.16,.065,.79,'triangle'))}
    else if(name==='warn'){note(495,0,.018,.13)}
    else if(name==='fail'){note(190,0,.036,.18,'triangle',92)}
    else note(356,0,.032,.13,'triangle',250);
  }
  function renderHeader() {
    el('game').classList.toggle('expert',!guided());
    el('current-level').textContent=s.legacy?'旧版练习':levelName(s.difficulty);
    $('.tools [data-action=book]').hidden=!guided();
    el('auto').hidden=!guided();
    el('gold').textContent=fmt(s.gold);
    el('score').textContent=fmt(s.score);
    el('best').textContent=best[s.mode]===undefined&&!s.score&&!previousBest?'—':fmt(Math.max(best[s.mode]||0,previousBest,s.score));
    for(const k of ['gold','score','best']){const node=el(k),len=node.textContent.length;node.classList.toggle('big-value',len>6);node.classList.toggle('long-value',len>9)}
    put('sound',icon(prefs.sound?'sound':'mute'));
    el('sound').setAttribute('aria-pressed',String(prefs.sound));
    el('sound').title=prefs.sound?'关闭音效（M）':'开启音效（M）';

  }
  function refreshWatch() {
    const rush=s.mode==='rush',sec=Math.ceil(s.remaining),waiting=rush && G.due(s)<0;
    const time=waiting?'—':rush?String(sec):'∞';
    if(screenTime!==time) {
      el('time').textContent=time;screenTime=time;
      if(s.started && !s.over && rush && !waiting && sec<=3 && sec>0 && timerSecond!==sec && contextAllowed())sound('warn');
      timerSecond=sec;
      el('watch').classList.toggle('warn',rush&&!waiting&&s.remaining<=3);
    }
    el('progress').style.transform='scaleX('+(waiting?0:rush?Math.max(0,s.remaining/G.period(s)):1)+')';
  }
  function endWarning(action,reason){
    const outcome={full:'占满十格',money:'金币归零',stuck:'会卡死'}[reason];
    return outcome?action+'后'+outcome+'，本局结束':'';
  }
  function refreshWarning(){
    const fee=G.RULES.refresh;
    if(s.over||s.gold<fee)return '';
    if(s.gold===fee)return endWarning('刷新','money');
    if(s.gold>=fee*2 || s.gold+G.cashable(s)>=fee*2)return '';
    // 在副本中执行最后一次可能导致卡死的刷新，不改变真实货架和随机数。
    const preview=structuredClone({...s,history:[],tape:undefined});
    G.act(preview,{kind:'refresh'});
    return endWarning('刷新',preview.over);
  }
  function renderWatch(warning) {
    const next=G.incoming(s),rush=s.mode==='rush',id=next?.id;
    put('clock-label',rush&&id?'秒':'');
    put('mode',(rush?'限时模式':'悠闲模式')+icon('down'));
    put('watch-head',rush?'下次入场':'自动进货');
    put('incoming',rush?(id?image(id)+'<span>'+itemName(id)+'</span>'+price(G.cost(id)):'<span class="alert">暂无可购材料</span>'):'已关闭');
    put('watch-sub',!rush?'手动选购货架材料':!id?(warning?'进货暂停，刷新会结算':s.gold>=G.RULES.refresh?'进货暂停，可刷新货架':'进货暂停，请出售或合成'):!s.started?'首次购买后开始计时':'每 '+G.period(s)+' 秒自动买入');
    refreshWatch();
  }
  const stockNumbers=id=>s.shop.flatMap((x,i)=>x===id?[i+1]:[]);
  function stockState(id){
    const at=stockNumbers(id),unlock=G.unlockScore(id);
    if(at.length)return '货架第 '+at.join('、')+' 格';
    if(unlock===undefined)return '已下架';
    return unlock>s.score?fmt(unlock)+' 分解锁':'待刷新';
  }
  function renderShop(warning) {
    const next=G.nextTier(s.score),level=G.tierFor(s.score);
    const progress=next?100*(s.score-level.score)/(next.score-level.score):100;
    put('stock-level',(next?'下一档 '+fmt(next.score)+' 分':'全价位已解锁')+'<i><b style="width:'+progress+'%"></b></i>');
    el('stock-level').title=next?'再得 '+fmt(next.score-s.score)+' 分，可刷出 '+fmt(Math.min(...next.pool.map(G.cost)))+' 金起的新材料':'60 种基础材料均可刷出';
    put('target',[['forge','合成槽'],['stash','仓库']].map(([zone,label])=>btn('target',label,'','data-zone="'+zone+'" aria-pressed="'+(s.target===zone)+'"')).join(''));
    put('roll',(warning?'<span class="risk-label">刷新<small>即结算</small></span>':icon('refresh')+'刷新')+price(G.RULES.refresh));
    const fee=G.RULES.refresh;
    const roll=el('roll');
    roll.classList.toggle('poor',s.gold<fee);
    roll.classList.toggle('at-risk',!!warning);
    roll.title=warning||(s.gold<fee?'刷新还差 '+fmt(fee-s.gold)+' 金':'花费 '+fee+' 金刷新全部 5 件商品（R）');
    roll.setAttribute('aria-label','刷新商店，花费 '+fee+' 金，快捷键 R'+(warning?'，'+warning:''));
    const pin=lookup[s.pinned],need=pin?G.plan(s,pin).missing:[];
    const monitored=G.due(s);
    put('shop',s.shop.map((id,i)=>{
      const it=items[id],tracked=need.includes(id);
      const mark=s.mode==='rush'&&i===monitored;
      const tags=(tracked?'<span class="tracked-tag">'+icon('pin')+'</span>':'')+(mark?'<span class="incoming-tag">'+icon('enter')+'</span>':'');
      return '<button type="button" class="good '+(it.price>s.gold?'too-much ':'')+(it.name.length>5?'long-title ':'')+(tracked?'needed':'')+'" style="--ink:'+it.color+'" data-index="'+i+'" data-id="'+id+'" aria-label="购买'+it.name+'，'+it.price+' 金，快捷键 '+(i+1)+(mark?'，计时结束自动购买':'')+'">'+
       '<span class="key">'+(i+1)+'</span>'+tags+image(id)+'<span class="good-name">'+it.name+'</span><span class="goods-cost">'+coin+fmt(it.price)+'</span></button>';
    }).join(''));
  }
  function emptySymbol(field) {
    return field?'<svg class="empty-symbol" viewBox="0 0 48 48" aria-hidden="true"><path d="m24 1 9 9-9-5-9 5zm0 46 9-9-9 5-9-5zM1 24l9-9-5 9 5 9zm46 0-9-9 5 9-5 9z" fill="currentColor" opacity=".52"/><path d="M8 24 24 8l16 16-16 16z" stroke="currentColor" fill="none" opacity=".4"/><path d="M24 15v18m-9-9h18" stroke="currentColor" stroke-width="2"/></svg>':
      '<svg class="empty-symbol" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2 30 16 16 30 2 16Z" stroke="currentColor" fill="none"/><path d="M16 8 24 16 16 24 8 16Z" fill="currentColor" opacity=".62"/></svg>';
  }
  let scrollChoice=null;
  function selectedScroll(options=G.scrollOptions(s)){
    return options.find(t=>t.r.key===scrollChoice && t.ready)||options[0];
  }
  function renderScroll() {
    const options=G.scrollOptions(s), t=selectedScroll(options),r=t?.r;
    const buy=el('scroll-buy');
    if(!options.some(o=>o.r.key===scrollChoice && o.ready))scrollChoice=null;
    buy.classList.toggle('available',!!t?.ready);
    buy.setAttribute('aria-disabled',String(!t?.ready));
    buy.dataset.key=r?.key||'';
    const fee=r?fmt(r.fee):'', title=r?'合成'+itemName(r.id)+'，卷轴 '+fee+' 金':'把付费配方的材料放入合成槽';
    buy.title=title+'（Q）';
    buy.setAttribute('aria-description',title);
    put(buy,'<img class="scroll-art" src="'+ForgeScroll+'" alt="" draggable="false"><span>购买卷轴</span>'+(r?price(r.fee):'')+'<kbd>Q</kbd>');
    const label=r?(t.ready?'将合成':'还差 '+fmt(r.fee-s.gold)+' 金'):'';
    if(!guided()){
      put('scroll-info','<span>购买后直接合成</span>');
      buy.title='购买匹配的卷轴（Q）';buy.setAttribute('aria-description',r?'需支付 '+fee+' 金':'购买后直接合成');
      return;
    }
    let info;
    if(r){
      const text=image(r.id)+'<span><small class="'+(t.ready?'':'alert')+'">'+label+'</small><b>'+abbr(r.id)+'</b></span>'+
        (options.length>1?'<em>'+options.length+' 选 1 '+icon('down')+'</em>':icon('right'));
      info=btn(options.length>1?'choices':'inspect',text,'choice-preview','data-detail="'+r.id+'" title="'+(options.length>1?'切换合成目标':'查看'+itemName(r.id)+'配方')+'"');
    } else {
      const inStash=D.recipes.filter(r=>r.fee).map(r=>G.status(s,r)).filter(v=>v.all&&v.held).sort((a,b)=>Number(b.tracked)-Number(a.tracked)||b.field-a.field||a.r.fee-b.r.fee)[0];
      const protectedParts=s.pinned && D.recipes.some(r=>r.fee && G.status(s,r).field===r.inputs.length);
      info=inStash?btn('stage',icon('swap')+'调入'+abbr(inStash.r.id)+'材料','stage-link','data-key="'+inStash.r.key+'"'):
        protectedParts?'<span>材料已为追踪配方预留</span>':'<span>材料齐全后自动匹配卷轴</span>';
    }
    put('scroll-info',info);
  }
  function renderBoard() {
    const occupied=G.count(s);
    const reserved=s.pinned?G.plan(s,lookup[s.pinned]).reserved:new Set();
    for (const [zone,indices,title] of [['stash',G.STASH,'仓库'],['forge',G.FIELD,'合成槽']]) {
      const n=indices.filter(i=>s.board[i]).length;
      const badge=el(zone+'-count');
      put(badge,'<b>'+n+'</b> / 5');badge.classList.toggle('full',n===5);
      const tiles=indices.map(i=>{
        const id=s.board[i], it=items[id];
        const cls=(it?'filled':'empty')+(it?.crafted?' product':'')+(i===selected?' selected':selected!==null?' valid-drop':'');
        return '<button type="button" class="slot '+cls+'" data-slot="'+i+'" aria-pressed="'+(i===selected)+'" aria-label="'+title+'第'+(i%5+1)+'格，'+(it?it.name:'空')+'" '+(id?'data-id="'+id+'"':'')+'>'+
          (it?image(id)+'<span class="slot-name">'+abbr(id)+'</span>'+(reserved.has(i)?'<span class="tracked-tag">'+icon('pin')+'</span>':it.crafted?'<span class="done-tag">'+icon('star')+'</span>':''):emptySymbol(zone==='forge'))+'</button>';
      }).join('');
      put(zone,tiles);
    }
    put('stash-hint',occupied>=8?'<span class="alert">'+icon('warn')+' 仅剩 '+(10-occupied)+' 格，满 10 格结束</span>':'暂存装备，不参与合成');
    put('bonus-label',icon('spark')+'合成奖励 '+G.RULES.bonusPercent+'%');
    el('auto').setAttribute('aria-checked',String(s.auto));
    el('auto').title=s.auto?'免卷轴配方自动合成，付费卷轴需主动购买':'免卷轴配方也需手动选择合成';
    const productValue=s.board.reduce((sum,id)=>sum+(items[id]?.crafted?items[id].price:0),0);
    if(selected!==null && s.board[selected]){
      const id=s.board[selected],it=items[id],other=selected<5?'forge':'stash';
      const canMove=G.free(s,other)!==undefined;
      put('selection','<div class="tray-side">'+btn('deselect',icon('close'),'tool','aria-label="取消选择"')+
        '<strong>'+abbr(id)+'</strong><span class="sale-tag">'+(it.crafted?'成品原价':'材料半价')+'</span></div>'+
        '<div class="tray-side">'+(guided()?btn('inspect',icon('book')+'配方','text-button','data-detail="'+id+'"'):'')+
        btn('transfer',icon('swap')+(canMove?(selected<5?'移入合成槽':'移入仓库'):'点格交换'),'text-button',canMove?'':'disabled')+'</div>');
      put('tray',btn('sell',icon('coinbag')+'出售 '+price(G.resale(id)),'sell-action','data-sell="1"'));
    } else {
      put('selection','<div class="instructions">'+icon('mouse')+'<span>点击购买</span><em></em><span>拖动换位</span><em></em><span class="mouse-hint">右键出售</span><span class="touch-hint">点选出售</span></div>'+
        '<div class="sell-info">成品全价<span>·</span>材料半价</div>');
      put('tray',btn('sellAll',icon('coinbag')+'出售全部成品'+(productValue?price(productValue):''),'sell-action '+(!productValue?'idle':''),
       'data-sell="1" aria-disabled="'+!productValue+'" title="售出全部合成装备。拖入一件物品可单独出售。"'));
    }
    renderScroll();
  }
  function partsLine(t) {
    const row=t.parts.map(p=>{
      const note=itemName(p.id)+' · '+(p.where==='forge'?'合成槽':p.where==='stash'?'仓库':items[p.id].crafted?'查看合成方法':p.where==='shop'?'货架第 '+(p.index+1)+' 格':stockState(p.id));
      const sign=p.where==='shop'?'<em>'+(p.index+1)+'</em>':p.slot!==undefined?icon('check'):'';
      return btn('inspect',image(p.id)+sign,'part '+p.where,'data-detail="'+p.id+'" title="'+note+'" aria-label="'+note+'"');
    });
    if(t.r.fee)row.push('<span class="part scroll-part" title="卷轴 '+fmt(t.r.fee)+' 金"><img src="'+ForgeScroll+'" alt="卷轴"><small>'+fmt(t.r.fee)+'</small></span>');
    return '<div class="form-parts">'+row.join('<span class="plus">+</span>')+'</div>';
  }
  function recipeUnlock(r){
    return Math.max(0,...G.wanted(s,r).map(G.unlockScore));
  }
  function recipeRow(t) {
    const {r,field,held,all,inShop,tracked}=t, it=items[r.id];
    const threshold=recipeUnlock(r);
    const quick=all?(r.fee?(held?'stage':'inspect'):'free'):'inspect';
    const fee=r.fee?'卷轴 '+fmt(r.fee):'免卷轴';
    const detail=all?(r.fee?(held?'调入材料':r.fee>s.gold?'还差 '+fmt(r.fee-s.gold)+' 金':'可购卷轴'):held?'调入并合成':'立即合成'):
      (threshold>s.score?'再得 '+fmt(threshold-s.score)+' 分':t.step?'追踪所需':inShop?'货架可凑齐':'已备 '+(field+held)+' / '+r.inputs.length);
    return '<article class="rec '+(tracked?'selected-rec':'')+'"><button class="item-line" data-recipe="'+r.key+'" data-quick="'+quick+'" aria-label="'+it.name+'，'+r.price+' 分，'+fee+'，'+(quick==='inspect'?'查看配方':detail)+'">'+
      image(r.id)+'<div><div class="recipe-title"><span>'+(tracked?icon('pin'):'')+(it.name.length>=8?abbr(it.id):it.name)+'</span>'+
      '<span class="reward">+'+fmt(it.price)+' 分</span></div><div class="recipe-desc"><span class="'+(all?'rec-go':inShop?'buyable':'')+'">'+detail+'</span>'+
      (r.fee?'':'<span>免卷轴</span>')+'</div></div>'+icon('right')+'</button>'+partsLine(t)+'</article>';
  }
  function renderGuide(warning) {
    const isGuide=guided();
    $('.guide').hidden=!isGuide;el('live-stats').hidden=isGuide;
    put('summary','<div><small>已合成</small><strong>'+fmt(s.made)+' <small>件</small></strong></div><div><small>累计售出</small><strong>'+coin+fmt(s.sales)+'</strong></div>'+icon('note'));
    if(!isGuide){
      const inventory=Object.entries(s.collection).filter(([id])=>items[id]?.crafted);
      put('live-stats','<div class="guide-head"><h2>'+icon('blades')+'本局战绩</h2></div><div class="expert-numbers"><span>合成奖励 <b>+'+fmt(s.bonus)+'</b></span><span>卷轴花费 <b>'+fmt(s.fees)+'</b></span></div>'+
        (inventory.length?'<div class="live-collection">'+inventory.map(([id,n])=>'<div title="'+itemName(id)+'">'+image(id)+'<span>'+abbr(id)+'</span><b>×'+fmt(n)+'</b></div>').join('')+'</div>':
        '<div class="empty-trophy">'+icon('blades')+'<span>尚未合成装备</span></div>'));
      put('recommendations','');put('nearby','');
      put('footnote',warning?icon('warn')+warning:icon('info')+(memoryOK?'高手模式 · 本局不显示合成提示':'浏览器无法保存本局进度'));
      put('session-note','<span><kbd>S</kbd>商店</span><span><kbd>Q</kbd>购买卷轴</span><span><kbd>空格</kbd>暂停</span>');
      return;
    }
    const viable=G.ranked(s);
    const list=viable.filter(t=>t.tracked||recipeUnlock(t.r)<=s.score).slice(0,3);
    put('nearby','能凑齐 '+viable.filter(t=>(t.all||t.inShop)&&t.need<=s.gold).length+icon('right'));
    put('recommendations',list.map(recipeRow).join(''));

    const goal=s.pinned?lookup[s.pinned]:null;
    const needScore=goal?recipeUnlock(goal)-s.score:0;
    const tip=!G.incoming(s)?(s.gold>=G.RULES.refresh?'暂无买得起的材料，按 R 刷新货架':'暂无买得起的材料，可先出售装备或合成'):goal?'正在追踪 <b>'+itemName(goal.id)+'</b>'+(needScore>0?'，再得 '+fmt(needScore)+' 分可解锁全部材料':'，标记材料已为此配方预留'):
        s.started?'按 S 查看材料与解锁积分，按 B 查询合成配方':'点击货架购买材料，或按 R 花费 <b>'+G.RULES.refresh+' 金</b>刷新五个货架位';
    put('footnote',warning?icon('warn')+warning:icon('info')+tip);
    put('session-note',!memoryOK?'当前浏览器无法存档':'<span><kbd>S</kbd>商店</span><span><kbd>B</kbd>图鉴</span><span><kbd>空格</kbd>暂停</span>');
  }
  function render() {
    if(selected!==null && !s.board[selected])selected=null;
    const warning=refreshWarning();
    renderHeader();renderShop(warning);renderBoard();renderWatch(warning);renderGuide(warning);
  }
  function choose(slot) {
    dismissNotice();
    if(slot===null || slot===selected){selected=null;renderBoard();return}
    if(selected!==null){run({kind:'move',from:selected,to:slot});return}
    if(s.board[slot]){sound('soft');selected=slot;renderBoard()}
    else notify(slot<5?'将商店材料拖到此处，或把购买位置切到仓库':'点击商店材料就能买入，也可以拖到此处');
  }
  function run(action) {
    if(!playing||cloudBusy||s.over)return;
    hideTip();dismissNotice();const result=G.act(s,action);
    if(!result.ok){notify(result.error,'warn');sound('fail');return false;}
    if(action.kind==='auto')prefs.auto=s.auto;
    if(action.kind==='pin'||action.kind==='scroll')scrollChoice=null;
    if(action.kind==='stage')scrollChoice=action.key;
    if(!['pin','auto','target'].includes(action.kind))selected=null;
    if(action.kind==='pin') notify(s.pinned?'已追踪「'+itemName(lookup[s.pinned].id)+'」':'已取消追踪');
    if(action.kind==='target' && !modal.open && G.free(s,s.target)===undefined)notify('这一排已满，新购装备将放到另一排。');
    if(action.kind==='auto')notify(s.auto?'免卷轴配方将自动合成':'材料集齐后，请在合成指引中手动合成');
    if(action.kind==='stage')notify('已调入材料，点击「购买卷轴」完成合成');
    finish(result.events);
    return true;
  }
  function finish(events) {
    const crafts=events.filter(e=>e.kind==='craft');
    const buys=events.filter(e=>e.kind==='buy');
    const sells=events.filter(e=>e.kind==='sell');
    if(crafts.some(e=>e.slots.includes(selected)))selected=null;
    save();render();
    if(s.over) {
      cancelDrag();hideTip();dismissNotice();
      sound('over');showPage('over',{},true);if(!s.legacy)flushScores();return;
    }
    if(crafts.length) {
      const gain=crafts.reduce((x,e)=>x+e.bonus,0),score=crafts.reduce((x,e)=>x+e.score,0),fee=crafts.reduce((x,e)=>x+e.fee,0);
      const last=crafts.at(-1);
      notify((crafts.length>1?crafts.length+' 连合成 · ':'合成 ')+itemName(last.id)+'  +'+fmt(score)+' 分  +'+fmt(gain)+' 金'+(fee?'  卷轴 −'+fmt(fee):''),'success');
      sound('craft');burst(last.dest);pulse(el('score'));
    } else if(sells.length){
      const total=sells.reduce((v,e)=>v+e.amount,0);
      notify((sells.length>1?'卖出 '+sells.length+' 件成品':(sells[0].raw?'半价出售 ':'出售 ')+itemName(sells[0].id))+'  +'+fmt(total)+' 金','income');
      sound('sell');pulse(el('gold'));
    } else if(buys.length) {
      const e=buys.at(-1);
      if(e.fall)notify('自动买入 '+itemName(e.id)+'  −'+fmt(e.amount)+' 金');
      else if((e.dest<5)!==(s.target==='stash'))notify(itemName(e.id)+' 已放入'+(e.dest<5?'仓库':'合成槽'));
      sound('buy');
      fly(e.index,e.dest,e.id);
    } else if(events.some(e=>e.kind==='refresh')){sound('refresh');pulse(el('shop'))}
    else sound('soft');
    if(G.count(s)===9 && buys.length && !crafts.length)notify('仅剩一格，填满就会结算。请先出售或合成。','warn');
  }
  function pulse(node) {
    if(!node || reduced.matches)return;
    node.animate([{filter:'brightness(1.85)',transform:'scale(1.04)'},{filter:'none',transform:'scale(1)'}],{duration:390,easing:'ease-out'});
  }
  function fly(index,slot,id) {
    if(reduced.matches)return;
    const from=$('[data-index="'+index+'"] .art'),to=$('[data-slot="'+slot+'"]');
    if(!from||!to)return;
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    const wrap=document.createElement('div');wrap.className='fly';
    Object.assign(wrap.style,{width:a.width+'px',height:a.height+'px',left:a.x+'px',top:a.y+'px'});
    wrap.innerHTML=image(id);el('fx').append(wrap);
    const anim=wrap.animate([{transform:'translate(0,0) scale(.8)',opacity:.98},{transform:'translate('+(b.x-a.x)+'px,'+(b.y-a.y)+'px) scale(.91)',opacity:.32}],{duration:233,easing:'cubic-bezier(.25,.64,.37,1)'});
    anim.onfinish=()=>wrap.remove();
    pulse(to);
  }
  function burst(slot) {
    const target=$('[data-slot="'+slot+'"]');if(!target || reduced.matches)return;
    pulse(target);
    el('smith').animate([{filter:'brightness(1.68) saturate(1.2)'},{filter:'brightness(1)'}],{duration:560,easing:'ease-out'});
    const r=target.getBoundingClientRect();
    for(let i=0;i<27;i++){
      const spark=document.createElement('i');spark.className='spark';
      const size=Math.random()*4+2;
      Object.assign(spark.style,{left:r.x+r.width*.5+'px',top:r.y+r.height*.47+'px',height:size+'px',width:size+'px',background:i%3?'#ffd984':'#7fffda'});
      el('fx').append(spark);
      const a=2*Math.PI*i/27,d=(.52+Math.random()*.83)*r.height;
      spark.animate([{opacity:1,transform:'scale(1) rotate(45deg)'},{opacity:0,transform:'translate('+(Math.sin(a)*d)+'px,'+(Math.cos(a)*d-18)+'px) scale(.45) rotate(175deg)'}],{duration:446+Math.random()*380,easing:'cubic-bezier(.15,.66,.4,1)'}).onfinish=()=>spark.remove();
    }
  }
  function clock(now) {
    requestAnimationFrame(clock);
    const dt=(now-lastFrame)/1000;lastFrame=now;
    if(!contextAllowed() || !s.started || dt<=0 || drag?.active)return;
    const result=G.tick(s,Math.min(dt,1));
    if(result.events.length) {
      if(drag?.from?.hasAttribute('data-index'))cancelDrag();
      finish(result.events);
    }
    if(s.mode==='rush')refreshWatch();
    const sec=Math.floor(s.elapsed);
    if(savedSecond!==sec){savedSecond=sec;save()}
  }
  // DIALOGS
