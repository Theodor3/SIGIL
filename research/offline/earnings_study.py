"""Synthetic EPS versus EPS-and-sales replay. No provider or application imports.

The event clock is relative to the preceding close. Quote clocks restart at
09:40 in each labeled session. Costs apply once to the stock entry notional.
"""
from dataclasses import dataclass
from fractions import Fraction

from research.offline.earnings_fixture import CASH, WINDOW
from research.offline.estimate_gate import Estimate, Numbers, Target, pick_estimate
from research.offline.paired_returns import bounds
from research.offline.quote_replay import Tick, first_match
from research.offline.study_freeze import Study


@dataclass(frozen=True)
class Session:
    offset: int
    stock: tuple[Tick, ...]
    market: tuple[Tick, ...]


@dataclass(frozen=True)
class Event:
    target: Target
    release: int
    received: int
    actual: Numbers
    entry: Session | None
    exit: Session | None


def _fill(session, offset, side, study):
    if session is None:
        return None, {"missing_session": 1}
    if type(session.offset) is not int or session.offset != offset:
        return None, {"wrong_session": 1}
    return first_match(session.stock, session.market, side,
                       window=WINDOW * 1000, max_age=study.max_age_ms)


def _slot(study, event):
    """The two rules share an entry, size, cost and mark whenever both enter."""
    if event is None:
        return "missing_event", False, 0, {}
    if (type(event.release) is not int or type(event.received) is not int
            or not study.first_outcome <= event.release <= event.received <= study.cutoff + study.decision_offset):
        return "invalid_release_clock", False, 0, {}
    if not isinstance(event.actual, Numbers) or not event.actual.valid():
        return "invalid_actual", False, 0, {}
    rows = (row for row in study.estimates if row.target == event.target)
    estimate, reason = pick_estimate(event.target, rows,
                                     close=study.cutoff, release=event.release)
    if reason:
        return reason, False, 0, {}
    if event.actual.eps <= estimate.eps:
        return "cash", False, 0, {}
    both = event.actual.sales > estimate.sales
    entry, rejected = _fill(event.entry, 0, "ask", study)
    audit = {"entry_rejections": rejected}
    if entry is None or entry.price > CASH:
        if entry is not None:
            audit["entry_rejections"]["over_budget"] = 1
        return "no_entry", both, 0, audit
    shares = CASH // entry.price
    audit.update(shares=shares, entry_ms=entry.elapsed_ms)
    exit_fill, rejected = _fill(event.exit, study.horizon, "bid", study)
    audit["exit_rejections"] = rejected
    if exit_fill is None:
        return "unresolved", both, None, audit
    audit["exit_ms"] = exit_fill.elapsed_ms
    invested = shares * entry.price
    stock = shares * (exit_fill.price - entry.price)
    market = Fraction(invested * (exit_fill.benchmark - entry.benchmark), entry.benchmark)
    cost = Fraction(invested * study.cost_bps, 10_000)
    net_bps = (stock - market - cost) * 10_000 / CASH
    return "closed", both, net_bps, audit


def replay(study, expected_digest, events):
    """Keep every slot. Excess means are across equal cash slots including abstentions."""
    if study.digest() != expected_digest:
        raise ValueError("Study differs from frozen receipt")
    by_target = {}
    for event in events:
        if event.target not in study.roster or event.target in by_target:
            raise ValueError("Outside roster or duplicate event")
        by_target[event.target] = event
    evidence = []
    different_entries = resolved_contrasts = 0
    eps, both, shared = {}, {}, []
    for slot, target in enumerate(study.roster, 1):
        state, same, net, details = _slot(study, by_target.get(target))
        sales_state = state
        if not same and state in {"closed", "no_entry", "unresolved"}:
            sales_state = "cash"
        eps[slot] = net
        both[slot] = net if same else 0
        if same and net is None:
            shared.append(slot)
        if not same and state in {"closed", "unresolved"}:
            different_entries += 1
            resolved_contrasts += int(state == "closed")
        evidence.append(dict(issuer=target.issuer, fiscal_end=target.fiscal_end,
                             eps=state, eps_sales=sales_state,
                             eps_net_bps=eps[slot], eps_sales_net_bps=both[slot], **details))

    def summary(key, values):
        states = [e[key] for e in evidence]
        return dict(entered=states.count("closed") + states.count("unresolved"),
                    closed=states.count("closed"), unresolved=states.count("unresolved"),
                    mean_net_bps=None if None in values.values() else
                    sum(values.values(), Fraction()) / len(values))

    paired = bounds(list(eps), both, eps, *study.missing_range, identical=shared)
    unknown = len(eps) - paired.complete - len(shared)
    return dict(digest=expected_digest, slots=len(eps), events=evidence,
                eps=summary("eps", eps), eps_sales=summary("eps_sales", both),
                different_entries=different_entries, resolved_contrasts=resolved_contrasts,
                shared_unpriced=len(shared), unresolved_differences=unknown,
                incremental_bps=None if unknown else paired.lower,
                missing_leg_range_bps=study.missing_range,
                incremental_range_bps=(paired.lower, paired.upper))


def fixture(cost_bps=5):
    """One close, one missing estimate, one missed entry and one missing exit."""
    roster = tuple(Target(name, "2026-09-30") for name in ("AAA", "BBB", "CCC", "DDD"))
    forecasts = tuple(Estimate(t, 1, -1, 0, Numbers(100, 100))
                      for t in roster if t.issuer != "BBB")
    study = Study(roster, cutoff=0, frozen_at=1, first_outcome=20,
                  cost_bps=cost_bps, estimates=forecasts)

    def book(bid, at=0):
        return Tick("bid", at, at, bid), Tick("ask", at, at, bid + 1)

    entry = Session(0, book(4999), book(39999))
    exit_session = Session(5, book(5200), book(40400))
    events = []
    for target in roster:
        events.append(Event(
            target, 20, 22,
            Numbers(110, 98 if target.issuer == "AAA" else 110),
            Session(0, book(4999), book(39999, 1)) if target.issuer == "CCC" else entry,
            None if target.issuer == "DDD" else exit_session,
        ))
    return study, events
