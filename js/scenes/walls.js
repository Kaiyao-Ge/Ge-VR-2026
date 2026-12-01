// Walls as screens (HW11; design: doc/hw11-design.md). In a real room, any wall becomes a display: align a virtual copy of the room to the
// real one with the two hands, then open text windows on the walls with a double pinch, drag and resize them with pinches, fold one into
// a ball with a fist and throw it (simple physics, any direction: it unfolds on the wall it hits, rests on the floor and flies home, or drops into the bin on the
// floor, which deletes the window; a double pinch with the head ray on the bin undoes the last deletion). Hands and head only: the head's forward ray is the gaze (a Quest 3S has no eye
// tracking), the hands are read from the joints of clay.handsWidget. A window has a kind: text (the default), a whiteboard the fingertip draws on, a
// clock (with a 25-minute focus timer a short pinch starts) or a photo frame; new ones come from three balls on a shelf on the anchor wall (a fist
// closes on one and the new window folds into it, to be thrown onto a wall). state().windows has each one's kind, strokes (a board's count) and timer; state().shelf the balls.
//
// This file is the shell: it reads the hardware (or the test's feed), keeps the framework's world fixed, calls the brain (walls/app.js, pure)
// once a frame, gives its picture to the view (walls/view.js), saves the room to the class server a second after the last change, loads it
// at the start, and writes the gestures and actions to the server log so that thresholds can be tuned from real sessions (in use mode also a
// `look` line every LOOK_LOG_S seconds: where the head ray and the cursor were, and with every double pinch outcome).
//
// Two roles. A page in an XR session is the HEADSET: it owns the windows, runs the gestures, loads and saves the room (wallsRoom.json) and
// takes the keys. Any other page is the LAPTOP: it only forwards its keyboard to the headset (walls/keys.js; on the channel `wallsKbd`, one
// message { key } per key) and shows a small status, "forwarding keys to the headset"; it never loads or saves the room and never runs a
// gesture. The role is looked at every frame (a page becomes the headset when the session starts); ?wallsRole=headset or ?wallsRole=laptop
// forces one (the browser tests need a headset page on a laptop browser).
//
// The world stays where it is. The framework drags the world on a thumb-to-pinky pinch (js/render/core/inputEvents.js) and rotates it
// with both; windows stuck to real walls cannot allow that, so every frame this scene puts worldCoords back to identity.
//
// Test hook: window.wallsDebug = {
//    feed(frame | null)   hands the scene one frame in the model frame, { t, head: { o, d } | null, hands: { left, right } } with a hand
//                         being { joints: [25 x [x,y,z]] }, runs it at once, and returns the actions it caused; from then on the hardware is
//                         not read. feed(null) goes back to the hardware.
//    state()              what the scene thinks: mode ('align' | 'use'), pose, windows, selected, hover, cursor, worldCoords, head (the one
//                         in use), camera (the real head), drawn nodes, canvases, errors, role ('headset' | 'laptop'), keys (the strip: where
//                         it is, its keys' centres, the one under a fingertip and the one pressed), guard (seconds of typing guard left),
//                         keysSent (laptop) and keysIn (headset) counts, hint (what the head-locked panel says now: { tag, lines, note, warn,
//                         red } and, in use mode, refusal; the panel of align mode, or the how-to panel of use mode ('WALLS') while the
//                         room has no window; else null), useRefusal (why the last window was refused, for USE_REFUSAL_S), cursor (with
//                         clamped: the ray left over the ceiling or into the floor and the dot is at the top or foot of the wall), bin ({ on: the head
//                         ray is on the bin, full: it holds a window, trash: that window as it was (id, wall, cu, cv, w, h, text) or null }), binLit
//                         (its rim is lit) and binBall (the plain ball is in its opening),
//                         flash / saveBlocked / dotRed (a refusal is flashing, saving is blocked, the dot is red),
//                         edgeOpacity, wallsShown (the wall squares drawn), windowUnits (the texture channel of each window's canvas), ...
//    setText(id, text)    sets the text of a window
// }
// Only a headset page takes feed(); a laptop page answers [] and runs nothing.
import * as cg from '../render/core/cg.js';
import * as global from '../global.js';
import * as CONFIG from './walls/config.js';
import { createApp } from './walls/app.js';
import { createView } from './walls/view.js';
import { createLaptopKeys, deliverKeys } from './walls/keys.js';
import { releaseTextures } from './rails/textures.js';

const CHANNEL = 'wallsKbd';                           // the laptop's keys to the headset, over the class server's message queue

let cleanup;
export const init = async (model, ctx = {}, ctxForever = {}) => {
   ctxForever.wallsCleanup?.();                       // a hot reload: the old one first
   const cfg = CONFIG;
   const clay = window.clay;
   const nowS = () => performance.now() / 1000;      // the clock of the XR frame timestamps: monotonic, in seconds
   const xr = () => !!window.isXR?.();
   let dead = false, fed = false, errors = 0, lastError = '', keysIn = 0;

   // ---- the role --------------------------------------------------------------------------------------------------------------
   const params = new URLSearchParams(globalThis.location?.search || '');
   const forced = ['headset', 'laptop'].includes(params.get('wallsRole')) ? params.get('wallsRole') : null;
   const role = () => forced || (xr() ? 'headset' : 'laptop');
   let lastRole = null;

   // ---- the server log: what happened, throttled ------------------------------------------------------------------------
   // Entries wait in a queue and go out at most every LOG_FLUSH_S, at most LOG_MAX lines a time: a few lines a second at the most,
   // since only gesture starts and ends and actions come here (never the per-frame hover).
   let queue = [], dropped = 0, flushedAt = performance.now();
   const flush = () => {
      flushedAt = performance.now();
      if (!queue.length && !dropped) return;
      const lines = queue.map(e => 'walls ' + JSON.stringify(e));
      if (dropped) lines.push('walls ' + JSON.stringify({ ev: 'log', dropped }));
      queue = []; dropped = 0;
      try { window.server?.log?.(lines.join('\n')); } catch (e) { /* the server may be gone */ }
   };
   const log = entry => { if (queue.length < cfg.LOG_MAX) queue.push(entry); else dropped++; };

   const app = createApp(cfg, { log });
   log({ ev: 'action', t: Math.round(nowS() * 1000) / 1000, act: 'start', xr: xr(), role: role(), room: cfg.ROOM });
   const owned = [];
   const view = createView(model, cfg, owned);

   // ---- the saved room ------------------------------------------------------------------------------------------------------
   // Asked for now; the brain applies it after the first alignment and decides when anything may be written (walls/store.js: only
   // "no such file" means there is none; any other failure is tried again a few times and then blocks all saving, so that the author's
   // file is never replaced by a room that is not theirs). `server.get` also calls onErr when the callback throws: each try counts once.
   let retryTimer = null;
   const askForRoom = () => {
      retryTimer = null;
      let answered = false;
      const answer = (kind, data) => {
         if (answered || dead) return;
         answered = true;
         let retry = null;
         try { retry = app.answerLoad(kind, data); } catch (e) { console.error('walls:', e); }
         if (retry) retryTimer = setTimeout(askForRoom, retry.retryAfterS * 1000);
      };
      const failed = text => answer(String(text).indexOf('Cannot ') === 0 ? 'missing' : 'error', typeof text === 'string' ? text : '');
      if (!window.server?.get) { answer('error', 'no server'); return; }
      try { window.server.get('wallsRoom', data => answer('file', data), failed); } catch (e) { answer('error', String(e)); }
   };
   let asked = false;
   const askOnce = () => { if (!asked) { asked = true; askForRoom(); } };       // (only a headset asks, and once: see the frame)

   // The writes the brain says are due, done in order (a copy of an unreadable file first); one line in the log for each.
   const doWrites = list => {
      for (const w of list) {
         try { window.server?.set?.(w.key, w.value); } catch (e) { /* the server may be gone */ }
         log({ ev: 'action', t: Math.round(nowS() * 1000) / 1000, act: w.key === 'wallsRoom' ? 'save' : 'backup', key: w.key, windows: Array.isArray(w.value && w.value.windows) ? w.value.windows.length : null });
      }
   };
   const saveTick = () => doWrites(app.savePoll(performance.now()));

   // ---- keeping the world fixed ---------------------------------------------------------------------------------------------
   const I = cg.mIdentity();
   const identity = m => !!m && m.length >= 16 && I.every((v, i) => m[i] === v);
   const keepWorld = () => {
      if (identity(window.worldCoords) && identity(clay.inverseRootMatrix)) return;
      window.worldCoords = cg.mIdentity();
      clay.inverseRootMatrix = cg.mIdentity();
      clay.root().setMatrix(window.worldCoords);
      if (global.gltfRoot) global.gltfRoot.matrix = window.worldCoords;
   };

   // ---- the keys ------------------------------------------------------------------------------------------------------------------
   // Every page makes the channel and calls sync each frame (sync is also what sends what this page has queued). Messages from this
   // page itself come back too: they are skipped. Only a headset acts on the keys of the others.
   window.server?.init?.(CHANNEL, {}, { accumulate: true });
   const sendKey = key => {
      try { window.server.send(CHANNEL, { key }); return true; } catch (e) { return false; }      // (no server: the key stays the page's)
   };
   const laptopKeys = createLaptopKeys({ win: window, doc: document, send: sendKey, active: () => !dead && role() === 'laptop', cfg });
   let roleNow = null;                                            // the role of the frame in hand (read by onKeys)
   // A throw out of this callback would leave the batch in place, and server.sync would hand it over again every frame: so no key may throw
   // out of it (deliverKeys counts it and goes on with the rest).
   const onKeys = (messages, sender) => {
      if (roleNow !== 'headset' || sender === window.clientID) return;
      const r = deliverKeys(messages, key => { keysIn++; app.key(key); }, cfg);
      if (r.failed) {
         errors += r.failed;
         const message = 'key ' + r.error.message;
         if (message !== lastError) console.error('walls:', r.error);
         lastError = message;
      }
   };
   const syncKeys = r => { roleNow = r; window.server?.sync?.(CHANNEL, onKeys); };

   // ---- the hardware ----------------------------------------------------------------------------------------------------------
   // The real head (between the eyes, in the model frame), as Rails reads it: position m[12..14], forward -(m[8], m[9], m[10]).
   const cameraNow = () => {
      const views = clay.views;
      if (!views || !views.length || !views[0].viewMatrix) return null;
      const inv = v => cg.mInverse(v.viewMatrix);
      const m = cg.mMultiply(clay.inverseRootMatrix, views.length > 1 ? cg.mix(inv(views[0]), inv(views[1]), .5) : inv(views[0]));
      const d = [-m[8], -m[9], -m[10]], l = Math.hypot(...d);
      return l > 0 && m.every(Number.isFinite) ? { o: [m[12], m[13], m[14]], d: d.map(x => x / l) } : null;
   };
   // A hand's 25 joints in the model frame, or null. Hand joints are only updated while a hand is tracked (a lost hand keeps its last
   // joints, and a hand never seen has them all at the origin): so a hand is live while its wrist matrix is a new array (the framework
   // makes one for every update) at most HAND_STALE_S old, and away from the origin.
   const lastWrist = { left: null, right: null }, lastFresh = { left: -1e9, right: -1e9 };
   const handNow = (hand, now) => {
      const hw = clay.handsWidget;
      if (!hw) return null;
      const wrist = hw.getMatrix(hand, 0, 0);
      if (wrist !== lastWrist[hand]) { lastWrist[hand] = wrist; lastFresh[hand] = now; }
      if (now - lastFresh[hand] > cfg.HAND_STALE_S || (wrist[12] === 0 && wrist[13] === 0 && wrist[14] === 0)) return null;
      const joints = [];
      for (let f = 0; f < 5; f++) for (let j = 0; j < 5; j++) {
         const m = hw.getMatrix(hand, f, j);
         const p = cg.mTransform(clay.inverseRootMatrix, [m[12], m[13], m[14]]);
         if (!p.every(Number.isFinite)) return null;
         joints.push([p[0], p[1], p[2]]);
      }
      return { joints };
   };
   const hardwareFrame = camera => {
      const now = nowS();
      const live = xr() && window.handtracking;       // on a laptop (or with controllers) there are no hands: none are made up
      return { t: now, head: camera, hands: { left: live ? handNow('left', now) : null, right: live ? handNow('right', now) : null } };
   };

   // ---- the frame -----------------------------------------------------------------------------------------------------------------
   let camera = null;
   const process = frame => {
      const acts = app.step(frame);
      view.update(app.snapshot());
      return acts;
   };

   let statusRole = null, statusSent = -1;
   model.animate(() => {
      if (dead) return;
      try {
         keepWorld();
         camera = cameraNow();
         const r = role();
         if (r !== lastRole) {
            if (lastRole === 'headset') doWrites(app.flushWrites(performance.now()));      // no longer the headset: what is due is written, then never again
            lastRole = r;
            log({ ev: 'action', t: Math.round(nowS() * 1000) / 1000, act: 'role', role: r });
            if (r === 'headset') askOnce();
         }
         syncKeys(r);
         if (r === 'headset') {
            if (!fed) process(hardwareFrame(camera));
            else view.update(app.snapshot());
            saveTick();
         } else view.update(app.snapshot());
         if (r !== statusRole || laptopKeys.stats.sent !== statusSent) { statusRole = r; statusSent = laptopKeys.stats.sent; laptopKeys.status(r === 'laptop'); }
         if (performance.now() - flushedAt >= cfg.LOG_FLUSH_S * 1000) flush();
      } catch (e) {
         errors++;
         const message = e.message + ' ' + (e.stack?.split('\n')[1]?.trim() || '');
         if (message !== lastError) console.error('walls:', e);
         lastError = message;
      }
   });

   // ---- the test hook ----------------------------------------------------------------------------------------------------------------
   window.wallsDebug = {
      feed(frame) {
         if (role() !== 'headset') return [];                  // the laptop runs no gestures
         if (frame === null || frame === undefined) { fed = false; return []; }
         fed = true;
         return process(frame);
      },
      state() {
         const st = app.state(), vs = view.stats;
         return { ...st, worldCoords: Array.from(window.worldCoords), camera, drawn: vs.drawn, canvases: owned.length,
                  repaints: vs.repaints, fed, hands: fed ? 'fed' : (xr() && window.handtracking ? 'hardware' : null), errors, lastError,
                  role: role(), keysSent: laptopKeys.stats.sent, keysIn,
                  hint: vs.hint, dotRed: vs.dotRed, edgeOpacity: vs.edgeOpacity, wallsShown: vs.walls, windowUnits: vs.units, binLit: vs.binLit, binBall: vs.binBall };
      },
      setText(id, text) { const ok = app.setText(id, text); view.update(app.snapshot()); return ok; },
   };

   cleanup = ctxForever.wallsCleanup = () => {
      try { doWrites(app.flushWrites(performance.now())); } catch (e) { /* leaving anyway */ }     // a change of the last second is not lost
      dead = true;
      clearTimeout(retryTimer);
      laptopKeys.dispose();
      flush();
      view.dispose();
      releaseTextures(owned);
      delete window.wallsDebug;
      delete ctxForever.wallsCleanup;
   };
};

export const deinit = () => { cleanup?.(); cleanup = null; };
