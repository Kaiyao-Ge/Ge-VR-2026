import { distance, mix } from '../../render/core/cg.js';
import { handAxes } from '../hands/shape.js';
import { PINCH_OFF } from '../walls/config.js';
import { landing } from './mini.js';
import { height, rim, inside } from './terrain.js';

const ground=(x,z)=>{
   const a=Math.atan2(x,z),r=Math.hypot(x,z);
   if(r<.029)return .11-.032*r/.029;
   if(Math.abs(x)<.009 && Math.abs(z-landing[2])<.013)return landing[1]-.016;
   return r<=rim(a)?height(a,r):0;
};

function floor(item,boat) {
   const {x,z,heading}=item;
   if(item!==boat)return ground(x,z)+.016;
   // Rest the keel on the bank, including the bow and stern on a slope.
   const dx=.028*Math.cos(heading),dz=-.028*Math.sin(heading);
   const mid=ground(x,z),end=Math.max(ground(x+dx,z+dz),ground(x-dx,z-dz));
   if(!mid && !end && inside(x,z))return 0;
   return Math.max(mid+.004,end+.003);
}

export function settle(item,boat,dt) {
   if(item.held || item===boat && item.y===0)return;
   const y=floor(item,boat);
   if(item.y===y)return;
   item.vy=(item.vy||0)-4*dt;
   item.y=Math.max(y,item.y+item.vy*dt);
   if(item.y===y)item.vy=0;
}

export const carrying=(v,side)=>v.boat.held?.side===side?v.boat:v.scout.held?.side===side?v.scout:null;

// The palm mesh is about .30 knuckle spans thick on either side of the joints.
function pad(side,pose) {
   const {w,top,width,normal}=handAxes(pose);
   const up=normal[1]*(side==='left'?1:-1);
   const p=mix(w,top,.60);
   p[1]+=.30*width*up;
   return {p,up};
}

// A recorded hand carries by the same rules. Its owner is 'loop0'... and
// `hand` is the side it was recorded with. A live hand can take an object
// from a recorded one, never the reverse.
export function carry(v,side,pose,old,point,pinch,hand=side) {
   const {boat,scout}=v,loop=hand!==side;
   const free=o=>!o.held || o.held.loop && !loop;
   const owner=loop?{side,loop}:{side};
   let item=carrying(v,side);
   if(!item && pinch) {
      if(free(scout) && distance(point,[scout.x,scout.y,scout.z])<.027)item=scout;
      else if(free(boat) && Math.abs(point[1]-boat.y-.06)<.078 &&
              Math.hypot(point[0]-boat.x,point[2]-boat.z)<.05)item=boat;
      if(item)item.held={...owner,kind:'pinch',dx:item.x-point[0],dy:item.y-point[1],dz:item.z-point[2]};
   } else if(!item && old) {
      const {p,up}=pad(hand,pose);
      if(up<.56)return;
      const prev=pad(hand,old);
      if(prev.up<.45 || p[1]<=prev.p[1])return;
      let best=Infinity;
      for(const o of [scout,boat]) {
         if(!free(o))continue;
         const bottom=o.y-(o===boat ? .004 : .016),d=Math.hypot(o.x-p[0],o.z-p[2]);
         // Require a small upward crossing so a grazing stroke can still push the hull.
         if(d<Math.min(best,.044) && prev.p[1]<bottom+.005 && p[1]>=bottom+.005) {
            item=o;best=d;
         }
      }
      if(item)item.held={...owner,kind:'palm',dx:item.x-p[0],dy:item===boat ? .004 : .016,dz:item.z-p[2]};
   }
   if(!item)return;
   const {kind,dx,dy,dz}=item.held;
   const palm=kind==='palm',support=palm && pad(hand,pose);
   const [x,y,z]=palm?support.p:point;
   if((palm?support.up<.32:distance(pose[4],pose[9])>PINCH_OFF+.005) ||
      Math.hypot(x+dx-item.x,z+dz-item.z)>.06) {
      item.held=null;
      return true;
   }
   item.x=x+dx;item.z=z+dz;item.vy=0;
   const rest=floor(item,boat);
   item.y=Math.max(rest,y+dy);
   if(palm && y+dy<rest-.009)item.held=null;
   return true;
}
