# Can the predictable part of an earnings surprise be removed?

## Specification recorded before inspecting the new results, December 28, 2026

Test a portfolio version of the [forecast comparison](expectations.md).
This reuses historical data explored in earlier studies. Keep every current
paper competitor and the December locks unchanged. No new forward entry.

- The primary comparison subtracts the price and commodity forecast from
  the raw, unaged seasonal EPS score for COP, CVX, OXY, SLB and XOM.
  Clip to [-1, 1] before the existing 63-session linear decay. Hold
  every other raw score fixed. Leave an energy score unchanged when
  there is no eligible forecast, and never add a missing EPS filing.
- Use the long Yahoo adjusted and spot series for forecast inputs and
  training history. Evaluate each forecast with the issuer's existing
  filing date after observing one complete subsequent session. The forecast
  never receives post-filing returns. All portfolio marks come from the
  original IEX panel. Do not join price levels between vendors.
- Match plain earnings exactly on the league's 901-session schedule,
  May 19, 2023 through December 21, 2026. Start with $10,000, no leverage,
  recenter across all 36 stocks and resize every five sessions at the
  next open, charging 10 basis points per side. Primary endpoint is the
  difference in cumulative net return against plain earnings in points.
- Compare subtracting just the stock and market forecast on identical
  reports. This isolates the contribution of the two commodity series.
  Also show an equal weighting control. Use four restarts and the existing
  five-session paired block resampling convention. Check 0 and 25 bp,
  one-open delay and the five-session earlier feature cutoff. No tuning.
  Report the original earnings baseline even if both forecasts detract.
- This is an offline simulation. The current vintage, approximated news
  cutoff and retrospective company selection limit interpretation. Never
  alter the active league or infer a fill from a historical adjusted bar.

## Results

The full forecast covered 48 of 60 active energy reports. The other
12 retained their original scores. The controls match all 181 sampled
opening values in the archived league replay to within $0.0000001.

| Portfolio | Cumulative net return | Costs | Maximum drawdown |
| --- | ---: | ---: | ---: |
| Seasonal earnings | +109.35% | $137.96 | 20.77% |
| Subtract the price forecast | +109.12% | $137.12 | 20.77% |
| Subtract the price and commodity forecast | +108.50% | $135.61 | 20.77% |

The primary difference was −0.84 points from unrounded results. The full
adjustment won 74 of 146 intervals with different target weights. Across
all 180 intervals the mean difference was −0.23 basis points with a
95% block range from −0.69 to +0.24 basis points. Four fresh starts
returned differences of −0.23, −0.04, −0.04 and −0.17 points.
Trading costs alone do not explain the difference. At zero cost, 25 bp
per side and with execution one opening mark later the gaps were −0.88,
−0.79 and −1.18 points. The forecast does not merit replacing the current
earnings rule on these results.

## Reproduce

Use a private directory containing the same six `iex-group-*.json` IEX
parts as the [oil replay](interaction.md), `directional.json` from the
dashboard and `ix-long.json`, `spy.json`, `wti.csv` and `henry.csv` from
the [forecast study](expectations.md). Supply a fresh output path.

    python -B -m research.paper_league.price_filter INPUTS OUTPUT
    python -B -m unittest research.paper_league.test_price_filter
