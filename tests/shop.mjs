// 货架、版本和结算回归。只有旧存档准备步骤使用旧版购买方式。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import '../src/items.js';
import '../src/engine.js';
const G=ForgeGame,D=ForgeDB;
const archives={};
for(const [i,sha] of [[1,'365f99eb132cd0f862396c620e28280536df417d1a878fee470dd2cd6e98dbfd'],[2,'d1e18c13463e2be4be9700fa7fc820459a08cf58d1ee1dc99167e906fd9fc501'],[3,'14913a5b2d33174aadb552d24dfb2754e6a0138f5f713dfeac210df1407c7ac2'],[4,'d2a9efefb64b14bb4593bb336d5f421afc35522f1b8bdf2c423a4f0e83f0128b'],[5,'0061eb44cf26a65592c070a743a41fdb029198a9be9f50965c5f1299176ed011'],[6,'da5a37ffd6e8ef81a9cb57a58b8f6fcae937463c88eea378851f0171d805111a']]){
 const file=readFileSync(new URL('../cloud/engine-v'+i+'.js',import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(file).digest('hex'),sha);
 archives[i]=vm.runInNewContext(file+'\nglobalThis.ForgeGame',{ForgeDB:D});
}
const act=(s,a,g=G)=>{const out=g.act(s,a);assert(out.ok,JSON.stringify([a,out.error]));return out};
const modes=['guide','expert'].map(difficulty=>({mode:'calm',difficulty}));
const priorModes=['rush','calm'].flatMap(mode=>['guide','expert'].map(difficulty=>({mode,difficulty})));
const outcome=(s,run=s)=>JSON.parse(JSON.stringify(G.replay({...run,pace:run.mode},s.tape,archives)));
const opened=(o={})=>Object.assign(G.start({seed:79,...o}),{tape:[]});
test('两种难度仅能购买当前六个货架位，拒绝按 ID 下单、错位、锁定材料和旧操作码',()=>{
 for(const options of modes){
   const run={...options,seed:79,rule_version:7,auto:true},s=opened(run);
   for(const a of [{kind:'order',id:'circlet'},{kind:'order',id:'relic'},{kind:'buy',index:6},{kind:'buy',index:-1,id:'boots'},{kind:'buy',index:0,id:'relic'}]){
     const frozen=structuredClone(s);assert(!G.act(s,a).ok);assert.deepEqual(s,frozen);
   }
   const x=structuredClone(s);x.shop[2]='ogre_axe';assert(!G.act(x,{kind:'buy',index:2}).ok);assert(!G.valid(x));
   const before=s.shop.slice();act(s,{kind:'buy',index:0});assert.equal(s.board[0],before[0]);
   assert.deepEqual(s.shop.slice(1),before.slice(1));act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
   assert.equal(G.decode([1,'circlet']),null);
   for(const row of [[1,'branches'],[1,'relic'],[0,6],[6,'stash'],[14],[15],[16],[17],[18],[19],[12,0]])assert.equal(G.replay(run,[row,...s.tape],archives),null);
 }
});
test('两种难度的价位和初始货架相同，解锁只看积分，低价档始终保留',()=>{
 for(let seed=1;seed<=250;seed++){
   const states=modes.map(opt=>G.start({...opt,seed}));
   for(const s of states){assert.deepEqual(s.shop,states[0].shop);assert(s.shop.every(id=>G.cost(id)<1000))}
   states[1].gold=105;states[0].made=10;
   for(const s of states)act(s,{kind:'refresh'});
   for(const s of states)assert.deepEqual(s.shop,states[0].shop);
 }
 for(const {pool,cumulative} of G.priceBands){
   for(let j=1;j<pool.length;j++){
     const same=G.cost(pool[j])===G.cost(pool[j-1]),left=cumulative[j]-cumulative[j-1],right=cumulative[j+1]-cumulative[j];
     assert(same?left===right:left>right);
   }
   for(const id of pool)assert.equal(G.unlockScore(id),G.cost(id)<1000?0:10000);
 }
 assert.equal(G.tiers.length,11);
 for(const [i,t] of G.tiers.entries()){
   assert.equal(t.score,i*10000);
   assert.deepEqual(t.odds,[90-4*i,10+1.5*i,1.5*i,i]);
   assert.equal(t.offers.length,i?103:43);assert.equal(t.cutoffs.at(-1),100);
   if(i)assert.equal(G.nextTier(t.score-1),t);
   assert.equal(G.tierFor(t.score),t);assert.equal(G.tierFor(t.score+9999),t);
 }
 assert.equal(G.nextTier(100000),undefined);assert.equal(G.tierFor(500000),G.tiers.at(-1));
});
test('追踪和补缺不能绕过价格门槛，已持有或已经在售的同一份材料只抵扣一次',()=>{
 for(let seed=1;seed<=2500;seed++){
   const s=G.start({seed});s.board[0]='gloves';s.board[6]='belt_of_strength';s.pinned='moon_shard:0';
   const u=structuredClone(s);u.pinned=null;
   act(s,{kind:'refresh'});act(u,{kind:'refresh'});
   assert.deepEqual(s.shop,u.shop);assert(s.shop.every(id=>G.cost(id)<1000));
 }
 const s=G.start({seed:1});s.board[0]='magic_stick';s.shop=['branches','gloves','sobi_mask','robe','circlet'];
 assert.deepEqual(G.wanted(s,D.lookup['magic_wand:0']),['branches']);
 s.board[6]='branches';assert.deepEqual(G.wanted(s,D.lookup['magic_wand:0']),[]);
 const need=G.wanted(s,D.lookup['bfury:0']);assert(need.length>=2);assert(need.every(id=>D.materials.includes(id)));
});
test('99 金不足不扣款不推进随机数，100 金可刷新，扣至零后按金币耗尽结算',()=>{
 for(const opt of modes){
   const s=opened(opt);s.gold=99;s.spent=2901;s.board[5]='branches';
   const frozen=structuredClone(s);
   assert.match(G.act(s,{kind:'refresh'}).error,/100/);
   assert.deepEqual(s,frozen);
   s.gold=100;s.spent=2900;
   const r=act(s,{kind:'refresh'});
   assert.equal(r.events[0].amount,100);assert.equal(s.gold,0);
   assert.equal(s.rolls,1);assert.equal(s.refreshSpent,100);
   assert.equal(s.over,'money');assert(G.valid(s));
 }
});
test('实体材料、同名数量、卷轴费用、出售闲置装备、仓库调入都计入可行性',()=>{
 const s=G.start({seed:6});s.shop=['circlet','fluffy_hat','slippers','blight_stone','blood_grenade'];s.board[0]='gauntlets';
 s.gold=364;assert(!G.canCraft(s));s.gold=365;assert(G.canCraft(s));
 s.gold=340;s.board[8]='blood_grenade';assert(G.canCraft(s));
 s.board.fill(null);s.board[0]='magic_stick';s.board[5]='branches';s.shop.fill('fluffy_hat');s.gold=260;
 assert(!G.canCraft(s));s.shop[2]='branches';assert(G.canCraft(s));
 s.board.fill(null);s.board[0]='orb_of_frost';s.board[5]='slippers';s.board[6]='blight_stone';s.board[7]='slippers';s.gold=1;
 assert(G.canCraft(s));assert.equal(G.endReason(s),null);
 s.board.fill(null);s.shop.fill('blades_of_attack');s.gold=75;s.board[0]='blood_grenade';
 assert.equal(G.endReason(s),null);s.gold=74;assert.equal(G.endReason(s),'stuck');
 s.board[0]='bracer';assert.equal(G.endReason(s),null);
 s.gold=0;assert.equal(G.endReason(s),'money');s.gold=10;s.board.fill('bracer');assert.equal(G.endReason(s),'full');
});
test('残余金币、半价库存都不足，虽还能买便宜散件但无法合成时立即结算，两种难度可重放',()=>{
 for(const opt of modes){
   const r={...opt,rule_version:7,auto:true,seed:65},s=opened(r);
   act(s,{kind:'buy',index:0,zone:'stash'});assert.equal(s.board[0],'blood_grenade');
   for(let i=0;i<28;i++)act(s,{kind:'refresh'});
   assert.equal(s.gold,150);assert(!s.over);
   const last=act(s,{kind:'refresh'});assert.equal(s.gold,50);assert.equal(s.over,'stuck');
   assert.equal(last.events.filter(e=>e.kind==='over').length,1);
   assert.deepEqual(outcome(s,r),{score:0,equipment:{}});assert(G.valid(s));
   assert(!G.act(s,{kind:'sell',slot:0}).ok);
 }
});
test('15% 奖励逐笔四舍五入，半价回收和全价回收保持不变，所有难度得分可复盘',()=>{
 for(const opt of modes){
   const r={...opt,auto:true,seed:249548},s=opened(r);
   act(s,{kind:'buy',index:2});assert.equal(G.cashable(s),28);act(s,{kind:'sell',slot:0});
   act(s,{kind:'buy',index:0});act(s,{kind:'buy',index:1});act(s,{kind:'scroll',key:'bracer:0'});
   assert.equal(s.bonus,76);act(s,{kind:'sellAll'});assert.equal(s.gold,3049);
   act(s,{kind:'buy',index:4});act(s,{kind:'scroll',key:'hand_of_midas:0'});act(s,{kind:'sellAll'});
   assert.equal(s.bonus,406);assert.equal(s.gold,3379);assert(G.valid(s));
   assert.equal(s.score,2705);act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,r),{score:s.score,equipment:{bracer:1,hand_of_midas:1}});
 }
});
test('第一、二版对局可直接升至第七版，旧局存量奖励和刷新费保留，升级后新购买和奖励按新规则执行',()=>{
 for(const opts of priorModes)for(const path of [[1],[2],[1,2]]){
   const r={...opts,seed:15,rule_version:path[0],auto:true};
   const start=archives[path[0]],s=structuredClone(start.start(r));s.tape=[];
   for(const id of ['circlet','gauntlets'])act(s,{kind:'order',id},start);
   act(s,{kind:'scroll'},start);act(s,{kind:'sellAll'},start);act(s,{kind:'refresh'},start);
   if(path.length>1){
     assert(archives[2].upgrade(s));act(s,{kind:'refresh'},archives[2]);
   }
   const orig=structuredClone(s);act(orig,{kind:'settle'},archives[path.at(-1)]);
   assert.deepEqual(outcome(orig,r),{score:505,equipment:{bracer:1}});
   assert(G.valid(s));assert(G.upgrade(s));assert(!G.upgrade(s));assert.equal(s.version,7);
   assert.equal(s.refreshSpent,path.length>1?150:path[0]===1?50:100);assert.equal(s.bonus,51);
   assert(s.shop.every(id=>G.cost(id)<1000));assert(G.valid(s));
   for(let i=0;i<18&&!s.shop.includes('ring_of_regen');i++)act(s,{kind:'refresh'});
   act(s,{kind:'buy',index:s.shop.indexOf('ring_of_regen')});act(s,{kind:'scroll',key:'headdress:0'});act(s,{kind:'settle'});
   assert.equal(s.bonus,115);assert(G.valid(s));assert.deepEqual(outcome(s,r),{score:930,equipment:{bracer:1,headdress:1}});
   for(const rows of [[...s.tape,[16]],[[16],...s.tape],[...s.tape.slice(0,-1),[16],[13]],[[14],[14],...s.tape],[...s.tape.slice(0,-1),[1,'boots'],[13]]])
     assert.equal(G.replay(r,rows,archives),null);
   assert.equal(G.replay({...r,rule_version:7},s.tape,archives),null);
 }
});

test('同一件护腕跨版本按 10%、12%、15% 逐件记账，升级不重抽、不重算、不更改历史或进度',()=>{
  assert.equal(G.RULES.bonusPercent,15);
  for(const opts of priorModes)for(const path of [[3],[1,3],[2,3],[1,2,3]]){
    const prior=path[0]===3?0:1,run={...opts,seed:prior?11:268,rule_version:path[0],auto:true};
    let engine=archives[path[0]];
    const s=structuredClone(engine.start(run));s.tape=[];
    function bracer(){
      for(const id of ['circlet','gauntlets']){
        if(s.version<3)act(s,{kind:'order',id},engine);
        else{
          while(!s.shop.includes(id)&&s.rolls<20)act(s,{kind:'refresh'},engine);
          act(s,{kind:'buy',index:s.shop.indexOf(id),zone:'forge'},engine);
        }
      }
      act(s,{kind:'scroll'},engine);act(s,{kind:'sellAll'},engine);
    }
    if(prior)bracer();
    for(const version of path.slice(1)){
      engine=archives[version];assert.ok(engine.upgrade(s));
    }
    bracer();
    assert.equal(s.bonus,prior*51+61);
    const old=structuredClone(s);
    act(old,{kind:'settle'},engine);
    assert.deepEqual(outcome(old,run),{score:505*(prior+1),equipment:{bracer:prior+1}});
    const before=JSON.stringify(s);
    engine=G;assert(G.valid(s));assert(G.upgrade(s));assert.equal(s.version,7);
    const restored=JSON.parse(before);
    assert.equal(s.shop.length,6);assert.deepEqual(Array.from(s.shop).slice(0,5),restored.shop);
    assert.equal(s.board.length,12);
    const {target,remaining,elapsed,falls,...priorState}=restored;
    assert.deepEqual(JSON.parse(JSON.stringify(s)),{...priorState,mode:'calm',version:7,shop:[...s.shop],rng:s.rng,
      board:[...restored.board.slice(0,5),null,...restored.board.slice(5),null],
      preV4Collection:restored.collection,forged:Array(12).fill(false),tape:[...restored.tape,[19]]});
    assert(!G.upgrade(s));
    bracer();assert.equal(s.bonus,prior*51+61+76);assert.equal(s.gold,3000+s.bonus-s.refreshSpent);
    assert(G.valid(s));assert(G.valid(JSON.parse(JSON.stringify(s))));
    const bad=structuredClone(s);bad.preV4Collection.bracer=prior;assert(!G.valid(bad));
    act(s,{kind:'settle'});
    assert.deepEqual(outcome(s,run),{score:505*(prior+2),equipment:{bracer:prior+2}});
    for(const row of [[14],[15],[16],[17],[18],[19],[16,'x']])assert.equal(G.replay(run,[...s.tape.slice(0,-1),row,[13]],archives),null);
  }
});

test('六格货架与背包、仓库各自独立，第六格可买，十二格才会结束',()=>{
 for(const opts of modes){
   const s=opened(opts);
   assert.deepEqual(G.STASH,[0,1,2,3,4,5]);
   assert.deepEqual(G.FIELD,[6,7,8,9,10,11]);
   assert.equal(s.shop.length,6);
   assert.equal(s.board.length,12);
   assert.deepEqual(G.decode([0,5,null,11]),{kind:'buy',index:5,dest:11});
   assert.equal(G.decode([0,6]),null);assert.equal(G.decode([0,0,null,12]),null);
   assert.equal(G.decode([6,'stash']),null);
   for(let i=0;i<12;i++){
     const index=i===0?5:s.shop.map(G.cost).indexOf(Math.min(...s.shop.map(G.cost)));
     const id=s.shop[index];
     act(s,{kind:'buy',index});
     assert.equal(s.board[i],id);
     assert.equal(s.over,i===11?'full':null);
     assert(G.valid(s));assert.equal(s.shop.length,6);
   }
   assert.deepEqual(outcome(s,{...opts,seed:79,auto:true}),{score:0,equipment:{}});
 }
});
test('猎鹰战刃和王者之戒同时可选，跟踪不能隐藏任一配方，取消和错误操作不扣款',()=>{
 for(const opts of modes)for(const pin of [null,'ring_of_basilius:0','falcon_blade:0']){
   if(pin&&opts.difficulty==='expert')continue;
   for(const stash of [false,true])for(const key of ['falcon_blade:0','ring_of_basilius:0']){
     const run={...opts,seed:66480,rule_version:7,auto:true},s=opened(run);
     if(pin)act(s,{kind:'pin',key:pin});
     for(const index of [3,0,5])act(s,{kind:'buy',index,zone:stash&&index===3?'stash':'forge'});
     const ready=G.scrollOptions(s);
     assert.deepEqual(ready.map(o=>o.r.key).sort(),['falcon_blade:0','ring_of_basilius:0']);
     if(pin){assert.equal(ready[0].r.key,pin);assert(ready[1].shared)}
     assert.equal(s.gold,2125);
     const before=structuredClone(s);
     for(const a of [{kind:'scroll'},{kind:'scroll',key:'bracer:0'}]){
       assert(!G.act(s,a).ok);assert.deepEqual(s,before);
     }
     const short=structuredClone(s);short.gold=249;
     const snapshot=structuredClone(short);
     assert(!G.act(short,{kind:'scroll',key}).ok);assert.deepEqual(short,snapshot);
     const result=act(s,{kind:'scroll',key});
     const falcon=key==='falcon_blade:0', output=falcon?'falcon_blade':'ring_of_basilius';
     assert.equal(result.events.filter(e=>e.kind==='craft').length,1);
     assert.equal(s.fees,250);assert.equal(s.made,1);
     assert.equal(s.bonus,falcon?169:64);assert.equal(s.gold,1875+s.bonus);
     assert.equal(s.score,falcon?1125:425);assert.equal(G.count(s),falcon?1:3);
     assert(G.FIELD.some(i=>s.board[i]===output));assert(G.valid(s));
     act(s,{kind:'settle'});
     assert.deepEqual(outcome(s,run),{score:s.score,equipment:{[output]:1}});
   }
 }
});
test('满背包也能调入指定卷轴的材料，背包外的闲置物不会丢失，预留材料优先保留',()=>{
 const s=opened();s.board=['sobi_mask',null,null,null,null,'fluffy_hat','blades_of_attack',...Array(5).fill('branches')];
 const t=G.scrollOptions(s).find(t=>t.r.id==='falcon_blade');
 assert.equal(t.held,2);const res=act(s,{kind:'scroll',key:t.r.key});
 assert.equal(res.events.filter(e=>e.kind==='move').length,2);
 assert.equal(s.board.filter(id=>id==='branches').length,5);
 assert.equal(s.collection.falcon_blade,1);
 const q=opened();q.board[0]='sobi_mask';q.board[6]='sobi_mask';q.board[7]='fluffy_hat';q.board[9]='blades_of_attack';
 act(q,{kind:'pin',key:'ring_of_basilius:0'});
 assert.equal(G.scrollOptions(q).find(o=>o.r.id==='falcon_blade').shared,false);
 act(q,{kind:'scroll',key:'falcon_blade:0'});
 assert.equal(q.board[6],'sobi_mask');assert.equal(q.pinned,'ring_of_basilius:0');
});
test('五格旧局首五件保留，各排末尾补空位，版本 4 结算与升版后第六件购买都可以核分',()=>{
 const old=archives[4];
 for(const opts of priorModes)for(const seed of [6,71,79,142,694]){
   const r={...opts,seed,rule_version:4,auto:true};
   const s=structuredClone(old.start(r));s.tape=[];
   act(s,{kind:'target',zone:'stash'},old);
   act(s,{kind:'buy',index:0,dest:4},old);
   act(s,{kind:'buy',index:2,dest:9},old);
   if(opts.difficulty==='guide')act(s,{kind:'pin',key:'falcon_blade:0'},old);
   const prior=structuredClone(s);
   act(prior,{kind:'settle'},old);
   assert.deepEqual(outcome(prior,r),{score:prior.score,equipment:prior.collection});
   assert(G.valid(s));assert(G.upgrade(s));assert(G.valid(s));
   assert.deepEqual(s.board,[...prior.board.slice(0,5),null,...prior.board.slice(5),null]);
   assert.deepEqual(s.shop.slice(0,5),prior.shop);assert.equal(s.shop.length,6);
   assert.deepEqual(s.tape.at(-1),[19]);assert.equal(s.pinned,prior.pinned);
   for(const k of ['gold','score','bonus','fees','sales','spent','refreshSpent'])assert.equal(s[k],prior[k]);
   const sixth=s.shop[5];act(s,{kind:'buy',index:5});assert.equal(s.board[0],sixth);
   act(s,{kind:'settle'});assert.deepEqual(outcome(s,r),{score:s.score,equipment:s.collection});
   assert.equal(G.replay(r,s.tape.filter(a=>a[0]!==19),archives),null);
 }
});

test('六格旧局升级保留货架、随机数和每笔记录，原样结算、升版后补货均可核分',()=>{
 const old=archives[5];
 for(const opt of priorModes){
   const run={...opt,rule_version:5,auto:true,seed:79};
   const s=structuredClone(old.start(run));s.tape=[];
   act(s,{kind:'buy',index:0,zone:'stash'},old);
   act(s,{kind:'buy',index:5},old);
   if(opt.difficulty==='guide')act(s,{kind:'pin',key:'sange_and_yasha:0'},old);
   act(s,{kind:'refresh'},old);
   const prior=structuredClone(s),ended=structuredClone(s);
   act(ended,{kind:'settle'},old);
   assert.deepEqual(outcome(ended,run),{score:ended.score,equipment:ended.collection});
   assert(G.valid(s));assert(G.upgrade(s));assert(G.valid(s));assert(!G.upgrade(s));
   const {remaining,elapsed,falls,...manual}=prior;
   assert.deepEqual(structuredClone(s),{...manual,mode:'calm',version:7,forged:Array(12).fill(false),tape:[...prior.tape,[19]]});
   const bad=structuredClone(prior);bad.shop[0]='headdress';assert(!G.valid(bad));
   act(s,{kind:'refresh'});act(s,{kind:'buy',index:2});act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:s.score,equipment:s.collection});
   assert.equal(G.replay(run,[[19],...s.tape],archives),null);
   assert.equal(G.replay(run,[[17],...s.tape],archives),null);
 }
});
test('两种难度下购买可进阶成品不加分、不付卷轴费、半价回收，云端重放只记录实际合成',()=>{
 for(const mode of modes){
   const run={...mode,seed:824,rule_version:7,auto:true},s=opened(run);
   assert.equal(s.shop[4],'headdress');assert.equal(s.shop[0],'magic_wand');
   for(const index of [4,0]){
     const id=s.shop[index],gold=s.gold,price=G.cost(id);
     const res=act(s,{kind:'buy',index});
     assert.deepEqual(res.events.map(e=>e.kind),['buy']);
     assert.equal(s.gold,gold-price);assert.equal(s.board[0],id);
     assert.equal(s.made,0);assert.equal(s.score,0);assert.equal(s.bonus,0);assert.equal(s.fees,0);
     assert.deepEqual(s.collection,{});assert.equal(G.cashable(s),Math.round(price/2));assert(G.valid(s));
     act(s,{kind:'sell',slot:0});assert.equal(s.gold,gold-price+Math.round(price/2));assert(G.valid(s));
   }
   act(s,{kind:'settle'});assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
 }
});
test('散华和夜叉达到 10,000 分才上架，直购后合成散夜对剑只计算新装备',()=>{
 for(const mode of modes){
   const s=opened(mode);
   s.shop[0]='sange';s.shop[1]='yasha';s.score=9999;
   assert(!G.act(s,{kind:'buy',index:0}).ok);
   Object.assign(s,{started:true,score:22000,made:11,collection:{sange:11},bonus:3300,gold:6300});
   assert(G.valid(s));
   act(s,{kind:'buy',index:0,zone:'forge'});
   assert.equal(s.gold,4300);assert.equal(s.score,22000);assert.equal(s.bonus,3300);
   const result=act(s,{kind:'buy',index:1,zone:'forge'});
   assert.deepEqual(result.events.map(e=>[e.kind,e.id]),[['buy','yasha'],['craft','sange_and_yasha']]);
   assert.equal(s.score,26000);assert.equal(s.gold,2900);assert.equal(s.bonus,3900);
   assert.equal(s.made,12);assert.deepEqual(s.collection,{sange:11,sange_and_yasha:1});assert(G.valid(s));
   assert.equal(s.board[6],'sange_and_yasha');
   act(s,{kind:'sellAll'});assert.equal(s.gold,6900);assert(G.valid(s));
   const helm=opened(mode);
   helm.board[6]='helm_of_iron_will';helm.board[7]='crown';
   act(helm,{kind:'scroll',key:'helm_of_the_dominator:0'});
   assert.equal(helm.board[6],'helm_of_the_dominator');
   helm.shop[0]=helm.board[6];assert(!G.act(helm,{kind:'buy',index:0}).ok);
 }
});
test('定向补货可给已解锁的成品，已有组件则追踪其余材料，不能绕过解锁门槛',()=>{
 const r=D.lookup['sange_and_yasha:0'];
 const s=opened();s.shop.fill('branches');s.score=9999;
 assert.deepEqual(G.wanted(s,r,true),['ogre_axe','belt_of_strength','blade_of_alacrity','boots_of_elves']);
 s.score=22000;assert.deepEqual(G.wanted(s,r,true),['sange','yasha']);
 s.board[0]='ogre_axe';assert.deepEqual(G.wanted(s,r,true),['belt_of_strength','yasha']);
 s.shop[0]='yasha';assert.deepEqual(G.wanted(s,r,true),['belt_of_strength']);
 s.shop[1]='belt_of_strength';assert.deepEqual(G.wanted(s,r,true),[]);
 const miss=opened({seed:443});miss.score=22000;miss.board[0]='sange';
 act(miss,{kind:'refresh'});assert.equal(miss.shop[0],'kaya');
 const track=opened({seed:736});track.score=22000;track.pinned=r.key;
 act(track,{kind:'refresh'});assert.equal(track.shop[0],'yasha');
});
function pairOfHoods(opts,g=G){
 const s=g.start({...opts,seed:174,mode:opts.mode??'calm'});s.tape=[];
 for(const a of [{kind:'buy',index:0,zone:'forge'},{kind:'buy',index:1,zone:'forge'},{kind:'scroll',key:'headdress:0'}])act(s,a,g);
 assert.deepEqual([...s.board].slice(6,8),['headdress','headdress']);
 assert.equal(s.gold,2214);assert(g.valid(s));
 return s;
}
test('同名成品换位、入库和读档后，批量只卖自制品，手动单卖按各自来源计价',()=>{
 for(const mode of modes){
   const run={...mode,seed:174,auto:true,rule_version:7};
   const pair=pairOfHoods(mode);
   assert.deepEqual(pair.forged.slice(6,8),[false,true]);assert.deepEqual(G.backpackProducts(pair),[7]);
   assert.equal(G.cashable(pair),638);assert.equal(G.cashable(pair,G.backpackProducts(pair)),425);
   const single=structuredClone(pair);
   act(single,{kind:'sell',slot:7});assert.equal(single.gold,2639);assert.equal(single.sales,425);
   const wrong=structuredClone(pair);wrong.forged[6]=true;assert(!G.valid(wrong));
   wrong.forged[6]=false;wrong.forged[0]=true;assert(!G.valid(wrong));
   wrong.forged[0]=0;assert(!G.valid(wrong));wrong.forged=[];assert(!G.valid(wrong));
   act(pair,{kind:'move',from:6,to:7});act(pair,{kind:'move',from:6,to:1});
   const s=JSON.parse(JSON.stringify(pair));assert(G.valid(s));
   assert.equal(G.resale(s,1),425);assert.equal(G.resale(s,7),213);
   assert.deepEqual(G.backpackProducts(s),[]);assert(!G.act(s,{kind:'sellAll'}).ok);
   assert.equal(s.gold,2214);assert.equal(s.board[1],'headdress');assert.equal(s.board[7],'headdress');
   act(s,{kind:'move',from:1,to:6});
   const sold=act(s,{kind:'sellAll'}).events;
   assert.deepEqual(sold.map(e=>[e.slot,e.amount,e.forged]),[[6,425,true]]);
   assert.equal(s.board[7],'headdress');assert.equal(s.gold,2639);assert.equal(s.sold,1);
   assert.deepEqual(G.backpackProducts(s),[]);assert(G.valid(s));assert(!s.forged.some(Boolean));
   const before=structuredClone(s);assert(!G.act(s,{kind:'sellAll'}).ok);assert.deepEqual(s,before);
   act(s,{kind:'sell',slot:7});assert.equal(s.sold,2);assert.equal(s.gold,2852);
   assert.equal(s.sales,638);assert(G.valid(s));act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:425,equipment:{headdress:1}});
 }
});
test('手动买到的成品保留，重复点批量出售没有副作用，腾出的格子不继承来源',()=>{
 for(const difficulty of ['guide','expert']){
  const run={seed:824,difficulty,mode:'calm',auto:true,rule_version:7},s=opened(run);
  act(s,{kind:'buy',index:1,zone:'forge'});act(s,{kind:'buy',index:0,zone:'forge'});
  assert.equal(s.board[7],'magic_wand');assert.equal(s.bought,2);assert.equal(G.resale(s,7),230);
  assert(!G.act(s,{kind:'sellAll'}).ok);assert.equal(s.sold,0);assert.equal(s.tape.length,2);
  act(s,{kind:'sell',slot:7});act(s,{kind:'buy',index:4,zone:'forge'});
  assert.equal(G.resale(s,7),213);assert.equal(s.board[7],'headdress');assert.deepEqual(G.backpackProducts(s),[]);
  assert(G.valid(s));act(s,{kind:'settle'});assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
 }
});
test('同区优先消耗购入副本，仓库材料调入满背包时保留换出物品来源',()=>{
 const s=pairOfHoods({});
 act(s,{kind:'move',from:7,to:6});
 for(const id of ['wind_lace','belt_of_strength']){s.shop[2]=id;act(s,{kind:'buy',index:2})}
 assert.equal(G.status(s,D.lookup['ancient_janggo:0']).parts[0].slot,7);
 act(s,{kind:'scroll',key:'ancient_janggo:0'});
 assert.equal(s.board[6],'headdress');assert.equal(s.board[7],'ancient_janggo');
 assert.deepEqual(G.backpackProducts(s),[6,7]);assert.equal(G.cashable(s),425+G.cost('ancient_janggo'));assert(G.valid(s));
 const full=pairOfHoods({});act(full,{kind:'move',from:7,to:6});
 for(let i=0;i<4;i++){full.shop[2]='branches';act(full,{kind:'buy',index:2,zone:'forge'})}
 full.shop[2]='ring_of_regen';act(full,{kind:'buy',index:2,zone:'stash'});
 act(full,{kind:'scroll',key:'headdress:0'});
 assert.equal(full.board[0],'headdress');assert.equal(full.board[7],'headdress');
 assert.deepEqual(G.backpackProducts(full),[6]);assert.equal(G.resale(full,7),213);assert(G.valid(full));
 act(full,{kind:'sellAll'});assert.equal(full.sales,425);assert.equal(full.sold,1);
 assert.equal(full.board[0],'headdress');assert.equal(G.resale(full,0),425);assert(!G.act(full,{kind:'sellAll'}).ok);
 act(full,{kind:'sell',slot:0});assert.equal(full.sales,850);assert.equal(full.sold,2);
 assert.equal(full.board[7],'headdress');assert.equal(G.count(full),5);assert(G.valid(full));
});
test('六版同名成品由完整操作恢复来源，保留历史成交价，只升级一次',()=>{
 for(const mode of priorModes){
  const old=archives[6],run={...mode,pace:mode.mode,seed:174,auto:true,rule_version:6};
  const s=pairOfHoods(run,old);
  act(s,{kind:'move',from:6,to:7},old);
  for(let i=0;i<43;i++)act(s,{kind:'move',from:i%2?2:7,to:i%2?7:2},old);
  assert(G.needsSources(s));assert(G.valid(s));
  const before=JSON.stringify(s);
  assert(!G.upgrade(s));assert(!G.upgrade(s,Array(12).fill(true)));assert.equal(JSON.stringify(s),before);
  const origins=G.legacySources(run,s.tape,archives);
  assert.deepEqual(Array.from(origins,(v,i)=>v?i:null).filter(i=>i!==null),[6]);
  assert(G.upgrade(s,origins));assert(!G.needsSources(s));assert(!G.upgrade(s));
  assert(G.valid(s));assert.equal(s.version,7);assert.equal(G.legacySources(run,s.tape,archives),null);
  act(s,{kind:'sellAll'});assert.equal(s.sales,425);assert.equal(s.board[2],'headdress');
  act(s,{kind:'sell',slot:2});assert.equal(s.sales,638);assert(G.valid(s));
  act(s,{kind:'settle'});assert.deepEqual(outcome(s,run),{score:425,equipment:{headdress:1}});
  const past=pairOfHoods(run,old);act(past,{kind:'sellAll'},old);assert.equal(past.sales,850);
  assert(G.upgrade(past));assert.equal(past.sales,850);assert(G.valid(past));
  act(past,{kind:'settle'});assert.deepEqual(outcome(past,run),{score:425,equipment:{headdress:1}});
 }
});
test('旧版已上架且当前可刷的商品继续保留，刷新后按最新概率重抽',()=>{
 const old=archives[6],run={mode:'calm',seed:114408,rule_version:6,auto:true,difficulty:'guide'};
 const s=old.start(run);s.tape=[];
 for(const a of [{kind:'buy',index:4},{kind:'scroll',key:'hand_of_midas:0'},{kind:'sellAll'},{kind:'refresh'}])act(s,a,old);
 assert.equal(s.score,2200);const held=s.shop[0];assert.equal(G.cost(held),900);
 assert(G.upgrade(s));assert(G.valid(s));assert(!s.carry);assert.equal(s.shop[0],held);
 for(const a of [{kind:'buy',index:0},{kind:'refresh'}]){
  const t=structuredClone(s);act(t,a);
  if(a.kind==='buy')assert.equal(t.board[0],held);
  assert(!t.carry);assert(t.shop.every(id=>G.cost(id)<1000));assert(G.valid(t));
  act(t,{kind:'settle'});assert.deepEqual(outcome(t,run),{score:2200,equipment:{hand_of_midas:1}});
 }
});

test('旧版自动购买只在升级前重放，续玩无计时也不丢失已买物品',()=>{
 const g=archives[6],run={mode:'rush',pace:'rush',difficulty:'guide',seed:824,auto:true,rule_version:6};
 const s=g.start(run);s.tape=[];
 act(s,{kind:'buy',index:1},g);act(s,{kind:'fall'},g);
 const funds=s.gold;assert.deepEqual([...s.tape.at(-1)],[12]);
 assert(G.upgrade(s));assert.equal(s.mode,'calm');assert.equal(s.gold,funds);assert.equal(s.board[7],'magic_wand');
 assert.equal(G.resale(s,7),230);assert(!G.act(s,{kind:'sellAll'}).ok);assert(!G.act(s,{kind:'fall'}).ok);
 act(s,{kind:'settle'});assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
 assert.equal(G.replay(run,[...s.tape.slice(0,-1),[12],[13]],archives),null);
});
test('指引按 18 格匹配直接材料，重复件需对应副本，缺件时仍能查看',()=>{
 const s=opened();s.shop.fill('robe');s.pinned='magic_wand:0';s.gold=1;
 const wand=()=>G.ranked(s).find(t=>t.r.id==='magic_wand');
 assert.equal(wand(),undefined);
 s.shop[5]='branches';
 assert.equal(wand().matched,1);assert.equal(wand().missing,2);
 assert.equal(wand().inShop,false);assert.equal(wand().all,false);
 s.board[11]='magic_stick';
 assert.equal(wand().matched,2);assert.equal(wand().missing,1);
 assert.equal(wand().parts.filter(x=>x.where==='shop').length,1);
 s.board[5]='branches';
 assert.deepEqual(wand().parts.map(p=>p.where).sort(),['forge','shop','stash']);
 assert(wand().inShop);assert(!wand().all);assert.equal(wand().matched,3);
 s.board[6]='branches';
 assert(wand().all);assert(!wand().inShop);assert.equal(wand().matched,3);
 assert(!G.scrollOptions(s).find(t=>t.r.id==='magic_wand').ready);
 s.shop.fill('robe');s.board.fill(null);s.board[0]='arcane_boots';
 const greaves=G.ranked(s).find(t=>t.r.id==='guardian_greaves');
 assert.equal(greaves.matched,1);assert.equal(greaves.steps,5);
 s.board[0]='boots';assert(!G.ranked(s).some(t=>t.r.id==='guardian_greaves'));
});
test('指引先看背包和仓库的持有件数，同为 2/3 时总价更高的成品优先',()=>{
 const s=opened();
 s.board[0]='branches';s.board[1]='branches';s.board[6]='fluffy_hat';s.board[7]='arcane_boots';
 s.shop=['magic_stick','mekansm','sobi_mask','blades_of_attack','boots','gloves'];
 s.pinned='magic_wand:0';
 const pick=()=>G.ranked(s).filter(t=>['guardian_greaves','magic_wand','falcon_blade','power_treads'].includes(t.r.id))
   .map(t=>[t.r.id,t.owned,t.shop]);
 assert.deepEqual(pick(),[['magic_wand',2,1],['guardian_greaves',1,1],['falcon_blade',1,2],['power_treads',0,2]]);
 s.board[2]='blades_of_attack';s.shop[2]='boots';
 assert.deepEqual(pick(),[['falcon_blade',2,0],['magic_wand',2,1],['guardian_greaves',1,1],['power_treads',0,2]]);
 s.board[8]='magic_stick';
 assert.equal(pick()[0][0],'magic_wand');
});
test('同名只展示最匹配的分支，货架可补齐的分支不会挤掉持有更多的分支',()=>{
 const s=opened();s.shop=['magic_stick','branches','boots','robe','ring_of_regen','sobi_mask'];
 const treads=()=>G.ranked(s).filter(t=>t.r.id==='power_treads').map(t=>[t.r.key,t.owned,t.matched]);
 assert.deepEqual(treads(),[['power_treads:2',0,2]]);
 s.board[0]='belt_of_strength';s.pinned='power_treads:2';
 assert.deepEqual(treads(),[['power_treads:0',1,2]]);
});
test('默认购买先入仓，指定背包和拖放仍可自动合成，新旧无位置购买都按原去向回放',()=>{
 for(const mode of modes){
   const run={...mode,seed:425,rule_version:7,auto:true};
   const s=opened(run),old=opened(run),mixed=opened(run);
   for(const index of [0,1,2,3]){
     act(s,{kind:'buy',index});
     act(old,G.decode([0,index]));
     act(mixed,index===3?{kind:'buy',index,dest:11}:{kind:'buy',index,zone:'forge'});
   }
   assert.deepEqual(s.board.slice(0,4),['orb_of_frost','blight_stone','slippers','slippers']);
   assert(s.board.slice(6).every(id=>!id));assert.equal(s.score,0);
   assert(s.tape.every(row=>row[2]==='stash'));
   assert.equal(old.score,880);assert.equal(mixed.score,880);
   act(s,{kind:'settle'});act(mixed,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
   const made={score:880,equipment:{orb_of_corrosion:1}};
   assert.deepEqual(G.replay(run,[[0,0],[0,1],[0,2],[0,3],[13]]),made);
   assert.deepEqual(outcome(mixed,run),made);
 }
});
test('全部配方的单件入口、同名变体、匹配数量与合成步数均按实际材料展开，不影响对局',()=>{
 const steps=r=>1+r.inputs.flatMap(id=>D.byOutput[id]?.slice(0,1)||[]).reduce((n,part)=>n+steps(part),0);
 for(const id of G.stock){
   const s=opened();s.shop.fill(id);
   const prior=structuredClone(s),list=G.ranked(s);
   assert.deepEqual(new Set(list.map(t=>t.r.id)),new Set(D.uses[id].map(r=>r.id)),id);
   assert.equal(new Set(list.map(t=>t.r.id)).size,list.length);
   for(const [i,t] of list.entries()){
     const n=t.r.inputs.filter(v=>v===id).length;
     assert(n>=1);assert.equal(t.matched,n);assert.equal(t.steps,steps(t.r));
     assert.equal(t.owned,0);
     if(i)assert(list[i-1].r.price>=t.r.price);
   }
   assert.deepEqual(s,prior);
 }
});
test('背包出售覆盖全部 12 格同名成品组合，不波及仓库和购入物品',()=>{
 for(const mode of modes)for(const self of G.SLOTS)for(const bought of G.SLOTS){
  if(self===bought)continue;
  const s=pairOfHoods(mode);if(bought!==6)act(s,{kind:'move',from:6,to:bought});
  const from=s.forged.indexOf(true);if(from!==self)act(s,{kind:'move',from,to:self});
  const before=s.gold,eligible=G.FIELD.includes(self);
  assert.equal(G.act(s,{kind:'sellAll'}).ok,eligible);
  assert.equal(s.gold-before,eligible?425:0);assert.equal(s.sold,eligible?1:0);
  assert.equal(s.board[bought],'headdress');assert.equal(G.resale(s,bought),213);
  assert.equal(s.board[self],eligible?null:'headdress');assert(G.valid(s));
  act(s,{kind:'settle'});assert.deepEqual(outcome(s,{...mode,seed:174,auto:true}),{score:425,equipment:{headdress:1}});
 }
});
