# Can stock prices already explain the commodity signal?

## Protocol fixed December 28, 2026, before running this comparison

The original [commodity study](driver_study.md) established an association
between quarterly commodity prices and the seasonal EPS score. Those
historical outcomes are known. This follow-up asks two new questions on
overlapping history. Do WTI and Henry Hub improve a forecast that already
sees the five stocks? After subtracting that forecast, does the remaining
EPS surprise better predict relative returns?

1. Use the [SEC archive](interaction_eps.md) and the existing bounded
   seasonal GAAP EPS score with eight prior reports. Require the five
   issuers in each fiscal wave starting in 2012, quarters one to three.
   For each issuer require exactly one earlier Item 2.02 8-K candidate
   accepted before its 10-Q. Allow same-date acceptances in that order.
   Use only closes strictly before the 8-K's New York date. Require the
   quarter end to precede that close by at least 14 calendar days. The
   archived dates approximate information availability. The 8-K can
   follow an earlier public release, and the number of candidates is only
   confirmed later. The pre-report predictions are retrospective.
2. Fit three pooled linear ridge models on identical issuer events.
   **Market** sees SPY. **Prices** adds the issuer relative to the other
   four energy stocks and those peers relative to SPY. Each sees the
   21-session simple return through that cutoff and the log ratio of
   the completed quarter's average adjusted close to the year-earlier
   quarter's average. Average the four component changes equally before
   differencing. **Full** adds log changes in quarterly average spot WTI
   and Henry Hub over those same fiscal quarters. All quarterly levels
   require at least 55 observations and a positive mean. Retain negative
   daily WTI. The two-week delay is a convention, without vintage history.
3. Fit on eligible reports from at least eight prior fiscal waves whose
   last 10-Q filing across **all five** precedes the current quarter end.
   Use [the original ridge implementation](driver_study.py), standardizing
   on training rows only, penalty one, unpenalized intercept, forecasts
   clipped to [-1, 1]. Weight each matched report equally. No tuning.
   The primary statistic is prices minus full mean absolute error in
   score units. Also report sign accuracy on nonzero scores.
4. Separately observe the score after the 10-Q, subtract the full
   prediction and compare this residual's sign to the raw score's sign.
   Measure each sign times the issuer's adjusted open-to-open return
   minus the mean peer return in percentage points over 21 trading
   sessions. Enter at the open after one full session strictly after the
   10-Q filing date. Require both opens and nonzero raw score. Count a
   zero residual as neutral, contributing zero. Also subtract only the
   prices forecast as a diagnostic. The two signs share every outcome.
   These gross directional contrasts have no costs, leverage or portfolio
   allocation and describe no available fill. Do not change a competitor.
5. Primary history uses Yahoo prices. Refit independently on the shorter
   overlapping IEX series. Do not pool the samples. Resample the paired
   differences by whole fiscal years with replacement 5,000 times,
   seed 20261228, retaining the fitted forecast path. Show a 95% range
   only with at least five years. Check timing by moving each market
   cutoff five sessions earlier, still requiring the 14-day lag, and
   refit from scratch. Report the sensitivity without selecting a winner.

## Results

**The stock prices captured much of the information.** In 156 Yahoo
forecasts over 34 fiscal quarters from 2015 Q2 to 2026 Q3, adding WTI
and Henry Hub to prices improved the size of the prediction error very
little. Both models got **112 signs correct**. Equal totals need not mean
the same individual predictions. All target scores were nonzero.

| Inputs | Mean absolute error | Correct signs | Accuracy |
| --- | ---: | ---: | ---: |
| SPY | 0.51708 | 102 / 156 | 65.4% |
| SPY and stock prices | 0.44014 | 112 / 156 | 71.8% |
| SPY, stock prices, WTI and Henry Hub | 0.43038 | 112 / 156 | 71.8% |

Stock prices reduced error by 0.07694 score units relative to SPY alone.
Adding commodities after stocks reduced error by another **0.00975**,
with a 95% paired range from **−0.05218 to +0.07665** over 12 fiscal
years. A deterioration remains plausible. The earlier 81.2% result from
the [commodity study](driver_study.md) used a different sample, features,
and one common forecast per quarter. This paired comparison better
addresses the incremental value of commodity information given prices.
It cannot establish what investors actually expected or why prices moved.

Of 210 company reports with complete seasonal and price history, 23
lacked a unique earlier 8-K candidate. Another 31 matched reports formed
the initial eight training waves. Each remaining report had an observed
exit. The score and forecast both lie between −1 and +1, so their
difference can reach ±2. A clipped forecast can tie the reported score.

| Direction used after the 10-Q | Mean signed 21-session excess vs peers | Correct | Neutral |
| --- | ---: | ---: | ---: |
| Seasonal EPS score | −0.007 pp | 76 / 156 | 0 |
| Score less full forecast | −0.401 pp | 65 / 156 | 14 |

Subtracting the full forecast reversed 44 directions, left 14 neutral
and retained 98. Its average effect was **−0.394 percentage points**
with a paired 95% range from **−1.067 to +0.221**. Neutral cases stay in
the denominator and contribute zero excess. Among the 142 nonzero
residuals, 65 were correct. Subtracting just the prices forecast gave
+0.321 points of mean signed excess, an exploratory check that failed
to hold up in the shorter sample. None of these figures is a portfolio
return. This result offers no reliable reason to replace the EPS signal.

### Shorter history and timing checks

The separately fitted IEX panel provided **27 forecasts in seven waves**
from 2024 Q3 through 2026 Q3. Adding commodities reduced error from
0.60846 to 0.50560 but reduced sign accuracy from 21/27 to 17/27.
Comparatively, SPY alone yielded 0.51918 and 15/27. The full residual
switched ten signs with no ties, dropping correct directions against
peers from 14 to ten. Raw excess was −0.017 points and both residual
variants averaged −0.900. Three overlapping fiscal years are too few
for the specified range or for independent validation.

Moving all cutoffs five sessions earlier excluded another 33 Yahoo and
ten IEX reports across training and scoring because the lag became too
short. The forecast and trading samples therefore changed as well.

| Earlier cutoff | Test reports | Error reduction from adding commodities | Correct signs, prices then full | Change in signed excess, full residual vs raw |
| --- | ---: | ---: | ---: | ---: |
| Yahoo | 131 | +0.01263 [−0.05402, +0.08997] | 94 then 100 | −0.214 pp [−1.425, +0.792] |
| IEX | 24 | +0.09437 | 15 then 14 | −0.965 pp |

The timing check preserves the weak directional evidence on the longer
history despite better EPS sign totals. The intervals preserve common
within-year shocks, but serial dependence across years and the original
choice of firms can still make uncertainty appear too small.

## Reproduction

Use the frozen [FRED/EIA spot inputs](driver_study.md#reproduction), the two
separate adjusted [price histories](drift_study.md#reproduction) and the
same SEC filing packet. The shared source reader validates spy.json, then
the forecast uses the panel's own SPY history in both windows. The output
includes SHA-256 receipts and refuses to overwrite a previous run.

```sh
python -B -m research.paper_league.expectations SOURCES YAHOO_PANEL IEX_PANEL NEW_OUTPUT
python -B -m unittest research.paper_league.test_expectations
```

The original protocol above, before adding this section or results, had
SHA-256 `3078700c3f33a0e3b9de78652b32fb9dd3d255f06b99dd663176bcf37fd32b3e`.
Revised prices and filing data can change a reconstruction. Predictions
use no later report to fit a model for an earlier one, although companies
that announce later can already reflect news from peers in their prices.
