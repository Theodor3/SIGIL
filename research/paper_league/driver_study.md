# Do oil and gas prices help explain later reported earnings?

## Main finding

Across **34 fiscal quarters** from 2015 Q2 through 2026 Q3, the average
WTI price rose year over year in 17 quarters. **62 of 85** company
reports in those quarters had positive surprise scores. In the other 17,
**11 of 85** did. These five companies share the same commodity environment
each quarter, so there are 34 time observations. All firms were selected
after an earlier energy concentration finding.

A pooled model using the market and both spot prices got 138 of 170 score
signs right. SPY alone got 110. Simply using the sign of the WTI change
got 136 in a follow-up comparison. That two-report difference does little
to support extra complexity. This analysis concerns a company's subsequent
reported GAAP *score* and cannot demonstrate stock-price drift or a causal
effect. The market may have already anticipated the results.

## Why look at the operating quarter?

A producer may sell more barrels yet report lower earnings when prices
fall. [ConocoPhillips' 2024 Q3 release](https://www.conocophillips.com/news-media/story/conocophillips-announces-third-quarter-2024-results-increases-quarterly-ordinary-dividend-and-existing-share-repurchase-authorization/)
shows higher production alongside a 10% decline in its realized price and
lower earnings. WTI and Henry Hub do not capture local discounts, foreign
benchmarks, realized hedges, volumes, refinery economics or tax effects.
[SLB's annual filing](https://investorcenter.slb.com/static-files/ab15b531-acb8-4054-92d9-8ca6270a6bc8#page=7)
describes customer spending and activity patterns, a less direct channel
than selling the commodity itself. The service comparison has only one firm.

## Calendar and measurements

* Use the [filing audit](interaction_eps.md) for COP, CVX, OXY, XOM and SLB.
  Require a comparable 10-Q pair and eight prior eligible seasonal ratios for
  every firm. The target is the [original signed score](earnings.md) on its
  first eligible date, before age decay. It lies in [−1, 1]. A positive value
  means growth exceeded the company's historical seasonal pattern. It can
  occur when EPS declined. No analyst estimate, inferred Q4 or stock return
  enters the target. The XOM predecessor and successor are one series.
* Average each benchmark's daily levels in the company's completed fiscal
  quarter. These five use calendar quarters. Divide by the same quarter's
  average one year earlier and take the natural log. A 10% rise gives 0.0953.
  Use the [EIA Cushing WTI spot series](https://fred.stlouisfed.org/series/DCOILWTICO)
  in dollars per barrel, [EIA Henry Hub](https://fred.stlouisfed.org/series/DHHNGSP)
  in dollars per million Btu and adjusted Yahoo SPY closes. Retain the
  negative WTI observation in April 2020 by averaging before the log.
* Each series needs 55 published daily observations in each quarter. Blanks
  are omitted without filling. The daily series use their own calendars.
  Starting in 2012, the candidates are the first three quarters of each
  year. The coverage check drops 2012 Q2, 2015 Q1 and 2016 Q1 because the
  prior or current WTI quarter was thin. Of 42 complete quarters, eight
  establish training history. The remaining 34 assess predictions.
* Fit an expanding model. Only earlier quarters for which all five filings
  predate the new quarter end can enter training. Each quarter contributes
  its mean company score, one row. Standardize each feature using the prior
  sample mean and population standard deviation with a floor of 1e-8.
  Fit an unpenalized intercept and ridge slopes with a fixed unit penalty
  on the sum-of-squares scale. Clip predictions to the score range. Each firm
  receives the same projected score that quarter. This tests the shared cycle.
* Use the quarter's mean absolute error across firms, then average across
  test quarters. Classifying signs counts a zero prediction as incorrect for a
  nonzero target. All 170 test targets were nonzero. Neither daily receipt
  times nor vintage histories exist here. These are retrospective measurements
  of economic conditions with current-vintage data. Later revisions, reporting
  delays and the time when a release first reached investors remain unknown.
  The analysis sends no input to the competing portfolios.

## What adds information?

| Inputs | Mean absolute error | Correct signs |
| --- | ---: | ---: |
| Expanding mean | 0.58170 | 97 / 170 |
| SPY | 0.51971 | 110 / 170 |
| SPY and oil | 0.39556 | 135 / 170 |
| SPY and gas | 0.45334 | 108 / 170 |
| SPY, oil and gas | 0.39539 | 138 / 170 |

The full model improved mean absolute error over SPY by **0.1243 score
units**, winning 26 of 34 quarters. Resampling 12 calendar years with
replacement 5,000 times while preserving each year's complete group of
reports gave a paired 95% range of **0.0620 to 0.1930** score units.
The interval is conditional on the historical forecast path. Calendar
blocks do not account for all serial dependence from overlapping year-over-year
changes or for choosing the industry after earlier tests.

Oil added 0.12415 alone and 0.05795 after gas. Gas added 0.06637 alone
and **0.00017 after oil**. Splitting common information by averaging the
two entry orders credits oil with 0.09105 and gas with 0.03327. That
arithmetic allocation is not a causal decomposition. In particular, the
joint score improves little over oil alone.

## Sensitivity and limits

* Independently fitting and scoring the four producers improved error by
  0.1400. Fitting and scoring only SLB improved it by 0.0489. Removing one
  company at a time from both training and testing gave improvements of
  0.1133 to 0.1400. Training on the other four and scoring just the omitted
  company gave gains for COP of 0.1837, CVX 0.1309, OXY 0.0781, XOM 0.1697
  and SLB 0.0199. These comparisons share almost all of their data.
* As an extrapolation check, compute the new standardized vector's ridge
  leverage as x′(Z′Z + I)⁻¹x, where Z contains prior standardized rows.
  The first test, 2015 Q2, has leverage 9.77 and the largest error reduction.
  Excluding that quarter, 2015 Q3 and 2022 Q2, the three values above one,
  from scoring still leaves 0.1015. Omitting the 2020–2022 fiscal observations
  from fitting and evaluation gives 0.1204. The inputs to later year-over-year
  comparisons and historical EPS baselines can still reflect those years.
  Deleting one fiscal year from fitting and evaluation in turn gives 0.0971
  to 0.1389. These are follow-up checks, not new holdouts.
* Repeating the specification using IEX adjusted USO, UNG and SPY closes
  starts training in 2022 Q1. [USO and UNG](https://www.uscfinvestments.com/disclosures)
  reference futures. Rolls, fund expenses and the term structure can move
  fund levels away from spot. Only seven quarters remain for evaluation,
  2024 Q3 to 2026 Q3. Improvement was 0.0659 with a year-resampled range
  of −0.0758 to 0.1570. Refit spot and Yahoo SPY using only the same
  training and test quarters and improvement was 0.0322, range −0.0793
  to 0.0890. Three test years are much too few to rank the proxies.
  The primary spot and secondary fund histories were never spliced.

## Reproduction

Use local copies of the [WTI CSV](https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILWTICO)
and [Henry Hub CSV](https://fred.stlouisfed.org/graph/fredgraph.csv?id=DHHNGSP)
as wti.csv and henry.csv. The December 28 capture covered observations
through December 22. Save the [SPY JSON](https://query1.finance.yahoo.com/v8/finance/chart/SPY?period1=1230768000&period2=1798156800&interval=1d&events=history&includeAdjustedClose=true)
as spy.json. It spans January 2, 2009 to December 24, 2026. Provide the
separate IEX panel from July 27, 2020 through December 24, 2026 as a
ticker-to-date mapping of adjusted open and close pairs. The code reads
only the three fund series from this panel. Use the pinned local inputs
when available, as future downloads may differ. From the project root run
`python -B -m research.paper_league.driver_study SOURCES IEX_PANEL NEW_OUTPUT`
and `python -B -m unittest research.paper_league.test_driver_study`.
The output includes SHA-256 receipts and every test quarter's difference.

| Private input | SHA-256 of original capture |
| --- | --- |
| wti.csv | 152a62af12aa75148c6c4adcaa907f7d1d67ce0cbcd8fa6998cfd009624aaa86 |
| henry.csv | 5960a2a3fcd1c5e12437cd25f56688d12017c52af4f0f8617cb4c6f32f17c4fe |
| spy.json | 6550870718cc183f4335d28eeb5fbbd8f4a36ea6993cb6dbb34615a5080ac0d8 |
| IEX panel | e5c09334e4cf48ac1c418c6e45a9796794a20902427b1009f417318c58081d00 |
