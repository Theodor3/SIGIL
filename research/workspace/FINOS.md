# Read Sigil desks in FINOS Workspace

Use the Python connector to expose selected Sigil research snapshots to a local FINOS Workspace and local agents. It reads the listed JSON files once and serves the data from memory until you stop it. Restart to replace snapshots.

## Connect

1. Export one or more **desk** JSON files from Sigil. Keep the exports in a private local folder.
2. From the Sigil checkout, start the connector with Python 3.10 or later. It uses only the standard library.

   ```powershell
   python research/workspace/finos.py "$HOME\SigilPrivate\factors.json" "$HOME\SigilPrivate\holdings.json"
   ```

3. In a separately running local [FINOS Workspace](https://github.com/finos/finos-workspace), open **Connections** and add `http://127.0.0.1:5050`. Open **Sigil research** for tabs by desk kind or select individual widgets under **Sigil**.
4. Press Ctrl+C in the connector terminal to stop serving the data.

The connector expects the Workspace browser origin to be `http://localhost:3000`. If the address in the browser differs, supply the exact local origin without a trailing slash. For example, `--origin http://127.0.0.1:3000 --port 5051` permits that frontend and moves the backend to `http://127.0.0.1:5051`. Workspace itself, its dependencies and any agent runtime are installed and operated separately. The connector makes no outbound service calls.

## Agent access

Read `/widgets.json` for the widget catalog. Each widget declares `type: "html"`, `raw: true` and a relative endpoint. Request that endpoint with `?raw=true` for the JSON array of original row objects. For example, if the first holdings export is present, a local agent can read it with PowerShell.

```powershell
Invoke-RestMethod "http://127.0.0.1:5050/sigil_holdings_1?raw=true"
```

The same path without the query returns an escaped HTML table. Use `?theme=light` for a light background. `/apps.json` describes the research tabs and layout. Endpoints use the desk kind and its one-based order within that kind. Two holdings files produce `sigil_holdings_1` and `sigil_holdings_2`. Preserve argument order for saved layouts.

## Input and privacy

Each input must use `schema` equal to `sigil.desk.v1`, a `kind` of `factors`, `holdings`, `options` or `sites`, a text `title` and `description`, and a `rows` array of flat records. Values can be strings, finite numbers or null. Raw filing panels, nested source responses and credentials are unsuitable. Tables use field names in first-seen order. Null or missing cells display as an em dash. The connector accepts 32 MiB of files combined and up to one million table cells per export.

Only the IPv4 loopback interface is bound. The backend exposes the two catalogs and selected widgets, with no directory browsing, uploads, remote fetching or order execution. Browser requests with an Origin header are restricted to the configured local frontend. Local processes can read these snapshots without authentication. Avoid port forwarding, shared machines and remote agent tools when working with private data. A separately configured agent may transmit the rows it reads to its model provider.

The connector follows the [FINOS reference backend](https://github.com/finos/finos-workspace/tree/688a52df34373667332c49eaec304811200412f9/docs/examples/reference-backend) HTML table and raw-record conventions.
