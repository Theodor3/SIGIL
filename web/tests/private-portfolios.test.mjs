// Server-renders the local portfolio panel with synthetic props: no browser,
// server, broker, account snapshot or network.
//
//   cd web && node --test tests/private-portfolios.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const here=fileURLToPath(new URL("../",import.meta.url))
const bundle=await build({absWorkingDir:here,entryPoints:["src/components/PrivatePortfolios.tsx"],jsx:"automatic",
  bundle:true,write:false,platform:"node",packages:"external",format:"cjs",outfile:"test.cjs"})
const mod={exports:{}}
const require=createRequire(import.meta.url)
new Function("module","require",bundle.outputFiles.find(x=>x.path.endsWith(".cjs")).text)(mod,require)
const Panel=mod.exports.default
const { createElement }=require("react")
const { renderToStaticMarkup }=require("react-dom/server")
const text=props=>renderToStaticMarkup(createElement(Panel,props)).replace(/<[^>]+>/g," ").replace(/\s+/g," ")

test("no backed exposure shows Target unavailable, not a default", () => {
  assert.match(text({}),/Target unavailable/)
  assert.doesNotMatch(text({}),/target exposure/)
  assert.match(text({exposure:undefined}),/Target unavailable/)
})

test("a genuine zero exposure renders as 0%", () => {
  assert.match(text({exposure:0}),/0% target exposure/)
  assert.doesNotMatch(text({exposure:0}),/Target unavailable/)
})

test("a backed exposure renders as its percentage", () => {
  assert.match(text({exposure:0.75}),/75% target exposure/)
})

// Synthetic saved snapshot; values are placeholders, not account data.
const saved={asOf:"Fixture snapshot",
  robinhood:{suffix:"0000",buys:2,sells:1,through:"Fixture date",lastActivity:"fixture day",desk:"Fixture desk"},
  model:{names:5,fraction:0.6,ageHours:3}}

test("a saved snapshot does not invent rejection history", () => {
  const out=text({saved})
  assert.match(out,/Fixture date by settlement date/)
  assert.match(out,/Records may be incomplete/)
  assert.doesNotMatch(out,/November|rejected|Three .* runs/i)
})

test("the saved model fraction takes precedence over a live exposure", () => {
  assert.match(text({saved,exposure:0.9}),/60% target exposure/)
})
