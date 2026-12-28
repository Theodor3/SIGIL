# Chart and interaction review

Cursor reviewed the proposed views and failure cases on Dev Board card ad476ffbf6ad. The dashboard and offline reader share the same rendering components.

- Show the zero line, signed error reductions, explicit uncertainty intervals and text when an interval includes zero.
- Keep the denominators visible. The unshifted comparison has 690 pairs. The seven-session comparison has 683. The plot counts observations outside the displayed range and computes correlation from all pairs.
- Label periods with sparse shock dates. Distinguish missing sales coverage from measured zero coverage. Keep missing and invalid option quotes out of the measured changes and show their counts by issuer.
- Exercise stock selection, adjustment mode, date range, industry selection, randomization view and issuer selection in both the embedded and standalone versions. Check the signed values, table widths and print pagination.

The scenarios are in `web/tests/spillovers.browser.mjs`. All requests use local fixtures with browser networking disabled.
