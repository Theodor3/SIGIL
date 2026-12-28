# Model review for Studies 52–56

Claude Opus 5.5 reviewed the design as text on Dev Board card a7673a091eae. The review did not include the private source files.

- Compare the magnitude model with an exponential forecast. We added a fixed decay of 0.94 as an exploratory check and kept the loss comparison against it. The regression won on half of the 36 names.
- Show shock dates separately from individual stocks. We show the 35 dates, expose the 1 / 14 / 20 split, and report the range after dropping each shock date. The suggested random-date placebo remains a possible follow-up. The reported interval resamples blocks of dates.
- Preserve useful structure under a network shuffle. Each randomized supplier row has the same coverage, degree and set of weights. Buyer totals can change. The shuffle tests sensitivity to identity within the specified proxy universe.
- The seven-session display pairs one daily return with another daily return seven sessions later. It does not use seven-day cumulative returns. We report no significance claim.
- Withhold the implied-volatility comparison without synchronized data and matched forecasts. The archive supports a description of quote changes.

Checks live in `research/relationships_next/test_moves.py`, `test_links.py` and `test_options.py`.
