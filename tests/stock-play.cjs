// 公共测试策略只根据可见六格选择能凑齐的配方。按原价卖出后继续，无材料可买时才花钱刷新。
require('../src/items.js');require('../src/engine.js');
const db=globalThis.ForgeDB,G=globalThis.ForgeGame;
function choice(s){
 let best=null;
 for(const recipe of db.recipes){
   if(recipe.price>s.gold || !recipe.inputs.every(id=>s.shop.includes(id)))continue;
   const t=G.status(s,recipe);
   if(t.inShop&&t.need<=s.gold&&(!best||recipe.price>best.r.price))best=t;
 }
 return best;
}
function play(run,limit,{firstRefresh=false,stopBeforeSale=false}={}){
 const s=G.start({seed:run.seed,difficulty:run.difficulty,mode:run.pace,auto:run.auto});
 const commands=[];s.tape=[];
 function act(a){
   const res=G.act(s,a);
   if(!res.ok)throw Error(JSON.stringify({a,error:res.error,shop:s.shop,score:s.score,gold:s.gold}));
   commands.push(a);
 }
 if(firstRefresh)act({kind:'refresh'});
 for(let i=0;i<5000 && !s.over && s.made<limit;i++){
   const t=choice(s);
   if(t){
     for(const p of t.parts)act({kind:'buy',index:p.index});
     if(t.r.fee)act({kind:'scroll',key:t.r.key});
     if(s.made>=limit&&stopBeforeSale)break;
     if(!s.over)act({kind:'sellAll'});
   }else if(s.gold>=G.RULES.refresh)act({kind:'refresh'});
   else break;
 }
 return {s,commands};
}
module.exports={play,choice};
if(require.main===module){
 const assert=require('node:assert/strict'),scores=[],made=[],stops={};
 let replayed=0;
 for(let i=1;i<=1000;i++){
   const match={seed:(Math.imul(i,0x9e3779b1)>>>0)%2147483646+1,pace:'calm',difficulty:'guide',auto:true,rule_version:G.RULES.version};
   const {s}=play(match,80);
   if(!G.valid(s))throw Error('状态异常');
   scores.push(s.score);made.push(s.made);const flag=s.over||'cap';
   stops[flag]=(stops[flag]||0)+1;
   if(!s.over){assert.equal(s.made,80);assert.ok(G.act(s,{kind:'settle'}).ok)}
   assert.deepEqual(G.replay(match,s.tape),{score:s.score,equipment:s.collection});replayed++;
 }
 scores.sort((a,b)=>a-b);made.sort((a,b)=>a-b);
 const report={
   sample:scores.length,replayed,bonusPercent:G.RULES.bonusPercent,
   mode:'指引 · 悠闲',
   strategy:'使用可见的六格选取当次能完成且买得起的最高价配方，合成后立即卖出。没有成套配方时刷新。每局最多合成 80 件。',
   indices:[0,10,100,500,900,999],scores:[0,10,100,500,900,999].map(i=>scores[i]),made:[0,10,100,500,900,999].map(i=>made[i]),
   stops,reached:G.tiers.map(t=>({score:t.score,runs:scores.filter(x=>x>=t.score).length})),issues:[]
 };
 require('node:fs').writeFileSync(require('node:path').join(__dirname,'../qa/playability-report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(report);
}
