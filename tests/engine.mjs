import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/items.js';
import '../src/engine.js';
import '../src/icon-pack.js';
const G=ForgeGame,DB=ForgeDB;
const {start,act}=G;
const buy=(s,index,extra={})=>act(s,{kind:'buy',index,...extra});
// 单元用例固定货架内容，仍只通过合法卡位购买。概率与真实种子另有独立回归。
const offer=(s,id,extra={})=>{
  s.shop[0]=id;
  return buy(s,0,extra);
};
const place=(s,...ids)=>{s.board.splice(G.FIELD[0],ids.length,...ids)};
test('每条配方都能合成，价格、卷轴与奖励独立结算，同一格只用一次',()=>{
  assert.equal(DB.base.length,60);assert.equal(Object.values(DB.groups).flat().length,60);assert.equal(DB.materials.length,60);assert.equal(DB.outputs.length,117);assert.equal(DB.recipes.length,119);
  for(const r of DB.recipes){
    const s=start({auto:false});
    place(s,...r.inputs);
    const before=s.gold;
    const out=act(s,{kind:r.fee?'scroll':'forge',key:r.key});
    assert.ok(out.ok,r.key);assert.equal(s.score,r.price);
    assert.equal(s.gold,before-r.fee+Math.round(r.price*15/100));
    assert.equal(G.count(s),1);
    assert.equal(s.board[6],r.id);
    assert.ok(s.board.slice(7).every(id=>!id));
    assert.ok(G.valid(s));
    const sale=act(s,{kind:'sell',slot:6});
    assert.ok(sale.ok);assert.equal(s.sales,r.price);assert.equal(s.score,r.price);assert.equal(G.count(s),0);
    assert.ok(G.valid(s));
  }
  for(const id of DB.base) {
    assert.ok(DB.groups[DB.items[id].category].includes(id));
    const s=start();s.board[0]=id;
    assert.ok(act(s,{kind:'sell',slot:0}).ok);assert.equal(s.gold,3000+Math.round(DB.items[id].price/2));
    assert.equal(s.score,0);assert.equal(s.sales,Math.round(DB.items[id].price/2));
  }
});
test('购买动力鞋材料，保留余款和积分',()=>{
  const s=start();place(s,'boots','gloves');
  s.gold-=950;s.spent=950;
  assert.ok(offer(s,'belt_of_strength',{zone:'forge'}).ok);
  assert.deepEqual([s.gold,s.score,s.bonus,s.board[6]],[1810,1400,210,'power_treads']);
  act(s,{kind:'sellAll'});assert.equal(s.gold,3210);assert.equal(s.score,1400);
  assert.ok(G.valid(s));
});
test('仓库隔离、自动填补、手动换位、调入材料后完成合成',()=>{
  const s=start();
  s.score=4000;
  for(const id of ['boots','blades_of_attack','chainmail'])offer(s,id,{zone:'stash'});
  assert.equal(s.score,4000);assert.equal(G.count(s),3);
  assert.equal(act(s,{kind:'forge',key:'phase_boots:0'}).ok,false);
  place(s,...Array(6).fill('branches'));
  assert.ok(act(s,{kind:'forge',key:'phase_boots:0',stage:true}).ok);
  assert.equal(s.board[6],'phase_boots');assert.equal(s.score,5450);assert.equal(s.board.filter(id=>id==='branches').length,6);
  const z=start();place(z,...Array(6).fill('boots'));
  offer(z,'blades_of_attack');assert.equal(z.board[0],'blades_of_attack');
  act(z,{kind:'move',from:0,to:6});assert.equal(z.board[6],'blades_of_attack');assert.equal(z.board[0],'boots');
});
test('双份材料不可重用，逐笔四舍五入和卷轴暂时买不起的情况',()=>{
  const s=start({auto:false});
  place(s,'branches','magic_stick');
  assert.equal(act(s,{kind:'scroll',key:'magic_wand:0'}).ok,false);
  s.board[9]='branches';assert.ok(act(s,{kind:'scroll',key:'magic_wand:0'}).ok);
  assert.equal(s.gold,2919);
  const t=start();t.gold=200;place(t,'gauntlets','circlet');t.board[0]='branches';
  act(t,{kind:'auto',value:true});assert.equal(t.score,0);
  act(t,{kind:'sell',slot:0});assert.equal(t.gold,228);assert.equal(t.score,0);
  act(t,{kind:'scroll'});assert.equal(t.gold,94);assert.equal(t.score,505);assert.equal(t.bonus,76);
});
test('满十二格、零余额判负，末格凑齐和末笔资金合成先结算',()=>{
  const s=start();s.board.fill('branches');s.board[4]=null;
  offer(s,'gloves');assert.equal(s.over,'full');
  const before=structuredClone(s);
  assert.equal(act(s,{kind:'sell',slot:2}).ok,false);assert.deepEqual(s,before);
  const z=start();z.gold=450;offer(z,'gloves');assert.equal(z.over,'money');
  const t=start();t.gold=450;t.board.fill('branches');t.board[6]='boots';t.board[7]='gloves';t.board[11]=null;
  offer(t,'belt_of_strength');assert.equal(t.over,null);assert.equal(t.gold,210);assert.equal(G.count(t),10);assert.equal(t.board[6],'power_treads');
});
test('连续升级，每级单独得分，出售不重复加分',()=>{
  const s=start();s.gold=7000;place(s,'sange','blade_of_alacrity','boots_of_elves');
  const e=act(s,{kind:'scroll'});assert.equal(e.events.length,2);
  assert.equal(s.board[6],'sange_and_yasha');assert.equal(s.score,6000);assert.equal(s.bonus,900);assert.equal(s.gold,7350);
  act(s,{kind:'sell',slot:6});assert.equal(s.score,6000);assert.equal(s.gold,11350);
});
test('两种难度只接受点击或快捷键触发的购买，拒绝旧版自动购买操作',()=>{
  for(const difficulty of ['guide','expert']){
    const s=start({difficulty,seed:174,mode:'rush'});s.tape=[];
    assert.equal(s.mode,'calm');assert.equal(G.tick,undefined);assert.equal(G.period,undefined);
    for(const k of ['remaining','falls','elapsed'])assert(!(k in s));
    buy(s,0);const prior=structuredClone(s);
    assert(!act(s,{kind:'fall'}).ok);assert.deepEqual(s,prior);assert.equal(G.decode([12]),null);
  }
  const p=start();p.gold=100;act(p,{kind:'refresh'});assert.equal(p.over,'money');
});
test('图标匹配，中文、英文、内部名、像素前缀与缩略图后缀',()=>{
  for(const x of Object.values(DB.items))for(const file of [x.name+'.png',x.en.replaceAll(' ','_')+'_icon.png','item_'+x.id+'.png','128px-'+x.en+'_item_icon.png',x.id+'_lg.png',x.id+'_png.png'])assert.equal(ForgeArt.identify(file),x.id,file);
  assert.equal(ForgeArt.identify('recipe_bracer.png'),null);
  assert.equal(ForgeArt.identify('strange.png'),null);
});
test('两枚段位徽章支持按原文件名和模式名导入，与装备列表分开',()=>{
  for(const file of ['SeasonalRank3-1.png','中军模式.png','中军.webp','rank_guide.png'])assert.equal(ForgeArt.identify(file),'rank_guide');
  for(const file of ['SeasonalRankTop0.png','冠绝一世.png','冠绝模式.webp','rank_expert.png'])assert.equal(ForgeArt.identify(file),'rank_expert');
  const png='data:image/png;base64,iVBORw0KGgo=';
  assert.deepEqual(Object.keys(ForgeArt.safePack({rank_guide:png,rank_expert:png,rank_bad:png,constructor:png})),['rank_guide','rank_expert']);
  for(const id of Object.values(ForgeArt.rankIds)){assert(!DB.items[id]);assert(!G.stock.includes(id))}
});
test('种子一致时可复盘，随机操作后满足会计恒等式',()=>{
  const random=(()=>{let x=387;return ()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296)})();
  for(let seed=1;seed<=300;seed++) {
    const s=start({seed}), t=start({seed});
    for(let i=0;i<120 && !s.over;i++) {
      const n=random(), slots=G.SLOTS.filter(i=>s.board[i]);
      let a={kind:'buy',index:Math.floor(random()*G.RULES.slots)};
      if(n<.22 && slots.length)a={kind:'sell',slot:slots[Math.floor(random()*slots.length)]};
      else if(n<.3)a={kind:'refresh'};
      else if(n<.38)a={kind:'sellAll'};
      else if(n<.43)a={kind:'move',from:slots[0],to:Math.floor(random()*G.SLOTS.length)};
      else if(n<.5)a={kind:'pin',key:DB.recipes[Math.floor(random()*DB.recipes.length)].key};
      else if(n<.55)a={kind:'auto',value:!s.auto};
      else if(n<.64)a={kind:'scroll'};
      for(const z of [s,t])act(z,a);
      assert.ok(G.valid(s),JSON.stringify(s));
      assert.equal(s.gold+G.cashable(s),t.gold+G.cashable(t));
      assert.deepEqual(s.board,t.board);assert.deepEqual(s.shop,t.shop);
    }
  }
});
test('商店提供 60 件基础物品和 43 件可进阶成品，排除中立物品、卷轴和无后续配方的商品',()=>{
  const s=start({mode:'calm'});
  assert.deepEqual(Object.values(DB.groups).flat().sort(),[...DB.base].sort());
  assert.equal(Object.keys(DB.items).length,191);
  assert.equal(G.stock.length,103);assert.equal(G.intermediates.length,43);
  assert.deepEqual([...G.stock].sort(),[...new Set(DB.recipes.flatMap(r=>r.inputs))].sort());
  assert(G.intermediates.includes('sange'));assert(!G.stock.includes('helm_of_the_dominator'));
  assert.ok(DB.lookup['helm_of_the_dominator:0']);assert.equal(G.unlockScore('sange'),10000);
  for(const id of G.stock) {
    const z=start({mode:'calm'});z.gold=10000;
    z.score=22000;
    assert.equal(act(z,{kind:'order',id}).ok,false);
    assert.ok(offer(z,id).ok,id);
    assert.equal(z.gold,10000-G.cost(id));
    assert.equal(z.board[0],id);
    assert.equal(z.score,22000);assert.equal(z.bonus,0);assert.equal(z.made,0);assert.deepEqual(z.collection,{});
    assert(act(z,{kind:'sell',slot:0}).ok);
    assert.equal(z.gold,10000-G.cost(id)+Math.round(G.cost(id)/2));
  }
  const legacy=Object.keys(DB.items).filter(id=>!DB.items[id].crafted&&!DB.uses[id].length);
  assert.equal(legacy.length,14);assert.ok(DB.base.includes('blood_grenade'));
  assert.ok(DB.base.every(id=>DB.uses[id].length));
  for(const id of [...DB.outputs,...legacy,'recipe','recipe_bracer','aegis','cheese','ward_dispenser','tango_single','madstone','book_of_the_dead'])assert.equal(act(s,{kind:'order',id}).ok,false);
  assert.equal(s.gold,3000);
  for(const id of [...DB.outputs.filter(id=>!DB.uses[id].length),...legacy,'recipe','aegis']){
    const z=start();z.score=22000;z.gold=10000;assert.equal(offer(z,id).ok,false);
  }
  for(let i=0;i<100;i++) {
    const z=start({seed:i});
    for(let j=0;j<50;j++) {
      act(z,{kind:'refresh'});
      assert.equal(z.shop.length,6);
      assert.ok(z.shop.every(id=>G.stock.includes(id)&&DB.uses[id].length>0));
    }
  }
});
test('买不起整排时不从清单兜底，出售后可以手动购买',()=>{
  const s=start({seed:9});s.gold=80;s.started=true;s.shop.fill('gloves');s.board[6]='bracer';s.forged[6]=true;
  assert(!buy(s,0).ok);assert.equal(s.gold,80);assert.equal(s.over,null);
  assert.equal(act(s,{kind:'fall'}).ok,false);
  act(s,{kind:'sell',slot:6});assert.equal(s.gold,585);
  assert(buy(s,0).ok);assert.equal(s.gold,135);assert.equal(s.board[0],'gloves');
});
test('119 条配方正序与逆序均能从商店材料合成，付费配方只在点击购买卷轴时扣款',()=>{
  const make=(s,r,reverse=false)=>{
    for(const id of reverse?[...r.inputs].reverse():r.inputs){
      if(DB.items[id].crafted)make(s,DB.byOutput[id][0],reverse);
      else assert.ok(offer(s,id).ok,id);
    }
    const avail=G.status(s,r);
    if(avail.all && avail.held)assert.ok(act(s,{kind:'stage',key:r.key}).ok,r.key);
    if(r.fee){
      const t=G.scrollOptions(s).find(o=>o.r.key===r.key);
      assert.ok(t?.ready,r.key);
      assert.ok(act(s,{kind:'scroll',key:t.r.key}).ok,r.key);
    }
  };
  for(const r of DB.recipes)for(const reverse of [false,true]){
    const s=start({mode:'calm'});s.gold=15000;s.score=22000;
    act(s,{kind:'pin',key:r.key});make(s,r,reverse);
    assert.deepEqual(s.board.filter(Boolean),[r.id],r.key);
    assert.equal(s.spent+s.fees,r.price);
    const sum=Object.entries(s.collection).reduce((n,[id,count])=>n+Math.round(DB.items[id].price*15/100)*count,0);
    assert.equal(s.gold,15000-r.price+sum);assert.equal(s.bonus,sum);
    assert.equal(s.pinned,null);
    assert.ok(!s.over);
  }
});
test('追踪配方锁住共用材料，仍可合成不相关的装备',()=>{
  const s=start();s.gold=13000;s.score=22000;
  act(s,{kind:'pin',key:'soul_booster:0'});
  for(const id of ['energy_booster','vitality_booster','circlet','gauntlets'])offer(s,id);
  assert.deepEqual(G.scrollOptions(s).map(t=>[t.r.id,t.shared]),[['bracer',false],['aeon_disk',true]]);
  act(s,{kind:'scroll',key:'bracer:0'});assert.ok(s.board.includes('bracer'));
  assert.ok(!s.board.includes('aeon_disk'));
  offer(s,'point_booster');assert.equal(s.board[0],'energy_booster');assert(!s.board.includes('soul_booster'));
  assert.ok(act(s,{kind:'forge',key:'soul_booster:0',stage:true}).ok);
  assert.ok(s.board.includes('soul_booster'));
  assert.equal(s.pinned,null);
});
test('按一次购买卷轴只付一次，费率、自动合成开关及单件升级互不干扰',()=>{
  for(const r of DB.recipes.filter(r=>r.fee))for(const auto of [true,false]){
    const s=start({auto});place(s,...r.inputs);
    const before=structuredClone(s);
    assert.equal(act(s,{kind:'forge',key:r.key}).ok,false,r.key);
    assert.deepEqual(s,before);
    const result=act(s,{kind:'scroll',key:r.key});
    assert.ok(result.ok,r.key);assert.equal(s.fees,r.fee);assert.equal(s.score,r.price);
    assert.equal(s.gold,before.gold-r.fee+Math.round(r.price*15/100));
    assert.equal(s.board[6],r.id);
    assert.equal(result.events.filter(e=>e.fee>0).length,1);
  }
  const s=start();s.gold=12000;place(s,'dagon');
  act(s,{kind:'scroll'});assert.equal(s.board[6],'dagon_2');assert.equal(s.fees,1100);
  act(s,{kind:'scroll'});assert.equal(s.board[6],'dagon_3');assert.equal(s.fees,2200);
});
test('仓库材料需明确调入，缺金或材料失效均不扣费，金额刚好时正常发奖励',()=>{
  const s=start();s.board[0]='circlet';place(s,'gauntlets');
  assert.deepEqual(G.scrollOptions(s).map(o=>[o.r.id,o.held]),[['bracer',1]]);
  let before=structuredClone(s);assert.equal(act(s,{kind:'scroll'}).ok,false);assert.deepEqual(s,before);
  act(s,{kind:'stage',key:'bracer:0'});assert.equal(s.fees,0);assert.equal(s.made,0);
  const t=G.scrollOptions(s)[0];assert.equal(t.r.id,'bracer');
  s.gold=209;before=structuredClone(s);
  assert.equal(act(s,{kind:'scroll'}).ok,false);assert.deepEqual(s,before);
  s.gold=210;assert.ok(act(s,{kind:'scroll'}).ok);
  assert.equal(s.over,null);assert.equal(s.gold,76);assert.equal(s.score,505);
  before=structuredClone(s);assert.equal(act(s,{kind:'scroll',key:t.r.key}).ok,false);assert.deepEqual(s,before);
});
test('多份卷轴优先可买和追踪目标，可明确选择另一件，不能默认动用预留材料',()=>{
  const s=start();place(s,'boots','circlet','gauntlets','mantle','gloves');
  assert.equal(G.scrollOptions(s)[0].r.id,'bracer');
  const u=structuredClone(s);act(u,{kind:'scroll',key:'null_talisman:0'});assert.ok(u.board.includes('null_talisman'));
  assert.ok(!u.board.includes('bracer'));assert.equal(u.fees,210);
  act(s,{kind:'pin',key:'null_talisman:0'});assert.equal(G.scrollOptions(s)[0].r.id,'null_talisman');
  assert.ok(G.scrollOptions(s).find(t=>t.r.id==='bracer').shared);
  const alt=structuredClone(s);
  assert.ok(act(alt,{kind:'scroll',key:'bracer:0'}).ok);assert.ok(alt.board.includes('bracer'));
  const before=structuredClone(s);
  assert.equal(act(s,{kind:'scroll'}).ok,false);assert.deepEqual(s,before);
  assert.ok(act(s,{kind:'scroll',key:'null_talisman:0'}).ok);assert.ok(s.board.includes('null_talisman'));
  const b=start();place(b,'boots','gloves');b.gold=1750;
  act(b,{kind:'pin',key:'travel_boots:0'});
  assert.equal(G.scrollOptions(b)[0].r.id,'hand_of_midas');
  assert.ok(act(b,{kind:'scroll',key:'hand_of_midas:0'}).ok);assert.ok(b.board.includes('boots'));
});
test('刷新、出售与调位都不会自动购买卷轴，十二格满时不会擅自付费救场',()=>{
  const s=start();place(s,'gauntlets','circlet');s.started=true;
  act(s,{kind:'refresh'});act(s,{kind:'move',from:6,to:9});
  assert.equal(s.fees,0);assert.equal(s.made,0);
  const t=start();t.board.fill('branches');t.board[6]='gauntlets';t.board[8]=null;
  offer(t,'circlet');assert.equal(t.over,'full');assert.equal(t.fees,0);
});
test('云端逐步重算的分数与成品包括卖掉的中间件，忽略伪造分数与非法操作',()=>{
  const opt={seed:475,difficulty:'guide',pace:'calm',auto:true};
  const s=start({...opt,mode:opt.pace});s.tape=[];
  for(const a of [
    {kind:'buy',index:0,zone:'stash'},{kind:'move',from:0,to:6},
    {kind:'scroll',key:'headdress:0'},{kind:'sellAll'},
    {kind:'pin',key:'bracer:0'},
    {kind:'buy',index:2,zone:'forge'},{kind:'buy',index:3,dest:9},{kind:'scroll',key:'bracer:0'},
    {kind:'pin',key:null},{kind:'auto',value:false},{kind:'sell',slot:6},{kind:'refresh'},{kind:'settle'}
  ])assert.ok(act(s,a).ok,a.kind);
  s.score=9999999;s.collection.rapier=7;
  assert.deepEqual(G.replay(opt,s.tape),{score:930,equipment:{headdress:1,bracer:1}});
  assert.equal(G.replay(opt,s.tape.slice(0,-1)),null);
  assert.equal(G.replay(opt,[...s.tape,[1,1]]),null);
  for(const bad of [null,{},false,[[]],[[null]],[[4,'guest']],[[0,'0']],[[1,'cheese']],[[1,'rapier']],[[10,'__proto__']],[[11,'constructor']],[[13]]])assert.equal(G.replay(opt,bad),null,JSON.stringify(bad));
});
test('冠绝模式拒绝追踪、强制配方与切换自动合成，仍可购买付费卷轴',()=>{
  const run={difficulty:'expert',seed:1105,pace:'calm',auto:false};
  const s=start(run);s.tape=[];assert.ok(s.auto);
  for(const a of [{kind:'pin',key:'bracer:0'},{kind:'forge',key:'power_treads:0'},{kind:'auto',value:false},{kind:'stage',key:'phase_boots:0'}])assert.equal(act(s,a).ok,false);
  assert.equal(s.tape.length,0);
  buy(s,0);buy(s,1);
  assert.equal(act(s,{kind:'scroll'}).ok,false);
  const alt=structuredClone(s);assert.ok(act(alt,{kind:'scroll',key:'hand_of_midas:0'}).ok);
  act(s,{kind:'scroll',key:'headdress:0'});assert.ok(s.board.includes('headdress'));act(s,{kind:'settle'});
  assert.deepEqual(G.replay(run,s.tape),{score:s.score,equipment:s.collection});
});
test('手动购买与结算可重放，伪造的旧版计时操作会被拒绝',()=>{
  for(let seed=1;seed<=75;seed++){
    const run={difficulty:seed%2?'guide':'expert',seed,pace:'calm',auto:true};
    const s=start(run);s.tape=[];buy(s,seed%6);assert.equal(s.bought,1);
    assert.ok(act(s,{kind:'settle'}).ok);
    assert.equal(G.replay(run,[s.tape[0],[12],[13]]),null);
    assert.ok(s.over);assert.deepEqual(G.replay(run,s.tape),{score:s.score,equipment:s.collection});
  }
});
