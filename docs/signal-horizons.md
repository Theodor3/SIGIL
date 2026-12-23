# Signal scope and time

The daily evaluator still measures calendar days. Existing unnamed horizons stay in the legacy channel until their authors define target periods and supply availability and expiry clocks. No existing signal was assigned a guessed duration. The weight file is unchanged.

## Adding a forecast

Use a distinct signal name for a new source. In the signal's compute method, limit work to its named instruments and return a typed output for each eligible row. This example uses synthetic identifiers. Both timestamps must come from an explicit source and validity rule.

```python
from api.signals.base import SignalOutput, SignalScope

if "AAA" not in ctx.universe:
    return []
return [SignalOutput(
    ticker="AAA", score=score, confidence=confidence,
    scope=SignalScope("minute", 5, ("AAA",)),
    available_at=last_required_receipt, expires_at=valid_until,
)]
```

Alternatively, declare the fixed restriction for that signal in api/config/signal_scopes.json. Supply both clocks on each output. If the output also declares a scope, intersect both ticker restrictions and require identical horizons. Restart is required for policy changes. The checked-in signals map is intentionally empty.

```json
{"schema_version":1,"signals":{"example_event":{"unit":"session","count":20,"tickers":["AAA","BBB"]}}}
```

A missing ticker list means the screened run universe. An empty list, unknown unit, nonpositive count or invalid configuration fails closed. Use minute, session or calendar_day as separate units. The count specifies the forecast horizon. The expiry says when the signal stops being usable. They are independent. Entry at the receipt instant is permitted by the research filter. Expiry is exclusive. A valid timestamp needs an explicit timezone. If one signal emits a mixed batch, every row requires a complete contract. Multiple as-of observations for a signal, ticker and horizon conflict even if one record expired. A future observation cannot override an as-of record.

## Inspecting saved results

The runner stores scoped scores only in the research portion of the existing JSON score snapshot, grouped by unit and count. Each group carries the per-ticker contributor clocks, run-bound score and static attribution. The composite still uses existing confidence weighting and regime tilts. A disabled weight is excluded. Research rows always have eligible=false. They do not enter SignalPrediction, the portfolio ranking, the LLM shortlist or daily backtesting. Historical daily rows keep their original interpretation. No migration or backfill is necessary.

GET /api/research/horizons reads one completed run. Use the optional run_id to pin a particular decision. No run, missing snapshot, invalid snapshot, unavailable serialization and valid older snapshots without routing remain distinct. An empty saved list means no admissible scoped observations in this run. Check the rejected counts for missing clocks, expiry, conflicts and scope mismatches. The Signal.meta() scope reports the registry default. Actual per-output overrides are recorded on the saved groups. A historical decision describes what was available then and may already be expired now.

The separate frozenHorizons.ts adapter verifies the original Dec 21 private forecast file by its exact SHA-256. It preserves all 108 probabilities and base rates across 1, 5 and 20 sessions. It does not invent confidence, a current trade or a target close. The generic reader leaves a missing target null. The December view supplies the scheduled NYSE closes in web/src/lib/decemberCalendar.ts, including the early close on December 24. Verify unscheduled closures against the actual dates before scoring. No original receipt is bundled in the Git checkout.

For this receipt only, gradePanel.ts checks the entire set before revealing any outcome. The scheduled dates are December 22, December 29, and January 21, 2027. The final date is a lower bound. Prices must include the exact dates for all 36 tickers and come from a later, valid import. A discrepancy, missing name, or future receipt blocks scoring. Each forecast uses the same file for the two adjusted closes. Reference close to target close is the frozen directional label. The reference close preceded the issue time and was not an available trade entry. A flat change is a miss for up. Within each horizon compare mean squared probability error with the original baseline, then measure realized top-five overlap with fractional credit at the return cutoff. These results are descriptive and do not enter portfolio construction.

The Signals page pins its API request to the displayed dashboard run. Filter by signal to see its coverage in that run. A rule appearing once generates an explicit one-stock warning. Filtering keeps the original composite ranks. Enter an exact ticker to jump to the other periods in which it appears.

## Portfolio behavior

A completed research run is available for inspection. Any scoped forecast, rejected observation or missing configured research output blocks **the whole run** from target generation, the agent book and manual or automatic rebalancing. This includes mixed runs with apparently usable daily predictions. There is no fallback to an earlier run. Keep the frozen adapter separate when a research comparison should leave ordinary pipeline runs unchanged.

The latest run must be complete. The live decision must be younger than the configured agent_stale_after_hours limit, using its saved UTC decision time or a pre-snapshot run's recorded UTC completion time. A missing or future timestamp, invalid capture, changed policy for a stored signal, changed replayed ranking or empty eligible book blocks execution. Both captured and current watchlist exclusions apply to new runs. A watchlist read failure stops construction. Historical comparisons retain their original clocks.

Rebalance checks candidate prices and positive target weights before cancelling orders. A scheduled preview pins its inputs. Repricing uses the same scores, then rechecks the current run and watchlist before planning orders. A blocked response carries no orders. A blocked agent book is non-actionable and carries neither a cash target nor an allocation diff.

## Checks

Run tests/test_scope_portfolio_guard.py and tests/test_signal_scope.py alongside tests/test_display_scores.py and tests/test_score_coverage.py only in the project's isolated backend test runner. The offline Node test is web/tests/frozen-horizons.test.mjs. Set SIGIL_FROZEN_RECEIPT to the local frozen JSON file for the private integration check.
