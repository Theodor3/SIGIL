import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withDashboard } from "./dashboard-fixture.mjs";

const dir = process.env.SIGIL_BROWSER_ARTIFACTS;
for (const width of [1380, 390, 320]) test("gas event, covered call and contract coverage at "+width, async () => {
  await withDashboard({width, path:"/experiments/natural-gas", respond(){}}, async page => {
    const button = (name, pressed) => page.getByRole("button", {name, pressed, exact:typeof name==="string"});
    const combo = name => page.getByRole("combobox", {name, exact:true});
    const view = async stage => {
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), stage+" viewport overflow");
      if (!dir) return;
      mkdirSync(dir, {recursive:true});
      await page.screenshot({path:join(dir,"catalyst-"+stage+"-"+width+".png"),fullPage:true});
    };
    const events = page.locator(".ct-events");
    const sim = page.locator(".ct-sim");
    const step = events.getByRole("slider", {name:"Replay through"});
    const move = sim.getByRole("slider", {name:"Stock move"});
    const iv = sim.getByRole("slider", {name:"Exit implied volatility"});
    const costs = sim.getByRole("checkbox", {name:/Stress the exit/});
    const outcomes = async (shares, covered) => {
      assert.deepEqual(await sim.locator(".ct-outcomes dd").allTextContents(), ["$0.00",shares,covered]);
    };
    const issuer = async (ticker,state,date) => {
      await events.locator('li:last-child time[datetime="'+date+'"]').waitFor();
      assert.equal(await combo("Producer").inputValue(),ticker);
      assert.equal(await combo("Producing state").inputValue(),state);
      assert.equal(await combo("Week ending").inputValue(),"2025-01-17");
      assert.match(await events.locator(".ct-blocked b").innerText(),new RegExp(ticker+".*No fill"));
      await button("As of date",true).waitFor();
      assert.equal(await step.inputValue(),"2");
      assert.equal(await events.locator('li[data-status="unverified"]').count(),3);
      assert.equal(await events.locator('li[data-status="future"]').count(),1);
      assert.equal(await events.locator("a").count(),0);
      assert.doesNotMatch(await events.textContent(),/\$[\d.]|\d+ HDD|\d+ Bcf/);
      assert.equal(await move.inputValue(),"2");
      assert.equal(await iv.inputValue(),"25");
      assert.equal(await costs.isChecked(),false);
      await outcomes("+$200.00","+$372.77");
    };

    // Navigate with a non-default week. A company outside the state has no local event link.
    await button("Jan 11–17").click();
    await button("Jan 11–17",true).waitFor();
    const compare = page.locator("#gas-earnings").getByRole("link", {name:/^Compare scenarios/});
    await button("CRK").click();
    await button("CRK",true).waitFor();
    assert.equal(await compare.count(),0);
    await button("EQT").click();
    await compare.click();
    await issuer("EQT","PA","2025-04-22");
    assert.match(await events.locator("h2").innerText(),/EQT earnings.*Apr 22/);
    await view("strict");

    await button("Retrospective").click();
    await events.locator('li[data-status="archive"]').nth(2).waitFor();
    assert.match(await events.innerText(),/-223 Bcf/);
    assert.match(await events.innerText(),/\+19 Bcf/);
    assert.doesNotMatch(await events.textContent(),/315\.4|103\.1/);
    await step.press("End");
    await events.getByText("$315.4M",{exact:true}).waitFor();
    assert.match(await events.innerText(),/\$103\.1M/);
    await step.press("Home");
    await events.locator('li[data-status="future"]').nth(2).waitFor();
    assert.doesNotMatch(await events.textContent(),/315\.4|103\.1|\d+ HDD|\d+ Bcf/);
    assert.equal(await events.locator("a").count(),1);
    assert.match(await events.locator("a").getAttribute("href"),/cpc\.ncep\.noaa\.gov/);
    await button(/EIA storage/).click();
    await events.getByText("-223 Bcf",{exact:true}).waitFor();
    await view("archive");

    await move.press("Home");
    await outcomes("−$1,000.00","−$434.89");
    await button(/^Stock \+10%/).click();
    await outcomes("+$1,000.00","+$528.08");
    assert.match(await sim.locator(".ct-tradeoff p").innerText(),/gives up \$471\.92/);
    await button("Reset").click();
    const matrix=page.getByRole("region",{name:"Covered call sensitivity"});
    const downside=matrix.getByRole("button",{name:/^-10% stock, 25% IV/});
    await downside.click();
    await outcomes("−$1,000.00","−$434.89");
    assert.match(await matrix.locator(".ct-selection").innerText(),/\+\$565\.11 vs shares/);
    await matrix.getByRole("button",{name:"Vs cash"}).click();
    assert.match(await matrix.locator(".ct-selection").innerText(),/−\$434\.89 vs cash/);
    await matrix.getByRole("button",{name:/^\+2% stock, 25% IV/}).click();
    await outcomes("+$200.00","+$372.77");
    await costs.check();
    await outcomes("+$195.00","+$357.77");
    assert.match(await matrix.locator(".ct-selection").innerText(),/\+\$357\.77 vs cash/);
    await sim.locator("summary").click();
    assert.deepEqual(await sim.locator(".ct-math dd").allTextContents(),
      ["$10,000.00","$0.00","+$200.00","+$587.00","−$414.23","−$15.00","+$357.77"]);
    await iv.press("End");
    assert.notEqual(await sim.locator(".ct-outcomes .ct-covered dd").innerText(),"+$357.77");
    await move.press("End");
    await step.press("End");
    await events.getByText("$315.4M",{exact:true}).waitFor();

    // The next producer starts in strict mode, even when the state stays the same.
    await combo("Producer").selectOption("CRK");
    await issuer("CRK","LA","2025-04-30");
    await combo("Producing state").selectOption("TX");
    await page.waitForURL(url=>url.searchParams.get("state")==="TX");
    await button("Retrospective").click();
    await step.press("End");
    await events.getByText("-$115.4M",{exact:true}).waitFor();
    await costs.check();
    await combo("Producer").selectOption("SM");
    await issuer("SM","TX","2025-05-01");
    assert.doesNotMatch(await events.textContent(),/CRK|EQT|115\.4|315\.4/);
    await button("Retrospective").click();
    await step.press("End");
    await events.getByText("$182.3M",{exact:true}).waitFor();
    await button("As of date").click();
    await events.locator('li[data-status="unverified"]').nth(3).waitFor();
    assert.doesNotMatch(await events.textContent(),/182\.3|131\.2/);
    assert.equal(await events.locator("a").count(),0);
    await page.getByRole("link",{name:/^Gas map/}).click();
    await button("Texas",true).waitFor();
    await button("SM",true).waitFor();
    await button("Jan 11–17",true).waitFor();
    await compare.click();
    await issuer("SM","TX","2025-05-01");

    await page.getByRole("link",{name:/^Fed event contracts/}).click();
    await button(/^KXFED-27MAR/).click();
    assert.equal(await combo("Meeting").inputValue(),"KXFED-27MAR");
    assert.match(await page.locator(".rp-stats").first().innerText(),/2,592\.55/);
    const depth = page.locator(".rp-stats").last();
    const books = await depth.innerText();
    await combo("Meeting").selectOption("KXFED-27SEP");
    await button(/^KXFED-27SEP, 0 of 4/,true).waitFor();
    assert.equal(await depth.innerText(),books);
    await view("contracts");
  });
});
