import test from "node:test";
import assert from "node:assert/strict";
import { withDashboard } from "./dashboard-fixture.mjs";

const source = {
  name: "sample", provider: "Fixture prices", description: "Local sample", category: "market",
  requires_key: false, key_env_var: "", status: "active", last_fetch: null,
  last_fetch_count: 0, last_error: null, config: {},
};

for (const [width, failure] of [
  [390, { status: 503, json: { detail: "Unavailable" } }],
  [1380, { status: 200, json: [{ ...source, status: null }] }],
]) {
  test("Data Sources can retry a failed or invalid response at " + width + "px", async () => {
    let requests = 0;
    await withDashboard({
      path: "/data", width,
      respond(path, req) {
        if (path !== "/api/data/sources" || req.method() !== "GET") return;
        return ++requests === 1 ? failure : { json: [source] };
      },
    }, async page => {
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByText(/0 active/).count(), 0);
      await page.getByRole("button", { name: "Retry" }).click();
      await page.getByText(source.provider).waitFor();
      assert.match(await page.locator("main").innerText(), /1 active, 0 pending/);
      assert.equal(await page.getByRole("alert").count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(requests, 2);
    });
  });
}
