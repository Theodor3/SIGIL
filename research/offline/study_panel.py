"""Compare locked cohorts with exact, descriptive concentration checks.

The unit is one original cash slot. Entry weeks use ISO weeks of the actual
entry session. Leave-one-out results are sensitivity checks, not p-values.
"""
from collections import defaultdict
from datetime import date
from fractions import Fraction

from research.offline.earnings_archive import evaluate


def _mean(total, count):
    return Fraction(total, count) if count else None


def _sign(value):
    return (value > 0) - (value < 0)


def _influence(rows, key):
    """Subtract one group's whole subtotal and slot count, retaining cash slots."""
    groups = defaultdict(list)
    for row in rows:
        groups[row[key]].append(row)
    total = sum(r["delta"] for r in rows)
    count = sum(r["contrast"] for r in rows)
    cases = []
    for name, group in sorted(groups.items()):
        remaining = len(rows) - len(group)
        support = count - sum(r["contrast"] for r in group)
        subtotal = sum(r["delta"] for r in group)
        value = _mean(total - subtotal, remaining) if support else None
        cases.append(dict(removed=name, removed_slots=len(group), remaining_slots=remaining,
                          remaining_contrasts=support, mean_bps=value,
                          sign_changed=value is not None and _sign(total) != _sign(value)))
    supported = [c for c in cases if c["mean_bps"] is not None]
    return dict(groups=len(groups), unsupported=len(cases) - len(supported),
                sign_changes=sum(c["sign_changed"] for c in cases),
                lowest=min(supported, key=lambda c: c["mean_bps"], default=None),
                highest=max(supported, key=lambda c: c["mean_bps"], default=None),
                cases=cases)


def compare_panel(packets, receipts):
    """Require a separately supplied, ordered roster of cohort receipts."""
    if (type(packets) is not list or not packets or type(receipts) not in (list, tuple)
            or len(packets) != len(receipts)):
        raise ValueError("Provide every planned cohort and its receipt")
    policy = None
    seen = set()
    sessions = set()
    gaps, rows, cohorts = [], [], []
    for packet, receipt in zip(packets, receipts):
        result = evaluate(packet, receipt)
        design = packet["design"]
        current = {k: design[k] for k in ("kind", "cost_bps", "missing_range",
                                          "consensus_source", "quote_source")}
        if policy is not None and policy != current:
            raise ValueError("Cannot pool different policies, inputs or study kinds")
        policy = current
        session = design["session"]
        if session in sessions:
            raise ValueError("Duplicate release session")
        sessions.add(session)
        day = date.fromisoformat(result["clocks"]["entry"][:10])
        year, week, _ = day.isocalendar()
        entry_week = f"{year}-W{week:02d}"
        cohorts.append(dict(session=session, entry_week=entry_week, receipt=receipt,
                            observations_sha256=result["observations_sha256"],
                            status=result["status"]))
        for event in result["accounting"]["events"]:
            issuer = event["issuer"]
            identity = issuer, event["fiscal_end"]
            if identity in seen:
                raise ValueError("Issuer-quarter appears in multiple sessions")
            seen.add(identity)
            gap = result["gaps"].get(issuer)
            if gap:
                gaps.append(dict(session=session, issuer=issuer, reason=gap))
            left, right = event["eps_sales_net_bps"], event["eps_net_bps"]
            rows.append(dict(issuer=issuer, week=entry_week,
                             contrast=event["eps"] == "closed" and event["eps_sales"] == "cash",
                             delta=None if gap else left - right))

    contrasts = [r for r in rows if r["contrast"]]
    status = "incomplete" if gaps else "descriptive_only" if contrasts else "no_different_entries"
    output = dict(policy=policy, cohorts=cohorts, slots=len(rows), status=status, gaps=gaps,
                  priced_contrasts=len(contrasts), contrast_issuers=len({r["issuer"] for r in contrasts}),
                  contrast_weeks=len({r["week"] for r in contrasts}),
                  mean_bps=None, leave_out_week=None, leave_out_issuer=None,
                  timestamp_independently_verified=False)
    if status == "descriptive_only":
        output.update(mean_bps=_mean(sum(r["delta"] for r in rows), len(rows)),
                      leave_out_week=_influence(rows, "week"),
                      leave_out_issuer=_influence(rows, "issuer"))
    return output
