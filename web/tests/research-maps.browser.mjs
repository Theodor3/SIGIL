import {mkdirSync} from "node:fs";
import {join} from "node:path";
const capture=async(page,name,width)=>{
  const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
  if(dir){mkdirSync(dir,{recursive:true});await page.screenshot({path:join(dir,name+"-"+width+".png")});}
};
import test from "node:test";
import assert from "node:assert/strict";
import {withDashboard} from "./dashboard-fixture.mjs";

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

for (const width of [390,1380]) {
  test("Midtown entries and rainfall stay separate at "+width+"px", async () => {
    await withDashboard({path:"/experiments/replay/transit",width,respond(){}}, async page => {
      const panel=page.locator("#subway-map");
      await panel.getByText("5,126,641").waitFor();
      assert.equal(await panel.locator(".rm-point").count(),19);
      await capture(page,"midtown",width);
      const station=panel.getByRole("button",{name:/^Grand Central/});
      await station.focus();
      await page.keyboard.press("Enter");
      assert.equal(await panel.getByRole("combobox").inputValue(),"610");
      await panel.getByRole("button",{name:"Mon",exact:true}).click();
      await panel.getByText("Apr 13",{exact:true}).first().waitFor();
      await page.getByRole("button",{name:"Wet days",exact:true}).click();
      assert.equal(await panel.getByRole("combobox").inputValue(),"610");
      assert.match(await page.locator(".rp-stats").innerText(),/219,725/);
      await fits(page);
    });
  });

  test("Weather outlook and matched local predictor at "+width+"px", async () => {
    await withDashboard({path:"/experiments/weather-map",width,respond(){}}, async page => {
      await page.getByRole("heading",{name:"US weather outlook"}).waitFor();
      assert.equal(await page.locator(".rm-state").count(),48);
      await page.getByRole("button",{name:"Warm + dry"}).click();
      await capture(page,"weather",width);
      await page.getByRole("button",{name:/^Texas, Split regions/}).focus();
      await page.keyboard.press("Space");
      assert.equal(await page.getByRole("combobox").inputValue(),"TX");
      await page.getByRole("button",{name:"Temperature"}).click();
      await page.locator(".rm-weather input[type=file]").setInputFiles({
        name:"test.csv",mimeType:"text/csv",buffer:Buffer.from(
          "model,issued_utc,start,end,state,temperature,precipitation\nTest,2023-07-23T18:00:00Z,2023-07-30,2023-08-03,IA,A,N")
      });
      await page.getByText(/1 of 1 comparable states agree/).waitFor();
      await fits(page);
      await page.getByRole("button",{name:/Aug 1 – 7/}).click();
      assert.equal(await page.getByRole("button",{name:"Clear file"}).count(),0);
      await fits(page);
    });
  });
}
