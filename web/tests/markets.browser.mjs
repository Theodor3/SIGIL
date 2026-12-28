// Exercise the production chunks with a synthetic origin. No server, provider or broker.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { importPlaywright } from "./playwright-module.mjs";

const { chromium } = await importPlaywright();
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const origin = "https://sigil.invalid";
let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true, executablePath: process.env.SIGIL_CHROMIUM_EXECUTABLE || undefined,
  });
});
after(async () => { await browser?.close(); });

async function offlinePage(context, errors) {
  await context.addInitScript(() => {
    window.WebSocket = class { static OPEN = 1; readyState = 1; close() {} };
  });
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET") {
      if (url.pathname === "/api/auth/check") {
        return route.fulfill({ json: { authenticated: true, auth_required: true } });
      }
      if (url.pathname === "/markets") return route.fulfill({ path: join(dist, "index.html") });
      if (/^\/assets\/[\w.-]+$/.test(url.pathname)) {
        return route.fulfill({ path: join(dist, url.pathname) });
      }
    }
    errors.push(request.method() + " " + url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(origin + "/markets");
  return page;
}

function controls(page, width) {
  const role = (type, name) => page.getByRole(type, { name, exact: true });
  const button = name => role("button", name);
  const select = name => role("combobox", name);
  const click = name => button(name).click();
  const view = async (label, key, heading) => {
    await role("link", label).click();
    await role("heading", heading).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("view") ?? "overview", key);
  };
  const check = async (state, capture = false) => {
    const issues = await page.evaluate(() => {
      const nodes = [document.documentElement, ...document.querySelectorAll(
        "main, .mx-desk, .mx-card, .mx-detail, .ko-study, .fb-study, .mb-books",
      )];
      return nodes.filter(node => node.scrollWidth > node.clientWidth + 1)
        .map(node => [node.className || node.tagName, node.scrollWidth, node.clientWidth]);
    });
    assert.deepEqual(issues, [], state + " horizontal overflow at " + width);
    if (capture && process.env.SIGIL_QA_OUT) {
      const path = join(process.env.SIGIL_QA_OUT, "markets-" + state + "-" + width + ".png");
      await page.screenshot({ path, fullPage: true, animations: "disabled" });
    }
  };
  return { role, button, select, click, view, check };
}

async function overview(page, { role, click, button, check }) {
  await role("heading", "Markets").waitFor();
  assert.equal(await page.locator('nav[aria-label="Primary"] a[href="/markets"][aria-current="page"]').count(), 2);
  await check("overview", true);
  await click("Inspect AVGO");
  if(page.viewportSize().width<=970){
    await page.locator(".mx-detail:focus").waitFor();
    await click("↑ Back to AVGO in the list");
    await page.locator(".mx-rank[aria-pressed=true]:focus").waitFor();
  }
  for (const window of ["5D", "63D", "1D"]) {
    await click(window);
    assert.equal(await button("Inspect AVGO").getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".mx-detail h2").innerText(), "AVGO");
  }
  assert.equal(await page.locator(".mx-rank[aria-pressed=true]").count(),1);
  await click("21D");
  assert.equal(await page.locator("button.mx-rank").count(),12);
  await click("Open SPY");
  assert.equal(await page.locator("button.mx-rank").count(),37);
  assert.match(await page.locator(".mx-detail").innerText(), /SPY/);
  await click("Show six leaders and six laggards");
  assert.equal(await page.locator("button.mx-rank").count(),12);
  await click("Equities");
  const search = role("searchbox", "Find an instrument");
  await search.fill("avgo");
  const avgo = button("Inspect AVGO");
  await avgo.click();
  const detail = page.locator(".mx-detail");
  assert.match(await detail.innerText(), /AVGO|Broadcom/);
  for (const [window, value] of [["1D","-0.29"], ["5D","+2.56"], ["21D","+32.49"], ["63D","+13.16"]]) {
    await click(window);
    assert.ok((await avgo.innerText()).includes(value + "%"), window + " AVGO change");
  }
  await search.fill("no-instrument-here");
  await page.getByText(/No matching instruments/).waitFor();
  assert.equal(await avgo.count(), 0);
  await search.fill("");
  await click("21D");
  for (const [group, ticker, label, amount] of [
    ["FX", "EUR/USD", /EUR\/USD|Euro/, /-2\.19%/],
    ["Commodities", "GLD", /GLD|Gold/, /\+2\.15%/],
    ["Rates", "US 10Y", /US 10Y|10-year Treasury/, /\+13\s*bp/i],
  ]) {
    await click(group);
    await click("Inspect " + ticker);
    assert.match(await button("Inspect " + ticker).innerText(), amount);
    assert.match(await detail.innerText(), label);
    assert.equal(await avgo.count(), 0);
    await check(group);
  }
  await click("63D");
  assert.match(await button("Inspect US 10Y").innerText(), /[−-]7\s*bp/i);
  await check("rates", true);
}

async function fed(page, { view, button, click, select, check }) {
  await view("Fed decisions", "fed", "What moved after the Fed?");
  const dates = select("Decision date");
  const row = button("Inspect Energy");
  assert.equal(await page.locator(".fb-chart .fb-row").count(), 7);
  assert.equal(await page.locator(".fb-strip button:disabled").count(), 5);
  assert.equal(await dates.locator("option").count(), 27);
  assert.match(await page.locator(".fb-legend").innerText(), /12 holds[\s\S]*15 changes/);
  assert.match(await row.innerText(), /2\.18%[\s\S]*1\.19%/);
  await dates.selectOption("2024-09-18");
  assert.match(await page.locator(".fb-reading").innerText(), /-4\.01%/);
  assert.equal(await page.locator(".fb-evidence tbody tr").count(), 2);
  await check("fed", true);
  await click("All dates");
  assert.equal(await dates.locator("option").count(), 32);
  assert.equal(await page.locator(".fb-strip button:disabled").count(), 0);
  assert.match(await row.innerText(), /2\.20%[\s\S]*2\.85%/);
  await click("Direction");
  await click("Inspect EUR/USD");
  assert.match(await page.locator(".fb-focus").innerText(), /Euro in dollars/);
  await dates.selectOption("2022-06-15");
  await page.locator(".fb-warning").waitFor();
  await check("different-dates");
  await click("Matched dates");
  assert.notEqual(await dates.inputValue(), "2022-06-15");
  assert.equal(await page.locator(".fb-warning").count(), 0);
  await click("Inspect SPY");
  await page.getByRole("button", { name: /^Jan 26, 2022 · Hold/ }).click();
  assert.equal(await dates.inputValue(), "2022-01-26");
  assert.equal(await page.locator(".fb-evidence table").count(), 0);
  await page.locator(".fb-none").waitFor();
  await page.locator(".fb-study summary").click();
  await check("fed-audit");
}

async function odds(page, { view, click, select, check }) {
  await view("Kalshi", "odds", "How well did Kalshi anticipate the Fed?");
  assert.equal(await page.locator(".fb-study").count(), 0);
  const note = page.locator(".ko-note");
  const result = page.locator(".ko-result");
  const meeting = select("Fed meeting");
  assert.equal(await page.locator(".ko-strip button").count(), 32);
  assert.match(await note.innerText(), /25 of 25/);
  assert.match(await page.locator(".ko-stat").innerText(), /25\s+of 192/);
  assert.match(await page.locator(".ko-pair").innerText(), /0\.0763[\s\S]*0\.0084/);
  await check("odds", true);
  await click("7 days");
  assert.match(await note.innerText(), /35 of 37/);
  assert.match(await page.locator(".ko-stat").innerText(), /37\s+of 192/);
  await meeting.selectOption("0");
  assert.match(await result.innerText(), /Jan 26, 2022[\s\S]*0 of 6 scored/);
  assert.equal(await page.locator(".ko-ladder b").count(), 0);
  await click("24 hours");
  assert.match(await result.innerText(), /0 of 6 scored/);
  await page.getByRole("button", { name: /^Jun 15, 2022 · \d+ scored/ }).click();
  assert.match(await result.innerText(), /Jun 15, 2022/);
  await click("Sep 18, 2024");
  assert.match(await result.innerText(), /Sep 18, 2024[\s\S]*2 of 6 scored/);
  // A result equal to the strike must resolve No even when the week-ahead price leaned Yes.
  const tie = page.locator(".ko-ladder > div").filter({ hasText: /^5\.00%/ });
  assert.match(await tie.innerText(), /90–100%[\s\S]*40–50%[\s\S]*No/);
  await page.getByText("Audit the forecast rules", { exact: true }).click();
  await check("odds-audit");
}

async function books(page, { view, click, button, select, check }) {
  await view("Paper strategies", "books", "Five rules, one benchmark");
  assert.equal(await page.locator(".ko-study").count(), 0);
  const verdict = page.locator(".mb-verdict");
  const week = select("Review week");
  const rounds = () => week.locator("option").count();
  assert.equal(await rounds(), 249);
  assert.match(await verdict.innerText(), /Adaptive.*4\.28%.*trailed.*1\.05/s);
  assert.match(await page.locator(".mb-row.mb-reference").innerText(), /5\.34%/);
  assert.equal(await button("Next review").isDisabled(), true);
  await check("books", true);
  for (const strategy of ["Consensus", "Contrarian", "Macro", "Transmission", "Adaptive"]) {
    await click(strategy);
    assert.equal(await button("Review " + strategy).getAttribute("aria-pressed"), "true");
  }
  await page.locator(".mb-robust summary").click();
  assert.equal(await page.locator(".mb-offset").count(), 5);
  await click("Review Macro");
  assert.equal(await button("Macro").getAttribute("aria-pressed"), "true");
  await week.selectOption("2022-01-03");
  assert.equal(await button("Previous review").isDisabled(), true);
  await click("Next review");
  assert.notEqual(await week.inputValue(), "2022-01-03");
  await click("Previous review");
  assert.equal(await week.inputValue(), "2022-01-03");
  await select("Cost per side").selectOption("0");
  assert.match(await verdict.innerText(), /18\.12%/);
  await select("Review period").selectOption("1");
  assert.equal(await rounds(), 101);
  await check("early");
  await select("Review period").selectOption("2");
  assert.equal(await rounds(), 148);
  await select("Review period").selectOption("0");
  await select("Paper sample").selectOption("fed");
  await select("Cost per side").selectOption("25");
  assert.equal(await rounds(), 32);
  assert.equal(await page.locator(".mb-robust").count(), 0);
  assert.match(await verdict.innerText(), /Contrarian.*-5\.77%.*beat.*2\.93/s);
  assert.equal(await week.inputValue(), "2025-12-10");
  assert.match(await page.locator(".mb-odds").innerText(), /96\.5%/);
  await page.getByText("How the replay works", { exact: true }).click();
  await check("fed-books");
  await view("Overview", "overview", "Markets");
  await page.getByRole("searchbox", { name: "Find an instrument" }).waitFor();
  assert.equal(await page.locator(".mb-books").count(), 0);
}

for (const width of [1366, 900, 390, 320]) {
  test("markets and historical paper reviews at " + width + "px", async () => {
    const context = await browser.newContext({ viewport: { width, height: 920 }, serviceWorkers: "block" });
    const errors = [];
    try {
      const page = await offlinePage(context, errors);
      const ui = controls(page, width);
      await overview(page, ui);
      await fed(page, ui);
      await odds(page, ui);
      await books(page, ui);
      await ui.check("return");
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
