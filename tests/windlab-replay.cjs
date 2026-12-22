// Replay a local raw wind session without copying joint data into the repo.
// The pose stream is fixed. A changed boat may move away from the old hands.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const load=require('./esm.cjs');

// Count distinct seeds making continuous turns in the recorded direction.
// A seed crossing the centre or leaving the patch starts over.
function observeOrbit({x,z,sign,r}) {
   const tracks=new WeakMap(),counts={half:0,full:0};
   let frame=0;
   return {counts,step(seeds) {
      frame++;
      for(const seed of seeds) {
         const dx=seed.x-x,dz=seed.z-z,d=Math.hypot(dx,dz);
         if(d<.3*r || d>1.6*r)continue;
         const a=Math.atan2(dz,dx),p=tracks.get(seed),delta=a-(p?.a??a);
         const turn=p?.frame===frame-1?Math.max(0,p.turn+sign*Math.atan2(Math.sin(delta),Math.cos(delta))):0;
         const peak=p?.peak||0;
         if(peak<Math.PI && turn>=Math.PI)counts.half++;
         if(peak<2*Math.PI && turn>=2*Math.PI)counts.full++;
         tracks.set(seed,{a,frame,turn,peak:Math.max(peak,turn)});
      }
   }};
}

async function replay(file) {
   if(!file)throw Error('Pass a local raw wind .ndjson file');
   const packets=fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line))
      .filter(p=>p.seq>=0).sort((a,b)=>a.seq-b.seq);
   for(const [i,p] of packets.entries()) {
      assert(p.seq===i && p.session===packets[0].session,'Missing or duplicate batch, or mixed sessions');
      assert(p.rows.every(r=>r.phase==='wind'),'Expected only wind frames');
   }
   const rows=packets.flatMap(p=>p.rows),{createLab}=await load('js/scenes/windlab/lab.js');
   const {yawOf}=await load('js/scenes/miniature/mapping.js');
   assert(rows.length,'Empty wind session');
   const events={},times=[],circles=[];
   let take,observer;
   let lab=createLab(),origin,entries=1;
   function measure() {
      let start,seconds=0,bank=0,peak=0,turn=0,stuck=0,longest=0,angle=0,previous;
      return {add(b,dt,boarding) {
         if(boarding) { start=null;previous=undefined;stuck=0; }
         start??={...b};
         seconds+=dt;
         // Sessions from the old circular channel only recorded position.
         if(b.outer??Math.hypot(b.x,b.z)>=.16499) { bank+=dt;stuck+=dt; }
         else stuck=0;
         longest=Math.max(longest,stuck);
         const a=Math.atan2(b.x,b.z),d=a-(previous??a);
         angle+=Math.atan2(Math.sin(d),Math.cos(d));
         previous=a;
         peak=Math.max(peak,Math.hypot(b.x-start.x,b.z-start.z));
         turn=Math.max(turn,Math.abs(b.heading-start.heading));
      },result:()=>({seconds:+seconds.toFixed(1),outerPercent:+(100*bank/seconds).toFixed(1),
         longestOuterSeconds:+longest.toFixed(2),netLaps:+(angle/(2*Math.PI)).toFixed(2),
         maxDistanceMM:+(peak*1000).toFixed(2),maxTurnDeg:+(turn*180/Math.PI).toFixed(1)})};
   }
   const original=measure(),updated=measure();
   let mismatch=0,maxSeatError=0,active=0,wet=0,peak=0;
   for(const [i,r] of rows.entries()) {
      // A new XR entry recreates the lab and its fixed table origin. The
      // logger belongs to the page, so two entries can share one raw file.
      if(r.body) {
         const key=JSON.stringify(r.body);
         if(origin && origin!==key) { lab=createLab();entries++; }
         origin=key;
      }
      const t=performance.now(),v=lab.step(r);
      times.push(performance.now()-t);
      if(v.mini) {
         assert(Number.isFinite(v.shallows.peak),'Non-finite water height');
         if(v.shallows.active)active++;
         if(v.shallows.contacts)wet++;
         peak=Math.max(peak,v.shallows.peak);
      }
      if(v.kept?.orbit) {
         take=v.loops.at(-1);
         observer=observeOrbit(take.orbit);
         circles.push({keptAt:+(r.t-rows[0].t).toFixed(2),frames:take.frames.length,
            duration:+take.duration.toFixed(2),seeds:observer.counts});
      }
      if(observer) {
         if(take.paused || take.placement || !v.loops.includes(take))observer=null;
         else observer.step(v.cloud.seeds);
      }
      if(v.event)events[v.event]=(events[v.event]||0)+1;
      if(v.mode!==r.mode)mismatch++;
      if(v.mode==='boat') {
         // In room space, the bow must stay aligned with the player's boarding direction.
         const a=yawOf(v.mini.toWorld)+v.boat.heading-v.mini.body.yaw-Math.PI/2;
         maxSeatError=Math.max(maxSeatError,Math.abs(Math.atan2(Math.sin(a),Math.cos(a))));
      }
      if(r.mode==='boat') {
         const dt=(rows[i+1]?.t??r.t)-r.t;
         const boarding=rows[i-1]?.mode!=='boat';
         original.add(r.boat,dt,boarding);updated.add(v.boat,dt,boarding);
      }
   }
   times.sort((a,b)=>a-b);
   console.log({frames:rows.length,batches:packets.length,entries,mismatchedViews:mismatch,events,
      simP95ms:+times[Math.floor(times.length*.95)].toFixed(3)});
   if(active)console.log({localWaterFrames:active,contactFrames:wet,localPeakMM:+(1000*peak).toFixed(2)});
   if(circles.length)console.log('Seed turns during circular playback',JSON.stringify(circles));
   if(rows.some(r=>r.mode==='boat'))console.log({recorded:original.result(),replayed:updated.result(),
      maxSeatErrorDeg:+(maxSeatError*180/Math.PI).toFixed(4)});
   assert(maxSeatError<1e-6,'The boat turned away from the seated player');
}
module.exports={observeOrbit};
if(require.main===module)replay(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
