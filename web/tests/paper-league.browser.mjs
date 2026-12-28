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
const oil=JSON.parse(readFileSync(new URL("../src/components/PaperLeague/oil.json",import.meta.url)));
function directional(status){
  const partial=status==="partial";
  const dates=["2026-12-24","2026-12-28"];
  const rows=Object.fromEntries([...Object.keys(contest.history.rows),"confirmed","rolling"].map(k=>
    [k,{equity:9990,returnPct:-.1,maxDrawdownPct:.1,cost:10,turnoverPct:99.9}]));
  const curves=Object.fromEntries(Object.keys(rows).map(k=>[k,[10000,9990]]));
  return {digest:status==="wrong"?"unverified":contest.digest,state:status,asof:partial?dates[1]:null,
    result:partial?{dates,rows,curves,confirmation:oil.confirmation,rollingLock:oil.rollingLock,
      reviews:[{...contest.first,models:{...contest.first.models,...oil.first},opened:dates[1]}],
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
      await page.getByRole("link",{name:"Oil & earnings"}).click();
      await page.getByText("Does oil confirm earnings?",{exact:true}).waitFor();
      await page.getByText(/95 completed/).waitFor();
      await check();
      if(process.env.SIGIL_QA_OUT)await page.screenshot({path:process.env.SIGIL_QA_OUT+"/oil-"+width+".png",fullPage:true});
      await page.getByRole("button",{name:"63 sessions"}).click();
      await page.getByText(/90 completed · 5 pending/).waitFor();
      await page.getByText("Inspect individual reports").click();
      await page.getByRole("combobox",{name:"Outcome",exact:true}).selectOption("Pending");
      assert.equal(await page.locator(".ix tbody tr").count(),5);
      await page.getByRole("button",{name:"21 sessions"}).click();
      await page.getByText("No reports in this selection.").waitFor();
      await page.getByRole("combobox",{name:"Outcome",exact:true}).selectOption("Reversed");
      await page.getByRole("combobox",{name:"Company",exact:true}).selectOption("COP");
      assert.equal(await page.locator(".ix tbody tr").count(),7);
      await page.getByRole("combobox",{name:"Benchmark"}).selectOption("peers");
      await page.getByRole("combobox",{name:"Sample"}).selectOption("long");
      await page.getByRole("combobox",{name:"Surprise"}).selectOption("Negative");
      await check();
      await page.getByRole("link",{name:"Priced in?"}).click();
      await page.getByRole("heading",{name:"Was the earnings surprise priced in?"}).waitFor();
      assert.equal(await page.locator(".dl-switch [aria-current=page]").count(),1);
      assert.equal(await page.locator(".pl-curve, .dl-rank, .ix").count(),0);
      await page.getByText(/83 reports · 19 reporting quarters/).waitFor();
      const gap=page.locator(".pi-verdict");
      assert.match(await gap.innerText(),/-5\.47 pp/);
      await page.getByText(/156 forecasts · 34 reporting quarters/).waitFor();
      const reversal=page.locator(".pi-energy");
      const period=page.getByRole("combobox",{name:"Portfolio sample"});
      const month=reversal.getByRole("slider",{name:"Energy replay date"});
      assert.match(await reversal.innerText(),/\+14\.45%/);
      assert.match(await page.locator(".pi-placebo-result").innerText(),/\+3\.14 pp/);
      assert.match(await page.locator(".pi-portfolio").innerText(),/-0\.84 pp/);
      await check();
      if(process.env.SIGIL_QA_OUT)await page.screenshot({path:process.env.SIGIL_QA_OUT+"/pricing-"+width+".png",fullPage:true});
      await page.getByRole("link",{name:/Five-stock replay/}).click();
      assert.equal(new URL(page.url()).hash,"#energy-replay");
      assert.ok(await reversal.getByRole("heading",{name:/trade the reversal/}).isVisible());
      await month.press("Home");
      assert.equal(await month.getAttribute("aria-valuetext"),"2020-10-23");
      await period.selectOption("earlier");
      assert.equal(await month.getAttribute("aria-valuetext"),"2020-06-09");
      assert.match(await reversal.innerText(),/-8\.13%/);
      await reversal.getByText("Inspect the reversal rules and cost sensitivity").click();
      await reversal.getByText(/-9.18 points/).waitFor();
      await check();
      await period.selectOption("yahooRecent");
      assert.match(await reversal.innerText(),/\$57,394/);
      await page.getByText("Check trading costs and timing").click();
      await page.getByRole("combobox",{name:"Benchmark",exact:true}).selectOption("spy");
      assert.match(await gap.innerText(),/-3\.05 pp/);
      await page.getByText("Inspect individual reports").click();
      const reports=page.locator(".pi-events tbody tr");
      assert.equal(await reports.count(),10);
      await page.getByRole("button",{name:"Show more reports"}).click();
      assert.equal(await reports.count(),30);
      await page.getByRole("combobox",{name:"Company",exact:true}).selectOption("COP");
      await page.getByRole("combobox",{name:"Prior move",exact:true}).selectOption("behind");
      assert.ok(await reports.count()>0);
      for(const row of await reports.all()){
        assert.match(await row.innerText(),/^COP .*Against EPS/s);
        assert.equal(await row.locator('a[href^="https://www.sec.gov/Archives/edgar/data/1163165/"]').count(),2);
      }
      await page.getByRole("combobox",{name:"Event sample",exact:true}).selectOption("earlier");
      await page.getByText(/113 reports · 25 reporting quarters/).waitFor();
      assert.match(await page.locator(".pi-placebo-result").innerText(),/-0\.89 pp/);
      assert.equal(await page.locator(".pi-events").getAttribute("open"),null);
      await page.getByText("Inspect individual reports").click();
      assert.equal(await page.getByRole("combobox",{name:"Company",exact:true}).inputValue(),"All");
      assert.match(await gap.innerText(),/\+1\.15 pp/);
      await page.getByRole("combobox",{name:"Benchmark",exact:true}).selectOption("peers");
      assert.match(await gap.innerText(),/\+1\.41 pp/);
      await page.getByRole("combobox",{name:"Forecast sample",exact:true}).selectOption("iex");
      await page.getByText(/27 forecasts · 7 reporting quarters/).waitFor();
      await page.getByText("Check timing, outliers and oil direction").click();
      await check();
      await page.getByRole("link",{name:"Market regimes"}).click();
      await page.getByRole("heading",{name:"When did energy stocks reverse?"}).waitFor();
      assert.equal(await page.locator(".dl-switch [aria-current=page]").count(),1);
      assert.equal(await page.locator(".pi-events, .dl-rank, .pl-curve, .ix").count(),0);
      const quarters=page.locator(".rg-quarter");
      const panel=page.locator(".mc-panel");
      const history=page.locator(".mc-test");
      const active=page.locator(".rg-inspect");
      const mix=page.locator(".rg-mix");
      const replay=page.locator(".rg-replay");
      const choose=name=>page.getByRole("combobox",{name,exact:true});
      const press=name=>page.getByRole("button",{name,exact:true}).click();
      assert.equal(await quarters.count(),44);
      assert.match(await active.innerText(),/2026 Q3/);
      assert.match(await panel.locator("figcaption").innerText(),/OXY.*0\.39×.*14 of 21/);
      assert.match(await history.innerText(),/28 of 55 agreed/);
      assert.match(await mix.innerText(),/\+3\.37 pp/);
      assert.match(await replay.innerText(),/\$56,951/);
      await check();
      if(process.env.SIGIL_QA_OUT)await page.screenshot({path:process.env.SIGIL_QA_OUT+"/regimes-"+width+".png",fullPage:true});
      await press("Track COP");
      const slider=page.getByRole("slider",{name:"Conviction date"});
      await slider.press("Home");
      assert.equal(await slider.getAttribute("aria-valuetext"),"2026-06-29");
      assert.match(await panel.locator("figcaption").innerText(),/COP/);
      await press("Latest close");
      assert.equal(await slider.getAttribute("aria-valuetext"),"2026-12-24");
      await history.getByText("Check confidence by volatility and forecast accuracy").click();
      assert.match(await history.innerText(),/0\.2570/);
      await history.getByText("Inspect conviction before individual reports").click();
      assert.equal(await history.locator("tbody tr").count(),196);
      await choose("Conviction sample").selectOption("recent");
      assert.match(await history.innerText(),/8 of 23 agreed/);
      assert.match(await history.innerText(),/\+0\.49 pp/);
      assert.equal(await history.locator("tbody tr").count(),83);
      await choose("Conviction sample").selectOption("earlier");
      assert.match(await history.innerText(),/20 of 32 agreed/);
      assert.equal(await history.locator("tbody tr").count(),113);
      await quarters.nth(7).click();
      await quarters.nth(7).press("Home");
      assert.match(await active.innerText(),/2012 Q1/);
      await quarters.first().press("End");
      assert.match(await active.innerText(),/2026 Q3/);
      await page.getByText("Compare all four splits").click();
      await page.getByText("Check uncertainty and price sources").click();
      for(const axis of ["Correlation","Market trend"]){
        await press(axis);
        assert.match(await mix.innerText(),/Unavailable/);
      }
      await press("Oil");
      assert.match(await mix.innerText(),/\+3\.31 pp/);
      await press("Volatility");
      await choose("Replay sample").selectOption("earlier");
      assert.match(await replay.innerText(),/\$7,496/);
      await choose("Replay sample").selectOption("iex");
      await choose("Trading cost").selectOption("stress");
      assert.match(await replay.innerText(),/25 basis points/);
      await choose("Replay sample").selectOption("recent");
      await page.getByText("How the portfolios work").click();
      assert.match(await replay.innerText(),/\$55,449/);
      await check();
      await page.getByRole("link",{name:"Back to Priced in?"}).click();
      await page.getByRole("heading",{name:"Was the earnings surprise priced in?"}).waitFor();
      assert.equal(await page.locator(".mc-panel,.rg-replay").count(),0);
      await page.getByRole("link",{name:/See the competing portfolios/}).click();
      await page.getByText(/5 of 5 active energy signals/).waitFor();
      await page.getByRole("button",{name:"Rolling oil"}).click();
      await page.getByText(/0 of 5 active energy signals/).waitFor();
      await page.getByRole("button",{name:"901-session replay"}).click();
      await page.getByText(/lost 0.44 percentage points/).waitFor();
      assert.equal(await page.locator(".dl-rank").count(),8);
      await page.getByRole("button",{name:"Pre-filing oil"}).click();
      await page.getByText(/gained 0.35 percentage points/).waitFor();
      await check();
      await page.getByRole("button",{name:"Forward contest"}).click();
      await page.getByRole("button",{name:"Earnings surprise"}).click();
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
        assert.equal(await page.locator(".dl-rank").count(),8);
        await page.getByRole("button",{name:"Rolling oil"}).click();
        await page.getByText(/0 of 5 active energy signals/).waitFor();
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
