// 按独立的上下限、抽样区间及权重检查每次进货，不依赖网页显示的概率。
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import '../src/items.js';
import '../src/engine.js';
const G=ForgeGame,D=ForgeDB;
assert.deepEqual(G.RULES.stock,{random:80,missing:15,tracked:5});
const ids=[...new Set(D.recipes.flatMap(r=>r.inputs))];
const stock=[...D.materials,...ids.filter(id=>D.items[id].crafted)].sort((a,b)=>G.cost(a)-G.cost(b));
assert.deepEqual(stock,G.stock);assert.deepEqual(new Set(ids),new Set(stock));
const band=id=>G.cost(id)<500?0:G.cost(id)<1000?1:G.cost(id)<2000?2:3;
const groups=[0,1,2,3].map(i=>stock.filter(id=>band(id)===i));
assert.deepEqual(groups.map(g=>g.length),[28,15,24,36]);
const pools=groups.map(g=>g.map(id=>({id,weight:Math.round(1e8/(300+G.cost(id)))})));
const totals=pools.map(items=>items.reduce((n,i)=>n+i.weight,0));
const percent=(n,total)=>+(100*n/total).toFixed(3);
function next(x){x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0}
function expected(k){
 return [90,10,0,0].map((p,i)=>p+([50,25,15,10][i]-p)*k/10);
}
function pick(k,x,y){
 const odds=expected(k),ticket=x/2**32*100;
 const group=ticket<odds[0]?0:ticket<odds[0]+odds[1]?1:ticket<100-odds[3]?2:3;
 let n=y/2**32*totals[group];
 for(const p of pools[group])if((n-=p.weight)<0)return p.id;
 assert.fail('权重不完整');
}
const tiers=[],tests=[];
assert.equal(G.tiers.length,11);
for(let k=0;k<=10;k++){
 const score=k*10000,target=expected(k),r=G.tierFor(score);
 assert.deepEqual(r.odds,target);assert.equal(r.score,score);
 assert.equal(G.tierFor(score+9999),r);
 assert.equal(G.nextTier(score)?.score,k===10?undefined:score+10000);
 if(k)assert.equal(G.tierFor(score-1).score,score-10000);
 const seen=new Set(),counts=[0,0,0,0],rolls=50000,s=G.start({seed:0x31fc5411+k});
 let sum=0,intermediate=0,noneHigh=0;
 for(let j=0;j<rolls;j++){
   s.score=score+(j%10000);s.gold=j%2?5100:620;
   let x=s.rng;assert(G.act(s,{kind:'refresh'}).ok);
   if(s.shop.every(id=>G.cost(id)<1000))noneHigh++;
   for(const id of s.shop){
     const a=next(x);x=next(a);
     assert.equal(id,pick(k,a,x));
     assert(G.unlockScore(id)<=s.score);
     seen.add(id);sum+=G.cost(id);counts[band(id)]++;if(D.items[id].crafted)intermediate++;
   }
   assert.equal(s.rng,x);
 }
 const slots=rolls*6,observed=counts.map(v=>percent(v,slots));
 assert.equal(seen.size,k===0?43:103);assert.equal(seen.size,r.offers.length);assert(noneHigh>0);
 for(let j=0;j<4;j++)if(!target[j])assert.equal(counts[j],0);else assert(Math.abs(observed[j]-target[j])<.44,JSON.stringify({score,target,observed}));
 tiers.push({score,target,observed,unlocked:seen.size,mean:Math.round(sum/slots),intermediate:percent(intermediate,slots),rolls,noneHigh});
 console.log(score+' 分',observed.join(' / ')+'%');
}
assert.deepEqual(G.tierFor(1e9).odds,[50,25,15,10]);
for(const difficulty of ['guide','expert']){
 const tracked=difficulty==='guide',draws=110000,drawn=[0,0,0],hits=[0,0],initial=[0,0,0,0];
 for(let i=0;i<draws;i++){
   const k=i%11,seed=1+(Math.imul(i+1,0x9e3779b1)>>>0)%2147483646;
   const s=G.start({difficulty,seed});let x=seed;
   for(const id of s.shop){
     const a=next(x);x=next(a);assert.equal(id,pick(0,a,x));initial[band(id)]++;
   }
   s.score=k*10000;s.shop.fill('robe');s.shop[0]='magic_stick';
   if(tracked)s.pinned='headdress:0';
   // 持有魔棒时缺两根铁树枝干，追踪恢复头巾时缺回复戒指。两者均在低价区。
   if(i%2===0)assert(G.act(s,{kind:'buy',index:0,zone:i%4?'stash':'forge'}).ok);
   else{s.board[i%4===1?0:6]='magic_stick';assert(G.act(s,{kind:'refresh'}).ok)}
   let branches=0,rings=0;
   for(let j=0;j<(i%2===0?1:6);j++){
     const a=next(x);x=next(a);
     const fallback=pick(k,a,x),u=Math.floor(a/2**32*20000)%100;
     const route=u<80?0:u<95?1:2;drawn[route]++;
     let want=fallback;
     if(band(fallback)===0&&route===1&&branches<2){want='branches';hits[0]++}
     if(band(fallback)===0&&route===2&&tracked&&!rings){want='ring_of_regen';hits[1]++}
     assert.equal(s.shop[j],want);
     if(want==='branches')branches++;if(want==='ring_of_regen')rings++;
   }
   assert.equal(s.rng,x);
 }
 const shares=drawn.map(n=>percent(n,drawn.reduce((a,b)=>a+b)));
 shares.forEach((p,i)=>assert(Math.abs(p-[80,15,5][i])<.4));
 assert(hits[0]>0);assert.equal(hits[1]>0,tracked);assert.deepEqual(initial.slice(2),[0,0]);
 assert(Math.abs(percent(initial[0],draws*6)-90)<.3);
 tests.push({difficulty,draws,shares,hits,initial});console.log(difficulty,shares,hits);
}
const report={source:'11 档分别整店刷新 5 万次，交替使用 5,100 金和 620 金。两种难度再各测 11 万次单格补货与整店刷新，逐格核对定向分支不会跨价位。',tiers,tests,issues:[]};
mkdirSync(new URL('../qa/',import.meta.url),{recursive:true});
writeFileSync(new URL('../qa/distribution-report.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
