import input from './example.json';
import type { Greeks, Report } from './report';

const {as_of, expiry, holding_days, spot_usd, strike_usd, upper_strike_usd, multiplier,
  rate_pct, dividend_yield_pct, volatility_pct, spot_shocks_pct, vol_shocks_pp}=input;
const r=rate_pct/100, q=dividend_yield_pct/100;
const day=86400000, start=Date.parse(as_of), end=Date.parse(expiry);
const density=(z:number)=>Math.exp(-z*z/2)/Math.sqrt(2*Math.PI);

// Power series for the normal CDF near the origin, for this fixed example only.
function cdf(z:number) {
  let term=z, sum=z;
  for(let k=3;k<=49;k+=2) {
    term*=z*z/k;
    sum+=term;
  }
  return 0.5+density(z)*sum;
}

function price(spot:number,vol:number,daysHeld:number) {
  const t=((end-start)/day-daysHeld)/365, sigma=vol/100, root=Math.sqrt(t);
  const df=Math.exp(-q*t), asset=spot*df;
  function leg(strike:number,side:1|-1,quantity=1) {
    const cash=strike*Math.exp(-r*t);
    const d1=(Math.log(spot/strike)+(r-q+sigma*sigma/2)*t)/(sigma*root);
    const d2=d1-sigma*root;
    const n1=side*cdf(side*d1), n2=side*cdf(side*d2);
    const pdf=density(d1), m=multiplier*quantity;
    return {
      mark:m*(asset*n1-cash*n2),
      delta:m*df*n1, gamma:m*df*pdf/(spot*sigma*root),
      theta:m*(-asset*pdf*sigma/(2*root)+q*asset*n1-r*cash*n2)/365,
      vega:m*asset*pdf*root/100, rho:m*t*cash*n2/100
    };
  }
  function position(a:ReturnType<typeof leg>,b?:ReturnType<typeof leg>) {
    const {mark,...greeks}=a;
    if(b) for(const k of Object.keys(greeks) as (keyof Greeks)[]) greeks[k]+=b[k];
    return {mark:mark+(b?.mark??0),greeks};
  }
  const call=leg(strike_usd,1), put=leg(strike_usd,-1);
  return {call:position(call),put:position(put),
    call_spread:position(call,leg(upper_strike_usd,1,-1)),straddle:position(call,put)};
}

const base=price(spot_usd,volatility_pct,0);
const spots=spot_shocks_pct.map(s=>spot_usd*(1+s/100));
const vols=vol_shocks_pp.map(v=>volatility_pct+v);
const exit=new Date(start+day*holding_days).toISOString().slice(0,10);

export const workedExample:Report={
  label:'Illustrative example', engine:'Browser formula (Black-Scholes-Merton)', legacy:false,
  dates:as_of+' to '+exit+' | Expires '+expiry,
  description:'Spot $'+spot_usd+' | IV '+volatility_pct+'% | Strikes $'+strike_usd+' / $'+upper_strike_usd+
    ' | '+multiplier+'x | Rate '+rate_pct+'% | Dividend yield '+dividend_yield_pct+'%',
  base,spots,vols,flatIndex:vol_shocks_pp.indexOf(0)*spots.length+spot_shocks_pct.indexOf(0),
  cells:vols.flatMap(vol=>spots.map(spot=>{
    const marks=price(spot,vol,holding_days);
    const positions=Object.fromEntries(Object.entries(marks).map(([key,p])=>
      [key,{...p,pnl:p.mark-base[key as keyof typeof base].mark}]));
    return {spot,vol,positions};
  }))
};
