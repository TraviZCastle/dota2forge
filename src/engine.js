(() => {
  'use strict';
  const {items,materials,recipes,lookup,byOutput} = globalThis.ForgeDB;
  const RULES = Object.freeze({version:7,slots:6,start:3000,refresh:100,bonusPercent:15,
    stock:Object.freeze({random:80,missing:15,tracked:5})});
  // 只从实际配方输入收集可进阶的成品。基础材料数组仍由历史规则原样重放。
  const intermediates=Object.freeze([...new Set(recipes.flatMap(r=>r.inputs))].filter(id=>items[id].crafted)
    .sort((a,b)=>items[a].price-items[b].price));
  const stock=Object.freeze([...materials,...intermediates].sort((a,b)=>items[a].price-items[b].price));
  // 价格档左闭右开，全部货架格共用相同分布。档内同价同权，低价商品略常见。
  const priceBands=Object.freeze([0,500,1000,2000].map((min,i,limits)=>{
    const limit=limits[i+1]??Infinity;
    const pool=stock.filter(id=>items[id].price>=min&&items[id].price<limit);
    const cumulative=[0];
    for(const id of pool)cumulative.push(cumulative.at(-1)+Math.round(1e8/(300+items[id].price)));
    return Object.freeze({min,limit,pool:Object.freeze(pool),cumulative:Object.freeze(cumulative)});
  }));
  const bandOf=Object.fromEntries(priceBands.flatMap((b,i)=>b.pool.map(id=>[id,i])));
  const step=10000;
  const tiers=Object.freeze(Array.from({length:11},(_,n)=>{
    const odds=Object.freeze([90-4*n,10+1.5*n,1.5*n,n]);
    let total=0;
    const cutoffs=Object.freeze(odds.map(p=>total+=p));
    const offers=Object.freeze(stock.filter(id=>odds[bandOf[id]]>0));
    return Object.freeze({score:n*step,odds,cutoffs,offers});
  }));
  const unlocks=Object.fromEntries(stock.map(id=>[id,tiers.find(t=>t.odds[bandOf[id]]>0).score]));
  const unlockScore=id=>unlocks[id];
  const stageIndex=score=>Math.min(tiers.length-1,Math.floor(score/step));
  const tierFor=score=>tiers[stageIndex(score)];
  const nextTier=score=>tiers[stageIndex(score)+1];
  const STASH=Array.from({length:RULES.slots},(_,i)=>i);
  const FIELD=STASH.map(i=>i+RULES.slots), SLOTS=[...FIELD,...STASH];
  const cost = id => items[id].price;
  // 售价取决于这件物品的来源。同名的两件装备可以有不同的回收价。
  const resale=(s,slot)=>s.board[slot] ? (s.forged[slot]?cost(s.board[slot]):Math.round(cost(s.board[slot])/2)) : 0;
  const backpackProducts=s=>FIELD.filter(i=>s.board[i]&&s.forged[i]);
  const bonus = id => Math.round(cost(id)*RULES.bonusPercent/100);
  const free = (s,area) => (area === 'stash' ? STASH : FIELD).find(i=>!s.board[i]);
  const cashable=(s,slots=SLOTS)=>slots.reduce((sum,i)=>sum+resale(s,i),0);
  const count = s => s.board.filter(Boolean).length;
  const ok = events => ({ok:true,events});
  const fail = error => ({ok:false,error,events:[]});
  // 交易与合成事件是唯一的来源记录。旧版对局重放时也复用同一套更新规则。
  function recordSource(forged,e){
    if(e.kind==='buy')forged[e.dest]=false;
    if(e.kind==='sell')forged[e.slot]=false;
    if(e.kind==='move')[forged[e.from],forged[e.to]]=[forged[e.to],forged[e.from]];
    if(e.kind==='craft'){
      for(const i of e.slots)forged[i]=false;
      forged[e.dest]=true;
    }
  }
  function emit(s,events,e){recordSource(s.forged,e);events.push(e)}
  function start({seed=Date.now(),auto=true,difficulty='guide'}={}) {
    const s={
      version:RULES.version,mode:'calm',difficulty,auto:difficulty==='expert'||auto,rng:(seed>>>0)||53927959,started:false,over:null,
      gold:RULES.start,score:0,bonus:0,spent:0,fees:0,sales:0,made:0,sold:0,bought:0,
      rolls:0,refreshSpent:0,pinned:null,
      board:Array(SLOTS.length).fill(null),forged:Array(SLOTS.length).fill(false),shop:[],history:[],collection:{}
    };
    reroll(s);
    return s;
  }
  const oldUnlock=id=>{
    const p=cost(id);
    return p<500?0:p<1000?1000:p<1500?3000:p<2000?6000:p<2500?10000:15000;
  };
  const available=(s,id,i)=>stock.includes(id)&&(unlockScore(id)<=s.score||s.carry?.[i]===id);
  function validSources(s,forged){
    if(!Array.isArray(forged)||forged.length!==SLOTS.length)return false;
    const left={...s.collection};
    for(const i of SLOTS){
      const id=s.board[i];
      if(typeof forged[i]!=='boolean')return false;
      if(forged[i]){
        if(!items[id]?.crafted || !(left[id]>0))return false;
        left[id]--;
      }else if(items[id]?.crafted&&!stock.includes(id))return false;
    }
    return true;
  }
  function valid(s) {
    const width=s?.version>=5?RULES.slots:5;
    if (!s || ![1,2,3,4,5,6,RULES.version].includes(s.version) || !['rush','calm'].includes(s.mode) || (s.version<5 && !['forge','stash'].includes(s.target)) ||
        ![null,'money','full','unpaid','stuck','settled'].includes(s.over) || typeof s.auto!=='boolean' || typeof s.started!=='boolean' ||
        !Array.isArray(s.board) || s.board.length!==width*2 || !s.board.every(id=>id===null || items[id]) ||
        !Array.isArray(s.shop) || s.shop.length!==width || !s.shop.every(id=>(s.version>=6?stock:materials).includes(id)) ||
        !Array.isArray(s.history) || Array.isArray(s.collection) ||
        !s.collection || typeof s.collection!=='object' || (s.pinned!==null && !Object.hasOwn(lookup,s.pinned))) return false;
    if (!['gold','score','bonus','spent','fees','sales','made','sold','bought','rolls','rng']
        .every(k=>Number.isFinite(s[k]) && s[k]>=0)) return false;
    if(s.version<7 && (!['falls','elapsed','remaining'].every(k=>Number.isFinite(s[k])&&s[k]>=0)||s.remaining>15))return false;
    if(s.version>=3 && s.version<7 && s.shop.some(id=>oldUnlock(id)>s.score))return false;
    if(s.version===7){
      if(s.mode!=='calm'||!validSources(s,s.forged))return false;
      if(s.carry!==undefined&&(!Array.isArray(s.carry)||s.carry.length!==RULES.slots||
        s.carry.some((id,i)=>id!==null&&(id!==s.shop[i]||oldUnlock(id)>s.score))))return false;
      if(!s.shop.every((id,i)=>available(s,id,i)))return false;
    }
    const totals=collectionTotals(s);
    if(!totals || totals.score!==s.score || totals.made!==s.made)return false;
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
  // 版本 6 首次允许买成品。当持有的成品也曾被合成过时，不能仅靠同名计数判断来源。
  const needsSources=s=>s.version===6 && s.board.some(id=>stock.includes(id)&&s.collection[id]>0);
  const TO_V7=19;
  const upgrades=new Map([[14,2],[15,3],[16,4],[17,5],[18,6],[TO_V7,7]]);
  function upgrade(s,priorSources){
    if(![1,2,3,4,5,6].includes(s.version)||s.over||!valid(s))return false;
    if(needsSources(s)&&!validSources(s,priorSources))return false;
    const previous=s.version;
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
    s.forged=needsSources(s)?priorSources.slice():s.board.map(id=>!!items[id]?.crafted&&(previous<6||!stock.includes(id)));
    // 已经在旧货架上的商品可买一次。补货时不再享有旧门槛。
    if(previous>=3 && s.shop.some(id=>unlockScore(id)>s.score)){
      s.carry=s.shop.map(id=>unlockScore(id)>s.score?id:null);
    }
    // 旧局保留已发生的交易，升级后只能手动购买。
    s.mode='calm';delete s.falls;delete s.elapsed;delete s.remaining;
    s.version=RULES.version;
    if(s.tape)s.tape.push([TO_V7]);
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
  // 背包优先。同区域有同名物品时，先用买来的，保留回收价较高的自制品。
  function ingredientSlot(s,id,board,skip){
    for(const area of [FIELD,STASH]){
      let own;
      for(const i of area){
        if(board[i]!==id||skip?.has(i))continue;
        if(!s.forged?.[i])return i;
        own??=i;
      }
      if(own!==undefined)return own;
    }
  }
  // 从未消费的副本中逐个匹配。同一根树枝不能同时抵两根。
  function status(s,r) {
    const owned=s.board.slice(), market=s.shop.slice();
    const parts=r.inputs.map(id=>{
      const slot=ingredientSlot(s,id,owned);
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
  // 完整合成树中，每次合成算一步。相同的中间件需要几份就算几次，卷轴不另计。
  function synthesisSteps(r) {
    return r.inputs.reduce((n,id)=>n+(items[id].crafted?synthesisSteps(byOutput[id][0]):0),1);
  }
  const stepsByKey=new Map(recipes.map(r=>[r.key,synthesisSteps(r)]));
  function ranked(s) {
    const list=recipes.map(r=>{
      const t=status(s,r);
      t.owned=t.field+t.held;
      t.matched=t.owned+t.shop;
      t.steps=stepsByKey.get(r.key);
      return t;
    }).filter(t=>t.matched>0);
    // 货架提供候选，只有背包和仓库的实物算持有。同件数优先推荐总价高的成品。
    list.sort((a,b)=>b.owned-a.owned || b.r.price-a.r.price ||
      b.matched-a.matched || b.steps-a.steps || a.missing-b.missing || Number(b.tracked)-Number(a.tracked));
    // 同一成品只展示匹配度最高的变体，保留其实际材料和配方编号。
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
        const slot=ingredientSlot(s,id,s.board,reserved);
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
  function randomStock(s,band) {
    const {pool,cumulative}=priceBands[band];
    const x=random(s)*cumulative.at(-1);
    let from=0,to=pool.length;
    while(to-from>1){
      const mid=(from+to)>>>1;
      if(x<cumulative[mid])to=mid;else from=mid;
    }
    return pool[from];
  }
  function draw(s) {
    // 每个半百分点价格区间包含 100 个等概率分支。第二次取随机数只负责挑选档内商品。
    const ticket=Math.floor(random(s)*20000);
    const priceRoll=Math.floor(ticket/100)/2,roll=ticket%100;
    const band=tierFor(s.score).cutoffs.findIndex(limit=>priceRoll<limit);
    const weights=RULES.stock;
    if(roll<weights.random)return randomStock(s,band);
    let candidates;
    if(roll<weights.random+weights.missing){
      if(s.board.some(Boolean))candidates=missingStock(s);
    }else if(s.difficulty==='guide' && s.pinned){
      candidates=wanted(s,lookup[s.pinned],true);
    }
    // 补缺或追踪落空时，仍在同一价位内随机，避免挤占其他档位的概率。
    const matched=candidates?.filter(id=>bandOf[id]===band);
    return matched?.length?sample(s,matched):randomStock(s,band);
  }
  function reroll(s) {
    delete s.carry;
    s.shop=[];
    while(s.shop.length<RULES.slots)s.shop.push(draw(s));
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
    emit(s,events,{kind:'craft',id:r.id,key:r.key,slots,dest,bonus:gain,fee:r.fee,score:r.price});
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
      const keep=t.parts.reduce((n,p)=>n+(p.slot===undefined?0:resale(s,p.slot)),0);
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
  const defaultBuyZone='stash';
  function buy(s,a,events) {
    if(!STASH.includes(a.index))return fail('只能购买货架上的六件商品');
    const id=s.shop[a.index];
    if(!available(s,id,a.index) || (a.id!==undefined && a.id!==id))return fail('货架已变化，请重新选择');
    if(s.gold<cost(id))return fail('金币不足，还差 '+(cost(id)-s.gold)+' 金');
    let dest=a.dest;
    if(dest!==undefined && (!SLOTS.includes(dest) || s.board[dest]))return fail('请放入空格');
    if(dest===undefined) {
      const zone=a.zone??defaultBuyZone;
      dest=free(s,zone);
      if(dest===undefined)dest=free(s,zone==='stash'?'forge':'stash');
    }
    if(dest===undefined) return fail('已没有空格');
    s.gold-=cost(id);s.spent+=cost(id);s.bought++;
    s.board[dest]=id;
    s.started=true;
    emit(s,events,{kind:'buy',id,dest,index:a.index,amount:cost(id)});
    if(s.carry){
      s.carry[a.index]=null;
      if(!s.carry.some(Boolean))delete s.carry;
    }
    s.shop[a.index]=null;
    resolve(s,events,a.index);
    return ok(events);
  }
  function sell(s,slot,events) {
    const id=s.board[slot],amount=resale(s,slot),forged=s.forged[slot];
    s.board[slot]=null;
    s.gold+=amount; s.sales+=amount; s.sold++;
    emit(s,events,{kind:'sell',id,slot,amount,forged});
  }
  function stage(s,t,events) {
    // 用户明确选择调入时，空位先用完，再交换不属于本配方的占位物。
    const keep=new Set(t.parts.map(p=>p.slot));
    const dests=FIELD.filter(i=>!keep.has(i)).sort((i,j)=>Number(!!s.board[i])-Number(!!s.board[j]));
    for(const p of t.parts.filter(p=>p.where==='stash')) {
      const to=dests.shift();
      [s.board[p.slot],s.board[to]]=[s.board[to],s.board[p.slot]];
      emit(s,events,{kind:'move',from:p.slot,to,id:p.id});
      p.slot=to;p.where='forge';
    }
  }
  function change(s,a) {
    if(s.over) return fail('本局已结束');
    if(s.difficulty==='expert' && ['auto','pin','forge','stage'].includes(a.kind))return fail('冠绝模式不提供配方指引');
    const events=[];
    switch(a.kind) {
      case 'settle':
        if(!s.started)return fail('首次购买后才能结算');
        s.over='settled';return ok([{kind:'over',reason:'settled'}]);
      case 'buy': return buy(s,a,events);
      case 'move': {
        const {from,to}=a;
        if(!SLOTS.includes(from)||!SLOTS.includes(to)||from===to||!s.board[from])return fail('请选择要移动的装备');
        const id=s.board[from];
        [s.board[to],s.board[from]]=[id,s.board[to]];
        emit(s,events,{kind:'move',from,to,id});
        break;
      }
      case 'sell':
        if(!SLOTS.includes(a.slot)||!s.board[a.slot])return fail('请先选择一件装备');
        sell(s,a.slot,events);break;
      case 'sellAll': {
        const all=backpackProducts(s);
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
    refresh:[],auto:['value'],stage:['key'],pin:['key'],forge:['key','stage'],scroll:['key'],settle:[]
  };
  // 保留旧版的操作码位置。历史引擎只在升级前重放旧操作。
  const operations=Object.keys(schema);
  operations.splice(1,0,null);
  operations.splice(6,0,null);
  operations.splice(12,0,null);
  function encode(a){
    // 新购买明记去向，旧版核分端也能按相同的位置重放。
    if(a.kind==='buy' && a.zone==null && a.dest==null)a={...a,zone:defaultBuyZone};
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
    // 历史记录中省略位置的购买曾默认放进背包，指定拖放格的记录不受影响。
    if(kind==='buy' && a.zone===undefined && a.dest===undefined)a.zone='forge';
    return a;
  }
  function replayState(run,rows,legacy={}){
    if(!Array.isArray(rows)||!rows.length)return null;
    // 云端记录决定开局规则。只允许向更高版本升级，升级前的操作仍由历史引擎核算。
    let version=run.rule_version??RULES.version;
    if(![1,2,3,4,5,6,RULES.version].includes(version))return null;
    const current={start,decode,act,valid,upgrade};
    let engine=version===RULES.version?current:legacy[version];
    if(!engine)return null;
    const state=engine.start({seed:run.seed,mode:run.pace,difficulty:run.difficulty,auto:run.auto});
    // 只在旧版 6 的重放中另外记来源。它的原始快照不包含这个字段。
    if(version===6)state.forged=state.board.map(()=>false);
    for(const row of rows){
      const next=Array.isArray(row)&&row.length===1?upgrades.get(row[0]):undefined;
      if(next!==undefined){
        if(next<=version)return null;
        engine=next===RULES.version?current:legacy[next];
        if(!engine?.upgrade(state,state.forged))return null;
        if(next===6)state.forged=state.board.map(id=>!!items[id]?.crafted);
        version=next;continue;
      }
      const a=engine.decode(row);
      if(!a)return null;
      const result=engine.act(state,a);
      if(!result.ok)return null;
      if(version===6)for(const e of result.events)recordSource(state.forged,e);
    }
    return engine.valid(state)?state:null;
  }
  function legacySources(run,rows,legacy){
    const state=replayState(run,rows,legacy);
    return state?.version===6&&!state.over&&validSources(state,state.forged)?state.forged:null;
  }
  function replay(run,rows,legacy={}){
    const state=replayState(run,rows,legacy);
    if(!state?.over)return null;
    return {score:state.score,equipment:state.collection};
  }
  function act(s,a) {
    const result=change(s,a);
    if(result.ok){
      if(s.tape)s.tape.push(encode(a));
      s.history.unshift(...result.events.filter(e=>e.kind!=='move' && e.kind!=='over').slice().reverse());
      s.history.length=Math.min(40,s.history.length);
    }
    return result;
  }
  globalThis.ForgeGame = {RULES,stock,intermediates,priceBands,tiers,tierFor,nextTier,unlockScore,STASH,FIELD,SLOTS,cost,resale,backpackProducts,bonus,cashable,free,count,canCraft,endReason,start,valid,upgrade,needsSources,legacySources,status,ranked,wanted,plan,scrollOptions,encode,decode,replay,act};
})();
