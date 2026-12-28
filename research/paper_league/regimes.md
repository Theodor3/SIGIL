# Are energy reversals tied to market regimes?

Design set December 28, 2026 before measuring the regime splits.
The prior [reversal study](reversal_replay.md) already exposed the contrast
between the two eras. This is explanatory work on that same history.

## Freeze a common state for each reporting quarter

Use the last close on or before fiscal quarter end, before any of the
eligible earnings-related 8-K dates. All five firms receive the same state.
Use Yahoo adjusted prices throughout, including warmup. Calculate daily
simple returns. The primary split is volatility. Do not tune the thresholds.

| Axis | High state | Why check it |
| --- | --- | --- |
| Volatility | SPY's 21-session sample volatility exceeds its trailing 252-session volatility | A recent increase in risk might favor reversal |
| Oil | USO beats SPY over 63 sessions | Energy leadership might mask stock-specific reactions |
| Market trend | SPY above its 200-close average | Broad strength might favor momentum |
| Correlation | Mean of ten pairwise correlations among five energy stocks over 63 daily returns is at least 0.60 | Strong co-movement may make relative moves short-lived |

These are four independent questions in design. Their observations can be
correlated. None reproduces the live regime detector, which has different
inputs. A snapshot using the last archived close is illustrative only and
never labels earlier events. USO is a futures fund, not spot oil.

## Matched history

Use the 196-report [calendar](anticipation.md) in COP, CVX, OXY, SLB and
XOM. Only Q1–Q3 filings are included. Reverse the stock's prior relative
direction over 21 sessions ending at the last close before its 8-K candidate.
Enter at the open following one complete session after the 10-Q. Score the
21-session open-to-open percentage-point return over the other four stocks,
signed positively for a reversal. Average by reporting quarter first, then
give quarters equal weight. Keep 2012 Q1 through 2020 Q1 (25 waves) separate
from 2020 Q3 through 2026 Q3 (19 waves). These periods are dictated by
coverage in the earlier study, not estimated structural breaks. Recalculate
recent signals and outcomes on IEX with the exact same Yahoo regime labels.

For each axis compute high minus low mean outcome, the range after omitting
one quarter at a time, and the middle 95% of 5,000 two-wave circular block
draws within each era. Withhold intervals and regime mix comparisons when
either side has fewer than five reporting quarters. Rotate whole state labels
within each era and count the fraction of rotations with an absolute gap at
least as large, including the original. This coarse timing check is descriptive.
There is no multiple-testing correction or selection of historical winners.

To measure the contribution of changing composition, reweight both eras
to the pooled frequency of the high state, separately for each axis.
Compare the adjusted recent-minus-earlier difference with the original.
If the difference remains, there was a change within the states. This does
not identify a cause. Also report correlations between each continuous
feature and quarter outcome and results excluding 2020 Q3.

## Economic test

Use the exact five-stock [replay](reversal_replay.md), including the
union of all review dates and 21-session score lifetimes. Compare always
reversing, equal weighting and each gate (only high or only low) with
10 bp and 25 bp on purchases and sales. The comparison with a constant
fraction of the original reversal tilt uses the gate's share of reports
in that era. This is a hindsight control for less active positioning.
It cannot match all realized risk, turnover or exposure. Suppressing
signals means holding the equal-weight basket when none are active,
never selling to cash. No account or forward league changes.

The separate [market conviction test](market_conviction.md) asks whether
a large, persistent move relative to peers gives more reliable information
about the next earnings report. Neither a market state nor a price move is
itself a probability.

## What happened

The primary split went against the initial idea. The average reversal
was weaker when recent volatility exceeded the trailing baseline. The
table gives gross percentage points relative to peers over 21 sessions.
Parentheses count quarters.

| Sample | Elevated | At or below | Difference | 95% block interval |
| --- | ---: | ---: | ---: | ---: |
| Yahoo earlier | −2.84 (6) | +0.03 (19) | −2.87 | −6.81 to −0.29 |
| Yahoo recent | +0.83 (6) | +3.28 (13) | −2.45 | −6.67 to +1.24 |
| IEX recent | +0.90 (6) | +3.28 (13) | −2.38 | −6.62 to +1.36 |

The two recent price sources cover the same events. Excluding 2020 Q3
shrinks the recent Yahoo gap to −1.06 points. Eight of 19 rotations
produced an absolute gap at least as large as the observed recent gap.
The recent sample offers little support for a stable timing rule.

The recent-minus-earlier difference of +3.17 points rose to +3.37
after matching the volatility mix and +3.31 after matching oil leadership.
Neither mix explains the time shift. Trend and correlation lacked the
minimum number of quarters on at least one side.

With $10,000 initially and 10 bp per side, restricting the tilt to lower
volatility ended at $56,951 recently versus $57,394 always reversing.
At 25 bp the ranking switched to $55,449 versus $55,301. In the earlier
sample at 10 bp, the lower-volatility filter finished at $7,496, behind
equal weights at $7,635. These are simulated Yahoo balances. The stocks
were selected with hindsight. The observed change in ranking is too
sensitive to the sample and costs to justify a change to the paper league.

## Reproduce offline

Use the archived December 24 inputs for the original reversal study.
Place `ix-long.json`, `ix-panel.json`, `anticipation.json` and
`energyReplay.json` together in INPUT_DIR. The first two are private
price archives. Use new output paths in an isolated research environment.

```sh
python -B -m research.paper_league.regimes INPUT_DIR regimes.json
python -B -m research.paper_league.market_conviction INPUT_DIR/ix-long.json INPUT_DIR/anticipation.json conviction.json
```

The generated files supply the two charts in Paper League. The
`trail` object indexes the last 126 archived sessions. For each ticker
and date the four values are the signed 21-session gap in points, its
absolute size in typical swings, the count of aligned days and a 0 or 1
strong-move flag. These observations do not add events to the tests.
The market snapshot stays fixed at the final archived close as the user
explores earlier stock moves.
