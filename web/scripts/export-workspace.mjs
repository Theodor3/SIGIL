// Node 26. No browser, server or JS packages required.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePanel } from '../src/components/ResearchDesk/holdings.ts';
import { parseReport, names } from '../src/components/OptionScenarios/report.ts';
import { readExposure } from '../src/components/PlantingMap/stateExposure.ts';
import { cornPlanting } from '../src/data/cornPlanting.ts';
import geo from '../src/components/PlantingMap/paths.json' with {type:'json'};
import { deskJSON, historyTable, optionsTable, sitesTable, holdingsTable } from '../src/lib/deskTables.ts';

async function convert(source) {
  if(source==='--history') {
    const {default:panel}=await import('../src/data/factorPanel.json',{with:{type:'json'}});
    return historyTable(panel);
  }
  const file=source==='--ivv'?new URL('../src/components/ResearchDesk/ivv.json',import.meta.url):source;
  const info=await stat(file);
  if(!info.isFile() || info.size>12000000) throw Error('Use a research report under 12 MB.');
  const raw=await readFile(file);
  const value=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  if(value.schema==='sigil.nport.v1') return holdingsTable(parsePanel(value));
  if(value.kind==='sigil.corn.state-exposure') {
    const summary=await readExposure(new File([raw],'state-exposure.json'));
    return sitesTable(summary,cornPlanting,geo.states);
  }
  if(value.format==='sigil.option-report.v1' || value.scope==='synthetic, gross USD, unequal capital')
    return optionsTable(parseReport(value),names);
  throw Error('Expected an N-PORT panel, state exposure summary or QuantLib report.');
}

try {
  const [input,output,...extra]=process.argv.slice(2);
  if(!input || extra.length || !output?.endsWith('.desk.json'))
    throw Error('Usage: node web/scripts/export-workspace.mjs <report.json|--ivv|--history> <new-path.desk.json>');
  const dest=resolve(output);
  const path=relative(fileURLToPath(new URL('../../',import.meta.url)),dest);
  if(!isAbsolute(path) && !path.startsWith('..'+sep)) throw Error('Choose a private output path outside the repository.');
  const args=await convert(input);
  const payload=deskJSON(args);
  await writeFile(dest,payload+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({file:dest,kind:args[0],rows:args[3].length}));
} catch(err) {
  console.error(err.message);
  process.exitCode=1;
}
