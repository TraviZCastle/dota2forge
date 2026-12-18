// 对照实验只在内存中替换新局的奖励比例。不改正式引擎，不连接云服务。
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
require('../src/items.js');
const db=globalThis.ForgeDB;
const source=fs.readFileSync(path.join(__dirname,'../src/engine.js'),'utf8');
const rates=[12,15,20,25],N=1000,cap=80,milestones=[10,20,40,80];
const recipes=db.recipes;
const seedFor=i=>1+(Math.imul(i,0x9e3779b1)>>>0)%2147483646;
function variant(rate){
  assert.equal(source.match(/bonusPercent:\d+/g).length,1);
  const box={ForgeDB:db};
  vm.compileFunction(source.replace(/bonusPercent:\d+/,'bonusPercent:'+rate),['globalThis'])(box);
  const G=box.ForgeGame;
  assert.equal(G.RULES.bonusPercent,rate);
  assert.equal(G.bonus('bracer'),Math.round(505*rate/100));
  return G;
}
const scenarios=[
  {id:'high',description:'悠闲，优先做能凑齐且买得起的最高价装备'},
  {id:'low',description:'悠闲，优先做能凑齐且买得起的最低价装备',cheap:true},
  {id:'fast',description:'限时，每秒一次操作，优先高价',seconds:1},
  {id:'steady',description:'限时，每两秒一次操作，优先高价',seconds:2}
];
// 只用当下可见的材料、售价与配方，不预测补货。成品立即卖出。
function decide(G,s,policy){
  const held=G.SLOTS.filter(i=>s.board[i]);
  if(!policy.seconds && held.some(i=>db.items[s.board[i]].crafted))return {kind:'sellAll'};
  let best;
  for(const r of recipes){
    if(!r.inputs.every(id=>s.shop.includes(id)||s.board.includes(id)))continue;
    const t=G.status(s,r);
    if(t.missing||t.need>s.gold)continue;
    if(t.ready&&r.fee)return {kind:'scroll',key:r.key};
    if(!best||(policy.cheap?r.price<best.r.price:r.price>best.r.price))best=t;
  }
  if(best&&!policy.seconds){
    // 悠闲组锁定本轮选好的配方，不因中途补入新材料改选。
    assert.equal(held.length,0);
    const actions=best.parts.map(p=>({kind:'buy',index:p.index}));
    if(best.r.fee)actions.push({kind:'scroll',key:best.r.key});
    return actions;
  }
  if(best?.all){
    assert.ok(best.held>0);
    return {kind:'stage',key:best.r.key};
  }
  const product=held.find(i=>db.items[s.board[i]].crafted&&!best?.parts.some(p=>p.slot===i));
  if(product!==undefined)return {kind:'sell',slot:product};
  // 限时买进的原料如暂时用不上，先留着。背包将满或资金紧张时才清仓。
  if(held.length>=4||(!best&&held.length&&s.gold<425)){
    const spare=held.filter(i=>!best?.parts.some(p=>p.slot===i));
    if(spare.length){
      const slot=spare.sort((a,b)=>G.resale(s.board[b])-G.resale(s.board[a]))[0];
      return {kind:'sell',slot};
    }
  }
  if(best)return {kind:'buy',index:best.parts.find(p=>p.index!==undefined).index};
  if(s.gold>=G.RULES.refresh)return {kind:'refresh'};
  assert.ok(held.length);
  return {kind:'sell',slot:held[0]};
}
function trial(G,policy,seed){
  const run={seed,difficulty:'guide',pace:policy.seconds?'rush':'calm',rule_version:G.RULES.version,auto:true};
  const s=G.start({...run,mode:run.pace});s.tape=[];
  const points={};
  let rawLoss=0;
  function record(result){
    assert.ok(result.ok,result.error);
    for(const e of result.events)if(e.kind==='sell'&&e.raw)rawLoss+=G.cost(e.id)-e.amount;
    for(const n of milestones)if(!points[n]&&s.made>=n){
      points[n]={liquid:s.gold+G.cashable(s),score:s.score,bonus:s.bonus,reroll:s.refreshSpent,rawLoss,falls:s.falls};
    }
  }
  for(let i=0;!s.over&&s.made<cap&&i<2000;i++){
    if(policy.seconds&&s.started)record(G.tick(s,policy.seconds));
    if(s.over||s.made>=cap)break;
    const a=decide(G,s,policy);
    for(const step of Array.isArray(a)?a:[a]){
      record(G.act(s,step));
      if(s.over)break;
    }
  }
  assert.ok(s.over||s.made>=cap,'超出操作上限');
  if(!s.over&&s.board.some(id=>id&&db.items[id].crafted))record(G.act(s,{kind:'sellAll'}));
  const stop=s.made>=cap?'cap':s.over;
  if(!s.over)record(G.act(s,{kind:'settle'}));
  assert.ok(G.valid(s));
  const result=G.replay(run,s.tape);
  assert.deepEqual(result,{score:s.score,equipment:s.collection});
  return {points,stop,made:s.made,score:s.score,seconds:s.elapsed};
}
function median(a){
  if(!a.length)return null;
  a.sort((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
function summary(G,policy){
  const runs=Array.from({length:N},(_,i)=>trial(G,policy,seedFor(i+1)));
  const ends=Object.fromEntries(['cap','stuck','money','full'].map(k=>[k,runs.filter(r=>r.stop===k).length]));
  assert.equal(Object.values(ends).reduce((a,b)=>a+b),N);
  const checkpoints=milestones.map(n=>{
    const group=runs.map(r=>r.points[n]).filter(Boolean);
    const p50=Object.fromEntries(['liquid','score','bonus','reroll','rawLoss','falls'].map(k=>[k,median(group.map(v=>v[k]))]));
    return {made:n,reached:group.length,median:p50};
  });
  const row={percent:G.RULES.bonusPercent,ends,unlockedAll:runs.filter(r=>r.score>=15000).length,medianMade:median(runs.map(r=>r.made)),medianSeconds:policy.seconds?median(runs.map(r=>r.seconds)):null,checkpoints};
  console.log(policy.id,row.percent,JSON.stringify(ends),'median',row.medianMade,'15k',row.unlockedAll,'reached / liquid',checkpoints.map(p=>p.reached+'/'+p.median.liquid).join(' '));
  return row;
}
const engines=rates.map(variant);
const report={
  engineSha256:crypto.createHash('sha256').update(source).digest('hex'),
  perCell:N,cap,rates,seed:'1 + ((i × 0x9e3779b1) mod 2^32) mod 2147483646, i = 1…1000',
  method:'相同开局种子。只变更内存中的合成奖励。每步从六格与已有物品中找买得起的配方，可直接买入可进阶成品。悠闲组立即卖出合成品，限时组卖出当前配方以外的成品。悠闲组买齐当次选定的配方，限时组每次操作都根据最新货架重选。没有合适的配方且无需清仓时，花 100 金刷新。限时组模拟固定操作间隔，自动进货按游戏计时器执行。持有至少四件原料或没有可凑齐的配方且不足 425 金时，将多余原料按回收价从高到低逐件出售。不开追踪。所有对局都用对应比例重放并核对分数与装备。',
  interpretation:'cap 指合成达到 80 件就停止观察。stuck 为卡死，money 为金币归零，full 为十二格全满。各个节点的中位数只统计到达该节点的对局。liquid 为现金加上全部在场物品的回收价，包括刚做出的成品。rawLoss 是半价回收原料的累计损失。模拟结果受策略和速度限制，不能视作真人统计。',
  scenarios:scenarios.map(policy=>({...policy,results:engines.map(G=>summary(G,policy))}))
};
const existing=JSON.parse(fs.readFileSync(path.join(__dirname,'../qa/playability-report.json'),'utf8'));
const baseline=report.scenarios[0].results.find(r=>r.percent===existing.bonusPercent);
assert.ok(baseline,'没有与现行奖励匹配的对照组');
for(const [reason,count] of Object.entries(existing.stops))assert.equal(baseline.ends[reason],count);
assert.equal(baseline.unlockedAll,existing.reached.find(t=>t.score===15000).runs);
fs.writeFileSync(path.join(__dirname,'../qa/bonus-balance.json'),JSON.stringify(report,null,2)+'\n');
