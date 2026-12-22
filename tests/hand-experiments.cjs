const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path');
const assert=require('node:assert/strict');
const {makeHand}=require('./handtest.test.cjs');

function hand(x,y,z=0,pinch=false,side='right') {
   const j=makeHand({side,pinch,curl:[0,.75,.8,.85],D:[0,-1,0],N:[0,0,1]});
   return {joints:j.map(p=>p.map((v,i)=>v-j[9][i]+[x,y,z][i]))};
}
const grip=(x,y=0,z=0,side)=>hand(x,y,z,true,side);

// Start a temporary local service. Never send test frames to the course server.
async function withHeadset(check) {
   const { chromium }=require('playwright');
   const express=require('../server/node_modules/express');
   const app=express(),dir=await fs.mkdtemp(path.join(os.tmpdir(),'hand-experiment-'));
   const packets=[],errors=[];
   app.use(require('../server/node_modules/body-parser').json({limit:'5mb'}));
   app.post('/api/hands-raw',(req,res,next)=>{packets.push(req.body);next();});
   require('../server/hands.js')(app,dir,dir);
   app.use(express.static('.'));app.post('/set',(req,res)=>res.end());
   const server=await new Promise(resolve=>{
      const s=app.listen(0,'127.0.0.1',()=>resolve(s));
   });
   let browser;
   try {
      const base='http://127.0.0.1:'+server.address().port;
      browser=await chromium.launch({args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
      const page=await browser.newPage({viewport:{width:1152,height:900}});
      page.setDefaultTimeout(13500);
      await page.routeWebSocket(/^ws:/,s=>{
         s.send(JSON.stringify({type:'welcome',clientID:0}));
         s.send(JSON.stringify({global:'clients',value:[0]}));
      });
      await page.route(/^https:/,r=>{
         if(r.request().resourceType()==='script')errors.push(r.request().url());
         return r.fulfill({status:200,body:''});
      });
      page.on('pageerror',e=>{if(!/Empty gltf model/.test(e.message))errors.push(e.message);});
      page.on('console',m=>{if(m.type()==='error'&&!/404|Empty gltf model/.test(m.text()))errors.push(m.text().slice(0,300));});
      const src=path.resolve(path.dirname(require.resolve('iwer')),'../build/iwer.js');
      await page.addInitScript({content:await fs.readFile(src,'utf8')+`
         window.device=new IWER.XRDevice({...IWER.metaQuest3,supportedSessionModes:['inline','immersive-ar']});
         device.installRuntime({forceInstall:true});
      `});
      await check(page,base,packets);
      assert.deepEqual(errors,[]);
   } catch(e) {console.error(errors.slice(0,5));throw e;}
   finally {await browser?.close();server.close();await fs.rm(dir,{recursive:true,force:true});}
}
module.exports={hand,grip,withHeadset};
