# Fed decisions and cross-market moves

The decision rule failed. Seven of 17 rate changes had positive signed follow-through. The mean was −0.271%, versus +0.035% in earlier comparison windows. Fifteen holds had no signed basket. The mean stayed negative after omitting any one calendar year. The event count is too small and the regimes too clustered to justify trading the rule in either direction.

The 32 majority decisions on the [Fed calendar](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) for 2022–25 were checked against 32 separate implementation notes. The August 2025 notation vote concerned longer-run goals. It was excluded. Bionic’s installed local Gemma 4 26B A4B Q4 runtime separately extracted the correct direction and both range limits from four hand-picked full statements. This checks parsing only. The event study uses deterministic extraction. Model output never enters the basket.

The [ECB](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) supplies reference rates. GBP/USD and USD/JPY are derived from its EUR crosses. The SPY snapshot is Yahoo’s provider-adjusted series. The next observation after each decision is compared with its fifth later observation. FX and SPY can differ in calendar and time of observation. No information from the actual decision would have been available during its earlier comparison window. These observations do not capture immediate policy reactions, market expectations, execution costs or market depth.

## Local replay

From this directory with Python 3.11 or later, run the following commands. The first uses existing hash-checked files when available and otherwise downloads the public Fed pages. The second is optional when using the recorded model output. It starts a temporary CPU-only llama.cpp process bound to loopback and terminates it after the check.

    python policy_sources.py
    python local_policy.py
    python event_study.py
    python -m unittest -v test_policy.py

The model and backend locations in local_policy.py match this PC’s Bionic installation. The replay expects the original ECB and SPY snapshots and their manifests below the Windows Documents/Codex directory or the SIGIL_RESEARCH_ROOT override.

    2026-11-17/task-8/sigil-volatility-feasibility/eurusd/ecb-history.csv
    2026-11-17/task-8/sigil-volatility-feasibility/eurusd/source-manifest.json
    2026-11-10/sigil-downside-study/spy-adjusted.csv
    2026-11-10/sigil-downside-study/manifest.json

The public statement source links, captured times, document checksums, input checksums, units, comparison dates and sorted event rows are in fed_events.json. A current download may differ from these snapshots. The study is for private historical review. Confirm data redistribution rights before public release.
