"""Validate a single after-close cohort and replay archived observations.

Inputs are explicit JSON values. This module never retrieves anything. A digest
binds the declared design, not the authenticity of an archive or its timestamp.
"""
from collections import defaultdict
from hashlib import sha256
import json

from research.offline.earnings_fixture import WINDOW
from research.offline.earnings_study import Event, Session, replay
from research.offline.estimate_gate import Estimate, Numbers, Target, pick_estimate
from research.offline.quote_replay import Tick
from research.offline.session_clock import session_clock, utc_ms
from research.offline.study_freeze import Study


def _unique(pairs):
    obj = {}
    for name, value in pairs:
        if name in obj:
            raise ValueError("Duplicate JSON field")
        obj[name] = value
    return obj


def _invalid_number(_):
    raise ValueError("Only integer units are accepted")


def decode(text):
    return json.loads(text, object_pairs_hook=_unique, parse_constant=_invalid_number,
                      parse_float=_invalid_number)


def _digest(obj):
    return sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"),
                             allow_nan=False).encode()).hexdigest()


def _fields(obj, required, label):
    if type(obj) is not dict or set(obj) != set(required.split()):
        raise ValueError(f"{label} must contain exactly these fields: {required}")


def _rows(rows, label):
    if type(rows) is not list:
        raise ValueError(f"Expected a list of {label}")
    return rows


def _identifier(value):
    if type(value) is not str or not value.strip() or value != value.strip():
        raise ValueError("Expected a nonempty, unpadded identifier")
    return value


def _target(data):
    _fields(data, "issuer fiscal_end period basis currency scale split_basis", "Target")
    target = Target(**data)
    if problem := target.problem():
        raise ValueError(problem)
    if (target.currency != "USD" or target.scale != "cents_per_share_and_sales_millions"
            or target.issuer != target.issuer.upper() or target.issuer == "SPY"):
        raise ValueError("Require a canonical stock ID, USD, EPS cents and sales millions")
    if target.basis not in ("GAAP", "adjusted") or target.split_basis != "original":
        raise ValueError("The pilot requires GAAP or adjusted values on the original share basis")
    return target


def _values(data):
    _fields(data, "eps sales", "Values")
    value = Numbers(**data)
    if not value.valid():
        raise ValueError("Invalid EPS or sales units")
    return value


def _match(row, roster):
    target = _target(row["target"])
    if roster.get(target.issuer) != target:
        raise ValueError("Unknown issuer or incompatible quarterly target")
    return target


def _prepare(design):
    _fields(design, "kind session frozen_at freeze_ref cost_bps missing_range "
            "consensus_source quote_source roster forecasts", "Design")
    if design["kind"] not in ("synthetic", "archive"):
        raise ValueError("Declare synthetic or archive inputs")
    for key in ("freeze_ref", "consensus_source", "quote_source"):
        _identifier(design[key])
    clock = session_clock(design["session"])
    frozen = utc_ms(design["frozen_at"])
    if not clock.close <= frozen < clock.midnight:
        raise ValueError("Freeze must be at or after the regular close on the release date")
    targets = tuple(_target(row) for row in _rows(design["roster"], "targets"))
    roster = {t.issuer: t for t in targets}
    if len(roster) != len(targets):
        raise ValueError("Only one target per issuer per release session")
    if any(t.fiscal_end >= design["session"] for t in targets):
        raise ValueError("Expected a completed fiscal quarter before the release date")
    estimates = []
    for row in _rows(design["forecasts"], "forecasts"):
        _fields(row, "target source ref revision published received values", "Forecast")
        if row["source"] != design["consensus_source"]:
            raise ValueError("Mixed forecast sources")
        _identifier(row["ref"])
        estimates.append(Estimate(_match(row, roster), row["revision"],
                                  utc_ms(row["published"]), utc_ms(row["received"]),
                                  None if row["values"] is None else _values(row["values"])))
    # Earliest *permitted* release is one millisecond after freeze. This design
    # does not use future announced release times to set the cutoff.
    study = Study(targets, clock.close, frozen, frozen + 1, estimates=tuple(estimates),
                  missing_range=tuple(_rows(design["missing_range"], "missing bounds")),
                  cost_bps=design["cost_bps"], decision_offset=clock.decision - clock.close)
    # Include feed IDs, archive references and window times in the outer receipt.
    # Reordering JSON keys is harmless. Reordering the input tape changes its receipt.
    receipt = _digest({"format": "after-close-v1", "design": design,
                       "study": study.digest(), "schedule": clock.timestamps()})
    return study, clock, roster, receipt


def freeze(design):
    study, clock, roster, receipt = _prepare(design)
    decisions = {}
    for key, target in roster.items():
        rows = (e for e in study.estimates if e.target == target)
        _, reason = pick_estimate(target, rows, close=study.cutoff, release=study.first_outcome)
        decisions[key] = reason or "eligible"
    return dict(receipt=receipt, kind=design["kind"], clocks=clock.timestamps(),
                forecast_status=decisions, timestamp_independently_verified=False)


def _books(rows, roster, clock, source):
    """One full-book snapshot per record. SPY has one common tape across slots."""
    books = defaultdict(list)
    for row in _rows(rows, "quotes"):
        _fields(row, "issuer source at received bid ask", "Quote")
        issuer = _identifier(row["issuer"])
        if (issuer != "SPY" and issuer not in roster) or row["source"] != source:
            raise ValueError("Wrong quote instrument or feed")
        at, received = utc_ms(row["at"]), utc_ms(row["received"])
        if received < at:
            raise ValueError("Receipt predates quote")
        for start in (clock.entry, clock.exit):
            if start <= at < start + 1000 * WINDOW:
                break
        else:
            raise ValueError("Quote outside the declared entry or exit minute")
        for side in ("bid", "ask"):
            price = row[side]
            if price is not None and type(price) is not int:
                raise ValueError("Expected integer cents or an explicit withdrawal")
            books[start, issuer].append(Tick(side, at - start, received - start, price))
    return books


def _timing(stock, market):
    """Inspect raw book timestamps, without changing eligibility or interpolating.

    The importer expands one full snapshot into two ticks. Use its bid row
    once, even if the quoted price itself is missing or invalid.
    """
    end = WINDOW * 1000

    def instants(ticks):
        return {q.at for q in ticks if q.side == "bid" and q.received < end}

    a, b = instants(stock), instants(market)
    shared = len(a & b)
    gap = 0 if shared else None
    if a and b and not shared:
        # Closest opposite-side timestamps are adjacent in the merged ordering.
        merged = sorted(a | b)
        gap = min(y - x for x, y in zip(merged, merged[1:]) if (x in a) != (y in a))
    return dict(stock_times=len(a), benchmark_times=len(b), shared_times=shared,
                closest_gap_ms=gap,
                late_snapshots=sum(q.side == "bid" and q.received >= end
                                   for tape in (stock, market) for q in tape))


def evaluate(packet, receipt):
    _fields(packet, "design observations", "Replay packet")
    design, observed = packet["design"], packet["observations"]
    study, clock, roster, calculated = _prepare(design)
    if calculated != receipt:
        raise ValueError("Archive design differs from supplied receipt")
    _fields(observed, "actuals quotes", "Observations")
    books = _books(observed["quotes"], roster, clock, design["quote_source"])
    events = []
    for row in _rows(observed["actuals"], "issuer results"):
        _fields(row, "target kind ref published received values", "Result")
        if row["kind"] != "issuer_release":
            raise ValueError("Conference calls and filing acceptance cannot date a release")
        _identifier(row["ref"])
        target = _match(row, roster)
        release, received = utc_ms(row["published"]), utc_ms(row["received"])
        if not study.frozen_at < release < clock.midnight or received < release:
            raise ValueError("Require an after-freeze release that evening and a valid receipt")
        entry = Session(0, tuple(books[clock.entry, target.issuer]), tuple(books[clock.entry, "SPY"]))
        exit_session = Session(study.horizon, tuple(books[clock.exit, target.issuer]),
                               tuple(books[clock.exit, "SPY"]))
        events.append(Event(target, release, received, _values(row["values"]), entry, exit_session))

    result = replay(study, study.digest(), events)
    alignment = {
        issuer: {name: _timing(books[start, issuer], books[start, "SPY"])
                 for name, start in (("entry", clock.entry), ("exit", clock.exit))}
        for issuer in roster
    }
    gaps = {row["issuer"]: row["eps"] for row in result["events"]
            if row["eps"] not in ("closed", "cash")}
    if gaps:
        status = "incomplete"
    elif not result["resolved_contrasts"]:
        status = "no_different_entries"
    else:
        status = "descriptive_only"
    # Abstention can leave zero cash P&L even when no data were supplied.
    # Never present that zero as a measured, fully observed comparison.
    return dict(status=status, gaps=gaps, kind=design["kind"], receipt=calculated,
                clocks=clock.timestamps(), quote_timing=alignment,
                observations_sha256=_digest(observed), timestamp_independently_verified=False,
                observed_incremental_bps=(result["incremental_bps"]
                                          if status == "descriptive_only" else None),
                accounting=result)
