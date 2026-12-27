# Market relationships

Open Studies and search for **Market relationships across 741 pairs**. The registered study at `/experiments/MARKET-LEAD-LAG-001` reports a negative result from 39 tickers. Switch the distribution chart between pair counts and percentages. The record preserves the reviewed findings and the chart uses only aggregates from `web/src/components/Relationships/study.json`.

**Open the lead-lag scanner** takes you to `/experiments/relationships`. The tool opens with a separate five-ETF adjusted-close file. The standalone edition can also embed a private price panel. Imported prices stay in memory. Neither page writes scores, changes allocations or calls the execution service.

## Reading the graphs

- Select a focus and comparison ticker. Switch between correlation and sample covariance. Each matrix cell and chart point uses the same 30, 90 or 252 rows. Selecting a cell changes the pair. The date slider changes the rolling chart and matrix only. The matrix preview includes the selected pair and up to four peers by absolute same-session correlation. Expand to see every pair.
- Each row of prices produces a simple daily percent return relative to the previous row. A value of 1 means 1%. Sample covariance divides the centered cross product sum by n − 1. The units are squared percentage points. Undefined correlations stay blank. The equal-weight daily standard deviation is the square root of the sum of all covariance entries divided by the squared ticker count.
- The scanner uses the entire archive independently of the on-screen matrix date. It searches ±5, ±20, ±60 or ±90 supplied sessions. It limits the choices to leave at least 12 later pairs at the longest delay. The default is ±20 where at least 80 returns are held out and ±5 otherwise.
- For lag k, compare focus[t] and peer[t+k]. The arrow always goes from the earlier observation to the later one. The sign of the correlation is separate. A delay of 7 compares two daily returns seven sessions apart. It does not measure a cumulative seven-day return.
- Split the return rows at floor(0.70 × n). Both legs must be inside the same segment. Choose the largest absolute nonzero-lag Pearson r per peer only on the earlier data. Ties within 1e-12 favor shorter delays, then positive lags. Score that choice once in the later segment and compare with same-session r. The map selects its same-day peers using training r too. Every later result is exploratory once viewed.
- The scatterplot draws one point per measurable unordered pair, using the earlier input column as the focus for tie-breaking. Its horizontal and vertical coordinates are the signed training and later correlations. The two medians use absolute values. Green points keep the same sign and orange points reverse. Pairs with zero or missing direction are counted separately.
- For the current focus, hold all training picks fixed. Rotate the focus series within the later period by a common offset across peers. Exclude offsets at circular distance at most the search range from zero. Use at most 199 evenly spaced eligible shifts. Take the nearest-rank 95th percentile of the maximum absolute later correlation across selected peers for each rotation. Require a matching sign and a strictly higher magnitude. The benchmark is unavailable if fewer than 39 rotations exist or a selected comparison lacks a required correlation.
- This shift check preserves most of the ordering except at the circular seam. It covers one focus and one range. It cannot correct for repeated searches across settings, survivorship, price revisions, volatility shifts or a reused holdout. A timing association alone gives no evidence of net trading profits. No orders, fills or trading costs are simulated.

## Reproducing the December 27 local review

Use Node 26 and the installed frontend dependencies. From `web/`, run the following commands. Supply existing external folders and new output names. The archive root contains `long/raw/` for SPY and 36 stocks and `feeds/` for CORN and DBA. Those two are fund proxies. Raw files and the resulting private panel stay outside Git.

```powershell
node scripts/pack-relationship-panel.mjs $archive "$out/equities.json"
node scripts/summarize-relationships.mjs "$out/equities.json" --check
node scripts/build-relationships.mjs "$out/Sigil-Relationships.html" "$out/equities.json"
npm run studies:catalog:test
node --test tests/relationship*.test.mjs tests/pack-relationship-panel.test.mjs tests/directory.test.mjs
node tests/relationships.browser.mjs "$out/Sigil-Relationships.html"
npm run build -- --outDir "$out/frontend"
node tests/relationship-route.browser.mjs "$out/frontend"
```

The HTML builder can omit the final panel argument for an ETF-only viewer. The standalone browser test expects the 39-symbol archive. When Playwright is installed externally, set `SIGIL_PLAYWRIGHT_MODULE` to its absolute index.mjs and `SIGIL_CHROMIUM_EXECUTABLE` to the installed Chromium executable. Both tests use offline headless browsers. The integrated test serves bundled files from memory with a simulated login and socket.

The import accepts a Sigil tape or an object containing a rows array with ascending ISO dates and identical ticker columns of positive adjusted closes. Supply 2–50 instruments and 61–6,000 aligned closes. Internal missing prices, mismatched archive calendars and calendar gaps above four days fail validation. Three or more consecutive flat returns generate a warning. Genuine unchanged closes can occur. A shared missing date or a short stale interval can escape detection.

## Recorded results

The private Yahoo Finance archive contains 2,301 matched closes from December 22, 2016 to February 19, 2026. The import reproduced 89,700 daily returns. The 39-symbol basket uses retrospective membership. Dates agree between the source files. The exchange calendar and historical availability of adjustments were not verified independently.

The ±20 scan searched 29,640 signed delays across 741 unique pairs. It used 1,610 earlier sessions through May 18, 2023 and 690 later sessions starting May 19, 2023. Median absolute r fell from 0.118675 to 0.030471. Of the pairs, 393 retained sign and 348 flipped. XOM led CVX by seven sessions in the training pick, with r of +0.145016. Later r was −0.042009, compared with +0.810943 on the same day. None of the 38 XOM picks cleared the 0.124905 shift threshold. These results do not support promoting the example to stock rankings.

An independent calculation reproduced the aggregate and XOM findings. The aggregate check compares the chart against the frozen price panel. The catalog tests preserve the 50 previous records and check consistency of the new study. Integrated browser tests visit the study, change chart units, then open the five-ETF scanner. The standalone scanner tests use the private archive, ETF switch and synthetic imports.

## Review record

- Claude Opus 5.5 Medium suggested shifted maxima, stale price checks and unique directional labels. The implemented diagnostic fixes training choices and shifts only held-out focus returns. It does not attempt a global significance claim.
- Cursor Grok 4.7 High proposed swapped-series, missing-evidence and mobile highlighting checks. Its example reversed the arrow. The regression test uses B[t+5] derived from A[t], then verifies both focus orders.
- Bionic's local Gemma model ran on CPU. It correctly identified delays +3 and −5, and the earliest allowed focus index of 82 for lag −2 when the later period starts at index 80. These cases informed the independent tests.

No backend, real networked dashboard session, live socket, broker, production deployment or order path was used for validation.
