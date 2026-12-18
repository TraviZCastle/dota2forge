  const tradeInfo=el('trade-info'),tradeTip=el('trade-tip');
  let tradePinned=false,tradeTimer;
  function closeTrade(){
    clearTimeout(tradeTimer);tradePinned=false;
    tradeTip.hidden=true;tradeInfo.setAttribute('aria-expanded','false');
  }
  function hideTip() {
    clearTimeout(tipTimer);focusedTip=null;tooltip.hidden=true;
    if(!tradeTip.hidden)closeTrade();
  }
  function openTrade(pinned=false){
    if(!playing||modal.open||drag||s.over)return;
    hideTip();clearTimeout(tradeTimer);
    tradePinned=pinned;tradeTip.hidden=false;tradeInfo.setAttribute('aria-expanded','true');
    const b=tradeInfo.getBoundingClientRect(),t=tradeTip.getBoundingClientRect();
    const above=innerHeight-b.bottom<t.height+14 && b.top>t.height+14;
    const x=Math.max(8,Math.min(b.left+b.width/2-35,innerWidth-t.width-8));
    const y=above?b.top-t.height-7:Math.min(b.bottom+7,innerHeight-t.height-8);
    tradeTip.style.left=x+'px';tradeTip.style.top=Math.max(8,y)+'px';
    tradeTip.classList.toggle('above',above);
    tradeTip.style.setProperty('--anchor',(b.left+b.width/2-x)+'px');
  }
  function leaveTrade(){
    clearTimeout(tradeTimer);
    if(!tradePinned&&!tradeInfo.matches(':focus-visible'))tradeTimer=setTimeout(closeTrade,145);
  }
  tradeInfo.addEventListener('pointerenter',e=>{
    if(e.pointerType==='mouse'&&!tradePinned)openTrade();
  });
  tradeInfo.addEventListener('pointerleave',leaveTrade);
  tradeTip.addEventListener('pointerenter',()=>clearTimeout(tradeTimer));
  tradeTip.addEventListener('pointerleave',leaveTrade);
  tradeInfo.addEventListener('focus',()=>{if(tradeInfo.matches(':focus-visible'))openTrade()});
  tradeInfo.addEventListener('blur',closeTrade);
  tradeInfo.addEventListener('click',e=>{
    e.stopPropagation();
    if(tradePinned)closeTrade();else openTrade(true);
  });
  window.addEventListener('resize',hideTip);
  // 点击、数字键和悬浮预览走同一条购买路径，拖放则指定格子。
  function shopBuy(index,backpack=false) {
    return {kind:'buy',index,zone:backpack?'forge':undefined};
  }
  function showTip() {
    if(!focusedTip)return;
    const {node,x,y,backpack}=focusedTip;
    if(!playing||modal.open||drag||recipePress||!tradeTip.hidden||s.over||!node.isConnected)return;
    const id=node.dataset.id,it=items[id];if(!it)return;
    const shopping=node.hasAttribute('data-index');
    const up=[...new Set(uses[id].map(r=>r.id))];
    const r=byOutput[id]?.[0];
    let outcome=[];
    let scrollText='',risky='';
    if(guided() && shopping && s.gold>=it.price) {
      const next=structuredClone({...s,history:[],tape:undefined});
      const preview=G.act(next,shopBuy(+node.dataset.index,backpack));
      const added=G.scrollOptions(next).filter(o=>o.parts.some(p=>p.slot===preview.events[0]?.dest));
      if(added.length>1)scrollText='买后集齐 '+added.length+' 种配方，可自行选择卷轴';
      else if(added.length){
        const {r,ready}=added[0];
        scrollText=itemName(r.id)+' · '+(ready?'卷轴 '+fmt(r.fee)+' 金':'卷轴还差 '+fmt(r.fee-next.gold)+' 金');
      }
      if(next.over)risky=endWarning('购买',next.over);
      outcome=preview.events.filter(e=>e.kind==='craft');
    }
    const placement=G.free(s,'stash')===undefined?'仓库已满，买入背包':
      G.free(s,'forge')===undefined?'背包已满，买入仓库':
      backpack?'Shift + 点击放入背包':'点击入库 · Shift + 点击放入背包';
    tooltip.innerHTML='<div class="tip-title"><b>'+it.name+'</b>'+price(shopping?it.price:G.resale(s,+node.dataset.slot))+'</div><div class="tip-en">'+esc(it.en)+'</div>'+
      (risky?'<p class="alert">'+risky+'</p>':scrollText?'<p class="tip-ready">'+scrollText+'</p>':'')+
      (outcome.length?'<p class="tip-ready">买入即合成 '+outcome.map(v=>itemName(v.id)+(v.fee?'（卷轴 '+fmt(v.fee)+'）':'')).join('、')+'</p>':'')+
      (!guided()?'':up.length?'<p>可合成 '+up.map(itemName).join('、')+'</p>':r?'<p>'+r.inputs.map(itemName).join(' + ')+'</p>':'')+
      '<div class="tip-tip">'+(shopping?placement:'点选移动 · 右键出售')+'</div>';
    tooltip.hidden=false;
    const bounds=tooltip.getBoundingClientRect();
    tooltip.style.left=Math.max(7,Math.min(x+16,innerWidth-bounds.width-9))+'px';
    tooltip.style.top=Math.max(7,y+24+bounds.height>innerHeight?y-bounds.height-18:y+24)+'px';
  }
  document.addEventListener('pointerover',e=>{
    if(e.pointerType!=='mouse'||drag||modal.open||!tradeTip.hidden)return;
    const node=e.target.closest('.good,.slot.filled');
    if(!node||focusedTip?.node===node)return;
    hideTip();focusedTip={node,x:e.clientX,y:e.clientY,backpack:e.shiftKey};
    tipTimer=setTimeout(showTip,410);
  });
  document.addEventListener('pointerout',e=>{
    if(focusedTip && !focusedTip.node.contains(e.relatedTarget))hideTip();
  });
  function updateBuyTip(e){
    if(e.key!=='Shift'||e.repeat||!focusedTip?.node.hasAttribute('data-index'))return;
    focusedTip.backpack=e.shiftKey;
    if(!tooltip.hidden)showTip();
  }
  window.addEventListener('keydown',updateBuyTip);
  window.addEventListener('keyup',updateBuyTip);
  // 长按只预览。用下一次真实按下重置拦截，避免触屏抬起后补发的 click 误购。
  const previewSelector='#scroll-buy,.scroll-option,.slot.filled,.good,.rec .item-line,.rec .part,.stock-good';
  let blockRelease=false;
  function cancelPreview(){
    if(!recipePress)return;
    clearTimeout(recipePress.timer);
    recipePress.button.classList.remove('holding');
    recipePress=null;
  }
  function previewScroll(){
    const options=G.scrollOptions(s);
    if(options.length>1 || (!guided()&&options.length))return showPage('choices');
    if(!guided())return notify('尚未集齐需要卷轴的配方');
    const r=options[0]?.r||lookup[s.pinned];
    if(r)detail(r.id,r.key);
    else showPage('guide',{filter:'all'});
  }
  function beginPreview(e){
    const button=e.target.closest(previewSelector);
    if(!button || button.disabled)return;
    if(modal.open && !modal.contains(button))return;
    const press={button,pointer:e.pointerId,x:e.clientX,y:e.clientY};
    recipePress=press;
    button.classList.add('holding');
    press.timer=setTimeout(()=>{
      if(recipePress!==press)return;
      cancelPreview();
      if(!playing||cloudBusy||updating||s.over||!button.isConnected||document.hidden||drag?.active)return;
      blockRelease=true;
      cancelDrag();hideTip();
      if(button.id==='scroll-buy')return previewScroll();
      if(!guided())return notify(levelName(s.difficulty)+'不显示配方');
      const d=button.dataset,key=d.recipe||d.key;
      const id=d.detail||d.stock||d.id||lookup[key]?.id;
      if(id)detail(id,key);
    },450);
  }
  document.addEventListener('click',e=>{
    if(!blockRelease)return;
    blockRelease=false;e.preventDefault();e.stopImmediatePropagation();
  },true);
  function abortPress(){
    if(recipePress)blockRelease=true;
    cancelPreview();
  }
  window.addEventListener('scroll',()=>{hideTip();abortPress()},true);
  document.addEventListener('contextmenu',e=>{
    if(blockRelease || e.target.closest(previewSelector) && (e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents||e.button!==2)){
      e.preventDefault();return;
    }
    if(modal.open)return;
    const tile=e.target.closest('.slot,.good');
    if(!tile)return;
    e.preventDefault();if(drag?.active || s.over)return;
    cancelDrag();unlockAudio();
    if(tile.classList.contains('filled'))run({kind:'sell',slot:+tile.dataset.slot});
    else if(tile.classList.contains('good'))run(shopBuy(+tile.dataset.index,true));
  });
  function cancelDrag() {
    cancelPreview();if(!drag)return;
    drag.ghost?.remove();drag.drop?.classList.remove('drop');
    drag.from?.classList.remove('dragging');drag=null;
    el('game').classList.remove('drag-mode');
  }
  document.addEventListener('pointerdown',e=>{
    if(tradeInfo.contains(e.target)||tradeTip.contains(e.target)){
      if(tradeTip.contains(e.target))e.preventDefault();
      blockRelease=false;mutedClick=false;return;
    }
    // 触屏点开提示后，第一次点外面只收起提示，避免误买或误卖。
    if(tradePinned&&e.pointerType==='touch'){closeTrade();blockRelease=true;return}
    unlockAudio();hideTip();
    if(!e.isPrimary){abortPress();return}
    cancelPreview();
    blockRelease=false;mutedClick=false;
    if(!playing||cloudBusy||updating||e.button!==0||s.over)return;
    beginPreview(e);
    if(modal.open)return;
    const tile=e.target.closest('.slot.filled,.good');
    if(!tile)return;
    drag={pointer:e.pointerId,from:tile,id:tile.dataset.id,x:e.clientX,y:e.clientY,active:false};
  });
  document.addEventListener('pointermove',e=>{
    if(recipePress && recipePress.pointer===e.pointerId && Math.hypot(e.clientX-recipePress.x,e.clientY-recipePress.y)>=7)abortPress();
    if(!drag || drag.pointer!==e.pointerId)return;
    if(!drag.active && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7)return;
    if(!drag.active) {
      const ghost=document.createElement('div');ghost.className='drag-preview';
      ghost.innerHTML=image(drag.id)+'<span>'+itemName(drag.id)+'</span>';
      el('fx').append(ghost);
      drag.ghost=ghost;drag.active=true;drag.from.classList.add('dragging');
      el('game').classList.add('drag-mode');
    }
    drag.ghost.style.transform='translate('+(e.clientX-ghostWidth()/2)+'px,'+(e.clientY-ghostWidth()*.43)+'px) rotate(5deg)';
    let spot=document.elementFromPoint(e.clientX,e.clientY)?.closest('.slot,[data-sell]');
    if(drag.from.hasAttribute('data-index') && !spot?.matches('.slot.empty'))spot=null;
    if(spot===drag.from)spot=null;
    if(drag.drop!==spot){drag.drop?.classList.remove('drop');drag.drop=spot;spot?.classList.add('drop')}
  });
  function ghostWidth(){return drag?.ghost?.offsetWidth||90}
  document.addEventListener('pointercancel',cancelDrag);
  document.addEventListener('pointerup',e=>{
    if(recipePress?.pointer===e.pointerId)cancelPreview();
    if(!drag || drag.pointer!==e.pointerId)return;
    const {from,active,id}=drag;
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.slot,[data-sell]');
    cancelDrag();if(!active)return;
    mutedClick=true;setTimeout(()=>{mutedClick=false},270);
    if(!target || target===from)return;
    if(from.hasAttribute('data-index')){
      if(s.shop[+from.dataset.index]!==id)return;
      if(target.hasAttribute('data-slot'))run({kind:'buy',index:+from.dataset.index,dest:+target.dataset.slot});
    }else if(s.board[+from.dataset.slot]===id) {
      if(target.hasAttribute('data-sell'))run({kind:'sell',slot:+from.dataset.slot});
      else run({kind:'move',from:+from.dataset.slot,to:+target.dataset.slot});
    }
  });
  function detail(id,key) {showPage('detail',{id,key})}
  function toggleSound() {
    prefs.sound=!prefs.sound;
    if(prefs.sound){unlockAudio();sound('sell')}
    renderHeader();set('prefs',prefs);
  }
  function transfer(){
    if(selected===null)return;
    const to=G.free(s,G.STASH.includes(selected)?'forge':'stash');
    if(to===undefined){notify('另一排已满，点击目标格即可交换');return;}
    run({kind:'move',from:selected,to});
  }
  function execute(a,node,evt) {
    const data=node.dataset;
    if(playing&&!guided()&&['book','expandGuide','guideFilter','inspect','pin','variant','doForge','auto'].includes(a))return;
    switch(a) {
      case 'close': closePages();break;
      case 'home':showLobby();break;
      case 'records':showLobby('mine');break;
      case 'retry':flushScores();break;
      case 'end':showPage('end');break;
      case 'settle':closePages();run({kind:'settle'});break;
      case 'back':back();break;
      case 'pause':case 'help':case 'history':case 'restart':case 'resetArt':showPage(a);break;
      case 'import':importMessage='';showPage('import');break;
      case 'book':libraryQuery='';libraryFilter='all';showPage('book');break;
      case 'expandGuide':showPage('guide',{filter:'all'});break;
      case 'guideFilter':
        page.filter=data.filter;drawExpandedGuide();modal.scrollTop=0;
        box.querySelector('[data-filter="'+data.filter+'"]')?.focus({preventScroll:true});break;
      case 'store':shopSearch='';showPage('store');break;
      case 'stockInfo':showStockInfo(data.stock);break;
      case 'scroll':case 'buyRecipe':{
        const options=G.scrollOptions(s);
        if(!options.length){notify('尚未集齐需要卷轴的配方');break}
        if(node===el('scroll-buy')){
          const one=quickScroll(options);
          if(one && !one.ready){notify('购买卷轴还差 '+fmt(one.r.fee-s.gold)+' 金','warn');break}
          if(!one || data.key!==one.r.key){showPage('choices');break}
        }
        const chosen=options.find(t=>t.r.key===data.key);
        if(!chosen?.ready){if(!modal.open)notify('配方或金币已变化，请重新选择','warn');break}
        if(modal.open)closePages();
        run({kind:'scroll',key:chosen.r.key});break;
      }
      case 'sound':toggleSound();break;
      case 'newRun':startRun();break;
      case 'refresh':run({kind:'refresh'});break;
      case 'auto':run({kind:'auto',value:!s.auto});break;
      case 'deselect':choose(null);break;
      case 'sellAll':if(node.getAttribute('aria-disabled')!=='true')run({kind:'sellAll'});break;
      case 'transfer':transfer();break;
      case 'sell':run({kind:'sell',slot:selected});break;
      case 'inspect':detail(data.detail,data.recipe);break;
      case 'variant':page.key=data.key;drawDetail();break;
      case 'libraryFilter':libraryFilter=data.filter;drawPage();break;
      case 'pin':closePages();run({kind:'pin',key:s.pinned===data.key?null:data.key});break;
      case 'doForge':closePages();run({kind:'forge',key:data.key,stage:true});break;
      case 'pick':el('picks').click();break;
      case 'folder':el('directory').click();break;
      case 'assign':editId=data.id;el('onepic').click();break;
      case 'manifest':manifest();break;
      case 'pack':exportOffline();break;
      case 'clearArt':previousArt=localArt;back();applyArt({},'已移除本地图标。');break;
      case 'undoArt':{const old=previousArt;previousArt=null;applyArt(old||{},'已恢复导入前的图标。');break}
    }
  }
  document.addEventListener('click',e=>{
    if(mutedClick){mutedClick=false;return}
    const b=e.target.closest('button');
    if(cloudBusy||!b||b.disabled||updating)return;
    if(!playing&&(!viewingAchievements()||!modal.open||!['back','close','inspect','variant'].includes(b.dataset.action)))return;
    if(modal.open && !modal.contains(b))return;
    const d=b.dataset;
    if(d.action){execute(d.action,b,e);return}
    if(s.over || modal.open)return;
    if(d.index!==undefined){run(shopBuy(+d.index,e.shiftKey));return}
    if(d.slot!==undefined){
      const i=+d.slot;
      if(e.shiftKey && s.board[i]){selected=i;transfer();renderBoard()}else choose(i);
      return;
    }
  });
  document.addEventListener('input',e=>{
    if(e.target.id==='query'){libraryQuery=e.target.value;drawCatalog()}
    if(e.target.id==='shop-query'){shopSearch=e.target.value;drawStoreTiles()}
  });
  modal.addEventListener('cancel',e=>{e.preventDefault();back()});
  modal.addEventListener('click',e=>{
    if(e.target!==modal)return;
    const r=modal.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)back();
  });
  window.addEventListener('keydown',e=>{
    if(!tradeTip.hidden){
      if(e.key==='Escape'){e.preventDefault();closeTrade();return}
      if(!tradeInfo.contains(e.target)||!['Enter',' ','Tab'].includes(e.key))closeTrade();
    }
    if(tradeInfo.contains(e.target)&&['Enter',' '].includes(e.key))return;
    if(recipePress)abortPress();else blockRelease=false;
    if(!playing||cloudBusy||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.repeat)return;
    if(e.target.closest('input,textarea,select')){
      if(e.key==='Enter' && e.target.value.trim() && ['query','shop-query'].includes(e.target.id)){
        const list=$$(e.target.id==='query'?'#catalog .catalog-item':'#store-grid .stock-good');
        if(list.length===1&&!list[0].disabled){e.preventDefault();list[0].click()}
      }
      return;
    }
    unlockAudio();
    if(modal.open){
      if(page?.kind==='choices' && /^[1-9]$/.test(e.key)){
        e.preventDefault();box.querySelectorAll('.scroll-option')[Number(e.key)-1]?.click();return;
      }
      if(page?.kind==='pause' && e.code==='Space'){e.preventDefault();closePages()}
      return;
    }
    if(s.over)return;
    const k=e.key.toLowerCase();
    if(/^([1-6])$/.test(k)||/^Digit[1-6]$/.test(e.code)) {
      const i=Number(e.code.match(/^Digit([1-6])$/)?.[1]||k)-1;
      run(shopBuy(i,e.shiftKey));
    } else if(k==='q'&&e.shiftKey)previewScroll();
    else if(k==='q')execute('scroll',el('scroll-buy'));
    else if(k==='r')run({kind:'refresh'});
    else if(k==='m')toggleSound();
    else if(k==='s'){shopSearch='';showPage('store')}
    else if(k==='b'&&guided()){libraryQuery='';libraryFilter='all';showPage('book')}
    else if(k==='h'||k==='?')showPage('help');
    else if(k===' '||k==='p')showPage('pause');
    else if(k==='escape'){if(drag)cancelDrag();else if(selected!==null)choose(null);else showPage('pause')}
    else if(['delete','backspace'].includes(k)&&selected!==null)run({kind:'sell',slot:selected});
    else return;
    e.preventDefault();
  });
  function freeze() {
    abortPress();cancelDrag();hideTip();save();
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)freeze()});
  window.addEventListener('blur',freeze);
  window.addEventListener('pagehide',save);
  window.addEventListener('beforeprint',freeze);
  setLocalArt(localArt);
  initLobby();
  A.restore().then(images=>{
    if(updating||Object.keys(localArt).length)return;
    setLocalArt(images);if(playing)render();
    if(page && ['book','detail','history','import','store'].includes(page.kind))drawPage();
  });
})();
