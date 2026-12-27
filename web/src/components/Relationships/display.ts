import type { LagMatch, Stats } from "../../lib/relationshipMath";

export type Measure = "r" | "cov";
export const caption = (k: Measure) => k === "r" ? "Correlation" : "Covariance";
export const fmt = (v: number | null, digits = 3) => {
  if (v === null || !Number.isFinite(v)) return "—";
  if (v === 0) return (0).toFixed(digits);
  const abs = Math.abs(v);
  return (v > 0 ? "+" : "−") + (abs < 0.5 * 10 ** -digits || abs >= 1000
    ? abs.toExponential(1) : abs.toFixed(digits));
};
export const tint = (v: number | null) => v === null || v === 0 ? "neutral" : v > 0 ? "gain" : "loss";
export const shortDate = (s:string) => new Date(s).toLocaleDateString("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
export const day = (s:string) => new Date(s).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
export function direction(a:string,b:string,lag:number) {
  return lag === 0 ? "Same session" : (lag > 0 ? a+" → "+b : b+" → "+a) + " · " + Math.abs(lag) + (Math.abs(lag)===1 ? " session" : " sessions");
}
export const strength = (s: Stats) => s.r === null ? -1 : Math.abs(s.r);
export function verdict(row:LagMatch,cutoff:number|null) {
  const t=row.train.r, v=row.test.r;
  if (t===null || v===null) return "Unavailable";
  if (v*t<0) return "Sign reversed";
  if (!v || !t) return "No direction";
  if (cutoff===null) return "Unscreened";
  return Math.abs(v)>cutoff ? "Above threshold" : "Below threshold";
}
