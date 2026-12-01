// Gestures from hand joints: pinch, double pinch, fist, pinching with both hands, and touching a wall with the index fingertip,
// plus the velocity of a hand. Pure functions on plain arrays: no Clay, no DOM, and no wall clock. Every timer runs on the `t`
// (seconds) of the frames fed to step(), so a recorded sequence of frames always gives the same events.
//
// One frame per call: { t, head, hands: { left, right } }, a hand being { joints: [25 x [x, y, z]] } or null when it is not
// tracked (a hand whose joints are all within HAND_MIN_SPREAD of its wrist, as the framework leaves one that is not tracked, is taken
// for null too: all at one point it would read as a fist with a pinch). Joint number = 5 * finger + joint (finger 0 the thumb, then index, middle, ring, pinky): 0 is the wrist, the tips are
// 4 (thumb), 9, 14, 19, 24, and 6, 11, 16, 21 are the knuckles at the base of the four fingers. Gestures are computed from these
// positions, never from the framework's own pinch / fist flags (they are one frame old, and a fist reads as a pinch).
//
// Positions and motions (at, mean, dMean, span, dAngle) come out in whatever frame the joints are given in. Only wall touch needs
// more: the walls passed to step() must be in that same frame (the room frame).
//
// Events (all plain objects, `hand` is 'left' or 'right'):
//   pinchDown / pinchUp         { hand, at, gap, reach } at = the point between thumb tip and index tip. pinchUp has lost: true
//                                                       when the hand stopped being tracked (the key is absent otherwise).
//   doublePinch                 { hand, at }            sent when the second quick pinch BEGINS (its pinchDown), so that the feedback is at once.
//   fistDown / fistUp           { hand, at, gap, reach } at = the palm centre. fistUp has lost: true when the hand was lost.
//        (gap = thumb tip to index tip, reach = the farthest fingertip from the palm centre, both as measured in the frame in which the
//        event fires: the numbers the thresholds are judged by, which the scene writes to the server log to tune them. A lost hand has none.)
//   bothPinchDown / Move / Up   { mean, span, dMean, dAngle } (Up: mean and span as last known, lost: true if a hand was lost)
//        mean = the point between the two pinch points, span = the distance between them, dMean = the change of mean since the
//        last event and dAngle = the change of the angle of the line from the left to the right pinch point about y since the
//        last event, in the sign of the room pose (yaw) so that a rigid turn of both hands by +theta reports dAngle = +theta.
//        Down has dMean = [0,0,0] and dAngle = 0. One Move comes per frame while both hands pinch. The pinchDown / pinchUp of
//        the single hands still come as before: a bothPinch event follows the pinch event of the same frame.
//   touchHover / touchPress / touchUp   { hand, wall, cu, cv, at, dist }
//        the index tip against a wall: wall = the wall's id, cu and cv = where the tip projects onto it, at = the tip, dist =
//        its signed distance in front of the wall plane (positive inside the room). touchHover comes every frame while the tip
//        is within TOUCH_HOVER of a wall (with pressed: true between a press and its up); touchPress once when it gets within
//        TOUCH_PRESS coming from further away; touchUp when a pressed tip goes past TOUCH_RELEASE (lost: true if the hand was lost).
//   touchUp also has min = the closest the tip came (signed distance) since the hover began, or since the last touchUp of that hover.
//   touchHoverEnd                { hand, wall, min }    a hover that ends with no press (the tip left TOUCH_HOVER, or the hand was lost:
//        lost: true): min = the closest the tip came, so that a press distance that is too short can be seen in the log. A hover that had
//        a press says its min in the touchUp instead.

import * as CONFIG from './config.js';
import { yawOf } from './room.js';

const HAND_NAMES = ['left', 'right'];
const WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 9;
const FINGER_TIPS = [9, 14, 19, 24];
const KNUCKLES = [6, 11, 16, 21];
const USED_JOINTS = [WRIST, THUMB_TIP, ...FINGER_TIPS, ...KNUCKLES];
const EPS = 1e-9;     // slack for comparing times that were added up from frame times

const copy = p => [p[0], p[1], p[2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// An angle difference brought into (-pi, pi].
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; };
// True when a condition that began at `since` has lasted `need` seconds by time t.
const lasted = (since, t, need) => t - since >= need - EPS;

// The joints of a hand that is tracked are spread over a hand's size: the farthest of the joints that the gestures read is at least a
// palm away from the wrist. A hand that is not tracked has all its joints at one default point (spread 0), and would read as a fist (every
// fingertip at the palm) with the thumb on the index (a pinch). `joints` must be usable (see below).
export const handSpread = joints => Math.max(...USED_JOINTS.map(i => dist(joints[i], joints[WRIST])));

// The reach of a hand: the fingertip that is furthest from the palm centre (the wrist and the four finger bases). A fist is a small reach.
export const fistReach = joints => {
   const palm = [0, 1, 2].map(k => (joints[WRIST][k] + KNUCKLES.reduce((sum, i) => sum + joints[i][k], 0)) / 5);
   return Math.max(...FINGER_TIPS.map(i => dist(joints[i], palm)));
};

// A hand is usable when the joints that the gestures read are all finite numbers.
const finite = hand => !!hand && Array.isArray(hand.joints) &&
   USED_JOINTS.every(i => Array.isArray(hand.joints[i]) && hand.joints[i].length >= 3 && hand.joints[i].slice(0, 3).every(Number.isFinite));

// Where the pinch, the fist, the double pinch and the touch of one hand stand. `history` (the wrist over the last stretch of
// time, for velocity) is kept when a hand is lost, so that the last known velocity can still be asked for.
const fresh = () => ({
   pinch: { since: null, active: false, armed: false, at: null },
   fist: { since: null, active: false, at: null },
   dbl: { stage: 'none' },     // 'none' | 'first' (first pinch held) | 'gap' (first released, waiting for the second)
   touch: { pressed: false, wall: -1, cu: 0, cv: 0, at: null, dist: 0 },
   hov: null,                  // the hover in hand: { wall, min (the closest the tip has come), pressed (a touchUp has said it) } or null
   prevDist: {},               // wall id -> the tip's signed distance to it in the frame before
});

export const createGestures = (cfg = CONFIG) => {
   // Usable: finite joints that are spread like a hand (HAND_MIN_SPREAD). One that is not is a lost hand.
   const usable = hand => finite(hand) && !(handSpread(hand.joints) < cfg.HAND_MIN_SPREAD);
   const state = { left: fresh(), right: fresh() };
   const history = { left: [], right: [] };
   const both = { on: false, mean: null, span: 0, angle: null };

   // The wrist over the last VEL_WINDOW_S seconds.
   const remember = (name, t, wrist) => {
      const h = history[name];
      if (h.length && t < h[h.length - 1].t) h.length = 0;                       // time went backwards: start again
      if (h.length && t === h[h.length - 1].t) h.pop();                          // the same frame again: replace it
      h.push({ t, p: copy(wrist) });
      while (h.length > 1 && t - h[0].t > cfg.VEL_WINDOW_S + EPS) h.shift();
   };

   const velocity = name => {
      const h = history[name];
      if (!h || h.length < 2) return [0, 0, 0];
      const first = h[0], last = h[h.length - 1];
      const dt = last.t - first.t;
      if (!(dt > 0)) return [0, 0, 0];
      return [(last.p[0] - first.p[0]) / dt, (last.p[1] - first.p[1]) / dt, (last.p[2] - first.p[2]) / dt];
   };

   // A hand that is no longer tracked ends whatever it was doing, marked lost. Returns true when it ended a pinch.
   const lose = (name, events) => {
      const s = state[name];
      let endedPinch = false;
      if (s.fist.active) events.push({ type: 'fistUp', hand: name, at: s.fist.at, lost: true });
      if (s.pinch.active) { events.push({ type: 'pinchUp', hand: name, at: s.pinch.at, lost: true }); endedPinch = true; }
      if (s.touch.pressed)
         events.push({ type: 'touchUp', hand: name, wall: s.touch.wall, cu: s.touch.cu, cv: s.touch.cv, at: s.touch.at, dist: s.touch.dist, min: s.hov ? s.hov.min : s.touch.dist, lost: true });
      else if (s.hov && !s.hov.pressed) events.push({ type: 'touchHoverEnd', hand: name, wall: s.hov.wall, min: s.hov.min, lost: true });
      state[name] = fresh();
      return endedPinch;
   };

   // The index tip against one wall: the signed distance along the inward normal, and where it projects onto the wall.
   const measure = (wall, tip) => {
      const rel = sub(tip, wall.o);
      const cu = rel[0] * wall.u[0] + rel[2] * wall.u[2], cv = rel[1];
      const d = rel[0] * wall.n[0] + rel[2] * wall.n[2];
      return { wall, d, cu, cv, inside: cu >= 0 && cu <= wall.w && cv >= 0 && cv <= wall.h };
   };
   // Near enough to a wall to count: in front of it within TOUCH_HOVER (or a little behind, for alignment error) and over the wall.
   const inZone = m => m.inside && m.d < cfg.TOUCH_HOVER && m.d > -cfg.TOUCH_BEHIND;

   // The double pinch is a small state machine on the pinchDown / pinchUp of one hand. The doublePinch is sent on the pinchDown of the
   // second pinch (so that the feedback is immediate), which is why that pinch's own hold limit is not checked: it is not known yet, and a
   // second pinch that is held long or dragged is the pinch's business (a drag, say) once the double pinch has been said.
   const doubleDown = (s, name, t, wrist, at, events) => {
      const d = s.dbl;
      if (d.stage === 'gap' && t - d.t0 < cfg.DOUBLE_S) {
         if (d.dev < cfg.DOUBLE_MOVE) events.push({ type: 'doublePinch', hand: name, at: copy(at) });
         s.dbl = { stage: 'none' };
      } else s.dbl = { stage: 'first', t0: t, anchor: copy(wrist), dev: 0 };
   };
   const doubleUp = (s, t) => {
      const d = s.dbl;
      if (d.stage === 'first') {
         if (t - d.t0 < cfg.DOUBLE_HOLD_S) d.stage = 'gap'; else s.dbl = { stage: 'none' };
      }
   };

   const step = (frame, wallList) => {
      const events = [];
      if (!frame || !Number.isFinite(frame.t)) return events;
      const walls = Array.isArray(wallList) ? wallList : [];
      const t = frame.t;
      const hands = frame.hands || {};
      let pinchLost = false;

      for (const name of HAND_NAMES) {
         if (!usable(hands[name])) { if (lose(name, events)) pinchLost = true; continue; }
         const J = hands[name].joints, s = state[name];
         remember(name, t, J[WRIST]);

         // What the hand looks like this frame.
         const palm = [0, 1, 2].map(k => (J[WRIST][k] + KNUCKLES.reduce((sum, i) => sum + J[i][k], 0)) / 5);   // wrist + 4 finger bases
         const reach = Math.max(...FINGER_TIPS.map(i => dist(J[i], palm)));      // the fingertip that is furthest from the palm
         const gap = dist(J[THUMB_TIP], J[INDEX_TIP]);
         const point = mid(J[THUMB_TIP], J[INDEX_TIP]);

         // Fist first: all four fingertips in at the palm. A fist ends only when a fingertip is out beyond FIST_OFF_R.
         const fistLike = reach < (s.fist.active ? cfg.FIST_OFF_R : cfg.FIST_R);
         if (s.fist.active) {
            s.fist.at = palm;
            if (!fistLike) { events.push({ type: 'fistUp', hand: name, at: palm, gap, reach }); s.fist.active = false; s.fist.since = null; }
         } else if (fistLike) {
            if (s.fist.since === null) s.fist.since = t;
            if (lasted(s.fist.since, t, cfg.FIST_MIN_S)) {
               s.fist.active = true;
               s.fist.at = palm;
               events.push({ type: 'fistDown', hand: name, at: palm, gap, reach });
            }
         } else s.fist.since = null;

         // Then the pinch, which a fist (or a hand that is closing into one) suppresses: the thumb of a fist rests on the index.
         // A pinch must also be armed: the thumb has to have been apart from the index (beyond PINCH_OFF) since the hand appeared
         // or since its last fist, so a hand that comes in or opens out of a fist with the thumb still on the index is no pinch.
         const p = s.pinch;
         if (fistLike) p.armed = false; else if (gap > cfg.PINCH_OFF) p.armed = true;
         if (s.dbl.stage !== 'none') {
            s.dbl.dev = Math.max(s.dbl.dev || 0, dist(J[WRIST], s.dbl.anchor || J[WRIST]));
            if (s.dbl.stage === 'gap' && t - s.dbl.t0 >= cfg.DOUBLE_S) s.dbl = { stage: 'none' };
         }
         if (p.active) {
            p.at = point;
            if (fistLike || gap > cfg.PINCH_OFF) {
               events.push({ type: 'pinchUp', hand: name, at: point, gap, reach });
               p.active = false; p.since = null;
               doubleUp(s, t);
            }
         } else if (p.armed && !fistLike && gap < cfg.PINCH_ON) {
            // The fingertips must stay together for PINCH_MIN_S (a dip of 50 ms while typing is no pinch).
            if (p.since === null) p.since = t;
            if (lasted(p.since, t, cfg.PINCH_MIN_S)) {
               p.active = true; p.at = point;
               events.push({ type: 'pinchDown', hand: name, at: point, gap, reach });
               doubleDown(s, name, t, J[WRIST], point, events);
            }
         } else p.since = null;

         // Wall touch with the index tip. A fist or a pinching hand is not a touching finger.
         const tip = J[INDEX_TIP];
         const free = !fistLike && !p.active && gap >= cfg.PINCH_ON;
         const ms = walls.map(w => measure(w, tip));
         const tc = s.touch;
         let m = null;
         if (tc.pressed) {                     // a pressed tip stays on its wall until it leaves
            m = ms.find(x => x.wall.id === tc.wall) || null;
            if (s.hov && m && m.d < s.hov.min) s.hov.min = m.d;
            if (!(free && m && m.d <= cfg.TOUCH_RELEASE && inZone(m))) {
               events.push({ type: 'touchUp', hand: name, wall: tc.wall, cu: m ? m.cu : tc.cu, cv: m ? m.cv : tc.cv, at: copy(tip), dist: m ? m.d : tc.dist, min: s.hov ? s.hov.min : (m ? m.d : tc.dist) });
               if (s.hov) { s.hov.pressed = true; s.hov.min = Infinity; }       // (the next touch of this hover starts its own minimum)
               tc.pressed = false;
               m = null;
            }
         }
         if (!tc.pressed && free) {            // otherwise the nearest wall plane that the tip is over and close to
            for (const x of ms) if (inZone(x) && (!m || Math.abs(x.d) < Math.abs(m.d))) m = x;
         }
         // The hover in hand: the closest the tip has come to its wall, and one line when it ends without a press.
         if (s.hov && (!m || s.hov.wall !== m.wall.id)) {
            if (!s.hov.pressed) events.push({ type: 'touchHoverEnd', hand: name, wall: s.hov.wall, min: s.hov.min });
            s.hov = null;
         }
         if (m) {
            if (!s.hov) s.hov = { wall: m.wall.id, min: m.d, pressed: false };
            else if (m.d < s.hov.min) s.hov.min = m.d;
         }
         if (m) {
            const touch = { hand: name, wall: m.wall.id, cu: m.cu, cv: m.cv, at: copy(tip), dist: m.d };
            events.push({ type: 'touchHover', ...touch, pressed: tc.pressed });
            // A press needs an approach: the tip was further than TOUCH_PRESS a frame ago and now is not.
            const before = s.prevDist[m.wall.id];
            if (!tc.pressed && m.d < cfg.TOUCH_PRESS && before !== undefined && before >= cfg.TOUCH_PRESS) {
               tc.pressed = true;
               tc.wall = m.wall.id; tc.cu = m.cu; tc.cv = m.cv; tc.at = copy(tip); tc.dist = m.d;
               events.push({ type: 'touchPress', ...touch });
            } else if (tc.pressed) { tc.cu = m.cu; tc.cv = m.cv; tc.at = copy(tip); tc.dist = m.d; }
         }
         s.prevDist = {};
         for (const x of ms) s.prevDist[x.wall.id] = x.d;
      }

      // Both hands pinching (each pinch already past its minimum hold).
      const left = state.left.pinch, right = state.right.pinch;
      if (left.active && right.active) {
         const mean = mid(left.at, right.at), span = dist(left.at, right.at);
         const dx = right.at[0] - left.at[0], dz = right.at[2] - left.at[2];
         // The direction of the line between the hands means something only when the hands are apart on the floor plan.
         const angle = Math.hypot(dx, dz) >= cfg.BOTH_MIN_XZ ? yawOf(dx, dz) : null;
         if (!both.on) {
            both.on = true;
            events.push({ type: 'bothPinchDown', mean, span, dMean: [0, 0, 0], dAngle: 0 });
         } else {
            const dAngle = angle !== null && both.angle !== null ? wrap(angle - both.angle) : 0;
            events.push({ type: 'bothPinchMove', mean, span, dMean: sub(mean, both.mean), dAngle });
         }
         if (angle !== null) both.angle = angle;
         both.mean = mean; both.span = span;
      } else if (both.on) {
         events.push({ type: 'bothPinchUp', mean: both.mean, span: both.span, ...(pinchLost ? { lost: true } : {}) });
         both.on = false; both.angle = null;
      }

      return events;
   };

   return { step, velocity };
};
