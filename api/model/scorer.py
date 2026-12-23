"""Alpha model — group-based weighting, regime tilts, gating, ranking."""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, replace
from pathlib import Path

from api.regime.models import RegimeSnapshot
from api.signals.base import SignalOutput
from api.model.signal_scope import legacy_only, RoutedOutputs

_CONFIG_PATH = Path(__file__).resolve().parent.parent / "config" / "alpha_model.json"


@dataclass
class ScoredTicker:
    ticker: str
    final_score: float
    confidence: float
    signal_scores: dict[str, float]
    eligible: bool
    gate_flags: dict[str, bool]


def _finite_number(value) -> bool:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _resolve_weights(config: dict) -> dict[str, float]:
    """Convert group-based config into flat signal weights that sum to ~1.0."""
    groups = config.get("groups")
    if not groups:
        raw = config.get("weights", {})
        total = sum(raw.values()) or 1.0
        return {k: v / total for k, v in raw.items()}

    flat: dict[str, float] = {}
    for group_name, group in groups.items():
        budget = group["budget"]
        signals = group["signals"]
        rel_total = sum(signals.values()) or 1.0
        for sig_name, rel_weight in signals.items():
            flat[sig_name] = budget * (rel_weight / rel_total)
    return flat


def load_weights() -> dict[str, float]:
    """Load and resolve weights from alpha_model.json."""
    with open(_CONFIG_PATH) as f:
        config = json.load(f)
    return _resolve_weights(config)


def score_universe(
    signal_outputs: dict[str, list[SignalOutput]],
    weights: dict[str, float],
    regime: RegimeSnapshot,
    gates: dict | None = None,
) -> list[ScoredTicker]:
    """The default ranking never consumes forecasts with explicit horizons."""
    return _combine(legacy_only(signal_outputs), weights, regime, gates)


def research_rankings(routed: RoutedOutputs, weights, regime, gates=None):
    """One immutable decision, separate exact horizons. No portfolio eligibility."""
    result = {}
    for horizon, signals in sorted(routed.groups.items()):
        ranked = _combine(signals, weights, regime, gates)
        result[horizon] = [
            replace(row, eligible=False, gate_flags={**row.gate_flags, "research_only": True})
            for row in ranked if row.gate_flags["signal_evidence"]
        ]
    return result


def _combine(signal_outputs, weights, regime, gates):
    """Combine only the rows admitted to one channel."""
    gates = gates or {}
    min_confidence = gates.get("min_confidence", 0.58)

    resolved = load_weights()
    # Merge: use resolved weights, but let caller override for any signal not in config
    for sig_name in weights:
        if sig_name not in resolved:
            resolved[sig_name] = weights[sig_name]

    signal_by_ticker: dict[str, dict[str, SignalOutput]] = {}
    for sig_name, outputs in signal_outputs.items():
        for out in outputs:
            signal_by_ticker.setdefault(out.ticker, {})[sig_name] = out

    results = []
    for ticker in sorted(signal_by_ticker):
        scores = signal_by_ticker.get(ticker, {})
        weighted_sum = 0.0
        total_weight = 0.0
        signal_scores = {}
        confidences = []

        for sig_name, weight in resolved.items():
            out = scores.get(sig_name)
            if (out and _finite_number(weight) and weight > 0
                    and _finite_number(out.score) and 0 <= out.score <= 1
                    and _finite_number(out.confidence) and 0 < out.confidence <= 1):
                tilt = regime.factor_tilts.get(sig_name, 1.0)
                if not _finite_number(tilt) or tilt <= 0:
                    continue
                effective_weight = weight * out.confidence
                weighted_sum += out.score * effective_weight * tilt
                total_weight += effective_weight
                signal_scores[sig_name] = round(out.score, 4)
                confidences.append(out.confidence)

        has_evidence = (total_weight > 0 and math.isfinite(total_weight)
                        and math.isfinite(weighted_sum))
        if not has_evidence:
            signal_scores = {}
        final = weighted_sum / max(total_weight, 0.01) if has_evidence else 0.0
        avg_conf = sum(confidences) / len(confidences) if has_evidence else 0.0
        eligible = has_evidence and avg_conf >= min_confidence

        results.append(ScoredTicker(
            ticker=ticker,
            final_score=round(final, 6),
            confidence=round(avg_conf, 4),
            signal_scores=signal_scores,
            eligible=eligible,
            gate_flags={"confidence": eligible, "signal_evidence": has_evidence},
        ))

    results.sort(key=lambda x: x.final_score, reverse=True)
    return results
