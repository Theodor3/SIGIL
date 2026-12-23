import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
test('bundled crop data matches retained USDA edition and all arithmetic',()=>{
 const raw=read('public/research/corn-planting/raw-usda-20240513.txt');
 assert.equal(createHash('sha256').update(raw).digest('hex'),'e977ff669d67c8107164e731e242d0279ec4ea19b127c919b87347eff37b474b');
 const data=JSON.parse(read('public/research/corn-planting/data.json'));
 const bundled=JSON.parse(read('src/data/cornPlanting.ts').split('export const cornPlanting = ')[1].split(' as const;')[0]);
 assert.deepEqual(bundled,data);
 const block=raw.split('Corn Planted - Selected States')[1].split('Corn Emerged - Selected States')[0];
 const lines=block.split(/\r?\n/);assert.equal(data.rows.length,18);assert.equal(new Set(data.rows.map(r=>r.state)).size,18);
 for(const r of data.rows){const line=lines.find(l=>l.startsWith(r.state+' '));assert.ok(line);const cells=line.split(':')[1].trim().split(/\s+/).map(Number);assert.deepEqual(cells,[r.priorYear,r.priorWeek,r.current,r.average]);assert.ok(cells.every(n=>Number.isInteger(n)&&n>=0&&n<=100));assert.equal(r.gap,r.current-r.average);assert.equal(r.change,r.current-r.priorWeek);}
 assert.equal(data.observation,'2024-05-12');assert.equal(data.reportDate,'2024-05-13');assert.equal(data.units,'percent of acreage');
});

// No web server or application backend: compile and render the actual TSX offline.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const registry=JSON.parse(read('public/research/experiments.json'));
function loadTs(path, overrides={}) {
 const source=readFileSync(path,'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;
 const mod={exports:{}};
 const localRequire=name=>{
  if(name in overrides)return overrides[name];
  if(name.endsWith('.css'))return {};
  if(name.startsWith('.')){
   const base=resolve(dirname(path),name);
   if(name.endsWith('.json'))return {default:JSON.parse(readFileSync(base,'utf8')),__esModule:true};
   const file=[base+'.ts',base+'.tsx',resolve(base,'index.tsx'),base].find(p=>existsSync(p));
   if(!file)throw Error('Cannot resolve '+name+' from '+path);
   // The mocked publication state belongs to the page. Imported charts use their own real state.
   return loadTs(file,path.endsWith('Experiments.tsx')?{...overrides,react:React}:overrides);
  }
  return require(name);
 };
 new Function('require','module','exports',code)(localRequire,mod,mod.exports);
 return mod.exports;
}
test('actual study dossier renders chart only for crop study, preserving labels and downloads',()=>{
 const fakeReact={...React,useEffect:()=>{},useState:initial=>[initial===null?registry:initial,()=>{}]};
 let selectedId='CROP-SPATIAL-ALIGNMENT-001';
 const router={useParams:()=>({experimentId:selectedId}),useLocation:()=>({search:''}),Link:({to,children,...props})=>React.createElement('a',{...props,href:to},children)};
 const noop={default:()=>null,__esModule:true};
 const modules={'react':fakeReact,'react-router-dom':router};
 for(const name of ['ResearchUpdates','CompanyStudies','ResearchCheckpoint','StudyCatalog'])modules['../components/'+name]=noop;
 const Page=loadTs(new URL('src/pages/Experiments.tsx',root).pathname.replace(/^\/(\w:)/,'$1'),modules).default;
 const html=renderToStaticMarkup(React.createElement(Page));
 assert.ok(html.includes('Crop-weighted forecast revisions: still building'));
 assert.ok(html.includes('id="corn-planting"'));assert.ok(html.includes('57%'));assert.ok(html.includes('-13 pp'));assert.ok(html.includes('+10 pp'));
 assert.equal((html.match(/<circle /g)||[]).length,18);assert.equal((html.match(/<tbody>/g)||[]).length,1);
 assert.ok(html.includes('not a result of the forecast study'));assert.ok(html.includes('Historical first-public and first-received times: unknown'));
 assert.ok(html.includes('no predictive, causal or investment claim'));
 for(const path of ['raw-usda-20240513.txt','data.csv','data.json'])assert.ok(html.includes('/research/corn-planting/'+path));
 assert.ok(!html.includes('<iframe'));assert.ok(!html.includes('file:///'));
 selectedId='CPC-CASH-MONTHLY-001';
 assert.ok(!renderToStaticMarkup(React.createElement(Page)).includes('id="corn-planting"'));
 selectedId='MISSING';
 const missing=renderToStaticMarkup(React.createElement(Page));assert.ok(missing.includes('Experiment not found'));assert.ok(!missing.includes('id="corn-planting"'));
});
test('catalog links to the existing crop dossier through the normal study entry point',()=>{
 const router={useSearchParams:()=>[new URLSearchParams(),()=>{}],Link:({to,children,...props})=>React.createElement('a',{...props,href:to},children)};
 const Catalog=loadTs(new URL('src/components/StudyCatalog.tsx',root).pathname.replace(/^\/(\w:)/,'$1'),{'react-router-dom':router}).default;
 const html=renderToStaticMarkup(React.createElement(Catalog,{studies:registry.experiments,reviewedOn:registry.reviewedOn,refresh:()=>{},refreshing:false}));
 assert.ok(html.includes('href="/experiments/CROP-SPATIAL-ALIGNMENT-001"'));
 assert.ok(read('src/App.tsx').includes('path="experiments/:experimentId" element={<Experiments />}'));
});
test('production build retains exact data download bytes and includes chart bundle',()=>{
 for(const file of ['raw-usda-20240513.txt','data.csv','data.json','validation.json','data-tests.json'])assert.equal(read('dist/research/corn-planting/'+file),read('public/research/corn-planting/'+file));
 const html=read('dist/index.html');const script=html.match(/src="([^\"]+\.js)"/)[1];
 // Verify the route is actually imported by the entry, never an orphaned build artifact.
 const entry=read('dist'+script);
 const feature=entry.match(/import\(["'](\.\/Experiments-[\w-]+\.js)["']\)/);
 assert.ok(feature, 'Missing lazy import for the study catalog');
 const bundle=read(new URL(feature[1],new URL('dist'+script,root)));
 assert.ok(bundle.includes('corn-planting'));assert.ok(bundle.includes('CROP-SPATIAL-ALIGNMENT-001'));
});

test('chart sort and prior-year view states render correct ordering and marker counts',()=>{
 const file=new URL('src/components/CornPlantingChart.tsx',root).pathname.replace(/^\/(\w:)/,'$1');
 for(const [order,showYear,first] of [['state',true,'Colorado'],['gap',false,'Illinois'],['current',true,'North Carolina']]){
  const fakeReact={...React,useState:initial=>[initial==='state'?order:initial===true?showYear:initial,()=>{}]};
  const Chart=loadTs(file,{'react':fakeReact}).default;
  const html=renderToStaticMarkup(React.createElement(Chart));
  assert.ok(html.includes('aria-label="State planting map"'));
  const chart=html.match(/<svg[^>]*aria-labelledby="corn-svg-title"[^>]*>[\s\S]*?<\/svg>/)?.[0];
  assert.ok(chart);
  assert.equal((chart.match(/<path /g)||[]).length,showYear?18:0);
  assert.equal((chart.match(/<circle /g)||[]).length,18);
  assert.ok(html.includes(`<tbody><tr><th scope="row">${first}</th>`));
 }
});
