"""Small synthetic European-option study. Write JSON to stdout, never query a feed.

Run with a disposable Python environment containing QuantLib 1.44.
No estimated probabilities, actual prices, account selection or broker tools.
"""
import json
import math

import QuantLib as ql

DAY = ql.Date(15, 12, 2026)
EXPIRY = DAY + 30
RATE = 0.04
MULTIPLIER = 100


def value(day, spot, volatility):
    ql.Settings.instance().evaluationDate = day
    clock = ql.Actual365Fixed()
    curve = ql.YieldTermStructureHandle(ql.FlatForward(day, RATE, clock))
    vol = ql.BlackVolTermStructureHandle(
        ql.BlackConstantVol(day, ql.NullCalendar(), volatility, clock))
    process = ql.BlackScholesProcess(ql.QuoteHandle(ql.SimpleQuote(spot)), curve, vol)
    engine = ql.AnalyticEuropeanEngine(process)

    def price(kind, strike):
        contract = ql.VanillaOption(ql.PlainVanillaPayoff(kind, strike),
                                    ql.EuropeanExercise(EXPIRY))
        contract.setPricingEngine(engine)
        return contract.NPV()

    call = price(ql.Option.Call, 100)
    put = price(ql.Option.Put, 100)
    higher = price(ql.Option.Call, 105)
    assert abs(call-put-(spot-100*math.exp(-RATE*(EXPIRY-day)/365))) < 1e-8
    assert 0 <= call-higher <= 5
    return {"cash": 0.0, "one_share": spot, "call": MULTIPLIER*call,
            "call_spread": MULTIPLIER*(call-higher), "straddle": MULTIPLIER*(call+put)}


def study():
    previous = ql.Settings.instance().evaluationDate
    try:
        start = value(DAY, 100.0, 0.50)
        data = []
        for sigma in [0.25, 0.50, 0.75]:
            for spot in [90, 95, 100, 102, 105, 110]:
                marks = value(DAY+1, float(spot), sigma)
                data.append(dict(spot=spot, iv=sigma, gross_pnl_usd={
                    key: round(marks[key]-debit, 2) for key, debit in start.items()}))
        return {"quantlib": ql.__version__, "scope": "synthetic, gross USD, unequal capital",
                "model": "European, no dividends, 4% continuous rate, 30 actual/365 days",
                "entry": "spot 100, IV 50%, 100 call, 100/105 calls, 100 straddle, 100x",
                "exit": "model mark one day later, no spread, fees or interest on idle cash",
                "entry_debit_usd": {k: round(v, 2) for k, v in start.items()}, "scenarios": data}
    finally:
        ql.Settings.instance().evaluationDate = previous


if __name__ == "__main__":
    print(json.dumps(study(), indent=2))
