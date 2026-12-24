import terms from "../OptionScenarios/example.json" with { type: "json" };

const { spot_usd: spot, strike_usd: strike, multiplier, holding_days } = terms;
const days = (Date.parse(terms.expiry) - Date.parse(terms.as_of)) / 86_400_000;
const rate = terms.rate_pct / 100;
const yieldRate = terms.dividend_yield_pct / 100;

// Integrate the standard normal density term by term. The fixed scenario
// bounds keep |d1| and |d2| below 1.6. This is not a general tail estimator.
function normal(z: number) {
  let term = z, integral = z;
  for (let n = 1; n <= 20; n++) {
    term *= -z * z / (2 * n);
    integral += term / (2 * n + 1);
  }
  return 0.5 + integral / Math.sqrt(2 * Math.PI);
}

// One synthetic European call, Actual/365 Fixed, with continuous yields.
function call(price: number, iv: number, daysLeft: number) {
  const t = daysLeft / 365;
  const sigmaRootT = iv / 100 * Math.sqrt(t);
  const d1 = (Math.log(price / strike) + (rate - yieldRate) * t) / sigmaRootT + sigmaRootT / 2;
  const d2 = d1 - sigmaRootT;
  return multiplier * (price * Math.exp(-yieldRate * t) * normal(d1)
    - strike * Math.exp(-rate * t) * normal(d2));
}
const entry = call(spot, terms.volatility_pct, days);

const noFill = (reason: string) => ({ ok: false as const, reason });

/**
 * Matched starting dollars. Move is in percent and IV is the exit level in
 * percent. Idle cash earns zero. The stock is sold and the call bought back
 * at theoretical marks. No spreads, fees, taxes, financing or early exercise.
 */
export function scenario(move: number, iv: number, capital = 10_000, shares = 100, contracts = 1) {
  if (!Number.isFinite(move) || move < -10 || move > 10)
    return noFill("Choose a stock move from −10% to +10%.");
  if (!Number.isFinite(iv) || iv < 25 || iv > 75)
    return noFill("Choose an exit volatility from 25% to 75%.");
  if (!Number.isFinite(capital) || capital < 0 || capital * 100 > Number.MAX_SAFE_INTEGER)
    return noFill("Enter a valid cash balance.");
  if (!Number.isSafeInteger(shares) || shares <= 0 || !Number.isSafeInteger(contracts) || contracts <= 0)
    return noFill("Use positive whole shares and contracts.");
  if (contracts * multiplier > shares)
    return noFill(`Each call requires ${multiplier} shares.`);

  // Never borrow against the premium to fund the shares.
  const committed = shares * spot;
  if (committed > capital) return noFill("Starting cash cannot cover the full share cost.");
  const residual = capital - committed;
  const stock = move === 0 ? 0 : committed * move / 100;
  const exitSpot = spot + spot * move / 100;
  const premium = contracts * entry;
  const buyback = contracts * call(exitSpot, iv, days - holding_days);
  const covered = stock + premium - buyback;
  return { ok: true as const, cash: 0, stock, covered, premium, buyback, committed, residual, exitSpot };
}
