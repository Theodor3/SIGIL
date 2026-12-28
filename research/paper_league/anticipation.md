# Had the stock already moved with the earnings surprise?

Protocol specified on December 28, 2026 before calculating these contrasts.
The earlier [oil study](drift_study.md) used these histories and informed this
question. Both periods are retrospective. There is no forward claim.

## Hypothesis and clock

If the stock already moved in the direction of a subsequent seasonal earnings
surprise, less drift should remain after the report. The primary test is the
difference in mean **signed excess return over 21 trading sessions** between
that group and stocks moving against the surprise beforehand. A negative
difference is the predicted direction. No threshold search or horizon choice.

Use the five energy companies and [filing archive](interaction_eps.md) from
the oil study. Require the existing event eligibility, including the eight
earlier same-filing changes in diluted EPS, a nonzero surprise and a nonzero
pre-10-Q USO minus SPY move. Require exactly one Item 2.02 candidate accepted
before the 10-Q, after the quarter ended. A candidate on the 10-Q filing date
is eligible if accepted earlier. Use New York dates. The 8-K is only a timing
proxy. A company may have released earnings earlier. No analyst forecasts,
announcement timestamps or expectations are inferred from a price move.

Compare each stock with the other four at equal weights at each window's
start. Subtract their average simple return from the stock's simple return in
percentage points, then multiply by the sign of the seasonal EPS surprise.
A positive result means the move agreed with the surprise. A stock can
decline and still outperform peers.

1. **Before** covers 21 sessions ending at the last close strictly before
   the 8-K acceptance date. Positive values define the ahead group and
   negative values define the behind group. Exclude ties. The move is
   measurable early, but its agreement with earnings is only classified
   after the 10-Q. No retroactive position is created.
2. **News window** starts at that close and ends at the first complete
   session close strictly after the 10-Q filing date. It includes other
   information, can span multiple days and is unavailable as a trading return.
3. **After** starts at the next open and ends 21 sessions later at the open.
   This is the primary outcome. The overnight move before entry is excluded.
   These windows have different bases, so do not add their returns together.

## Comparisons fixed in advance

- Compare the adjusted IEX panel with older adjusted Yahoo events whose
  **exit** precedes July 27, 2020, the first IEX session. Keep separate
  estimates. Exclude missing exits, never substitute a close and never use
  overlapping recent Yahoo outcomes to increase the count.
- Use SPY for all three excess returns as a check with the original group
  assignments held fixed. Compare both groups within the same pre-candidate
  oil regime, defined by agreement between the EPS sign and USO minus SPY
  over the same 21 close-to-close changes. Ties in oil direction are
  unclassified in those splits.
- Report 5,000 paired circular block draws of two successive observed fiscal
  reporting waves. Use identical draws for all companies and subgroups,
  retaining waves with no subgroup members. Require five distinct waves on
  each side and 95% of draws with both groups to show a percentile range.
  Report the equal-wave average for quarters containing both groups.
- Recheck after removing each issuer's events in turn, the largest absolute
  outcome, and each wave. Hold the four-peer benchmark fixed. Exclude same-day
  candidates, end the classification window five sessions earlier, and
  shift both outcome opens one session later in separate checks. For paired
  timing comparisons also report the original gap on the matched subset.
- Treat reversal in the prior price move as a competing explanation. Compare
  the mean signed outcome for positive and negative EPS surprises separately
  and report the mean outcome signed solely by the preceding price trend.
  For equally weighted ahead and behind groups, the latter is mechanically
  half the primary contrast. A negative gap by itself cannot establish an
  incremental earnings edge over a simple reversal rule.

All event results are gross diagnostics. No execution, transaction costs,
portfolio targets or changes to the existing contest are implied.

## Results

The direction changed across periods. In the 83 recent reports, only
13 of 40 stocks that had moved with their EPS surprise continued in that
direction against peers. Of those that had moved the other way, 30 of 43
subsequently moved with the EPS surprise. The earlier 113 reports were
close to a coin flip in both groups.

| Source and prior move | Reports | Before | News window | After | Median after | Continued |
|---|---:|---:|---:|---:|---:|---:|
| IEX with EPS | 40 | +4.25 | -0.15 | -2.91 | -1.85 | 13 |
| IEX against EPS | 43 | -4.46 | +0.21 | +2.56 | +2.02 | 30 |
| Earlier Yahoo with EPS | 65 | +3.52 | -0.51 | +0.74 | +0.09 | 33 |
| Earlier Yahoo against EPS | 48 | -3.77 | +0.86 | -0.67 | +0.06 | 24 |

Returns are mean signed percentage points against four peers except the
median column. The prior return's sign defines each group. The IEX window
ran from first entry October 23, 2020 to last exit December 9, 2026 across
19 reporting quarters. The older window ran from first entry April 27,
2012 to last exit June 9, 2020 across 25 quarters. Of the 95 and 126
original eligible events in these periods, 12 and 13 respectively lacked
a unique earlier candidate. The two samples share no accession or exit.

| Ahead minus behind in percentage points | IEX | Earlier Yahoo |
|---|---:|---:|
| Primary estimate and 95% range | -5.47 [-11.29, -1.59] | +1.41 [-0.93, +4.14] |
| Against SPY | -3.05 [-10.59, +2.79] | +1.15 [-1.73, +4.25] |
| Oil agreed with EPS | -7.70 [-15.21, -2.01] | +2.27 [-1.00, +6.11] |
| Oil disagreed with EPS | -2.58 [-5.68, -0.10] | -0.01 [-2.79, +2.55] |
| Positive surprise | -6.03 | +1.97 |
| Negative surprise | -5.07 | +0.92 |
| Average within shared quarters | -4.58 (19) | +1.31 (24) |
| 8-K dated strictly earlier | -5.19 (58) | +1.80 (101) |
| Both opens one session later | -4.78 | +0.71 |
| Prior window five sessions earlier | -4.33 | -1.79 |
| Omit the largest absolute outcome | -4.30 | +0.55 |
| Omit one issuer at a time | -6.72 to -4.50 | +0.89 to +2.15 |
| Omit one wave at a time | -6.10 to -3.24 | +0.42 to +1.81 |

The timing shifts kept all observations. Moving the prior window back
five sessions changed 20 of 83 recent classifications and 26 of 113 older
ones. The 47 recent and 66 older reports in which oil agreed with EPS
showed the largest gap in each period, in opposite directions. Subgroups
overlap across checks. These ranges have no multiple-testing adjustment.

The largest recent move was OXY in Q3 2020. After a negative surprise, it
outperformed peers by 48.64 points between the November 11 and December 11
opens. Omitting that entire quarter left a -3.24 point gap. The recent
pattern is sensitive to benchmark choice and does not carry back in time.

### Could price reversal explain this?

Yes. For reports in the ahead group, signing the outcome by the prior
price trend gives the same number as signing by the EPS surprise. In
the behind group it gives the opposite number. With the two groups
weighted equally, the mean outcome signed by trend alone is therefore
half the reported gap. Reversing the prior trend gives +2.73 points
recently and -0.70 earlier with group balancing, or +2.73 and -0.71
with each report equally weighted. The simple reversal direction was
correct in 57 of 83 recent cases and 56 of 113 older ones. This identity
does not require an EPS estimate. Timing and selection still depend on
the filings, so this is no evidence for a stand-alone trading strategy.

## Reproduction

Use the two private adjusted price panels in the [drift study format](drift_study.md)
and the pinned SEC archive in `api/interaction_eps.json`. Run from the
project root in the isolated test environment with no network or broker.
Supply a new output filename. The writer refuses to replace existing data.

```sh
python -B -m research.paper_league.anticipation IEX_PANEL YAHOO_PANEL OUTPUT
python -B -m unittest research.paper_league.test_anticipation
```

The output records SHA-256 fingerprints of the filing archive and each
restricted panel, eligibility counts, entry and exit dates, window outcomes
and paired comparisons. The generator removes Yahoo observations at or
after the IEX start **before** checking eligibility or shifted exits.
Calendar checks require aligned positive marks and reject large unexplained
date gaps. The source panels still require independent verification of
exchange holidays, adjustment vintage and completeness.

## Follow-up protocol for reversal away from the report

This check was specified after seeing the primary results, before measuring
the placebo or the same-date price-source comparison. Recent and earlier
periods remain separate. The existing report selection remains fixed. No
earnings sign or magnitude enters either directional rule.

- Predict reversal by multiplying the subsequent 21-session peer excess by
  the negative sign of the prior 21-session peer excess. Use the stock's
  actual return relative to its four peers, without signing by earnings.
- For each event, shift the entire timeline backward by the exact number
  of sessions from the pre-8-K cutoff to the real exit. The placebo exit
  is the **open** on that cutoff date. The placebo lookback, gap from the
  cutoff to entry and open-to-open outcome length match the real timeline.
  The placebo outcome and the real direction-setting window span the same
  days, using different marks. This paired check is deliberately dependent.
- Drop events without 21 sessions for both lookbacks or with a tied prior
  move. Exclude a placebo with another known issuer disclosure between its
  entry and exit dates inclusive. Count any recorded 10-Q acceptance or
  filing, single Item 2.02 candidate, or possible overlap with an ambiguous
  candidate's quarter-end to filing range. Flag peer disclosures separately
  and also report results excluding them. Unrelated news, earlier releases
  and fourth-quarter results are missing. The placebo may contain news.
- Compare **real minus placebo** on matched events. The comparison asks if
  reversal was stronger near earnings. Use the same paired two-wave block
  resampling rule on the event differences. Check how much a single wave
  can change the difference.
- Recompute all recent directions and outcomes from adjusted Yahoo prices
  on the exact same session dates as IEX, including the earlier placebo
  clocks. Verify calendar agreement, count any direction changes and show
  both estimates for the matching data. This duplicates events for a data
  quality check only. It adds no independent observations.

### What the shifted dates showed

In recent years reversal was stronger in the post-filing window than in
the shifted one. The same-date Yahoo check gave almost the same difference.
The older sample pointed the other way. Neither price source explains why
the pattern changed. All rows below use the same zero-cost, peer-relative
measure, with positive values indicating reversal.

| Adjusted panel | Real reversal | Shifted reversal | Difference and 95% range | Real hits | Shifted hits |
|---|---:|---:|---:|---:|---:|
| Recent IEX | +2.73 | -0.41 | +3.14 [+1.09, +5.82] | 57/83 | 37/83 |
| Yahoo on the same recent dates | +2.71 | -0.44 | +3.15 [+1.05, +5.84] | 54/83 | 36/83 |
| Earlier Yahoo | -0.71 | +0.18 | -0.89 [-2.52, +0.68] | 56/113 | 61/113 |

Every event had enough earlier data and a nonzero prior move. Neither the
original nor shifted reversal **direction** changed when swapping vendors
on the same recent dates. The success counts differed because the
open-to-open peer outcomes can differ across providers. Removing any one
reporting wave left a gap of +2.21 to +3.45 points on IEX, compared with
-1.12 to -0.35 in the earlier sample.

No shifted outcome overlapped a recorded quarterly disclosure for the
same company. But **75 of 83** recent and **99 of 113** earlier shifted
outcomes intersected a known or possible peer disclosure. Removing those
left only eight recent and 14 earlier comparisons. Their gaps were +3.39
and -0.08 points. Those small samples cannot establish whether the recent
reversal is specific to the reporting event.

The check does not isolate the effect of EPS or prove that the market
anticipated any particular figure. The timing contrast is promising in
one period and unstable across time. A forward comparison against the
same price-only rule would be more informative than selecting another
historical cutoff.

```sh
python -B -m research.paper_league.reversal_check OUTPUT IEX_PANEL YAHOO_PANEL NEW_OUTPUT
python -B -m unittest research.paper_league.test_reversal_check
```

Here `OUTPUT` is the original anticipation result. The first protocol's
SHA-256 before calculating outcomes was
`7ec738ef3d1f060a110086b3a5e28d526472a26d328b73a86416375ca3931d86`.
The expanded protocol before calculating the shifted comparison was
`88a5f421fe52e186ab6e2ba8f59958c615b14f826d3ccbfd0ed2375e35832046`.
