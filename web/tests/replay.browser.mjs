// Exercise real built client code with entirely local data. No listening port or backend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importPlaywright } from './playwright-module.mjs';
const {chromium}=await importPlaywright();
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const base="http://127.0.0.1:42185";
const types={'.js':'text/javascript','.html':'text/html','.json':'application/json','.css':'text/css','.txt':'text/plain','.csv':'text/csv'};
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
if(dir)mkdirSync(dir,{recursive:true});
for(const width of [1380,390])test('Study navigation, controls, links, and local replay at '+width,async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE||undefined});
  try{
    const page=await browser.newPage({viewport:{width,height:950},serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const errors=[];
    const board={version:1,tasks:[],archive:[],runs:[]};
    page.on('pageerror',err=>errors.push(err.message));
    await page.routeWebSocket(/.*/,socket=>socket.close());
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()!=='GET'||url.origin!==base){errors.push(req.url());return route.abort();}
      if(url.pathname==='/api/auth/check')return route.fulfill({json:{auth_required:false,authenticated:true}});
      if(url.pathname==='/api/dev-board' && req.headers()['x-sigil-board']==='1')return route.fulfill({json:board});
      if(url.pathname==='/api/dashboard-data' && url.search==='?view=overview'){
        const rows=[.91,.6,.3,0,0].map((v,i)=>({ticker:'TEST'+i,rank:i+1,sector:i<3?'Energy':'Ag',
          gate_flags:{confidence:i<2,signal_evidence:i!==4},signal_scores:i===4?{}:{growth:v},final_score:v}));
        return route.fulfill({json:{score_status:'saved',top_ideas:rows,pipeline:{run_id:'synthetic',status:'completed',universe_size:100,last_run:null}}});
      }
      if(url.pathname.startsWith('/api/')){errors.push(url.pathname);return route.abort();}
      let file=resolve(dist,'.'+url.pathname);
      if(!file.startsWith(resolve(dist)+sep)||!extname(file))file=resolve(dist,'index.html');
      if(!existsSync(file))return route.fulfill({status:404,body:'Missing'});
      return route.fulfill({body:readFileSync(file),contentType:types[extname(file)]||'application/octet-stream'});
    });
    const check=async(name)=>{
      await page.locator('h1').first().waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'overflow on '+name);
      assert.equal(await page.locator('.rp').evaluateAll(els=>els.some(e=>e.scrollWidth>e.clientWidth+2)),false,name+' body overflow');
      if(dir)await page.screenshot({path:resolve(dir,name+'-'+width+'.png')});
    };
    await page.goto(base+'/experiments');
    await page.getByRole('searchbox',{name:"Find a study"}).waitFor();
    await check('studies');
    await page.getByRole('link',{name:'Corn planting replay',exact:true}).click();
    await page.getByRole('heading',{name:/How much corn/}).waitFor();
    await check('corn');
    await page.getByRole('combobox',{name:/Season/}).selectOption('2019');
    assert.match(await page.locator('.rp-stats').innerText(),/2019/);
    await page.getByRole('button',{name:'25 bp'}).click();
    assert.match(await page.locator('.rp').innerText(),/-18\.69%/);
    await page.locator('.rp nav a').nth(1).click();
    await page.getByRole('heading',{name:/weaker dollar/i}).waitFor();
    await check('cross');
    assert.match(await page.locator('.rp').innerText(),/-32\.42%/);
    await page.getByRole('button',{name:/2017/}).click();
    await page.getByRole('slider').first().press('Home');
    await page.locator('.rp nav a').nth(2).click();
    await page.getByRole('heading',{name:/follow the Fed/i}).waitFor();
    await check('fed');
    await page.getByRole('button',{name:'Hold',exact:true}).click();
    assert.match(await page.locator('.rp-stats').innerText(),/No trade/);
    await page.locator('.rp nav a').nth(3).click();
    await page.getByLabel('Load crossMarket.json and fedDepth.json').waitFor();
    await page.getByLabel('Meeting').selectOption('KXFED-27MAR');
    assert.match(await page.locator('.rp-stats').first().innerText(),/2,592\.55/);
    await check('odds');
    await page.getByRole('button',{name:"Second",exact:true}).click();
    await page.getByRole('button',{name:"10",exact:true}).click();
    assert.match(await page.locator('.rp-stats').last().innerText(),/At best ask\s*8/);
    await page.locator('.rp nav a').nth(4).click();
    await page.getByLabel('Exclude March 2020').check();
    assert.match(await page.locator('.rp').innerText(),/68.36/);
    await check('sterling');
    await page.locator('.rp nav a').nth(5).click();
    await page.getByRole('button',{name:'Wet days'}).click();
    assert.match(await page.locator('.rp-stats').innerText(),/219,725/);
    await check('transit');
    await page.locator('.rp nav a').nth(6).click();
    await page.getByRole('heading',{name:/Does volume help/}).waitFor();
    assert.match(await page.locator('.rp-stats').innerText(),/8 of 21/);
    await check('volume');
    await page.getByRole('button',{name:'Growth',exact:true}).click();
    await page.getByRole('button',{name:'Last 50'}).click();
    await page.locator('.rp h2').filter({hasText:'2021-12-10'}).waitFor();
    assert.match(await page.locator('.rp table').innerText(),/187\.34/);
    await check('volume-growth');
    await page.locator('.rp nav a').first().click();
    await page.locator('.rp-link').click();
    await page.locator('#corn-planting').waitFor();
    const crop=page.locator('#corn-planting');
    await crop.getByRole('combobox',{name:/^Order/}).selectOption('gap');
    const states=crop.locator('.sga-region');
    assert.equal(await states.count(),18);
    await crop.getByRole('combobox',{name:/Inspect a state/}).selectOption('Illinois');
    assert.match(await crop.locator('.sga-side').innerText(),/Illinois vs\./);
    assert.equal(await crop.getByRole('button',{name:/^Illinois,/}).getAttribute('aria-pressed'),'true');
    await crop.getByRole('button',{name:/^Iowa,/}).press('Enter');
    assert.equal(await crop.getByRole('combobox',{name:/Inspect a state/}).inputValue(),'Iowa');
    assert.equal(await page.locator('#corn-planting tbody tr').count(),18);
    for(const f of ['raw-usda-20240513.txt','data.csv','data.json']){
      assert.equal(await page.evaluate(async f=>(await fetch('/research/corn-planting/'+f)).status,f),200);
    }
    await page.goto(base+'/');
    await page.locator('.market-tile').first().waitFor();
    assert.equal(await page.locator('.market-tile').count(),5);
    const bg=await page.locator('.market-tile').evaluateAll(xs=>xs.map(el=>[getComputedStyle(el).backgroundImage,getComputedStyle(el).backgroundColor]));
    assert.equal(bg.filter(([pattern])=>pattern!=='none').length,1);
    assert.ok(new Set(bg.map(b=>b[1])).size>=4);
    await page.locator('.market-filters input').fill('TEST3');
    assert.match(await page.locator('.market-tile').innerText(),/0.00/);
    await page.getByRole('button',{name:'Reset',exact:true}).click();
    await page.getByRole('button',{name:'ETF history'}).click();
    await page.locator('.market-plot').waitFor();
    await page.getByRole('button',{name:'1M',exact:true}).click();
    await page.locator('.market-plot').press('Home');
    assert.equal(await page.locator('.market-plot').getAttribute('aria-valuenow'),'1');
    await page.getByRole('button',{name:'Equity returns'}).click();
    const bars=[];
    for(let day=Date.UTC(2025,0,2);bars.length<253;day+=86400000){
      const d=new Date(day);
      if([0,6].includes(d.getUTCDay()))continue;
      bars.push({date:d.toISOString().slice(0,10),close:100,adj:bars.length===252?102:100,volume:10000});
    }
    const generatedUtc='2026-01-15T00:01:00Z';
    const snapshot={asOf:bars.at(-1).date,generatedUtc,omitted:[],rows:[{
      ticker:'TEST',sector:'Synthetic',receivedUtc:generatedUtc,sourceUrl:'https://query1.finance.yahoo.com/v8/finance/chart/TEST?fixture',
      sha256:'0'.repeat(64),bars,
    }]};
    const upload=()=>page.locator('.tape input[type=file]').setInputFiles({
      name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot)),
    });
    await upload();
    await page.locator('.tape-group button').waitFor();
    assert.match(await page.locator('.tape-summary').innerText(),/\+2\.00%/);
    await check('equities');
    bars[14].volume=-10;
    await upload();
    assert.match(await page.locator('.tape [role=alert]').innerText(),/Previous snapshot/);
    assert.equal(await page.locator('.tape-group button').count(),1);
    const nav=page.getByRole('navigation',{name:'Primary'});
    if(width===390)await nav.locator('summary').click();
    await nav.getByRole('link',{name:'Dev Board'}).click();
    await page.locator('.dev-board .db-live').waitFor();
    assert.equal(new URL(page.url()).pathname,'/dev-board');
    if(width===390)assert.match(await nav.locator('summary').innerText(),/Dev Board/);
    else assert.equal(await nav.getByRole('link',{name:'Dev Board'}).getAttribute('aria-current'),'page');
    await check('dev-board');
    const create=page.getByRole('button',{name:/New card/});
    assert.equal(await create.isEnabled(),true);
    await page.getByLabel('Open snapshot').setInputFiles({
      name:'board.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...board,format:'sigil.dev-board'}))
    });
    const restore=page.getByRole('button',{name:'Return to board'});
    await restore.waitFor();
    assert.equal(await create.count(),0);
    await restore.click();
    await page.locator('.dev-board .db-live').waitFor();
    await nav.getByRole('link',{name:'Studies',exact:true}).click();
    await page.getByRole('link',{name:/Cotton forecast revisions/}).click();
    const cotton=page.locator('#cotton-forecast');
    await cotton.waitFor();
    assert.equal(await cotton.locator('.cotton-country').count(),8);
    assert.equal(await cotton.locator('tbody tr').count(),9);
    assert.equal(await cotton.locator('.cotton-world b').innerText(),'−1,580');
    await cotton.getByLabel('Inspect a country').selectOption('BRA');
    assert.equal(await cotton.locator('.cotton-inspector strong').innerText(),'0');
    await cotton.getByRole('button',{name:'Exports'}).click();
    assert.equal(await cotton.locator('.cotton-inspector strong').innerText(),'+500');
    assert.equal(await cotton.locator('.cotton-world b').innerText(),'+625');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'cotton page overflow');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
