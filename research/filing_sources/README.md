# Offline N-PORT comparisons

Compare two complete, public NPORT-P disclosures for one fund series. The local CLI turns SEC primary XML or saved OpenBB holdings into a private `sigil.nport.v1` panel. It never requests filings, resolves tickers, downloads prices, or submits orders. There is no scheduled import.

## Included IVV example

In **Studies → Fund holdings**, the initial panel is a projection of two public iShares Core S&P 500 ETF disclosures, series `S000004310`. EdgarTools 6.6.0 parsed the two local SEC XML copies and OpenBB Core 2.0.1 normalized their positions. Those copies came from the primary XML sections of rendered SEC submissions. Their local SHA-256 values describe the saved bytes, including whitespace. The local import retains the normalized records outside the checkout.

| Portfolio date | Public filing | Accepted in New York | First eligible in this example |
| --- | --- | --- | --- |
| 2023-12-31 | [0001752724-24-043113](https://www.sec.gov/Archives/edgar/data/1100663/000175272424043113/0001752724-24-043113-index.htm) | 2024-02-27 15:39:17 EST | 2024-02-28 09:30 EST |
| 2024-03-31 | [0001752724-24-123331](https://www.sec.gov/Archives/edgar/data/1100663/000175272424123331/0001752724-24-123331-index.htm) | 2024-05-28 15:20:54 EDT | 2024-05-29 09:30 EDT |

The two fixed next-session openings are an illustrative availability policy. No historic receipt log is implied. The projection uses long common shares, matches by ISIN and discards the ISIN after pairing. Blank ticker fields stay blank. A reported change in percentage of NAV includes changes in relative prices. It cannot identify a buy or sell by itself.

## XML only, without package downloads

With Python 3.11+ and two local public NPORT-P primary XML files, set both manifest entries to `"format": "edgar-xml"` and run from the Sigil checkout.

```powershell
$private = Join-Path $HOME "SigilPrivate\nport"
python research/filing_sources/nport.py "$private\manifest.json" "$private\panel.json" --stdlib
```

This optional mode uses Python's ElementTree to extract the fields needed for the same panel, timing rules and share-class comparison. It accepts plain UTF-8 SEC XML, rejects DTDs and entity declarations, and cannot import OpenBB JSON or use `--export-openbb`. Omit `--stdlib` to use the default EdgarTools and OpenBB integration.

## Run from the Sigil checkout

Use a separate Python 3.11.5+ environment with the two distributions in `requirements.txt`. For a fully offline install, supply a wheelhouse containing these distributions and their transitive dependencies. No dependencies ship in the app.

```powershell
$private = Join-Path $HOME "SigilPrivate\nport"
python -m venv "$private\venv"
$py = "$private\venv\Scripts\python.exe"
& $py -m pip install --no-index --find-links "$private\wheels" -r research/filing_sources/requirements.txt
& $py research/filing_sources/nport.py "$private\manifest.json" "$private\panel.json" --export-openbb "$private\normalized"
```

Use fresh output paths. The optional export creates an accession-named JSON file per disclosure, including all modeled positions and identifiers. Keep those records, the manifest and the panel outside the repository. Import only `panel.json` in the Sigil research view.

## Input

This synthetic manifest illustrates one XML and one OpenBB source. Replace all names, identifiers, dates and timing evidence with the actual disclosure records. Either format can be used twice.

```json
{
  "asOf": "2026-06-03T12:00:00Z",
  "filings": [
    {
      "format": "edgar-xml",
      "file": "raw/older.xml",
      "form": "NPORT-P",
      "accession": "0000000001-26-000001",
      "publishedAt": "2026-02-26T17:15:00-05:00",
      "receivedAt": "2026-02-27T08:12:00-05:00"
    },
    {
      "format": "openbb-json",
      "file": "raw/newer.json",
      "form": "NPORT-P",
      "accession": "0000000001-26-000002",
      "seriesId": "S000000001",
      "fundName": "Example Fund",
      "reportDate": "2026-03-31",
      "publishedAt": "2026-05-28T17:15:00-04:00",
      "receivedAt": "2026-05-29T08:12:00-04:00",
      "usableAfter": "2026-06-01T09:30:00-04:00"
    }
  ]
}
```

- All source paths must be within the manifest folder. Maximum input size is 64 MiB per filing. Optionally specify a `sha256` of the original file bytes on each entry.
- Supply the actual public dissemination time and local receipt time with offsets. The latest of those times and any `usableAfter` determines `availableAt`. Both filings must be available by `asOf`. A report date, acceptance timestamp or file modification time alone does not establish availability.
- EdgarTools reads UTF-8 `edgarSubmission` primary XML using `FundReport.parse_fund_xml`. The importer takes series, fund and period from the disclosure. The manifest supplies the accession because the primary XML may omit it.
- OpenBB input is a saved JSON list of standard N-PORT records or an object with `results` and optional `metadata`. The importer reads `series_id`, `fund_name` and `period_ending` from that metadata, taking missing fields from the manifest. Use complete, unfiltered disclosures with fractional `weight` (0.012 means 1.2%). Each source passes through OpenBB Core's `NportDisclosureData` model. The optional export writes those standard fields and metadata, excluding provider-specific extras. To re-import an export use `openbb-json`, the original timing evidence, and the digest of the exported file if pinning it.
- The caller supplies provenance for local copies. The CLI cannot establish publication, completeness, accession, amendment history or licensing from provider records alone. Do not mix series, amended disclosures, or truncated data.

## Reading the panel

Snapshots are ordered by report date. Each contains the source SHA-256 digest, available time, overall position count, eligible share-class count and combined eligible weight in percent of net assets. The eligible subset is never rescaled to 100%.

Changes cover common stock (`EC`) measured in shares (`NS`) with positive balance, dollar value and portfolio weight. Explicit shorts are excluded. If OpenBB omits the payoff profile, those three positive fields are used as a proxy. Missing financial fields on a candidate halt import, including zero values converted to null by some provider versions. Use the original XML in that case.

Matching uses the reported ISIN, aggregating repeated lots. An eligible share without a usable ISIN stops import. Ticker labels come from the source and can be null. The panel omits ISIN and CUSIP fields. A changed ISIN can appear as a removal and addition. Changes are sorted by absolute percentage-point movement. Missing sides are null and contribute zero to the difference. Price appreciation, flows and corporate actions can change weights without a trade. This is disclosure research only.

## Upstream APIs

- [EdgarTools 6.6.0](https://github.com/dgunning/edgartools/tree/f41751beed5c9bc89810518f72d07b6aa7a4b31d) supplies the local fund XML parser.
- [OpenBB Core 2.0.1](https://github.com/OpenBB-finance/OpenBB/tree/97d575ea360144bafb71e986040f27f9df5d6cef/openbb_platform/core) supplies the standard provider model and JSON serialization. No OpenBB platform server or SEC fetcher is required.
