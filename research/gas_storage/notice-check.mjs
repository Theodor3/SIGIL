// A second reading of short English notices in the US weekly working-gas exercise.
// It checks a claim, never replaces one. Unsupported or ambiguous text returns null.
function volume(text,direction=1) {
  const m=/^([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(mmcf|bcf)$/.exec(text);
  if (!m || (m[1]==="-" && direction>0) || (m[1]==="+" && direction<0)) return null;
  const amount=Number(m[2].replaceAll(",","")+(m[3]==="mmcf"?"e-3":""));
  if (!Number.isFinite(amount) || amount>Number.MAX_SAFE_INTEGER || (!amount && /[1-9]/.test(m[2]))) return null;
  return amount===0 ? 0 : direction*amount;
}

function change(text) {
  const parts=/^(?:([a-z]+) (?:of |by |at )?(.+)|(.+) ([a-z]+))$/.exec(text);
  if (!parts) return null;
  const word=parts[1]??parts[4];
  const direction=["draw","withdrawal","withdrew","decline","declined","fell","decreased"].includes(word) ? -1
    : ["build","injection","injected","increase","increased","rose"].includes(word) ? 1 : null;
  if (!direction) return null;
  const value=volume(parts[2]??parts[3],direction);
  return value===null ? null : {direction,value};
}

export function parseNotice(input) {
  if (typeof input!=="string" || input.length>1000) return null;
  const text=input.toLowerCase().trim().replaceAll("’","'").replaceAll("−","-")
    .replace(/\s+/g," ").replace(/\.$/,"");
  if (/^(?:reprint|duplicate) of bulletin [\w-]+(?:\. no new information)?$/.test(text))
    return ["repeat",null];

  const postponed=/^weekly bulletin postponed(?:\. working gas last week was (.+))?$/.exec(text);
  if (postponed && (!postponed[1] || volume(postponed[1])!==null)) return ["missing",null];
  const missing=/^(?:(?:south central|east|midwest|mountain|pacific) (.+)\. )?national change (?:not yet available|unavailable|missing)$/.exec(text);
  if (missing && (!missing[1] || change(missing[1]))) return ["missing",null];

  const revision=/^(?:correction|revision): (?:(?:last|this) week's )?(?:reported )?(.+) (?:is now|revised to|corrected to) (.+)$/.exec(text);
  if (revision) {
    const prior=change(revision[1]);
    if (!prior) return null;
    const corrected=change(revision[2])?.value??volume(revision[2],prior.direction);
    return corrected===null ? null : ["revision",corrected];
  }

  const forecast=/^(analyst poll|survey|median of \d+ analyst forecasts|analysts|a desk) (?:puts |calls? for |expects? |predicts? )(?:this week's |an? )?(.+)$/.exec(text);
  if (forecast) {
    const interval=/^(.+) to (.+) (draw|withdrawal|injection|build)$/.exec(forecast[2]);
    if (interval) {
      const unit=interval[2].match(/(mmcf|bcf)$/)?.[1];
      const low=volume(interval[1])??volume(interval[1]+" "+unit), high=volume(interval[2]);
      return low!==null && high!==null && low<high ? ["range",null] : null;
    }
    const poll=change(forecast[2]);
    return poll && forecast[1]!=="a desk" ? ["poll",poll.value] : null;
  }

  const first=/^first release: (?:(?:national|nationwide|lower 48) (?:inventories|stocks|storage|working gas)|working gas) (.+)$/.exec(text);
  if (!first) return null;
  const flat=/^(?:totaled (.+), )?unchanged from last week$/.exec(first[1]);
  if (flat && (!flat[1] || volume(flat[1])!==null)) return ["actual",0];
  // An explicit forecast comparison may follow the observation. A second
  // unlabeled number or a competing observed change makes the reading ambiguous.
  const actual=/^(.+?)(?:, versus (?:an? )?(.+) expected by (?:traders|analysts))?$/.exec(first[1]);
  if (!actual || (actual[2] && !change(actual[2]))) return null;
  const reported=change(actual[1].replace(/ this week$/,""));
  return reported ? ["actual",reported.value] : null;
}

export function reviewNotice(text,claim) {
  const parsed=parseNotice(text);
  if (!parsed) return {status:"abstain",parsed:null};
  const match=Array.isArray(claim) && claim.length===2 && claim[0]===parsed[0] && claim[1]===parsed[1];
  return {status:match?"match":"flag",parsed};
}
