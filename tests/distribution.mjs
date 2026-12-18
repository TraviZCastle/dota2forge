// 逐个核对随机序列、档位概率和补缺结果。所有数据来自本地成品所用引擎。
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import '../src/items.js';
import '../src/engine.js';
const G=ForgeGame,items=ForgeDB.materials,N=100000;
assert.deepEqual(G.RULES.stock,{random:80,missing:15,tracked:5});
const bounds=[0,1000,3000,6000,10000,15000],prices=[0,500,1000,1500,2000,2500];
const groups=prices.map((p,i)=>items.filter(id=>G.cost(id)>=p&&G.cost(id)<(prices[i+1]??Infinity)));
assert.deepEqual(groups.map(a=>a.length),[24,13,11,4,3,5]);
const weights=[[100],[70,30],[55,25,20],[50,22,18,10],[45,22,17,10,6],[45,19,15,9,7,5]];
const matrix=bounds.map((min,i)=>({score:min,random:0,byBand:weights[i].map(()=>0),seen:new Set()}));
function next(x){x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0}
const tests=[];
for(const difficulty of ['guide','expert'])for(const mode of ['rush','calm']){
 const tracked=difficulty==='guide',count={random:0,missing:0,tracked:0},opening=new Map(),first=new Map();
 for(let i=1;i<=N;i++){
   const seed=1+(Math.imul(i,0x9e3779b1)>>>0)%2147483646;
   const s=G.start({difficulty,mode,seed});let x=seed;
   for(const id of s.shop){
     x=next(next(x));assert.equal(id,groups[0][Math.floor(x/2**32*groups[0].length)]);
     assert(G.cost(id)<500);opening.set(id,(opening.get(id)||0)+1);
   }
   const step=Math.floor((i-1)/2)%6,lo=bounds[step],hi=bounds[step+1]??25001;
   s.score=(i%4<2)?lo:hi-1;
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
   let branches=0,rings=0;
   for(let j=0;j<(single?1:6);j++){
     x=next(x);const u=x/2**32;x=next(x);
     const path=u>=.80&&u<.95&&branches<2?'missing':u>=.95&&tracked&&!rings?'tracked':'random';
     let target=path==='missing'?'branches':'ring_of_regen';
     if(path==='random'){
       const roll=x/2**32*100;let total=0,b=0;
       for(;b<weights[step].length-1&&total+weights[step][b]<=roll;b++)total+=weights[step][b];
       const pool=groups[b];
       target=pool[Math.floor((roll-total)*pool.length/weights[step][b])];
       matrix[step].random++;matrix[step].byBand[b]++;matrix[step].seen.add(s.shop[j]);
     }
     assert.equal(s.shop[j],target);
     assert(G.unlockScore(s.shop[j])<=s.score);
     if(j===0){count[path]++;first.set(target,(first.get(target)||0)+1)}
     if(target==='branches')branches++;
     if(target==='ring_of_regen')rings++;
   }
   assert.equal(s.rng,x);
 }
 const pct=n=>Number((n*100/N).toFixed(3));
 assert(Math.abs(pct(count.random)-(tracked?80:85))<.55);
 assert(Math.abs(pct(count.missing)-15)<.55);
 assert(Math.abs(pct(count.tracked)-(tracked?5:0))<.4);
 assert.equal(opening.size,24);
 for(const n of opening.values())assert(Math.abs(n-N*6/24)<N*6/24*.05);
 const row={difficulty,mode,draws:N,initialMaterialCount:opening.size,initialMaxPrice:Math.max(...[...opening.keys()].map(G.cost)),
   branchPercent:Object.fromEntries(Object.entries(count).map(([k,n])=>[k,pct(n)])),
   itemPercent:{branches:pct(first.get('branches')),ring_of_regen:pct(first.get('ring_of_regen'))}};
 console.log(difficulty,mode,row.branchPercent);tests.push(row);
}
const tiers=matrix.map(({score,random,byBand,seen},i)=>{
 const observed=byBand.map(n=>Number((100*n/random).toFixed(2)));
 observed.forEach((n,j)=>assert(Math.abs(n-weights[i][j])<.8));
 assert.equal(seen.size,groups.slice(0,i+1).flat().length);
 console.log(score,'分，随机价位占比',observed,'已出现',seen.size,'种');
 return {score,random,unlocked:seen.size,configured:weights[i],observed};
});
const report={source:'固定种子逐格检查，四组各 10 万轮，单格补货和整店刷新各半。每轮另检查开局六格。',setup:'持有魔棒，指引模式追踪恢复头巾。主分支按本次第一个补货位统计。价位分布另统计所有普通随机位与回退随机位。',tests,tiers,issues:[]};
writeFileSync(new URL('../qa/distribution-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
