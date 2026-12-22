import { clamp, distance, mInverse, mTransform, mix } from '../../render/core/cg.js';
import { Mapping, frame } from '../miniature/mapping.js';
import { PINCH_ON, PINCH_OFF } from '../walls/config.js';
import { shore } from './terrain.js';

export const scale=1/40, landing=[0,.018,shore(0)+.008];
export const lookout=()=>({x:landing[0],y:landing[1],z:landing[2]});
export const seat=[-.020,.013,0];
export const rail=.008;
export const hull=b=>frame([b.x,b.y,b.z],b.heading);
export const handles=b=>({
   helm:[-.010,.006,.004+.0035*b.rudder],
   sheet:[-.006-.005*b.trim,.0055,-.004]
});

// Map the actual eye, including a seated player, to the lookout or the stern.
// Anchor once. Head motion and both hands keep the same scale and orientation.
export function board(v,eye,yaw) {
   const m=v.mini=new Mapping(scale);
   m.body={p:eye,yaw};
   ride(v,eye);
}

export function ride(v,eye) {
   if(v.mode==='shore') {
      const {x,y,z}=v.scout;
      const p=v.mini.stand.p;
      if(x!==p[0] || y!==p[1] || z!==p[2])v.mini.setStand([x,y,z],0);
      return;
   }
   if(v.mode!=='boat')return;
   const p=mTransform(hull(v.boat),seat),m=v.mini;
   // A deep crouch after boarding would put the viewer inside the deck.
   p[1]=Math.max(p[1],v.boat.y+.006-(eye[1]-m.body.p[1])*scale);
   // The bow is +X and the viewer faces -Z. Keep head and hand offsets in the seat frame.
   m.setStand(p,v.boat.heading-Math.PI/2);
}

// Pinching near either grip takes it. Measure a pull relative to the pickup
// point in the hull, so the first frame and boat translation add no input.
export function pilot(v,side,pose) {
   const b=v.boat,held=v.control;
   if(held && held.side!==side)return;
   const gap=distance(pose[4],pose[9]);
   if(held && gap>PINCH_OFF+.005) { v.control=null;return; }
   if(!held && gap>PINCH_ON+.005)return;
   const pinch=mTransform(v.mini.toMini,mix(pose[4],pose[9],.5));
   const p=mTransform(mInverse(hull(b)),pinch);
   if(!held) {
      const {helm,sheet}=handles(b),a=distance(helm,p),d=distance(sheet,p);
      if(Math.min(a,d)>.0048)return;
      const id=a<d?'helm':'sheet';
      v.control={side,id,p,initial:id==='helm'?b.rudder:b.trim};
      v.event=id;
   } else if(held.id==='helm')b.rudder=clamp(held.initial+(p[2]-held.p[2])/.0035,-1,1);
   else b.trim=clamp(held.initial-(p[0]-held.p[0])/.005);
}
