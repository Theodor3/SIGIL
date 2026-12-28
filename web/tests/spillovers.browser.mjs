// node tests/spillovers.browser.mjs <built frontend> <reader.html>
// All dashboard paths are fulfilled from the local build. No live auth, orders or sockets.
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {extname,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {importPlaywright} from "./playwright-module.mjs";
const dist=resolve(process.argv[2]), reader=pathToFileURL(resolve(process.argv[3])).href;
const origin="https://sigil.test";
const file=path=>readFileSync(join(dist,path));
const data=JSON.parse(file("research/experiments.json")).experiments.filter(s=>/^spillovers-/.test(s.hypothesisVersion));
assert.equal(data.length,5);
const types={".html":"text/html",".css":"text/css",".js":"text/javascript",".json":"application/json"};
const paths=new Map();
function register(name,path=name){
  paths.set(name,{body:file(path),contentType:types[extname(path)]});
}
for(const url of ["/experiments",...data.map(s=>"/experiments/"+s.id)])register(url,"index.html");
for(const n of readdirSync(join(dist,"assets")))if(/\.(js|css)$/.test(n))register("/assets/"+n);
for(const n of ["experiments","updates"])register("/research/"+n+".json");
paths.set("/api/auth/check",{json:{authenticated:true,auth_required:true}});
const {chromium}=await importPlaywright();
const browser=await chromium.launch({headless:true,executablePath:process.env.SIGIL_CHROMIUM_EXECUTABLE||undefined});
try{
 for(const offline of [true,false])for(const width of [1360,820,390,320]){
  const mode=offline?"reader":"dashboard", failures=[];
  const page=await browser.newPage({viewport:{width,height:900},offline:true,serviceWorkers:"block"});
  page.setDefaultTimeout(5500);
  page.on("pageerror",e=>failures.push(e.message));
  page.on("console",m=>{if(m.type()==="error")failures.push(m.text().slice(0,170))});
  await page.routeWebSocket(/.*/,s=>{failures.push("unexpected socket");s.close()});
  if(!offline)await page.addInitScript(()=>{window.WebSocket=class{constructor(){queueMicrotask(()=>this.onopen?.())}close(){}}});
  await page.route("**/*",r=>{
    if(offline&&r.request().url()===reader)return r.continue();
    const u=new URL(r.request().url());
    if(!offline&&u.origin===origin&&r.request().method()==="GET"&&paths.has(u.pathname))return r.fulfill(paths.get(u.pathname));
    failures.push(r.request().method()+" "+u.pathname);return r.abort();
  });
  try{
    const first=offline?reader:origin+"/experiments";
    await page.goto(first);
    if(!offline){
      const catalog=page.getByRole("region",{name:"Research directory"});
      await catalog.getByRole("button",{name:/Studies 56/}).click();
      await catalog.getByRole("searchbox").fill("market relationships follow-up");
      await page.waitForFunction(()=>document.querySelectorAll('.study-catalog li[data-format="Study"]').length===5);
      await catalog.getByRole("link",{name:data[0].title}).click();
    }
    const nav=page.getByRole("navigation",{name:offline?"Market studies":"Related market studies",exact:true});
    const main=page.locator(".sp");
    const button=name=>main.getByRole("button",{name,exact:true});
    const check=async(n,suffix="")=>{
      await page.locator('.sp[data-number="'+n+'"]').waitFor();
      const size=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll("main,.sp,.sp-layout,.sp figure,.sp-aside,.sp-tiles,.sp-flow,.sp-head,.sp-stat,.sp-select,.sp-event,.sp nav,.sp-breakdown,.sp-breakdown th,.sp-breakdown td")].map(el=>[el.className||el.tagName,el.scrollWidth-el.clientWidth]).filter(p=>p[1]>1));
      assert.deepEqual(size,[],mode+" "+width+" study "+n+" overflow "+JSON.stringify(size));
      if(process.env.SIGIL_BROWSER_ARTIFACTS&&[1360,320,390].includes(width)&&(!suffix||width===1360)){
        const target=offline?page.locator(".sp-page"):main;
        await target.screenshot({path:join(process.env.SIGIL_BROWSER_ARTIFACTS,[mode,width,n+suffix].join("-")+".png")});
      }
    };
    const open=async n=>{await nav.getByRole("link",{name:new RegExp("^"+n+" ")}).click();await check(n)};
    await check(52);
    assert.equal(await nav.getByRole("link").count(),5);
    assert.match(await main.innerText(),/5\.26%/);
    assert.equal(await main.locator(".sp-tiles button").count(),36);
    await button("Signed return").click();await check(52,"signed");
    assert.match(await main.innerText(),/−1\.72%/);
    await main.getByRole("button",{name:/^AAPL/}).click();
    assert.match(await main.locator("output").innerText(),/AAPL.*−5\.03%/);
    await button("Move size").click();assert.match(await main.innerText(),/Weighted average/);
    await open(53);
    assert.match(await main.innerText(),/0\.545/);
    assert.match(await main.innerText(),/0\.025/);
    assert.match(await main.innerText(),/683 pairs/);
    assert.match(await main.innerText(),/690 pairs/);
    await button("Raw").click();assert.match(await main.innerText(),/−0\.042/);
    await button("SPY").click();assert.match(await main.innerText(),/0\.819/);
    await open(54);
    assert.equal(await main.locator("tbody tr").count(),3);
    assert.match(await main.innerText(),/22\.29%/);
    await button("Early").click();assert.match(await main.innerText(),/Only 1 shock date/);
    await button("Middle").click();assert.match(await main.innerText(),/14 shock dates/);
    await button("Late").click();assert.match(await main.innerText(),/20 shock dates/);await check(54,"late");
    await open(55);assert.match(await main.innerText(),/28\.01% sales coverage/);
    assert.match(await main.locator("tbody").innerText(),/Computers and electronics/);
    const industry=main.getByRole("combobox");
    await industry.selectOption("452");assert.match(await main.innerText(),/Coverage missing/);
    await industry.selectOption("213");assert.match(await main.innerText(),/0\.00% sales coverage/);
    await industry.selectOption("211");assert.match(await main.innerText(),/3\.18% sales coverage/);
    await button("Shuffled test").click();assert.match(await main.innerText(),/21 of 199/);await check(55,"shuffle");
    await open(56);
    assert.match(await main.locator(".sp-breakdown").innerText(),/57 of 99/);
    assert.match(await main.locator(".sp-breakdown").innerText(),/12\.22%/);
    assert.match(await main.innerText(),/11 \/ 48/);
    await button("Median change").click();
    await main.getByRole("button",{name:/^CRC/}).click();await check(56,"crc");
    assert.match(await main.innerText(),/−40\.8%/);
    assert.match(await main.innerText(),/11 \/ 15/);
    assert.match(await main.innerText(),/No fills/);
    assert.equal(await main.getByRole("link",{name:"CC BY-SA 4.0"}).count(),1);
    if(offline){
      await page.getByText("Method, evidence and next test").click();await page.getByText(/None of these issuers/).waitFor();
      if(width===1360){
        await page.setViewportSize({width:1060,height:1370});
        await page.emulateMedia({media:"print"});
        await page.goto(reader+"#print");
        await page.locator(".sp-page").nth(4).waitFor();
        const pages=await page.locator(".sp-page").evaluateAll(items=>items.map(p=>p.offsetHeight));
        assert.equal(pages.length,5);
        assert.ok(pages.every(n=>n>900&&n<=1370),"Print page overflow "+pages);
        assert.equal(await page.locator(".sp-print-note").count(),5);
      }
    }
    else{await page.getByRole("link",{name:/All experiments/}).click();await page.getByRole("searchbox").waitFor();assert.equal(await page.getByRole("searchbox").inputValue(),"market relationships follow-up")}
    assert.deepEqual(failures,[]);
    console.log(mode,width,"passed all five studies");
  }catch(e){console.error(mode,width,failures);throw e}finally{await page.close()}
 }
}finally{await browser.close()}
