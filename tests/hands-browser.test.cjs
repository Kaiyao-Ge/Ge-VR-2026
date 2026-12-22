// Two clean browser profiles using the real scene & sharing routes. All writes go to a temporary directory.
// As for handtest-browser, configure NODE_PATH / LD_LIBRARY_PATH for the local Playwright install.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { takeFrames, makeHand, IDLE_PINCH, IDLE_OPEN, FISTS } = require('./handtest.test.cjs');
const load = require('./esm.cjs');
const express = require('../server/node_modules/express');

(async () => {
   const app = express(), dir = await fs.mkdtemp(path.join(os.tmpdir(),'hands-play-'));
   app.use(require('../server/node_modules/body-parser').json({limit:'5mb'}));
   const logs=[];
   app.post('/api/hands-log', (req,res,next)=>{ logs.push(req.body); next(); });
   require('../server/hands.js')(app,dir,path.join(dir,'private'));
   app.use(express.static('.'));
   app.post('/set', (req,res)=>res.end());
   const server = await new Promise(resolve=>{
      const s=app.listen(0,'127.0.0.1',()=>resolve(s));
   });
   const url = 'http://127.0.0.1:'+server.address().port+'/?handsRoom=lab';
   const J=await load('js/scenes/handtest/judge.js');
   const errors=[],uploads=[];
   let browser;
   try {
      browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
      const open = async (name) => {
         const page = await browser.newPage({viewport:{width:1040,height:780}});
         const remoteScripts=[];
         page.setDefaultTimeout(18000);
         if (name!=='teacher') await page.addInitScript(()=>{
            window.captureRequests=[];
            navigator.mediaDevices.getUserMedia=opts=>{captureRequests.push(opts);return Promise.reject(new Error('Requested device not found'));};
         });
         if (name==='device') {
            const bundle=path.resolve(path.dirname(require.resolve('iwer')),'../build/iwer.js');
            await page.addInitScript({content:await fs.readFile(bundle,'utf8')+`
               window.device=new IWER.XRDevice({...IWER.metaQuest3,supportedSessionModes:['inline','immersive-ar']});
               device.installRuntime({forceInstall:true});
            `});
         }
         page.on('pageerror',e=>{ if (!/Empty gltf model|Requested device not found/.test(e.message)) errors.push(e.message); });
         page.on('console',m=>{ if (m.type()==='error'&&!/404|Empty gltf model|Failed to acquire camera feed|Requested device not found/.test(m.text())) errors.push(m.text().slice(0,215)); });
         page.on('request',r=>{if (r.method()==='POST'&&r.url().includes('/api/hands/'))uploads.push({name,body:r.postDataJSON()});});
         await page.routeWebSocket(/^ws:/,s=>{
            s.send(JSON.stringify({type:'welcome',clientID:0}));
            s.send(JSON.stringify({global:'clients',value:[0]}));
         });
         await page.route(/^https:\/\//,r=>{
            if(r.request().resourceType()==='script')remoteScripts.push(r.request().url());
            return r.fulfill({status:200,contentType:'application/javascript',body:''});
         });
         await page.goto(name==='device'?new URL('/?hands=log',url).href:url+(name==='teacher'?'':'&hands=1'));
         await page.waitForFunction(()=>window.clientID!==undefined && document.querySelector('.webvr-ui-button'));
         if (name==='teacher') {
            const wind=page.getByRole('button',{name:'wind',exact:true});
            await wind.waitFor();
            assert.equal(await page.getByRole('button',{name:/^(hands|windlab)$/}).count(),0);
            await wind.click();
            await page.waitForFunction(()=>window.windDebug?.state().body && window.isHandsPractice());
            await page.getByRole('button',{name:'simple',exact:true}).click();
            await page.waitForFunction(()=>!window.windDebug && !window.isHandsPractice());
            await page.goto(url+'&hands=1');
         } else {
            assert.equal(await page.locator('html').getAttribute('lang'),'en');
            assert.equal(await page.title(),name==='device'?'Hands That Wait for You · Diagnostics':'Hands That Wait for You');
            assert.equal(await page.getByRole('button',{name:'hands',exact:true}).count(),0,'standalone URL bypasses class menu');
            assert.deepEqual(remoteScripts,[],'practice should load without a third-party CDN');
            assert.match(await page.locator('.webvr-ui-button').innerText(),/headset|Start practice/);
         }
         await page.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=false));
         await page.waitForFunction(()=>!!window.handsDebug?.state().camera);
         await page.evaluate(()=>document.fonts.ready.then(()=>true));
         if (name!=='teacher') assert(await page.locator('#hands-options').evaluate(el=>
            el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)),'diagnostics should fit on one line');
         const state=()=>page.evaluate(()=>window.handsDebug.state());
         const head=(await state()).camera,body=J.bodyOf(head);
         let t=100;
         const feed=async list=>{
            const frames=list.map(f=>({t:t+=1/30,head,hands:Object.fromEntries(J.HANDS.map(h=>[h,f[h]?{joints:f[h].map(p=>J.fromBody(body,p))}:null]))}));
            return page.evaluate(frames=>{for(const f of frames)window.handsDebug.feed(f);return window.handsDebug.state();},frames);
         };
         const shot=async tag=>{
            if (!process.env.HANDS_SHOT) return;
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
            await page.screenshot({path:process.env.HANDS_SHOT+'-'+tag+'.png'});
         };
         if (name!=='teacher') assert.deepEqual(await page.evaluate(()=>window.captureRequests),[]);
         return {page,state,feed,shot};
      };
      const wait=async (a,phase,f,n=60)=>{
         for(let i=0;i<n;i++){
            const v=await a.state();
            if(v.phase===phase)return v;
            await a.feed([f]);
         }
         throw Error('没有进入 '+phase+' '+JSON.stringify(await a.state()));
      };
      const pose = {left:IDLE_OPEN('left'),right:IDLE_OPEN('right')};
      const hold=(f,n)=>Array(n).fill(f);
      const twice=h=>[...hold(pose,9),...Array(2).fill([...hold({...pose,[h]:IDLE_PINCH(h)},5),...hold(pose,5)]).flat()];
      const palms=Object.fromEntries(J.HANDS.map(side=>[side,makeHand({
         side,wrist:[side==='left'?-.15:.15,-.19,-.35],curl:[.08,.1,.14,.18]
      })]));
      const closed=Object.fromEntries(J.HANDS.map(side=>[side,FISTS(side,{kind:'relaxed',y:-.19,z:-.35})]));
      const greet=async (a,checkShots=false)=>{
         const start=await a.feed([{}]);
         assert.equal(start.phase,'welcome');
         assert.match(start.title,/palms up/i);
         if(checkShots) await a.shot('welcome');
         const ready=await a.feed(hold(palms,22));
         assert.match(ready.title,/fists/i);
         assert.equal(ready.hands,2);
         assert.equal(ready.shelf.length,0);
         if(checkShots) await a.shot('palms');
         const shelf=await a.feed(hold(closed,10));
         assert.equal(shelf.phase,'shelf');
         assert.equal(shelf.hands,0);
         assert(await a.page.evaluate(()=>{
            const stars=clay.getMesh('waitingHandStars');
            return stars?.isTriangles && stars.length>0 && stars.every(Number.isFinite);
         }),'the hands should dissolve into one finite star mesh');
         if(checkShots) await a.shot('stars');
         await a.feed(hold(pose,22));
         assert(!await a.page.evaluate(()=>!!clay.getMesh('waitingHandStars')));
      };
      const strip=async page=>page.evaluate(()=>{
         const nodes=[clay.model];
         for(const node of nodes){
            for(let i=0;i<node.nChildren();i++)nodes.push(node.child(i));
            if(node.ignore || node.getForm()!=='square')continue;
            const canvas=window._canvas_txtr[node._txtr]?.src;
            if(!canvas || canvas.width<800)continue;
            const b=node.getGlobalMatrix(), m=clay.pose.transform.inverse.matrix;
            const view=(j,r)=>b[j]*m[r]+b[j+1]*m[r+4]+b[j+2]*m[r+8]+b[j+3]*m[r+12];
            const center=[0,1,2].map(r=>view(12,r));
            const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
            let active=0,review=0;
            for(let i=0;i<pixels.length;i+=4){
               const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
               if(r<140 && g>185 && b>215)active++;
               if(r>210 && g>135 && b<180 && i/4>=canvas.width*180)review++;
            }
            return {center,tilt:view(0,1),active,review};
         }
         throw Error('找不到引导文字');
      });
      // Keep the wrists inside the desktop viewport even when they reach the chest.
      const sample=takeFrames('WANT','right').map(f=>Object.fromEntries(
         J.HANDS.map(h=>[h,f[h].map(([x,y,z])=>[x,y+.095,z])])));
      if(process.env.HANDS_XR){
         const {page,state}=await open('device');
         const enter=page.getByText('Start practice · Send logs',{exact:true});
         const connected=page.getByText('Logs connected',{exact:true});
         await connected.waitFor();
         assert.equal(await enter.count(),1);
         await page.setViewportSize({width:320,height:680});
         assert(await page.locator('#hands-options > *, .webvr-ui-button').evaluateAll(els=>
            els.every(el=>el.getBoundingClientRect().right<=innerWidth)),'entry controls should fit on a narrow screen');
         await page.setViewportSize({width:1040,height:780});
         assert.deepEqual(logs.map(p=>p.seq),[-1]);
         await page.getByRole('link',{name:'Disable diagnostics'}).click();
         await page.getByText('Start practice',{exact:true}).waitFor();
         await page.waitForFunction(()=>!!window.handsDebug?.state().camera);
         assert.equal((await state()).diagnostics,undefined);
         assert.equal(logs.length,1);
         await page.route('**/api/hands-log',r=>r.fulfill({json:{session:'stale',seq:-1}}),{times:1});
         await page.getByRole('link',{name:'Enable diagnostics'}).click();
         await page.getByText('Log connection failed',{exact:true}).waitFor();
         assert.equal((await state()).diagnostics.connected,false);
         await page.goto(url+'&hands=1&handsLog=1');
         await connected.waitFor();
         assert.equal(await enter.count(),1);
         await page.getByRole('link',{name:'Disable diagnostics'}).click();
         await page.getByRole('link',{name:'Enable diagnostics'}).click();
         await connected.waitFor();
         assert.equal((await state()).room,'lab');
         assert.deepEqual(logs.map(p=>p.seq),[-1,-1,-1]);
         assert(logs.every(p=>!p.rows.length));
         await page.evaluate(()=>{
            const xr=navigator.xr, request=xr.requestSession.bind(xr);
            xr.requestSession=(...args)=>{
               xr.requestSession=request;
               return Promise.reject(new DOMException('Permission denied','NotAllowedError'));
            };
         });
         assert.equal(await enter.count(),1);
         await enter.click();
         await page.getByText('Could not start · Try again',{exact:true}).waitFor();
         await enter.waitFor();
         await enter.click();
         await page.waitForFunction(()=>window.isXR() && !window.handtracking);
         await page.waitForTimeout(1150);
         assert.match((await state()).title,/hand tracking/i);
         assert.match((await state()).extra,/Logs connected/);
         await page.evaluate(()=>{device.primaryInputMode='hand';});
         await page.waitForFunction(()=>window.isXR() && window.handtracking && clay.handsWidget.getMatrix('right',0,0)[13]>0);
         // IWER mirrors the left skeleton for the right XRHand. Both poses go through fillPoses.
         await page.evaluate(skeletons=>{
            const presets=device.hands.left[IWER.P_HAND_INPUT].poses;
            for(const [name,joints] of Object.entries(skeletons)){
               const custom=structuredClone(presets.default);
               Object.values(custom.jointTransforms).forEach(({offsetMatrix:m},i)=>{
                  [m[12],m[13],m[14]]=joints[i];
               });
               presets[name]=custom;
            }
            for(const h of Object.values(device.hands))h.poseId='up';
         },{up:makeHand({side:'left'}),closed:makeHand({side:'left',curl:[.9,.9,.9,.9]})});
         await page.waitForFunction(()=>handsDebug.state().hands===2 && handsDebug.state().title.includes('fists'));
         await page.evaluate(()=>{for(const h of Object.values(device.hands))h.poseId='closed';});
         await page.waitForFunction(()=>handsDebug.state().phase==='shelf');
         assert.equal(logs.length,3,'no poses collected during the greeting');
         await page.evaluate(()=>{for(const h of Object.values(device.hands))h.poseId='default';});
         const pinchTwice=async()=>{
            await page.waitForTimeout(530);
            for (const value of [1,0,1,0]) {
               await page.evaluate(v=>device.hands.right.setPinchValueImmediate(v),value);
               await page.waitForTimeout(170);
            }
         };
         await pinchTwice();
         assert.equal((await state()).phase,'count',JSON.stringify(await state()));
         await page.waitForFunction(()=>handsDebug.state().phase==='record');
         const start=await page.evaluate(()=>device.hands.right.position.x);
         const sweep=()=>page.evaluate(async()=>{
            const hand=device.hands.right, {x,y,z}=hand.position;
            const t=performance.now();
            for(let u=0;u<1;u=(performance.now()-t)/1500){
               hand.position.set(x-.17*u,y,z);
               await new Promise(r=>requestAnimationFrame(r));
            }
         });
         await sweep();
         await page.waitForFunction(()=>['shelf','review'].includes(handsDebug.state().phase));
         assert.equal((await state()).phase,'review',JSON.stringify(await state()));
         assert.equal((await state()).hands,1);
         await page.evaluate(()=>device.quaternion.set(0,Math.sin(.12),0,Math.cos(.12)));
         await page.waitForTimeout(330);
         await page.evaluate(()=>device.quaternion.set(0,0,0,1));
         await page.evaluate(x=>device.hands.right.position.x=x,start);
         await pinchTwice();
         await page.waitForFunction(()=>Number.isFinite(handsDebug.state().at));
         const guideDepth=()=>page.evaluate(()=>{
            const nodes=[clay.model];
            for(const n of nodes){
               if(n.getForm()==='waitingHand1' && !n.ignore)return n.getGlobalPos()[2];
               for(let i=0;i<n.nChildren();i++)nodes.push(n.child(i));
            }
            throw Error('看不到右手引导');
         });
         const depth=await guideDepth();
         const at=(await state()).at;
         const level=await strip(page);
         const elevation=Math.atan2(level.center[1],-level.center[2])*180/Math.PI;
         assert(elevation>=7 && elevation<=8,'the strip should sit just above eye level, got '+elevation+'°');
         await page.evaluate(()=>device.quaternion.set(-.12,.15,.055,Math.sqrt(1-.12**2-.15**2-.055**2)));
         await page.waitForTimeout(270);
         const down=await strip(page);
         assert(Math.hypot(...down.center.map((x,i)=>x-level.center[i]))<.003 && Math.abs(down.tilt)<.002,
            'caption follows yaw, pitch and roll in the headset');
         assert(Math.abs(await guideDepth()-depth)<.005,'turning to read the strip must not steer the blue hand');
         await page.evaluate(()=>device.quaternion.set(0,0,0,1));
         await page.waitForTimeout(190);
         await page.evaluate(()=>{
            for (const target of [device,...Object.values(device.hands)])target.position.z+=.24;
         });
         await page.waitForTimeout(430);
         const seated=await state();
         assert.equal(seated.phase,'follow');
         assert(!seated.hint && Math.abs(seated.at-at)<.5,JSON.stringify(seated));
         assert(Math.abs(await guideDepth()-depth-.24)<.005,'蓝手应随头显一起后移 24 厘米');
         await sweep();
         await page.waitForFunction(()=>handsDebug.state().ring);
         assert.equal((await state()).errors,0);
         assert(logs.some(p=>p.rows.some(r=>r.phase==='record' && r.hands.right)));
         assert(logs.some(p=>p.rows.some(r=>r.phase==='review' && r.head?.yaw < -12)));
         assert(logs.some(p=>p.rows.some(r=>r.phase==='follow' && r.head?.mm[2]>230 && r.axes?.rightW)));
         assert(!JSON.stringify(logs).match(/"joints"|"frames"|"room"|"clips"/));
         assert.equal((await state()).diagnostics.dropped,0);
         assert((await state()).diagnostics.saved>0);
         const report=require('./hands-report.cjs').summarize(await fs.readFile(path.join(dir,'private','practice.log'),'utf8'));
         assert.match(report,/开始跟练/);
         assert.match(report,/缺包 0/);
         assert(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.endsWith('.clips'))));
         assert.equal(uploads.length,0);
         assert(!await page.evaluate(()=>clientState.head(clientID)||clientState.finger(clientID,'right',1)));
         assert.deepEqual(errors,[]);
         console.log('ok - immersive AR, palm greeting, pinch, record, review, chair shift and wrist pulse without broadcasting live poses');
         await page.close();
         return;
      }
      const missing=await browser.newPage();
      await missing.route('http://practice.test/**',async route=>{
         const u=new URL(route.request().url());
         if (u.pathname==='/') return route.fulfill({path:'index.html',contentType:'text/html'});
         return route.fulfill({status:200,body:''});
      });
      await missing.goto('http://practice.test/?hands=1');
      assert.match(await missing.locator('body').innerText(),/trusted HTTPS/);
      await missing.close();
      const a=await open('teacher');
      await greet(a);
      assert.equal((await a.feed(hold(pose,7))).phase,'shelf');
      await a.shot('start');
      assert.equal((await a.feed(twice('right'))).phase,'count');
      await a.shot('count');
      await wait(a,'record',sample[0],100);
      await a.feed(sample.slice(0,30));await a.shot('record');
      const review=await a.feed([...sample.slice(30),...hold(sample[89],46)]);
      assert.equal(review.phase,'review');
      assert.equal(review.hands,2);
      assert(await a.page.evaluate(()=>['waitingHand0','waitingHand1'].every(k=>{
         const m=clay.getMesh(k);
         return m?.isTriangles && m.every(Number.isFinite) && m.length>=16*6*300;
      })));
      assert.equal(uploads.length,0);
      await a.shot('review');
      await a.feed(hold(pose,30));await a.shot('curled');
      await a.feed(twice('left'));
      await a.page.waitForFunction(()=>window.handsDebug.state().phase!=='sending'||window.handsDebug.state().saved);
      await wait(a,'ready',sample[0]);
      assert.equal(uploads.length,1);
      assert.equal(uploads[0].name,'teacher');
      assert.deepEqual(Object.keys(uploads[0].body).sort(),['frames','id','v']);
      await a.feed(hold({left:FISTS('left'),right:FISTS('right')},38));
      const b=await open('learner');
      await b.page.waitForFunction(()=>window.handsDebug.state().clips===1);
      await greet(b,true);
      let v=await b.feed([pose]);
      assert.equal(v.shelf.length,1);
      assert.match(v.shelf[0].label,/Shared/);
      await b.shot('shelf');
      const anchor=v.shelf[0].center;
      const pinch=d=>{
         const j=IDLE_PINCH('right');
         return {right:j.map(p=>p.map((x,k)=>x+anchor[k]-j[9][k]+(k===2?d:0)))};
      };
      await b.feed([...hold(pose,10), ...hold(pinch(0),5),...hold(pinch(.1),4),pose]);
      assert.equal((await b.feed(hold({},16))).phase,'demo');
      await b.shot('demo');
      await wait(b,'ready',{},180);
      assert.equal((await b.state()).hands,2);
      await b.shot('ready');
      for(let i=0;i<4;i++){
         v=await wait(b,'follow',sample[0],75);
         assert.equal(v.solo,i===3);
         v=await b.feed(sample.slice(0,29));
         assert.equal(v.hands,i===3?0:2);
         if(!i)await b.shot('follow');
         if(i===3){
            assert.equal(v.title,'Solo practice');
            assert(!v.trail && !v.timeline && v.hold===undefined);
            await b.shot('solo');
         }
         await b.feed(sample.slice(29,50));
         v=await wait(b,'finish',sample[55]);
         assert.equal(v.mastered,i===3);
         assert.equal(v.title,i===3?'Mastered':'Round complete');
         v=await b.feed(hold(sample[55],6));
         assert(v.ring);
         if(i===3)await b.shot('ring');
         await b.feed(hold(sample[89],30));
      }
      assert.equal(uploads.length,1);
      await wait(b,'shelf',pose);
      assert.match((await b.feed([pose])).shelf[0].label,/Mastered/);
      const stored=page=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('hands.v1.lab.')).map(k=>JSON.parse(localStorage.getItem(k))));
      assert((await stored(b.page)).some(x=>x.mastered));
      assert(!(await stored(a.page)).some(x=>x.mastered));
      // Try the learned clip again with only the right little finger curled.
      await b.feed([...hold(pose,10),...hold(pinch(0),5),...hold(pinch(.1),4),pose]);
      assert((await wait(b,'follow',sample[0])).solo);
      const wrong={...sample[0],right:sample[0].right.slice()};
      const tail=sample[89].right;
      for(let i=22;i<25;i++) wrong.right[i]=tail[i].map((x,k)=>x-tail[21][k]+wrong.right[21][k]);
      v=await b.feed(hold(wrong,21));
      assert.match(v.title,/right pinky/i);
      assert(!v.solo && v.hands===2);
      await b.shot('hint');
      assert.deepEqual(await b.page.evaluate(()=>['waitingHand0','waitingHand1'].map(k=>{
         const mesh=clay.getMesh(k);
         let warm=0;
         for(let i=8;i<mesh.length;i+=16){
            const rgb=mesh[i]*256;
            if ((rgb&255)>(rgb>>16&255)) warm++;
         }
         return warm>0 && warm<mesh.length/16/4;
      })),[false,true]);
      assert.equal(uploads.length,1);
      // Freeze the learner mid-sweep, then let the teacher's recorded pause take its turn.
      const pausedSweep=Array.from({length:88},(_,i)=>{
         const u=Math.min(1,i/30,(87-i)/30);
         return {right:makeHand({wrist:[-.1+.22*u,-.16,-.42],curl:[.03,.87,.9,.92],N:[-.94,.34,0]})};
      });
      await a.feed(twice('right'));
      await wait(a,'record',pausedSweep[0],110);
      await a.feed([...pausedSweep,...hold(pausedSweep.at(-1),52),...twice('right')]);
      await wait(a,'follow',pausedSweep[0]);
      v=await a.feed([...pausedSweep.slice(0,11),...hold(pausedSweep[10],22)]);
      assert(v.trail && v.hold===undefined && /right/i.test(v.title));
      assert.deepEqual(v.timeline?.labels,['Right','Hold','Left']);
      assert((await strip(a.page)).active>1300,'the current stroke is visible on the texture');
      const direction=()=>a.page.evaluate(()=>{
         const mesh=clay.getMesh('waitingHandArrows');
         if(!mesh?.isTriangles || !mesh.length || !mesh.every(Number.isFinite)) return 0;
         // The final triangle is the arrowhead. Measure from its base to the tip.
         return mesh.at(-32)-(mesh.at(-48)+mesh.at(-16))/2;
      });
      assert(await direction()>.01,'rightward arrowhead');
      await a.shot('wait');
      const arc=()=>a.page.evaluate(()=>clay.getMesh('waitingHand3')?.length);
      v=await a.feed(pausedSweep.slice(11,37));
      assert(v.hold>0 && !v.trail && /Hold here/.test(v.title));
      assert.equal(v.timeline.index,1);
      const length=await arc();
      await a.feed(pausedSweep.slice(37,46));
      assert(length>0 && await arc()<length);
      await a.shot('hold');
      v=await a.feed(pausedSweep.slice(46,61));
      assert(v.trail && v.hold===undefined && /left/i.test(v.title));
      assert(await direction()<-.01,'leftward arrowhead');
      await a.shot('turn');
      await a.feed(pausedSweep.slice(61));
      await wait(a,'finish',pausedSweep.at(-1));
      // Leave the first stroke unfinished while the return reaches level three.
      const bent={right:makeHand({wrist:[-.1,-.16,-.42],curl:[1,.87,.9,.92],N:[-.94,.34,0]})};
      for(let i=1;i<=3;i++){
         await a.feed(hold({},9));
         await wait(a,'follow',pausedSweep[0],90);
         if(i===1) assert.match((await a.feed(hold(bent,18))).title,/right index finger/i);
         v=await a.feed(pausedSweep.slice(0,65));
         assert(!v.solo && v.hands===1 && v.alpha>=.4);
         if(i===3)await a.shot('learned-return');
         await a.feed(pausedSweep.slice(65));
         const result=await wait(a,'finish',pausedSweep.at(-1));
         assert.equal(result.title,i===1?'Round over':'Round complete');
         assert.match(result.detail,/lower your hands/i);
         assert.equal(result.ring,i!==1);
         if (i===1) {
            assert((await strip(a.page)).review>800,'a missed step gets a review mark');
            await a.shot('review-step');
         }
      }
      const recordAgain=async path=>{
         await a.feed(hold(pose,35));
         await a.feed(hold({left:FISTS('left'),right:FISTS('right')},38));
         await a.feed(twice('right'));
         await wait(a,'record',path[0],110);
         await a.feed([...path,...hold(path.at(-1),52),...twice('right')]);
         return wait(a,'follow',path[0]);
      };
      const reach=Array.from({length:90},(_,i)=>({right:makeHand({wrist:[.12,-.13,-.29-.31*i/89]})}));
      await recordAgain(reach);
      let previous;
      for(let i=0;i<65;i+=5){
         assert((await a.feed(reach.slice(i,i+5))).trail);
         const x=await a.page.evaluate(()=>clay.getMesh('waitingHandArrows').at(-32));
         if(previous!==undefined) assert(Math.abs(x-previous)<.02,'no sideways pop when reaching along the line of sight');
         previous=x;
      }
      const turn=takeFrames('PLAY','right');
      assert.match((await recordAgain(turn)).title,/turn.*out/i);
      assert.equal((await a.state()).timeline.pairs,2);
      assert(await direction()>0);
      assert.match((await a.feed(turn.slice(0,31))).title,/turn.*in/i);
      assert.equal((await a.state()).timeline.half,1);
      await a.shot('return');
      assert(await direction()<0);
      // A missed first step must still be visible after a long strip scrolls to the end.
      const long=Array.from({length:108},(_,i)=>({right:makeHand({
         wrist:[.1+.12*Math.cos(Math.min(7,i/14)*Math.PI),-.16,-.42]
      })}));
      await recordAgain(long);
      await a.feed(hold({right:makeHand({wrist:[.22,-.16,-.42],curl:[1,0,0,0]})},19));
      await a.feed(long);
      const summary=await wait(a,'finish',long.at(-1));
      assert.equal(summary.timeline.labels.length,7);
      assert.deepEqual(summary.timeline.review,[0]);
      assert((await strip(a.page)).review>800,'the first review mark should be visible at the end');
      await a.shot('long-review');
      assert.equal(uploads.length,1);
      for(const c of [a,b]){
         assert.equal((await c.state()).errors,0);
         await c.page.evaluate(()=>window.chooseFlag('hands'));
         await c.page.waitForFunction(()=>!window.handsDebug);
         assert.equal(await c.page.evaluate(()=>Object.keys(clay.formMesh()).filter(k=>k.startsWith('waitingHand')).length),0);
      }
      await a.page.evaluate(()=>window.chooseFlag('hands'));
      await a.page.waitForFunction(()=>window.handsDebug?.state().phase==='welcome');
      assert.equal((await a.state()).errors,0);
      assert.equal(logs.length,0,'normal practice does not send diagnostics');
      assert.deepEqual(errors,[]);
      console.log('ok - two independent browsers, English scene, preview, sharing, pinch and pull, four rounds, wrist pulse, cleanup');
   } finally {
      if(errors.length) console.error(errors.slice(0,5));
      await browser?.close();
      server.close();server.closeAllConnections?.();
      await fs.rm(dir,{recursive:true,force:true});
   }
})().catch(e=>{console.error(e);process.exitCode=1;});
