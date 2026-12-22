// Shared XR lifetime and optional raw capture for independent hand experiments.
import { createHardware } from './hardware.js';

// Keep experiments out of the practice summaries and offline retry queue.
function rawLog(fields) {
   const session=crypto.getRandomValues(new Uint32Array(2)).join('-');
   const status=document.getElementById('hands-status');
   let rows=[],seq=0,pending=0,saved=0,failed=false,connected=false;
   const notice=()=>failed?'Raw frames missing':saved?'Raw batches saved · '+saved:
      connected?'Logs connected':'Connecting to logs…';
   async function post(i,batch) {
      if(pending>=16) { failed=true;return; }
      pending++;
      try {
         const res=await fetch('/api/hands-raw',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({session,seq:i,rows:batch}),signal:AbortSignal.timeout(6000)});
         const receipt=res.ok && await res.json();
         if(receipt.session!==session || receipt.seq!==i)throw Error('Missing receipt');
         connected=true;
         if(i>=0)saved++;
      } catch { failed=true; }
      finally {
         pending--;
         if(status)status.textContent=notice();
      }
   }
   function flush() {
      if(rows.length) { post(seq++,rows);rows=[]; }
   }
   post(-1,[]);
   return {flush,notice,get saved(){return saved;},frame(frame,v) {
      rows.push({...frame,body:v.body,event:v.event,hover:v.hover?.id,armed:v.armed,
         recording:v.recording,...fields(v),loops:v.loops.map(l=>({time:l.time,paused:l.paused}))});
      if(rows.length===12)flush();
   }};
}

export function experiment(name,createLab,createView,fields) {
   const key=name+'Cleanup',debug=name+'Debug';
   let cleanup;
   function init(model,ctx={},ctxForever={}) {
      ctxForever[key]?.();
      const {keepWorld,cameraNow,hardwareFrame}=createHardware(window.clay);
      const screen=createView(model);
      const log=window.onlyScene===name+'lab' && window.handsRaw ? rawLog(fields):null;
      if(log) {
         window.addEventListener('pagehide',log.flush);
         document.addEventListener('visibilitychange',log.flush);
      }
      const widgets=window.suppress_vrWidgets;
      window.suppress_vrWidgets=true;
      let lab=createLab(),last,dead=false,fed=false,errors=0,xr=false,emptySince;
      function process(frame) {
         const v=last=lab.step(frame);
         if(!fed && xr)log?.frame(frame,v);
         if(frame.hands.left||frame.hands.right)emptySince=undefined;
         else emptySince??=frame.t;
         const hint=xr && frame.t-emptySince>1.5?'Raise your hands  ·  Set down controllers':'Hold a fingertip on a button';
         screen.draw(v,log?hint+'  /  '+log.notice():hint);
      }
      model.animate(()=>{
         if(dead||fed)return;
         try {
            keepWorld();
            if(xr!==window.isXR()) {
               // The inline canvas and the headset have different tracking origins.
               xr=window.isXR(); lab=createLab();emptySince=undefined;
               if(!xr)log?.flush();
            }
            process(hardwareFrame(cameraNow()));
         } catch(e) {
            if(!errors++)console.error(name+' experiments',e);
         }
      });
      window[debug]={
         feed(frame){fed=!!frame;if(fed)process(frame);},
         state(){return {body:last?.body,mode:last?.mode,buttons:last?.buttons,hint:last?.hint,
            live:Object.keys(last?.live||{}),contacts:last?.contacts,armed:last?.armed,ready:last?.ready,
            pinned:!!last?.pin,loops:last?.loops.length,version:last?.clay?.version,
            boat:last?.boat,mill:last?.mill,saved:log?.saved,errors};}
      };
      cleanup=ctxForever[key]=()=>{
         dead=true;
         if(log) {
            window.removeEventListener('pagehide',log.flush);
            document.removeEventListener('visibilitychange',log.flush);
            log.flush();
         }
         window.suppress_vrWidgets=widgets;
         screen.dispose();
         delete window[debug];delete ctxForever[key];
      };
   }
   return {init,deinit(){cleanup?.();cleanup=null;}};
}
