# Paper league

## Website competition

The protected dashboard route is `/paper-league`. Its GET endpoint reads a
cache only. The separate market-data loop in `api/paper_feed.py` checks the
last scheduled session every 30 minutes, starting at 16:20 Eastern on each
eligible day. It makes at most three attempts per session per process. It
stops after the January 28, 2027 result or an incomplete final retry window.
After a restart it recomputes from IEX adjusted daily bars, so a vendor
revision can affect earlier marks. It takes no account inputs or language
model calls. The five original books remain pinned to the original digest.

The two additional portfolios both start with the same separately frozen
weights in `api/paper_round.json`. Study 52's absolute-move estimate and the
Study 51 covariance analysis inform risk budgeting. Each forecast is compared
with a 63-session simple mean on known next observations. The lower-error
model gets more weight. These are proposed sizing rules. Studies 53 and 54
are diagnostics, 55 and 56 lack evidence for use here. The 21-session book
holds during the forward round. The 5-session book resizes at opening marks
6, 11, 16 and 21 from the preceding closes. Repeated updates incur costs.
The original five-book CLI below remains a standalone cross-check.

To reproduce the seven-book replay with a private full IEX panel, run
`python -B -m research.paper_league.score paper_panel.json replay.json`.
The site presents only derived statistics, decisions and virtual transactions.
The longer comparison uses archived Study 51/54 prices, three 230-session
blocks and a later 211-session block. Each block starts fresh and the 901-day
row runs continuously. Roster hindsight and reused history rule out treating
these as new forecasts. The faster cadence lost to the slower one after costs.

## Offline tools

This is offline research. Nothing here imports Sigil's backend, starts a daemon or
submits orders. The private account audit and the virtual portfolios are separate.
Keep all exported data, manifests and outputs outside version control. The CLI
uses exclusive writes. Use a fresh output path for each dated checkpoint.

## Inputs and rules

Use Python 3.11+, NumPy and a timezone database (tzdata on Windows). From the
repository root, run these commands with the appropriate private input paths.

```sh
python -B -m unittest discover -s research/paper_league -p "test_*.py"
python -B -m research.paper_league.run replay paper_panel.json replay.json
python -B -m research.paper_league.run freeze marks_full.json frozen.json
python -B -m research.paper_league.run grade checkpoint.json grade.json --round frozen.json --digest PIN
```

For each price export, use unrounded Alpaca IEX daily bars in USD, feed
`iex`, adjustment `all`, regular trading dates in New York. Use the same
vintage for each comparison. The caller must verify every date against the
exchange calendar and supply nonmissing, valid prices for every constituent.
The local weekday and gap checks cannot distinguish a holiday from a missing bar.

- Replay input fields are `feed`, `adjustment`, `dates` (oldest first),
  `names` (the pinned 36 followed by SPY) and `bars[symbol][date] = [open,close]`.
  The initial ranking uses the July 9, 2026 close and 126 prior sessions.
  Simulated trades start July 10. Refresh after 21 sessions at the next open.
  SPY holds. The final session must have no trade. Its close replaces its
  opening mark to align with the last account history date. No forced sale.
- Freeze input fields are `feed`, `adjustment`, `closes[date][symbol]` for
  exactly 127 completed sessions and `sessions` starting with the next regular
  session. Lock once before the first open. Preserve the printed SHA-256 pin
  independently. It detects subsequent edits and does not prove when a file was made.
- Grade input fields are `feed`, `adjustment`, and `opens[date][symbol]`
  over the full prefix of completed sessions. Supply the separately recorded
  pin for that round. Missing dates, tickers or invalid marks halt scoring.
  Use a single vintage within each run because adjustments can revise old bars.
  A full round spans 22 opening marks, or 21 holding intervals. No intra-round
  resets. Final equity includes open positions at the last mark.

The three active books use the same stock roster. Momentum takes the top six
returns between 126 and 21 sessions before the signal close. Inverse volatility
weights those same names by reciprocal trailing 63-session sample volatility.
Sector leaders selects the highest momentum stock in each of six groups.
Equal weight across all 36 and buy-and-hold SPY are controls. The roster was
chosen retrospectively. These are comparisons within that roster, not a
point-in-time universe test. No individual research score is a broker instruction.

Each book starts with $10,000 cash. A 10 bp cost applies to every dollar bought
or sold. Fractional units and simultaneous opening marks are approximations.
A cash-limited solver includes costs before sizing and sells before buying.
Portfolio values drift between fills. Realized P&L uses average cost in the
simulator. Drawdown uses observed marks only. Best omitted returns and gaps
to SPY use hindsight solely for diagnostics. Daily gaps cannot be summed into
a compounded return. A round can be checked independently by multiplying
10000 / 1.001 by the weighted average of current open divided by first open.

## Broker reconciliation

`audit.review(record, spy)` accepts sanitized account and position fields,
anonymous order sequences joined to FILL rows, all nontrade activities and
daily equity history as [Unix seconds, USD] pairs. The SPY argument maps
New York dates to adjusted [open, close]. See the synthetic fixture for exact
fields. Obtain complete pagination and independently check outstanding orders.
The audit expects one opening cash journal, long-only holdings, fully filled
orders or unfilled expirations, and supported cash adjustments only. Discard
incomplete snapshots. It reconciles per-order volume and average price, FIFO
realized and remaining basis, current position quantities, cash and total equity.
Reported open basis can differ under a broker's accounting convention.

`audit.after_last_fill(report, marks)` uses adjusted [open, close] data keyed by
symbol and date to estimate fixed-quantity contributions after the last fill.
The residual versus the daily account change stays explicit. A hypothetical
exit occurs at the opening mark after the stated number of complete idle sessions.
These scenarios are retrospective. A gap in orders does not establish a gap
in signal generation. The local research code leaves production and its ledger
untouched.
