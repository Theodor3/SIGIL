import {memo} from "react";
import coast from "./geo/land.json";
import lakes from "./geo/lakes.json";
import borders from "./geo/admin_0_boundary_lines_land.json";
import cities from "./geo/cities.json";

type Point=[number,number];
type Shape={points:Point[];bounds:number[]};
function visible(shapes:Shape[],x:number,y:number,z:number,closed:boolean){
 const box=[x*1000-200000/z,-y*1000-110000/z,x*1000+200000/z,-y*1000+110000/z];
 const path:string[]=[];
 for(const {bounds,points} of shapes){
  if(bounds[0]>box[2]||bounds[1]>box[3]||bounds[2]<box[0]||bounds[3]<box[1])continue;
  if(!closed){
   let draw=false;
   for(let j=1;j<points.length;j++){
    const a=points[j-1],b=points[j];
    if(Math.max(a[0],b[0])<box[0]||Math.min(a[0],b[0])>box[2]||Math.max(a[1],b[1])<box[1]||Math.min(a[1],b[1])>box[3]){draw=false;continue;}
    if(!draw)path.push("M"+a);
    path.push(" "+b);draw=true;
   }
   continue;
  }
  let ring=points;
  for(let i=0;i<4&&ring.length;i++){
   const axis=i%2,edge=box[i],sign=i<2?1:-1;
   if((bounds[i]-edge)*sign>=0)continue;
   const next:Point[]=[];
   let a=ring[ring.length-1];
   for(const b of ring){
    const inB=(b[axis]-edge)*sign>=0;
    if(inB!==((a[axis]-edge)*sign>=0)){
     const t=(edge-a[axis])/(b[axis]-a[axis]);
     next.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
    }
    if(inB)next.push(b);
    a=b;
   }
   ring=next;
  }
  if(z<8&&ring.length>3){
   const gap=320/z;let prev=ring[0];
   ring=ring.filter((p,i)=>{if(i&&Math.abs(p[0]-prev[0])+Math.abs(p[1]-prev[1])<gap)return false;prev=p;return true;});
  }
  if(ring.length>=3)path.push("M"+ring.join(" ")+"Z");
 }
 return path.join("");
}
function decode(encoded:string){
 const bytes=atob(encoded);
 let i=0;
 function read(){
  let value=0,shift=0,b;
  do{b=bytes.charCodeAt(i++);value|=(b&127)<<shift;shift+=7;}while(b&128);
  return (value>>>1)^-(value&1);
 }
 const shapes:Shape[]=[];
 while(i<bytes.length){
  let x=0,y=0;
  const count=read();
  const points:Point[]=[],bounds=[Infinity,Infinity,-Infinity,-Infinity];
  for(let j=0;j<count;j++){
   x+=read();y+=read();points.push([x,y]);
   bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
   bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
  }
  shapes.push({points,bounds});
 }
 return shapes;
}
const land=decode(coast),water=decode(lakes),lines=decode(borders);
const Land=memo(({dark,x,y,z}:{dark:boolean;x:number;y:number;z:number})=><g transform="scale(.01)" strokeLinejoin="round" fillRule="evenodd">
 <path d={visible(land,x,y,z,true)} fill={dark?"none":"#193749"} stroke={dark?"#668094":"#54849a"} strokeWidth={310/z}/>
 <path d={visible(lines,x,y,z,false)} fill="none" stroke={dark?"#456079":"#385d70"} strokeWidth={245/z}/>
 <path d={visible(water,x,y,z,true)} fill={dark?"none":"#0a1c2b"}/>
</g>);
export function Geography({x,y,z,dark=false,avoid=[]}:{x:number;y:number;z:number;dark?:boolean;avoid?:{x:number;y:number}[]}){
 const labels:typeof cities=[];
 for(const c of cities){
  if(Math.abs(c.x-x)*z>152||Math.abs(c.y-y)*z>81||labels.some(b=>Math.abs(b.x-c.x)*z<55&&Math.abs(b.y-c.y)*z<15))continue;
  const offset=(c.x>x?-1:1)*c.name.length*2.3;
  if(avoid.some(p=>Math.abs((p.x-c.x)*z-offset)<Math.abs(offset)+6&&Math.abs((p.y-c.y)*z-4)<9))continue;
  labels.push(c);if(labels.length>=(z<2?7:12))break;
 }
 return <g pointerEvents="none" opacity={dark?.6:1}>
 <Land dark={dark} x={x} y={y} z={z}/>
 {labels.map(c=><g className="atlas-city" key={c.name+c.x} transform={'translate('+c.x*10+' '+(-c.y*10)+') scale('+1/z+')'}>
 <circle r="6" fill="#b6d4e7"/><text fontFamily="system-ui" x={c.x>x?-14:14} textAnchor={c.x>x?"end":"start"} y="-12" fill="#d4e5f3" stroke="#0b1a26" strokeWidth="10" paintOrder="stroke" fontSize="48">{c.name}</text>
 </g>)}</g>;
}
