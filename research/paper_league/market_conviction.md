# Did a strong price move reveal more about earnings?

## Protocol recorded December 28, 2026 before scoring this signal

Keep the price move even if the market may have anticipated the news.
Test separately whether a larger, steadier move is better aligned with
the **direction of the eventual seasonal EPS surprise**, and whether the
move reverses after the filing. Price action can reflect many other
things, including changes in risk appetite or news at a competing firm.
The signal cannot observe beliefs, estimate analyst consensus or establish
that market participants anticipated any particular EPS number.

### What was observable

Use the 196 reports and dates in the [anticipation study](anticipation.md).
The 113 earlier and 83 recent reports are disjoint. Keep all five firms,
the original eight-report EPS baseline and the same 8-K timing rule.
Recompute all stock returns on one archived Yahoo adjusted panel, including
recent observations. Use the SEC archive to verify eligibility and labels.
Hold the following choices fixed before inspecting the groups.

- **Direction and size.** Over the 21 sessions through the final close
  strictly before the earnings-related 8-K acceptance date in New York,
  subtract the mean simple return of the four other stocks from the
  issuer's simple return. Keep the sign. Divide the absolute gap by the
  sample standard deviation of 126 daily stock-minus-peer returns times
  the square root of 21. The last of those 126 daily returns ends where
  the 21-session lead window starts. This scale assumes square-root time
  aggregation for comparison. A size of one is neither a probability nor
  a claim about the distribution.
- **Persistence.** Count how many of the 21 individual daily gaps have the
  sign of the complete move. A flat day does not agree. Mark the move
  **strong** at one or more typical moves and at least 12 agreeing days.
  Keep all other usable moves as the comparison. No threshold search.
  Stop on missing prices, a flat aggregate move, absent history or zero
  historical volatility. Never reassign these cases to the comparison.
- **Outcomes.** Score an EPS hit when the direction agrees with the sign
  of the reported seasonal GAAP surprise. For reversal, multiply the
  subsequent stock return minus the mean peer return by the opposite
  of the prior direction. Use adjusted opens from the open after one
  complete session following the 10-Q filing to the open 21 sessions
  later. Positive values indicate reversal, including when EPS aligned.
  A negative value indicates continuation. These are gross percentage
  points without a portfolio, fees or simulated execution.

### Does a conviction label improve a probability forecast?

The primary comparison is the out-of-sample Brier score of two models
predicting an EPS hit. For both models, estimate the probability as
(prior hits + 1) / (prior reports + 2), equivalent to one prior hit and
one prior miss. The baseline uses prior reports with the same direction.
The second model additionally requires the same strong or other label.
A new cell therefore starts at 50%. The label itself has no probability
interpretation. For each report score the squared difference between
its probability and the hit indicator. Average the paired baseline
minus expanded scores, so a positive reduction favors the expanded model.

Wait for at least eight eligible earlier reporting quarters. All issuers
in one reporting quarter share a training cutoff. Require that the last
10-Q in each training quarter predates the forecast quarter end and all
its pre-8-K cutoffs. Include only the original eligible roster as training
examples. Retain the earlier training history when scoring recent events.
There is no within-quarter updating. The secondary comparisons are the
strong-minus-other EPS hit-rate difference and mean reversal difference.

Weight reports equally. Show earlier, recent and pooled summaries. Use
5,000 circular moving-block resamples of two adjacent reporting quarters
(seed 20261228), keeping all firms together and forecast paths fixed.
Suppress ranges when either group spans fewer than five quarters or
fewer than 95% of resamples can produce a contrast. For the paired Brier
reduction require five scored quarters. The pooled sample uses the same
observations as its periods. Comparisons reuse historically selected
companies, events and current-vintage prices. A reported 8-K acceptance
can follow the first public announcement and the unique-candidate rule
is confirmed retrospectively. These are research diagnostics only.

## Reproduce

Supply the original private daily mapping of tickers to ISO dates and
adjusted open and close pairs, the public anticipation JSON and a new
output path. The code also reads the [archived filing pairs](interaction_eps.md).

    python -B -m research.paper_league.market_conviction IX_LONG ANTICIPATION_JSON OUTPUT
    python -B -m unittest research.paper_league.test_market_conviction

## What the comparison showed

The protocol above had SHA-256
`3a7e5d79f11896d1f25fef4a10cebf3682173f8cc9114adb614aa8b9703aaf40`
before calculating these contrasts. The two eras and the pooled sample
use the same Yahoo source. The recent sample therefore need not match
IEX event counts for reversals, even though the 83 filing dates match.

| Sample | Strong EPS hits | Other EPS hits | Strong mean reversal | Other mean reversal | Strong minus other, 95% range |
| --- | ---: | ---: | ---: | ---: | ---: |
| Earlier | 20/32 | 45/81 | −0.60 | −0.75 | +0.15 [−1.67, +2.17] |
| Recent | 8/23 | 32/60 | +0.49 | +3.56 | −3.07 [−6.42, −0.52] |
| Combined | 28/55 | 77/141 | −0.15 | +1.08 | −1.23 [−3.16, +0.32] |

The last three columns show gross percentage points over 21 sessions.
Recent reversals appeared stronger among moves that missed one or both
thresholds. A follow-up check dropping one reporting quarter at a time
kept the recent difference between −3.49 and −1.58 points. The earlier
range across those omissions was −0.54 to +0.59. This pattern changed
across eras and is exploratory. The recent strong moves covered only
13 reporting quarters. Even their apparent shortfall in EPS agreement
was uncertain at −18.55 points [−37.75, +1.19].

The first eight quarters accounted for 31 training reports. Over the
remaining 165 forecasts in 36 quarters, direction alone scored 0.2561
and splitting by conviction scored 0.2570. A constant 50% forecast scores
0.2500. Lower is better. The paired reduction from the added label was
−0.0010 [−0.0075, +0.0056]. These results provide little reason to
interpret a strong move as a more reliable predictor of earnings.

## Unpaired snapshot

The archive ends on December 24, 2026. Apply the same price-only calculation
through that close as an illustration, with no upcoming filing assumed,
no outcome assigned and no adjustment to any strategy. For example, OXY
trailed its peers by 1.96 points and 14 of 21 individual gaps went that
way. The move was only 0.39 times its historical scale of 5.01 points.
No name met both conditions. These five observations enter none of the
196 event rows or the 165 forecasts.
