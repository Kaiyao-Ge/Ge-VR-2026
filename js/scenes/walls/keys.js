// The keyboard of the "walls as screens" scene. Pure where it can be (no Clay, no wall clock), so that Node checks it; the one part
// that touches the page, the laptop's key listener, takes the window and the document as arguments, as rails/terminal.js does.
//
// A, the laptop's keys. The page that is not the headset listens for keydown on the window in the CAPTURE phase and sends each key
// of the editor (a printable character, Space, Enter, Backspace, ArrowLeft, ArrowRight) to the headset as { key } on the channel
// `wallsKbd`. A key that is sent is kept from the page (prevented, and not passed on), and so is its keyup, so that the inline viewer's
// own keys (`h` hides the header) and its Space+K mode, which keeps a Space flag after the key is up, never see them. Shortcuts
// (Ctrl or Cmd with a key), Tab, the function keys and anything typed in a form field are the page's own and are left alone.
//
// B, the wall keys. keyStrip() lays out a strip of six big keys (Enter, Backspace, Space, left, right, Close) around a point on a
// wall, says which key a touch is on, and keeps the strip inside its wall. editText() is what a key does to a window's text.
//
// Key names are the browser's: 'a', ' ', 'Enter', 'Backspace', 'ArrowLeft', 'ArrowRight'. The wall keys use the same names ('Space'
// is read as ' ' too, and 'Close' is the one that is not an edit).
import * as CONFIG from './config.js';

export const KEYS = [
   { name: 'Enter', label: 'Enter' },
   { name: 'Backspace', label: 'Backspace' },
   { name: 'Space', label: 'Space' },
   { name: 'ArrowLeft', label: '←' },
   { name: 'ArrowRight', label: '→' },
   { name: 'Close', label: 'Close' },
];

const isNum = x => typeof x === 'number' && Number.isFinite(x);
const wallId = w => (w && typeof w === 'object' ? w.id : w);
const clampTo = (v, lo, hi, mid) => (hi < lo ? mid : Math.min(Math.max(v, lo), hi));

// ---- B: the strip of wall keys -------------------------------------------------------------------------------------------------

// keyStrip(cfg) -> {
//    size()                       { w, h } of the whole strip in metres
//    layout(wall, cu, cv)         the six keys around the centre (cu, cv) of `wall` (an object or its id): [{ name, label, wall, cu, cv, size }]
//    place() / setPlace(p)        where the strip is, { wall, cu, cv } (null = the default); defaultPlace() is that default: anchor wall,
//                                 KEY_STRIP_HEIGHT up and KEY_STRIP_END_GAP from the wall's right end (clear of a standard window)
//    keyAt(wall, cu, cv)          the name of the key under that wall point, or null
//    contains(wall, cu, cv)       whether the point is on the strip's plate (the gaps too)
//    press(touchEvent)            the key that a touchPress is on, or null (an event of another type is no press)
//    clampPlace(wall, cu, cv)     { wall (id), cu, cv } moved inward so that the whole strip is on the wall with the margin, or null
// }
export const keyStrip = (cfg = CONFIG) => {
   const size = cfg.KEY_SIZE, pitch = cfg.KEY_SIZE + cfg.KEY_GAP, n = KEYS.length;
   const plateW = n * size + (n - 1) * cfg.KEY_GAP;
   const fallback = () => ({ wall: 0, cu: cfg.ROOM.length - cfg.KEY_STRIP_END_GAP - plateW / 2, cv: cfg.KEY_STRIP_HEIGHT });
   let at = null;
   const here = () => at || fallback();

   const layout = (wall, cu, cv) => KEYS.map((k, i) => ({ name: k.name, label: k.label, wall: wallId(wall), cu: cu + (i - (n - 1) / 2) * pitch, cv, size }));

   const contains = (wall, cu, cv) => {
      const p = here();
      return wallId(wall) === p.wall && isNum(cu) && isNum(cv) && Math.abs(cu - p.cu) <= plateW / 2 && Math.abs(cv - p.cv) <= size / 2;
   };
   const keyAt = (wall, cu, cv) => {
      if (!contains(wall, cu, cv)) return null;
      const p = here();
      const i = Math.round((cu - p.cu) / pitch + (n - 1) / 2);
      if (i < 0 || i >= n) return null;
      return Math.abs(cu - (p.cu + (i - (n - 1) / 2) * pitch)) <= size / 2 ? KEYS[i].name : null;      // (not in a gap)
   };

   return {
      size: () => ({ w: plateW, h: size }),
      layout,
      defaultPlace: fallback,
      place: () => ({ ...here() }),
      setPlace(p) {
         if (p === null) { at = null; return true; }
         if (!p || typeof p !== 'object' || !Number.isInteger(p.wall) || !isNum(p.cu) || !isNum(p.cv)) return false;
         at = { wall: p.wall, cu: p.cu, cv: p.cv };
         return true;
      },
      keyAt,
      contains,
      press: e => (!e || typeof e !== 'object' || (e.type !== undefined && e.type !== 'touchPress') ? null : keyAt(e.wall, e.cu, e.cv)),
      clampPlace(wall, cu, cv) {
         if (!wall || typeof wall !== 'object' || !isNum(wall.w) || !isNum(wall.h) || !isNum(cu) || !isNum(cv)) return null;
         const m = cfg.MARGIN;
         return { wall: wall.id, cu: clampTo(cu, m + plateW / 2, wall.w - m - plateW / 2, wall.w / 2), cv: clampTo(cv, m + size / 2, wall.h - m - size / 2, wall.h / 2) };
      },
   };
};

// ---- what a key does to a text ---------------------------------------------------------------------------------------------------

// A key that types a character: one character (an emoji is one, though two code units long) that is not a control character.
const printable = key => {
   if (typeof key !== 'string') return false;
   const chars = Array.from(key);
   if (chars.length !== 1) return false;
   const c = key.codePointAt(0);
   return c >= 0x20 && !(c >= 0x7f && c <= 0x9f) && !(c >= 0xd800 && c <= 0xdfff);
};
const isLow = c => c >= 0xdc00 && c <= 0xdfff, isHigh = c => c >= 0xd800 && c <= 0xdbff;
// How many code units are the character before `at` (2 for a surrogate pair).
const before = (text, at) => (at >= 2 && isLow(text.charCodeAt(at - 1)) && isHigh(text.charCodeAt(at - 2)) ? 2 : 1);
const after = (text, at) => (at + 1 < text.length && isHigh(text.charCodeAt(at)) && isLow(text.charCodeAt(at + 1)) ? 2 : 1);

// The text and caret (an index into the text) after `key`: { text, caret }, or null when the key is not one of the editor's (then
// nothing is to be done). A caret that is no number is the end of the text, one outside it is held to its ends; a text that is not a
// string is empty. The text never grows past MAX_TEXT_CHARS. A key that changes nothing (Backspace at the start) still returns the
// text and caret as they are.
export const editText = (text, caret, key, cfg = CONFIG) => {
   const t = typeof text === 'string' ? text : '';
   const at = isNum(caret) ? Math.min(Math.max(Math.trunc(caret), 0), t.length) : t.length;
   const insert = s => (t.length + s.length > cfg.MAX_TEXT_CHARS ? { text: t, caret: at } : { text: t.slice(0, at) + s + t.slice(at), caret: at + s.length });
   switch (key) {
      case 'Space': return insert(' ');
      case 'Enter': return insert('\n');
      case 'Backspace': {
         if (at === 0) return { text: t, caret: at };
         const k = before(t, at);
         return { text: t.slice(0, at - k) + t.slice(at), caret: at - k };
      }
      case 'ArrowLeft': return { text: t, caret: at === 0 ? 0 : at - before(t, at) };
      case 'ArrowRight': return { text: t, caret: at >= t.length ? t.length : at + after(t, at) };
      default: return printable(key) ? insert(key) : null;
   }
};

// ---- A: the laptop's keys ----------------------------------------------------------------------------------------------------------------

const EDIT_NAMES = new Set(['Enter', 'Backspace', 'ArrowLeft', 'ArrowRight']);

// The key that a browser keydown sends to the headset, or null when it is not for the editor (and so is the page's). A shortcut (Ctrl or
// Cmd with a key; Ctrl+Alt is AltGr on Windows and makes characters) is not typing.
export const forwardKey = e => {
   if (!e || typeof e.key !== 'string' || e.isComposing) return null;
   if (e.metaKey || (e.ctrlKey && !e.altKey)) return null;
   return EDIT_NAMES.has(e.key) || printable(e.key) ? e.key : null;
};

// The keys in a batch of messages from the channel ({ index: { key } }), in the order of the indices, at most MAX_KEYS_PER_FRAME, and
// only those that are a name of at most KEY_NAME_MAX characters.
export const readKeys = (messages, cfg = CONFIG) => {
   const out = [];
   if (!messages || typeof messages !== 'object' || Array.isArray(messages)) return out;
   for (const m of Object.values(messages)) {
      if (out.length >= cfg.MAX_KEYS_PER_FRAME) break;
      if (m && typeof m === 'object' && typeof m.key === 'string' && m.key.length >= 1 && m.key.length <= cfg.KEY_NAME_MAX) out.push(m.key);
   }
   return out;
};

// Hands each key of a batch to deliver(key), one at a time. A key that throws is counted and the rest still go on: nothing escapes, because
// a throw out of the callback of server.sync leaves the batch in place, and it would come again every frame. Returns { done, failed, error }
// (error: the first thing thrown, or null).
export const deliverKeys = (messages, deliver, cfg = CONFIG) => {
   const r = { done: 0, failed: 0, error: null };
   for (const key of readKeys(messages, cfg)) {
      try { deliver(key); r.done++; } catch (e) { r.failed++; if (r.error === null) r.error = e; }
   }
   return r;
};

// A form field of the page is the page's own: keys typed there are not ours.
const inField = t => !!t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable === true);
const shownName = key => (key === ' ' ? 'Space' : key);

// The laptop's side: listens on `win` (capture phase) while active() is true, calls send(key) for each key of the editor (a false answer
// leaves the key to the page), and keeps a small status in `doc` ("forwarding keys to the headset"). Returns { status(live), dispose(),
// stats, keys() }; status(live) refreshes the text and shows or hides it.
export function createLaptopKeys({ win = globalThis.window, doc = globalThis.document, send, active = () => true, cfg = CONFIG }) {
   const stats = { sent: 0, refused: 0 };
   const taken = new Set(), shown = [], off = [];
   let gone = false;
   const on = (type, f) => {
      const options = { capture: true };
      win.addEventListener(type, f, options);
      off.push(() => win.removeEventListener(type, f, options));
   };
   const idOf = e => (typeof e.code === 'string' && e.code ? e.code : String(e.key));
   const consume = e => { e.preventDefault?.(); e.stopImmediatePropagation?.(); };

   on('keydown', e => {
      if (gone || !e || typeof e !== 'object' || !active() || inField(e.target)) return;
      const key = forwardKey(e);
      if (key === null) return;
      if (send(key) === false) { stats.refused++; return; }
      stats.sent++;
      taken.add(idOf(e));
      if (!e.repeat) { shown.push(key); if (shown.length > cfg.STATUS_KEYS) shown.shift(); }
      consume(e);
   });
   on('keyup', e => {                                          // the key that was taken is taken up too: the page's own keyup keys (h) must not run
      if (gone || !e || typeof e !== 'object' || !taken.has(idOf(e))) return;
      taken.delete(idOf(e));
      consume(e);
   });
   on('blur', () => taken.clear());                            // (a keyup that the lost focus swallowed will not come)

   let hud = null, shownText = null;
   if (doc && doc.body && typeof doc.createElement === 'function') {
      hud = doc.createElement('div');
      hud.id = 'walls-status';
      hud.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:10;padding:8px 10px;border-radius:6px;background:rgba(0,0,0,.72);' +
         'color:#e8e8e8;font:12px/1.45 monospace;white-space:pre;pointer-events:none;display:none';
      doc.body.appendChild(hud);
   }
   const status = (live = active()) => {
      const text = `WALLS  laptop: forwarding keys to the headset\nkeys: ${shown.length ? shown.map(shownName).join(' ') : '-'}`;
      if (hud && !gone) {
         if (text !== shownText) { hud.textContent = text; shownText = text; }
         hud.style.display = live ? 'block' : 'none';
      }
      return text;
   };
   const dispose = () => {
      if (gone) return;
      gone = true;
      for (const f of off.splice(0)) f();
      if (hud && hud.parentNode) hud.parentNode.removeChild(hud);
      hud = null; taken.clear(); shown.length = 0;
   };
   return { status, dispose, stats, keys: () => [...shown] };
}
