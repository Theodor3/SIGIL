"""Download official, public records. No login, API key, or model invocation."""
import hashlib
import json
import re
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from html import unescape

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "raw"
CALENDAR = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
SAMPLE = ["20220316", "20240612", "20240918", "20241218"]
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def get(filename, url):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / filename
    note = CACHE / (filename + ".json")
    if not path.exists():
        time.sleep(0.6)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read(3_000_000)
            if len(data) >= 3_000_000:
                raise ValueError("Oversized file")
            if filename.startswith("20") and b"federal funds rate" not in data:
                raise ValueError("Missing FOMC text")
            meta = dict(url=url, final_url=r.geturl(), sha256=digest(data),
                        retrieved_utc=datetime.now(timezone.utc).isoformat(),
                        bytes=len(data))
        path.write_bytes(data)
        note.write_text(json.dumps(meta, indent=2))
    data = path.read_bytes()
    meta = json.loads(note.read_text())
    if meta["url"] != url or meta["sha256"] != digest(data):
        raise ValueError("Input changed: " + filename)
    return data.decode("utf-8-sig"), meta


def statement(d):
    url = f"https://www.federalreserve.gov/newsevents/pressreleases/monetary{d}a.htm"
    page, meta = get(d + ".htm", url)
    text = unescape(re.sub(r"<[^>]+>", " ", page))
    text = " ".join(text.split())
    text = text.replace("‑", "-").replace("–", "-")
    match = re.search(r"For release at 2:00 p\.m\. (E[DS]T) (.+?)(?:For media inquiries|Implementation Note|Last Update)",text)
    if not match:
        raise ValueError("Unknown release format " + d)
    if datetime.strptime(d,"%Y%m%d").strftime("%B %d, %Y").replace(" 0"," ") not in text:
        raise ValueError("Statement date mismatch " + d)
    meta["stated_release_utc"] = (datetime.strptime(d, "%Y%m%d")
          .replace(tzinfo=timezone.utc, hour=18 if match[1]=="EDT" else 19).isoformat())
    return match[2], meta


def meeting_dates():
    page, _ = get("calendar.htm", CALENDAR)
    # The 2025-08-22 notation vote was on longer-run goals, not a rate meeting.
    dates = sorted(set(re.findall(r"monetary(202[2345]\d{4})a\.htm",page)) - {"20250822"})
    if len(dates) != 32:
        raise ValueError(f"Expected 32 scheduled 2022–2025 statements, got {dates}")
    return dates


def implementation(d):
    url = f"https://www.federalreserve.gov/newsevents/pressreleases/monetary{d}a1.htm"
    page, meta = get(d+"-note.htm",url)
    text = " ".join(unescape(re.sub(r"<[^>]+>", " ", page)).split())
    return text.replace("‑", "-").replace("–", "-"), meta


if __name__ == "__main__":
    for d in SAMPLE:
        print(d, len(statement(d)[0]), flush=True)
    for d in meeting_dates():
        try:
            print(d, len(statement(d)[0]), len(implementation(d)[0]), flush=True)
        except Exception as exc:
            print(d,str(exc), flush=True)
