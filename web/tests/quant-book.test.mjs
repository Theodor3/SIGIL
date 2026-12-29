import test from "node:test";
import assert from "node:assert/strict";
import { bookMetrics, parseBookCsv, sweep, syntheticBook } from "../src/components/QuantTerminal/book.ts";

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + " vs " + expected);
const header = "time,bid,bidSize,ask,askSize";
const trades = header + ",side,price,size";
const tape = (...rows) => parseBookCsv([header, ...rows].join("\n"));
const prints = (...rows) => parseBookCsv([trades, ...rows].join("\n"));

test("two-way impact changes with sweep size even on the same event", () => {
  const [event] = tape("1,99.90,5,100,5");
  event.bids.push({price:99.8,size:5});
  event.asks.push({price:100.1,size:5});
  for (const [size, cost] of [[8,1.4],[4,.4]]) {
    const buy=sweep(event,"buy",size), sell=sweep(event,"sell",size);
    close((buy.average-sell.average)*size,cost);
    close(buy.slippageBps+sell.slippageBps,cost/size/99.95*10000);
  }
});

test("opposite queue weights, unpriced shares and adverse buyer markout", () => {
  const rows = prints("1,99,300,101,100,buy,101,50", ...[2,3,4,5,6].map(i=>i+",99,300,101,100,,,"));
  close(bookMetrics(rows,0).microprice,100.5);
  assert.ok(bookMetrics(rows,5).markoutBps<0);
  rows[0].asks.push({price:102,size:50});
  assert.equal(sweep(rows[0],"buy",200).remaining,50);
});

test("seeded tape has persistent queues, uncrossed depth and prints at displayed VWAP", () => {
  const events = syntheticBook(42.18);
  assert.equal(events.length, 180);
  assert.deepEqual(events.slice(0, 101), syntheticBook(42.18, 42, 101));
  assert.notDeepEqual(events, syntheticBook(42.18, 43));
  assert.deepEqual(new Set(events.map(e => e.kind)), new Set(["quote", "trade", "cancel", "add"]));
  let crossedLevels = 0;
  for (const series of [events, syntheticBook(0.1, 12, 1000), syntheticBook(97.2, 127, 1000)]) {
    series.forEach((e, i) => {
      if (i) assert.ok(e.time > series[i - 1].time);
      assert.ok(e.bids[0].price < e.asks[0].price);
      for (const side of [e.bids, e.asks]) {
        assert.equal(side.length, 8);
        for (let j = 0; j < side.length; j++) {
          assert.ok(side[j].price > 0 && side[j].size > 0 && Number.isInteger(side[j].size));
          if (j) assert.ok(side === e.bids ? side[j].price < side[j - 1].price : side[j].price > side[j - 1].price);
        }
      }
      if (e.trade) {
        const order = sweep(series[i - 1], e.trade.side, e.trade.size);
        close(order.average, e.trade.price);
        assert.equal(order.remaining, 0);
        if (order.levels > 1) crossedLevels++;
      }
    });
  }
  assert.ok(crossedLevels > 0);
});

test("depth sweep charges the correct side of the spread, stops at displayed size", () => {
  const event = {
    bids: [{ price: 99, size: 20 }, { price: 98, size: 60 }],
    asks: [{ price: 101, size: 50 }, { price: 102, size: 100 }],
  };
  const buy = sweep(event, "buy", 100);
  assert.equal(buy.levels, 2);
  assert.equal(buy.average, 101.5);
  close(buy.slippageBps, 150);
  const sell = sweep(event, "sell", 120);
  assert.equal(sell.filled, 80);
  assert.equal(sell.remaining, 40);
  assert.equal(sell.average, 98.25);
  close(sell.slippageBps, 175);
  assert.equal(sweep(event, "sell", 20).levels, 1);
  for (const size of [0, -1, 0.1, NaN, 1e10]) assert.throws(() => sweep(event, "buy", size));
});

test("top-of-book CSV has only observed levels and does not infer trades", () => {
  const events = parseBookCsv('\uFEFF"ask_size",timestamp,bid_size,bid_price,ask_price\r\n100,09:30:00.042,300,99,101\r\n');
  assert.equal(events[0].time, "09:30:00.042");
  assert.equal(sweep(events[0], "buy", 150).remaining, 50);
  const m = bookMetrics(events, 0);
  assert.equal(m.mid, 100);
  assert.equal(m.spread, 2);
  assert.equal(m.spreadBps, 200);
  assert.equal(m.microprice, 100.5);
  assert.equal(m.imbalance, 0.5);
  assert.equal(m.ofi, 0);
  assert.equal(m.markoutBps, null);
  assert.equal(m.markoutCount, 0);
  assert.equal(m.vpin, null);
  assert.equal(m.recoveryEvents, null);
});

test("OFI counts size deltas at ties and queue replacement on price changes", () => {
  const events = tape("1,99,100,101,100", "2,99,120,101,60", "3,100,20,102,90", "4,99,10,101,70");
  assert.equal(bookMetrics(events, 1).ofi, 60);
  assert.equal(bookMetrics(events, 2).ofi, 60 + 20 + 60);
  assert.equal(bookMetrics(events, 3).ofi, 60 + 20 + 60 - 20 - 70);
  const window = tape(...Array.from({ length: 23 }, (_, i) => [i, 99, i + 1, 101, 100].join(",")));
  assert.equal(bookMetrics(window, 22).ofi, 20);
});

test("VPIN uses five complete left-aligned buckets, splitting oversized prints", () => {
  const events = prints("0,99,10,101,10,buy,101,2250", "1,99,10,101,10,sell,99,450",
    "2,99,10,101,10,buy,101,300", "3,99,10,101,10,sell,99,1000000000");
  assert.equal(bookMetrics(events, 0).vpin, null);
  close(bookMetrics(events, 1).vpin, 4 / 5);
  close(bookMetrics(events, 2).vpin, (3 * 500 + 100) / 2500);
  assert.equal(bookMetrics(events, 3).vpin, 1);
});

test("markouts require five forward events and use the aggressor sign", () => {
  const events = prints("1,99,50,101,60,buy,100,100", "2,99,50,101,60,sell,100,50",
    "3,99,30,101,60,,,", "4,99,35,101,50,,,", "5,99,50,101,60,,,", "6,100,60,102,30,,,", "7,101,20,103,60,,,");
  assert.equal(bookMetrics(events, 4).markoutBps, null);
  close(bookMetrics(events, 5).markoutBps, 100);
  close(bookMetrics(events, 6).markoutBps, -50);
  assert.equal(bookMetrics(events, 6).markoutCount, 2);
  assert.equal(bookMetrics(syntheticBook(40), 179).markoutCount, 20);
});

test("recovery uses the last widening only and all metrics are prefix invariant", () => {
  const quotes = tape("0,99,10,101,10", "1,98,10,101,10", "2,98,10,101,10", "3,99,10,101,10", "4,98,10,102,10");
  assert.equal(bookMetrics(quotes, 2).recoveryEvents, null);
  assert.equal(bookMetrics(quotes, 3).recoveryEvents, 2);
  assert.equal(bookMetrics(quotes, 4).recoveryEvents, null);
  const events = syntheticBook(64);
  events.forEach((_, i) => assert.deepEqual(bookMetrics(events, i), bookMetrics(events.slice(0, i + 1), i)));
});

test("CSV rejects mixed clocks, reversals down to nanoseconds and invalid observations", () => {
  const row = time => time + ",1,20,2,30";
  const utc = "2026-12-24T12:00:00.00000000";
  assert.equal(tape(row(utc + "1Z"), row(utc + "1Z")).length, 2);
  assert.throws(() => tape(row(utc + "2Z"), row(utc + "1Z")), /backwards/);
  assert.throws(() => tape(row("1777777777777777772"), row("1777777777777777771")), /backwards/);
  assert.throws(() => tape(row("09:30:00"), row("1")), /time format/);
  assert.throws(() => parseBookCsv("time,bid,bid,ask,askSize\n" + row("1")), /bidSize/);
  for (const bad of ["2026-02-29T12:00:00Z", "00:61:00", "24:00:00", "-1", ""]) {
    assert.throws(() => tape(row(bad)), /CSV row 2/);
  }
  for (const bad of ["1,0,1,2,1", "1,2,1,2,1", "1,3,1,2,1", "1,1,1.5,2,1", "1,1,1,2,0", "1,NaN,1,2,1", "1,1,1,2,"]) {
    assert.throws(() => tape(bad), /CSV row 2/);
  }
  for (const bad of ["buy,,20", ",100,20", "odd,100,20", "sell,100,0", "buy,100"]) {
    assert.throws(() => prints("1,99,10,101,20," + bad), /CSV row 2/);
  }
  assert.throws(() => tape(...Array(5001).fill(row("1"))), /5,000 events/);
  assert.throws(() => parseBookCsv(" ".repeat(2_000_001)), /2 MB/);
});
