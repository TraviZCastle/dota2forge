// 离线浏览器回归。所有交互均指向当前目录构建的单文件，不连接线上站点。
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url'), deps=require('../tools/dev-deps.cjs');
const {chromium}=deps('playwright');
const root=path.resolve(__dirname,'..'), qa=path.join(root,'qa');
const issues=[],reports=[],mock=require('./fixture.cjs'),file=mock.file;
function log(t){console.log(t);reports.push(t)}
async function create(browser,width=1440,height=900,mobile=false){
 const context=await browser.newContext({offline:true,viewport:{width,height},deviceScaleFactor:1,locale:'zh-CN',reducedMotion:mobile?'reduce':'no-preference',isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
 const page=await context.newPage();
 page.setDefaultTimeout(5000);
 page.on('pageerror',err=>issues.push(String(err)));
 page.on('console',m=>{if(m.type()==='error')issues.push(m.text())});
 page.on('request',r=>{if(/^https?:/.test(r.url())&&r.url()!==mock.endpoint)issues.push(r.url())});
 const stub=await mock.attach(page);stub.nextSeed=249548;await mock.enter(page,file);
 const L=sel=>page.locator(sel),click=async sel=>mobile?await L(sel).first().tap():await L(sel).first().click();
 const act=async a=>{await click('[data-action="'+a+'"]');if(a==='newRun')await L('#modal').waitFor({state:'hidden'})};
 const hot=key=>page.keyboard.press(key);
 const state=()=>page.evaluate(()=>{const k=Object.keys(localStorage).find(x=>x.endsWith('.run.guide.calm'));return JSON.parse(localStorage.getItem(k))});
 const close=()=>click('#modal [data-action=close]');
 const snap=async name=>{
   await page.mouse.move(0,0);
   await page.waitForTimeout(340);
   await page.screenshot({path:path.join(qa,name+'.png'),fullPage:!await L('#modal').isVisible()});
 };
 const buy=async (id,backpack=false)=>{
    const target='.good[data-id="'+id+'"]';
    assert.ok(await L(target).count(),'当前不在货架上的材料 '+id);
    if(backpack)await L(target).first().click({modifiers:['Shift']});else await click(target);
 };
 const newGame=async seed=>{if(seed)stub.nextSeed=seed;await act('pause');await act('restart');await act('newRun');await L('#modal').waitFor({state:'hidden'})};
 return {page,context,L,click,act,hot,state,close,snap,buy,newGame,stub};
}
async function main(browser) {
 const {page,context,L,click,act,hot,state,close,snap,buy,newGame}=await create(browser);
 assert.equal(await L('.good').count(),6);assert.equal(await L('#stash .slot').count(),6);assert.equal(await L('#forge .slot').count(),6);
 const audit=await page.evaluate(async()=>{
  const src=JSON.parse(document.getElementById('art-data').textContent);
  const hash={};
  for(const [id,url] of Object.entries({...src,recipe:ForgeScroll})){
    const im=new Image();im.src=url;await im.decode();
    const bytes=Uint8Array.from(atob(url.split(',')[1]),v=>v.charCodeAt(0));
    hash[id]=[im.naturalWidth,im.naturalHeight,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')];
  }
  return {hash,bySlug:ForgeDB.bySlug};
 });
 const c=require('../assets/catalog.json');
 for(const it of [...c.items,{slug:'recipe',asset:c.recipe}]) {
   const id=audit.bySlug[it.slug]||'recipe',a=it.asset;
   assert.deepEqual(audit.hash[id],[a.width,a.height,a.sha256],it.slug);
 }
 const medals=require('../assets/ranks/manifest.json');
 for(const [id,meta] of Object.entries(medals))assert.deepEqual(audit.hash[id],[meta.width,meta.height,meta.sha256],id);
 log('191 件物品、卷轴和两枚段位徽章的 PNG 均可解码，尺寸和 SHA-256 完全匹配');
 assert.equal(await L('[data-recipe="power_treads:0"]').count(),0);
 assert.match(await L('#bonus-label').innerText(),/15%/);await snap('start');
 const untouched=await state();assert(untouched.shop.every(id=>ForgeGame.cost(id)<1000));
 await hot('s');assert.equal(await L('.stock-good').count(),103);
 assert.equal(await L('[data-order],[data-action=order],#store-zone').count(),0);
 assert.equal(await L('[data-stock=tpscroll],[data-stock=ward_observer],[data-stock=gem],[data-stock=recipe]').count(),0);
 assert.equal(await L('[data-stock=blood_grenade]').count(),1);
 assert.equal(await L('.stock-good.locked').count(),60);assert.equal(await L('.stock-good.on-shelf').count(),6);
 assert.equal(await L('.store-group').count(),5);assert.equal(await L('.tier-step,#stock-level').count(),0);
 assert.doesNotMatch(await L('#modal').innerText(),/%|概率|下一档/);
 await click('[data-stock=ogre_axe]');assert.match(await L('#stock-info').innerText(),/10,000 分解锁/);
 await snap('stock-readonly');
 await L('#shop-query').fill('树枝');assert.equal(await L('.stock-good').count(),1);
 await click('[data-stock=branches]');await L('#shop-query').press('Enter');
 assert.match(await L('#stock-info').innerText(),/货架第 3 格/);
 assert.equal(await L('#modal').isVisible(),true);
 await close();assert.deepEqual(await state(),untouched);
 await L('.part.shop').first().click();assert(await L('#modal').isVisible());assert.equal(await L('#modal [data-order]').count(),0);await close();
 assert.deepEqual(await state(),untouched);
 await hot('3');
 assert.equal((await state()).gold,2945);assert.equal((await state()).board[0],'branches');
 await L('[data-slot="0"]').click({button:'right'});assert.equal((await state()).gold,2973);
 await act('pause');const before=await state();await page.waitForTimeout(660);const after=await state();
 assert.deepEqual(before,after);await act('restart');await act('newRun');
 log('103 件商品只读，搜索回车、图鉴和配方不能购买，货架快捷键可入库，右键半价、暂停和重开正常');
 const beforeRoll=await state();
 assert.equal(await L('#roll .price-tag').innerText(),'100');
 await click('#roll');assert.equal((await state()).gold,2900);assert.notDeepEqual((await state()).shop,beforeRoll.shop);
 await hot('r');assert.equal((await state()).gold,2800);assert.equal((await state()).refreshSpent,200);
 await act('history');assert.match(await L('#modal').innerText(),/刷新开销\s*−200/);await close();
 await newGame(425);
 for(const id of ['orb_of_frost','blight_stone','slippers','slippers'])await buy(id,true);
 assert.equal((await state()).score,880);assert.equal((await state()).gold,2252);
 assert.equal(await L('#forge .product img').count(),1);
 await snap('first-forge');
 await act('sellAll');assert.equal((await state()).gold,3132);assert.equal((await state()).score,880);
 await page.reload();await click('[data-home=resume]');await L('#game').waitFor();
 assert.equal(await L('#gold').innerText(),'3,132');
 await hot('b');assert.equal(await L('.catalog-item').count(),117);
 await snap('catalog');
 await click('[data-filter=base]');assert.equal(await L('.catalog-item').count(),60);
 await click('#modal [data-filter=all]');
 await L('#query').fill('BKB');await click('#catalog [data-detail=black_king_bar]');
 assert.equal(await L('.part-line').count(),2);assert.match(await L('.explain-box').innerText(),/卷轴费/);
 await snap('bkb');
 await act('pin');assert.equal((await state()).pinned,'black_king_bar:0');
 assert.match(await L('#footnote').innerText(),/再得 .* 分可解锁/);
 await hot('b');await L('#query').fill('动力鞋');await click('#catalog [data-detail=power_treads]');
 await click('[data-key="power_treads:2"]');assert.ok((await L('.parts-list').innerText()).includes('法师长袍'));
 await close();
 log('按钮和快捷键刷新各扣 100 金、合成与成品原价、读档、图鉴搜索、配方追踪和动力鞋分支');
 await newGame();
 const first=(await state()).shop[0];
 await L('.good').first().dragTo(L('[data-slot="4"]'),{steps:10});
 assert.equal((await state()).board[4],first);
 await L('[data-slot="4"]').dragTo(L('[data-slot="9"]'),{steps:10});
 assert.equal((await state()).board[9],first);
 await newGame(31);
 await buy('gauntlets',true);await buy('circlet',true);
 assert.equal((await state()).fees,0);assert.equal((await state()).score,0);
 assert.equal(await L('#scroll-buy').getAttribute('data-key'),'bracer:0');
 await snap('scroll-ready');await click('#scroll-buy');assert.match(await L('#toast').innerText(),/76 金/);
 assert.equal((await state()).score,505);assert.equal((await state()).bonus,76);
 assert.equal((await state()).fees,210);assert.equal((await state()).gold,2571);
 await L('.slot.product').first().dragTo(L('[data-sell]'),{steps:10});
 assert.equal((await state()).gold,3076);
 log('鼠标拖放购买、跨排移动、拖到售卖区、卷轴费用和四舍五入后 76 金奖励');
 await newGame(249548);await buy('gloves');
 await hot('b');await L('#query').fill('迈达斯之手');await click('#catalog [data-detail=hand_of_midas]');
 await click('#modal [data-action=scroll]');assert.equal((await state()).board[6],'hand_of_midas');
 assert.equal((await state()).gold,1130);assert.equal(await L('#milestone').textContent(),'');
 for(const id of ['mantle','branches'])await buy(id);
 assert.equal(await L('#target,.target-choice').count(),0);await buy('gauntlets');await buy('circlet');
 await page.waitForTimeout(900);await snap('in-game');
 await act('history');await snap('history');await close();
 await newGame();
 await act('book');await L('#query').fill('狂战斧');await click('#catalog [data-detail=bfury]');
 await click('summary');
 assert.ok((await L('.detail-total').innerText()).includes('3,900'));
 assert.equal(await L('.shopping-row').count(),4);
 assert.equal(await L('[data-order], [data-action=order], [data-action=partBuy]').count(),0);
 await snap('shopping-list');await close();
 await newGame(425);await act('auto');
 for(const id of ['orb_of_frost','blight_stone','slippers','slippers'])await buy(id);
 assert.equal((await state()).score,0);await click('[data-recipe="orb_of_corrosion:0"]');
 assert.equal((await state()).score,880);await act('auto');
 log('多级材料清单只读、独立购买卷轴、免卷轴自动与手动合成');
 await newGame(31);await act('book');await L('#query').fill('护腕');await click('#catalog [data-detail=bracer]');await act('pin');
 assert.equal((await state()).pinned,'bracer:0');
 await buy('gauntlets');await buy('circlet');await hot('q');await click('.scroll-option[data-key="bracer:0"]');
 assert.equal((await state()).pinned,null);assert.equal((await state()).score,505);
 await page.waitForTimeout(850);assert.equal(await L('#fx i').count(),0);
 log('追踪目标、完成后自动取消追踪、动画清理');
 await newGame(79);
 for(let i=0;i<12;i++){
   const current=await state();assert.equal(current.board.filter(Boolean).length,i);
   const costs=current.shop.map(ForgeGame.cost);
   await hot(String(costs.indexOf(Math.min(...costs))+1));
 }
 await L('.dialog-over').waitFor();assert.match(await L('#modal').innerText(),/十二格全满/);
 await snap('over-full');await act('newRun');
 for(let i=0;i<30;i++)await hot('r');
 assert.match(await L('#modal').innerText(),/资金耗尽/);
 await snap('over-money');await act('newRun');
 log('十二格全满、现金清零、结算弹窗和再来一局');
 await act('help');await act('import');
 assert.equal(await L('.art-map').count(),191);
 assert.equal(await L('.rank-choice').count(),2);
 assert.match(await L('.dialog-import .collection-header').innerText(),/191 \/ 191/);
 const JSZip=deps('jszip'),zip=new JSZip();
 const boots=fs.readFileSync(path.join(root,'assets/original/boots_of_speed.png'));
 const belt=fs.readFileSync(path.join(root,'assets/original/belt_of_strength.png'));
 zip.file('items/Boots_of_Speed_icon.png',boots);
 zip.file('items/item_belt_of_strength.png',belt);
 zip.file('items/other.png',boots);
 const buffer=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 const rankMatches=()=>page.evaluate(()=>{
   const source=JSON.parse(document.getElementById('art-data').textContent);
   return ['guide','expert'].map(level=>Array.from(document.querySelectorAll('#lobby [data-level='+level+'] .rank-medal')).every(img=>img.src===source['rank_'+level]));
 });
 assert.deepEqual(await rankMatches(),[true,true]);
 const chooseMedal=page.waitForEvent('filechooser');await click('.rank-choice[data-id=rank_guide]');
 await (await chooseMedal).setFiles({name:'custom.png',mimeType:'image/png',buffer:belt});
 await page.waitForFunction(()=>document.querySelector('#art-status')?.innerText.includes('已导入 1 张'));
 assert.deepEqual(await rankMatches(),[false,true]);
 await act('undoArt');await page.waitForFunction(()=>document.querySelector('#art-status')?.innerText.includes('已恢复'));
 assert.deepEqual(await rankMatches(),[true,true]);
 await L('#picks').setInputFiles({name:'test.zip',mimeType:'application/zip',buffer});
 await page.waitForFunction(()=>document.querySelector('#art-status')?.innerText.includes('已导入 2 张'));
 await act('close');
 await page.reload();await click('[data-home=start]');await L('#game').waitFor();
 await act('help');await act('import');await L('[data-action=resetArt]').waitFor();
 const chooserPromise=page.waitForEvent('filechooser');
 await click('.art-map[data-id=boots]');const chooser=await chooserPromise;
 await chooser.setFiles({name:'Any.png',mimeType:'image/png',buffer:boots});
 await page.waitForFunction(()=>document.querySelector('#art-status')?.innerText.includes('已导入 1 张'));
 const savePromise=page.waitForEvent('download');
 await act('pack');const exported=await savePromise, target=path.join(qa,'local-export-test.html');
 await exported.saveAs(target);await mock.enter(page,pathToFileURL(target).href);
 assert.deepEqual(await rankMatches(),[true,true]);
 assert.equal(await L('.good img').count(),6);
 const initial=await state(),price=await page.evaluate(id=>ForgeGame.cost(id),initial.shop[0]);
 await hot('1');assert.equal((await state()).gold,3000-price);
 fs.unlinkSync(target);
 log('ZIP 两张匹配、未知名跳过、图标持久化、手动指定和带图版导出后实际运行');
 await context.close();
}
async function phone(browser){
 const {page,context,L,click,act,hot,state,close,snap,buy,newGame,stub}=await create(browser,390,844,true);
 await snap('mobile');await newGame(425);
 for(const id of ['orb_of_frost','blight_stone','slippers','slippers']){
   await buy(id);
 }
 assert.equal(await L('#stash .filled').count(),4);
 assert.equal((await state()).score,0);await snap('mobile-stash');
 await click('[data-recipe="orb_of_corrosion:0"]');assert.equal((await state()).score,880);
 await click('.slot.product');await snap('mobile-selected');await act('transfer');await click('#stash .slot.filled');
 await act('sell');assert.equal((await state()).gold,3132);
 await act('store');await click('[data-stock=broadsword]');assert.match(await L('#stock-info').innerText(),/10,000/);
 assert.equal((await state()).gold,3132);await click('#modal [data-action=close]');
 await act('book');await snap('mobile-book');await L('#query').fill('神杖');await click('#catalog [data-detail=ultimate_scepter]');await snap('mobile-detail');
 await close();await act('help');await snap('mobile-help');await close();
 await context.close();log('触屏购买入库、调入合成、换排、单件出售、材料只读和图鉴详情');
}
async function waitWithoutPurchase(browser) {
 const {context,hot,state,page,L}=await create(browser,1200,760);
 await hot('2');const purchased=await state();
 assert.equal(await L('#mode,#watch,#progress,[data-pace],.incoming-tag').count(),0);
 await page.waitForTimeout(16200);
 assert.deepEqual(await state(),purchased);
 await context.close();log('首购后静置超过原 15 秒进货间隔，余额、货架、背包和操作记录均不变');
}
(async()=>{
 const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'chrome',headless:true});
 const run=process.argv.slice(2).find(x=>x!=='--web');
 try{
   if(!run||run==='desktop')await main(browser);
   if(!run||run==='mobile')await phone(browser);
   if(!run||run==='manual')await waitWithoutPurchase(browser);
   assert.deepEqual(issues,[]);
   console.log('离线界面回归通过，测试接口外无资源请求，未发现网页错误');
   if(!run)fs.writeFileSync(path.join(qa,'browser-report.json'),JSON.stringify({browser:browser.version(),source:'离线 UI 回归，使用内存接口',verified:reports,issues},null,2)+'\n');
 }finally{if(issues.length)console.error(issues);await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
