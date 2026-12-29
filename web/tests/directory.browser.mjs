import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withDashboard } from "./dashboard-fixture.mjs";
import { destinations } from "../src/lib/studyDirectory.ts";
const asset=name=>readFileSync(new URL("../dist/research/"+name+".json",import.meta.url));
const publication=asset("experiments");
const total=JSON.parse(publication).experiments.length+destinations.length;
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
async function check(page,width,name){
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" overflow");
  if(dir){mkdirSync(dir,{recursive:true});await page.screenshot({path:join(dir,name+"-"+width+".png")});}
}
for(const width of [1380,390]) {
 test("search the full index, persist votes and compare factors at "+width,async()=>{
  await withDashboard({width,path:"/experiments/research-signals",respond(){}},async page=>{
    for(const name of ["experiments","updates","diversified-history"]){
      await page.route("https://sigil.test/research/"+name+".json",route=>route.fulfill({
        body:asset(name),contentType:"application/json"}));
    }
    await page.route(url=>url.pathname==="/experiments"&&url.origin==="https://sigil.test", route=>route.fulfill({
      body:readFileSync(new URL("../dist/index.html",import.meta.url)),contentType:"text/html"}));
    await page.goto("https://sigil.test/experiments");
    const directory=page.getByRole("region",{name:"Research directory"});
    await directory.getByText(/published studies reviewed/).waitFor();
    const rows=directory.locator("li[data-format]");
    // URL-driven filters commit on the next React render. A click can resolve first.
    const filter=async name=>{
      await directory.getByRole("button",{name}).click();
      await directory.getByRole("button",{name,pressed:true}).waitFor();
    };
    const clear=async()=>{
      await directory.getByRole("button",{name:"Clear filters"}).click();
      await directory.getByRole("button",{name:/^All /,pressed:true}).waitFor();
      await directory.getByRole("button",{name:"Clear filters"}).waitFor({state:"hidden"});
    };
    assert.equal(await rows.count(),total);
    const chain=directory.getByRole("link",{name:"From Iowa weather to feed costs",exact:true});
    assert.equal(await chain.getAttribute("href"),"/experiments/corn-chain");
    await check(page,width,"directory");
    const search=page.getByRole("searchbox",{name:"Find a study"});
    await search.fill("Fed decisions");
    const fed=directory.getByRole("link",{name:"Fed decisions",exact:true});
    assert.equal(await fed.getAttribute("href"),"/experiments/replay/fed");
    await directory.getByRole("button",{name:"Vote for Fed decisions",exact:true}).click();
    await page.reload();
    await filter(/My votes 1/);
    assert.equal(await rows.count(),1);
    await directory.getByRole("button",{name:"Remove vote for Fed decisions",exact:true}).click();
    await directory.getByText("No votes to show").waitFor();
    await clear();
    await filter(/Maps 14\b/);
    assert.equal(await rows.count(),14);
    assert.equal(await rows.locator('h3 a[href^="/markets?view=exposure"]').count(),9);
    assert.equal(await directory.getByRole("link",{name:"Natural gas map"}).getAttribute("href"),"/experiments/natural-gas");
    await directory.getByRole("link",{name:"NYC subway map"}).waitFor();
    await clear();
    await filter(/Ideas 3/);
    assert.equal(await rows.count(),3);
    await directory.getByRole("button",{name:/Vote for Can an early warning/}).click();
    await clear();
    await directory.getByRole("link",{name:"Combined factor comparison"}).click();
    const blend=page.getByRole("region",{name:"Combined factor comparison"});
    await blend.getByRole("heading",{name:"Combined factor comparison"}).waitFor();
    await check(page,width,"combined");
    await blend.getByRole("button",{name:"Beta + momentum"}).click();
    assert.equal(await blend.getByRole("combobox",{name:"Factor 1"}).inputValue(),"Beta");
  });
 });
 test("candidate signals stay distinct from scores and expose underlying results at "+width, async()=>{
  await withDashboard({width,path:"/experiments/research-signals",respond(){}},async page=>{
    const stats=page.locator(".rp-stats");
    await stats.getByText("88",{exact:true}).waitFor();
    await check(page,width,"signals");
    for(const [name,text] of [["Fed direction","17 changes"],["Subway demand","0.93% higher"],["Volume confirmation","8 of 21"]]){
      await page.getByRole("button",{name,exact:true}).click();
      assert.ok((await stats.innerText()).includes(text));
      if (name==="Volume confirmation") {
        const dates=await page.locator(".signal-research tbody tr td:first-child").allTextContents();
        assert.equal(dates.length,21);
        assert.deepEqual(dates,dates.slice().sort());
      }
      await check(page,width,"signal-"+name.split(" ")[0]);
    }
  });
 });
}
