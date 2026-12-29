# PortWatch transit disruption replay v1

Hypothesis: weekly vessel-count collapses precede changes in the adjusted returns of shipping, oil, grain and energy proxies relative to SPY. Paper-only event study. No positions, order instructions or automatic scores.

## Fixed definitions

The December 28, 2026 research cut uses [IMF PortWatch](https://portwatch.imf.org/) data through December 20 and Yahoo Finance adjusted USD closes through December 28. From January 2, 2022, each Sunday, count all transits over seven days including Sunday. Flag the first week at or below 70% of the previous eight completed weeks’ median when that benchmark is at least 50. Another signal requires an intervening non-qualifying week and 28 calendar days since the prior accepted drop on that route. The methodology uses no outcome thresholds. These observations measure vessel counts, not cargo tonnage or confirmed closures. Seasonality, weather, diversions, conflict and AIS coverage can all contribute.

For each proxy group affected routes on the same Sunday. Use the first US closing price strictly after a 14-calendar-day publication buffer. That is a conservative assumption, not verification of first release. Revised data vintages are possible. Hold for five or twenty SPY trading sessions, omit overlapping windows for the same proxy at the same horizon, and leave missing endpoints null. Excess = adjusted return minus SPY adjusted return in percentage points. Win = positive excess. A control Sunday 8–78 weeks earlier requires all affected routes within 10% of normal and a fully elapsed 20-session period before event entry. Prefer 52 weeks earlier, break ties toward older dates. Controls can be reused. Adjusted excess subtracts the control’s own excess. Gross results ignore execution costs, slippage, taxes and capacity. The closing prices are retrospective research marks only.

29 qualifying route-weeks on 27 distinct dates produced 108 five-session and 82 twenty-session proxy observations. These are correlated, not independent trials. Only 4–14 twenty-session observations per proxy. Several tanker names had positive five-session mean excess and negative twenty-session matched excess. The sample mixes regimes. There is no held-out confirmation or evidence of a reliable trading rule. A future study should pre-register a new data vintage and use archived release timestamps.

## Exposure rationale

Each result lists its explicit route basket. These are sector proxies, not claims that a particular company operated a vessel through a location. Crude and refined-product tanker routes proxy for Frontline (FRO), DHT, Scorpio Tankers (STNG), BNO, USO and XLE. ZIM represents global containers, Matson (MATX) trans-Pacific shipping, Cheniere (LNG) export routes, WEAT grain routes and DBC a combined commodity basket. ETF returns include fund structure effects and do not equal spot prices.

## Replay

Node 22+. Keep quotes outside source control. Run node disruptions.mjs EMPTY_RAW_DIR NEW_OUTPUT --fetch with an existing empty private directory. Omit --fetch to use the original named files. The output contains source URLs and SHA-256 hashes. Yahoo 5-year history rolls forward and vendors can revise records. Compare input hashes before describing results as reproduced. Run DISRUPTIONS_FILE=/path/to/disruptions.json node --test disruptions.test.mjs, or keep the JSON adjacent. IMF [terms](https://www.imf.org/external/terms.htm) and vendor rights apply.
