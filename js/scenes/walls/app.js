// The brain of the "walls as screens" scene: align mode and use mode, and what each gesture does. Pure, with no Clay, no DOM and no
// wall clock (every timer runs on the `t` of the frames fed to step()), so that Node checks it and the browser test can feed it hands.
// walls.js reads the hardware (or the test's feed), calls step() once a frame, hands snapshot() to the view, and does the saving and
// the server log. Modules used: room (walls, alignment), gestures (from joints), windows (the list), throw (fold, hold, throw), keys (the
// strip of wall keys, and what a key does to a text).
//
// One frame in: { t (seconds), head: { o: [x,y,z], d: [x,y,z] } | null, hands: { left, right } } in the MODEL frame, a hand being
// { joints: [25 x [x,y,z]] } or null when it is not tracked. In align mode the gestures read the model frame as it is; in use mode
// everything is turned into the room frame with the room's pose first (so that windows and walls stand still while the pose is fixed).
//
// ALIGN MODE (the scene starts here; window gestures are off). The pinch of one hand takes the index tip of the OTHER hand as a
// corner of the anchor wall: first the left one, then the right one, which gives the pose. Then, with both hands pinching, the room
// slides with the middle point between the hands and turns with the line between them (about the middle point, measured in the model
// frame). A double pinch ends align mode, but only after both corners are taken and not when it is the corner pinch itself that pairs
// with the next pinch. A pinch that comes while the second corner is wanted and whose corner hand is less than CORNER_MIN_MOVE from the
// first corner is no attempt at it (the author is finishing, not walking): no refusal, no flash, the panel says to walk (WALK_HINT_S).
// A second corner that is not the wall's length (ALIGN_TOL) from the first is refused: the scene waits for the right corner again, and
// says so (the flash, and the panel). Both fists start the corners over, but only when it is meant: both in a STRICT fist (FIST_STRICT_R),
// both raised in front of the face (within REALIGN_FACE_R of the head, not more than REALIGN_BELOW_HEAD below it), for REALIGN_S.
// A hand whose joints are collapsed to one point (the framework's untracked hand) is not tracked: it is left out of every frame.
// A refusal (a corner, a window that cannot be made) flashes for REFUSE_FLASH_S: snapshot().flash; while saving is blocked,
// snapshot().saveBlocked is true all the while: the view turns the head-ray dot (and, in align mode, the hint panel) red.
//
// USE MODE. The head ray's hit on a wall gives the cursor (room.js cursorHit: a ray that leaves over the ceiling or into the floor lands at the
// top or the foot of the wall it leaves by, `clamped`; only a ray with no floor-plan direction, or a head outside looking away, gives none); the
// window under it (if it is open) is hovered and selected.
//   double pinch   on an empty wall point: create a window there in the standard state; on a window: restore it to the standard
//                  state at the hit. (At most MAX_WINDOWS: a refusal is logged.)
//   pinch + move   on a window: it slides along its wall by DRAG_GAIN times the hand's motion (after the hand has moved DRAG_START)
//   both pinch     on a window: resize by the ratio of the spans between the hands
//   fist           on a window: it folds into a ball in that fist (a ball that this same hand lost is taken back first)
//   open the fist  throws the ball, with simple physics (physics.js) in any direction: it leaves with THROW_GAIN times the hand's velocity (the last
//                  VEL_WINDOW_S), at most THROW_MAX_SPEED, its direction turned THROW_AIM towards the head ray (throw.js launchVelocity); a hand slower
//                  than THROW_MIN_SPEED just drops it with the hand's own velocity. The ball unfolds on the wall it hits, centred on the hit (its window's
//                  size, kept inside the wall); bounces off the ceiling and the floor, rests on the floor and flies home (guided arc, FLY_S) after REST_HOME_S;
//                  flies home after FLIGHT_MAX_S in the air; and into the bin it is swallowed (SWALLOW_S): the window leaves the room and is kept as the
//                  bin's `trash` (saved with the room; only the last one). A fist of either hand within GRAB_R of a ball in the air or at rest catches it.
//                  A fist that is lost while its last frames were as fast as a throw (THROW_MIN_SPEED: tracking drops a hand in a fast flick) throws it
//                  the same way ({ act: 'throw', lost: true }); one that is lost slowly or still leaves the ball hanging for LOST_RETURN_S, then it flies home
//   double pinch   with the head ray on the bin (within BIN_R + BIN_RAY_MARGIN of its axis, nearer than the wall behind it): undo. The window in the
//                  bin comes out as a ball and flies (guided, FLY_S) to its old wall, place and size and unfolds there; the bin is emptied. An empty bin
//                  or MAX_WINDOWS windows already refuses ({ act: 'restoreRefused', reason: 'bin empty' | 'four windows at most' }, the dot flashes red)
//   both strict fists raised in front of the face for REALIGN_S    back to align mode (a ball in a fist goes home)
//   touch a wall key     the index tip reaching the wall over one of the six keys of the strip (keys.js) presses it: the key edits the
//                        selected window (the one under the head ray, else the last selected), or Close removes it
//   touch and hold       an index tip held MOVE_STRIP_S on an empty wall spot (no key, no window) moves the strip there (saved in the file)
// The keys of the laptop come in by key(): they edit the selected window the same way. Every key from the laptop starts the typing guard:
// for TYPING_GUARD_S (counted from the first frame after it) no gesture can START (pinch, double pinch, both-hand pinch, fist, wall
// touch), so hands resting on the laptop do nothing. A drag or a both-hand resize under way ends at the key, the window where it stands; a fist
// that opens inside the guard lets its ball go without a throw (it flies home, never stuck); the other ends of gestures pass as usual. A wall key is
// not a laptop key: it starts no guard.
// A window that is not 'open' belongs to the tosser until it lands: nothing here touches it, and no key reaches it.
//
// KINDS. A window has a `kind` ('text', 'board', 'clock', 'photo'; windows.js); fold, throw and land keep it. On a BOARD the index tip touching the
// wall inside it draws: touchPress starts a stroke, every touchHover while pressed adds a point (windows.js extendStroke skips points nearer than
// BOARD_MIN_STEP), touchUp ends it; the wall key Backspace (or the laptop's) takes the last stroke away; the typing guard blocks it like any touch.
// A short pinch (PINCH_TAP_S, the wrist moving less than PINCH_TAP_MOVE and no drag) on a CLOCK starts the focus timer (TIMER_S; another one stops it;
// DONE_S of "Done" after zero) and on a PHOTO shows the next of PHOTOS; the timer and the picture are not saved. The pinch that is the first of a
// double pinch is undone when the second one comes (a double pinch restores the window and nothing more).
// THE SHELF: three balls on the anchor wall (SHELF_AT, config.js; drawn in use mode only). A fist that closes within GRAB_R of one makes a new window
// of its kind, SHELF_NEW_W wide, at the shelf, and folds it into that fist (it is thrown like any other); four windows already: refused
// ({ act: 'createRefused', reason: 'four windows at most', shelf: true }, the dot flashes red). The ball stays on the shelf.
//
// What comes out: step() returns the actions of the frame ({ act, ... }); every gesture event (but the per-frame wall hover and the
// per-frame both-hand move) and every action also goes to `opts.log` as a plain, rounded, JSON-safe object ({ ev: 'gesture' | 'action',
// t, ... }), which the scene throttles into the server log so that thresholds can be tuned from the author's sessions. So that a session can be
// read afterwards, every double pinch outcome of use mode (create, restore, ignored, createRefused) carries `head` ({ o, d }, the head ray in the
// ROOM frame) and `cursor` ({ wall, cu, cv, clamped } or null), and in use mode a `look` action with the same two goes to the log (only the log,
// it is no action of the frame) every LOOK_LOG_S seconds, the first on the first use-mode frame.
// The log also has: throw { id, hand, speed, v (2 dp), aim, lost? } (home: true instead of v and aim inside the typing guard), bounce { id, surface },
// landed, rest { id }, binned { id, replaced (the id of the window in the bin that this one replaced, or null) }, restored { id }, restoreRefused
// { reason }, caught { id, hand }. While the room has no window the view shows a head-locked panel that says what to do (hints.js useHint); a refused window flashes it red, and
// snapshot().useRefusal keeps the reason ('no wall', 'no size', 'max', 'bad') for USE_REFUSAL_S so that the panel can say it.

import * as CONFIG from './config.js';
import { walls as roomWalls, cursorHit, rayBinHit, alignFromCorners, nudge } from './room.js';
import { createGestures, handSpread, fistReach } from './gestures.js';
import { createWindows, standardRect, extraOf } from './windows.js';
import { createTosser, launchVelocity } from './throw.js';
import { createStore } from './store.js';
import { keyStrip, editText } from './keys.js';

const HANDS = ['left', 'right'];
const WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 9;
const KNUCKLES = [6, 11, 16, 21];
const JOINTS = 25;

const isNum = x => typeof x === 'number' && Number.isFinite(x);
const isVec = v => !!v && typeof v === 'object' && v.length >= 3 && isNum(v[0]) && isNum(v[1]) && isNum(v[2]);
const len = v => Math.hypot(v[0], v[1], v[2]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const palmOf = J => [0, 1, 2].map(k => (J[WRIST][k] + KNUCKLES.reduce((sum, i) => sum + J[i][k], 0)) / 5);   // as gestures.js
const pinchOf = J => mid(J[THUMB_TIP], J[INDEX_TIP]);
const r3 = x => Math.round(x * 1000) / 1000 + 0;      // (+ 0: never -0)

// A value as the log wants it: numbers rounded to the millimetre (not finite: null), lists and plain objects likewise, strings and
// booleans as they are, anything else dropped.
const clean = v => {
   if (typeof v === 'number') return Number.isFinite(v) ? r3(v) : null;
   if (typeof v === 'string' || typeof v === 'boolean' || v === null) return v;
   if (Array.isArray(v)) return v.map(clean);
   if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') out[k] = clean(x);
      return out;
   }
   return null;
};

export const createApp = (cfg = CONFIG, opts = {}) => {
   const emit = typeof opts.log === 'function' ? opts.log : () => {};
   const walls = roomWalls(cfg.ROOM);
   const windows = createWindows(cfg, walls);
   const tosser = createTosser(cfg, walls);

   let pose = { yaw: 0, tx: 0, tz: 0 };         // room frame -> model frame
   let mode = 'align', step = 0;                // step: 0 = left corner next, 1 = right corner next, 2 = both taken (nudging allowed)
   let corners = [null, null], cornerError = null, cornerAt = -Infinity;
   let refusedAt = -Infinity, refusal = null;   // when the last refusal was (the flash), and a refused second corner's { dist, expected }
   let walkAt = -Infinity;                      // when the last pinch too near the first corner was (the panel says to walk for WALK_HINT_S)
   let engine = createGestures(cfg);            // a fresh one when the mode changes: its history is in the frame of its mode
   let t = 0;                                   // the time of the frame in hand
   let cursor = null, hover = null, selected = null, headRoom = null, headModel = null;
   let drag = null, resize = null;
   let ink = null;                              // a stroke being drawn on a board: { hand, id }
   let inkEnd = null;                           // where and when the last stroke ended: { id, t } (a touch that starts again right there goes on with it)
   let tap = null, lastTap = null;              // a pinch on a clock or a photo that may be a short one: { hand, id, t0, wrist }; the last short pinch that did something: { hand, t, undo }
   const binRay = { dist: 0, point: [0, 0, 0] };         // where the head ray meets the bin (rayBinHit writes into it: a frame makes no new objects)
   let onBin = false;                           // the head ray is on the bin (in use mode), nearer than the wall behind it
   const binView = { on: false, full: false, dist: 0, point: [0, 0, 0] };      // what the view reads of it (dist and point: where the head ray meets it)
   const mouth = [cfg.BIN_AT[0], cfg.BIN_H - cfg.BIN_MOUTH_DROP, cfg.BIN_AT[1]];     // the middle of the bin's opening: a restored window comes out of it
   const shelfWall = walls[cfg.SHELF_AT.wall];  // the shelf's balls: where each stands in the room frame (0.1 m out from the wall)
   const shelfBalls = cfg.SHELF_KINDS.map((kind, i) => {
      const cu = cfg.SHELF_AT.cu + (i - (cfg.SHELF_KINDS.length - 1) / 2) * cfg.SHELF_GAP;
      return { kind, pos: [shelfWall.o[0] + cu * shelfWall.u[0] + cfg.SHELF_OUT * shelfWall.n[0], cfg.SHELF_AT.cv, shelfWall.o[2] + cu * shelfWall.u[2] + cfg.SHELF_OUT * shelfWall.n[2]] };
   });
   const held = { left: null, right: null };    // the id of the window whose ball is in each fist
   const lostBy = new Map();                    // window id -> the hand that lost its ball (only that hand may take it back)
   let bothFistSince = null;                    // since when both hands have been in a strict fist, raised in front of the face
   let revision = 0;                            // up by one with every change that is worth saving
   let useRefusal = null, lookAt = -Infinity;   // the last refused window ({ reason, at }) for the panel of an empty room; when the last `look` line was logged
   const store = createStore(cfg, walls);       // when the saved room may be applied, and when and what may be written (store.js)
   let out = [];                                // the actions of the frame in hand

   // The keyboard: the strip of wall keys, where the caret of each window is (an index into its text; no entry = the end), the typing guard,
   // the key under a fingertip, and a touch held on an empty spot (it moves the strip).
   const strip = keyStrip(cfg);
   const carets = new Map();
   let keyPending = false, guardUntil = -Infinity;       // a key came: the guard starts with the next frame, whose time is the app's clock
   let down = null, hold = null;                         // { hand, name } of the key a fingertip pressed; { hand, wall, cu, cv, t0, fired } of a hold
   const keysView = { shown: false, wall: 0, cu: 0, cv: 0, hover: null, down: null };      // what the view reads
   const frameKey = { name: null };                      // the key a fingertip hovers over in this frame

   // The joints of both hands for the gestures: plain arrays, in the frame asked for. Buffers are reused, so a frame allocates little.
   const buf = { left: { joints: Array.from({ length: JOINTS }, () => [0, 0, 0]) }, right: { joints: Array.from({ length: JOINTS }, () => [0, 0, 0]) } };
   const readHands = (src, toRoomPose) => {
      const hands = { left: null, right: null };
      if (!src || typeof src !== 'object') return hands;
      const c = toRoomPose ? Math.cos(toRoomPose.yaw) : 1, s = toRoomPose ? Math.sin(toRoomPose.yaw) : 0;
      for (const name of HANDS) {
         const J = src[name] && src[name].joints;
         if (!J || J.length < JOINTS) continue;
         let ok = true;
         for (let i = 0; i < JOINTS && ok; i++) ok = isVec(J[i]);
         if (!ok) continue;                                     // a broken joint: the hand is not tracked this frame
         if (handSpread(J) < cfg.HAND_MIN_SPREAD) continue;     // all its joints at one point: the framework's hand that is not tracked
         const b = buf[name].joints;
         for (let i = 0; i < JOINTS; i++) {
            const p = J[i], q = b[i];
            if (toRoomPose) {                                   // room = rotY(-yaw) * (model - (tx, 0, tz)), as room.js toRoom
               const x = p[0] - toRoomPose.tx, z = p[2] - toRoomPose.tz;
               q[0] = c * x - s * z; q[1] = p[1]; q[2] = s * x + c * z;
            } else { q[0] = p[0]; q[1] = p[1]; q[2] = p[2]; }
         }
         hands[name] = buf[name];
      }
      return hands;
   };
   const readHead = (h, toRoomPose) => {
      if (!h || !isVec(h.o) || !isVec(h.d) || !(len(h.d) > 0)) return null;
      const d = [h.d[0] / len(h.d), h.d[1] / len(h.d), h.d[2] / len(h.d)];
      if (!toRoomPose) return { o: [h.o[0], h.o[1], h.o[2]], d };
      const c = Math.cos(toRoomPose.yaw), s = Math.sin(toRoomPose.yaw), x = h.o[0] - toRoomPose.tx, z = h.o[2] - toRoomPose.tz;
      return { o: [c * x - s * z, h.o[1], s * x + c * z], d: [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]] };
   };

   // ---- the log and the actions ---------------------------------------------------------------------------------------
   const note = entry => { try { emit(clean(entry)); } catch (e) { /* a log that fails must not stop the scene */ } };
   const action = (act, data = {}) => { out.push({ act, ...data }); note({ ev: 'action', t, act, ...data }); };
   // An action that says "no" (a corner, a window): the same, and the flash starts.
   const refuse = (act, data) => { refusedAt = t; action(act, data); };
   // Where the author was looking, for the log: the head ray in the room frame and the cursor (null if there is none), rounded to the millimetre.
   const aim = () => ({
      head: headRoom ? { o: headRoom.o.map(r3), d: headRoom.d.map(r3) } : null,
      cursor: cursor ? { wall: cursor.wall.id, cu: r3(cursor.cu), cv: r3(cursor.cv), clamped: !!cursor.clamped } : null,
   });
   const logGesture = e => {
      if (e.type === 'touchHover' || e.type === 'bothPinchMove') return;      // every frame: not for the log
      note({ ev: 'gesture', t, ...e });
   };

   const byId = id => (id === null || id === undefined ? null : windows.byId(id));
   const changed = () => { revision++; };

   // The window whose rect holds the hit (the nearest centre when they overlap) among those that `accept`.
   const windowAt = (hit, accept) => {
      let best = null, bestD = Infinity;
      for (const w of windows.list()) {
         if (!accept(w) || w.wall !== hit.wall.id || Math.abs(hit.cu - w.cu) > w.w / 2 || Math.abs(hit.cv - w.cv) > w.h / 2) continue;
         const d = Math.hypot(hit.cu - w.cu, hit.cv - w.cv);
         if (d < bestD) { bestD = d; best = w; }
      }
      return best;
   };

   // ---- the interactions that a window can be in the middle of ---------------------------------------------------------
   const endDrag = () => {
      if (!drag) return;
      const win = byId(drag.id), d = drag;
      drag = null;
      if (d.started && win) action('dragEnd', { id: d.id, hand: d.hand, dcu: win.cu - d.cu0, dcv: win.cv - d.cv0 });
   };
   const endResize = () => {
      if (!resize) return;
      const win = byId(resize.id), id = resize.id;
      resize = null;
      if (win) action('resizeEnd', { id, w: win.w });
   };
   // Forget everything that points at window `win` (it is going away, or is folded).
   const release = id => {
      if (drag && drag.id === id) drag = null;
      if (resize && resize.id === id) resize = null;
      if (ink && ink.id === id) ink = null;
      if (tap && tap.id === id) tap = null;
      for (const h of HANDS) if (held[h] === id) held[h] = null;
      lostBy.delete(id);
      carets.delete(id);
      if (selected === id) selected = null;
      if (hover && hover.id === id) hover = null;
   };

   // ---- the keys -------------------------------------------------------------------------------------------------------------
   // The strip's place for drawing and touching: the saved one (else the default), held inside its wall. What the file has is not changed by this.
   const syncStrip = () => {
      const raw = windows.keys() || strip.defaultPlace();
      strip.setPlace(strip.clampPlace(walls[raw.wall], raw.cu, raw.cv));
   };
   syncStrip();

   const removeWindow = id => {
      const win = byId(id);
      if (!win) return false;
      tosser.cancel(win);
      release(id);
      windows.remove(id);
      changed();
      action('remove', { id });
      return true;
   };
   // What a key does to the selected window, if that one is open (a ball in the air or in a fist is the tosser's). True when it was a key of the editor.
   const typeKey = key => {
      const win = selected === null ? null : byId(selected);
      if (!win || win.state !== 'open') return false;
      if (win.kind !== 'text') {                 // a board's Backspace takes its last stroke away; nothing else is typed into a board, a clock or a photo
         if (win.kind !== 'board' || key !== 'Backspace') return false;
         if (windows.undoStroke(win.id)) { changed(); action('undoStroke', { id: win.id }); }
         return true;
      }
      const r = editText(win.text, carets.has(win.id) ? carets.get(win.id) : win.text.length, key, cfg);
      if (!r) return false;
      if (r.text !== win.text) { windows.setText(win.id, r.text); changed(); }
      carets.set(win.id, r.caret);
      return true;
   };
   const closeSelected = () => {
      const win = selected === null ? null : byId(selected);
      return !!win && win.state === 'open' && removeWindow(win.id);
   };
   const guarded = () => t < guardUntil - 1e-9;

   // A touch of a fingertip on the wall in use mode: on a key it presses it; on an empty spot it starts a hold.
   const covered = e => windows.list().some(w => w.wall === e.wall && Math.abs(e.cu - w.cu) <= w.w / 2 && Math.abs(e.cv - w.cv) <= w.h / 2);
   // A touch point in the window's own coordinates: 0..1 across its width and down its height (the canvas's).
   const inWindow = (win, e, out) => { out[0] = (e.cu - (win.cu - win.w / 2)) / win.w; out[1] = (win.cv + win.h / 2 - e.cv) / win.h; return out; };
   const pt = [0, 0];
   const boardAt = e => windowAt({ wall: { id: e.wall }, cu: e.cu, cv: e.cv }, w => w.kind === 'board' && w.state === 'open');
   const touchPress = e => {
      const name = strip.keyAt(e.wall, e.cu, e.cv);
      if (name) {
         down = { hand: e.hand, name };
         action('wallKey', { key: name, hand: e.hand, id: selected });
         if (name === 'Close') closeSelected(); else typeKey(name);
         return;
      }
      const board = strip.contains(e.wall, e.cu, e.cv) ? null : boardAt(e);
      if (board) {
         inWindow(board, e, pt);
         if (!ink) {
            // A fingertip on a real wall comes and goes by a centimetre or two: a touch that starts again within STROKE_JOIN_S and STROKE_JOIN_M of where
            // the last stroke on this board ended goes on with that stroke instead of starting a new one, so a line is not cut into dashes.
            const s = inkEnd && inkEnd.id === board.id && t - inkEnd.t <= cfg.STROKE_JOIN_S && board.strokes.length ? board.strokes[board.strokes.length - 1] : null;
            const last = s && s[s.length - 1];
            const join = !!last && Math.hypot((pt[0] - last[0]) * board.w, (pt[1] - last[1]) * board.h) <= cfg.STROKE_JOIN_M;
            if (join || windows.beginStroke(board.id, pt[0], pt[1])) {
               if (join) windows.extendStroke(board.id, pt[0], pt[1]);
               ink = { hand: e.hand, id: board.id }; selected = board.id; changed();
            }
         }
      } else if (!strip.contains(e.wall, e.cu, e.cv) && !covered(e)) hold = { hand: e.hand, wall: e.wall, cu: e.cu, cv: e.cv, t0: t, fired: false };
   };
   const touchHover = e => {
      const name = strip.keyAt(e.wall, e.cu, e.cv);
      if (name && (frameKey.name === null || e.pressed)) frameKey.name = name;
      if (ink && ink.hand === e.hand && e.pressed) {
         const win = byId(ink.id);
         if (!win || win.state !== 'open' || e.wall !== win.wall) ink = null;
         else { inWindow(win, e, pt); if (windows.extendStroke(win.id, pt[0], pt[1])) changed(); }
      }
      if (!hold || hold.hand !== e.hand || !e.pressed) return;
      if (e.wall !== hold.wall || Math.hypot(e.cu - hold.cu, e.cv - hold.cv) > cfg.HOLD_MOVE) hold = null;           // a slide is not a hold
      else if (!hold.fired && t - hold.t0 >= cfg.MOVE_STRIP_S - 1e-9) {
         hold.fired = true;
         const p = strip.clampPlace(walls[e.wall], e.cu, e.cv);
         if (p && windows.setKeys(p)) { syncStrip(); changed(); action('moveKeys', { ...p }); }
      }
   };

   // ---- the saved room ---------------------------------------------------------------------------------------------------
   const loadNow = (data, report) => {
      tosser.cancelAll();                        // (a load replaces the window objects)
      drag = null; resize = null; ink = null; tap = null; lastTap = null; held.left = held.right = null; lostBy.clear(); carets.clear(); hold = null; down = null;
      const result = windows.load(data, walls);
      syncStrip();
      if (selected !== null && !windows.byId(selected)) selected = null;
      action('load', report || { ok: result.ok, loaded: result.loaded, dropped: result.dropped });
      return result;
   };
   // The saved room comes after the first alignment (so that it lands on the right walls at once). Windows made meanwhile are merged in
   // after the saved ones (store.js), never dropped; the merge is a change to save.
   const maybeLoad = () => {
      if (!store.hasPending || mode !== 'use') return;
      const current = windows.list().length || windows.trash() ? windows.toJSON() : null;
      const old = selected;
      const r = store.resolve(current);
      if (r.file) {
         loadNow(r.file, r.report);
         if (old !== null && r.idMap[old] !== undefined && windows.byId(r.idMap[old])) selected = r.idMap[old];
         if (r.report.merged) changed();
      } else action('load', r.report);
   };

   // The typing guard: while it lasts, the events that START a gesture are dropped (and said in the log). The per-frame move of a both-hand
   // pinch has no start of its own in align mode (it nudges), so it is dropped there too, quietly. What ends a gesture always comes through.
   const STARTS = new Set(['pinchDown', 'bothPinchDown', 'doublePinch', 'fistDown', 'touchPress']);
   const blocked = (e, align) => {
      if (!guarded()) return false;
      if (STARTS.has(e.type)) { action('typingGuard', { type: e.type, hand: e.hand }); return true; }
      return align && e.type === 'bothPinchMove';
   };

   // ---- align mode -----------------------------------------------------------------------------------------------------------
   const takeCorner = (e, hands) => {
      const other = e.hand === 'left' ? 'right' : 'left';
      const joints = hands[other] && hands[other].joints;
      if (!joints) { refuse('cornerRefused', { hand: e.hand, reason: 'the other hand is not tracked' }); return; }
      const tip = [joints[INDEX_TIP][0], joints[INDEX_TIP][1], joints[INDEX_TIP][2]];
      if (step === 1) {                           // the right corner must be about the wall's length from the left one (on the floor plan)
         const dist = Math.hypot(tip[0] - corners[0][0], tip[2] - corners[0][2]), expected = walls[0].w;
         if (dist < cfg.CORNER_MIN_MOVE) {         // the corner hand has not left the first corner: the author is finishing, not taking a corner
            walkAt = t;
            action('cornerTooNear', { hand: other, dist, min: cfg.CORNER_MIN_MOVE, at: tip });
            return;
         }
         if (Math.abs(dist - expected) > cfg.ALIGN_TOL) {
            walkAt = -Infinity;
            refusal = { dist, expected };
            refuse('cornerRefused', { hand: other, reason: 'distance', dist, expected, tol: cfg.ALIGN_TOL, at: tip });
            return;
         }
      }
      cornerAt = t; refusal = null; walkAt = -Infinity;
      if (step === 0) {
         corners = [tip, null]; step = 1;
         action('cornerTaken', { which: 0, hand: other, at: tip });
      } else {
         corners[1] = tip;
         const r = alignFromCorners(corners[0], tip, walls[0].w);
         pose = r.pose; cornerError = r.error; step = 2;
         action('cornerTaken', { which: 1, hand: other, at: tip });
         action('aligned', { pose: { ...pose }, error: cornerError });
      }
   };

   const enterUse = () => {
      mode = 'use';
      engine = createGestures(cfg);
      drag = null; resize = null; ink = null; tap = null; lastTap = null; bothFistSince = null; hold = null; down = null; useRefusal = null;
      action('useMode', { pose: { ...pose }, error: cornerError });
      maybeLoad();
   };

   const enterAlign = reason => {
      endDrag(); endResize();
      for (const h of HANDS) {                    // a ball in a fist goes home
         const win = byId(held[h]);
         if (win) tosser.release(win, null, t);
         held[h] = null;
      }
      mode = 'align'; step = 0; corners = [null, null]; cornerError = null; refusal = null; walkAt = -Infinity; useRefusal = null;
      engine = createGestures(cfg);
      bothFistSince = null; hold = null; down = null; ink = null; tap = null; lastTap = null;
      action('alignMode', { reason });
   };

   // The sign to start over is deliberate: both hands in a STRICT fist (reach under FIST_STRICT_R, tighter than the fist that folds a window,
   // which a relaxed hand can nearly make), each raised in front of the face (its palm centre within REALIGN_FACE_R of the head and not more
   // than REALIGN_BELOW_HEAD below it). Read from the joints of the frame, not from the fist events; `head` is in the frame of the hands.
   const strictFistRaised = (h, head) => {
      const J = h && h.joints;
      if (!J || !head || !(fistReach(J) < cfg.FIST_STRICT_R)) return false;
      const p = palmOf(J), o = head.o;
      return Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) <= cfg.REALIGN_FACE_R && p[1] > o[1] - cfg.REALIGN_BELOW_HEAD;
   };
   // That sign held for REALIGN_S (the time starts over whenever it is broken). True once the time is up.
   const bothFistsHeld = (hands, head) => {
      if (!(strictFistRaised(hands.left, head) && strictFistRaised(hands.right, head))) { bothFistSince = null; return false; }
      if (bothFistSince === null) bothFistSince = t;
      return t - bothFistSince >= cfg.REALIGN_S - 1e-9;
   };

   // In align mode the same fists start the corners over (the room stays where it is until new corners are taken). At step 0 there is
   // nothing to start over, and fists that go on being held after the restart do nothing more.
   const restartAlign = () => {
      step = 0; corners = [null, null]; cornerError = null; refusal = null; walkAt = -Infinity; bothFistSince = null;
      action('alignRestart', { reason: 'both fists' });
   };

   const stepAlign = frame => {
      headModel = readHead(frame.head, null);
      const hands = readHands(frame.hands, null);
      for (const e of engine.step({ t, head: null, hands }, [])) {
         logGesture(e);
         if (mode !== 'align') break;                  // (a double pinch ended it: the rest of the frame's events are the old engine's)
         if (blocked(e, true)) continue;
         if (e.type === 'pinchDown' && step < 2) takeCorner(e, hands);
         else if (e.type === 'bothPinchMove' && step === 2)
            pose = nudge(pose, [e.dMean[0], e.dMean[2]], e.dAngle, [e.mean[0] - e.dMean[0], e.mean[2] - e.dMean[2]]);
         // (a double pinch is sent when its second pinch begins: it pairs with the corner pinch itself if that began less than DOUBLE_S ago)
         else if (e.type === 'doublePinch' && step === 2 && t - cornerAt >= cfg.DOUBLE_S) enterUse();
      }
      if (mode === 'align' && bothFistsHeld(hands, headModel) && step > 0) restartAlign();
   };

   // ---- use mode -------------------------------------------------------------------------------------------------------------
   const standard = hit => (headRoom ? standardRect(headRoom.o, hit, walls, cfg) : null);

   // Undo: the window in the bin comes out of it as a ball and flies to its old place. The bin is emptied. An empty bin, or a room that holds
   // MAX_WINDOWS already, refuses (the flash, and the panel of an empty room says why).
   const undo = where => {
      const refuseRestore = reason => { useRefusal = { reason, at: t }; refuse('restoreRefused', { reason, ...where }); };
      const trash = windows.trash();
      if (!trash) { refuseRestore('bin empty'); return; }
      if (windows.list().length >= cfg.MAX_WINDOWS) { refuseRestore('four windows at most'); return; }
      const win = windows.create({ wall: trash.wall, cu: trash.cu, cv: trash.cv, w: trash.w, h: trash.h }, trash.text, trash.id, trash.kind, trash.strokes);
      if (!win) { refuseRestore('bad'); return; }
      windows.setTrash(null);
      tosser.send(win, mouth, t);
      selected = win.id; useRefusal = null;
      changed();
      action('restored', { id: win.id, wall: win.wall, cu: win.cu, cv: win.cv, w: win.w, h: win.h, ...where });
   };

   // A window the bin has swallowed: it leaves the room and is kept as the bin's trash (the whole window, as it was; the one that was there is replaced).
   const binned = win => {
      const old = windows.trash();
      const item = { id: win.id, wall: win.wall, cu: win.cu, cv: win.cv, w: win.w, h: win.h, text: win.text, ...extraOf(win) };
      if (!windows.setTrash(item)) { action('binRefused', { id: win.id }); return; }      // the bin cannot keep it: it stays in the room, open at its old place (never in neither)
      release(win.id);
      windows.remove(win.id);
      changed();
      action('binned', { id: item.id, replaced: old ? old.id : null });
   };

   const doublePinch = () => {
      const where = aim();                             // (every outcome says where the head was: the log of a session is read from it)
      if (onBin) { undo(where); return; }
      const refuseCreate = reason => { useRefusal = { reason, at: t }; refuse('createRefused', { reason, ...where }); };
      if (!cursor) { refuseCreate('no wall'); return; }
      const over = windowAt(cursor, () => true);       // a window that is a ball still holds its place (its ball may come home to it)
      const rect = standard(cursor);
      if (!rect) { refuseCreate('no size'); return; }
      if (over) {
         if (over.state !== 'open') { action('ignored', { id: over.id, state: over.state, ...where }); return; }     // the tosser's, not ours
         windows.restore(over.id, rect);
         selected = over.id;
         useRefusal = null;
         changed();
         action('restore', { id: over.id, wall: over.wall, cu: over.cu, cv: over.cv, w: over.w, h: over.h, ...where });
         return;
      }
      const win = windows.create(rect);
      if (!win) { refuseCreate(windows.list().length >= cfg.MAX_WINDOWS ? 'max' : 'bad'); return; }
      selected = win.id;
      useRefusal = null;
      changed();
      action('create', { id: win.id, wall: win.wall, cu: win.cu, cv: win.cv, w: win.w, h: win.h, ...where });
   };

   // A fist: first the ball that this hand lost (a re-grab), then a thrown ball in the air or at rest within GRAB_R of the fist (a catch: the nearest),
   // then the window under the head ray (a fold).
   // A fist at a ball of the shelf (within GRAB_R, the nearest) takes a new window of its kind out of it: it folds into that fist at once, the ball
   // comes out of the shelf ball (which stays), and it is thrown like any other. At MAX_WINDOWS it is refused.
   const shelfNear = at => {
      let best = cfg.GRAB_R + 1e-9, pick = null;
      for (const b of shelfBalls) {
         const d = Math.hypot(b.pos[0] - at[0], b.pos[1] - at[1], b.pos[2] - at[2]);
         if (d < best) { best = d; pick = b; }
      }
      return pick;
   };
   const fromShelf = (b, hand, hands) => {
      if (windows.list().length >= cfg.MAX_WINDOWS) { refuse('createRefused', { reason: 'four windows at most', kind: b.kind, shelf: true, ...aim() }); return; }
      const w = cfg.SHELF_NEW_W;
      const win = windows.create({ wall: cfg.SHELF_AT.wall, cu: cfg.SHELF_AT.cu, cv: cfg.SHELF_AT.cv, w, h: w / cfg.ASPECT }, '', null, b.kind);
      if (!win) { refuse('createRefused', { reason: 'bad', kind: b.kind, shelf: true, ...aim() }); return; }
      if (!tosser.fold(win, t)) { windows.remove(win.id); return; }
      win.anim.from = [b.pos[0], b.pos[1], b.pos[2]]; win.anim.pos = [b.pos[0], b.pos[1], b.pos[2]];
      held[hand] = win.id; selected = win.id;
      if (hands[hand]) tosser.hold(win, palmOf(hands[hand].joints));
      changed();
      action('create', { id: win.id, wall: win.wall, cu: win.cu, cv: win.cv, w: win.w, h: win.h, kind: win.kind, shelf: true, hand });
      action('fold', { id: win.id, hand, regrab: false });
   };

   const fold = (hand, hands, at) => {
      if (held[hand] !== null) return;
      let win = null, regrab = false, caught = false;
      for (const [id, by] of lostBy) {            // first the ball that this hand lost
         const w = byId(id);
         if (by === hand && w && w.anim && w.anim.lost && tosser.fold(w, t)) { win = w; regrab = true; break; }
      }
      if (!win && isVec(at)) {
         let best = cfg.GRAB_R + 1e-9;
         for (const w of windows.list()) {
            if (!tosser.catchable(w)) continue;
            const d = Math.hypot(w.anim.pos[0] - at[0], w.anim.pos[1] - at[1], w.anim.pos[2] - at[2]);
            if (d < best) { best = d; win = w; }
         }
         if (win && !tosser.fold(win, t)) win = null;
         caught = !!win;
      }
      if (!win && isVec(at)) {
         const b = shelfNear(at);
         if (b) { fromShelf(b, hand, hands); return; }
      }
      if (!win && hover && hover.state === 'open' && tosser.fold(hover, t)) win = hover;
      if (!win) return;
      endDragOf(win.id); endResizeOf(win.id);
      if (ink && ink.id === win.id) ink = null;
      if (tap && tap.id === win.id) tap = null;
      held[hand] = win.id; lostBy.delete(win.id); selected = win.id;
      if (hands[hand]) tosser.hold(win, palmOf(hands[hand].joints));
      if (caught) action('caught', { id: win.id, hand });
      else action('fold', { id: win.id, hand, regrab });
   };
   const endDragOf = id => { if (drag && drag.id === id) endDrag(); };
   const endResizeOf = id => { if (resize && resize.id === id) endResize(); };

   // The hand that held the ball is open (a throw) or lost. The ball leaves with the hand's velocity (launchVelocity: THROW_GAIN times, capped, turned
   // THROW_AIM towards the head ray; a hand slower than THROW_MIN_SPEED just lets it drop with its own velocity) and flies under the physics. Hand tracking
   // often drops a hand in the middle of a fast flick, so a lost hand whose last frames (gestures.js velocity: the wrist over the last VEL_WINDOW_S before
   // the loss) were as fast as a throw needs (THROW_MIN_SPEED) throws at once, with that velocity, exactly as a release does (the log says `lost: true`).
   // A slow or a still hand that is lost leaves the ball hanging (the same hand's fist takes it back; LOST_RETURN_S later it flies home).
   const throwBall = e => {
      const id = held[e.hand], win = byId(id);
      held[e.hand] = null;
      if (!win) return;
      const v = engine.velocity(e.hand), speed = len(v);
      if (e.lost && !(speed >= cfg.THROW_MIN_SPEED)) {
         tosser.lost(win, t);
         lostBy.set(id, e.hand);
         action('lost', { id, hand: e.hand });
         return;
      }
      // While the typing guard lasts the ball is let go all the same (never stuck in a hand), but it is not thrown: it flies home.
      if (guarded()) {
         tosser.release(win, null, t);
         action('throw', { id, hand: e.hand, speed, ...(e.lost ? { lost: true } : {}), home: true });
         return;
      }
      const lv = launchVelocity(v, headRoom ? headRoom.d : null, cfg);
      tosser.fling(win, lv, t);
      action('throw', { id, hand: e.hand, speed, v: lv.map(x => Math.round(x * 100) / 100), aim: headRoom && speed >= cfg.THROW_MIN_SPEED ? cfg.THROW_AIM : 0, ...(e.lost ? { lost: true } : {}) });
   };

   // A short pinch on a clock starts its focus timer (a running one, or one that says "Done", is stopped); on a photo it shows the next picture.
   const tapWindow = (id, hand) => {
      const win = byId(id);
      if (!win || win.state !== 'open') return;
      if (win.kind === 'clock') {
         const before = win.timer, on = !(before && t - before.t0 < cfg.TIMER_S + cfg.DONE_S);
         win.timer = on ? { t0: t } : null;
         lastTap = { hand, t, undo: () => { win.timer = before; } };
         action('timer', { id, on });
      } else if (win.kind === 'photo') {
         const before = win.photo;
         win.photo = (before + 1) % Math.max(1, cfg.PHOTOS.length);
         lastTap = { hand, t, undo: () => { win.photo = before; } };
         action('photo', { id, index: win.photo });
      }
   };

   const onUseEvent = (e, hands) => {
      switch (e.type) {
         case 'pinchDown':
            if (drag || resize || !hover || hover.state !== 'open') break;
            drag = { hand: e.hand, id: hover.id, anchor: e.at, last: e.at, started: false, cu0: hover.cu, cv0: hover.cv };
            selected = hover.id;
            tap = (hover.kind === 'clock' || hover.kind === 'photo') && hands[e.hand] ? { hand: e.hand, id: hover.id, t0: t, wrist: hands[e.hand].joints[WRIST].slice() } : null;
            break;
         case 'pinchUp': {
            const wasDrag = !!drag && drag.hand === e.hand && drag.started;
            if (drag && drag.hand === e.hand) endDrag();
            if (tap && tap.hand === e.hand) {
               const k = tap;
               tap = null;
               const J = hands[e.hand] && hands[e.hand].joints;          // (the hand's own motion is the wrist's: the pinch point moves when the fingers open)
               if (!e.lost && !wasDrag && J && t - k.t0 <= cfg.PINCH_TAP_S + 1e-9 && Math.hypot(J[WRIST][0] - k.wrist[0], J[WRIST][1] - k.wrist[1], J[WRIST][2] - k.wrist[2]) < cfg.PINCH_TAP_MOVE) tapWindow(k.id, e.hand);
            }
            break;
         }
         case 'bothPinchDown': {
            const win = drag ? byId(drag.id) : hover;
            tap = null;
            endDrag();
            if (win && win.state === 'open' && e.span > 0.02) {
               resize = { id: win.id, span0: e.span, w0: win.w };
               selected = win.id;
               action('resizeStart', { id: win.id, span: e.span });
            }
            break;
         }
         case 'bothPinchMove':
            if (resize) {
               const win = byId(resize.id);
               if (!win || win.state !== 'open') { resize = null; break; }
               const before = win.w;
               windows.resize(win.id, resize.w0 * e.span / resize.span0 / win.w);
               if (Math.abs(win.w - before) > 1e-9) changed();
            }
            break;
         case 'bothPinchUp':
            endResize();
            break;
         case 'doublePinch':
            if (drag && drag.hand === e.hand) endDrag();         // (the second pinch began a drag in this frame: it is the double pinch's, not a drag)
            tap = null;
            if (lastTap && lastTap.hand === e.hand && t - lastTap.t <= cfg.DOUBLE_S) lastTap.undo();     // (its first pinch was a short one: it did what a short pinch does, and is taken back)
            lastTap = null;
            doublePinch();
            break;
         case 'fistDown':
            fold(e.hand, hands, e.at);
            break;
         case 'fistUp':
            if (held[e.hand] !== null) throwBall(e);
            break;
         case 'touchHover':
            touchHover(e);
            break;
         case 'touchPress':
            touchPress(e);
            break;
         case 'touchUp':
            if (ink && ink.hand === e.hand) {
               const n = byId(ink.id), s = n && n.strokes[n.strokes.length - 1];
               action('stroke', { id: ink.id, points: s ? s.length : 0 });
               inkEnd = { id: ink.id, t };
               ink = null;
            }
            if (hold && hold.hand === e.hand) hold = null;
            if (down && down.hand === e.hand) down = null;
            break;
         default:
      }
   };

   // What goes on every frame while a window is dragged or a ball is held.
   const continuous = hands => {
      if (drag) {
         const win = byId(drag.id), h = hands[drag.hand];
         if (!win || win.state !== 'open' || !h) endDrag();
         else {
            const p = pinchOf(h.joints), wall = walls[win.wall];
            if (!drag.started) {
               const a = [p[0] - drag.anchor[0], p[1] - drag.anchor[1], p[2] - drag.anchor[2]];
               if (Math.hypot(a[0] * wall.u[0] + a[2] * wall.u[2], a[1]) >= cfg.DRAG_START) {
                  drag.started = true; drag.last = drag.anchor;
                  action('dragStart', { id: drag.id, hand: drag.hand });
               }
            }
            if (drag.started) {
               const d = [p[0] - drag.last[0], p[1] - drag.last[1], p[2] - drag.last[2]];
               const cu = win.cu, cv = win.cv;
               windows.move(win.id, cfg.DRAG_GAIN * (d[0] * wall.u[0] + d[2] * wall.u[2]), cfg.DRAG_GAIN * d[1]);
               if (Math.abs(win.cu - cu) > 1e-9 || Math.abs(win.cv - cv) > 1e-9) changed();
               drag.last = p;
            }
         }
      }
      for (const hand of HANDS) {
         const win = byId(held[hand]);
         if (win && hands[hand]) tosser.hold(win, palmOf(hands[hand].joints));
      }
      if (bothFistsHeld(hands, headRoom)) enterAlign('both fists');
   };

   const stepUse = frame => {
      headModel = readHead(frame.head, null);
      headRoom = readHead(frame.head, pose);
      const hands = readHands(frame.hands, pose);
      cursor = headRoom ? cursorHit(headRoom, walls) : null;
      const bin = headRoom ? rayBinHit(headRoom, cfg, binRay) : null;
      onBin = !!bin && (!cursor || bin.dist < cursor.dist);       // the bin is on the head ray, in front of the wall behind it (the windows behind it are out of reach)
      if (onBin) { binView.dist = bin.dist; binView.point[0] = bin.point[0]; binView.point[1] = bin.point[1]; binView.point[2] = bin.point[2]; }
      hover = cursor && !onBin ? windowAt(cursor, w => w.state === 'open') : null;
      if (t - lookAt >= cfg.LOOK_LOG_S - 1e-9) { lookAt = t; note({ ev: 'action', t, act: 'look', ...aim() }); }
      if (hover) selected = hover.id;
      if (selected !== null && !windows.byId(selected)) selected = null;
      if (guarded()) { hold = null; down = null; ink = null; tap = null; endDrag(); endResize(); }          // a key ends what a hand was doing to a window, where it stands
      frameKey.name = null;
      for (const e of engine.step({ t, head: headRoom, hands }, walls)) {
         logGesture(e);
         if (mode !== 'use') break;
         if (blocked(e, false) || (e.type === 'touchHover' && guarded())) continue;          // (no key lights up that would not press)
         onUseEvent(e, hands);
      }
      if (mode === 'use') continuous(hands);
   };

   // ---- the frame --------------------------------------------------------------------------------------------------------------
   const stepFrame = frame => {
      out = [];
      if (!frame || typeof frame !== 'object' || !isNum(frame.t)) return out;
      t = frame.t;
      if (keyPending) { keyPending = false; guardUntil = t + cfg.TYPING_GUARD_S; }       // the guard counts on the frames' own clock
      if (mode === 'align') { cursor = null; hover = null; onBin = false; frameKey.name = null; stepAlign(frame); }
      else stepUse(frame);
      for (const u of tosser.step(t)) {
         if (u.kind === 'bounce') action('bounce', { id: u.id, surface: u.surface });
         else if (u.state === 'resting') action('rest', { id: u.id });
         else if (u.state === 'binned') binned(u.win);
         else if (u.state === 'unfolding') {
            if (u.moved) { changed(); action('landed', { id: u.id, wall: u.win.wall, cu: u.win.cu, cv: u.win.cv, w: u.win.w, h: u.win.h }); }
            else action('returned', { id: u.id, lost: u.lost });
         } else if (u.state === 'open') lostBy.delete(u.id);
      }
      return out;
   };

   // What the view reads (the same object every time, filled in; the windows are the live ones).
   // (bin: { on (the head ray is on the bin: the dot sits on it, its rim lights up), full (it holds a window), dist, point (where the ray meets it) };
   // useRefusal: the reason of a window refused less than USE_REFUSAL_S ago, in use mode; flash: a refusal is under way; saveBlocked: saving is blocked for the session; refusal: a refused second corner's { dist, expected } while
   // the right corner is still wanted; walkHint: a pinch too near the first corner came less than WALK_HINT_S ago; corners: the model-frame points taken; headModel: the head in the model frame, which align mode needs
   // for its head-locked panel.)
   const snap = { mode, step, pose, walls, windows: [], selected: null, hover: null, cursor: null, head: null, headModel: null, corners, refusal: null,
                  useRefusal: null, walkHint: false, flash: false, saveBlocked: false, held, revision, carets, keys: keysView, bin: binView, now: 0, shelf: { shown: false, balls: shelfBalls } };
   const walking = () => mode === 'align' && step === 1 && t - walkAt < cfg.WALK_HINT_S;
   const refusedWhy = () => (mode === 'use' && useRefusal && t - useRefusal.at < cfg.USE_REFUSAL_S ? useRefusal.reason : null);
   const view = () => {
      snap.mode = mode; snap.step = step; snap.pose = pose; snap.windows = windows.list();
      snap.selected = selected; snap.hover = hover ? hover.id : null; snap.cursor = mode === 'use' ? cursor : null;
      snap.head = headRoom; snap.headModel = headModel; snap.revision = revision; snap.now = t; snap.shelf.shown = mode === 'use';
      snap.corners = corners; snap.refusal = refusal;
      snap.flash = t - refusedAt < cfg.REFUSE_FLASH_S; snap.saveBlocked = store.state === 'blocked';
      snap.walkHint = walking(); snap.useRefusal = refusedWhy();
      binView.on = mode === 'use' && onBin; binView.full = windows.hasTrash();
      const p = strip.place();
      keysView.shown = mode === 'use'; keysView.wall = p.wall; keysView.cu = p.cu; keysView.cv = p.cv;
      keysView.hover = mode === 'use' ? frameKey.name : null; keysView.down = mode === 'use' && down ? down.name : null;
      return snap;
   };

   return {
      step: stepFrame,
      snapshot: view,

      // A plain, JSON-safe picture of the state, for tests and the debug hook.
      state: () => ({
         mode, step, pose: { ...pose }, error: cornerError,
         windows: windows.list().map(({ id, wall, cu, cv, w, h, text, state, kind, strokes, timer }) => ({ id, wall, cu, cv, w, h, text, state, kind, strokes: strokes.length, timer: !!timer })),
         shelf: shelfBalls.map(b => ({ kind: b.kind, pos: [...b.pos] })),
         selected, hover: hover ? hover.id : null,
         cursor: mode === 'use' && cursor ? { wall: cursor.wall.id, cu: cursor.cu, cv: cursor.cv, dist: cursor.dist, clamped: !!cursor.clamped } : null,
         bin: { on: mode === 'use' && onBin, full: !!windows.trash(), trash: windows.trash() },
         held: { ...held }, revision, canSave: store.canSave, loadState: store.state, saveBlocked: store.state === 'blocked',
         flash: t - refusedAt < cfg.REFUSE_FLASH_S, refusal: refusal && { ...refusal }, useRefusal: refusedWhy(), walkHint: walking(),
         corners: corners.map(c => (c ? [...c] : null)), head: headModel && { o: [...headModel.o], d: [...headModel.d] },
         guard: keyPending ? cfg.TYPING_GUARD_S : (guardUntil - t > 1e-9 ? guardUntil - t : 0),
         keys: (() => {
            const p = strip.place(), k = view().keys;
            return { shown: k.shown, place: p, keys: strip.layout(p.wall, p.cu, p.cv).map(({ name, cu, cv }) => ({ name, cu, cv })), hover: k.hover, down: k.down };
         })(),
      }),

      // The server's answer to the GET of the saved room: kind 'file' (data = the parsed file), 'missing' (no such file) or 'error' (data = what
      // came). Returns { retryAfterS } when the shell should ask again, else null. (See store.js: only 'missing' means there is no file.)
      answerLoad(kind, data) {
         const wasBlocked = store.state === 'blocked';
         const retry = store.answer(kind, data);
         if (!wasBlocked && store.state === 'blocked') action('saveBlocked', { reason: typeof data === 'string' ? data.slice(0, 80) : 'no answer' });
         else if (retry) action('loadRetry', { reason: typeof data === 'string' ? data.slice(0, 80) : 'no answer', in: retry.retryAfterS });
         maybeLoad();
         return retry;
      },
      // What to write to the server now, as [{ key, value }] (see store.js): once a second after the last change, when that is allowed.
      savePoll(nowMs) { store.changed(revision, nowMs); return store.poll(nowMs, () => windows.toJSON()); },
      // The same at once, for when the scene is left.
      flushWrites(nowMs) { store.changed(revision, nowMs); return store.flush(nowMs, () => windows.toJSON()); },
      load: loadNow,
      toJSON: () => windows.toJSON(),
      get revision() { return revision; },
      get canSave() { return store.canSave; },

      // For the debug hook and the keyboard: the text of a window, and taking one away.
      setText(id, text) {
         const win = windows.setText(id, text);
         if (win) { carets.delete(id); changed(); }
         return !!win;
      },
      remove: removeWindow,

      // A key from the laptop ('a', ' ', 'Enter', 'Backspace', 'ArrowLeft', 'ArrowRight'): it starts the typing guard (with the next frame),
      // and edits the selected window if that is open. True when it did something to it. Only the kind of key goes to the log, never the text.
      key(name) {
         if (typeof name !== 'string' || name === '') return false;
         keyPending = true;
         const id = selected, done = typeKey(name);
         note({ ev: 'action', t, act: 'key', source: 'laptop', kind: Array.from(name).length === 1 ? 'char' : name, id, done });
         return done;
      },
   };
};
