// The hand test (doc/final-hands-test.md) in Node: the judge (js/scenes/handtest/judge.js) and the session (session.js), checked with synthetic hands,
// without a browser or Clay. The synthetic hand is built from finger bends, the palm's direction and the wrist; it is the only "person" here.
// Run: source ~/.nvm/nvm.sh && nvm use 18 && node tests/handtest.test.cjs
// (tests/handtest-browser.test.cjs borrows the hand generator: this file only runs its checks when it is the main script.)
const assert = require('node:assert/strict');
const load = require('./esm.cjs');

// ================================================================================================================================
// A synthetic hand. Built in the hand's own frame for a RIGHT hand with the palm up and the fingers along -z (x towards the thumb,
// y out of the palm, z backwards), then turned into place; a left hand is the mirror image (x -> -x). Bone lengths and the knuckle row
// are those of an adult hand (wrist to middle knuckle 10 cm, index to little knuckle 6 cm). A finger with bend b has the angles
// 85 b, 100 b and 60 b degrees at its knuckle, middle joint and last joint (the three add up to more than the judge's 240 degrees,
// so a bend of 1 is a fist), and they curl towards the palm, which is +y here: that is what the judge's palm normal is checked against.
// ================================================================================================================================
const FINGERS = [   // index, middle, ring, little: knuckle (x, z) and the three bone lengths
   { x: 0.030, z: -0.095, len: [0.042, 0.025, 0.021] },
   { x: 0.010, z: -0.098, len: [0.046, 0.028, 0.022] },
   { x: -0.010, z: -0.094, len: [0.043, 0.026, 0.021] },
   { x: -0.030, z: -0.088, len: [0.034, 0.020, 0.018] },
];
const THUMB_OUT = [[0.025, -0.003, -0.025], [0.050, -0.004, -0.055], [0.068, -0.003, -0.083], [0.080, 0, -0.105]];
const THUMB_IN = [[0.020, 0, -0.025], [0.035, 0.020, -0.050], [0.020, 0.040, -0.065], [0, 0.045, -0.075]];
const FLEX = [85, 100, 60];
const RAD = Math.PI / 180;

const v3 = {
   add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
   sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
   mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
   dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
   cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
   len: a => Math.hypot(a[0], a[1], a[2]),
   unit: a => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; },
};
// v turned about the unit axis by angle (radians), right-handed.
const rotAbout = (axis, angle, v) => {
   const c = Math.cos(angle), s = Math.sin(angle), k = v3.cross(axis, v), d = v3.dot(axis, v);
   return [0, 1, 2].map(i => v[i] * c + k[i] * s + axis[i] * d * (1 - c));
};

const mulberry = seed => () => {
   seed = (seed + 0x6D2B79F5) | 0;
   let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
   t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
   return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// The 25 joints of a hand. side 'left' | 'right'; curl [index, middle, ring, little] bends 0..1; thumb 0 (tucked) .. 1 (out); N the palm normal and
// D the direction of the fingers, in the frame the joints are wanted in (D is made square to N); wrist its position; noise { rms (metres, per joint, in
// 3D), r (a random function) } adds an independent offset to every joint; pinch: the thumb tip is put at the index tip, 1 cm off.
const makeHand = ({ side = 'right', curl = [0, 0, 0, 0], thumb = 0.6, N = [0, 1, 0], D = [0, 0, -1], wrist = [0, 0, 0], noise = null, pinch = false }) => {
   const n = v3.unit(N), d0 = v3.sub(D, v3.mul(n, v3.dot(D, n))), d = v3.unit(d0);
   const X = v3.cross(d, n);                                     // the thumb side of a right hand
   const place = p => {                                          // local -> frame (a left hand is mirrored first)
      const q = side === 'left' ? [-p[0], p[1], p[2]] : p;
      return v3.add(wrist, [0, 1, 2].map(i => X[i] * q[0] + n[i] * q[1] - d[i] * q[2]));
   };
   const J = new Array(25);
   J[0] = [0, 0, 0];
   curl.forEach((b, f) => {
      const F = FINGERS[f], mcp = [F.x, 0, F.z], meta = [F.x * 0.22, 0, F.z * 0.22];
      const m = v3.unit(v3.sub(mcp, meta));
      J[5 * (f + 1)] = meta; J[5 * (f + 1) + 1] = mcp;
      let p = mcp, theta = 0;
      for (let k = 0; k < 3; k++) {
         theta += b * FLEX[k] * RAD;
         const dir = [m[0], m[1] * Math.cos(theta) - m[2] * Math.sin(theta), m[1] * Math.sin(theta) + m[2] * Math.cos(theta)];
         p = v3.add(p, v3.mul(dir, F.len[k]));
         J[5 * (f + 1) + 2 + k] = p;
      }
   });
   for (let k = 0; k < 4; k++) J[1 + k] = [0, 1, 2].map(i => THUMB_IN[k][i] + (THUMB_OUT[k][i] - THUMB_IN[k][i]) * thumb);
   if (pinch) {                                                  // the thumb tip on the index tip, the rest of the thumb on its way
      const tip = v3.add(J[9], [0.006, 0.006, 0]);
      for (let k = 0; k < 4; k++) J[1 + k] = v3.add(J[1 + k], v3.mul(v3.sub(tip, J[4]), (k + 1) / 4));
   }
   const out = J.map(place);
   if (noise) {
      const s = noise.rms / Math.sqrt(3);
      for (const p of out) { p[0] += gauss(noise.r) * s; p[1] += gauss(noise.r) * s; p[2] += gauss(noise.r) * s; }
   }
   return out;
};

// ---- the three words, as a person might do them (body frame: x right, y up, z backwards; forward is -z) ----------------------------
const FWD = [0, 0, -1], UP = [0, 1, 0], BACK = [0, 0, 1], DOWN = [0, -1, 0];
const smooth01 = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const cycles = (x, n) => x <= 0 || x >= 1 ? 0 : 0.5 * (1 - Math.cos(2 * Math.PI * n * x));    // 0 -> 1 -> 0, n times
// When the movement happens inside the 3 s of the take: [start, end] seconds.
const TIMING = { WANT: { normal: [0.4, 2.0], fast: [0.4, 1.0], slow: [0.2, 2.8] }, YES: { normal: [0.4, 2.4], fast: [0.4, 1.6], slow: [0.2, 2.9] }, PLAY: { normal: [0.4, 2.4], fast: [0.4, 1.6], slow: [0.2, 2.9] } };
const NOD_DEG = 40, TWIST_DEG = 60, CLAW = 0.65;

// What the hands do at second u of a take: { left, right } each { curl, thumb, N, D, wrist } or null. `ask` is 'right' (the word done right) or the
// kind of mistake: fingerA, fingerB, palm, placeA, placeB (the table of the spec). `opts.speed`: 'normal' | 'fast' | 'slow'. `opts.hand` for YES.
const pose = (word, ask = 'right', opts = {}) => {
   const [ts, te] = TIMING[word][opts.speed || 'normal'], hand = opts.hand || 'right';
   const shift = ask === 'placeA' ? [0.25, 0, 0] : ask === 'placeB' ? [0, word === 'YES' ? -0.25 : 0.25, 0] : [0, 0, 0];
   return u => {
      const x = (u - ts) / (te - ts);
      if (word === 'WANT') {
         const s = smooth01(x);
         const mk = side => {
            const sx = side === 'left' ? -1 : 1;
            let curl = [1, 1, 1, 1].map(() => CLAW * s);
            if (ask === 'fingerA' || (ask === 'fingerB' && side === 'right')) curl = [0, 0, 0, 0];
            return { curl, thumb: 0.6 - 0.2 * s, N: ask === 'palm' ? DOWN : UP, D: FWD, wrist: v3.add([sx * 0.18, -0.30, -0.50 + 0.22 * s], shift) };
         };
         return { left: mk('left'), right: mk('right') };
      }
      if (word === 'YES') {
         const a = -NOD_DEG * RAD * (opts.amp || 1) * cycles(x, opts.cycles || 2);
         let curl = [1, 1, 1, 1], N = FWD;
         if (ask === 'fingerA') curl = [1, 1, 1, 0];
         if (ask === 'fingerB') curl = [0, 0, 0, 0];
         if (ask === 'palm') N = BACK;
         const sx = hand === 'left' ? -1 : 1;
         const mk = () => ({ curl, thumb: ask === 'fingerB' ? 0.6 : 0, N: rotAbout([1, 0, 0], a, N), D: rotAbout([1, 0, 0], a, UP), wrist: v3.add([sx * 0.12, -0.25, -0.35], shift) });
         return { left: hand === 'left' ? mk() : null, right: hand === 'right' ? mk() : null };
      }
      const b = TWIST_DEG * RAD * (opts.amp || 1) * cycles(x, 2);
      const mk = side => {
         const sx = side === 'left' ? -1 : 1;
         let curl = [1, 1, 1, 0];
         if (ask === 'fingerA') curl = [1, 1, 1, 1];
         if (ask === 'fingerB') curl = [0, 1, 1, 0];
         const N = ask === 'palm' ? FWD : BACK;
         return { curl, thumb: 1, N: rotAbout(UP, sx * b, N), D: UP, wrist: v3.add([sx * 0.20, -0.20, -0.35], shift) };
      };
      return { left: mk('left'), right: mk('right') };
   };
};

// A person's repeat is never exact: constant offsets for a whole attempt (wrist, palm, bends, thumb), from a random function.
const wobble = (r, k = 1) => ({
   wrist: { left: [0, 1, 2].map(() => gauss(r) * 0.02 * k), right: [0, 1, 2].map(() => gauss(r) * 0.02 * k) },
   turn: { left: [0, 1, 2].map(() => gauss(r) * 5 * RAD * k), right: [0, 1, 2].map(() => gauss(r) * 5 * RAD * k) },
   bend: { left: [0, 1, 2, 3].map(() => gauss(r) * 0.05 * k), right: [0, 1, 2, 3].map(() => gauss(r) * 0.05 * k) },
   thumb: { left: gauss(r) * 0.1 * k, right: gauss(r) * 0.1 * k },
});
// v turned by the rotation vector rot (axis times angle).
const turnBy = (rot, v) => { const a = v3.len(rot); return a < 1e-12 ? v : rotAbout(v3.mul(rot, 1 / a), a, v); };

// The joints (body frame) at second u. opts: speed, hand, amp, wobble (from wobble()), noise { rms, r }, idle: what the hand that the word does not use does.
const handsAt = (scn, u, opts = {}) => {
   const spec = scn(u), out = { left: null, right: null };
   for (const side of ['left', 'right']) {
      const s = spec[side];
      if (!s) continue;
      let { curl, thumb, N, D, wrist } = s;
      const w = opts.wobble;
      if (w) {
         curl = curl.map((b, i) => Math.min(1, Math.max(0, b + w.bend[side][i])));
         thumb = Math.min(1, Math.max(0, thumb + w.thumb[side]));
         N = turnBy(w.turn[side], N); D = turnBy(w.turn[side], D);
         wrist = v3.add(wrist, w.wrist[side]);
      }
      out[side] = makeHand({ side, curl, thumb, N, D, wrist, noise: opts.noise });
   }
   return out;
};
// A resting hand at the side (used for the hand that the word does not use).
const RESTING = side => makeHand({ side, curl: [0.3, 0.3, 0.3, 0.3], thumb: 0.5, N: side === 'left' ? [1, 0, 0] : [-1, 0, 0], D: DOWN, wrist: [side === 'left' ? -0.25 : 0.25, -0.75, -0.05] });

// The 30-frames-a-second frames { left, right } of one take (joints in the body frame): the movement, 3 s.
const takeFrames = (word, ask = 'right', opts = {}) => {
   const scn = pose(word, ask, opts), out = [];
   for (let k = 0; k < 90; k++) out.push(handsAt(scn, k / 30, opts));
   return out;
};


// ================================================================================================================================
// A synthetic author: each frame it looks at what the session says (the phase, the slot) and does what the panel asks, on a head that stands
// somewhere in the room and looks somewhere. On a ready screen it reads (opts.read seconds, default 4) with its hands resting, then double-pinches to
// GO; in the countdown it gets into the first pose; at GO it does the movement (every attempt with its own small offsets) and holds the last pose until
// STOP; in a replay of a reference it looks (opts.look seconds, default 3) and double-pinches to keep it. `events` make it misbehave:
//   loseTake: n          the n-th take (counting every take that reaches GO): the hands are out of view from 0.4 s to 2.4 s (more than 30% of the frames)
//   leaveInCountdown: { slot, for }   at the first countdown of this slot of the plan the hands leave the view for `for` seconds
//   redoBefore: [slot, ...]    both strict fists in front of the face, 1.3 s into the first ready screen of these slots (1.4 s long): redo the last take
//   redoRef: [slot, ...]       the same fists, 1 s into the replay of these references
//   still: [slot, ...]         the first take of these slots (references) is done with still hands (the author "did nothing" after GO)
//   noGo: true           it never double-pinches on a ready screen (it reads for ever)
//   startAt: s           the double pinch that starts the session, this long after the first frame (it tries again every 3 s)
// ================================================================================================================================
const IDLE_OPEN = side => makeHand({ side, curl: [0.2, 0.2, 0.2, 0.2], thumb: 0.8, N: UP, D: FWD, wrist: [side === 'left' ? -0.2 : 0.2, -0.45, -0.3] });
const IDLE_PINCH = side => makeHand({ side, curl: [0.35, 0.1, 0.1, 0.1], thumb: 0.6, N: UP, D: FWD, wrist: [side === 'left' ? -0.2 : 0.2, -0.45, -0.3], pinch: true });
// A strict fist raised in front of the face (body frame: head at the origin), a relaxed fist (reach 0.065, not strict enough), and the same fists lower down.
const FIST_CURL = { strict: 1.2, relaxed: 0.9 };
const FISTS = (side, o = {}) => makeHand({ side, curl: Array(4).fill(FIST_CURL[o.kind || 'strict']), thumb: 0.1, N: side === 'left' ? [1, 0, 0] : [-1, 0, 0], D: FWD, wrist: [side === 'left' ? -0.12 : 0.12, o.y === undefined ? -0.12 : o.y, o.z === undefined ? -0.3 : o.z] });

const createAuthor = (J, opts = {}) => {
   const head = opts.head || { o: [1.2, 1.6, -0.8], d: v3.unit([0.5, -0.1, -0.866]) };
   const body = J.bodyOf(head), events = opts.events || {}, rnd = mulberry(opts.seed || 5);
   const A = { t0: opts.t0 || 100, t: opts.t0 || 100, dt: opts.dt || 1 / 60, head, body, takes: 0, hideUntil: -1, pinchAt: null, fistsAt: null, readUntil: null };
   let prev = null, takeT0 = null, attempt = null, nextStart = A.t0 + (events.startAt === undefined ? 1 : events.startAt), still = false;
   const done = new Set();
   const world = hands => ({ left: hands.left && { joints: hands.left.map(q => J.fromBody(body, q)) }, right: hands.right && { joints: hands.right.map(q => J.fromBody(body, q)) } });
   const newAttempt = () => ({ wobble: wobble(rnd, opts.wobbleK === undefined ? 1 : opts.wobbleK), speed: (opts.speeds || ['normal'])[A.takes % (opts.speeds || ['normal']).length], noise: opts.noise ? { rms: opts.noise, r: rnd } : null });
   const read = opts.read === undefined ? 4 : opts.read, look = opts.look === undefined ? 3 : opts.look;
   const resting = () => ({ left: IDLE_OPEN('left'), right: IDLE_OPEN('right') });
   // The hands (body frame) for what the session says now.
   A.hands = st => {
      const t = A.t, slot = st.slot, phase = st.phase;
      if (phase !== prev) {
         if (phase === 'ready') {
            attempt = newAttempt();
            A.readUntil = events.noGo ? Infinity : t + (typeof read === 'function' ? read(slot) : read);
            if (events.redoBefore && events.redoBefore.includes(slot.idx) && !done.has('r' + slot.idx)) { done.add('r' + slot.idx); A.fistsAt = t + 1.3; A.readUntil = Math.max(A.readUntil, t + 3.5); }
            still = !!(events.still && events.still.includes(slot.idx) && !done.has('s' + slot.idx) && done.add('s' + slot.idx));
         }
         if (phase === 'countdown' && prev === 'ready' && events.leaveInCountdown && events.leaveInCountdown.slot === slot.idx && !done.has('leave')) { done.add('leave'); A.hideUntil = t + events.leaveInCountdown.for; }
         if (phase === 'take') { A.takes++; takeT0 = t; }
         if (phase === 'replay') {
            A.readUntil = t + look;
            if (events.redoRef && events.redoRef.includes(slot.idx) && !done.has('f' + slot.idx)) { done.add('f' + slot.idx); A.fistsAt = t + 1; A.readUntil = t + 100; }
         }
         prev = phase;
      }
      if (phase === 'idle' || phase === 'done' || !slot) {
         const idle = resting();
         if (phase === 'idle' && A.pinchAt === null && t >= nextStart) { A.pinchAt = t; nextStart = t + 3; }
         return pinching(t, idle, A.pinchAt);
      }
      const word = slot.word, hand = (st.refs[word] && st.refs[word].hands && st.refs[word].hands[0]) || opts.yesHand || 'right';
      const o = { hand, wobble: attempt.wobble, noise: phase === 'take' ? attempt.noise : null };
      const scn = pose(word, slot.ask, { hand, speed: attempt.speed });
      let out;
      if (phase === 'ready' || phase === 'replay') {
         out = resting();
         if (A.pinchAt === null && A.fistsAt === null && t >= A.readUntil) A.pinchAt = t;
      } else if (phase === 'take') {
         const u = t - takeT0;
         out = handsAt(scn, still ? 0 : u, o);
         if (events.loseTake === A.takes && u > 0.4 && u < 2.4) out = { left: null, right: null };
      } else out = handsAt(scn, phase === 'stop' ? (still ? 0 : 3) : 0, o);          // the countdown: the first pose; the stop: the last one
      if (word === 'YES' && phase !== 'ready' && phase !== 'replay') for (const side of ['left', 'right']) if (!out[side]) out[side] = RESTING(side);
      if (t < A.hideUntil) out = { left: null, right: null };
      return fisting(t, pinching(t, out, A.pinchAt), A.fistsAt);
   };
   // The right hand pinches twice from `at` on (0.2 s, 0.15 s apart, 0.2 s), after an open hand to arm it (a pinch has to begin with the thumb away from the finger).
   function pinching(t, out, at) {
      if (at === null || !out.right) return out;
      const k = t - at;
      if (k < -0.3) return out;
      if (k > 1) { A.pinchAt = null; return out; }
      return { ...out, right: (k >= 0 && k < 0.2) || (k >= 0.35 && k < 0.55) ? IDLE_PINCH('right') : IDLE_OPEN('right') };
   }
   // Both hands in a strict fist in front of the face for 1.4 s from `at` on.
   function fisting(t, out, at) {
      if (at === null) return out;
      if (t - at > 1.4) { A.fistsAt = null; return out; }
      return t < at ? out : { left: FISTS('left'), right: FISTS('right') };
   }
   // One frame: the hands of now into the session, then the clock moves on. `A.override(t, state)` (a test's own hands, body frame) takes the author's place.
   A.step = session => {
      const out = session.step({ t: A.t, head, hands: world(A.override ? A.override(A.t, session.state()) : A.hands(session.state())) });
      A.t += A.dt;
      return out;
   };
   return A;
};

module.exports = { createAuthor, IDLE_OPEN, IDLE_PINCH, FISTS, FIST_CURL, makeHand, pose, handsAt, takeFrames, wobble, mulberry, gauss, rotAbout, v3, RESTING, FWD, UP, BACK, DOWN, TIMING, NOD_DEG, TWIST_DEG, CLAW, RAD };


// ================================================================================================================================
// The checks
// ================================================================================================================================
if (require.main === module) (async () => {
   const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
   const J = await load('js/scenes/handtest/judge.js');
   const S = await load('js/scenes/handtest/session.js');
   const R = require('./handtest-report.cjs');

   // HANDTEST_KEEP_GOING=1 runs on after a failed check and lists them at the end; HANDTEST_ONLY=<regex> runs only the checks whose name matches.
   let passed = 0;
   const failed = [], only = process.env.HANDTEST_ONLY ? new RegExp(process.env.HANDTEST_ONLY) : null;
   const check = async (name, fn) => {
      if (only && !only.test(name)) return;
      try { await fn(); passed++; console.log('ok -', name); } catch (e) {
         if (!process.env.HANDTEST_KEEP_GOING) throw e;
         failed.push(name); console.log('FAIL -', name, '::', String(e.message).split('\n').slice(0, 3).join(' | '));
      }
   };
   const info = (...a) => console.log('     info:', ...a);
   const near = (a, b, e = 1e-9, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} vs ${b}`);
   const nearVec = (a, b, e = 1e-9, what = '') => { assert.equal(a.length, b.length); a.forEach((x, i) => near(x, b[i], e, what)); };
   const f2 = x => x === Infinity || x === null ? 'inf' : x.toFixed(2);

   // What is judged is what is saved: whole millimetres.
   const pack = fr => J.unpackFrames(fr.map(f => [f.left ? J.packJoints(f.left) : null, f.right ? J.packJoints(f.right) : null]));
   const HANDS_OF = { WANT: ['left', 'right'], YES: ['right'], PLAY: ['left', 'right'] };
   const WORDS = ['WANT', 'YES', 'PLAY'];
   const reference = (word, r, o = {}) => ({ hands: HANDS_OF[word], poses: J.keyPoses(pack(takeFrames(word, 'right', { wobble: wobble(r, o.k === undefined ? 0.5 : o.k), ...o })), HANDS_OF[word]) });
   const attempt = (ref, word, ask, r, o = {}) => J.scoreAttempt(ref.poses, pack(takeFrames(word, ask, { wobble: wobble(r, 1), ...o })), ref.hands);
   // The way a session finds its scale: for each word 3 right attempts and 3 wrong (finger a, palm, place a), one number for all.
   const tune = (refs, r, o = {}) => {
      const right = [], wrong = [];
      for (const w of WORDS) for (const ask of ['right', 'right', 'right', 'fingerA', 'palm', 'placeA']) (ask === 'right' ? right : wrong).push(attempt(refs[w], w, ask, r, o).score);
      return { scale: J.chooseScale(right, wrong), right, wrong };
   };

   // ---- the body frame and the numbers ------------------------------------------------------------------------------------------------

   await check('body frame: yaw only, x to the right, y up, z backwards; a round trip; no heading looking straight up', () => {
      const head = { o: [1, 1.6, 2], d: v3.unit([1, -0.5, 0]) };                 // looks along +x, pitched down
      const b = J.bodyOf(head);
      nearVec(b.f, [1, 0]);
      nearVec(J.toBody(b, [2, 1.6, 2]), [0, 0, -1], 1e-9, 'one metre ahead is -z');
      nearVec(J.toBody(b, [1, 1.6, 3]), [1, 0, 0], 1e-9, 'a metre to the right (facing +x that is +z) is +x');
      nearVec(J.toBody(b, [1, 2.6, 2]), [0, 1, 0], 1e-9, 'up stays up whatever the pitch');
      const p = [0.3, -0.7, 1.9];
      nearVec(J.fromBody(b, J.toBody(b, p)), p, 1e-12);
      const c = J.bodyOf({ o: [0, 1.6, 0], d: v3.unit([0.6, 0.3, -0.8]) });
      nearVec(J.toBody(c, [0.6 * 0.5, 1.6, -0.8 * 0.5]), [0, 0, -0.5], 1e-9);
      assert.equal(J.bodyOf({ o: [0, 1.6, 0], d: [0, 1, 0] }), null);
      assert.equal(J.bodyOf(null), null);
      assert.equal(J.bodyOf({ o: [0, NaN, 0], d: [0, 0, -1] }), null);
      // millimetres: pack and unpack
      const j = makeHand({ side: 'right', curl: [0.3, 0.3, 0.3, 0.3] });
      J.unpackJoints(J.packJoints(j)).forEach((q, i) => nearVec(q, j[i], 0.00051));
   });

   await check('measures: an open hand, a fist and a thumb-and-little-finger hand, left and right', () => {
      const M = (side, curl, thumb) => J.measure(makeHand({ side, curl, thumb }), side);
      for (const side of ['left', 'right']) {
         const open = M(side, [0, 0, 0, 0], 0.6), fist = M(side, [1, 1, 1, 1], 0), tl = M(side, [1, 1, 1, 0], 1);
         open.f.slice(1).forEach(b => assert.ok(b < 0.03, `${side} open: a finger is straight, bend ${b}`));
         fist.f.slice(1).forEach(b => assert.ok(b > 0.9, `${side} fist: every finger is bent, bend ${b}`));
         assert.ok(open.f[0] > 1.1 && fist.f[0] < 1.0, `thumb distance ${open.f[0]} (open) against ${fist.f[0]} (tucked)`);
         assert.ok(tl.f[0] > 1.6, `thumb out: ${tl.f[0]}`);
         assert.ok(tl.f[4] < 0.03 && tl.f[1] > 0.9 && tl.f[2] > 0.9 && tl.f[3] > 0.9, `little finger straight, the others bent: ${tl.f}`);
      }
      // the same hand left and right: the same numbers (the left is the mirror image)
      for (const [curl, thumb] of [[[0, 0, 0, 0], 0.6], [[1, 1, 1, 1], 0], [[1, 1, 1, 0], 1], [[0.3, 0.5, 0.7, 0.2], 0.3]]) {
         const l = M('left', curl, thumb), r = M('right', curl, thumb);
         nearVec(l.f, r.f, 1e-9); near(l.n[1], r.n[1], 1e-9); near(l.n[0], -r.n[0], 1e-9);
      }
      // a half-bent finger reads about a half
      const half = M('right', [0.5, 0.5, 0.5, 0.5], 0.5);
      half.f.slice(1).forEach(b => assert.ok(b > 0.4 && b < 0.65, `half bend ${b}`));
      // a hand that is not usable has no measures
      assert.equal(J.measure(null, 'left'), null);
      assert.equal(J.measure(Array.from({ length: 25 }, () => [NaN, 0, 0]), 'left'), null);
      assert.equal(J.measure(Array.from({ length: 24 }, () => [0, 0, 0]), 'left'), null);
   });

   await check('palm normal points out of the palm for both hands (against the way the fingers curl), whichever way the hand is turned', () => {
      const r = mulberry(3);
      for (const side of ['left', 'right']) {
         const up = J.measure(makeHand({ side, N: UP, D: FWD }), side), down = J.measure(makeHand({ side, N: DOWN, D: FWD }), side);
         nearVec(up.n, [0, 1, 0], 0.02, `${side} palm up`); nearVec(down.n, [0, -1, 0], 0.02, `${side} palm down`);
         nearVec(J.measure(makeHand({ side, N: FWD, D: UP }), side).n, FWD, 0.02, `${side} palm forward`);
         for (let i = 0; i < 25; i++) {
            const N = v3.unit([gauss(r), gauss(r), gauss(r)]), D = v3.unit([gauss(r), gauss(r), gauss(r)]);
            const open = makeHand({ side, N, D, wrist: [0.3, -0.2, -0.4] }), fist = makeHand({ side, N, D, curl: [0.5, 0.5, 0.5, 0.5], wrist: [0.3, -0.2, -0.4] });
            const m = J.measure(open, side);
            near(v3.len(m.n), 1, 1e-9);
            // the fingertips come to the palm side when the hand closes (half way: they are some 7 cm off the palm's plane, on its palm side)
            const moved = [0, 1, 2].map(k => [9, 14, 19, 24].reduce((s, j) => s + fist[j][k] - open[j][k], 0) / 4);
            assert.ok(v3.dot(m.n, moved) > 0.04, `${side}: the normal points to where the fingers curl to (${v3.dot(m.n, moved)})`);
            // and the wrist-to-middle-knuckle direction is the direction of the fingers
            assert.ok(v3.dot(m.d, v3.unit(v3.sub(open[14], open[0]))) > 0.99);
         }
      }
   });

   await check('errors are in tolerance units: a difference of exactly one tolerance is 1, the largest of the five fingers counts, a missing hand is infinite', () => {
      const base = J.measure(makeHand({ side: 'right', curl: [0.5, 0.5, 0.5, 0.5], thumb: 0.5, wrist: [0, 0, 0] }), 'right');
      const bump = o => ({ ...base, ...o });
      const err = m => J.handError(base, m).e;
      near(err(bump({ f: base.f.map((x, i) => i === 2 ? x + J.FINGER_TOL : x) })), 1, 1e-9);
      near(err(bump({ f: base.f.map((x, i) => i === 0 ? x + J.THUMB_TOL : x) })), 1, 1e-9);
      near(err(bump({ f: base.f.map((x, i) => x + (i === 3 ? 0.15 : 0.03)) })), 0.5, 1e-9);
      const turn = deg => v3.unit(rotAbout([1, 0, 0], deg * RAD, base.n));
      near(err(bump({ n: turn(J.PALM_TOL_DEG) })), 1, 1e-9);
      near(err(bump({ d: v3.unit(rotAbout([0, 1, 0], J.PALM_TOL_DEG * 0.5 * RAD, base.d)) })), 0.5, 1e-9);
      near(err(bump({ w: [J.PLACE_TOL, 0, 0] })), 1, 1e-9);
      assert.deepEqual([J.handError(base, bump({ f: base.f.map((x, i) => i === 4 ? x + 0.6 : x) })).measure, J.handError(base, bump({ f: base.f.map((x, i) => i === 4 ? x + 0.6 : x) })).finger], ['finger', 4]);
      assert.equal(J.handError(base, bump({ w: [0.5, 0, 0] })).measure, 'place');
      assert.equal(J.handError(base, bump({ n: turn(90) })).measure, 'palm');
      // a frame against a key pose: the largest over the needed hands; Infinity with a hand missing
      const left = J.measure(makeHand({ side: 'left', curl: [0, 0, 0, 0] }), 'left');
      const ref = { left, right: base }, cur = { left, right: bump({ w: [0.06, 0, 0] }) };
      near(J.poseError(ref, cur, ['left', 'right']).e, 0.5, 1e-9);
      assert.equal(J.poseError(ref, cur, ['left', 'right']).hand, 'right');
      assert.equal(J.poseError(ref, cur, ['left']).e, 0, 'only the needed hands count');
      assert.equal(J.poseError(ref, { left, right: null }, ['left', 'right']).e, Infinity);
      assert.equal(J.poseError(ref, { left, right: null }, ['left', 'right']).measure, 'missing');
      assert.equal(J.poseError({ left, right: null }, cur, ['left', 'right']).e, Infinity);
   });

   // ---- key poses --------------------------------------------------------------------------------------------------------------------------

   await check('key poses: a nod done twice gives five (the first frame, three turns, the last frame): A B A B A, at any speed', () => {
      const r = mulberry(5);
      for (const speed of ['normal', 'fast', 'slow']) for (const k of [0, 0.5, 1]) {
         const poses = J.keyPoses(pack(takeFrames('YES', 'right', { speed, wobble: wobble(r, k) })), ['right']);
         assert.equal(poses.length, 5, `${speed}, wobble ${k}: ${poses.map(p => p.at)}`);
         const [ts, te] = TIMING.YES[speed], want = [0, ...[0.25, 0.5, 0.75].map(x => Math.round((ts + x * (te - ts)) * 30)), 89];
         poses.forEach((p, i) => assert.ok(Math.abs(p.at - want[i]) <= 3, `${speed}: key pose ${i} at frame ${p.at}, expected near ${want[i]}`));
         const e = (i, j) => J.poseError(poses[i].m, poses[j].m, ['right']).e;
         assert.ok(e(0, 2) < 0.5 && e(2, 4) < 0.5 && e(1, 3) < 0.5, `the turns repeat: ${e(0, 2).toFixed(2)} ${e(2, 4).toFixed(2)} ${e(1, 3).toFixed(2)}`);
         assert.ok(e(0, 1) > 0.9 && e(1, 2) > 0.9, `the nod is a clear step: ${e(0, 1).toFixed(2)}`);
      }
      // the other two words: WANT is one movement (two key poses), PLAY twists twice (five)
      assert.equal(J.keyPoses(pack(takeFrames('WANT', 'right', {})), ['left', 'right']).length, 2);
      assert.equal(J.keyPoses(pack(takeFrames('PLAY', 'right', {})), ['left', 'right']).length, 5);
   });

   await check('key poses: neighbours closer than 0.5 are merged, at most 8, at least 0.25 s apart, hands that hold still have one pose', () => {
      const small = J.keyPoses(pack(takeFrames('YES', 'right', { amp: 0.12 })), ['right']);      // a nod of 5 degrees: 0.14 tolerance
      assert.ok(small.length < 5, `a tiny nod is merged away: ${small.length}`);
      for (let i = 0; i + 1 < small.length; i++) assert.ok(J.poseError(small[i].m, small[i + 1].m, ['right']).e >= 0.5);
      const many = J.keyPoses(pack(takeFrames('YES', 'right', { cycles: 5, speed: 'slow' })), ['right']);
      assert.ok(many.length <= 8 && many.length >= 7, `five nods: ${many.length} key poses (at most 8)`);
      for (let i = 0; i + 1 < many.length; i++) assert.ok(many[i + 1].at - many[i].at >= 8, `at least 0.25 s apart: ${many.map(p => p.at)}`);
      assert.equal(many[0].at, 0); assert.equal(many[many.length - 1].at, 89);
      const still = Array.from({ length: 90 }, () => ({ left: null, right: makeHand({ side: 'right', curl: [1, 1, 1, 1], thumb: 0, N: FWD, D: UP, wrist: [0.1, -0.25, -0.35] }) }));
      assert.deepEqual(J.keyPoses(pack(still), ['right']).map(p => p.at), [0], 'no movement: one pose, the first and last being the same');
      // a hand that is missing in some frames of the reference is carried across the gap
      for (const [from, to] of [[2, 9], [31, 38], [25, 34], [70, 80]]) {
         const gappy = pack(takeFrames('YES', 'right', {})).map((f, i) => i >= from && i < to ? { left: null, right: null } : f);
         assert.equal(J.keyPoses(gappy, ['right']).length, 5, `frames ${from} to ${to} missing`);
      }
      assert.deepEqual(J.keyPoses([], ['right']), []);
   });

   // ---- the score, the scale, right and wrong ----------------------------------------------------------------------------------------

   await check('score: the smallest scale at which the key poses are met in order; the named mistake is the key pose with the largest error', () => {
      const at = x => makeHand({ side: 'right', curl: [0.3, 0.3, 0.3, 0.3], wrist: [x, 0, 0] });
      const mk = list => list.map(x => ({ left: null, right: at(x) }));
      const poses = J.keyPoses(pack(mk([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])), ['right']);
      assert.equal(poses.length, 2);
      // errors 0.1 (0.012 m) and 0.2 (0.024 m): the score is the larger
      const frames = pack(mk([0.012, 0.012, 0.012, 0.012, 0.3, 0.5 + 0.024, 0.5 + 0.024]));
      const res = J.scoreAttempt(poses, frames, ['right']);
      near(res.score, 0.2, 1e-9); assert.equal(res.named.pose, 1); assert.equal(res.named.measure, 'place'); assert.equal(res.named.hand, 'right');
      assert.deepEqual(res.path, [0, 5]);
      // the same poses in the wrong order are far: the smaller of the two ways round
      const rev = J.scoreAttempt(poses, pack(mk([0.5 + 0.024, 0.5 + 0.024, 0.3, 0.012, 0.012])), ['right']);
      assert.ok(rev.score > 3, `reversed: ${rev.score}`);
      // the first pose twice in a row is no use for the second
      assert.ok(J.scoreAttempt(poses, pack(mk([0, 0, 0, 0])), ['right']).score > 3);
      // a single frame cannot meet two key poses at increasing times
      assert.equal(J.scoreAttempt(poses, pack(mk([0])), ['right']).score, Infinity);
      assert.equal(J.scoreAttempt(poses, [], ['right']).score, Infinity);
      assert.equal(J.scoreAttempt([], frames, ['right']).score, Infinity);
   });

   await check('scale: the middle when the right and wrong scores are apart; otherwise the fewest mistakes; kept within 0.5 to 2', () => {
      near(J.chooseScale([0.4, 0.6, 0.5], [2.4, 3, 2.8]), 1.5);
      near(J.chooseScale([0.1, 0.2], [0.3, 0.4]), 0.5, 1e-12, 'clamped up');
      near(J.chooseScale([3, 4], [8, 9]), 2, 1e-12, 'clamped down');
      near(J.chooseScale([0.5], [Infinity]), 2, 1e-12, 'a wrong take with no score at all');
      // overlap: one right take (1.8) above one wrong (1.2): both ways one mistake; a clearer case: the fewest
      const s = J.chooseScale([0.5, 0.6, 0.7, 1.8], [1.0, 1.2, 1.4, 1.5]);
      assert.ok(s > 0.7 && s < 1.0, `fewest mistakes (one): ${s}`);
      const mistakes = (sc, right, wrong) => right.filter(x => x > sc).length + wrong.filter(x => x <= sc).length;
      assert.equal(mistakes(s, [0.5, 0.6, 0.7, 1.8], [1.0, 1.2, 1.4, 1.5]), 1);
      assert.equal(J.chooseScale([], [1]), 1);
      assert.equal(J.chooseScale([0.7, 1.5], [0.9, 1.1]) <= 2, true);
   });

   // the references of the three words and the tuning of one scale, with the author's usual small differences between repeats
   const r0 = mulberry(101);
   const refs = Object.fromEntries(WORDS.map(w => [w, reference(w, r0)]));
   const tuned = tune(refs, r0);
   info(`scale tuned on 18 generated takes: ${tuned.scale.toFixed(2)} (right up to ${f2(Math.max(...tuned.right))}, wrong from ${f2(Math.min(...tuned.wrong))})`);

   await check('right attempts, done slower, faster, and with the small differences of a repeat, are accepted (the scale tuned on 18 takes)', () => {
      const r = mulberry(7);
      for (const w of WORDS) for (const speed of ['normal', 'slow', 'fast']) {
         const scores = Array.from({ length: 10 }, () => attempt(refs[w], w, 'right', r, { speed }).score);
         info(`${w} ${speed}: highest score ${f2(Math.max(...scores))}`);
         scores.forEach(x => assert.ok(x <= tuned.scale, `${w} ${speed}: a right attempt scores ${x} over the scale ${tuned.scale}`));
      }
   });

   await check('each kind of mistake in the spec table is refused and named correctly (finger a, finger b, palm, place a, place b, three words)', () => {
      const r = mulberry(8);
      for (const w of WORDS) for (const ask of ['fingerA', 'fingerB', 'palm', 'placeA', 'placeB']) {
         const res = Array.from({ length: 20 }, () => attempt(refs[w], w, ask, r));
         const lowest = Math.min(...res.map(x => x.score)), named = res.filter(x => S.namedRight(w, ask, x.named)).length;
         info(`${w} ${ask}: lowest score ${f2(lowest)}, named correctly ${named}/20`);
         assert.ok(lowest > tuned.scale, `${w} ${ask}: refused (lowest ${lowest} against the scale ${tuned.scale})`);
         assert.equal(named, 20, `${w} ${ask}: named ${res.map(x => S.namedText(x.named))}`);
      }
      // the spec's own numbers: 25 cm is 2.08 tolerance units, and the scale may be as large as 2
      info(`place: 25 cm = ${(0.25 / J.PLACE_TOL).toFixed(2)} units; the largest scale is ${J.SCALE_MAX}`);
   });

   await check('about 1 cm of joint noise: right attempts are accepted when the scale is tuned on takes with the same noise; what it does to the wrong ones', () => {
      for (const rms of [0.005, 0.01]) {
         const r = mulberry(31 + rms * 1000), noise = () => ({ rms, r });
         const nrefs = Object.fromEntries(WORDS.map(w => [w, reference(w, r, { noise: noise() })]));
         const nt = tune(nrefs, r, { noise: noise() });
         const out = [];
         for (const w of WORDS) {
            const rights = Array.from({ length: 20 }, () => attempt(nrefs[w], w, 'right', r, { noise: noise() }).score);
            assert.ok(rights.every(x => x <= nt.scale), `${rms}: ${w} right attempts over the scale ${nt.scale}: ${Math.max(...rights)}`);
            const row = [];
            for (const ask of ['fingerA', 'fingerB', 'palm', 'placeA', 'placeB']) {
               const res = Array.from({ length: 20 }, () => attempt(nrefs[w], w, ask, r, { noise: noise() }));
               const refused = res.filter(x => x.score > nt.scale).length;
               row.push(`${ask} ${refused}/20`);
               if (ask === 'palm' || ask === 'placeA' || ask === 'placeB') assert.ok(refused >= 19, `${rms}: ${w} ${ask} refused ${refused}/20`);
               if (rms === 0.005) assert.ok(refused >= 19, `${rms}: ${w} ${ask} refused ${refused}/20`);
            }
            out.push(`${w} (right up to ${f2(Math.max(...rights))}) refused: ${row.join(', ')}`);
         }
         info(`joint noise ${rms * 1000} mm rms, scale ${nt.scale.toFixed(2)}:`); out.forEach(x => info('   ' + x));
      }
   });

   await check('information: noisy attempts against a clean reference and a scale tuned on clean takes (a mismatch the session cannot have: the reference carries the same noise)', () => {
      const r = mulberry(55), out = [];
      for (const rms of [0.005, 0.01]) for (const w of WORDS) {
         const rights = Array.from({ length: 20 }, () => attempt(refs[w], w, 'right', r, { noise: { rms, r } }).score);
         out.push(`${rms * 1000} mm ${w}: ${rights.filter(x => x <= tuned.scale).length}/20 accepted at the clean scale ${tuned.scale.toFixed(2)} (up to ${f2(Math.max(...rights))})`);
      }
      out.forEach(x => info(x));
   });

   await check('key poses survive noise less well than the attempts do (only information: the nod gives five key poses in how many references)', () => {
      const r = mulberry(77), counts = {};
      for (const rms of [0, 0.003, 0.005, 0.01]) {
         let five = 0;
         for (let i = 0; i < 20; i++) if (J.keyPoses(pack(takeFrames('YES', 'right', { noise: rms ? { rms, r } : null, wobble: wobble(r, 0.5) })), ['right']).length === 5) five++;
         counts[rms * 1000 + ' mm'] = five + '/20';
      }
      info('a nod done twice gives five key poses: ' + JSON.stringify(counts));
      assert.equal(counts['0 mm'], '20/20');
   });

   // Three poses far apart: an open hand on the left, a fist in the middle, thumb and little finger out on the right.
   const stage = [
      { curl: [0, 0, 0, 0], thumb: 0.6, N: UP, D: FWD, wrist: [-0.25, -0.3, -0.4] },
      { curl: [1, 1, 1, 1], thumb: 0, N: FWD, D: UP, wrist: [0, -0.15, -0.4] },
      { curl: [1, 1, 1, 0], thumb: 1, N: BACK, D: UP, wrist: [0.25, -0.3, -0.4] },
   ];
   const sequence = order => {                                   // each pose held 22 frames, 4 frames between
      const frames = [];
      order.forEach((k, i) => {
         for (let j = 0; j < 22; j++) frames.push(stage[k]);
         if (i + 1 < order.length) for (let j = 1; j <= 4; j++) {
            const s = j / 5, a = stage[k], b = stage[order[i + 1]], mix = (p, q) => p.map((x, n) => x + (q[n] - x) * s);
            frames.push({ curl: mix(a.curl, b.curl), thumb: a.thumb + (b.thumb - a.thumb) * s, N: v3.unit(mix(a.N, b.N)), D: v3.unit(mix(a.D, b.D)), wrist: mix(a.wrist, b.wrist) });
         }
      });
      return pack(frames.map(f => ({ left: null, right: makeHand({ side: 'right', ...f }) })));
   };

   await check('key poses met in the wrong order are refused; the right order, and a slower one, are accepted', () => {
      const poses = J.keyPoses(sequence([0, 1, 2]), ['right']);
      assert.equal(poses.length, 3, `three poses held: ${poses.map(p => p.at)}`);
      const score = order => J.scoreAttempt(poses, sequence(order), ['right']).score;
      assert.ok(score([0, 1, 2]) < 0.2, `the same order: ${score([0, 1, 2])}`);
      const wrong = { '2 1 0': [2, 1, 0], '1 0 2': [1, 0, 2], '0 2 1': [0, 2, 1], '1 2 0': [1, 2, 0], '2 0 1': [2, 0, 1], 'skips the middle': [0, 2], 'only the first': [0] };
      for (const [name, order] of Object.entries(wrong)) {
         const s = score(order);
         info(`order ${name}: score ${f2(s)}`);
         assert.ok(s > J.SCALE_MAX, `order ${name} is refused at any scale (score ${s})`);
      }
      // slower: every pose held twice as long
      const slow = pack([...sequence([0, 1, 2])].flatMap(f => [f, f]).map(f => ({ left: null, right: f.right })));
      assert.ok(J.scoreAttempt(poses, slow, ['right']).score < 0.2);
   });

   await check('a missing hand never passes: a hand absent in all frames, absent from the moment the movement starts, with NaN in it, or the wrong hand', () => {
      const w = refs.WANT, frames = takeFrames('WANT', 'right', {});
      const ok = J.scoreAttempt(w.poses, pack(frames), w.hands);
      assert.ok(ok.score < 0.3);
      const without = (list, f) => pack(list.map((fr, i) => f(fr, i)));
      for (const hand of ['left', 'right']) {
         const none = J.scoreAttempt(w.poses, without(frames, fr => ({ ...fr, [hand]: null })), w.hands);
         assert.equal(none.score, Infinity); assert.equal(none.named.measure, 'missing'); assert.equal(none.named.hand, hand);
         const late = J.scoreAttempt(w.poses, without(frames, (fr, i) => i < 12 ? fr : { ...fr, [hand]: null }), w.hands);
         assert.ok(late.score > J.SCALE_MAX, `${hand} seen only before the movement starts: ${late.score}`);
         const nan = J.scoreAttempt(w.poses, pack(frames).map(fr => ({ ...fr, [hand]: fr[hand].map(p => [NaN, p[1], p[2]]) })), w.hands);
         assert.equal(nan.score, Infinity, 'a hand with NaN in it is a missing one');
      }
      // some frames missing in the middle (the hand was not seen for a moment) are no harm
      assert.ok(J.scoreAttempt(w.poses, without(frames, (fr, i) => i > 20 && i < 40 ? { ...fr, right: null } : fr), w.hands).score < 0.3);
      // one-handed: the hand not there at all, or only the other hand
      const y = refs.YES, yes = takeFrames('YES', 'right', {});
      assert.equal(J.scoreAttempt(y.poses, without(yes, fr => ({ left: null, right: null })), y.hands).score, Infinity);
      assert.equal(J.scoreAttempt(y.poses, without(yes, fr => ({ left: fr.right && fr.right.map(p => [-p[0], p[1], p[2]]), right: null })), y.hands).score, Infinity);
      // and with no key pose score ever below a scale of 2 when the hands are missing
      assert.ok(!(Infinity <= J.SCALE_MAX));
   });

   // ---- the session --------------------------------------------------------------------------------------------------------------------------

   // Runs a session with the synthetic author. opts: id, seed, savedRefs, author (createAuthor options), before(session, A, n) each frame, each(out, state, A) after each
   // frame, until(state, out, A) to stop early.
   const runSession = (opts = {}) => {
      const session = S.createSession({ id: opts.id || 'sx', seed: opts.seed === undefined ? 3 : opts.seed, savedRefs: opts.savedRefs });
      const A = createAuthor(J, opts.author || {});
      const saves = [], log = [], tones = [];
      let lastSig = null, n = 0;
      for (; n < (opts.maxFrames || 400000); n++) {
         if (opts.before) opts.before(session, A, n);
         const t = A.t;
         const out = A.step(session), v = out.view, st = session.state();
         saves.push(...out.save);
         assert.ok(v.lines.length <= S.MAX_LINES && v.lines.every(l => l.length <= S.COLS), `the panel's text fits (${S.MAX_LINES} lines of ${S.COLS}): ${JSON.stringify(v.lines)}`);
         assert.ok(v.sub.length <= 18, `the heading's right side fits: ${v.sub}`);
         if (v.sig !== lastSig) { lastSig = v.sig; log.push({ t, phase: st.phase, tone: v.tone, head: v.head, sub: v.sub, lines: v.lines, hot: v.hot, bar: v.bar, rep: !!v.replay, slot: st.slot && st.slot.idx, panel: v.panel }); }
         tones.push([st.phase, v.tone]);
         if (opts.each) opts.each(out, st, A);
         if (st.phase === 'done' || (opts.until && opts.until(st, out, A))) break;
      }
      return { session, A, saves, log, tones, frames: n + 1 };
   };
   const valid = takes => takes.filter(r => !r.lost && !r.discarded);
   const hasHint = l => l.lines.includes('双拳举起一秒，重做上次动作');
   const GO_LINE = '连捏两次开始倒计时';

   await check('plan: 81 takes in the right numbers and the right order, shuffled by a seed only', () => {
      const plan = S.buildPlan(3, true), again = S.buildPlan(3, true), other = S.buildPlan(4, true);
      assert.equal(plan.length, 81);
      assert.deepEqual(plan, again, 'the same seed, the same plan');
      assert.notDeepEqual(plan.map(s => s.ask), other.map(s => s.ask), 'another seed, another order');
      assert.deepEqual(plan.slice(0, 3).map(s => [s.block, s.word, s.ask]), [['reference', 'WANT', 'right'], ['reference', 'YES', 'right'], ['reference', 'PLAY', 'right']]);
      const tuning = plan.filter(s => s.block === 'tuning'), scoring = plan.filter(s => s.block === 'scoring');
      assert.equal(tuning.length, 18); assert.equal(scoring.length, 60);
      assert.deepEqual(plan.map(s => s.block), [...Array(3).fill('reference'), ...Array(18).fill('tuning'), ...Array(60).fill('scoring')]);
      for (const w of WORDS) {
         assert.deepEqual(tuning.filter(s => s.word === w).map(s => s.ask), ['right', 'fingerA', 'right', 'palm', 'right', 'placeA']);
         const mine = scoring.filter(s => s.word === w), count = k => mine.filter(s => s.ask === k).length;
         assert.deepEqual(['right', 'fingerA', 'fingerB', 'palm', 'placeA', 'placeB'].map(count), [10, 2, 2, 3, 2, 1], w);
         assert.equal(mine.length, 20);
      }
      assert.deepEqual(scoring.map(s => s.word), [...Array(20).fill('WANT'), ...Array(20).fill('YES'), ...Array(20).fill('PLAY')], 'a word at a time');
      assert.notDeepEqual(scoring.slice(0, 20).map(s => s.ask), scoring.slice(20, 40).map(s => s.ask), 'each word shuffled by itself');
      assert.deepEqual(plan.map(s => s.idx), plan.map((s, i) => i));
      assert.equal(S.buildPlan(3, false).length, 78);
      assert.deepEqual(scoring.slice(0, 20).map(s => s.no), Array.from({ length: 20 }, (_, i) => i + 1));
   });

   await check('the words: each description takes two lines, each wrong line fits one, the one-handed word says so', () => {
      for (const w of WORDS) {
         const d = S.wrap(S.WORDS[w].desc);
         assert.ok(d.length === 2 && d.every(l => l.length <= S.COLS), `${w}: ${JSON.stringify(d)}`);
         assert.deepEqual(Object.keys(S.WORDS[w].wrong), ['fingerA', 'fingerB', 'palm', 'placeA', 'placeB']);
         for (const line of Object.values(S.WORDS[w].wrong)) assert.ok(line.length <= S.COLS, line);
      }
      assert.ok(/单手/.test(S.WORDS.YES.desc));
      assert.deepEqual([S.COUNTDOWN_S, S.TAKE_S, S.STOP_S, S.REDO_S, S.MAX_LINES], [3, 3, 0.8, 1, 4]);
   });

   // ONE whole session. The author reads 5 to 11 s on each ready screen. Along the way: a reference done with still hands (the first take, refused), the YES
   // reference redone with the fists in its replay, the 7th take that reaches GO lost, the hands out of view for 5 s at the first countdown of slot 3, and the last take
   // redone with the fists on the ready screens of slots 9, 21 (the first scoring take: the scale is not frozen yet) and 50.
   const ID = 'run1';
   let full;
   await check('a whole session from start to result, with a still reference, a redone reference, a lost take, hands leaving in a countdown and takes redone with the fists', () => {
      full = runSession({ id: ID, seed: 3, author: { seed: 9, read: slot => 5 + (slot.idx % 7), events: { loseTake: 7, leaveInCountdown: { slot: 3, for: 5 }, redoBefore: [9, 21, 50], redoRef: [1], still: [0] } } });
      const st = full.session.state();
      assert.equal(st.phase, 'done', `finished after ${full.frames} frames`);
      info(`${full.frames} frames, ${((full.A.t - 100) / 60).toFixed(0)} min of session, ${st.takes.length} takes recorded, result ${st.result.pass ? 'PASS' : 'FAIL'}, scale ${st.result.scale.toFixed(2)}`);
      assert.equal(st.takes.filter(r => r.lost).length, 1, 'one lost take');
      assert.equal(st.takes.filter(r => r.discarded).length, 5, 'three redone from a ready screen, the YES reference redone, the still reference refused');
      assert.equal(st.takes.length, 81 + 1 + 5);
      assert.equal(st.result.lost, 1);
   });

   await check('session: the number of takes per word and kind, in the three blocks, after the lost, refused and redone ones are taken out', () => {
      const takes = valid(full.session.state().takes), count = (b, w, k) => takes.filter(r => r.block === b && r.word === w && (k === undefined || r.ask === k)).length;
      for (const w of WORDS) {
         assert.equal(count('reference', w), 1, `${w} reference`);
         assert.deepEqual(['right', 'fingerA', 'fingerB', 'palm', 'placeA', 'placeB'].map(k => count('tuning', w, k)), [3, 1, 0, 1, 1, 0], `${w} tuning`);
         assert.deepEqual(['right', 'fingerA', 'fingerB', 'palm', 'placeA', 'placeB'].map(k => count('scoring', w, k)), [10, 2, 2, 3, 2, 1], `${w} scoring`);
      }
      assert.equal(takes.length, 81);
      const slots = takes.map(r => r.slot).sort((a, b) => a - b);
      assert.deepEqual(slots, Array.from({ length: 81 }, (_, i) => i), 'each slot of the plan done once');
      // the lost take, the refused one and the redone ones were done again: the same slot, the next take
      const all = full.session.state().takes;
      for (const r of all.filter(x => x.lost || x.discarded)) {
         const later = all.filter(x => x.slot === r.slot && x.n > r.n && !x.lost && !x.discarded);
         assert.equal(later.length, 1, `slot ${r.slot} was done again`);
      }
      assert.equal(all.filter(x => x.lost).length, 1, 'the one take that was lost (the 7th to reach GO)');
   });

   await check('session: nothing moves on by itself: every take waits for its double pinch, the replay of a reference for its answer', () => {
      // the whole session above: a take starts at least the reading time + the countdown + the take + the stop after the last one
      const takes = full.session.state().takes;
      let slow = 0;
      for (let i = 1; i < takes.length; i++) {
         const gap = takes[i].t - takes[i - 1].t;
         assert.ok(gap >= 3 + 0.8 + 3 + 4.9, `take ${takes[i].n} began ${gap.toFixed(1)} s after the one before (reading time at least 5 s)`);
         if (gap > 12) slow++;
      }
      assert.ok(slow > 20, `${slow} takes waited more than 12 s`);
      // an author who never double-pinches: it waits on the first ready screen for ever (20 minutes of frames), saying what to do, and takes nothing
      const run = runSession({ id: 'ng', seed: 3, author: { events: { noGo: true } }, maxFrames: 20 * 60 * 60 });
      const st = run.session.state();
      assert.equal(st.phase, 'ready'); assert.equal(st.cur, 0); assert.equal(st.takes.length, 0);
      assert.deepEqual(run.log.filter(l => l.phase !== 'idle').map(l => l.phase), ['ready'], 'one picture, never changing');
      assert.equal(run.log.find(l => l.phase === 'ready').lines.at(-1), GO_LINE);
      // the same on a later ready screen and in the replay of a reference: 10 minutes each
      const later = runSession({ id: 'ng2', seed: 3, author: { events: {} }, until: st => st.phase === 'replay' });
      later.A.override = () => ({ left: IDLE_OPEN('left'), right: IDLE_OPEN('right') });
      for (let i = 0; i < 10 * 60 * 60; i++) later.A.step(later.session);
      const out = later.A.step(later.session);
      assert.equal(later.session.state().phase, 'replay', 'the replay of a reference goes on until it is answered');
      assert.equal(later.session.state().takes.length, 1);
      assert.ok(out.view.replay, 'and still shows the blue hands');
   });

   await check('session: a lost take (a needed hand seen in under 70% of the frames) is counted, not judged, and repeated; the panel says so', () => {
      const all = full.session.state().takes, lost = all.find(r => r.lost);
      assert.ok(lost.tracked.left < 0.7 || lost.tracked.right < 0.7);
      assert.equal(lost.score, null); assert.equal(lost.accepted, null); assert.equal(lost.named, null);
      assert.equal(lost.n, all.indexOf(lost) + 1);
      const said = full.log.find(l => l.phase === 'ready' && l.lines.includes('追踪中断，请重做'));
      assert.ok(said, 'the panel says it was lost');
      assert.ok(!hasHint(said), 'a lost take is not offered for a redo');
      assert.ok(!all.filter(r => !r.lost && !r.discarded).some(r => r.tracked.left < 0.7 && S.WORDS[r.word].hands === 2));
   });

   await check('session: hands missing at the end of the countdown make it wait there ("Show both hands", the blue first pose still shown), and count again from 3 when they are back', () => {
      const c3 = full.log.find(l => l.phase === 'countdown' && l.slot === 3 && l.head === '3');
      assert.ok(c3, 'a countdown for slot 3');
      const at = full.log.filter(l => l.t >= c3.t && l.t < c3.t + 12);
      const names = at.map(l => l.phase === 'countdown' ? (l.tone === 'wait' ? 'WAIT' : l.head) : l.phase);
      assert.deepEqual(names.slice(0, 6), ['3', '2', '1', 'WAIT', '3', '2'], 'counts, waits, counts again: ' + names.join(' '));
      const wait = at[3];
      assert.deepEqual(wait.lines, ['请把双手举到胸前']);
      assert.equal(wait.rep, true, 'the blue first pose stays');
      near(wait.t - c3.t, 3, 0.05, 'it waits when the 3 s are up');
      const again = at[4];
      near(again.t - c3.t, 5, 0.1, 'and starts again when the hands are back');
      assert.ok(at.slice(0, 4).every(l => l.phase === 'countdown'), 'no GO while the hands were away');
      const go = full.log.find(l => l.phase === 'take' && l.t > again.t);
      near(go.t - again.t, 3, 0.03, 'a whole countdown again');
      assert.equal(go.t > c3.t + 8 - 0.1, true);
   });

   await check('session: both strict fists, held 1 s, redo the last take from the ready screen (and the double pinch does not); the redone takes are saved as thrown away', () => {
      const st = full.session.state(), all = st.takes, thrown = all.filter(r => r.discarded && !r.refused);
      assert.deepEqual(thrown.map(r => r.slot).sort((a, b) => a - b), [1, 8, 20, 49], 'the YES reference (in its replay) and the takes before slots 9, 21 and 50');
      assert.deepEqual(thrown.map(r => r.block).sort(), ['reference', 'scoring', 'tuning', 'tuning']);
      // each one is saved twice: when it was made, and again with discarded: true (the second write wins in the folder)
      for (const r of thrown) {
         const writes = full.saves.filter(s => s.key === `runs/handtest/${ID}-${String(r.n).padStart(3, '0')}`);
         assert.equal(writes.length, 2, `take ${r.n} written twice`);
         assert.equal(writes[0].value.discarded, false); assert.equal(writes[1].value.discarded, true);
      }
      // it was done again: the next take of the same slot, and the panel said so
      for (const r of thrown) assert.equal(all.filter(x => x.slot === r.slot && !x.discarded && !x.lost && x.n > r.n).length, 1);
      assert.ok(full.log.some(l => l.phase === 'ready' && l.lines.includes('已舍弃，请重做')));
      // the last tuning take was redone before the scale was frozen: the scale was chosen after the repeat
      const redo = all.find(r => r.slot === 20 && !r.discarded);
      assert.equal(st.frozenAt, all.indexOf(redo) + 1, 'frozen at the first scoring countdown, after the repeated take');
      // the hint is on the ready screens whose last take can be redone, and only there
      const ready = full.log.filter(l => l.phase === 'ready');
      assert.ok(ready.every(l => l.lines.at(-1) === GO_LINE));
      assert.ok(ready.filter(l => l.slot === 5).every(hasHint) && ready.filter(l => l.slot === 3).every(l => !hasHint(l)), 'after a tuning take yes; after a reference (answered in its replay) no');
      assert.ok(ready.filter(l => l.slot < 3).every(l => !hasHint(l)));
   });

   await check('session: a reference in which the hands hardly moved (fewer than 2 key poses) is refused and taken again, with no replay', () => {
      const all = full.session.state().takes, first = all[0];
      assert.equal(first.slot, 0); assert.equal(first.discarded, true); assert.equal(first.refused, 'no movement'); assert.ok(first.keys < 2, `key poses ${first.keys}`);
      assert.equal(all[1].slot, 0); assert.equal(all[1].discarded, false); assert.ok(all[1].keys >= 2);
      const said = full.log.find(l => l.phase === 'ready' && l.slot === 0 && l.lines.includes('没有检测到动作'));
      assert.ok(said && said.lines.join(' ').includes('看到开始后再做完整动作'), JSON.stringify(said));
      // the take is saved as it was, with the reason
      const w = full.saves.filter(s => s.key === `runs/handtest/${ID}-001`);
      assert.equal(w.length, 1); assert.equal(w[0].value.refused, 'no movement'); assert.equal(w[0].value.discarded, true); assert.equal(w[0].value.frames.length, 90);
      // no replay between it and the next ready screen; the references file is written once, from the good ones
      const i0 = full.log.findIndex(l => l.phase === 'stop');
      assert.equal(full.log[i0 + 1].phase, 'ready');
      const refs = full.saves.filter(s => s.key === 'runs/handtest/refs');
      assert.equal(refs.length, 1);
      assert.deepEqual(['WANT', 'YES', 'PLAY'].map(w => refs[0].value.refs[w].discarded), [false, false, false]);
      assert.equal(refs[0].value.refs.WANT.n, 2, 'the second take is the reference');
      assert.equal(refs[0].value.refs.YES.n, all.find(r => r.word === 'YES' && !r.discarded && r.block === 'reference').n);
   });

   await check('session: the scale is frozen at the first scoring countdown, and every scoring take is judged against it', () => {
      const st = full.session.state(), all = st.takes;
      assert.equal(st.frozen, true);
      const firstScoring = all.find(r => r.block === 'scoring' && !r.discarded);
      assert.ok(st.frozenAt >= 1 && st.frozenAt < all.indexOf(firstScoring) + 1 + 0, `frozen at take ${st.frozenAt}, before ${firstScoring.n}`);
      assert.ok(all.slice(0, st.frozenAt).every(r => r.block !== 'scoring'), 'no scoring take before it');
      const tuning = valid(all).filter(r => r.block === 'tuning');
      assert.equal(tuning.length, 18);
      const scale = J.chooseScale(tuning.filter(r => r.ask === 'right').map(r => r.score), tuning.filter(r => r.ask !== 'right').map(r => r.score));
      near(st.scale, scale, 1e-12, 'the scale is the one chosen from the 18 tuning takes');
      near(st.result.scale, scale, 1e-12);
      for (const r of all.filter(x => x.block === 'scoring' && !x.lost)) { assert.equal(r.scale, scale); assert.equal(r.accepted, r.score <= scale); }
      for (const r of all.filter(x => x.block !== 'scoring')) assert.equal(r.scale, null);
      // the ready screens of the scoring block do not tell whether a take was accepted (nor the score, nor what was named); the first one says the scale
      const scoring = full.log.filter(l => l.phase === 'ready' && l.slot >= 21);
      assert.ok(scoring.length >= 60);
      assert.ok(!scoring.some(l => /标准 \d|偏差 \d|判对|拦下|得分/i.test(l.sub + ' ' + l.lines.join(' '))), 'no verdict during the scoring');
      const first = full.log.find(l => l.phase === 'ready' && l.slot === 21);
      assert.ok(/^阈值 \d\.\d\d$/.test(first.sub), first.sub);
      assert.equal(first.sub, `阈值 ${scale.toFixed(2)}`);
      // the tuning shows each result in the heading's right side
      assert.ok(full.log.some(l => l.phase === 'ready' && l.slot === 4 && /^标准 \d\.\d\d$/.test(l.sub)));
      assert.ok(full.log.some(l => l.phase === 'ready' && l.slot === 5 && /^偏差 \d\.\d\d 手指$/.test(l.sub)));
      assert.ok(full.log.some(l => l.phase === 'ready' && l.slot === 6 && /^标准/.test(l.sub)));
      assert.ok(full.log.some(l => l.phase === 'ready' && l.slot === 7 && /^偏差 \d\.\d\d 手掌$/.test(l.sub)));
      assert.ok(full.log.some(l => l.phase === 'ready' && l.slot === 9 && /^偏差 \d\.\d\d 位置$/.test(l.sub)));
   });

   await check('session: every take is saved, each in a file of its own well under 2 MB, with what the report needs', () => {
      const st = full.session.state(), last = new Map();
      for (const w of full.saves) if (/^runs\/handtest\/run1-\d{3}$/.test(w.key)) last.set(w.key, w.value);
      assert.equal(last.size, st.takes.length, 'a file for each of the takes made, lost, refused and redone included');
      for (const r of st.takes) {
         const w = last.get(`runs/handtest/${ID}-${String(r.n).padStart(3, '0')}`);
         assert.ok(w, `take ${r.n} was saved`);
         const text = JSON.stringify(w);
         assert.ok(text.length < 2e6 && text.length > 1e4, `take ${r.n}: ${text.length} bytes`);
         const back = JSON.parse(text);
         assert.equal(back.n, r.n); assert.equal(back.word, r.word); assert.equal(back.block, r.block); assert.equal(back.ask, r.ask);
         assert.equal(back.lost, r.lost); assert.equal(back.discarded, r.discarded);
         assert.equal(back.frames.length, 90); assert.equal(back.fps, 30); assert.equal(back.body.o.length, 3);
         assert.ok(back.frames.every(f => f.length === 2 && f.every(h => h === null || (h.length === 75 && h.every(Number.isInteger)))), 'whole millimetres, 25 joints');
         if (!r.lost) for (const h of r.needed) assert.ok(back.frames.filter(f => f[h === 'left' ? 0 : 1]).length >= 63);
      }
      info(`a take file is about ${(JSON.stringify(last.get('runs/handtest/run1-010')).length / 1000).toFixed(0)} kB`);
      const refs = full.saves.filter(w => w.key === 'runs/handtest/refs');
      assert.equal(refs.length, 1, 'the references go to refs once, when all three are in');
      assert.deepEqual(Object.keys(refs[0].value.refs), WORDS);
      const result = full.saves.filter(w => w.key === `runs/handtest/${ID}-result`);
      assert.equal(result.length, 1);
      assert.deepEqual(JSON.parse(JSON.stringify(result[0].value)).rows.map(r => r.word), WORDS);
   });

   await check('session: the saved joints are in the body frame at GO (head position, yaw only), as millimetres', () => {
      const ref = full.session.state().takes.find(r => r.block === 'reference' && r.word === 'WANT' && !r.discarded);
      const head = full.A.head, body = J.bodyOf(head);
      near(ref.body.o[0], head.o[0], 1e-3); assert.deepEqual(ref.body.f.map(x => Math.round(x * 1e4)), body.f.map(x => Math.round(x * 1e4)));
      // the author's first frame is the generator's, in the body frame: the left wrist at (-0.18, -0.30, -0.50) (+ its small offsets: a reference has wobble k=1 here)
      const first = ref.frames[0][0];
      const wrist = [first[0] / 1000, first[1] / 1000, first[2] / 1000];
      assert.ok(Math.hypot(wrist[0] + 0.18, wrist[1] + 0.30, wrist[2] + 0.50) < 0.12, `left wrist at ${wrist}`);
      // the whole take is the same at 60 Hz as the 30 Hz grid says: 90 frames, the last one in the last pose
      const lastFrame = ref.frames[89][1];
      assert.ok(Math.abs(lastFrame[2] / 1000 + 0.28) < 0.12, 'pulled towards the body by 22 cm');
   });

   await check('report: the saved files give back the same table, scores and scale, for new files and for files of the first run (no refused field); the CLI too', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handtest-'));
      try {
         const last = new Map();
         for (const w of full.saves) last.set(w.key, w.value);
         for (const [key, value] of last) fs.writeFileSync(path.join(dir, path.basename(key) + '.json'), JSON.stringify(value));
         assert.deepEqual(R.sessionsIn(dir), [ID]);
         const { records, result } = R.readSession(dir, ID);
         assert.equal(records.length, full.session.state().takes.length);
         const rep = await R.report(records, { result, session: ID });
         assert.equal(rep.matches, true, rep.text);
         // every score again: the same as the headset's, to the last digit (the files were judged on the same millimetres)
         const live = full.session.state().takes;
         for (const s of rep.re.scored) {
            const r = live.find(x => x.n === s.n);
            assert.equal(s.score, r.score, `take ${s.n}`);
            if (r.block === 'scoring') assert.equal(s.accepted, r.accepted, `take ${s.n}`);
         }
         near(rep.re.scale, full.session.state().scale, 1e-12);
         assert.deepEqual(rep.re.table.rows.map(r => [r.word, r.right.accepted, r.wrong.refused, r.wrong.named, r.lost, r.pass]), result.rows.map(r => [r.word, r.right.accepted, r.wrong.refused, r.wrong.named, r.lost, r.pass]));
         assert.ok(/take files, 1 lost, 4 thrown away, 1 refused \(no movement\)/.test(rep.text) && /key poses/.test(rep.text), rep.text.split('\n')[0]);
         assert.equal(rep.text.split('\n').filter(l => /^\s*\d+\s+(WANT|YES|PLAY)/.test(l)).length, records.length, 'a line for every take');
         // another tolerance and another scale give another table, and are said to differ
         const other = await R.report(records, { result, tol: { finger: 3 }, session: ID });
         assert.ok(other.re.table.rows.some((r, i) => r.wrong.refused !== rep.re.table.rows[i].wrong.refused) || other.re.scale !== rep.re.scale);
         const wide = await R.report(records, { result, scale: 2, session: ID });
         assert.equal(wide.re.scale, 2);
         // files of the first run have no `refused`, and twelve takes of a session that was given up have no result and a reference with one key pose: the same report works
         const first = records.filter(r => r.n <= 12).map(r => { const { refused, ...rest } = r; return { ...rest, discarded: false }; });
         const cut = await R.report(first, { session: 'cut' });
         assert.ok(/12 take files, 1 lost, 0 thrown away/.test(cut.text), cut.text.split('\n')[0]);
         assert.ok(/references: WANT \d key poses/.test(cut.text));
         assert.equal(cut.matches, null);
         // the command line
         const run = args => cp.execFileSync(process.execPath, [path.join(__dirname, 'handtest-report.cjs'), ...args], { encoding: 'utf8' });
         const text = run([ID, '--dir', dir]);
         assert.ok(/the table matches the one the headset saved/.test(text), text);
         assert.ok(/PASS|FAIL/.test(text));
         assert.ok(/scale 2\.000 \(given\)/.test(run([ID, '--dir', dir, '--scale', '2'])));
         assert.ok(/finger 3,/.test(run(['--dir', dir, '--finger', '3'])), 'no session named: the newest one');
         assert.equal(R.sessionsIn(dir).pop(), ID);
         // a take file changed by hand is noticed
         const f = path.join(dir, `${ID}-050.json`), rec = JSON.parse(fs.readFileSync(f, 'utf8'));
         assert.ok(!rec.lost && !rec.discarded && rec.block === 'scoring', 'take 50 is a scoring take');
         rec.frames = rec.frames.map(fr => fr.map(h => h && h.map(v => v + 400)));
         fs.writeFileSync(f, JSON.stringify(rec));
         const changed = await R.report(R.readSession(dir, ID).records, { result: R.readSession(dir, ID).result, session: ID });
         assert.equal(changed.re.scored.find(s => s.n === 50).accepted, false);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
   });

   await check('the panel: placed from the head at the start, then fixed in the world; 1.2 m in front and a little above, clear of the signing; text that fits', () => {
      const placed = full.log.filter(l => l.panel);
      assert.ok(placed.length > 100);
      const head = full.A.head, body = full.A.body;
      const first = full.log.find(l => l.phase === 'ready').panel;
      near(Math.hypot(first.c[0] - head.o[0], first.c[2] - head.o[2]), 1.2, 1e-9, 'metres in front');
      near(first.c[1] - head.o[1], 0.22, 1e-9, 'above the head');
      near(first.f[0], body.f[0], 1e-9); near(first.f[1], body.f[1], 1e-9);
      nearVec(J.toBody(body, first.c), [0, 0.22, -1.2], 1e-9);
      assert.ok(placed.every(l => l.panel.c.every((x, i) => x === first.c[i])), 'it never moves during the session');
      assert.ok(first.c[1] - head.o[1] > 0 && first.c[1] - head.o[1] < 0.5, 'slightly above eye height');
      // clear of the space where the signing happens: no joint of any take comes within 45 cm of the panel's plane (z = -1.2 in the body frame)
      let nearest = Infinity;
      for (const r of full.session.state().takes) for (const f of r.frames) for (const h of f) if (h) for (let i = 0; i < 25; i++) nearest = Math.min(nearest, 1.2 + h[3 * i + 2] / 1000);
      assert.ok(nearest > 0.45, `the closest a joint comes to the panel: ${nearest.toFixed(2)} m`);
      // GO and STOP: only as GO and STOP, during the take and the 0.8 s after it
      const go = full.log.filter(l => l.head === '开始'), stop = full.log.filter(l => l.head === '停止');
      assert.ok(go.length > 80 * 20 && go.every(l => l.tone === 'go' && l.phase === 'take'), `${go.length} GO pictures (the bar empties in steps)`);
      assert.ok(stop.length > 80 && stop.every(l => l.tone === 'stop' && l.phase === 'stop'));
      assert.ok(full.tones.every(([phase, tone]) => (tone === 'go') === (phase === 'take') && (tone === 'stop') === (phase === 'stop')), 'GO is green only in the take, STOP red only in the stop');
      // the panel is only painted again when something on it changes
      const same = (a, b) => [a.head, a.sub, a.tone, a.hot, a.bar, ...a.lines].join('|') === [b.head, b.sub, b.tone, b.hot, b.bar, ...b.lines].join('|');
      assert.ok(full.log.every((l, i) => !i || !same(l, full.log[i - 1])), 'a new picture only when something on the panel changes');
      const takes = full.session.state().takes.length;
      assert.ok(full.log.filter(l => l.phase === 'take').length <= takes * (S.BAR_STEPS + 2), 'at most BAR_STEPS + 1 pictures in a take');
   });

   await check('the ready screen: the word, one large line (what to do, or only what is different, in orange, with "其他动作照常"), at most 4 lines, "连捏两次开始倒计时" at the foot', () => {
      const ready = full.log.filter(l => l.phase === 'ready'), plan = S.buildPlan(3, true);
      assert.ok(ready.length >= 81);
      for (const l of ready) {
         const slot = plan[l.slot];
         assert.equal(l.head, slot.word);
         assert.equal(l.lines.at(-1), GO_LINE, 'always at the foot');
         assert.ok(l.lines.length <= 4 && l.lines.every(x => x.length <= 26));
         assert.ok(/^(示范|校准|测评) \d+\/\d+$|^(标准|偏差) \d+\.\d+( 手指| 手掌| 位置)?$|^阈值 \d\.\d\d$/.test(l.sub), l.sub);
         if (slot.block === 'reference') {
            assert.equal(l.tone, 'info');
            if (!l.lines.some(x => /^(追踪中断|没有检测|看到开始|已舍弃)/.test(x))) assert.deepEqual(l.lines.slice(0, -1), S.wrap(S.WORDS[slot.word].desc), 'a reference: the whole description');
         } else if (slot.ask === 'right') {
            assert.equal(l.tone, 'info'); assert.equal(l.hot, 0);
            if (slot.word === 'YES') assert.ok(l.rep || l.lines.some(x => /^只用(左|右)手$/.test(x)), 'the one hand is named: ' + l.lines);
            if (!l.rep) assert.equal(l.lines[0], '照示范做一遍');
         } else {
            assert.equal(l.tone, 'wrong'); assert.equal(l.hot, 1);
            assert.equal(l.lines[0], S.WORDS[slot.word].wrong[slot.ask], 'only what is different');
            assert.ok(l.lines[1].startsWith('其他动作照常'));
            if (slot.word === 'YES') assert.ok(/，用(左|右)手$/.test(l.lines[1]));
         }
      }
      // the examples of the spec
      const palm = ready.find(l => plan[l.slot].word === 'WANT' && plan[l.slot].ask === 'palm');
      assert.deepEqual([palm.lines[0], palm.lines[1], palm.tone, palm.hot], ['掌心朝下', '其他动作照常', 'wrong', 1]);
      const right = ready.find(l => plan[l.slot].block === 'scoring' && plan[l.slot].ask === 'right');
      assert.equal(right.lines[0], '照示范做一遍');
      // the first ready screen of each word loops the reference as blue hands (with the description): the first tuning take of each word, and no other ready screen
      const intro = ready.filter(l => l.rep);
      assert.deepEqual([...new Set(intro.map(l => l.slot))].sort((a, b) => a - b), [3, 9, 15]);
      for (const l of intro) assert.deepEqual(l.lines.slice(0, 2), S.wrap(S.WORDS[l.head].desc));
      assert.ok(ready.filter(l => !intro.includes(l)).every(l => !l.rep));
   });

   await check('the first ready screen of a word loops the word\'s reference as life-size blue hands, placed from the head now, at the speed it was made', () => {
      const run = runSession({ id: 'ir', seed: 3, author: { events: {} }, until: st => st.phase === 'ready' && st.slot.idx === 3 });
      const { session, A } = run, ref = session.state().takes.find(r => r.block === 'reference' && r.word === 'WANT'), body = J.bodyOf(A.head);
      const t0 = A.t, views = [];
      A.override = () => ({ left: IDLE_OPEN('left'), right: IDLE_OPEN('right') });
      for (let i = 0; i < 5 * 60; i++) { const tt = A.t, out = A.step(session); views.push({ u: tt - t0, v: out.view }); }
      assert.ok(views.every(x => x.v.phase === 'ready' && x.v.replay && x.v.replay.left.length === 25 && x.v.replay.right.length === 25), 'blue hands all the time, both hands of WANT');
      const at = u => views.find(x => x.u >= u).v.replay;
      for (const [u, k] of [[0.05, 1], [1.0, 30], [2.0, 60], [2.9, 87]]) {
         const rec = J.unpackJoints(ref.frames[k][1]);
         at(u).right.forEach((p, i) => nearVec(J.toBody(body, p), rec[i], 0.005, `u ${u} joint ${i}`));
      }
      assert.ok(v3.len(v3.sub(at(0.05).right[0], at(2.9).right[0])) > 0.15, 'it moves');
      assert.ok(v3.len(v3.sub(at(0.05).right[0], at(3.55).right[0])) < 0.01, 'and after the take and half a second of its last pose it starts again');
      // life size: about 19 cm from the wrist to the middle fingertip
      near(v3.len(v3.sub(at(0.05).right[14], at(0.05).right[0])), 0.19, 0.04);
      // placed from the head now: the head turned by 90 degrees (the author's head is not the one of the reference): the hands turn with it
      const turned = { o: [A.head.o[0] + 0.3, A.head.o[1], A.head.o[2]], d: [A.head.d[2], 0, -A.head.d[0]] }, nb = J.bodyOf(turned);
      const out = session.step({ t: A.t, head: turned, hands: { left: null, right: null } });
      const rec1 = J.unpackJoints(ref.frames[Math.floor(((A.t - t0) % S.LOOP_S) * 30 + 1e-9)][1]);
      out.view.replay.right.forEach((p, i) => nearVec(J.toBody(nb, p), rec1[i], 0.005, `turned joint ${i}`));
   });

   await check('the countdown: 3, 2, 1 over 3 s with "Get into the first pose", the reference\'s first pose as blue hands (none for a reference take); GO 3 s with a bar that empties and no blue hands; then STOP 0.8 s', () => {
      const views = [];
      const run = runSession({ id: 'cg', seed: 3, author: { events: {} }, until: st => st.phase === 'ready' && st.slot.idx === 6,
                               each: (out, st, A) => views.push({ t: A.t - A.dt, phase: out.view.phase, v: out.view, slot: st.slot && st.slot.idx }) });
      const { session } = run, state = session.state();
      const refWant = state.takes.find(r => r.block === 'reference' && r.word === 'WANT'), body = J.bodyOf(run.A.head);
      const of = (slot, phase) => views.filter(x => x.slot === slot && x.phase === phase);
      // the stop that follows the take of a slot (the slot has moved on by then), and the first view after it
      const stopOf = slot => { const i = views.indexOf(of(slot, 'take').at(-1)); const stop = []; for (let k = i + 1; views[k].phase === 'stop'; k++) stop.push(views[k]); return { stop, next: views[i + 1 + stop.length] }; };
      // slot 0 is a reference: no blue hands in its countdown; slot 4 is a wrong WANT take (fingerA): the author changes only what was asked, so the first pose is the reference's
      for (const slot of [0, 4]) {
         const cd = of(slot, 'countdown'), take = of(slot, 'take'), { stop, next } = stopOf(slot);
         near(cd.at(-1).t - cd[0].t, 3, 0.02, 'the countdown is 3 s'); near(take[0].t - cd[0].t, 3, 0.02, 'GO 3 s after it began');
         assert.deepEqual([...new Set(cd.map(x => x.v.head))], ['3', '2', '1']);
         assert.ok(cd.every(x => x.v.lines[0] === '请摆好起始手势' && x.v.tone === 'count'));
         assert.equal(cd.at(-1).v.lines[1], slot === 0 ? 'WANT' : S.WORDS.WANT.wrong.fingerA);
         assert.equal(cd.at(-1).v.hot, slot === 0 ? 0 : 1);
         if (slot === 0) assert.ok(cd.every(x => x.v.replay === null), 'a reference take has nothing to show');
         else {
            assert.ok(cd.every(x => x.v.replay && x.v.replay.left && x.v.replay.right), 'the blue hands all through the countdown');
            const first = J.unpackJoints(refWant.frames[0][0]), j0 = cd[0].v.replay.left, j1 = cd.at(-1).v.replay.left;
            j0.forEach((p, i) => nearVec(J.toBody(body, p), first[i], 1e-6, `the first pose, joint ${i}`));
            j1.forEach((p, i) => nearVec(p, j0[i], 1e-9, 'frozen'));
         }
         // GO: 3 s, a bar that empties, no blue hands
         near(stop[0].t - take[0].t, 3, 0.02, 'GO is 3 s');
         assert.ok(take.every(x => x.v.tone === 'go' && x.v.head === '开始' && x.v.replay === null && x.v.bar !== null), 'GO: green, no blue hands, a bar');
         const bars = take.map(x => x.v.bar);
         assert.equal(bars[0], 1); assert.ok(bars.at(-1) <= 1 / S.BAR_STEPS + 1e-9);
         assert.ok(bars.every((b, i) => !i || b <= bars[i - 1]), 'it only empties');
         assert.ok(new Set(bars).size >= S.BAR_STEPS - 1, `${new Set(bars).size} steps`);
         near(bars[Math.round(bars.length / 2)], 0.5, 0.06, 'half way: half left');
         // STOP: 0.8 s, then the next ready screen (the replay after a reference)
         near(next.t - stop[0].t, 0.8, 0.02); assert.equal(next.phase, slot === 0 ? 'replay' : 'ready');
         assert.ok(stop.every(x => x.v.replay === null && x.v.tone === 'stop'));
      }
   });

   await check('the replay of a reference: life-size blue hands from the head now, 2 key poses or more found, looping until a double pinch keeps it (or both fists redo it)', () => {
      const run = runSession({ id: 'rp', seed: 3, author: { events: {}, look: 1000 }, until: st => st.phase === 'replay' });
      const { session, A } = run;
      const views = [];
      for (let i = 0; i < 40 * 60; i++) { const t = A.t, out = A.step(session); views.push({ t, v: out.view }); }
      assert.ok(views.every(x => x.v.phase === 'replay'), 'a reference replay goes on and on (40 s) until it is answered');
      const t0 = views[0].t, at = u => views.find(x => x.t - t0 >= u).v.replay.right[0];
      const ref = session.state().takes[0], body = J.bodyOf(A.head), keys = session.state().refs.WANT.keys;
      assert.equal(keys, 2);
      const v0 = views[0].v;
      assert.deepEqual(v0.lines, [`${keys} 个关键姿势`, '蓝手正在回放你的动作', '连捏两次保留这次录制', '双拳举起一秒重录']);
      assert.equal(v0.sub, '示范 1/3');
      assert.equal(v0.replay.left.length, 25); assert.equal(v0.replay.right.length, 25);
      // the first replayed frame is the recorded first frame, at the place of the head (the head did not move: the same joints as the author's)
      const rec = J.unpackJoints(ref.frames[0][0]);
      v0.replay.left.forEach((p, i) => nearVec(J.toBody(body, p), rec[i], 1e-9));
      near(v3.len(v3.sub(v0.replay.right[14], v0.replay.right[0])), 0.19, 0.04);
      assert.ok(v3.len(v3.sub(at(2.4), at(0.1))) > 0.15, 'the hands are pulled in');
      assert.ok(v3.len(v3.sub(at(3.2), at(3.6))) > 0.15, 'and it starts again after half a second');
      for (const k of [1, 2, 7, 11]) near(v3.len(v3.sub(at(0.1 + k * 3.5), at(0.1))), 0, 1e-6, `loop ${k}`);
      // a reference of one hand: only that hand is drawn
      const yes = runSession({ id: 'rp2', seed: 3, author: { events: {} }, until: (st, o) => st.phase === 'replay' && st.slot.word === 'YES' });
      const out = yes.A.step(yes.session);
      assert.equal(out.view.replay.left, null); assert.equal(out.view.replay.right.length, 25);
      assert.equal(yes.session.state().refs.YES.keys, 5); assert.ok(out.view.lines[0] === '5 个关键姿势');
      // a double pinch keeps it (it does not redo it): the next reference is asked for, the first one stays
      const pinch = t0 => t => { const k = t - t0, h = { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') }; if ((k >= 0 && k < 0.2) || (k >= 0.35 && k < 0.55)) h.right = IDLE_PINCH('right'); return h; };
      A.override = pinch(A.t + 0.1);
      for (let i = 0; i < 90; i++) A.step(session);
      const kept = session.state();
      assert.equal(kept.phase, 'ready'); assert.equal(kept.slot.idx, 1); assert.equal(kept.takes.filter(r => r.discarded).length, 0); assert.ok(kept.refs.WANT);
   });

   await check('session: both strict fists held 1 s redo; fists held 0.9 s, one fist, relaxed fists, fists at the waist and the double pinch do not; and nothing is listened to in the countdown, the take or the stop', () => {
      const drive = (events, until) => runSession({ id: 'ft', seed: 3, author: { events: events || {} }, until });
      const fistsFor = (A, kind, secs, opts = {}) => {
         const t0 = A.t;
         A.override = (t) => t - t0 < secs ? { left: opts.one ? IDLE_OPEN('left') : FISTS('left', { kind, ...opts }), right: FISTS('right', { kind, ...opts }) } : { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') };
         return t0;
      };
      const base = () => drive({}, st => st.phase === 'ready' && st.slot.idx === 5);
      const play = (r, secs) => { for (let i = 0; i < secs * 60; i++) r.A.step(r.session); };
      for (const [what, kind, secs, opts, want] of [['0.9 s', 'strict', 0.9, {}, false], ['1.1 s', 'strict', 1.1, {}, true], ['one fist only', 'strict', 3, { one: true }, false],
                                                     ['relaxed fists (reach 0.065)', 'relaxed', 3, {}, false], ['fists at the waist', 'strict', 3, { y: -0.7 }, false],
                                                     ['fists a metre away', 'strict', 3, { z: -1.0 }, false]]) {
         const r = base(), n = r.session.state().takes.length;
         fistsFor(r.A, kind, secs, opts);
         play(r, secs + 0.5);
         const st = r.session.state();
         assert.equal(st.takes.filter(x => x.discarded).length, want ? 1 : 0, what);
         if (want) { assert.equal(st.slot.idx, 4, 'the take before is to be done again'); assert.equal(st.note, '已舍弃，请重做'); assert.equal(st.takes.length, n); }
         else assert.equal(st.slot.idx, 5);
      }
      // the time: not before REDO_S (a 1.0 s hold redoes it when the 1.0 s are up)
      { const r = base(), t0 = fistsFor(r.A, 'strict', 5); let when = null;
        for (let i = 0; i < 4 * 60 && when === null; i++) { r.A.step(r.session); if (r.session.state().takes.some(x => x.discarded)) when = r.A.t - t0; }
        assert.ok(when >= 1 - 1 / 60 && when < 1.05, `redone after ${when} s of fists`); }
      // the double pinch on a ready screen is GO, not a redo
      { const r = base(), t0 = r.A.t, p = t => { const k = t - (t0 + 1), h = { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') }; if ((k >= 0 && k < 0.2) || (k >= 0.35 && k < 0.55)) h.right = IDLE_PINCH('right'); return h; };
        r.A.override = p;
        const phases = []; for (let i = 0; i < 3 * 60; i++) { r.A.step(r.session); phases.push(r.session.state().phase); }
        assert.ok(phases.includes('countdown')); assert.equal(r.session.state().takes.filter(x => x.discarded).length, 0); assert.equal(r.session.state().slot.idx, 5); }
      // not listened to in the countdown, the take and the stop (fists held the whole time), and not on a ready screen whose last take is a reference
      { const r = base();
        r.A.override = null;
        while (r.session.state().phase === 'ready') r.A.step(r.session);                // the author's own double pinch: GO
        assert.equal(r.session.state().phase, 'countdown');
        const fists = () => ({ left: FISTS('left'), right: FISTS('right') });
        const seen = new Set();
        while (['countdown', 'take', 'stop'].includes(r.session.state().phase)) { r.A.override = fists; r.A.step(r.session); seen.add(r.session.state().phase); }
        assert.ok(seen.has('countdown') && seen.has('take') && seen.has('stop'));
        assert.equal(r.session.state().takes.filter(x => x.discarded).length, 0, 'nothing redone by fists in the countdown, the take or the stop');
        assert.equal(r.session.state().phase, 'ready'); }
      { const r = drive({}, st => st.phase === 'ready' && st.slot.idx === 3);
        fistsFor(r.A, 'strict', 4);
        play(r, 3);
        assert.equal(r.session.state().takes.filter(x => x.discarded).length, 0, 'the reference was answered in its replay: it cannot be redone from here');
        assert.equal(r.session.state().slot.idx, 3); }
      // in the replay of a reference: both fists redo it (the reference is gone, the same slot again); the double pinch keeps it
      { const r = drive({}, st => st.phase === 'replay');
        r.A.override = ((t0) => t => t - t0 < 1.5 ? { left: FISTS('left'), right: FISTS('right') } : { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') })(r.A.t + 0.6);
        play(r, 3);
        const st = r.session.state();
        assert.equal(st.phase, 'ready'); assert.equal(st.slot.idx, 0); assert.equal(st.refs.WANT, null); assert.equal(st.takes[0].discarded, true);
        assert.equal(st.note, '已舍弃，请重做'); }
   });

   await check('session: a double pinch starts it (one pinch does not) and takes a ready screen to GO; it is not listened to in the countdown, the take or the stop (a shadow detector sees it there)', async () => {
      const Gst = await load('js/scenes/walls/gestures.js');
      // one pinch in idle is no start
      const idle = S.createSession({ id: 'dp0', seed: 3 }), A0 = createAuthor(J, {});
      A0.override = t => { const k = t - (A0.t0 + 1), h = { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') }; if (k >= 0 && k < 0.2) h.right = IDLE_PINCH('right'); return h; };
      for (let i = 0; i < 600; i++) A0.step(idle);
      assert.equal(idle.state().phase, 'idle', 'one pinch is no start');
      // the double pinch hands from t0 on (an open hand first, for arming); the same frames go to a detector of their own
      const pinchFrom = t0 => t => {
         const k = t - t0, h = { left: IDLE_OPEN('left'), right: IDLE_OPEN('right') };
         if ((k >= 0 && k < 0.2) || (k >= 0.35 && k < 0.55)) h.right = IDLE_PINCH('right');
         return h;
      };
      const session = S.createSession({ id: 'dp', seed: 3 }), A = createAuthor(J, {});
      const shadow = Gst.createGestures();
      let seen = [];
      const spy = { state: () => session.state(), step: f => { if (shadow.step(f).some(e => e.type === 'doublePinch')) seen.push(session.state().phase); return session.step(f); } };
      // the author makes the references (a double pinch to start, to GO and to keep each); then the first tuning take is ours
      while (session.state().phase !== 'ready' || session.state().slot.idx !== 3) A.step(spy);
      assert.ok(seen.length >= 1 + 3 * 2 && seen.every(p => ['idle', 'ready', 'replay'].includes(p)), `the author's own: ${seen}`);
      seen = [];
      // a ready screen waits; the double pinch is GO
      A.override = () => ({ left: IDLE_OPEN('left'), right: IDLE_OPEN('right') });
      for (let i = 0; i < 20 * 60; i++) A.step(spy);
      assert.equal(session.state().phase, 'ready', 'nothing without it'); assert.deepEqual(seen, []);
      A.override = pinchFrom(A.t + 0.1);
      while (session.state().phase === 'ready') A.step(spy);
      assert.equal(session.state().phase, 'countdown'); assert.deepEqual(seen, ['ready']);
      // the next three phases: a double pinch made in each is seen by the detector there, and changes nothing (the take is a bad one: it does not matter)
      for (const phase of ['countdown', 'take', 'stop']) {
         while (session.state().phase !== phase) { A.override = pinchFrom(1e9); A.step(spy); }
         const was = session.state().takes.length, from = seen.length;
         A.override = pinchFrom(A.t + (phase === 'stop' ? 0 : 0.3));
         while (session.state().phase === phase) A.step(spy);
         assert.ok(seen.slice(from).includes(phase), `${phase}: the double pinch was made while the session was in it (seen in ${seen.slice(from)})`);
         assert.equal(session.state().takes.filter(r => r.discarded).length, 0, `${phase}: nothing was thrown away`);
         assert.ok(session.state().takes.length >= was);
      }
      assert.equal(session.state().phase, 'ready'); assert.equal(session.state().slot.idx, 4, 'the take was taken, the next one is asked for');
      // a double pinch in the first half second of a ready screen is not listened to (the hands are still in the last pose of the take)
      A.override = pinchFrom(A.t - 0.2);
      for (let i = 0; i < 40; i++) A.step(spy);
      assert.equal(session.state().phase, 'ready', 'too soon after the screen came');
   });

   await check('the session does what is asked of it with frames at any rate: 20, 72 and 120 a second all give a take of 90 frames', () => {
      for (const dt of [1 / 20, 1 / 72, 1 / 120]) {
         const run = runSession({ id: 'fr', seed: 3, author: { dt, events: {} }, until: st => st.takes.length === 1 });
         const take = run.session.state().takes[0];
         assert.equal(take.frames.length, 90, `dt ${dt}`); assert.equal(take.lost, false);
         assert.equal(take.frames.filter(f => f[0] && f[1]).length, 90);
      }
   });

   await check('a take is lost under 70% of the frames and not lost at 70% or more; for a one-handed word only its hand counts', () => {
      // WANT is the first reference: the first n of its 90 frames have no hands in view
      for (const [n, lost] of [[26, false], [27, false], [28, true], [40, true]]) {
         const session = S.createSession({ id: 'ln', seed: 3 }), A = createAuthor(J, { events: {} });
         let go = null;
         for (let i = 0; i < 20000 && session.state().takes.length < 1; i++) {
            const st = session.state();
            if (st.phase === 'take' && go === null) go = A.t;
            A.override = st.phase === 'take' && A.t - go < (n - 0.5) / 30 ? () => ({ left: null, right: null }) : null;
            A.step(session);
         }
         const r = session.state().takes[0];
         assert.equal(r.lost, lost, `${n} of 90 frames without hands: tracked ${r.tracked.left}`);
         near(r.tracked.left, (90 - n) / 90, 0.001);
      }
      // YES: the resting hand may be out of view all the time; the working one may not
      const session = S.createSession({ id: 'ln', seed: 3 }), A = createAuthor(J, { events: {} });
      for (let i = 0; i < 40000 && session.state().takes.length < 2; i++) {
         A.override = session.state().slot && session.state().slot.word === 'YES' ? () => { const h = A.hands(session.state()); h.left = null; return h; } : null;
         A.step(session);
      }
      const yes = session.state().takes[1];
      assert.deepEqual([yes.word, yes.lost, yes.needed], ['YES', false, ['right']]);
      // a page that stood still for 1.5 s in the middle of a take: the 1.3 s before the next frame was not seen, so the take is lost (a shorter stall is no harm)
      const stall = S.createSession({ id: 'ls', seed: 3 }), B = createAuthor(J, { events: {} });
      let jumped = false, goAt = null;
      for (let i = 0; i < 20000 && stall.state().takes.length < 1; i++) {
         if (stall.state().phase === 'take' && goAt === null) goAt = B.t;
         if (goAt !== null && !jumped && B.t - goAt > 1) { B.t += 1.5; jumped = true; }
         B.step(stall);
      }
      const held = stall.state().takes[0];
      assert.ok(jumped && held.lost, `a stalled page loses the take (tracked ${held.tracked.left})`);
      near(held.tracked.left, 52 / 90, 0.03);
      // a countdown cut by such a stall starts over
      const cd = S.createSession({ id: 'lc', seed: 3 }), C = createAuthor(J, { events: {} });
      let cutAt = null, takeAt = null;
      for (let i = 0; i < 4000 && takeAt === null; i++) {
         if (cd.state().phase === 'countdown' && cutAt === null) { C.t += 1.0; cutAt = C.t; }
         C.step(cd);
         if (cd.state().phase === 'take') takeAt = C.t;
      }
      assert.ok(cutAt !== null && takeAt - cutAt >= 3 - 0.05, `GO came ${takeAt - cutAt} s after the stall: a countdown from the start`);
   });

   await check('a one-handed word uses the hand whose wrist is higher in the reference, and attempts are judged on that hand', () => {
      for (const hand of ['left', 'right']) {
         const run = runSession({ id: 'hh', seed: 3, author: { events: {}, yesHand: hand }, until: st => st.phase === 'ready' && st.slot.block === 'tuning' && st.slot.word === 'WANT' && st.slot.no === 3 });
         assert.deepEqual(run.session.state().refs.YES.hands, [hand]);
         assert.deepEqual(run.session.state().takes.find(r => r.word === 'YES').needed, [hand]);
      }
      // the ready screen says which hand
      const run = runSession({ id: 'hh', seed: 3, author: { events: {}, yesHand: 'left' }, until: st => st.phase === 'ready' && st.slot.idx === 11 });
      assert.ok(run.log.some(l => l.head === 'YES' && l.lines.some(x => /^只用左手$/.test(x))), 'a right take of YES names the hand');
      assert.ok(run.log.some(l => l.head === 'YES' && l.lines.some(x => /^其他动作照常，用左手$/.test(x))), 'and so does a wrong one');
      // both hands up: the higher one wins (the author's resting hand is moved above the working one)
      const session = S.createSession({ id: 'hh2', seed: 3 }), A = createAuthor(J, { events: {} });
      for (let i = 0; i < 40000 && session.state().takes.length < 2; i++) {
         A.override = session.state().slot && session.state().slot.word === 'YES' ? () => { const h = A.hands(session.state()); h.left = makeHand({ side: 'left', curl: [1, 1, 1, 1], thumb: 0, N: FWD, D: UP, wrist: [-0.15, -0.05, -0.35] }); return h; } : null;
         A.step(session);
      }
      assert.deepEqual(session.state().takes[1].needed, ['left'], 'the left wrist is higher');
   });

   await check('session: a start from saved references skips step 1, waits for them, copies them into its own files, and falls back when they are missing or broken', () => {
      const file = JSON.parse(JSON.stringify(full.saves.find(w => w.key === 'runs/handtest/refs').value));
      // the request is out: a double pinch does not start it until the answer comes
      const run = runSession({
         id: 'sv', seed: 5, savedRefs: true, author: { events: {} },
         before: (session, A, n) => { if (n === 600) assert.equal(session.state().phase, 'idle', 'still waiting for the file'); if (n === 600) session.giveRefs(file); },
      });
      const st = run.session.state();
      assert.equal(st.saved, 'ok'); assert.equal(st.phase, 'done');
      assert.equal(st.plan.length, 78); assert.equal(st.takes.length, 78 + 3);
      assert.deepEqual(st.takes.slice(0, 3).map(r => [r.n, r.block, r.word, r.fromSaved]), [[1, 'reference', 'WANT', true], [2, 'reference', 'YES', true], [3, 'reference', 'PLAY', true]]);
      assert.ok(!st.takes.slice(3).some(r => r.block === 'reference'));
      assert.deepEqual(st.takes[0].frames, file.refs.WANT.frames);
      assert.deepEqual(st.refs.WANT.keys, full.session.state().refs.WANT.keys);
      assert.equal(run.saves.filter(w => w.key === 'runs/handtest/refs').length, 0, 'the saved references are not written again');
      assert.ok(run.saves.some(w => w.key === 'runs/handtest/sv-001' && w.value.fromSaved === true), 'they are in the session\'s own files');
      assert.ok(run.log.some(l => l.phase === 'idle' && l.lines[0] === '正在读取示范'));
      assert.ok(run.log.some(l => l.phase === 'idle' && l.lines[0] === '已加载示范'));
      assert.ok(run.log.find(l => l.phase === 'ready').sub.startsWith('校准 1/18'), 'the first take is a tuning take');
      assert.equal(valid(st.takes).length, 81);
      // the report needs nothing but the session's files
      const rep = R.report(st.takes.map(r => JSON.parse(JSON.stringify({ ...r, score: Number.isFinite(r.score) ? r.score : null }))), { result: JSON.parse(JSON.stringify(st.result)), session: 'sv' });
      return rep.then(x => assert.equal(x.matches, true, x.text));
   });

   await check('session: references that never come, come as nothing, or are broken, give a session that records them itself', () => {
      for (const give of [null, { refs: {} }, { refs: { WANT: {}, YES: {}, PLAY: {} } }, 'text', undefined]) {
         const run = runSession({ id: 'sn', seed: 5, savedRefs: true, author: { events: {} }, until: st => st.phase === 'ready', before: (s, A, n) => { if (n === 100) s.giveRefs(give); } });
         const st = run.session.state();
         assert.equal(st.saved, 'none'); assert.equal(st.plan.length, 81); assert.equal(st.slot.block, 'reference');
         assert.ok(run.log.some(l => l.lines[0] === '没有找到已保存的示范'));
      }
      // one more give after the answer is ignored; giving without having asked is ignored
      const s = S.createSession({ id: 'x', savedRefs: true });
      s.giveRefs(null); s.giveRefs(JSON.parse(JSON.stringify(full.saves.find(w => w.key === 'runs/handtest/refs').value)));
      assert.equal(s.state().saved, 'none');
      const t = S.createSession({ id: 'x' });
      t.giveRefs(JSON.parse(JSON.stringify(full.saves.find(w => w.key === 'runs/handtest/refs').value)));
      assert.equal(t.state().saved, null);
      // saved references in which a word's hands hardly moved (fewer than 2 key poses: the files of the first run) are not used either
      const still = JSON.parse(JSON.stringify(full.saves.find(w => w.key === 'runs/handtest/refs').value));
      still.refs.WANT.frames = still.refs.WANT.frames.map(() => still.refs.WANT.frames[0]);
      const u = S.createSession({ id: 'x', savedRefs: true });
      u.giveRefs(still);
      assert.equal(u.state().saved, 'none');
      const good = S.createSession({ id: 'x', savedRefs: true });
      good.giveRefs(JSON.parse(JSON.stringify(full.saves.find(w => w.key === 'runs/handtest/refs').value)));
      assert.equal(good.state().saved, 'ok');
   });

   await check('the session never gets stuck: junk frames, no head in the countdown (it waits, then counts again), a refused take, a lost take, and then it goes on', () => {
      const session = S.createSession({ id: 'st', seed: 3 }), A = createAuthor(J, { events: {} });
      let t = 100;
      const junk = [{ t, head: null, hands: {} }, { t, head: { o: [NaN, 0, 0], d: [0, 0, -1] }, hands: { left: { joints: [] }, right: { joints: Array.from({ length: 25 }, () => [NaN, NaN, NaN]) } } },
                    { t, head: { o: [0, 1.6, 0], d: [0, 1, 0] }, hands: { left: null, right: null } }, { t, head: undefined, hands: undefined }];
      for (const f of junk) { f.t = t; t += 0.01; assert.doesNotThrow(() => session.step(f)); }
      assert.equal(session.state().phase, 'idle');
      // from here the author, from a later time, to the first countdown
      A.t = t + 1; A.t0 = A.t;
      let guard = 0;
      while (session.state().phase !== 'countdown' && guard++ < 5000) A.step(session);
      assert.equal(session.state().phase, 'countdown');
      // the head disappears from half a second into it until 5 s: the 3 s are up, it waits ("Look ahead"); the head comes back: it counts again and goes on
      const t0 = A.t, states = [];
      let waited = null;
      for (let i = 0; i < 12 * 60; i++) {
         const st = session.state(), h = A.hands(st), u = A.t - t0;
         const out = session.step({ t: A.t, head: u > 0.5 && u < 5 ? null : A.head, hands: { left: { joints: h.left.map(q => J.fromBody(A.body, q)) }, right: { joints: h.right.map(q => J.fromBody(A.body, q)) } } });
         A.t += A.dt;
         states.push(session.state().phase + (session.state().cdWait ? '*' : ''));
         if (u > 4 && u < 4.5 && waited === null) waited = out.view.lines.slice();
      }
      assert.deepEqual(waited, ['请平视前方']);
      const seq = states.filter((x, i) => !i || x !== states[i - 1]).join(' ');
      assert.ok(/^countdown countdown\* countdown take stop replay/.test(seq), seq);
   });

   await check('a lost reference is recorded again without a replay; fists in the replay record it again', () => {
      const run = runSession({ id: 'lr', seed: 3, author: { events: { loseTake: 1 } }, until: st => st.phase === 'replay' });
      const st = run.session.state();
      assert.equal(st.takes[0].lost, true); assert.equal(st.takes[1].lost, false);
      assert.equal(st.slot.idx, 0, 'the first reference again');
      assert.ok(run.log.filter(l => l.phase === 'ready' && l.sub === '示范 1/3').length >= 2);
      assert.ok(run.log.some(l => l.phase === 'ready' && l.lines.includes('追踪中断，请重做')));
      assert.equal(run.log.filter(l => l.phase === 'replay').length > 0, true);
      // both fists during the replay record the reference again
      const again = runSession({ id: 'lr2', seed: 3, author: { events: { redoRef: [0] } }, until: st => st.takes.length === 2 && st.phase === 'replay' });
      const s2 = again.session.state();
      assert.equal(s2.takes[0].discarded, true); assert.equal(s2.takes[1].discarded, false);
      assert.equal(s2.takes[1].slot, 0);
      assert.equal(s2.refs.WANT.n, 2, 'the second take is the reference now');
      assert.equal(again.saves.filter(w => w.key === 'runs/handtest/refs').length, 0);
   });

   console.log(`${passed} handtest checks passed.`);
   if (failed.length) { console.log(`${failed.length} FAILED:\n - ` + failed.join('\n - ')); process.exit(1); }
})().catch(err => { console.error(err); process.exit(1); });
