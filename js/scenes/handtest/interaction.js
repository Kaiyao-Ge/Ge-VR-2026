import { distance, mix } from '../../render/core/cg.js';
import { HANDS } from './judge.js';

// During the return trip the hand draws an arc in air, with physical effects disabled.
// Never interpolate across a lost frame or apply impulses at wraparound.
export function play(loop,dt) {
   const {frames,duration,returnTime=.45}=loop;
   if(!loop.paused)loop.time=(loop.time+dt)%(duration+returnTime);
   const t=loop.time, first=frames[0], last=frames.at(-1);
   let a,b,u;
   if(t>duration) {
      a=last;b=first;u=(t-duration)/returnTime;
   } else {
      let i=1;
      while(i<frames.length-1 && frames[i].t<t)i++;
      a=frames[i-1];b=frames[i];u=(t-a.t)/(b.t-a.t);
   }
   const pose=a.pose.map((p,i)=>mix(p,b.pose[i],u));
   if(t>duration)for(const p of pose)p[1]+=(loop.lift??.053)*Math.sin(u*Math.PI);
   return {pose,active:!loop.paused && t<=duration,paused:loop.paused};
}

export function createDwell() {
   let aim;
   return (v,local,t,dt,action,skip)=> {
      if(!dt)aim=null;
      let hit;
      for(const side of HANDS) {
         const p=local[side]?.[9];
         if(!p || skip?.(side))continue;
         const b=v.buttons.find(({center:[x,y,z],width,disabled})=>!disabled &&
            Math.abs(p[0]-x)<width/2 && Math.abs(p[1]-y)<.023 && p[2]-z<.047 && p[2]-z>-.078);
         if(b) { hit={id:b.id,side,p};break; }
      }
      v.hover=null;
      if(!hit) { aim=null;return; }
      if(aim?.done && aim.side===hit.side && aim.id!==hit.id && distance(aim.p,hit.p)<.042)return;
      if(aim?.side!==hit.side || aim.id!==hit.id)aim={...hit,elapsed:0};
      else aim.elapsed+=Math.min(.05,dt);
      const destructive=['reset','clear'].includes(hit.id) || hit.id.startsWith('remove');
      const progress=Math.min(1,aim.elapsed/(destructive ? .68 : .32));
      v.hover={...hit,progress};
      if(!aim.done && progress>=1) {
         aim.done=true;
         action(hit.id,t);
      }
   };
}
