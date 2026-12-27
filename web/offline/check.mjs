import { importPlaywright } from '../tests/playwright-module.mjs';
import { pathToFileURL } from 'node:url';
import { resolve,dirname,join } from 'node:path';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const { chromium }=await importPlaywright();
const file=resolve(process.argv[2]);
const base=pathToFileURL(file).href;
const browser=await chromium.launch({executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE,headless:true});
const catalog=JSON.parse(readFileSync(new URL('../public/research/experiments.json',import.meta.url)));
const replays=['corn','cross','sterling','transit','fed','odds','volume'];
const classic=['market-strategy','diversified-strategy','freight-evidence','guidance-audit','freight-strategy','ripple-lab'];
const paths=new Set(['/','/etfs','/experiments',...[
  ...catalog.experiments.map(({id})=>id), ...classic,...replays.map(page=>'replay/'+page),
  'company-growth','cotton-forecast','rankings','opening','sector-risk','concentration','relationships','catalyst','natural-gas',
].map(item=>'/experiments/'+item)]);
const errors=[];
try {
  for(const width of [1380,390]){
    const page=await browser.newPage({viewport:{width,height:900},offline:true});
    await page.route('**/*',r=>{if(r.request().url()===base)return r.continue();errors.push('network '+r.request().url().slice(0,110));return r.abort()});
    await page.routeWebSocket(/.*/,s=>{errors.push('socket');return s.close()});
    page.on('pageerror',e=>errors.push(e.message.slice(0,210)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,270))});
    page.setDefaultTimeout(3000);
    await page.goto(base);
    const frozen=await page.evaluate(()=>globalThis.__SIGIL_FROZEN__);
    if(frozen!==undefined||process.argv[3]) {
      const bytes=Buffer.from(frozen,'base64');
      assert.equal(createHash('sha256').update(bytes).digest('hex'),'0565f401b9ce2a5489a0327964c661d02eaf745c1f80d8e7407674695f67f7eb');
      if(process.argv[3])assert.deepEqual(bytes,readFileSync(process.argv[3]));
    }
    const links=async name=>{
      const hrefs=await page.locator('a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href'))
        .filter(href=>!href || !(/^https?:|^data:|^blob:/.test(href)||(/^#[\w-]+$/.test(href)&&document.getElementById(href.slice(1))))));
      for(const href of hrefs)if(!href?.startsWith('#/')||!paths.has(href.slice(1).split(/[?#]/)[0]))errors.push('unmapped '+name+' '+href?.slice(0,100));
    };
    const capture=async name=>{
      await links(name);
      const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(extra>1)errors.push('overflow '+name+' '+width+' '+extra);
      if(process.env.SIGIL_BROWSER_ARTIFACTS)await page.screenshot({path:join(dirname(file),name+'-'+width+'.png')});
    };
    await page.locator('.tape-grid').waitFor();
    assert.equal(await page.locator('.tape-group button').count(),36);
    await page.getByRole('button',{name:'21D',exact:true}).click();
    await page.getByRole('searchbox',{name:'Search the basket'}).fill('NVDA');
    assert.equal(await page.locator('.tape-group button').count(),1);
    await page.locator('.tape-group button').click();
    assert.match(await page.locator('.tape-detail h2').innerText(), /^NVDA/);
    await page.getByRole('searchbox',{name:'Search the basket'}).fill('');
    await page.locator('.tape-group button').filter({hasText:'MSFT'}).click();
    await page.getByRole('img',{name:'MSFT adjusted closes'}).waitFor();
    assert.match(await page.locator('.tape-detail small').first().innerText(),/21 sessions/i);
    await page.evaluate(()=>window.scrollTo(0,0));
    await capture('market');
    if (frozen !== undefined) {
      await page.getByRole('link', { name:'Check forecasts for MSFT' }).click();
      await page.locator('.frz select').waitFor();
      assert.equal(await page.locator('.frz select').inputValue(), 'MSFT');
      assert.equal(await page.locator('.frz-days button').count(), 3);
      await page.goBack();
      await page.locator('.tape-grid').waitFor();
    }
    await page.getByRole('link',{name:'ETFs',exact:true}).click();
    await page.locator('.market-history').waitFor();
    await capture('etfs');
    await page.getByRole('link',{name:'Studies '+catalog.experiments.length,exact:true}).first().click();
    await page.locator('.study-catalog').waitFor();
    await capture('studies');
    const studies=page.locator('.study-catalog');
    const status=studies.getByLabel('Status',{exact:true});
    const query=studies.getByRole('searchbox');
    const matches=studies.locator('li[data-format="Study"]');
    const assertMatches=async n=>{
      await page.waitForFunction(n=>document.querySelectorAll('.study-catalog li[data-format="Study"]').length===n,n);
      assert.equal(await matches.count(),n);
    };
    for(const state of new Set(catalog.experiments.map(item=>item.status))){
      await status.selectOption(state);
      await assertMatches(catalog.experiments.filter(item=>item.status===state).length);
    }
    await status.selectOption('all');
    await assertMatches(catalog.experiments.length);
    await query.fill('SPY-FOMC-OVERNIGHT-001');
    await assertMatches(1);
    await query.fill('missing-study-xyz123');
    await studies.getByRole('button',{name:'Clear filters'}).click();
    await assertMatches(catalog.experiments.length);
    await page.locator('.study-context summary').first().click();
    await page.locator('.evidence-families button').first().click();
    await page.locator('.evidence-drilldown a').first().click();
    await page.locator('.research-dossier').waitFor();
    await page.goBack();
    await page.locator('.evidence-drilldown').waitFor();
    const go=async (path,selector)=>{
      await page.evaluate(path=>{window.location.hash='#/experiments/'+path},path);
      await page.locator(selector).first().waitFor();
      await capture(path.replace('/','-'));
    };
    await go('MARKET-LEAD-LAG-001','.ll-study');
    await page.getByRole('link',{name:/Open the lead-lag scanner/}).click();
    await page.getByRole('region',{name:'Lead-lag scanner'}).waitFor();
    await page.getByText(/Five ETFs.*5 tickers/).waitFor();
    await capture('relationships');
    await go('cotton-forecast','#cotton-forecast');
    const downloads=page.locator('#cotton-forecast a[download]');
    assert.equal(await downloads.count(),6);
    assert.equal(await downloads.evaluateAll(links=>links.every(a=>a.href.startsWith('data:'))),true);
    await go('rankings','#ranking-study');
    assert.match(await page.locator('#ranking-study').innerText(),/36/);
    if(frozen){
      const bytes=Buffer.from(frozen,'base64');
      const {groups}=JSON.parse(bytes).input;
      const panel=page.locator('.frz');
      const ticker=panel.getByRole('combobox');
      const days=panel.locator('.frz-days button');
      const listings=panel.locator('.frz-list button');
      const percent=value=>(100*value).toFixed(2)+'%';
      await ticker.selectOption('NVDA');
      assert.match(await panel.innerText(),/Outcomes pending/i);
      assert.equal(await days.count(),3);
      for(const [i,group] of groups.entries()){
        await days.nth(i).click();
        assert.match(await panel.locator('.frz-outcome h3').innerText(),new RegExp(['2026-12-22','2026-12-29','2027-01-21'][i]));
        assert.equal(await panel.locator('.frz-scores').count(),0);
        assert.equal(await days.nth(i).getAttribute('aria-pressed'),'true');
        assert.match(await days.nth(i).innerText(),new RegExp('^'+group.horizon+' session','i'));
        assert.equal(await days.nth(i).locator('strong').innerText(),percent(group.rows.find(row=>row.symbol==='NVDA').probability));
        assert.equal(await listings.count(),36);
        assert.deepEqual(await listings.evaluateAll(buttons=>buttons.map(b=>[b.querySelector('span').textContent,b.querySelector('b').textContent])),
          group.rows.map(row=>[row.symbol,percent(row.probability)]));
      }
      await listings.filter({hasText:'MSFT'}).click();
      assert.equal(await ticker.inputValue(),'MSFT');
      await panel.evaluate(e=>e.scrollIntoView());
      await capture('forecasts');
      const upload=panel.getByLabel('Load frozen forecasts');
      const altered=Buffer.from(bytes);
      altered[100]^=1;
      await upload.setInputFiles({name:'changed.json',mimeType:'application/json',buffer:altered});
      await panel.getByRole('alert').waitFor();
      assert.equal(await listings.count(),0);
      await upload.setInputFiles({name:'forward.json',mimeType:'application/json',buffer:bytes});
      await listings.first().waitFor();
      assert.equal(await listings.count(),36);
    }
    await go('opening','.opening-study');
    await page.getByRole('button',{name:'Run synthetic example'}).click();
    await page.getByText(/Inspect entries/).first().waitFor();
    await go('sector-risk','.sgr h1');
    const sector=page.locator('.sgr');
    const exclusions=sector.locator('.sgr-audit-row');
    const {sensitivity}=JSON.parse(readFileSync(new URL('../src/data/sectorAudit.json',import.meta.url)));
    assert.equal(await exclusions.count(),sensitivity.length);
    for(const [i,row] of sensitivity.entries()){
      const cells=await exclusions.nth(i).locator('span').allTextContents();
      assert.ok(cells[0].includes(row.excluded));
      assert.ok(cells[1].includes(row.sectorWins+'/21'));
      assert.ok(cells[2].includes(row.combinedWins+'/21'));
    }
    await sector.getByRole('button',{name:'Second half'}).click();
    await sector.getByRole('button',{name:'25 bp'}).click();
    await sector.getByRole('combobox').selectOption('5');
    assert.match(await sector.locator('.sgr-main').innerText(),/60 cycles per start.*25 bp/i);
    await sector.locator('button.sgr-grid').nth(1).click();
    await sector.locator('.sgr-plot button').nth(20).click();
    assert.match(await sector.locator('.sgr-inspect').innerText(),/Offset 20/i);
    await go('concentration','.sgc h1');
    const chart=page.locator('.sgc');
    const starts=chart.locator('.sgc-grid button');
    assert.equal(await starts.count(),20);
    await starts.first().click();
    const first=await chart.locator('dl').innerText();
    await starts.last().click();
    assert.notEqual(await chart.locator('dl').innerText(),first);
    const reference=chart.locator('svg path[fill=none]').first();
    const before=await reference.getAttribute('d');
    await chart.getByLabel('Growth benchmark').selectOption('2');
    assert.notEqual(await reference.getAttribute('d'),before);
    await chart.getByRole('img',{name:/SPY held throughout/}).waitFor();
    await chart.getByRole('button',{name:'Worst drawdown'}).click();
    await chart.getByRole('button',{name:'Middle start'}).click();
    assert.match(await chart.innerText(),/10th of 20 by return/i);
    for (const r of replays){
      await go('replay/'+r,'.rp h1');
    }
    await go('company-growth','iframe');
    await page.frameLocator('iframe').locator('table').first().waitFor();
    for (const p of classic){
      await go(p,'main h1');
      if(await page.locator('main [role=alert]').count())errors.push(p+' '+(await page.locator('main [role=alert]').first().innerText()).slice(0,100));
    }
    if(width===1380)for(const {id} of catalog.experiments){
      await page.evaluate(id=>{window.location.hash='#/experiments/'+id},id);
      await page.locator('.research-dossier').filter({hasText:id}).waitFor();
      await links(id);
    }
    console.log('Passed route checks:',width);
    await page.close();
  }
} finally { console.log('Errors:',errors);await browser.close() }
assert.deepEqual(errors,[]);
