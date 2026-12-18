const mock=require('./fixture.cjs');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const path=require('node:path'), {pathToFileURL}=require('node:url');
const file=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'chrome',headless:true});
 try{
  const context=await browser.newContext({reducedMotion:'reduce',locale:'zh-CN',offline:true});
  const page=await context.newPage();
  page.on('pageerror',e=>{console.error(e);process.exitCode=1});
  page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
  await mock.attach(page);await mock.enter(page,file);
  for(const res of (process.argv.length>2 ? process.argv.slice(2):['1440x900','1280x720','390x844'])){
   const [width,height]=res.split('x').map(Number);
   await page.setViewportSize({width,height});await page.waitForTimeout(240);
   console.log(res,await page.locator('body').evaluate(el=>[el.scrollWidth,el.scrollHeight,el.querySelector('.board').getBoundingClientRect().height,...[...el.querySelectorAll('button,h2,#incoming,.part>span,.guide-head,.good-name,.tray,.watch-head')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className+':'+n.innerText+'('+n.scrollWidth+' > '+n.clientWidth+')')]));
   await page.screenshot({path:path.resolve(__dirname,'../qa/'+res+'.png'),fullPage:true});
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
