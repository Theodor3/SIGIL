// Gas storage v1. Evaluate frozen local receipts only. No data collection or fitting.
const winters=[2027,2028,2029];
const closesAt="2030-04-30T16:00:00.000Z";
const day=86400000;
const iso=ms=>new Date(ms).toISOString();
const nyHour=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"});

// Use the offset on the particular Friday or Saturday, including across DST weeks.
function nyTime(date,hour) {
  const noonUTC=date+12*3600000;
  return noonUTC+(hour-Number(nyHour.format(noonUTC)))*3600000;
}

export function calendar() {
  const weeks=[];
  for (const winter of winters) {
    for (let d=Date.UTC(winter,10,1); d<Date.UTC(winter+1,3,1); d+=day) {
      if (new Date(d).getUTCDay()!==5) continue;
      const end=nyTime(d+day,0);
      weeks.push({winter,week:iso(d).slice(0,10),cutoff:iso(nyTime(d-7*day,12)),
        end:iso(end),deadline:iso(end+28*day)});
    }
  }
  return weeks;
}

// Require explicit UTC with seconds. Date.parse alone rolls some invalid dates forward.
function instant(value) {
  if (typeof value!=="string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
  const ms=Date.parse(value);
  return Number.isFinite(ms) && iso(ms)===value.replace(/(\d\d:\d\d:\d\d)Z$/,"$1.000Z") ? ms : NaN;
}

const methods={
  hdd:"gas-customer-weighted-forecast",
  seasonal:"five-year-seasonal",
  challenger:"five-year-seasonal+gas-hdd",
  actual:"eia-first-weekly-change",
};

function invalid(r,slot,counts) {
  if (typeof r.id!=="string" || !/^[a-f0-9]{64}$/.test(r.id)) return "missing-id";
  if (counts.get(r.id)!==1) return "duplicate-id";
  if (r.vintage!=="original") return "unverified-vintage";
  if (r.region!=="Lower 48" || r.method!==methods[r.kind]) return "wrong-series";
  if (r.unit!==(r.kind==="hdd"?"HDD":"Bcf") || !Number.isFinite(r.value) ||
      Math.abs(r.value)>Number.MAX_SAFE_INTEGER || (r.kind==="hdd" && r.value<0)) return "invalid-measure";
  const published=instant(r.publishedAt), received=instant(r.receivedAt);
  if (!(published<=received)) return "invalid-time";
  if (r.kind==="actual") {
    if (published<Date.parse(slot.end)) return "period-open";
    if (received>Date.parse(slot.deadline)) return "late-outcome";
  } else if (received>Date.parse(slot.cutoff)) return "late-forecast";
}

function pair(slot,rows,counts) {
  const gap=reason=>({...slot,reason});
  if (rows.some(r=>typeof r.kind!=="string" || !Object.hasOwn(methods,r.kind))) return gap("unknown-kind");
  const byKind={};
  for (const kind of Object.keys(methods)) {
    const selected=rows.filter(r=>r.kind===kind);
    if (selected.length!==1) return gap(kind+(selected.length?"/duplicate":"/missing"));
    const reason=invalid(selected[0],slot,counts);
    if (reason) return gap(kind+"/"+reason);
    byKind[kind]=selected[0];
  }
  const {hdd,seasonal,challenger,actual}=byKind;
  if (challenger.hddId!==hdd.id || challenger.seasonalId!==seasonal.id ||
      instant(challenger.publishedAt)<Math.max(instant(hdd.receivedAt),instant(seasonal.receivedAt))) {
    return gap("challenger/unavailable-input");
  }
  return {...slot,reason:null,seasonalErrorBcf:Math.abs(seasonal.value-actual.value),
    challengerErrorBcf:Math.abs(challenger.value-actual.value)};
}

function summarize(weeks) {
  const pairs=weeks.filter(w=>w.reason===null);
  const mean=key=>pairs.length ? pairs.reduce((sum,w)=>sum+w[key],0)/pairs.length : null;
  return {scheduled:weeks.length,matched:pairs.length,seasonalMaeBcf:mean("seasonalErrorBcf"),
    challengerMaeBcf:mean("challengerErrorBcf")};
}

export function evaluate(receipts,asOf) {
  if (!Array.isArray(receipts) || !Number.isFinite(instant(asOf))) throw new TypeError("Expected receipts and UTC asOf");
  if (instant(asOf)<Date.parse(closesAt)) return {status:"sealed",closesAt};
  const slots=calendar();
  const groups=new Map(slots.map(slot=>[slot.week,[]]));
  const counts=new Map(), excluded=[];
  for (const [index,row] of receipts.entries()) {
    const group=groups.get(row?.week);
    if (!group) {
      excluded.push({index,reason:"outside-frozen-calendar"});
      continue;
    }
    group.push(row);
    counts.set(row.id,(counts.get(row.id)??0)+1);
  }
  const weeks=slots.map(slot=>pair(slot,groups.get(slot.week),counts));
  return {status:"closed",closesAt,excluded,weeks,pooled:summarize(weeks),
    winters:winters.map(winter=>({winter,...summarize(weeks.filter(w=>w.winter===winter))}))};
}
