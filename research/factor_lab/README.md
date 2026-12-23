# DuckDB research for Sigil agents

The working integration branch is `codex/integrate-sigil-20261222`, based on `0654c68`. Its parent `672e67a` descends from the documented company baseline `794ee62`. Keep these changes separate from account state and production jobs.

Open **Studies → Factor comparison** in Sigil. The comparison sits inside the existing four-sleeve ETF strategy. **Studies → Corn planting map** opens the state layer inside the existing spatial study. Both features work in the app and its private HTML build. The study catalog remains at 50.

## Query the local database now

Run these examples in PowerShell from the integration root. The ready-to-use Windows runtime is DuckDB 1.4.4 for Python 3.12. In a different environment install `requirements.txt` in an isolated research environment and use that interpreter.

```powershell
$lab = 'C:\workspace\SigilLab\2026-12-22\DuckDB-Research'
$python = Join-Path $HOME '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
$env:PYTHONPATH = Join-Path $lab 'runtime'
$db = Join-Path $lab 'build-02\sigil-research.duckdb'
& $python -B research/factor_lab/query.py $db --study corn
& $python -B research/factor_lab/query.py $db --lookup momentum
& $python -B research/factor_lab/query.py $db --period full --series active --cost 10 --limit 8
& $python -B research/factor_lab/query.py $db --period recent --cost 25 --factor CustomerMomentum
```

The query tool opens a read-only connection with external access disabled and emits JSON. Agents can also open the database read-only using DuckDB. No persistent service is necessary. The builder reuses the actual TypeScript evaluator through Node. It does not import the Sigil backend, access a trading database or connect to brokers. Do not move the generated database, source snapshots or raw price files into Git.

| Table or view | Use |
|---|---|
| studies, study_summary | Search all 50 study records and next actions, grouped by type and status |
| factors, factor_returns | 212 published factor portfolios, 1,200 calendar month ends from January 1926 to December 2025, 175,529 observed returns and explicit nulls |
| equity, monthly | Original daily equity series for both periods and costs, and their completed monthly returns |
| aligned | Exact matches on the last supplied trading date, with factor return in percent and the strategy minus fixed mix gap in percentage points |
| factor_overlap | Matched count, dates and three Pearson correlations by cost, period and factor |
| provenance | SHA-256 digests for the two OSAP inputs, Sigil catalog content and existing five-ETF archive |

## Rebuild offline

The local input folder holds [PredictorLSretWide.parquet](https://huggingface.co/datasets/OpenSourceAP/CrossSection/resolve/Data-Release-2026.10/Portfolios/Full%20Sets%20OP/PredictorLSretWide.parquet) and [SignalDoc.csv](https://huggingface.co/datasets/OpenSourceAP/CrossSection/resolve/Data-Release-2026.10/SignalDoc.csv). The builder verifies both against pinned hashes. Use Node 26 and a fresh output directory outside the checkout.

```powershell
$out = Join-Path $lab 'recheck'
& $python -B research/factor_lab/build.py "$lab\inputs" $out
$env:SIGIL_FACTOR_PARITY = Join-Path $out 'factorParity.json'
node --test web/tests/factor-comparison.test.mjs
Get-FileHash "$out\factorPanel.json", web/src/data/factorPanel.json
```

Only the factor slice belongs in the web bundle. The packaged projection has SHA-256 `192782546ea1b25c5e60594cba4906e9e76d4f9e7fad2668de893f432f36b664`. It contains 99 dates, factor metadata and returns rounded to nine decimal places. A new input release requires a reviewed update to hashes, date bounds and tests. Never overwrite the database readers are using.

## Interpretation and checks

Full history gives 99 returns from October 2017 through December 2025. The 2023 start gives 35 from February 2023. The opening partial month is the anchor and the final unconfirmed month is excluded. A factor must have at least 24 matched months and nonzero variance. Nulls stay missing. The 10 and 25 basis point costs apply per side to the ETF strategies, not to the academic factors. The matched-month file is an analysis of the existing strategy and cannot validate other time horizons.

The 207 eligible full-history and 200 recent factors at two costs give 814 cases. All three correlations per case matched the browser implementation within 1e-7. At 10 basis points the full-period gap has a correlation of +0.390 with CustomerMomentum and −0.452 with the Beta portfolio. These are exploratory relationships after screening many portfolios. Do not infer causation, expected returns or permission to trade. A useful next test is to fix the comparison set before using new dates, then check incremental performance net of costs.

Data by Andrew Y. Chen and Tom Zimmermann, [Open Source Cross-Sectional Asset Pricing](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3604626), 2022. [OSAP October 2026](https://huggingface.co/datasets/OpenSourceAP/CrossSection), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Converted, filtered and rounded here. The authors do not endorse this work.

See [chart source and licenses](../../docs/CHARTS.md), [PMTiles build](../atlas/README.md) and [browser verification](../../web/offline/check-factor-map.mjs). The verified private HTML is in `$lab\preview03\Sigil.html`. Run `node web/offline/check-factor-map.mjs "$lab\preview03\Sigil.html"` with Playwright and Chromium configured as for the main offline checker.

The source archive set is in `C:\workspace\SigilLab\2026-12-15\sources`. DuckDB runs from the release wheel. The chart uses compiled Lightweight Charts plus fancy-canvas. PMTiles supplies the archive reader and writer. MapLibre and deck.gl supply state boundaries and codes. The [agent workspace guide](../workspace/README.md) covers the newer optional integrations, file formats and `--desk` exports. The earlier verification notes and private HTML above refer to the original factor and map release only.
