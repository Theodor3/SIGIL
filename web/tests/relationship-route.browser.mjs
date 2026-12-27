// node tests/relationship-route.browser.mjs [built frontend directory]
// The built app runs offline. There is no web server and every reply comes from memory.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { importPlaywright } from "./playwright-module.mjs";

const dist = resolve(process.argv[2] ?? fileURLToPath(new URL("../dist/", import.meta.url)));
const origin = "https://sigil.test";
const path = "/experiments/relationships";
const study = "/experiments/MARKET-LEAD-LAG-001";
const history = "/research/diversified-history.json";
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json" };
const files = new Map();
const load = (url, name) => files.set(url, { body: readFileSync(join(dist, name)), contentType: types[extname(name)] });
for (const entry of ["/experiments", path, study]) load(entry, "index.html");
for (const name of readdirSync(join(dist, "assets"))) {
  if (/\.(js|css)$/.test(name)) load("/assets/" + name, "assets/" + name);
}
for (const url of [history, "/research/experiments.json", "/research/updates.json"]) load(url, url.slice(1));
files.set("/api/auth/check", { json: { auth_required: true, authenticated: true } });

const { chromium } = await importPlaywright();
const browser = await chromium.launch({ headless: true, executablePath: process.env.SIGIL_CHROMIUM_EXECUTABLE || undefined });
try {
  for (const width of [1360, 390, 320]) {
    const direct = width < 600;
    const page = await browser.newPage({ viewport: { width, height: 880 }, offline: true, serviceWorkers: "block" });
    const failures = [], requests = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => failures.push(error.message));
    page.on("console", message => { if (message.type() === "error") failures.push(message.text()); });
    await page.routeWebSocket(/.*/, socket => { failures.push("Unexpected socket"); socket.close(); });
    await page.addInitScript(() => {
      window.WebSocket = class MockSocket {
        constructor() { queueMicrotask(() => this.onopen?.()); }
        close() {}
      };
    });
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      const reply = files.get(url.pathname);
      if (!reply || url.origin !== origin || request.method() !== "GET") {
        failures.push(request.method() + " " + url.href);
        return route.abort();
      }
      requests.push(url.pathname);
      return route.fulfill(reply);
    });
    try {
      await page.goto(origin + (direct ? study : "/experiments"));
      if (!direct) {
        const directory = page.getByRole("region", { name: "Research directory" });
        await directory.getByRole("button", { name: /Studies 51/ }).click();
        await directory.getByRole("searchbox").fill("lead lag covariance");
        await directory.getByRole("link", { name: "Market relationships across 741 pairs" }).click();
      }
      await page.waitForURL(url=>url.pathname===study);
      const result=page.getByRole("region",{name:"Historical lead-lag results"});
      await result.getByText("Most of the correlation faded").waitFor();
      assert.match(await result.innerText(),/573 of 741/);
      assert.match(await result.innerText(),/0\.119.*0\.030/);
      assert.equal(await result.locator(".ll-row").count(),5);
      await result.getByRole("button",{name:"Percent"}).click();
      assert.match(await result.locator(".ll-row").first().innerText(),/77\.3%/);
      await result.getByRole("button",{name:"Pairs"}).click();
      assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth+1 &&
        document.documentElement.scrollWidth<=innerWidth+1 && el.closest("main").scrollWidth<=el.closest("main").clientWidth+1));
      if(process.env.SIGIL_BROWSER_ARTIFACTS)await result.screenshot({path:join(process.env.SIGIL_BROWSER_ARTIFACTS,"study-"+width+".png")});
      await page.getByRole("link",{name:/Open the lead-lag scanner/}).click();
      await page.waitForURL(origin + path);
      const main = page.getByRole("main");
      await main.getByRole("heading", { name: "Market relationships" }).waitFor();
      await main.getByText(/Five ETFs.*5 tickers/).waitFor();
      await main.getByRole("region", { name: "Lead-lag scanner" }).waitFor();
      await main.getByRole("region", { name: "Relationship map" }).waitFor();
      const rolling = main.getByRole("region", { name: "Rolling history" });
      await rolling.getByRole("img", { name: /Correlation of daily returns over 90 sessions/ }).waitFor();
      const first = await rolling.locator(".rel-now strong").textContent();
      await main.getByRole("button", { name: "Covariance", exact: true }).click();
      await main.getByRole("button", { name: "252 sessions" }).click();
      await rolling.getByRole("img", { name: /Covariance of daily returns over 252 sessions/ }).waitFor();
      assert.notEqual(await rolling.locator(".rel-now strong").textContent(), first);
      const table = main.getByRole("table", { name: "Covariance by ticker" });
      assert.equal(await table.getByRole("button").count(), 25);
      await table.getByRole("button", { name: /^GLD \/ IEF covariance / }).click();
      await rolling.getByText("GLD / IEF", { exact: true }).waitFor();
      const overflow = await page.evaluate(() => [document.documentElement, document.querySelector("main"),
        document.querySelector(".rel")].map(node => node.scrollWidth - node.clientWidth));
      assert.ok(overflow.every(v => v <= 1), `Horizontal overflow at ${width}px (document, main, study): ${overflow}`);
      assert.ok(requests.includes("/api/auth/check") && requests.includes(history));
      assert.deepEqual(failures, []);
      console.log(`${width}px • ${direct ? "direct" : "Studies search"} → ETF archive, covariance, window and pair controls passed`);
    } catch (error) {
      if (failures.length) console.error(failures);
      throw error;
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
