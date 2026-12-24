// Standalone preview from checked-in assets. No host configuration or private snapshot needed.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve, relative, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root=fileURLToPath(new URL("../",import.meta.url));
const [dest]=process.argv.slice(2);
if (!dest?.endsWith(".html")) throw Error("Pass a new .html output path outside the repository.");
const output=resolve(dest);
const rel=relative(resolve(root,".."),output);
if (!isAbsolute(rel) && !rel.startsWith("..\\") && !rel.startsWith("../"))
  throw Error("Choose a destination outside the repository.");

const bundle=await build({
  absWorkingDir:root, entryPoints:["offline/catalyst.tsx"], outfile:"offline/catalyst.js",
  jsx:"automatic",format:"iife",target:"es2022",minify:true,bundle:true,write:false,
  define:{"process.env.NODE_ENV":'"production"'},loader:{".txt":"dataurl"},legalComments:"inline"
});
const part=ext=>bundle.outputFiles.find(f=>f.path.endsWith(ext)).text;
const code=part(".js").replace(/<\/script/gi,"<\\/script");
const hash=createHash("sha256").update(code).digest("base64");
const base=join(root,"src","index.css");
const reset=await postcss([tailwind({content:[{raw:'<main class="block"></main>'}]})])
  .process(readFileSync(base,"utf8"),{from:base});
const style=(reset.css+"\n"+part(".css")).replace(/<\/style/gi,"<\\/style");
const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Sigil · Catalyst replay</title>
<style>${style}
body{background:#0a1016;color:#e9f2f2}
.offline-top,main,footer{width:calc(100% - clamp(28px,6vw,80px));max-width:1190px;margin:auto}
.offline-top{display:flex;align-items:center;gap:16px;border-bottom:1px solid #28404b;margin-bottom:16px;padding:13px 0;font-size:13px;color:#80e1c9}
.offline-top a:first-child{font-size:20px;font-weight:900;letter-spacing:-.04em}
.offline-top span{margin-left:auto;font-size:12px;color:#b3c7cf;text-align:right}
footer{border-top:1px solid #28404b;padding:15px 0 24px;color:#a5b4bc;font-size:12px}
</style></head><body><div id="root"></div><script>${code}</script></body></html>`;
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,html,{flag:"wx"});
console.log(output,Buffer.byteLength(html),"bytes");
