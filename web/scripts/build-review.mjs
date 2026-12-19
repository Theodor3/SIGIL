// Offline, no Vite config or application entry point. Use an empty output path outside the repo.
import {build} from "esbuild"
import {readFileSync,writeFileSync,realpathSync} from "node:fs"
import {fileURLToPath} from "node:url"
import path from "node:path"
import {createRequire} from "node:module"
import {createElement} from "react"
import {renderToString} from "react-dom/server"
import assert from "node:assert/strict"

const root=fileURLToPath(new URL("../",import.meta.url))
const [out,scenarioFile,snapshotFile]=process.argv.slice(2)
if (!out || !scenarioFile || !out.endsWith(".html")) throw Error("Expected output.html quant.json [private-snapshot.json]")
const parent=realpathSync(path.dirname(out))
const repo=realpathSync(path.join(root,".."))
const dest=path.relative(repo,parent)
if(!(dest===".." || dest.startsWith(".."+path.sep) || path.isAbsolute(dest))) throw Error("Keep the review outside the checkout")
function read(file){return JSON.parse(readFileSync(file,"utf8").replace(/^\uFEFF/,""))}
const packet={quant:read(scenarioFile),saved:snapshotFile?read(snapshotFile):undefined}
assert.equal(packet.quant.quantlib,"1.44")
assert.equal(packet.quant.scenarios.length,18)
for(const spot of [90,95,100,102,105,110]) for(const iv of [.25,.50,.75]){
  const row=packet.quant.scenarios.find(r=>r.spot===spot && r.iv===iv)
  for (const k of ["cash","one_share","call","call_spread","straddle"]){
    assert.ok(Number.isFinite(row?.gross_pnl_usd[k]) && Number.isFinite(packet.quant.entry_debit_usd[k]))
  }
}
const opts={absWorkingDir:root,jsx:"automatic",bundle:true,write:false,define:{"process.env.NODE_ENV":'"production"'}}
const server=await build({...opts,entryPoints:["src/review/ReviewDesk.tsx"],platform:"node",packages:"external",format:"cjs",outfile:"server.cjs"})
const mod={exports:{}}
new Function("module","require",server.outputFiles.find(f=>f.path.endsWith(".cjs")).text)(mod,createRequire(import.meta.url))
const markup=renderToString(createElement(mod.exports.default,packet))
for(const term of ["Portfolio check","One hour around earnings","Review pending fills","-$172.77","No position snapshot"]) assert.ok(markup.includes(term),term)
if(packet.saved)assert.ok(markup.includes(packet.saved.robinhood.suffix))
const component='import {createRoot} from "react-dom/client"; import Desk from "./src/review/ReviewDesk"; const data=JSON.parse(document.querySelector("#packet").textContent);createRoot(document.querySelector("#root")).render(<Desk {...data}/>);'
const client=await build({...opts,stdin:{contents:component,loader:"tsx",resolveDir:root},platform:"browser",outfile:"desk.js",minify:true})
const css=client.outputFiles.find(f=>f.path.endsWith(".css")).text
const js=client.outputFiles.find(f=>f.path.endsWith(".js")).text.replace(/<\/script/gi,"<\\/script")
new Function(js)
const payload=JSON.stringify(packet).replaceAll("<","\\u003c")
const policy="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'"
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sigil | Private research desk</title><style>'+css+'</style></head><body><noscript>Static preview. Open in a browser with JavaScript for interactive tests.</noscript><div id="root">'+markup+'</div><script type="application/json" id="packet">'+payload+'</script><script>'+js+'</script></body></html>'
writeFileSync(out,html,{flag:"wx"})
console.log("Verified 18 scenarios, server render, client syntax and offline policy. Saved",out)
