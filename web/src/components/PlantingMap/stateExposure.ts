import { cornPlanting } from "../../data/cornPlanting.ts";
import geo from "./paths.json" with {type:"json"};

export type StateExposure = {
  asOf: string;
  inputCount: number;
  matchedCount: number;
  outsideCount: number;
  ambiguousCount: number;
  byCode: Map<string, number>;
  largest: number;
  meanGap: number | null;
};

const expected = new Map(geo.states.map(place => [
  place.code, cornPlanting.rows.find(row => row.state === place.state),
] as const));

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validCutoff(value: unknown): value is string {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(value)) return false;
  const seconds = value.slice(0, 19) + "Z";
  const date = new Date(seconds);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === seconds.slice(0, 19);
}

// Accept the aggregate export only. Never keep file contents, IDs or coordinates in React state.
export async function readExposure(file: File): Promise<StateExposure> {
  if (file.size > 64 * 1024) {
    throw new Error("Choose the small state-exposure.json summary. CSV and GeoJSON files cannot be mapped here.");
  }
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error("Could not read this file. Choose a valid state-exposure.json export.");
  }
  if (!record(data) || data.kind !== "sigil.corn.state-exposure" || data.schemaVersion !== 1 ||
      data.unit !== "sites" || !validCutoff(data.asOf)) {
    throw new Error("Expected a version 1 Sigil site summary with a UTC inventory cutoff.");
  }
  if (data.observation !== cornPlanting.observation || data.reportDate !== cornPlanting.reportDate ||
      !Array.isArray(data.rows) || data.rows.length !== cornPlanting.rows.length) {
    throw new Error("Choose a site summary for the May 12, 2024 USDA map with all 18 states.");
  }
  const { inputCount, matchedCount, outsideCount, ambiguousCount } = data;
  if (!count(inputCount) || !inputCount || !count(matchedCount) || !count(outsideCount) ||
      !count(ambiguousCount) || matchedCount + outsideCount + ambiguousCount !== inputCount) {
    throw new Error("The site totals do not add up. Regenerate the summary from your site inventory.");
  }
  const byCode = new Map<string, number>();
  let total = 0;
  let largest = 0;
  let meanGap = 0;
  for (const item of data.rows as unknown[]) {
    if (!record(item) || typeof item.code !== "string" || byCode.has(item.code) || !count(item.count)) {
      throw new Error("Each state must appear once with a whole, nonnegative site count.");
    }
    const row = expected.get(item.code);
    if (!row || item.state !== row.state || item.gap !== row.gap) {
      throw new Error("A state or planting gap differs from this USDA report.");
    }
    const share = matchedCount ? item.count / matchedCount : 0;
    if (typeof item.share !== "number" || item.share < 0 || item.share > 1 ||
        Math.abs(item.share - share) > 1e-10) {
      throw new Error("A state's share differs from its share of matched sites.");
    }
    total += item.count;
    largest = Math.max(largest, item.count);
    meanGap += row.gap * share;
    byCode.set(item.code, item.count);
  }
  if (total !== matchedCount) throw new Error("State counts differ from the matched site total.");
  return { asOf: data.asOf, inputCount, matchedCount, outsideCount, ambiguousCount,
    byCode, largest, meanGap: matchedCount ? meanGap : null };
}
