import { clamp, distance, dot, subtract, mMultiply, mTransform, mTranslate, mix, mInverse } from '../../render/core/cg.js';
import { frame } from '../miniature/mapping.js';
import { board, hull, lookout, pilot, ride, scale, rail } from './mini.js';
import { paddle, rowTake } from './rowing.js';
import { afloat, dock, sail, spin } from './world.js';
import { carry, carrying, settle } from './carry.js';
import { contact } from './contact.js';
import { outerBank } from './terrain.js';
import { garden } from './garden.js';
import { hub } from './seeds.js';
import { createWind } from '../../physics/wind.js';
import { HANDS, bodyOf, fromBody, toBody } from '../handtest/judge.js';
import { handAxes, handParts } from '../hands/shape.js';
import { createDwell, play } from '../handtest/interaction.js';
import { PINCH_ON, PINCH_OFF } from '../walls/config.js';

export const panel={center:[0,.296,-.04],width:.466,height:.167};
export const miniPanel={center:[-.178,.404,.039],width:.312,height:.112};
const maxLoops=4,views=['table','shore','boat'];
// Measure incoming air around the tower. The centre itself is solid, and a
// side-on gust can catch the tips while missing the axle.
const radius=hub[2],millRim=[[radius,0],[-radius,0],[0,radius],[0,-radius]];
function buttons(v) {
   const {center,width}=v.mini?miniPanel:panel;
   const row=(entries,y)=>{
      const w=(width-.012)/entries.reduce((n,b)=>n+(b[4]||1),0);
      let x=center[0]-width/2+.006;
      return entries.map(([id,label,active,disabled,n=1])=>{
         x+=n*w;
         return {id,label,active,disabled,width:w*n-.004,center:[x-n*w/2,y,center[2]]};
      });
   };
   const nav=(id,label)=>[id,label,v.mode===id,v.mode===id,1.6];
   const shore=nav('shore','Shore'),boat=nav('boat','Board');
   if(v.mini)return row([shore,nav('table','Table'),v.mode==='boat'?
      ['keep','Keep row',v.ready,!v.ready,1.6]:boat],center[1]+.036);
   const list=[['keep','Keep',v.ready,!v.ready,1.55]];
   for(let i=0;i<maxLoops;i++) {
      const l=v.loops[i];
      list.push(['select'+i,(l?.paused?'Ⅱ ':'')+(i+1),!!l && v.selected===i,!l]);
   }
   list.push(['dock','Dock',false,false,1.12],['reset','Reset',false,false,1.25]);
   const i=v.selected,l=v.loops[i];
   const actions=l ? [
      ['pause'+i,l.paused?'Play':'Pause',false,false,1.45],
      ['speed'+i,l.rate+'×',false,false,1.2],
      ['remove'+i,'Del '+(i+1),false,false,1.35]
   ] : [['title','Mini view',false,true,4]];
   return [...row(list,.292),...row([shore,...actions,boat],.35)];
}

// Use the more horizontal of the two palm axes at pickup. Keep that axis
// throughout the grab, including when the thumb and index finger touch.
function pickup(side,pose,point,ghosts) {
   let index=-1,best=.046;
   for(let i=0;i<ghosts.length;i++) {
      if(ghosts[i].aboard)continue;
      const d=distance(point,ghosts[i].pose[0]);
      if(d<best) { index=i;best=d; }
   }
   if(index<0)return;
   const axes=handAxes(pose),{forward,across}=axes;
   const axis=Math.abs(forward[1])<Math.abs(across[1])?'forward':'across';
   const p=axes[axis];
   return {side,index,point,axis,yaw:Math.atan2(p[0],p[2])};
}

function moveLoop(l,e,point,pose) {
   const axis=handAxes(pose)[e.axis];
   const yaw=Math.abs(axis[1])<.94?Math.atan2(axis[0],axis[2]):e.yaw;
   // The delta acts about the pinch, not the table centre. The original
   // joints never change, and the same transform drives the mesh and forces.
   const delta=mMultiply(frame(point,yaw-e.yaw),mTranslate(e.point.map(x=>-x)));
   l.placement=l.placement?mMultiply(delta,l.placement):delta;
   l.air=null;
   e.point=point;e.yaw=yaw;
}

function contacts(touches,pose,old,size,boatFrame) {
   for(const i of [4,9,14,19,24,11]) {
      if(boatFrame && Math.abs(pose[i][2])<rail)continue;
      const point=boatFrame?mTransform(boatFrame,pose[i]):pose[i];
      const [x,y,z]=point,r=(i===11?.025:.009)*size;
      if(y<-.03 || y>.12)continue;
      const prev=!old?point:boatFrame?mTransform(boatFrame,old[i]):old[i];
      const d=distance(point,prev),gain=Math.min(1,.012*size/(d||1));
      touches.push({x,y,z,r,mini:size<1,previousY:prev[1],travel:d*gain,dx:(x-prev[0])*gain,dz:(z-prev[2])*gain});
   }
}

// Filter over elapsed time, not frame count. Fingers contribute to both the
// centre of pressure and the area presented to the flow.
function palm(id,pose,t,s) {
   const {normal:n,w,top,across,width}=handAxes(pose);
   const fingers=[9,14,19,24].map(i=>pose[i]);
   const centre=w.map((x,k)=>.28*x+.44*top[k]+.07*fingers.reduce((sum,p)=>sum+p[k],0));
   const [x,y,z]=centre;
   const reach=fingers.reduce((sum,p)=>sum+distance(p,w),0)/(4*distance(w,pose[11]));
   // Project onto the knuckle row to separate finger spread from finger length.
   const span=Math.abs(dot(subtract(pose[9],pose[24]),across))/width;
   const spread=clamp((span-1.12)/.76)*clamp((reach-1.3)/.4);
   const inRange=clamp((.205-y)/.068)*clamp((y+.06)/.06)*clamp((.365-Math.hypot(x,z))/.07);
   const area=inRange*(.36+.64*clamp((reach-.9)/.82)),solid=1-.52*spread;
   const p={id,x,z,area:area*solid,spread,nx:n[0],nz:n[2]};
   if(!s)return p;
   const trace=s.trace;
   trace.push({t,pose,x,z});
   while(trace.length>2 && t-trace[0].t>.072)trace.shift();
   const start=trace[0],dt=t-start.t;
   const dx=x-start.x,dz=z-start.z,d=Math.hypot(dx,dz);
   const speed=dt>=.028?d/dt:0;
   const face=Math.abs(n[0]*dx+n[2]*dz)/(d||1);
   // Keep the original sweep threshold even when spread fingers leak air.
   const sweep=area*(.19+.81*face)*clamp((speed-.055)/.09)*Math.min(speed,1.1);
   p.blowing=sweep>=.04;
   p.stir=Math.min(speed,1.1)*Math.sqrt(p.area);
   const power=sweep*solid*(1.24-.22*spread);
   p.vx=power*dx/(d||1);p.vz=power*dz/(d||1);
   return p;
}

const placed=(l,pose)=>l.placement?pose.map(p=>mTransform(l.placement,p)):pose;

// Keep the approach with the lift. A replay picks an object up only by
// crossing its base from below, as the live palm did.
const approach=(path,t)=>(path||[]).filter(f=>t-f.t<.35).map(({t,pose})=>({t,pose}));
const mine=o=>o.held && !o.held.loop;

// Look backwards from the current palm for a single turn. Signed polygon
// area rejects a straight stroke followed by its return. The centroid and
// equivalent radius locate the air being stirred, even on an elliptical path.
function circulation(s,p) {
   const path=s.path??=[],f=s.trace.at(-1);
   path.push(f);
   while(f.t-path[0].t>2.4)path.shift();
   if(p.stir<.04)return;
   let area=0,x=0,z=0,length=0,best;
   for(let i=path.length-2;i>=0;i--) {
      const a=path[i],b=path[i+1];
      const u=a.x-f.x,v=a.z-f.z,w=b.x-f.x,h=b.z-f.z;
      const cross=u*h-v*w;
      area+=cross;x+=(u+w)*cross;z+=(v+h)*cross;
      length+=Math.sqrt((u-w)**2+(v-h)**2);
      if(length>1.35)break;
      if(f.t-a.t<.22 || length<.17)continue;
      const gap=Math.sqrt(u*u+v*v),r=Math.sqrt(Math.abs(area)/(2*Math.PI));
      if(r<.032 || gap>1.2*r)continue;
      const round=2*Math.PI*Math.abs(area)/(length+gap)**2;
      if(round<.56)continue;
      const score=round-.42*gap/r;
      if(!best || score>best.score)
         best={x:f.x+x/(3*area),z:f.z+z/(3*area),r,sign:Math.sign(area),score,gap,i};
   }
   return best;
}

// A fast turn may move more than 4 cm per frame. Still reject a sudden
// displacement that the preceding palm motion cannot account for.
function continuesTurn(s,pose,t) {
   const a=s.trace.at(-2),b=s.trace.at(-1);
   if(!s.orbit || !a || t-b.t>.04 || distance(pose[4],pose[9])<PINCH_ON+.005)return false;
   const ratio=(t-b.t)/(b.t-a.t);
   return [0,6,11,21].every(i=>distance(b.pose[i],pose[i])<.075 &&
      distance(b.pose[i].map((v,k)=>v+ratio*(v-a.pose[i][k])),pose[i])<.035);
}

// A whole 80 ms stroke at 2× can fall between display frames. Only count
// the part of each recorded interval traversed since the last display.
function strokeIntervals(l,before,apply) {
   function visit(from,to) {
      if(to<=from)return;
      for(let j=1;j<l.frames.length && l.frames[j-1].t<to;j++) {
         const a=l.frames[j-1].t,b=l.frames[j].t;
         const overlap=Math.min(to,b)-Math.max(from,a);
         if(overlap>0)apply(j,overlap,b-a);
      }
   }
   // A fast circle can cross its short join in one display frame.
   if(l.time<before) { visit(before,l.duration);before=0; }
   visit(before,Math.min(l.duration,l.time));
}

export function createLab() {
   const wind=createWind((x,z)=>x*x+z*z>.022**2); // tower footprint, not the whole island
   const v={mode:'table',...garden(),loops:[],selected:0,wind,boat:dock(),scout:lookout(),frozen:{},mill:{speed:0,angle:0}};
   const controls=createDwell();
   let states={},previous,recent,eye,yaw,menuEye,menuYaw;
   // Keep the small menu still and within reach when the rider turns or
   // steps away. Re-anchor only outside the working area.
   function placeMenu() {
      menuEye=eye;menuYaw=yaw;
      v.menu=v.mini?mMultiply(frame(eye,yaw),mTranslate(0,-.285,-.43)):null;
   }
   function action(id) {
      v.event=id;
      if(views.includes(id)) {
         // Snapshot table hands once. The same physical hands are free at miniature scale.
         if(!v.mini)for(const side of HANDS) {
            const pose=v.live[side];
            if(!pose || v.hover?.side===side || v.edit?.side===side)continue;
            const item=carrying(v,side);
            if(!item && !pose.some(([x,y,z])=>y>-.06 && y<.32 && Math.hypot(x,z)<.36))continue;
            if(item)carry(v,side,pose,null,mix(pose[4],pose[9],.5),false);
            v.frozen[side]={pose,paused:true,fixedParts:handParts(pose)};
         }
         if(id==='table')for(const side of HANDS) {
            const pose=v.live[side],fixed=v.frozen[side]?.pose;
            if(!pose || !fixed || [0,4,9].some(i=>distance(pose[i],fixed[i])>.035))delete v.frozen[side];
         }
         for(const side of HANDS)interrupt(side);
         v.mode=id;recent=null;v.hover=null;
         if(id==='table') { v.mini=null;v.frozen={}; }
         else board(v,eye,yaw);
         placeMenu();
      }
      if(id==='keep') {
         const {side,frames,orbit,aboard=false,carry:lifting=false}=recent,start=frames[0].t,end=frames.at(-1).t;
         v.selected=v.loops.length;
         // A carrying hand returns underneath, without arcing up through what it lifted.
         v.loops.push({side,aboard,orbit,carry:lifting,lift:orbit || lifting ? 0 : aboard ? .006 : undefined,
            returnTime:orbit ? .06 : undefined,
            frames:frames.map(f=>({t:f.t-start,pose:f.pose})),
            duration:end-start,time:0,rate:1,paused:false});
         v.kept={side,start,end,aboard,orbit:!!orbit,flick:!!recent.flick,carry:lifting};
         v.event='loop';recent=null;
      }
      if(id==='reset') {
         Object.assign(v,garden());v.scout=lookout();
         recent=null;states={};v.edit=null;v.loops=[];v.selected=0;wind.clear();v.mill={speed:0,angle:0};
      }
      if(id==='dock'||id==='reset')v.boat=dock();
      if(id.startsWith('select'))v.selected=+id.at(-1);
      if(id.startsWith('remove')) {
         const i=v.selected;
         // The removed hand lets go. Later hands keep what they hold under their new numbers.
         for(const o of [v.boat,v.scout])if(o.held?.loop) {
            const k=+o.held.side.slice(4);
            if(k===i)o.held=null;
            else if(k>i)o.held.side='loop'+(k-1);
         }
         v.loops.splice(i,1);
         v.ghosts.splice(i,1);
         if(v.edit?.index===i)v.edit=null;
         if(v.edit?.index>i)v.edit.index--;
         v.selected=Math.max(0,i-1);
      }
      if(id.startsWith('pause')) {
         const l=v.loops[v.selected];
         l.paused=!l.paused;
      }
      if(id.startsWith('speed')) {
         const l=v.loops[v.selected];
         l.rate=l.rate===1 ? 2 : l.rate===2 ? .3 : 1;
      }
   }
   function interrupt(id) {
      delete states[id];
      const item=carrying(v,id);
      if(item && !v.frozen[id])item.held=null;
      if(v.edit?.side===id)v.edit=null;
      if(v.control?.side===id)v.control=null;
   }
   // Recorded hands lift and carry by the live rules. Only a playing take
   // picks up. A paused or moved hand keeps what it holds; the silent
   // return lets go.
   function hold(id,l,g,old,editing) {
      const item=carrying(v,id);
      if(!item && (editing || !g.active))return;
      if(item && !editing && !g.active && !g.paused) { item.held=null;return; }
      const pose=g.pose;
      carry(v,id,pose,g.active?old:null,mix(pose[4],pose[9],.5),distance(pose[4],pose[9])<PINCH_ON+.005,l.side);
   }
   // Keep a short lead-in from the velocity filter. Outside the bank a
   // retreating hand cannot blow across the water, so ignore that return.
   function remember(s,p,movingTip) {
      const f=s.trace.at(-1);
      const o=p.orbit;
      // Pulling the hand away after setting something down brushes the hull
      // or fans the air. Do not let that replace the carry just recorded.
      const settling=recent?.carry && f.t-recent.frames.at(-1).t<.8;
      if(o && o.score>.62 && o.gap<Math.min(.045,.5*o.r)) {
         if(!recent?.orbit || f.t-recent.frames.at(-1).t>.8 || o.score>recent.orbit.score)
            recent={side:p.id,orbit:o,frames:s.path.slice(o.i)};
         s.sweep=null;
         return;
      }
      // A fingertip can flick a blade while the wrist barely moves. Keep
      // a short lead-in and follow-through, never an instruction to hit.
      if(recent?.flick && recent.side===p.id && recent.frames.at(-1)===s.path.at(-2)
         && f.t-recent.flick<.10)recent.frames.push(f);
      if(movingTip && !recent?.orbit && !settling && (!recent?.flick || f.t-recent.flick>.15)) {
         const frames=s.path.filter(a=>f.t-a.t<.18),a=frames[0];
         if(frames.length>=3 && distance(a.pose[0],f.pose[0])<.04 &&
            [4,9,14,19,24].some(i=>distance(a.pose[i],f.pose[i])>.012))
            recent={side:p.id,frames,flick:f.t};
      }
      const outward=Math.hypot(p.x,p.z)>outerBank(Math.atan2(p.x,p.z)) && p.x*p.vx+p.z*p.vz>0;
      const blowing=p.blowing;
      if(!s.sweep) {
         if(outward || !blowing)return;
         s.sweep=s.trace.slice();
         s.end=s.sweep.length-1;
         return;
      }
      const a=s.sweep[0],b=s.sweep[s.end];
      const d=Math.hypot(f.x-a.x,f.z-a.z),best=Math.hypot(b.x-a.x,b.z-a.z);
      if(!outward && f.t-a.t<2.4 && d>best-.012 && f.t-b.t<.16) {
         if(blowing && d>best+.003)s.end=s.sweep.length;
         s.sweep.push(f);
         return;
      }
      // Preserve a complete turn through the short reach up to Keep. A
      // deliberate new sweep can still replace it before it expires.
      if(best>=.05 && (!recent?.flick || a.t>recent.flick+.5) &&
         (!recent?.carry || a.t>recent.frames.at(-1).t+.5) &&
         (!recent?.orbit || best>=.09 && b.t-a.t>=.18 && a.t-recent.frames.at(-1).t>.5))
         recent={side:p.id,frames:s.sweep.slice(0,s.end+1)};
      s.sweep=null;
   }
   function step({t,head,hands}) {
      // Looking straight down at the controls loses horizontal heading only.
      const here=bodyOf(head);
      const vertical=v.body && head?.o?.every(Number.isFinite) && head.d?.every(Number.isFinite)
         && Math.abs(head.d[1])>.99;
      if(!v.body && here)v.body={f:here.f,o:fromBody(here,[0,-.285,-.43])};
      const elapsed=t>previous?t-previous:0;
      const dt=(here || vertical) && elapsed<=.15?elapsed:0;
      previous=here || vertical?t:undefined;
      v.live={};v.event=null;v.kept=undefined;v.contacts=[];
      if(!dt) {
         for(const side of HANDS)interrupt(side);
         for(const l of v.loops)l.motion=null;
         wind.clear();v.hover=null;
      }
      if(recent && v.hover?.id!=='keep' && t-recent.frames.at(-1).t>6)recent=null;
      v.ready=!!recent && v.loops.length<maxLoops;
      if(!here && !vertical)return v;
      eye=toBody(v.body,head.o);
      if(here) {
         const [x,z]=here.f,[u,w]=v.body.f;
         yaw=Math.atan2(w*x-u*z,u*x+w*z);
      }
      v.yaw=yaw;
      v.pitch=Math.atan2(head.d[1],Math.hypot(head.d[0],head.d[2]));
      for(const side of HANDS) {
         const j=hands[side]?.joints;
         if(j && distance(j[0],j[11])>.033 && distance(j[6],j[21])>.022)
            v.live[side]=j.map(p=>toBody(v.body,p));
      }
      v.buttons=buttons(v);
      const busy=side=>(!v.mini && !!carrying(v,side)) || side===v.edit?.side || side===v.control?.side;
      let pointers=v.live;
      if(v.mini) {
         if(distance(menuEye,eye)>.22 || Math.cos(yaw-menuYaw)<.4)placeMenu();
         const inv=mInverse(v.menu);
         pointers={};
         for(const side of HANDS)if(v.live[side])
            pointers[side]={9:mTransform(inv,v.live[side][9])};
      }
      // A slow frame should not trap a rider. Only the small panel tolerates
      // these gaps. Dwell still checks the hand and credits at most 50 ms.
      controls(v,pointers,t,v.mini && elapsed<=.30?elapsed:dt,action,busy);
      const sources=[],shields=[],touches=[],parts=[],small=[];
      function collide(id,state,pose,old) {
         const hand=state.fixedParts||handParts(pose);
         parts.push(...hand);
         const prior=old && state.parts;
         state.parts=hand;
         if(!dt)return false;
         v.water.displace(hand,prior);
         const owner=v.boat.held?.side;
         const holding=owner && (id===owner || state===v.frozen[owner]);
         const {hit,near,movingTip}=contact(hand,prior,dt,v.mill,holding?null:v.boat);
         const touched=hit.blade!==undefined || hit.body || hit.sail!==undefined;
         if(touched)v.contacts.push({id,...hit,paused:state.paused});
         state.near=touched?1:near;
         return movingTip;
      }
      function support(id,s,pose,old) {
         shields.push(palm(id,pose));
         contacts(touches,pose,old,1);
         collide(id,s,pose,old);
      }
      ride(v,eye);
      const boatFrame=hull(v.boat),stroke={x:0,z:0,turn:0};
      const toDeck=v.mode==='boat' && mMultiply(mInverse(boatFrame),v.mini.toMini);
      function dip(pose,previous,deck) {
         contacts(touches,pose,previous,scale,deck && boatFrame);
         const shape=joints=>handParts(deck?joints.map(p=>mTransform(boatFrame,p)):joints);
         const now=shape(pose),old=previous && shape(previous);
         if(deck) {
            // Exclude the deck using the same capsule indices at both times.
            const across=p=>(p[0]-boatFrame[12])*boatFrame[8]+(p[2]-boatFrame[14])*boatFrame[10];
            const mask=now.map(p=>Math.abs(across(p.a)+across(p.b))>=2*rail);
            small.push({now:now.filter((p,i)=>mask[i]),old:old?.filter((p,i)=>mask[i])});
         } else small.push({now,old});
         return now;
      }
      v.wet=[];
      for(const [side,s] of Object.entries(v.frozen))support('fixed-'+side,s,s.pose,null);
      for(const side of HANDS) {
         const pose=v.live[side],old=states[side]?.pose;
         if(views.includes(v.event))continue;
         if(!pose || v.hover?.side===side) { interrupt(side);continue; }
         if(old && [0,6,11,21].some(i=>distance(old[i],pose[i])>Math.min(.06,.024+1.5*dt))
            && !continuesTurn(states[side],pose,t)) {
            interrupt(side);continue;
         }
         const s=states[side]??={trace:[]};
         s.pose=pose;
         if(v.mini) {
            if(v.mode==='boat')pilot(v,side,pose);
            if(busy(side)) { s.row=null;continue; }
            // Transform both samples with the SAME camera and boat. A
            // turning seat must not drag a stationary hand through water.
            const transform=toDeck||v.mini.toMini;
            const local=pose.map(p=>mTransform(transform,p));
            const last=old?.map(p=>mTransform(transform,p));
            parts.push(...dip(local,last,toDeck));
            if(toDeck && afloat(v.boat)) {
               const wet=paddle(local,last,boatFrame,v.water,dt,stroke);
               if(wet)v.wet.push(side);
               if(v.hover?.id==='keep' || v.loops.length>=maxLoops)s.row=null;
               else {
                  const frames=rowTake(s,local,t,wet);
                  if(frames)recent={side,frames,aboard:true};
               }
            }
            continue;
         }
         const gap=distance(pose[4],pose[9]);
         if(v.edit?.side===side && gap>PINCH_OFF+.005) { interrupt(side);continue; }
         const point=mix(pose[4],pose[9],.5);
         const pinch=gap<PINCH_ON+.005,held=carrying(v,side);
         if(!v.edit && !held && pinch) {
            v.edit=pickup(side,pose,point,v.ghosts||[]);
            if(v.edit) { v.event='edit';v.selected=v.edit.index; }
         }
         if(v.edit?.side===side || carry(v,side,pose,old,point,pinch)) {
            const path=s.path;
            s.trace.length=0;s.sweep=s.path=s.orbit=null;
            if(v.edit?.side===side)moveLoop(v.loops[v.edit.index],v.edit,point,pose);
            else {
               // Record the whole carry, from the approach to letting go, as a take for Keep.
               if(!held) { v.event='grab';s.take=approach(path,t); }
               s.take?.push({t,pose});
               if(s.take && t-s.take[0].t>12)s.take=null;
               if(carrying(v,side))support(side,s,pose,old);
               else {
                  const frames=s.take;
                  s.take=null;
                  if(frames?.length>=3 && frames.at(-1).t-frames[0].t>=.25 &&
                     v.hover?.id!=='keep' && v.loops.length<maxLoops)recent={side,frames,carry:true};
               }
            }
            continue;
         }
         contacts(touches,pose,old,1);
         const p=palm(side,pose,t,s);
         p.orbit=s.orbit=circulation(s,p);
         sources.push(p);shields.push(p);
         const movingTip=collide(side,s,pose,old);
         if(v.hover?.id==='keep' || v.loops.length>=maxLoops)s.sweep=null;
         else remember(s,p,movingTip);
      }
      settle(v.boat,v.boat,dt);
      settle(v.scout,v.boat,dt);
      const sailing=afloat(v.boat);
      v.ghosts=[];
      for(const [i,l] of v.loops.entries()) {
         const before=l.time,editing=v.edit?.index===i || (l.aboard && !sailing),g=play(l,editing?0:dt*l.rate);
         g.pose=placed(l,g.pose);
         if(editing)g.active=false;
         v.ghosts.push(g);
         const id='loop'+i;
         if(!l.aboard)hold(id,l,g,l.time<before?null:l.motion,editing);
         if(!g.active || l.time<before)l.motion=null;
         g.aboard=l.aboard;
         if(!dt || editing || g.paused)l.glow=0;
         if(editing)continue;
         if(l.aboard) {
            strokeIntervals(l,before,(j,overlap,span)=>
               paddle(l.frames[j].pose,l.frames[j-1].pose,boatFrame,v.water,span,stroke,overlap/span));
         } else if(g.paused)shields.push(palm(id,g.pose));
         else {
            if(!l.air) {
               const s={trace:[]};
               l.air=l.frames.map(f=>palm(id,placed(l,f.pose),f.t,s));
               l.spin=l.orbit;
               if(l.orbit && l.placement) {
                  const [x,,z]=mTransform(l.placement,[l.orbit.x,0,l.orbit.z]);
                  l.spin={...l.orbit,x,z};
               }
            }
            let speed=0;
            strokeIntervals(l,before,(j,overlap)=>{
               const p=l.air[j],portion=overlap/dt;
               sources.push({id,x:p.x,z:p.z,spread:p.spread,vx:p.vx*portion,vz:p.vz*portion,
                  orbit:l.spin,stir:p.stir*portion});
               speed+=Math.hypot(p.vx,p.vz)*portion;
            });
            // Fade at the last wind-producing pose, never show the return arc.
            l.glow=Math.max((l.glow||0)*Math.exp(-9*dt),clamp(Math.sqrt(4*speed)));
            if(speed)l.skyPose=g.active?g.pose:placed(l,l.frames.at(-1).pose);
         }
         if(!l.aboard) {
            if(g.active || g.paused)collide(id,l,g.pose,l.motion);
            // Lower the translucent hand as it approaches a solid object.
            // Fade at the last physical pose, never on the silent return.
            if(v.mini && (g.active || g.paused) && l.near>0) {
               l.skyPose=g.pose;l.glow=Math.max(l.glow,.85*l.near);
            }
            if(l.glow>.05) { g.skyPose=l.skyPose;g.glow=l.glow;g.near=l.near||0; }
         }
         if(g.active) {
            if(l.aboard && v.mini)dip(g.pose,l.motion,true);
            else contacts(touches,g.pose,l.motion,l.aboard?scale:1,l.aboard && boatFrame);
            l.motion=g.pose;
         }
      }
      v.wind.step(dt,sources,shields);
      if(v.control?.id!=='helm')v.boat.rudder*=Math.exp(-12*dt);
      v.updateGarden(dt,v.wind,touches,sailing?v.boat:null,small);
      v.drift=v.current.sample(v.boat.x,v.boat.z);
      v.stroke=stroke;
      v.sailWind=sail(v.boat,dt,v.wind,v.drift,stroke,v.contacts);
      ride(v,eye);
      const moved=hull(v.boat);
      for(const g of v.ghosts)if(g.aboard)g.pose=g.pose.map(p=>mTransform(moved,p));
      v.eye=v.mini?mTransform(v.mini.toMini,eye):eye;
      v.grab=v.boat.held?.side;v.ready=!!recent && v.loops.length<maxLoops;
      let u=0,w=0;
      for(const [x,z] of millRim) {
         const [dx,dz]=wind.sample(x,z);
         u+=dx;w+=dz;
      }
      v.millWind=[u/4,w/4];
      spin(v.mill,dt,v.millWind,v.contacts);
      for(const g of v.ghosts)if(g.aboard && (g.active || g.paused))parts.push(...handParts(g.pose));
      v.seedHits=v.cloud.advance(dt,v.mill,v.wind,parts);
      v.buttons=buttons(v);
      v.hint=v.mode==='shore'?
         mine(v.scout)?'Look down  ·  Table to take over':
         v.boat.held?'Board to ride the lifted boat':'Brush the grass or touch the water':
         v.mode==='boat'?!sailing?'Return to Table to move the boat':
         v.control?.id==='helm'?'Move sideways to steer':
         v.control?'Pull to open the sail  ·  Push to reef':
         v.ready?'Keep row to loop your '+recent.side+' hand':
         v.wet.length?'Pull back, then lift out of the water':
         v.loops.length>=maxLoops?'All four hands in use  ·  Del on Table':'Paddle beside the boat  ·  Red steers':
         v.edit?'Move or turn your wrist  ·  Release to place':
         mine(v.scout)?'Shore to look down  ·  Lower to place':
         mine(v.boat)?'Board to ride  ·  Lower to place':
         v.hover?.id?.startsWith('remove')?'Hold to delete hand '+(+v.hover.id.at(-1)+1):
         v.hover?.id?.startsWith('speed')?'Change speed of hand '+(v.selected+1):
         v.ready && recent.orbit?'Circle ready  ·  Hold Keep to loop it':
         v.ready && recent.flick?'Flick ready  ·  Hold Keep to loop it':
         v.ready && recent.carry?'Carry ready  ·  Hold Keep to loop it':
         v.ready?'Hold Keep to loop your '+recent.side+' hand':
         v.loops[v.selected]?.aboard?'Select a number  ·  Rowing hands follow the boat':
         v.loops[v.selected]?.paused?'Block wind or boats  ·  Pinch a wrist to move':
         v.loops.length?'Select a number or pinch a wrist to move it':'Fan the mill  ·  Lift the boat or scout';
      return v;
   }
   return {step};
}
