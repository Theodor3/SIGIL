import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const result=await build({stdin:{contents:"import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';import Preview from './src/pages/StockIdeasPreview';createRoot(document.getElementById('root')).render(<MemoryRouter><Preview/></MemoryRouter>);",resolveDir:process.cwd(),sourcefile:'preview-entry.tsx',loader:'tsx'},bundle:true,write:false,outfile:'preview.js',format:'iife',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
const js=result.outputFiles.find(file=>file.path.endsWith('.js')).text;
// Vite splits CSS by route. Include the app's global styles and the component
// styles from this exact esbuild preview, without unrelated route styles.
const html=readFileSync('dist/index.html','utf8');
const styles=[...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="(\/assets\/[\w.-]+\.css)"/g)];
const componentCSS=result.outputFiles.find(file=>file.path.endsWith('.css'));
if(!styles.length || !componentCSS) throw Error('Preview is missing its styles. Rebuild the app before exporting.');
const css=[...styles.map(([,path])=>readFileSync('dist'+path,'utf8')), componentCSS.text].join('\n');
mkdirSync('preview-artifacts',{recursive:true});
writeFileSync('preview-artifacts/sigil-stock-home-preview.html','<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; connect-src \'none\'"><title>Sigil stock-first home preview</title><style>'+css+'</style></head><body><div id="root"></div><script>'+js.replaceAll('</script','<\\/script')+'</script></body></html>');
console.log('Wrote self-contained offline preview');
