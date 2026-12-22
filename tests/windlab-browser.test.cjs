const {hand,grip,withHeadset}=require('./hand-experiments.cjs');
const {fan,flick}=require('./windlab.test.cjs');
const assert=require('node:assert/strict');

withHeadset(async(page,base,packets)=>{
   await page.goto(base+'/?wind=1');
   assert.equal(await page.title(),'Wind lab');
   await page.waitForFunction(()=>!!window.windDebug?.state().body);
   assert.equal(await page.locator('.webvr-ui-button').innerText(),'Start wind lab');
   // Render each real Web Audio graph without a speaker. Check the signal,
   // the silent tail after exit, and a source switching ears after a turn.
   const levels=await page.evaluate(async()=>{
      const {ambience}=await import('/js/scenes/windlab/audio.js');
      const {createLab}=await import('/js/scenes/windlab/lab.js');
      const v=createLab().step({head:{o:[0,.285,.43],d:[0,0,-1]},hands:{},t:0});
      const result=[];
      const turns=[0,Math.PI].map(yaw=>({yaw,eye:[0,0,0],splash:{power:1,x:.4,z:0}}));
      for(const layer of [{},{wind:{peak:0,puffs:[{power:1,r:0,limit:1,dx:1,dz:0,x:0,z:0}]}},
         {grass:[{x:0,z:0,dx:1,dz:0}]},{boat:{...v.boat,belly:1}},{mill:{speed:3,angle:0}},
         {boat:{...v.boat,vx:.06}},...turns,...turns.map(p=>({...p,rate:24000})),
         {wind:{peak:.12,puffs:[]}},{mill:{speed:-3,angle:0}}]) {
         const hz=layer.rate||48000,ctx=new OfflineAudioContext(2,hz,hz),sound=ambience(ctx);
         sound.update({...v,...layer});
         const stop=ctx.suspend(.45),render=ctx.startRendering();
         await stop;sound.mute();await ctx.resume();
         const out=await render;
         const rms=(ch,a,b)=>Math.sqrt(out.getChannelData(ch).subarray(a,b).reduce((s,x)=>s+x*x,0)/(b-a));
         result.push([rms(0,hz/6,hz*.4),rms(1,hz/6,hz*.4),rms(0,hz*.85,hz)+rms(1,hz*.85,hz)]);
         sound.dispose();
      }
      return result;
   });
   assert.deepEqual(levels[0],[0,0,0]);
   assert(levels.slice(1).every(([l,r,end])=>l+r>.001 && l+r<.4 && end<.0001),JSON.stringify(levels));
   for(const i of [6,8])assert(levels[i][1]>1.2*levels[i][0] && levels[i+1][0]>1.2*levels[i+1][1]);
   let t=1;
   const feed=async (list,left=[])=>page.evaluate(({list,left,t})=>{
      const {o,f}=windDebug.state().body;
      const world=([x,y,z])=>[o[0]-f[1]*x-f[0]*z,o[1]+y,o[2]+f[0]*x-f[1]*z];
      const pose=h=>h && {joints:h.joints.map(world)};
      for(const [i,h] of list.entries())windDebug.feed({t:t+=1/60,head:{o:world([0,.285,.43]),d:[f[0],0,f[1]]},
         hands:{left:pose(left[i]),right:pose(h)}});
      return windDebug.state();
   },{list,left,t:(t+=list.length/60)-list.length/60});
   async function shot(name) {
      if(!process.env.WIND_SHOT)return;
      await page.waitForTimeout(400);
      await page.screenshot({path:process.env.WIND_SHOT+name+'.png',timeout:60000});
   }
   let v=await feed([null]);
   const startX=v.boat.x;
   const landscape=()=>page.evaluate(()=>{
      const parts=['windBank','windGrass','windLake'].map(name=>clay.getMesh(name));
      if(!parts.every(m=>m?.length && m.every(Number.isFinite)))throw Error('Invalid landscape mesh');
      const {program,uniform}=clay.clayPgm.program;
      const boat=clay.gl.getUniform(program,uniform.uWindBoat);
      const hands=[];
      let seeds=0,sky=0,lowered=0,still=false;
      function visit(node,parent) {
         if(node.ignore)return;
         if(node.getForm()==='windStill')still=node.get('flags').uWindSky && clay.getMesh('windStill').length>16000;
         if(node.getForm()?.startsWith('windLoop')) {
            const mesh=clay.getMesh(node.getForm());
            if(!(mesh?.length>1000*16) || !mesh.every(Number.isFinite))throw Error('Missing full hand surface');
            if(node.get('flags').uWindSky) {
               if(node.get('opacity')>.5)throw Error('Opaque sky hand');
               if(parent.getMatrix()[13]===0)lowered++;
               sky++;
            } else hands.push(node.getForm());
         }
         if(node.getForm()==='windSeeds') {
            const mesh=clay.getMesh('windSeeds');
            if(!mesh?.length || !mesh.every(Number.isFinite))throw Error('Invalid wind seeds');
            seeds=mesh.length;
         }
         for(let i=0;i<node.nChildren();i++)visit(node.child(i),node);
      }
      visit(clay.model);
      let blades=0;
      for(let i=7;i<parts[1].length;i+=16)if(parts[1][i]<0)blades++;
      return {blades,lake:parts[2].length,reflectionX:boat[0],hands,seeds,sky,lowered,still,
         reflectionY:clay.gl.getUniform(program,uniform.uWindBoatY),
         bent:parts[0].some((x,i)=>i%16===6 && x>.01),
         rough:parts[2].some((x,i)=>i%16===13 && x>.015),
         handScale:clay.gl.getUniform(program,uniform.uWindHandY)[0],
         waterPatch:clay.gl.getUniform(program,uniform.uWindPatch)[2]};
   });
   const table=await landscape();
   assert(!table.rough && table.handScale===1);
   assert(!table.seeds && !table.sky);
   assert(Math.abs(table.reflectionX-startX)<1e-6);
   await shot('start');
   const button=async id=>{
      const b=v.buttons.find(b=>b.id===id);
      assert(b && !b.disabled,'unavailable '+id);
      v=await feed([null,...Array(id.startsWith('remove')||id==='reset'?47:33).fill(hand(...b.center)),null]);
   };
   const shoreButton=hand(...v.buttons.find(b=>b.id==='shore').center);
   v=await feed(Array(26).fill(shoreButton),Array.from({length:26},(_,i)=>
      grip(startX,.04+.004*Math.min(i,16),.115,'left')));
   const frozen=await landscape();
   assert(v.mode==='shore' && !v.loops && frozen.still && v.boat.held.side==='left');
   assert(Math.abs(frozen.reflectionY-.064)<1e-6);
   await shot('frozen');
   await button('table');
   assert(!(await landscape()).still);
   await button('reset');
   v=await feed(flick(1));
   assert(v.ready && v.mill.speed>3);
   await button('keep');await button('shore');
   for(let i=0;i<90 && !v.contacts.length;i++)v=await feed([null]);
   assert(v.contacts.some(h=>h.id==='loop0' && h.blade!==undefined));
   assert.equal((await landscape()).lowered,1,'a hand touching the mill was lifted above the island');
   await button('table');await button('reset');
   for(const z of [.115,0]) {
      v=await feed([...Array(24).fill(fan(-.24,z)),
         ...Array.from({length:23},(_,i)=>fan(-.24+.006*i,z)),...Array(15).fill(fan(-.108,z))]);
      assert(v.ready && !v.buttons[0].disabled);
      await shot('ready');
      await button('keep');assert(!v.ready);
      v=await feed(Array(20).fill(null));
      assert.equal(v.errors,0);
      await shot(z?'boat':'mill');
   }
   assert(v.boat.x>startX+.05 && v.mill.speed>.1 && v.loops===2);
   const windy=await landscape();
   assert(windy.rough,'the local gust did not reach the water mesh');
   assert(windy.bent && windy.hands.length===2);
   assert(windy.seeds>0 && windy.seeds<=56*7*3*16 && !windy.sky);
   assert.equal(v.buttons.filter(b=>b.id.startsWith('remove')).length,1);
   await button('speed1');
   assert.equal(v.buttons.find(b=>b.id==='speed1').label,'2×');
   await shot('speed');
   const angle=v.mill.angle;
   await button('shore');
   assert.equal(v.mode,'shore');
   const near=await landscape();
   assert(Math.abs(near.handScale-1/40)<1e-6,'the miniature hand is at the wrong waterline');
   assert(!table.blades && near.blades>0 && near.lake>table.lake);
   assert.deepEqual(near.hands,[]);
   assert(near.seeds>0);
   assert(near.sky>0,'the active stroke must reach the miniature sky');
   await shot('shore');
   await feed(Array.from({length:11},(_,i)=>hand(.07,-.35-.01*i,-.31)));
   assert((await landscape()).waterPatch>0,'no local water field reached the shader');
   const map=await page.evaluate(()=>{
      const data=window._canvas_txtr.find(t=>t?.src instanceof ImageData && t.src.width===128)?.src.data;
      return data && data.some((x,i)=>i%4===3 && x>128) && data.some((x,i)=>i%4===3 && x<128 && x>0);
   });
   assert(map,'the local texture should contain both raised and lowered water');
   await feed(Array(55).fill(null));
   assert.equal((await landscape()).waterPatch,0);
   await button('boat');
   assert.equal(v.mode,'boat');
   const deck=await landscape();
   assert.deepEqual(deck.hands,[]);
   assert(deck.seeds>0);
   assert(deck.blades<near.blades,'far banks should shed the close blades');
   await shot('aboard');
   await button('table');
   assert.equal(v.mode,'table');
   assert(v.loops===2 && v.mill.angle>angle);
   assert.equal((await landscape()).hands.length,2);
   assert.equal((await landscape()).sky,0);
   await button('select0');
   assert.equal(v.buttons.find(b=>b.id==='speed0').label,'1×');
   await button('pause0');
   assert.equal(v.buttons.find(b=>b.id==='pause0').label,'Play');
   await shot('paused');
   await button('remove0');
   assert(v.loops===1 && v.errors===0);
   assert.equal(v.buttons.find(b=>b.id==='speed0').label,'2×');
   await shot('delete');
   await button('reset');
   v=await feed(Array.from({length:105},(_,i)=>{
      const angle=i*Math.PI/24;
      return fan(.03+.12*Math.cos(angle),.055+.10*Math.sin(angle),.13);
   }));
   assert(v.ready && v.hint.includes('Circle ready'));
   await button('keep');
   v=await feed(Array(90).fill(null));
   assert(v.loops===1 && !v.errors && (await landscape()).seeds>0);
   await button('reset');
   await button('boat');
   v=await feed([...Array.from({length:25},(_,i)=>hand(.39,-.255,-.04+i*.25/24)),
      ...Array.from({length:8},(_,i)=>hand(.39,-.255+i*.01,.21)),null]);
   assert(v.ready && v.boat.x>startX && v.mode==='boat');
   await shot('paddle');
   await button('keep');
   const x=v.boat.x;
   v=await feed(Array(120).fill(null));
   assert(v.loops===1 && v.boat.x>x+.01 && !v.ready && !v.errors);
   assert.equal((await landscape()).hands.length,1,'a rowing hand must remain visible on deck');
   await shot('row');
   await button('table');await button('remove0');
   assert.equal(v.loops,0);
   assert.deepEqual(packets,[]);
   // IWER uses the viewport as its stereo framebuffer. Limit software rendering
   // stalls so that we exercise a continuous tracked stroke, not lost frames.
   await page.setViewportSize({width:304,height:248});
   await page.getByRole('link',{name:'Enable raw diagnostics'}).click();
   await page.getByText('Logs connected').waitFor();
   assert(packets.every(p=>!p.rows.length));
   await page.locator('.webvr-ui-button').click();
   await page.evaluate(()=>{device.primaryInputMode='hand'});
   await page.waitForFunction(()=>isXR() && handtracking && windDebug.state().saved>1);
   assert.equal(await page.evaluate(async()=>(await import('/js/util/positional-audio.js')).audioContext.state),'running');
   // The shared audio module suspends on blur even if the headset is visible.
   const clock=await page.evaluate(async()=>{
      const {audioContext}=await import('/js/util/positional-audio.js');
      const before=audioContext.currentTime;
      window.dispatchEvent(new Event('blur'));
      return before;
   });
   await page.waitForFunction(async before=>{
      const {audioContext}=await import('/js/util/positional-audio.js');
      return audioContext.state==='running' && audioContext.currentTime>before+.25;
   },clock);
   // Finish each software-rendered frame before submitting another. Otherwise
   // SwiftShader queues several frames and then stalls mid-gesture.
   await page.evaluate(()=>{
      const gl=clay.gl,pixel=new Uint8Array(4);
      function present() {
         if(!isXR())return;
         gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
         requestAnimationFrame(present);
      }
      present();
   });
   const raw=packets.flatMap(p=>p.rows).find(r=>r.phase==='wind'&&r.hands.right?.joints.length===25 && r.body);
   assert(raw && raw.boat && raw.mill && raw.mode==='table' && raw.loops.length===0);
   assert(Array.isArray(raw.contacts));
   assert(raw.rates.length===0 && raw.selected===null);
   assert(raw.current.every(Number.isFinite) && raw.aboard.length===0 && raw.stroke.turn===0);
   assert(raw.seeds===0 && raw.seedHits===0 && raw.skyHands===0 && !raw.splash);
   assert.equal(raw.waterContacts+raw.localWaveMM,0);
   const offset=await page.evaluate(({o,j})=>{
      const {x,y,z}=device.hands.right.position;
      return [x,y,z].map((v,i)=>v+o[i]-j[i]);
   },{o:raw.body.o,j:raw.hands.right.joints[9]});
   const move=p=>page.evaluate(p=>device.hands.right.position.set(...p),p.map((n,i)=>n+offset[i]));
   await move([-.21,.06,.05]);
   await page.waitForTimeout(200);
   // Drive the emulator on its own frames. Per-sample Playwright round trips
   // make a single sweep look like a sequence of stops under software GL.
   await page.evaluate(async ([x,y,z])=>{
      for(let i=1;i<=16;i++) {
         await new Promise(requestAnimationFrame);
         device.hands.right.position.set(x-.21+i*.009,y+.06,z+.05);
      }
   },offset);
   await page.waitForFunction(()=>windDebug.state().ready);
   await move(await page.evaluate(()=>windDebug.state().buttons[0].center));
   await page.waitForFunction(()=>windDebug.state().loops===1);
   await move(await page.evaluate(()=>windDebug.state().buttons.find(b=>b.id==='speed0').center));
   await page.waitForFunction(()=>windDebug.state().buttons.some(b=>b.id==='speed0' && b.label==='2×'));
   await move(await page.evaluate(()=>windDebug.state().buttons.find(b=>b.id==='shore').center));
   await page.waitForFunction(()=>windDebug.state().mode==='shore');
   await move(await page.evaluate(()=>windDebug.state().buttons.find(b=>b.id==='boat').center));
   await page.waitForFunction(()=>windDebug.state().mode==='boat');
   await move(await page.evaluate(()=>windDebug.state().buttons.find(b=>b.id==='table').center));
   await page.waitForFunction(()=>windDebug.state().mode==='table');
   await page.waitForFunction(n=>windDebug.state().saved>n,packets.length);
   assert(packets.some(p=>p.rows.some(r=>r.phase==='wind'&&r.event==='loop'&&r.kept?.side==='right')));
   assert(packets.some(p=>p.rows.some(r=>r.event==='speed0' && r.selected===0 && r.rates[0]===2 &&
      r.audioState==='running' && r.audioHz>0)));
   const playing=packets.flatMap(p=>p.rows).filter(r=>r.loops.length && r.xrVisibility==='visible');
   assert(playing.some(r=>r.gusts>0 && r.airPeak>0),'missing gust or circulating air in XR log');
   assert(playing.some(r=>r.audioRms>.0001),'the XR wind mix stayed silent after blur');
   async function sampleMix(visibility) {
      const start=packets.length;
      await page.evaluate(state=>device.updateVisibilityState(state),visibility);
      await page.waitForFunction(n=>windDebug.state().saved>=n+3,start);
      return packets.slice(start).flatMap(p=>p.rows).filter(r=>r.xrVisibility===visibility);
   }
   const covered=await sampleMix('visible-blurred');
   assert(covered.length>=12 && covered.slice(-6).every(r=>r.audioRms<.0001),'sound continued behind a menu');
   const back=await sampleMix('visible');
   assert(back.some(r=>r.audioRms>.0001),'the mix did not resume on return');
   for(const mode of ['shore','boat','table'])
      assert(packets.some(p=>p.rows.some(r=>r.mode===mode && r.event===mode && r.loops.length===1 && r.eye.every(Number.isFinite))));
   assert.equal(await page.evaluate(()=>windDebug.state().errors),0);
   console.log('Wind entry, two recorded hands, world motion, WebXR input and opt-in logs passed');
}).catch(e=>{console.error(e);process.exitCode=1});
