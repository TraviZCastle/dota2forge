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
  {id:'high',description:'优先做能凑齐且买得起的最高价装备'},
  {id:'low',description:'优先做能凑齐且买得起的最低价装备',cheap:true}
];
// 只考虑当前六格，按选定配方一次买齐。合成后立即出售。
function decide(G,s,policy){
  if(G.backpackProducts(s).length)return {kind:'sellAll'};
  assert.equal(G.count(s),0);
  let best;
  for(const r of recipes){
    if(r.price>s.gold||!r.inputs.every(id=>s.shop.includes(id)))continue;
    const t=G.status(s,r);
    if(!t.inShop||t.need>s.gold)continue;
    if(!best||(policy.cheap?r.price<best.r.price:r.price>best.r.price))best=t;
  }
  if(!best)return {kind:'refresh'};
  const actions=best.parts.map(p=>({kind:'buy',index:p.index,zone:'forge'}));
  if(best.r.fee)actions.push({kind:'scroll',key:best.r.key});
  return actions;
}
function trial(G,policy,seed){
  const run={seed,difficulty:'guide',rule_version:G.RULES.version,auto:true};
  const s=G.start(run);s.tape=[];
  const points={};
  let rawLoss=0;
  function record(result){
    assert.ok(result.ok,result.error);
    for(const e of result.events)if(e.kind==='sell'&&!e.forged)rawLoss+=G.cost(e.id)-e.amount;
    for(const n of milestones)if(!points[n]&&s.made>=n){
      points[n]={liquid:s.gold+G.cashable(s),score:s.score,bonus:s.bonus,reroll:s.refreshSpent,rawLoss};
    }
  }
  for(let i=0;!s.over&&s.made<cap&&i<2000;i++){
    const a=decide(G,s,policy);
    for(const step of Array.isArray(a)?a:[a]){
      record(G.act(s,step));
      if(s.over)break;
    }
  }
  assert.ok(s.over||s.made>=cap,'超出操作上限');
  if(!s.over&&G.backpackProducts(s).length)record(G.act(s,{kind:'sellAll'}));
  const stop=s.made>=cap?'cap':s.over;
  if(!s.over)record(G.act(s,{kind:'settle'}));
  assert.ok(G.valid(s));
  const result=G.replay(run,s.tape);
  assert.deepEqual(result,{score:s.score,equipment:s.collection});
  return {points,stop,made:s.made,score:s.score};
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
    const p50=Object.fromEntries(['liquid','score','bonus','reroll','rawLoss'].map(k=>[k,median(group.map(v=>v[k]))]));
    return {made:n,reached:group.length,median:p50};
  });
  const row={percent:G.RULES.bonusPercent,ends,unlockedAll:runs.filter(r=>r.score>=G.tiers.at(-1).score).length,medianMade:median(runs.map(r=>r.made)),checkpoints};
  console.log(policy.id,row.percent,JSON.stringify(ends),'median',row.medianMade,G.tiers.at(-1).score,row.unlockedAll,'reached / liquid',checkpoints.map(p=>p.reached+'/'+p.median.liquid).join(' '));
  return row;
}
const engines=rates.map(variant);
const report={
  engineSha256:crypto.createHash('sha256').update(source).digest('hex'),
  perCell:N,cap,rates,seed:'1 + ((i × 0x9e3779b1) mod 2^32) mod 2147483646, i = 1…1000',
  method:'仅在内存中改变合成奖励。相同种子，中军模式，按策略选购可直接合成的配方，逐项买齐，合成后立即出售。没有合适配方时刷新六格。不开追踪。每局均回放并核对成绩。',
  interpretation:'cap 指合成达到 80 件就停止观察。stuck 为卡死，money 为金币归零，full 为十二格全满。各个节点的中位数只统计到达该节点的对局。liquid 为现金加上全部在场物品的回收价，包括刚做出的成品。rawLoss 是直接购买后出售的累计损失。模拟结果受策略和速度限制，不能视作真人统计。',
  scenarios:scenarios.map(policy=>({...policy,results:engines.map(G=>summary(G,policy))}))
};
const existing=JSON.parse(fs.readFileSync(path.join(__dirname,'../qa/playability-report.json'),'utf8'));
const baseline=report.scenarios[0].results.find(r=>r.percent===existing.bonusPercent);
assert.ok(baseline,'没有与现行奖励匹配的对照组');
for(const [reason,count] of Object.entries(existing.stops))assert.equal(baseline.ends[reason],count);
assert.equal(baseline.unlockedAll,existing.reached.find(t=>t.score===engines[0].tiers.at(-1).score).runs);
fs.writeFileSync(path.join(__dirname,'../qa/bonus-balance.json'),JSON.stringify(report,null,2)+'\n');
