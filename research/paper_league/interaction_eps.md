# Does an energy earnings surprise last another quarter?

**December 28, 2026 · exploratory · paper research only**

Of 150 consecutive quarter pairs, 116 (77.3%) kept the same surprise sign.
Oil strength relative to the market added little information across the
whole sample. The more dramatic pattern since 2021 did not hold earlier.
This outcome measures the next **earnings surprise**, a different question
from whether the **share price** continued moving in that direction.

## What persisted

The event is a company's first quarterly 10-Q. Using [the existing earnings
rule](earnings.md), compare diluted GAAP EPS with the same quarter a year
earlier in the same report. Compare the resulting bounded ratio with the
issuer's eight previous ratios, with robust scaling. A positive surprise
means the seasonal change exceeded the prior median. There is no analyst
consensus input. Even a year-over-year decline can be a positive surprise
if earlier declines were steeper.

For each initial surprise, compare its sign with the surprise computed
afresh at the next 10-Q. Use only Q1 to Q2 and Q2 to Q3 in the same calendar
year. The next score can only be an outcome once its own report is available.
Q3 to Q1 would skip a quarter and is excluded. The archive has no fourth
quarters reconstructed from annual data. Exact zeros count separately and
did not occur. Recent Q3 2026 scores therefore have no next-quarter label.

| Initial surprise | Same sign next quarter | Reversal | Persistence |
|---|---:|---:|---:|
| Positive | 43 | 12 | 78.2% |
| Negative | 73 | 22 | 76.8% |
| All | 116 | 34 | 77.3% |

## Does the oil signal distinguish them?

Compare the total percentage changes in USO and SPY over 21 trading sessions.
Use adjusted closes ending strictly before the 10-Q filing day. Call it
aligned if the surprise and USO minus SPY have the same sign, opposed if
opposite. USO is a [crude oil futures fund](https://www.uscfinvestments.com/uso).
Its returns can differ from spot prices, individual realized selling prices
and company-specific hedges. The test cannot identify an oil supply shock or
prove that oil prices caused an earnings change.

| Initial quarter dates | Aligned, persistent / total | Opposed, persistent / total | Difference |
|---|---:|---:|---:|
| 2012–2020 · adjusted Yahoo | 41 / 54 (75.9%) | 30 / 36 (83.3%) | −7.4 pp |
| 2021–2026 · adjusted Yahoo | 27 / 33 (81.8%) | 18 / 27 (66.7%) | +15.2 pp |
| 2012–2026 · adjusted Yahoo | 68 / 87 (78.2%) | 48 / 63 (76.2%) | +2.0 pp |
| 2021–2026 · adjusted IEX | 27 / 33 (81.8%) | 18 / 27 (66.7%) | +15.2 pp |

IEX and Yahoo cover the same events where they overlap. Agreement checks
the price source and adds no independent quarters. Only **30 distinct
starting quarters** contribute across all five companies, and only 12
contribute to the recent comparison. Resampling entire calendar years
10,000 times with replacement preserves same-year dependence across firms
and overlapping reports. The central 95% of full-history differences
runs from −14.60 to +18.04 percentage points. With 15 years, common
commodity exposure and repeated use of earlier EPS values, the apparent
gap is too uncertain to establish a reliable advantage.

| Issuer | Aligned, persistent / total | Opposed, persistent / total | Total reversals |
|---|---:|---:|---:|
| COP | 16 / 20 | 9 / 10 | 5 |
| CVX | 14 / 17 | 10 / 13 | 6 |
| OXY | 12 / 19 | 7 / 11 | 11 |
| SLB | 12 / 14 | 12 / 16 | 6 |
| XOM | 14 / 17 | 10 / 13 | 6 |

OXY reversed most frequently regardless of oil alignment. Sign differences
are small even within the aligned group. Across all five companies,
positive surprises persisted 24/29 aligned versus 19/26 opposed. Negative
surprises persisted 44/58 aligned versus 29/37 opposed. These are
descriptive subgroups selected after reviewing historical performance.
Costs apply to the separate portfolio experiment. No trade or return
assumption enters the sign tables.

## Timing caveat and check

The [SEC submissions and CompanyConcept APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
supply distinct acceptance timestamps and official filing dates. For 47
of 266 10-Qs, EDGAR acceptance was at or after 4 p.m. New York time, including
six whose official filing date came later. Daily decisions exclude the
filing day entirely. An 8-K, press release or investor call can distribute
results before the 10-Q. There is no claim of a pre-announcement signal.

For each quarter, count the issuer's earlier [Form 8-K Item 2.02](https://www.sec.gov/files/form8-k.pdf)
filings after period end through the 10-Q filing date, with acceptance
strictly before 10-Q acceptance. Of 266 filings, 231 had exactly one
candidate, accepted a median 5.20 calendar days earlier. The remaining 35
had two, and neither was chosen. A single candidate can itself contain a
preview. These timestamps do not identify the exact announcement or when
a user first received the news.

As a timing check, restrict to the 135 transitions with exactly one such
candidate and end the oil window before that candidate's New York
acceptance day. Persistence was 63/79 aligned versus 44/56 opposed, a
+1.18 point difference. On those same 135 transitions using the original
10-Q boundary, persistence was 64/80 versus 43/55. The candidate timing
check is diagnostic and never supplies a trading input.

## Provenance and checks

The [extended archive](../../api/interaction_eps.json) contains 266
same-accession comparisons for Q2 2009 through Q3 2026, plus Q1 2009 for
Chevron within that total. All issuers are fully warmed by Q1 2012.
Every overlapping comparison since 2019 and every computable overlapping
eight-report score matches the existing paper archive. The issuer key for
ExxonMobil changes from CIK 34088 to 2115436 on July 1, 2026. Each quarter
appears exactly once. This is a reconstructed historical vintage, so it
cannot prove XBRL availability at an exact earlier instant.

Two source exceptions require checking the original document.

- For [COP Q2 2018](https://www.sec.gov/Archives/edgar/data/1163165/000119312518232659/d586006d10q.htm),
  CompanyConcept associates the current diluted EPS tag with a later
  amendment labeled as a 10-Q. The original July 31 statement directly
  reports $1.39 and −$2.78 for the three-month comparisons. The builder
  uses those original figures and excludes the amended accession.
- For [XOM Q3 2012](https://www.sec.gov/Archives/edgar/data/34088/000003408812000050/xom10q3q12.htm),
  the submissions report date equals November 6, the filing date.
  The cover and quarterly EPS facts identify September 30 as period end.
  The verified end is used only for this accession.

Rows store filing date, period end, accession and ratio. The timing map
uses 10-Q accession keys and stores UTC acceptance, earlier 8-K candidate
count, sole candidate accession and UTC acceptance. The last two fields
are null for multiple candidates. Each source's byte hash is recorded.

## Reproduction

Use local SEC CompanyConcept files as described in [earnings.md](earnings.md),
including XOM-PREV. In a separate input folder keep SEC submissions using
their CIK filenames and any older history files covering April 2009 onward.
The price input maps each ticker to ISO session dates and positive adjusted
[open, close] pairs. Supply the same complete calendar for USO and SPY.
[Hurricane Sandy](https://www.sec.gov/files/rules/sro/nysearca/2013/34-70097.pdf)
accounts for the gap between October 26 and October 31, 2012. The archived
Yahoo panel runs January 4, 2010 through December 24, 2026 and the IEX panel
runs July 27, 2020 through December 24, 2026. Use a fresh output path per run.

```sh
python -B -m research.paper_league.interaction_eps_build CONCEPTS SUBMISSIONS OUTPUT --bars PANEL
python -B -m unittest research.paper_league.test_interaction_eps
```

The builder never requests network access. The diagnostic counts return
persistence, reversal and neutral totals in that order. The panel SHA-256
values were `66633f4ac399febb16327d4421cf22b8c604e15484a197b6359ebe4177565227`
for Yahoo and `e5c09334e4cf48ac1c418c6e45a9796794a20902427b1009f417318c58081d00`
for IEX.
