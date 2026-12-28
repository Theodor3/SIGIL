# Market relationships, Studies 52–56

Open Studies and search for **market relationships follow-up**. Each of the five entries has its own route under `/experiments/`. The Study 51 detail page links to all five. The registry and dashboard expose aggregate results only. These studies have no path to portfolio scoring or order placement.

## Reading the results

| Study and route ID | Comparison | What the evidence supports |
| --- | --- | --- |
| 52 · `MOVE-SIZE-001` | One-session absolute and signed returns versus the training mean | A stock's own history cut normalized mean squared error by 5.26% for size. Signed error rose 1.72%. An exponential average cut size error by 5.66%. The regression beat this simple forecast for 18 of 36 stocks. |
| 53 · `OIL-RESIDUALS-001` | Exxon and Chevron with and without common market and energy exposures | Residual correlation was 0.545 on the same date and 0.025 seven sessions apart. The charts bin points within ±4% for display. The estimates include all 690 or 683 pairs, respectively. |
| 54 · `PEER-TAIL-001` | Next-day extreme moves after large moves among the other 35 stocks | The rate was 239/1,072 versus 1,780/23,768 across stock-days. Only 35 dates contributed shocks. Adding the indicator to own history and SPY reduced squared probability error by 0.06%. The interval includes zero. |
| 55 · `CUSTOMER-LINKS-001` | Yesterday's customer returns added to own return and SPY | Error rose 0.034% across 26 stocks. No stock met 40% coverage. Of 199 randomized networks, 21 matched or beat the observed links. |
| 56 · `OPTION-SPREADS-001` | Midpoint changes and opening ask to final bid for earnings straddles | Of 99 eligible pairs, 38 were missing at the end and four had invalid quotes. Nine of 57 rose at the midpoint and three remained positive after spreads. All three came from CRC. Mispricing and execution remain unresolved. |

## Timing and limitations

The [analysis plan](../research/relationships_next/README.md) identifies post hoc checks. Studies 52–55 reuse Study 51's adjusted close archive. The code verifies the original input hashes before calculating any outputs. The earlier block has 1,610 daily returns through 18 May 2023. Evaluation uses the following 690, starting 19 May 2023 and ending 19 February 2026. Prior inspection and retrospective stock selection limit the results. The next useful check is a frozen forward comparison with a basket selected in advance.

- Models in 52 and 54 use the 1,588 aligned training outcomes after a 22-session warmup. Each predictor stops at the previous close. For stock i the peer basket excludes i. Extreme moves exceed the stock's training 90th percentile. A shock reaches the 90th percentile of lagged average normalized peer magnitude. The probability regressions clip to [0, 1].
- Error reduction equals 100 × (1 − candidate loss / baseline loss). Positive is better. Bootstrap intervals use 20-session circular blocks shared across all tickers with fitted models held fixed. Studies 52 and 54 use 10,000 draws. Study 55 uses 5,000. These intervals do not adjust for prior model searches.
- Study 53 estimates coefficients in the earlier block and uses contemporaneous SPY and an equal-weight COP, OXY and SLB basket to remove common exposures. This is a descriptive comparison. Both dates in every pair must be in the later block.
- Study 55 uses Sigil's 71-industry BEA Summary Use CSV. Its release date is unverified. Thirty stocks proxy for 14 industries. Eleven supplier groups have nonzero links to mapped buyers outside their sector. Coverage is covered purchases divided by intermediate purchases outside the supplier's own industry, including unmapped industries in the denominator. Each supplier row retains its weight distribution and link count in the placebo. Buyer totals can change.
- Study 56 uses separate archived daily quotes and closes for EQT, CRK, SM and CRC in April and May 2025. None is in the forecast basket. The script pins nine responses and the original source revisions. It pairs valid positive uncrossed, unlocked calls and puts by issuer, expiry and strike. It normalizes both changes by the initial combined midpoint. The median combined half-spread cost was 12.22%. These quotes lack verified synchronization, sizes, aligned forecasts and verified implied volatility. No fees, slippage or fills are inferred. Quote and close aggregates are adapted from [options](https://www.dolthub.com/repositories/post-no-preference/options) and [stocks](https://www.dolthub.com/repositories/post-no-preference/stocks) by post-no-preference on DoltHub under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Offline reproduction

Use Python with NumPy and the installed web dependencies. Keep archives outside Git. Set `$panel` to the private Study 51 equities JSON, `$quotes` to the directory containing the nine files pinned in `options.py`, and `$out` to a fresh output directory outside the repository. Run in PowerShell from the project root.

```powershell
python -B -m unittest discover -s research/relationships_next -p "test_*.py"
python -B research/relationships_next/moves.py $panel --check
python -B research/relationships_next/links.py $panel --check
python -B research/relationships_next/options.py $quotes --check
Set-Location web
node scripts/summarize-relationships.mjs $panel --check
node --test "tests/*.test.mjs" scripts/study-catalog-review.test.mjs scripts/exact-study-citations.test.mjs scripts/export-experiments.test.mjs scripts/research-updates.test.mjs "scripts/intake*.test.mjs"
npm run build -- --outDir "$out/dist"
node scripts/build-spillovers.mjs "$out/Sigil-Studies-52-56.html"
node tests/spillovers.browser.mjs "$out/dist" "$out/Sigil-Studies-52-56.html"
node tests/relationship-route.browser.mjs "$out/dist"
```

Set `SIGIL_FACTOR_PARITY` and `SIGIL_FROZEN_RECEIPT` to the original private DuckDB parity JSON and December forecast receipt to run both unrelated fixture checks. The browser suites use Playwright and Chromium with local requests intercepted. The print layout at `#print` uses 1060 × 1370 CSS pixels, zero page margins and background graphics enabled. Interactive tabs use `#52` through `#56`.

## Review notes

See the [model design](spillovers-opus.md), [visual checks](spillovers-cursor.md) and [option arithmetic](spillovers-bionic.md). The private workspace and offline reader use distinct builders. Distribute only the aggregate reader or PDF.
