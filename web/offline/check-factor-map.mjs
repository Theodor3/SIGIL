// Browser QA for a private build. Only the supplied file is readable.
import {importPlaywright} from '../tests/playwright-module.mjs';
import {pathToFileURL} from 'node:url';
import {resolve,join,dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const file=resolve(process.argv[2]);
const base=pathToFileURL(file).href;
const {chromium}=await importPlaywright();
const browser=await chromium.launch({executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE,headless:true});
const errors=[];
try{
  for (const width of [1390,390]) {
    const page=await browser.newPage({viewport:{width,height:1000},offline:true,acceptDownloads:true});
    page.setDefaultTimeout(4500);
    await page.route('**/*',route=>{
      if(route.request().url().split('#')[0]===base) return route.continue();
      errors.push(route.request().url().slice(0,140));return route.abort();
    });
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{ if(m.type()==='error') errors.push(m.text().slice(0,180)) });
    const capture=async(selector,name)=>{
      await page.locator(selector).scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflows '+width);
      if(process.env.SIGIL_BROWSER_ARTIFACTS) await page.locator(selector).screenshot({path:join(dirname(file),name+'-'+width+'.png')});
    };
    await page.goto(base+'#/experiments');
    await page.getByRole('link',{name:/Factor comparison/}).click();
    await page.locator('#factor-lens canvas').first().waitFor();
    await page.waitForFunction(()=>document.activeElement.id==='factor-lens');
    const lens=page.locator('#factor-lens');
    assert.match(await lens.locator('.fl-stats').innerText(),/\+0\.390/);
    await capture('#factor-lens','factors');
    await lens.getByRole('searchbox').fill('iomom');
    assert.equal(await lens.locator('.fl-scroll button').count(),2);
    await lens.locator('.fl-scroll button').filter({hasText:'iomom_supp'}).click();
    await lens.getByRole('slider').press('Home');
    assert.equal(await lens.locator('time').innerText(),'2017-10-31');
    await lens.getByText('Reset view',{exact:true}).click();
    assert.equal(await lens.locator('time').innerText(),'2025-12-31');
    await page.getByRole('button',{name:'2023 onward',exact:true}).click();
    await page.getByRole('button',{name:/25 bps per side/}).click();
    await lens.getByRole('button',{name:'Trend',exact:true}).click();
    assert.match(await lens.locator('.fl-window').innerText(),/35 matched/);
    const [workspace]=await Promise.all([
      page.waitForEvent('download'),
      lens.getByRole('button',{name:/Export 2 to workspace/}).click()
    ]);
    const table=JSON.parse(readFileSync(await workspace.path(),'utf8'));
    assert.equal(table.schema,'sigil.desk.v1');
    assert.equal(table.rows.length,2);
    assert.ok(table.rows.every(r=>r.Strategy==='Trend' && r.FeeBps===25));
    const [down]=await Promise.all([
      page.waitForEvent('download'),
      lens.getByRole('button',{name:/Export paired months/}).click()
    ]);
    const rows=readFileSync(await down.path(),'utf8').trim().split('\n');
    assert.equal(rows.length,36);assert.match(rows[1],/^2023-02-28,.*iomom_supp,25$/);
    await page.goto(base+'#/experiments');
    await page.getByRole('link',{name:/Corn planting map/}).click();
    const map=page.locator('.sga');
    await map.waitFor();
    await page.waitForFunction(()=>document.activeElement.id==='planting-map');
    assert.equal(await map.locator('.sga-region').count(),18);
    await map.getByRole('combobox').selectOption('Illinois');
    assert.match((await map.locator('.sga-gap').innerText()).trim(),/^[-−]14 pp$/);
    await capture('.sga','atlas');
    await map.getByRole('button',{name:/^Ohio,/}).press('Enter');
    assert.equal((await map.locator('.sga-gap').innerText()).trim(),'+12 pp');
    await page.close();
    console.log('Chart, search, cost, horizon, paired CSV and map passed at',width);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
