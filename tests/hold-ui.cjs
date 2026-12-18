// 在实际打包页面上发送鼠标和触屏输入，确认按住图标只查看、松手不购买。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mock=require('./fixture.cjs');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa'),file=mock.file;
const verified=[],issues=[];
const scenarios=[
  ['desktop',31,1366,768],['touch',31,320,568],['multiple',66480,390,844],
  ['stock',824,390,844],['expert',31,390,844]
];
async function check(browser,[name,seed,width,height]){
 const mobile=name!=='desktop',expert=name==='expert';
 const context=await browser.newContext({offline:true,reducedMotion:'reduce',hasTouch:mobile,isMobile:mobile,locale:'zh-CN',viewport:{width,height}});
 const page=await context.newPage();page.setDefaultTimeout(4500);
 const touch=mobile?await context.newCDPSession(page):null;
 page.on('pageerror',e=>issues.push(String(e)));
 const server=await mock.attach(page);server.nextSeed=seed;
 const el=q=>page.locator(q).first(),click=q=>mobile?el(q).tap():el(q).click();
 const key=k=>page.keyboard.press(k),action=a=>click('[data-action="'+a+'"]');
 const close=async()=>{await click('#modal [data-action=close]');await el('#modal').waitFor({state:'hidden'})};
 const read=()=>page.evaluate(mode=>{
   const state=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith('.run.'+mode+'.calm'))));
   return state;
 },expert?'expert':'guide');
 const snap=async stage=>page.screenshot({path:path.join(qa,'hold-'+stage+'.png')});
 const dispatch=(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y,id:1}]});
 async function hold(selector,dx=0,cancel=false){
   const target=el(selector);
   await target.scrollIntoViewIfNeeded();await page.waitForTimeout(75);
   const r=await target.boundingBox();assert(r&&r.width>10&&r.height>10,selector);
   const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
   if(mobile)await dispatch('touchStart',x,y);
   else{await page.mouse.move(x,y);await page.mouse.down()}
   if(dx){
     if(mobile)await dispatch('touchMove',x+dx,y);
     else await page.mouse.move(x+dx,y);
   }
   if(cancel)await dispatch('touchCancel');
   await page.waitForTimeout(560);
   if(!cancel){if(mobile)await dispatch('touchEnd');else await page.mouse.up()}
   await page.waitForTimeout(85);
 }
 async function parts(root){
   const rows=await page.locator(root+' .rec').evaluateAll(els=>els.map(row=>({
     key:row.querySelector('.item-line').dataset.recipe,
     inputs:[...row.querySelectorAll('.form-parts .part')].map(n=>n.dataset.detail),
     plus:row.querySelectorAll('.form-parts .plus').length,
     extras:row.querySelectorAll('.form-parts>:not(.part,.plus),.scroll-part,.scroll-art').length
   })));
   assert(rows.length>0,root);
   for(const row of rows){
     assert.deepEqual(row.inputs,ForgeDB.lookup[row.key].inputs);
     assert.equal(row.plus,row.inputs.length-1);assert.equal(row.extras,0);
   }
 }
 async function line(){
   assert(!await el('#selection').isVisible());
   assert.equal(await el('#selection').textContent(),'');
   const state=await el('#scroll-buy').evaluate(button=>{
     const label=button.querySelector('.scroll-caption');
     const b=button.getBoundingClientRect(),t=label.getBoundingClientRect();
     return {label:label.innerText,small:button.querySelectorAll('small,br').length,
       height:Math.round(t.height/parseFloat(getComputedStyle(label).lineHeight)),
       center:Math.abs((t.top+t.bottom-b.top-b.bottom)/2)<2,
       fits:button.scrollWidth<=button.clientWidth+2};
   });
   assert.deepEqual(state,{label:'购买卷轴',small:0,height:1,center:true,fits:true});
 }
 try{
   await page.goto(file);await mock.sign(page);
   if(expert)await click('#difficulty [data-level=expert]');
   await click('[data-home=start]');await el('#game').waitFor();
   const before=await read();
   await line();
   if(!expert)await parts('#recommendations');
   if(name==='stock'){
     const item='#shop .good[data-id=headdress]';
     await hold(item+' .art');
     assert.equal(await el('#modal-title').innerText(),'合成配方');
     assert.equal(await el('.detail-title h3').innerText(),'恢复头巾');
     assert.equal(await page.locator('.parts-list .part-line').count(),1);
     assert.doesNotMatch(await el('.explain-box').innerText(),/直购不计分|原价|半价|回收/);
     await close();assert.deepEqual(await read(),before);
     await action('store');
     assert.equal(await el('#stock-count').innerText(),'103 件');
     assert.equal(await page.locator('.store-group').last().locator('.stock-good').count(),43);
     assert.equal(await page.locator('[data-stock=helm_of_the_dominator]').count(),0);
     await el('#shop-query').fill('散花');assert.equal(await page.locator('.stock-good').count(),1);
     assert.match(await el('#stock-info').innerText(),/散华/);
     assert.match(await el('#stock-info').innerText(),/10,000 分解锁/);
     await click('[data-stock=sange]');assert.deepEqual(await read(),before);
     await hold('[data-stock=sange] .art');
     assert.equal(await el('.detail-title h3').innerText(),'散华');
     assert.equal(await page.locator('.parts-list .part-line').count(),2);
     await snap('sange');await close();assert.deepEqual(await read(),before);
     await click(item);
     const bought=await read();
     assert.equal(bought.gold,2575);assert.equal(bought.score,0);assert.equal(bought.bonus,0);
     assert.deepEqual(bought.collection,{});assert.equal(bought.board[0],'headdress');
     await hold('#stash .slot.filled .art');
     assert.equal(await el('.detail-title h3').innerText(),'恢复头巾');await close();
     assert.deepEqual(await read(),bought);
     assert.equal(await el('[data-action="sellAll"]').getAttribute('aria-disabled'),'true');
     await click('#stash .slot.filled');await action('sell');assert.equal((await read()).gold,2788);
     await hold('#recommendations .item-line .art');
     assert.equal(await el('#modal-title').innerText(),'合成配方');await close();
     verified.push('手机长按在售和持有的成品只看配方，全商品清单只读，散花可搜到散华，购买恢复头巾不加分，批量出售不可用，单卖回收 213 金');
   }else if(name==='multiple'){
     for(const i of [3,0,5])await click('.good[data-index="'+i+'"]');
     const ready=await read();await line();await hold('#scroll-buy .scroll-art');
     assert.equal(await page.locator('.scroll-option').count(),2);assert.deepEqual(await read(),ready);
     const option='.scroll-option[data-key="falcon_blade:0"]';
     await hold(option+' .art');
     assert.equal(await el('.detail-title h3').innerText(),'猎鹰战刃');
     assert.equal(await page.locator('.parts-list .part-line').count(),3);
     assert.deepEqual(await read(),ready);await snap('falcon');
     await click('#modal [data-action=back]');assert.equal(await page.locator('.scroll-option').count(),2);
     await click(option);assert.equal((await read()).score,1125);assert.equal((await read()).fees,250);
     verified.push('手机长按多配方入口和猎鹰战刃图标只预览，返回后点选只扣一次卷轴费');
   }else{
     if(expert){
       await hold('#shop .good .art');assert.deepEqual(await read(),before);
       assert(!await el('#modal').isVisible());assert(!await el('#recommendations').isVisible());
     }else{
       await hold('#scroll-buy .scroll-art');
       await parts('.guide-grid');await close();assert.deepEqual(await read(),before);
       await hold('.good[data-index="1"] .art');
       assert.equal(await el('#modal-title').innerText(),'基础材料');await close();
       assert.deepEqual(await read(),before);
     }
     for(const i of [1,2])await click('.good[data-index="'+i+'"]');
     const ready=await read();assert.equal(ready.gold,2705);await line();
     if(expert){
       await hold('#scroll-buy .scroll-art');
       assert.equal(await page.locator('.scroll-option').count(),1);
       await hold('.scroll-option .art');assert.deepEqual(await read(),ready);
       assert.doesNotMatch(await el('#modal').innerText(),/力量手套|圆环|合成配方/);
       await click('.scroll-option');
       verified.push('冠绝模式长按无材料提示且不误购，仍可确认选择');
     }else{
       assert.equal(await el('#scroll-buy').getAttribute('aria-haspopup'),'dialog');
       await parts('#recommendations');
       if(mobile){await snap('narrow');await hold('#scroll-buy .art',0,true)}
       else await hold('#scroll-buy .art',12);
       assert(!await el('#modal').isVisible());assert.deepEqual(await read(),ready);
       await hold('#scroll-buy .art');
       assert.equal(await el('#modal-title').innerText(),'合成配方');
       assert.equal(await el('.detail-title h3').innerText(),'护腕');
       assert.equal(await page.locator('.parts-list .part-line').count(),2);
       assert.match(await el('.explain-box').innerText(),/卷轴费 210 金/);
       await close();assert.deepEqual(await read(),ready);
       if(!mobile){
         await key('Shift+q');assert.equal(await el('.detail-title h3').innerText(),'护腕');
         await key('Escape');assert.deepEqual(await read(),ready);
       }
       await click('#scroll-buy');assert.deepEqual(await read(),ready);
       await click('.scroll-option[data-key="bracer:0"]');
       verified.push((mobile?'320 像素触屏取消触摸':'桌面鼠标移开指针或按 Shift + Q')+' 不误购，长按查看护腕配方，确认后扣款一次');
     }
     const after=await read();assert.equal(after.fees,210);assert.equal(after.score,505);
     assert.equal(after.gold,2571);assert.equal(after.bonus,76);assert.deepEqual(after.collection,{bracer:1});
   }
   console.log(verified.at(-1));
 }catch(e){await snap(name+'-failure');throw e}
 finally{await context.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const s of scenarios)await check(browser,s);assert.deepEqual(issues,[])}
 finally{await browser.close()}
 fs.writeFileSync(path.join(qa,'hold-ui-report.json'),JSON.stringify({verified,issues},null,2)+'\n');
})().catch(e=>{console.error(e.stack?.slice(0,980));process.exitCode=1});
