// Generate a local, private copy of the research routes. Never put provider data in public/, dist/ or Git.
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import config from '../tailwind.config.js';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { checkTape } from '../src/lib/equityTape.ts';

const root = fileURLToPath(new URL('../',import.meta.url));
const research = join(root,'public','research');
const [priceFile,output,frozenFile] = process.argv.slice(2);
if(!priceFile || !output) throw Error('node scripts/build-private-workspace.mjs <verified 2026-12-21 snapshot.json> <new private Sigil.html> [forward-2026-12-21.json]');
const fromRepo = relative(dirname(resolve(root)),resolve(output));
assert.ok((isAbsolute(fromRepo) || fromRepo.startsWith('..')) && output.endsWith('.html'),'Choose a private HTML output outside the repository');
const digest = data=>createHash('sha256').update(data).digest('hex');
// Keep exact file bytes available for the same integrity checks as a manual import.
let frozenBoot = '';
if(frozenFile) {
  const ledger = readFileSync(frozenFile);
  assert.equal(digest(ledger),'0565f401b9ce2a5489a0327964c661d02eaf745c1f80d8e7407674695f67f7eb','Unknown forward ledger');
  frozenBoot = 'globalThis.__SIGIL_FROZEN__='+JSON.stringify(ledger.toString('base64'))+';\n';
}
const bytes=readFileSync(priceFile);
assert.equal(digest(bytes),'e98319455291aa5b2fd13e7b328f4220367e0155ef42885122af37b5384eb32a','Unknown equity snapshot');
const snapshot=checkTape(JSON.parse(bytes));
assert.equal(snapshot.rows.length,36);
assert.equal(snapshot.asOf,'2026-12-21');
const archive={};
for(const name of ['experiments','guidance-audit','freight-evidence','spy-history','diversified-history','updates']){
  archive['/research/'+name+'.json']=JSON.parse(readFileSync(join(research,name+'.json')));
}
const catalog = archive['/research/experiments.json'];
assert.equal(catalog.experiments.length,50);
assert.equal(digest(JSON.stringify(catalog.experiments)),catalog.contentSha256);
assert.equal(catalog.contentSha256,'e97b29d1df720067b8ee4fc686b3b3956dbab226cfc0128405b1579118e6f957');
const companyFile=readFileSync(join(research,'company-growth','index.html'),'utf8').replaceAll('<a href=', '<a target="_blank" rel="noreferrer" href=');
assert.ok(!/<script|\son[a-z]+\s*=|\ssrc=/i.test(companyFile));

const plugin={name:'sigil-private-copy',setup(bundle){
  bundle.onResolve({filter:/^private:archive$/},()=>({namespace:'local',path:'archive'}));
  bundle.onLoad({filter:/.*/,namespace:'local'},()=>({loader:'js',contents:
    'export const archive='+JSON.stringify(archive)+'; export const snapshot='+JSON.stringify(snapshot)+'; export const companyFile='+JSON.stringify(companyFile)+';'}));
  // Bind the existing static-file readers to embedded copies without changing fetch globally.
  bundle.onLoad({filter:/[\\/](?:GuidanceAudit|FreightEvidence|DiversifiedStrategy|MarketStrategy|Experiments|ResearchUpdates|EtfHistory|(?:PlantingMap|CottonForecast)[\\/]index|CornPlantingChart|RippleLab|StrategyLab)\.tsx$/}, ({path})=>{
    let source=readFileSync(path,'utf8');
    source=source.replace(/\bfetch\((?=['"]\/research\/)/g,'readArchive(')
      .replaceAll('localStorage.', 'sessionNotebook.')
      .replaceAll('in this browser','until this tab reloads')
      .replace('href="/research/company-growth/index.html"','href="#/experiments/company-growth"')
      .replace(/<Link to="\/signals">[^<]+<\/Link>/g,'<Link to="/experiments">← All studies</Link>');
    source=source.replace(/href="\/research\/(corn-planting|cotton-forecast)\/([\w-]+\.(?:csv|json|txt|pdf))"(?: download)?/g,(_,study,name)=>{
      const raw=readFileSync(join(research,study,name));
      const type=name.endsWith('.pdf')?'application/pdf':name.endsWith('.json')?'application/json':name.endsWith('.csv')?'text/csv':'text/plain';
      return 'href="data:'+type+';base64,'+raw.toString('base64')+'" download="'+name+'"';
    });
    if (path.endsWith('index.tsx')) return {loader:'tsx',contents:source};
    return {loader:'tsx',contents:"import {readArchive,sessionNotebook} from '../../offline/assets';\n"+source};
  });
}};
const result=await build({absWorkingDir:root,entryPoints:['offline/private.tsx'],outfile:'offline/bundle.js',write:false,plugins:[plugin],bundle:true,
  loader:{'.txt':'dataurl'},
  jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},target:'es2022',minify:true,format:'iife',legalComments:'none'});
const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text;
const componentCSS=result.outputFiles.find(f=>f.path.endsWith('.css')).text;
const globalCSS=await postcss([tailwind({...config,content:[join(root,'src/**/*.{ts,tsx}').replaceAll('\\','/'),join(root,'offline/private.tsx').replaceAll('\\','/')]})])
  .process(readFileSync(join(root,'src','index.css'),'utf8'),{from:join(root,'src','index.css')});
const style=(globalCSS.css+'\n'+componentCSS).replace(/<\/style/gi,'<\\/style');
const script=frozenBoot+js.replace(/<\/script/gi,'<\\/script');
const hash=createHash('sha256').update(script).digest('base64');
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-'+hash+'\'; style-src \'unsafe-inline\'; img-src data: blob:; frame-src \'self\' about:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
  '<title>Sigil · Private workspace</title><style>'+style+'</style></head><body><div id="root"></div><script>'+script+'</script></body></html>';
mkdirSync(dirname(resolve(output)),{recursive:true});
writeFileSync(output,html,{flag:'wx'});
console.log(output,Buffer.byteLength(html),digest(html));
