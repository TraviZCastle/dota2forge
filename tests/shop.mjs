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
for(const [i,sha] of [[1,'365f99eb132cd0f862396c620e28280536df417d1a878fee470dd2cd6e98dbfd'],[2,'d1e18c13463e2be4be9700fa7fc820459a08cf58d1ee1dc99167e906fd9fc501'],[3,'14913a5b2d33174aadb552d24dfb2754e6a0138f5f713dfeac210df1407c7ac2'],[4,'d2a9efefb64b14bb4593bb336d5f421afc35522f1b8bdf2c423a4f0e83f0128b'],[5,'0061eb44cf26a65592c070a743a41fdb029198a9be9f50965c5f1299176ed011']]){
 const file=readFileSync(new URL('../cloud/engine-v'+i+'.js',import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(file).digest('hex'),sha);
 archives[i]=vm.runInNewContext(file+'\nglobalThis.ForgeGame',{ForgeDB:D});
}
const act=(s,a,g=G)=>{const out=g.act(s,a);assert(out.ok,JSON.stringify([a,out.error]));return out};
const modes=['rush','calm'].flatMap(mode=>['guide','expert'].map(difficulty=>({mode,difficulty})));
const outcome=(s,run=s)=>JSON.parse(JSON.stringify(G.replay({...run,pace:run.mode},s.tape,archives)));
const opened=(o={})=>Object.assign(G.start({seed:79,...o}),{tape:[]});
test('四种模式仅能购买当前六个货架位，拒绝按 ID 下单、错位、锁定材料和旧操作码',()=>{
 for(const options of modes){
   const run={...options,seed:79,rule_version:6,auto:true},s=opened(run);
   for(const a of [{kind:'order',id:'circlet'},{kind:'order',id:'relic'},{kind:'buy',index:6},{kind:'buy',index:-1,id:'boots'},{kind:'buy',index:0,id:'relic'}]){
     const frozen=structuredClone(s);assert(!G.act(s,a).ok);assert.deepEqual(s,frozen);
   }
   const x=structuredClone(s);x.shop[2]='boots';assert(!G.act(x,{kind:'buy',index:2}).ok);assert(!G.valid(x));
   const before=s.shop.slice();act(s,{kind:'buy',index:0});assert.equal(s.board[6],before[0]);
   assert.deepEqual(s.shop.slice(1),before.slice(1));act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
   assert.equal(G.decode([1,'circlet']),null);
   for(const row of [[1,'branches'],[1,'relic'],[0,6],[6,'stash'],[14],[15],[16],[17],[18],[12,0]])assert.equal(G.replay(run,[row,...s.tape],archives),null);
 }
});
test('四种模式的价位和初始货架相同，解锁只看积分，低价档始终保留',()=>{
 for(let seed=1;seed<=250;seed++){
   const states=modes.map(opt=>G.start({...opt,seed}));
   for(const s of states){assert.deepEqual(s.shop,states[0].shop);assert(s.shop.every(id=>G.cost(id)<500))}
   states[1].gold=105;states[2].made=10;
   for(const s of states)act(s,{kind:'refresh'});
   for(const s of states)assert.deepEqual(s.shop,states[0].shop);
 }
 for(const t of G.tiers){
   assert(t.offers.some(id=>G.cost(id)<500));
   const weights=t.offers.map((_,i)=>t.cumulative[i+1]-t.cumulative[i]);
   for(let j=1;j<t.offers.length;j++){
     const same=G.cost(t.offers[j])===G.cost(t.offers[j-1]);
     assert(same?weights[j]===weights[j-1]:weights[j]<weights[j-1]);
   }
   for(const id of t.pool)assert.equal(G.unlockScore(id),t.score);
   if(t.score)assert.equal(G.nextTier(t.score-1),t);
   assert.equal(G.tierFor(t.score),t);
 }
 assert.equal(G.nextTier(15000),undefined);
});
test('追踪和补缺不能绕过价格门槛，已持有或已经在售的同一份材料只抵扣一次',()=>{
 for(let seed=1;seed<=2500;seed++){
   const s=G.start({seed});s.board[0]='gloves';s.board[6]='belt_of_strength';s.pinned='travel_boots:0';
   const u=structuredClone(s);u.pinned=null;
   act(s,{kind:'refresh'});act(u,{kind:'refresh'});
   assert.deepEqual(s.shop,u.shop);assert(s.shop.every(id=>G.cost(id)<500));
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
test('残余金币、半价库存都不足，虽还能买便宜散件但无法合成时立即结算，四种模式可重放',()=>{
 for(const opt of modes){
   const r={...opt,rule_version:6,auto:true,seed:65},s=opened(r);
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
   const r={...opt,auto:true,seed:114408},s=opened(r);
   act(s,{kind:'buy',index:2});assert.equal(G.cashable(s),28);act(s,{kind:'sell',slot:6});
   act(s,{kind:'buy',index:0});act(s,{kind:'buy',index:1});act(s,{kind:'scroll'});
   assert.equal(s.bonus,76);act(s,{kind:'sellAll'});assert.equal(s.gold,3049);
   act(s,{kind:'buy',index:4});act(s,{kind:'scroll'});act(s,{kind:'sellAll'});
   assert.equal(s.bonus,406);assert.equal(s.gold,3379);assert(G.valid(s));
   assert.equal(s.score,2705);act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,r),{score:s.score,equipment:{bracer:1,hand_of_midas:1}});
 }
});
test('第一、二版对局可直接升至第六版，旧局存量奖励和刷新费保留，升级后新购买和奖励按新规则执行',()=>{
 for(const opts of modes)for(const path of [[1],[2],[1,2]]){
   const r={...opts,seed:15,rule_version:path[0],auto:true};
   const start=archives[path[0]],s=structuredClone(start.start(r));s.tape=[];
   for(const id of ['circlet','gauntlets'])act(s,{kind:'order',id},start);
   act(s,{kind:'scroll'},start);act(s,{kind:'sellAll'},start);act(s,{kind:'refresh'},start);
   if(path.length>1){
     assert(archives[2].upgrade(s));act(s,{kind:'refresh'},archives[2]);
   }
   const orig=structuredClone(s);act(orig,{kind:'settle'},archives[path.at(-1)]);
   assert.deepEqual(outcome(orig,r),{score:505,equipment:{bracer:1}});
   assert(G.valid(s));assert(G.upgrade(s));assert(!G.upgrade(s));assert.equal(s.version,6);
   assert.equal(s.refreshSpent,path.length>1?150:path[0]===1?50:100);assert.equal(s.bonus,51);
   assert(s.shop.every(id=>G.cost(id)<500));assert(G.valid(s));
   for(let i=0;i<18&&!s.shop.includes('ring_of_regen');i++)act(s,{kind:'refresh'});
   act(s,{kind:'buy',index:s.shop.indexOf('ring_of_regen')});act(s,{kind:'scroll'});act(s,{kind:'settle'});
   assert.equal(s.bonus,115);assert(G.valid(s));assert.deepEqual(outcome(s,r),{score:930,equipment:{bracer:1,headdress:1}});
   for(const rows of [[...s.tape,[16]],[[16],...s.tape],[...s.tape.slice(0,-1),[16],[13]],[[14],[14],...s.tape],[...s.tape.slice(0,-1),[1,'boots'],[13]]])
     assert.equal(G.replay(r,rows,archives),null);
   assert.equal(G.replay({...r,rule_version:6},s.tape,archives),null);
 }
});

test('同一件护腕跨版本按 10%、12%、15% 逐件记账，升级不重抽、不重算、不更改历史或进度',()=>{
  assert.equal(G.RULES.bonusPercent,15);
  for(const opts of modes)for(const path of [[3],[1,3],[2,3],[1,2,3]]){
    const prior=path[0]===3?0:1,run={...opts,seed:prior?11:268,rule_version:path[0],auto:true};
    let engine=archives[path[0]];
    const s=structuredClone(engine.start(run));s.tape=[];
    function bracer(){
      for(const id of ['circlet','gauntlets']){
        if(s.version<3)act(s,{kind:'order',id},engine);
        else{
          while(!s.shop.includes(id)&&s.rolls<20)act(s,{kind:'refresh'},engine);
          act(s,{kind:'buy',index:s.shop.indexOf(id)},engine);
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
    engine=G;assert(G.valid(s));assert(G.upgrade(s));assert.equal(s.version,6);
    const restored=JSON.parse(before);
    assert.equal(s.shop.length,6);assert.deepEqual(Array.from(s.shop).slice(0,5),restored.shop);
    assert.equal(s.board.length,12);
    const {target,...priorState}=restored;
    assert.deepEqual(JSON.parse(JSON.stringify(s)),{...priorState,version:6,shop:[...s.shop],rng:s.rng,
      board:[...restored.board.slice(0,5),null,...restored.board.slice(5),null],
      preV4Collection:restored.collection,tape:[...restored.tape,[18]]});
    assert(!G.upgrade(s));
    bracer();assert.equal(s.bonus,prior*51+61+76);assert.equal(s.gold,3000+s.bonus-s.refreshSpent);
    assert(G.valid(s));assert(G.valid(JSON.parse(JSON.stringify(s))));
    const bad=structuredClone(s);bad.preV4Collection.bracer=prior;assert(!G.valid(bad));
    act(s,{kind:'settle'});
    assert.deepEqual(outcome(s,run),{score:505*(prior+2),equipment:{bracer:prior+2}});
    for(const row of [[14],[15],[16],[17],[18],[16,'x']])assert.equal(G.replay(run,[...s.tape.slice(0,-1),row,[13]],archives),null);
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
     assert.equal(s.board[G.SLOTS[i]],id);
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
     const run={...opts,seed:53398,rule_version:6,auto:true},s=opened(run);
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
 for(const opts of modes)for(const seed of [6,71,79,142,694]){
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
   assert.deepEqual(s.tape.at(-1),[18]);assert.equal(s.pinned,prior.pinned);
   for(const k of ['gold','score','bonus','fees','sales','spent','remaining','refreshSpent'])assert.equal(s[k],prior[k]);
   const sixth=s.shop[5];act(s,{kind:'buy',index:5});assert.equal(s.board[6],sixth);
   act(s,{kind:'settle'});assert.deepEqual(outcome(s,r),{score:s.score,equipment:s.collection});
   assert.equal(G.replay(r,s.tape.filter(a=>a[0]!==18),archives),null);
 }
});

test('六格旧局升级保留货架、随机数和每笔记录，原样结算、升版后补货均可核分',()=>{
 const old=archives[5];
 for(const opt of modes){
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
   assert.deepEqual(structuredClone(s),{...prior,version:6,tape:[...prior.tape,[18]]});
   const bad=structuredClone(prior);bad.shop[0]='headdress';assert(!G.valid(bad));
   act(s,{kind:'refresh'});act(s,{kind:'buy',index:2});act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:s.score,equipment:s.collection});
   assert.equal(G.replay(run,[[18],...s.tape],archives),null);
   assert.equal(G.replay(run,[[17],...s.tape],archives),null);
 }
});
test('四种模式下购买可进阶成品不加分、不付卷轴费、原价回收，云端重放只记录实际合成',()=>{
 for(const mode of modes){
   const run={...mode,seed:824,rule_version:6,auto:true},s=opened(run);
   assert.equal(s.shop[4],'headdress');assert.equal(s.shop[0],'magic_wand');
   for(const index of [4,0]){
     const id=s.shop[index],gold=s.gold,price=G.cost(id);
     const res=act(s,{kind:'buy',index});
     assert.deepEqual(res.events.map(e=>e.kind),['buy']);
     assert.equal(s.gold,gold-price);assert.equal(s.board[6],id);
     assert.equal(s.made,0);assert.equal(s.score,0);assert.equal(s.bonus,0);assert.equal(s.fees,0);
     assert.deepEqual(s.collection,{});assert.equal(G.cashable(s),price);assert(G.valid(s));
     act(s,{kind:'sell',slot:6});assert.equal(s.gold,gold);assert(G.valid(s));
   }
   act(s,{kind:'settle'});assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
 }
});
test('散华和夜叉达到一万分才上架，直购后合成散夜对剑只计算新装备',()=>{
 for(const mode of modes){
   const s=opened(mode);
   s.shop[0]='sange';s.shop[1]='yasha';s.score=9999;
   assert(!G.act(s,{kind:'buy',index:0}).ok);
   Object.assign(s,{started:true,score:10000,made:5,collection:{sange:5},bonus:1500,gold:4500});
   assert(G.valid(s));
   act(s,{kind:'buy',index:0});
   assert.equal(s.gold,2500);assert.equal(s.score,10000);assert.equal(s.bonus,1500);
   const result=act(s,{kind:'buy',index:1});
   assert.deepEqual(result.events.map(e=>[e.kind,e.id]),[['buy','yasha'],['craft','sange_and_yasha']]);
   assert.equal(s.score,14000);assert.equal(s.gold,1100);assert.equal(s.bonus,2100);
   assert.equal(s.made,6);assert.deepEqual(s.collection,{sange:5,sange_and_yasha:1});assert(G.valid(s));
   assert.equal(s.board[6],'sange_and_yasha');
   act(s,{kind:'sellAll'});assert.equal(s.gold,5100);assert(G.valid(s));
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
 s.score=10000;assert.deepEqual(G.wanted(s,r,true),['sange','yasha']);
 s.board[0]='ogre_axe';assert.deepEqual(G.wanted(s,r,true),['belt_of_strength','yasha']);
 s.shop[0]='yasha';assert.deepEqual(G.wanted(s,r,true),['belt_of_strength']);
 s.shop[1]='belt_of_strength';assert.deepEqual(G.wanted(s,r,true),[]);
 const miss=opened({seed:6});miss.score=10000;miss.board[0]='sange';
 act(miss,{kind:'refresh'});assert.equal(miss.shop[0],'kaya');
 const track=opened({seed:18});track.score=10000;track.pinned=r.key;
 act(track,{kind:'refresh'});assert.equal(track.shop[0],'yasha');
});
