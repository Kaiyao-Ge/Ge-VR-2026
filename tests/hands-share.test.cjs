// Starts only the recording routes on a loopback port, never touches the class library.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const express = require('../server/node_modules/express');
const parser = require('../server/node_modules/body-parser');
const load = require('./esm.cjs');
const { takeFrames } = require('./handtest.test.cjs');

(async () => {
   const app = express();
   app.use(parser.json({limit:'5mb'}));
   assert(require('node:fs').existsSync('server/hands.js'), 'missing shared recording routes');
   const dir = await fs.mkdtemp(path.join(os.tmpdir(),'vr-shared-hands-'));
   const logDir=path.join(dir,'private');
   require('../server/hands.js')(app,dir,logDir);
   const server = await new Promise(resolve => {
      const s = app.listen(0,'127.0.0.1',() => resolve(s));
   });
   try {
      const base = 'http://127.0.0.1:' + server.address().port + '/api/hands/';
      const J = await load('js/scenes/handtest/judge.js');
      const frames = takeFrames('YES','right').map(f => [null,J.packJoints(f.right)]);
      const file = { v:1, id:'a'.repeat(32), frames };
      const post = (data,room='demo') => fetch(base+room, {
         method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
      });
      const list = async room => (await fetch(base+room)).json();
      assert.deepEqual(await list('demo'),[]);
      for (const bad of [{}, {...file, frames:[1]}, {...file, id:'../a'}, {...file, frames:[...frames, [null,[]]]},
                         {...file, frames:frames.map(() => [null,Array(75).fill('0')])}, {...file,frames:Array(400).fill(frames[0])}])
         assert.equal((await post(bad)).status,400);
      assert.equal((await post(file,'oops%2Fmore')).status,400);
      assert.deepEqual(await list('demo'),[]);
      const published = await Promise.all(['a','b','c'].map(x => post({...file,id:x.repeat(32), body:{secret:'private'},scores:[1]})));
      assert(published.every(p => p.ok));
      const ids = await list('demo');
      assert.deepEqual(ids.slice().sort(), ['a','b','c'].map(x => x.repeat(32)));
      assert.deepEqual(await list('other'),[]);
      const url = base+'demo/'+file.id;
      assert.deepEqual(await (await fetch(url)).json(),file);
      assert.equal((await fetch(base+'other/'+file.id)).status,404);
      assert((await post(file)).ok, 'a lost response can be retried');
      assert.equal((await post({...file, frames:frames.slice(1)})).status,409);
      assert.deepEqual(await (await fetch(url)).json(),file);
      await post({...file,id:'f'.repeat(32)});
      const latest = await list('demo');
      assert.equal(latest[0],'f'.repeat(32));
      assert.equal(latest.length,3);
      assert.deepEqual(await (await fetch(url)).json(),file,'leaving the shelf does not delete a clip');
      console.log('ok - shared clips survive concurrent writes and retries, reject damaged data and keep rooms separate');
      const log=base.slice(0,-1)+'-log';
      const send=data=>fetch(log,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      const sample={session:'123-456',seq:0,rows:[{ms:10,phase:'follow',hands:{right:{local:[8,0,0]}}}]};
      for(const bad of [{},{...sample,session:'../x'},{...sample,seq:-1},{...sample,rows:[]},
                        {...sample,rows:Array(21).fill(sample.rows[0])},{...sample,rows:[null]},
                        {...sample,rows:[{...sample.rows[0],title:'x'.repeat(65000)}]}])
         assert.equal((await send(bad)).status,400);
      const ping={session:sample.session,seq:-1,rows:[]};
      assert.deepEqual(await (await send(ping)).json(),{session:sample.session,seq:-1});
      assert.deepEqual(await (await send(sample)).json(),{session:sample.session,seq:0});
      const logFile=path.join(logDir,'practice.log');
      assert.equal((await fs.readFile(logFile,'utf8')).trim().split('\n')[1],'hands '+JSON.stringify(sample));
      if(process.platform!=='win32')assert.equal((await fs.stat(logFile)).mode&0o077,0);
      assert.equal((await fetch(log)).status,404);
      assert.deepEqual(await list('private'),[]);
      console.log('ok - diagnostics are write-only, bounded, acknowledged after saving and separate from clips');
   } finally {
      server.close(); server.closeAllConnections?.();
      await fs.rm(dir,{recursive:true,force:true});
   }
})().catch(e=>{console.error(e);process.exitCode=1;});
