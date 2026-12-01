// When the saved room (wallsRoom.json) may be read, merged, backed up and written. Pure: no Clay, no DOM, no wall clock (times are
// passed in, in milliseconds), no server; the shell (walls.js) asks the server and does the writes that this module hands back.
// The one rule behind all of it: the author's saved windows are never overwritten by a state that is not theirs.
//
//   waiting   the GET has not been answered (or failed, and is being tried again): NOTHING is written, however long it takes.
//   pending   the file is here, to be applied after the first alignment (resolve()); nothing is written yet.
//   ready     the room is known (the file was applied or merged, or there is none): saving is allowed.
//   blocked   the GET failed and the tries ran out: nothing is written for the rest of the session (the file is left alone).
// Only "no such file" (the server's 404, "Cannot GET ...") means there is no file. Any other failure (a network error, an error page,
// a read that was cut short) is retried LOAD_RETRIES times, LOAD_RETRY_S apart, and then blocks.
//
// A saved room that comes after windows were made is MERGED: the saved windows first, then the new ones (the file loader keeps at most
// MAX_WINDOWS, so the saved ones are never the ones that are cut); ids stay unique; the file's keys win. A file that cannot be read, or
// that loses entries in the reading (bad ones, more than fit), is copied to `wallsRoomPrev` before the first save that replaces it.
// The keys of the strip are kept whenever the file had valid ones, and so is the window in the bin (`trash`: the file's wins, else ours).
//
// createStore(cfg, walls) -> {
//    state, canSave, hasPending
//    answer(kind, data)  'file' (the parsed file), 'missing' (404), 'error' (any other failure; data = its text). Returns
//                        { retryAfterS } when the shell should ask again, else null.
//    resolve(current)    the saved room as the file to give windows.load: `current` is windows.toJSON() when windows were made meanwhile
//                        (merged in), else null. Returns { file | null, idMap (our old ids -> new ids), report { ok, loaded, dropped,
//                        merged } } and makes the store ready; null when there is nothing pending.
//    changed(revision, nowMs)   note the app's revision (a new one starts the SAVE_DELAY_S clock)
//    poll(nowMs, fileFn)        the writes due now: [{ key, value }], first the copy `wallsRoomPrev` when owed, then `wallsRoom`
//    flush(nowMs, fileFn)       the same without waiting (when the scene is left); nothing when saving is not allowed
// }
import * as CONFIG from './config.js';
import { createWindows } from './windows.js';

// The file as windows.js reads it: an object of version 1 with its windows as they are (a list), or with an empty list when it has
// none (its keys are still worth keeping), else null.
const normalize = data => {
   let d = data;
   if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return null; } }
   if (!d || typeof d !== 'object' || Array.isArray(d) || d.v !== 1) return null;
   return { v: 1, windows: Array.isArray(d.windows) ? d.windows : [], keys: d.keys, trash: d.trash, listed: Array.isArray(d.windows) };
};

export const createStore = (cfg = CONFIG, walls) => {
   let state = 'waiting', tries = 0;
   let saved = null;                // the file that came, as it came
   let owed = false;                // the original is to be copied before the next save
   let seen = 0, dirty = false, dirtyAt = 0;

   const writes = file => {
      const out = [];
      if (owed && saved !== null && saved !== undefined) out.push({ key: 'wallsRoomPrev', value: saved });
      owed = false;
      out.push({ key: 'wallsRoom', value: file });
      return out;
   };

   return {
      get state() { return state; },
      get canSave() { return state === 'ready'; },
      get hasPending() { return state === 'pending'; },

      answer(kind, data) {
         if (state !== 'waiting') return null;                       // after the first good answer, or blocked: nothing changes
         if (kind === 'file') { saved = data; state = 'pending'; return null; }
         if (kind === 'missing') { state = 'ready'; return null; }
         if (tries < cfg.LOAD_RETRIES) { tries++; return { retryAfterS: cfg.LOAD_RETRY_S }; }
         state = 'blocked';
         return null;
      },

      resolve(current) {
         if (state !== 'pending') return null;
         state = 'ready';
         const file = normalize(saved);
         const scratch = createWindows(cfg, walls);                  // what reading it gives, without touching the real list
         const read = file ? scratch.load({ v: 1, windows: file.windows, keys: file.keys, trash: file.trash }, walls) : { ok: false, loaded: 0, dropped: 0 };
         const ok = !!file && file.listed && read.ok;
         owed = !ok || read.dropped > 0;
         const report = { ok, loaded: read.loaded, dropped: read.dropped, merged: false };
         if (!file) return { file: null, idMap: {}, report };                 // unreadable: nothing to apply, ours stay as they are
         if (!current || (!current.windows.length && !current.trash)) {
            return { file: { v: 1, windows: file.windows, ...(file.keys !== undefined ? { keys: file.keys } : {}), ...(file.trash !== undefined ? { trash: file.trash } : {}) }, idMap: {}, report };
         }
         // Merge: ours after the saved ones, with ids above every id of the file.
         let top = 0;
         for (const e of file.windows) if (e && Number.isInteger(e.id) && e.id > top) top = e.id;
         const idMap = {};
         const mine = current.windows.map((w, i) => { idMap[w.id] = top + 1 + i; return { ...w, id: top + 1 + i }; });
         const keys = scratch.keys() || current.keys, trash = scratch.trash() || current.trash;
         report.merged = true;
         return { file: { v: 1, windows: [...file.windows, ...mine], ...(keys ? { keys } : {}), ...(trash ? { trash } : {}) }, idMap, report };
      },

      changed(revision, nowMs) {
         if (revision === seen) return;
         seen = revision; dirty = true; dirtyAt = nowMs;
      },

      poll(nowMs, fileFn) {
         if (!dirty || state !== 'ready' || nowMs - dirtyAt < cfg.SAVE_DELAY_S * 1000) return [];
         dirty = false;
         return writes(fileFn());
      },

      flush(nowMs, fileFn) {
         if (!dirty || state !== 'ready') return [];
         dirty = false;
         return writes(fileFn());
      },
   };
};
