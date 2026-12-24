import archive from "./weather.json" with {type:"json"};

export type Temperature = "A" | "N" | "B";
export type WeatherWeek = {
  week: string; issued: string; issuedAt: string; start: string; end: string;
  source: string; sha256: string; confidence: number;
  states: Record<string,Temperature | "mixed">;
  regions: Record<string,{name:string,temperature:Temperature}[]>;
};
const jan=(day:number)=>"2025-01-"+String(day).padStart(2,"0");

// Preserve regional disagreement. A category gives neither degrees nor gas volume.
// Bulletin timestamps are printed issue times, not verified first-public times.
export function weekOutlook(week:string, data=archive):WeatherWeek | null {
  if (![jan(17),jan(24),jan(31)].includes(week)) return null;
  const end=Number(week.slice(-2)), issued=jan(end-14);
  const matches=data.bulletins.filter(b=>b.end===week);
  const b=matches[0];
  if (matches.length!==1 || b.issued!==issued || b.start!==jan(end-6) ||
      b.issuedAt!==issued+"T20:00:00Z" ||
      !Number.isInteger(b.confidence) || b.confidence<1 || b.confidence>5 ||
      !/^[a-f0-9]{64}$/.test(b.sha256) ||
      b.source!=="https://www.cpc.ncep.noaa.gov/products/archives/short_range/2025/01/"+
        issued.slice(-2)+"/PMDMRD."+issued.replace(/-/g,"")+".txt") return null;
  const states: WeatherWeek["states"]={};
  const regions: WeatherWeek["regions"]={};
  const table: Record<string,string>=b.temperature;
  const names=Object.values(data.areas).flat();
  if (Object.keys(data.areas).length!==48 || names.length!==53 ||
      new Set(names).size!==53 || Object.keys(table).length!==53) return null;
  for (const [postal,labels] of Object.entries(data.areas)) {
    if (!/^[A-Z]{2}$/.test(postal) || !labels.length) return null;
    regions[postal]=[];
    for (const name of labels) {
      const temperature=table[name];
      if (temperature!=="A" && temperature!=="N" && temperature!=="B") return null;
      regions[postal].push({name,temperature});
    }
    const unique=new Set(regions[postal].map(row=>row.temperature));
    states[postal]=unique.size===1 ? regions[postal][0].temperature : "mixed";
  }
  return {week,issued,issuedAt:b.issuedAt,start:b.start,end:week,source:b.source,
    confidence:b.confidence,sha256:b.sha256,states,regions};
}

export const weatherWeeks=[17,24,31].map(n=>weekOutlook(jan(n))).filter(w=>w!==null);
