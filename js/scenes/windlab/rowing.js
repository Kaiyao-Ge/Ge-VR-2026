import { mTransform } from '../../render/core/cg.js';
import { inside } from './terrain.js';
import { rail } from './mini.js';

// Use hull coordinates for both real and replayed strokes. Test each finger
// against the lake in world coordinates, outside both rails.
export function paddle(pose,previous,boatFrame,water,dt,stroke,portion=1) {
   let dx=0,dz=0,x=0,z=0,n=0;
   for(const i of [9,14,19,24]) {
      const p=pose[i];
      if(Math.abs(p[2])<rail || p[1]<-.012)continue;
      const [u,y,v]=mTransform(boatFrame,p);
      if(!inside(u,v) || y>water.at(u,v)+.0003)continue;
      x+=p[0];z+=p[2];n++;
      if(previous) {
         dx+=p[0]-previous[i][0];
         dz+=p[2]-previous[i][2];
      }
   }
   if(!n)return null;
   x/=n;z/=n;dx/=n;dz/=n;
   // Displacement rather than frame count controls the impulse. A faster
   // stroke with more wet fingers gets more purchase on the water.
   const d=Math.hypot(dx,dz),gain=Math.max(0,Math.min(d-.001*dt,.04*dt))/(d||1);
   dx*=gain;dz*=gain;
   const force=6.5*(.5+n/8)*portion;
   stroke.x-=force*dx;stroke.z-=force*dz;
   stroke.turn+=force*(x*dz-z*dx)/.00048;
   return {dx,dz};
}

// End the take on lift, rest or reversal. Track intentional displacement
// separately so being carried by the deck cannot record another hand.
export function rowTake(s,pose,t,wet) {
   const a=s.row;
   if(!a) {
      if(wet)s.row={x:0,z:0,frames:[{pose,t}],end:0,best:0};
      return;
   }
   if(wet) {
      a.x+=wet.dx;a.z+=wet.dz;
      const d=Math.hypot(a.x,a.z);
      if(d>=a.best-.0005 && t-a.frames[a.end].t<.18 && t-a.frames[0].t<2.4) {
         if(d>a.best+.00008) { a.best=d;a.end=a.frames.length; }
         a.frames.push({pose,t});
         return;
      }
   }
   s.row=null;
   if(a.best>=.002 && a.end>=3)return a.frames.slice(0,a.end+1);
}
