# Do commodity moves distinguish earnings drift from reversal?

## Design fixed before event returns were measured on December 28, 2026

The hypothesis is that seasonal earnings surprises aligned with an earlier oil
move have stronger subsequent stock-price continuation than opposed surprises.
No sign or holding-period threshold is selected from the results. This diagnostic
does not change the trading rule or make forecasts about actual broker fills.

- Cover COP, CVX, OXY, SLB and XOM using same-filing quarterly EPS comparisons.
  Measure the surprise with the existing robust estimator and the eight previous
  eligible reports for that issuer. Omit zero scores. A positive score means
  growth exceeded its own seasonal benchmark. No consensus estimates enter.
- Compare the sign with the **21-session USO return minus SPY return**, measured
  close to close through the last trading close strictly before the 10-Q filing
  date. Exclude exact ties. USO is an oil futures fund. Equity-market changes,
  futures roll and prior public earnings news can affect this proxy.
- Wait for the first complete trading session strictly after the 10-Q filing
  date, then enter at the following open. A filing can trail an announcement.
  Results measure post-filing drift and cannot identify an announcement surprise.
- Primary outcome is signed excess return over **21 trading sessions**. Also
  inspect 5 and 63 sessions with no horizon selection. Use adjusted opens and
  compare the stock with SPY, then with a basket equally allocated to the four
  other names at entry. Multiply the gap in percentage points by the sign of
  the surprise. A positive result means continuation, a negative result means
  reversal, zero means a tie. These gross contrasts include no transaction
  charges and are not long-short trading returns.
- Require both opens at each horizon. Report right-censored events and dates
  that overlap another qualifying event in the same stock. No missing data
  imputation. A long window can include another report or other major news.
- Report aligned minus opposed mean outcomes overall, split by surprise sign,
  and against the energy peers. Hold every event at equal weight. Report the
  middle 95% of 5,000 circular moving-block samples of two adjacent reporting
  waves, resampled across all names together. Each wave groups companies by
  fiscal quarter end. Require at least five waves per group to report a range.
  The paired resampling preserves common shocks within waves and some serial
  dependence. Estimates remain exploratory and receive no multiplicity adjustment.
- Examine stability by excluding each issuer in turn, excluding the most
  extreme absolute outcome and comparing entries before and from May 19, 2023.
  Exclude earlier entries whose exit crosses the split from that earlier
  estimate. All data are historical. The later period already informed other
  research. This is a check on stability and cannot be called untouched.
- Compare against a stale oil direction from the preceding non-overlapping
  21 sessions and a within-wave alignment test using only reporting waves with
  both groups. Both use the same subsequent outcomes as the main diagnostic.
  Neither exercise tunes the specification.

## What held up

In 95 IEX events across only 19 reporting waves, 40 of 55 aligned surprises
continued over 21 sessions. Opposed surprises split exactly 20 to 20.
The apparent 23-point difference in hit rates concealed wide variation in
outcomes. The aligned group's mean signed SPY gap exceeded the opposed
group's by 1.23 percentage points. The paired block range ran from −6.05
to +7.18 points. Replacing SPY with four energy peers switched that
difference to −1.00 point. There is no dependable sign here for choosing
an individual energy stock.

The first panel contains 1,613 adjusted daily IEX sessions from July 27,
2020 through December 24, 2026. Of 266 original EPS pairs, 166 were outside
its dates and five lacked the full pre-filing window. First and last entries
were October 23, 2020 and November 11, 2026.

| Sessions | Aligned continued | Opposed continued | Aligned mean | Opposed mean | Difference, 95% block range | Difference vs peers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 37/55 | 21/40 | +0.71 | −0.04 | +0.76 [−1.46, +2.96] | +0.07 |
| 21 | 40/55 | 20/40 | +1.92 | +0.68 | +1.23 [−6.05, +7.18] | −1.00 |
| 63 | 32/50 | 28/40 | +0.46 | +9.51 | −9.04 [−23.71, +5.35] | +1.24 |

All means and differences are signed gross percentage points, evenly weighted
across eligible events. At 63 sessions, five recent events lacked an exit
and 20 completed windows overlapped a later completed one in the same name.
No such issues arose at 5 or 21 sessions.

### Which direction persisted?

| Surprise at the filing | Oil relative to SPY | Continued at 21 | Reversed at 21 | Mean signed gap | Median |
| --- | --- | ---: | ---: | ---: | ---: |
| Positive | Up | 13 | 6 | +3.65 | +4.67 |
| Positive | Down | 10 | 12 | +2.68 | −0.56 |
| Negative | Down | 27 | 9 | +1.01 | +4.91 |
| Negative | Up | 10 | 8 | −1.75 | +0.44 |

The last two columns can disagree because extreme moves matter. Negative
surprises with oil down most often continued relative to SPY, but the
average signed outcome versus peers was −0.32 point. In a follow-up check,
33 of the 37 aligned surprises that continued through five sessions retained
that sign at 21 sessions. For opposed surprises, 17 of 21 did. These compare
cumulative returns from the same opening mark. They cannot establish a
profitable continuation trade after day five.

The primary difference was −7.92 points in 35 early events and +6.22 in 55
later ones. Five straddled May 19, 2023. Among the 14 waves containing both
groups, the equal-wave contrast averaged −1.29 points. Dropping COP alone
flipped the headline result to −0.49. Dropping the largest absolute outcome
gave +2.48. The stale 21-session oil comparison yielded −7.34. These are
instability checks. No cutoff has been changed in response.

## Earlier sample and price source

The separate Yahoo archive of adjusted daily opens and closes covers 4,271
sessions between January 4, 2010 and December 24, 2026. The exceptional
October 2012 calendar gap reflects [Hurricane Sandy exchange closures](https://www.sec.gov/files/rules/sro/nysearca/2013/34-70097.pdf#page=6).
The eight-report warmup delays the first usable entry until November 7, 2011.
The full panel includes the recent years. Only windows that **exited before
July 27, 2020** supply non-overlapping older evidence.

| Sample | 21-session reports | Waves | Aligned continued | Opposed continued | Difference, 95% block range | Difference vs peers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Earlier Yahoo | 126 | 26 | 38/72 | 25/54 | +0.38 [−3.04, +3.31] | −0.29 |
| Full Yahoo | 226 | 46 | 82/131 | 44/95 | +1.19 [−2.11, +4.06] | −0.37 |

In the earlier window, even aligned events averaged −0.14 point against
SPY. The five-session and 63-session differences were +0.76 and +0.82
points. Both ranges included zero. Full-history sign retention from five
to 21 sessions was nearly identical across groups, 63/88 versus 34/48.

## Earlier public-news cutoff

This additional timing sensitivity was requested **after** the initial
results. It keeps the same earnings score, trade date and return window.
Use exactly one earlier [Item 2.02 candidate](interaction_eps.md) between
period end and the 10-Q acceptance. End the oil window at the last close
strictly before that 8-K's New York acceptance date. Compare only those same
reports under both cutoffs. An 8-K candidate cannot prove when investors
first learned a particular number.

| 21-session comparison | Matched reports | Oil label changed | 10-Q cutoff gap | 8-K cutoff gap, 95% range |
| --- | ---: | ---: | ---: | ---: |
| IEX, earlier calendar day | 58 | 11 | +1.03 | −3.11 [−11.38, +4.13] |
| IEX, including same-day | 83 | 11 | +0.39 | −2.55 [−11.98, +5.31] |
| Full Yahoo, earlier calendar day | 163 | 30 | +0.52 | −1.13 [−4.44, +1.86] |
| Full Yahoo, including same-day | 201 | 30 | +1.00 | −0.38 [−4.14, +2.93] |

In the strict IEX subset, 25 same-day candidates and 12 reports without a
unique match were excluded. Using the earlier cutoff, 18/30 aligned and
19/28 opposed events continued. For COP on November 3, 2020 the earlier
October 29 cutoff changed oil's relative move from +0.60 to −3.18 points.
The negative earnings surprise then counted as aligned. COP outperformed
SPY by 38.73 points over 21 sessions, so this one event substantially
reduced the aligned group's signed average.

A rule that keeps aligned earnings signs and reverses every opposed sign
has exactly the oil direction whenever both signs are nonzero. This identity
does not imply equal returns for portfolios using different position sizes.
The paper competitor instead omits the opposed energy scores.

## Reproduction

Use a private JSON mapping of symbols to ISO session dates to [adjusted open,
adjusted close], with SPY, USO and all five stocks on the same complete
calendar. The script checks date agreement, numeric values and large gaps.
The caller must verify the exchange calendar and adjusted data vintage.

1. Run `python -B -m research.paper_league.drift_study PANEL OUTPUT`.
2. Repeat with `--timing earlier` or `--timing unique` and a different
   output file for each sensitivity. The writer never replaces an existing
   result. The ordinary report includes panel and filing fingerprints.
3. Run `python -B -m unittest research.paper_league.test_drift_study`.

Raw daily prices remain outside the public dashboard. A second price source
does not create an independent observation for the same stock and quarter.
