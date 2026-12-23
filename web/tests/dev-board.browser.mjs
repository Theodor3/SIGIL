import test from "node:test";
import assert from "node:assert/strict";
import { withDashboard } from "./dashboard-fixture.mjs";

const card = {
  id: "fixture", kind: "work", title: "Private task", owner: "QA",
  status: "claimed", scope: ["web/example.ts"], revision: 2, history: [],
  note: "Original note", updated_at: "2026-12-20T00:00:00Z",
};

async function withBoard(width, status, check) {
  const writes = [];
  let task = card;
  await withDashboard({
    path: "/dev-board", width,
    authenticated: () => !(writes.length && status === 401),
    respond(path, req) {
      if (path !== "/api/dev-board" || req.headers()["x-sigil-board"] !== "1") return;
      if (req.method() === "POST") {
        writes.push(req.postDataJSON());
        if (status === 200) task = { ...task, revision: 3, note: writes[0].note };
        const detail = status === 409 ? "Card changed. Reopen it." : "Save denied";
        return { status, json: status === 200 ? task : { detail } };
      }
      if (req.method() !== "GET") return;
      if (writes.length && status === 401) return { status: 503, json: {} };
      return { json: { version: 1, tasks: [task], archive: [], runs: [] } };
    },
  }, async page => {
    await page.getByText("Original note").waitFor();
    await page.getByLabel("Your session label").fill("QA");
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await page.getByLabel("Note", { exact: true }).fill("Updated note");
    await page.getByRole("button", { name: "Save card" }).click();
    await check(page);
    assert.deepEqual(writes, [{ id: "fixture", revision: 2, cmd: "update", owner: "QA", note: "Updated note" }]);
  });
}

for (const [width, status] of [[390, 401], [1380, 403]]) {
  test("Dev Board clears cards and the open draft after a " + status + " save response", async () => {
    await withBoard(width, status, async page => {
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByText("Private task").count(), 0);
      assert.equal(await page.getByLabel("Note", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("button", { name: /New card/ }).isDisabled(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.getByRole("button", { name: "Reload board" }).click();
      if (status === 401) {
        await page.locator('input[type="password"]').waitFor();
        assert.equal(await page.getByText("Private task").count(), 0);
      } else {
        await page.getByText("Original note").waitFor();
        assert.equal(await page.getByLabel("Your session label").inputValue(), "");
      }
    });
  });
}

test("A revision conflict keeps the draft available for review", async () => {
  await withBoard(390, 409, async page => {
    await page.getByText("Card changed. Reopen it.").waitFor();
    assert.equal(await page.getByLabel("Note", { exact: true }).inputValue(), "Updated note");
    assert.equal(await page.getByRole("button", { name: "Reload board" }).count(), 0);
  });
});

test("Dev Board refreshes the saved revision and re-enables editing after a successful update", async () => {
  await withBoard(390, 200, async page => {
    await page.getByText("Updated note").waitFor();
    assert.equal(await page.getByRole("button", { name: /New card/ }).isEnabled(), true);
    assert.equal(await page.getByRole("alert").count(), 0);
  });
});
