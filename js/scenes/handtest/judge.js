// The judge of the hand test (throwaway spike; spec: doc/final-hands-test.md). Pure: no Clay, no DOM, no clock, no random numbers.
//
// A hand is 25 joints [x, y, z], number = 5 * finger + joint (finger 0 the thumb ... 4 the little finger): 0 the wrist, the tips 4, 9, 14, 19, 24,
// the knuckles 6, 11, 16, 21 (the same numbering as js/scenes/walls/gestures.js). A frame is { left, right }, each a hand's 25 joints or null.
//
// The body frame is fixed at GO: the origin is the head, the axes follow the heading of the head (yaw only): x to the right, y up, z backwards
// (towards the head, so that the frame is right-handed like the head's own). Everything is stored and judged in it, in metres.
//
// Three measures per hand (a "measure" is the object measure() returns):
//    f  five numbers: the thumb (the distance from its tip to the little finger's knuckle over the palm width) and four finger bends 0..1
//       (the sum of the angles between successive bones, metacarpal to tip, over 240 degrees)
//    n, d  the palm normal (out of the palm, for either hand) and the direction from the wrist to the middle knuckle
//    w  the wrist
// Error of one hand = the largest of: each finger's difference over its tolerance, the larger palm angle over PALM_TOL_DEG, the wrist distance
// over PLACE_TOL. Error of a frame against a key pose = the largest over the needed hands (Infinity when one is missing). Everything below is
// in "tolerance units": a score of 1 means exactly at the tolerances, and the frozen scale of the session says how many units are allowed.

export const FINGER_TOL = 0.3;
export const THUMB_TOL = 0.4;
export const PALM_TOL_DEG = 35;
export const PLACE_TOL = 0.12;
export const TOL = Object.freeze({ finger: FINGER_TOL, thumb: THUMB_TOL, palmDeg: PALM_TOL_DEG, place: PLACE_TOL });

export const BEND_FULL_DEG = 240;      // a finger whose bone angles add up to this is fully bent (bend 1)
export const FPS = 30;                 // the frames of a take are stored (and judged) at this rate
export const SMOOTH_FRAMES = 5;        // the measures are smoothed over this many frames (0.15 s) before their speed is taken
export const MIN_GAP_FRAMES = 8;       // key poses are at least this many frames (0.27 s) apart
export const SPEED_RATIO = 0.5;        // a speed minimum is a key pose when it is below this fraction of the lower of the peaks on both sides ...
export const SPEED_FLOOR = 1;          // ... and that lower peak is at least this fast (tolerance units a second): hands that only tremble have none
export const MERGE_BELOW = 0.5;        // neighbouring key poses closer than this in error are one
export const MAX_KEYS = 8;
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 2;

// ---- small vector helpers ----------------------------------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
const dist = (a, b) => len(sub(a, b));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
// The angle between two vectors, degrees (0 when one has no length).
const angleDeg = (a, b) => {
   const la = len(a), lb = len(b);
   return la > 1e-12 && lb > 1e-12 ? Math.acos(clamp(dot(a, b) / (la * lb), -1, 1)) * 180 / Math.PI : 0;
};

export const HANDS = ['left', 'right'];
export const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'little'];

// A hand that can be judged: 25 joints, every coordinate a number.
export const okJoints = j => Array.isArray(j) && j.length >= 25 && j.slice(0, 25).every(p => Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(Number.isFinite));

// ---- the body frame ------------------------------------------------------------------------------------------------------------
// From a head { o, d } (position, forward direction) in the model frame: { o, f: [fx, fz] } with f the unit heading on the floor plan, or null
// when there is no head or it looks straight up or down (no heading then).
export const bodyOf = head => {
   if (!head || !Array.isArray(head.o) || !Array.isArray(head.d)) return null;
   const [x, y, z] = head.o, [dx, dy, dz] = head.d;
   if (![x, y, z, dx, dy, dz].every(Number.isFinite)) return null;
   const flat = Math.hypot(dx, dz);
   return flat < 0.05 ? null : { o: [x, y, z], f: [dx / flat, dz / flat] };
};
// right = (-fz, 0, fx), up = (0, 1, 0), back = (-fx, 0, -fz)
export const toBody = (body, p) => {
   const rx = p[0] - body.o[0], ry = p[1] - body.o[1], rz = p[2] - body.o[2], fx = body.f[0], fz = body.f[1];
   return [-fz * rx + fx * rz, ry, -fx * rx - fz * rz];
};
export const fromBody = (body, q) => {
   const fx = body.f[0], fz = body.f[1];
   return [body.o[0] - fz * q[0] - fx * q[2], body.o[1] + q[1], body.o[2] + fx * q[0] - fz * q[2]];
};

// Joints as whole millimetres, flat (75 numbers), and back. What is saved is what is judged, so a saved take gives the same score again.
export const packJoints = joints => {
   const a = new Array(75);
   for (let i = 0; i < 25; i++) for (let k = 0; k < 3; k++) a[3 * i + k] = Math.round(joints[i][k] * 1000) + 0;
   return a;
};
export const unpackJoints = flat => Array.from({ length: 25 }, (_, i) => [flat[3 * i] / 1000, flat[3 * i + 1] / 1000, flat[3 * i + 2] / 1000]);
// The frames of a saved take ([[left, right], ...], each a packed hand or null) as { left, right } frames of joints.
export const unpackFrames = frames => frames.map(([l, r]) => ({ left: l ? unpackJoints(l) : null, right: r ? unpackJoints(r) : null }));

// ---- the measures --------------------------------------------------------------------------------------------------------------
// The palm normal points out of the palm. With u = little knuckle - index knuckle and v = middle knuckle - wrist, the right hand's palm side is
// v x u and the left hand's (its mirror image) is u x v. (Checked in the tests against the way the fingers curl, which is towards the palm.)
export const measure = (J, hand) => {
   if (!okJoints(J)) return null;
   const f = [];
   const palmWidth = dist(J[6], J[21]);
   f.push(palmWidth > 1e-9 ? dist(J[4], J[21]) / palmWidth : 0);
   for (let finger = 1; finger <= 4; finger++) {
      const b = 5 * finger, bones = [sub(J[b + 1], J[b]), sub(J[b + 2], J[b + 1]), sub(J[b + 3], J[b + 2]), sub(J[b + 4], J[b + 3])];
      const sum = angleDeg(bones[0], bones[1]) + angleDeg(bones[1], bones[2]) + angleDeg(bones[2], bones[3]);
      f.push(clamp(sum / BEND_FULL_DEG, 0, 1));
   }
   const u = sub(J[21], J[6]), v = sub(J[11], J[0]);
   return { f, n: unit(hand === 'right' ? cross(v, u) : cross(u, v)), d: unit(v), w: [J[0][0], J[0][1], J[0][2]] };
};
// The measures of the needed hands of a frame: { left, right } (null for a hand that is not needed, missing or not usable).
export const measureFrame = (frame, hands) => {
   const m = { left: null, right: null };
   for (const h of hands) m[h] = frame ? measure(frame[h], h) : null;
   return m;
};

// ---- the error ---------------------------------------------------------------------------------------------------------------
// Error of the measures of one hand, ref against cur: { e, measure: 'finger' | 'palm' | 'place', finger (0 thumb .. 4 little, or null), part
// ('facing' for the normal, 'pointing' for the direction, or null) }. On a tie the first of finger, palm, place wins.
export const handError = (ref, cur, tol = TOL) => {
   let best = { e: -1, measure: 'finger', finger: 0, part: null };
   for (let k = 0; k < 5; k++) {
      const e = Math.abs(ref.f[k] - cur.f[k]) / (k === 0 ? tol.thumb : tol.finger);
      if (e > best.e) best = { e, measure: 'finger', finger: k, part: null };
   }
   const an = angleDeg(ref.n, cur.n), ad = angleDeg(ref.d, cur.d), ep = Math.max(an, ad) / tol.palmDeg;
   if (ep > best.e) best = { e: ep, measure: 'palm', finger: null, part: an >= ad ? 'facing' : 'pointing' };
   const el = dist(ref.w, cur.w) / tol.place;
   if (el > best.e) best = { e: el, measure: 'place', finger: null, part: null };
   return best;
};
// Error of a frame's measures against a key pose's: the largest over the needed hands, with where it came from ({ e, hand, measure, finger, part }).
// Infinity (measure 'missing') when a needed hand is not there in either.
export const poseError = (ref, cur, hands, tol = TOL) => {
   let worst = null;
   for (const hand of hands) {
      if (!ref[hand] || !cur[hand]) return { e: Infinity, hand, measure: 'missing', finger: null, part: null };
      const r = handError(ref[hand], cur[hand], tol);
      if (!worst || r.e > worst.e) worst = { ...r, hand };
   }
   return worst || { e: Infinity, hand: null, measure: 'missing', finger: null, part: null };
};

// ---- key poses of a reference ----------------------------------------------------------------------------------------------------
// A hand that is missing in some frames of the reference (a reference has at least 70% of them) is carried over the gap in a straight line between its
// last and its next known measures (before the first and after the last known one it stays as it was), so that a gap is not taken for a stop.
const fillGaps = (ms, hands) => {
   for (const h of hands) {
      let last = -1;
      for (let k = 0; k <= ms.length; k++) {
         if (k < ms.length && !ms[k][h]) continue;
         if (k < ms.length && last >= 0 && k - last > 1) {
            const a = ms[last][h], b = ms[k][h];
            for (let j = last + 1; j < k; j++) {
               const s = (j - last) / (k - last), mix = (p, q) => p.map((x, i) => x + (q[i] - x) * s);
               ms[j][h] = { f: mix(a.f, b.f), n: unit(mix(a.n, b.n)), d: unit(mix(a.d, b.d)), w: mix(a.w, b.w) };
            }
         } else if (k < ms.length && last < 0) for (let j = 0; j < k; j++) ms[j][h] = ms[k][h];
         else if (k === ms.length && last >= 0) for (let j = last + 1; j < ms.length; j++) ms[j][h] = ms[last][h];
         last = k;
      }
   }
};
// The measures averaged over `window` frames about each frame (the ends use what there is).
const smoothMeasures = (ms, hands, window) => {
   const half = Math.floor(window / 2);
   return ms.map((_, k) => {
      const lo = Math.max(0, k - half), hi = Math.min(ms.length - 1, k + half), out = { left: null, right: null };
      for (const h of hands) {
         const f = [0, 0, 0, 0, 0], n = [0, 0, 0], d = [0, 0, 0], w = [0, 0, 0];
         for (let j = lo; j <= hi; j++) {
            const m = ms[j][h];
            for (let i = 0; i < 5; i++) f[i] += m.f[i];
            for (let i = 0; i < 3; i++) { n[i] += m.n[i]; d[i] += m.d[i]; w[i] += m.w[i]; }
         }
         const c = hi - lo + 1;
         out[h] = { f: f.map(x => x / c), n: unit(n), d: unit(d), w: w.map(x => x / c) };
      }
      return out;
   });
};

// The key poses of a reference: [{ at (frame), m (measures, smoothed), speed }], first and last frames and in between the moments where the hands
// almost stop or turn back. `frames` are { left, right } joints in the body frame at FPS; `hands` the needed ones.
export const keyPoses = (frames, hands, tol = TOL) => {
   const ms = frames.map(f => measureFrame(f, hands));
   fillGaps(ms, hands);
   if (!ms.length || hands.some(h => !ms[0][h])) return [];
   const T = ms.length, sm = smoothMeasures(ms, hands, SMOOTH_FRAMES);
   if (T < 2) return [{ at: 0, m: sm[0], speed: 0 }];
   // The speed of the measures, in tolerance units a second, over the same window as the smoothing.
   const half = Math.floor(SMOOTH_FRAMES / 2), speed = sm.map((_, k) => {
      const lo = Math.max(0, k - half), hi = Math.min(T - 1, k + half);
      return hi > lo ? poseError(sm[lo], sm[hi], hands, tol).e * FPS / (hi - lo) : 0;
   });
   // Local minima (the last point of a flat stretch). The peak on each side of a minimum is the highest speed before the speed gets lower than the
   // minimum itself (or the take ends): small dips in between do not cut a peak short.
   const chosen = [];
   for (let k = 1; k < T - 1; k++) {
      if (!(speed[k] <= speed[k - 1] && speed[k] < speed[k + 1])) continue;
      let left = 0, right = 0;
      for (let i = k - 1; i >= 0 && speed[i] >= speed[k]; i--) left = Math.max(left, speed[i]);
      for (let i = k + 1; i < T && speed[i] >= speed[k]; i++) right = Math.max(right, speed[i]);
      const low = Math.min(left, right);
      if (low >= SPEED_FLOOR && speed[k] <= SPEED_RATIO * low) chosen.push(k);
   }
   // At least MIN_GAP_FRAMES from each other and from the first and last frame: the slowest moment first.
   const kept = [0, T - 1];
   for (const k of chosen.sort((a, b) => speed[a] - speed[b] || a - b))
      if (kept.every(o => Math.abs(o - k) >= MIN_GAP_FRAMES)) kept.push(k);
   const poses = kept.sort((a, b) => a - b).map(k => ({ at: k, m: sm[k], speed: speed[k] }));
   // Neighbours closer than MERGE_BELOW are one (the first and the last frame stay), and at most MAX_KEYS: the closest neighbours are merged first.
   const close = (a, b) => poseError(a.m, b.m, hands, tol).e;
   const drop = i => poses.splice(i + 1 === poses.length - 1 && i !== 0 ? i : i + 1, 1);
   for (;;) {
      let i = -1, e = Infinity;
      for (let k = 0; k + 1 < poses.length; k++) { const c = close(poses[k], poses[k + 1]); if (c < e) { e = c; i = k; } }
      if (i < 0 || !(e < MERGE_BELOW || poses.length > MAX_KEYS)) break;
      drop(i);
   }
   return poses;
};

// ---- the score of an attempt -------------------------------------------------------------------------------------------------------
// The smallest scale at which the key poses are all met, in order, at increasing times. With e(i, t) the error of frame t against key pose i,
//   best(i, t) = max(e(i, t), min over t' < t of best(i - 1, t'))    and    score = the smallest best(last, t).
// Also the path (the frame of each key pose) and `named`: the key pose on that path with the largest error and what caused it
// ({ pose, at, e, hand, measure, finger, part }; measure 'missing' when a hand was not there, 'order' when there were too few frames).
export const scoreAttempt = (poses, frames, hands, tol = TOL) => {
   const K = poses.length, T = frames.length;
   if (!K || !T) return { score: Infinity, path: [], named: { pose: 0, at: 0, e: Infinity, hand: hands[0] || null, measure: 'missing', finger: null, part: null } };
   const cur = frames.map(f => measureFrame(f, hands));
   const E = poses.map(p => cur.map(c => poseError(p.m, c, hands, tol)));
   let best = E[0].map(x => x.e);
   const back = [null];
   for (let i = 1; i < K; i++) {
      const next = new Array(T), from = new Array(T);
      let low = Infinity, arg = -1;
      for (let t = 0; t < T; t++) {
         next[t] = Math.max(E[i][t].e, low);
         from[t] = arg;
         if (arg < 0 || best[t] < low) { low = best[t]; arg = t; }
      }
      back.push(from);
      best = next;
   }
   let end = 0;
   for (let t = 1; t < T; t++) if (best[t] < best[end]) end = t;
   const path = new Array(K);
   path[K - 1] = end;
   for (let i = K - 1; i > 0; i--) path[i - 1] = Math.max(0, back[i][path[i]]);
   let w = 0;
   for (let i = 1; i < K; i++) if (E[i][path[i]].e > E[w][path[w]].e) w = i;
   const worst = E[w][path[w]];
   const score = best[end];
   const named = { pose: w, at: path[w], ...worst };
   if (score === Infinity && worst.e !== Infinity) { named.measure = 'order'; named.hand = null; named.e = Infinity; }
   return { score, path, named };
};

// ---- the scale ---------------------------------------------------------------------------------------------------------------------
// One number for the whole session, from the scores of the tuning takes (right ones and wrong ones): the middle between the highest right score and
// the lowest wrong one when they are apart, otherwise the value with the fewest mistakes (a right one above it, a wrong one at or below it; the
// middle of the equally good ones); kept within SCALE_MIN to SCALE_MAX.
export const chooseScale = (right, wrong) => {
   if (!right.length || !wrong.length) return clamp(1, SCALE_MIN, SCALE_MAX);
   const hi = Math.max(...right), lo = Math.min(...wrong);
   if (hi < lo) return clamp((hi + lo) / 2, SCALE_MIN, SCALE_MAX);
   const all = [...right, ...wrong].filter(Number.isFinite).sort((a, b) => a - b);
   const candidates = [SCALE_MIN, SCALE_MAX];
   for (let i = 0; i + 1 < all.length; i++) candidates.push(clamp((all[i] + all[i + 1]) / 2, SCALE_MIN, SCALE_MAX));
   const mistakes = s => right.filter(x => x > s).length + wrong.filter(x => x <= s).length;
   const fewest = Math.min(...candidates.map(mistakes));
   const tied = [...new Set(candidates.filter(s => mistakes(s) === fewest))].sort((a, b) => a - b);
   return tied[Math.floor((tied.length - 1) / 2)];
};
