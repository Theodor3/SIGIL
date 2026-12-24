// Research-only screening of one hypothetical earnings packet. Eligibility
// means the fields pass these checks, never proof of provenance or a fill.
type Fields = Record<string, unknown>;
function fields(input: unknown): Fields {
  return input && typeof input === "object" && !Array.isArray(input) &&
    Object.getPrototypeOf(input) === Object.prototype ? input as Fields : {};
}

function utc(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value)) return NaN;
  const t = Date.parse(value);
  const canonical = value.includes(".") ? value : value.slice(0, -1) + ".000Z";
  return Number.isFinite(t) && new Date(t).toISOString() === canonical ? t : NaN;
}
const ny = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
const whole = (v: unknown, min = 1): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min;

// One atomic two-sided snapshot per instrument. Both observed clocks must
// match exactly. Receipts can differ, but neither may arrive after the cutoff.
function book(q: Fields, instrument: unknown, size: number, cutoff: number) {
  const observed = utc(q.observedAt), received = utc(q.receivedAt);
  return typeof instrument === "string" && instrument.length > 0 && q.instrument === instrument &&
    observed <= received && received <= cutoff && cutoff - observed <= 2_000 &&
    whole(q.bidCents) && whole(q.askCents) && q.bidCents < q.askCents &&
    whole(q.bidSize, size) && whole(q.askSize, size);
}

function pair(snapshot: Fields, ticker: string, id: unknown) {
  const stock = fields(snapshot.stock), call = fields(snapshot.call), at = utc(snapshot.at);
  return book(stock, ticker, 100, at) && book(call, id, 1, at) &&
    utc(stock.observedAt) === utc(call.observedAt);
}

/**
 * Event dates are New York calendar dates. All packet timestamps use UTC Z.
 * Prices are integer cents per share, sizes in shares or contracts. Reserve
 * both sets of fees up front without spending any proceeds from the call.
 */
export function preflight(ticker: string, eventDate: string, record: unknown = null) {
  const packet = fields(record), event = fields(packet.event), contract = fields(packet.contract);
  const entry = fields(packet.entry), exit = fields(packet.exit);
  const published = utc(event.publishedAt), received = utc(event.receivedAt);
  const start = utc(entry.at), end = utc(exit.at);
  const missing: string[] = [];
  // A verified earnings result cannot retroactively prove that a trader
  // knew its date. Require a separate calendar vintage on hand at entry.
  const calendar = fields(packet.calendar);
  if (!(calendar.ticker === ticker && calendar.kind === "earnings" &&
    calendar.date === eventDate && calendar.verified === true &&
    utc(calendar.publishedAt) <= utc(calendar.receivedAt) && utc(calendar.receivedAt) <= start))
    missing.push("Earnings date confirmed before entry");

  if (!(typeof ticker === "string" && /^[A-Z][A-Z0-9.-]*$/.test(ticker) &&
    event.ticker === ticker && event.kind === "earnings" && event.verified === true &&
    published <= received && ny.format(published) === eventDate))
    missing.push("Verified event time and receipt");

  if (!(pair(entry, ticker, contract.id) && pair(exit, ticker, contract.id) &&
    start < published && received < utc(fields(exit.stock).observedAt)))
    missing.push("Synchronized stock and call quotes at entry and exit");

  if (!(typeof contract.id === "string" && contract.id.trim() && contract.id !== ticker &&
    contract.underlying === ticker && contract.type === "call" && contract.multiplier === 100 &&
    whole(contract.strikeCents) && (contract.style === "american" || contract.style === "european") &&
    packet.shares === 100 && packet.contracts === 1 && end < utc(contract.expiresAt)))
    missing.push("Contract terms and expiry");

  const ask = fields(entry.stock).askCents;
  if (!(whole(ask) && whole(packet.capitalCents) && whole(entry.feesCents, 0) && whole(exit.feesCents, 0) &&
    100 * ask + entry.feesCents + exit.feesCents <= packet.capitalCents))
    missing.push("Cash for 100 shares and fees");

  if (!(packet.corporateAction === false && packet.assigned === false && packet.assignmentRulesReviewed === true))
    missing.push("Corporate action and assignment checks");
  return { eligible: missing.length === 0, missing };
}
