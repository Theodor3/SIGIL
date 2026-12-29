import { defaults, type SimulationInput } from "./simulation.ts";
import { validateDynamics } from "./validation.ts";

export type Instrument = {
  id: string; ticker: string; name: string; group: string; source: string;
  dates: string[]; closes: number[]; indexed?: boolean;
};

export function readDaily(csv: string): Instrument {
  const lines = csv.trim().split(/\r?\n/);
  if (csv.length > 1_000_000 || lines.length > 10001 || lines.length < 65 ||
      lines[0].toLowerCase().replace(/\s/g, "") !== "date,close") {
    throw Error("Use date,close and 64 to 10,000 daily observations, up to 1 MB.");
  }
  const dates: string[] = [], closes: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].split(",").map(s => s.trim());
    const [date, value] = row;
    if (row.length !== 2 || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || (dates.length && date <= dates[i-2])) {
      throw Error("Row " + (i+1) + " needs a unique ascending YYYY-MM-DD date and one close.");
    }
    if (!/^\d+(\.\d+)?$/.test(value) || !(+value >= .1 && +value <= 1_000_000))
      throw Error("Row " + (i+1) + " needs a USD close from 0.10 to 1,000,000.");
    dates.push(date);
    closes.push(+value);
  }
  return {id:"local", ticker:"CSV", name:"Imported closes", group:"Local", source:"User CSV · USD", dates, closes};
}

export function initialInput(asset: Instrument) {
  const input = defaults(asset.closes[asset.closes.length - 1]);
  const { vol63 } = validateDynamics(asset.dates, asset.closes, input.sessions, input.costBps);
  if (vol63 !== null && vol63 <= 3) input.vol = vol63;
  else input.vol = .42;
  input.longVol = input.vol;
  return input;
}

// Scenario sensitivities are editable hypotheses in percentage points of log
// return per stated unit, not empirical estimates. Don't infer them from spot.
export const drivers = [
  {name:"Gas price", unit:"%", scale:10, min:-40, max:40, step:1, beta:2},
  {name:"Temperature", unit:"°F", scale:5, min:-15, max:15, step:1, beta:-1},
  {name:"Extra storage draw", unit:" Bcf", scale:10, min:-40, max:40, step:1, beta:.5},
  {name:"Rate change", unit:" bp", scale:25, min:-100, max:100, step:5, beta:-.5},
];
export type Driver = {value:number; beta:number};
export const neutral = (): Driver[] => drivers.map(d => ({value:0,beta:d.beta}));
export function combinedShock(deltas: Driver[], direct: number) {
  return deltas.reduce((sum,d,i) => sum + d.value * d.beta / drivers[i].scale, direct) / 100;
}

export function price(n:number, indexed = false, digits = 2) {
  return (indexed ? "" : "$") + n.toFixed(digits);
}
export function pct(n: number | null, digits=1) {
  return n === null ? "—" : (n*100).toFixed(digits)+"%";
}
export const signed = (n:number,digits=1) => (n>0?"+":"")+n.toFixed(digits);
export const count = (n:number) => n.toLocaleString("en-US");
export const modelNames: Record<SimulationInput["model"], string> = {
  gbm:"GBM", ou:"Log OU", heston:"Heston", merton:"Merton",
};
