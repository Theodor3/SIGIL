// Read only the frozen December 2026 development receipt. No current data,
// outcome estimates, eligibility decisions or synthetic confidence levels.
export const DECEMBER_RECEIPT = "0565f401b9ce2a5489a0327964c661d02eaf745c1f80d8e7407674695f67f7eb";

type SessionClose = { date: string; closeUtc: string };
type FrozenRow = { symbol: string; probability: number; baseline: number };
type FrozenGroup = { horizon: number; rows: FrozenRow[] };
type Receipt = { input: { model: string; asOf: string; createdUtc: string; groups: FrozenGroup[] } };

// The caller must independently establish exchange-calendar completeness.
// Never infer missing market sessions or use the server's current clock.
function closeCalendar(calendar: readonly SessionClose[], asOf: string, decision: string) {
  let prior = "";
  for (const [i, entry] of calendar.entries()) {
    const { date, closeUtc } = entry;
    if (typeof closeUtc !== "string" || !Number.isFinite(Date.parse(closeUtc))
        || new Date(closeUtc).toISOString() !== closeUtc || closeUtc.slice(0, 10) !== date
        || date <= prior || (i === 0 ? date !== asOf || closeUtc >= decision : closeUtc <= decision)) {
      throw Error("Invalid exchange calendar or reference close.");
    }
    prior = date;
  }
}

/** Exact byte pin avoids incompatible JSON canonicalization between JS and Python. */
export async function readFrozenHorizons(bytes: Uint8Array, calendar: readonly SessionClose[] = []) {
  if (bytes.byteLength !== 14637) throw Error("Unrecognized frozen forecast receipt.");
  const frozen = Uint8Array.from(bytes);
  const digest = await crypto.subtle.digest("SHA-256", frozen);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  if (hex !== DECEMBER_RECEIPT) throw Error("Frozen forecast fingerprint mismatch.");
  const {input}: Receipt = JSON.parse(new TextDecoder().decode(frozen));
  closeCalendar(calendar, input.asOf, input.createdUtc);
  return {
    model: input.model, asOf: input.asOf, decision_at: input.createdUtc,
    groups: input.groups.map(({horizon, rows}) => ({
      unit: "session" as const, count: horizon, expires_at: calendar[horizon]?.closeUtc ?? null,
      rows: rows.map(({symbol, probability, baseline}, i) => ({
        rank: i + 1, ticker: symbol, probability, baseline,
      })),
    })),
  };
}
