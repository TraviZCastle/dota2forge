// 用正常开局买齐奥术鞋，验证指引和详情页。断网运行，所有账号操作由本地接口接收。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mock=require('./fixture.cjs'),{chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.join(__dirname,'../qa/guide-navigation');
fs.mkdirSync(qa,{recursive:true});
const checks=[],issues=[];
async function check(browser,width,height){
  const touch=width<=950;
  const ctx=await browser.newContext({offline:true,locale:'zh-CN',isMobile:touch,hasTouch:touch,
    reducedMotion:'reduce',viewport:{width,height}});
  const p=await ctx.newPage(),server=await mock.attach(p);
  server.nextSeed=1255;p.setDefaultTimeout(4800);
  p.on('pageerror',e=>issues.push(e.message));
  const l=selector=>p.locator(selector).first();
  const click=selector=>touch?l(selector).tap():l(selector).click();
  const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith('.run.guide.calm')))));
  const title=async text=>assert.equal(await l('.detail-title h3').innerText(),text);
  const back=()=>click('#modal [data-action=back]');
  const close=()=>click('#modal [data-action=close]');
  const scroll=()=>l('#modal').evaluate(el=>el.scrollTop);
  const shot=async name=>{
    if([390,1366].includes(width)){
      await p.mouse.move(0,0);
      await p.screenshot({path:path.join(qa,name+'-'+width+'.png'),animations:'disabled'});
    }
  };
  try{
    await mock.enter(p,mock.file);
    for(const id of ['boots','wizard_hat','ring_of_basilius'])await click('.good[data-id='+id+']');
    await click('#scroll-buy');await click('.scroll-option[data-key="arcane_boots:0"]');
    const initial=await read();
    assert.equal(initial.board[6],'arcane_boots');
    assert.equal(initial.score,1500);
    const list=await p.locator('#recommendations .item-line').evaluateAll(els=>els.map(el=>el.dataset.recipe));
    assert.equal(list.length,5);
    assert.deepEqual(list,ForgeGame.ranked(initial).slice(0,5).map(t=>t.r.key));
    assert.deepEqual(list.slice(0,2),['orb_of_corrosion:0','guardian_greaves:0']);
    const row='#recommendations .rec:has([data-recipe="guardian_greaves:0"])';
    assert.equal(await l(row+' .recipe-desc').textContent(),'材料未齐');
    assert.equal(await l(row+' .part.forge').getAttribute('title'),'奥术鞋 · 背包');
    assert.equal(await l(row+' .part.missing').getAttribute('title'),'梅肯斯姆 · 暂缺');
    await click('#forge [data-id=arcane_boots]');await click('#selection [data-action=inspect]');
    await title('奥术鞋');await shot('arcane');
    await click('.up-chip[data-detail=guardian_greaves]');await title('卫士胫甲');
    assert.deepEqual(await p.locator('.parts-list .part-name').allTextContents(),['奥术鞋','梅肯斯姆']);
    await shot('greaves');
    await click('.parts-list [data-detail=mekansm] .where');await title('梅肯斯姆');
    assert.deepEqual(await p.locator('.parts-list .part-name').allTextContents(),['恢复头巾','锁子甲']);
    await shot('mekansm');
    await click('.parts-list [data-detail=headdress] .price-tag');await title('恢复头巾');
    await click('.parts-list [data-detail=ring_of_regen]');await title('回复戒指');
    await back();await title('恢复头巾');
    await p.keyboard.press('Escape');await title('梅肯斯姆');
    await back();await title('卫士胫甲');
    await click('.shopping-list summary');
    const more='.shopping-row[data-detail=chainmail]';
    await l(more).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const pos=await scroll();
    await click(more);await title('锁子甲');await back();await title('卫士胫甲');
    assert(await l('.shopping-list').evaluate(el=>el.open));
    assert(Math.abs(await scroll()-pos)<2);
    await back();await title('奥术鞋');await close();
    await click(row+' .part.missing');await title('梅肯斯姆');await close();
    await click('#expand-guide');
    assert.equal(await p.locator('.guide-grid .rec').count(),ForgeGame.ranked(initial).length);
    await click('.guide-grid [data-recipe="guardian_greaves:0"]');await title('卫士胫甲');
    await back();await click('#modal [data-filter=shop]');
    assert.equal(await p.locator('.guide-grid .part.missing').count(),0);
    await click('.guide-grid [data-recipe="headdress:0"]');await title('恢复头巾');await back();
    assert.equal(await l('#modal [data-filter=shop]').getAttribute('aria-pressed'),'true');
    await close();
    await click('[data-action=book]');await l('#query').fill('秘法鞋');
    await click('#catalog [data-detail=arcane_boots]');await title('奥术鞋');
    await back();assert.equal(await l('#query').inputValue(),'秘法鞋');await close();
    await click('[data-action=store]');await l('#shop-query').fill('法师长袍');
    await click('#stock-info [data-detail=robe]');await title('法师长袍');
    await click('.up-chip[data-detail=power_treads]');await title('动力鞋');
    assert.equal(await l('.variants [aria-pressed=true]').innerText(),'智力');
    await back();await back();assert.equal(await l('#shop-query').inputValue(),'法师长袍');
    await close();
    assert.deepEqual(await read(),initial);
    assert.equal(server.rows.length,0);
    checks.push({width,height,defaults:list,expanded:ForgeGame.ranked(initial).length,score:initial.score});
    console.log(width,height,'通过');
  }catch(e){
    await p.screenshot({path:path.join(qa,'nav-error-'+width+'.png')});
    throw e;
  }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const [w,h] of [[1366,768],[390,844],[320,568],[844,390]])await check(browser,w,h);
  assert.deepEqual(issues,[]);
  fs.writeFileSync(path.join(qa,'navigation.json'),JSON.stringify({checks,issues},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack?.slice(0,970));process.exitCode=1});
