# Replaying an earnings archive offline

Use this tool to check whether an after-close cohort has enough evidence for
a descriptive comparison. The baseline requires an EPS beat. The second rule
requires both EPS and revenue to beat expectations. Each uses $10,000 per
frozen slot and compares the stock with SPY on the same invested amount.

No connections, downloads, database calls, persistent writes, or application
imports occur in these commands. The runner uses the existing Python runtime.
The [December 17 pilot](earnings-pilot-2026-12-17.md) lists actual evidence gaps.

## Reproduce an invented case

Run from the checkout root in PowerShell. Python 3.11 or later is required.
The bundled interpreter worked on this PC when the Windows Store alias did not.

```powershell
$py = "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
$cli = "research/offline/check_archive.py"
& $py -I -B -S research/offline/run_study.py
& $py -I -B -S $cli --calendar 2026-12-17
$sealed = (& $py -I -B -S $cli --example design | & $py -I -B -S $cli --freeze) | ConvertFrom-Json
& $py -I -B -S $cli --example packet | & $py -I -B -S $cli --replay $sealed.receipt
```

The example has one eligible issuer. The EPS rule gains $400, SPY gains
$100 on matched capital and the stock cost is $5. The revenue rule stays
in cash, giving −295 basis points relative to the EPS rule on one $10,000 slot.
This differs from the [four-slot example](offline-earnings-study.md), whose
same dollar difference is spread across $40,000.

## Input contract

Use `--example design` and `--example packet` to print complete JSON templates.
Both commands emit invented values. Archive input must use permitted records
with independently retained evidence. Read JSON from standard input as UTF-8.
Use integer units and UTC timestamps such as `2026-12-17T21:00:00.023Z`. Never
pad a minute-only source to fabricate second-level precision. The importer
rejects repeated keys, unknown fields, fractional numbers and ambiguous clocks.

1. Before observing results, pass a **design only** to `--freeze`. Preserve
   the returned receipt and design independently. The receipt is a content
   fingerprint. It cannot prove when data arrived, verify source documents,
   or authenticate a person who presents a freshly recomputed receipt.
2. Pass the unchanged design and an observations object to `--replay RECEIPT`.
   The tool verifies the design before evaluating outcomes. A separate digest
   identifies the observations. Changing tape order changes the archive digest
   even if the numerical results stay the same.
3. For several sessions, supply a JSON array of packets to
   `--panel RECEIPT1 RECEIPT2 ...` in the same order as independently retained
   receipts. A missing, extra or reordered cohort fails verification against
   that list. Keep the original planned list outside the analysis. Omitting a
   packet and its receipt together cannot be detected from the shortened inputs.

### Design

| Field | Meaning |
| --- | --- |
| kind | Explicitly declare synthetic or archive. This label alone proves nothing about provenance. |
| session | US release session date, YYYY-MM-DD. One cohort per session. |
| frozen_at, freeze_ref | Exact lock instant and reference to independent evidence. Must fall from the regular close up to the first release, exclusively at the upper end. |
| cost_bps, missing_range | Total round-trip stock cost on entry notional and two assumed bounds on missing net returns, in integer basis points. Prices already include the spread. |
| consensus_source, quote_source | Fixed identifiers for the forecast series and quote feed. |
| roster | Ordered target objects, one per canonical stock ID. Use a separate mapping review for ticker changes, dual listings or overlapping identities. |
| forecasts | Original target, source, record reference, positive revision, publication, first receipt and values. Exclude post-close additions from the frozen document. A null values object is an explicit withdrawal. |

Each target declares issuer, real fiscal end, quarterly period, GAAP or
adjusted basis, USD currency, original share basis and the fixed scale
`cents_per_share_and_sales_millions`. The importer cannot infer comparability
across different adjusted definitions or detect splits by itself. Reject
affected records upstream. Do not round a source to force it into this schema.
Every visible target must match its frozen definition. Same-revision conflicts
and withdrawals remain distinct. Conflicting or missing forecasts still occupy
their original slots.

### Observations

- `actuals` contains one issuer release per observed target, with reference,
  publication, local receipt and both measures. The release must be strictly
  after the freeze and before local midnight. Receipt must be at or before
  09:39 ET the next session for eligibility. Supply the original result,
  never a later restatement. Duplicate reports require explicit reconciliation.
- `quotes` contains full bid/ask snapshots of each stock and a shared SPY tape.
  Each row identifies issuer, source, event time, receipt and integer cents.
  Only the two specified minutes are accepted. A null side withdraws the price.
  A quote must have arrived within its minute, be at most 2,000 ms old and have
  positive unlocked, uncrossed prices. Stock and SPY side timestamps must match
  exactly. This conservative rule can leave substantial gaps. Do not use midpoint,
  daily closes or interpolated values to fill them. Size and partial fills are
  outside this pilot.

### Reading the result

An incomplete packet or a cohort with no priced difference produces no
headline comparison. The nested accounting still shows the hypothetical cash
and missing-mark treatment. The observation hash records the submitted tape.
It cannot detect a provider outage or prove that the tape was complete.
Review completeness and archived references independently before any use.

For each stock and window, `quote_timing` counts distinct source times that
arrived inside the minute, exact overlaps with SPY and late snapshots. The
smallest observed gap is null if either side has no timely timestamps. A
one-millisecond gap is enough to prevent an exact match. Even a zero gap
does not establish a usable quote if the price was stale, crossed or already
superseded. Check this distribution before scaling a study. Do not round
timestamps to manufacture matches.

The panel weights every frozen slot equally. It drops one entire issuer and
one entire ISO entry week at a time, recomputing the denominator. The output
counts sign changes and cases left with zero priced comparisons. A synthetic
test with +400, −100 and −100 bp averages +66.67 bp. Removing the winning issuer
changes that mean to −100 bp. These are sensitivity checks. They do not estimate
a confidence interval or establish a profitable signal.

The regression suite also creates a fictional issuer for every open date in
2024–2026. It checks all 753 session paths, then independently recomputes the
means after dropping each issuer and each entry week. These are calendar and
accounting checks. No actual historical returns enter that test.

## Calendar scope

The local calendar covers US equity release sessions from 2024 through 2026.
It includes the extra closure on January 9, 2025 and exit sessions through
January 11, 2027. It handles short sessions and daylight saving transitions
without installing time-zone packages. It cannot discover new closures,
halts or subsequent calendar changes.

- [NYSE Group 2024–2026 holiday bulletin](https://ir.theice.com/press/news-details/2023/NYSE-Group-Announces-2024-2025-and-2026-Holiday-and-Early-Closings-Calendar/default.aspx)
- [Nasdaq January 9, 2025 closure](https://www.nasdaqtrader.com/TraderNews.aspx?id=ETA2024-87)
- [NYSE hours and holidays](https://www.nyse.com/trade/hours-calendars)
- [Nasdaq US equity holidays](https://www.nasdaq.com/market-activity/stock-market-holiday-schedule)
- [NIST daylight saving dates](https://www.nist.gov/pml/time-and-frequency-division/popular-links/daylight-saving-time-dst)
