"""Offline scenario builder. This standalone process owns its QuantLib date setting."""
import argparse
import hashlib
import json
import math
from datetime import date, timedelta
from pathlib import Path

import QuantLib as ql

FIELDS = {"format", "label", "as_of", "expiry", "holding_days", "spot_usd", "strike_usd",
          "upper_strike_usd", "multiplier", "rate_pct", "dividend_yield_pct",
          "volatility_pct", "spot_shocks_pct", "vol_shocks_pp"}


def number(x, low, high, field):
    if type(x) not in (int, float) or not low <= x <= high or not math.isfinite(x):
        raise ValueError(f"{field} must be between {low} and {high}")
    return float(x)


def shocks(values, low, high):
    if not isinstance(values, list) or not 1 <= len(values) <= 15:
        raise ValueError("Use one to fifteen shocks per axis")
    axis = [number(x, low, high, "Shock") for x in values]
    if sorted(set(axis)) != axis or 0 not in axis:
        raise ValueError("Each shock axis must be strictly increasing and include zero")
    return axis


def qdate(d):
    return ql.Date(d.day, d.month, d.year)


def marks(d, expiry, spot, sigma, rate, dividend, strike, upper, multiplier):
    today = qdate(d)
    ql.Settings.instance().evaluationDate = today
    dc = ql.Actual365Fixed()
    def curve(yield_rate):
        return ql.YieldTermStructureHandle(ql.FlatForward(today, yield_rate, dc))
    vol = ql.BlackVolTermStructureHandle(ql.BlackConstantVol(today, ql.NullCalendar(), sigma, dc))
    process = ql.BlackScholesMertonProcess(ql.QuoteHandle(ql.SimpleQuote(spot)),
                                            curve(dividend), curve(rate), vol)
    engine = ql.AnalyticEuropeanEngine(process)
    def leg(side, k):
        contract = ql.VanillaOption(ql.PlainVanillaPayoff(side, k), ql.EuropeanExercise(qdate(expiry)))
        contract.setPricingEngine(engine)
        return {"mark": multiplier * contract.NPV(), "delta": multiplier * contract.delta(),
                "gamma": multiplier * contract.gamma(), "theta": multiplier * contract.theta() / 365,
                "vega": multiplier * contract.vega() / 100, "rho": multiplier * contract.rho() / 100}
    call = leg(ql.Option.Call, strike)
    put = leg(ql.Option.Put, strike)
    high = leg(ql.Option.Call, upper)
    return {"call": call, "put": put,
            "call_spread": {key: call[key] - high[key] for key in call},
            "straddle": {key: call[key] + put[key] for key in call}}


def report(spec):
    if not isinstance(spec, dict) or set(spec) != FIELDS or spec.get("format") != "sigil.option-input.v1":
        raise ValueError("Use the exact fields in the Sigil example input")
    if not isinstance(spec["label"], str) or not 1 <= len(spec["label"].strip()) <= 72:
        raise ValueError("Give the hypothetical case a short label")
    entry = date.fromisoformat(spec["as_of"])
    expiry = date.fromisoformat(spec["expiry"])
    if (entry.isoformat() != spec["as_of"] or expiry.isoformat() != spec["expiry"]
            or not 1901 <= entry.year <= expiry.year <= 2199):
        raise ValueError("Dates must be YYYY-MM-DD within QuantLib's 1901–2199 range")
    days = spec["holding_days"]
    if type(days) is not int or not 1 <= days < (expiry - entry).days:
        raise ValueError("Holding days must be positive and end strictly before expiration")
    exit_day = entry + timedelta(days=days)
    spot = number(spec["spot_usd"], 0.01, 1e7, "Spot")
    k = number(spec["strike_usd"], 0.01, 1e7, "Strike")
    k2 = number(spec["upper_strike_usd"], 0.01, 1e7, "Upper strike")
    mult = spec["multiplier"]
    if k2 <= k or type(mult) is not int or not 1 <= mult <= 10000:
        raise ValueError("Use an upper strike above the first and multiplier from 1 to 10,000")
    rate = number(spec["rate_pct"], -10, 80, "Rate") / 100
    dividend = number(spec["dividend_yield_pct"], 0, 80, "Dividend yield") / 100
    vol = number(spec["volatility_pct"], 0.01, 500, "Volatility")
    spot_axis = shocks(spec["spot_shocks_pct"], -99, 1000)
    vol_axis = shocks(spec["vol_shocks_pp"], 0.01 - vol, 500 - vol)
    previous = ql.Settings.instance().evaluationDate
    try:
        base = marks(entry, expiry, spot, vol/100, rate, dividend, k, k2, mult)
        scenarios = []
        for dv in vol_axis:
            for ds in spot_axis:
                shocked = spot * (1 + ds / 100)
                values = marks(exit_day, expiry, shocked, (vol+dv)/100, rate, dividend, k, k2, mult)
                for position, v in values.items():
                    v["pnl"] = v["mark"] - base[position]["mark"]
                scenarios.append({"spot_shock_pct": ds, "vol_shock_pp": dv,
                                  "spot_usd": shocked, "volatility_pct": vol + dv, "positions": values})
        return {"format": "sigil.option-report.v1", "quantlib": ql.__version__,
                "scope": "hypothetical", "model": "European BSM, Actual/365 Fixed, continuous yields",
                "inputs": spec, "exit_date": exit_day.isoformat(), "base": base, "scenarios": scenarios}
    finally:
        ql.Settings.instance().evaluationDate = previous


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path, help="New private JSON file")
    args = parser.parse_args()
    raw = args.input.read_bytes()
    if len(raw) > 65536:
        parser.error("Input exceeds 64 KiB")
    data = report(json.loads(raw.decode("utf-8-sig")))
    data["input_sha256"] = hashlib.sha256(raw).hexdigest()
    encoded = json.dumps(data, allow_nan=False, indent=2)
    with args.output.open("x", encoding="utf-8") as out:
        out.write(encoded + "\n")


if __name__ == "__main__":
    main()
