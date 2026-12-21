"""Comparable analyst snapshots. A change in aggregate coverage is not an upgrade."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

_FIELDS = {"buy": "buy", "strong_buy": "strongBuy", "hold": "hold",
           "sell": "sell", "strong_sell": "strongSell"}


def _period(value: object) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        d = date.fromisoformat(value)
        return d if d.isoformat() == value else None
    except ValueError:
        return None


def recommendation_pair(rows: object, symbol: str) -> dict | None:
    """Pick two newest distinct reports. Never fill missing counts or skip a broken report."""
    if not isinstance(rows, list):
        return None
    periods = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("symbol", symbol) != symbol:
            return None
        period = _period(row.get("period"))
        if period is None:
            return None
        counts = {k: row.get(v) for k, v in _FIELDS.items()}
        if any(type(n) is not int or n < 0 for n in counts.values()):
            return None
        if period in periods and periods[period] != counts:
            return None
        periods[period] = counts
    if len(periods) < 2:
        return None
    current, prior = sorted(periods, reverse=True)[:2]
    return {**periods[current], "period": current.isoformat(),
            "prev_period": prior.isoformat(),
            **{"prev_" + k: n for k, n in periods[prior].items()}}


@dataclass(frozen=True)
class RecommendationChange:
    buy: int
    hold: int
    sell: int
    prior_buy: int
    prior_total: int

    @property
    def total(self) -> int:
        return self.buy + self.hold + self.sell

    @property
    def share(self) -> float:
        return self.buy / self.total

    @property
    def prior_share(self) -> float:
        return self.prior_buy / self.prior_total

    @property
    def delta(self) -> float:
        return self.share - self.prior_share

    @property
    def direction(self) -> str:
        return "up" if self.delta > 0 else "down" if self.delta < 0 else "flat"


def comparable_ratings(data: dict, as_of: date) -> RecommendationChange | None:
    """Legacy rows with absent strong categories remain unknown. Never rewrite history."""
    data = data.get("comparable_ratings", data)
    if not isinstance(data, dict):
        return None
    current = _period(data.get("period"))
    prior = _period(data.get("prev_period"))
    if not current or not prior or not prior < current <= as_of:
        return None
    for prefix in ("", "prev_"):
        for key in _FIELDS:
            n = data.get(prefix + key)
            if type(n) is not int or n < 0:
                return None
    result = RecommendationChange(
        data["buy"] + data["strong_buy"], data["hold"],
        data["sell"] + data["strong_sell"],
        data["prev_buy"] + data["prev_strong_buy"],
        sum(data["prev_" + key] for key in _FIELDS),
    )
    return result if result.total and result.prior_total else None
