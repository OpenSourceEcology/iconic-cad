// Shares the offline browser and web server already started by browser CI.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function verifyBuildingBrowser(browser, base) {
  const page = await browser.newPage({viewport:{width:1360,height:960},acceptDownloads:true});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const download = async id => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()]);
    return readFile(await file.path());
  };
  try {
    await page.route('**/domus.json',route=>route.fulfill({status:403,body:'Forbidden'}));
    await page.goto(base+'/building.html');
    await page.locator('[data-id="L1_north_0"]').waitFor();
    await page.locator('[data-mode="L2"]').click();
    await page.locator('#list').selectOption('L2_raw');
    const x = page.locator('#fields input').first();
    const original = await x.inputValue();
    const part = JSON.parse(await download('#part'));
    assert.equal(part.component.id,'L2_raw');
    const brief = JSON.parse(await download('#ask'));
    assert.equal(brief.component.id,'L2_raw');
    await x.fill('4250');
    await page.locator('#edit').click();
    await page.locator('#confirm').click();
    assert.equal(await x.inputValue(),'4250');
    await page.locator('#undo').click();
    assert.equal(await x.inputValue(),original);
    await page.locator('#redo').click();
    const saved = await download('#save');
    assert.equal(JSON.parse(saved).components.find(c=>c.id==='L2_raw').box[0],4250);
    await page.locator('#file').setInputFiles({name:'study.json',mimeType:'application/json',buffer:saved});
    await page.locator('[data-id="L1_north_0"]').waitFor();
    await page.locator('#kitchen').click();
    assert.ok(await page.locator('[data-id="L2_raw"]').count());
    await page.locator('[data-mode="iso"]').click();
    assert.equal(await page.locator('[data-id="L2_raw"]').count(),3);
    assert.equal((await download('#cad')).subarray(0,2).toString(),'PK');
    assert.match((await download('#csv')).toString(),/L2_raw/);
    assert.match((await download('#drawing')).toString(),/<svg/);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
    await page.goto(base+'/about/domus/index.html');
    await page.waitForSelector('.spot');
    assert.equal(JSON.parse(await download('#model-download')).components.length,290);
    assert.equal(await page.locator('.spot').count(),4);
    const fits = async () => assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),'Horizontal overflow');
    await fits();
    await page.locator('#lang').click();
    assert.equal(await page.locator('html').getAttribute('lang'),'es');
    await page.locator('[data-floor="1"]').click();
    assert.equal(await page.locator('.spot').count(),3);
    await page.locator('[data-floor="2"]').click();
    assert.equal(await page.locator('#drawing polygon').count(),840);
    await page.locator('#angle').fill('80');
    await page.locator('[data-area="600"]').click();
    assert.equal(await page.locator('#ratio').textContent(),'86%');
    await page.locator('#reset').click();
    assert.equal(await page.locator('#ratio').textContent(),'50%');
    await page.locator('#kitInputs input').first().fill('1900');
    assert.match((await download('#macro')).toString(),/makeCylinder/);
    const draft=JSON.parse(await download('#params'));
    assert.equal(draft.parameters.span,1900);
    const entryUrl=new URL(await page.locator('#try').getAttribute('href'));
    await fits();
    await page.setViewportSize({width:1360,height:960});
    await page.locator('#lang').click();
    for(const item of await page.locator('#types button').all()){
      await item.click();
      assert.ok(await page.locator('#detail svg').count());
    }
    await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
    await fits();
    await page.goto(base+'/building.html'+entryUrl.search);
    await page.locator('[data-id="L1_study_arch_1_Portal"]').waitFor();
    assert.equal(await page.locator('#fields input').nth(3).inputValue(),'2600');
    await page.locator('#undo').click();
    assert.equal(await page.locator('[data-id="L1_study_arch_1_Portal"]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS Domus tour, ES/EN, water, six studies and staged component');
    console.log('PASS building study, change review, history, registration and exports');
  } finally { await page.close(); }
}
