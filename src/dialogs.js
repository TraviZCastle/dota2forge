  function pair(k,v,classes='') {return '<div class="pair '+classes+'"><dt>'+k+'</dt><dd>'+v+'</dd></div>'}
  function heading(title,canClose=true) {
    return '<div class="modal-head">'+(stack.length?btn('back',icon('left'),'tool','aria-label="返回"'):'')+
      '<h2 id="modal-title">'+title+'</h2>'+(canClose?btn('close',icon('close'),'tool','aria-label="关闭"'):'')+'</div>';
  }
  function showPage(kind,args={},replace=false) {
    if(!playing&&!(kind==='detail'&&viewingAchievements()))return;
    if(playing&&!guided()&&['book','detail','guide','import','resetArt'].includes(kind))return;
    hideTip();cancelDrag();
    if(!modal.open || replace){stack=[]}
    else if(page){
      const focused=[...box.querySelectorAll('button')].indexOf(document.activeElement);
      stack.push({...page,scroll:modal.scrollTop,focused,listOpen:box.querySelector('.shopping-list')?.open});
    }
    page={kind,...args};drawPage();
    if(!modal.open)modal.showModal();
    document.body.classList.add('in-modal');modal.scrollTop=0;
    if(['book','store'].includes(kind) && matchMedia('(pointer:fine)').matches)box.querySelector('.search input')?.focus({preventScroll:true});
  }
  function back() {
    if(updating||cloudBusy)return;
    if(stack.length){
      page=stack.pop();drawPage();
      if(page.listOpen)box.querySelector('.shopping-list')?.setAttribute('open','');
      modal.scrollTop=page.scroll||0;
      box.querySelectorAll('button')[page.focused]?.focus({preventScroll:true});
    }
    else closePages();
  }
  function closePages(force=false) {
    if(force)clearMilestones();
    cancelPreview();
    if((updating||cloudBusy) && !force)return;
    if(playing && s.over && !force) {showPage('over',{},true);return;}
    stack=[];page=null;modal.close();box.replaceChildren();document.body.classList.remove('in-modal');
  }
  function drawPage() {
    const kind=page.kind;
    modal.className='dialog-'+kind;
    if(kind==='help'&&!guided()){
      box.innerHTML=heading(levelName(s.difficulty))+'<div class="page-content guide-text"><p>没有配方提示和装备图鉴。免卷轴装备自动合成，付费升级请点击「购买卷轴」或按 Q，选择已集齐的成品后扣款。取消不花金币。</p><p class="explain-box">合成按总价加分，另奖 '+G.RULES.bonusPercent+'% 金币。十二格全满、金币归零，或变卖后仍无法刷新也不能合成时结算。</p><p>点击商品或按 1 到 6 优先存入仓库，仓库满后放入背包。右键或按住 Shift 购买可优先放入背包。购买仅限六格货架。按 S 查看商品和解锁积分，按 R 花 '+G.RULES.refresh+' 金刷新六格。货架会出现可继续合成的成品，直接买入不加分。选中物品可移动或出售，按空格暂停。</p></div><div class="modal-foot">'+btn('close','知道了','primary')+'</div>';
    }else if(kind==='help') {
      box.innerHTML=heading('玩法说明')+'<div class="page-content guide-text">'+
      '<div class="how-intro">'+seal+'<p>从 <b>3,000 金</b>开始经营工坊。合成装备就能得分，把成品卖掉，再用本钱和奖励冲击更高纪录。</p></div>'+
      '<ol class="how"><li><b>购买与放置</b><p>点击刷新或按 <kbd>R</kbd>，花 <b>'+G.RULES.refresh+' 金</b>更换六件商品。只能在六格货架买入。「全部商品」可查阅 '+base.length+' 种基础材料和 '+G.intermediates.length+' 种可进阶成品。点击商品或按 1 到 6 优先存入仓库，仓库满后放入背包。右键或按住 Shift 购买可优先放入背包，也可直接拖入空格。背包和仓库各六格。</p></li>'+
      '<li><b>合成与升级</b><p>长按装备或购买卷轴的图标查看配方，松手不会购买。免卷轴配方默认在背包里自动合成，仓库中的材料可通过指引调入并合成。点击<b>购买卷轴</b>或按 <kbd>Q</kbd>。背包里只有一种可合成的成品且没有预留冲突时，按显示的价格直接购买。有多种配方、预留材料或材料在仓库时，选择成品后再扣款，所需材料会自动调入。关闭选择框不扣款。合成后按总价加分，另奖 <b>'+G.RULES.bonusPercent+'%</b> 金币。保留中间件继续合成，每次升级都能得分。背包、仓库或货架有一件所需材料，合成指引就会推荐。背包和仓库里已有的材料越多越靠前，件数相同时按成品总价从高到低排列。点击材料或上级装备可逐级查看配方。追踪配方会预留材料，手动购买卷轴仍能选择其他装备。</p></li>'+
      '<li><b>移位与出售</b><p>拖动装备，或先点装备再点目标格，可以移动或交换。选中后按出售，或右键快速售出。</p></li>'+
      '<li><b>结算条件</b><p>即时合成后十二格全满或金币归零时结算。即使卖出装备也凑不够刷新费，且货架、仓库、背包凑不出可负担的配方时，按卡死结算。</p></li></ol>'+
      '<div class="shortcuts"><span><kbd>S</kbd> 全部商品</span><span><kbd>1–6</kbd> 买入仓库</span><span><kbd>Shift</kbd> + 数字 放入背包</span><span><kbd>Q</kbd> 购买卷轴</span><span><kbd>Shift + Q</kbd> 查看配方</span><span><kbd>R</kbd> 刷新</span><span><kbd>B</kbd> 图鉴</span><span><kbd>空格</kbd> 暂停</span><span><kbd>M</kbd> 音效</span><span><kbd>Esc</kbd> 返回</span></div>'+
      '<p class="tiny">物品价格和配方参考 Liquipedia Dota 2，取自本机 2026-12-16 的物品清单。奖励和补货规则为本游戏设定。图标可从本机导入。</p></div>'+
      '<div class="modal-foot">'+btn('import',icon('image')+'图标管理')+btn('book',icon('book')+'装备图鉴')+btn('close','知道了','primary')+'</div>';
    } else if(kind==='pause') {
      box.innerHTML=heading('游戏暂停')+'<div class="page-content center">'+seal+'<h3>'+levelName(s.difficulty)+'</h3><div class="pause-meta">本局 '+fmt(s.score)+' 分  ·  已合成 '+s.made+' 件</div>'+
        '<div class="pause-actions">'+btn('close',icon('play')+'继续游戏','primary')+btn('restart',icon('refresh')+'重新开始')+btn('home',icon('home')+'保存并返回大厅')+btn('end',icon('note')+'结算本局','secondary',s.started?'':'disabled')+'</div></div>';
    } else if(kind==='end') {
      const caption=s.legacy?'结束这局旧版练习，不会保存到云端。':'结束本局，并将 '+fmt(s.score)+' 分和已合成装备保存到「'+levelName(s.difficulty)+'」榜单。';
      box.innerHTML=heading('结算本局')+'<div class="page-content"><p>'+caption+'</p></div><div class="modal-foot">'+btn('close','继续游戏')+btn('settle','确认结算','primary')+'</div>';
    } else if(kind==='restart') {
      const message='放弃本局 '+fmt(s.score)+' 分的进度，以 3,000 金重新开始。本局不会计入历史记录或排行榜。';
      box.innerHTML=heading('重新开局')+'<div class="page-content"><p class="explain-box">'+message+'</p></div><div class="modal-foot">'+btn('back','取消')+btn('newRun','重新开局','primary')+'</div>';
    } else if(kind==='over') {
      const reason={full:'十二格全满',money:'资金耗尽',stuck:'卡死 · 无法刷新或合成',unpaid:'金币不足',settled:'已主动结算'}[s.over];
      const advice=s.over==='full'?'及时出售成品，可以给下一件材料腾出空位。':s.over==='stuck'?'变卖全部装备也不足 '+G.RULES.refresh+' 金，当前货架和已有装备无法完成合成。':s.over==='settled'?'':'留意金币余额，提前为下一次合成留出预算。';
      box.innerHTML=heading('本局结束',false)+'<div class="page-content center"><div class="end-reason">'+reason+'</div>'+
        '<div class="end-score">'+fmt(s.score)+'</div><div class="end-label">'+(s.score>previousBest?'刷新最高纪录':'本局积分')+'</div>'+
        '<dl class="end-stats">'+pair('本模式最高',fmt(Math.max(best[s.difficulty]||0,s.score)))+pair('合成装备',s.made+' 件')+pair('奖励金币',price(s.bonus))+pair('累计售出',price(s.sales))+pair('刷新商店',s.rolls+' 次')+pair('游戏难度',levelName(s.difficulty))+'</dl><p class="tiny">'+advice+'</p><div id="sync-state" role="status">'+syncLine()+'</div></div>'+
        '<div class="modal-foot">'+btn('history',icon('note')+'明细','text-button')+btn('home','返回大厅')+btn('records','历史记录')+btn('newRun',icon('refresh')+'再来一局','primary')+'</div>';
    } else if(kind==='history') {
      const list=s.history.filter(e=>e && items[e.id] || e?.kind==='refresh');
      box.innerHTML=heading('本局明细')+'<div class="page-content"><dl class="end-stats">'+
        pair('开局金币',price(G.RULES.start))+pair('合成奖励','+'+fmt(s.bonus))+pair('购入商品','−'+fmt(s.spent))+pair('购买卷轴','−'+fmt(s.fees))+
        pair('累计出售','+'+fmt(s.sales))+pair('刷新开销','−'+fmt(s.refreshSpent))+pair('剩余金币',price(s.gold))+pair('积分',fmt(s.score))+'</dl>'+
        '<div class="minor-heading">交易记录 <span>最多显示最近 40 条</span></div>'+
        (list.length?'<div class="logs">'+list.map(e=>{
          const t=({buy:'买入',craft:'合成',sell:'售出',refresh:'刷新商店'})[e.kind]||'';
          const info=e.kind==='craft'?'奖励 +'+fmt(e.bonus)+(e.fee?' · 卷轴 −'+fmt(e.fee):''):((e.kind==='sell'?'+':'−')+fmt(e.amount)+' 金');
          return '<div class="log-row">'+(e.id?image(e.id):icon('refresh'))+'<span>'+t+' '+(e.id?itemName(e.id):'')+'</span><b class="'+(e.kind==='craft'||e.kind==='sell'?'in-hand':'')+'">'+info+'</b></div>';
        }).join('')+'</div>':'<p class="empty-message">本局还没有交易。</p>')+'</div>';
    } else if(kind==='choices'){
      drawScrollChoices();
    } else if(kind==='guide'){
      drawExpandedGuide();
    } else if(kind==='store'){
      drawStore();
    } else if(kind==='book'){
      const tab=(value,label)=>btn('libraryFilter',label,'','data-filter="'+value+'" aria-pressed="'+(libraryFilter===value)+'"');
      box.innerHTML=heading('装备图鉴')+'<div class="page-content"><div class="catalog-tools"><label class="search">'+icon('search')+'<input id="query" value="'+esc(libraryQuery)+'" placeholder="搜名称、简称或材料" aria-label="查找装备" autocomplete="off"></label><div class="segmented">'+tab('all','成品 '+outputs.length)+tab('base','材料 '+base.length)+tab('near','可凑齐')+'</div></div><div id="catalog"></div></div>';
      drawCatalog();
    } else if(kind==='detail'){
      drawDetail();
    } else if(kind==='import'){
      drawArt();
    } else if(kind==='resetArt'){
      box.innerHTML=heading('移除本次导入的图标')+'<div class="page-content"><p class="explain-box">只清除这个浏览器保存的本地图标，原始图片文件、嵌入版图标和游戏进度都会保留。</p></div><div class="modal-foot">'+btn('back','取消')+btn('clearArt','移除图标','danger')+'</div>';
    }
  }
  function drawScrollChoices() {
    const options=G.scrollOptions(s);
    const list=options.map((t,i)=>{
      const r=t.r;
      const flags=[];
      if(t.tracked)flags.push('追踪目标');
      else if(t.shared)flags.push('将使用追踪材料');
      if(t.held)flags.push('从仓库调入 '+t.held+' 件');
      const parts=guided()?'<small>'+r.inputs.map(itemName).join(' + ')+'</small>':'';
      const shortcut=i<9?'<kbd>'+(i+1)+'</kbd>':'';
      const purchase=t.ready?'<span>购买</span>':'<span class="alert">差 '+fmt(r.fee-s.gold)+' 金</span>';
      const label='购买'+itemName(r.id)+'卷轴，'+fmt(r.fee)+' 金'+(flags.length?'，'+flags.join('，'):'')+(guided()?'，长按查看配方':'');
      return btn('buyRecipe',shortcut+image(r.id)+'<span class="scroll-name"><b>'+itemName(r.id)+'</b>'+parts+
        (flags.length?'<small class="scroll-flag">'+flags.join(' · ')+'</small>':'')+'</span>'+
        '<span class="scroll-pay">'+price(r.fee)+purchase+'</span>','scroll-option'+(t.tracked?' tracked':''),
        'data-key="'+r.key+'" aria-label="'+label+'" aria-disabled="'+(!t.ready)+'"');
    });
    box.innerHTML=heading('选择卷轴')+'<div class="page-content"><div class="choice-note"><span>选择成品，支付卷轴费并合成</span>'+price(s.gold)+'</div>'+
      '<div class="choices">'+list.join('')+'</div></div>';
  }
  function drawExpandedGuide() {
    const rows=guideRows(), group=page.filter||'all';
    const groups={all:rows,ready:rows.filter(t=>t.all),shop:rows.filter(t=>t.inShop)};
    const tabs=[['all','推荐'],['ready','已集齐'],['shop','货架可补齐']].map(([k,label])=>
      btn('guideFilter',label,'','data-filter="'+k+'" aria-pressed="'+(group===k)+'"')).join('');
    const list=groups[group].map(t=>recipeRow(t,true)).join('');
    box.innerHTML='<div class="guide-sticky">'+heading('合成指引')+'<div class="guide-filters"><div class="segmented">'+tabs+'</div>'+price(s.gold)+'</div></div>'+
      (list?'<div class="guide-grid">'+list+'</div>':'<p class="empty-message">'+(group==='ready'?'暂无已集齐的配方':group==='shop'?'暂无货架可补齐的配方':'暂无匹配的配方')+'</p>');
  }
  function matchItem(id,q) {
    const it=items[id];
    const words=[it.name,it.en,it.id,...it.aliases];
    const clean=str=>str.toLowerCase().replace(/[\s_'’\-]/g,'');
    return words.some(x=>clean(x).includes(clean(q)));
  }
  function drawStore(){
    const unlocked=G.tierFor(s.score).offers.length;
    box.innerHTML=heading('全部商品')+'<div class="page-content">'+
      '<div class="store-toolbar"><label class="search">'+icon('search')+'<input id="shop-query" value="'+esc(shopSearch)+'" placeholder="搜索名称、简称或英文名" autocomplete="off" aria-label="搜索商品"><span id="stock-count"></span></label>'+
      '<span class="stock-limit">已解锁 <b>'+unlocked+'</b> / '+G.stock.length+'</span></div>'+
      '<div id="store-grid"></div></div>'+
      '<div class="modal-foot store-foot"><div id="stock-info" aria-live="polite"></div>'+btn('close','返回货架','secondary')+'</div>';
    drawStoreTiles();
  }
  function showStockInfo(id){
    page.stock=id;
    for(const b of $$('#store-grid [data-stock]'))b.setAttribute('aria-pressed',String(b.dataset.stock===id));
    const name=id?'<strong>'+itemName(id)+'</strong>':'';
    const link=guided()&&id?btn('inspect',name+icon('right'),'stock-detail','data-detail="'+id+'"'):name;
    el('stock-info').innerHTML=id?link+price(G.cost(id))+'<span>'+stockState(id)+'</span>':
      icon('info')+'<span>点选查看详情，购买请回到六格货架。</span>';
  }
  function drawStoreTiles() {
    const q=shopSearch.trim();
    const ids=q?G.stock.filter(id=>matchItem(id,q)):G.stock;
    el('stock-count').textContent=ids.length+' 件';
    const need=trackedGoods();
    const groups=[...Object.entries(D.groups),['可进阶成品',G.intermediates]].map(([label,groupIds])=>{
      const group=groupIds.filter(id=>ids.includes(id));
      if(!group.length)return '';
      return '<section class="store-group"><h3>'+label+'</h3><div class="stock-list">'+group.map(id=>{
        const it=items[id],numbers=stockNumbers(id),locked=!numbers.length&&G.unlockScore(id)>s.score;
        const flag=locked?icon('lock'):numbers.length?numbers.join('·'):need.has(id)?icon('pin'):'';
        const hint=it.name+' · '+fmt(it.price)+' 金 · '+stockState(id);
        return btn('stockInfo',image(id)+'<span class="stock-name">'+(it.name.length>5?abbr(id):it.name)+'</span>'+price(it.price)+(flag?'<span class="stock-flag">'+flag+'</span>':''),
          'stock-good '+(it.name.length>5?'long-title ':'')+(locked?'locked':numbers.length?'on-shelf':need.has(id)?'stock-wanted':''),
          'data-stock="'+id+'" title="'+hint+'" aria-label="'+hint+'" aria-pressed="false"');
      }).join('')+'</div></section>';
    }).join('');
    el('store-grid').innerHTML=groups||'<p class="empty-message">没有匹配的商品，请换个关键词。</p>';
    showStockInfo(ids.length===1?ids[0]:ids.includes(page.stock)?page.stock:null);
  }
  function drawCatalog() {
    const q=libraryQuery.trim(), result=el('catalog');
    const ids=libraryFilter==='base'?base:libraryFilter==='near'?G.ranked(s).filter(t=>(t.all||t.inShop)&&t.need<=s.gold).map(t=>t.r.id):outputs;
    const visible=ids.filter(id=>!q||matchItem(id,q)||byOutput[id]?.some(r=>r.inputs.some(v=>matchItem(v,q))));
    const list=visible.map(id=>{
      const it=items[id];
      const label=it.crafted?'<span class="reward">+'+fmt(it.price)+' 分</span>':price(it.price);
      return btn('inspect',image(id)+'<span class="catalog-text"><b>'+it.name+'</b>'+label+'</span>'+(lookup[s.pinned]?.id===id?icon('pin'):''),'catalog-item','data-detail="'+id+'" title="'+esc(it.en)+'"');
    }).join('');
    result.innerHTML=list||'<p class="empty-message">'+(libraryFilter==='near'?'当前没有能凑齐且付得起的配方。':'没有匹配的装备，试试中文名或英文名。')+'</p>';
  }
  function partLink(id,amount,where,text,count) {
    const name=itemName(id)+(count>1?' × '+count:'');
    return btn('inspect',image(id)+'<span class="part-name">'+name+'</span>'+price(amount)+
      '<span class="where '+where+'">'+text+'</span>'+icon('right'),
      'part-line'+(count?' shopping-row':''),'data-detail="'+id+'"');
  }
  function shoppingList(plan) {
    if(!plan || plan.tasks.size===1)return '';
    const counts=new Map();
    for(const id of plan.missing)counts.set(id,(counts.get(id)||0)+1);
    const rows=[...counts].map(([id,count])=>
      partLink(id,G.cost(id)*count,s.shop.includes(id)?'shop':'',stockState(id),count));
    const line=plan.fees?'<p class="tiny">逐级合成另需卷轴费 '+price(plan.fees)+'</p>':'';
    return '<details class="shopping-list"><summary>还缺哪些基础材料 <span>'+plan.missing.length+' 件</span></summary>'+
      rows.join('')+line+'<p class="tiny">按自行合成计算，已扣除持有装备。中间步骤可先获得 '+fmt(plan.earned)+' 金奖励。</p></details>';
  }
  function recipeVariants(choices,current){
    return choices.length>1?'<div class="segmented variants">'+choices.map((r,i)=>btn('variant',['力量','敏捷','智力'][i],'','data-key="'+r.key+'" aria-pressed="'+(r===current)+'"')).join('')+'</div>':'';
  }
  function upgradeLinks(id){
    const used=[...new Set(uses[id].map(r=>r.id))];
    return used.length?'<div class="minor-heading">可合成为</div><div class="upgrades">'+used.map(out=>{
      // 从特定属性材料点进动力鞋时，打开用到该材料的分支。
      const variants=byOutput[out].filter(r=>r.inputs.includes(id));
      const key=variants.length===1&&byOutput[out].length>1?' data-recipe="'+variants[0].key+'"':'';
      return btn('inspect',image(out)+itemName(out)+icon('right'),'up-chip','data-detail="'+out+'"'+key);
    }).join('')+'</div>':'';
  }
  function drawDetail() {
    const id=page.id,it=items[id],choices=byOutput[id]||[];
    if(viewingAchievements())return drawAchievementDetail(id,choices);
    const current=lookup[page.key]||choices.map(r=>G.status(s,r)).sort((a,b)=>b.tracked-a.tracked||a.missing-b.missing||a.need-b.need)[0]?.r;
    const scroll=current?.fee?G.scrollOptions(s).find(o=>o.r.key===current.key):null;
    const t=scroll||(current?G.status(s,current):null);
    const materialPlan=current?G.plan(s,current):null;
    const owned=s.board.filter(i=>i===id).length;

    let action;
    if(!t){
      action=btn('close','返回货架','primary');
    } else {
      const dataKey='data-key="'+current.key+'"';
      action=btn('pin',icon('pin')+(t.tracked?'取消追踪':'追踪配方'),'secondary',dataKey);
      if(!t.all)action+=btn('close','返回棋盘','primary');
      else if(!t.r.fee)action+=btn('doForge',t.held?'调入并合成':'立即合成','primary',dataKey);
      else action+=btn('scroll',(scroll?.held?'调入并购买 ':'购买卷轴 ')+price(current.fee),'primary',dataKey+(scroll?.ready?'':' disabled'));
    }
    const variants=recipeVariants(choices,current);
    const parts=t?t.parts.map(p=>{
      const text=({forge:'在背包',stash:'在仓库',shop:'货架第 '+(p.index+1)+' 格',missing:items[p.id].crafted?(G.unlockScore(p.id)<=s.score?'合成或购买':'需要合成'):G.unlockScore(p.id)>s.score?fmt(G.unlockScore(p.id))+' 分解锁':'待刷新'})[p.where];
      return partLink(p.id,G.cost(p.id),p.where,text);
    }).join(''):'';
    const can=t?.all && s.gold>=current.fee;
    const branch=current?'<div class="minor-heading">合成材料'+variants+'</div><div class="parts-list">'+parts+'</div>'+
      '<div class="detail-total">'+(can?'<span class="in-hand">'+(scroll?.shared?'将使用追踪材料'+(scroll.held?'，从仓库调入 '+scroll.held+' 件':''):t.held?'合成时自动调入仓库材料':'材料已齐')+'</span>':'还需支付 '+price(materialPlan.gross))+(materialPlan.gross>s.gold && !materialPlan.earned?'<span class="alert">还差 '+fmt(materialPlan.gross-s.gold)+' 金</span>':'')+'</div>'+shoppingList(materialPlan):'';
    const upgrades=upgradeLinks(id);
    box.innerHTML=heading(it.crafted?'合成配方':'基础材料')+'<div class="page-content"><div class="detail-title">'+image(id)+'<div><h3>'+it.name+'</h3><p>'+esc(it.en)+'</p><div>'+price(it.price)+'<span>持有 '+owned+' 件</span></div></div></div>'+
      '<div class="explain-box">'+(it.crafted?(current?.fee?'卷轴费 '+fmt(current.fee)+' 金。':'免卷轴配方。')+'每次合成获得 <b>'+fmt(it.price)+' 分</b>，另奖 <b>'+fmt(G.bonus(id))+' 金</b>。'+(G.unlockScore(id)!==undefined?stockState(id)+'。':''):(uses[id].length?'基础材料 · '+stockState(id):'已下架'))+'</div>'+branch+upgrades+'</div><div class="modal-foot">'+action+'</div>';
  }
  function drawArt() {
    const ids=Object.keys(items),count=ids.filter(id=>art[id]).length;
    const medals=Object.entries(A.rankIds).map(([level,id])=>
      btn('assign','<img class="rank-medal" alt="" draggable="false" src="'+art[id]+'">'+levelName(level),
          'rank-choice','data-id="'+id+'" aria-label="更换'+levelName(level)+'徽章"')).join('');
    const text=importMessage || '所有装备均已内置原图。要替换时，可按中英文名和内部名匹配，也可单独指定。';
    box.innerHTML=heading('本地图标')+'<div class="page-content"><div id="dropbox" class="dropbox">'+
      '<div class="drop-top">'+icon('image')+'<div><h3>拖入图片或 ZIP 包</h3><p>也可以选择文件夹。仅在本机读取，不会上传。</p></div></div>'+
      '<div class="group">'+btn('pick',icon('out')+'选择图片 / ZIP','primary')+btn('folder','选择文件夹')+'</div></div>'+
      '<div class="art-status" role="status" id="art-status">'+esc(text)+'</div>'+
      '<div class="rank-choices" role="group" aria-label="更换段位徽章">'+medals+'</div>'+
      '<div class="collection-header"><h3>装备图标 '+count+' / '+ids.length+'</h3>'+btn('manifest',icon('enter')+'文件名清单','text-button')+'</div>'+
      '<p class="tiny">例如 速度之靴.png、Boots_of_Speed_icon.png、item_boots.png。点击徽章或装备可单独指定图片。</p>'+
      '<div id="art-grid">'+ids.map(id=>btn('assign',image(id)+'<span>'+items[id].name+'</span>'+(art[id]?icon('check'):''),'art-map','data-id="'+id+'" title="'+esc(items[id].en)+' · '+id+'.png"')).join('')+'</div></div>'+
      '<div class="modal-foot">'+(previousArt?btn('undoArt','撤销导入','text-button'):'')+(Object.keys(localArt).length?btn('resetArt','移除本地图标','text-button red'):'')+
      btn('pack',icon('enter')+'导出带图版','secondary',count?'':'disabled')+btn('close','完成','primary')+'</div>';
  }
  function download(fileName,data,mime) {
    const url=URL.createObjectURL(new Blob([data],{type:mime}));
    const link=document.createElement('a');link.href=url;link.download=fileName;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
  }
  function manifest() {
    const csv=['中文名,英文名,内部文件名,类型,是否已有图片',...Object.keys(items).map(id=>{
      const it=items[id];return [it.name,it.en,'item_'+id+'.png',it.crafted?'成品':D.materials.includes(id)?'基础材料':'旧版物品',art[id]?'是':'否'].join(',');
    })].join('\r\n');
    download('遗迹熔炉-图标文件名.csv','\uFEFF'+csv,'text/csv;charset=utf-8');
  }
  function exportOffline() {
    const data=JSON.stringify(A.safePack(art));
    const out=cleanDoc.replace(/(<script id="art-data" type="application\/json">)[^<]*(<\/script>)/,(_,a,b)=>a+data+b);
    download('遗迹熔炉-带图版.html',out,'text/html;charset=utf-8');
  }
  async function applyArt(data,msg) {
    const old=modal.scrollTop;
    setLocalArt(data);
    const stored=await A.save(localArt);
    importMessage=msg+(stored?'':' 浏览器未持久保存，请导出带图版。');
    render();
    if(page?.kind==='import'){drawArt();modal.scrollTop=old}
  }
  async function readArt(files,override=null) {
    if(updating || !files.length)return;
    updating=true;
    const status=el('art-status'),progress=(i,n)=>{if(status)status.textContent='正在校验图片 '+i+' / '+n};
    box.querySelectorAll('button').forEach(x=>x.disabled=true);
    try {
      const scan=await A.scan(files,override,progress);
      const n=Object.keys(scan.icons).length;
      let msg=n?'已导入 '+n+' 张图标。':'没有匹配到图片。可点下方的徽章或装备单独指定。';
      if(scan.unmatched.length)msg+=' '+scan.unmatched.length+' 张未匹配名称（'+scan.unmatched.slice(0,2).join('、')+'）。';
      if(scan.errors.length)msg+=' '+scan.errors.length+' 张无法解码，请解压后选择 PNG、JPEG 或 WebP。';
      if(!n){importMessage=msg;drawArt();return}
      previousArt=localArt;
      await applyArt({...localArt,...scan.icons},msg);
    }catch(e){importMessage='未导入。'+(e.message||'请解压后再试。');drawArt()}
    finally{updating=false;editId=null}
  }
  for(const id of ['picks','directory','onepic']) {
    const input=el(id);
    input.addEventListener('change',()=>{
      const files=[...input.files];input.value='';readArt(files,id==='onepic'?editId:null);
    });
  }
  window.addEventListener('dragover',e=>{
    if(!e.dataTransfer?.types.includes('Files'))return;
    e.preventDefault();
    if(page?.kind==='import')el('dropbox').classList.add('over');
  });
  window.addEventListener('dragleave',()=>el('dropbox')?.classList.remove('over'));
  window.addEventListener('drop',e=>{
    if(!playing||!guided()||!e.dataTransfer?.files.length)return;
    e.preventDefault();
    if(page?.kind!=='import')showPage('import');
    el('dropbox')?.classList.remove('over');
    readArt([...e.dataTransfer.files]);
  });
