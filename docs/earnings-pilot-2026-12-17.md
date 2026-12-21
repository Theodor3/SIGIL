# December 17 earnings pilot

**Decision on December 16, 2026 — timing check only.** Neither proposed company
has a qualifying archive packet in this checkout. No feed, scheduled capture,
order or account is connected to this note. The observation times below are
conditional on an actual after-close release.

## What is known before the announcements

All times are New York time. The previews are early public reference points.
They do not establish the final consensus, accounting basis, split treatment,
exact fiscal-end mapping, or first receipt by Sigil.

| Issuer | December 17 company announcement | December 15 preview, 8:15 a.m. |
| --- | --- | --- |
| Nike, fiscal Q2 2027 | [Results expected around 4:15 p.m., call at 5 p.m.](https://investors.nike.com/news-events/press-releases/detail/580/nike-inc-announces-second-quarter-fiscal-2027-earnings-and-conference-call) | [Zacks via Nasdaq](https://www.nasdaq.com/articles/countdown-nike-nke-q2-earnings-wall-street-forecasts-key-metrics) reports $0.36 EPS and $11.11 billion revenue |
| Micron, fiscal Q1 2027 | [Conference call at 4:30 p.m.](https://investors.micron.com/news/press-release/2026/Micron-Technology-to-Report-Fiscal-First-Quarter-Results-on-December-17-2026/default.aspx) The announcement does not give the exact release time. | [Zacks via Nasdaq](https://www.nasdaq.com/articles/unveiling-micron-mu-q1-outlook-wall-street-estimates-key-metrics) reports $38.47 EPS and $62.13 billion revenue |

Neither preview was passed to the simulator. The study needs a separately
preserved, timestamped quarterly estimate for both metrics. Never substitute a
calendar date, an annual estimate, or the date an article was retrieved later.

## Evidence from the preceding reports

| Issuer | Published release | SEC acceptance | Check |
| --- | --- | --- | --- |
| Micron, September 30, 2026 | [4:01 p.m.](https://www.globenewswire.com/news-release/2026/09/30/3372366/14450/en/Micron-Technology-Inc-Reports-Record-Fiscal-Fourth-Quarter-and-Full-Year-2026-Results.html) | [4:02:22 p.m.](https://www.sec.gov/Archives/edgar/data/723125/0000723125-26-000018-index.htm) | The [release exhibit](https://www.sec.gov/Archives/edgar/data/723125/000072312526000018/a2026q4ex991-pressrelease.htm) reports $32.87 GAAP and $33.42 non-GAAP diluted EPS. The $0.55 gap can flip a surprise classification. |
| Nike, October 1, 2026 | [4:15 p.m.](https://www.nasdaq.com/press-release/nike-inc-reports-fiscal-2027-first-quarter-results-2026-10-01) | [4:15:15 p.m.](https://www.sec.gov/Archives/edgar/data/320187/0000320187-26-000184-index.html) | The [exhibit](https://investors.nike.com/sec-filings/all-sec-filings/content/0000320187-26-000184/q1fy27exhibit991er.htm) specifies August 31 as the fiscal end. The announcement date is a different field. |

The public release pages display minutes. SEC acceptance has second-level
precision. Neither proves first local receipt. Do not infer an exact latency by
appending zero seconds to a displayed minute. Both prior reports remain excluded
from any profitability claim.

## What a qualifying capture would need

| When | Required evidence |
| --- | --- |
| Dec 17, 4 p.m. | Prior-close forecast receipt at or before this instant, quarterly EPS and sales units, issuer and period IDs, basis, source and revision. Preserve an independent timestamp for the design before the first release. |
| Dec 17, after close | Actual issuer release time, receipt and comparable figures. A delayed or missing report stays visible. A call time cannot substitute. |
| Dec 18, 9:39 a.m. | Freeze eligibility. Reject results received after this decision. |
| Dec 18, 9:40–9:41 a.m. | First valid synchronized stock and SPY asks. The upper boundary is exclusive. |
| Dec 28, 9:40–9:41 a.m. | Corresponding bids five sessions later. The five sessions are Dec 21, 22, 23, 24 and 28. |

December 24 closes at 1 p.m. and December 25 is closed. See the
[NYSE](https://www.nyse.com/trade/hours-calendars) and
[Nasdaq](https://www.nasdaq.com/market-activity/stock-market-holiday-schedule) calendars.
The planned after-hours observation window on December 17 alone cannot supply either
execution window. The two companies also share one entry week. Even a fully observed
pair would give only one independent week for the deletion check.

## Checkout audit

- `api/data/finnhub.py` retains EPS actual, estimate, surprise and period in the
  earnings history. It lacks the matching revenue vintage and local receipt required here.
- `api/data/fmp.py` requests annual estimates in `fetch_analyst_estimates`.
  These cannot fill the quarterly slots.
- The local research directories did not contain a suitable quote and forecast
  archive. This review did not open operational databases, logs, accounts, or secrets.
- The [offline archive guide](earnings-archive.md) explains the input contract,
  checks and stress cases. Public values above are evidence notes only.

## Source checks before spending money

The cheapest useful next test is one pre-existing, authorized sample covering
one announcement and both quote windows. Check the source fields first. Stop
if the sample cannot establish the historical information set.

| Candidate | What to verify on a sample | Why it matters |
| --- | --- | --- |
| [FMP financial estimates](https://site.financialmodelingprep.com/developer/docs/stable/financial-estimates) | A quarterly EPS and revenue pair for the same fiscal end, with a retrievable revision, accounting basis and evidence of when it was available | The endpoint description alone does not establish the vintages available under this account. No entitlement or paid endpoint was checked. |
| [FactSet historical consensus methodology](https://insight.factset.com/hubfs/Resources%20Section/White%20Papers/ID11996_point_in_time.pdf) | Determine which snapshot was already available at the regular close | The paper describes local-midnight snapshots. A snapshot taken after the release can include information unavailable at the close. |
| [Databento MBP-1 schema](https://databento.com/docs/schemas/mbp-1) | Confirm venue, event and capture times, price units and whether the stock and SPY carry a common clock | The documented receive timestamp belongs to the capture server. It cannot be relabeled as Sigil's receipt. Preserve nanoseconds upstream. The current millisecond importer rejects extra precision. |

If only provider capture times exist, specify a separate experiment using that
clock and a prespecified latency model. Keep the local-receipt protocol intact.
First measure missing and asynchronous books. Do not use later returns to pick
a synchronization tolerance, provider or reporting basis.
