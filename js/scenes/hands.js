// Hands That Wait for You. See doc/hands.md for the practice guide.
import { createHardware } from './handtest/hardware.js';
import { createPractice } from './hands/session.js';
import { createLibrary } from './hands/share.js';
import { createView } from './hands/draw.js';
import { connectLog } from './hands/log.js';
import { audioContext } from '../util/positional-audio.js';

function sound(cue) {
   const a=audioContext;
   if (!a || a.state==='closed') return;
   if (a.state==='suspended') a.resume().catch(()=>{});
   const tones={start:[660],stop:[440],ready:[550],review:[494],round:[740],success:[740,988]}[cue];
   tones.forEach((hz,i)=>{
      const o=a.createOscillator(),g=a.createGain(), t=a.currentTime+i*.105;
      o.frequency.value=hz;
      g.gain.setValueAtTime(0,t);
      g.gain.linearRampToValueAtTime(cue==='ready'?.024:.052,t+.014);
      g.gain.exponentialRampToValueAtTime(.0001,t+.32);
      o.connect(g).connect(a.destination);
      o.start(t); o.stop(t+.33);
   });
}

let cleanup;
export const init = async (model,ctx={},ctxForever={}) => {
   ctxForever.handsCleanup?.();
   const params=new URLSearchParams(location.search);
   const room = params.get('handsRoom') || 'class';
   let storage;
   try { storage=window.localStorage; } catch { /* private mode */ }
   const log=window.handsDiagnostics ? connectLog(storage) : null;
   const status=log && document.getElementById('hands-status');
   if (log) {
      window.addEventListener('pagehide',log.flush);
      document.addEventListener('visibilitychange',log.flush);
   }
   const validRoom=/^[a-zA-Z0-9_-]{1,32}$/.test(room);
   const library=createLibrary(validRoom?room:'local',storage);
   const practice=createPractice(library);
   const {keepWorld,cameraNow,hardwareFrame}=createHardware(window.clay);
   const screen=createView(model);
   const widgets=window.suppress_vrWidgets;
   window.suppress_vrWidgets=true;
   let dead=false,fed=false,errors=0,lastError='',last=null,shown=0,mastered=false;
   let offline=false,pending=false,saved=false,stamp='',nextRefresh=0;
   let missingSince;
   const refresh=async()=>{
      if (pending || !validRoom) return;
      pending=true;
      try { await library.refresh(); offline=false; }
      catch { offline=true; }
      finally { pending=false; }
   };
   const process = frame => {
      if (!last || last.phase==='welcome' || last.phase==='shelf') {
         const clips=library.list(), key=clips.map(c=>c.id).join();
         if (stamp!==key && !last?.shelf.some(c=>c.holding)) { practice.library(clips); stamp=key; }
         if(performance.now()>=nextRefresh) { nextRefresh=performance.now()+3500; refresh(); }
      }
      const trace=log && !fed && window.isXR() ? {} : undefined;
      const v=practice.step(frame,trace);
      if (!fed && window.isXR() && !frame.hands.left && !frame.hands.right) missingSince ??= frame.t;
      else missingSince=undefined;
      if (v.keep) library.keep(v.keep);
      if (v.publish) {
         saved=false;
         if(!validRoom)practice.sent(false);
         else library.publish(v.publish).then(()=>{
            if(!dead){ saved=true;practice.sent(true); }
         },()=>{ if(!dead)practice.sent(false); });
      }
      if (v.result) { library.remember(v.result); mastered=v.result.mastered; }
      if ((v.phase==='welcome' || v.phase==='shelf') && frame.t-missingSince>1) {
         v.title='Turn on hand tracking';
         v.detail='Set down your controllers and raise your hands';
         v.extra='';
      }
      if (v.phase==='shelf') {
         if(!validRoom)v.extra='Invalid room name · Local practice only';
         else if(library.temporary)v.extra='Storage blocked · Local data will be lost on close';
         else if(offline)v.extra='Offline · You can still record on this device';
      }
      if (log) {
         const notice=log.notice();
         if (status && status.textContent!==notice) status.textContent=notice;
         if (v.title && (v.phase==='welcome' || v.phase==='shelf' || !v.extra))
            v.extra=[v.extra,notice].filter(Boolean).join(' · ');
      }
      if (trace) log.frame(frame,v,trace);
      else log?.flush();
      if (v.cue && !fed) sound(v.cue);
      last=v;
      shown=screen.draw(v,frame.t);
   };
   model.animate(()=>{
      if(dead)return;
      try {
         keepWorld();
         if(!fed)process(hardwareFrame(cameraNow()));
      } catch (err) {
         if(err.message!==lastError)console.error('Hands practice error',err);
         lastError=err.message; errors++;
      }
   });
   window.handsDebug={
      feed(frame){ fed=!!frame; if(fed)process(frame); },
      state(){return {
         camera:cameraNow(),phase:last?.phase,title:last?.title,detail:last?.detail,room,
         clips:library.list().length, shelf:last?.shelf.map(c=>({center:c.center,label:c.label})),
         errors,lastError,hands:shown,ring:!!last?.ring,solo:last?.solo,at:last?.at,lead:last?.lead,
         hint:last?.hint,alpha:last?.alpha,attempt:last?.attempt,replaying:last?.replaying,
         hold:last?.hold,trail:!!last?.trail,timeline:last?.timeline,
         saved,mastered,offline,diagnostics:log?.status(),extra:last?.extra
      };}
   };
   cleanup=ctxForever.handsCleanup=()=>{
      dead=true;
      if (log) {
         window.removeEventListener('pagehide',log.flush);
         document.removeEventListener('visibilitychange',log.flush);
         log.flush();
      }
      window.suppress_vrWidgets=widgets;
      screen.dispose();
      delete window.handsDebug;
      delete ctxForever.handsCleanup;
   };
};
export const deinit = () => { cleanup?.(); cleanup=null; };
