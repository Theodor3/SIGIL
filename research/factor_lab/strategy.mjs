// Reuse Sigil's production research implementation, including its cost and timing logic.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { evaluateDiversified, diversifiedVersion } from "../../web/src/lib/diversifiedStrategy.ts";

const load = name => JSON.parse(readFileSync(new URL("../../web/public/research/" + name + ".json", import.meta.url)));
const catalog = load("experiments");
const hash = createHash("sha256").update(JSON.stringify(catalog.experiments)).digest("hex");
if (hash !== catalog.contentSha256 || !catalog.experiments.some(e => e.id === "DIVERSIFIED-WORKBENCH-001"))
  throw Error("Unverified Sigil study list");
const prices = load("diversified-history");
const runs = [];
for (const period of ["full", "recent"]) for (const cost of [10, 25]) {
  const {equity} = evaluateDiversified(prices, {
    startDate: period === "recent" ? "2023-01-01" : undefined, costBpsPerSide: cost,
  });
  runs.push({period, cost, equity});
}
process.stdout.write(JSON.stringify({version: diversifiedVersion, studyHash: hash, runs,
  studies: catalog.experiments.map(({id,title,type,stage,status,ticker,nextAction}) =>
    [id,title,type,stage,status,ticker,nextAction])}));
