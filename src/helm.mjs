// Sample the helm and the Cozywater core at a fixed timestep, independent of encoding speed.
import { readFileSync,writeFileSync } from 'node:fs';
import { Floater } from '../vendor/floater.ts';
import { Vector2 } from './vec.mjs';
const src = readFileSync('vendor/wakeState.ts','utf8');
// Tight harbour turns need higher spatial resolution than the general-purpose demo.
// Keep the upstream file intact. Increase only the trajectory budget and shorten sample spacing.
const fine = src.replace('MAX_TRAIL = 20;', 'MAX_TRAIL = 160;')
    .replace('spacing = Math.max(1,','spacing = Math.max(0.20,');
if(fine===src) throw new Error('Unexpected Cozywater version.');
writeFileSync('tmp/trail.ts',fine);
const {WakeState}=await import('../tmp/trail.ts');
const sin42=Math.sin(42*Math.PI/180), ppm=23, fps=60, l=124;
const hero=[
 [-5,750,640,-185,-30],[-3.4,465,525,-155,-72],[-2,211,456,-171,-45],
 [-1.25,117,385,-3,-111],[-.65,178,327,180,-54],
 [0,293,289,177,-40],[.53,395,287,145,59],[1.04,444,350,-12,134],[1.52,385,392,-172,52],[1.92,331.9,405.8,-16,4],[2,331,406,-8,2],[2.25,329,406.5,-8,2]];
const cruise=[
 [-1,359,399,-9,3],[2,331,406,-8,2],[5.9,297,415,-8,2],[6.68,289,417,-14,2],
 [7.02,278,418,-63,3],[7.63,189,408,-192,-52],[8.27,105,334,2,-134],
 [8.91,193,271,194,-43],[9.56,321,254,178,-27],[10.21,420,223,105,-35],
 [10.64,453,220,45,9],[11.10,465,222.7,1,.25],[12.35,465.1,222.72,0,0]];
function sample(keys,t) {
 const i=Math.max(1,keys.findIndex(q=>q[0]>t));
 const [ta,x,y,vx,vy]=keys[i-1],[tb,X,Y,Vx,Vy]=keys[i];
 const d=tb-ta,u=Math.max(0,Math.min(1,(t-ta)/d)),a=1-u;
 const h=(x,y,v,w)=> (1+2*u)*a*a*x+(1+2*a)*u*u*y+d*(v*a-w*u)*u*a;
 return new Vector2(h(x,X,vx,Vx),h(y,Y,vy,Vy)/sin42);
}
const height=(x,z,t)=>.136*Math.sin(1.47*x+.66*z-3.78*t)+.079*Math.sin(.53*x-1.77*z-4.60*t)+.09*Math.sin(.84*x+.66*z-2.67*t+1);
const result=[];
function take(keys,start,end,preroll){
 const floater=new Floater(height,{radius:1.04,tilt:.82,ease:.155});
 const field=new WakeState(null,80);
 let yaw=0, bank=0;
 for(let f=(start-preroll)*fps;f<end*fps;f++){
  const t=f/fps,p=sample(keys,t),d=sample(keys,t+.004).sub(sample(keys,t-.004)).scale(125);
  const x=p.x/ppm,z=p.y/ppm,spd=Math.hypot(d.x,d.y)/ppm;
  if(spd>.12) {
    const target=Math.atan2(d.y,d.x);
    const da=Math.atan2(Math.sin(target-yaw),Math.cos(target-yaw));
    const k=spd>1?.42:.12; yaw+=da*k;
    bank+=.08*(Math.max(-.127,Math.min(.127,da*fps*k*spd*.011))-bank);
  } else bank*=.92;
  // Cozywater's bow lies on local -z. The launch's bow is +x.
  floater.update(x,z,-yaw-Math.PI/2,t);
  const input={id:'Poppy',reserved:true,x,z,dirX:Math.cos(yaw),dirZ:Math.sin(yaw),strength:1,speed:spd,footprint:'box',halfLength:l/2/ppm,halfWidth:l*.165/ppm};
  field.setSources([input],1/fps,x,z);
  if(f<start*fps)continue;
  const n=field.trailCount,points=field.inputs.uTrail.value.slice(0,n).flatMap(({x,y,z,w})=>[x*ppm,y*ppm,z,w]);
  const vs=[f,p.x,p.y*sin42,yaw,spd,floater.y*ppm,floater.pitch+.005*spd,floater.roll+bank,n,...points];
  if(vs.some(x=>!Number.isFinite(x)))throw new Error('invalid camera sample');
  result.push(vs.map(x=>+x.toFixed(5)).join(' '));
 }
}
take(hero,0,2,4);take(cruise,2,12,2);
writeFileSync('tmp/voyage.dat',result.join('\n')+'\n');
console.log('Cozywater •',result.length,'poses, 42° /',fps,'Hz');

