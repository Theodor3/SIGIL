import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withDashboard } from "./dashboard-fixture.mjs";

const base="/experiments/corn-chain";
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
for (const width of [1380,390,320]) test("corn study links dated evidence and isolates costs at "+width,async()=>{
  await withDashboard({width,path:base,respond(){}},async page=>{
    const button=name=>page.getByRole("button",{name,exact:true});
    const activate=async name=>{
      await button(name).click();
      await page.getByRole("button",{name,exact:true,pressed:true}).waitFor();
    };
    const body=async()=>page.locator("article.cc").innerText();
    const view=async key=>{
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),key+" viewport overflow");
      if (dir) {
        mkdirSync(dir,{recursive:true});
        await page.screenshot({path:join(dir,"chain-"+key+"-"+width+".png")});
      }
    };
    await page.getByRole("heading",{name:"From Iowa weather to feed costs"}).waitFor();
    assert.match(await body(),/1.7 days/);
    assert.match(await body(),/-2.68%/);
    await view("first");
    await activate("May 13–19");
    assert.match(await body(),/3.8 days/);
    assert.match(await body(),/\+1.17%/);
    assert.match(await body(),/Drier 3/);
    await button("Temperature").click();
    assert.match(await body(),/Cooler 4/);
    await page.getByText(/nine crop districts/).click();
    assert.equal(await page.getByRole("region",{name:"Iowa crop districts"}).locator("tbody tr").count(),9);
    await view("districts");
    await activate("Planting & prices");
    assert.match(await body(),/No trade/);
    await activate("May 6–12");
    assert.match(await body(),/-2.78%/);
    await button("25 bp").click();
    assert.match(await body(),/-2.93%/);
    await page.getByRole("button",{name:/SPY · US stocks/}).click();
    await page.getByText(/What happened in the same part/).click();
    assert.match(await body(),/37 of 38/);
    assert.match(await body(),/-0.47 pp/);
    await view("market");
    await activate("Company costs");
    assert.match(await body(),/\$0.686/);
    await page.getByRole("combobox",{name:"Soybean meal change per ton"}).selectOption("-25.5");
    await activate("May 13–19");
    assert.equal(await page.getByRole("combobox",{name:"Soybean meal change per ton"}).inputValue(),"-25.5");
    assert.match(await body(),/Feed cost change\s+0¢/);
    await page.getByText(/All 49 feed/).click();
    assert.equal(await page.locator('td[aria-current="true"]').innerText(),"0.676");
    await view("cost");
    await button("Pilgrim’s Pride").click();
    assert.match(await body(),/43.9%/);
    await button("Tyson Foods").click();
    assert.match(await body(),/Unspecified/);
    await page.reload();
    await button("Company costs").waitFor();
    assert.equal(await button("Company costs").getAttribute("aria-pressed"),"true");
    assert.equal(await button("May 13–19").getAttribute("aria-pressed"),"true");
    await page.goto("https://sigil.test"+base+"?week=2024-05-26");
    await page.getByText(/No exact match/).waitFor();
    assert.equal(await page.getByRole("group",{name:"Inspect evidence"}).count(),0);
    await button("May 6–12, 2024").click();
    await button("Iowa weather").waitFor();
  });
});
