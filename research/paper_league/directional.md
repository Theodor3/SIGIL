# Directional league, edition 1

## Frozen design, December 28, 2026, before the open

Each rule answers a different question. Does unexpected quarterly earnings growth
persist? Does a surprise at a disclosed supply-chain partner carry over? Does an
energy shock pass through to companies whose shares historically moved with it?
Read [earnings](earnings.md), [supply](supply.md) and [energy](commodity.md) for
the definitions and limits. A score is a relative tilt, never a probability.

The controls and test below were set before running the return comparisons.
These are new experimental strategies. The original seven portfolios and their
inputs stay frozen. Changes to a rule require a separate edition.

* Five-session schedule. Each rule sees the 127 most recent closes including the
  decision close. Only a later opening mark can change the portfolio. No order
  service, leverage, short positions, margin, paid feed or LLM inference.
* Three independent sleeves, plus an equal-weight control on the same schedule
  and a buy-and-hold SPY reference. All start with $10,000. Set missing signals
  to zero. From the score of each of the 36 companies subtract the cross-sectional
  mean, multiply by 0.5, add one and divide by 36. This caps weights at 5.56%
  without increasing gross exposure. A positive score may still fall below the
  average. Zero active signals reproduces the control at the next rebalance.
* Adjusted IEX USD daily bars. Fractional units, simulated simultaneous openings,
  10 basis points per side on traded value, cash checked after costs, final mark
  without forced liquidation. Monitor relative wealth, drawdown and turnover.
  SPY and all 36 stocks plus USO and UNG must share complete dates. If a price
  is absent the entire directional comparison stops at the last common mark.
  A separate price request protects the original seven from missing ETF data.
* Freeze starting signals through Dec 24. Mark 22 opens Dec 28, 2026 through
  Jan 28, 2027 inclusive, spanning 21 intervals. Recalculate at closes 5, 10,
  15 and 20 using actual data in that prefix. Keep the initial filing archive
  fixed and let its information age. Later prices can be revised by the vendor.
* Primary retrospective check from May 19, 2023 through Dec 21, 2026 uses
  901 trading sessions and opening marks, giving 180 non-overlapping five-session
  intervals. Report the continuous path and four consecutive starts (230, 230,
  230 and 211 sessions), cost stress at 0/10/25 bp and a one-session execution
  delay. Shorter last intervals in restarted segments are retained.
* For uncertainty, pair each book with the matched control. Resample contiguous
  circular blocks of four five-session intervals 5,000 times. Report the central
  95% range of the mean net gap in basis points. This describes one realized
  path and is not a multiple-testing-adjusted discovery. Report positive and
  active windows separately. For a placebo, randomly reassign weights within
  each of the six roster sectors 499 times, preserving each sector's allocation.
  Compare mean gross five-session excess, excluding fees on both sides.
* This roster is retrospective and the history informed earlier studies. The
  splits assess stability, not an untouched validation set. No promotion from
  this exercise. One short prospective round cannot establish a durable edge.

## Research behind the tests

[Livnat and Mendenhall](https://doi.org/10.1111/j.1475-679X.2006.00196.x)
distinguish surprises against time-series forecasts from analyst estimates.
[Cohen and Frazzini](https://www.aqr.com/Insights/Research/Journal-Article/Economic-Links-and-Predictable-Returns)
study disclosed economic links. [Kilian and Park](https://doi.org/10.1111/j.1468-2354.2009.00568.x)
show that the origin of an oil price change matters to stocks. None validates
the particular directional rules used here.
