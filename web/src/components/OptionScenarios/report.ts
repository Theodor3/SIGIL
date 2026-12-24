type Fields=Record<string, unknown>;
export const greekNames = ['delta','gamma','theta','vega','rho'] as const;
export type Greeks = Record<typeof greekNames[number], number>;
export type Position = {mark:number; greeks?:Greeks};
type Result = Position & {pnl:number};
type Point = {spot:number; vol:number; positions:Record<string,Result>};
export type Report = {
  label:string; engine:string; description:string; legacy:boolean;
  dates:string; spots:number[]; vols:number[]; base:Record<string,Position>; cells:Point[]; hash?:string;
  flatIndex:number;
};
export const names:Record<string,string>={cash:'Cash',one_share:'One share',call:'Long call',put:'Long put',
  call_spread:'Call spread',straddle:'Straddle'};

function fail(): never { throw new Error('Choose a complete Sigil QuantLib report. The example input must be priced first.'); }
function fields(value:unknown):Fields {
  if(!value || typeof value!=='object' || Array.isArray(value)) return fail();
  return value as Fields;
}
function text(value:unknown) {
  return typeof value==='string' && value.trim() && value.length<=240 ? value : fail();
}
function num(value:unknown) {
  return typeof value==='number' && Number.isFinite(value) ? value : fail();
}
function iso(value:unknown) {
  const day=text(value);
  if(!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day) fail();
  return day;
}
function axis(value:unknown) {
  if(!Array.isArray(value) || !value.length || value.length>15) return fail();
  const a=value.map(num);
  if(!a.includes(0) || a.some((n,i)=>i>0 && n<=a[i-1])) fail();
  return a;
}
function position(value:unknown):Position {
  const v=fields(value);
  return {mark:num(v.mark),greeks:{delta:num(v.delta),gamma:num(v.gamma),theta:num(v.theta),vega:num(v.vega),rho:num(v.rho)}};
}
function close(a:number,b:number) {
  if(Math.abs(a-b)>1e-8*Math.max(1,Math.abs(a),Math.abs(b))) fail();
}

// Legacy input is the synthetic output of research/offline/option_scenarios.py.
export function parseReport(value:unknown):Report {
  const r=fields(value);
  const legacy=r.scope==='synthetic, gross USD, unequal capital' && r.format===undefined;
  if(!legacy && (r.format!=='sigil.option-report.v1' || r.scope!=='hypothetical')) fail();
  const engine='QuantLib '+text(r.quantlib);
  const keys=legacy ? ['call','call_spread','straddle','one_share','cash'] : ['call','put','call_spread','straddle'];
  const base:Record<string,Position>={};
  const raw=fields(legacy?r.entry_debit_usd:r.base);
  for(const k of keys) base[k]=legacy?{mark:num(raw[k])}:position(raw[k]);
  const s:Fields=legacy ? {} : fields(r.inputs);
  const ds=legacy?[-10,-5,0,2,5,10]:axis(s.spot_shocks_pct);
  const dv=legacy?[-25,0,25]:axis(s.vol_shocks_pp);
  const start=legacy?100:num(s.spot_usd);
  const vol=legacy?50:num(s.volatility_pct);
  const spots=ds.map(p=>start*(1+p/100));
  const vols=dv.map(p=>vol+p);
  const flatIndex=dv.indexOf(0)*ds.length+ds.indexOf(0);
  if([...spots,...vols].some(n=>!Number.isFinite(n)||n<=0)) fail();
  const rows=r.scenarios;
  if(!Array.isArray(rows) || rows.length!==spots.length*vols.length) return fail();
  const cells=rows.map((item,index):Point=>{
    const x=fields(item);
    const col=index%spots.length;
    const row=Math.floor(index/spots.length);
    const positions:Record<string,Result>={};
    const payload=fields(legacy?x.gross_pnl_usd:x.positions);
    if(legacy) {
      close(num(x.spot),spots[col]);close(num(x.iv)*100,vols[row]);
    } else {
      close(num(x.spot_usd),spots[col]); close(num(x.volatility_pct),vols[row]);
      close(num(x.spot_shock_pct),ds[col]);close(num(x.vol_shock_pp),dv[row]);
    }
    for(const k of keys) {
      if(legacy) {
        const pnl=num(payload[k]);positions[k]={pnl,mark:base[k].mark+pnl};
      } else {
        const p=position(payload[k]),pnl=num(fields(payload[k]).pnl);
        close(p.mark-base[k].mark,pnl);
        positions[k]={...p,pnl};
      }
    }
    return {spot:spots[col],vol:vols[row],positions};
  });
  if(legacy) return {engine,base,legacy,cells,spots,vols,flatIndex,label:'Original synthetic study',dates:'30 days to expiry · 1 calendar day held',
    description:text(r.entry)+' · '+text(r.model)};
  const from=iso(s.as_of),to=iso(r.exit_date),expiry=iso(s.expiry);
  if(s.format!=='sigil.option-input.v1' || !(from<to && to<expiry)
    || Date.parse(to)-Date.parse(from)!==num(s.holding_days)*86400000 || !/^[a-f0-9]{64}$/.test(text(r.input_sha256))) fail();
  return {engine,base,legacy,cells,spots,vols,flatIndex,label:text(s.label),hash:text(r.input_sha256),
    dates:from+' → '+to+' · Expires '+expiry,
    description:'Spot $'+start+' · IV '+vol+'% · Strikes $'+num(s.strike_usd)+' / $'+num(s.upper_strike_usd)
      +' · '+num(s.multiplier)+'× · Rate '+num(s.rate_pct)+'% · Dividend yield '+num(s.dividend_yield_pct)+'%'};
}
