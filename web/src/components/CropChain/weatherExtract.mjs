// Offline. Pass the saved Iowa research root containing fieldwork and fieldwork-next-20261101.
// Verify retained source bytes and transcription bindings. No geoprocessing or network requests.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
assert.ok(root, "Supply the archived Iowa study directory");
const folder = "fieldwork-next-20261101/";
function checked(file, sha) {
  const raw = readFileSync(join(root,...file.split(/[\\/]/)));
  assert.equal(createHash("sha256").update(raw).digest("hex"),sha,file);
  return raw;
}
const archive = (file, sha) => JSON.parse(checked(folder+file,sha));
const {products} = archive("spatial-analysis/cpc-state-features.json","0ea9150ec0840cdac3784251a012095c0efd8498ee976436e91d94788601b618");
const {reports} = archive("labels/labels-for-development.json","6ec1c4bc55ee7d81d44008e6facdbc3fb5955a3900f8ef7e2ff6240295294381");
const {cases} = archive("development-baseline.json","939e2c6db55641818ac6c5616ec9aa4fa310b88fd3310b346b47ac1e428bc08e");
const {features} = archive("geometry-generalized/iowa-2020-nad83.json","a607c00ec73d6f1a2cc286f09fe502b3d8c94a41c7362c7119d4b9993f429e31");
const [boundary] = features[0].geometry.rings;
// Round only the display outline. Keep original coordinates for the 65 centers.
const outline = boundary.map(([x,y])=>[+x.toFixed(2),+y.toFixed(2)])
  .filter(([x,y],i,a)=>!i||x!==a[i-1][0]||y!==a[i-1][1]);
const centers = products[0].cells.map(c=>[c.longitude,c.latitude]);
assert.equal(centers.length,65);
const maps = products.map(p=>{
  checked(folder+p.zip,p.zip_sha256);
  assert.deepEqual(p.cells.map(c=>[c.longitude,c.latitude]),centers);
  assert.equal(p.historical_first_public_or_first_release_verified,false);
  const labels = p.cells.map(c=>{
    assert.ok(["Above","Normal","Below"].includes(c.raw_category));
    return (c.raw_category==="Above"?1:c.raw_category==="Below"?-1:0)*Number(c.native_contour_label_percent);
  });
  return {variable:p.variable,issue:p.issue_date,start:p.valid_start_date,week:p.valid_end_date,
    url:"https://ftp.cpc.ncep.noaa.gov/GIS/us_tempprcpfcst/"+p.members[".shp"].name.replace(/\.shp$/,".zip"),
    sha256:p.zip_sha256,labels};
});
const iowa = reports.map(r=>{
  checked(r.source.pdf_path,r.source.pdf_sha256);
  assert.equal(r.first_release_vintage_verified,false);
  assert.equal(r.first_public_availability_verified,false);
  const values = ({value,evidence})=>{
    const e=Array.isArray(evidence)?evidence[0]:evidence;
    const line=checked(e.text_file,e.text_sha256).toString("utf8").split(/\r?\n/)[e.line_start-1];
    assert.equal(line,e.line_text);
    const cols=line.match(/\d+(?:\.\d+)?/g).map(Number);
    assert.equal(cols[9],value);
    return cols.slice(0,9);
  };
  const surplus = r.topsoil_percent.category_evidence.find(row=>row.category==="surplus");
  return {report:r.report_date,week:r.reference_week.end_date,url:r.source.source_url,sha256:r.source.pdf_sha256,
    days:r.days_suitable_for_fieldwork.value,planted:r.corn_planted_percent.value,surplus:surplus.value,
    districts:{days:values(r.days_suitable_for_fieldwork),planted:values(r.corn_planted_percent),surplus:values(surplus)}};
});
const windows = cases.map(row=>({week:row.target_week_ending,cutoff:row.cutoff_utc}));
writeFileSync(new URL("weather.json",import.meta.url),JSON.stringify({windows,centers,outline,maps,iowa})+"\n");
