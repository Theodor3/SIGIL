# Markets data and Fed replay

The December 24, 2026 snapshot has 54 instruments sharing one end date. It
describes completed observations in archived series. No price is executable,
no orders are generated, and later data revisions may change this history.

| Instruments | Count | Source and interpretation |
| --- | ---: | --- |
| Stocks and SPY | 37 | Adjusted IEX closes from the [paper panel](../paper_league/README.md). The 36 example companies were selected retrospectively. SPY is the benchmark and excluded from company counts. |
| USD pairs | 6 | [ECB euro reference rates](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip) for EUR, GBP, JPY, CAD, CHF and AUD. Each display unit is the quote currency per one base currency. |
| Commodity funds | 8 | USO and UNG use adjusted IEX closes. GLD, SLV, CPER, CORN, WEAT and DBA use Yahoo daily adjusted closes. Fund returns can diverge from spot prices due to fund structure, expenses and futures rolls. |
| Yields | 3 | [US Treasury daily par yields](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=2026) at two, ten and thirty years. Changes describe yield moves in basis points. They do not represent bond returns. |

## Reading the series

Every instrument includes 64 ordered dates and its own observation calendar.
The window starts September 25 for equities and commodity funds, September 28
for currencies and September 23 for Treasury yields. Weekends and holidays
can differ. No dates are interpolated. The US funds and stocks have identical
session dates. The reference rates and closes are sampled at different times.

- For stocks, funds and currencies, divide the final mark by the mark 1, 5,
  21 or 63 observations earlier. Subtract one, then multiply by 100. The trend
  divides each mark by the first mark and scales the result to 100.
- ECB rates use units of currency per euro. Divide the quote rate by the base
  rate, treating EUR as one. A positive USD/JPY move means the dollar gained
  against the yen. A positive EUR/USD move means the euro gained against USD.
- Each Treasury trend preserves the reported percentage yield. Subtract the
  earlier yield from the final yield and multiply by 100 for the change in
  basis points. Keep the scale separate from price returns.

## Fed decisions

Reuse all 32 [verified Fed decisions](../overnight/fed/README.md) in 2022–25.
For each, start with the first US close strictly after the decision date and
compare it with the close five sessions later. Apply the same rule independently
to ECB observations. This misses the announcement itself. Concurrent news,
changing market conditions and different observation times limit interpretation.

For consistency with the earlier long study, the entire US event panel uses
Yahoo adjusted closes. The energy basket is the arithmetic mean of signed COP,
CVX, OXY, SLB and XOM returns with equal starting weights. Take the absolute
value of the portfolio move only after averaging. All 96 FX moves reproduce
the published replay to six decimal places. SPY differences across the two
archived downloads are below 0.0001 percentage point in every window.

Matching both endpoint dates retains 12 holds and 15 rate changes. The five
mismatches are June 15, 2022, June 14, 2023, June 12 and December 18, 2024,
and June 18, 2025. Keep these records available so the effect of filtering
is visible. The median absolute energy basket move was 2.18% for holds and
1.19% for changes in the matched sample, versus 2.20% and 2.85% using all
32 events. The ordering reverses. This exploratory comparison estimates
neither a causal effect nor pre-meeting market expectations. No Kalshi quote
from a later date is used to label historical meetings.

## Offline reproduction

Use Node 22 or newer from the project root. The private inputs remain outside
Git. The generator checks each byte digest before parsing. For this edition
the input directory contains these files.

- `paper_panel.json` and `energy-iex.json` hold the adjusted IEX open/close
  pairs used for the paper competition and its energy comparison.
- `ix-long.json` holds the archived Yahoo open/close pairs used in
  [market regimes](../paper_league/regimes.md).
- `eurofxref-hist.csv` is the unmodified CSV inside the December 28 ECB
  archive. The zip SHA-256 is
  `94a5631a48939beac1bd4478b7982057fa4142902cd9ad2fbfe20ee5abca37bd`.
- `treasury.xml` is the US Treasury Atom feed of daily par yields for 2026.
- `GLD.json`, `SLV.json`, `CPER.json`, `CORN.json`, `WEAT.json` and
  `DBA.json` are archived Yahoo chart responses for each fund. The path
  is `/v8/finance/chart/{symbol}?period1=1780272000&period2=1798156800&interval=1d`
  on `query1.finance.yahoo.com`.

The repository supplies `web/src/data/fedEvents.json`. The output path must be
new. To include the exact private rebuild in the Node tests, set
`SIGIL_MARKET_INPUTS` to the same input directory. Without it the tests still
exercise the parser fixtures and reconcile every published chart and event.

```sh
node research/market_lab/markets.mjs INPUT_DIR NEW_OUTPUT.json
node --test research/market_lab/markets.test.mjs
```

The checked dashboard data is `web/src/components/Markets/markets.json`.
Only derived price series and the public yield levels enter the dashboard.
No raw price archives or account data are needed in the browser.
