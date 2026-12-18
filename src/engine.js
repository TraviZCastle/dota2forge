(() => {
  'use strict';
  const {items,materials,recipes,lookup,byOutput} = globalThis.ForgeDB;
  const RULES = Object.freeze({version:6,slots:6,start:3000,refresh:100,bonusPercent:15,seconds:15,step:1.5,min:4.5,
    stock:Object.freeze({random:80,missing:15,tracked:5})});
  // 只从实际配方输入收集可进阶的成品。基础材料数组仍由历史规则原样重放。
  const intermediates=Object.freeze([...new Set(recipes.flatMap(r=>r.inputs))].filter(id=>items[id].crafted)
    .sort((a,b)=>items[a].price-items[b].price));
  const stock=Object.freeze([...materials,...intermediates].sort((a,b)=>items[a].price-items[b].price));
  // 积分、该档起价、价格权重的平滑常量、整店刷新时优先补足的千金商品数量。
  // 同价同权。高分段逐渐缩小价差对抽取概率的影响，低价物品仍然最常见。
  const tiers=Object.freeze([
    [    0,   0, 300,0],
    [ 1000, 500, 500,0],
    [ 3000,1000, 850,0],
    [ 6000,1500,1200,1],
    [10000,2000,1650,1],
    [15000,2500,2300,2]
  ].map(([score,min,bias,high],i,all)=>{
    const limit=all[i+1]?.[1]??Infinity;
    const offers=stock.filter(id=>items[id].price<limit);
    const pool=offers.filter(id=>items[id].price>=min);
    const cumulative=[0];
    for(const id of offers)cumulative.push(cumulative.at(-1)+Math.round(1e8/(bias+items[id].price)));
    const firstHigh=offers.findIndex(id=>items[id].price>=1000);
    return Object.freeze({score,min,limit,bias,high,firstHigh,pool:Object.freeze(pool),
      offers:Object.freeze(offers),cumulative:Object.freeze(cumulative)});
  }));
  const unlocks=Object.fromEntries(tiers.flatMap(t=>t.pool.map(id=>[id,t.score])));
  const unlockScore=id=>unlocks[id];
  const stageIndex=score=>tiers.findLastIndex(t=>score>=t.score);
  const tierFor=score=>tiers[stageIndex(score)];
  const nextTier=score=>tiers[stageIndex(score)+1];
  const STASH=Array.from({length:RULES.slots},(_,i)=>i);
  const FIELD=STASH.map(i=>i+RULES.slots), SLOTS=[...FIELD,...STASH];
  const cost = id => items[id].price;
  const resale = id => items[id].crafted ? cost(id) : Math.round(cost(id)/2);
  const bonus = id => Math.round(cost(id)*RULES.bonusPercent/100);
  const free = (s,area) => (area === 'stash' ? STASH : FIELD).find(i=>!s.board[i]);
  const period = s => Math.max(RULES.min,RULES.seconds - Math.floor(s.made/3)*RULES.step);
  const cashable = s => s.board.reduce((sum,id)=>sum + (id ? resale(id) : 0),0);
  const due = s => s.shop.findIndex(id=>cost(id)<=s.gold);
  function incoming(s) {
    const index=due(s);
    return index>=0?{index,id:s.shop[index]}:null;
  }
  const count = s => s.board.filter(Boolean).length;
  const ok = events => ({ok:true,events});
  const fail = error => ({ok:false,error,events:[]});
  function start({seed=Date.now(),mode='rush',auto=true,difficulty='guide'}={}) {
    const s={
      version:RULES.version,mode,difficulty,auto:difficulty==='expert'||auto,rng:(seed>>>0)||53927959,started:false,over:null,
      gold:RULES.start,score:0,bonus:0,spent:0,fees:0,sales:0,made:0,sold:0,bought:0,
      rolls:0,refreshSpent:0,falls:0,elapsed:0,remaining:RULES.seconds,pinned:null,
      board:Array(SLOTS.length).fill(null),shop:[],history:[],collection:{}
    };
    reroll(s);
    return s;
  }
  function valid(s) {
    const width=s?.version>=5?RULES.slots:5;
    if (!s || ![1,2,3,4,5,RULES.version].includes(s.version) || !['rush','calm'].includes(s.mode) || (s.version<5 && !['forge','stash'].includes(s.target)) ||
        ![null,'money','full','unpaid','stuck','settled'].includes(s.over) || typeof s.auto!=='boolean' || typeof s.started!=='boolean' ||
        !Array.isArray(s.board) || s.board.length!==width*2 || !s.board.every(id=>id===null || items[id]) ||
        !Array.isArray(s.shop) || s.shop.length!==width || !s.shop.every(id=>(s.version>=6?stock:materials).includes(id)) ||
        !Array.isArray(s.history) || Array.isArray(s.collection) ||
        !s.collection || typeof s.collection!=='object' || (s.pinned!==null && !Object.hasOwn(lookup,s.pinned))) return false;
    if (!['gold','score','bonus','spent','fees','sales','made','sold','bought','rolls','falls','elapsed','remaining','rng']
        .every(k=>Number.isFinite(s[k]) && s[k]>=0)) return false;
    if(s.version>=3 && s.shop.some(id=>unlockScore(id)>s.score))return false;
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
    return !!s.over || (s.gold>0 && count(s)<width*2);
  }
  // 按每次升版时已有的成品数量分段。相同装备跨版本重复合成也只按当时的比例发奖。
  function collectionTotals(s){
    let score=0,earned=0,made=0;
    const beforeV3=s.version<3?s.collection:s.priorCollection??{};
    const beforeV4=s.version<4?s.collection:s.preV4Collection??{};
    for(const counts of [beforeV3,beforeV4]){
      if(typeof counts!=='object'||Array.isArray(counts)||Object.keys(counts).some(id=>!Object.hasOwn(s.collection,id)))return null;
    }
    for(const [id,n] of Object.entries(s.collection)){
      if(!items[id]?.crafted || !Number.isSafeInteger(n) || n<=0)return null;
      const at10=beforeV3[id]??0, prior=beforeV4[id]??0;
      if(!Number.isSafeInteger(at10)||!Number.isSafeInteger(prior)||at10<0||prior<at10||prior>n)return null;
      const price=cost(id);
      score+=price*n;
      earned+=Math.round(price/10)*at10+Math.round(price*12/100)*(prior-at10)+bonus(id)*(n-prior);
      made+=n;
    }
    return {score,bonus:earned,made};
  }
  // 保留旧局已支付的刷新费、已购装备和符合当前积分段的货架。
  const TO_V6=18;
  const upgrades=new Map([[14,2],[15,3],[16,4],[17,5],[TO_V6,6]]);
  function upgrade(s){
    if(![1,2,3,4,5].includes(s.version) || s.over || !valid(s))return false;
    if(s.version===1){
      s.priorRolls=s.rolls;
      s.refreshSpent=s.priorRolls*50;
      s.bonus=collectionTotals(s).bonus;
      s.sales=Math.round(s.sales);
      s.gold=RULES.start+s.bonus+s.sales-s.spent-s.fees-s.refreshSpent;
      for(const e of s.history){
        if(e.kind==='craft')e.bonus=Math.round(e.bonus);
        if(e.kind==='sell')e.amount=Math.round(e.amount);
      }
      delete s.bag;
    }
    if(s.version<3){
      s.priorCollection={...s.collection};
      s.shop=s.shop.map(id=>unlockScore(id)<=s.score?id:null);
      for(let i=0;i<s.shop.length;i++)if(!s.shop[i])s.shop[i]=draw(s);
    }
    if(s.version<4)s.preV4Collection={...s.collection};
    // 五格旧局才补空位和商品，六格旧局的货架、物品和随机数全部保留。
    if(s.version<5){
      s.board=[...s.board.slice(0,5),null,...s.board.slice(5),null];
      delete s.target;
      s.shop.push(draw(s));
    }
    s.version=RULES.version;
    if(s.tape)s.tape.push([TO_V6]);
    s.over=endReason(s);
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
      if(slot!==undefined){owned[slot]=null;return {id,slot,where:slot<RULES.slots?'stash':'forge'};}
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
  // 追踪补货可直接给出已解锁的中间件。已开始攒它的组件时，优先补余下的部分。
  // 指引解锁门槛只看基础材料，能自行合成时不要求先解锁整件购买。
  function wanted(s,r,direct=false) {
    const pool=[...s.board,...s.shop];
    function consume(ids) {
      return ids.flatMap(id=>{
        const n=pool.indexOf(id);
        if(n!==-1){pool.splice(n,1);return [];}
        if(!items[id].crafted)return [id];
        const before=pool.length,parts=consume(byOutput[id][0].inputs);
        return direct && before===pool.length && unlockScore(id)<=s.score ? [id] : parts;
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
  function missingStock(s) {
    const candidates=new Set();
    for(const r of recipes) {
      if(!r.inputs.some(id=>s.board.includes(id)))continue;
      const need=unfilled(s,r.inputs);
      // 该配方剩余的材料须全部能在当前阶段刷出。每种缺件只算一次。
      if(need.some(id=>!(unlockScore(id)<=s.score)))continue;
      for(const id of need)candidates.add(id);
    }
    return [...candidates];
  }
  function randomStock(s,balance) {
    const {offers,cumulative,high,firstHigh}=tierFor(s.score);
    let from=0,to=offers.length;
    // 只在整店重抽的末几个随机位补足可负担的中高价商品。单格补货和定向位不受限。
    if(balance && high && s.gold>1000 && s.shop.length>=RULES.slots-high){
      const present=s.shop.filter(id=>cost(id)>=1000 && cost(id)<s.gold).length;
      if(present+RULES.slots-s.shop.length<=high){
        from=firstHigh;
        while(to>from && cost(offers[to-1])>=s.gold)to--;
      }
    }
    const x=cumulative[from]+random(s)*(cumulative[to]-cumulative[from]);
    while(to-from>1){
      const mid=(from+to)>>>1;
      if(x<cumulative[mid])to=mid;else from=mid;
    }
    return offers[from];
  }
  function draw(s,balance=false) {
    const roll=random(s)*100, weights=RULES.stock;
    // 每格独立分流。专用分支落空时回到当前积分段的随机池。
    if(roll<weights.random)return randomStock(s,balance);
    let candidates;
    if(roll<weights.random+weights.missing){
      if(s.board.some(Boolean))candidates=missingStock(s);
    }else if(s.difficulty==='guide' && s.pinned){
      candidates=wanted(s,lookup[s.pinned],true).filter(id=>unlockScore(id)<=s.score);
    }
    return candidates?.length?sample(s,candidates):randomStock(s,balance);
  }
  function reroll(s) {
    s.shop=[];
    while(s.shop.length<RULES.slots)s.shop.push(draw(s,true));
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
  // 追踪只影响排序和自动合成。手动选卷轴时列出所有已持有的完整配方，
  // 尽量使用未预留的副本。需动用仓库或预留材料时必须明确指定配方。
  function scrollOptions(s) {
    const goal=lookup[s.pinned], path=goal?plan(s,goal):null;
    const spare=path?{...s,board:s.board.map((v,i)=>path.reserved.has(i)?null:v)}:s;
    const options=[];
    for(const r of recipes) {
      if(!r.fee || !r.inputs.every(id=>s.board.includes(id)))continue;
      const priority=goal===r?2:path?.tasks.has(r.key)?1:0;
      let t=status(priority?s:spare,r);
      const shared=!!(path && !priority && !t.all);
      if(shared)t=status(s,r);
      if(!t.all)continue;
      options.push({...t,priority,shared,ready:s.gold>=r.fee});
    }
    return options.sort((a,b)=>Number(b.ready)-Number(a.ready)||b.priority-a.priority||
      Number(a.shared)-Number(b.shared)||b.r.inputs.length-a.r.inputs.length||
      a.held-b.held||a.r.fee-b.r.fee||a.parts[0].slot-b.parts[0].slot);
  }
  // 同一件材料不能既出售又用于合成。
  function canCraft(s) {
    const funds=s.gold+cashable(s);
    for(const r of recipes){
      if(r.fee>funds)continue;
      const t=status(s,r);
      if(t.missing)continue;
      const keep=t.parts.reduce((n,p)=>n+(p.slot===undefined?0:resale(p.id)),0);
      if(t.need+keep<=funds)return true;
    }
    return false;
  }
  function endReason(s){
    if(count(s)===SLOTS.length)return 'full';
    if(s.gold<=0)return 'money';
    // 可出售成品或原料筹到刷新费时仍可继续。卡死不依赖计时器，也不假定未来能刷到某件材料。
    if(s.gold<RULES.refresh && s.gold+cashable(s)<RULES.refresh && !canCraft(s))return 'stuck';
    return null;
  }
  function resolve(s,events,refill) {
    // 自动合成只处理免卷轴配方，所有卷轴开销都需要明确的购买操作。
    if(s.auto) {
      while(true) {
        const goal=lookup[s.pinned], tracked=goal?plan(s,goal):null;
        const spare=tracked?{...s,board:s.board.map((v,i)=>tracked.reserved.has(i)?null:v)}:s;
        const priority=r=>r.key===s.pinned?2:tracked?.tasks.has(r.key)?1:0;
        const ready=recipes.filter(r=>r.fee===0 && r.inputs.every(id=>s.board.indexOf(id,RULES.slots)!==-1) &&
          r.fee<=s.gold && status(priority(r)?s:spare,r).ready);
        if(!ready.length) break;
        ready.sort((a,b)=>priority(b)-priority(a) || b.inputs.length-a.inputs.length || b.price-a.price);
        craft(s,ready[0],events);
      }
    }
    // 先处理合成，再按最新积分补货，最后用完整的货架判断能否继续。
    if(refill!==undefined)s.shop[refill]=draw(s);
    s.over=endReason(s);
    if(s.over) events.push({kind:'over',reason:s.over});
  }
  function buy(s,a,events) {
    if(!STASH.includes(a.index))return fail('只能购买货架上的六件商品');
    const id=s.shop[a.index];
    if(!stock.includes(id)||unlockScore(id)>s.score || (a.id!==undefined && a.id!==id))return fail('货架已变化，请重新选择');
    if(s.gold<cost(id))return fail('金币不足，还差 '+(cost(id)-s.gold)+' 金');
    let dest=a.dest;
    if(dest!==undefined && (!SLOTS.includes(dest) || s.board[dest]))return fail('请放入空格');
    if(dest===undefined) {
      const zone=a.zone||'forge';
      dest=free(s,zone);
      if(dest===undefined)dest=free(s,zone==='stash'?'forge':'stash');
    }
    if(dest===undefined) return fail('已没有空格');
    s.gold-=cost(id);s.spent+=cost(id);s.bought++;
    s.board[dest]=id;
    if(a.kind==='fall')s.falls++;
    s.started=true;
    events.push({kind:'buy',id,dest,index:a.index,amount:cost(id),fall:a.kind==='fall'});
    s.shop[a.index]=null;
    resolve(s,events,a.index);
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
      p.slot=to;p.where='forge';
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
        if(!next)return fail('当前货架没有买得起的商品');
        s.remaining=period(s);
        return buy(s,{kind:'fall',...next},events);
      }
      case 'buy': return buy(s,a,events);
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
        if(!a.key && (options.length>1 || options[0]?.shared || options[0]?.held))
          return fail('请选择要合成的装备');
        const t=a.key===undefined?options[0]:options.find(o=>o.r.key===a.key);
        if(!t)return fail('尚未集齐这张卷轴的材料');
        if(!t.ready)return fail('购买卷轴还差 '+(t.r.fee-s.gold)+' 金');
        // 先校验配方、数量和金币，再一次性调入并合成，不在中途触发其他配方。
        if(t.held)stage(s,t,events);
        craft(s,t.r,events,t);
        break;
      }
      case 'stage':case 'forge': {
        const r=lookup[a.key];
        if(!r)return fail('配方不存在');
        const t=status(s,r);
        if(!t.all)return fail('还没有集齐全部材料');
        if(a.kind==='stage'){
          if(!t.held)return fail('所需材料已在背包');
          stage(s,t,events);
          break;
        }
        if(r.fee)return fail('这件装备需要购买卷轴');
        if(t.held && !a.stage)return fail('请先把仓库材料移入背包');
        if(t.held)stage(s,t,events);
        if(!craft(s,r,events))return fail('背包内的材料不足');
        break;
      }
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
    buy:['index','zone','dest'],move:['from','to'],sell:['slot'],sellAll:[],
    refresh:[],auto:['value'],stage:['key'],pin:['key'],forge:['key','stage'],scroll:['key'],fall:[],settle:[]
  };
  // 保留旧版直接下单和切换默认购买位置的操作码，历史引擎仍能重放。
  const operations=Object.keys(schema);
  operations.splice(1,0,null);
  operations.splice(6,0,null);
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
        else if(!(key==='dest'||key==='stage'||key==='zone'||(kind==='scroll'&&key==='key')))return null;
        continue;
      }
      if(key==='zone' && !['stash','forge'].includes(v))return null;
      if(key==='index' && !STASH.includes(v))return null;
      if(['dest','slot','from','to'].includes(key) && !SLOTS.includes(v))return null;
      if(key==='key' && (typeof v!=='string'||!Object.hasOwn(lookup,v)))return null;
      if(['stage','value'].includes(key) && typeof v!=='boolean')return null;
      a[key]=v;
    }
    return a;
  }
  function replay(run,rows,legacy={}){
    if(!Array.isArray(rows)||!rows.length)return null;
    // 云端记录决定开局规则。只允许向更高版本升级，升级前的操作仍由历史引擎核算。
    let version=run.rule_version??RULES.version;
    if(![1,2,3,4,5,RULES.version].includes(version))return null;
    const current={start,decode,act,valid,upgrade};
    let engine=version===RULES.version?current:legacy[version];
    if(!engine)return null;
    const state=engine.start({seed:run.seed,mode:run.pace,difficulty:run.difficulty,auto:run.auto});
    for(const row of rows){
      const next=Array.isArray(row)&&row.length===1?upgrades.get(row[0]):undefined;
      if(next!==undefined){
        if(next<=version)return null;
        engine=next===RULES.version?current:legacy[next];
        if(!engine?.upgrade(state))return null;
        version=next;continue;
      }
      const a=engine.decode(row);
      if(!a||!engine.act(state,a).ok)return null;
    }
    if(!state.over||!engine.valid(state))return null;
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
    if(s.mode==='calm'||due(s)<0){s.elapsed+=dt;return ok(events);}
    while(!s.over && dt>=s.remaining) {
      dt-=s.remaining; s.elapsed+=s.remaining;
      const result=act(s,{kind:'fall'});
      if(!result.ok)break;
      events.push(...result.events);
      if(due(s)<0){s.elapsed+=dt;dt=0;break}
    }
    if(!s.over){s.elapsed+=dt;s.remaining=Math.max(0,s.remaining-dt);}
    return ok(events);
  }
  globalThis.ForgeGame = {RULES,stock,intermediates,tiers,tierFor,nextTier,unlockScore,STASH,FIELD,SLOTS,cost,resale,bonus,period,cashable,free,due,incoming,count,canCraft,endReason,start,valid,upgrade,status,ranked,wanted,plan,scrollOptions,encode,decode,replay,act,tick};
})();
