const $=id=>document.getElementById(id)
const source=$('source'), buyer=$('buyer'), price=$('price'), pass=$('pass')
const names=Object.fromEntries(model.industries.map(i=>[i.code,i.name]))
const bp=v=>(v>0?'+':'')+(v*10000).toFixed(2)
const options=model.industries.map(i=>new Option(i.name,i.code))
source.replaceChildren(...options)
buyer.replaceChildren(...options.map(o=>o.cloneNode(true)))
let ranked=[]
function render(){
 const s=source.value
 for(const o of buyer.options)o.disabled=o.value===s
 if(s===buyer.value)buyer.value=s==='722'?'481':'722'
 const p=price.value/100,f=pass.value/100
 ranked=simulate(model,s,p,f).filter(i=>i.code!==s).sort((a,b)=>Math.abs(b.total)-Math.abs(a.total))
 const r=ranked.find(i=>i.code===buyer.value)
 $('priceOut').textContent=(p>0?'+':'')+price.value+'%'
 $('passOut').textContent=pass.value+'%'
 $('dest').textContent=r.name
 $('total').textContent=bp(r.total)+' bp'
 $('dollars').textContent=Math.abs(r.total*100000).toLocaleString('en-US',{style:'currency',currency:'USD'})+(r.total<0?' less':' extra')+' per $100,000 of output'
 $('via').textContent=r.paths.length?'The largest indirect contribution comes from '+names[r.paths[0].code]+' ('+bp(r.paths[0].value)+' bp).':'No indirect cost change at these settings.'
 const max=Math.abs(r.total)||1
 $('plot').innerHTML='<svg viewBox="0 0 520 144" role="img" aria-label="Cost contributions in basis points">'+[r.direct,r.indirect,r.total].map((v,i)=>`<g transform="translate(0 ${i*46+18})" font-size="14" fill="#12382f"><text y="6">${['Direct','Via suppliers','Combined'][i]}</text><rect x="105" y="-10" width="305" height="21" fill="#e4e7de"/><rect x="105" y="-10" width="${305*Math.abs(v)/max}" height="21" fill="${['#18735f','#dc7337','#103d33'][i]}"/><text x="518" y="6" text-anchor="end">${bp(v)} bp</text></g>`).join('')+'</svg>'
 const full=simulate(model,s,1,1).find(i=>i.code===buyer.value)
 const k=full.direct/full.indirect
 $('threshold').textContent=!p?'With no price change both contributions are zero.':!full.indirect?'No indirect route connects this pair.':k>=1?'The direct effect is at least as large at every pass-through rate.':'The indirect effect exceeds the direct effect in magnitude above '+(k*100).toFixed(2)+'% pass-through.'
 $('mapTitle').textContent=p?'Largest cost changes from '+names[s].toLowerCase():'All buyers are unchanged'
 $('scenario').textContent=$('priceOut').textContent+' input price change · '+pass.value+'% pass-through · '+(p?'Top 8 of 70 buyers':'First 8 of 70 buyers')
 const scale=Math.abs(ranked[0].total)||1
 $('bars').replaceChildren(...ranked.slice(0,8).map(i=>{
  const b=document.createElement('button')
  b.setAttribute('aria-pressed',i.code===buyer.value)
  b.innerHTML=`<span></span><span class="bar"><i style="width:${100*Math.abs(i.direct)/scale}%"></i><b style="width:${100*Math.abs(i.indirect)/scale}%"></b></span><span>${bp(i.total)}</span>`
  b.firstChild.textContent=i.name
  b.title='Direct '+bp(i.direct)+' bp, indirect '+bp(i.indirect)+' bp'
  b.onclick=()=>{buyer.value=i.code;render();go(0)}
  return b
 }))
 document.querySelectorAll('[data-pair]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pair===s+','+buyer.value))
}
for(const el of [source,buyer,price,pass])el.oninput=render
for(const b of document.querySelectorAll('[data-pair]'))b.onclick=()=>{
 ;[source.value,buyer.value]=b.dataset.pair.split(',')
 price.value=10; pass.value=50;render()
}
$('download').onclick=()=>{
 const csv=['input_code,price_pct,pass_pct,buyer_code,buyer,direct_bp,indirect_bp,total_bp',...ranked.map(r=>[source.value,price.value,pass.value,r.code,JSON.stringify(r.name),r.direct*1e4,r.indirect*1e4,r.total*1e4].join(','))].join('\r\n')
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='sigil-'+source.value+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
$('votes').innerHTML=['Starting mix · 8 buys, 2 holds','Two upgrades · 10 buys','Two holds disappear · 8 buys'].map((label,i)=>`<p>${label}</p><div style="display:flex;gap:5px;margin-bottom:18px">${Array.from({length:10},(_,j)=>`<span style="width:8%;aspect-ratio:1;background:${j<8||i===1?'#18735f':i===0?'#dc7337':'transparent'};border:1px dashed #90a699"></span>`).join('')}<strong>${i?100:80}%</strong></div>`).join('')
let hidden=false
$('hideExit').onclick=()=>{
 hidden=!hidden
 $('hideExit').textContent=hidden?'Restore exit quote':'Remove AAA’s exit quote'
 $('exit').textContent=hidden?'Unresolved':'+$295 vs SPY'
 $('spread').textContent=hidden?'±125 bp':'−73.75 bp'
 $('stress').textContent=hidden?'The difference is unknown. If AAA’s net relative return lies between −5% and +5%, the difference spans −125 to +125 bp. This range depends on the assumption.':'Skipping $295 across $40,000 accounts for the entire difference. This exercise checks the arithmetic. It cannot establish which rule works better.'
}
const pages=[...document.querySelectorAll('section')]
let page=0
function go(i){
 page=(i+pages.length)%pages.length
 pages.forEach((el,j)=>el.classList.toggle('active',j===page))
 $('count').textContent=(page+1)+' / '+pages.length
 $('next').textContent=page===4?'Restart ↻':'Next →'
 window.scrollTo(0,0)
}
$('present').onclick=()=>{$('present').textContent=document.body.classList.toggle('show')?'Exit presentation':'Present';go(0)}
$('next').onclick=()=>go(page+1)
$('prev').onclick=()=>go(page-1)
document.onkeydown=e=>{
 if(!document.body.classList.contains('show')||['INPUT','SELECT'].includes(e.target.tagName))return
 if(e.key==='Escape')$('present').click()
 if(e.key==='ArrowRight')go(page+1)
 if(e.key==='ArrowLeft')go(page-1)
}
document.querySelector('[data-pair]').click()
