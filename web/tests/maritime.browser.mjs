// Exercise the production chunks with archived data and simulated outages only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withDashboard } from "./dashboard-fixture.mjs";

const layers = [
  ["Global ship reports", "Ships", "Reports"],
  ["Ship positions", "Ships", "Local AIS"],
  ["World ports", "Ships", "Ports"],
  ["Baltic AIS", "Baltic AIS"],
  ["Shipping chokepoints", "Chokepoints"],
  ["Business jets", "Jets"],
  ["Satellite heat map", "Heat map"],
  ["Night lights", "Night lights"],
  ["Facility connections", "Connections"],
];
const studies = [
  ["NYC subway map", "#subway-map", 19],
  ["Natural gas map", ".gm-stage", 48],
  ["Weather outlooks", ".rm-weather", 48],
  ["Corn planting map", "#planting-map", 18],
  ["Cotton forecast revisions", "#cotton-forecast", 8],
];
const button = (root, name) => root.getByRole("button", { name, exact: true });
const unavailable = { status: 503, json: { error: "fixture outage" } };

async function ports(page, atlas) {
  await atlas.getByRole("searchbox", { name: "Find port" }).fill("rotterdam");
  await atlas.getByRole("button", { name: /Rotterdam/ }).click();
  await atlas.locator("article").getByText(/Rotterdam.*NLD.*Mineral Products.*32,584/).waitFor();
  const map = atlas.locator(".at-map svg");
  const view = () => map.evaluate(svg => {
    const { x, y, width } = svg.viewBox.baseVal;
    return { x, y, width };
  });
  const before = await view();
  await button(atlas, "Zoom in").click();
  const zoomed = await view();
  assert.equal(zoomed.width, before.width / 2);
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  const x = box.x + box.width / 4, y = box.y + box.height / 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y + 16, { steps: 3 });
  await page.mouse.up();
  const panned = await view();
  assert.ok(panned.x < zoomed.x && panned.y < zoomed.y);
  await button(atlas, "World").click();
  assert.equal((await view()).width, 3600);
}

async function routes(atlas) {
  const study = atlas.locator(".shipping-review");
  await atlas.getByRole("button", { name: /Suez Canal/ }).click();
  await study.getByText(/Singapore .* Rotterdam/).waitFor();
  await study.getByText(/1 flagged week here/).waitFor();
  await study.getByText(/14 of 28 passages.*29 route-weeks on 27 dates across 8 passages/).waitFor();
  await study.getByRole("heading", { name: "Proxy returns across all assigned passages" }).waitFor();
  assert.equal(await atlas.locator(".at-map polyline").count(), 1);
  const sources = await study.locator(".trade-cards a").evaluateAll(links => links.map(a => a.hostname));
  assert.deepEqual(sources.sort(), ["www.maersk.com", "www.sec.gov"]);
  assert.equal(await study.locator(".trade-flags span").count(), 1);
  const row = study.locator("button.at-rline").filter({ hasText: "FRO" });
  assert.match(await row.innerText(), /FRO\s+8\s+\+2\.09/);
  const wheat = study.locator("button.at-rline").filter({ hasText: "WEAT" });
  assert.match(await wheat.innerText(), /WEAT\s+17\s+.*\s+n = 15/s);
  await button(study, "20 sessions").click();
  await row.getByText("+12.16", { exact: true }).waitFor();
  assert.match(await row.innerText(), /FRO\s+6\s+\+12\.16/);
  assert.match(await wheat.innerText(), /WEAT\s+13\s+.*\s+n = 11/s);
  await study.getByText("Inspect event returns and exclusions").click();
  await study.locator("details[open] p").first().waitFor();
  await atlas.getByRole("button", { name: /Bohai Strait/ }).click();
  await study.getByText(/Bohai Strait.*trade connections/).waitFor();
  await study.getByText(/Outside replay coverage/).waitFor();
  assert.equal(await study.locator(".trade-flags span").count(), 0);
}

for (const width of [1280, 390]) {
  test("Studies map links, shipping interactions and archive fallback at " + width, async () => {
    // Start on a static page so publication routes are in place before Studies mounts.
    await withDashboard({ width, path: "/experiments/research-signals", respond(path, req) {
      if (req.method() === "GET" && /^\/api\/atlas\/(world|ships|flows|jets|heat|connections)$/.test(path)) {
        return unavailable;
      }
    } }, async page => {
      const origin = "https://sigil.test";
      const asset = path => readFileSync(new URL("../dist/" + path, import.meta.url));
      for (const name of ["experiments", "updates"]) {
        const path = "research/" + name + ".json";
        await page.route(origin + "/" + path, r => r.fulfill({ body: asset(path), contentType: "application/json" }));
      }
      await page.route(origin + "/experiments?kind=Map", r => r.fulfill({ body: asset("index.html"), contentType: "text/html" }));
      await page.route("https://gibs.earthdata.nasa.gov/**", r => r.abort());
      let scans = 0;
      // Return one synthetic position only for the first opt-in scan.
      await page.route("https://ais.openwaters.io/v1/vessels?**", r => {
        if (++scans > 1) return r.abort();
        return r.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: { features: [{
            geometry: { coordinates: [103.8, 1.2] },
            properties: { source: "station", kind: "vessel", position_at: new Date(Date.now() - 60000).toISOString() },
          }] },
        });
      });
      await page.goto(origin + "/experiments?kind=Map");
      const directory = page.getByRole("region", { name: "Research directory" });
      await directory.getByText(/published studies reviewed/).waitFor();
      const maps = directory.locator('li[data-format="Map"]');
      assert.equal(await maps.count(), layers.length + studies.length);
      const open = title => maps.getByRole("link", { name: title, exact: true }).click();
      const back = async title => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), title + " overflow");
        await page.goBack();
        await directory.getByRole("button", { name: /^Maps /, pressed: true }).waitFor();
      };
      const atlas = page.locator(".hz > .atlas:not(.replay)");
      for (const [title, layer, mode] of layers) {
        await open(title);
        await atlas.locator(".at-menu").getByRole("button", { name: layer, exact: true, pressed: true }).waitFor();
        await atlas.locator(".at-map svg").waitFor();
        if (mode) await atlas.getByRole("button", { name: mode, exact: true, pressed: true }).waitFor();
        if (mode === "Reports") {
          await atlas.getByRole("status").filter({ hasText: /Update failed .* archive.*reports/ }).waitFor();
          await button(page, "Use archive").click();
          await button(page, "Resume updates").waitFor();
          await button(atlas, "AIS archive").click();
          await atlas.locator('a[download="volunteer.json"]').waitFor();
        }
        if (mode === "Local AIS") {
          assert.equal(scans, 0);
          await button(atlas, "Singapore").click();
          const position = atlas.getByRole("button", { name: /Position 1/ });
          await position.waitFor();
          assert.equal(scans, 1);
          await button(page, "Use archive").click();
          await position.waitFor({ state: "hidden" });
          await button(page, "Resume updates").click();
          await atlas.getByText(/Provider unavailable/).waitFor();
          assert.equal(await position.count(), 0);
          assert.equal(scans, 2);
        }
        if (mode === "Ports") await ports(page, atlas);
        if (layer === "Chokepoints") await routes(atlas);
        if (layer === "Night lights") await atlas.getByText(/Tiles unavailable .* archive/).waitFor();
        await back(title);
      }
      for (const [title, selector, count] of studies) {
        await open(title);
        const points = page.locator(selector + ' svg[role="group"] [role="button"]');
        await points.first().waitFor();
        assert.equal(await points.count(), count, title);
        await back(title);
      }
    });
  });
}
