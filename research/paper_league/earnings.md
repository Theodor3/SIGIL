# Earnings surprise after the quarterly filing

**Frozen hypothesis, December 28, 2026.** Companies whose quarterly diluted EPS
beat their own seasonal pattern may outperform the same 36 stocks at equal
weights. This experiment tests drift after public filings. It does not estimate
Wall Street consensus, forecast announcement-day returns or infer when a
newswire first distributed the release.

## What the model knows

For each company, take the first 10-Q for that quarter in the SEC extract.
Read the current and year-earlier GAAP diluted EPS from **the same accession**.
This keeps split-adjusted comparative figures on the same reporting basis.
A comparative figure can itself include a restatement. It is used only as it
appears in that report, never to rewrite an earlier observation. No 10-Q/A,
annual report or reconstructed fourth quarter enters. Quarterly durations must
be 82–100 days, within seven days of each other, and end 357–373 days apart.
The current quarter must end 1–90 calendar days before filing.

Let `r = (current − prior) / (|current| + |prior|)`. Two zeros give no signal.
The ratio is bounded even when earnings change sign, and loses information
about the size of a swing across zero. Round each ratio to eight decimals.
Estimate normal seasonal change from the median of the preceding eight
eligible reports by this issuer. Estimate its variability from 1.4826 times
their median absolute deviation with a 0.10 floor. Divide the departure from
normal by twice that scale and clip to ±1. A loss shrinking from $0.60 to
$0.40 gives +0.20 before comparison with history. The floor and clipping are
design choices. These scores are neither probabilities nor conventional
standardized unexpected earnings.

Wait for the first complete market close **strictly after** the SEC filing
date. The common five-session schedule can act on a later opening mark only.
The score falls linearly from full strength at that first eligible close to
zero 63 sessions later. The next qualifying report replaces it. Missing or
expired observations get a raw zero before the basket is centered. Decisions
use the 127 trading dates supplied by the shared engine. The model never reads
the price array. See [the test plan](directional.md) for costs and controls.

## Coverage and gaps

The pinned export contains 840 quarter pairs starting in 2019, 24 per covered
issuer. Eight reports per issuer establish the initial baseline, leaving 560
scorable reports from July 28, 2021 through December 16, 2026. Of these, 386
were filed within the 901-session comparison. Counts refer to reports, not
independent bets. Visa lacked a consolidated diluted EPS tag, so it has no
earnings score. ExxonMobil's [successor filing](https://www.sec.gov/Archives/edgar/data/2115436/000119312526292672/d159056ds8pos.htm)
documents the one-for-one July 1, 2026 exchange. Use CIK 34088 before that
date and 2115436 from then on. Map by CIK and accession, not by issuer display
label. The [October Bank of America filing](https://www.sec.gov/Archives/edgar/data/70858/000007085826000548/0000070858-26-000548-index.htm)
illustrates why. The concept feed labels that CIK with a related entity.

At the December 24 close, 32 companies had eligible observations, 18 positive
and 14 negative. Oracle's [December 15 filing](https://www.sec.gov/Archives/edgar/data/1341439/000119312526497485/0001193125-26-497485-index.htm)
reported $1.58 versus $2.10 a year before. Its seasonal ratio of −0.1413
trailed a median near +0.1073. The clipped −1 became −0.9048 after six decay
steps. This is a relative sizing input. Unusual prior-year items can dominate
the result. Corporate actions, special items and calendar shifts remain risks.

SEC files were retrieved on December 28 with a filing cutoff of December 24.
They reconstruct reported filing dates from a later snapshot, with no
historical receipt timestamps or guarantee the API was complete each day.
No January filings enter the locked test. Existing observations age until
expiry. An updated source needs a new edition, including prospective capture
of first availability before any rolling trading experiment.

## Where the historical gain came from

These are **exploratory checks after the model was frozen and scored**. Over
180 five-session intervals the earnings portfolio beat the equal-weight
control by an average 0.8102 basis points gross and 0.6640 after simulated
costs. It won 88 intervals. The block-resampled 95% range for the net mean,
−0.63 to +2.01 basis points, includes zero.

For each interval, let `s` be the raw score for one stock, `r` its next
five-session opening return as a decimal, and `m` the mean return across
the same 36 stocks. Use zero for absent scores. The contribution of that
stock's **signal** in basis points is
`10,000 × s × (r − m) / 72`. Summing over stocks gives the exact gross
excess because centering the scores is equivalent to subtracting the
mean stock return. The dashboard's security contributions instead multiply
centered weights by each stock's own return. Their totals agree. Individual
values can differ. Neither allocation splits up portfolio trading costs.

| Source of quarterly signals | Mean gross contribution per interval, bp |
| --- | ---: |
| Energy | +0.6614 |
| Health care | +0.2670 |
| Technology | +0.2379 |
| Consumer | −0.0345 |
| Financials | −0.0650 |
| Industrials | −0.2567 |

Energy accounted for 82% of the gross advantage. In a **separate** split
by sign, negative signals contributed +0.6355 bp and positive ones +0.1747.
Do not add the two breakdowns. By age from the first eligible close,
sessions 0–4 contributed +0.1240 bp, 5–20 contributed +0.4599, 21–41
contributed +0.1776 and 42–62 contributed +0.0487. These totals depend
on how often a score is present, its size and decay. They do not establish
an optimal holding period.

For a concentration check, set only the raw earnings scores of COP, CVX,
OXY, SLB and XOM to zero before centering at every decision. Keep all
36 stocks, the original dates and 10 bp costs. Full-period net return fell
from +109.35% to +106.98%, only 0.03 percentage points above the +106.95%
control. Repeating this separately for every other sector left a gap of
+1.59 to +3.46 points. This sensitivity argues against treating the result
as a general earnings edge. It cannot establish what caused the energy
returns. No deletion is part of the locked competition.

## Reproduction

1. Read the [SEC API guide](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
   and observe SEC fair access rules. Save the CompanyConcept response for
   each CIK in `earnings_build.CIKS` as `<symbol>.json` in a private source
   directory. The endpoint is
   `https://data.sec.gov/api/xbrl/companyconcept/CIK##########/us-gaap/EarningsPerShareDiluted.json`
   with a ten-digit CIK. For Visa, save the missing-tag evidence from
   `https://data.sec.gov/api/xbrl/companyfacts/CIK0001403161.json` as
   `V-facts.json`. Retain original bytes to check source hashes. Current
   downloads may differ from the historical responses.
2. Run `python -B -m research.paper_league.earnings_build INPUT_DIRECTORY 2026-12-24 NEW_FILE.json`
   from the project root. The builder uses local files only and refuses to
   overwrite. Each exported row records filing date, quarter end, accession
   and ratio. No personal information or raw EPS feed is required at runtime.
3. Run `python -B -m unittest research.paper_league.test_earnings`. The tests
   pin the archive, dates, null cases, amended reports, loss signs, split
   invariance, decay, source coverage and score timing. Changing the snapshot
   must trigger a review.

[Jegadeesh and Livnat](https://doi.org/10.1016/j.jacceco.2005.10.003) discuss
seasonal earnings surprises and drift. The bounded, median-centered rule
above is a separate experimental specification.
