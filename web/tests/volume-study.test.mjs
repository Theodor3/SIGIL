import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../src/lib/volumeStudy.ts',import.meta.url))],
  bundle:true,write:false,format:'esm',platform:'node'});
const {volumeStudy,rules}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const hist=JSON.parse(readFileSync(new URL('../src/data/volumeHistory.json',import.meta.url)));
function sample(){
  return {omitted:[],rows:Array.from({length:36},(_,i)=>({ticker:'T'+String(i).padStart(2,'0'),
    bars:Array.from({length:253},(_,i)=>({date:String(i),adj:100,volume:1000}))}))};
}
test('Decision precedes next close, later volumes cannot affect selection and the holding periods share only endpoints',()=>{
  const data=sample();
  data.rows[35].bars[42].adj=500;
  data.rows[35].bars[42].volume=50000;
  const {windows}=volumeStudy(data,10);
  assert.equal(windows.length,10);
  assert.deepEqual(windows[0].picks.Combined,['T00','T01','T02','T03','T04','T05']);
  assert.deepEqual([windows[0].date,windows[0].entry,windows[0].exit,windows[1].entry,windows[9].exit],['41','42','63','63','252']);
  assert.equal(windows[0].net('Momentum'),-0.001);
});
test('Current relative volume and momentum both count, fees subtract once per period',()=>{
  const d=sample();
  Object.assign(d.rows[35].bars[41],{volume:2000,adj:110});
  d.rows[35].bars[63].adj=106;
  const w=volumeStudy(d,25).windows[0];
  assert.equal(w.picks.Combined[0],'T35');
  assert.ok(Math.abs(w.net('Combined')-0.0075)<1e-10);
});
test('Incomplete baskets cannot enter the combined study',()=>{
  const d=sample();d.rows.pop();
  assert.equal(volumeStudy(d,10),null);
});
test('Historical comparison, two subperiods and schedule counts agree with individual windows',()=>{
  for(const [period,rows] of [[hist.first,hist.windows.slice(0,50)],[hist.second,hist.windows.slice(50)],[hist.all,hist.windows]]){
    assert.equal(period.periods,rows.length);
    for(const r of rules)assert.equal(period.returns[r].total,rows.reduce((s,w)=>s*(1+w.net[r]),1)-1);
    assert.equal(period.vsMomentum,rows.filter(w=>w.net.Combined>w.net.Momentum).length);
  }
  assert.equal(hist.timing.length,21);
  assert.equal(hist.timing.filter(r=>r.deltaMomentum>0).length,8);
  assert.equal(hist.timing[0].end,hist.all.end);
  assert.equal(hist.timing[0].deltaMomentum,hist.all.returns.Combined.annualized-hist.all.returns.Momentum.annualized);
});
