# Lower 48 gas storage forecast comparison, v1

Does adding a numerical forecast of heating degree days (HDD), weighted by utility gas customers, reduce absolute error in the first published weekly change in working gas? Both forecasts use signed billion cubic feet (Bcf). A draw is negative. Zero is a valid change.

## Frozen window

Use all 66 Friday week endings in November through March of 2027–28, 2028–29 and 2029–30. The 2025 examples are development data. Keep the full calendar even if records are missing.

1. Freeze both predictions at noon in New York on the Friday **before** the Saturday–Friday weather period. The first cutoff is October 29, 2027. Use the actual New York offset on each cutoff date.
2. Keep the initial published EIA change for that Friday. Require publication after the weather period closes at Saturday midnight in New York and receipt within 28 elapsed days of that close. The weather window and EIA inventory measurement can have different hours.
3. Evaluate once on April 30, 2030 at 16:00 UTC. Earlier calls return only the sealed status and close time. Supply the actual evaluation clock. The function cannot authenticate that clock or the source records.

## Receipt contract

`calendar()` returns each week, winter start year, forecast cutoff, period end and receipt deadline. Pass a flat array of archived receipts and a UTC timestamp to `evaluate(receipts, asOf)` in `protocol.mjs`.

Each receipt needs a Friday `week` in YYYY-MM-DD format, `region` equal to `Lower 48`, `vintage` equal to `original`, and a finite numeric `value`. Use a unique lowercase SHA-256 `id` for each immutable receipt. Store source bytes, source identity, original version, transformation and model versions with the archived record. A digest alone cannot establish provenance.

| kind | method | unit | Required evidence |
| --- | --- | --- | --- |
| hdd | gas-customer-weighted-forecast | HDD | Nonnegative numerical forecast for the target week. Categorical outlooks and realized weather are ineligible. |
| seasonal | five-year-seasonal | Bcf | Stored prediction from the prior five years of seasonal history as known at cutoff. |
| challenger | five-year-seasonal+gas-hdd | Bcf | Stored prediction using the same baseline plus the HDD forecast. Its `seasonalId` and `hddId` must reference those exact receipts. |
| actual | eia-first-weekly-change | Bcf | First published EIA change. Revised levels cannot reconstruct the initial release. |

`publishedAt` is the original publication time or the prediction creation time. `receivedAt` is when the archive actually received that version. Use UTC with seconds and optional three-digit milliseconds, such as `2027-10-29T15:59:00Z`. Both timestamps must meet the applicable deadline. The challenger must be created after or at the receipt of both inputs.

The evaluator checks record consistency. Before any real collection, pin the source, weighting method, five-year seasonal alignment, model specification and input provenance in the prediction archive. Leave unverifiable inputs missing. A change to these definitions needs a new prospective window. No collector or fitting process runs here.

## Reading the result

Each scheduled week has either two absolute errors or a gap reason. Missing, ambiguous, revised, late and duplicate records invalidate the entire pair. Out-of-window records are counted separately. Never replace a missed week. An empty group has null errors.

Compare mean absolute errors on the same weeks, by winter and pooled across individual weeks. Report coverage, each winter's reversals and every missing week alongside the pooled result. A lower pooled error may hide winter instability or selective coverage. There is no promotion rule.

Run `node --test research/gas_storage/protocol.test.mjs` from the repository root. The tests use synthetic records only.
