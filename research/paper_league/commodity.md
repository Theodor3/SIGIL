# Do energy shares finish repricing after a commodity move?

**Commodity repricing v1, fixed on December 28, 2026.** Oil and gas can
explain movements in producer shares on the same day. The experiment asks a
harder question. If a stock moved less than expected during a large commodity
move, does it catch up over the next five sessions, starting at the next open?
The research score is a relative tilt in an independent paper portfolio.

## What counts as evidence

We use exchange-traded fund prices because all instruments have a US equity
session. [USO](https://www.uscfinvestments.com/uso) uses a light sweet crude
oil futures benchmark. [UNG](https://www.uscfinvestments.com/ung) uses
a Henry Hub natural gas futures benchmark. Futures rolls, collateral, fees
and deviations from net asset value affect both. Spot prices, regional basis,
hedges and customer contracts can diverge. Neither fund is a position.

Eligibility uses FY2022 10-Ks available before April 2023. These disclosures
establish business activity only. The model estimates sensitivity from prices.
All other companies have zero raw score. The map stays fixed for this edition.

| Exposed companies | Reason for inclusion | Limit |
| --- | --- | --- |
| [COP](https://www.sec.gov/Archives/edgar/data/1163165/000116316523000006/cop-20221231.htm), [OXY](https://www.sec.gov/Archives/edgar/data/797468/000079746823000011/oxy-20221231.htm) | Disclosed oil and gas production | Geography, costs and actual realized prices vary. |
| [CVX](https://www.sec.gov/Archives/edgar/data/93410/000009341023000009/cvx-20221231.htm), [XOM](https://www.sec.gov/Archives/edgar/data/34088/000003408823000020/xom-20221231.htm) | Integrated producers with upstream sales | Refining and other operations can offset the move. |
| [SLB](https://www.sec.gov/Archives/edgar/data/87347/000156459023000762/slb-10k_20221231.htm) | Services paid for by upstream companies | Spending budgets adjust slowly. We halve the score as an experimental precaution. |

[Sadorsky (2001)](https://doi.org/10.1016/S0140-9883(00)00072-4) examines
multiple factors in Canadian energy equities. [Kilian and Park (2009)](https://doi.org/10.1111/j.1468-2354.2009.00568.x)
show why the economic cause of an oil move matters. Our price inputs cannot
distinguish supply disruption from demand news. No paper cited here establishes
this lag or the validity of our parameter choices.

## Rule at a decision close

1. Take 127 aligned adjusted closes. Use the first 121 daily log returns for
   estimation and hold the last five completely outside that fit. Remove the
   fitted intercept and SPY return component for every stock and both funds.
2. Estimate oil and gas sensitivities jointly by ridge regression on
   standardized fund residuals, adding 0.10 to the correlation diagonal.
   Repeat on the first 61 and last 60 estimation days with separate SPY fits.
   For each exposure keep the smallest of the three slopes, floored at zero.
   Reject inseparable proxies at absolute residual correlation of 0.98 or more.
3. Sum residuals over the five held-out days. Express each fund move in units
   of its pre-event daily residual standard deviation times the square root
   of five. These units are a scaling convention without a normality claim.
   A name needs at least one move of one unit or more in absolute value with a
   stable positive loading. Bound both moves at three units, restore their
   return units, then apply the slopes. Oil and gas effects can offset.
4. From the absolute model-implied move subtract only the stock movement in
   the same direction, stopping at zero. Movement the other way does not
   increase the gap. Give it the implied sign, divide by five-day stock
   residual risk and cap the absolute score at one. Apply SLB's half multiplier.
   The model never reverses a tilt just because the stock overshot.
5. The [competition](directional.md) converts these scores to cash-only,
   long-only relative weights. A negative value reduces exposure. Next-open
   marking, sizing, costs and calendar checks belong to the competition engine.
   Missing or stale evidence cannot create a positive or negative score.

The decision can also be audited with `commodity.diagnose`, which returns
both shock sizes, stable coefficients, model and observed log moves, trigger
eligibility and final scores. No quote service is imported by the signal.

## Independent Yahoo data sensitivity

This second calculation uses the same dates as the main IEX test and the
same roster. The different data vendor checks price sensitivity. It does not
give us an independent history or another held-out sample.

From the May 19, 2023 open to the December 21, 2026 open, 180 non-overlapping
five-session windows produced 59 oil triggers and 61 gas triggers, with possible
overlap. In 101 windows some company had a stable exposure to a trigger. In
29 of those the model saw no remaining gap. The remaining 72 windows contained
97 positive and 71 negative company scores.

| Gross effect relative to equal weighting | Mean per five-session window |
| --- | ---: |
| Allocating more or less to the five energy stocks as a group | +0.0213 bp |
| Picking weights within those five stocks | −0.0455 bp |
| Combined across all 180 windows | −0.0243 bp |
| Combined across the 72 active windows only | −0.0606 bp |

Only 34 of the 72 active windows beat the equal-weight control before fees.
These are very small effects. There is no convincing evidence of catch-up
in this archive. The score and thresholds were left unchanged.

Attribution uses next-open to fifth-following-open simple returns in basis
points. Each name contributes its score times 0.5/36 times its excess over
the 36-stock mean. Replacing the mean by the five-stock energy average gives
the within-energy component. Their difference is the group allocation effect.
These are arithmetic differences at target weights. The league separately
reports the compounded path after costs and turnover.

## Reproducing the independent calculation

Run `python -m research.paper_league.commodity_build PANEL WORK PROXIES`.
PANEL and WORK are the Study 54 Yahoo adjusted price archive and chart
folders verified by `open54` and `extension54`. PROXIES holds the two
December 28, 2026 public Yahoo chart captures, saved under their uppercase
ticker and a .json extension. The reader pins each original response by
SHA-256 and rejects a different vintage. The endpoints were
[USO](https://query1.finance.yahoo.com/v8/finance/chart/USO?range=5y&interval=1d)
and [UNG](https://query1.finance.yahoo.com/v8/finance/chart/UNG?range=5y&interval=1d).
Both contain 1,255 aligned observations from December 27, 2021 through
December 24, 2026. Prices are adjusted retrospectively and may be revised.
Re-requesting a rolling five-year endpoint later will return different data.
Private archives are excluded from the deployed application.
