// Standalone local viewer. The optional input is never copied into web/dist.
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync, realpathSync, writeFileSync} from "node:fs";
import {dirname,relative,resolve,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {readPanel} from "../src/lib/relationshipData.ts";

const root=fileURLToPath(new URL("../",import.meta.url));
const [output,archive]=process.argv.slice(2);
if(!output?.endsWith(".html"))throw Error("Pass a new external .html destination and optionally an archived panel JSON.");
const rel=relative(realpathSync(resolve(root,"..")),realpathSync(dirname(resolve(output))));
if(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep))throw Error("Choose an output folder outside the repository.");
let payload="null";
if(archive){
  const raw=JSON.parse(readFileSync(archive,"utf8"));
  const panel=readPanel(raw);
  if(panel.symbols.length!==39 || !panel.symbols.includes("CORN") || !panel.symbols.includes("DBA") ||
    raw.provenance?.source!=="Yahoo Finance daily chart archive")throw Error("Use the archive from pack-relationship-panel.mjs.");
  payload=JSON.stringify({rows:raw.rows});
}
const bundle=await build({absWorkingDir:root,entryPoints:["offline/relationships.tsx"],outfile:"offline/relationships.js",
  jsx:"automatic",format:"iife",target:"es2020",bundle:true,minify:true,write:false,legalComments:"inline",
  define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"private-panel",setup(b){
    b.onResolve({filter:/^local:panel$/},()=>({path:"panel",namespace:"archive"}));
    b.onLoad({filter:/.*/,namespace:"archive"},()=>({contents:payload,loader:"json"}));
  }}]});
const part=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
const script=part(".js").replace(/<\/script/gi,"<\\/script");
const hash=createHash("sha256").update(script).digest("base64");
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Sigil · Market relationships</title><style>
body{margin:0;background:#090e16;color:#eaf1fc}main{padding:clamp(12px,3vw,40px)}
${part(".css").replace(/<\/style/gi,"<\\/style")}</style></head>
<body><div id="root"></div><script>${script}</script></body></html>`;
writeFileSync(output,html,{flag:"wx"});
console.log(output,Buffer.byteLength(html),"bytes",archive?"private archive + ETFs":"ETF only");
