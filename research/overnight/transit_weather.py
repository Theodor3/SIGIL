"""Pair daily, anonymous subway totals with observed Central Park precipitation.

Run with --fetch in a new directory, then replay with no network by dropping
--fetch. Use only complete source files with receipts and no repeated dates.
This is a weather adjustment diagnostic, never an as-traded or causal test.
"""
from __future__ import annotations

import argparse
import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from math import isfinite
from pathlib import Path
from statistics import mean, median
from urllib.parse import urlencode
from urllib.request import urlopen

START = date(2023, 1, 1)
END = date(2026, 1, 1)
SPLIT = date(2025, 1, 1)
STATION = "USW00094728"
URLS = {
    "subway.csv": "https://data.ny.gov/resource/sayj-mze2.csv?" + urlencode({
        "$where": "mode='Subway' AND date >= '2023-01-01T00:00:00' AND date < '2026-01-01T00:00:00'",
        "$order": "date", "$limit": 1500,
    }),
    "weather.csv": "https://www.ncei.noaa.gov/access/services/data/v1?" + urlencode({
        "dataset": "daily-summaries", "stations": STATION, "startDate": str(START),
        "endDate": str(END - timedelta(days=1)), "dataTypes": "PRCP",
        "units": "metric", "format": "csv",
    }),
}


def sha(b):
    return hashlib.sha256(b).hexdigest()


def save(p, obj):
    p.write_text(json.dumps(obj, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def download(folder):
    folder.mkdir(parents=True, exist_ok=False)
    receipts = {}
    for name, url in URLS.items():
        with urlopen(url, timeout=40) as resp:
            b = resp.read(2_000_001)
            if resp.status != 200 or not 100 < len(b) <= 2_000_000:
                raise ValueError(name)
        receipts[name] = {"url": url, "sha256": sha(b), "bytes": len(b),
                          "received_utc": datetime.now(timezone.utc).isoformat(),
                          "historical_first_public_utc": None}
        (folder/name).write_bytes(b)
    save(folder/"receipts.json", receipts)


def series(folder, name, receipts):
    b = (folder/name).read_bytes()
    if receipts[name]["sha256"] != sha(b) or receipts[name]["url"] != URLS[name]:
        raise ValueError("Unmatched input receipt")
    out = {}
    for r in csv.DictReader(b.decode("utf-8-sig").splitlines()):
        if name == "subway.csv":
            day = datetime.fromisoformat(r["date"]).date()
            x = int(r["count"])
            if r["mode"] != "Subway" or x <= 0:
                raise ValueError(r)
        else:
            day = date.fromisoformat(r["DATE"])
            x = float(r["PRCP"])
            if r["STATION"] != STATION or not isfinite(x) or x < 0:
                raise ValueError(r)
        if day in out or not START <= day < END:
            raise ValueError("Duplicate or unexpected day " + str(day))
        out[day] = x
    if len(out) != (END-START).days:
        raise ValueError(f"Missing days in {name}, do not impute")
    return out


def run(folder):
    receipts = json.loads((folder/"receipts.json").read_text(encoding="utf8"))
    rides = series(folder, "subway.csv", receipts)
    precipitation = series(folder, "weather.csv", receipts)
    days = sorted(rides)
    history = {}
    rows = []
    for day in days[56:]:
        baseline = median(rides[day - timedelta(weeks=j)] for j in range(1, 9))
        wet = precipitation[day] >= 10
        delta = rides[day]/baseline - 1
        group = "wet" if wet else "other"
        if day < SPLIT:
            history.setdefault(group, []).append(delta)
            continue
        common = median(history["wet"] + history["other"])
        adjusted = median(history[group])
        rows.append({"date": str(day), "rides": rides[day], "mm": precipitation[day],
                     "group": group, "baseline": baseline,
                     "calendar_only": round(baseline*(1+common), 3),
                     "with_precip": round(baseline*(1+adjusted), 3)})

    def summarize(rs):
        err = {k: mean(abs(r[k]-r["rides"]) for r in rs)
               for k in ("baseline", "calendar_only", "with_precip")}
        return {"days": len(rs), "mae_rides": {k: round(v, 2) for k,v in err.items()},
                "mae_improvement_pct": round(100*(1-err["with_precip"]/err["calendar_only"]), 3)}

    report = {"status": "Retrospective weather adjustment only", "receipts": receipts,
              "subway_rows": len(rides), "weather_rows": len(precipitation),
              "matched_days": len(days), "warmup": 56,
              "train": {k: {"days": len(v), "median_gap_pct": round(median(v)*100, 4)}
                        for k, v in history.items()},
              "test_2025": {"all": summarize(rows),
                            **{k: summarize([r for r in rows if r["group"] == k]) for k in history}}}
    return report, rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--fetch", action="store_true", help="Only for a new snapshot folder")
    a = p.parse_args()
    if a.fetch:
        download(a.folder)
    summary, rows = run(a.folder)
    save(a.folder/"summary.json", summary)
    save(a.folder/"test_rows.json", rows)
    print(json.dumps(summary, indent=2))
