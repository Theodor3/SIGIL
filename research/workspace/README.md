# Sigil research tables for agents

Use **Studies → Research workspace** for the monthly factor panel. Four study views also export tables. An agent can generate the same files locally without starting the app. No step here requires a broker account.

| Study | What goes into the workspace | Runtime for creating new inputs |
| --- | --- | --- |
| Factor comparison | Current mode, cost, dates, matched months and signed correlations | [DuckDB](../factor_lab/README.md) for the local database. The web view uses the bundled projection and Lightweight Charts. |
| Fund holdings | Changes between two public N-PORT reports, including both availability dates | [EdgarTools and OpenBB Core](../filing_sources/README.md) for additional reports. The included IVV example works without these packages. |
| Options scenarios | Every position at each price and volatility, with gross USD changes and available Greeks | [QuantLib](../quantlib_lab/README.md) in a separate Python environment. Results are hypothetical. |
| Corn planting map | Site counts and shares across 18 states, historical planting gaps | [DuckDB Spatial or Python](../spatial_layers/README.md). Boundaries and codes use MapLibre and deck.gl data. Tippecanoe optionally writes a vector PMTiles archive. |

## Local handoff

On the Windows workstation, open **Start-Perspective.cmd** in this folder for the local viewer or **Start-Dev-Board.cmd** for a read-only view of the shared task ledger. Close the corresponding terminal to end either session. Both scripts run on loopback. Neither starts a broker, the legacy Swarm or a model provider.

The installed Python 3.12 environment and the portable Perspective assets live under `C:/workspace/SigilLab/2026-12-22/Agent-Tools`. The `tables` directory contains four current exports. Use `ivv-openbb.desk.json` for 507 IVV share classes, `options.desk.json` for 72 hypothetical position and scenario combinations, `history.desk.json` for 20,988 monthly observations including missing values, and `ranked.desk.json` for 207 full-period correlations at 10 basis points per side. The original `ivv.desk.json` predates the SDK import.

Use these PowerShell commands from the checkout root. The wrapper selects the dedicated Python environment, source archive directory, DuckDB database, and matching signed Spatial extension. Set SIGIL_TOOLS_HOME or SIGIL_SOURCES to relocate the installation or the map source archives. Pass new output paths for generated data.

```powershell
$tools = '.\\research\\workspace\\sigil-tools.cmd'
& $tools factors --limit 20
& $tools price web/src/components/OptionScenarios/example.json "$HOME/Downloads/prices.json"
& $tools filings "$HOME/SigilPrivate/manifest.json" "$HOME/SigilPrivate/panel.json"
& $tools sites --sites "$HOME/SigilPrivate/sites.csv" --as-of 2026-12-22T00:00:00Z --out "$HOME/SigilPrivate/layer"
& $tools export "$HOME/SigilPrivate/layer/state-exposure.json" "$HOME/SigilPrivate/sites.desk.json"
```

Use `viewer --open` to open Perspective or `finos` to serve only the four published example tables. Supply explicit file paths to `finos` to use a different set. FINOS Workspace and the optional Tippecanoe executable are separate installations. Files dropped into Perspective stay in browser memory.

For a fresh Windows x64 Python 3.12 environment, the downloaded wheels are in the installation's `wheels` folder. Use its Python interpreter to run `-m pip install --no-index --find-links <wheel-folder> --require-hashes -r research/workspace/windows-py312.lock`. The lock records the specific local wheel bytes. The browser assets use the [offline packaging instructions](perspective/README.md), with `--examples <tables-folder>` for the four public tables.

## Agent commands

Run from the checkout root using Node 26. Choose new filenames outside the repository. The two bundled data exports use no npm packages. Report conversion reads the same public fields as the browser. An existing file is never replaced.

```powershell
$dir = Join-Path $HOME 'SigilPrivate'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
node web/scripts/export-workspace.mjs --ivv "$dir/ivv.desk.json"
node web/scripts/export-workspace.mjs --history "$dir/history.desk.json"
```

For reports from the workflows linked above, supply the corresponding generated JSON as the first argument. Use the priced report for options and the summary for sites. The UI can also export a filtered set of holdings or filtered factor matches.

```powershell
node web/scripts/export-workspace.mjs "$dir/panel.json" "$dir/fund.desk.json"
node web/scripts/export-workspace.mjs "$dir/option-report.json" "$dir/options.desk.json"
node web/scripts/export-workspace.mjs "$dir/state-exposure.json" "$dir/sites.desk.json"
```

For the existing local DuckDB research database, the following command ranks eligible factors against the return gap between the trend strategy and the fixed mix. Change the series to `trend` or `fixed` to isolate a strategy. The console returns a small file receipt after writing. Other flags on the query tool keep their previous behavior.

```powershell
$lab = 'C:/workspace/SigilLab/2026-12-22/DuckDB-Research'
$py = Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
$env:PYTHONPATH = Join-Path $lab 'runtime'
& $py -B research/factor_lab/query.py "$lab/build-02/sigil-research.duckdb" --period full --series active --cost 10 --limit 212 --desk "$dir/ranked.desk.json"
```

The JSON envelope has `schema` set to `sigil.desk.v1`, a `kind` of `factors`, `holdings`, `options` or `sites`, a title, a description and a rows array. Each row contains flat fields. Preserve null values. Monthly history has ReturnPct. Ranked tables have Correlation and AbsoluteR. The smallest factor sample is 24 months. A selected high correlation is exploratory. It does not establish a profitable signal.

## Perspective

The optional local viewer is a separate [Perspective](https://github.com/perspective-dev/perspective) 5.13.0 Vite project. It loads its worker and WebAssembly from the local installation. Installing the npm packages requires registry access or a populated package cache. It leaves Sigil's frontend dependencies alone.

```powershell
Set-Location research/workspace/perspective
npm install
npm start
```

Open [the local viewer](http://127.0.0.1:5178) and select a desk export. **Rows** restores the individual observations. The pivot button uses the selected dataset. Open the chart controls to change the layout.

- Monthly history shows arithmetic mean monthly percent returns by category and factor. It does not compound them.
- Ranked factors show mean signed and absolute correlations for the selected sample.
- Holdings sum weights by status and issuer. An issuer may have multiple classes.
- Options group by position and spot, with one column per exit volatility. Subtotals are unweighted scenario averages. The grid assigns no probabilities.
- State totals show site counts and shares of matched sites. The planting gap subtotal is a simple state mean. The map displays the separate site-weighted measure.

## FINOS Workspace

[Start the local connector](FINOS.md) with explicit desk files. It uses the Python standard library and implements the HTML widget and raw agent response formats in the FINOS reference backend. For example, start a two-table session from the checkout root.

```powershell
python research/workspace/finos.py "$dir/ivv.desk.json" "$dir/ranked.desk.json"
```

A local agent can request [the widget catalog](http://127.0.0.1:5050/widgets.json) and use the declared endpoints with `?raw=true`. The separate FINOS service must be able to reach the connector's loopback address. A container's own localhost usually differs from the host's. This connector does not expose a LAN listener or configure a FINOS deployment. Keep private desk files out of shared folders.

## Source and scope

The upstream source archives are under `C:/workspace/SigilLab/2026-12-15/sources`. The optional runtimes are separate from those source archives. The browser and agent projections share [deskTables.ts](../../web/src/lib/deskTables.ts). The app never starts a server or sends exports automatically. Only the aggregate state fields leave the map. Fund comparisons omit individual security identifiers used for matching, apart from reported ticker symbols.

The monthly set derives from Andrew Y. Chen and Tom Zimmermann's [Open Source Cross-Sectional Asset Pricing](https://huggingface.co/datasets/OpenSourceAP/CrossSection), October 2026 release, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Sigil filters and rounds the series. See the [factor notes](../factor_lab/README.md) for dates and assumptions.
