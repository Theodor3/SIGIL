# US nuclear outage replay · archive 2026-12-28

Hypothesis: listed owners underperform the utilities sector following a transition to full outage. Exploratory event study only. A zero-output observation identifies neither an unexpected failure nor its physical cause.

## Scope and evidence

[US EIA nuclear status](https://www.eia.gov/opendata/bulk/NUC_STATUS.zip) draws on daily US NRC power status reports. Use daily generator-level OUT_PCT series only. An observation starts when a unit moves from less than 100% outage yesterday to exactly 100% outage today. The dates must be consecutive. Each report records its run of full days until the next non-full reading. The partial flag means a gap, a sample boundary or the 60-day cap prevented observing an end. Do not interpret runs as exact shutdown durations. Planned refueling and brief restarts can both affect counts.

Selected units map to a listed parent through the [EIA ownership table](https://www.eia.gov/nuclear/reactors/ownership.php) released August 20, 2025. Only owner records that are also the operator are used. Equity percentages and SEC links are in owner-evidence.json. Other owners are omitted. A single ownership snapshot applied across years introduces hindsight and survivorship bias. Exclude pre-spinoff CEG observations through February 1, 2022, and Vogtle 3 and 4 prior to August 1, 2023 and April 30, 2024 respectively to reduce commissioning effects. This is not an exhaustive history of ownership.

## Calculation and limitations

Use the last available SPY trading session on or before each EIA date, then compare Yahoo Finance adjusted closes at 1, 5 and 20 SPY sessions later. Cluster simultaneous unit reports by ticker and baseline session. The index field contains XLU returns, spy holds SPY returns and excess is the stock return less XLU in percentage points. Null windows preserve absent endpoints. No forward fills or substitutions. All covered ticker series match the 1,251 SPY dates, except CEG starts January 19, 2022. Unknown release times can hide an initial move and preclude an execution backtest. No positions, costs, fills, beta adjustment or optimization. Do not use the retrospective durations as entry features.

There were 439 starts across 73 units, 42 stations and 13 listed parents. They yield 433 issuer/session observations. Of 432 with one-session outcomes, 218 lagged XLU. Mean excess was +0.006 pp, median −0.015 pp. The post-ownership-release slice alone had 63 of 109 lagging, mean −0.190 pp, versus 155 of 323 before or on release, mean +0.072 pp. This sign change and overlapping windows weaken inference. At five sessions, 215 of 432 lagged. At 20 sessions, 207 of 430 lagged. No demonstrated tradeable edge. Prioritize timestamped, cause-specific failures and matched controls before testing a strategy.

## Reproduction

Run from research/hazards with Node 22 or later. Store all upstream downloads outside the repository. Check data-provider terms before refresh or republication. The vendor range rolls and historical observations can be revised. For exact replication use source bytes matching price-manifest.json and the uncompressed EIA SHA-256 in nuclear.json.

1. Extract NUC_STATUS.txt from the EIA archive into a private data folder.
2. Run `node prices.mjs RAW OUTPUT` with downloaded Yahoo chart JSON files named by ticker. Both directories must exist. Add `--fetch` only for a fresh sample in an empty RAW directory. No raw prices belong in the app.
3. Run `node nuclear.mjs RAW/NUC_STATUS.txt OUTPUT/prices.json OUTPUT/nuclear.json` to generate a new candidate. The script uses the fixed event cutoff and writes a new file only.
4. Run `NUC_STATUS=RAW/NUC_STATUS.txt NUC_PRICES=OUTPUT/prices.json node --test nuclear.test.mjs` to compare with the bundled snapshot. Omitting these inputs skips exact replay.
