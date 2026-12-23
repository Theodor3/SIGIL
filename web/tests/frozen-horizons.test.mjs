import {decemberCalendar} from "../src/lib/decemberCalendar.ts";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {readFrozenHorizons} from "../src/lib/frozenHorizons.ts";

test("unknown or edited forecast receipts never pass as the December record", async () => {
  await assert.rejects(readFrozenHorizons(new Uint8Array()), /Unrecognized/);
  await assert.rejects(readFrozenHorizons(new Uint8Array(14637)), /fingerprint/);
});

const location = process.env.SIGIL_FROZEN_RECEIPT;
test("private frozen receipt preserves each original horizon without backdating",
  {skip: !location && "Provide the original local receipt to verify the integration"}, async () => {
    const raw = readFileSync(location);
    const result = await readFrozenHorizons(raw);
    assert.equal(result.model, "direction20-v1");
    assert.equal(result.asOf,"2026-12-21");
    assert.equal(result.decision_at,"2026-12-22T09:20:49.310Z");
    assert.deepEqual(result.groups.map(g => [g.unit,g.count,g.rows.length,g.expires_at]),
      [1,5,20].map(n=>["session",n,36,null]));
    for (const [i, source] of JSON.parse(raw).input.groups.entries()) {
      const rows = result.groups[i].rows;
      assert.equal(new Set(rows.map(r=>r.ticker)).size,36);
      assert.deepEqual(rows, source.rows.map((r,j)=>({
        ticker:r.symbol,probability:r.probability,baseline:r.baseline,rank:j+1,
      })));
    }
    // Simulated calendar only. No outcome scoring, observed or presumed.
    const base = {date:"2026-12-21",closeUtc:"2026-12-21T21:00:00.000Z"};
    const next = {date:"2026-12-22",closeUtc:"2026-12-22T21:00:00.000Z"};
    const partial = await readFrozenHorizons(raw,[base,next]);
    assert.deepEqual(partial.groups.map(g=>g.expires_at),[next.closeUtc,null,null]);
    await assert.rejects(readFrozenHorizons(raw,[next]),/Invalid/);
    await assert.rejects(readFrozenHorizons(raw,[base,base]),/Invalid/);
    await assert.rejects(readFrozenHorizons(raw,[base,{...next,closeUtc:"2026-12-22T09:00:00.000Z"}]),/Invalid/);
    const scheduled = await readFrozenHorizons(raw, decemberCalendar);
    assert.deepEqual(scheduled.groups.map(g=>g.expires_at),
      ["2026-12-22T21:00:00.000Z","2026-12-29T21:00:00.000Z","2027-01-21T21:00:00.000Z"]);
    raw[0] ^= 1;
    await assert.rejects(readFrozenHorizons(raw), /fingerprint/);
  });

test("exchange schedule excludes holidays and has the December 24 early close", () => {
  const dates=[];
  for (let t=Date.parse('2026-12-21');t<=Date.parse('2027-01-21');t+=86400000) {
    const d=new Date(t), day=d.toISOString().slice(0,10);
    if ([0,6].includes(d.getUTCDay()) || ['2026-12-25','2027-01-01','2027-01-18'].includes(day)) continue;
    dates.push(day);
  }
  assert.deepEqual(decemberCalendar.map(s=>s.date), dates);
  assert.equal(decemberCalendar[3].closeUtc,'2026-12-24T18:00:00.000Z');
});
