// Local clips and learning history stay in this browser. Only publish() writes to the network.
const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const validClip = c => c?.v === 1 && validId(c.id) && Array.isArray(c.frames);

export function createLibrary(room,storage) {
   const key = 'hands.v1.' + room;
   let temporary = !storage;
   const read = (suffix,fallback) => {
      try { return JSON.parse(storage?.getItem(key+suffix) || 'null') ?? fallback; }
      catch { return fallback; }
   };
   function write(suffix,data) {
      try { storage?.setItem(key+suffix,JSON.stringify(data)); }
      catch { temporary=true; }
   }
   const clips = read('.clips',[]);
   let local = Array.isArray(clips) ? clips.filter(validClip).slice(0,3) : [];
   let shared = [];
   const history = new Map();
   const base = '/api/hands/'+room;
   const request = async (url,init) => {
      const response = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6000),...init});
      if (!response.ok) throw new Error('Could not access shared moves');
      return response.json();
   };
   const isShared = id => shared.some(c=>c.id===id);
   const list = () => {
      const mine=local.filter(c=>!isShared(c.id));
      return [...mine.slice(0,1),...shared,...mine.slice(1)].slice(0,3);
   };
   return {
      list, isShared,
      get temporary() { return temporary; },
      progress(id) {
         if (!history.has(id)) {
            const entry=read('.'+id,null);
            history.set(id,Array.isArray(entry?.levels) && entry.levels.every(n=>Number.isInteger(n)&&n>=0&&n<=3) ? entry : null);
         }
         return history.get(id);
      },
      remember(result) {
         history.set(result.id,result);
         write('.'+result.id,result);
      },
      keep(file) {
         local=[file,...local.filter(c=>c.id!==file.id)].slice(0,3);
         write('.clips',local);
      },
      async refresh() {
         const before=shared;
         const ids = await request(base);
         if (!Array.isArray(ids) || ids.length>3 || !ids.every(validId)) throw new Error('Invalid shared move list');
         const next = await Promise.all(ids.map(async id => {
            const c=shared.find(s=>s.id===id) || await request(base+'/'+id);
            if (!validClip(c) || c.id!==id) throw new Error('Invalid shared move');
            return c;
         }));
         if (shared===before) shared=next;
      },
      async publish(clip) {
         const saved = await request(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(clip)});
         if (saved?.id!==clip.id) throw new Error('Save not confirmed');
         shared=[clip,...shared.filter(c=>c.id!==clip.id)].slice(0,3);
      }
   };
}
