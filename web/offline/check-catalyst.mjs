// Use a new headless profile, no backend and no HTTP, even on loopback.
import { importPlaywright } from "../tests/playwright-module.mjs";
import { resolve,join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";

if (!process.argv[2]?.endsWith(".html")) throw Error("Expected a local preview file");
const url=pathToFileURL(resolve(process.argv[2])).href;
const dir=process.env.SIGIL_BROWSER_ARTIFACTS;
if (dir) mkdirSync(dir,{recursive:true});
const {chromium}=await importPlaywright();
const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE || undefined});
try {
  for (const width of [1360,960,390,320]) {
    const page=await browser.newPage({viewport:{width,height:920},serviceWorkers:"block",offline:true});
    page.setDefaultTimeout(4000);
    const failures=[];
    page.on("pageerror",e=>failures.push(e.message));
    page.on("console",msg=>{if(msg.type()==="error") failures.push(msg.text());});
    await page.routeWebSocket(/.*/,socket=>{failures.push("Socket attempt");socket.close();});
    await page.route("**/*",route=>{
      if(route.request().url().split("#")[0]===url) return route.continue();
      failures.push("Unexpected request");
      return route.abort();
    });
    const main=page.locator("main");
    const link=name=>main.getByRole("link",{name});
    const button=name=>main.getByRole("button",{name,exact:typeof name==="string"});
    const back=()=>page.locator(".offline-top").getByRole("link",{name:/Catalyst replay/}).click();
    async function check(stage) {
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),stage+" overflow at "+width);
      if(dir && (width===1360 || width===390))
        await page.screenshot({path:join(dir,"offline-"+stage+"-"+width+".png"),fullPage:true});
    }
    await page.goto(url);
    await main.getByRole("heading",{name:"Catalyst replay"}).waitFor();
    assert.equal(await main.locator(".ct-covered dd").textContent(),"+$372.77");
    await check("start");
    await button("Retrospective").click();
    await main.getByText("-321 Bcf",{exact:true}).waitFor();
    assert.match(await main.locator(".ct-reading").innerText(),/-4 Bcf/);
    await check("storage");
    await button("Vs cash").click();
    await button(/^\+10% stock, 25% IV/).click();
    assert.equal(await main.locator(".ct-covered dd").textContent(),"+$528.08");
    await button("Reset").click();
    assert.equal(await button("Vs shares").getAttribute("aria-pressed"),"true");
    assert.equal(await main.locator(".ct-covered dd").textContent(),"+$372.77");
    assert.ok(await main.locator(".ct-cells").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await main.locator(".ct-plot svg").click({position:{x:1,y:28}});
    assert.ok(Number(await main.getByLabel("Stock move",{exact:true}).inputValue()) < -9);
    await link(/Options lab/).click();
    await main.getByRole("heading",{name:/What changes an option/}).waitFor();
    await check("options");
    await link(/Compare cash, shares/).click();
    await link(/Gas map/).click();
    await page.getByLabel("Selected state").selectOption("TX");
    await link(/Compare SM scenarios/).click();
    await main.getByRole("heading",{name:/SM earnings/}).waitFor();
    await main.getByRole("combobox",{name:"Week ending",exact:true}).selectOption("2025-01-31");
    await main.locator('a[href*="week=2025-01-31"]').first().waitFor();
    await link(/Gas map/).click();
    await main.getByRole("button",{name:"SM",exact:true,pressed:true}).waitFor();
    await main.getByRole("button",{name:/Jan 25.31/,pressed:true}).waitFor();
    await link(/SM.*↓/).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"gas-earnings");
    await link(/Compare scenarios/).click();
    await link(/Fed event contracts/).click();
    await button(/KXFED-27MAR/).click();
    assert.equal(await main.getByRole("combobox",{name:"Meeting",exact:true}).inputValue(),"KXFED-27MAR");
    await check("contracts");
    await back();
    await link(/Studies/).click();
    assert.equal(await main.getByRole("link").count(),4);
    await page.goto(url+"#/experiments/catalyst?state=PA&ticker=SM");
    await main.getByRole("heading",{name:"Event unavailable"}).waitFor();
    await link(/Pennsylvania example/).click();
    await main.getByRole("heading",{name:/EQT earnings/}).waitFor();
    assert.deepEqual(failures,[]);
    await page.close();
    console.log("Passed",width,"px, four embedded studies, zero network calls.");
  }
} finally {await browser.close();}
