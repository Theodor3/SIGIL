// A self-contained reader from the five reviewed aggregate studies. No price files.
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync,realpathSync,writeFileSync} from "node:fs";
import {dirname,relative,resolve,isAbsolute,sep} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const root=fileURLToPath(new URL("../",import.meta.url)), output=process.argv[2];
if(!output?.endsWith(".html"))throw Error("Supply a new external .html path.");
const rel=relative(realpathSync(resolve(root,"..")),realpathSync(dirname(resolve(output))));
if(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep))throw Error("Keep the standalone copy outside Git.");
const catalog=JSON.parse(readFileSync(resolve(root,"public/research/experiments.json")));
assert.equal(createHash("sha256").update(JSON.stringify(catalog.experiments)).digest("hex"),catalog.contentSha256);
const records=catalog.experiments.filter(r=>/^spillovers-5[2-6]-v1$/.test(r.hypothesisVersion));
assert.equal(records.length,5);
const result=await build({absWorkingDir:root,entryPoints:["offline/spillovers.tsx"],outfile:"offline/report.js",
  jsx:"automatic",format:"iife",target:"es2020",bundle:true,minify:true,write:false,legalComments:"inline",
  define:{"process.env.NODE_ENV":'"production"'},plugins:[{name:"records",setup(b){
    b.onResolve({filter:/^local:records$/},()=>({path:"records",namespace:"review"}));
    b.onLoad({filter:/.*/,namespace:"review"},()=>({contents:JSON.stringify(records),loader:"json"}));
  }}]});
const part=ext=>result.outputFiles.find(f=>f.path.endsWith(ext)).text;
const js=part(".js").replace(/<\/script/gi,"<\\/script");
const hash=createHash("sha256").update(js).digest("base64");
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Sigil · Five studies of market relationships</title><style>
body{margin:0;background:#091113;color:#edf5f0}
${part(".css").replace(/<\/style/gi,"<\\/style")}
</style></head><body><div id="root"></div><script>${js}</script></body></html>`;
writeFileSync(output,html,{flag:"wx"});
console.log("Prepared",output,Buffer.byteLength(html),"bytes");
