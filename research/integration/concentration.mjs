// Derive portfolio aggregates from the verified local research run. No security-level prices.
import { readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { compareStarts,drawdownEpisode } from '../../web/src/lib/compareStarts.ts';

const dir=process.argv[2];
function verified(name, hash) {
  const bytes=readFileSync(join(dir,name+'.json'));
  assert.equal(createHash("sha256").update(bytes).digest('hex'),hash);
  return JSON.parse(bytes);
}
const daily=verified('dailyPaths','fdceac44ba4ae8807a58570e288c01a26d63b271bb79242c206151710f349182');
const replay=verified('replay','ec6e108f1ddb6b3312330a4afb6f7cf1825569263688a0e5aaba72f29f3e87a7');
const pairs=verified('concentration','3c49e156e46e9bc100b9d65b245353e8a7a1e9b5a8d991123dd2b6975c5bccdb');
const rows=pairs.rows.map(({offset,full,matched,scheduled})=>{
  const r=daily.rows.find(r=>r.offset===offset), check=replay.jointOffsets.find(r=>r.offset===offset);
  assert.ok(check.start===r.start && check.end===r.end && r.periods===full.periods
    && r.periods===matched.periods && check.periods===r.periods && scheduled===r.periods+r.skipped);
  for(const key of ['strategy','basket','frequency']){
    assert.ok(Math.abs(check.returns[key]-full[key])<1e-10);
    assert.ok(Math.abs(r.stats[key].total-full[key])<1e-10);
  }
  const episode=drawdownEpisode(r.series.strategy);
  assert.ok(Math.abs(episode.drawdown-r.stats.strategy.drawdown)<2e-6);
  const {peak,trough,recovery}=episode;
  const sample=r.dates.flatMap((date,i)=>i%10===0 || [peak,trough,recovery,r.dates.length-1].includes(i)
    ? [[date, ...['strategy','frequency','basket','hold'].map(k=>Math.round(r.series[k][i]*100))]] : []);
  return {offset, full:full.strategy, reduced:matched.strategy, benchmark:full.basket,
    simple:full.frequency,spy:r.stats.hold.total,start:r.start,end:r.end,periods:r.periods,skipped:r.skipped,
    peak:r.dates[peak], trough:r.dates[trough], recovery:recovery===null?null:r.dates[recovery],
    drawdown:r.stats.strategy.drawdown, sample};
}).sort((a,b)=>a.offset-b.offset);
const stats=compareStarts(rows);
assert.deepEqual([stats.fullWins,stats.reducedWins,stats.lostWins,stats.gainedWins,stats.lowerStrategyReturns],[13,7,8,2,16]);
assert.equal(rows.filter(r=>r.full>r.simple).length,7);
writeFileSync(new URL('../../web/src/data/portfolioStarts.json',import.meta.url),JSON.stringify(rows)+'\n');
console.log('Validated 20 schedules and daily drawdowns. Median change (pp)',100*stats.medianPairedChange);
