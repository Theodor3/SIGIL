# Follow-up to Study 51

Analysis plan, 27 December 2026. These are retrospective research questions. The basket and the 690 later sessions were already inspected in Study 51. The volatility comparison and the Exxon / Chevron example have been explored previously. No result here constitutes a fresh forward test.

## Fixed design

Use the private aligned panel prepared for Study 51. On 36 stocks take 2,300 simple daily percentage returns and split at 1,610 through 18 May 2023. Fit on the earlier block only. A prediction for session t may use returns through t minus one. Evaluate the later 690 sessions through 19 February 2026. Show all three consecutive 230-session periods where applicable. Freeze the split, transformations and mappings before inspecting additional outcomes. Leave publishing and trading settings untouched.

- **52** Fit a linear regression for the next absolute return and a separate one for signed return. Scale by training mean absolute return per stock. Compare a constant, own signed last return and trailing mean absolute moves over 1, 5 and 22 days, the same with SPY, then other-stock magnitude averages excluding self. Report percentage reductions in normalized mean squared error. Preserve negative results.
- **53** For XOM and CVX compare contemporaneous and seven-session correlations using raw returns, market residuals, then residuals against SPY and an equal-weight COP, OXY and SLB proxy. Regress on earlier data only. Pair within the later block. Same-day controls are descriptive.
- **54** Compare the rate of a next-day absolute move above its stock's training 90th percentile after a prior broad shock versus all other observations. The shock requires a training upper-decile average standardized move among the other 35 names. Count dates separately and check Brier scores when adding the flag to own and SPY history.
- **55** Compare lagged own and SPY returns with an additional customer basket fixed by archived BEA flow weights. Exclude same-sector links. Use 199 randomized assignments as a placebo. Disclose sales coverage and vintage limitations even for favorable outcomes.
- **56** Start with the existing four-event issuer archive. Require synchronized data and comparable horizons for any implied-volatility or execution claim. For a separate descriptive check, screen calls and puts on first-day two-sided quotes at identical strike and expiry. Count attrition before comparing midpoint changes with buying both asks and marking both to later bids. A spread calculation alone cannot establish a fill.

For uncertainty resample whole dates in 20-session blocks across the basket. Treat the fitted models as fixed. The intervals cannot account for prior use of the period or for selection of the surviving stocks. The source archives stay outside the public report.

## Changes after the initial plan

The 0.94 exponential average of absolute returns and the check that drops one shock date at a time were added after the initial design. Both are exploratory sensitivity checks. The exponential average updates after each close. There was no search for a better decay rate.

Only Studies 52–55 use the equity panel. Study 56 uses four separate three-session windows in April and May 2025. None of its issuers are in the 36-stock forecast universe. No forecast was copied across tickers or horizons.

See [the research notes](../../docs/spillovers.md) for the results, archive requirements and offline reproduction steps.
