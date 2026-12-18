// 浏览器只打开本地版本，成绩和不同账号都来自隔离的内存接口。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mock=require('./fixture.cjs'),{chromium}=require('../tools/dev-deps.cjs')('playwright');
const directory=path.resolve(__dirname,'../qa/achievements'),issues=[],checks=[];
fs.mkdirSync(directory,{recursive:true});
function passed(note){checks.push(note);console.log(note)}
const A='玩家甲',B='玩家乙';
function seedRows(server){
  let i=0;
  function put(name,difficulty,score,equipment){
    i++;
    server.rows.push({id:'r'+i,name,difficulty,score,equipment,date:new Date(1766000000000+i*1000).toISOString()});
  }
  for(let n=0;n<10;n++)put(A,'guide',5000+n,{bfury:n+1,bracer:1});
  put(A,'guide',1500,{arcane_boots:1});
  put(A,'expert',3000,{bracer:2,power_treads:1});
  put(B,'guide',19000,{rapier:3});
}
async function check(b,width,height){
  const mobile=width<950;
  const ctx=await b.newContext({offline:true,locale:'zh-CN',viewport:{width,height},reducedMotion:'reduce',hasTouch:mobile,isMobile:mobile});
  const p=await ctx.newPage();p.setDefaultTimeout(4500);p.on('pageerror',e=>issues.push(e.message));
  const server=await mock.attach(p);seedRows(server);
  const l=q=>p.locator(q).first(),click=q=>mobile?l(q).tap():l(q).click(),home=a=>click('[data-home="'+a+'"]');
  const tab=()=>click('[data-scope=achievements]'),filter=f=>click('[data-home=collection-filter][data-filter='+f+']');
  const visible=()=>p.locator('.achievement-item:visible').count(),item=id=>'.achievement-item[data-item="'+id+'"]';
  const active=async()=>p.locator('.achievement-item.unlocked').evaluateAll(nodes=>nodes.map(n=>n.dataset.item).sort());
  const ready=async count=>p.waitForFunction(n=>document.querySelectorAll('.achievement-item.unlocked').length===n&&
    !document.getElementById('achievement-status').textContent.includes('正在同步')&&document.getElementById('achievement-bar').value===n,count);
  const snap=stage=>p.screenshot({path:path.join(directory,stage+'-'+width+'.png'),fullPage:true,animations:'disabled'});
  try{
    await p.goto(mock.file);await mock.sign(p,A);
    await click('[data-scope=mine]');await l('.my-scores .score-details').waitFor();
    assert.equal(await p.locator('.my-scores .score-details').count(),10);
    assert.equal(await p.locator('.my-scores').getByText('奥术鞋',{exact:false}).count(),0);
    await tab();await ready(4);
    const ids=['arcane_boots','bfury','bracer','power_treads'];
    assert.deepEqual(await active(),ids);assert.equal(await visible(),117);
    assert.equal(await l('#achievement-bar').getAttribute('max'),'117');
    assert.equal(await p.locator('.achievement-item .art img').count(),117);
    assert.equal(await p.locator('.achievement-item.locked').count(),113);
    assert.equal(await p.locator('.achievement-item[data-item=power_treads]').count(),1);
    await filter('unlocked');assert.equal(await visible(),4);await snap('unlocked');
    await l('#achievement-query').fill('秘法鞋');assert.equal(await visible(),1);
    await click(item('arcane_boots'));await click('.up-chip[data-detail=guardian_greaves]');
    await click('.parts-list [data-detail=mekansm]');assert.equal(await l('.detail-title h3').innerText(),'梅肯斯姆');
    assert.equal(await p.locator('#modal [data-action=pin],#modal [data-action=scroll],#modal [data-action=doForge]').count(),0);
    await p.keyboard.press('Escape');assert.equal(await l('.detail-title h3').innerText(),'卫士胫甲');
    await click('#modal [data-action=close]');assert.equal(await l('#achievement-query').inputValue(),'秘法鞋');
    await filter('locked');assert(await l('#achievement-empty').isVisible());
    await l('#achievement-query').fill('');assert.equal(await visible(),113);
    await filter('all');await click(item('power_treads'));await click('.variants [data-key="power_treads:2"]');
    assert.match(await l('.parts-list').innerText(),/法师长袍/);await click('#modal [data-action=close]');
    await click('#difficulty [data-level=expert]');await ready(4);assert.deepEqual(await active(),ids);
    await click('#difficulty [data-level=guide]');await ready(4);
    await click('[data-scope=all]');await l('.all-scores').waitFor();await home('next');await l('.all-scores').waitFor();
    await tab();await ready(4);assert.deepEqual(await active(),ids);
    if(!mobile)passed('个人前十以外和两种难度的装备都能点亮，同名去重，筛选、搜索、分支与逐级查看可用');
    server.nextSeed=174;await home('start');await l('#game').waitFor();
    await click('.good[data-index="0"]');await click('#game [data-action=home]');await ready(4);
    assert(!((await active()).includes('headdress')));
    await home('resume');await l('#game').waitFor();
    await click('.good[data-index="1"]');await click('#scroll-buy');
    await click('.scroll-option[data-key="headdress:0"]');await click('[data-action=sellAll]');
    await click('#game [data-action=home]');await ready(5);
    assert((await active()).includes('headdress'));
    await p.reload();await l('#lobby').waitFor();await tab();await ready(5);
    await home('resume');await l('#game').waitFor();
    await click('[data-action=pause]');await click('#modal [data-action=end]');await click('#modal [data-action=settle]');
    await p.waitForFunction(()=>document.getElementById('sync-state')?.textContent.includes('已同步'));
    await click('#modal [data-action=home]');await ready(5);
    await click(item('headdress'));await click('#modal [data-action=close]');
    assert(!await l('#modal').isVisible());
    if(!mobile)passed('直接购买不点亮，亲手合成后立刻点亮，卖出、保存、重载及结算后保持去重');
    await home('logout');await l('#access').waitFor();assert.equal(await p.locator('.achievement-item').count(),0);
    await mock.sign(p,B);await tab();await ready(1);assert.deepEqual(await active(),['rapier']);
    server.failAchievements=true;await home('reload');await ready(1);assert.match(await l('#achievement-status').innerText(),/本机/);
    server.failAchievements=false;await home('reload');await ready(1);assert.equal(await l('#achievement-status').innerText(),'');
    server.readDelay=250;await home('reload');await home('logout');await l('#access').waitFor();
    server.readDelay=0;await mock.sign(p,'新玩家');await tab();await ready(0);
    await p.waitForTimeout(290);assert.deepEqual(await active(),[]);await filter('unlocked');
    assert(await l('#achievement-empty').isVisible());await filter('all');
    server.rows.push({name:'新玩家',id:'all',score:300000,difficulty:'guide',date:new Date().toISOString(),equipment:Object.fromEntries(ForgeDB.outputs.map(id=>[id,1]))});
    await home('reload');await ready(117);await filter('locked');assert.match(await l('#achievement-empty').innerText(),/全部/);
    await home('logout');await l('#access').waitFor();server.oldAchievements=true;
    await mock.sign(p,A);await tab();await ready(5);assert.match(await l('#achievement-status').innerText(),/前十/);
    if(!mobile)passed('账号切换、延迟返回、断网重试、旧接口、空收藏与全部集齐均有独立状态');
    passed(width+' × '+height+' 大厅成就流程通过');
  }catch(e){await snap('fail');throw e}
  finally{await ctx.close()}
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   await check(b,1366,768);await check(b,390,844);
   assert.deepEqual(issues,[]);
   fs.writeFileSync(path.join(directory,'browser.json'),JSON.stringify({checks,issues},null,2)+'\n');
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack?.slice(0,1000));process.exitCode=1});
