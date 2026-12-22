// Dimensions shared by the visible hand and contact models. Palm
// sections are [position along palm, half-width, half-thickness, cap slope].
import { add, cross, distance, mix, scale, subtract, norm } from '../../render/core/cg.js';

export const palmSections=[
   [-.016,.003,.003,-10],[-.012,.39,.205,-1],[.02,.46,.25],
   [.29,.55,.31],[.64,.685,.30],[.88,.69,.255],[.99,.65,.207,.5],
   [1.045,.49,.115,1],[1.055,.005,.005,10],
];
export const fingerWidths=[.208,.169,.177,.16,.147];
export const taper=[.8,1,.94,.84,.75];
const unit=v=>scale(v,1/(norm(v)||1));

export function handAxes(P) {
   const w=P[0], width=distance(P[6],P[21]), forward=unit(subtract(P[11],w));
   const across=unit(subtract(P[6],P[21])), normal=unit(cross(forward,across));
   return {w,width,forward,across,normal,top:mix(P[6],P[21],.5)};
}

export function handParts(pose,fullFingers=true) {
   const {w,top,width,normal,forward}=handAxes(pose);
   const across=cross(normal,forward), parts=[];
   function capsule(a,b,r,kind) {
      parts.push({a,b,r,kind});
   }
   // Transverse capsules fill the palm from its heel to the knuckles.
   const band=([t,x,y])=>{
      const p=mix(w,top,t), h=scale(across,width*(x-y));
      capsule(subtract(p,h),add(p,h),width*y,'palm');
   };
   for(let i=2;i<=6;i++) {
      if(i>2)band(mix(palmSections[i-1].slice(0,3),palmSections[i].slice(0,3),.5));
      band(palmSections[i]);
   }
   for(let f=0;f<5;f++) {
      const base=f*5+1, thick=width*fingerWidths[f];
      for(let j=f && !fullFingers?1:0;j<2;j++) {
         const a=pose[base+j], b=pose[base+j+1];
         capsule(a,b,thick*(taper[j+1]+taper[j+2])*.5,'finger');
      }
      const a=pose[base+2], b=pose[base+3], r=thick*taper[4];
      const delta=subtract(b,a), length=Math.hypot(...delta);
      // The last XR joint is near the end of the rounded cap, not its centre.
      const tip=add(b,scale(delta,-Math.min(.8,.75*r/(length||1))));
      capsule(a,tip,r,'tip');
   }
   return parts;
}
