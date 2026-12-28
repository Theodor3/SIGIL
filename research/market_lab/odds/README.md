# Kalshi and the Federal Reserve

Research design recorded December 28, 2026, while collecting the archive.
We inspected example candles and settlement rules for feasibility before scoring.
This is an exploratory historical study. We already know the Fed outcomes.

## Design

Do Kalshi quotes 24 hours before a Fed decision predict rate thresholds
better than carrying forward the prior target? How do those same contracts
compare seven days before the decision? Evaluate every 2022–25 Fed meeting
from the archive used by Sigil's [Fed replay](../../overnight/fed/README.md).
The initial upper bound, [0.25%](https://www.federalreserve.gov/newsevents/pressreleases/monetary20211215a.htm),
was known in December 2021. Take the upper bound from each preceding
meeting after that. Use only contracts asking whether the new upper bound
will strictly exceed the old one plus −75, −50, −25, 0, +25 or +50 basis points.
Check market, contract, closing date, exact threshold, official Fed outcome and
published settlement. Exclude ambiguous wording that omits the upper bound.
Retain all misses and all holds in the coverage count.

Use closed one-hour bars from the [Kalshi archive](https://docs.kalshi.com/api-reference/historical/get-historical-market-candlesticks).
Take the last bar ending at or before each cutoff, no more than six hours old.
Never search backwards past a more recent one-sided quote. Require a positive
yes bid, a larger ask below one and a contract open for the forecast.
The midpoint is a proxy for belief. A candle end time cannot establish
the precise age or size of each quote. Check narrower spreads of at most
five cents separately. No simulated executions.

Score squared error against the binary resolution. Lower is better. First
average across thresholds in a meeting, then equally across meetings.
Overlapping strikes do not count as independent meetings. Compare with the
deterministic unchanged-rate forecast, a 50% forecast and a smoothed rate
of historical exceedances at the same offset, using only earlier Fed decisions
and one pseudo-observation for each outcome. The 7-day versus 24-hour
comparison requires identical contracts at both times. Do not assume an
unquoted tail is impossible. Changes in the set of quoted strikes can affect
performance. There is no claim of profitability or representative coverage.

## Observations

| Pre-decision sample | Meetings | Thresholds | Kalshi Brier | Prior decisions | Always hold |
| --- | ---: | ---: | ---: | ---: | ---: |
| Seven days | 23 | 37 | 0.046279 | 0.287833 | 0.373188 |
| One day | 20 | 25 | 0.008425 | 0.367244 | 0.441667 |

The 50% reference always costs 0.25. All scored spreads met the five-cent
limit, so narrowing the maximum spread to five cents had no effect. At one
day, 25 of 25 leaned the right way, covering just 25 of 192 possible slots.
Of the remainder 19 were unlisted, 13 omitted an explicit upper-bound rule,
78 lacked a recent bar and 57 lacked a two-sided quote. At one week, 35
of 37 leaned the right way. All 25 one-day contracts also had week-ahead
observations. Their seven-day score was 0.076287. For these same contracts
the day-ahead score improved at 18 meetings and tied at two.

**Sensitivity after seeing scores.** Two meetings account for 87.6% of
that gain. In June 2022 the probability of finishing above 1.50% moved
from the bottom decile into the 80–90% band. The published upper rate was
1.75%. In September 2024 the probability of finishing above 5% moved from
the top decile to the 40–50% band, with a 5% outcome. Excluding both dates
reduces the average Brier gain to 0.00934. A threshold can be easy to
predict even when the size or timing of the move remains uncertain.

## Robustness checks after observing the scores

Each observation is the meeting average of matched seven-day squared errors
minus matched 24-hour errors. Positive gains favor the later forecast.
Midpoints, bids and asks use the same side at both cutoffs. The endpoint
range chooses the least and most favorable price inside each quoted spread
for each known resolution and horizon separately. It quantifies sensitivity
to the spread. The endpoints can depend on hindsight and cannot represent
executions.

| Matched sample | Meetings | Thresholds | Midpoint gain | Bid gain | Ask gain | Endpoint range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 20 | 25 | 0.067862 | 0.067715 | 0.067976 | 0.065175 to 0.070516 |
| Omit June 2022 and September 2024 | 18 | 22 | 0.009343 | 0.009175 | 0.009545 | 0.007933 to 0.010787 |

As a descriptive reference, independently swap the two forecast clocks
within entire meetings, keeping all paired thresholds together. Count all
sign assignments with an absolute mean midpoint gain at least as large as
observed. Two ties in each sample cancel from both counts. The counts are
2 of 262,144 assignments for the full sample and 2 of 65,536 after dropping
the two dates. We include equality within numerical tolerance. The second
calculation holds those exclusions fixed. It does not adjust for having
chosen them after looking at the gains. Valid inference would need independent
signs and exchangeability under the null. The horizons have different
information, meetings can share policy shocks and coverage is selective.
Do not interpret these counts as proof of out-of-sample performance.

At a fixed meeting and cutoff, the midpoint should weakly decrease as the
threshold rises. All available threshold pairs passed this check, 18 pairs
at seven days and six at 24 hours. Their bar times may differ. This check
cannot establish simultaneous tradability or identify missing prices.

## Reproduction

Use Node 22 or later from the project root. Only the collector makes
public requests. The December 28, 2026 listing had 424 settled contracts
before matching the historical study. Older meetings use FED identifiers
under the KXFED series. The collector stops if pagination is needed.
Keep all raw payloads, receipts and individual quotes outside Git.
Set `SIGIL_ODDS_ARCHIVE` to the private archive directory to include
the offline byte-for-byte rebuild in the test command.

```sh
node research/market_lab/odds/archive.mjs PRIVATE_ARCHIVE_DIRECTORY
node research/market_lab/odds/build.mjs PRIVATE_ARCHIVE_DIRECTORY NEW_OUTPUT.json PRIVATE_DIR/signals.json
node --test research/market_lab/odds/score.test.mjs
```

The optional final path creates the [paper review](../books/README.md)
input outside Git. At the 24-hour cutoff, the chance of a hike uses the
threshold above the previous upper rate. On the historical 25 bp grid,
the chance of a cut is one minus the probability of exceeding the previous
upper rate less 25 bp. For example, at a prior 5.50%, a cut to 5.25% or
lower corresponds to No on the strictly-above-5.25% contract. A missing
direction stays null and an inconsistent pair totaling over one is discarded.
Only 15 of the 32 meetings had any direction available, one had both. These
forecasts are descriptive context, separate from the paper portfolio inputs.

Use a new directory or resume a partially collected private archive.
The receipt includes the request URL and SHA-256 of every payload.
A resumed file uses its saved modification time and has no HTTP date.
The builder checks those hashes offline. The deployed summary in
`web/src/components/Markets/odds.json` contains derived probability
bands, timing, coverage, identifiers and aggregate scores. Scores use
unrounded midpoints. The bands are ten percentage points wide and
include the lower endpoint. Historical rules with repeated
words such as “greater than than” are checked against the same strict
threshold, meeting, settlement and Fed outcome requirements.
