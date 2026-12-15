// Simulate a disconnected headset, a stale response and a subsequent diagnostic visit.
const assert=require('node:assert/strict');
const load=require('./esm.cjs');
globalThis.crypto ??= require('node:crypto').webcrypto;
(async()=>{
   const {connectLog}=await load('js/scenes/hands/log.js');
   const data=new Map([['hands.v1.class.clips','private']]), requests=[];
   const storage={
      get length(){return data.size;}, key:i=>[...data.keys()][i], getItem:k=>data.get(k),
      setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)
   };
   let state='ok';
   global.fetch=async (url,{body})=>{
      assert.equal(url,'/api/hands-log');
      const p=JSON.parse(body);
      requests.push(p);
      if(state==='off')throw Error('offline');
      return {ok:state!=='fail',json:async()=>({session:p.session,seq:state==='wrong'?88:p.seq})};
   };
   const tick=()=>new Promise(r=>setImmediate(r));
   let log=connectLog(storage);
   assert.match(log.notice(),/Connecting/);
   await tick();
   assert.match(log.notice(),/Logs connected/);
   assert.deepEqual(requests[0].rows,[]);
   const send=t=>{
      log.frame({t,head:{o:[0,0,0],d:[0,0,-1]},hands:{}},{body:{o:[0,0,0],f:[0,-1]},phase:'ready'},{});
      log.flush();
   };
   for(const mode of ['off','wrong','fail']){
      state=mode;
      send(requests.length);
      await tick();
      assert.match(log.notice(),/pending/i);
   }
   assert.equal(data.size,4);
   state='ok';
   log=connectLog(storage);
   await tick();
   assert.deepEqual([...data],[['hands.v1.class.clips','private']]);
   assert.deepEqual(requests.filter(r=>r.seq>=0).map(p=>p.seq).sort(),[0,0,1,1,2,2]);
   send(10);
   await tick();
   assert.match(log.notice(),/saved/i);
   assert.equal(log.status().saved,1);
   state='off';
   send(11);await tick();
   assert.equal(log.status().pending,1);
   state='ok';
   send(12);await tick();
   assert.equal(log.status().pending,0,'recover as soon as the next packet gets through');
   assert.equal(log.status().saved,3);
   assert.deepEqual([...data],[['hands.v1.class.clips','private']]);
   data.set('hands.pending.5-6.0','{');
   data.set('hands.pending.5-6.1',JSON.stringify({session:'5-6',seq:1,rows:[{phase:'ready',ms:100}]}));
   log=connectLog(storage);
   await tick();
   assert(!data.has('hands.pending.5-6.1'),'one damaged packet must not block a later batch');
   assert.equal(log.status().pending,1);
   assert.equal(data.get('hands.pending.5-6.0'),'{');
   state='off';
   log=connectLog(null);
   send(11);
   await tick();
   assert.match(log.notice(),/not saved/i);
   assert.equal(log.status().dropped,1);
   console.log('ok - diagnostic receipts, persistent retry, private clips untouched, explicit failure without storage');
})().catch(e=>{console.error(e.message,e.stack?.split('\n').find(s=>s.includes('hands-log.test')));process.exitCode=1;});
