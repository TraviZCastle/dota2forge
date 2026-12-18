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
for(const [i,sha] of [[1,'365f99eb132cd0f862396c620e28280536df417d1a878fee470dd2cd6e98dbfd'],[2,'d1e18c13463e2be4be9700fa7fc820459a08cf58d1ee1dc99167e906fd9fc501'],[3,'14913a5b2d33174aadb552d24dfb2754e6a0138f5f713dfeac210df1407c7ac2']]){
 const file=readFileSync(new URL('../cloud/engine-v'+i+'.js',import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(file).digest('hex'),sha);
 archives[i]=vm.runInNewContext(file+'\nglobalThis.ForgeGame',{ForgeDB:D});
}
const act=(s,a,g=G)=>{const out=g.act(s,a);assert(out.ok,JSON.stringify([a,out.error]));return out};
const modes=['rush','calm'].flatMap(mode=>['guide','expert'].map(difficulty=>({mode,difficulty})));
const outcome=(s,run=s)=>JSON.parse(JSON.stringify(G.replay({...run,pace:run.mode},s.tape,archives)));
const opened=(o={})=>Object.assign(G.start({seed:79,...o}),{tape:[]});
test('四种模式仅能购买当前五个货架位，拒绝按 ID 下单、错位、锁定材料和旧操作码',()=>{
 for(const options of modes){
   const run={...options,seed:79,rule_version:4,auto:true},s=opened(run);
   for(const a of [{kind:'order',id:'circlet'},{kind:'order',id:'relic'},{kind:'buy',index:5},{kind:'buy',index:-1,id:'boots'},{kind:'buy',index:0,id:'relic'}]){
     const frozen=structuredClone(s);assert(!G.act(s,a).ok);assert.deepEqual(s,frozen);
   }
   const x=structuredClone(s);x.shop[2]='boots';assert(!G.act(x,{kind:'buy',index:2}).ok);assert(!G.valid(x));
   const before=s.shop.slice();act(s,{kind:'buy',index:0});assert.equal(s.board[5],before[0]);
   assert.deepEqual(s.shop.slice(1),before.slice(1));act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,run),{score:0,equipment:{}});
   assert.equal(G.decode([1,'circlet']),null);
   for(const row of [[1,'branches'],[1,'relic'],[0,5],[14],[15],[16],[12,0]])assert.equal(G.replay(run,[row,...s.tape],archives),null);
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
   assert(t.weights[0]>=45);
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
   const r={...opt,rule_version:4,auto:true,seed:8},s=opened(r);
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
   const r={...opt,auto:true,seed:79},s=opened(r);
   act(s,{kind:'buy',index:2});assert.equal(G.cashable(s),28);act(s,{kind:'sell',slot:5});
   act(s,{kind:'buy',index:0});act(s,{kind:'buy',index:4});act(s,{kind:'scroll'});
   assert.equal(s.bonus,76);act(s,{kind:'sellAll'});assert.equal(s.gold,3049);
   act(s,{kind:'buy',index:1});act(s,{kind:'scroll'});act(s,{kind:'sellAll'});
   assert.equal(s.bonus,406);assert.equal(s.gold,3379);assert(G.valid(s));
   assert.equal(s.score,2705);act(s,{kind:'settle'});
   assert.deepEqual(outcome(s,r),{score:s.score,equipment:{bracer:1,hand_of_midas:1}});
 }
});
test('第一、二版对局可直接升至第四版，旧局存量奖励和刷新费保留，升级后新购买和奖励按新规则执行',()=>{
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
   assert(G.valid(s));assert(G.upgrade(s));assert(!G.upgrade(s));assert.equal(s.version,4);
   assert.equal(s.refreshSpent,path.length>1?150:path[0]===1?50:100);assert.equal(s.bonus,51);
   assert(s.shop.every(id=>G.cost(id)<500));assert(G.valid(s));
   for(let i=0;i<18&&!s.shop.includes('ring_of_regen');i++)act(s,{kind:'refresh'});
   act(s,{kind:'buy',index:s.shop.indexOf('ring_of_regen')});act(s,{kind:'scroll'});act(s,{kind:'settle'});
   assert.equal(s.bonus,115);assert(G.valid(s));assert.deepEqual(outcome(s,r),{score:930,equipment:{bracer:1,headdress:1}});
   for(const rows of [[...s.tape,[16]],[[16],...s.tape],[...s.tape.slice(0,-1),[16],[13]],[[14],[14],...s.tape],[...s.tape.slice(0,-1),[1,'boots'],[13]]])
     assert.equal(G.replay(r,rows,archives),null);
   assert.equal(G.replay({...r,rule_version:4},s.tape,archives),null);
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
          while(!s.shop.includes(id)&&s.rolls<5)act(s,{kind:'refresh'},engine);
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
    engine=G;assert(G.valid(s));assert(G.upgrade(s));assert.equal(s.version,4);
    const restored=JSON.parse(before);
    assert.deepEqual(JSON.parse(JSON.stringify(s)),{...restored,version:4,preV4Collection:restored.collection,tape:[...restored.tape,[16]]});
    assert(!G.upgrade(s));
    bracer();assert.equal(s.bonus,prior*51+61+76);assert.equal(s.gold,3000+s.bonus-s.refreshSpent);
    assert(G.valid(s));assert(G.valid(JSON.parse(JSON.stringify(s))));
    const bad=structuredClone(s);bad.preV4Collection.bracer=prior;assert(!G.valid(bad));
    act(s,{kind:'settle'});
    assert.deepEqual(outcome(s,run),{score:505*(prior+2),equipment:{bracer:prior+2}});
    for(const row of [[14],[15],[16],[17],[16,'x']])assert.equal(G.replay(run,[...s.tape.slice(0,-1),row,[13]],archives),null);
  }
});
