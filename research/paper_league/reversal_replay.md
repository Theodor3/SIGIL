# Can reversal work without reading the EPS number?

## Exploratory follow-up, December 28, 2026

This question follows the [earlier window comparison](anticipation.md).
We have seen the event results. This replay is a way to understand portfolio
mechanics and costs, with no independent validation or forward enrollment.

- Test a separate, five-stock energy portfolio, starting from $10,000.
  Use adjusted daily opening marks over the same two disjoint panels.
  Begin at the first study entry and end at the last available 21-session
  study exit. Reconstruct the schedule **without** checking that a report
  has a future price, a nonzero EPS score, or an oil move of either sign.
- Use the 10-Q calendar and exactly one earlier earnings-related 8-K
  candidate. The first decision is the first full trading close after the
  10-Q filing. Relative performance through the close strictly before the
  8-K is the stock's 21-session price return minus its four peers' mean.
- For 21 open-to-open intervals set the stock's score to minus the sign of
  this prior performance. Compare against plus the sign (simple momentum),
  sign of the seasonal EPS surprise alone and a constant equal weight.
  No thresholds or magnitude tuning. Missing or flat observations score zero.
  Never read an EPS value for the price signal.
- At the union of all entry and expiry decisions center each score across
  the five names. Add half its centered value to one and divide by five.
  Trade each portfolio at the following open, long only. Charge 10 bp per
  purchase or sale. Hold units between reviews and mark the last open
  without a sale. The earlier and recent periods restart separately.
- Report incremental cumulative return vs equal weight, drawdown, costs,
  the 25 bp stress and drop-one-reporting-wave sensitivity. A second
  price source on recent dates checks data consistency. Earlier results
  are especially important because the signed event study changed direction.
  Never use the five-stock returns to rank against the 36-stock contest.

## Results

| Sample | Reports | Reversal | Equal weight | Momentum | EPS sign | Relative wealth vs equal |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Yahoo, Apr 27, 2012 to Jun 9, 2020 | 113 | $7,014 | $7,635 | $7,824 | $7,510 | −8.13% |
| IEX, Oct 23, 2020 to Dec 9, 2026 | 83 | $57,461 | $50,207 | $42,013 | $48,830 | +14.45% |
| Yahoo, same recent dates | 83 | $57,394 | $50,194 | $42,041 | $48,970 | +14.34% |

The middle columns are ending dollars after costs. The last column divides
reversal wealth by equal-weight wealth and subtracts one. Large sector gains
amplify the difference in **cumulative returns** on the original $10,000
to +72.54 percentage points on IEX. Those are different quantities.
Daily opening marks determine drawdowns. Chart marks are the first,
month-end and final observations.

The recent IEX result survived charging 25 bp per side (+54.32 points)
and individually removing any of the 19 waves (+39.89 to +79.80 points).
The earlier comparison remained negative with higher costs (−9.18 points)
and each of 25 omissions (−7.09 to −3.44 points). All omission runs keep
the original review calendar. Reversal's largest decline from a prior peak
was 32.74% recently and 73.46% in the older period. Treat this as a lead
for future testing. The two vendors on recent dates measure the same events.

## Reproduce

Use the same private aligned daily adjusted panels as [the event study](anticipation.md)
and the archived [EPS and SEC metadata](interaction_eps.md). Preserve all
dates and provide a new output path.

    python -B -m research.paper_league.reversal_replay IEX_PANEL YAHOO_PANEL OUTPUT
    python -B -m unittest research.paper_league.test_price_filter
