import test from "node:test";
import assert from "node:assert/strict";
import { preflight } from "../src/components/Catalyst/quotes.ts";

// Entirely synthetic. Stock size is in shares and call size is in contracts.
function snapshot(minute) {
  const observedAt = minute + ":00Z";
  return {
    at:minute + ":02Z", feesCents:65,
    stock:{instrument:"XYZ", observedAt, receivedAt:minute + ":00.120Z",
      bidCents:9899, askCents:9900, bidSize:100, askSize:100},
    call:{instrument:"XYZ-C1", observedAt, receivedAt:minute + ":00.500Z",
      bidCents:425, askCents:435, bidSize:1, askSize:1},
  };
}
function packet() {
  return {
    calendar:{ticker:"XYZ", kind:"earnings", verified:true, date:"2025-04-22",
      publishedAt:"2025-04-01T14:00:00Z", receivedAt:"2025-04-01T14:00:05Z"},
    event:{ticker:"XYZ", kind:"earnings", verified:true, publishedAt:"2025-04-23T00:05:00Z",
      receivedAt:"2025-04-23T00:05:01Z"},
    contract:{id:"XYZ-C1", underlying:"XYZ", type:"call", multiplier:100, strikeCents:10000,
      style:"american", expiresAt:"2025-05-16T20:00:00Z"},
    capitalCents:990_130, shares:100, contracts:1,
    entry:snapshot("2025-04-22T19:58"), exit:snapshot("2025-04-23T14:00"),
    corporateAction:false, assigned:false, assignmentRulesReviewed:true,
  };
}
const check = row => preflight("XYZ", "2025-04-22", row);
function reject(path, ...values) {
  const keys = path.split("."), last = keys.pop();
  for (const value of values) {
    const row = packet();
    const obj = keys.reduce((obj, key) => obj[key], row);
    if (value === undefined) delete obj[last];
    else obj[last] = value;
    assert.equal(check(row).eligible, false, `${path} = ${value}`);
  }
}

test("absent or malformed records list missing evidence and never claim a fill", () => {
  for (const row of [undefined, null, false, [], "", {}, 1, Object.create(packet())]) {
    assert.deepEqual(check(row), { eligible:false, missing:[
      "Earnings date confirmed before entry",
      "Verified event time and receipt", "Synchronized stock and call quotes at entry and exit",
      "Contract terms and expiry", "Cash for 100 shares and fees", "Corporate action and assignment checks",
    ] });
  }
});

test("later earnings cannot substitute for a calendar received by entry", () => {
  reject("calendar", undefined, null);
  reject("calendar.date", "2025-04-23", undefined);
  reject("calendar.verified", false);
  reject("calendar.ticker", "OTHER");
  reject("calendar.kind", "storage");
  reject("calendar.publishedAt", "2025-04-01T14:00:06Z");
  reject("calendar.receivedAt", "2025-04-22T19:58:02.001Z", undefined);
  const row = packet();
  row.calendar.receivedAt = row.entry.at;
  assert.equal(check(row).eligible,true);
});

test("fully funded synthetic packet meets screening checks only, on its New York event date", () => {
  const row = packet();
  row.exit.call.receivedAt = row.exit.at;
  assert.deepEqual(check(row), {eligible:true, missing:[]});
  assert.equal(preflight("XYZ", "2025-04-23", row).eligible, false);
  assert.equal(preflight("OTHER", "2025-04-22", row).eligible, false);
  reject("event.verified", false, undefined, "true");
  reject("event.kind", undefined, "storage");
  reject("event.ticker", undefined, "ABC");
  reject("event.publishedAt", "2025-04-22", "2025-04-23T00:05:00", "2025-04-23T00:05:00+00:00",
    "2025-04-22T19:58:02Z", "2025-04-23T00:05:01.001Z");
  reject("event.receivedAt", undefined, "2025-04-23T14:00:00Z", "2025-04-23T14:00:01Z");
});

test("reject stale, mismatched, impossible or late quote clocks on either leg", () => {
  for (const side of ["entry", "exit"]) {
    const minute = packet()[side].at.slice(0, 16);
    reject(side + ".at", undefined, minute + ":02.001Z");
    for (const leg of ["stock", "call"]) {
      const key = side + "." + leg;
      reject(key + ".observedAt", undefined, minute + ":00.001Z", minute + ":01Z");
      reject(key + ".receivedAt", undefined, minute + ":02.001Z", "2025-04-01T00:00:00Z");
      reject(key + ".instrument", undefined, "OTHER");
    }
  }
  reject("contract.expiresAt", "2025-04-31T14:00:00Z", "2025-05-16T24:00:00Z", packet().exit.at);
});

test("two-sided books require positive whole cents, uncrossed spreads and displayed size", () => {
  for (const side of ["entry", "exit"]) for (const leg of ["stock", "call"]) {
    const key = side + "." + leg + ".";
    const ask = packet()[side][leg].askCents;
    reject(key + "bidCents", undefined, -1, 0, ask, ask + 1, "1");
    reject(key + "askCents", undefined, 0, ask + 0.5, Infinity);
    for (const field of ["bidSize", "askSize"]) reject(key + field, undefined, leg === "stock" ? 99 : 0, 150.5);
  }
});

test("one matching unexpired call requires 100 shares and explicit exclusions", () => {
  reject("contract.underlying", undefined, "OTHER");
  reject("contract.id", undefined, "XYZ", "XYZ-C2");
  reject("contract.type", undefined, "put");
  reject("contract.style", undefined, "unknown");
  reject("contract.multiplier", undefined, 10, 0);
  reject("contract.strikeCents", undefined, 0, -1);
  reject("shares", 0, 99, 101);
  reject("contracts", 0, 2);
  reject("corporateAction", true, undefined, 0);
  reject("assigned", true, undefined, "false");
  reject("assignmentRulesReviewed", false, undefined);
});

test("no call premium credit against purchase or fees, even if short by one cent", () => {
  reject("capitalCents", undefined, 990_129, 990_000, 0, Infinity);
  for (const side of ["entry", "exit"]) reject(side + ".feesCents", undefined, -1, 66, NaN);
  const row = packet();
  row.entry.feesCents = row.exit.feesCents = 0;
  row.capitalCents = 990_000;
  assert.equal(check(row).eligible, true);
});
