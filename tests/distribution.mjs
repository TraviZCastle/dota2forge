// 固定种子，独立按价格逐项扣权重，核对正式游戏的抽取、保底和专用补货路径。
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import '../src/items.js';
import '../src/engine.js';
const G=ForgeGame,D=ForgeDB,N=100000;
assert.deepEqual(G.RULES.stock,{random:80,missing:15,tracked:5});
const bounds=[0,1000,3000,6000,10000,15000],prices=[0,500,1000,1500,2000,2500];
const biases=[300,500,850,1200,1650,2300],targets=[0,0,0,1,1,2];
const inputs=[...new Set(D.recipes.flatMap(r=>r.inputs))];
const goods=[...D.materials,...inputs.filter(id=>D.items[id].crafted)].sort((a,b)=>G.cost(a)-G.cost(b));
assert.deepEqual(new Set(goods),new Set(inputs));
assert.deepEqual(G.stock,goods);
const band=id=>prices.findLastIndex(min=>min<=G.cost(id));
const groups=prices.map((_,i)=>goods.filter(id=>band(id)===i));
assert.deepEqual(groups.map(group=>group.length),[28,15,14,10,12,24]);
function next(x){x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0}
const seedFor=i=>1+(Math.imul(i,0x9e3779b1)>>>0)%2147483646;
const percent=(n,d=N)=>Number((n*100/d).toFixed(3));
function pool(t,highOnly=false,gold=Infinity){
  const list=goods.filter(id=>band(id)<=t&&(!highOnly||(G.cost(id)>=1000&&G.cost(id)<gold)));
  const weights=list.map(id=>Math.round(1e8/(biases[t]+G.cost(id))));
  const total=weights.reduce((sum,w)=>sum+w,0);
  return {list,weights,total,pick(x){
    let n=x/2**32*total;
    for(let j=0;j<list.length;j++)if((n-=weights[j])<0)return list[j];
    assert.fail('权重区间不完整');
  }};
}
const all=bounds.map((_,i)=>pool(i)),high=bounds.map((_,i)=>pool(i,true,2900));
const tests=[];
for(const difficulty of ['guide','expert'])for(const mode of ['rush','calm']){
 const tracked=difficulty==='guide',count={random:0,missing:0,tracked:0},opening=new Map(),first=new Map();
 for(let i=1;i<=N;i++){
   const seed=seedFor(i);
   const s=G.start({difficulty,mode,seed});let x=seed;
   for(const id of s.shop){
     x=next(next(x));assert.equal(id,all[0].pick(x));
     assert(G.cost(id)<500);opening.set(id,(opening.get(id)||0)+1);
   }
   const step=Math.floor((i-1)/2)%6,lo=bounds[step],hi=bounds[step+1]??25001;
   s.score=Math.floor((i-1)/12)%2?lo:hi-1;
   // 只有魔棒缺两根树枝，追踪的恢复头巾只缺回复戒指，两个分支可明确区分。
   if(tracked)s.pinned='headdress:0';
   const single=i%2===0;
   if(single){
     s.shop=['magic_stick','robe','mantle','fluffy_hat','wind_lace','robe'];
     assert(G.act(s,{kind:'buy',index:0,zone:i%4?'stash':'forge'}).ok);
   }else{
     s.board[i%4===1?0:6]='magic_stick';
     assert(G.act(s,{kind:'refresh'}).ok);
   }
   let branches=0,rings=0,affordable=0;
   for(let j=0;j<(single?1:6);j++){
     x=next(x);const u=x/2**32;x=next(x);
     const path=u>=.80&&u<.95&&branches<2?'missing':u>=.95&&tracked&&!rings?'tracked':'random';
     const fill=!single&&targets[step]-affordable>=6-j;
     const target=path==='missing'?'branches':path==='tracked'?'ring_of_regen':(fill?high:all)[step].pick(x);
     assert.equal(s.shop[j],target);
     assert(G.unlockScore(target)<=s.score);
     if(j===0){count[path]++;first.set(target,(first.get(target)||0)+1)}
     if(target==='branches')branches++;
     if(target==='ring_of_regen')rings++;
     if(G.cost(target)>=1000&&G.cost(target)<s.gold)affordable++;
   }
   assert.equal(s.rng,x);
 }
 assert(Math.abs(percent(count.random)-(tracked?80:85))<.55);
 assert(Math.abs(percent(count.missing)-15)<.55);
 assert(Math.abs(percent(count.tracked)-(tracked?5:0))<.4);
 assert.equal(opening.size,28);
 all[0].list.forEach((id,i)=>{
   const expected=N*6*all[0].weights[i]/all[0].total;
   assert(Math.abs(opening.get(id)-expected)<expected*.05);
 });
 const row={difficulty,mode,draws:N,initialCount:opening.size,initialMaxPrice:Math.max(...[...opening.keys()].map(G.cost)),
   branchPercent:Object.fromEntries(Object.entries(count).map(([k,n])=>[k,percent(n)])),
   itemPercent:{branches:percent(first.get('branches')),ring_of_regen:percent(first.get('ring_of_regen'))}};
 console.log(difficulty,mode,row.branchPercent);tests.push(row);
}
// 独立统计：空盘、无追踪、每次刷新后恢复固定余额，避免把定向补货当作普通随机结果。
function sampleTier(step,gold,rolls){
 const s=G.start({seed:seedFor(42),mode:'calm'});s.score=bounds[step];
 const seen=new Set(),byBand=Array(step+1).fill(0),slots=rolls*6;
 const canFill=gold>1000?targets[step]:0,limited=pool(step,true,gold);
 let low=0,products=0,sum=0,noHigh=0,minimum=6,beyond=0;
 for(let i=0;i<rolls;i++){
   s.gold=gold+100;
   let x=s.rng;
   assert(G.act(s,{kind:'refresh'}).ok);assert.equal(s.gold,gold);
   let affordable=0;
   for(const [j,id] of s.shop.entries()){
     x=next(next(x));
     const fill=canFill-affordable>=6-j;
     assert.equal(id,(fill?limited:all[step]).pick(x));
     const p=G.cost(id);
     if(p>=1000&&p<gold)affordable++;
     if(p>=gold)beyond++;
     if(p<250)low++;
     if(D.items[id].crafted)products++;
     sum+=p;byBand[band(id)]++;seen.add(id);
   }
   assert(affordable>=canFill);assert.equal(s.rng,x);
   minimum=Math.min(minimum,affordable);
   if(!s.shop.some(id=>G.cost(id)>=1000))noHigh++;
 }
 assert.equal(seen.size,all[step].list.length);
 const stat={score:s.score,gold,rolls,unlocked:seen.size,observed:byBand.map(n=>percent(n,slots)),mean:Math.round(sum/slots),
   under250:percent(low,slots),under500:percent(byBand[0],slots),overOrEqual1000:percent(byBand.slice(2).reduce((a,b)=>a+b,0),slots),
   intermediate:percent(products,slots),atOrAboveBudget:percent(beyond,slots),minimumAffordableHigh:minimum,withoutHigh:noHigh};
 console.log(s.score+' 分，'+gold+' 金，<250 / <500 / ≥1000 / 成品 (%)',stat.under250,stat.under500,stat.overOrEqual1000,stat.intermediate,'均价',stat.mean);
 return stat;
}
const tiers=bounds.map((_,i)=>sampleTier(i,5000,50000));
assert(tiers[0].under250>50&&tiers[0].under500===100);
assert(tiers[5].under500>25&&tiers[5].under500<40&&tiers[5].overOrEqual1000>45);
for(let i=1;i<tiers.length;i++){
 assert(tiers[i].mean>tiers[i-1].mean);
 assert(tiers[i].under500<tiers[i-1].under500);
}
const budgets=[150,999,1000,1001,1250,2500].map(gold=>sampleTier(5,gold,10000));
assert(budgets.slice(0,3).every(t=>t.withoutHigh>0));
assert(budgets.slice(3).every(t=>t.minimumAffordableHigh>=2));
const report={source:'四种组合各 10 万次，单格补货和整店刷新各半，每轮核对开局和补货的每一格。',
 setup:'持有魔棒，指引模式追踪恢复头巾。按第一个补货位统计分流。各价位占比另按空盘、无追踪、刷新后余 5000 金，每阶段 5 万次整店刷新计算。',tests,tiers,budgets,issues:[]};
writeFileSync(new URL('../qa/distribution-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
