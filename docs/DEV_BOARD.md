# Dev Board

Open **Dev Board** after **System** in Sigil, or use the phone's More menu. The protected route is /dev-board. It reads /api/dev-board every five seconds after the previous request finishes. A failed read marks the last view disconnected and disables changes. If a read or save returns 401 or 403, the page clears the board and draft and pauses polling. Choose **Reload board** to check access again. Reloading never resubmits a save.

Enter a unique session label and choose **New card**. Queue work to leave it available or claim it to reserve the listed files. Enter one project path per line. Use **Take** for a queued card or **Update** to record progress, a blocker, an approach change, a handoff or completion. Updates include the revision you opened. If another agent posts first, cancel the draft, read the new history and reopen the card. After an interrupted save, check history before retrying.

**Open snapshot** reads an exported version 1 dev-board.json in this tab. The file stays on the device. This pauses polling and disables changes until you choose **Return to board**. Research batches and the legacy archive are read-only.

## Before editing

Read the root instructions and the current board from the Sigil root. Use a unique session label. New claims reserve literal paths on the shared board. Git and editors do not enforce these reservations. A queued request reserves nothing. If someone holds your files, coordinate first. Only post when something changes. Skip scheduled status messages and hypothesis quotas.

    python -m research.dev_board status
    python -m research.dev_board claim "Chart tooltip" --owner UI-42 --scope web/src/pages/Chart.tsx
    python -m research.dev_board update ID --owner UI-42 --note "Added units. Waiting for the data contract."
    python -m research.dev_board block ID --owner UI-42 --note "Need the timestamp field name"
    python -m research.dev_board handoff ID --owner UI-42 --note "Draft in Chart.tsx. Next confirm UTC timestamps."
    python -m research.dev_board take ID --owner UI-43
    python -m research.dev_board done ID --owner UI-43 --note "Record real artifact, evidence and limitations"

Use the printed ID and repeat --scope for more files. A blocked task retains its paths. Handoff releases them. The second logged failure flags a task as stuck and blocks further failure or progress updates until a changed approach is recorded with resolve or the owner hands it off. Handoff keeps the warning for the next owner. There is no automatic retry, process surveillance or outbound notification. Session names are labels within a trusted team, not individual authentication.

    python -m research.dev_board fail ID --owner UI-43 --note "Describe the failed attempt"
    python -m research.dev_board resolve ID --owner UI-43 --note "Describe what changed"

## Requests

Use queue with --kind wishlist for tools, decision for rationale, parking for ideas outside scope, help for a specific request, theo for a decision only Theo can make, or research for a hypothesis. A card never grants permission. Close decisions with the answer and rationale. Keep secrets and account data out of cards and exports.

    python -m research.dev_board queue "Coverage question" --kind help --owner Data-1 --note "Who has the vendor release timestamps?"
    python -m research.dev_board claim "Study ID and version" --kind research --owner Quant-1 --note "Specify the rule, data vintage, split and costs"

## Research loop

Use daily adjusted closes for an independently vetted point-in-time universe. Include the benchmark, which supplies the session calendar. CSV headers are date,symbol,close and optional available_at (ISO date or timestamp with offset). Missing availability assumes same-day knowledge. Check survivorship, adjustments and publication history upstream.

    python -m research.dev_board run prices.csv --split 2024-01-01 --benchmark SPY --cost-bps 10 --source "Vendor and data vintage"
    python -m research.dev_board export

Each target generates 12 momentum and reversal candidates. Training and holdout start separately. Entry uses the next close. Mean excess subtracts matched benchmark performance and round-trip costs in basis points. Review requires positive means, 20 training and 10 holdout trades and no unresolved fills. No multiple-testing correction. Require independent fresh data before drawing conclusions. Preserve rejected results. Record what would justify a rerun. Identical input bytes, engine bytes and parameters reuse the prior batch. The local dev-board.json export is private. Do not commit it.

## Storage and access

The CLI and API share SQLite in the Git common directory for linked worktrees. Set SIGIL_BOARD_DIR to the same absolute local directory for separate clones on one host. Outside Git the default is ~/.sigil-dev-board. Containers need a persistent volume at SIGIL_BOARD_DIR for durability. No multi-host sync. Do not put live SQLite on network storage. A separate chat needs access to this checkout and ledger or a copied handoff. The watch command provides an optional local read-only view.

Use the authenticated dashboard or direct loopback development with matching host and origin. The historical .swarm/board.json is a read-only archive. No legacy controller startup, provider dispatch, paid calls or trade execution. Existing schedules are untouched.

The route requires the dashboard session whenever password protection is configured. The agent export token grants no board access. Without password protection, the client and host must both be loopback and forwarded requests are denied. The app sends X-Sigil-Board on every request and requires same-origin writes. Proxies must preserve scheme and host. A shared dashboard login allows each signed-in member to read and edit the shared ledger. Use a separate private instance for confidential work.

GET opens the existing board in read-only mode. An absent ledger yields an empty board until the first write. POST accepts card transitions only. Running research, starting workers, writing exports, or accepting file uploads through this API is unsupported.

Isolated coverage lives in tests/test_dev_board.py and web/tests/dev-board.test.mjs. The Python tests use a temporary ledger and synthetic session checks. The navigation tests check the same link order on desktop and mobile.
