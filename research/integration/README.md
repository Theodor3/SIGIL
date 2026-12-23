# Connect archived prices to Stock Ideas and Saved rankings

This adapter reads the same local Yahoo chart receipts as `research/overnight/equity_snapshot.py`. It accepts an explicit roster of up to 500 stocks. It never contacts a provider. Keep receipts and output files in a private folder outside the checkout.

## Reproduce the December 21, 2026 price panel

Run from the integration checkout using Node 26.7 or later. Omitting `--output` runs the checks in memory.

```powershell
$archive = Join-Path $HOME 'Documents\Codex\2026-12-22\new-chat\work\equities'
node research/integration/build-tape.mjs --raw "$archive\raw" --roster "$archive\snapshot.json" --as-of 2026-12-21
node --test research/integration/build-tape.test.mjs
```

On December 22 the converter reproduced all **9,108 bars** and receipt fields for the 36 stocks in the original file. The dates ran from December 18, 2025 through December 21, 2026. The other archived chart set in `work\long\raw` contains the same 36 stocks and SPY. It produced another 253-session window ending February 19, 2026. These are overlapping samples. They do not establish historical roster membership, historical first receipt or investment performance. The 55-symbol regression case is **synthetic**.

## Build a panel from a saved ranking

Export a saved page from Studies → Saved rankings. Use a run's original identifier. For example, with a private archive in `$archive` and an exported page at `$page`, run the following command after setting `$run` and `$lastDate`.

```powershell
node research/integration/build-tape.mjs --raw "$archive\raw" --roster $page --run-id $run --as-of $lastDate --output "$archive\prices-for-run.json"
```

Choose a new output filename each time. Import it once from Stock ideas → Equity returns or Saved rankings → Load prices. The app shares this panel within the current tab. Verify the omitted list and which saved peers have usable prices before interpreting comparisons.

The roster can also be a JSON array of `{ "ticker": "ABC", "sector": "Industrials" }` objects or a complete prior price file. A saved run supplies all its scored symbols, including those marked ineligible. The price adapter does not change the eligibility decision. Each roster symbol needs its original sector label. SPY provides the calendar and must stay outside the equity roster.

## Receipt contract and exclusions

For each symbol including SPY, the archive holds `SYMBOL.json` with the original response bytes and `SYMBOL.receipt` containing `sourceUrl`, `receivedUtc`, `size` in bytes and `sha256`. The source must match the daily chart request for that symbol using either `range=2y` or the original `period1` and `period2` bounds. Inputs must be USD equities in New York market time. The benchmark must be an ETF.

- The cutoff must exactly match a complete SPY day, with 252 prior SPY dates. A missing bar never becomes a zero return. A SPY calendar is a useful comparison and still needs independent exchange-calendar verification for trading research.
- Both files absent or incomplete daily prices place a ticker in `omitted`. A partial receipt pair, hash mismatch, wrong symbol, repeated date or malformed archive stops the build. No rows are returned if no symbol has sufficient coverage.
- The receipt date must be later than the last selected session, and no later than the actual build time. A receipt from today records a historical download. It cannot show how a prior day's market data looked at decision time.
- Each panel preserves the roster file hash and SPY receipt fields alongside the equity receipts. The active web app's own validators check the saved run and price panel. A modified receipt and matching raw bytes would still need independent attestation.
- Adding names requires their own authorized receipt pairs and a larger roster. No collector, scheduler, subscription, trading code or deployment was added.
