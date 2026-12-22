import { canopy } from '../../physics/elastic.js';
import { lakeWater } from './water.js';
import { shore, island, rim, height } from './terrain.js';
import { seedCloud } from './seeds.js';

export function garden() {
   const grass=[];
   function clump(a,r,length) {
      const nx=Math.sin(a),nz=Math.cos(a),low=r<.1?.024:shore(a),high=r<.1?island(a):rim(a);
      grass.push({x:r*nx,y:height(a,r),z:r*nz,length,dx:0,dz:0,
         nx,nz,halfWidth:(high-low)/2,offset:r-(high+low)/2});
   }
   // Tufts within reach of the miniature hands on both sides of the dock.
   for(const side of [-1,1])for(let i=0;i<5;i++) {
      const a=side*(.058+.013*i),r=shore(a)+.002+.002*Math.sin(i*8);
      clump(a,r,.013+.003*Math.sin(i*4));
   }
   // More roots on the low banks. Each drives a group of individual blades.
   for(let i=0;i<1080;i++) {
      const a=i*2.399963,t=(i*.7548777)%1,small=i<56;
      const edge=shore(a),r=small?.027+t*(island(a)-.030):edge+.004+t*(.6+.4*t)*(rim(a)-edge-.009);
      const x=r*Math.sin(a),z=r*Math.cos(a);
      if(z>.18 && z<.224 && Math.abs(x)<.012)continue;
      const h=(small?.008:.016-.004*t)+.003*Math.sin(i*17)+.002*Math.cos(81*x+37*z);
      clump(a,r,h);
   }
   const bend=canopy(grass);
   const lake=lakeWater();
   function updateGarden(dt,wind,touches,boat,small) {
      if(dt)bend(dt,wind,touches);
      lake.step(dt,wind,touches,boat,small);
   }
   return {grass,...lake,cloud:seedCloud(),updateGarden};
}
