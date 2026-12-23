"""Separate research predictions by horizon before any legacy storage or scoring."""
from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from api.signals.base import SignalOutput

_SCOPE_FILE = Path(__file__).resolve().parents[1] / "config" / "signal_scopes.json"
Unit = Literal["minute", "session", "calendar_day"]
_SYMBOL = re.compile(r"[A-Z][A-Z0-9.-]{0,11}")


@dataclass(frozen=True)
class SignalScope:
    unit: Unit
    count: int
    tickers: tuple[str, ...] | None = None

    def __post_init__(self):
        if self.unit not in ("minute", "session", "calendar_day"):
            raise ValueError("Unknown horizon unit")
        if type(self.count) is not int or self.count < 1:
            raise ValueError("Positive integer horizon required")
        if self.tickers is not None:
            if (not isinstance(self.tickers, tuple) or not self.tickers
                    or any(not isinstance(t, str) or not _SYMBOL.fullmatch(t) for t in self.tickers)
                    or len(set(self.tickers)) != len(self.tickers)):
                raise ValueError("Use unique uppercase ticker symbols")

    def meta(self):
        return {"mode": "research", "unit": self.unit, "count": self.count,
                "tickers": list(self.tickers) if self.tickers is not None else None}


def _unique(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise ValueError(f"Duplicate scope field {k}")
        result[k] = v
    return result


@lru_cache(maxsize=1)
def policies():
    """Invalid policy configuration must never quietly restore broad eligibility."""
    config = json.loads(_SCOPE_FILE.read_text(encoding="utf-8"), object_pairs_hook=_unique)
    if (set(config) != {"schema_version", "signals"} or type(config["schema_version"]) is not int
            or config["schema_version"] != 1 or not isinstance(config["signals"], dict)):
        raise ValueError("Invalid scope configuration")
    scopes = {}
    for name, fields in config["signals"].items():
        if not isinstance(fields, dict) or not re.fullmatch(r"[a-z][a-z0-9_]*", name):
            raise ValueError("Invalid signal scope entry")
        if fields.get("tickers") is not None:
            if not isinstance(fields["tickers"], list):
                raise ValueError("Ticker allowlist must be a list")
            fields["tickers"] = tuple(fields["tickers"])
        scopes[name] = SignalScope(**fields)
    return MappingProxyType(scopes)


def scope_meta(name):
    policy = policies().get(name)
    return policy.meta() if policy else {
        "mode": "legacy", "unit": None, "count": None, "tickers": None,
    }


def instant(value: datetime | str) -> datetime:
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timezone-aware signal timestamps required")
    return value.astimezone(timezone.utc)


def marked(out) -> bool:
    return (getattr(out, "scope", None) is not None or getattr(out, "available_at", None) is not None
            or getattr(out, "expires_at", None) is not None)


def legacy_only(outputs):
    """A partial contract cannot be interpreted as a legacy score."""
    configured = policies()
    return {name: values for name, values in outputs.items()
            if name not in configured and not any(marked(out) for out in values)}


@dataclass
class RoutedOutputs:
    legacy: dict[str, list[SignalOutput]] = field(default_factory=dict)
    groups: dict[tuple[Unit, int], dict[str, list[SignalOutput]]] = field(default_factory=dict)
    rejected: Counter[str] = field(default_factory=Counter)


def route_outputs(outputs, decision_at, universe) -> RoutedOutputs:
    """A run can carry many clocks, but no research output can enter the daily path."""
    decision = instant(decision_at)
    names = set(universe)
    configured = policies()
    result = RoutedOutputs()
    for name, values in outputs.items():
        policy = configured.get(name)
        # A research signal cannot accidentally emit a broad legacy row by
        # omitting one contract. Require an entire named batch to be untyped.
        if policy is None and not any(marked(out) for out in values):
            result.legacy[name] = values
            continue
        scoped = []
        seen = Counter()
        for out in values:
            scope = getattr(out, "scope", None)
            if scope is None:
                scope = policy
            if not isinstance(scope, SignalScope):
                result.rejected["invalid_scope"] += 1
                continue
            if policy and (scope.unit, scope.count) != (policy.unit, policy.count):
                result.rejected["wrong_horizon"] += 1
                continue
            ticker = getattr(out, "ticker", None)
            if not isinstance(ticker, str) or not _SYMBOL.fullmatch(ticker) or ticker not in names:
                result.rejected["out_of_scope"] += 1
                continue
            # Reject duplicate as-of identities before screening for validity.
            # An expired or broken update must never resurrect an older score.
            # Future updates do not participate in the as-of decision.
            key = (scope.unit, scope.count)
            try:
                start = instant(out.available_at)
            except (AttributeError, ValueError, OverflowError, TypeError):
                seen[key, ticker] += 1
                result.rejected["invalid_time"] += 1
                continue
            if start > decision:
                result.rejected["not_yet_available"] += 1
                continue
            seen[key, ticker] += 1
            if any(s and s.tickers is not None and ticker not in s.tickers for s in (scope, policy)):
                result.rejected["out_of_scope"] += 1
                continue
            try:
                end = instant(out.expires_at)
            except (AttributeError, ValueError, OverflowError, TypeError):
                result.rejected["invalid_time"] += 1
                continue
            if end <= start:
                result.rejected["invalid_window"] += 1
                continue
            if decision >= end:
                result.rejected["expired"] += 1
                continue
            if not (type(out.score) in (int, float) and 0 <= out.score <= 1
                    and type(out.confidence) in (int, float) and 0 < out.confidence <= 1):
                result.rejected["invalid_evidence"] += 1
                continue
            scoped.append((key, out))
        for key, out in scoped:
            if seen[key, out.ticker] != 1:
                result.rejected["duplicate"] += 1
                continue
            result.groups.setdefault(key, {}).setdefault(name, []).append(out)
    return result
