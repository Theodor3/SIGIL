"""Two local historical captures of public KXFED market depth. Python 3.11+."""
from datetime import datetime, timezone
from decimal import Decimal as D
import argparse
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.request import Request, urlopen


BASE = "https://external-api.kalshi.com/trade-api/v2/markets"
LIST = BASE + "?series_ticker=KXFED&status=open&limit=1000"
DOCS = "https://docs.kalshi.com/api-reference/market/get-market-orderbook"
METHOD = ("Nearest two open KXFED meetings, above 4.00% through above 5.00%. "
          "Buy yes against ten displayed levels derived from no bids. Impact equals "
          "the volume-weighted average price less the best offer, in cents per contract.")
CAVEAT = ("Sequential observations, no exchange event timestamps or execution guarantees. "
          "Excludes fees, latency, cancellations and replenishment. Shortfalls suppress "
          "the full-order price. The thresholds overlap and cannot be added.")


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def read(url, folder, name, offline):
    body, meta = folder / (name + ".json"), folder / (name + ".receipt")
    if offline:
        b = body.read_bytes()
        stamp = json.loads(meta.read_text())
        if stamp["url"] != url or stamp["sha256"] != hashlib.sha256(b).hexdigest():
            raise ValueError("Stale or mismatched response")
    else:
        time.sleep(0.25)
        start = now()
        req = Request(url, headers={"User-Agent": "SigilResearch/1.0", "Accept": "application/json"})
        with urlopen(req, timeout=12) as res:
            b = res.read(5_000_000)
            if len(b) == 5_000_000 or res.status != 200 or res.url != url:
                raise ValueError("Unexpected response size, endpoint or status")
            stamp = dict(url=url, startedUtc=start, receivedUtc=now(),
                         httpDate=res.getheader("Date"), sha256=hashlib.sha256(b).hexdigest())
        body.write_bytes(b)
        meta.write_text(json.dumps(stamp))
    return json.loads(b), stamp


def selection(markets):
    if markets.get("cursor"):
        raise ValueError("First page incomplete. Review pagination before continuing.")
    rows = sorted([m for m in markets["markets"] if m["status"] == "active"
                   and m["strike_type"] == "greater" and m["market_type"] == "binary"],
                  key=lambda m: (m["close_time"], m["floor_strike"]))
    events = list(dict.fromkeys(m["event_ticker"] for m in rows))[:2]
    selected = [m for m in rows if m["event_ticker"] in events and 4 <= m["floor_strike"] <= 5]
    if not selected or len(selected) > 10 or len(set(m["ticker"] for m in selected)) != len(selected):
        raise ValueError("Unexpected market count")
    for m in selected:
        if not re.fullmatch(r"KXFED-[0-9]{2}[A-Z]{3}-T[0-9]+[.][0-9]+", m["ticker"]):
            raise ValueError("Unexpected ticker")
        if not m["ticker"].startswith(m["event_ticker"] + "-T") or D(m["ticker"].split("-T")[-1]) != D(str(m["floor_strike"])):
            raise ValueError("Mismatched event or strike")
    return selected


def levels(pairs):
    if not isinstance(pairs, list) or len(pairs) > 10:
        raise ValueError("Bad depth")
    result = []
    for p, q in pairs:
        price, count = D(str(p)) * 100, D(str(q))
        if not price.is_finite() or not count.is_finite() or not (0 < price < 100 and count > 0):
            raise ValueError("Invalid price or quantity")
        result.append((price, count))
    if len({p for p, _ in result}) != len(result):
        raise ValueError("Repeated level")
    return sorted(result, reverse=True)


def sweep(offers, requested):
    value = filled = D(0)
    fill = dict(requested=requested, filled=0, averageCents=None, worstCents=None, impactCents=None)
    for price, size in offers:
        qty = min(requested-filled, size)
        value += price * qty
        filled += qty
        if filled == requested:
            avg = value / filled
            fill.update(averageCents=float(round(avg, 6)), worstCents=float(price),
                        impactCents=float(round(avg-offers[0][0], 6)))
            break
    fill["filled"] = float(filled)
    return fill


def summarize(market, book, stamp):
    bids = levels(book["yes_dollars"])
    offers = [(100-p, q) for p, q in levels(book["no_dollars"])]
    if bids and offers and bids[0][0] >= offers[0][0]:
        raise ValueError("Crossed or locked book")
    return dict(event=market["event_ticker"], ticker=market["ticker"], strike=market["floor_strike"],
                receivedUtc=stamp["receivedUtc"], httpDate=stamp["httpDate"], sha256=stamp["sha256"],
                bidCents=float(bids[0][0]) if bids else None, askCents=float(offers[0][0]) if offers else None,
                offers=[dict(cents=float(p), size=float(q)) for p, q in offers],
                fills=[sweep(offers, size) for size in (10, 100)])


def capture(raw, offline):
    listing, receipt = read(LIST, raw, "markets", offline)
    selected = selection(listing)
    batches = []
    for i in range(2):
        if i and not offline:
            time.sleep(61)
        rows = []
        for m in selected:
            ticker = m["ticker"]
            book, stamp = read(f"{BASE}/{ticker}/orderbook?depth=10", raw, f"{i}_{ticker}", offline)
            if not rows:
                start = stamp["startedUtc"]
            rows.append(summarize(m, book["orderbook_fp"], stamp))
        batches.append(dict(startedUtc=start, endedUtc=rows[-1]["receivedUtc"], rows=rows))
        print(i+1, start, rows[-1]["receivedUtc"], len(rows), flush=True)
    if (datetime.fromisoformat(batches[1]["startedUtc"])-datetime.fromisoformat(batches[0]["endedUtc"])).total_seconds()<60:
        raise ValueError("Time between captures too short")
    return dict(source=DOCS, method=METHOD, caveat=CAVEAT, listing=receipt, snapshots=batches)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--replay", action="store_true", help="No network. Check hashes and file equality.")
    args = parser.parse_args()
    raw = args.folder / "raw"
    out = args.folder / "depth.json"
    if not args.replay:
        raw.mkdir(parents=True, exist_ok=False)
        if out.exists():
            raise FileExistsError(out)
    result = capture(raw, args.replay)
    if args.replay:
        if result != json.loads(out.read_text()):
            raise ValueError("Different replay")
        print("Replay matches")
    else:
        out.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))
