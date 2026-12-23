"""Download a private 36-stock watchlist or replay its raw receipts offline.

Usage: python equity_snapshot.py new_folder --as-of 2026-12-21
       python equity_snapshot.py new_folder --as-of 2026-12-21 --replay

Illustrative sectors and symbols only from the earlier demo. No model scores,
synthetic prices, portfolio holdings or credentials. No redistribution.
"""
import argparse
import hashlib
import json
import math
import time
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

GROUPS = {
    "Technology": "AAPL AMD AVGO CRM INTC MSFT NVDA ORCL",
    "Financials": "BAC GS JPM MA V WFC",
    "Industrials": "BA CAT DE GE RTX",
    "Health care": "ABBV JNJ LLY MRK PFE UNH",
    "Energy": "COP CVX OXY SLB XOM",
    "Consumer": "AMZN COST HD NKE TSLA WMT",
}
LABELS = {ticker: sector for sector, tickers in GROUPS.items() for ticker in tickers.split()}
assert len(LABELS) == 36
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36"


def fetch(symbol, folder, offline):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=2y&interval=1d"
    path = folder / (symbol + ".json")
    receipt = folder / (symbol + ".receipt")
    if offline:
        raw = path.read_bytes()
        meta = json.loads(receipt.read_text("utf8"))
        if (meta["sourceUrl"] != url or len(raw) != meta["size"] or
                hashlib.sha256(raw).hexdigest() != meta["sha256"]):
            raise ValueError("Receipt mismatch")
    else:
        time.sleep(0.55)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=15) as resp:
            raw = resp.read(1500000)
            if resp.status != 200 or len(raw) >= 1500000:
                raise ValueError("Response rejected")
        meta = dict(sourceUrl=url, receivedUtc=datetime.now(timezone.utc).isoformat(),
                    sha256=hashlib.sha256(raw).hexdigest(), size=len(raw))
        path.write_bytes(raw)
        receipt.write_text(json.dumps(meta, indent=2), encoding="utf8")
    source = json.loads(raw)["chart"]
    if source["error"] or len(source["result"]) != 1:
        raise ValueError("Missing or ambiguous result")
    chart = source["result"][0]
    m = chart["meta"]
    if m["symbol"] != symbol or m["currency"] != "USD" or m["exchangeTimezoneName"] != "America/New_York":
        raise ValueError("Symbol, currency or market mismatch")
    if m["instrumentType"] != ("ETF" if symbol == "SPY" else "EQUITY") or m["dataGranularity"] != "1d":
        raise ValueError("Unexpected instrument or interval")
    q = chart["indicators"]["quote"][0]
    adj = chart["indicators"]["adjclose"][0]["adjclose"]
    by_day = {}
    for ts, close, adjusted, v in zip(chart["timestamp"], q["close"], adj, q["volume"], strict=True):
        # The regular US equity session always falls within a single UTC day.
        d = datetime.fromtimestamp(ts, timezone.utc).date().isoformat()
        if d in by_day:
            raise ValueError(f"Duplicate daily bar {d}")
        by_day[d] = dict(date=d, close=close, adj=adjusted, volume=v)
    return by_day, meta


def build(root, cutoff, offline):
    raw = root / "raw"
    if not offline:
        raw.mkdir(parents=True, exist_ok=False)
    prices, spy = fetch("SPY", raw, offline)
    sessions = sorted(k for k in prices if k <= cutoff and k < spy["receivedUtc"][:10])[-253:]
    if len(sessions) != 253 or (date.fromisoformat(cutoff) - date.fromisoformat(sessions[-1])).days > 4:
        raise ValueError("Stale or incomplete calendar")
    if any((date.fromisoformat(b) - date.fromisoformat(a)).days > 4 for a, b in zip(sessions, sessions[1:])):
        raise ValueError("Unexpected hole in SPY calendar")
    print("SPY", sessions[0], sessions[-1], flush=True)
    rows, omitted = [], []
    for ticker in sorted(LABELS):
        try:
            by_day, meta = fetch(ticker, raw, offline)
            if sessions[-1] >= meta["receivedUtc"][:10]:
                raise ValueError("Potential partial session")
            bars = []
            for d in sessions:
                if d not in by_day:
                    raise ValueError("Missing bar " + d)
                b = by_day[d]
                if not all(type(b[k]) in (int, float) and math.isfinite(b[k]) and b[k] > 0 for k in ("close", "adj", "volume")):
                    raise ValueError("Invalid observation " + d)
                bars.append(b)
            rows.append(dict(ticker=ticker, sector=LABELS[ticker], receivedUtc=meta["receivedUtc"],
                             sourceUrl=meta["sourceUrl"], sha256=meta["sha256"], bars=bars))
            print(ticker, len(bars), flush=True)
        except (OSError, KeyError, TypeError, ValueError, IndexError) as e:
            if offline and isinstance(e, (FileNotFoundError, ValueError)) and ("Receipt" in str(e) or isinstance(e, FileNotFoundError)):
                raise
            reason = str(e) if isinstance(e, ValueError) else type(e).__name__
            omitted.append({"ticker": ticker, "reason": reason})
            print(ticker, reason, flush=True)
    if not rows:
        raise ValueError("No valid symbols")
    output = root / "snapshot.json"
    stamp = json.loads(output.read_text("utf8"))["generatedUtc"] if offline else datetime.now(timezone.utc).isoformat()
    document = dict(asOf=sessions[-1], generatedUtc=stamp,
        source="Yahoo Finance chart API, daily USD closes, adjusted closes and share volume. Private historical snapshot.",
        universe="36 illustrative watchlist names and sector labels. Equal-date SPY calendar. No missing bars filled.",
        omitted=omitted, rows=rows)
    data = json.dumps(document, separators=(",", ":"), allow_nan=False).encode()
    if offline:
        if output.read_bytes() != data:
            raise ValueError("Offline replay differs")
    else:
        output.write_bytes(data)
    print(len(rows), "included,", len(omitted), "omitted,", len(data), "bytes", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder", type=Path)
    p.add_argument("--as-of", required=True, type=date.fromisoformat)
    p.add_argument("--replay", action="store_true")
    a = p.parse_args()
    build(a.folder, a.as_of.isoformat(), a.replay)
