# QuantLib scenarios for Sigil

The panel opens a precomputed QuantLib example when bundled. **Show browser example** calculates the same synthetic positions in TypeScript using the Black–Scholes–Merton formula. The browser example is the default when the bundle contains no report. The panel also accepts imported JSON from `research/offline/option_scenarios.py` and `price.py`. The legacy format includes rounded P&L for cash and one share but has neither put-only results nor Greeks.

## Build a private report

Use a disposable Python environment with the QuantLib 1.44 bindings used by the original study. The local C++ source ZIP is useful for reference but cannot satisfy a Python import by itself. From the integration root, with an empty output path, run the following commands in PowerShell.

```powershell
$venv = Join-Path $env:TEMP "sigil-quantlib"
python -m venv $venv
$py = Join-Path $venv "Scripts\python.exe"
& $py -m pip install -r research/quantlib_lab/requirements.txt
$report = Join-Path $env:TEMP "sigil-option-report.json"
& $py -B research/quantlib_lab/price.py web/src/components/OptionScenarios/example.json $report
```

Choose **Load QuantLib report** in the options panel and select the resulting JSON. For other dates or terms, download the example in the panel, edit a local copy and supply its path as the first argument. Each report needs a fresh filename. No broker, provider, model API or Sigil server is involved. Keep private position data and reports outside Git.

## Bundle the hypothetical example

To refresh the precomputed example, generate a report from the shipped `example.json` as above. Copy that report to `web/src/components/OptionScenarios/quantlib-example.json` before building the web app. The file ships with the app and must contain only the synthetic report or the JSON literal `null`. The workspace export records the selected source and pricing engine.

## Pricing assumptions

The default input mirrors the original December 15, 2026 synthetic case. The initial spot is $100, both strikes are fixed at $100 and $105, and expiry is January 14, 2027. Rates and implied volatility are percentages. Enter 4 for 4% and 50 for 50%. Spot shocks are relative percentages. Volatility shocks are additive percentage points. The default grid covers six spot levels and three IV levels one calendar day later. Both axes are in increasing order and include zero. Zero shocks can still change a mark because time passes.

| Position | Exposure per multiplier |
|---|---|
| Call | Buy one call at the lower strike |
| Put | Buy one put at the lower strike |
| Call spread | Buy the lower-strike call and sell the upper-strike call |
| Straddle | Buy one call and one put at the lower strike |

The QuantLib analytic European engine uses Black–Scholes–Merton with continuous flat rates and dividend yield, one flat implied volatility per scenario and Actual/365 Fixed. Dates apply literally without a calendar roll. The horizon must end before expiry. This ignores early exercise, discrete dividends, volatility skew, spreads, costs and funding. Each position starts with a different debit. The output gives dollar changes from theoretical entry marks and does not estimate probabilities.

Greeks include the multiplier. Delta measures the local dollar change per $1 spot move. Gamma measures the rate of change of delta per $1. Theta divides annual theta by 365. Vega and rho divide the one-unit derivatives by 100 to express a single volatility or interest-rate percentage point. The matrix reprices every scenario directly. The file records the QuantLib version, actual input parameters, valuation dates and SHA-256 of the original input bytes.

The legacy reader reconstructs the original grid from its rounded changes. The new pricer uses full-precision marks and includes both the initial and the shocked Greeks. Imported results rely on the supplied file. A displayed digest identifies input bytes but does not authenticate the person who ran the model.

Source reference [QuantLib upstream](https://github.com/lballabio/QuantLib/tree/884010f46995dd582bcf4d56e7cea6c9515891f4). The research dependency is separate from the main backend requirements.
