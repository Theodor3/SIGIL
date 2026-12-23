# Sector momentum audit

December 22, 2026. Secondary diagnostics fixed before this audit ran. The primary test is in sector-risk-protocol.md. We already know the primary results. These sensitivity checks cannot rescue a failed rule.

First reproduce all 756 arm and offset cells, both annualized growth and drawdown, using 365.25 days per year, a 1e-10 absolute tolerance, the saved 42-session overlap and the final common adjustment ratio. Check the six panels, exact date windows and primary pass decision. No input should come from the original implementation.

Then run seven separate exclusions. Remove MSFT and NVDA together as one test. For each of the six sectors, start again with all 36 stocks and remove the entire sector. Keep all 120 cycles, all 21 starts, the original dates and 10 bp costs. Rebuild ranks and sector means on the remaining names, retaining six picks. Compare sector only and combined with the ordinary six-name momentum strategy on the same remaining names. Report strictly positive annualized gaps and the median paired annualized gap in percentage points. A tie is not a win. Do not select the most favorable exclusion as a strategy.

All starts share much of their price history. No inference, production change or trading decision follows from the exercise.

## Audit results

All 74 receipts matched archived bytes. All 126 starting and ending date pairs matched. The largest absolute difference across 1,512 independently computed growth and drawdown values was 1.95 × 10⁻¹⁵ in fractional units. The combined model failed its primary rule.

| Excluded | Stocks | Sector wins / 21 | Sector gap (pp) | Combined wins / 21 | Combined gap (pp) |
| --- | ---: | ---: | ---: | ---: | ---: |
| None | 36 | 17 | +2.56 | 4 | −2.08 |
| Microsoft and Nvidia | 34 | 17 | +1.16 | 7 | −0.43 |
| Consumer | 30 | 16 | +1.62 | 9 | −0.33 |
| Energy | 31 | 21 | +2.73 | 7 | −0.91 |
| Financials | 30 | 15 | +1.02 | 3 | −2.45 |
| Health care | 30 | 17 | +2.44 | 4 | −2.33 |
| Industrials | 31 | 16 | +1.93 | 2 | −2.98 |
| Technology | 28 | 5 | −1.57 | 1 | −2.90 |

The sector adjustment alone kept a positive median gap when removing the two companies. Removing all eight technology names reversed the result. Both the strategy and its comparator select different stocks under each exclusion. This sensitivity cannot isolate anyone's contribution. The combined method had a negative median gap in every exclusion.

Run the following from the integration checkout. This reads the local receipts and compares them with the stored app report. No provider connection or application startup is needed.

~~~powershell
node research/integration/sector-audit.mjs "$HOME\Documents\Codex\2026-12-22\new-chat\work"
~~~

The JSON in this folder contains the full precision aggregate output. The calculation does not import the primary sector model or its data loader.
