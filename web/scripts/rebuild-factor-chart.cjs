// Build the checked-in chart module from the two upstream source directories.
const { buildSync } = require(require.resolve('esbuild', {paths: [process.cwd()]}));
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { createHash } = require('node:crypto');

if (process.argv.length !== 5) throw Error('Run from web/: node <script> <lightweight-charts source> <fancy-canvas source> <destination>');
const [lib, fancy, out] = process.argv.slice(2).map(p=>resolve(p));
if (JSON.parse(readFileSync(join(lib,'package.json'))).version !== '5.4.0') throw Error('Unexpected Lightweight Charts version');
const blobs = {
  "src/index.ts": "2dc99f022654a53d7fcb72d45fe51251d5be81ae",
  "LICENSE": "b12ed6dceb5310a7deb6b32bdf85c638458e52bd",
  "src/disposable.ts": "d0bfbdd537c42aa55c23930505901cc21da35edd",
  "src/size.ts": "dea1e56897033903f4f478447d1a62a073bf15b9",
  "src/canvas-element-bitmap-size.ts": "3548523f8d1b2e28719f7d260b52d766526af3f7",
  "src/canvas-rendering-target.ts": "9440676c7a90a4eb13c131cf600014298143149b",
  "src/rx.ts": "70203f8c876cde106f0bdae876a06bfb16b96b3e",
  "src/device-pixel-ratio.ts": "66c5477b39c8d7f452b6d9f31eaeeb8823de305c"
};
for (const [path,expected] of Object.entries(blobs)) {
    const bytes = readFileSync(join(fancy,path));
    const actual = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    if (actual !== expected) throw Error('Changed upstream input ' + path);
}
const copyright = readFileSync(join(lib,'NOTICE'),'utf8').trim();
const terms = copyright + '\n\n' + readFileSync(join(lib,'LICENSE'),'utf8') +
    '\n\nfancy-canvas 2.1.0\n' + readFileSync(join(fancy,'LICENSE'),'utf8');
const bundle = buildSync({
  stdin: {contents: "export {createChart, LineSeries} from './src/index.ts';\nexport const licenses = "+
    JSON.stringify(terms)+";", resolveDir:lib, loader:'ts'},
  bundle:true, format:'esm', platform:'browser', target:'es2020',
  minify:true, write:false, tsconfigRaw:{compilerOptions:{useDefineForClassFields:false}},
  alias:{'fancy-canvas':join(fancy,'src','index.ts')},
  banner:{js:'/*! TradingView Lightweight Charts 5.4.0, Apache-2.0 and fancy-canvas 2.1.0, MIT. Modified offline subset built for Sigil, December 22, 2026. Full terms exported as licenses. */'},
  define:{'process.env.NODE_ENV':'"production"','process.env.BUILD_VERSION':'"5.4.0"','process.env.BUILD_SEMVER':'"5.4.0"'},
});
const content = bundle.outputFiles[0].contents;
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'factor-chart.mjs'),content);
console.log(content.length,createHash('sha256').update(content).digest('hex'));
