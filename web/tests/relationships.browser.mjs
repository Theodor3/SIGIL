// Pass a private html from build-relationships.mjs with the 39-symbol archive.
import {importPlaywright} from "./playwright-module.mjs";
import assert from "node:assert/strict";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {readFileSync,mkdirSync} from "node:fs";

if(!process.argv[2]?.endsWith(".html"))throw Error("Provide a standalone .html file");
const url=pathToFileURL(resolve(process.argv[2])).href;
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
if(dir)mkdirSync(dir,{recursive:true});
const {chromium}=await importPlaywright();
const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE||undefined});
try{
  for(const width of [1380,1024,768,390,320]){
    const page=await browser.newPage({viewport:{width,height:900},offline:true,serviceWorkers:"block"});
    const errors=[];
    page.setDefaultTimeout(6500);
    page.on("pageerror",err=>errors.push(err.message));
    page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
    await page.routeWebSocket(/.*/,ws=>{errors.push("WebSocket attempt");ws.close()});
    await page.route("**/*",route=>{
      if(route.request().url()===url)return route.continue();
      errors.push("Unexpected request");return route.abort();
    });
    const button=name=>page.getByRole("button",{name,exact:typeof name==="string"});
    const field=name=>page.getByRole("combobox",{name,exact:true});
    const loc=selector=>page.locator(selector);
    const content=selector=>loc(selector).textContent();
    async function fits(stage) {
      const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert.ok(extra<2,stage+" at "+width+" overflows by "+extra);
      if(dir&&(width===1380||width===390))await page.screenshot({path:join(dir,stage+width+".png"),fullPage:true});
    }
    try{
      await page.goto(url);
      await page.getByText("393 kept sign").waitFor();
      assert.match(await content(".rel-counts"),/348 flipped/);
      assert.match(await content(".rel-counts strong"),/0.119.*0.030/);
      assert.match(await content(".rel-benchmark"),/0 of 38.*0.1249/);
      assert.match(await content(".rel-result"),/XOM → CVX · 7 sessions.*Sign reversed/);
      // OXY overtakes SLB in the later sample. It cannot replace a frozen pick.
      const sameDay=await loc(".rel-concurrent button").allTextContents();
      assert.deepEqual(sameDay.map(s=>s.split(" ")[0]),["CVX","COP","SLB"]);
      assert.match(sameDay[0],/0.811/);
      assert.equal(await content(".rel-now strong"),"+0.794");
      const pick=loc(".rel-bars button[aria-pressed=true]");
      assert.match(await pick.getAttribute("aria-label"),/XOM → CVX · 7 sessions.*0.145/);
      await fits("overview");
      await button("Swap tickers").click();
      assert.equal(await field("Focus ticker").locator("option:checked").textContent(),"CVX");
      assert.match(await pick.getAttribute("aria-label"),/XOM → CVX · 7 sessions.*0.145/);
      await button("Covariance").click();
      await button("252 sessions").click();
      assert.equal(await content(".rel-now strong"),"+2.125");
      const slider=page.getByRole("slider");
      await slider.press("Home");
      assert.equal(await slider.inputValue(),"252");
      assert.notEqual(await content(".rel-now strong"),"+2.125");
      await button("Latest").click();
      assert.equal(await slider.inputValue(),"2300");
      await button(/All 39 × 39/).click();
      assert.equal(await loc(".rel-heat td").count(),1521);
      await fits("matrix");
      await button(/^CORN \/ DBA covariance/).click();
      await button("Collapse").click();
      assert.equal(await content(".rel-rolling .rel-key"),"CORN / DBA");
      await field("Search range").selectOption("90");
      await page.getByText(/All 741 pairs.*90 sessions/).waitFor();
      assert.equal(await loc(".rel-bars button").count(),180);
      await field("Inspect a pair").selectOption({label:"AAPL / MSFT"});
      assert.equal(await content(".rel-rolling .rel-key"),"AAPL / MSFT");
      await loc(".rel-neighbors button").first().click();
      assert.equal(await loc(".rel-neighbors button[aria-pressed=true]").count(),1);
      await field("Filter peers").selectOption("reversed");
      for(const s of await loc(".rel-ranks tbody td:last-child").allTextContents())assert.equal(s,"Sign reversed");
      await field("Filter peers").selectOption("all");
      await button("Show all 38 peers").click();
      assert.equal(await loc(".rel-ranks tbody tr").count(),38);
      if(width===1380){
        const saved=page.waitForEvent("download");
        await button("Export scan ↓").click();
        const file=await saved, savedRows=JSON.parse(readFileSync(await file.path(),"utf8"));
        assert.equal(savedRows.rows.length,38);
        assert.equal(savedRows.maxLag,90);
        assert.equal(savedRows.focus,"AAPL");
        assert.equal(savedRows.rows[0].test.n,690-Math.abs(savedRows.rows[0].lag));
      }
      await field("Archive").selectOption({label:"Five ETFs"});
      await page.getByText(/All 10 pairs/).waitFor();
      assert.equal(await loc(".rel-heat td").count(),25);
      await fits("funds");
      const upload=payload=>loc("input[type=file]").setInputFiles({name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(payload))});
      await upload({rows:[]});
      await page.getByRole("alert").waitFor();
      assert.equal(await loc(".rel-heat td").count(),25);
      const rows=Array.from({length:61},(_,i)=>({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),AA:3,BB:100+i}));
      await upload({rows});
      await page.getByText("No estimated delay").waitFor();
      assert.equal(await pick.count(),0);
      assert.equal(await content(".rel-now strong"),"—");
      assert.equal(await button("90 sessions").isDisabled(),true);
      assert.match(await content(".rel-warning"),/stale/);
      assert.match(await content(".rel-ranks tbody"),/no lag/);
      await fits("missing");
      const short=Array.from({length:253},(_,i)=>({date:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),AA:100+Math.sin(i*i),BB:100+Math.cos(i*1.3)}));
      await upload({rows:short});
      await loc(".rel-cloud").waitFor();
      assert.equal(await field("Search range").inputValue(),"5");
      assert.match(await content(".rel-benchmark"),/65 time shifts/);
      await field("Search range").selectOption("20");
      await page.getByText("Chance check unavailable").waitFor();
      await upload({rows:short.map(r=>({...r,AA:90}))});
      await page.getByText("No estimated delay").waitFor();
      assert.equal(await loc(".rel-cloud").count(),0);
      assert.equal(await field("Search range").inputValue(),"5");
      assert.deepEqual(errors,[]);
      console.log(width+" px passed: delay, swap, covariance, replay, matrix, all pairs, map, filters, archive and imports");
    }catch(e){console.error(width,errors);throw e}
    finally{await page.close()}
  }
}finally{await browser.close()}
