"""Historical, long-only energy reversal comparisons. No live scoring or I/O.

A state is fixed for an entire reporting quarter. On the original review dates,
the gate leaves excluded reports at a zero raw score. The static control uses
the fraction of eligible reports in that state over this whole sample, so only
the control uses hindsight. It does not match realized risk or turnover.
"""
from dataclasses import replace

import numpy as np

from . import drift_study, league, reversal_replay as reversal, run

AXES = ("vol", "oil", "trend", "corr")
SIDES = (("high", True), ("low", False))
FIELDS = ("equity", "returnPct", "cost", "maxDrawdownPct", "turnoverPct")


def plans(days, rows, start, stop, states):
    """Compile the same observation calendar for all gates and both cost tests."""
    if not rows:
        raise ValueError("No matched disclosures")
    quarters = {r.quarter for r in rows}
    for q in quarters:
        entry = states.get(q) if isinstance(states, dict) else None
        if not isinstance(entry, dict) or any(type(entry.get(k)) is not bool for k in AXES):
            raise ValueError(f"Missing or invalid regime for {q}")

    original = reversal.instructions(days, rows, start, stop)
    decisions = {d: dict(equal=book["equal"], always=book["reversal"])
                 for d, book in original.items()}
    decisions[days[start]]["spy"] = original[days[start]]["spy"]
    counts = {}
    for axis in AXES:
        for side, flag in SIDES:
            key = f"{axis}_{side}"
            selected = {q for q in quarters if states[q][axis] is flag}
            count = sum(r.quarter in selected for r in rows)
            share = count / len(rows)
            counts[key] = dict(reports=count, waves=len(selected), share=share)

            # Keep every announcement and expiry in the schedule. Zero the
            # ineligible signal before centering across all five names.
            neutralized = [r if r.quarter in selected else replace(r, prior=0)
                           for r in rows]
            gated = reversal.instructions(days, neutralized, start, stop)
            for d, book in decisions.items():
                book[key] = gated[d]["reversal"]
                # Sizing is affine in the scores. Mixing target weights here
                # scales all raw tilts before the shared cost-aware simulation.
                book[key+"_static"] = {
                    name: share * weight + (1-share) * book["equal"][name]
                    for name, weight in book["always"].items()}
    return decisions, counts


def _summary(result, counts):
    books = {row["strategy"]: {k: row[k] for k in FIELDS} for row in result["standings"]}
    axes = {}
    for axis in AXES:
        axes[axis] = {}
        for side, _ in SIDES:
            key = f"{axis}_{side}"
            gate, static = books[key], books[key+"_static"]
            value = gate["returnPct"]
            axes[axis][side] = dict(
                **counts[key], gate=gate, static=static,
                vsAlwaysPp=value-books["always"]["returnPct"],
                vsStaticPp=value-static["returnPct"],
                vsEqualPp=value-books["equal"]["returnPct"])
    return dict(bps=result["bps"], equal=books["equal"], always=books["always"], axes=axes)


def replay(bars, packet, bounds, states):
    """Use quarter-end states supplied by the study, never a later revision."""
    days = drift_study._validate(bars)
    start, stop = (days.index(day)-1 for day in bounds)
    if start < reversal.WINDOW or stop <= start or bounds[1] > packet["asof"]:
        raise ValueError("Invalid opening marks")
    rows = reversal.signals(bars, days, packet, start, stop)
    decisions, counts = plans(days, rows, start, stop, states)
    dates = days[start:stop+2]
    marks = np.array([[bars[n][d][0] for n in reversal.NAMES] for d in dates])

    def evaluate(bps):
        result = league.run(dates, reversal.NAMES, marks, decisions, run.INIT, bps)
        return _summary(result, counts)

    return dict(first=dates[1], last=dates[-1], reports=len(rows),
                waves=len({r.quarter for r in rows}), reviews=len(decisions),
                base=evaluate(run.BPS), stress=evaluate(25))

