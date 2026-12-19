# Sigil V2

Equity signal pipeline, portfolio construction and broker execution behind a FastAPI
backend, with a React dashboard. Everything below was checked by reading this
checkout's source on 2026-12-01 (first written 2026-11-09). Nothing was run to check
it. Where a claim comes from the cached upstream ref rather than the working tree, it
is labelled, and that ref is stale.

## Read this first: starting the backend is not a read-only act

`api/main.py`'s lifespan does real work the moment the app boots:

- creates/alters tables, marks interrupted pipeline runs failed, reconciles trades,
  backfills equity history from the broker;
- starts the hourly equity-snapshot loop unconditionally;
- starts the scheduler loop when `auto_run_pipeline` is true, and **both
  `auto_run_pipeline` and `auto_rebalance` default to true** in
  `api/config/settings.py`. The scheduler runs the pipeline (external data providers,
  and the Anthropic API via `api/signals/llm_conviction.py` when a key is set) and can
  then call `rebalance_execute`, which submits orders.

Settings load from `.env`. So `uvicorn api.main:app`, `start.sh`, `docker compose up`
and anything else that imports and serves the app can spend API money and place
orders, depending on what `.env` holds. Do not start it to "check something". The
broker client is constructed with `paper=True` (`api/execution/alpaca_broker.py`),
but treat every order path as real regardless.

## Safety boundaries

- **Do not read** `.env`, `sigil_dev.db*`, `server_*.log`, or any credential/session
  store. `.env.example` lists the variable names and is safe.
- **Do not start** the backend, its scheduler, the pipeline, the broker, Docker
  services, or anything that opens a live WebSocket or needs the network, unless the
  user asks for that specific thing in the current conversation.
- **No trades, no production access, no paid calls, no live calls.** Never call any of
  these against a real deployment, and do not call any route that reaches the broker
  or a data provider. By what the handler does:
  - Broker orders: `POST /api/portfolio/rebalance/execute` is `rebalance_execute`, and
    `POST /api/portfolio/execute` calls it directly (`api/routes/portfolio.py:230`), so
    both can cancel open orders and submit new ones, subject to that function's gates.
  - Database writes: `POST /api/portfolio/{close/{id},close-all,reconcile,rebuild-closed-trades,reset-account-history}`,
    `POST /api/pipeline/evaluate`, `POST /api/watchlist` and
    `DELETE /api/watchlist/{ticker}`.
  - Pipeline run: `POST /api/pipeline/run` starts one in the background (external data
    providers, and the Anthropic API when a key is set).
  - In-process state only, lost on restart: `POST /api/data/sources/add` registers a
    source in the `_sources` dict in `api/data/registry.py`;
    `POST /api/data/sources/{name}/test` updates a source's status there and, for
    `yahoo_fundamentals`, makes a live Yahoo fetch.
  - External reads with no order or database write in the handler:
    `POST /api/portfolio/generate-targets` reads the broker account and prices and
    returns computed targets; `POST /api/portfolio/rebalance/preview` reads the broker
    account and positions and returns a plan. Both still reach the broker.
- **Commit is local; a push may trigger a deployment.** `railway.json` specifies the
  build (the root `Dockerfile`), the `/health` health check and restart settings
  (`ON_FAILURE`, 3 retries); this file does not establish deployment triggers. Get the
  user's explicit approval for every push, every time. Do not commit, push, merge or
  deploy as part of unattended or delegated work.
- Do not fetch, pull, merge, reset, stash or rebase to "fix" the divergence described
  under *Checkout status*. That is the user's call.
- Preserve the user's uncommitted files: modified `.gitignore`, and untracked
  `.codex/`, `AGENTS.md`, `CLAUDE.md` and `Sigil-review-2026-11-22.pdf`.
- Do not remove worktrees or branches. `.claude/worktrees/` holds worktrees of this
  repository (excluded from status by `.git/info/exclude`), and `git worktree list`
  shows many more outside this folder.

## Architecture

```
api/
  main.py           FastAPI app, lifespan, scheduler + equity loops, SPA catch-all
  config/           settings.py (pydantic-settings, reads .env), alpha_model.json, regime_policy.json
  auth.py           optional password gate (active only when AUTH_PASSWORD is set);
                    stateless HMAC session tokens; separate read-only agent token
  routes/           auth, agent, dashboard, pipeline, data, portfolio, research, watchlist, ws
  pipeline/runner.py  data fetch -> signals -> scoring -> storage
  data/             provider clients (yahoo, fmp, finnhub, fred, edgar, tiingo, ...) + registry
  signals/          one module per signal; registry.py auto-discovers Signal subclasses
                    (skips base, registry, template)
  model/            scorer, portfolio construction, risk metrics
  regime/           market-regime detector
  execution/        alpaca_broker.py, rebalancer.py
  tracker/          equity snapshots, prediction evaluator, execution reconciliation
  research/         backtester, decay, BEA input-output industry links (see research/data/README.md)
  db/               async SQLAlchemy engine, models, Alembic migrations, ensure_columns, retention
web/
  src/main.tsx      createRoot under <StrictMode> + BrowserRouter
  src/App.tsx       routes: / signals data portfolio research performance backtest lab system
                    (backtest is a legacy bookmark that renders Performance)
  src/components/   Layout.tsx is the only consumer of useWebSocket
  src/hooks/        useDashboard.ts, useWebSocket.ts
  tests/            node:test files (see Testing)
```

- **Database.** Default `sqlite+aiosqlite:///sigil_dev.db`, WAL mode, 60s busy
  timeout (`api/db/__init__.py`). SQLite has one writer; several comments in
  `main.py` exist because of contention between boot tasks. `docker-compose.yml`
  defines Postgres and Redis services, but the default settings and the root
  `Dockerfile` do not use them.
- **Schema changes.** `start.sh` tries `alembic upgrade head`, then the lifespan runs
  `create_all` plus `api/db/ensure_columns.py`, which adds missing columns.
- **Serving.** In production one container serves both: the root `Dockerfile` builds
  `web/` (Node 22) and copies `dist` into a Python 3.11 image; `main.py` mounts it and
  falls back to `index.html`. `start.sh` runs uvicorn with a single worker — pipeline
  state (`_pipeline_running`) and the WebSocket client set live in process memory.
- **Auth.** `PUBLIC_PATHS` are `/health`, `/api/auth/login`, `/api/auth/check`.
  `/api/agent/*` (`GET /book`, `GET /review`) is a read-only export. When
  `AUTH_PASSWORD` is set, it is reachable two ways: a `GET`/`HEAD` carrying
  `Authorization: Bearer <token>` that matches a nonempty `AGENT_TOKEN` (an empty
  `AGENT_TOKEN` disables token access only), or a valid signed session cookie, which
  the middleware accepts for every path. When `AUTH_PASSWORD` is unset,
  `AuthMiddleware` is not installed (`api/main.py`), so no authentication gate
  applies to the agent export or anything else.
- **Live updates.** `api/routes/ws.py` exposes `/ws` and `broadcast(event, data)`;
  the scheduler broadcasts `pipeline_status`, `evaluation_complete`,
  `rebalance_status`, `rebalance_complete`, `rebalance_error`, `pipeline_error`.
  Messages are `{event, data, ts}`.
  `web/src/hooks/useWebSocket.ts` connects to `/ws` on the page's own host and
  retries every 5s while mounted. Each effect run owns its socket and timer; cleanup
  releases the socket before closing it, so late events from a discarded socket
  (unmount, or Strict Mode's mount/cleanup/remount) are ignored.

## Development commands

Frontend, from `web/` (dependencies are already installed in `node_modules`):

```bash
npm run build                               # tsc -b && vite build -> web/dist (gitignored)
node --test tests/useWebSocket.test.mjs     # hook lifecycle tests, no network
node --test tests/vite-proxy.test.mjs       # resolved dev-proxy config, starts nothing
npm run dev                                 # Vite on :3000, proxies /api, /health and /ws to :8000
```

`.claude/launch.json` defines the `web` dev server for the preview pane. The dev
server is only useful with a backend on :8000, which the safety section says not to
start casually. `vite.config.ts` forwards `/api` and `/health` over HTTP and `/ws`
as a WebSocket upgrade (`ws: true`) to `localhost:8000`. The `/ws` rule is covered
as resolved configuration only; live routing through it against a running backend
was not verified in this review.

Backend (for reference — see the warning at the top before running any of it):
`pip install -r api/requirements.txt`; `./start.sh`, or
`uvicorn api.main:app --port 8000`.

## Testing

- `web/tests/useWebSocket.test.mjs` — runs the real hook under React 19's
  development build with a fake `WebSocket`, `node:test` fake timers and a stub root
  container. Covers unmount close, pending-retry cancellation, mounted reconnect,
  and Strict Mode remount with late events from the discarded socket. Needs a Node
  that imports `.ts` directly (22.18+ / 23.6+); the installed Node is v26.7.0.
- `web/tests/vite-proxy.test.mjs` — has Vite resolve `vite.config.ts`
  (`resolveConfig`, `serve` mode) and asserts on the resulting proxy table: host and
  port, the `/api` and `/health` HTTP targets, and the `/ws` rule's target and
  `ws: true`. It starts no server and opens no socket, so it is not an end-to-end
  routing test.
- These two are the only test files in this checkout. Neither was rerun on
  2026-12-01.
- There is no `test` script in `web/package.json`, no test runner dependency
  (no vitest/jest/jsdom/testing-library), and `tsconfig.json` type-checks `src` only,
  so files in `web/tests` are not covered by `tsc`.
- This checkout has **no Python tests** and no pytest configuration.
- `npm run build` is the only type check.

## Checkout status (2026-12-01)

- Branch `LABtest/fable-websocket-cleanup`, HEAD `df36ec5` "Fix WebSocket cleanup and
  development proxy routing" (2026-11-10). That commit holds the WebSocket cleanup and
  `/ws` dev-proxy work: `web/src/hooks/useWebSocket.ts`, `web/vite.config.ts`,
  `web/tests/useWebSocket.test.mjs`, `web/tests/vite-proxy.test.mjs`. Its parent is
  `2f87151`, which is where local `main` still points.
- Uncommitted, belonging to the user:
  - modified `.gitignore` (adds ignores for `.mcp.json`, `*.db-shm`, `*.db-wal`);
  - untracked `.codex/config.toml`;
  - untracked `AGENTS.md`: a near-copy of an earlier version of this file, which says
    `.Codex/launch.json` where the real path is `.claude/launch.json`;
  - untracked `CLAUDE.md` (this file);
  - untracked `Sigil-review-2026-11-22.pdf` (not read for this file).
- No `.agents/` directory and no skills directory exist in this checkout.
- Worktrees under `.claude/worktrees/`: `browser-test-module-paths`
  (`codex/browser-test-module-paths-20261113`), `nav-keyboard-a11y`
  (`codex/nav-keyboard-a11y-20261112`) and `vigilant-moore-376b5b` (detached).
  Their contents were not inspected for this file.

### This checkout vs cached `origin/main` (stale)

The local `origin/main` ref points at `4d8806f`, the merge of PR #21, and was last
updated 2026-11-14. It was not fetched while writing this and is more than two weeks
old, so the real upstream may have moved. Relative to that cached ref:

- HEAD is 1 commit ahead and 73 behind; the merge base is `2f87151`.
  `git diff --shortstat HEAD origin/main`: 371 files changed, about 73.0k insertions.
- The four files in `df36ec5` are byte-identical on cached `origin/main`, so that work
  is already upstream through other commits.
- Cached upstream has its own tracked `AGENTS.md`, a different document (a working
  agreement for the swarm team). The untracked local `AGENTS.md` would collide with it
  on any checkout, merge or rebase onto upstream. Cached upstream has no `CLAUDE.md`.
- Cached upstream also adds a `.swarm/` tree, `swarm/`, `docs/`, `research/`, a root
  `tests/` directory (29 files), `run-isolated-tests.py`, 16 files in `web/tests`
  (6 of them `*.browser.mjs` Playwright tests plus a `playwright-module.mjs` helper),
  and a `web` build script that runs `web/scripts/check-research-checkpoint.mjs` and
  `check-company-growth.mjs` before `tsc`. Its `web/package.json` still has no `test`
  script.

The two frontend tests that exist here (`useWebSocket.test.mjs`, `vite-proxy.test.mjs`)
match cached upstream. The additional upstream material listed above does not exist
in this tree; do not assume those files, tests or rules apply here.

## Next steps

1. Decide how this branch meets upstream: switch to upstream `main`, rebase or merge.
   `df36ec5`'s content is already upstream, so this branch carries no unique code.
   Before any of those, the untracked `AGENTS.md` has to move or be renamed, since
   upstream tracks a different file at that path. Both are the user's call.
2. When this tree is on upstream, reconcile this file with upstream's `AGENTS.md`,
   then re-check every claim here against that tree.
3. Add a frontend `test` script to `web/package.json` so the tests have one obvious
   command. On upstream, keep `*.browser.mjs` out of it: those need a built `dist`,
   Playwright and a Chromium executable.
4. The Vite `/ws` proxy rule is tested as resolved configuration only; live routing
   is unverified. The next time the user deliberately runs a backend on :8000
   alongside `npm run dev`, confirm the dashboard's connection indicator turns on and a
   broadcast arrives.
5. `datetime.utcnow()` appears 37 times under `api/` and is deprecated since
   Python 3.12; the root `Dockerfile` pins Python 3.11, so this is not yet urgent.
