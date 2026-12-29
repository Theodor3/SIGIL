// Bundle the terminal without the application shell, server connections or account data.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../",import.meta.url));
const out = process.argv[2];
if (!out?.endsWith(".html")) throw Error("Provide a new HTML output path.");
// Optional personal archive for the standalone edition. Neither the source
// nor a bundle containing full histories belongs in the public repository.
const local=process.argv[3];
const extra=[];
if(local){
  for(const path of [resolve(local),resolve(out)]){
    for(let dir=realpathSync(dirname(path));;dir=dirname(dir)){
      if(existsSync(join(dir,".git")))throw Error("Keep private history outside Git.");
      if(dirname(dir)===dir)break;
    }
  }
  const data=JSON.parse(readFileSync(local,"utf8"));
  const {stocks}=JSON.parse(readFileSync(join(root,"src/components/QuantTerminal/equityData.json"),"utf8"));
  const selected={};
  for(const {ticker,n,start,stats} of stocks){
    const {closes,dates}=data[ticker]??{};
    if(!Array.isArray(dates)||!Array.isArray(closes)||dates.length!==n||closes.length!==n||
      dates[0]!==start||dates.at(-1)!==stats.end||
      dates.some((date,i)=>!/^\d{4}-\d\d-\d\d$/.test(date)||(i>0&&date<=dates[i-1]))||
      !closes.every(x=>Number.isFinite(x)&&x>0))throw Error("Invalid local series for "+ticker);
    selected[ticker]={dates,closes};
  }
  extra.push({name:"private-history",setup(plugin){
    plugin.onResolve({filter:/^\.\/localHistory$/},()=>({path:"prices",namespace:"archive"}));
    plugin.onLoad({filter:/.*/,namespace:"archive"},()=>({contents:JSON.stringify(selected),loader:"json"}));
  }});
}
const common = {
  absWorkingDir:root, bundle:true, write:false, format:"iife", target:"es2020",
  minify:true, legalComments:"inline", define:{"process.env.NODE_ENV":'"production"'},
};
const worker = await build({...common,entryPoints:["src/components/QuantTerminal/paths.worker.ts"]});
const script = JSON.stringify(worker.outputFiles[0].text);
const bundle = await build({
  ...common, jsx:"automatic", outfile:"terminal.js",
  stdin:{contents:[
    'import {createRoot} from "react-dom/client";',
    'import Terminal from "./src/components/QuantTerminal";',
    'createRoot(document.getElementById("app")).render(<Terminal/>);',
  ].join("\n"), resolveDir:root, loader:"tsx"},
  plugins:[...extra,{name:"inline-worker",setup(plugin){
    plugin.onResolve({filter:/paths\.worker\?worker&inline$/},()=>({path:"paths",namespace:"local"}));
    plugin.onLoad({filter:/.*/,namespace:"local"},()=>({
      contents:'const url=URL.createObjectURL(new Blob(['+script+'],{type:"text/javascript"})); export default class extends Worker{constructor(){super(url)}}',
    }));
  }}],
});
const get=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
const js=get(".js").replace(/<\/script/gi,"<\\/script").replace(/\r\n?/g,"\n");
const hash=createHash("sha256").update(js).digest("base64");
const html=[
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'; worker-src blob:; script-src \'sha256-'+hash+'\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">',
  '<title>Sigil · Quant terminal</title><style>body{margin:0;background:#090f18}main{padding:clamp(12px,3vw,42px)}button,select,input{font-family:inherit}',
  get(".css").replace(/<\/style/gi,"<\\/style"),
  '</style><main id="app"></main><script>'+js+'</script></html>',
].join("\n");
writeFileSync(out,html,{flag:"wx"});
console.log(out,Buffer.byteLength(html),"bytes");
