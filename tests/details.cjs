// 确认小窗口中常用弹窗、长装备名称、排行榜展开与结算流程都可操作。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),mock=require('./fixture.cjs');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa'),file=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const points=['320x568','390x844','640x360','844x390','690x900','691x900','740x1024','741x1024','768x1024','950x680','1024x768','1440x900'];
const warnings=[],failures=[],checks=[];
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext({offline:true,locale:'zh-CN',reducedMotion:'reduce'});
    const page=await context.newPage();page.setDefaultTimeout(5000);
    page.on('pageerror',e=>failures.push(String(e)));
    const server=await mock.attach(page);
    const loc=s=>page.locator(s), click=s=>loc(s).first().click(),act=name=>click('button[data-action="'+name+'"]');
    const home=name=>click('[data-home="'+name+'"]');
    async function verify(stage,shots={}){
      for(const size of points){
        const [width,height]=size.split('x').map(Number);
        await page.setViewportSize({width,height});
        const data=await page.evaluate(()=>{
          const target=document.querySelector('dialog[open]')||document.querySelector('#home:not([hidden])')||document.querySelector('#game');
          const r=target.getBoundingClientRect();
          const flags=[...target.querySelectorAll('button, .modal-foot,.modal-head, .store-toolbar, .stock-list, .part-line, .form-parts, .shopping-row, .detail-title, .page-content, .full-gear, .board-row, #scores, .gear-line,.slot-name,.scroll-caption,.scroll-option,.rec-tools,.recipe-title,.tray-side,.dock,.zone-head,.tray,.live-collection')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3);
          // 按实际左边线检查。双栏材料列不应随每行的材料数量左右移动。
          const offsets=[];
          function aligned(...nodes){
            const x=nodes.map(el=>el.getBoundingClientRect().left);
            if(Math.max(...x)-Math.min(...x)>.5)offsets.push('左边线偏移 '+nodes.map((el,i)=>(el.className||el.tagName)+' '+x[i].toFixed(2)).join(', '));
          }
          if(innerWidth<=950&&target.id==='game'&&target.querySelector('.guide:not([hidden])')){
            const nodes=selector=>[...target.querySelectorAll(selector)];
            const header=target.querySelector('.guide-head h2'),first=target.querySelector('#recommendations .item-line');
            const parts=nodes('#recommendations .part:first-child');
            aligned(header,target.querySelector('.legend span'),...nodes('#recommendations .item-line>.art'));
            aligned(...parts);
            if(getComputedStyle(target.querySelector('.playfield')).display==='flex')aligned(header,target.querySelector('#forge .slot'));
            if(parts[0].getBoundingClientRect().top>=first.getBoundingClientRect().bottom)aligned(header,...parts);
          }
          if(target.matches('.dialog-guide')){
            const rows=[...target.querySelectorAll('.guide-grid .rec')];
            const head=target.querySelector('.modal-head h2'),filter=target.querySelector('.guide-filters .segmented');
            aligned(head,filter);
            if(rows.length)aligned(head,rows[0].querySelector('.item-line>.art'));
            for(const row of rows)aligned(row.querySelector('.item-line>.art'),row.querySelector('.part'));
          }
          // 顶栏背景横贯视口，普通容器检查视口边界，弹窗另测自身横向滚动。
          const overflow=target.matches('dialog')?target.scrollWidth-target.clientWidth:Math.max(0,r.left+target.scrollWidth-innerWidth,document.body.scrollWidth-innerWidth);
          return {x:r.left,w:r.width,overflow,
            start:target.querySelector('[data-home=start]')?.getBoundingClientRect().bottom,
            problems:flags.map(n=>(n.id||n.className)+' '+n.innerText.slice(0,13)+' '+n.scrollWidth+'/'+n.clientWidth).concat(offsets),
            buttons:[...target.querySelectorAll('.modal-foot button')].map(el=>el.getBoundingClientRect().bottom)};
        });
        if(data.x<-1||data.x+data.w>width+1||data.overflow>3||data.buttons.some(y=>y>height)||data.start>height+1)failures.push([stage,size,data]);
        if(data.problems.length)warnings.push([stage,size,data.problems]);
        if(shots[size]){await page.mouse.move(1,1);await page.waitForTimeout(150);await page.screenshot({path:path.join(qa,shots[size]+'.png'),fullPage:false})}
      }
      checks.push(stage);
    }
    await page.goto(file);await click('[data-op=register]');
    await verify('创建账号',{'844x390':'landscape-register'});
    await click('[data-op=login]');await mock.sign(page);
    await click('[data-pace=calm]');await verify('游戏大厅',{'844x390':'landscape-lobby','640x360':'compact-lobby'});await home('start');await loc('#game').waitFor();
    await act('store');await verify('只读商品清单',{'640x360':'landscape-store','1440x900':'shop','390x844':'mobile-shop'});
    await click('[data-stock=tiara_of_selemene]');await verify('查看锁定材料',{'320x568':'small-stock','1280x720':'stock-info'});
    await click('#modal [data-action=close]');
    await act('book');await verify('图鉴');await loc('#query').fill('莫尔迪基安的臂章');await click('#catalog [data-detail=armlet]');
    await verify('长装备名');await click('#modal [data-action=back]');await loc('#query').fill('狂战斧');await click('#catalog [data-detail=bfury]');
    await click('#modal details summary');await verify('完整配方',{'320x568':'small-recipe'});
    await click('#modal [data-action=close]');
    await click('.good');await click('#forge .filled');
    await verify('材料选中与操作');await act('sell');
    await act('pause');await verify('暂停选项');
    server.nextSeed=1105;await act('restart');await act('newRun');await loc('#modal').waitFor({state:'hidden'});
    for(const id of ['ring_of_regen','gloves'])await click('.good[data-id='+id+']');await verify('多卷轴预览');
    await act('expandGuide');await verify('展开合成指引',{'1440x900':'expanded','390x844':'mobile-expanded'});
    await click('[data-action=guideFilter][data-filter=ready]');await verify('已集齐的配方');
    await click('#modal [data-action=close]');
    await act('scroll');await verify('多卷轴选择');
    await click('[data-key="headdress:0"][data-action=buyRecipe]');
    await act('pause');await act('end');await verify('结算确认');await act('settle');
    await page.waitForFunction(()=>document.getElementById('sync-state')?.innerText.includes('已同步'));
    await verify('结算结果',{'320x568':'small-results','844x390':'landscape-results'});
    await click('#modal [data-action=history]');await verify('交易明细');await click('#modal [data-action=back]');
    await click('#modal [data-action=records]');await loc('.my-scores').waitFor();
    const equipment=Object.fromEntries(ForgeDB.outputs.slice(0,26).map((id,k)=>[id,k+1]));
    for(let i=0;i<12;i++)server.rows.push({name:server.account,difficulty:'guide',pace:'calm',date:new Date(1770000000000+i*100000).toISOString(),score:246020+i,equipment});
    await home('reload');await loc('.my-scores .score-details').nth(9).waitFor();
    assert.equal(await loc('.my-scores .score-details').count(),10);
    await click('.my-scores summary');await verify('个人十条与展开装备',{'390x844':'mock-mobile-gear','950x680':'mock-tablet-gear'});
    await click('[data-scope=all]');await loc('.all-scores .score-details').nth(9).waitFor();
    await click('.all-scores summary');await verify('全服榜展开装备',{'1440x900':'mock-gear'});
    await home('next');await loc('[data-home=prev]:not(:disabled)').waitFor();
    assert.equal(await loc('.all-scores .score-details').count(),3);
    fs.writeFileSync(path.join(qa,'details-report.json'),JSON.stringify({source:'离线界面检查，使用合成测试数据',points,checks,warnings,failures},null,2)+'\n');
    console.log('详情页布局检查',points.length*checks.length,'警告',warnings.length,'异常',failures.length);
    if(warnings.length||failures.length)console.log(JSON.stringify({warnings,failures}).slice(0,1700));
    assert.equal(failures.length,0);
    assert.equal(warnings.length,0);
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message?.slice(0,330),e.stack?.split('\n').at(-1));process.exitCode=1});
