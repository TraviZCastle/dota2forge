(() => {
  'use strict';
  const {items,materials,recipes,lookup,byOutput} = globalThis.ForgeDB;
  const RULES = Object.freeze({version:2,start:3000,refresh:100,bonusPercent:10,seconds:15,step:1.5,min:4.5,
    stock:Object.freeze({random:90,missing:5,tracked:5})});
  const STASH = [0,1,2,3,4], FIELD = [5,6,7,8,9], SLOTS = [...FIELD,...STASH];
  const cost = id => items[id].price;
  const resale = id => items[id].crafted ? cost(id) : Math.round(cost(id)/2);
  const bonus = id => Math.round(cost(id)*RULES.bonusPercent/100);
  const free = (s,area) => (area === 'stash' ? STASH : FIELD).find(i=>!s.board[i]);
  const period = s => Math.max(RULES.min,RULES.seconds - Math.floor(s.made/3)*RULES.step);
  const cashable = s => s.board.reduce((sum,id)=>sum + (id ? resale(id) : 0),0);
  const due = s => s.shop.findIndex(id=>cost(id)<=s.gold);
  const cheapest=materials.reduce((a,b)=>cost(a)<cost(b)?a:b);
  function incoming(s) {
    const index=due(s);
    if(index>=0)return {index,id:s.shop[index]};
    return s.gold>=cost(cheapest)?{index:-1,id:cheapest}:null;
  }
  const count = s => s.board.filter(Boolean).length;
  const ok = events => ({ok:true,events});
  const fail = error => ({ok:false,error,events:[]});
  function start({seed=Date.now(),mode='rush',auto=true,difficulty='guide'}={}) {
    const s={
      version:RULES.version,mode,difficulty,auto:difficulty==='expert'||auto,rng:(seed>>>0)||53927959,started:false,over:null,
      gold:RULES.start,score:0,bonus:0,spent:0,fees:0,sales:0,made:0,sold:0,bought:0,
      rolls:0,refreshSpent:0,falls:0,elapsed:0,remaining:RULES.seconds,target:'forge',pinned:null,
      board:Array(10).fill(null),shop:[],history:[],collection:{}
    };
    reroll(s);
    return s;
  }
  function valid(s) {
    if (!s || ![1,RULES.version].includes(s.version) || !['rush','calm'].includes(s.mode) || !['forge','stash'].includes(s.target) ||
        ![null,'money','full','unpaid','settled'].includes(s.over) || typeof s.auto!=='boolean' || typeof s.started!=='boolean' ||
        !Array.isArray(s.board) || s.board.length!==10 || !s.board.every(id=>id===null || items[id]) ||
        !Array.isArray(s.shop) || s.shop.length!==5 || !s.shop.every(id=>materials.includes(id)) ||
        !Array.isArray(s.history) || Array.isArray(s.collection) ||
        !s.collection || typeof s.collection!=='object' || (s.pinned!==null && !Object.hasOwn(lookup,s.pinned))) return false;
    if (!['gold','score','bonus','spent','fees','sales','made','sold','bought','rolls','falls','elapsed','remaining','rng']
        .every(k=>Number.isFinite(s[k]) && s[k]>=0)) return false;
    const totals=collectionTotals(s);
    if(s.remaining>RULES.seconds || !totals || totals.score!==s.score || totals.made!==s.made)return false;
    const old=s.version===1;
    const spent=old?s.rolls*50:s.refreshSpent;
    if(old){
      if(!Array.isArray(s.bag)||!s.bag.every(id=>materials.includes(id)) || s.score/10!==s.bonus)return false;
    }else{
      const prior=s.priorRolls??0;
      if(![s.gold,s.sales,s.spent,s.fees,s.bonus,s.rolls,spent,prior].every(Number.isSafeInteger) ||
        prior<0 || prior>s.rolls || spent!==prior*50+(s.rolls-prior)*RULES.refresh ||
        s.bonus!==totals.bonus)return false;
    }
    if(RULES.start+s.bonus+s.sales-s.spent-s.fees-spent!==s.gold)return false;
    return !!s.over || (s.gold>0 && count(s)<10);
  }
  // 逐件舍入再累计。例如两个 505 分的护腕一共奖励 102 金。
  function collectionTotals(s){
    let score=0,earned=0,made=0;
    for(const [id,n] of Object.entries(s.collection)){
      if(!items[id]?.crafted || !Number.isSafeInteger(n) || n<=0)return null;
      score+=cost(id)*n;earned+=bonus(id)*n;made+=n;
    }
    return {score,bonus:earned,made};
  }
  // 旧局保留已购材料、货架和已支付的刷新费。只在首次继续时写入升级标记。
  const UPGRADE=14;
  function upgrade(s){
    if(s.version!==1 || s.over || !valid(s))return false;
    s.version=RULES.version;
    s.priorRolls=s.rolls;
    s.refreshSpent=s.priorRolls*50;
    s.bonus=collectionTotals(s).bonus;
    s.sales=Math.round(s.sales);
    s.gold=RULES.start+s.bonus+s.sales-s.spent-s.fees-s.refreshSpent;
    for(const e of s.history){
      if(e.kind==='craft')e.bonus=bonus(e.id);
      if(e.kind==='sell')e.amount=Math.round(e.amount);
    }
    delete s.bag;
    if(s.tape)s.tape.push([UPGRADE]);
    return true;
  }
  function random(s) {
    let x=s.rng;
    x^=x<<13; x^=x>>>17; x^=x<<5;
    s.rng=x>>>0;
    return s.rng/4294967296;
  }
  const sample = (s,arr)=>arr[Math.floor(random(s)*arr.length)];
  // 从未消费的副本中逐个匹配。同一根树枝不能同时抵两根。
  function status(s,r) {
    const owned=s.board.slice(), market=s.shop.slice();
    const parts=r.inputs.map(id=>{
      const slot=SLOTS.find(i=>owned[i]===id);
      if(slot!==undefined){owned[slot]=null;return {id,slot,where:slot<5?'stash':'forge'};}
      const index=market.indexOf(id);
      if(index!==-1){market[index]=null;return {id,index,where:'shop'};}
      return {id,where:'missing'};
    });
    const field=parts.filter(p=>p.where==='forge').length;
    const held=parts.filter(p=>p.where==='stash').length;
    const shop=parts.filter(p=>p.where==='shop').length;
    const missing=parts.length-field-held-shop;
    const need=parts.reduce((v,p)=>v+(p.slot===undefined?cost(p.id):0),r.fee);
    return {r,parts,field,held,shop,missing,need,all:field+held===parts.length,
      ready:field===parts.length && s.gold>=r.fee, inShop:missing===0 && shop>0, tracked:r.key===s.pinned};
  }
  function ranked(s) {
    const path=s.pinned ? plan(s,lookup[s.pinned]).tasks : null;
    const list=recipes.map(r=>{
      const t=status(s,r), n=r.inputs.length;
      t.step=!!path?.has(r.key) && !t.tracked;
      t.weight=(r.single?(t.all?-950:-846):0)+(t.tracked?6000:t.step?1550:0)+(t.ready?2000:t.all?1500:t.inShop?900:0)+
        ((t.field*1.1+t.held)*370 + t.shop*146)/n + (t.need<=s.gold?30:0) + t.field*2 +(r.id==="power_treads"?1:0) +
        (r.fee===0?3:0) - (r.inputs.some(x=>items[x].crafted) && !t.field && !t.held?70:0);
      return t;
    }).sort((a,b)=>b.weight-a.weight);
    const unique=new Set();
    return list.filter(t=>!unique.has(t.r.id) && unique.add(t.r.id));
  }
  function unfilled(s,parts) {
    const pool=[...s.board,...s.shop];
    return parts.filter(id=>{
      const n=pool.indexOf(id);
      if(n===-1) return true;
      pool[n]=null;
      return false;
    });
  }
  // 追踪多级配方时，已做好的中间件优先抵扣；再匹配各自缺少的基础材料。
  function wanted(s,r) {
    const pool=[...s.board,...s.shop];
    function consume(ids) {
      return ids.flatMap(id=>{
        const n=pool.indexOf(id);
        if(n!==-1){pool[n]=null;return [];}
        return items[id].crafted ? consume(byOutput[id][0].inputs) : [id];
      });
    }
    return consume(r.inputs);
  }
  // 沿追踪配方的合成树预留已有材料。一个物品只能被预留一次。
  function plan(s,r) {
    const reserved=new Set(), tasks=new Set(), missing=[];
    let fees=0,earned=0;
    function visit(recipe) {
      tasks.add(recipe.key);
      fees+=recipe.fee;
      if(recipe.key!==r.key)earned+=bonus(recipe.id);
      for(const id of recipe.inputs) {
        const slot=SLOTS.find(i=>!reserved.has(i) && s.board[i]===id);
        if(slot!==undefined)reserved.add(slot);
        else if(items[id].crafted)visit(byOutput[id][0]);
        else missing.push(id);
      }
    }
    visit(r);
    const gross=missing.reduce((sum,id)=>sum+cost(id),fees);
    return {reserved,tasks,missing,fees,gross,earned};
  }
  // 只考虑已有部分材料、其余缺口可直接购买的配方。去重避免配方表顺序或数量改变权重。
  function missingStock(s) {
    const candidates=new Set();
    for(const r of recipes) {
      if(!r.inputs.some(id=>s.board.includes(id)))continue;
      const need=unfilled(s,r.inputs);
      if(need.some(id=>items[id].crafted))continue;
      for(const id of need)candidates.add(id);
    }
    return [...candidates];
  }
  // 每格独立分流。无可补材料时回到全量随机，不转入另一条补缺分支。
  function draw(s) {
    const roll=random(s)*100, weights=RULES.stock;
    let candidates;
    if(roll>=weights.random){
      if(roll<100-weights.tracked){
        if(s.board.some(Boolean))candidates=missingStock(s);
      }else if(s.difficulty==='guide' && s.pinned){
        candidates=wanted(s,lookup[s.pinned]);
      }
    }
    return sample(s,candidates?.length?candidates:materials);
  }
  function reroll(s) {
    s.shop=[];
    while(s.shop.length<5)s.shop.push(draw(s));
  }
  function craft(s,r,events,t=status(s,r)) {
    if(!t.ready) return false;
    const slots=t.parts.map(p=>p.slot);
    const dest=Math.min(...slots);
    for(const i of slots) s.board[i]=null;
    s.board[dest]=r.id;
    const gain=bonus(r.id);
    s.gold+=gain-r.fee; s.fees+=r.fee; s.bonus+=gain; s.score+=r.price; s.made++;
    s.collection[r.id]=(s.collection[r.id]||0)+1;
    if(s.pinned===r.key) s.pinned=null;
    events.push({kind:'craft',id:r.id,key:r.key,slots,dest,bonus:gain,fee:r.fee,score:r.price});
    return true;
  }
  // 卷轴不占格。严格按合成槽匹配，同时为追踪配方保留共用的材料。
  // 按钮预览、键盘和实际扣款始终调用同一个排序函数。
  function scrollOptions(s) {
    const goal=lookup[s.pinned], path=goal?plan(s,goal):null;
    const spare=path?{...s,board:s.board.map((v,i)=>path.reserved.has(i)?null:v)}:s;
    const options=[];
    for(const r of recipes) {
      if(!r.fee || !r.inputs.every(id=>s.board.indexOf(id,5)!==-1))continue;
      const priority=goal===r?2:path?.tasks.has(r.key)?1:0;
      const t=status(priority?s:spare,r);
      if(t.field!==r.inputs.length)continue;
      options.push({...t,priority});
    }
    return options.sort((a,b)=>Number(b.ready)-Number(a.ready)||b.priority-a.priority||
      b.field-a.field||a.r.fee-b.r.fee||a.parts[0].slot-b.parts[0].slot);
  }
  function resolve(s,events) {
    // 自动合成只处理免卷轴配方，所有卷轴开销都需要明确的购买操作。
    if(s.auto) {
      while(true) {
        const goal=lookup[s.pinned], tracked=goal?plan(s,goal):null;
        const spare=tracked?{...s,board:s.board.map((v,i)=>tracked.reserved.has(i)?null:v)}:s;
        const priority=r=>r.key===s.pinned?2:tracked?.tasks.has(r.key)?1:0;
        const ready=recipes.filter(r=>r.fee===0 && r.inputs.every(id=>s.board.indexOf(id,5)!==-1) &&
          r.fee<=s.gold && status(priority(r)?s:spare,r).ready);
        if(!ready.length) break;
        ready.sort((a,b)=>priority(b)-priority(a) || b.inputs.length-a.inputs.length || b.price-a.price);
        craft(s,ready[0],events);
      }
    }
    if(count(s)===10) s.over='full';
    else if(s.gold<=0 || (s.gold<cost(cheapest) && !cashable(s))) s.over='money';
    if(s.over) events.push({kind:'over',reason:s.over});
  }
  function buy(s,a,events) {
    const direct=a.kind==='order'||(a.kind==='fall' && a.index===-1);
    const id=direct?a.id:s.shop[a.index];
    if(!id || !materials.includes(id))return fail('商店只出售能合成装备的基础材料');
    if(s.gold<cost(id))return fail('金币不足，还差 '+(cost(id)-s.gold)+' 金');
    let dest=a.dest;
    if(dest!==undefined && (!SLOTS.includes(dest) || s.board[dest]))return fail('请放入空格');
    if(dest===undefined) {
      const zone=a.zone||s.target;
      dest=free(s,zone);
      if(dest===undefined)dest=free(s,zone==='stash'?'forge':'stash');
    }
    if(dest===undefined) return fail('已没有空格');
    s.gold-=cost(id);s.spent+=cost(id);s.bought++;
    s.board[dest]=id;
    if(a.kind==='fall')s.falls++;
    s.started=true;
    events.push({kind:'buy',id,dest,index:a.index,amount:cost(id),fall:a.kind==='fall',direct});
    if(direct){resolve(s,events);return ok(events);}
    s.shop[a.index]=null;
    resolve(s,events);
    s.shop[a.index]=draw(s);
    return ok(events);
  }
  function sell(s,slot,events) {
    const id=s.board[slot], amount=resale(id);
    s.board[slot]=null;
    s.gold+=amount; s.sales+=amount; s.sold++;
    events.push({kind:'sell',id,slot,amount,raw:!items[id].crafted});
  }
  function stage(s,t,events) {
    // 用户明确选择调入时，空位先用完，再交换不属于本配方的占位物。
    const keep=new Set(t.parts.map(p=>p.slot));
    const dests=FIELD.filter(i=>!keep.has(i)).sort((i,j)=>Number(!!s.board[i])-Number(!!s.board[j]));
    for(const p of t.parts.filter(p=>p.where==='stash')) {
      const to=dests.shift();
      [s.board[p.slot],s.board[to]]=[s.board[to],s.board[p.slot]];
      events.push({kind:'move',from:p.slot,to,id:p.id});
    }
  }
  function change(s,a) {
    if(s.over) return fail('本局已结束');
    if(s.difficulty==='expert' && ['auto','pin','forge','stage'].includes(a.kind))return fail('高手模式不提供配方指引');
    const events=[];
    switch(a.kind) {
      case 'settle':
        if(!s.started)return fail('首次购买后才能结算');
        s.over='settled';return ok([{kind:'over',reason:'settled'}]);
      case 'fall': {
        if(!s.started || s.mode!=='rush') return fail('本局未计时');
        const next=incoming(s);
        if(!next) {
          s.over='unpaid';return ok([{kind:'over',reason:s.over}]);
        }
        s.remaining=period(s);
        return buy(s,{kind:'fall',...next},events);
      }
      case 'order':case 'buy': return buy(s,a,events);
      case 'move': {
        const {from,to}=a;
        if(!SLOTS.includes(from)||!SLOTS.includes(to)||from===to||!s.board[from])return fail('请选择要移动的装备');
        const id=s.board[from];
        [s.board[to],s.board[from]]=[id,s.board[to]];
        events.push({kind:'move',from,to,id});
        break;
      }
      case 'sell':
        if(!SLOTS.includes(a.slot)||!s.board[a.slot])return fail('请先选择一件装备');
        sell(s,a.slot,events);break;
      case 'sellAll': {
        const all=SLOTS.filter(i=>s.board[i] && items[s.board[i]].crafted);
        if(!all.length)return fail('没有可出售的成品');
        for(const i of all)sell(s,i,events);
        break;
      }
      case 'refresh':
        if(s.gold<RULES.refresh)return fail('刷新需要 '+RULES.refresh+' 金');
        s.gold-=RULES.refresh;s.rolls++;s.refreshSpent+=RULES.refresh;
        reroll(s);
        events.push({kind:'refresh',amount:RULES.refresh});break;
      case 'scroll': {
        const options=scrollOptions(s);
        if(s.difficulty==='expert' && a.key && options[0]?.r.key!==a.key)return fail('匹配的卷轴已变化');
        const t=a.key===undefined?options[0]:options.find(o=>o.r.key===a.key);
        if(!t)return fail('合成槽中没有匹配的付费配方');
        if(!t.ready)return fail('购买卷轴还差 '+(t.r.fee-s.gold)+' 金');
        if(!craft(s,t.r,events,t))return fail('合成槽内的材料不足');
        break;
      }
      case 'stage':case 'forge': {
        const r=lookup[a.key];
        if(!r)return fail('配方不存在');
        const t=status(s,r);
        if(!t.all)return fail('还没有集齐全部材料');
        if(a.kind==='stage'){
          if(!t.held)return fail('所需材料已在合成槽');
          stage(s,t,events);
          break;
        }
        if(r.fee)return fail('这件装备需要购买卷轴');
        if(t.held && !a.stage)return fail('请先把仓库材料移入合成槽');
        if(t.held)stage(s,t,events);
        if(!craft(s,r,events))return fail('合成槽内的材料不足');
        break;
      }
      case 'target':
        if(!['stash','forge'].includes(a.zone))return fail('目的地无效');
        s.target=a.zone;return ok(events);
      case 'pin':
        if(a.key!==null && !lookup[a.key])return fail('配方不存在');
        s.pinned=a.key;return ok(events);
      case 'auto':
        s.auto=!!a.value;break;
      default:return fail('操作无效');
    }
    resolve(s,events);
    return ok(events);
  }
  // 对局只传递操作，不接收客户端自报的分数或装备清单。
  const schema={
    buy:['index','zone','dest'],order:['id','zone'],move:['from','to'],sell:['slot'],sellAll:[],
    refresh:[],target:['zone'],auto:['value'],stage:['key'],pin:['key'],forge:['key','stage'],scroll:['key'],fall:[],settle:[]
  };
  const operations=Object.keys(schema);
  function encode(a){
    const data=[operations.indexOf(a.kind),...schema[a.kind].map(k=>a[k]??null)];
    while(data.length>1 && data.at(-1)===null)data.pop();
    return data;
  }
  function decode(row) {
    if(!Array.isArray(row)||!Number.isInteger(row[0]))return null;
    const kind=operations[row[0]],keys=schema[kind];
    if(!keys||row.length>keys.length+1)return null;
    const a={kind};
    for(let i=0;i<keys.length;i++){
      const key=keys[i],v=row[i+1];
      if(v==null){
        if(kind==='pin')a.key=null;
        else if(!(key==='dest'||key==='stage'||(key==='zone'&&kind!=='target')||(kind==='scroll'&&key==='key')))return null;
        continue;
      }
      if(key==='zone' && !['stash','forge'].includes(v))return null;
      if(key==='index' && !STASH.includes(v))return null;
      if(['dest','slot','from','to'].includes(key) && !SLOTS.includes(v))return null;
      if(key==='id' && !materials.includes(v))return null;
      if(key==='key' && (typeof v!=='string'||!Object.hasOwn(lookup,v)))return null;
      if(['stage','value'].includes(key) && typeof v!=='boolean')return null;
      a[key]=v;
    }
    return a;
  }
  function replay(run,rows,legacy){
    if(!Array.isArray(rows)||!rows.length)return null;
    // 云端只根据开局记录选版本。旧局在升级标记之前仍按开局时的算法核算。
    const options={seed:run.seed,mode:run.pace,difficulty:run.difficulty,auto:run.auto};
    let old=run.rule_version===1;
    if(old && !legacy)return null;
    if(!old && (run.rule_version??RULES.version)!==RULES.version)return null;
    const state=old?legacy.start(options):start(options);
    for(const row of rows){
      if(old && Array.isArray(row) && row.length===1 && row[0]===UPGRADE){
        if(!upgrade(state))return null;
        old=false;continue;
      }
      const a=old?legacy.decode(row):decode(row);
      if(!a)return null;
      const move=old?legacy.act(state,a):act(state,a);
      if(!move.ok)return null;
    }
    if(!state.over||!(old?legacy.valid(state):valid(state)))return null;
    return {score:state.score,equipment:state.collection};
  }
  function act(s,a) {
    const was=period(s), result=change(s,a);
    if(result.ok){
      if(s.tape)s.tape.push(encode(a));
      if(was!==period(s)) s.remaining=Math.min(s.remaining,period(s));
      s.history.unshift(...result.events.filter(e=>e.kind!=='move' && e.kind!=='over').slice().reverse());
      s.history.length=Math.min(40,s.history.length);
    }
    return result;
  }
  function tick(s,dt) {
    if(s.over || !s.started || dt<=0 || !Number.isFinite(dt))return ok([]);
    const events=[];
    if(s.mode==='calm'){s.elapsed+=dt;return ok(events);}
    while(!s.over && dt>=s.remaining) {
      dt-=s.remaining; s.elapsed+=s.remaining;
      const result=act(s,{kind:'fall'});
      if(!result.ok)break;
      events.push(...result.events);
    }
    if(!s.over){s.elapsed+=dt;s.remaining=Math.max(0,s.remaining-dt);}
    return ok(events);
  }
  globalThis.ForgeGame = {RULES,STASH,FIELD,SLOTS,cost,resale,bonus,period,cashable,free,due,incoming,count,start,valid,upgrade,status,ranked,wanted,plan,scrollOptions,encode,decode,replay,act,tick};
})();
