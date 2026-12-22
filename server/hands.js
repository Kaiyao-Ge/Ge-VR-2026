// One immutable clip per file. Opt-in diagnostics live outside the static site.
// The class server serves its own working tree: room codes are for grouping, not privacy.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');

const roomOK = s => /^[a-zA-Z0-9_-]{1,32}$/.test(s);
const idOK = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
const handOK = p => p === null || (Array.isArray(p) && p.length === 75 &&
   p.every(x => Number.isInteger(x) && Math.abs(x) < 2500));
const framesOK = f => Array.isArray(f) && f.length >= 10 && f.length <= 120 &&
   f.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(handOK) && pair.some(Boolean));
const vector = p => Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
const rawHand = h => h===null || (Array.isArray(h?.joints) && h.joints.length===25 && h.joints.every(vector));
const rawRow = r => Number.isFinite(r?.t) && typeof r.phase==='string' &&
   (r.head===null || vector(r.head?.o) && vector(r.head?.d)) && rawHand(r.hands?.left) && rawHand(r.hands?.right);

module.exports = (app, root = 'runs/hands', logDir = path.join(os.homedir(),'.local','state','vr-hands')) => {
   const saveLog = raw => async (req,res) => {
      const {session,seq,rows,frames}=req.body || {};
      if (typeof session!=='string' || !/^\d{1,10}-\d{1,10}$/.test(session) ||
          !Number.isSafeInteger(seq) || seq< -1 || !Array.isArray(rows) || rows.length>(raw?12:20) ||
          (seq===-1)!==(rows.length===0) || (raw && frames!==undefined && (seq<0 || !framesOK(frames))) ||
          !rows.every(raw?rawRow:r=>Number.isFinite(r?.ms) && typeof r.phase==='string'))
         return res.status(400).end();
      try {
         const line=(raw?JSON.stringify({session,seq,rows,frames}):'hands '+JSON.stringify({session,seq,rows}))+'\n';
         if (Buffer.byteLength(line)>(raw?180000:60000)) return res.status(400).end();
         const dir=raw?path.join(logDir,'raw'):logDir;
         await fs.mkdir(dir,{recursive:true,mode:0o700});
         if (!raw || seq>=0) await fs.appendFile(path.join(dir,raw?session+'.ndjson':'practice.log'),line,{mode:0o600});
         res.json({session,seq});
      } catch (err) {
         console.error('无法保存练习日志',err.code);
         res.status(500).end();
      }
   };
   app.post('/api/hands-log',saveLog(false));
   app.post('/api/hands-raw',saveLog(true));

   const route = fn => async (req,res) => {
      res.setHeader('Cache-Control','no-store');
      const {room,id} = req.params;
      if (!roomOK(room) || (id !== undefined && !idOK(id))) return res.status(400).end();
      try { await fn(path.join(root,room), req, res); }
      catch (e) {
         if (e.code === 'ENOENT' && req.method === 'GET')
            return id ? res.status(404).end() : res.json([]);
         console.error('动作库读写失败',e);
         res.status(500).end();
      }
   };
   app.get('/api/hands/:room', route(async (dir,req,res) => {
      const files = (await fs.readdir(dir)).filter(f => f.endsWith('.json') && idOK(f.slice(0,-5)));
      const items = await Promise.all(files.map(async f => ({ id:f.slice(0,-5), t:(await fs.stat(path.join(dir,f))).mtimeMs })));
      res.json(items.sort((a,b) => b.t-a.t || b.id.localeCompare(a.id)).slice(0,3).map(c => c.id));
   }));
   app.get('/api/hands/:room/:id', route(async (dir,req,res) => {
      const file = await fs.readFile(path.join(dir,req.params.id+'.json'),'utf8');
      res.type('json').send(file);
   }));
   app.post('/api/hands/:room', route(async (dir,req,res) => {
      const {v,id,frames} = req.body || {};
      if (v !== 1 || !idOK(id) || !framesOK(frames)) return res.status(400).end();
      const contents = JSON.stringify({v,id,frames});
      await fs.mkdir(dir,{recursive:true});
      const target = path.join(dir,id+'.json'), tmp = path.join(dir,'.'+randomUUID());
      await fs.writeFile(tmp,contents,{flag:'wx'});
      try {
         await fs.link(tmp,target); // publish only complete data, without replacing an existing clip
      } catch (e) {
         if (e.code !== 'EEXIST') throw e;
         if (await fs.readFile(target,'utf8') !== contents) return res.status(409).end();
      } finally { await fs.unlink(tmp); }
      res.json({id});
   }));
};
