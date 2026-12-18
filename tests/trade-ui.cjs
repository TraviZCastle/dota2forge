// 只访问本地构建文件。账号、旧对局和重放请求都经过离线测试接口。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mock=require('./fixture.cjs'),{chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa'),issues=[],checks=[];
const account='本地测试',key='relic.forge.v1.p.'+encodeURIComponent(account)+'.run.guide.calm';
async function verify(browser,width,height){
 const mobile=width<=950;
 const ctx=await browser.newContext({offline:true,hasTouch:mobile,isMobile:mobile,locale:'zh-CN',viewport:{width,height},reducedMotion:'reduce'});
 const p=await ctx.newPage(),server=await mock.attach(p);p.setDefaultTimeout(4400);
 p.on('pageerror',e=>issues.push(e.message));server.nextSeed=174;
 const loc=q=>p.locator(q).first(),click=q=>mobile?loc(q).tap():loc(q).click();
 const act=a=>click('[data-action="'+a+'"]'),home=a=>click('[data-home="'+a+'"]');
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const wait=q=>loc(q).waitFor({state:'visible'}),slot=i=>'[data-slot="'+i+'"]';
 const info='#trade-info',tip='#trade-tip',all='[data-action=sellAll]';
 async function settle(){
   await act('pause');await act('end');await act('settle');
   await p.waitForFunction(()=>document.querySelector('#sync-state')?.innerText.includes('已同步'));
   assert.equal(server.rows[0].score,425);assert.deepEqual(structuredClone(server.rows[0].equipment),{headdress:1});
 }
 try{
  await p.goto(mock.file);await mock.sign(p);await home('start');await wait('#game');
  assert.equal(await p.locator(tip).count(),1);
  const otherRules=()=>p.evaluate(()=>document.querySelector('#game').innerText+document.querySelector('#modal').innerText);
  assert.doesNotMatch(await otherRules(),/半价|原价|批量只卖/);
  if(mobile)await click(info);else await loc(info).hover();
  await wait(tip);await p.waitForTimeout(205);
  const rect=await loc(tip).boundingBox();assert(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width+1&&rect.y+rect.height<=height+1);
  assert.equal(await loc(info).getAttribute('aria-expanded'),'true');
  assert.equal(await loc(tip).evaluate(el=>el.textContent.replace(/\s+/g,'')),'买卖规则商店购入半价卖出自己合成原价卖出批量只卖背包里自己合成的装备');
  if(mobile){
    await click('[data-index="5"]');assert.equal((await read()).bought,0);
    assert(!await loc(tip).isVisible());await click(info);await wait(tip);await click(info);
  }else{
    await loc(tip).hover();await p.waitForTimeout(190);assert(await loc(tip).isVisible());
    await p.mouse.move(2,2);await loc(tip).waitFor({state:'hidden'});
    await loc(info).focus();await p.keyboard.press('Tab');await p.keyboard.press('Shift+Tab');await wait(tip);
    await p.keyboard.press('Escape');assert(!await loc('#modal').isVisible());
  }
  assert(!await loc(tip).isVisible());assert.equal(await loc(info).getAttribute('aria-expanded'),'false');
  await click('[data-index="0"]');
  assert.equal(await loc(all).getAttribute('aria-disabled'),'true');await loc(all).evaluate(b=>b.click());
  assert.equal((await read()).sold,0);assert.equal((await read()).gold,2575);
  await click(slot(0));await act('transfer');
  await click('[data-index="1"]');await click('#scroll-buy');
  await click('.scroll-option[data-key="headdress:0"]');
  assert.deepEqual((await read()).forged.slice(6,8),[false,true]);
  assert.equal(await loc(all).getAttribute('aria-disabled'),'false');
  assert.match(await loc(all).innerText(),/425/);assert.doesNotMatch(await loc(all).innerText(),/638/);
  assert.equal(await p.locator('#forge .done-tag').count(),2);
  assert.equal(await p.locator(slot(6)+' .purchased-tag').count(),1);
  await click(slot(6));assert.match(await loc('#tray').innerText(),/213/);
  assert.doesNotMatch(await otherRules(),/半价|原价|批量只卖/);
  await click(slot(7));await click(slot(6));assert.match(await loc('#tray').innerText(),/425/);
  await act('transfer');assert((await read()).forged[0]);
  await p.reload();await home('resume');await wait('#game');assert.equal(server.calls.includes('origins'),false);
  assert.equal(await loc(all).getAttribute('aria-disabled'),'true');assert.match(await loc(all).innerText(),/出售背包成品/);
  await loc(all).evaluate(el=>el.click());assert((await read()).forged[0]);assert.equal((await read()).gold,2214);
  await click(slot(0));await act('transfer');assert.equal(await loc(all).getAttribute('aria-disabled'),'false');
  await act('sellAll');const after=await read();
  assert.equal(after.sales,425);assert.equal(after.gold,2639);assert.equal(after.sold,1);assert.equal(after.board[7],'headdress');
  assert.equal(await loc(all).getAttribute('aria-disabled'),'true');assert.doesNotMatch(await loc(all).innerText(),/\d/);
  if(mobile){await click(slot(7));await act('sell')}
  else if(width===1366)await loc(slot(7)).click({button:'right'});
  else{
    const a=await loc(slot(7)).boundingBox(),b=await loc(all).boundingBox();
    await p.mouse.move(a.x+a.width/2,a.y+a.height/2);await p.mouse.down();
    await p.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:14});await p.mouse.up();
  }
  assert.equal((await read()).gold,2852);assert.equal((await read()).sold,2);
  await act('history');assert.doesNotMatch(await otherRules(),/半价|原价|批量只卖/);await click('#modal [data-action=close]');
  await act('help');assert.doesNotMatch(await otherRules(),/半价|原价|批量只卖/);await click('#modal [data-action=close]');
  await settle();
  if(width===1366){
    await click('#modal [data-action=home]');
    const r={id:crypto.randomUUID(),name:account,seed:174,pace:'calm',difficulty:'guide',auto:true,rule_version:6};
    const g=mock.oldRules[6],s=g.start({...r,mode:r.pace});s.runId=r.id;s.tape=[];
    server.byId.set(r.id,r);
    for(const a of [{kind:'buy',index:0},{kind:'buy',index:1},{kind:'scroll',key:'headdress:0'},{kind:'move',from:6,to:7}])assert(g.act(s,a).ok);
    await p.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,s]);
    server.failOrigins=true;await p.reload();await home('resume');
    await p.waitForFunction(()=>document.querySelector('#lobby-note')?.innerText.trim());
    assert.deepEqual(await read(),structuredClone(s));assert(!await loc('#game').isVisible());
    server.failOrigins=false;await home('resume');await wait('#game');
    assert.deepEqual((await read()).forged.slice(6,8),[true,false]);assert.equal((await read()).version,7);
    await p.reload();await home('resume');await wait('#game');assert.equal(server.calls.filter(x=>x==='origins').length,2);
    await act('sellAll');assert.equal((await read()).board[7],'headdress');assert.equal((await read()).gold,2639);
    await settle();assert.equal(server.rows.length,2);
    // 未接入账号前遗留的本机练习既无种子也无移动记录，不能向服务端请求来源。
    await click('#modal [data-action=home]');
    const anon=g.start({mode:'calm',seed:174});
    assert(g.act(anon,{kind:'buy',index:1}).ok);
    assert(g.act(anon,{kind:'scroll',key:'headdress:0'}).ok);
    await p.evaluate(v=>localStorage.setItem('relic.forge.v1.run',JSON.stringify(v)),anon);
    await p.reload();await home('legacy');await wait('#game');
    assert.match(await loc(all).innerText(),/425/);assert.equal(server.calls.filter(x=>x==='origins').length,2);
    await act('sellAll');assert.equal(await loc('#gold').innerText(),'3,064');
  }
  const result={width,height,mode:mobile?'触屏':width===1366?'右键、键盘、旧存档':'拖动',verified:true};
  checks.push(result);console.log(width+'×'+height,result.mode,'通过');
 }catch(e){console.error(width,(await p.evaluate(()=>document.body.innerText)).slice(0,130));throw e}
 finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const pair of [[1366,768],[1280,720],[320,568],[390,844],[844,390]])await verify(b,...pair);
  assert.deepEqual(issues,[]);
  fs.mkdirSync(qa,{recursive:true});fs.writeFileSync(path.join(qa,'trade-report.json'),JSON.stringify({checks,issues},null,2)+'\n');
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack.slice(0,800));process.exitCode=1});
