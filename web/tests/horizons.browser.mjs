import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, sep, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {importPlaywright} from './playwright-module.mjs';

const {chromium} = await importPlaywright();
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'http://127.0.0.1:42185';
const types = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
const run_id = 'dashboard-001';
const name = 'test_momentum';
const snapshot = {
  run_id, decision_at:'2026-11-10T14:30:00Z',score_status:'saved',rejected:{expired:1},
  groups:['CSX','UNP'].map((ticker,i)=>({
    unit:i?'session':'minute',count:5,
    rows:[{ticker,rank:1,final_score:.2,confidence:.6,signal_scores:{[name]:.2},eligible:false,
      gate_flags:{research_only:true,signal_evidence:true},market_cap:null,sector:'Rail'}],
    signals:[{name,ticker,available_at:'2026-11-10T14:30:00Z',expires_at:i?'2026-11-17T21:00:00Z':'2026-11-10T14:35:00Z'}],
  })),
};
for (const width of [1380,390]) test('One symbol per horizon, then refuse a different run at '+width, async () => {
  const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE||undefined});
  try {
    const page=await browser.newPage({viewport:{width,height:950},serviceWorkers:'block'});
    const errors=[];
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.routeWebSocket(/.*/, socket=>socket.close());
    let changeRun=false;
    await page.route('**/*',async route=>{
      const request=route.request();
      const url=new URL(request.url());
      const reject=()=>{errors.push(request.url());return route.abort()};
      if(url.origin!==origin||request.method()!=='GET')return reject();
      const reply=json=>route.fulfill({json});
      if(url.pathname==='/api/auth/check')return reply({auth_required:false,authenticated:true});
      if(url.pathname==='/api/dashboard-data')return reply({
        pipeline:{run_id,status:'completed'},signals:[{name,version:'1',category:'technical',scope:{mode:'legacy',tickers:null,count:null,unit:null}}]
      });
      if(url.pathname==='/api/research/horizons' && url.search==='?run_id='+run_id)
        return reply(changeRun?{...snapshot,run_id:'other'}:snapshot);
      if(url.pathname.startsWith('/api/'))return reject();
      const file=resolve(dist,extname(url.pathname)?'.'+url.pathname:'index.html');
      if(!file.startsWith(resolve(dist)+sep))return reject();
      try{return route.fulfill({body:readFileSync(file),contentType:types[extname(file)]||'application/octet-stream'})}
      catch{return reject()}
    });
    await page.goto(origin+'/signals');
    const box=page.locator('.signal-horizons');
    const list=box.locator('ol.horizon-rows');
    try {
      await list.waitFor();
      assert.match(await list.innerText(),/CSX/);
      assert.doesNotMatch(await list.innerText(),/UNP/);
      await box.getByRole('combobox').selectOption(name);
      await box.getByText(/Only one stock received/).waitFor();
      await box.getByRole('searchbox').fill('UNP');
      assert.equal(await list.count(),0);
      await box.locator('.horizon-symbol-links').getByRole('button',{name:/UNP/}).click();
      assert.equal(await box.getByRole('combobox').inputValue(),'');
      assert.match(await list.innerText(),/UNP/);
      assert.doesNotMatch(await list.innerText(),/CSX/);
      assert.equal(await box.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      changeRun=true;
      await box.getByRole('button',{name:'Refresh'}).click();
      await box.getByText(/different dashboard run/).waitFor();
      assert.equal(await list.count(),0);
      assert.deepEqual(errors,[]);
    } catch(err) {throw Error([err,errors, (await page.locator('body').innerText()).slice(0,800)].join('\n'))}
  } finally {await browser.close()}
});
