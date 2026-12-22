import { clamp, distance, mix } from '../../render/core/cg.js';
import { hub, bladeOffset } from './seeds.js';
import { rail } from './mini.js';

// In the rotor frame the other three arms are quarter turns of the first.
function blade(x,y,z,r,angle) {
   const c=Math.cos(angle),s=Math.sin(angle);
   let u=c*x+s*y,v=c*y-s*x;
   const depth=r*r-Math.max(0,Math.abs(z)-.002)**2;
   for(let i=0;i<4;i++) {
      if(Math.max(0,Math.abs(u-.007)-.006)**2+Math.max(0,Math.abs(v-.037)-.020)**2<=depth ||
         Math.max(0,Math.abs(u)-.0018)**2+Math.max(0,Math.abs(v-.029)-.028)**2<=depth)return true;
      const t=u;u=v;v=-t;
   }
   return false;
}

// Same two triangular sheets as the mesh, including reefing and billow.
export const span=(b,side)=>(.25+.75*b.trim)*(side>0?.030:.033);
export const rise=side=>side>0?.042:.052;
export const bulge=(b,u,v)=>b.belly*.032*u*(1-u-v);

// Sample along the hand capsules and across short sweeps. Resolve a contact
// once per hand, regardless of how many overlapping knuckles reached it.
export function contact(parts,old,dt,mill,boat) {
   const hit={},c=boat && Math.cos(boat.heading),s=boat && Math.sin(boat.heading);
   let gap=Infinity,deepest=0,turn=0,weight=0,movingTip=false;
   for(let i=0;i<parts.length;i++) {
      const {a,b,r}=parts[i],prior=old?.[i];
      const n=clamp(Math.ceil(distance(a,b)/(1.2*r)),1,10);
      for(let j=0;j<=n;j++) {
         const p=mix(a,b,j/n),q=prior?mix(prior.a,prior.b,j/n):p;
         const d=distance(p,q);
         // A single mis-tracked finger must not sweep across the entire lake.
         if(d>.08)continue;
         const dx=p[0]-q[0],dy=p[1]-q[1],dz=p[2]-q[2];
         const rotor=Math.max(Math.abs(p[2]-hub[2])-.002,
            Math.hypot(p[0]-hub[0],p[1]-hub[1])-.059)-r;
         const hull=boat?Math.max(Math.hypot(p[0]-boat.x,p[2]-boat.z)-.037,
            Math.abs(p[1]-boat.y-.046)-.05)-r:Infinity;
         gap=Math.min(gap,rotor,hull);
         if(rotor>d && hull>d)continue;
         const flick=parts[i].kind==='tip' && d>.035*dt;
         const spin=rotor<=d?mill.speed*dt:0;
         const steps=Math.max(1,Math.ceil((d+.057*Math.abs(spin))/.009));
         for(let k=0;k<=steps;k++) {
            const t=k/steps,X=q[0]+dx*t,Y=q[1]+dy*t,Z=q[2]+dz*t;
            if(rotor<=d) {
               const x=X-hub[0],y=Y-hub[1],rr=x*x+y*y;
               if(rr>.01**2 && blade(x,y,Z-hub[2],r,mill.angle+bladeOffset+spin*t)) {
                  // Fit one angular velocity to the whole contact patch.
                  turn+=x*dy-y*dx;
                  weight+=Math.max(.0006,rr);
                  movingTip||=flick;
               }
            }
            if(hull>d)continue;
            const x=(X-boat.x)*c-(Z-boat.z)*s,y=Y-boat.y,z=(X-boat.x)*s+(Z-boat.z)*c;
            // Point the reaction away from the hand, normal to the keel or mast.
            const end=clamp(x,-.028,.028)-x;
            const deck=Math.hypot(Math.max(0,Math.hypot(end,z)-rail),Math.max(0,Math.abs(y)-.004));
            const mast=Math.hypot(x,z,Math.max(0,Math.abs(y-.049)-.046))-.0011;
            const depth=r-Math.min(deck,mast);
            if(depth>0)movingTip||=flick;
            if(depth>deepest) {
               const u=deck<=mast?end:-x,len=Math.hypot(u,z)||1;
               const nx=(u*c-z*s)/len,nz=(-u*s-z*c)/len;
               hit.body={part:deck<=mast?'hull':'mast',nx,nz,speed:(nx*dx+nz*dz)/dt};
               deepest=depth;
            }
            const w=span(boat,x),h=rise(x),v=clamp((y-.031)/h),u=clamp((Math.abs(x)-.002)/w,0,1-v);
            const offset=z-bulge(boat,u,v);
            if((Math.abs(x)-.002-w*u)**2+(y-.031-h*v)**2+offset*offset<r*r) {
               movingTip||=flick;
               const push=clamp((s*dx+c*dz)/dt*6-Math.sign(offset)*(1-Math.abs(offset)/r),-1,1);
               if(Math.abs(push)>=Math.abs(hit.sail??0))hit.sail=push;
            }
         }
      }
   }
   if(weight)hit.blade=clamp(turn/(dt*weight),-18,18);
   return {hit,movingTip,near:clamp(1-(gap-.008)/.045)};
}
