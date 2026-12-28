"""Build a dated SEC quarterly EPS snapshot from local public XBRL responses.

Offline, no accounts, app imports or downloads. See earnings.md for source layout.
"""
import argparse
from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
import re

from .earnings import VERSION

# Match the frozen paper basket to SEC company_tickers.json. XOM changed registrant.
CIKS = {
    "AAPL": 320193, "ABBV": 1551152, "AMD": 2488, "AMZN": 1018724, "AVGO": 1730168,
    "BA": 12927, "BAC": 70858, "CAT": 18230, "COP": 1163165, "COST": 909832,
    "CRM": 1108524, "CVX": 93410, "DE": 315189, "GE": 40545, "GS": 886982,
    "HD": 354950, "INTC": 50863, "JNJ": 200406, "JPM": 19617, "LLY": 59478,
    "MA": 1141391, "MRK": 310158, "MSFT": 789019, "NKE": 320187, "NVDA": 1045810,
    "ORCL": 1341439, "OXY": 797468, "PFE": 78003, "RTX": 101829, "SLB": 87347,
    "TSLA": 1318605, "UNH": 731766, "V": 1403161, "WFC": 72971, "WMT": 104169,
    "XOM": 2115436, "XOM-PREV": 34088,
}
TAG = "EarningsPerShareDiluted"
START = "2019-01-01"
SWITCH = "2026-07-01"


def _day(value):
    d = date.fromisoformat(value)
    if value != d.isoformat():
        raise ValueError("Expected an ISO date")
    return d


def pairs(records, asof):
    """Extract one comparable quarter pair per first 10-Q, never a 10-Q/A.

    The current quarter must end shortly before filing. A later filing's
    comparative copy cannot therefore stand in for an original observation.
    """
    _day(asof)
    filings = defaultdict(list)
    for row in records:
        if row["form"] != "10-Q" or row["fp"] not in ("Q1", "Q2", "Q3"):
            continue
        if not START <= row["filed"] <= asof:
            continue
        submitted = _day(row["filed"])
        end = _day(row["end"])
        length = (end - _day(row["start"])).days + 1
        if not 82 <= length <= 100:
            continue  # No year-to-date aggregates or annual-minus-nine-month EPS.
        if not re.fullmatch(r"[0-9]{10}-[0-9]{2}-[0-9]{6}", row["accn"]):
            raise ValueError("Invalid accession")
        value = row["val"]
        if type(value) not in (int, float) or not isfinite(value):
            raise ValueError("Expected numeric EPS")
        filings[row["accn"]].append((submitted, end, length, value, row["fp"]))

    candidates = []
    for accession, rows in filings.items():
        fresh = [r for r in rows if 1 <= (r[0]-r[1]).days <= 90]
        if not fresh:
            continue
        if len(fresh) != 1:
            raise ValueError("Ambiguous current quarter " + accession)
        filed, end, length, value, fp = fresh[0]
        prior = [r[3] for r in rows if r[0] == filed and r[4] == fp
                 and 357 <= (end-r[1]).days <= 373 and abs(length-r[2]) <= 7]
        ratio = None
        if len(prior) == 1:
            base = abs(value) + abs(prior[0])
            if base:
                ratio = round((value-prior[0])/base, 8)
        candidates.append([filed.isoformat(), end.isoformat(), accession, ratio])

    observed = {}
    occupied = set()
    for row in sorted(candidates):
        filed, end, accession, ratio = row
        if end in observed:
            if observed[end] == filed:
                raise ValueError("Ambiguous first filing " + accession)
            continue
        if filed in occupied:
            raise ValueError("Multiple quarters on one day")
        observed[end] = filed
        occupied.add(filed)
        if ratio is not None:
            yield row


def build(directory, asof):
    raw, receipts = defaultdict(list), {}
    for name, cik in CIKS.items():
        path = directory / (name + ".json")
        if name == "V" and not path.is_file():
            path = directory / "V-facts.json"
        payload = path.read_bytes()
        receipts[path.name] = sha256(payload).hexdigest()
        data = json.loads(payload)
        if int(data["cik"]) != cik:
            raise ValueError("Unexpected CIK for " + name)
        if path.name == "V-facts.json":
            node = data["facts"]["us-gaap"].get(TAG)
            if node is None:
                raw[name] = []
                continue
        else:
            if data["tag"] != TAG or data["taxonomy"] != "us-gaap":
                raise ValueError("Unexpected accounting tag")
            node = data
        for row in node["units"]["USD/shares"]:
            if name == "XOM-PREV" and row["filed"] >= SWITCH:
                continue
            if name == "XOM" and row["filed"] < SWITCH:
                continue
            raw[name.split("-")[0]].append(row)
    series = {sym:list(pairs(records, asof)) for sym,records in raw.items()}
    if set(series) != set(CIKS) - {"XOM-PREV"}:
        raise ValueError("Incomplete basket")
    return {"version":VERSION, "asof":asof, "sourceSha256":receipts, "rows":series}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("asof")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    artifact = build(args.directory, args.asof)
    with args.output.open("x", encoding="utf-8", newline="\n") as out:
        json.dump(artifact, out, separators=(",", ":"), sort_keys=True)
        out.write("\n")
