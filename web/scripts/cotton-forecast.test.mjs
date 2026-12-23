import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import path from 'node:path';
const root=new URL('../',import.meta.url),read=p=>fs.readFileSync(new URL(p,root),'utf8');
const data=JSON.parse(read('public/research/cotton-forecast/data.json'));
test('retained report headers, rows, revisions, and pinned source bytes agree',()=>{
 const hashes={'cotton-december-2026.pdf':'0cf3bfa4a5c6c66a150facc723557bf641d759faefcb8ad74a4160c9f33b7249','cotton-november-2026.pdf':'915cdb33148682d29e09ef0da308b9e5dbea8d9114131616e5994e1131a2b6a6','natural-earth-countries-5.1.1.geojson':'6866c877d39cba9c357620878839b336d569f8c662d3cfab4cb1dbe2d39c977f'};
 for(const [file,sha]of Object.entries(hashes))assert.equal(createHash('sha256').update(fs.readFileSync(new URL('public/research/cotton-forecast/'+file,root))).digest('hex'),sha);
 assert.deepEqual(JSON.parse(read('src/components/CottonForecast/data.json')),data);assert.equal(data.rows.length,9);assert.equal(new Set(data.rows.map(r=>r.iso3)).size,9);assert.equal(data.marketingYear,'2026/27');assert.equal(data.units,'thousands of 480-lb bales');
 for(const month of ['november','december']){
  const text=read(`public/research/cotton-forecast/cotton-${month}-2026.txt`);const block=text.slice(text.indexOf('Table 05 Cotton Supply and Distribution MY 2026/27'),text.indexOf('Table 05A'));assert.ok(block.includes('480-lb. Bales'));assert.ok(block.includes('Exports'));
  for(const r of data.rows){const rows=block.split(/\r?\n/).filter(l=>l.trim().startsWith(r.country+' ')).map(l=>l.trim()).filter(l=>l.slice(r.country.length).trim().split(/\s+/).length===8);assert.equal(rows.length,1);assert.equal(rows[0],r.sourceRows[month]);const nums=rows[0].slice(r.country.length).trim().split(/\s+/).map(v=>Number(v.replaceAll(',','')));assert.equal(r.production[month],nums[1]);assert.equal(r.exports[month],nums[6]);}
 }
 const world=data.rows.find(r=>r.iso3==='WORLD'),countries=data.rows.filter(r=>r.iso3!=='WORLD');for(const metric of ['production','exports']){for(const r of data.rows)assert.equal(r[metric].change,r[metric].december-r[metric].november);assert.equal(countries.reduce((a,r)=>a+r[metric].change,0),world[metric].change);}
 assert.equal(world.production.change,-1580);assert.equal(world.exports.change,625);const us=countries.find(r=>r.iso3==='USA'),br=countries.find(r=>r.iso3==='BRA');assert.deepEqual([us.production.change,us.exports.change,br.production.change,br.exports.change],[-530,200,0,500]);
});
test('selected ISO3 joins are one-to-one; world has no polygon; coordinates remain finite',()=>{
 const raw=JSON.parse(read('public/research/cotton-forecast/natural-earth-countries-5.1.1.geojson'));const geo=JSON.parse(read('src/components/CottonForecast/worldPaths.json'));
 for(const r of data.rows.filter(r=>r.iso3!=='WORLD')){assert.equal(raw.features.filter(f=>f.properties.ISO_A3===r.iso3).length,1);assert.equal(geo.shapes.filter(s=>s.iso3===r.iso3).length,1);}
 assert.ok(!geo.shapes.some(s=>s.iso3==='WORLD'));assert.equal(new Set(geo.shapes.map(s=>s.id)).size,geo.shapes.length);assert.ok(geo.shapes.every(s=>!s.path.includes('NaN')&&!s.path.includes('Infinity')));
});
const require=createRequire(import.meta.url),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function render(metric,active){const file=fileURLToPath(new URL('src/components/CottonForecast/index.tsx',root));const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;const mod={exports:{}};const local=name=>name==='react'?{...React,useState:init=>[init==='production'?metric:init==='USA'?active:init,()=>{}]}:name.endsWith('.json')?JSON.parse(fs.readFileSync(path.resolve(path.dirname(file),name),'utf8')):name.endsWith('.css')?{}:require(name);new Function('require','module','exports',code)(local,mod,mod.exports);return renderToStaticMarkup(React.createElement(mod.exports.default));}
test('actual component renders both metric states, country tooltips, world aggregate and accessible downloads',()=>{
 for(const [metric,active]of [['production','USA'],['exports','BRA'],['production','BRA']]){const html=render(metric,active);assert.equal((html.match(/class="cotton-country"/g)||[]).length,8);assert.equal((html.match(/<tr /g)||[]).length,9);assert.ok(html.includes('World (reported aggregate)'));assert.ok(html.includes('Not mapped'));assert.ok(html.includes('Outside selected sample'));assert.ok(html.includes('Zero revision'));assert.ok(html.includes('Historical first-public and historical first-received times: unknown'));assert.ok(html.includes('not realized output'));assert.ok(html.includes('November 2026'));assert.ok(html.includes('December 2026'));assert.ok(html.includes('aria-label="Cotton forecast table"'));assert.ok(html.includes(metric==='exports'?'+500':'−1,580'));
  for(const url of [...html.matchAll(/href="(\/research\/cotton-forecast\/[^\"]+)"/g)].map(m=>m[1]))assert.ok(fs.existsSync(new URL('public'+url,root)),url);
  assert.ok(!html.includes('file:///'));assert.ok(!html.includes('<iframe'));
 }
 const zero=render('production','BRA');assert.ok(zero.includes('Zero is a verified unchanged forecast'));
});
test('production build copies retained public source/download bytes unchanged',()=>{
 if(!fs.existsSync(new URL('dist/index.html',root)))return;
 for(const file of ['data.csv','data.json','manifest.json','retrieval.json','cotton-november-2026.pdf','cotton-december-2026.pdf'])assert.deepEqual(fs.readFileSync(new URL('dist/research/cotton-forecast/'+file,root)),fs.readFileSync(new URL('public/research/cotton-forecast/'+file,root)));
});
