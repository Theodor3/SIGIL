import { startWorker } from './runtime.js';

const $ = selector => document.querySelector(selector);
const input = $('input');
const host = $('main');
const presets = {
  factors: {
    by:['Category'], values:{Correlation:'avg',AbsoluteR:'avg',Months:'avg'},
    label:'Mean by category'
  },
  history: {
    by:['Category','Factor'],values:{ReturnPct:'avg'},label:'Mean by category and factor'
  },
  holdings: {
    by:['Status','Issuer'],values:{PriorPct:'sum',CurrentPct:'sum',ChangePp:'sum'},label:'Weight by class status'
  },
  options: {
    by:['Position','SpotUSD'],split:['IVPct'],values:{ChangeUSD:'avg'},label:'Spot × volatility'
  },
  sites: {
    by:['State'],values:{Sites:'sum',Share:'sum',GapPp:'avg'},label:'Sites by state'
  }
};
const numeric = new Set(['ReturnPct','FeeBps','Months','Missing','Correlation','AbsoluteR',
  'PriorPct','CurrentPct','ChangePp','AbsolutePp','SpotUSD','IVPct','EntryUSD','ExitUSD',
  'ChangeUSD','Delta','Gamma','Theta','Vega','Rho','GapPp','Sites','Share']);
let worker, current, busy = false;

function status(message, error=false) {
  $('#status').textContent=message;
  $('#status').dataset.error=String(error);
}
function lock(value) {
  busy=value;
  input.disabled=busy || !worker;
  for(const b of document.querySelectorAll('button')) b.disabled=busy || (b.dataset.table?!worker:!current);
}
function decode(data) {
  if(data?.schema!=='sigil.desk.v1' || !['factors','options','holdings','sites'].includes(data.kind)
    || typeof data.title!=='string' || typeof data.description!=='string'
    || !Array.isArray(data.rows) || !data.rows.length) throw Error('Choose a nonempty Sigil .desk.json file.');
  const fields=Object.keys(data.rows[0]);
  const key=data.kind==='factors' && fields.includes('ReturnPct')?'history':data.kind;
  const preset=presets[key];
  const required=[...preset.by,...(preset.split??[]),...Object.keys(preset.values)];
  if(fields.length*data.rows.length>1000000 || fields.some(k=>!/^[A-Z][A-Za-z0-9]{0,60}$/.test(k))
    || required.some(k=>!fields.includes(k))) throw Error('Unsupported table size or columns.');
  for(const row of data.rows) {
    if(!row || typeof row!=='object' || Array.isArray(row) || Object.keys(row).length!==fields.length
        || fields.some(k=>row[k]!==null && (numeric.has(k)?!Number.isFinite(row[k]):typeof row[k]!=='string'))) {
      throw Error('The file contains inconsistent rows.');
    }
  }
  return {preset, schema:Object.fromEntries(fields.map(k=>[k,numeric.has(k)?'float':'string']))};
}

function config(preset,schema,pivot) {
  return {plugin:'Datagrid',group_by:pivot?preset.by:[],split_by:pivot?(preset.split??[]):[],
    columns:pivot?Object.keys(preset.values):Object.keys(schema),
    aggregates:pivot?preset.values:{},filter:[],sort:[],expressions:{}};
}
async function dispose(state) {
  if(!state) return;
  state.viewer.remove();
  try {await state.viewer.delete();} finally {await state.table?.delete();}
}
function selected(pivot) {
  $('#rows').setAttribute('aria-pressed',String(!pivot));
  $('#pivot').setAttribute('aria-pressed',String(pivot));
  status(current.count.toLocaleString()+' rows · '+(pivot?current.preset.label:'Original observations')
    +(pivot && current.kind==='options'?' · subtotals are unweighted means of the selected scenarios':''));
}
async function choose(pivot) {
  if(!current || busy) return;
  lock(true);
  try {
    await current.viewer.restore(config(current.preset,current.schema,pivot));
    selected(pivot);
  } catch(err) {status(err.message,true);}
  finally {lock(false);}
}

async function openFile(file) {
  if(!file || busy) return;
  lock(true);
  status('Loading '+file.name+'…');
  let pending;
  try {
    if(file.size>32*1024*1024) throw Error('Choose a file up to 32 MiB.');
    const data=JSON.parse(await file.text());
    const {schema,preset}=decode(data);
    const viewer=document.createElement('perspective-viewer');
    viewer.setAttribute('theme','Pro Dark');
    pending={viewer,preset,schema,count:data.rows.length,kind:data.kind};
    pending.table=await worker.table(schema);
    await pending.table.update(data.rows);
    host.append(viewer);
    await viewer.load(pending.table);
    await viewer.restore(config(preset,schema,false));
    const previous=current;
    current=pending;
    pending=undefined;
    $('h1').textContent=data.title;
    $('#description').textContent=data.description;
    $('#pivot').textContent=preset.label;
    selected(false);
    await dispose(previous);
  } catch(err) {
    status(err.message,true);
    await dispose(pending);
  } finally {lock(false);}
}
input.addEventListener('change',()=>{const f=input.files[0];input.value='';void openFile(f);});
const buttons=[...document.querySelectorAll('button[data-table]')];
async function openExample(key) {
  if(busy || !buttons.some(b=>b.dataset.table===key)) return;
  lock(true);
  try {
    status('Loading local study…');
    const r=await fetch('/examples/'+key+'.json',{cache:'no-store'});
    if(!r.ok) throw Error('This viewer has no bundled copy. Choose the corresponding Sigil export.');
    const file=new File([await r.blob()],key+'.desk.json');
    lock(false);
    await openFile(file);
  } catch(err) {lock(false);status(err.message,true);}
}
for(const b of buttons) b.addEventListener('click',()=>openExample(b.dataset.table));
$('#rows').onclick=()=>choose(false);
$('#pivot').onclick=()=>choose(true);
$('#configure').onclick=()=>current.viewer.toggleConfig();
try {
  worker=await startWorker();
  lock(false);
  status('Ready for a Sigil export.');
  await openExample(new URLSearchParams(location.search).get('table'));
} catch(err) {status('Unable to start the local Perspective runtime. '+err.message,true);}
