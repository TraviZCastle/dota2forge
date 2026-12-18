// 模拟断网、恢复、同机换号、卷轴分支和小屏边界。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const mock=require('./fixture.cjs');
const qa=path.resolve(__dirname,'../qa'),file=mock.file;
const issues=[],checks=[],sizes=[];
function report(t){checks.push(t);console.log(t)}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const ctx=await browser.newContext({offline:true,reducedMotion:'reduce',locale:'zh-CN',viewport:{width:1440,height:900}});
 const page=await ctx.newPage(),server=await mock.attach(page);
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>issues.push(String(e)));
 const l=q=>page.locator(q),click=async q=>l(q).first().click();
 const act=k=>click('[data-action="'+k+'"]'),home=k=>click('[data-home="'+k+'"]'),key=k=>page.keyboard.press(k);
 const wait=async q=>l(q).first().waitFor();
 const snapshot=async name=>{await page.mouse.move(0,0);await page.waitForTimeout(175);await page.screenshot({path:path.join(qa,name+'.png'),fullPage:!await l('#modal').isVisible()})};
 async function buy(id,stash=false){
   await l('.good[data-id="'+id+'"]').first().click({modifiers:stash?['Shift']:[]});
 }
 const end=async()=>{await act('pause');await act('end');await act('settle');await wait('.dialog-over')};
 const restart=async()=>{await act('pause');await act('restart');await act('newRun');await l('#modal').waitFor({state:'hidden'})};
 async function testWidths(stage){
  const points=['320x568','360x640','375x667','390x844','430x932','590x830','660x840','768x1024','640x360','667x375','732x412','844x390','896x414','950x680','951x740','1024x512','1024x768','1280x720','1366x768','1440x900','1920x1080'];
  for(const size of points){
   const [width,height]=size.split('x').map(Number);
   await page.setViewportSize({width,height});
   const metrics=await page.evaluate(()=>{
     const bad=[...document.querySelectorAll('button,.good-name,.slot-name,.form-parts,.tray,.recipe-title,.board-row,.control-line,.scroll-caption,.underbar,.score-details,.zone-head,#selection,.gear-line,.meter,.moment,.sign-field,.user-strip,.rank-mode')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+3).map(el=>el.className+' '+el.innerText.slice(0,24));
     return {w:document.body.scrollWidth,h:document.body.scrollHeight,c:document.querySelector('.dock')?.getBoundingClientRect().bottom,bad};
   });
   sizes.push([stage,size,metrics]);
   if(metrics.w>width+1 || metrics.bad.length || width>=951&&height>650&&metrics.h>height+1 || metrics.c>height+1)issues.push([stage,size,metrics]);
  }
  await page.setViewportSize({width:1440,height:900});
 }
 await page.goto(file);await testWidths('登录');
 await click('[data-op=register]');await testWidths('注册');
 await l('#account-name').fill('测试者');await l('#password').fill('my-secret-password');await l('#confirm-password').fill('my-other-password');
 await click('#sign-button');assert.match(await l('#sign-status').innerText(),/不一致/);
 await click('[data-op=login]');await mock.sign(page,'测试玩家中文长名字十九个字补齐长度');
 await testWidths('大厅');
 const difficultyNames=['中军模式','冠绝模式'];
 assert.deepEqual(await l('#difficulty strong').allTextContents(),difficultyNames);
 assert.deepEqual(await l('.rank-mode [data-level]').allTextContents(),difficultyNames);
 for(const level of ['guide','expert']){
   const buttons=l('[data-home=difficulty][data-level='+level+']');
   assert.equal(await buttons.count(),2);
   const badges=await buttons.locator('.rank-medal').evaluateAll(async(list,key)=>{
     const expected=JSON.parse(document.getElementById('art-data').textContent)['rank_'+key];
     return Promise.all(list.map(async img=>{
       await img.decode();return [img.src===expected,img.naturalWidth,img.naturalHeight,img.getBoundingClientRect().width>0];
     }));
   },level);
   assert.deepEqual(badges,[[true,256,256,true],[true,256,256,true]]);
 }
 await click('.rank-mode [data-level=expert]');
 assert.equal(await l('#difficulty [data-level=expert]').getAttribute('aria-pressed'),'true');
 await click('.rank-mode [data-level=guide]');
 assert.equal(await l('#difficulty [data-level=guide]').getAttribute('aria-pressed'),'true');
 server.nextSeed=1105;await home('start');await wait('#game');await testWidths('开局');
 assert.equal(await l('#current-level').textContent(),'中军模式');
 await act('pause');assert.match(await l('#modal').innerText(),/中军模式/);await key('Escape');
 await buy('ring_of_regen');await buy('gloves');
 for(let i=0;i<5;i++)await key('r');
 assert.equal(await l('#score').innerText(),'0');
 await click('#scroll-buy');assert.equal(await l('.scroll-option').count(),2);
 await snapshot('scroll-choice');
 await key('Escape');assert.equal(await l('#gold').innerText(),'1,875');
 await key('q');await click('[data-action=buyRecipe][data-key="headdress:0"]');
 assert.equal(await l('#score').innerText(),'425');assert.equal(await l('#gold').innerText(),'1,689');
 await key('q');assert.equal(await l('#gold').innerText(),'1,689');assert.match(await l('#toast').innerText(),/61/);
 await testWidths('缺少金币');
 await click('[data-slot="6"]');await key('q');
 await wait('#toast.show');assert.equal(await l('#gold').innerText(),'1,689');
 assert.ok(await l('#selection .tray-side').first().isVisible());await testWidths('选中成品');
 await act('sell');assert.equal(await l('#gold').innerText(),'2,114');
 report('选择卷轴先预览再扣费，快捷键购买，资金不足不扣钱，出售价格无误');
 server.nextSeed=31;await restart();await buy('circlet',true);await buy('gauntlets');
 await key('q');assert.equal(await l('#score').innerText(),'0');
 assert.match(await l('.scroll-option').innerText(),/从仓库调入/);assert.equal(await l('#gold').innerText(),'2,705');
 await click('[data-action=buyRecipe][data-key="bracer:0"]');assert.equal(await l('#score').innerText(),'505');
 await act('home');await home('logout');
 await mock.sign(page,'另一个人');
 assert.equal(await l('[data-home=resume]').count(),0);await home('logout');
 await mock.sign(page,'测试玩家中文长名字十九个字补齐长度');await home('resume');assert.equal(await l('#score').innerText(),'505');
 report('指定卷轴可调入仓库材料，同机换号不展示其他玩家进度，回到原账号能继续');
 server.failFinish=true;await end();
 await wait('#sync-state [data-action=retry]');await click('#modal [data-action=home]');
 assert.ok((await l('#lobby-note').innerText()).includes('重'));
 await home('logout');server.failFinish=false;
 await mock.sign(page,'另一个人');assert.equal(server.rows.length,0);await home('logout');
 await mock.sign(page,'测试玩家中文长名字十九个字补齐长度');
 await page.waitForFunction(()=>!!document.querySelector('.all-scores .player-name.self'));
 assert.equal(server.rows.length,1);
 await page.reload();await wait('#lobby');await wait('.player-name.self');
 assert.equal(server.rows.length,1);
 report('断网结算可补交，其他账号不会误提交，刷新页面不重复记录');
 for(let i=0;i<15;i++){
   server.rows.push({name:'同一测试名字ABC123456789',difficulty:'guide',pace:'calm',date:new Date().toISOString(),score:1255800+i,equipment:{greater_crit:3,bracer:50,power_treads:1,ultimate_scepter:22,sange:1,bfury:7,dagon:1}});
 }
 await home('reload');await wait('[data-home=next]');await testWidths('全服十行');
 await home('next');await wait('[data-home=prev]:not([disabled])');assert.equal(await l('.score-details').count(),6);
 await home('prev');await wait('[data-home=next]:not([disabled])');
 await click('[data-scope=mine]');await wait('.my-scores .score-details');assert.equal(await l('.score-details').count(),1);
 assert.equal(await l('.my-scores .player-name').count(),0);
 server.nextSeed=425;await click('#difficulty [data-level=expert]');await home('start');await wait('#game');
 assert.equal(await l('#current-level').textContent(),'冠绝模式');
 await act('help');assert.equal(await l('#modal-title').innerText(),'冠绝模式');await key('Escape');
 await buy('orb_of_frost');await buy('blight_stone');await key('b');
 assert.ok(!await l('#modal').isVisible());
 assert.equal(await l('.rec').count(),0);assert.ok(!await l('#live-stats').isHidden());
 await l('.good').nth(2).hover();await page.waitForTimeout(500);
 assert.doesNotMatch(await l('#tooltip').innerText(),/可合成|买入即合成|合成材料|动力鞋/);
 await click('[data-slot="6"]');assert.equal(await l('#selection [data-action=inspect]').count(),0);
 await key('Escape');await buy('slippers');await buy('slippers');assert.equal(await l('#score').innerText(),'880');
 await testWidths('冠绝模式');
 report('全服榜分页，冠绝模式关闭图鉴、材料提示与悬浮配方，免卷轴配方仍会合成');
 await act('home');await home('logout');
 const user='弱网测试';
 server.rows.push({name:user,difficulty:'guide',pace:'rush',date:new Date().toISOString(),score:2600,equipment:{power_treads:1}});
 server.rows.push({name:user,difficulty:'guide',pace:'calm',date:new Date().toISOString(),score:8900,equipment:{power_treads:1}});
 server.readDelay=490;
 await mock.sign(page,user);await home('start');await wait('#game');
 await page.waitForFunction(()=>document.getElementById('best').textContent==='8,900');
 assert.equal(await page.locator('#mode,.watch,#time').count(),0);
 await key('1');await act('pause');await act('end');await click('.modal-foot [data-action=close]');
 assert.equal(await l('#modal').isVisible(),false);
 report('弱网下直接开局，最高纪录按难度汇总原有两组成绩，取消结算可直接继续');
 server.readDelay=0;const attempt=[...server.byId.keys()].at(-1);
 server.rejected.add(attempt);const before=server.rows.length;
 await end();await wait('#sync-state [data-action=retry]');
 await act('newRun');await l('#modal').waitFor({state:'hidden'});await key('1');await key('q');await end();
 await page.waitForFunction(()=>document.getElementById('sync-state')?.innerText.includes('已同步'));
 assert.equal(server.rows.length,before+1);
 await click('#modal [data-action=home]');await wait('#lobby-note [data-home=retry]');
 server.rejected.clear();await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await l('#lobby-note [data-home=retry]').waitFor({state:'detached'});
 assert.equal(server.rows.length,before+2);
 report('单条待核验记录没有阻塞后续成绩，恢复网络时自动重试成功');
 fs.writeFileSync(path.join(qa,'flow-report.json'),JSON.stringify({verified:checks,issues,sizes},null,2)+'\n');
 console.log('宽度检查',sizes.length,'异常数',issues.length);
 if(issues.length)console.log(JSON.stringify(issues).slice(0,1800));
 assert.equal(issues.length,0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message+'\n'+e.stack?.split('\n').slice(-4).join('\n'));process.exitCode=1});
