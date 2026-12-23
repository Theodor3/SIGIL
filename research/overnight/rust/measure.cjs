// Runs only local, synthetic, monotonically receipt-sorted fixtures.
// The optional second CLI argument names the previously built Rust reference.
const cp=require("node:child_process");
const path=require("node:path");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const {performance:timer}=require("node:perf_hooks");
const worker=path.resolve(process.argv[2]);
const oracle=process.argv[3] && path.resolve(process.argv[3]);
function make(symbols,days){
  const ops=[], samples=[], sampleIndex=[];
  let decisions=0;
  for(let sym=0;sym<symbols;sym++){
    const tape=[];
    ops.push([0,0,0,0]);
    function update(c,r,p) {ops.push([1,c,r,p]); if(sym===0)tape.push([c,r,p])}
    for(let d=0;d<days;d++){
      const t=d*1000+1; // abstract ticks, not wall-clock times
      const price=10000+sym+(d*37)%223;
      if(d>2&&d%31===0)update(t-2000,t-1,88); // late correction to older closing price
      ops.push([2,t,t,0]); // decision precedes any update stamped at the cutoff
      if(sym===0 && (d<3 || d%120===0 || d%233===1 || d%157===1)) {
        samples.push(t+'|'+tape.map(x=>x.join(',')).join(';')+';'+[t,t,price].join(','));
        sampleIndex.push(decisions);
      }
      decisions++;
      update(t,t,d%157===0?0:price);
      if(d%233===0)update(t,t,price+2);
      if(d%17===3)update(t,t+3,price+1);
    }
  }
  return {ops,decisions,samples,sampleIndex};
}
function js({ops,decisions}){
  const out=new Int32Array(decisions);
  let close=-1,recv=-1,val=0,n=0;
  for(let i=0;i<ops.length;i++){
    const row=ops[i],op=row[0],c=row[1],r=row[2],p=row[3];
    if(op===0){close=-1;recv=-1;val=0;}
    else if(op===2)out[n++]=val;
    else if(c>close || (c===close&&r>recv)){close=c;recv=r;val=p<=0?-1:p;}
    else if(c===close&&r===recv&&val!==p)val=-1;
  }
  return out;
}
function native({ops}){
  const packed=Buffer.allocUnsafe(16*ops.length);
  for(let i=0;i<ops.length;i++)for(let j=0;j<4;j++)packed.writeInt32LE(ops[i][j],i*16+j*4);
  const child=cp.spawnSync(worker,[],{windowsHide:true,input:packed,maxBuffer:32*1024*1024});
  if(child.error)throw child.error;
  assert.equal(child.status,0);
  const answer=new Int32Array(child.stdout.length/4);
  for(let i=0;i<answer.length;i++)answer[i]=child.stdout.readInt32LE(i*4);
  return {answer,inner:Number(child.stderr.toString().trim())/1e6};
}
function stats(v){v.sort((a,b)=>a-b);return {median_ms:v[Math.floor(v.length/2)],min_ms:v[0],max_ms:v.at(-1)}}
function run(symbols,days,count=11){
  const data=make(symbols,days);
  const expected=js(data);
  if(oracle){
    const oracleRun=cp.spawnSync(oracle,[],{input:data.samples.join('\n')+'\n',encoding:'utf8',windowsHide:true});
    assert.equal(oracleRun.status,0);
    const result=oracleRun.stdout.trim().split(/\r?\n/).map(x=>x==='error'?-1:x==='none'?0:Number(x));
    assert.deepEqual(result,data.sampleIndex.map(i=>expected[i]));
  }
  let jt=[],rt=[],inner=[];
  for(let k=-2;k<count;k++){
    let a,b;
    function runJS(){const start=timer.now();a=js(data);const dt=timer.now()-start;if(k>=0)jt.push(dt);}
    function runRust(){const start=timer.now();b=native(data);const dt=timer.now()-start;if(k>=0){rt.push(dt);inner.push(b.inner);}}
    if(k%2===0){runJS();runRust()}else{runRust();runJS()}
    assert.deepEqual(a,b.answer);
  }
  return {symbols,days,decisions:data.decisions,records:data.ops.length,wireBytes:data.ops.length*16+data.decisions*4,
    rustReferenceChecks:oracle?data.samples.length:0,allDecisionsMatched:true,measuredBatches:count,
    nodeInProcess:stats(jt),rustComputeOnly:stats(inner),rustWithTransfer:stats(rt)};
}
const report={measuredUTC:new Date().toISOString(),node:process.version,platform:process.platform,arch:process.arch,
  warmups:2,tests:[run(20,2520),run(200,2520)]};
console.log(JSON.stringify(report,null,2));
fs.writeFileSync(path.join(__dirname,'measurements.json'),JSON.stringify(report,null,2)+'\n');
