# Sigil local Perspective viewer

The portable viewer needs Python 3.11+ and a browser with WebAssembly and module workers. No npm installation, API key, or internet connection is needed. From inside the packaged folder, run `python -B serve.py`. On the Sigil workstation, use PowerShell from any directory.

```powershell
$py = Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
$bundle = 'C:/workspace/SigilLab/2026-12-22/Agent-Tools/perspective'
& $py -B "$bundle/serve.py"
```

Open [the loopback viewer](http://127.0.0.1:5178/) and choose a Sigil `.desk.json` file. The example tables live alongside the package in `Agent-Tools/tables`. **Rows** returns to individual observations. The next button groups the table by the study's fields. Use **Choose a chart or edit columns** to reconfigure the view. Each imported file stays in the tab. Stop the local server with Ctrl+C. If port 5178 is occupied, append `--port 5179` and open the printed URL.

The Python server binds to IPv4 loopback and serves only the viewer, its scripts, its stylesheet and its WebAssembly modules. There is no table upload endpoint or directory listing. The browser policy blocks external requests, including remote basemap tiles and AI providers. Use the built-in grid and local charts for offline work.

## Repackaging from a checkout

The local npm archives are the prebuilt `@perspective-dev` packages at 5.13.0. The installer expects `client-5.13.0.tgz`, `server-5.13.0.tgz`, `viewer-5.13.0.tgz`, `viewer-datagrid-5.13.0.tgz` and `viewer-charts-5.13.0.tgz`. Run from the Sigil root and choose a new output directory. No package install scripts run.

```powershell
& $py -B research/workspace/perspective/install_offline.py --archives "$HOME/Downloads" --out "$HOME/SigilPrivate/perspective-5.13.0"
```

The package keeps the upstream `dist/cdn` and `dist/wasm` paths so the browser resolves all workers and binaries locally. `sources.json` records each input archive's SHA-256 digest for provenance. Each package folder retains its metadata and license. Move the entire portable folder together.

The alternate development workflow still uses `npm install` and `npm start` from `research/workspace/perspective`. Vite reads `runtime.js` there. The offline packager supplies `offline.js` as the portable runtime and reuses the same Sigil table controls.
