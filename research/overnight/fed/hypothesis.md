# FOMC decision follow-through

Declared before computing returns on this extract. The analyst has seen sample statements, the dates and a few prices at the endpoints of the historical files. This is an exploratory historical exercise.

Use all 32 scheduled meetings in 2022–25. Record each announced range from the majority decision and check it against the implementation note. Gemma's output is an extraction check and never an input to the return calculation.

Hypothesis: A hike is followed by a stronger USD versus EUR, GBP and JPY and weaker SPY. Reverse these signs for cuts. Abstain on holds. Combine 50% of the equity direction with 50% of an equal-weight average of the three currency directions. This signed arithmetic movement is a diagnostic. No tradable portfolio, funding, borrow, bid-ask spread, dividends paid on shorts or market depth are modeled. SPY is provider-adjusted.

Take each market's first observation strictly after the meeting date and compare it with that market's fifth later observation. Exclude the announcement window. Compare with the corresponding interval starting after a pseudo-event 14 calendar days earlier, signed with the subsequent actual decision strictly for retrospective context. Exclude overlapping event and placebo windows. Show mean, median, positive fraction and a leave-one-year-out range. Do not select a winner by instrument. Report 2022–23 and 2024–25 separately because the direction of rates changed.

The null benchmark is zero directional movement. The placebo is a retrospective comparison only. No market expectations or policy surprises are available. Snapshots may be revised, first receipts were not captured in real time, event counts are small and clustered, and ECB reference rates are informational. Keep this outside every scoring, execution and sizing path.
