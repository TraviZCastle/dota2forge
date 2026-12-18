  // 合成成就按账号合并两个难度。只接收合成事件或结算清单，背包里的购入成品不参与。
  const achievementGrid=el('achievement-grid'),achievementQuery=el('achievement-query');
  let achievementFilter='all';
  function earnedFromRows(rows){
    return rows.flatMap(row=>Object.entries(row.equipment||{})
      .filter(([,n])=>Number.isSafeInteger(n)&&n>0).map(([id])=>id));
  }
  function cachedEquipment(){
    const ids=get(personalKey(player.name,'achievements'),[]);
    return Array.isArray(ids)?ids.filter(id=>typeof id==='string'&&items[id]?.crafted):[];
  }
  function unlockEquipment(ids){
    if(!player)return;
    const before=player.unlocked.size;
    for(const id of ids)if(typeof id==='string'&&items[id]?.crafted)player.unlocked.add(id);
    if(before===player.unlocked.size)return;
    // 合并其他标签页在此期间点亮的装备。存储不可用时本次会话仍可查看。
    for(const id of cachedEquipment())player.unlocked.add(id);
    set(personalKey(player.name,'achievements'),[...player.unlocked]);
  }
  function initAchievements(){
    player.unlocked=new Set(cachedEquipment());
    for(const level of ['guide','expert'])for(const slot of ['calm','rush']){
      const saved=get(gameKey(level,slot),null);
      if(saved?.runId&&!saved.legacy&&saved.difficulty===level&&G.valid(saved))
        unlockEquipment(earnedFromRows([{equipment:saved.collection}]));
    }
  }
  function clearAchievements(){
    achievementGrid.replaceChildren();delete achievementGrid.dataset.snapshot;
    achievementQuery.value='';achievementFilter='all';
    el('achievement-count').textContent='';el('achievement-bar').value=0;
    el('achievement-status').textContent='';el('achievement-empty').hidden=true;
    el('achievements').removeAttribute('aria-busy');
  }
  function showAchievementTab(active){
    $('.rank-mode').hidden=active;
    el('scores').hidden=active;el('pagination').hidden=active;
    el('achievements').hidden=!active;
    const reload=$('#ranking [data-home=reload]');
    reload.title=active?'刷新成就':'刷新成绩';reload.setAttribute('aria-label',reload.title);
  }
  function filterAchievements(filter=achievementFilter){
    achievementFilter=filter;
    allSelected('[data-home=collection-filter]','filter',filter);
    const q=achievementQuery.value.trim();
    let visible=0;
    for(const tile of achievementGrid.children){
      const id=tile.dataset.item,earned=player.unlocked.has(id);
      tile.hidden=(filter!=='all'&&earned!==(filter==='unlocked'))||!!q&&!matchItem(id,q);
      if(!tile.hidden)visible++;
    }
    achievementGrid.scrollTop=0;
    const empty=el('achievement-empty');
    empty.hidden=visible>0;
    empty.textContent=q?'没有匹配的装备':filter==='locked'?'全部装备都已合成':'亲手合成第一件装备，点亮收藏。';
  }
  function drawAchievements(){
    const {unlocked}=player;
    const snapshot=[...unlocked].sort().join(',');
    if(achievementGrid.dataset.snapshot===snapshot)return;
    achievementGrid.dataset.snapshot=snapshot;
    el('achievement-count').innerHTML='<b>'+unlocked.size+'</b> / '+outputs.length;
    const bar=el('achievement-bar');bar.max=outputs.length;bar.value=unlocked.size;
    // 同一成品的不同配方只占一个位置，已合成的排在前面。
    const order=outputs.slice().sort((a,b)=>Number(unlocked.has(b))-Number(unlocked.has(a))||G.cost(a)-G.cost(b));
    const html=order.map(id=>{
      const done=unlocked.has(id),name=itemName(id),status=done?'已合成':'未合成';
      return '<button type="button" class="achievement-item '+(done?'unlocked':'locked')+'" data-home="achievement-item" data-item="'+id+
        '" title="'+name+' · '+status+'" aria-label="'+name+'，'+status+'，查看配方">'+
        '<span class="achievement-icon">'+image(id)+icon(done?'check':'lock')+'</span>'+
        '<span class="achievement-name">'+(name.length>5?abbr(id):name)+'</span></button>';
    }).join('');
    achievementGrid.innerHTML=html;
    filterAchievements();
  }
  async function loadAchievements(rev){
    const account=player,level=difficulty;
    const current=()=>player===account&&revision===rev&&!playing&&scope==='achievements';
    for(const id of cachedEquipment())account.unlocked.add(id);
    drawAchievements();
    el('achievements').setAttribute('aria-busy','true');
    el('achievement-status').textContent='正在同步成就…';
    const mine=personalScores(level);
    mine.then(data=>{
      if(!current())return;
      best[level]=Math.max(best[level]||0,data.entries[0]?.score||0);
      el('profile-best').textContent=fmt(best[level]);
    }).catch(()=>{if(current()&&!Object.hasOwn(best,level))el('profile-best').textContent='—'});
    let message='',ids=[];
    try{
      const data=await cloud('achievements');
      ids=data.items;
    }catch(e){
      if(!current())return;
      // 前后端分批发布时，旧服务只能读取两种难度各自的前十，不能拿全服榜代替个人收藏。
      if(e.status===400){
        message='当前仅显示本机记录和两种模式的个人前十。';
        const scores=await Promise.allSettled([mine,personalScores(level==='guide'?'expert':'guide')]);
        ids=earnedFromRows(scores.flatMap(r=>r.status==='fulfilled'?r.value.entries:[]));
      }else message='暂时无法同步，已显示本机收藏。';
    }
    if(!current())return;
    const size=account.unlocked.size;
    unlockEquipment(ids);
    if(account.unlocked.size!==size)drawAchievements();
    el('achievement-status').textContent=message;
    el('achievements').setAttribute('aria-busy','false');
  }
  function viewingAchievements(){
    return !playing&&!!player&&scope==='achievements'&&!el('lobby').hidden;
  }
  // 在大厅查看配方时不读取棋盘，也不提供购买、合成或追踪操作。
  function drawAchievementDetail(id,choices){
    const it=items[id],r=lookup[page.key]||choices[0];
    const status=part=>!items[part].crafted?'基础材料':player.unlocked.has(part)?'已合成':'未合成';
    const parts=r?r.inputs.map(part=>partLink(part,G.cost(part),player.unlocked.has(part)?'forge':'',status(part))).join(''):'';
    const branch=r?'<div class="minor-heading">合成材料'+recipeVariants(choices,r)+'</div>'+
      '<div class="parts-list">'+parts+'</div><div class="detail-total">'+(r.fee?'卷轴费 '+price(r.fee):'免卷轴配方')+'</div>':'';
    box.innerHTML=heading('装备收藏')+'<div class="page-content"><div class="detail-title">'+image(id)+
      '<div><h3>'+it.name+'</h3><p>'+esc(it.en)+'</p><div>'+price(it.price)+'<span class="'+(player.unlocked.has(id)?'achieved':'')+'">'+
      status(id)+'</span></div></div></div>'+branch+upgradeLinks(id)+'</div>';
  }
  achievementQuery.addEventListener('input',()=>filterAchievements());
