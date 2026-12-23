"""Compare two local, public N-PORT disclosures for Sigil research."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys
from types import SimpleNamespace
from typing import TYPE_CHECKING
from xml.etree import ElementTree as ET

if TYPE_CHECKING:
    from openbb_core.provider.standard_models.nport_disclosure import NportDisclosureData


ROOT = Path(__file__).resolve().parents[2]
HUNDRED = Decimal(100)


def private_path(path: Path) -> Path:
    """Keep raw disclosures and derived artifacts outside the working tree."""
    dest = path.expanduser().resolve()
    if dest.is_relative_to(ROOT):
        raise ValueError("Use a private folder outside the Sigil checkout.")
    return dest


def stamp(text: str) -> datetime:
    time = datetime.fromisoformat(text)
    if time.utcoffset() is None:
        raise ValueError("Every timestamp needs a UTC offset or Z.")
    return time.astimezone(UTC)


def iso(time: datetime) -> str:
    return time.isoformat().replace("+00:00", "Z")


def read_bytes(path: Path, limit: int) -> bytes:
    with path.open("rb") as fp:
        body = fp.read(limit + 1)
    if not body or len(body) > limit:
        raise ValueError(f"Empty or oversized file {path.name}.")
    return body


def plain_xml(source: bytes) -> str:
    xml = source.decode("utf-8-sig")
    if "\0" in xml or "<!DOCTYPE" in xml or "<!ENTITY" in xml:
        raise ValueError("Only plain UTF-8 N-PORT XML is accepted.")
    return xml


def read_stdlib(source: bytes) -> tuple[dict, list[SimpleNamespace]]:
    """Extract the fields needed for the panel, without any provider packages."""
    root = ET.fromstring(plain_xml(source))
    for element in root.iter():
        element.tag = element.tag.rsplit("}", 1)[-1]

    def field(node, path):
        return node.findtext(path, "").strip()

    def number(node, path):
        raw = field(node, path)
        return Decimal(raw) if raw else None

    if (root.tag != "edgarSubmission"
            or field(root, "headerData/submissionType") != "NPORT-P"
            or field(root, "headerData/isConfidential").lower() not in ("", "false", "0")):
        raise ValueError("Only public original NPORT-P primary XML is supported.")
    info = root.find("formData/genInfo")
    if info is None:
        raise ValueError("Missing N-PORT general information.")
    meta = {
        "series_id": field(info, "seriesId"),
        "fund_name": field(info, "seriesName"),
        "period_ending": field(info, "repPdDate"),
    }
    if not all(meta.values()):
        raise ValueError("The XML must identify the fund, series and reporting date.")
    rows = []
    for item in root.iterfind("formData/invstOrSecs/invstOrSec"):
        ids = item.find("identifiers")
        identifiers = {child.tag: child.get("value") for child in ids} if ids is not None else {}
        conditional = item.find("assetConditional")
        category = field(item, "assetCat")
        if not category and conditional is not None:
            category = conditional.get("assetCat")
        pct = number(item, "pctVal")
        rows.append(SimpleNamespace(
            name=field(item, "name"), title=field(item, "title"),
            isin=identifiers.get("isin"), symbol=identifiers.get("ticker"),
            asset_category=category, payoff_profile=field(item, "payoffProfile"),
            units=field(item, "units"), balance=number(item, "balance"),
            value=number(item, "valUSD"), weight=pct / HUNDRED if pct is not None else None,
        ))
    return meta, rows


def read_edgar(source: bytes) -> tuple[dict, list[NportDisclosureData]]:
    # FundReport falls back to recovery for malformed XML. Avoid silently
    # comparing an incomplete portfolio by requiring well-formed UTF-8 first.
    from lxml import etree
    from edgar.funds.reports import FundReport
    from openbb_core.provider.standard_models.nport_disclosure import NportDisclosureData

    plain_xml(source)
    doc = etree.fromstring(source, etree.XMLParser(no_network=True, resolve_entities=False))
    if etree.QName(doc).localname != "edgarSubmission":
        raise ValueError("Expected the N-PORT primary XML document.")
    parsed = FundReport.parse_fund_xml(source)
    header, info = parsed["header"], parsed["general_info"]
    if header.submission_type != "NPORT-P" or header.is_confidential:
        raise ValueError("Only public original NPORT-P disclosures are supported.")
    metadata = {
        "series_id": info.series_id,
        "fund_name": info.series_name,
        "period_ending": str(info.rep_period_date),
    }
    rows = []
    for item in parsed["investments"]:
        # item.ticker may try to resolve identifiers using external services.
        ids = item.identifiers
        rows.append(NportDisclosureData.model_validate({
            "name": item.name, "title": item.title, "cusip": item.cusip,
            "lei": item.lei, "isin": ids.isin if ids else None,
            "symbol": ids.ticker if ids else None,
            "asset_category": item.asset_category, "issuer_category": item.issuer_category,
            "payoff_profile": item.payoff_profile, "country": item.investment_country,
            "balance": item.balance, "units": item.units,
            "currency": item.currency_code or item.currency_conditional_code,
            "value": item.value_usd,
            "weight": item.pct_value / HUNDRED if item.pct_value is not None else None,
        }))
    return metadata, rows


def read_openbb(source: bytes) -> tuple[dict, list[NportDisclosureData]]:
    from openbb_core.provider.standard_models.nport_disclosure import NportDisclosureData

    data = json.loads(source)
    meta, results = ({}, data) if isinstance(data, list) else (
        data.get("metadata") or data.get("extra") or {}, data["results"]
    )
    if not isinstance(meta, dict) or not isinstance(results, list):
        raise ValueError("Expected OpenBB results with optional disclosure metadata.")
    rows = []
    for row in results:
        if not isinstance(row, dict) or "pctVal" in row:
            raise ValueError("Use OpenBB standard records with fractional weight.")
        # Some SEC exports retain the XML profile as an extra field.
        row = dict(row)
        if not row.get("payoff_profile") and row.get("payoffProfile"):
            row["payoff_profile"] = row["payoffProfile"]
        rows.append(NportDisclosureData.model_validate(row))
    return meta, rows


@dataclass
class Holding:
    name: str
    ticker: str | None
    pct: Decimal


def group_equities(rows: list[NportDisclosureData] | list[SimpleNamespace]) -> dict[str, Holding]:
    holdings = {}
    for row in rows:
        if not row.asset_category:
            raise ValueError("A position has no asset category. Use a complete export.")
        if row.asset_category != "EC" or row.units != "NS":
            continue
        profile = (row.payoff_profile or "").strip().casefold()
        if profile == "short":
            continue
        if profile not in ("", "long"):
            raise ValueError("Unexpected equity payoff profile.")
        if any(v is None or not math.isfinite(v) for v in (row.balance, row.value, row.weight)):
            raise ValueError("Missing equity balance, value or weight. Use the primary XML.")
        # The OpenBB SEC provider can omit payoff_profile for common stock.
        # In that case only accept positive share counts, value and weight.
        if row.balance <= 0 or row.value <= 0 or row.weight <= 0:
            continue
        key = (row.isin or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", key):
            raise ValueError("An eligible share class lacks an ISIN. Cannot match it safely.")
        name = (row.name or row.title or "").strip()
        if not name:
            raise ValueError("Missing equity name.")
        ticker = (row.symbol or "").strip() or None
        weight = Decimal(str(row.weight)) * HUNDRED
        if key not in holdings:
            holdings[key] = Holding(name, ticker, weight)
        else:
            prior = holdings[key]
            prior.pct += weight
            if prior.ticker != ticker:
                prior.ticker = None
    if not holdings:
        raise ValueError("No comparable positive common-share holdings.")
    return holdings


@dataclass
class Filing:
    snapshot: dict
    metadata: dict
    holdings: dict[str, Holding]
    rows: list[NportDisclosureData] | list[SimpleNamespace]


def load_filing(entry: dict, folder: Path, as_of: datetime, stdlib: bool = False) -> Filing:
    accession = entry["accession"]
    if not re.fullmatch(r"\d{10}-\d{2}-\d{6}", accession) or entry["form"] != "NPORT-P":
        raise ValueError("Supply a public original NPORT-P accession and form.")
    published, received = stamp(entry["publishedAt"]), stamp(entry["receivedAt"])
    available = max(published, received, stamp(entry.get("usableAfter", entry["receivedAt"])))
    if available > as_of:
        raise ValueError(f"{accession} was unavailable at the requested asOf.")
    path = private_path(folder / entry["file"])
    if not path.is_relative_to(folder):
        raise ValueError("Filing paths must stay within the manifest folder.")
    source = read_bytes(path, 64 * 1024 * 1024)
    digest = sha256(source).hexdigest()
    if "sha256" in entry and entry["sha256"].lower() != digest:
        raise ValueError(f"Source bytes differ from the recorded digest for {accession}.")
    if stdlib and entry["format"] != "edgar-xml":
        raise ValueError("--stdlib accepts only edgar-xml inputs.")
    reader = {"edgar-xml": read_stdlib if stdlib else read_edgar,
              "openbb-json": read_openbb}.get(entry["format"])
    if reader is None:
        raise ValueError("Choose edgar-xml or openbb-json.")
    meta, rows = reader(source)
    for key, field in (("series_id", "seriesId"), ("period_ending", "reportDate"),
                       ("fund_name", "fundName"), ("accession", "accession"), ("form", "form")):
        if meta.get(key) and field in entry and meta[key] != entry[field]:
            raise ValueError(f"{field} conflicts with provider metadata for {accession}.")
        if not meta.get(key):
            meta[key] = entry[field]
    if not re.fullmatch(r"S\d{9}", meta["series_id"]) or not meta["fund_name"].strip():
        raise ValueError("A fund name and SEC series ID are required.")
    period = date.fromisoformat(meta["period_ending"])
    if period > published.date():
        raise ValueError("Report date cannot follow publication.")
    holdings = group_equities(rows)
    return Filing({
        "accession": accession, "reportDate": period.isoformat(),
        "availableAt": iso(available), "sha256": digest,
        "positions": len(rows), "equityClasses": len(holdings),
        "weightPct": float(sum(h.pct for h in holdings.values())),
    }, meta, holdings, rows)


def compare(manifest: Path, stdlib: bool = False) -> tuple[dict, list[Filing]]:
    spec = json.loads(read_bytes(manifest, 128 * 1024))
    as_of = stamp(spec["asOf"])
    if not isinstance(spec["filings"], list) or len(spec["filings"]) != 2:
        raise ValueError("Supply exactly two disclosures.")
    filings = sorted(
        (load_filing(entry, manifest.parent, as_of, stdlib) for entry in spec["filings"]),
        key=lambda filing: filing.snapshot["reportDate"],
    )
    old, new = filings
    if old.metadata["series_id"] != new.metadata["series_id"]:
        raise ValueError("The filings describe different fund series.")
    for field in ("reportDate", "accession", "sha256"):
        if old.snapshot[field] == new.snapshot[field]:
            raise ValueError(f"Both filings have the same {field}.")
    changes = []
    for key in sorted(old.holdings.keys() | new.holdings.keys()):
        before, after = old.holdings.get(key), new.holdings.get(key)
        current = after or before
        delta = (after.pct if after else 0) - (before.pct if before else 0)
        changes.append({
            "name": current.name, "ticker": current.ticker,
            "oldPct": float(before.pct) if before else None,
            "newPct": float(after.pct) if after else None,
            "deltaPp": float(delta),
            "status": "removed" if not after else "added" if not before else "retained",
        })
    changes.sort(key=lambda row: -abs(row["deltaPp"]))
    return {
        "schema": "sigil.nport.v1", "asOf": iso(as_of),
        "seriesId": new.metadata["series_id"], "fundName": new.metadata["fund_name"],
        "snapshots": [f.snapshot for f in filings], "changes": changes,
    }, filings


def write_json(path: Path, data: dict) -> None:
    text = json.dumps(data, allow_nan=False, ensure_ascii=False, indent=2)
    with path.open("x", encoding="utf-8") as fp:
        fp.write(text + "\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("panel", type=Path)
    parser.add_argument("--export-openbb", type=Path, metavar="NEW_FOLDER")
    parser.add_argument("--stdlib", action="store_true",
                        help="Read two edgar-xml sources using only the Python standard library.")
    args = parser.parse_args()
    if args.stdlib and args.export_openbb:
        parser.error("--stdlib cannot export OpenBB records.")
    try:
        panel = private_path(args.panel)
        if panel.exists():
            raise FileExistsError("Choose a new panel filename.")
        data, filings = compare(private_path(args.manifest), args.stdlib)
        if args.export_openbb:
            from openbb_core.provider.standard_models.nport_disclosure import NportDisclosureData

            folder = private_path(args.export_openbb)
            folder.mkdir(parents=True, exist_ok=False)
            for filing in filings:
                write_json(folder / f"{filing.snapshot['accession']}.json", {
                    "metadata": {k: filing.metadata[k] for k in (
                        "series_id", "period_ending", "fund_name", "accession", "form"
                    )},
                    "results": [
                        row.model_dump(mode="json", include=set(NportDisclosureData.model_fields))
                        for row in filing.rows
                    ],
                })
        panel.parent.mkdir(parents=True, exist_ok=True)
        write_json(panel, data)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, ImportError,
            OverflowError, ArithmeticError, SyntaxError) as error:
        print(f"N-PORT import stopped. {str(error).splitlines()[0]}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
