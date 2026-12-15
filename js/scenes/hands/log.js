// Opt-in only. All positions are relative to the learner, in millimetres.
// Never serialize the raw frame, the recording, room name or device identity.
import { HANDS, bodyOf, measure, toBody } from '../handtest/judge.js';

const mm = v => v.map(x=>Math.round(x*1000));
const round = x => Math.round(x*1000)/1000;
const degrees = x => Math.round(x*1800/Math.PI)/10;
const yaw = b => Math.atan2(b.f[0],-b.f[1]);
const relativeYaw = (b,base) => {
   const a=yaw(b)-yaw(base);
   return degrees(Math.atan2(Math.sin(a),Math.cos(a)));
};

// Keep only unacknowledged packets. A normal visit must never drain the diagnostic queue.
export function connectLog(storage) {
   const prefix='hands.pending.';
   const backlog=new Set();
   let connected=false, failed=false, retrying=false, saved=0;
   async function post(body) {
      const {session,seq}=JSON.parse(body);
      const res=await fetch('/api/hands-log',{method:'POST',headers:{'Content-Type':'application/json'},
         body,keepalive:true,signal:AbortSignal.timeout(6000)});
      const receipt=res.ok && await res.json();
         if (receipt.session!==session || receipt.seq!==seq) throw Error('Log save not confirmed');
      connected=true;
      if (session===log.status().session && seq>=0) saved++;
   }
   async function retry() {
      if (retrying || !backlog.size) return;
      retrying=true;
      for (const key of [...backlog]) {
         try {
            const body=storage.getItem(key);
            if (body) { await post(body); storage.removeItem(key); }
            backlog.delete(key);
         } catch (err) {
            if (!(err instanceof SyntaxError)) break;
         }
      }
      retrying=false;
   }
   const log=createLog(async packet=>{
      const key=prefix+packet.session+'.'+packet.seq;
      const body=JSON.stringify(packet,(_,v)=>typeof v==='number'?round(v):v);
      let stored=false;
      try { if (storage) { storage.setItem(key,body); stored=true; } } catch { /* full or disabled */ }
      try { await post(body); }
      catch (err) {
         if (!stored) throw err;
         backlog.add(key);
         return;
      }
      if (stored) storage.removeItem(key);
      retry();
   });
   const session=log.status().session;
   try {
      for (let i=0;i<storage?.length;i++) {
         const key=storage.key(i);
         if (key?.startsWith(prefix)) backlog.add(key);
      }
   } catch { /* private mode */ }
   post(JSON.stringify({session,seq:-1,rows:[]})).then(retry,()=>{ failed=true; });
   return {...log,status:()=>({...log.status(),connected,saved,pending:backlog.size}),
      notice:()=>log.status().dropped?'Logs not saved':backlog.size?'Logs pending · '+backlog.size:
         saved?'Logs saved · '+saved:connected?'Logs connected':failed?'Log connection failed':'Connecting to logs…'};
}

export function createLog(send) {
   const session=crypto.getRandomValues(new Uint32Array(2)).join('-');
   let seq=0, rows=[], start, origin, lastKey, lastT, lastFlush, dropped=0;
   function flush() {
      if (!rows.length) return;
      const packet={session,seq:seq++,rows};
      rows=[]; lastFlush=lastT;
      try {
         Promise.resolve(send(packet)).catch(()=>{ dropped++; });
      } catch { dropped++; }
   }

   function frame({t,head,hands},v,trace) {
      if (!Number.isFinite(t)) return;
      const {phase,body}=v;
      // Start at countdown or clip selection. Never log idle hands at the shelf.
      if (phase==='welcome' || (phase==='shelf' && !origin) || (phase==='finish' && !v.result)) return;
      if (!origin && body) {
         origin=bodyOf(head); start??=t; lastFlush=t;
      }
      if (!origin) return;
      const tally=v.timeline?.tally, half=v.timeline?.pairs?v.timeline.half:undefined;
      const key=[phase,!!body,v.attempt,v.title,v.detail,tally,half,v.solo,!!v.guide,v.hint?.hand,v.replaying,v.waiting,trace.part,trace.after,
         trace.hold!==undefined,trace.skipped,trace.interpolated,trace.blocked?.reason,trace.blocked?.k,
         trace.onPath,trace.near,trace.accepted,trace.gap,trace.missing,trace.restart,trace.done].join('|');
      if (key===lastKey && t>=lastT && t-lastT<1/15-1e-6) return;
      lastKey=key; lastT=t;
      const row={ms:Math.round((t-start)*1000),phase,attempt:v.attempt,solo:v.solo,
         guideAlpha:phase==='follow' ? (v.guide ? round(v.alpha) : 0) : undefined,hintHand:v.hint?.hand,
         head:null,hands:{},title:v.title,part:trace.part,after:trace.after,span:trace.span,
         detail:v.detail,tally,half,cue:v.cue,
         at:v.at,lead:v.lead,replay:v.replaying,waiting:v.waiting,hold:trace.hold,skipped:trace.skipped,
         blocked:trace.blocked,slow:trace.slow,missing:trace.missing,restart:trace.restart,
         error:trace.error || undefined,hint:v.hint?.measure,done:trace.done,failed:trace.failed};
      if (body && phase!=='shelf') {
         row.head={mm:mm(toBody(origin,head.o)),yaw:relativeYaw(bodyOf(head),origin),
            bodyMM:mm(toBody(origin,body.o)),bodyYaw:relativeYaw(body,origin),
            pitch:degrees(Math.atan2(head.d[1],Math.hypot(head.d[0],head.d[2])))};
         for (const h of HANDS) {
            const j=trace.frame?.[h];
            if (!j) continue;
            const pose=measure(j,h), target=trace.target?.[h], blue=v.guide?.[h];
            const fixed=i=>mm(toBody(origin,hands[h].joints[i]));
            row.hands[h]={fixed:fixed(0),local:mm(j[0]),fixedTip:fixed(9),tip:mm(j[9]),
               pointing:pose.d.map(round),normal:pose.n.map(round),
               target:target && mm(target.w),targetNormal:target?.n.map(round),targetPointing:target?.d.map(round),
               blue:blue && mm(blue[0]),blueTip:blue && mm(blue[9])};
         }
      }
      if (trace.axes) {
         const {axes,progress,peak,jump,near,onPath,accepted,gap,stalled,from,interpolated}=trace;
         Object.assign(row,{axes,progress,peak,jump,near,onPath,accepted,gap,stalled,from,interpolated});
      }
      rows.push(row);
      if (t-lastFlush>=.75 || rows.length>=20 || phase==='finish' || phase==='shelf') flush();
      if (phase==='shelf') origin=null;
   }

   return {frame,flush,status:()=>({session,packets:seq,dropped})};
}
