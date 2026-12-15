// Practice state belongs to one headset. Optional diagnostics are collected in hands/log.js.
// Recording, matching and drawing share one estimate of the learner's torso.
import { clamp, distance, dot, ease, mix, norm, subtract, scale, add } from '../../render/core/cg.js';
import { bodyOf, toBody, fromBody, HANDS, FPS, TOL, okJoints, packJoints, measureFrame, poseError } from '../handtest/judge.js';
import { createGestures, fistReach, handSpread } from '../walls/gestures.js';
import { FIST_STRICT_R, HAND_MIN_SPREAD } from '../walls/config.js';
import { prepare, sample, fit, follow, costAt, ahead, turn, TAKE } from './motion.js';
import { createWelcome } from './welcome.js';
import { timeline } from './timeline.js';

const fingers = ['thumb','index finger','middle finger','ring finger','pinky'];
const name = p => p.sides.length === 2 ? 'Both' : p.sides[0]==='left' ? 'Left' : 'Right';
const backToShelf = 'Raise both fists for 1 second to go back';
const finishCue = 'Stop at the end and hold';
// Only an independent round hides the hands. Keep a visible guide through learned strokes.
const opacity = [.84,.62,.40];
const reviewDays = 3;
const readyTol = {...TOL, place:.155, palmDeg:40};
const wristTol = {...readyTol, finger:Infinity, thumb:Infinity};
const startTolerance=p=>p.parts[0].drive.some(d=>d.k.endsWith('F')) ? readyTol : wristTol;
const bothUp = f => HANDS.every(h => f[h] && f[h][0][1] > -.24 && fistReach(f[h]) < FIST_STRICT_R);
const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),n => n.toString(16).padStart(2,'0')).join('');
const loop = (a,b,time) => a + clamp((time*FPS) % (b-a+FPS*.55),0,b-a);
const localHands = (body,hands) => {
   const out = { left:null, right:null };
   for (const h of HANDS) {
      const j = hands?.[h]?.joints;
      if (okJoints(j) && handSpread(j) >= HAND_MIN_SPREAD) out[h] = j.map(p => toBody(body,p));
   }
   return out;
};
const point = j => mix(j[4],j[9],.5);
const mainAxis=v=>v.reduce((i,x,j)=>Math.abs(x)>Math.abs(v[i])?j:i,0);

function placeHint(h,frame,guide) {
   const delta=subtract(guide[h][0],frame[h][0]);
   const axis=mainAxis(delta);
   const hand='your '+h+' hand';
   if (Math.abs(delta[axis])<.025) return 'Move '+hand+' closer';
   const positive=delta[axis]>0;
   if (axis===1) return (positive?'Raise ':'Lower ')+hand;
   if (axis===2) return positive?'Pull '+hand+' back':'Move '+hand+' forward';
   return 'Move '+hand+(positive?' right':' left');
}

// Use the whole stroke, even when the blue hand has already arrived at the turn.
function arrows(plan,part,slow) {
   const cues={};
   for (const {k,v} of part.drive) {
      const h=k.slice(0,-1);
      if (cues[h] && k!==slow) continue;
      if (k.endsWith('R')) {
         const palm=v.slice(0,3);
         cues[h]={axis:turn(part.first[k],part.last[k]),ref:plan.frames[part.a][h][0],
            delta:dot(palm,palm)>.25?palm:v.slice(3,6)};
      } else {
         const joint=k.endsWith('F')?4+5*mainAxis(v):0;
         cues[h]={joint,delta:subtract(plan.frames[part.b][h][joint],plan.frames[part.a][h][joint])};
      }
   }
   return cues;
}

// The same outward roll can move the palm sideways or towards the eyes.
function mirroredRoll(p) {
   if (p.drive.length!==2 || !p.drive.every(d=>d.k.endsWith('R'))) return;
   const [a,b]=p.drive.map(({k})=>{
      const axis=turn(p.first[k],p.last[k]), along=p.first[k].slice(3,6);
      const roll=dot(axis,along)/(norm(axis)*norm(along));
      return k==='rightR'?roll:-roll;
   });
   if (a>.8 && b>.8) return 'out';
   if (a<-.8 && b<-.8) return 'in';
}

function direction(plan,index,slow,brief=false) {
   const p=plan.parts[index], prev=plan.parts[index-1];
   const {k,v}=p.drive.find(d=>d.k===slow) || p.drive[0];
   const back=prev?.drive.some(d=>d.k===k && dot(v,d.v)<0);
   const dir=(i,x)=>(x>0?['Right','Up','Back']:['Left','Down','Reach'])[i];
   const i=mainAxis(v);
   if (k.endsWith('F')) {
      const bend=(v[i]>0)!==(i===0);
      if (brief) return bend?'Bend':'Open';
      return (bend?'Bend your ':'Extend your ')+fingers[i];
   }
   if (k.endsWith('R')) {
      if (p.roll || p.drive.some(q=>q.k.endsWith('R') && v[0]*q.v[0]<-.6)) {
         const way=p.roll || ((k==='rightR')===(v[0]>0)?'out':'in');
         if (brief) return way==='out'?'Out':'In';
         return 'Turn both wrists '+way;
      }
      const axis=mainAxis(v.slice(0,3));
      if (Math.abs(v[axis])>.7) {
         const way=axis===2?(v[axis]>0?'In':'Out'):dir(axis,v[axis]);
         if (brief) return way;
         return 'Turn your palm '+(axis===2?(v[axis]>0?'toward you':'forward'):way.toLowerCase());
      }
      if (brief) return back?'Back':'Turn';
      return back?'Turn back':'Turn your wrist';
   }
   if (i===0 && p.drive.some(q=>q.k.endsWith('W') && v[0]*q.v[0]<0)) {
      const apart=(k==='rightW')===(v[0]>0);
      if (brief) return apart?'Apart':'Join';
      return apart?'Move hands apart':'Bring hands together';
   }
   if (brief) return dir(i,v[i]);
   if (i===2) return v[i]>0?'Pull back':'Reach forward';
   const way=dir(i,v[i]).toLowerCase();
   return back && i===0?'Go back to the '+way:'Move '+way;
}

function movementCue(say,plan,m,line,waiting,demo) {
   const p=plan.parts[m.part], last=m.part===plan.parts.length-1;
   const approach=p.pause && m.lead===p.b;
   const pause='Pause at the blue hand';
   if (approach && !waiting) return say(pause,'Wait for the ring to fade');

   const {pairs,prep,index,half}=line;
   const remaining=pairs-index-1+prep, lastPair=pairs && remaining===0;
   const turning=pairs && p.drive.every(d=>d.k.endsWith('R'));
   const back=turning?'Turn back':'Return';
   if (waiting || demo) {
      const action=approach?pause:lastPair?back+' and stop':last?'Stop at the end':'Follow the arrow';
      return say(direction(plan,m.part,m.slow),(demo?'Replay · ':'Waiting for you · ')+action);
   }

   // A quick pair has one stable instruction. Only the arrows change at the reversal.
   const short=q=>q.b-q.a<.4*FPS;
   const quick=pairs && index>=prep ? short(p) || short(plan.parts[m.part+(half?-1:1)]) : !last && short(p);
   const title=quick?(turning?'Turn with the arrows':'Follow the arrows'):direction(plan,m.part);
   if (lastPair) say(title,'Last rep · '+back+' and stop');
   else if (pairs && (index<prep || quick)) say(title,'Out and back counts as one rep');
   else if (pairs && half) say(title,back+' · '+remaining+' more to go');
   else say(title,last?finishCue:p.pause?pause:'Next · '+direction(plan,m.part+1));
}

// A glance changes headset yaw alone. A seat turn also rotates the line between the wrists.
function wristLine(hands) {
   const a=hands?.left?.joints?.[0], b=hands?.right?.joints?.[0];
   if (!a || !b) return;
   const x=b[0]-a[0], z=b[2]-a[2];
   if (Math.hypot(x,z)>.16) return Math.atan2(z,x);
}
const heading=b=>Math.atan2(b.f[0],-b.f[1]);
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a));

// A small eye arc during a glance should not count as wrist travel.
function torso(here,f,anchor) {
   const arc=subtract(here.f,f), length=dot(arc,arc);
   if (length<1e-8) return here.o;
   const d=subtract(here.o,anchor);
   const radius=clamp((d[0]*arc[0]+d[2]*arc[1])/length,0,.15);
   return [here.o[0]-radius*arc[0],here.o[1],here.o[2]-radius*arc[1]];
}

function miniature(plan,t,center,factor) {
   const pose = sample(plan,loop(plan.start,plan.end,t*.72));
   const out = { left:null,right:null };
   for (const h of plan.sides)
      out[h] = pose[h].map(p => add(center,scale(subtract(p,plan.center),factor)));
   return out;
}

function item(file,plan = prepare(file.frames)) {
   if (!plan) return null;
   for (const p of plan.parts) p.roll=mirroredRoll(p);
   const palms = plan.frames.flatMap(f => plan.sides.map(h => mix(f[h][0],f[h][11],.68)));
   plan.center = [0,1,2].map(k => palms.reduce((n,p) => n+p[k],0)/palms.length);
   plan.scale = Math.min(.41,.096/Math.max(...palms.map(p => distance(p,plan.center)+.065)));
   return {file,plan,timeline:timeline(plan,plan.parts.map((_,i)=>direction(plan,i,null,true)))};
}

export function createPractice({ progress = () => null, isShared = () => false, now = Date.now } = {}) {
   let phase = 'welcome', since = 0, last = null, body, fists = null, drag = null, shelf = [];
   let base, pivot;
   const welcome = createWelcome();
   let note = '', noteEnd = 0, current, frames, round, aligned, lost, sentResult, released;
   let attempt = 0, levels = [], mastered = false, solo = false, assist = false;
   let gestures = createGestures();
   const go = (next,t) => {
      phase = next; since = t; aligned = lost = fists = drag = released = null;
      if (next==='shelf' || next==='review') gestures=createGestures();
   };
   const toast = (text,t) => { note = text; noteEnd = t + 2.8; };
   const known = clip => progress(clip.file.id);
   const daysAway = saved => saved?.mastered && Number.isFinite(saved.practiced)
      ? Math.max(0,(now()-saved.practiced)/86400000) : 0;
   function library(files) {
      if ((phase !== 'shelf' && phase !== 'welcome') || drag) return;
      shelf = files.slice(0,3).map(f => shelf.find(c=>c.file.id === f.id) || item(f)).filter(Boolean);
   }
   function ready(t) {
      solo = levels.every(n => n >= 3) && !assist;
      go('ready',t);
   }
   function select(clip,t,here,hands) {
      const held=drag?.pose, previous=body;
      body={o:here.o,f:previous.f};
      base={line:wristLine(hands),yaw:heading(here),body:heading(body),t};
      pivot=here.o;
      current = clip; attempt = 0; assist = false;
      const saved = known(clip);
      levels = clip.plan.parts.map((_,i) => clamp(saved?.levels?.[i] || 0,0,3));
      // Older clips can have extra checkpoints inside one turn. Only the common level is portable.
      if (saved?.levels?.length && saved.levels.length!==levels.length)
         levels.fill(saved.levels.reduce((a,b)=>Math.min(a,b)));
      mastered = !!saved?.mastered;
      if (daysAway(saved)>=reviewDays) levels=levels.map(n=>Math.min(2,n));
      if (held && isShared(clip.file.id) && !saved) go('demo',t);
      else ready(t);
      if (held && !solo) {
         released={};
         for (const h of clip.plan.sides) released[h]=held[h].map(p=>toBody(body,fromBody(previous,p)));
      }
   }
   function home(t) {
      go('shelf',t);
      current = round = frames = null;
      solo = assist = false;
      noteEnd = 0;
   }
   function begin(t,frame) {
      const plan = fit(current.plan,frame);
      round = { plan, step:follow(plan), at:plan.start, lead:plan.start, part:0, high:plan.cost[plan.start], lastMove:t,
         issue:null, fail:new Set(), review:new Set(), replay:false, end:null, anchors:{} };
      go('follow',t);
      attempt++;
   }
   function flag(part,reason,pause=false) {
      round.fail.add(part);
      round.review.add(current.timeline.index(part)+(pause?1:0));
      round.reason=reason;
   }

   function step({t,head,hands},trace) {
      const here = bodyOf(head);
      const view = {phase, body:null, title:'',detail:'',shelf:[],alpha:0,guide:null};
      if (!here || !Number.isFinite(t)) return view;
      // Measure gaps between usable frames, including periods when the headset had no pose.
      const dt = last === null ? 0 : t-last;
      last = t;
      if (phase==='shelf' || phase==='welcome' || !body || dt<0 || dt>.28) {
         if (phase!=='shelf' || !body || dt<0 || (!drag && (distance(here.o,body.o)>.4 || dot(here.f,body.f)<.5))) body=here;
         base=null; pivot=here.o;
      } else {
         const line=phase==='count'||phase==='record'||current?.plan.sides.length===2 ? wristLine(hands) : undefined;
         const yaw=heading(here), turn=base && angle(yaw-base.yaw);
         let f=body.f;
         if (line!==undefined && base?.line!==undefined && turn &&
             Math.abs(angle(line-base.line-turn))<=Math.abs(turn)*.30+1e-6) {
            const turned=base.body+turn;
            f=Math.abs(angle(turned-yaw))<1e-6 ? here.f : [Math.sin(turned),-Math.cos(turned)];
         }
         body={o:torso(here,f,pivot),f};
         if (dot(here.f,f)>.99999) pivot=here.o;
         // Accumulate a short turn so a few millimetres of wrist noise do not swamp a 90 Hz sample.
         if (!base || line===undefined || base.line===undefined || t-base.t>=.12)
            base={line,yaw,body:heading(body),t};
      }
      if (dt>.28 || dt<0) {
         gestures = createGestures(); drag=null; fists=null;
         if (phase === 'record' || phase === 'count') { home(t); toast('Recording interrupted · Try again',t); }
         else if (phase === 'follow' || phase === 'ready') ready(t);
      }
      const events = phase==='shelf' || phase==='review' ? gestures.step({t,hands}) : [];
      const doubles = events.filter(e => e.type === 'doublePinch');
      const twice = doubles.length===1 && doubles[0];
      let frame = localHands(body,hands);
      if (phase==='welcome') {
         Object.assign(view,{body},welcome(frame,t,dt));
         if (!view.burst) return view;
         go('shelf',t);
      }
      if (!['shelf','record','sending','count'].includes(phase) && bothUp(frame)) {
         fists ??= t;
         if (t-fists >= 1) {
            if (phase === 'review') { go('count',t); noteEnd=0; }
            else home(t);
         }
      } else fists=null;

      const say = (title,detail='') => { view.title=title; view.detail=detail; };
      const show = (pose,alpha) => { view.alpha=alpha; view.guide=alpha>0 ? pose : null; };
      const expand = (pose,alpha) => {
         if(released && t-since<.18) {
            const u=ease((t-since)/.18);
            pose={...pose};
            for(const h of current.plan.sides) pose[h]=pose[h].map((q,i)=>mix(released[h][i],q,u));
         }
         show(pose,alpha);
      };
      const preview = () => {
         const p = current.plan;
         show(sample(p,loop(p.start,p.end,t-since)),opacity[0]);
      };
      const review = () => {
         preview();
         const hands=name(current.plan)+(current.plan.sides.length===2?' hands':' hand');
         say(t<noteEnd ? note : 'Replay · '+hands,'Pinch twice · Right to save locally, left to share');
         view.extra='Raise both fists for 1 second to re-record';
      };
      const elapsed = t-since;
      const resting=round?.success!==undefined && (round.plan.sides.some(h=>!frame[h]) ||
         round.plan.sides.every(h=>frame[h][0][1]<round.plan.poses[round.plan.start][h].w[1]-readyTol.place));
      if (round?.finishPose) {
         const p=round.plan;
         const away=resting || (round.rest && poseError(p.poses[p.start],measureFrame(frame,p.sides),p.sides,startTolerance(p)).e>1);
         if (!away) round.away=null;
         else if (t-(round.away??=t)>.12) {
            round.finishPose=null;
            round.rest=false;
         }
      }
      if (phase==='finish' && !round.rest && elapsed>(round.success?1.3:1.8)) {
         if (mastered) home(t);
         else ready(t);
      }
      if (phase === 'shelf') {
         const positions = shelf.map((_,i) => [(i-(shelf.length-1)/2)*.20,-.15,-.46]);
         const pinch = events.find(e => e.type === 'pinchDown');
         const at = pinch && toBody(body,pinch.at);
         const i = at ? positions.findIndex(p => distance(p,at)<.094) : -1;
         if (twice && i<0 && !drag) { go('count',t); body=here; pivot=here.o; noteEnd=0; }
         else {
            if (i>=0 && !drag) drag={i,h:pinch.hand,from:at,at};
            if (drag) {
               const {i,h,from} = drag;
               const up = events.find(e => e.type === 'pinchUp' && e.hand===h);
               if (!frame[h] || up?.lost) drag=null;
               else if (up) {
                  if (drag.at[2]-from[2] >= .075) {
                     select(shelf[i],t,here,hands);
                     frame=localHands(body,hands);
                  }
                  drag=null;
               } else drag.at=point(frame[h]);
            }
            if (phase==='shelf') {
               say(t<noteEnd ? note : (shelf.length?'Choose a move':'Record a move'),
                  shelf.length ? 'Pinch a hand and pull it toward your chest' : 'Pinch thumb and index finger twice to start');
               view.extra=shelf.length?'Pinch twice in empty space to record':'Use one or both hands at chest height';
               if (drag) say(drag.at[2]-drag.from[2]>=.075?'Release to practice':'Pull toward your chest','Put it back and release to cancel');
               view.shelf=shelf.map((clip,i) => {
                  const p=clip.plan, holding=drag?.i===i, saved=known(clip);
                  const center=holding?add(positions[i],subtract(drag.at,drag.from)):positions[i];
                  const u=holding?ease((center[2]-positions[i][2])/.15):0;
                  const hover=HANDS.some(h=>frame[h] && distance(point(frame[h]),center)<.094);
                  const pose=miniature(p,t,center,p.scale*(1+u*.85+(hover ? .13 : 0)));
                  if (holding) drag.pose=pose;
                  const days=daysAway(saved);
                  const alpha=holding ? .95 : drag ? .2 : hover ? .93 : saved?.mastered ? .32+.42*ease((days-1)/6) : .74;
                  const status=days>=reviewDays?'Review':saved?.mastered?'Mastered':isShared(clip.file.id)?'Shared':'Local';
                  return {center,pose,alpha,holding,label:name(p)+' · '+status};
               });
            }
         }
      } else if (phase === 'count') {
         const left = Math.ceil(3-elapsed);
         if (left > 0) say(String(left),'Hold the start pose until the tone');
         else if (!frame.left && !frame.right) say('Raise your hands to chest height','The countdown will restart');
         else if (lost !== null) go('count',t);
         else {
            frames=[]; go('record',t);
            view.cue='start';
         }
         if (left<=0 && !frame.left && !frame.right) lost=t;
      } else if (phase === 'review') {
         if (doubles.length>1) toast('Use one hand to confirm',t);
         review();
         if (twice && elapsed>.45) {
            if (twice.hand==='right') { view.keep=current.file; select(current,t,here,hands); }
            else { view.publish=current.file; sentResult=null; go('sending',t); }
         }
      } else if (phase === 'sending') {
         preview(); say('Sharing…','Practice starts once your move is saved');
         if (sentResult===true) { select(current,t,here,hands); toast('Move shared',t); }
         else if (sentResult===false || elapsed>9) { go('review',t); toast('Sharing not confirmed',t); }
      }
      if (phase === 'demo') {
         const p=current.plan;
         const at=p.start+Math.max(0,t-since-.4)*FPS*.85;
         const tail=(at-p.end)/FPS;
         if(tail<.48) {
            view.at=Math.min(at,p.end);
            expand(sample(p,view.at),opacity[0]*(1-ease((tail-.28)/.2)));
            const part=p.parts.findLastIndex(q=>q.a<=view.at), q=p.parts[part];
            if (q.pause && at>=q.b && view.guide) view.hold=clamp((at-q.b)/(q.pause*FPS));
            view.timeline=current.timeline.show(part+(view.hold!==undefined?1:0),view.at,view.hold);
            say('Watch first',view.hold!==undefined?'Notice the pause here':'Wait for the guide to return to the start');
         } else ready(t);
      }
      if (phase === 'ready') {
         view.extra='';
         const p=round?.plan || current.plan;
         const visible=p.sides.every(h => frame[h]);
         const tol=startTolerance(p);
         if (!visible || resting) lost=t;
         const inView=t-(lost??since);
         const pose=visible && measureFrame(frame,p.sides);
         const diff=visible && poseError(p.poses[p.start],pose,p.sides,tol);
         // Overlapping tolerances must not start the next round at the previous finish.
         const atFinish=visible && round?.finishPose && poseError(round.finishPose,pose,p.sides,tol).e<=diff.e;
         if (trace) Object.assign(trace,{target:p.poses[p.start],error:diff||null,missing:!visible});
         const match=visible && diff.e<=1 && !atFinish;
         if (match) aligned ??= t;
         else aligned=null;
         if (solo && inView>5 && visible && !match) { solo=false; assist=true; }
         if (!solo) view.timeline=current.timeline.ready;
         expand(p.frames[p.start],solo?0:assist?opacity[0]:opacity[Math.min(2,levels[0])]);
         const needed=p.sides.length===2?'both hands':'your '+p.sides[0]+' hand';
         say(!visible ? 'Keep '+needed+' in view' : solo?'Try it on your own':match?'Hold briefly':(t<noteEnd?note:'Match the start pose'),
            solo?'Start when you’re ready':backToShelf);
         if (atFinish) say('Return to the start pose',backToShelf);
         if (resting) say('Raise your hands when ready',backToShelf);
         if (!solo && visible && !match && !atFinish && inView>.6) {
            view.hint=diff;
            say(hintText(diff,frame,view.guide),'Match the guide and hold briefly');
         }
         if (aligned!==null && t-aligned>=.23) {
            begin(t,frame); view.cue='ready';
         }
      }

      if (phase === 'record') {
         while (frames.length<TAKE && frames.length/FPS<=t-since+1e-6)
            frames.push(HANDS.map(h=>frame[h]?packJoints(frame[h]):null));
         say('Recording · '+Math.ceil((TAKE-frames.length+1)/FPS)+'s','Do the move once, then hold the final pose');
         view.recorded=frames.length/TAKE;
         if (frames.length===TAKE) {
            const plan=prepare(frames);
            if (!plan) { home(t); toast('No clear move · Try again',t); }
            else {
               current=item({v:1,id:makeId(),frames:plan.source},plan);
               go('review',t); noteEnd=0; view.cue='stop';
               delete view.recorded;
               review();
            }
         }
      } else if (phase === 'follow') {
         const r=round, p=r.plan;
         const m=r.step(frame,dt>.14,trace,dt);
         if (m.missing || m.restart) {
            lost ??= t;
            r.lastMove=t; r.end=r.issue=null; r.replay=false;
            if (!solo) show(r.guide || sample(p,r.at),.56);
            if (m.restart || t-lost>.18) {
               ready(t);
               toast('Return to the start pose',t);
               say(note,'Tracking lost · Raise your hands to chest height');
            } else {
               view.hold=r.hold;
               if (trace) trace.hold=r.hold;
               view.timeline=r.timeline;
               say(r.title,r.detail);
            }
         } else {
            lost=null;
            const changed=m.part!==r.part, part=p.parts[m.part];
            if (m.skipped) flag(m.part-1,'Hold a little longer',true);
            if (changed || m.resumed) { r.part=m.part; r.issue=null; r.cueUntil=t+.68; }
            const holding=m.hold!==undefined;
            const travel=costAt(p,m.at);
            if (r.replay) r.high=Math.min(r.high,travel);
            if (changed || holding || m.resumed || travel>r.high+.14) {
               r.high=travel; r.lastMove=t; r.replay=false;
            }
            r.at=m.at;
            // Remember the first arrival for guidance only. Credit still requires continuous m.done.
            if (m.done) { r.arrived=true; r.replay=false; }
            if (t-r.lastMove>2 && !m.done && !r.replay) {
               r.replay=true; r.replayAt=t; r.high=travel;
               if (solo) flag(r.part,'Try again with the guide');
            }
            const e=m.error;
            if (!holding && e.e>1.1) {
               if (!r.issue || e.hand!==r.issue.hand || e.finger!==r.issue.finger || e.measure!==r.issue.measure) r.issue={...e,since:t};
            } else r.issue=null;
            const hint=r.issue && t-r.issue.since>.35 ? r.issue : null;
            const target=p.frames[Math.round(m.correctAt)];
            const tip=hint && hintText(hint,frame,target);
            if (hint) flag(r.part,tip);
            const trouble=hint || r.replay || m.skipped;
            if (solo && trouble) { solo=false; assist=true; }
            const level=holding?Math.min(levels[r.part-1],levels[r.part]):levels[r.part];
            // Show only the next movement from the learner's position. A preview earns no travel.
            const waiting=t-r.lastMove>.45;
            const alpha=solo ? 0 : trouble || assist || waiting ? opacity[0] : opacity[Math.min(2,level)];
            const start=t-since<.68 || t<r.cueUntil;
            if (!solo) {
               const line=current.timeline.show(r.part,m.at,m.hold);
               if(r.arrived) line.progress=1;
               view.timeline=r.timeline=line;
            }
            const demo=r.replay && !r.arrived && !hint && !m.blocked;
            const realign=(waiting || hint) && m.blocked?.reason==='jump' && (r.arrived || m.blocked.k.endsWith('R'));
            const next=realign ? m.at : r.arrived ? p.end : Math.max(m.lead,m.correctAt);
            // At the finish, follow any remaining movement without asking for more.
            r.lead=m.done ? Math.max(m.at,r.lead) :
               clamp(next+(r.lead-next)*Math.exp(-dt/.067),m.at,next);
            let lead=r.lead, fade=1, origin;
            if (demo) {
               // Fade through the reset so it never looks like a second, opposite instruction.
               const u=(t-r.replayAt-.2)%1.26;
               if (u>=0) {
                  // Replay from the learner's wrist, even if they passed a recorded stop.
                  origin=sample(p,m.at);
                  lead=m.at+(ahead(p,m.at,part.b,.6)-m.at)*ease(u/.86);
               }
               fade=.02+.98*ease(Math.min(Math.abs(u),1.26-u)/.3);
            }
            // Start the next cue at the accepted wrist, then meet the reference again at the end.
            if (changed || m.resumed) {
               r.shift=null;
               if (holding || m.resumed) {
                  const matched=sample(p,m.at);
                  r.shift={};
                  for (const h of p.sides) r.shift[h]=subtract(frame[h][0],matched[h][0]);
               }
            }
            // Close the gap while the learner settles, before the hold ring appears.
            r.settle=changed ? 0 : clamp((r.settle || 0)+(m.settling?dt:-dt)/.115);
            const reference=sample(p,lead), guide={...reference};
            for (const h of p.sides) {
               // A turn or curl pivots on the live wrist, including during a correction.
               const wrist=reference[h][0];
               const moving=part.drive.some(d=>d.k===h+'W');
               const mode=!moving ? 'wrist' : origin ? 'preview' : 'path';
               let to=wrist;
               if (!moving) to=frame[h][0];
               else if (origin) to=add(frame[h][0],subtract(wrist,origin[h][0]));
               else if (r.shift)
                  to=add(wrist,scale(r.shift[h],(part.b-m.at)/(part.b-part.a)));
               // Fade out only the change of origin, never the learner's movement.
               if (r.anchors[h]?.mode!==mode) {
                  const from=(r.guide || view.guide)?.[h][0];
                  const base=view.guide && moving ? p.frames[p.start][h][0] : to;
                  r.anchors[h]={mode,offset:from && !holding && fade>.1 && subtract(from,base),t};
               }
               const anchor=r.anchors[h];
               const blend=ease(1-(t-anchor.t)/.22);
               if (anchor.offset && !r.arrived && blend) to=add(to,scale(anchor.offset,blend));
               if (r.settle && moving) to=mix(to,frame[h][0],ease(r.settle));
               if (to!==wrist) {
                  const shift=subtract(to,wrist);
                  guide[h]=reference[h].map(j=>add(j,shift));
               }
            }
            show(guide,alpha*fade);
            r.guide=view.guide;
            view.at=m.at; view.lead=lead; view.replaying=demo;
            view.hint=solo || r.arrived ? null : hint;
            const last=r.part===p.parts.length-1;
            if (m.done) {
               say('Hold still','Stop here to finish');
            } else if (r.arrived) {
               say('Return to the final pose',realign?'Match the guide, then finish slowly':'Just hold the pose · No need to repeat');
            } else if (alpha && holding) {
               view.hold=m.hold;
               say('Hold here','When the ring fades, '+direction(p,r.part).toLowerCase());
            } else if (alpha && m.blocked && (waiting || hint)) {
               const {k,reason}=m.blocked;
               // Highlight the movement named by the cue. Keep the independent pose error for scoring.
               if (hint && !k.endsWith('F'))
                  view.hint={hand:k.slice(0,-1),measure:k.endsWith('R')?'palm':'place'};
               if (realign) say('Match the blue hand’s angle','Then keep turning with the guide');
               else if (reason==='jump') say('Slow down','Return to the guide and try again');
               else if (k.endsWith('R')) say('Turn your '+k.slice(0,-1)+' wrist');
               else if (k.endsWith('W')) say(placeHint(k.slice(0,-1),frame,reference));
               else say(tip || direction(p,r.part,k));
            } else if (view.hint) say(tip);
            else if (alpha && fists===null) {
               view.waiting=waiting && !demo;
               movementCue(say,p,m,view.timeline,waiting,demo);
               view.emphasis=start || waiting;
               view.trail=arrows(p,part,waiting?m.slow:null);
            } else if (solo) say('Solo practice');
            if (last && view.hint && !view.detail) view.detail=finishCue;
            r.hold=view.hold; r.title=view.title; r.detail=view.detail;
            if (m.done) {
               r.end ??= t;
               if (t-r.end>(r.issue ? .45 : .15)) {
                  if (e.e>1.1) flag(r.part,hintText(e,frame,target));
                  r.success=!r.fail.size;
                  if (!solo) r.timeline=current.timeline.finish(r.review);
                  mastered=solo && r.success;
                  // The learner may stop short of the reference, right inside the starting pose.
                  r.finishPose=measureFrame(frame,p.sides);
                  const overlap=pose=>poseError(p.poses[p.start],pose,p.sides,startTolerance(p)).e<=.32;
                  r.rest=!mastered && (overlap(r.finishPose) || overlap(p.poses[p.end]));
                  assist=false;
                  levels=levels.map((n,i)=>r.fail.has(i)? Math.max(0,n-1) : Math.min(3,n+1));
                  view.result={id:current.file.id,levels:[...levels],mastered,practiced:now()};
                  go('finish',t);
                  view.hint=null; show(null,0);
                  view.cue=mastered?'success':r.success?'round':'review';
               }
            } else r.end=null;
         }
      }
      if (phase==='finish') {
         const elapsed=t-since;
         if (!solo) view.timeline=round.timeline;
         if (round.success) {
            if (elapsed<.58) view.ring={u:elapsed/.58,sides:round.plan.sides,frame};
            if (mastered) say('Mastered','You can lower your hands');
            else say('Round complete',levels.every(n=>n===3)?'Lower your hands · Next round is solo':'Lower your hands · Start again when ready');
         } else say('Round over','Lower your hands · Next time, '+round.reason.toLowerCase());
         if (round.rest && elapsed>1.8) say('Lower your hands',backToShelf);
      }
      if (fists!==null && phase!=='shelf') say(phase==='review'?'Hold to record again':'Hold to go back');
      if (trace) {
         trace.frame=frame;
         if (trace.axes) {
            trace.stalled=t-round.lastMove;
            trace.failed=[...round.fail];
         }
      }
      return Object.assign(view,{phase,body,solo,attempt});
   }

   return { step, library, sent(ok) { if (phase==='sending') sentResult=ok; } };
}

function hintText(e,frame,guide) {
   if (e.measure==='finger') {
      const change=e.bend===undefined?'Adjust':e.finger===0?(e.bend?'Tuck':'Open'):(e.bend?'Bend':'Extend');
      return change+' your '+e.hand+' '+fingers[e.finger];
   }
   return e.measure==='palm'?'Turn your '+e.hand+' palm':placeHint(e.hand,frame,guide);
}
