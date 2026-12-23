"""UK policy surprise event diagnostic. Python 3.10+, openpyxl. No brokerage."""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter
import csv
from datetime import date, datetime, timezone
from hashlib import sha256
import io
import json
from math import isfinite
from pathlib import Path
from statistics import mean, median
from urllib.request import Request, urlopen
from openpyxl import load_workbook

URLS = {
    "policy.xlsx": "https://www.bankofengland.co.uk/-/media/boe/files/working-paper/2023/measuring-monetary-policy-in-the-uk-the-ukmpesd.xlsx",
    "gbp.csv": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXUSUK&cosd=1997-01-01&coed=2026-12-01",
}


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=False)
    for file, url in URLS.items():
        req = Request(url, headers={"User-Agent": "SigilResearch/1.0 (public data research)"})
        with urlopen(req, timeout=30) as r:
            b = r.read(7_000_000)
            if r.status != 200 or not 1_000 < len(b) < 7_000_000:
                raise ValueError(file)
        receipt = {"url": url, "sha256": sha256(b).hexdigest(),
                   "received": datetime.now(timezone.utc).isoformat()}
        (folder/file).write_bytes(b)
        (folder/(file+".receipt")).write_text(json.dumps(receipt, indent=2), encoding="utf8")


def getbytes(folder, name, receipts):
    raw = (folder/name).read_bytes()
    receipt = json.loads((folder/(name+".receipt")).read_text(encoding="utf8"))
    if sha256(raw).hexdigest() != receipt["sha256"] or receipt["url"] != URLS[name]:
        raise ValueError("Wrong source receipt")
    receipts[name] = receipt
    return raw


def summarize(rs):
    metrics = {}
    for k in ("surprise_bp", "momentum_bp", "long_bp"):
        vals = [r[k] for r in rs]
        entries = sum(r["momentum_active"] for r in rs) if k == "momentum_bp" else len(vals)
        metrics[k] = {
            "wins": sum(x > 0 for x in vals),
            "entries": entries,
            "median": round(median(vals), 3),
            "gross": round(mean(vals), 3),
            "net5": round(mean(vals)-5*entries/len(vals), 3),
            "net15": round(mean(vals)-15*entries/len(vals), 3),
        }
    return {"n": len(rs), "from": rs[0]["event"], "to": rs[-1]["event"], "arms": metrics}


def run(folder):
    rule = Path(__file__).with_name("policy_rule.txt").read_bytes().replace(b"\r\n", b"\n").strip()
    receipts = {}
    fx = {}
    raw = getbytes(folder, "gbp.csv", receipts).decode("utf8")
    for row in csv.DictReader(raw.splitlines()):
        if row["DEXUSUK"] in {"", "."}:
            continue
        d, p = date.fromisoformat(row["observation_date"]), float(row["DEXUSUK"])
        if d in fx or not (isfinite(p) and p > 0):
            raise ValueError(row)
        fx[d] = p
    days = sorted(fx)
    book = load_workbook(io.BytesIO(getbytes(folder, "policy.xlsx", receipts)), data_only=True, read_only=True)
    src = book["surprises"].values
    header = next(src)
    rows = [dict(zip(header, r, strict=True)) for r in src]
    rejected = Counter()
    seen = set()
    prev_exit = None
    out = []
    for r in sorted(rows, key=lambda x: x["Datetime"]):
        d = r["Datetime"].date()
        if r["isMPC"] is not True:
            rejected["press conference"] += 1
            continue
        if d in seen:
            raise ValueError("Duplicate meeting")
        seen.add(d)
        if d < date(2010, 1, 1):
            rejected["pre-2010"] += 1
            continue
        if r["GBP1MOIS="] is None:
            rejected["absent OIS"] += 1
            continue
        surprise = round(float(r["GBP1MOIS="])*100, 7)
        if not isfinite(surprise):
            raise ValueError("Bad OIS")
        if abs(surprise) < 1:
            rejected["below 1 bp"] += 1
            continue
        a, b = bisect_right(days, d), bisect_left(days, d)-1
        if b < 5 or a+5 >= len(days) or (days[a+5]-d).days > 14:
            rejected["incomplete"] += 1
            continue
        if prev_exit and days[a] < prev_exit:
            rejected["overlap"] += 1
            continue
        prev_exit = days[a+5]
        ret = (fx[prev_exit]/fx[days[a]]-1)*10000
        momentum = fx[days[b]]-fx[days[b-5]]
        out.append({"event": str(d), "entry": str(days[a]), "exit": str(prev_exit),
                    "momentum_active": momentum != 0,
                    "ois_bp": surprise, "long_bp": round(ret, 6),
                    "momentum_bp": round(ret if momentum>0 else -ret if momentum<0 else 0, 6),
                    "surprise_bp": round(ret if surprise>0 else -ret, 6)})
    if len(out)+sum(rejected.values()) != len(rows):
        raise ValueError("Missing event accounting")
    result = {"title": "UK rate surprises and the pound",
              "citation": "Braun, Miranda-Agrippino and Saha, Measuring Monetary Policy in the UK, Journal of Monetary Economics (2024). Federal Reserve H.10 via FRED.",
              "receipts": receipts, "hypothesis_sha256_lf_trimmed": sha256(rule).hexdigest(),
              "hypothesis": rule.decode("utf8"), "source_events": len(rows), "fx_observations": len(days),
              "retained": len(out), "rejected": dict(rejected),
              "periods": {name: summarize([r for r in out if (r["event"] >= "2020") == late])
                          for name,late in (("2010-19",False),("2020-26",True))}}
    return result, out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    if args.fetch:
        fetch(args.folder)
    result, events = run(args.folder)
    for name, data in (("uk_summary.json",result), ("uk_rows.json",events)):
        (args.folder/name).write_text(json.dumps(data, indent=2, allow_nan=False)+"\n", encoding="utf8")
    print(json.dumps(result, indent=2))
