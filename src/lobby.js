  // 默认仅保持当前标签页的会话。只有明确勾选后才在浏览器中持久保存。
  const sessionKey='relic.forge.account.v2';
  const personalKey=(name,part)=>'p.'+encodeURIComponent(name)+'.'+part;
  const gameKey=(level,mode)=>personalKey(player.name,'run.'+level+'.'+mode);
  const allSelected=(sel,k,v)=>$$(sel).forEach(n=>n.setAttribute('aria-pressed',String(n.dataset[k]===v)));
  let formAction='login',ticket='',scope='all',pages=[null],scorePage=null,revision=0;
  let syncing=null,syncFailure='',lobbyMessage='',confirmNew=false;
  const memoryQueue=new Map();
  const scoreLabel=(level,mode)=>levelName(level)+' · '+(mode==='rush'?'限时':'悠闲');
  let rememberedId='',restoring=null;
  function tabSession(token){
    try{if(token)sessionStorage.setItem(sessionKey,token);else sessionStorage.removeItem(sessionKey)}catch{}
  }
  function clearSession(){
    const id=rememberedId;
    ticket='';rememberedId='';restoring=null;
    tabSession('');remembered.forget(id);
  }
  async function signOut(){
    const token=ticket;
    showLogin();
    if(!token)return;
    try{await cloud('logout',{},token)}catch{if(!player)fault('本机已退出。网络异常，云端会话可能仍有效。')}
  }
  async function restoreSession(){
    if(player||restoring)return;
    const attempt=restoring={};
    const panel=el('session-check');
    panel.hidden=false;panel.setAttribute('aria-busy','true');
    el('session-status').textContent='正在进入大厅…';
    $('[data-home=reconnect]').hidden=true;
    if(!ticket){
      let stored;
      try{stored=await remembered.read(rememberedId)}catch{
        if(restoring===attempt)showLogin('无法读取本机登录记录，请重新登录');
        return;
      }
      if(restoring!==attempt)return;
      if(!stored){showLogin('登录已失效，请重新登录');return}
      ticket=stored;
    }
    try{
      // 云端验证通过前不显示账号或对局。退出或换号后的旧请求不得重新登录。
      const info=await cloud('me');
      if(restoring!==attempt)return;
      if(rememberedId && remembered.current()!==rememberedId){showLogin();return}
      restoring=null;enterAccount(info);
    }catch(e){
      if(restoring!==attempt)return;
      // 401 已由 cloud 清除失效会话。断网和服务临时不可用时保留凭证以便重试。
      restoring=null;panel.setAttribute('aria-busy','false');
      el('session-status').textContent=e.message;
      $('[data-home=reconnect]').hidden=false;
    }
  }
  async function cloud(op,data={},auth=ticket) {
    const headers={'Content-Type':'application/json'};
    if(auth)headers['x-forge-session']=auth;
    let res,reply;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),17000);
    try{
      res=await fetch(ForgeEndpoint,{method:'POST',body:JSON.stringify({op,...data}),headers,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
      reply=await res.json();
    }catch{
      throw Error('暂时无法连接云服务，请检查网络后重试');
    }finally{clearTimeout(timeout)}
    if(!res.ok){
      if(res.status===401 && auth && auth===ticket && op!=='logout')showLogin('登录已失效，请重新登录');
      throw Object.assign(Error(reply.error||'请求失败，请重试'),{status:res.status});
    }
    return reply;
  }
  function fault(msg=''){
    el('sign-status').textContent=msg;
  }
  function signMode(mode){
    formAction=mode;
    const create=mode==='register';
    allSelected('[data-home=sign]','op',mode);
    el('confirm-block').hidden=!create;
    el('confirm-password').required=create;
    el('confirm-password').value='';
    el('account-name').placeholder=create?'2–20 个汉字、字母、数字或 _ -':'输入账号';
    el('password').autocomplete=create?'new-password':'current-password';
    el('password').placeholder=create?'至少 4 个字符':'输入密码';
    el('password').type='password';$('.eye-button').classList.remove('show');$('.eye-button').setAttribute('aria-label','显示密码');
    el('sign-button').textContent=create?'创建并登录':'登录游戏';
    el('sign-note').textContent=create?'账号名会显示在排行榜。暂不支持找回密码，请妥善保管。':'首次游玩请创建账号，登录后可查看战绩。';
    fault();
  }
  function signing(busy,title){
    for(const node of $$('#sign-form button,#sign-form input'))node.disabled=busy;
    el('sign-button').textContent=busy?title:(formAction==='login'?'登录游戏':'创建并登录');
  }
  function showLogin(message=''){
    if(playing)save();
    playing=false;closePages(true);cancelDrag();hideTip();clearSession();
    player=null;cloudBusy=false;revision++;scorePage=null;selected=null;syncFailure='';
    s=G.start();best={};previousBest=0;pages=[null];
    el('session-check').hidden=true;el('access').hidden=false;el('lobby').hidden=true;el('game').hidden=true;el('home').hidden=false;
    el('signed-name').textContent='';el('scores').replaceChildren();el('lobby-run').replaceChildren();
    el('sign-form').reset();signMode('login');signing(false);fault(message);
    document.body.className='on-login';
    window.scrollTo(0,0);
  }
  async function sign(e){
    e.preventDefault();
    if(el('sign-button').disabled)return;
    const account=el('account-name').value.trim(),pw=el('password').value;
    if(!/^[\p{L}\p{N}_-]{2,20}$/u.test(account.normalize('NFKC'))){fault('账号用 2–20 个汉字、字母、数字、短横线或下划线');return}
    if([...pw].length<4||new TextEncoder().encode(pw).length>72||pw.includes('\0')||!pw.trim()){fault('密码至少 4 个字符，不超过 72 字节');return}
    if(formAction==='register' && pw!==el('confirm-password').value){fault('两次输入的密码不一致');el('confirm-password').focus();return}
    const keep=el('remember-me').checked;
    signing(true,formAction==='register'?'创建中…':'登录中…');fault();
    try{
      const info=await cloud(formAction,{account,password:pw},'');
      el('sign-form').reset();
      let warning='';
      if(keep){
        try{rememberedId=await remembered.save(info.token)}
        catch{warning='当前浏览器无法记住登录状态，本次登录仅在此标签页有效。'}
      }
      ticket=info.token;
      tabSession(rememberedId?'':ticket);
      enterAccount(info,warning);
    }catch(e){fault(e.message)}
    finally{signing(false)}
  }
  function enterAccount(info,warning=''){
    player={name:info.name};
    const opt=get(personalKey(player.name,'options'),{});
    difficulty=opt.difficulty==='expert'?'expert':'guide';pace=opt.pace==='calm'?'calm':'rush';
    scope='all';best={};el('signed-name').textContent=player.name;
    lobbyMessage=warning;showLobby();flushScores();
  }
  function showLobby(tab=scope){
    if(!player)return;
    if(playing){
      save();difficulty=s.difficulty||'guide';pace=s.mode;
      if(s.legacy){difficulty='guide';pace=prefs.mode}
    }
    playing=false;selected=null;confirmNew=false;cancelDrag();hideTip();closePages(true);
    el('session-check').hidden=true;el('home').hidden=false;el('access').hidden=true;el('lobby').hidden=false;el('game').hidden=true;
    document.body.className='in-lobby';
    dismissNotice();
    scope=tab;pages=[null];drawLobby();loadScores();
    window.scrollTo(0,0);
  }
  function savedRun(){
    const saved=get(gameKey(difficulty,pace),null);
    return G.valid(saved)&&!saved.over&&saved.runId&&Array.isArray(saved.tape)&&
      saved.difficulty===difficulty&&saved.mode===pace?saved:null;
  }
  function drawLobby(){
    if(!player||playing)return;
    allSelected('[data-home=difficulty]','level',difficulty);
    allSelected('[data-home=pace]','pace',pace);
    allSelected('[data-home=scope]','scope',scope);
    el('pace-note').textContent=pace==='rush'?'首购后每 15 秒自动买入货架材料，合成越多，进货越快。':'手动选购货架材料，没有倒计时。满格、破产或卡死时结算。';
    el('rank-label').textContent=(pace==='rush'?'限时':'悠闲')+' · '+(scope==='mine'?'个人前 10':'全服');
    const saved=savedRun(),previous=get('run',null);
    const btnNew='<button data-home="start" class="start-button">'+icon('play')+'开始游戏</button>';
    let buttons=btnNew;
    if(saved && (saved.started||saved.rolls||saved.pinned)){
      buttons=confirmNew?'<div class="resume-row"><span>将放弃未结算的进度</span><button data-home="cancel-new">取消</button></div><button data-home="start" class="start-button">确认重新开始</button>':
        '<div class="resume-row"><span>本机存档 · '+fmt(saved.score)+' 分</span><button data-home="confirm-new">重新开始</button></div><button data-home="resume" class="start-button">'+icon('play')+'继续游戏</button>';
    }
    if(G.valid(previous)&&!previous.over&&previous.started)buttons+='<button class="legacy-btn" data-home="legacy">继续本机旧版对局 · 不计入榜单</button>';
    el('lobby-run').innerHTML=buttons;
    const count=getQueue(player.name).length;
    el('lobby-note').innerHTML=count?'<span>'+esc(syncFailure||'有 '+count+' 局成绩等待同步')+'</span> <button data-home="retry">重新同步</button>':esc(lobbyMessage);
    set(personalKey(player.name,'options'),{difficulty,pace});
  }
  function busy(value){
    cloudBusy=value;
    for(const node of $$('#lobby button,#dialog-body [data-action=newRun]'))node.disabled=value;
    if(value){
      const control=playing?$('#dialog-body [data-action=newRun]'):$('#lobby-run .start-button');
      if(control)control.textContent='连接中…';
    }
  }
  function play(saved){
    if(saved.version!==G.RULES.version && !G.upgrade(saved))return;
    revision++;playing=true;cloudBusy=false;confirmNew=false;
    cancelDrag();hideTip();closePages(true);
    el('home').hidden=true;el('game').hidden=false;
    document.body.className='in-game';
    s=saved;
    selected=null;scrollChoice=null;screenTime='';timerSecond=-1;savedSecond=-1;
    previousBest=Math.max(s.recordAtStart||0,best[s.mode]||0);
    if(!s.legacy && best[s.mode]===undefined)updatePeak(s.mode);
    dismissNotice();lastFrame=performance.now();window.scrollTo(0,0);
    if(s.over){finish([{kind:'over',reason:s.over}]);return}
    save();render();sound('refresh');
  }
  async function startRun(mode=pace){
    if(!player||cloudBusy)return;
    const level=playing?s.difficulty:difficulty, owner=player.name;
    const wasPlaying=playing,old=s;
    const existing=get(personalKey(owner,'run.'+level+'.'+mode),null);
    if(playing && mode!==s.mode && existing?.started && !existing.over){
      showLobby();pace=mode;drawLobby();loadScores();return;
    }
    busy(true);
    try{
      const run=await cloud('start',{pace:mode,difficulty:level,auto:prefs.auto,ruleVersion:G.RULES.version});
      if(run.rule_version!==G.RULES.version)throw Error('游戏与云端规则版本不一致，请重新打开最新版游戏再试');
      if(!player||player.name!==owner)return;
      if(wasPlaying && old.mode!==mode && !old.over)save();
      difficulty=run.difficulty;pace=run.pace;
      const state=G.start({mode:pace,difficulty,auto:run.auto,seed:run.seed});
      state.tape=[];state.runId=run.id;
      prefs.mode=pace;
      set(personalKey(owner,'options'),{difficulty,pace});
      play(state);
    }catch(e){
      if(player){
        if(playing){drawPage();const controls=box.querySelector('.modal-foot,.pause-actions');if(controls){const msg=document.createElement('p');msg.className='alert';msg.textContent=e.message;controls.prepend(msg)}}
        else{lobbyMessage=e.message;drawLobby()}
      }
    }finally{busy(false)}
  }
  function getQueue(name){
    const q=memoryQueue.get(name)||get(personalKey(name,'queue'),[]);
    return Array.isArray(q)?q:[];
  }
  function storeQueue(name,rows){
    const ok=set(personalKey(name,'queue'),rows);
    if(ok)memoryQueue.delete(name);else memoryQueue.set(name,rows);
    return ok;
  }
  function queueResult(state){
    if(!player||!state.runId||state.synced)return;
    const rows=getQueue(player.name);
    if(!rows.some(row=>row.id===state.runId)){
      rows.push({id:state.runId,moves:state.tape,difficulty:state.difficulty,pace:state.mode});
      memoryOK=storeQueue(player.name,rows);
    }
  }
  function syncLine(){
    if(s.legacy)return '旧版对局，仅限本机';
    if(s.synced)return icon('check')+' 成绩已同步';
    return syncFailure?esc(syncFailure)+' <button data-action="retry" class="text-button">重试</button>':'正在核验成绩…';
  }
  async function flushScores(){
    if(!player)return;
    const owner=player.name,auth=ticket;
    if(syncing===auth || !getQueue(owner).length)return;
    syncing=auth;syncFailure='';
    if(el('sync-state'))el('sync-state').innerHTML=syncLine();
    try{
      const attempted=new Set();
      while(ticket===auth){
        const row=getQueue(owner).find(r=>!attempted.has(r.id));
        if(!row)break;
        attempted.add(row.id);
        let data;
        try{
          data=await cloud('finish',{id:row.id,moves:row.moves},auth);
        }catch(e){
          if(ticket!==auth)break;
          syncFailure=e.message;
          // 旧版本等造成的单局校验失败不会阻塞后续对局。网络故障则保留整个队列。
          if([400,404,409,413,422].includes(e.status))continue;
          break;
        }
        storeQueue(owner,getQueue(owner).filter(x=>x.id!==row.id));
        if(ticket!==auth)break;
        inFlightMine.delete(row.difficulty+'.'+row.pace);
        if(row.difficulty===difficulty)best[row.pace]=Math.max(best[row.pace]||0,data.score);
        if(s.runId===row.id){
          s.synced=true;
          if(data.score!==s.score){s.score=data.score;s.collection=data.equipment}
          if(page?.kind==='over')drawPage();
        }else if(playing && s.difficulty===row.difficulty && s.mode===row.pace){
          previousBest=Math.max(previousBest,data.score);renderHeader();
        }
      }
    }finally{
      if(syncing===auth)syncing=null;
      if(ticket===auth && player){
        if(el('sync-state'))el('sync-state').innerHTML=syncLine();
        if(!playing){drawLobby();loadScores()}
      }
    }
  }

  // 刚切换难度时可以立即开局。大厅和对局共用同一条在途请求。
  const inFlightMine=new Map();
  function personalScores(level,mode){
    const key=level+'.'+mode, active=inFlightMine.get(key);
    if(active?.auth===ticket)return active.promise;
    const promise=cloud('scores',{difficulty:level,pace:mode,scope:'mine'}).finally(()=>{
      if(inFlightMine.get(key)?.promise===promise)inFlightMine.delete(key);
    });
    inFlightMine.set(key,{auth:ticket,promise});
    return promise;
  }
  async function updatePeak(mode){
    const auth=ticket,level=difficulty,initial=s;
    try{
      const row=await personalScores(level,mode);
      if(auth!==ticket || difficulty!==level || !player)return;
      best[mode]=Math.max(best[mode]||0,row.entries[0]?.score||0);
      if(playing && s===initial && s.mode===mode && !s.synced){
        previousBest=Math.max(previousBest,best[mode]);renderHeader();
        if(page?.kind==='over')drawPage();
      }
      if(page?.kind==='mode'){
        const label=box.querySelector('[data-peak="'+mode+'"]');
        if(label)label.textContent='最高 '+fmt(best[mode])+' 分';
      }
    }catch{/* 网络恢复后从大厅重试，进行中的游戏不受影响。 */}
  }
  function formattedDate(iso) {
    const d=new Date(iso),pad=v=>String(v).padStart(2,'0');
    return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')+' '+[pad(d.getHours()),pad(d.getMinutes()),pad(d.getSeconds())].join(':');
  }
  function scoresDOM(entries){
    if(!entries.length)return '<div class="no-scores"><svg class="gem"><use href="#record-art"></use></svg><b>暂无成绩</b><span>本局结算后，成绩会出现在这里。</span></div>';
    const world=scope==='all';
    const rows=entries.map((r,index)=>{
      const n=(pages.length-1)*10+index+1;
      const list=Object.entries(r.equipment||{}).filter(([id,n])=>items[id]?.crafted&&Number.isSafeInteger(n)&&n>0);
      const art=list.map(([id,total])=>'<span class="score-piece" title="'+itemName(id)+' × '+fmt(total)+'">'+image(id)+(total>1?'<b>×'+fmt(total)+'</b>':'')+'</span>');
      const label=formattedDate(r.date),date=label.split(' ');
      const summary='<div class="board-row">'+(world?'<em class="place place-'+n+'">'+n+'</em><span class="player-name'+(r.name===player.name?' self':'')+'">'+esc(r.name)+'</span>':'')+
        '<span class="moment"><span>'+date[0]+'</span> <span>'+date[1]+'</span></span><strong>'+fmt(r.score)+'</strong><span class="gear-line">'+
        (list.length?art.slice(0,3).join('')+(list.length>3?'<small>+'+(list.length-3)+'</small>':''):'—')+'</span></div>';
      if(!list.length)return summary;
      return '<details class="score-details"><summary aria-label="'+(world?esc(r.name)+'，':'')+label+'，'+fmt(r.score)+' 分，展开已合成装备">'+summary+'</summary>'+
        '<div class="full-gear">'+list.map(([id,total])=>'<span>'+image(id)+itemName(id)+' × '+fmt(total)+'</span>').join('')+'</div></details>';
    }).join('');
    return '<div class="board-table '+(world?'all-scores':'my-scores')+'"><div class="board-row table-head">'+(world?'<span>#</span><span>玩家</span>':'')+'<span>日期时间</span><span>分数</span><span>已合成装备</span></div>'+rows+'</div>';
  }
  function drawScores(pageData){
    scorePage=pageData;el('scores').innerHTML=scoresDOM(pageData.entries);el('scores').scrollTop=0;
    el('pagination').innerHTML=scope==='all'&&(pages.length>1||pageData.next)?
      '<button data-home="prev" '+(pages.length===1?'disabled':'')+'>'+icon('left')+'上一页</button><span>第 '+pages.length+' 页</span>'+
      '<button data-home="next" '+(!pageData.next?'disabled':'')+'>下一页'+icon('right')+'</button>':'';
  }
  async function loadScores(){
    if(!player||playing)return;
    const rev=++revision,selection={difficulty,pace},cursor=pages.at(-1);
    scorePage=null;el('pagination').innerHTML='';
    el('scores').innerHTML='<div class="no-scores">正在读取成绩…</div>';
    const fetchMine=personalScores(difficulty,pace);
    const fetchTable=scope==='mine'?fetchMine:cloud('scores',{...selection,scope,cursor});
    try{
      const [mine,table]=await Promise.all([fetchMine,fetchTable]);
      if(revision!==rev||playing||!player)return;
      const peak=mine.entries[0]?.score||0;
      best[pace]=Math.max(peak,best[pace]||0);el('profile-best').textContent=fmt(best[pace]);
      drawScores(table);
    }catch(e){
      if(revision!==rev || !player)return;
      el('profile-best').textContent='—';
      el('scores').innerHTML='<div class="no-scores"><span>'+esc(e.message)+'</span><button class="secondary" data-home="reload">重新加载</button></div>';
    }
  }
  function initLobby(){
    const original=el('smith');
    for(const id of ['lobby-art','splash-art']){
      const art=el(id);art.width=original.width;art.height=original.height;art.getContext('2d').drawImage(original,0,0);
    }
    el('splash-items').innerHTML=['bfury','manta','black_king_bar','butterfly','rapier'].map(id=>image(id)).join('');
    el('sign-form').addEventListener('submit',sign);
    el('home').addEventListener('click',async e=>{
      const node=e.target.closest('[data-home]');if(!node||node.disabled||cloudBusy)return;
      e.stopPropagation();const d=node.dataset;
      if(d.home==='sign'){signMode(d.op);el('account-name').focus();return}
      if(d.home==='eye'){
        const field=el('password'),shown=field.type==='password';
        field.type=shown?'text':'password';node.setAttribute('aria-label',shown?'隐藏密码':'显示密码');node.classList.toggle('show',shown);return;
      }
      if(d.home==='reconnect'){restoreSession();return}
      if(d.home==='switch-account'){await signOut();return}
      if(!player)return;
      unlockAudio();lobbyMessage='';
      switch(d.home){
        case 'logout':await signOut();return;
        case 'scope':scope=d.scope;pages=[null];break;
        case 'difficulty':
          if(difficulty===d.level)return;
          difficulty=d.level;best={};el('profile-best').textContent='—';pages=[null];break;
        case 'pace':
          if(pace===d.pace)return;
          pace=d.pace;el('profile-best').textContent='—';pages=[null];break;
        case 'next':if(!scorePage?.next)return;pages.push(scorePage.next);break;
        case 'prev':if(pages.length<=1)return;pages.pop();break;
        case 'reload':pages=[null];break;
        case 'resume':{const old=savedRun();if(old)play(old);else drawLobby();return}
        case 'confirm-new':confirmNew=true;drawLobby();return;
        case 'cancel-new':confirmNew=false;drawLobby();return;
        case 'start':await startRun(pace);return;
        case 'retry':flushScores();return;
        case 'legacy':{
          const old=get('run',null);
          if(G.valid(old)&&!old.over)play({...old,difficulty:'guide',legacy:true});
          return;
        }
      }
      confirmNew=false;drawLobby();loadScores();
    });
    window.addEventListener('online',()=>{
      if(!el('session-check').hidden)restoreSession();
      else flushScores();
    });
    const checkOtherTabs=()=>{
      if(rememberedId && remembered.current()!==rememberedId)showLogin('本机已退出或切换账号，请重新登录');
    };
    window.addEventListener('storage',e=>{
      if(e.key===remembered.marker||e.key===null)checkOtherTabs();
    });
    window.addEventListener('pageshow',checkOtherTabs);
    try{ticket=sessionStorage.getItem(sessionKey)||''}catch{}
    if(!ticket)rememberedId=remembered.current();
    document.body.className='on-login';
    if(ticket||rememberedId)restoreSession();
    else{el('access').hidden=false;signMode('login')}
  }
