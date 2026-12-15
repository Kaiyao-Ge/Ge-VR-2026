// Body-space clips. Only the reference is analysed off-line. The learner controls a single,
// continuous playhead, shared by both hands. Coordinates are metres, time is in sample frames.
import { add, clamp, cross, distance, dot, mix, norm, scale, subtract } from '../../render/core/cg.js';
import { HANDS, FPS, TOL, measure, measureFrame, poseError, packJoints, unpackFrames } from '../handtest/judge.js';

export const TAKE = 4 * FPS;
const radians = Math.PI / 180;
const chord = degrees => 2 * Math.SQRT2 * Math.sin(degrees * radians / 2);
const rotationUnit = chord(20);
const wideTurn = chord(150) / rotationUnit;
const turnTolerance = chord(TOL.palmDeg) / rotationUnit;
const settledProgress = .72;
const lerpHand = (a, b, u) => a.map((p, i) => mix(p, b[i], u));
const palmSize = j => distance(j[6], j[21]);
const valid = m => m && norm(m.n) > .99 && norm(m.d) > .99;

// A unit is roughly 5 cm, 20 degrees or 40% curl. Keep the whole palm basis so that
// rotations about the palm normal, and rotations in opposite directions, stay distinct.
function features(m, sides) {
   const result = {};
   for (const h of sides) {
      const { w, n, d, f } = m[h];
      result[h + 'W'] = scale(w, 20);
      result[h + 'R'] = scale([...n, ...d, ...cross(n, d)], 1 / rotationUnit);
      result[h + 'F'] = scale(f, 2.5);
   }
   return result;
}

// Resolve the palm basis into an axis and angle so a constant-axis arc stays one stroke.
export function turn(a,b) {
   let axis = [0,0,0];
   for (let i=0; i<9; i+=3) axis = add(axis,cross(a.slice(i,i+3),b.slice(i,i+3)));
   const sine = norm(axis), cosine = dot(a,b)-1/(rotationUnit*rotationUnit);
   return scale(axis,Math.atan2(sine,cosine)/(sine||1)/(20*radians));
}

function smooth(rows) {
   const keys = Object.keys(rows[0]);
   return rows.map((r,i) => {
      const window = rows.slice(Math.max(0,i-2), i+3);
      const out = {};
      for (const k of keys) out[k] = r[k].map((_,j) => window.reduce((n,x) => n+x[k][j],0) / window.length);
      return out;
   });
}

// Split on bends AND backtracking. A geometric simplification alone loses repeated strokes
// when both traversals lie on the same line.
function segments(rows) {
   const keys = Object.keys(rows[0]), parts = [];
   const moved = (i,j,limit=.18) => keys.some(k => distance(rows[i][k],rows[j][k]) > limit);
   let lo = 0, hi = rows.length-1;
   while (lo < hi && !moved(0,lo)) lo++;
   while (hi > lo && !moved(hi,rows.length-1)) hi--;
   const split = (a,b) => {
      const first = rows[a], last = rows[b];
      const axes = keys.map(k => ({ k, v: subtract(last[k],first[k]) }));
      // Near a half turn the endpoints alone cannot distinguish the two directions.
      const shapeAt = row => axes.map(({k,v}) => k.endsWith('R') && norm(v)<wideTurn
         ? turn(first[k],row[k]) : subtract(row[k],first[k]));
      const shape = shapeAt(last);
      const length2 = shape.reduce((n,q) => n + dot(q,q),0);
      let furthest = 0, peakAt = a, cut = -1, worst = 1;
      for (let i = a+1; i < b; i++) {
         const diff = shapeAt(rows[i]);
         const u = length2 && clamp(shape.reduce((n,v,j) => n + dot(diff[j],v),0) / length2);
         const error = Math.max(...shape.map((v,j) => distance(diff[j],scale(v,u))));
         if (error > worst) { worst = error; cut = i; }
         if (u > furthest) { furthest = u; peakAt = i; }
         const backwards = (furthest - u) * Math.sqrt(length2);
         if (backwards > worst) { worst = backwards; cut = peakAt; }
      }
      if (cut > a && cut < b) { split(a,cut); split(cut,b); return; }
      const active = axes.filter(q => norm(q.v) >= 1);
      const rigid = active.filter(q => !q.k.endsWith('F'));
      // Keep motion of each active hand. Smaller coupled movements still receive corrections.
      const axesToTrack=rigid.length ? rigid : active;
      const drive=axesToTrack.filter(({k,v})=>norm(v)>=2 || !axesToTrack.some(d=>
         d.k.slice(0,-1)===k.slice(0,-1) && norm(v)<norm(d.v)*(k.endsWith('R')?.82:.65)));
      if (!drive.length) return;
      const phase = [0];
      for (let i=a+1; i<b; i++) {
         const s = drive.reduce((sum,{k,v}) => sum + dot(subtract(rows[i][k],first[k]),v)/dot(v,v),0);
         phase.push(clamp(s/drive.length,phase.at(-1),1));
      }
      phase.push(1);
      parts.push({ a, b, first, last, drive, phase, advisory:axesToTrack.filter(d=>!drive.includes(d)) });
   };
   let from=Math.max(0,lo-4);
   const end=Math.min(rows.length-1,hi+4);
   // A still half second between two strokes matters even on a perfectly straight path.
   const quiet=(i,j)=>keys.every(k=>distance(rows[i][k],rows[j][k])<
      (k.endsWith('W') ? .115 : k.endsWith('R') ? .19 : .32));
   for(let i=lo+8;i<=hi-8;i++){
      let a=i,b=i;
      while(a>from && quiet(i,a-1)) a--;
      while(b<end && quiet(i,b+1)) b++;
      if(i-a<8 || b-i<8 || !moved(a,Math.max(from,a-12),.45) || !moved(b,Math.min(end,b+12),.45)) continue;
      const before=parts.length;
      split(from,a);
      if(parts.length===before) continue;
      parts.at(-1).pause=(b-a)/FPS;
      from=b; i=b+7;
   }
   split(from,end);
   if(parts.length) delete parts.at(-1).pause;
   return parts;
}

// Ignore an idle hand. Fill only brief gaps in the demonstration, never blind travel in a trial.
export function prepare(packed) {
   const validHand = p => p === null || (Array.isArray(p) && p.length === 75 && p.every(x => Number.isInteger(x) && Math.abs(x) < 2500));
   if (!Array.isArray(packed) || packed.length < 10 || packed.length > TAKE ||
       !packed.every(f => Array.isArray(f) && f.length === 2 && f.every(validHand))) return null;
   const frames = unpackFrames(packed), sides = [];
   for (const h of HANDS) {
      const seen = [];
      frames.forEach((f,i) => {
         const j = f[h];
         if (j && palmSize(j) > .022 && palmSize(j) < .15 && valid(measure(j,h))) seen.push(i);
         else f[h] = null;
      });
      if (seen.length < 10) continue;
      const rows = smooth(seen.map(i => features(measureFrame(frames[i],[h]),[h])));
      if (!segments(rows).length) continue;
      if (seen.length < frames.length * .6 || seen[0] > 5 || frames.length-1-seen.at(-1) > 5) return null;
      for (let i=0; i<seen[0]; i++) frames[i][h] = frames[seen[0]][h];
      for (let i=seen.at(-1)+1; i<frames.length; i++) frames[i][h] = frames[seen.at(-1)][h];
      for (let j=1; j<seen.length; j++) {
         const a = seen[j-1], b = seen[j];
         if (b-a > 6) return null;
         for (let i=a+1; i<b; i++) frames[i][h] = lerpHand(frames[a][h],frames[b][h],(i-a)/(b-a));
      }
      sides.push(h);
   }
   if (!sides.length) return null;
   // Preserve the tracked joints for sharing. Filter only the reference, once, before rendering and analysis.
   const source=frames.map(f=>HANDS.map(h=>sides.includes(h) ? packJoints(f[h]) : null));
   const clean=unpackFrames(source);
   const filtered=clean.map((f,i)=>{
      const out={left:null,right:null};
      // A one-sided average would pull a fast final wrist turn back towards its start.
      const radius=Math.min(i,clean.length-1-i,2);
      const window=clean.slice(i-radius,i+radius+1);
      for (const h of sides) out[h]=f[h].map((p,j)=>p.map((_,k)=>
         window.reduce((n,g)=>n+g[h][j][k],0)/window.length));
      return out;
   });
   const plan=analyse(filtered,sides);
   if (plan) plan.source=source;
   return plan;
}

function analyse(frames,sides,template) {
   const poses = frames.map(f => measureFrame(f,sides));
   const rows = poses.map(m => features(m,sides));
   // Personal calibration may change distances, never the identity or timing of a learned stroke.
   const parts = template ? template.map(p => ({
      ...p, first:rows[p.a], last:rows[p.b],
      drive:p.drive.map(({k}) => ({k,v:subtract(rows[p.b][k],rows[p.a][k])})),
      advisory:p.advisory.map(({k}) => ({k,v:subtract(rows[p.b][k],rows[p.a][k])}))
   })) : segments(rows);
   if (!parts.length) return null;
   // Cumulative travel, not straight-line distance. Never peek through a rapid out-and-back.
   const cost = [0];
   for (let i=1; i<poses.length; i++) {
      let step = 0;
      for (const h of sides) {
         const p = poses[i-1][h], q = poses[i][h];
         const cosine = (dot(p.n,q.n)+dot(p.d,q.d)+dot(cross(p.n,p.d),cross(q.n,q.d))-1)/2;
         step = Math.max(step, distance(p.w,q.w)/.04, Math.acos(clamp(cosine,-1,1))/(16*radians),
            ...p.f.map((x,k) => Math.abs(x-q.f[k])/.32));
      }
      cost.push(cost[i-1] + step);
   }
   return { frames, sides, poses, parts, cost, start:parts[0].a, end:parts.at(-1).b };
}

// Adapt once at the ready pose. Both wrists keep the same scale and translation, while
// the bones use the learner's palm width. No per-frame correction that could follow a mistake.
export function fit(plan, current) {
   const { frames, sides, start } = plan;
   const mean = f => sides.reduce((v,h) => v+f(h),0)/sides.length;
   const src = frames[start];
   const depth = mean(h => -src[h][0][2]);
   const reach = depth > .15 ? clamp(mean(h => -current[h][0][2])/depth,.83,1.17) : 1;
   const offset = [0,1,2].map(k => clamp(mean(h => current[h][0][k]-src[h][0][k]*reach),-.07,.07));
   const size = mean(h => clamp(palmSize(current[h])/palmSize(src[h]),.8,1.22));
   const adjusted = frames.map(f => {
      const out = { left:null, right:null };
      for (const h of sides) {
         const wrist = f[h][0];
         out[h] = f[h].map(p => p.map((x,k) => offset[k]+wrist[k]*reach+(x-wrist[k])*size));
      }
      return out;
   });
   return analyse(adjusted,sides,plan.parts);
}

export function sample(plan, at) {
   const index = clamp(at,0,plan.frames.length-1), i = Math.floor(index);
   const a = plan.frames[i];
   if (index === i) return a;
   const out = { left:null, right:null };
   for (const h of plan.sides) out[h] = lerpHand(a[h],plan.frames[i+1][h],index-i);
   return out;
}

export function costAt({cost},at) {
   const i = Math.floor(at);
   return cost[i]+(at-i)*((cost[i+1]??cost[i])-cost[i]);
}

export function ahead(plan, at, end, seconds=.30) {
   const {cost}=plan, i = Math.floor(at);
   if (i >= end) return end;
   // Previews can spend more recorded time on a slow movement, never reach farther.
   const limit=1+costAt(plan,at), max=at+seconds*FPS;
   let j = i;
   while (j < end && cost[j+1] <= limit && j < max) j++;
   const bound = j === end ? end : j + (limit-cost[j])/(cost[j+1]-cost[j] || 1);
   return Math.min(end,max,bound);
}

function frameAt(part,u) {
   const times = part.phase;
   if (u <= 0) return part.a;
   let i = 1;
   while (i < times.length-1 && times[i] < u) i++;
   return part.a+i-1+(u-times[i-1])/(times[i]-times[i-1] || 1);
}

export function follow(plan) {
   const { parts, sides } = plan;
   let part = 0, start = null, at = plan.start, progress = 0, gap = false, peak = null, focus = null, rest;
   const offset = {};
   let before, previous;
   return (frame,interrupted = false,trace,dt=1/FPS) => {
      const pose=measureFrame(frame,sides);
      const current=sides.every(h=>valid(pose[h])) ? features(pose,sides) : null;
      const p=parts[part], first=part;
      // A fast wrist can cross a checkpoint between samples. Require two observed steps
      // in the same direction, never interpolate through a gap or a single jump.
      if (before && previous && current && !interrupted && dt<=.09 && !rest && !p.pause &&
          p.b-p.a<=.4*FPS && p.drive.every(({k})=>{
             if (!k.endsWith('R')) return false;
             const u=subtract(previous[k],before[k]), v=subtract(current[k],previous[k]);
             const a=norm(u), b=norm(v);
             return a>.25 && b>.8 && b<2.7 && dot(u,v)>.5*a*b;
          })) {
         dt/=3;
         for (const u of [1/3,2/3]) {
            const mid={};
            for (const k in current) mid[k]=mix(previous[k],current[k],u);
            advance(mid,null,false,null,dt);
            if (part!==first) break;
         }
         if (trace) Object.assign(trace,{interpolated:true,from:first});
      }
      before=interrupted ? null : previous;
      previous=current;
      return advance(current,pose,interrupted,trace,dt);
   };
   function advance(current,pose,interrupted,trace,dt) {
      const p = parts[part];
      const turnOnly=p.drive.every(d=>d.k.endsWith('R'));
      if (trace) Object.assign(trace,{part,span:[p.a,p.b],axes:{},peak:peak?.u,progress});
      if (!current) {
         if (trace) trace.missing=true;
         gap = true; focus = null;
         return { missing:true, part, at, lead:ahead(plan,at,p.b), done:false };
      }
      if (!start) {
         start = current;
         if (!part) for (const k of Object.keys(current)) if (!k.endsWith('F')) {
            const d = subtract(current[k],p.first[k]);
            offset[k] = scale(d,Math.min(1,(k.endsWith('W') ? 1.2 : .7)/(norm(d)||1)));
         }
      }
      let skipped=false, resumed=false;
      if (rest) {
         if (!gap && !interrupted) rest.time+=dt;
         const left=rest.axes.some(({k})=>distance(current[k],start[k])>(k.endsWith('W') ? .32 : .5));
         // One stray joint sample must not dismiss a hold or count as an early exit.
         if (!left || gap || interrupted) rest.leftAt=null;
         if (left) rest.leftAt??=rest.time;
         if ((left && rest.time-rest.leftAt>=.025) || rest.time>=rest.duration) {
            skipped=(rest.leftAt??rest.time)<rest.duration*.6;
            resumed=true;
            rest=null;
         }
      }
      let u = Infinity, furthest = 0, near = true, onPath = true, slow, blocked;
      for (const axis of trace ? p.drive.concat(p.advisory) : p.drive) {
         const {k,v}=axis, drives=p.drive.includes(axis);
         const moving=k.endsWith('W'), rotating=turnOnly && k.endsWith('R');
         const reversing=parts[part-1]?.drive.some(d=>d.k===k && dot(v,d.v)<0);
         let travel=dot(subtract(current[k],start[k]),v)/dot(v,v);
         // On reacquisition a wrist can already be turning. Only a visible
         // return (beyond jitter) can restore its origin before the first peak.
         const returning=!part && rotating && !peak && pose && travel<-.1;
         if (!rest && drives && (returning || (reversing && travel<0))) {
            const radius=Math.min(turnTolerance,.5*norm(v));
            if (reversing || distance(current[k],p.first[k])<Math.max(radius,distance(start[k],p.first[k]))) {
               start[k]=current[k];
               travel=0;
            }
         }
         // Subtracting a fixed offset from a turning palm distorts its orientation.
         const aligned = offset[k] && !rotating ? subtract(current[k],offset[k]) : current[k];
         // Travel starts at the learner's wrist. Check the path against the
         // nearest point on the recorded turn, even after a wider reversal.
         const along=rotating || (reversing && moving) ? dot(subtract(aligned,p.first[k]),v)/dot(v,v) : travel;
         // On the first turn, at least half the credited motion must be past
         // the recorded start. Approaching it alone earns no progress.
         const phase=!part && rotating ? Math.min(travel,2*Math.max(0,along)) :
            reversing && moving ? clamp(along,travel,travel+.2) : travel;
         const pathDist=distance(aligned,mix(p.first[k],p.last[k],clamp(rotating ? along : phase)));
         const pathLimit=moving ? clamp(.42*norm(v),1.45,2.2) : Math.max(rotating ? turnTolerance : 1.05,.42*norm(v));
         const endDist=distance(p.last[k],aligned);
         const endLimit=moving ? Math.hypot(1.24,.24*norm(v)) : rotating ? turnTolerance : clamp(.3*norm(v),.8,1.15);
         if (trace) trace.axes[k]={drives,travel,phase,pathRatio:pathDist/pathLimit,endRatio:endDist/endLimit};
         if (!drives) continue;
         if (pathDist > pathLimit) { onPath=false; blocked={k,reason:'path'}; }
         if (endDist > endLimit) { near=false; if (phase>=.99) blocked??={k,reason:'end'}; }
         if (phase<u) slow=k;
         u = Math.min(u,phase);
         furthest=Math.max(furthest,clamp(phase));
      }
      // A dropped frame can resume nearby, but never count unseen movement as a stroke.
      const jump = clamp(u)-progress;
      const restart = (gap || interrupted) && Math.abs(jump) > .2;
      // A fast curl or twist may finish in the next sample after a visible partial stroke.
      const quick=progress>=.2 && near && p.b-p.a<=.4*FPS && p.drive.every(d=>!d.k.endsWith('W'));
      const jumpLimit=quick ? .8 : .56;
      const accepted = !restart && onPath && jump <= jumpLimit;
      if (jump>jumpLimit) blocked={k:slow||p.drive[0].k,reason:'jump'};
      // When the wrist already arrived but a rotation is missing, correct at the reached position.
      if (furthest-clamp(u)>.30) blocked??={k:slow,reason:'lag'};
      if (trace) Object.assign(trace,{jump,near,onPath,gap:gap||interrupted,restart,accepted,blocked,slow});
      gap = restart;
      let done = false, turning=false;
      if (accepted && !rest) {
         progress = clamp(u);
         at = frameAt(p,progress);
         const next = parts[part+1];
         if (!next) {
            done=near && progress>=(turnOnly ? settledProgress : .8);
            if (progress>=.995) at=p.b;
         } else {
            const reverses = next.drive.some(q=>p.drive.some(d=>d.k===q.k && dot(d.v,q.v)<0));
            // Allow a little overshoot before starting a recorded pause. Saturated progress hides it.
            const reached=p.pause?u:progress;
            if (near && progress>=.6) {
               if (!peak || reached>peak.steady+.025) peak={u:reached,pose:current,steady:reached,time:0};
               else {
                  if (reached>peak.u) { peak.u=reached; peak.pose=current; }
                  peak.time+=dt;
               }
            }
            const settled=p.pause && peak?.u>=.93 ? .10 : .18;
            if (peak && (reached >= (p.pause ? 1.22 : reverses ? .99 : .8) ||
                (reverses && reached<peak.u-.05) || (near && peak.u>=settledProgress && peak.time>=settled))) {
               if (p.pause) rest={duration:p.pause,time:peak.time,axes:p.drive.concat(next.drive)};
               start=peak.pose; part++; progress=0; peak=null;
               if (reverses && !rest && next.drive.every(d=>d.k.endsWith('W'))) {
                  progress=Math.min(.2,...next.drive.map(({k,v})=>
                     clamp(dot(subtract(subtract(current[k],offset[k]),next.first[k]),v)/dot(v,v))));
                  turning=progress>.015;
               }
               at=frameAt(next,progress);
               slow=blocked=undefined;
            }
         }
      }
      if (!pose) return;
      const correctAt=blocked?.reason==='lag' ? frameAt(p,furthest) : at;
      const target = plan.poses[Math.round(correctAt)];
      // Keep one finger in focus when several are wrong and their ranking jitters.
      let error = poseError(target,pose,sides);
      if (focus && error.measure==='finger') {
         const {hand:h,finger:i}=focus;
         const e=Math.abs(pose[h].f[i]-target[h].f[i])/(i ? TOL.finger : TOL.thumb);
         if (e>1.1) error={...focus,e};
      }
      focus = error.measure==='finger' && error.e>1.1 ? error : null;
      if (error.measure==='finger') {
         const {hand:h,finger:i}=error;
         error.bend = (pose[h].f[i] < target[h].f[i]) !== (i===0);
      }
      const hold=rest ? rest.time/rest.duration : undefined;
      const settling=!!p.pause && near && accepted && progress>=settledProgress &&
         (progress>=.93 || peak?.time>=.09);
      if (trace) Object.assign(trace,{after:part,error,target,done,hold,skipped});
      return { at, lead:rest||turning?at:ahead(plan,at,parts[part].b), part, error, done, missing:false, restart,
         hold,settling,skipped,resumed,slow,blocked,correctAt };
   }
}
