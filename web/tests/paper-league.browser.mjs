// Built SPA, simulated HTTP and WebSocket. No Sigil backend or external connections.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importPlaywright } from "./playwright-module.mjs";

const {chromium}=await importPlaywright();
const root=fileURLToPath(new URL("../dist/",import.meta.url));
const data=JSON.parse(readFileSync(new URL("../src/components/PaperLeague/replay.json",import.meta.url)));
const origin="https://sigil.invalid";
const contest=JSON.parse(readFileSync(new URL("../src/components/PaperLeague/directional.json",import.meta.url)));
function directional(status){
  const partial=status==="partial";
  const dates=["2026-12-24","2026-12-28"];
  const rows=Object.fromEntries(Object.keys(contest.history.rows).map(k=>
    [k,{equity:9990,returnPct:-.1,maxDrawdownPct:.1,cost:10,turnoverPct:99.9}]));
  const curves=Object.fromEntries(Object.keys(rows).map(k=>[k,[10000,9990]]));
  return {digest:status==="wrong"?"unverified":contest.digest,state:status,asof:partial?dates[1]:null,
    result:partial?{dates,rows,curves,reviews:[{...contest.first,opened:dates[1]}],
      trades:[{strategy:"earnings",ticker:"ORCL",date:dates[1],decisionDate:dates[0],notional:150,cost:.15,reason:"OPEN",targetWeight:.015}]}:null};
}

test("paper-only dashboard, comparisons, ledger filters and missing data",async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE||undefined});
  try{
    for(const width of [1366,390,320]){
      const ctx=await browser.newContext({viewport:{width,height:940},serviceWorkers:"block"});
      const errors=[];
      let status="waiting";
      await ctx.addInitScript(()=>{
        window.WebSocket=class {static OPEN=1;readyState=1;close(){}};
      });
      await ctx.route("**/*",route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin!==origin || req.method()!=="GET") {
          errors.push(req.method()+" "+url.pathname);
          return route.abort();
        }
        const path=url.pathname;
        if(path==="/api/auth/check")return route.fulfill({json:{authenticated:true,auth_required:true}});
        if(path==="/api/paper-league"&&status==="down")return route.fulfill({status:503,body:"unavailable"});
        if(path==="/api/paper-league")return route.fulfill({json:{paperOnly:true,directional:directional(status),
          state:status,roundDigest:status==="wrong"?"mismatch":data.roundDigest,result:status==="partial"?data:null,asof:status==="partial"?data.dates.at(-1):null}});
        if(path.startsWith("/api/")){errors.push(path);return route.abort()}
        return route.fulfill({path:root+(path.startsWith("/assets/")?path.substring(1):"index.html")});
      });
      const page=await ctx.newPage();
      if(width===1366)await page.clock.install();
      page.setDefaultTimeout(5000);
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(origin+"/paper-league");
      await page.getByText("Waiting for the first completed session").waitFor();
      const check=async()=>assert.equal(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll("main,.paper-lab, .paper-lab section")].every(el=>el.scrollWidth<=el.clientWidth+1)),true,"overflow at "+width);
      await check();
      if(process.env.SIGIL_QA_OUT)await page.screenshot({path:process.env.SIGIL_QA_OUT+"/league-"+width+".png",fullPage:true});
      assert.equal(await page.locator("button.pl-rank").count(),7);
      // A direct switch used to leave replay returns above the unscored round.
      // Visiting the longer test first hid this reconciliation bug.
      for (let cycle=0;cycle<2;cycle++) {
        await page.getByText("Forward test",{exact:true}).click();
        await page.getByText("Starting allocations").waitFor();
        assert.equal(await page.locator("button.pl-rank").count(),0,"replay leaked into forward test");
        assert.equal(await page.locator(".pl-curve, .pl-ticket").count(),0);
        await page.getByText("2026 replay",{exact:true}).click();
        assert.equal(await page.locator("button.pl-rank").count(),7);
        assert.equal(await page.locator(".pl-curve").count(),1);
      }
      const signal=page.getByRole("combobox",{name:"Signal close"});
      assert.equal(await signal.inputValue(),"2026-12-07");
      await page.getByText(/Simulated at the Dec 8, 2026 open/).waitFor();
      await page.locator('button.pl-rank').filter({hasText:"SPY"}).click();
      assert.equal(await signal.count(),0);
      await page.locator('button.pl-rank').filter({hasText:"Study · 5 days"}).click();
      assert.equal(await signal.inputValue(),"2026-12-21");
      await page.getByText(/Simulated at the Dec 22, 2026 open/).waitFor();
      await page.getByRole("slider").press("Home");
      await page.getByText("Jul 9, 2026",{exact:true}).first().waitFor();
      await page.locator(".pl-ticket summary").click();
      await page.getByRole("searchbox").fill("AAPL");
      await page.locator(".pl-ticket td").filter({hasText:"AAPL"}).first().waitFor();
      await page.getByRole("button",{name:"Show all 36"}).click();
      assert.equal(await page.locator(".pl-tickers>div").count(),36);
      await check();
      await page.getByText("Longer test",{exact:true}).click();
      assert.equal(await page.locator(".pl-curve, .pl-ticket").count(),0);
      await page.getByLabel("Long-run metric").selectOption("2");
      await page.getByText("$203.39",{exact:true}).waitFor();
      await check();
      await page.getByText("Forward test",{exact:true}).click();
      await page.getByText("Starting allocations").waitFor();
      assert.equal(await page.locator("button.pl-rank").count(),0);
      await check();
      await page.getByRole("link",{name:"Signal contest"}).click();
      await page.getByText(/32\/36 eligible/).waitFor();
      assert.equal(await page.locator(".dl-rank").count(),0);
      await page.getByText("All 36 targets").click();
      assert.equal(await page.locator(".pl-tickers>div").count(),36);
      await page.getByRole("button",{name:"Supplier spillover"}).click();
      await page.getByText(/No qualifying supplier price shock/).waitFor();
      await page.getByRole("button",{name:"Energy exposure"}).click();
      await page.getByText(/Both below/).waitFor();
      await check();
      await page.getByText("901-session replay",{exact:true}).click();
      await page.getByRole("button",{name:"Earnings surprise"}).click();
      await page.getByText(/0.03 points/).waitFor();
      await page.getByText("88 / 180",{exact:true}).waitFor();
      assert.equal(await page.locator(".pl-curve").count(),1);
      await check();
      if(process.env.SIGIL_QA_OUT)await page.screenshot({path:process.env.SIGIL_QA_OUT+"/directions-"+width+".png",fullPage:true});
      await page.getByRole("slider").press("Home");
      await page.getByText("Forward contest",{exact:true}).click();
      assert.equal(await page.locator(".pl-curve, .dl-rank, .dl-stats").count(),0);
      if(width===1366){
        status="partial";
        await page.clock.fastForward(301000);
        await page.getByText("Net standings").waitFor();
        await page.getByText(/Inspect 1 simulated trade/).click();
        await page.getByRole("cell",{name:"ORCL"}).waitFor();
        status="down";
        await page.clock.fastForward(301000);
        await page.getByText(/Showing the last verified scores/).waitFor();
        assert.equal(await page.locator(".dl-rank").count(),6);
        status="wrong";
        await page.reload();
        await page.getByText(/Only the locked targets/).waitFor();
        assert.equal(await page.locator(".pl-curve").count(),0);
        status="waiting";
      }
      await page.getByRole("link",{name:"Risk & momentum"}).click();
      if(width===1366){
        for(const [state,copy] of [["partial","Incomplete prices"],["wrong","Feed unavailable"],["missing_config","Market data is unconfigured"]]){
          status=state;
          await page.reload();
          await page.locator(".pl-status").filter({hasText:copy}).waitFor();
          if(state==="partial"){
            await page.getByText("Forward test",{exact:true}).click();
            assert.equal(await page.locator("button.pl-rank").count(),7);
            status="down";
            await page.clock.fastForward(301000);
            await page.getByText(/Showing the last verified scores/).waitFor();
            assert.equal(await page.locator("button.pl-rank").count(),7);
            assert.equal(await page.getByText("Forward test",{exact:true}).getAttribute("aria-pressed"),"true");
            assert.equal(await page.getByText("Starting allocations").count(),0);
            status="partial";
            await page.clock.fastForward(301000);
            await page.locator(".pl-status").filter({hasText:copy}).waitFor();
          }
        }
      }
      assert.deepEqual(errors,[]);
      await ctx.close();
    }
  }finally{await browser.close()}
});
