type Quote = {
  event: string; ticker: string; strike: number; twoSided: boolean; bid: number; ask: number;
  bidSize: number; askSize: number; dayVolume: number; oi: number; rules: string;
};
type DepthRow = {
  ticker: string; bidCents: number | null; askCents: number | null; receivedUtc: string;
  offers: {size: number}[];
  fills: {requested: number; filled: number; averageCents: number | null; impactCents: number | null}[];
};
export type PrivateOdds = {quotes: Quote[]; depth: {snapshots: {rows: DepthRow[]}[]}};

// Only the two exact inputs that produced the public summaries can supply drill-down data.
export async function readOdds(files: File[], receipts: {marketHash: string; depthHash: string}): Promise<PrivateOdds> {
  if (files.length !== 2 || files.some(f => f.size > 1_000_000)) throw Error("Expected two study files");
  const items = await Promise.all(files.map(async file => {
    const bytes = await file.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return {hash: Array.from(hash, b => b.toString(16).padStart(2,"0")).join(""), bytes};
  }));
  function verified(hash: string) {
    const match = items.find(item => item.hash === hash);
    if (!match) throw Error("Unrecognized study files");
    return JSON.parse(new TextDecoder().decode(match.bytes));
  }
  return {quotes: verified(receipts.marketHash).quotes, depth: verified(receipts.depthHash)};
}
