// 本地隔离测试，使用内存接口。覆盖浏览器权限、过期、网络重试与跨标签页退出。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),mock=require('./fixture.cjs');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa'),file=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const checks=[],issues=[],pass=label=>{console.log(label);checks.push(label)};
const account='测试熔炉',password='offline-check-1234';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const context=await browser.newContext({offline:true,locale:'zh-CN',viewport:{width:1440,height:900},reducedMotion:'reduce'});
   let server;
   async function open(noStorage=false){
     const page=await context.newPage();page.setDefaultTimeout(4500);
     page.on('pageerror',e=>issues.push(e.message.slice(0,110)));
     server=await mock.attach(page,server);
     if(noStorage)await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{get(){throw new Error('Storage denied')}}));
     await page.addInitScript(()=>{
       window.signVisible=false;
       new MutationObserver(()=>{
         const form=document.querySelector('#access');
         if(form && !form.hidden)window.signVisible=true;
       }).observe(document,{attributes:true,subtree:true,childList:true,attributeFilter:['hidden']});
     });
     await page.goto(file);
     return page;
   }
   const sign=async (p,remember=true,create=false,name=account)=>{
     if(create)await p.locator('[data-op=register]').click();
     await p.locator('#account-name').fill(name);await p.locator('#password').fill(password);
     if(create)await p.locator('#confirm-password').fill(password);
     await p.locator('#remember-me').setChecked(remember);
     await p.locator('#sign-button').click();
   };
   const lobby=async (p,user=account)=>{
     await p.locator('#lobby').waitFor();
     assert.equal(await p.locator('#signed-name').innerText(),user);
     assert.equal(await p.locator('#game').isVisible(),false);
     assert.equal(await p.locator('#access').isVisible(),false);
   };
   const logout=async p=>{await p.locator('[data-home=logout]').click();await p.locator('#sign-form').waitFor()};
   const hasMarker=p=>p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('relic.forge.remember.v1.')));
   const hasTab=p=>p.evaluate(()=>!!sessionStorage.getItem('relic.forge.account.v2'));
   const snap=async(p,name)=>{
     await p.mouse.move(1,1);await p.waitForTimeout(130);await p.screenshot({path:path.join(qa,name+'.png'),fullPage:true});
   };
   let p=await open();const check=p.getByRole('checkbox',{name:'记住我'});
   assert.equal(await check.isChecked(),false);
   await snap(p,'login');
   await p.locator('#remember-label').click();assert(await check.isChecked());await snap(p,'remember-me');
   await check.focus();await check.press('Space');assert(!await check.isChecked());
   await p.locator('[data-op=register]').click();await snap(p,'register');
   await p.setViewportSize({width:390,height:844});await snap(p,'mobile-register');
   await p.locator('[data-op=login]').click();await snap(p,'mobile-login');
   await p.locator('#remember-note').click();assert(await check.isChecked());await snap(p,'mobile-remember-me');
   pass('默认不勾选，标签、键盘和手机提示区都可以切换记住我');
   server.rejectSign=true;
   await sign(p);await p.locator('#sign-status:not(:empty)').waitFor();
   assert.equal(await hasMarker(p),false);assert.equal(await hasTab(p),false);
   server.rejectSign=false;
   await sign(p,false);await lobby(p);
   assert.equal(await hasMarker(p),false);assert.equal(await hasTab(p),true);
   await p.reload();await lobby(p);await p.close();p=await open();
   await p.locator('#sign-form').waitFor();assert(!await p.locator('#remember-me').isChecked());
   pass('失败登录不记住，未勾选只在当前标签页刷新时保持，关闭后需重新登录');
   await sign(p,true,true);await lobby(p);assert(await hasMarker(p));assert(!await hasTab(p));
   const data=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
   assert(!data.includes(password));for(const key of server.users.keys())assert(!data.includes(key));
   await p.locator('[data-pace=calm]').click();await p.locator('[data-home=start]').click();await p.locator('#game').waitFor();
   await p.keyboard.press('1');await p.close();
   const pos=server.calls.length;
   p=await open();await lobby(p);assert(!await p.evaluate(()=>window.signVisible));
   assert.equal(server.calls[pos],'me');
   assert(!server.calls.slice(pos).some(op=>['login','register','start'].includes(op)));
   await p.locator('[data-home=resume]').waitFor();
   pass('注册时勾选也能自动登录，已开局时重开会直接显示大厅与继续游戏，不闪登录框');
   const other=await open();await lobby(other);await logout(other);
   await p.locator('#sign-form').waitFor();
   assert(!await hasMarker(p));assert(!await p.locator('#remember-me').isChecked());await other.close();
   pass('退出立即清除本机记录，同一凭证的其他标签页同步退出');
   await sign(p);await lobby(p);await p.close();
   server.offlineMe=true;p=await open();await p.locator('[data-home=reconnect]').waitFor();
   assert(await hasMarker(p));await snap(p,'remember-retry');
   server.offlineMe=false;await p.locator('[data-home=reconnect]').click();await lobby(p);
   server.offlineMe=true;await p.reload();await p.locator('[data-home=reconnect]').waitFor();
   server.offlineMe=false;await p.evaluate(()=>window.dispatchEvent(new Event('online')));await lobby(p);
   pass('临时断网保留登录记录，手动重试与网络恢复后自动重试均能进入大厅');
   server.failNextMe=true;await p.reload();await p.locator('#sign-form').waitFor();
   assert.match(await p.locator('#sign-status').innerText(),/失效/);
   assert(!await hasMarker(p));assert(!await hasTab(p));
   server.failNextMe=false;await sign(p);await lobby(p);
   server.meDelay=480;const callsBefore=server.calls.length;await p.reload();await p.locator('#session-check').waitFor();
   const until=Date.now()+1600;
   while(!server.calls.slice(callsBefore).includes('me') && Date.now()<until)await p.waitForTimeout(25);
   assert(server.calls.slice(callsBefore).includes('me'));await p.locator('[data-home=switch-account]').click();
   await sign(p,false,false,'切换后玩家');await lobby(p,'切换后玩家');
   await p.waitForTimeout(600);await lobby(p,'切换后玩家');assert(!await hasMarker(p));
   await logout(p);await p.close();server.meDelay=0;
   pass('过期会话返回登录页，验证途中切换账号后旧请求不能重新登录');
   p=await open(true);await sign(p);await lobby(p);
   assert.match(await p.locator('#lobby-note').innerText(),/无法记住/);assert(!await hasMarker(p));assert(await hasTab(p));
   await logout(p);await p.close();
   pass('存储权限受限时回退到当前标签页登录，并提示本次无法记住');
   p=await open();await sign(p);await lobby(p);
   server.offlineLogout=true;await logout(p);
   await p.locator('#sign-status').filter({hasText:'本机已退出'}).waitFor();
   assert(!await hasMarker(p));assert(!await hasTab(p));await p.close();
   server.offlineLogout=false;
   const afterOfflineLogout=server.calls.length;
   p=await open();await p.locator('#sign-form').waitFor();
   assert(!server.calls.slice(afterOfflineLogout).includes('me'));
   pass('断网退出后清除本机记录，恢复网络再打开也不会自动登录');
   await sign(p);await lobby(p);
   await p.addInitScript(()=>{
     const offset=Number(sessionStorage.getItem('testDay'))*86400000,now=Date.now;
     Date.now=()=>now()+offset;
   });
   await p.evaluate(()=>sessionStorage.setItem('testDay','6'));await p.reload();await lobby(p);
   const beforeExpiry=server.calls.length;
   await p.evaluate(()=>sessionStorage.setItem('testDay','7'));await p.reload();
   await p.locator('#sign-form').waitFor();
   assert.match(await p.locator('#sign-status').innerText(),/失效/);
   assert(!await hasMarker(p));assert(!await hasTab(p));
   assert(!server.calls.slice(beforeExpiry).includes('me'));await p.close();
   pass('模拟六天后仍能自动登录，满七天后本机主动清除会话，期间重开不会续期');
   assert.deepEqual(issues,[]);
   fs.writeFileSync(path.join(qa,'remember-report.json'),JSON.stringify({source:'本地 HTML 与内存接口',browser:browser.version(),verified:checks,issues},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message?.slice(0,470),e.stack?.split('\n').at(-1));process.exitCode=1});
