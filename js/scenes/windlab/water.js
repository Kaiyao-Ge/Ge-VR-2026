import { createCurrent } from '../../physics/current.js';
import { createWaves } from '../../physics/waves.js';
import { createShallows } from '../../physics/shallows.js';
import { shore, island, inside } from './terrain.js';
import { scale } from './mini.js';

const grid={size:23,spacing:.023,damping:.43,limit:.045,inside};

export function lakeWater() {
   const water=createWaves({size:53,spacing:.009,speed:.22,damping:3.4,limit:.0035,inside});
   const shallows=createShallows(scale,inside),splash={x:0,z:0,power:0};
   // Limit each contribution before mixing. A long gust can otherwise
   // saturate the current even after reducing its input by a factor of four.
   const windFlow=createCurrent(grid),hands=createCurrent(grid);
   function combine([u,v],[a,b]) {
      const dx=.25*u+a,dz=.25*v+b;
      const gain=Math.max(1,Math.sqrt(dx*dx+dz*dz)/grid.limit);
      return [dx/gain,dz/gain];
   }
   const sample=(x,z)=>combine(windFlow.sample(x,z),hands.sample(x,z));
   const current={cells:hands.cells,push:hands.push,sample};
   const surface={size:grid.size,spacing:grid.spacing,flow:new Float32Array(grid.size**2*5),blend:0};
   let phase=0;
   // Advect two short-lived patches of fine detail. Reset each only when
   // the other is fully visible, so reversing a gust cannot jump the pattern.
   function drift(dt) {
      const {flow}=surface,last=phase;
      phase=(phase+dt/.72)%1;
      surface.blend=Math.abs(2*phase-1);
      const resetA=phase<last,resetB=last<.5 && phase>=.5;
      const attack=1-Math.exp(-16*dt),release=1-Math.exp(-3*dt);
      for(const {k,wx,wz} of current.cells) {
         const [u,v]=combine(windFlow.centre(k),hands.centre(k)),i=k*5;
         const dx=dt*(u+.12*wx),dz=dt*(v+.12*wz);
         flow[i]=resetA?0:flow[i]+dx;flow[i+1]=resetA?0:flow[i+1]+dz;
         flow[i+2]=resetB?0:flow[i+2]+dx;flow[i+3]=resetB?0:flow[i+3]+dz;
         const rough=Math.min(1,4*Math.sqrt(wx*wx+wz*wz)+11*Math.sqrt(u*u+v*v));
         flow[i+4]+=(rough-flow[i+4])*(rough>flow[i+4]?attack:release);
      }
   }
   // Reserve a quarter of the existing flecks for the two arms of the wake.
   const foam=Array.from({length:96},(_,i)=>{
      if(i<24)return {wake:true,age:1,u:0,v:0};
      const angle=i*2.4,r=island(angle)+.008+(shore(angle)-island(angle)-.016)*(i%13)/12;
      return {age:(i-24)/18,angle,r};
   });
   let next=0,elapsed=0;
   function wake(b,dt) {
      const [u,v]=sample(b.x,b.z),x=b.vx-u,z=b.vz-v,speed=Math.hypot(x,z);
      if(speed<.003)return;
      const c=Math.cos(b.heading),s=Math.sin(b.heading);
      const along=x*c-z*s,across=x*s+z*c;
      const forward=Math.sign(along),dx=.024*forward*c,dz=-.024*forward*s;
      const push=dt*Math.abs(along);
      water.kick(b.x+dx,b.z+dz,push*1.55,.017);
      water.kick(b.x-dx,b.z-dz,-push*1.55,.018);
      elapsed+=dt;
      for(const side of [-1,1]) {
         const lateral=side*(across-.024*forward*b.turn);
         water.kick(b.x+side*.011*s,b.z+side*.011*c,dt*lateral,.014);
         if(elapsed<.08 || speed<.008)continue;
         const p=foam[next];next=(next+1)%24;
         p.age=0;p.strength=Math.min(1,Math.max(0,speed+.6*lateral)*20);
         p.x=b.x-dx+side*.007*s;p.z=b.z-dz+side*.007*c;
         p.du=.42*side*speed*s;p.dv=.42*side*speed*c;
         p.u=x-p.du;p.v=z-p.dv;
      }
      if(elapsed>=.08)elapsed%=.08;
   }
   function flecks(dt) {
      for(const p of foam) {
         p.age+=dt;
         if(p.wake) {
            if(p.age>=.96)continue;
            const [u,v]=sample(p.x,p.z);
            p.x+=dt*(u+p.du);p.z+=dt*(v+p.dv);
            if(!inside(p.x,p.z))p.age=1;
            continue;
         }
         if(p.x===undefined || p.age>=4) {
            p.age%=4;p.x=p.r*Math.sin(p.angle);p.z=p.r*Math.cos(p.angle);
         }
         const [u,v]=sample(p.x,p.z);
         p.x+=dt*u;p.z+=dt*v;
         p.u=u;p.v=v;
      }
   }
   function step(dt,wind,touches,boat,small=[]) {
      shallows.step(dt,small,water.at);
      splash.power=dt?splash.power*Math.exp(-8*dt):0;
      if(!dt)return;
      for(const cell of current.cells) {
         const {x,z}=cell;
         const [u,v]=wind.sample(x,z);
         cell.wx=u;cell.wz=v;
         const w=Math.hypot(u,v);
         if(w>.002) {
            windFlow.push(x,z,u*dt*.35,v*dt*.35);
            // Surface pressure responds to the gust even in a slow current.
            const dx=.012*u/w,dz=.012*v/w,dv=Math.min(.55,w)*dt*.29;
            water.kick(x+dx,z+dz,dv,.031);
            water.kick(x-dx,z-dz,-dv,.031);
         }
      }
      for(const touch of touches) {
         const {x,y,z,r,travel,previousY,dx,dz}=touch;
         if(!inside(x,z))continue;
         const level=water.at(x,z);
         if(Math.min(y,previousY)<=level+r && Math.max(y,previousY)>=level-.012) {
            const power=Math.min(1,travel/(dt*(touch.mini?scale:1)*.42));
            if(power>splash.power) { splash.power=power;splash.x=x;splash.z=z; }
         }
         // A miniature stroke transfers a little momentum to the current.
         // Its vertical displacement stays in the centimetre grid.
         if(travel && y<=level+r && y>=level-.012) {
            const drag=touch.mini?.065:.45;
            hands.push(x,z,dx*drag,dz*drag);
         }
      }
      windFlow.step(dt);hands.step(dt);
      drift(dt);flecks(dt);
      if(boat)wake(boat,dt);
      water.step(dt);
   }
   return {water,shallows,current,foam,splash,surface,step};
}
