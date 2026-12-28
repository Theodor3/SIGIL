# Markets · December 2026

Open `/markets` to inspect the December 24 snapshot. All four views run from
versioned data bundled with the frontend. The page has no price polling,
order submission, model calls or access to account credentials. To update it,
rebuild the datasets offline from newly reviewed inputs. A new archive must
be dated and validated separately. These results do not update the original
forward competition.

| View | What to inspect | Limits |
| --- | --- | --- |
| [Overview](data.md) | Compare 36 stocks plus SPY, six FX pairs, eight commodity funds and three Treasury yields. Choose an observation window, then a bar or reference tile. | Each group has its own zero-centered scale. Yields use basis points. Price series use percent. Reference rates and adjusted prices are historical marks. |
| [Fed decisions](data.md) | Compare changes and holds across 32 meetings. Inspect the exact endpoints and pricing available before each announcement. | Twenty-seven meetings have matching US and FX window dates. Even those clocks differ. The window begins after the announcement date and skips the immediate reaction. |
| [Kalshi](odds/README.md) | Inspect 7-day and 24-hour errors for identical contracts. Open the rule audit for exclusions and sensitivity to the bid, ask and two largest gains. | Six thresholds per meeting can settle together. Only 25 of 192 met the 24-hour filters. Missing directions remain unavailable. |
| [Paper strategies](books/README.md) | Compare five rules and the same-budget basket. Select a bar and a week to review the pick, cost, first day and exit. Switch to the separate Fed sample or change assumed fees. | The two samples overlap. They cannot be compounded together. The replay trades US securities only. FX is an input and Kalshi is review context. |

## What changed our interpretation

With matched dates the five-stock energy basket moved more after holds
than after changes in absolute median terms. Including five misaligned windows
reversed the ordering. Retain both views.

Kalshi meeting-weighted Brier error fell from 0.0763 to 0.0084 on identical
thresholds across 20 meetings. Two meetings explain 87.6% of that improvement.
Only one meeting had both a cut and a hike estimate at the 24-hour cutoff.
Filling gaps to produce a complete probability distribution would hide how
little joint coverage the archive provides.

Across 249 ordinary rounds the best of the five rules was Adaptive at +4.28%
after 10 bp each side, versus +5.34% for the equal basket. It trailed on all
five start schedules when matched for round count. The five rules also made
32 decisions each in the Fed replay. All five lost money in that sample.
The 1,405 reviewed choices represent repeated tests of overlapping data.

The next prospective test should freeze one forecast and benchmark before
observing new meetings. Record the quote time, spread, missing forecast and
decision at each cutoff. Score forecast accuracy and simulated profit
separately. Track missing observations even when the model abstains.

## Verify

Use the input definitions and digest checks in the three linked guides.
For full offline reproduction, point `SIGIL_MARKET_INPUTS`,
`SIGIL_ODDS_ARCHIVE` and `SIGIL_BOOK_INPUT` at their respective private
input directories. Otherwise only the private regeneration cases are omitted
from these study tests. Use the checked-in data for normal frontend builds.

```sh
node --test research/market_lab/markets.test.mjs research/market_lab/odds/score.test.mjs research/market_lab/books/simulate.test.mjs
cd web
npm run build
node --test tests/markets.browser.mjs tests/navigation-keyboard.browser.mjs tests/paper-league.browser.mjs
```

The browser checks require an existing Playwright module and Chromium. Set
`SIGIL_PLAYWRIGHT_MODULE` and `SIGIL_CHROMIUM_EXECUTABLE` for external
installations. The markets test intercepts requests, renders the built
application, and exercises four widths from 320 through 1366 pixels. No
application backend is needed.

