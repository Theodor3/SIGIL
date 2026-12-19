"""Analyst revision signal — tracks changes in analyst recommendations."""
from __future__ import annotations

from typing import TYPE_CHECKING

from api.signals.base import Signal, SignalOutput
from api.data.recommendations import comparable_ratings

if TYPE_CHECKING:
    from api.data.context import PipelineContext


class AnalystRevisionSignal(Signal):
    @property
    def name(self) -> str:
        return "analyst_revision"

    @property
    def version(self) -> str:
        return "1.1"

    @property
    def default_weight(self) -> float:
        return 0.07

    @property
    def category(self) -> str:
        return "sentiment"

    @property
    def description(self) -> str:
        return "Compares positive recommendation shares across two reported periods"

    @property
    def tags(self) -> list[str]:
        return ["sentiment", "analyst", "revision"]

    async def compute(self, ctx: PipelineContext) -> list[SignalOutput]:
        results = []
        for ticker in ctx.universe:
            estimates = ctx.analyst_estimates.get(ticker)
            if not estimates:
                results.append(SignalOutput(ticker, 0.5, 0.0, {"reason": "no_data"}))
                continue

            ratings = comparable_ratings(estimates, ctx.as_of_date)
            if ratings is None:
                results.append(SignalOutput(ticker, 0.5, 0.0, {"reason": "incomparable_ratings"}))
                continue
            buy, hold, sell, total = ratings.buy, ratings.hold, ratings.sell, ratings.total
            current_sentiment = ratings.share
            prev_sentiment = ratings.prior_share
            revision_delta = ratings.delta
            score = max(current_sentiment * 0.6 + max(revision_delta, 0) * 2.0 * 0.4, 0)

            confidence = min(0.3 + 0.05 * total, 0.9)

            results.append(SignalOutput(
                ticker=ticker,
                score=min(score, 1.0),
                confidence=confidence,
                metadata={
                    "buy": buy,
                    "hold": hold,
                    "sell": sell,
                    "total_analysts": total,
                    "previous_total_analysts": ratings.prior_total,
                    "current_sentiment": round(current_sentiment, 3),
                    "prev_sentiment": round(prev_sentiment, 3),
                    "revision_delta": round(revision_delta, 3),
                },
            ))
        return results
