# Catalyst replay · December 24, 2026

This local research change builds on `3692750` in the integration checkout. The new route is `/experiments/catalyst`. It does not change rankings, model weights, portfolio decisions or orders.

## What to try

1. Open Stock ideas → Catalyst replay, or open the natural gas map in Studies. Choose Pennsylvania, the week ending January 24, 2025, and **Compare EQT scenarios**.
2. Look at the calendar in **As of date**. The dates are archive landmarks. None of the four records has proof that the first version was published and received by the cutoff. Those values and their source links stay hidden. The earnings release date is separate from proof that a calendar was available in advance.
3. Switch to **Retrospective** and select EIA storage. The Lower 48 change was −321 Bcf in the saved series. The dated reference was −317 Bcf, a difference of −4 Bcf. The three weeks have different reference sources. Do not pool them into one survey. Moving back before a report hides it again.
4. Change the producer or week. Any earlier results and scenario choices clear. Texas supports both CRK and SM. A production location cannot establish sales destinations or earnings attribution.
5. In the fictional example, drag the chart or change the stock move and exit volatility. Toggle the exit stress, then compare each of 18 cells against shares or cash. The separate Options lab still supports its own reports. These imports never supply quotes to the replay.
6. Open **Fed event contracts**. In a single saved page, 36 of 100 rate thresholds across seven meetings had two-sided quotes. Contract thresholds overlap. The separate order book samples cover two meetings. Neither data set demonstrates a fill or a forecast probability.

## Frozen arithmetic check

The synthetic example uses the terms in `web/src/components/OptionScenarios/example.json` and checks the marks against `quantlib-example.json`. At entry all three alternatives have $10,000. Cash earns zero. The other two alternatives spend $10,000 on 100 shares. The covered position writes one $100-strike European call on those shares with 30 days to expiry. Entry volatility is 50%, the pricing rate is 4%, dividends are zero and time uses Actual/365 Fixed.

At the one-day exit the covered change is the share gain plus the opening premium less the call buyback and any assumed costs. With 25% exit volatility and no costs, the acceptance cases are as follows.

| Stock move | Cash | Shares | Covered | Covered minus shares |
| --- | ---: | ---: | ---: | ---: |
| −10% | $0 | −$1,000 | −$434.89 | +$565.11 |
| +2% | $0 | +$200 | +$372.77 | +$172.77 |
| +10% | $0 | +$1,000 | +$528.08 | −$471.92 |

The optional stress takes $5 from both stock exits and an additional $10 from the covered position. These amounts are illustrative. There is no assumed probability, real company quote, fee schedule, financing, tax, early exercise or guaranteed liquidity.

## Before using actual records

The comparison uses only fictional prices. `quotes.ts` checks a candidate packet for further review. In this build every issuer has no matched packet. The screen always shows no fill. It cannot route an order.

- Require a verified calendar received by entry, separate from the actual verified release and receipt. The filing or final release date alone is insufficient.
- Require identical observation times for both instruments at each snapshot and both receipts by that cutoff. The local test limits snapshot age to two seconds. Reject crossed, locked, stale, late, partial, wrongly sized and mismatched books. Require the intended issuer, strike, style, expiry and a 100-share multiplier.
- Reserve the purchase and fees before any premium credit. Exclude unresolved corporate actions, unreviewed assignment rules and assignments. A validated packet still needs source authentication, session checks, executable sides, latency and slippage modeling. Log every no-fill and retain losses. No packet can change a signal here.
- For the gas forecast comparison, see [the prospective protocol](../research/gas_storage/protocol.md). Its 66 future weeks, Friday cutoff and reporting deadline are design choices for isolated research. No observations have been collected for those winters. Compare paired errors across winters and stop if the improvement fails outside the development sample. A forecasting result alone would not validate a trading rule.

## Storage notice review

The earlier local synthetic challenge scored 8 of 10. The deterministic second reading flags two known mistakes. Unchanged stock means a zero change and a decline of 74,000 MMcf means −74 Bcf. It abstains on unsupported wording. This grammar was built after inspecting the errors. Its agreement on those examples cannot measure general accuracy. It does not change the original output or score a forecast.

Run `node --test research/gas_storage/notice-check.test.mjs` from the repository root. The portable tests cover both failures. The extra original-run check requires the previous local `notices.json` and `result.json` together. Neither input was changed by this sprint.

## Reproduce locally

From `web`, use the installed dependencies. The HTML builder requires a new file outside the repository. The browser checks use the existing Playwright module and headless Chromium. Set `SIGIL_PLAYWRIGHT_MODULE` and `SIGIL_CHROMIUM_EXECUTABLE` to their installed paths if needed.

~~~powershell
node scripts/build-catalyst.mjs C:\workspace\SigilLab\2026-12-24\review-copy.html
node offline/check-catalyst.mjs C:\workspace\SigilLab\2026-12-24\review-copy.html
node --test tests/catalyst-evidence.test.mjs tests/catalyst-quotes.test.mjs tests/catalyst-scenario.test.mjs tests/event-coverage.test.mjs ../research/gas_storage/protocol.test.mjs
node scripts/check-research-checkpoint.mjs
node scripts/check-company-growth.mjs
node node_modules/typescript/bin/tsc -b
node --input-type=module -e "import { build } from 'vite'; await build({envFile:false,envDir:false})"
node --test --test-concurrency=2 tests/catalyst.browser.mjs tests/gas.browser.mjs tests/directory.browser.mjs tests/replay.browser.mjs
~~~

The single-file preview embeds the components and public fixtures. It has no backend, private price panel or live data. Its content policy blocks network connections. External citations open only on request. The separate full private workspace still requires its original pinned snapshot. Only its import graph was checked in this pass.
