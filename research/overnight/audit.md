# Can a better planting estimate predict the CORN fund?

**Decision — keep the planting chart and reject the trading rule.** Buying CORN after a slower planting report lost 10.55% before costs over 38 hypothetical trades. Adding 10 basis points per round trip brought the compounded result to −13.90%. It reached −18.69% at 25 basis points.

The forecast asks how much corn the USDA's 18 reporting states will have planted by the following Sunday. The model matches earlier weeks by planting progress within a 14-day calendar band. The benchmark matches by calendar date alone. Errors below are mean absolute errors in percentage points. Lower is better.

| Evaluation | Forecasts | Progress match | Calendar match | Better method |
|---|---:|---:|---:|---|
| 2017–2026 | 88 | 3.20 | 3.82 | Progress |
| 2017–2022 | 51 | 3.35 | 4.72 | Progress |
| 2023–2026 | 37 | 3.00 | 2.59 | Calendar |

Progress matching won five of ten seasons. It lost every season from 2023 through 2026. One year, 2022, supplied 34 of the 54.5 points of total absolute error saved. Dropping each year one at a time left an average advantage of 0.26–0.78 points. Removing the same year from later historical comparisons as well left an advantage of 0.34–0.81 points. Those checks describe sensitivity. The ten seasons share historical inputs, so they cannot establish independent replications.

## Independent checks

- Verified all 184 archived text files against their receipts. Read the printed release dates, column years, Sunday endpoints and 18-state totals in 150 usable editions. The 34 exclusions matched the recorded list. Reconstructed all 439 historical comparisons and all 88 one-week forecasts with zero differences.
- Rebuilt entry and exit dates from the printed outcome date. All ten Memorial Day weeks used Tuesday releases and Wednesday entries. Every simulated position entered at the next session's adjusted close and exited three sessions later. Recomputed 264 returns from CORN, DBA and SPY in New York session dates. All matched within rounding.
- The archive pull includes reports issued from April 1 through June 14 each year. It omits some late planting activity. In 2019 the June 10 report showed 83% planted. The [June 17](https://esmis.nal.usda.gov/sites/default/release-files/8336h188j/qb98mr27h/8910k4428/prog2519.txt) and [June 24](https://esmis.nal.usda.gov/sites/default/release-files/8336h188j/j9602b05k/vd66w886v/prog2619.txt) reports continued to 92% and 96%. These two spot checks do not enter the replay.
- Historical public timestamps and original release bytes remain unverified. The archive receipts are dated December 2026. The simulation measures how a lagged rule would have performed using those files and adjusted closing prices. Actual fills, spreads, market impact and investor expectations remain unknown. A difference from this model cannot establish a surprise relative to the market.

## Reproduce

Use Node.js 22 or later. Run `node audit.mjs <raw-data-root> <web/src/data> <output-directory>`. Supply the folders that contain the retained `usda` and `feeds` subdirectories, both application JSON files, and a writable output directory. The script runs offline and writes `sensitivity.json` after all checks pass.

Sources include the [USDA Crop Progress archive](https://esmis.nal.usda.gov/publication/crop-progress), the [NASS survey guide](https://www.nass.usda.gov/Surveys/Guide_to_NASS_Surveys/Crop_Progress_and_Condition/), the [NYSE calendar](https://www.nyse.com/trade/hours-calendars), and the three Yahoo Finance snapshots identified by URL and hash in the application data.
