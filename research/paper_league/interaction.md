# Does oil confirm an earnings surprise?

Protocol fixed December 28, 2026, before measuring the interaction portfolios.
The 36-stock universe and focus on five energy names were chosen with hindsight
after a concentration check. A retrospective split is not a new forward round.

## Registered paper comparison

* Start from the existing seasonal GAAP surprise portfolio and its exact
  127-session inputs. Do not change the three competitors, their locks,
  schedules or controls. Only COP, CVX, OXY, SLB and XOM are eligible for
  the new filter. All other raw scores stay as they were.
* For each latest eligible filing calculate the difference between the USO
  and SPY simple returns over 21 trading sessions through the last close
  **strictly before** the filing date. USO tracks oil futures imperfectly.
  This comparison is relative performance. It does not identify supply or
  demand shocks. A release may already have occurred by the cutoff.
* Keep the existing earnings score when the signs agree. Otherwise remove
  that stock's raw earnings score. A conflict does not establish a reversal.
  Center all 36 scores again, so some weight moves to or from each company.
  No score below zero creates a short position. Do not switch the rule based
  on test outcomes. Freeze the starting classification with the pre-open
  snapshot. The underlying signals decay for 63 sessions from first eligibility.
* $10,000 simulated capital, opening marks after decisions, five-session
  updates, 10 bp on both buys and sales. Primary metric is incremental net
  return versus plain earnings over May 19, 2023 to Dec 21, 2026. Also show
  equal weight and SPY. Use 180 five-session intervals, 5,000 resamples of
  four consecutive intervals, the same four restart periods, costs at zero and
  25 bp, and a one-open entry delay. Compare reversing conflicts and omitting
  all five energy scores as diagnostics only. No historical winner selection.
* Earlier check on 2013 to May 2023 Yahoo adjusted prices if all 36 are
  available. Measure the gross incremental contribution from the difference
  in raw energy scores versus the equal basket. No spliced series. This
  isolates the change before trading costs even without nonenergy EPS data.
* This round is Dec 28 to Jan 28. Keep the Dec 24 filing snapshot pinned
  for comparability, without incorporating January reports. Reuse the four
  scheduled updates and IEX data of the existing signal contest. No broker
  connection. No automatic promotion.

## Distinct research questions

The [commodity driver study](driver_study.md) measures prices during the
fiscal quarter versus subsequently reported surprises. The [event study](drift_study.md)
measures post-filing returns at 5, 21 and 63 sessions, with 21 primary.
The [filings audit](interaction_eps.md) follows the sign of the surprise in
the very next consecutive 10-Q. It excludes the Q3-to-Q1 gap. A repeated
earnings sign, a stock moving with the sign and portfolio performance are
three distinct outcomes. No analyst expectations or causal effect is inferred.

[Livnat and Mendenhall](https://doi.org/10.1111/j.1475-679X.2006.00196.x)
distinguish seasonal surprises from analyst forecasts. [Kilian and Park](https://doi.org/10.1111/j.1468-2354.2009.00568.x)
show why interpreting a price change as a specific economic shock can fail.
The rules here are new hypotheses.

## Separately registered rolling comparison

After sealing the filing rule, all five active energy names passed its filter.
With a fixed filing archive their classification cannot change before they
expire. Keep that test untouched. Before measuring the return of either
portfolio, add a second version checking the same 21-session USO minus SPY
return **through each decision close** instead of the close before filing.
Only use data known before the next simulated open. The rolling version
is an exploratory follow-up. It cannot be interpreted as a pre-filing test.
Both versions compete independently, even if their weights coincide.
