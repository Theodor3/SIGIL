"""Validate one FINRA volume file and one weekly EIA vintage. No price calls."""
import argparse
import csv
from datetime import date, datetime, timezone
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen, Request

URLS = {"finra.txt": "https://cdn.finra.org/equity/regsho/daily/CNMSshvol20261218.txt",
        "wpsr.csv": "https://ir.eia.gov/wpsr/psw01.2.csv"}


def getinputs(folder, fetch):
    if fetch:
        folder.mkdir(parents=True, exist_ok=False)
    files, receipts = {}, {}
    for name,url in URLS.items():
        target, receipt = folder/name, folder/(name+".receipt")
        if fetch:
            req = Request(url, headers={"User-Agent":"SigilResearch/1.0 (public data research)"})
            with urlopen(req,timeout=30) as resp:
                b = resp.read(5_000_000)
                if resp.status != 200 or not 1000 < len(b) < 5_000_000:
                    raise ValueError(name)
            target.write_bytes(b)
            receipt.write_text(json.dumps({"url":url,"sha256":sha256(b).hexdigest(),
                "received":datetime.now(timezone.utc).isoformat()},indent=2),encoding="utf8")
        b = target.read_bytes()
        meta = json.loads(receipt.read_text(encoding="utf8"))
        if meta["sha256"] != sha256(b).hexdigest() or meta["url"] != url:
            raise ValueError("Failed source check")
        files[name] = b.decode("utf-8-sig").splitlines()
        receipts[name] = meta
    return files, receipts


def run(folder, fetch=False):
    files, receipts = getinputs(folder,fetch)
    lines = files["finra.txt"]
    records = list(csv.DictReader(lines[:-1], delimiter="|"))
    if int(lines[-1]) != len(records) or len({r["Symbol"] for r in records}) != len(records):
        raise ValueError("Invalid trailer count or duplicate symbols")
    fractions = decimals = 0
    for r in records:
        s,ex,t = [Decimal(r[k]) for k in ("ShortVolume","ShortExemptVolume","TotalVolume")]
        if r["Date"]!="20261218" or not r["Symbol"] or not 0 <= ex <= s <= t or t <= 0:
            raise ValueError("Short volume bounds or file date")
        decimals += "." in r["ShortVolume"]
        fractions += s%1 != 0
    stocks = list(csv.DictReader(files["wpsr.csv"]))
    values = {}
    for freq in ("Weekly","Change from Prior Week","4-Week"):
        matches = [r for r in stocks if r["Sourcekey"]=="WCESTUS1" and r["Frequency"]==freq]
        if len(matches) != 1:
            raise ValueError(freq)
        row = matches[0]
        if row["Units"]!="thousand barrels" or row["Suppression_Flag"] or not date.fromisoformat(row["Date"]) < date.fromisoformat(row["Release_Date"]):
            raise ValueError("Unexpected units, date or suppression flag")
        values[freq] = float(row["Value"])
    return dict(receipts=receipts, finra_symbols=len(records), decimal_format=decimals,
                nonzero_fraction=fractions, eia_records=len(stocks), release=row["Release_Date"],
                week_ended=row["Date"], crude_ex_spr_thousand_bbl=values)


if __name__=="__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder",type=Path)
    p.add_argument("--fetch",action="store_true")
    args=p.parse_args()
    output=json.dumps(run(args.folder,args.fetch),indent=2,allow_nan=False)+"\n"
    (args.folder/"market_files.json").write_text(output,encoding="utf8")
    print(output)
