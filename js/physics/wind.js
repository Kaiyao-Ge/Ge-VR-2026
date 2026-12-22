import { createCurrent } from './current.js';

// Keep the fast pressure front at display rate. The slower air it displaces
// circulates on the table, including between strokes. Metres and seconds.
const speed=.87, reach=.52, thickness=.048, tick=1/30, still=.004;
export function createWind(inside=()=>true) {
   const puffs=[];
   const flow=createCurrent({size:32,spacing:.026,inside,damping:1.1,limit:.36,advect:true});
   let clock=0,peak=0;
   function clear() {
      puffs.length=0;clock=peak=0;flow.clear();
   }
   function air(x,z) {
      // Ignore the weak pressure tail continuously, including when steering
      // a new gust through the old air.
      const [u,v]=flow.sample(x,z),mag2=u*u+v*v;
      if(mag2<=still*still)return [0,0];
      const fade=1-still/Math.sqrt(mag2);
      return [u*fade,v*fade];
   }
   function drift(shields) {
      for(const p of puffs) {
         const force=.25*tick*p.power*(1-p.r/p.limit);
         flow.push(p.x+p.r*p.dx,p.z+p.r*p.dz,force*p.dx,force*p.dz);
      }
      // A stationary palm also diverts air left by an earlier stroke.
      for(const b of shields)if(!b.blowing && b.area>0) {
         for(let j=-2;j<=2;j++)
            flow.block(b.x-j*.022*b.nz,b.z+j*.022*b.nx,b.nx,b.nz,b.area);
      }
      peak=flow.step(tick);
      if(!puffs.length && peak<still)clear();
   }
   function step(dt,sources,shields) {
      for(const s of sources) {
         const v=Math.hypot(s.vx,s.vz);
         if(!v)continue;
         if(s.orbit && s.stir) {
            const {x,z,r,sign}=s.orbit,span=1.65*r+.024;
            flow.spin(x,z,span,3*sign*dt*s.stir/span);
         }
         // When stirring, most of the momentum stays in the circulating
         // air. A full-strength tangential jet would blow the tracers away.
         const jet=s.orbit ? .14 : 1;
         flow.push(s.x,s.z,jet*2.4*dt*s.vx,jet*2.4*dt*s.vz);
         puffs.push({x:s.x,z:s.z,dx:s.vx/v,dz:s.vz/v,source:s.id,
            spread:s.spread??.3,r:0,limit:reach,power:jet*v*dt*speed/thickness});
      }
      let total=0;
      const count=puffs.length;
      for(let i=0;i<count;i++) {
         const p=puffs[i];
         const next=p.r+speed*dt;
         if(next>=p.limit)continue;
         if(peak>still) {
            // Turn in the local crosswind about the current front, keeping
            // its position continuous as the direction changes.
            const x=p.x+p.r*p.dx,z=p.z+p.r*p.dz,[u,v]=air(x,z);
            const turn=dt*5*(v*p.dx-u*p.dz),inv=1/Math.sqrt(1+turn*turn);
            const dx=p.dx;
            p.dx=(dx-turn*p.dz)*inv;p.dz=(p.dz+turn*dx)*inv;
            p.x=x-p.r*p.dx;p.z=z-p.r*p.dz;
         }
         for(const b of shields) {
            if(b===p.blocker || b.id!=null && (b.id===p.source || b.id===p.blocker?.id))continue;
            const x=b.x-p.x,z=b.z-p.z,along=x*p.dx+z*p.dz;
            if(along<p.r || along>=next)continue;
            const offset=x*p.dz-z*p.dx;
            const cover=Math.max(0,Math.min(1,(.084-Math.abs(offset))/.038));
            const face=b.nx*p.dx+b.nz*p.dz;
            const blocked=p.power*.98*cover*b.area*(.08+.92*Math.abs(face));
            p.power-=blocked;
            // Split once. Secondary collisions only absorb, even between two
            // parallel palms. The two jets share part of the intercepted wind.
            if(p.blocker || blocked<.001)continue;
            const bias=Math.max(-.85,Math.min(.85,offset/.06-1.6*face*(b.nz*p.dx-b.nx*p.dz)));
            for(const side of [-1,1])puffs.push({
               x:p.x+along*p.dx-.02*side*p.dz,z:p.z+along*p.dz+.02*side*p.dx,
               dx:.8*p.dx-.6*side*p.dz,dz:.8*p.dz+.6*side*p.dx,
               source:p.source,blocker:b,r:next-along,limit:reach-along,
               power:blocked*.36*(1+side*bias)*(1-along/reach)
            });
         }
         if(p.power<.0001)continue;
         p.r=next;
         puffs[total++]=p;
      }
      for(let i=count;i<puffs.length;i++)puffs[total++]=puffs[i];
      puffs.length=total;
      if(!puffs.length && !peak)return;
      clock+=dt;
      while(clock>=tick) {
         clock-=tick;
         drift(shields);
      }
   }
   function sample(x,z) {
      let vx=0,vz=0;
      for(const p of puffs) {
         const u=x-p.x,v=z-p.z,d=u*p.dx+v*p.dz;
         if(d<0 || d>=p.limit || Math.abs(d-p.r)>=thickness)continue;
         const width=p.blocker ? .012+.19*d : .049+.05*p.spread+(.11+.17*p.spread)*d;
         const cross=(u*p.dz-v*p.dx)/width;
         if(Math.abs(cross)>=1)continue;
         const weight=.9*p.power*(1-d/p.limit)*(1-Math.abs(d-p.r)/thickness)*(1-cross*cross)**2;
         vx+=p.dx*weight;vz+=p.dz*weight;
      }
      if(peak>still) {
         const [u,v]=air(x,z);
         vx+=u;vz+=v;
      }
      return [vx,vz];
   }
   return {step,sample,puffs,clear,get peak(){return peak;}};
}
