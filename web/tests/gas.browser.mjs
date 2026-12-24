import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withDashboard } from "./dashboard-fixture.mjs";

const base="/experiments/natural-gas";
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
for (const width of [1380,390,320]) test("gas map follows weather, storage and earnings at "+width,async()=>{
  await withDashboard({width,path:base,respond(){}},async page=>{
    const button=(name,pressed)=>page.getByRole("button",{name,exact:true,pressed});
    const activate=async name=>{
      await button(name).click();
      await button(name,true).waitFor();
    };
    const body=()=>page.locator("article.gm").innerText();
    const view=async key=>{
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),key+" viewport overflow");
      if (dir) {
        mkdirSync(dir,{recursive:true});
        await page.screenshot({path:join(dir,"gas-"+key+"-"+width+".png"),fullPage:key==="initial"});
      }
    };
    await page.getByRole("heading",{name:"Natural gas map",exact:true}).waitFor();
    const place=page.getByRole("combobox",{name:"Selected state"});
    assert.equal(await place.inputValue(),"PA");
    assert.equal(await page.locator(".gm-us path[role=button]").count(),48);
    assert.match(await body(),/4 Bcf more/);
    assert.match(await body(),/343 HDD/);
    assert.match(await body(),/\$315\.4M/);
    await view("initial");
    await activate("Temperature forecast");
    await place.selectOption("FL");
    await button("Florida",true).waitFor();
    assert.match(await body(),/Split outlook/);
    assert.match(await body(),/Panhandle below normal/);
    assert.match(await body(),/None of these four/);
    await activate("Texas");
    assert.equal(await place.inputValue(),"TX");
    await activate("Storage");
    assert.match(await body(),/136 Bcf drawn/);
    assert.match(await body(),/−\$115\.4M/);
    await activate("SM");
    assert.match(await body(),/\$182\.3M/);
    await activate("Jan 17");
    await button("Jan 11–17",true).waitFor();
    assert.match(await body(),/19 Bcf less/);
    assert.match(await body(),/\$182\.3M/);
    await activate("Jan 25–31");
    assert.match(await body(),/6 Bcf more/);
    await activate("Gas deliveries");
    const month=await page.locator(".gm-readout").textContent();
    await activate("Jan 18–24");
    assert.equal(await page.locator(".gm-readout").textContent(),month);
    await activate("Producers");
    assert.match(await page.locator(".gm-readout").textContent(),/CRK \+ SM/);
    await button("Texas").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await button("Utah",true).waitFor();
    assert.equal(await place.inputValue(),"UT");
    await page.getByRole("button",{name:/^Pacific /}).click();
    await button("California",true).waitFor();
    await button("CRC",true).waitFor();
    assert.match(await body(),/\$115\.0M/);
    await page.getByText("Compare all four producers").click();
    assert.equal(await page.locator("#gas-earnings .gm-table tbody tr").count(),4);
    assert.equal(await page.locator(".gm-reports tbody tr").count(),3);
    await view("results");
    await page.reload();
    await button("California",true).waitFor();
    await button("Storage",true).waitFor();
    await page.goto(new URL(base+"?week=xxx&layer=constructor&state=ZZ",page.url()).href);
    await button("Pennsylvania",true).waitFor();
    await button("Heating need",true).waitFor();
    await button("Jan 18–24",true).waitFor();
  });
});
