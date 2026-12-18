// 页面级旧局交接与刷新余额边界。只使用隔离的临时浏览器和内存接口。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const vm=require('node:vm');
const mock=require('./fixture.cjs'),{chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa');
const old=vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../cloud/engine-v1.js'),'utf8')+'\nglobalThis.ForgeGame',{ForgeDB});
const issues=[],verified=[];
function pass(label){verified.push(label);console.log(label)}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({offline:true,locale:'zh-CN',viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const p=await context.newPage(),server=await mock.attach(p);p.setDefaultTimeout(5500);
  p.on('pageerror',e=>issues.push(e.message));
  const loc=s=>p.locator(s),click=s=>loc(s).first().click(),act=x=>click('[data-action='+x+']'),home=x=>click('[data-home='+x+']');
  const buy=async id=>click('.good[data-id="'+id+'"]');
  const roll=async n=>{for(let i=0;i<n;i++)await p.keyboard.press('r')};
  const restart=async seed=>{server.nextSeed=seed;await act('newRun');await loc('#modal').waitFor({state:'hidden'})};
  const snap=async name=>{await p.mouse.move(0,0);await p.waitForTimeout(200);await p.screenshot({path:path.join(qa,name+'.png')})};
  const settle=async()=>{await act('pause');await act('end');await act('settle')};
  const synced=async()=>{await p.waitForFunction(()=>document.getElementById('sync-state')?.innerText.includes('已同步'))};
  const key='relic.forge.v1.p.'+encodeURIComponent('本地测试')+'.run.guide.calm';
  const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const r={id:crypto.randomUUID(),seed:12878,name:'本地测试',pace:'calm',difficulty:'guide',rule_version:1,auto:true};
  server.byId.set(r.id,r);
  const pre=old.start({...r,mode:'calm'});pre.runId=r.id;pre.tape=[];
  for(const a of [{kind:'buy',index:0},{kind:'buy',index:1},{kind:'buy',index:2},{kind:'sellAll'},{kind:'refresh'},
    {kind:'order',id:'circlet'},{kind:'order',id:'gauntlets'},{kind:'scroll'},{kind:'order',id:'branches'},{kind:'sell',slot:6}]){
    assert(old.act(pre,a).ok);
  }
  assert.equal(pre.gold,2608);
  await p.goto(mock.file);
  await p.evaluate(([k,s])=>localStorage.setItem(k,JSON.stringify(s)),[key,pre]);
  await mock.sign(p);await home('resume');await loc('#game').waitFor();
  const carried=await read();
  assert(carried.shop.every(id=>ForgeGame.unlockScore(id)<=carried.score));
  for(let i=0;i<5;i++)if(ForgeGame.unlockScore(pre.shop[i])<=carried.score)assert.equal(carried.shop[i],pre.shop[i]);assert.deepEqual(carried.board,[...pre.board.slice(0,5),null,...pre.board.slice(5),null]);assert.equal(carried.shop.length,6);
  assert.equal(carried.gold,2609);assert.equal(carried.refreshSpent,50);
  assert.equal(carried.bonus,191);assert.equal(carried.sales,1428);
  await p.keyboard.press('r');assert.equal(await loc('#gold').innerText(),'2,509');
  await p.reload();await home('resume');await loc('#game').waitFor();
  assert.equal((await read()).tape.filter(a=>a[0]===19).length,1);
  await act('history');const text=await loc('#modal').innerText();
  assert.match(text,/刷新开销\s*−150/);assert.match(text,/奖励 \+51/);
  assert.doesNotMatch(text,/\d\.\d/);await snap('integer-gold-history');
  await click('#modal [data-action=close]');await settle();await synced();assert.equal(server.rows[0].score,1905);
  pass('旧局保留已解锁货架、装备和历史刷新费。续玩和重载后仅升级一次，明细及核分一致');
  await restart(114408);await buy('gloves');await roll(25);const low=await read();assert.equal(low.gold,50);
  await click('#roll');assert.match(await loc('#toast').innerText(),/100/);await p.keyboard.press('r');
  const still=await read();assert.deepEqual(low.shop,still.shop);assert.equal(low.rng,still.rng);
  assert.equal(still.gold,50);assert.equal(still.refreshSpent,2500);
  pass('余额 50 金时，点击和快捷键刷新均提示需要 100 金，货架、随机数和余额均不变');
  await settle();await synced();await restart(579);await buy('quelling_blade');await roll(28);assert.equal((await read()).gold,100);
  assert.match(await loc('#roll').getAttribute('title'),/金币归零/);
  await click('#roll');await synced();assert.equal(await loc('#gold').innerText(),'0');
  assert.match(await loc('#modal').innerText(),/资金耗尽/);
  await click('#modal [data-action=history]');assert.match(await loc('#modal').innerText(),/刷新开销\s*−2,900/);assert.match(await loc('.log-row').first().innerText(),/刷新商店\s*−100 金/);
  assert.equal(server.rows.length,3);assert.deepEqual(issues,[]);
  pass('余额 100 金时可刷新，扣费后按金币归零结算，交易明细记录 100 金且仅入榜一次');
  await click('#modal [data-action=back]');await restart(65);
  await p.keyboard.press('1');await roll(28);
  assert.equal((await read()).gold,150);
  assert.match(await loc('#roll.at-risk').getAttribute('title'),/卡死/);
  await click('#roll');await synced();
  assert.match(await loc('#modal').innerText(),/卡死/);assert.equal(await loc('#gold').innerText(),'50');
  assert.equal(server.rows.length,4);await snap('over-stuck');
  pass('卡死时仍有 50 金且仓库里有原料，系统扣除刷新费后立即结算并写入唯一记录');
  await click('#modal [data-action=home]');server.nextSeed=65;await home('start');
  await loc('#game').waitFor();await buy('blood_grenade');await roll(28);
  assert.equal(await loc('#watch,#time,#mode,.incoming-tag').count(),0);
  assert.equal((await read()).bought,1);await snap('stock-pause');
  for(const [width,height] of [[320,568],[390,844],[667,375],[768,1024],[1024,512],[1280,720]]){
    await p.setViewportSize({width,height});
    const intact=await loc('#roll.at-risk').evaluate(b=>{
      const header=b.closest('.zone-head'),r=b.getBoundingClientRect();
      return b.scrollWidth<=b.clientWidth+1&&b.scrollHeight<=b.clientHeight+1&&header.scrollWidth<=header.clientWidth+2&&r.right<=innerWidth;
    });
    assert.ok(intact,'刷新警告在 '+width+' 像素宽的窗口溢出');
  }
  await act('refresh');await synced();assert.match(await loc('#modal').innerText(),/卡死/);
  assert.equal(server.rows.length,5);
  pass('只允许手动入手，六种窗口尺寸都能看到刷新结算预警');
  await click('#modal [data-action=home]');server.nextSeed=2;await home('start');
  await loc('#game').waitFor();await roll(29);const beforeHover=await read();
  assert.equal(beforeHover.gold,100);
  await loc('.good[data-id=blood_grenade]').hover();await loc('#tooltip').waitFor();
  assert.match(await loc('#tooltip').innerText(),/购买后会卡死/);assert.doesNotMatch(await loc('#tooltip').innerText(),/金币归零/);
  assert.deepEqual(await read(),beforeHover);
  await buy('blood_grenade');await synced();assert.match(await loc('#modal').innerText(),/卡死/);
  assert.equal(await loc('#gold').innerText(),'50');assert.equal(server.rows.length,6);
  pass('同样剩 100 金时，刷新提示金币归零，买血腥榴弹提示卡死，预览不改货架和存档');
  // 不改存档，在浏览器中按六格真实价格连续游玩，经过所有积分门槛。
  await restart(1);
  const {play}=require('./stock-play.cjs');
  const high=play({seed:1,pace:'calm',auto:true,difficulty:'guide'},87);
  let band=0;
  await p.evaluate(()=>{
    window.marks=[];
    new MutationObserver(list=>{
      for(const update of list)for(const child of update.addedNodes)if(child.matches?.('.milestone-label'))marks.push(child.textContent);
    }).observe(document.getElementById('milestone'),{childList:true});
  });
  const expectedRun=ForgeGame.start({seed:1,mode:'calm',difficulty:'guide',auto:true});expectedRun.tape=[];
  for(const a of high.commands){
    assert.ok(ForgeGame.act(expectedRun,a).ok);
    if(a.kind==='refresh')await roll(1);
    else if(a.kind==='buy')await p.keyboard.press((a.zone==='forge'?'Shift+':'')+(a.index+1));
    else if(a.kind==='sellAll')await act('sellAll');
    else if(a.kind==='scroll'){
       await p.keyboard.press('q');
       if(await loc('#modal').isVisible())await click('[data-action=buyRecipe][data-key="'+a.key+'"]');
     }
    else assert.fail('未知操作');
    const state=await read(),i=Math.floor(state.score/10000);
    for(const k of ['gold','spent','fees','sales','refreshSpent','bonus','score','shop','board','forged'])assert.deepEqual(state[k],expectedRun[k],k);
    const earned=Object.entries(state.collection).reduce((n,[id,qty])=>n+qty*Math.round(ForgeGame.cost(id)*15/100),0);
    assert.equal(state.bonus,earned);
    assert.equal(state.gold,3000+earned+state.sales-state.spent-state.fees-state.refreshSpent);
    assert.ok(state.shop.every(id=>ForgeGame.unlockScore(id)<=state.score));
    if(i===band)continue;
    assert.equal(i,band+1);band=i;
    await loc('.milestone-label').filter({hasText:'达成 '+(i*10)+',000 分'}).waitFor();
    assert.equal(await loc('.confetti').count(),0,'减少动态效果时只显示文字');
    await act('store');assert.equal(await loc('.stock-good:not(.locked)').count(),103);
    assert.equal(await loc('.tier-step,#stock-level').count(),0);
    assert.doesNotMatch(await loc('#modal').innerText(),/%|概率|下一档/);
    await click('#modal [data-action=close]');
  }
  assert.equal(band,12);assert.equal(high.s.score,122270);assert.equal(high.s.gold,14154);
  assert.equal(await loc('#score').innerText(),'122,270');
  assert.deepEqual(await loc('.good').evaluateAll(tiles=>tiles.map(b=>b.dataset.id)),high.s.shop);
  assert.ok(high.s.shop.some(id=>ForgeGame.cost(id)<500));
  assert.ok(high.s.shop.some(id=>ForgeGame.cost(id)>=2000));
  await p.waitForTimeout(1400);await snap('stock-unlocked');
  assert.deepEqual(await p.evaluate(()=>window.marks),Array.from({length:12},(_,i)=>'达成 '+(i+1)*10+',000 分'));
  assert.equal(await loc('#milestone').textContent(),'');
  await p.reload();await home('resume');await loc('#game').waitFor();
  assert.equal(await loc('#milestone').textContent(),'');
  assert.equal(await loc('#gold').innerText(),high.s.gold.toLocaleString('en-US'));
  await settle();await synced();
  assert.equal(server.rows.length,7);assert.equal(server.rows[0].score,high.s.score);
  assert.deepEqual(server.rows[0].equipment,high.s.collection);
  pass('从开局实际操作到 122,270 分，每过一万分仅出现一次提示，超过十万分也继续提示。界面不显示概率，重载不重复提示，结算一致');
  // 从真正的第三版快照生成浏览器存档，续玩后再次合成同名装备。
  await click('#modal [data-action=home]');
  const v3=mock.oldRules[3],legacy={...r,id:crypto.randomUUID(),rule_version:3,seed:3477};
  server.byId.set(legacy.id,legacy);
  const prior=v3.start({...legacy,mode:'calm'});prior.runId=legacy.id;prior.tape=[];
  for(const id of ['circlet','gauntlets'])assert.ok(v3.act(prior,{kind:'buy',index:prior.shop.indexOf(id)}).ok);
  assert.ok(v3.act(prior,{kind:'scroll'}).ok);assert.ok(v3.act(prior,{kind:'sellAll'}).ok);
  await p.evaluate(([key,prior])=>localStorage.setItem(key,JSON.stringify(prior)),[key,prior]);
  await p.reload();await home('resume');await loc('#game').waitFor();
  assert.equal(await loc('#gold').innerText(),'3,061');assert.match(await loc('#bonus-label').innerText(),/15%/);
  await buy('circlet');await buy('gauntlets');await p.keyboard.press('q');await click('.scroll-option[data-key="bracer:0"]');await act('sellAll');
  assert.equal(await loc('#gold').innerText(),'3,137');assert.equal(await loc('#score').innerText(),'1,010');
  await p.reload();await home('resume');await loc('#game').waitFor();
  assert.equal((await read()).bonus,137);assert.equal((await read()).tape.filter(a=>a[0]===19).length,1);
  await act('history');const hist=await loc('#modal').innerText();
  assert.ok(hist.includes('奖励 +61')&&hist.includes('奖励 +76'));
  await snap('mixed-bonus');await click('#modal [data-action=close]');
  await settle();await synced();assert.equal(server.rows.length,8);
  assert.deepEqual(structuredClone(server.rows[0].equipment),{bracer:2});assert.equal(server.rows[0].score,1010);
  pass('旧版护腕奖励 61 金，续玩后合成第二个护腕奖励 76 金，重载与结算合计 1,010 分');
  assert.deepEqual(issues,[]);
  fs.writeFileSync(path.join(qa,'shop-ui-report.json'),JSON.stringify({browser:browser.version(),verified,issues},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack?.slice(0,800));process.exitCode=1});
