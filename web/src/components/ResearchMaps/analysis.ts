export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  rides: number[];
}

export function stationWindow(stations: Station[], day: number) {
  if (!Number.isInteger(day) || day < -1 || day > 6) throw new Error("Expected a matching weekday or both weeks");
  const rows = stations.map(s => {
    if (s.rides.length !== 14 || !s.rides.every(n => Number.isSafeInteger(n) && n >= 0)) {
      throw new Error("Missing or invalid entry count");
    }
    const count = (start: number) => day < 0
      ? s.rides.slice(start, start + 7).reduce((sum,n) => sum + n, 0) : s.rides[start + day];
    return {...s, first: count(0), second: count(7)};
  });
  return {
    rows, first: rows.reduce((sum,s) => sum + s.first, 0),
    second: rows.reduce((sum,s) => sum + s.second, 0),
    gains: rows.filter(s => s.second > s.first).length,
  };
}

export const routes: [string, string, string[]][] = [
  ["1", "#ee6572", ["320","319","318","611","316"]],
  ["6", "#54c596", ["403","610","612","613"]],
  ["C", "#6fa8ff", ["165","164","611","162"]],
  ["B", "#f69f61", ["607","609","225","277"]],
  ["N", "#f2d061", ["607","611","10","9"]],
];

export interface Region { temperature: string; precipitation: string }
export type Layer = "temperature" | "precipitation" | "pair";
export function classify(rows: Region[], layer: Layer) {
  const codes = rows.map(x => layer === "pair"
    ? (x.temperature === "A" && x.precipitation === "B" ? "both" : "other")
    : x[layer]);
  return codes.length && codes.every(x => x === codes[0]) ? codes[0] : "mixed";
}

interface Period { start: string; end: string; places: {code: string}[] }
export function compareCsv(raw: string, period: Period) {
  const lines = raw.trim().split(/\r?\n/);
  if (lines.shift() !== "model,issued_utc,start,end,state,temperature,precipitation") {
    throw new Error("Use the exact column names in the example.");
  }
  const regions = new Map<string, Region>();
  let model = "", issued = "";
  for (const [index,line] of lines.entries()) {
    const items = line.split(",").map(s => s.trim());
    const [name, stamp, start, end, state, temperature, precipitation] = items;
    const row = "Row " + (index+2);
    if (items.length !== 7 || !/^[A-Za-z0-9][A-Za-z0-9 ._+-]{0,39}$/.test(name) ||
      !/^[ANB]$/.test(temperature) || !/^[ANB]$/.test(precipitation)) {
      throw new Error(row + " needs one model name and A, N or B in each forecast column.");
    }
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(stamp) || !Number.isFinite(Date.parse(stamp)) ||
      new Date(stamp).toISOString().replace(".000Z","Z") !== stamp || stamp.slice(0,10) >= period.start) {
      throw new Error(row + " needs a UTC issue time before the forecast window.");
    }
    if ((model && model !== name) || (issued && stamp !== issued)) {
      throw new Error("Use only one model and issue time per file.");
    }
    if (start !== period.start || end !== period.end) throw new Error(row + " does not match the selected dates.");
    if (!period.places.some(p => p.code === state) || regions.has(state)) {
      throw new Error(row + " needs a unique two-letter state code from this map.");
    }
    model = name;
    issued = stamp;
    regions.set(state, {temperature, precipitation});
  }
  if (!regions.size) throw new Error("Include at least one row of forecasts.");
  return {model, issued, regions};
}
