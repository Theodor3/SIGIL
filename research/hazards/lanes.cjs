const find=require('searoute-js'),fs=require('fs')
const point=coordinates=>({type:'Feature',properties:{},geometry:{type:'Point',coordinates}})
const lines=[
 ['Singapore → Rotterdam',[5,4,1,8,9],[[103.7,1.25],[43.33,12.77],[32.45,30.56],[-5.8,35.9],[4.1,52]]],
 ['Singapore → Rotterdam via Cape',[19,7,9],[[103.7,1.25],[20,-35.2],[4.1,52]]],
 ['Ras Laffan → Yokohama',[6,5,11],[[51.62,25.91],[56.8,26.45],[103.7,1.25],[119.8,24.7],[139.7,35.4]]],
 ['US Gulf → Panama → Chile',[22,2],[[-94.7,29.25],[-79.85,9.14],[-71.7,-33]]],
 ['Black Sea → Mediterranean',[28,3],[[36.5,45.27],[29.11,41.16],[23,35]]],
 ['Korea → northern Japan',[12,13],[[129,35],[140.4,41.5]]],
]
const a=lines.map(([name,ids,pts])=>{const points=pts.slice(1).flatMap((p,i)=>find(point(pts[i]),point(p),'kilometers')?.geometry.coordinates||[]);console.log(name,points.length);return {name,ids,points:points.map(p=>p.map(n=>+n.toFixed(3)))}})
fs.writeFileSync('lanes.json',JSON.stringify(a))
