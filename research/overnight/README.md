# Private research replay

The [corn sensitivity analysis](audit.md) and [sector risk protocol](../integration/sector-risk-protocol.md) describe the comparisons and their limits. The scripts do not need brokerage credentials or model inference. Keep price archives, order books and watchlist snapshots private. Review provider display rights before sharing.

## Reproduce the calculations

Run from this folder in a permitted research environment with Python 3.11+ and Node 24+. Replace PRIVATE_FOLDER with a new absolute directory outside the checkout. Use a fresh directory for each collection. Only the collectors need network access. Public endpoints can change and historical data can be revised. Prefer retained bytes with matching receipts when reproducing this run. Never merge long and short downloads partway through a holding period.

```sh
python editions.py PRIVATE_FOLDER/usda
python planting.py PRIVATE_FOLDER/usda PRIVATE_FOLDER/cornReplay.json
python collect.py PRIVATE_FOLDER/feeds
python cross_market.py PRIVATE_FOLDER/feeds PRIVATE_FOLDER/crossMarket.json --corn PRIVATE_FOLDER/cornReplay.json
node audit.mjs PRIVATE_FOLDER PRIVATE_FOLDER PRIVATE_FOLDER
python equity_snapshot.py PRIVATE_FOLDER/equities --as-of 2026-12-21
python equity_snapshot.py PRIVATE_FOLDER/equities --as-of 2026-12-21 --replay
node equity-audit.mjs PRIVATE_FOLDER/equities/snapshot.json PRIVATE_FOLDER/equities/raw PRIVATE_FOLDER/feeds/SPY.json grouping.json
python volume_collect.py PRIVATE_FOLDER/long
node volume-history.mjs PRIVATE_FOLDER/long/raw
```

- The archive collector stops when the expected 184 publication links change. Review the date limits and archive pages before updating that check. The first audit writes sensitivity.json in the last directory argument. It verifies the USDA and ETF calculations against the downloaded bytes.
- Open Stock Ideas, choose Equity returns and import the private equities/snapshot.json. The 253 dates include the base observation for the 252-session return. The ten-period comparison requires all 36 names. It always uses the complete import, including names hidden by filters.
- The earlier equity comparison reads 37 local archives, checks each receipt and alignment, and prints an aggregate JSON report. Compare it with web/src/data/volumeHistory.json. The timing comparison intentionally reuses overlapping dates. It tests rebalance sensitivity. It does not increase the number of independent observations. Price-level exports stay outside the app.
- Source times, publication dates and retrieval times are different fields. A downloaded history can contain later corrections. No historical series here authenticates yesterday's model weights or the eligible membership on a past decision date.

## Check the interface

From web, run the production build, Node test suites and browser test with local Chromium and Playwright. The replay browser harness intercepts HTTP requests and rejects unexpected service calls. No backend is required.

```sh
npm run build
node --test scripts/corn-planting.test.mjs tests/*.test.mjs
npm run studies:catalog:test
node --test tests/replay.browser.mjs
```

See [Fed study](fed/README.md) for policy extraction. The separate Rust benchmark is documented in the [engineering plan](../../docs/engineering-20261222.md). Keep research separate from the live strategy and preserve the existing Docker-only rules for backend tests.
