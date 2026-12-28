# Five paper rules on one clock

Design recorded 2026-12-28 before calculating replay results. The earlier Sigil studies had already examined these instruments and Fed meetings. These are historical simulations, including the later comparison, with no historical membership guarantee.

## Predictions to test

Each rule selects one US instrument it expects to beat an equal-weight mix of COP, CVX, OXY, SLB, XOM, SPY, USO and UNG. All ties resolve in that order. Scores are observable at the US close. Model-free deterministic rules make no requests to any broker, provider or language model.

* Consensus follows the highest 21-session return. It is a proxy for price leadership.
* Contrarian expects the lowest 21-session return to reverse.
* Macro chooses the stronger of USO and UNG by 21-session return when both the winner and EUR/USD are rising. Otherwise pick SPY. Use the most recent ECB observation strictly before the US decision date and compare with 20 ECB observations earlier.
* Transmission predicts relative returns for the five energy firms using the previous five sessions of USO and UNG percentage returns less SPY. Multiply each by its coefficient from a joint least-squares regression with intercept of stock minus SPY daily returns on fund minus SPY daily returns over 126 sessions ending immediately before that five-session window. Pick the largest combined contribution. No intercept in the score.
* Adaptive follows the rule with the highest mean return on its last 12 completed rounds of the same schedule. Require at least four completions or use Consensus. Only exits strictly before the decision day can enter training. Use gross returns because the stake, benchmark and per-side fee are common to all rules, so the ranking by arithmetic net excess is identical.

## Simulated entry, exit and costs

Start each rule and the matched control with $10,000. Place 25% of each account including buy costs at the next adjusted open in fractional units. Hold 75% in zero-yield cash. The control splits the same budget equally across eight names. Sell at the fifth subsequent open. Every signal expires completely, including repeat picks. Charge 10 basis points of traded value on each side for estimated spread, fees and slippage together. Repeat at 0 and 25 basis points. Decisions are independent of portfolio value. When an exit and a new entry coincide, size the new allocation against the balance immediately after liquidation, using that opening mark for both. Real fills could differ. Mark drawdown only at completed exits.

**Five-session schedule.** Start at the first archived US close of 2022. Step by five US sessions. Keep completed rounds through the archived close. **Fed schedule.** Use all 32 scheduled decisions from Sigil's 2022–25 file, including holds. Enter only after the decision, and retain cash between rounds. Forecasts target follow-through, not the immediate reaction. The schedules overlap and should never be added. Split by decision dates before and from January 2024. Each split resets capital but carries strictly earlier model history. Recompute summaries for each fee scenario. The first objective is net percentage-point excess versus matched equal weights. Secondary checks cover frequency of outperformance, exit drawdowns, gross winners erased by trading friction and changes across periods. No parameter tuning or automatic promotion.

A closed round automatically receives a review including decision inputs, one-session direction, missed best alternative, net outcome, fees, benchmark, and diagnosis. The best alternative is visible only with hindsight. This lab has no persistent scheduler or control over the original competition.

## Follow-up timing check

After looking at the main comparison, repeat the five-session test with each of the five possible starting sessions. Each schedule grows its own adaptive history. For each period retain the same number of completed rounds at every offset by trimming the end of longer series. Count the shifts on which the selected rule beat equal weights and show the range of cumulative excess returns. These five samples heavily overlap and do not provide independent replication. No offset is selected for the primary ranking.

## Follow-up check on Adaptive

After seeing the main results, freeze the Adaptive selector as of January 1, 2024. Rank the four underlying rules once using the last 12 rounds with exits strictly before that date. Keep the winning rule unchanged for all later decisions. The selected rule still updates its instrument each round. The comparison uses the corresponding 2024 onward balance, identical initial capital, costs and timing. Each schedule has its own selector. A late December decision exiting in January cannot enter this ranking.

On the regular schedule, the fixed choice was Macro through the December 22, 2023 exit. At 10 bp per side, Adaptive returned −2.75% versus −9.17% for Macro, a +6.42 point advantage. The equal basket returned +0.54%. On Fed dates, the fixed choice was Transmission through December 21. Adaptive returned −4.91% versus −4.83%, a −0.08 point difference. This comparison depends on the split and is exploratory.

## Results of the first replay

Percentages are cumulative net changes of whole accounts, including cash. Both sides pay 10 bp. Decisions from 2022–23 and from January 2024 are shown separately for the regular five-session schedule.

| Method | Regular, 249 rounds | 2022–23 | 2024 onward | Fed only, 32 rounds |
| --- | ---: | ---: | ---: | ---: |
| Consensus | −23.97% | −23.06% | −1.18% | −17.12% |
| Contrarian | −8.20% | −8.85% | +0.72% | −3.49% |
| Macro | −18.47% | −10.24% | −9.17% | −11.42% |
| Transmission | +3.78% | +14.38% | −9.26% | −5.80% |
| Adaptive | +4.28% | +7.23% | −2.75% | −12.41% |
| Equal basket | +5.34% | +4.77% | +0.54% | −6.49% |

No regular method beat the benchmark over the full sample at any tested cost. Adaptive trailed on all five starts after matching 248 rounds per schedule. Transmission beat the basket on three starts but its gap at 10 bp ranged from −12.40 to +15.90 percentage points. All five methods lost money in the Fed-only replay. Neither historical leaderboard justifies changing the current paper contest.

## Reproduction and limits

Run from the project root using Node 22 or later. The generator writes only to a new output. The optional fifth file adds Kalshi quote context after positions have been chosen. The published example includes it.

```sh
node research/market_lab/books/simulate.mjs ix-long.json ecb.csv web/src/data/fedEvents.json new-books.json signals.json
node --test research/market_lab/books/simulate.test.mjs
```

The generated `hashes` array records SHA-256 hashes of input bytes in this order.

1. The [energy archive](../../paper_league/regimes.md) private Yahoo adjusted daily panel, 4,271 aligned sessions through December 24, 2026. Trading bars are [open, close].
2. ECB CSV from the [cross-market study](../../overnight/README.md), EUR/USD through December 21, 2026. Its reference values cannot be treated as fills.
3. [Fed meeting archive](../../../web/src/data/fedEvents.json), used only for dates, with each original source recorded there.
4. The adjacent Kalshi study's derived private signals file, with cut and raise estimates for eligible two-sided midpoints. The last hourly bar must end 24 to 30 hours before the decision. A missing direction remains unquoted. The odds are annotations only.

To also verify the full regeneration, set `SIGIL_BOOK_INPUT` to a private input directory containing all four files named above and run the tests again. Compare the digest when updating an archive. Re-run with new bars only after checking trading calendars, split adjustments and timestamp conventions. The fixed release tests pin the original 249-round count.

Account summaries use unrounded returns. In each review, the pre-cost move covers the chosen instrument only. Net percentage moves cover the entire account. The displayed net return series uses ten decimal places for dollar reconstruction. Input diagnostics use five. The automatic diagnosis reports the first applicable category, including gains erased by costs or a reversal after day one. A higher return than the basket counts as a win against it even if both lost money. A single comparison cannot tell us whether a rule has predictive value.

The test is exploratory. Five energy firms were selected with hindsight, and both funds track commodity futures imperfectly. The benchmark shares the same forced expiration and associated costs. It is not a passive buy-and-hold account. Real-world friction can differ sharply by instrument and date. Adjusted prices can be revised. These data are insufficient to test immediate Fed reactions, FX execution, liquidity, or a forecast based on the Kalshi quotes.
