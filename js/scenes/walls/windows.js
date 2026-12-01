// The list of windows on the walls: the "standard state" (where and how big a new window is), create, restore, move, resize,
// text, and saving and loading. Pure functions and plain objects, no Clay and no DOM, so Node tests load it.
//
// Everything is in wall metres. A window is { id, wall, cu, cv, w, h, text }: `wall` is the wall's id (0..3), (cu, cv) the centre
// of the window on that wall (along it from its left corner, and up from the floor), w and h its size. At run time it also carries
// `state` ('open', 'folding', 'held', 'flying', 'resting', 'swallowing', 'unfolding') and `anim`, which the tosser and the view own; they are not saved.
// A window is always kept inside its wall with a margin (cfg.MARGIN): every operation here goes through fit(), so a window that
// is too big, dragged or resized past an edge, or loaded from a bigger room, comes out inside.
//
// A window also has a `kind` ('text' by default, or 'board', 'clock', 'photo'; cfg.KINDS) that is saved when it is not 'text' (a file without
// one loads as text), and a board's `strokes` (lists of [x, y] points in the window's own 0..1 coordinates, y down; at most BOARD_MAX_POINTS in all,
// rounded to 3 decimals; saved with the window and kept in the bin). Run-time only: `rev` (up with every change of the strokes: the view repaints on it),
// `timer` (a clock's focus timer) and `photo` (the index of the picture shown).
//
// Save file: { v: 1, windows: [{ id, wall, cu, cv, w, h, text, kind?, strokes? }], keys: { wall, cu, cv }, trash: { id, wall, cu, cv, w, h, text, kind?, strokes? } }. `keys` is
// where the wall-key strip sits, `trash` the last window thrown into the bin (the whole window, as it was); this module only carries them
// (keys()/setKeys(), trash()/setTrash(), save, load) and checks that they lie on a wall. A file without `trash` loads with an empty bin.
//
// `cfg` is the config module (js/scenes/walls/config.js) or an object with the same names.

import * as CONFIG from './config.js';
import { walls as roomWalls } from './room.js';

const isNum = x => typeof x === 'number' && Number.isFinite(x);
const isId = x => Number.isInteger(x) && x >= 1;           // window ids count up from 1 (so a window id is never falsy)
const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const r3 = x => Math.round(x * 1000) / 1000 + 0;      // (+ 0: never -0)

// The kind of a window as the file says it: a known name, else 'text'.
const kindIn = (k, cfg) => (cfg.KINDS.includes(k) ? k : 'text');
// A board's strokes from a file: lists of [x, y] numbers, held to 0..1 and rounded; a bad point is dropped, an empty stroke too; at most BOARD_MAX_POINTS in all. A fresh copy.
const cleanStrokes = (raw, cfg) => {
   const out = [];
   let n = 0;
   if (!Array.isArray(raw)) return out;
   for (const s of raw) {
      if (!Array.isArray(s)) continue;
      const pts = [];
      for (const p of s) {
         if (n >= cfg.BOARD_MAX_POINTS) break;
         if (Array.isArray(p) && isNum(p[0]) && isNum(p[1])) { pts.push([r3(clamp(p[0], 0, 1)), r3(clamp(p[1], 0, 1))]); n++; }
      }
      if (pts.length) out.push(pts);
   }
   return out;
};
// What a window adds to its save entry beyond the plain ones: nothing for a text window, its kind for the others, and a board's strokes (a copy).
export const extraOf = win => (win.kind === 'text' ? {} : { kind: win.kind, ...(win.kind === 'board' ? { strokes: win.strokes.map(s => s.map(p => [p[0], p[1]])) } : {}) });

// The wall with this id (or the id of this wall object) in the list, or null.
const wallById = (wallList, ref) => {
   const id = ref && typeof ref === 'object' ? ref.id : ref;
   return wallList.find(w => w.id === id) || null;
};

// Move and shrink `rect` ({ wall, cu, cv, w, h }, more fields are kept) so that it lies inside `wall` with the margin on every
// side. Too big: it shrinks, keeping its own aspect ratio, as far as the tighter of width and height needs. Then the centre is
// shifted inward until the whole rect is inside. Returns a new rect on that wall; `rect` is not changed.
export const fit = (rect, wall, cfg = CONFIG) => {
   const m = cfg.MARGIN;
   const s = Math.min(1, (wall.w - 2 * m) / rect.w, (wall.h - 2 * m) / rect.h);
   const w = rect.w * s, h = rect.h * s;
   return {
      ...rect, wall: wall.id, w, h,
      cu: clamp(rect.cu, m + w / 2, wall.w - m - w / 2),
      cv: clamp(rect.cv, m + h / 2, wall.h - m - h / 2),
   };
};

// The standard state of a new window, from the hit of the head ray on a wall ({ wall, cu, cv, dist } as rayWallHit gives it):
// centred on the hit, as wide as STANDARD_FRACTION of the horizontal field of view seen from `dist` metres away (so the
// same window is small on a near wall and big on a far one), ASPECT wide to high, fitted into the wall.
// `hit.wall` is a wall object or its id. If the hit has no usable `dist`, it is measured from `headPos` to the wall point.
// Returns { wall (the id), cu, cv, w, h }, or null when there is no such wall or no usable distance.
export const standardRect = (headPos, hit, wallList, cfg = CONFIG) => {
   if (!hit) return null;
   const wall = wallById(wallList, hit.wall) || (hit.wall && typeof hit.wall === 'object' ? hit.wall : null);
   if (!wall || !isNum(hit.cu) || !isNum(hit.cv)) return null;
   let dist = hit.dist;
   if (!(isNum(dist) && dist > 0)) {
      dist = NaN;
      if (Array.isArray(headPos)) {
         dist = Math.hypot(wall.o[0] + hit.cu * wall.u[0] - headPos[0], hit.cv - headPos[1], wall.o[2] + hit.cu * wall.u[2] - headPos[2]);
      }
      if (!(isNum(dist) && dist > 0)) return null;
   }
   const halfAngle = cfg.FOV_H_DEG * cfg.STANDARD_FRACTION / 2 * Math.PI / 180;
   const w = 2 * dist * Math.tan(halfAngle);
   return fit({ wall: wall.id, cu: hit.cu, cv: hit.cv, w, h: w / cfg.ASPECT }, wall, cfg);
};

// A rect that can be turned into a window on one of these walls: a known wall and finite numbers, a size above zero.
const goodRect = (rect, wallList) =>
   !!rect && typeof rect === 'object' && !!wallById(wallList, rect.wall) &&
   isNum(rect.cu) && isNum(rect.cv) && isNum(rect.w) && isNum(rect.h) && rect.w > 0 && rect.h > 0;

// A place for the wall-key strip that lies on a wall: { wall, cu, cv } or null. Returns a fresh copy.
const goodKeys = (k, wallList) => {
   if (!k || typeof k !== 'object' || !Number.isInteger(k.wall)) return null;
   const wall = wallById(wallList, k.wall);
   if (!wall || !isNum(k.cu) || !isNum(k.cv) || k.cu < 0 || k.cu > wall.w || k.cv < 0 || k.cv > wall.h) return null;
   return { wall: wall.id, cu: k.cu, cv: k.cv };
};

// A window as the bin keeps it: { id, wall, cu, cv, w, h, text } that can be turned into a window on one of these walls, or null. A fresh copy.
const goodTrash = (t, wallList, cfg) => {
   if (!t || typeof t !== 'object' || !isId(t.id) || !Number.isInteger(t.wall) || !goodRect(t, wallList)) return null;
   const kind = kindIn(t.kind, cfg);
   return { id: t.id, wall: t.wall, cu: t.cu, cv: t.cv, w: t.w, h: t.h, text: typeof t.text === 'string' ? t.text : '',
            ...(kind === 'text' ? {} : { kind }), ...(kind === 'board' ? { strokes: cleanStrokes(t.strokes, cfg) } : {}) };
};

// The window list. `wallList` (the four walls of the room frame) defaults to the room in cfg; load() replaces it with the
// walls it is given, so later moves and resizes keep the windows inside the walls of the current room.
export const createWindows = (cfg = CONFIG, wallList = roomWalls(cfg.ROOM)) => {
   let walls = wallList;
   let items = [];
   let keysPlace = null;
   let trashItem = null;       // the last window thrown into the bin, or null: the bin is empty
   let nextId = 1;      // never goes back, so an id is not handed out twice in one session

   const byId = id => items.find(w => w.id === id) || null;
   const make = (id, rect, text, kind = 'text', strokes = []) =>
      ({ id, wall: rect.wall, cu: rect.cu, cv: rect.cv, w: rect.w, h: rect.h, text, kind, strokes, rev: 0, timer: null, photo: 0, state: 'open', anim: null });

   const pointsOf = id => {
      const win = byId(id);
      let n = 0;
      if (win) for (const s of win.strokes) n += s.length;
      return n;
   };

   // Put window `win` at `rect`, fitted into rect's wall.
   const place = (win, rect) => {
      const r = fit(rect, wallById(walls, rect.wall), cfg);
      win.wall = r.wall; win.cu = r.cu; win.cv = r.cv; win.w = r.w; win.h = r.h;
      return win;
   };

   // One entry of a save file as a { rect, text, id } or null. Numbers must be real numbers (a bad one drops the entry); a
   // missing or odd text becomes ''. The rect is not fitted yet.
   const readEntry = (e, list) => {
      if (!e || typeof e !== 'object' || !Number.isInteger(e.wall) || !goodRect(e, list)) return null;
      const kind = kindIn(e.kind, cfg);
      return { rect: { wall: e.wall, cu: e.cu, cv: e.cv, w: e.w, h: e.h }, text: typeof e.text === 'string' ? e.text : '', id: e.id, kind, strokes: kind === 'board' ? cleanStrokes(e.strokes, cfg) : [] };
   };

   return {
      list: () => items.slice(),
      byId,

      // A new window at `rect` ({ wall, cu, cv, w, h }, fitted into its wall), or null when MAX_WINDOWS are open or the rect
      // has no wall or bad numbers. `id` asks for the window's old id (a window that comes out of the bin): it is kept when it is a good
      // id that no window has, else the next new one is given. `kind` ('text' when it is not a known one) and a board's `strokes` come with it from the bin.
      create(rect, text = '', id = null, kind = 'text', strokes = []) {
         if (items.length >= cfg.MAX_WINDOWS || !goodRect(rect, walls)) return null;
         const keep = isId(id) && !byId(id);
         if (keep) nextId = Math.max(nextId, id + 1);
         const k = kindIn(kind, cfg);
         const win = place(make(keep ? id : nextId++, rect, typeof text === 'string' ? text : '', k, k === 'board' ? cleanStrokes(strokes, cfg) : []), rect);
         items.push(win);
         return win;
      },

      // Put window `id` at `rect` (back to the standard state, or onto another wall), fitted. The text, the id, `state` and
      // `anim` stay. Returns the window, or null when there is no such window or the rect is bad (then nothing changes).
      restore(id, rect) {
         const win = byId(id);
         return win && goodRect(rect, walls) ? place(win, rect) : null;
      },

      // Slide by (dcu, dcv) metres; stops at the wall's margin. A delta that is not a number counts as 0. Returns the window.
      move(id, dcu, dcv) {
         const win = byId(id);
         if (!win) return null;
         return place(win, { wall: win.wall, cu: win.cu + (isNum(dcu) ? dcu : 0), cv: win.cv + (isNum(dcv) ? dcv : 0), w: win.w, h: win.h });
      },

      // Scale about the centre by `factor`, keeping the aspect ratio, between MIN_WINDOW_W wide and as big as the wall allows
      // (the centre shifts inward when growing near an edge). A factor that is not a positive number changes nothing.
      resize(id, factor) {
         const win = byId(id);
         if (!win) return null;
         if (!(isNum(factor) && factor > 0)) return win;
         const w = Math.max(win.w * factor, Math.min(win.w, cfg.MIN_WINDOW_W));
         return place(win, { wall: win.wall, cu: win.cu, cv: win.cv, w, h: w * win.h / win.w });
      },

      remove(id) {
         const i = items.findIndex(w => w.id === id);
         if (i < 0) return false;
         items.splice(i, 1);
         return true;
      },

      // The strokes of a board. A stroke starts at (x, y) (0..1 of the window's width and height, y down) with one point; false when it is not a board or
      // holds BOARD_MAX_POINTS already. extendStroke adds a point to its last stroke unless it is nearer than BOARD_MIN_STEP (metres) to the last point or the
      // board is full (false). undoStroke takes the last stroke away (false when there is none). Every change is a new `rev`.
      beginStroke(id, x, y) {
         const win = byId(id);
         if (!win || win.kind !== 'board' || pointsOf(id) >= cfg.BOARD_MAX_POINTS) return false;
         win.strokes.push([[r3(clamp(x, 0, 1)), r3(clamp(y, 0, 1))]]);
         win.rev++;
         return true;
      },
      extendStroke(id, x, y) {
         const win = byId(id);
         if (!win || win.kind !== 'board' || !win.strokes.length || pointsOf(id) >= cfg.BOARD_MAX_POINTS) return false;
         const s = win.strokes[win.strokes.length - 1], last = s[s.length - 1];
         const px = r3(clamp(x, 0, 1)), py = r3(clamp(y, 0, 1));
         if (Math.hypot((px - last[0]) * win.w, (py - last[1]) * win.h) < cfg.BOARD_MIN_STEP) return false;
         s.push([px, py]);
         win.rev++;
         return true;
      },
      undoStroke(id) {
         const win = byId(id);
         if (!win || win.kind !== 'board' || !win.strokes.length) return false;
         win.strokes.pop();
         win.rev++;
         return true;
      },
      points: pointsOf,

      // The text is always a string; anything else is stored as ''.
      setText(id, text) {
         const win = byId(id);
         if (!win) return null;
         win.text = typeof text === 'string' ? text : '';
         return win;
      },

      // Where the wall-key strip sits, { wall, cu, cv }, or null when unknown. A copy.
      keys: () => (keysPlace ? { ...keysPlace } : null),

      // Set the strip's place (null forgets it). A place that is not on a wall is refused (false) and changes nothing.
      setKeys(place) {
         if (place === null) { keysPlace = null; return true; }
         const k = goodKeys(place, walls);
         if (!k) return false;
         keysPlace = k;
         return true;
      },

      // The window in the bin, { id, wall, cu, cv, w, h, text } (a copy), or null when the bin is empty.
      trash: () => (trashItem ? { ...trashItem, ...(trashItem.strokes ? { strokes: trashItem.strokes.map(s => s.map(p => [p[0], p[1]])) } : {}) } : null),
      hasTrash: () => trashItem !== null,          // (no copy: the view asks every frame)

      // Put a window in the bin (the one that was there is replaced), or empty it with null. A window that cannot be kept (no such wall,
      // bad numbers, no good id) is refused (false) and changes nothing.
      setTrash(item) {
         if (item === null) { trashItem = null; return true; }
         const t = goodTrash(item, walls, cfg);
         if (!t) return false;
         trashItem = t;
         nextId = Math.max(nextId, t.id + 1);
         return true;
      },

      // The save file as a plain, JSON-safe object (a copy). `keys` and `trash` are left out when there is none. Because of this name,
      // JSON.stringify(windows) gives the save text.
      toJSON() {
         const file = { v: 1, windows: items.map(win => ({ id: win.id, wall: win.wall, cu: win.cu, cv: win.cv, w: win.w, h: win.h, text: win.text, ...extraOf(win) })) };
         if (keysPlace) file.keys = { ...keysPlace };
         if (trashItem) file.trash = { ...trashItem, ...(trashItem.strokes ? { strokes: trashItem.strokes.map(s => s.map(p => [p[0], p[1]])) } : {}) };
         return file;
      },

      // Replace the windows with those of a save file, given as an object or as JSON text, and use `wallsNow` from now on (the
      // walls of the current room; the old ones stay if it is not a non-empty array). It never throws. A file that cannot be
      // read (broken text, not an object, version other than 1, no list of windows) changes nothing. Otherwise: entries with
      // a bad wall or bad numbers are dropped; the rest are fitted into the walls (a window from a bigger room shrinks and
      // moves inside); only the first MAX_WINDOWS are kept; ids are kept when they are good and unique, else new ones are
      // given; the key strip's place is kept when it lies on a wall, else dropped; so is the window in the bin (a file without one loads with an
      // empty bin).
      // Returns { ok, loaded, dropped } (dropped = entries not used, for any reason).
      load(json, wallsNow) {
         const unreadable = { ok: false, loaded: 0, dropped: 0 };
         let data = json;
         if (typeof json === 'string') {
            try { data = JSON.parse(json); } catch (e) { return unreadable; }
         }
         if (!data || typeof data !== 'object' || data.v !== 1 || !Array.isArray(data.windows)) return unreadable;
         const list = Array.isArray(wallsNow) && wallsNow.length ? wallsNow : walls;
         const entries = [];
         for (const raw of data.windows) {
            const e = readEntry(raw, list);
            if (e) entries.push(e);
         }
         entries.length = Math.min(entries.length, cfg.MAX_WINDOWS);
         // Keep the good, unique ids first; then give new ones above every id used so far.
         const taken = new Set();
         for (const e of entries) {
            if (isId(e.id) && !taken.has(e.id)) taken.add(e.id); else e.id = null;
         }
         for (const id of taken) nextId = Math.max(nextId, id + 1);
         walls = list;
         items = entries.map(e => place(make(e.id === null ? nextId++ : e.id, e.rect, e.text, e.kind, e.strokes), e.rect));
         keysPlace = goodKeys(data.keys, walls);
         trashItem = goodTrash(data.trash, walls, cfg);
         if (trashItem) nextId = Math.max(nextId, trashItem.id + 1);
         const trashLost = data.trash !== undefined && data.trash !== null && !trashItem ? 1 : 0;      // a bin the file has but we cannot read: counted, so the file is backed up before it is replaced
         return { ok: true, loaded: items.length, dropped: data.windows.length - items.length + trashLost };
      },
   };
};
