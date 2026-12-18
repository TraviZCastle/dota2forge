// 固定真实开局种子 66480。浏览器中从六格货架买齐两套共用贤者面具的配方。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mock=require('./fixture.cjs');
const {chromium}=require('../tools/dev-deps.cjs')('playwright');
const qa=path.resolve(__dirname,'../qa'),file=mock.file;
const verified=[],issues=[];
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const scenario of ['guide','expert','expanded']){
      const expert=scenario==='expert',mobile=scenario!=='guide';
      const context=await browser.newContext({offline:true,reducedMotion:'reduce',hasTouch:mobile,locale:'zh-CN',viewport:mobile?{width:390,height:844}:{width:1366,height:768}});
      const page=await context.newPage();page.setDefaultTimeout(6000);
      page.on('pageerror',e=>issues.push(e.message));
      const server=await mock.attach(page);server.nextSeed=66480;
      const find=s=>page.locator(s),click=s=>mobile?find(s).first().tap():find(s).first().click();
      const key=k=>page.keyboard.press(k),act=a=>click('[data-action="'+a+'"]');
      const snap=async name=>{await page.mouse.move(0,0);await page.waitForTimeout(230);await page.screenshot({path:path.join(qa,name+'.png'),fullPage:false})};
      const read=()=>page.evaluate(mode=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.endsWith('.run.'+mode+'.calm')))),expert?'expert':'guide');
      await page.goto(file);await mock.sign(page);
      if(expert)await click('#difficulty [data-level=expert]');
      await click('[data-home=start]');await find('#game').waitFor();
      for(const sel of ['#shop .good','#stash .slot','#forge .slot'])assert.equal(await find(sel).count(),6);
      assert.equal(await find('#target,[data-action=target],.target-choice').count(),0);
      assert.match(await find('.forging h2').innerText(),/背包/);
      assert.doesNotMatch(await find('#game').innerText(),/合成槽|购入至/);
      const empty=await read();await key('q');assert.deepEqual(await read(),empty);
      if(!expert){
        await key('b');await find('#query').fill('王者之戒');await click('#catalog [data-detail=ring_of_basilius]');await act('pin');
        await key('4');assert.equal((await read()).board[0],'sobi_mask');
        await key('Shift+1');await key('Shift+6');
      }else{
        for(const index of [3,0,5])await click('.good[data-index="'+index+'"]');
        assert(!await find('#expand-guide').isVisible());assert.doesNotMatch(await find('#scroll-buy').innerText(),/猎鹰|王者/);
      }
      const before=await read();assert.equal(before.gold,2125);assert.equal(before.fees,0);
      assert.equal(await find('#scroll-buy').getAttribute('data-key'),'');
      assert.equal(await find('#scroll-buy').getAttribute('aria-haspopup'),'dialog');
      if(!expert){
        if(!mobile)await snap('falcon-board');
        const rows=ForgeGame.ranked(before),keys=zone=>find(zone+' .item-line').evaluateAll(nodes=>nodes.map(n=>n.dataset.recipe));
        assert.deepEqual(await keys('#recommendations'),rows.slice(0,5).map(t=>t.r.key));
        assert.equal(await find('#recommendations .rec').count(),5);
        await act('expandGuide');
        assert.deepEqual(await keys('.guide-grid'),rows.map(t=>t.r.key));
        assert.equal(await find('.guide-grid .part.missing').count(),rows.reduce((n,t)=>n+t.missing,0));
        assert.equal(await find('.guide-grid .part em,.guide-grid .scroll-art').count(),0);
        await click('[data-action=guideFilter][data-filter=shop]');
        assert.deepEqual(await keys('.guide-grid'),rows.filter(t=>t.inShop).map(t=>t.r.key));
        await click('[data-action=guideFilter][data-filter=ready]');assert.equal(await find('.guide-grid .rec').count(),2);
        await click('.guide-grid [data-recipe="falcon_blade:0"]');
        assert.match(await find('#modal').innerText(),/使用追踪材料/);
        await click('#modal [data-action=back]');
        assert.equal(await find('.guide-grid .rec').count(),2);
        if(mobile){
          await snap('mobile-falcon-expanded');
          assert.match(await find('.guide-grid .rec:has([data-recipe="falcon_blade:0"])').innerText(),/将使用追踪材料/);
          await click('.guide-grid [data-action=scroll][data-key="falcon_blade:0"]');
        }else await key('Escape');
        await find('#modal').waitFor({state:'hidden'});
      }
      if(scenario!=='expanded'){
        await click('#scroll-buy');
        assert.equal(await find('.scroll-option').count(),2);
        const text=await find('#modal').innerText();assert.match(text,/猎鹰战刃/);assert.match(text,/王者之戒/);
        if(expert)assert.doesNotMatch(text,/毛毛帽|攻击之爪|贤者面具/);
        else{
          assert.match(text,/使用追踪材料/);assert.match(text,/仓库调入/);
          await snap('falcon-scrolls');
        }
        await click('#modal [data-action=close]');
        assert.deepEqual(await read(),before);
        await key('q');
        if(expert){
          await snap('mobile-scrolls');
          const ring=find('[data-action=buyRecipe][data-key="ring_of_basilius:0"]');
          await key(await ring.locator('kbd').innerText());
        }else await click('[data-action=buyRecipe][data-key="falcon_blade:0"]');
      }
      const s=await read();assert.equal(s.fees,250);assert.equal(s.score,expert?425:1125);
      assert.equal(s.gold,expert?1939:2044);assert.equal(s.bonus,expert?64:169);assert.equal(s.made,1);
      assert.equal(s.board.filter(Boolean).length,expert?3:1);assert.equal(s.board[0],null);
      assert.deepEqual(s.collection,expert?{ring_of_basilius:1}:{falcon_blade:1});
      await act('pause');await act('end');await act('settle');
      await page.waitForFunction(()=>document.querySelector('#sync-state')?.innerText.includes('已同步'));
      assert.equal(server.rows.length,1);assert.equal(server.rows[0].score,s.score);
      assert.deepEqual(server.rows[0].equipment,s.collection);
      verified.push(scenario==='expanded'?'手机展开指引可直接点选猎鹰战刃，一次扣费并合成':expert?'冠绝模式不提供材料提示，按快捷键选择王者之戒后只消耗贤者面具':'中军模式追踪王者之戒，展开后可选猎鹰战刃，从仓库调入材料并结算');
      await context.close();
    }
    assert.deepEqual(issues,[]);
    fs.writeFileSync(path.join(qa,'scroll-ui-report.json'),JSON.stringify({verified,issues},null,2)+'\n');
    console.log(verified.join('\n'));
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack?.slice(0,680));process.exitCode=1});
