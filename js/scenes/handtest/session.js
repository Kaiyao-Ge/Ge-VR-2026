// The session of the hand test (throwaway spike; spec: doc/final-hands-test.md). Pure: a state machine that is given one frame at a time and says what
// to show and what to save. It has no clock of its own (every time is the `t` of a frame), no Math.random (the shuffle takes a seed) and no Clay.
//
//   const session = createSession({ id, seed, savedRefs })      id: the session's name (the keys of the saved files); savedRefs: true when the session is to
//                                                                start from the saved references, which are then handed over with giveRefs()
//   const out = session.step({ t, head: { o, d } | null, hands: { left, right } })      a hand being { joints: [25 x [x, y, z]] } or null (walls.js frames)
//   out.view   what the panel says: { phase, tone, head, sub, lines, sig, panel, replay }
//              tone 'info' | 'wait' | 'wrong' | 'count' | 'go' | 'stop' | 'done'; `sig` changes when what is written or its tone does (so a canvas is repainted
//              only then); panel the fixed place of the panel { c: [x, y, z], f: [fx, fz] } (centre, and the heading it faces back along) or null before there is a
//              head; replay the blue hands to draw now, { left, right }, each 25 world positions or null, or null
//   out.save   what to write: [{ key, value }], keys under runs/handtest/
//
// Phases: idle (a double pinch starts) -> ready (one take's screen: nothing moves on until a double pinch = GO; both fists up for 1 s redo the last take)
// -> countdown (3 s, the reference's first pose as blue hands; hands missing at its end: it waits and starts again) -> take (GO, 3 s, a bar) -> stop
// (0.8 s) -> ready of the next take; after a reference take replay (the take as blue hands, looping until a double pinch keeps it or both fists redo it)
// instead, unless the hands hardly moved (fewer than 2 key poses: the take is refused and made again); after the last take done (the table).
// A double pinch is listened to in idle, ready and replay only, the fists in ready and replay only; never in the countdown, the take or the stop.
import { createGestures, handSpread, fistReach } from '../walls/gestures.js';
import { HAND_MIN_SPREAD, FIST_STRICT_R, REALIGN_FACE_R, REALIGN_BELOW_HEAD } from '../walls/config.js';
import { TOL, HANDS, FPS, FINGER_NAMES, okJoints, bodyOf, toBody, fromBody, packJoints, unpackJoints, unpackFrames, keyPoses, scoreAttempt, chooseScale } from './judge.js';

export const COUNTDOWN_S = 3;
export const TAKE_S = 3;
export const STOP_S = 0.8;
export const LOOP_S = 3.5;             // a reference as blue hands (the replay, the first ready screen of a word): the take, then half a second of its last pose, again
export const REDO_S = 1;               // both strict fists raised in front of the face, held this long, redo the last take (walls' REALIGN_S is 1.5)
export const READY_GUARD_S = 0.5;      // a double pinch in the first half second of a ready screen or a replay is not listened to (the hands are still in the last pose)
export const MIN_KEY_POSES = 2;        // a reference with fewer key poses (the hands hardly moved) is refused
export const BAR_STEPS = 40;           // the GO bar is repainted in this many steps
export const TAKE_FRAMES = TAKE_S * FPS;
export const LOST_BELOW = 0.7;         // a take in which a needed hand was seen in fewer of the frames than this is lost
export const GAP_S = 0.2;              // a stretch of a take more than this long before the frame in hand has no frame: it was not seen (hands null)
export const STALL_S = 0.5;            // frames this far apart in the countdown (a page that stood still: the headset was taken off) start it over
export const PANEL_DIST = 1.2;         // the panel: this far in front of the head ...
export const PANEL_RISE = 0.22;        // ... and this far above it
export const COLS = 26;                // characters in a line of the panel (60 px type on the 1024 px canvas)
export const MAX_LINES = 4;            // lines of text under the heading
export const PASS_AT = 9;              // of 10
const EPS = 1e-9;

export const WORD_ORDER = ['WANT', 'YES', 'PLAY'];
// The words: how many hands, the one-line description of the sign (the reference's ready screen, the first ready screen of the word: two lines, so that the
// hint to redo and the foot fit under it) and, for each wrong kind, the short line of what is different (the table of the spec), 26 characters at most.
export const WORDS = {
   WANT: {
      hands: 2, desc: '双手张开，掌心向上\n向胸前拉，同时弯曲手指',
      wrong: { fingerA: '手指始终伸直', fingerB: '右手手指保持伸直', palm: '掌心朝下', placeA: '向右移 25 厘米', placeB: '向上移 25 厘米' },
   },
   YES: {
      hands: 1, desc: '单手握拳，掌心朝前\n像点头一样压腕两次',
      wrong: { fingerA: '伸出小指', fingerB: '张开手，手指伸直', palm: '掌心朝向自己', placeA: '向旁边移 25 厘米', placeB: '向下移 25 厘米' },
   },
   PLAY: {
      hands: 2, desc: '伸出拇指和小指，掌心向内\n手腕向外转再转回，做两次',
      wrong: { fingerA: '两手小指都弯曲', fingerB: '食指也伸直', palm: '掌心朝前', placeA: '向右移 25 厘米', placeB: '向上移 25 厘米' },
   },
};
// What the judge has to name for each kind of mistake (the measure; and the hand or the finger where the table says which).
export const EXPECT = {
   WANT: { fingerA: { measure: 'finger' }, fingerB: { measure: 'finger', hand: 'right' }, palm: { measure: 'palm' }, placeA: { measure: 'place' }, placeB: { measure: 'place' } },
   YES: { fingerA: { measure: 'finger', finger: 4 }, fingerB: { measure: 'finger' }, palm: { measure: 'palm' }, placeA: { measure: 'place' }, placeB: { measure: 'place' } },
   PLAY: { fingerA: { measure: 'finger', finger: 4 }, fingerB: { measure: 'finger', finger: 1 }, palm: { measure: 'palm' }, placeA: { measure: 'place' }, placeB: { measure: 'place' } },
};
export const TUNING_KINDS = ['right', 'fingerA', 'right', 'palm', 'right', 'placeA'];    // per word: 3 right, 3 wrong (finger a, palm, place a)
export const SCORING_KINDS = [...Array(10).fill('right'), 'fingerA', 'fingerA', 'fingerB', 'fingerB', 'palm', 'palm', 'palm', 'placeA', 'placeA', 'placeB'];

// ---- the plan ---------------------------------------------------------------------------------------------------------------------
const mulberry32 = seed => () => {
   seed = (seed + 0x6D2B79F5) | 0;
   let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
   t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
   return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const shuffled = (list, rnd) => {
   const a = list.slice();
   for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
   return a;
};
// The takes of a session in order: the 3 references (unless they come saved), the 18 tuning takes, the 60 scoring takes (each word's 20 shuffled).
export const buildPlan = (seed = 1, withRefs = true) => {
   const rnd = mulberry32(seed), slots = [];
   if (withRefs) WORD_ORDER.forEach(word => slots.push({ block: 'reference', word, ask: 'right' }));
   WORD_ORDER.forEach(word => TUNING_KINDS.forEach(ask => slots.push({ block: 'tuning', word, ask })));
   WORD_ORDER.forEach(word => shuffled(SCORING_KINDS, rnd).forEach(ask => slots.push({ block: 'scoring', word, ask })));
   for (const block of ['reference', 'tuning', 'scoring']) {
      const mine = slots.filter(s => s.block === block);
      mine.forEach((s, i) => { s.no = i + 1; s.of = mine.length; });
   }
   slots.forEach((s, i) => { s.idx = i; });
   return slots;
};

// ---- naming and the table ---------------------------------------------------------------------------------------------------------
// Does what the judge named fit the kind of mistake that was asked for?
export const namedRight = (word, ask, named) => {
   const want = EXPECT[word] && EXPECT[word][ask];
   if (!want || !named || named.measure !== want.measure) return false;
   if (want.hand && named.hand !== want.hand) return false;
   if (want.finger !== undefined && named.finger !== want.finger) return false;
   return true;
};
// What the judge named, as words: "fingers (right little)", "palm (left facing)", "place (right)", "no hand".
export const namedText = named => {
   if (!named) return '-';
   if (named.measure === 'finger') return `fingers (${named.hand} ${FINGER_NAMES[named.finger]})`;
   if (named.measure === 'palm') return `palm (${named.hand} ${named.part})`;
   if (named.measure === 'place') return `place (${named.hand})`;
   return named.measure === 'missing' ? `no ${named.hand} hand` : named.measure;
};

// The scale from the tuning takes: items [{ ask, score }].
export const scaleOf = items => chooseScale(items.filter(i => i.ask === 'right').map(i => i.score), items.filter(i => i.ask !== 'right').map(i => i.score));

// The table of the result, from the scored takes of the scoring block ([{ word, ask, score, named }]), the scale and the lost takes of each word.
// A word passes with at least PASS_AT right attempts accepted and at least PASS_AT wrong ones refused.
export const tabulate = (items, scale, lost = {}) => {
   const rows = WORD_ORDER.map(word => {
      const mine = items.filter(i => i.word === word), right = mine.filter(i => i.ask === 'right'), wrong = mine.filter(i => i.ask !== 'right');
      const accepted = right.filter(i => i.score <= scale).length, refused = wrong.filter(i => !(i.score <= scale)).length;
      return { word, right: { n: right.length, accepted }, wrong: { n: wrong.length, refused, named: wrong.filter(i => namedRight(word, i.ask, i.named)).length },
               lost: lost[word] || 0, pass: accepted >= PASS_AT && refused >= PASS_AT };
   });
   return { scale, rows, pass: rows.every(r => r.pass), lost: rows.reduce((s, r) => s + r.lost, 0) };
};
const lostOf = records => { const lost = {}; for (const r of records) if (r.lost) lost[r.word] = (lost[r.word] || 0) + 1; return lost; };

// Everything again from the saved takes of one session (all its records, in any order), with the given tolerances and, if wanted, another scale:
// { refs: { word: key poses }, scale, scored: [{ n, word, block, ask, score, named, accepted, namedRight }], table }. Lost and thrown-away takes are left out
// (the lost ones are counted). The last reference of a word is the one in use.
export const rescore = (records, tol = TOL, scaleOverride = null) => {
   const sorted = records.slice().sort((a, b) => a.n - b.n), valid = sorted.filter(r => !r.lost && !r.discarded);
   const refs = {}, refRec = {};
   for (const r of valid) if (r.block === 'reference') refRec[r.word] = r;
   for (const word of WORD_ORDER) if (refRec[word]) refs[word] = { hands: refRec[word].needed, poses: keyPoses(unpackFrames(refRec[word].frames), refRec[word].needed, tol) };
   const scored = valid.filter(r => r.block !== 'reference' && refs[r.word]).map(r => {
      const res = scoreAttempt(refs[r.word].poses, unpackFrames(r.frames), refs[r.word].hands, tol);
      return { n: r.n, word: r.word, block: r.block, ask: r.ask, score: res.score, named: res.named };
   });
   const scale = scaleOverride !== null ? scaleOverride : scaleOf(scored.filter(s => s.block === 'tuning'));
   scored.forEach(s => { s.accepted = s.score <= scale; s.namedRight = s.ask !== 'right' ? namedRight(s.word, s.ask, s.named) : null; });
   return { refs, scale, scored, table: tabulate(scored.filter(s => s.block === 'scoring'), scale, lostOf(sorted)) };
};

// ---- the panel's words ---------------------------------------------------------------------------------------------------------------
// Chinese instructions have explicit line breaks at phrase boundaries.
export const wrap = text => text.split('\n');
const mm = x => Math.round(x * 1000) / 1000;
const r4 = x => Math.round(x * 10000) / 10000;
const score2 = x => Number.isFinite(x) ? (x < 10 ? x.toFixed(2) : x.toFixed(1)) : '无';

// A hand that can be used: 25 finite joints spread like a hand (the same test as the gestures: a hand that is not tracked has them all at one point).
const usable = h => !!h && okJoints(h.joints) && !(handSpread(h.joints) < HAND_MIN_SPREAD);
const placePanel = body => ({ c: [body.o[0] + body.f[0] * PANEL_DIST, body.o[1] + PANEL_RISE, body.o[2] + body.f[1] * PANEL_DIST], f: [body.f[0], body.f[1]] });
// A record as it is written: the scores as numbers (null where there is none or it is infinite: JSON has no infinity).
const saveOf = r => ({ ...r, score: Number.isFinite(r.score) ? r.score : null, named: r.named ? { ...r.named, e: Number.isFinite(r.named.e) ? r.named.e : null } : null });
const keyOf = (id, n) => `runs/handtest/${id}-${String(n).padStart(3, '0')}`;
// Is this (loaded) file a set of references that can be used (hands that moved: a reference with too few key poses is not offered either)?
const goodRefs = file => {
   if (!file || typeof file !== 'object' || !file.refs) return false;
   const packed = p => p === null || (Array.isArray(p) && p.length === 75 && p.every(Number.isFinite));
   return WORD_ORDER.every(w => {
      const r = file.refs[w];
      return r && Array.isArray(r.needed) && r.needed.length >= 1 && r.needed.every(h => HANDS.includes(h)) && Array.isArray(r.frames) && r.frames.length >= 10 &&
         r.frames.every(f => Array.isArray(f) && f.length === 2 && packed(f[0]) && packed(f[1])) && r.needed.every(h => r.frames.some(f => f[HANDS.indexOf(h)])) &&
         keyPoses(unpackFrames(r.frames), r.needed, TOL).length >= MIN_KEY_POSES;
   });
};
// The palm centre as gestures.js has it: the mean of the wrist and the four finger knuckles.
const palmOf = J => [0, 1, 2].map(k => (J[0][k] + [6, 11, 16, 21].reduce((sum, i) => sum + J[i][k], 0)) / 5);
// A strict fist, raised in front of the face (walls' sign to start over: app.js strictFistRaised): all fingertips within FIST_STRICT_R of the palm centre, the palm
// centre within REALIGN_FACE_R of the head and not more than REALIGN_BELOW_HEAD below it. Joints and head are in the frame's own (model) frame.
const strictFistRaised = (h, head) => {
   if (!usable(h) || !head || !Array.isArray(head.o) || !head.o.every(Number.isFinite)) return false;
   if (!(fistReach(h.joints) < FIST_STRICT_R)) return false;
   const p = palmOf(h.joints), o = head.o;
   return Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2]) <= REALIGN_FACE_R && p[1] > o[1] - REALIGN_BELOW_HEAD;
};

const PLAN_FULL = buildPlan(1, true).length, PLAN_SAVED = buildPlan(1, false).length;      // 81 takes; 78 when the references come saved

export const createSession = (opts = {}) => {
   const id = opts.id || 'session', seed = opts.seed === undefined ? 1 : opts.seed;
   const gestures = createGestures();
   let saved = opts.savedRefs ? 'wait' : null, savedFile = null;       // null: not asked; 'wait': the file is on its way; 'ok'; 'none'
   const S = {
      phase: 'idle', plan: [], cur: 0, takes: [], refs: {}, n: 0, panel: null, lastBody: null,
      since: 0, cdAt: 0, cdWait: false, stopAt: 0, after: null, rec: null, replay: null, last: null, note: null, resultLine: null,
      frozen: null, frozenAt: null, result: null, lastT: null, fistSince: null,
   };

   // ---- what a slot needs --------------------------------------------------------------------------------------------------------------
   const handsFor = slot => slot.block === 'reference' ? (WORDS[slot.word].hands === 2 ? HANDS.slice() : 'any') : S.refs[slot.word].hands;
   const tunedScale = () => scaleOf(S.takes.filter(r => r.block === 'tuning' && !r.lost && !r.discarded));
   // The last take can be redone from the ready screen unless it was a reference (that is answered in its replay).
   const canRedo = () => !!S.last && !S.last.discarded && S.last.block !== 'reference';
   // The first ready screen of a word, after its reference: the first tuning take, until one has been made.
   const intro = slot => slot.block === 'tuning' && !S.takes.some(r => r.block === 'tuning' && r.word === slot.word && !r.lost && !r.discarded);
   const counter = slot => `${{ reference: '示范', tuning: '校准', scoring: '测评' }[slot.block]} ${slot.no}/${slot.of}`;

   // ---- the blue hands -----------------------------------------------------------------------------------------------------------------
   // Frame k of a reference, placed in the body frame `body` (the head now: where the judge will put the take's own body frame at GO).
   const blueFrame = (ref, k, body) => {
      const out = { left: null, right: null };
      for (const h of ref.hands) {
         const flat = ref.rec.frames[Math.min(k, ref.rec.frames.length - 1)][HANDS.indexOf(h)];
         if (flat) out[h] = unpackJoints(flat).map(q => fromBody(body, q));
      }
      return out;
   };
   // The first frame in which every hand of the reference is tracked (the first pose, held before GO).
   const firstPose = ref => {
      if (ref.first === undefined) { ref.first = ref.rec.frames.findIndex(f => ref.hands.every(h => f[HANDS.indexOf(h)])); if (ref.first < 0) ref.first = 0; }
      return ref.first;
   };
   const loopFrame = (t, t0) => Math.floor(((t - t0) % LOOP_S) * FPS + EPS);

   // ---- the views ----------------------------------------------------------------------------------------------------------------------
   // hot: how many of the first lines are drawn in the accent colour; bar: the part of GO that is left (1 to 0), in BAR_STEPS steps.
   const V = (tone, head, sub, lines, extra = {}) => {
      const v = { phase: S.phase, tone, head, sub, lines, hot: 0, bar: null, replay: null, panel: S.panel, ...extra };
      v.sig = [tone, head, sub, v.hot, v.bar, ...lines].join('|');
      return v;
   };
   const waitText = (slot, body, up) => {
      if (!body) return '请平视前方';
      const need = handsFor(slot);
      if (need === 'any') return '请把手举到胸前';
      const missing = need.filter(h => !up(h));
      return missing.length === 2 ? '请把双手举到胸前' : `请把${missing[0]==='left'?'左手':'右手'}举到胸前`;
   };
   const wrongLine = slot => WORDS[slot.word].wrong[slot.ask];
   const render = (t, body, up) => {
      const slot = S.plan[S.cur], at = body || S.lastBody;
      switch (S.phase) {
         case 'idle': {
            const lines = saved === 'wait' ? ['正在读取示范']
               : saved === 'ok' ? ['已加载示范', '拇指和食指连捏两次开始']
               : saved === 'none' ? ['没有找到已保存的示范', '请先录制示范', '拇指和食指连捏两次开始']
               : ['拇指和食指连捏两次开始', '开始后，提示板会固定在这里'];
            return V(saved === 'wait' ? 'wait' : 'info', '手势测试', `${saved === 'ok' ? PLAN_SAVED : PLAN_FULL} 次`, lines);
         }
         case 'ready': {
            const w = WORDS[slot.word], ref = slot.block === 'reference', right = ref || slot.ask === 'right';
            const hand = !ref && w.hands === 1 ? S.refs[slot.word].hands[0] : null;
            const lines = [];
            let hot = 0, blue = null;
            if (ref) lines.push(...wrap(S.note || w.desc));
            else if (intro(slot) && !S.note) { lines.push(...wrap(w.desc)); blue = S.refs[slot.word]; }
            else {
               if (right) lines.push('照示范做一遍', ...(hand ? [`只用${hand==='left'?'左手':'右手'}`] : []));
               else { lines.push(wrongLine(slot), hand ? `其他动作照常，用${hand==='left'?'左手':'右手'}` : '其他动作照常'); hot = 1; }
               if (S.note) lines.push(...wrap(S.note));
               if (intro(slot)) blue = S.refs[slot.word];
            }
            if (canRedo()) lines.push('双拳举起一秒，重做上次动作');
            lines.push('连捏两次开始倒计时');
            const v = V(right ? 'info' : 'wrong', slot.word, S.resultLine || counter(slot), lines, { hot });
            if (blue && at) v.replay = blueFrame(blue, loopFrame(t, S.since), at);
            return v;
         }
         case 'countdown': {
            const ref = slot.block === 'reference', first = ref ? null : S.refs[slot.word];
            const v = S.cdWait ? V('wait', '请稍等', '', [waitText(slot, body, up)])
               : V('count', String(Math.ceil(COUNTDOWN_S - (t - S.cdAt) - EPS)), '', ['请摆好起始手势', ref || slot.ask === 'right' ? slot.word : wrongLine(slot)], { hot: ref || slot.ask === 'right' ? 0 : 1 });
            if (first && at) v.replay = blueFrame(first, firstPose(first), at);
            return v;
         }
         case 'take': {
            const left = Math.max(0, TAKE_S - (t - S.rec.t0));
            const bar = Math.round(Math.min(1, left / TAKE_S) * BAR_STEPS) / BAR_STEPS;
            return V('go', '开始', '', [slot.block === 'reference' || slot.ask === 'right' ? slot.word : wrongLine(slot)], { bar });
         }
         case 'stop': return V('stop', '停止', '', ['放松双手']);
         case 'replay': {
            const ref = S.refs[slot.word];
            const v = V('info', slot.word, counter(slot), [`${ref.poses.length} 个关键姿势`, '蓝手正在回放你的动作', '连捏两次保留这次录制', '双拳举起一秒重录']);
            if (at) v.replay = blueFrame(ref, loopFrame(t, S.replay.t0), at);
            return v;
         }
         default: {
            const r = S.result, named = r.rows.map(row => row.wrong.named);
            const lines = r.rows.map(row => `${row.word} 对${row.right.accepted}/${row.right.n} 错${row.wrong.refused}/${row.wrong.n} ${row.pass ? '通过' : '未过'}`);
            lines.push(`定位 ${named.join('/')}  丢失 ${r.lost}`);
            return V('done', r.pass ? '通过' : '未过', `阈值 ${r.scale.toFixed(2)}`, lines);
         }
      }
   };

   // ---- the plan in motion -----------------------------------------------------------------------------------------------------------
   const toReady = t => { S.phase = 'ready'; S.since = t; };
   const begin = (t, body, out) => {
      S.panel = placePanel(body);
      const useSaved = saved === 'ok';
      S.plan = buildPlan(seed, !useSaved);
      if (useSaved) {                                      // the saved references become the first takes of this session, so that its files are complete
         for (const word of WORD_ORDER) {
            const r = { ...savedFile.refs[word], session: id, n: ++S.n, block: 'reference', discarded: false, fromSaved: true, lost: false };
            r.slot = -1;
            S.takes.push(r);
            S.refs[word] = { rec: r, hands: r.needed, poses: keyPoses(unpackFrames(r.frames), r.needed, TOL) };
            r.keys = S.refs[word].poses.length;
            out.save.push({ key: keyOf(id, r.n), value: saveOf(r) });
         }
      }
      S.cur = 0;
      toReady(t);
   };
   // Both fists in the ready screen or in a reference's replay: the last take (the reference in its replay) is thrown away and done again.
   const discard = (t, out) => {
      const r = S.last;
      r.discarded = true;
      out.save.push({ key: keyOf(id, r.n), value: saveOf(r) });
      S.cur = r.slot; S.last = null;
      if (r.block === 'reference') S.refs[r.word] = null;
      if (r.block !== 'scoring') { S.frozen = null; S.frozenAt = null; }      // (no scoring take has been made yet: the scale is chosen again)
      S.note = '已舍弃，请重做'; S.resultLine = null;
      toReady(t);
   };
   const ready = (slot, body, up) => {
      const need = handsFor(slot);
      return !!body && (need === 'any' ? up('left') || up('right') : need.every(up));
   };
   const startTake = (t, body) => {
      S.phase = 'take';
      S.rec = { t0: t, body, frames: [], next: 0, seen: { left: 0, right: 0 } };
   };
   // The take's frames are stored at FPS: each pending slot of the 30 Hz grid takes the frame at hand (the first one at or after the slot's time).
   // Slots more than GAP_S before the frame in hand have no hands: that stretch was not seen.
   const record = (t, hands) => {
      const r = S.rec;
      let packed = null;
      while (r.next < TAKE_FRAMES && r.next / FPS <= t - r.t0 + EPS) {
         if (r.next / FPS < t - r.t0 - GAP_S) { r.frames.push([null, null]); r.next++; continue; }
         if (!packed) packed = HANDS.map(h => usable(hands[h]) ? packJoints(hands[h].joints.map(p => toBody(r.body, p))) : null);
         HANDS.forEach((h, i) => { if (packed[i]) r.seen[h]++; });
         r.frames.push(packed);
         r.next++;
      }
   };
   const wristY = (frames, i) => { let sum = 0, n = 0; for (const f of frames) if (f[i]) { sum += f[i][1]; n++; } return n ? sum / n : -Infinity; };

   const finishTake = (t, out) => {
      const slot = S.plan[S.cur], r = S.rec;
      const cov = { left: r.seen.left / TAKE_FRAMES, right: r.seen.right / TAKE_FRAMES };
      let needed;
      if (slot.block !== 'reference') needed = S.refs[slot.word].hands;
      else if (WORDS[slot.word].hands === 2) needed = HANDS.slice();
      else {                                                  // one hand: the one whose wrist is higher
         const seen = HANDS.filter(h => cov[h] >= LOST_BELOW);
         needed = seen.length < 2 ? seen : [wristY(r.frames, 1) > wristY(r.frames, 0) ? 'right' : 'left'];
      }
      const lost = !needed.length || needed.some(h => cov[h] < LOST_BELOW);
      const rec = {
         v: 1, session: id, n: ++S.n, word: slot.word, block: slot.block, ask: slot.ask, slot: slot.idx, lost, discarded: false, fromSaved: false, needed,
         tracked: { left: mm(cov.left), right: mm(cov.right) }, body: { o: r.body.o.map(mm), f: r.body.f.map(r4) }, fps: FPS, t: r.t0,
         keys: null, score: null, named: null, accepted: null, scale: null, frames: r.frames,
      };
      S.takes.push(rec);
      S.rec = null;
      S.note = null; S.resultLine = null;
      if (lost) {
         S.note = '追踪中断，请重做';
         S.last = null;
         S.after = 'ready';
      } else {
         const frames = unpackFrames(rec.frames);
         S.last = rec;
         if (slot.block === 'reference') {
            const poses = keyPoses(frames, needed, TOL);
            rec.keys = poses.length;
            if (poses.length < MIN_KEY_POSES) {                  // the hands hardly moved: not offered, and taken again (the file says so)
               rec.discarded = true; rec.refused = 'no movement';
               S.last = null;
               S.note = '没有检测到动作\n看到开始后再做完整动作';
               S.after = 'ready';
            } else {
               S.refs[slot.word] = { rec, hands: needed, poses };
               S.after = 'replay';
            }
         } else {
            const res = scoreAttempt(S.refs[slot.word].poses, frames, needed, TOL);
            rec.score = res.score; rec.named = res.named;
            if (slot.block === 'scoring') { rec.scale = S.frozen; rec.accepted = res.score <= S.frozen; }
            else S.resultLine = slot.ask === 'right' ? `标准 ${score2(res.score)}` : `偏差 ${score2(res.score)} ${{finger:'手指', palm:'手掌', place:'位置'}[res.named.measure] || '追踪'}`;
            S.cur++;
            S.after = S.cur >= S.plan.length ? 'done' : 'ready';
            if (S.after === 'ready' && S.plan[S.cur].block === 'scoring' && S.plan[S.cur - 1].block === 'tuning') S.resultLine = `阈值 ${tunedScale().toFixed(2)}`;
         }
      }
      out.save.push({ key: keyOf(id, rec.n), value: saveOf(rec) });
      S.phase = 'stop'; S.stopAt = t;
   };
   const startReplay = t => { S.replay = { t0: t }; S.phase = 'replay'; };
   const finish = (t, out) => {
      const mine = S.takes.filter(r => r.block === 'scoring' && !r.lost && !r.discarded).map(r => ({ word: r.word, ask: r.ask, score: r.score, named: r.named }));
      const table = tabulate(mine, S.frozen, lostOf(S.takes));
      S.result = { v: 1, session: id, seed, takes: S.takes.length, ...table };
      out.save.push({ key: `runs/handtest/${id}-result`, value: S.result });
      S.phase = 'done';
   };

   // ---- one frame ------------------------------------------------------------------------------------------------------------------------
   const step = frame => {
      const out = { view: null, save: [] };
      const t = frame.t, hands = frame.hands || {}, body = bodyOf(frame.head);
      const gap = S.lastT === null ? 0 : t - S.lastT;
      S.lastT = t;
      const dbl = gestures.step({ t, head: frame.head, hands }).some(e => e.type === 'doublePinch');
      if (body) S.lastBody = body;
      const up = h => usable(hands[h]);
      // Both strict fists raised in front of the face, held REDO_S (only counted where it is listened to; broken, the time starts over).
      let fists = false;
      if (S.phase === 'ready' || S.phase === 'replay') {
         if (strictFistRaised(hands.left, frame.head) && strictFistRaised(hands.right, frame.head)) {
            if (S.fistSince === null) S.fistSince = t;
            fists = t - S.fistSince >= REDO_S - EPS;
         } else S.fistSince = null;
      } else S.fistSince = null;
      switch (S.phase) {
         case 'idle':
            if (!S.panel && body) S.panel = placePanel(body);
            if (dbl && body && saved !== 'wait') begin(t, body, out);
            break;
         case 'ready': {
            const slot = S.plan[S.cur];
            if (fists && canRedo()) { S.fistSince = null; discard(t, out); break; }
            if (dbl && t - S.since >= READY_GUARD_S - EPS) {
               if (slot.block === 'scoring' && S.frozen === null) { S.frozen = tunedScale(); S.frozenAt = S.takes.length; }
               S.phase = 'countdown'; S.cdAt = t; S.cdWait = false;
            }
            break;
         }
         case 'countdown': {
            const slot = S.plan[S.cur];
            if (gap > STALL_S) { S.cdAt = t; S.cdWait = false; }                  // the page stood still (the headset was taken off): from the start
            else if (S.cdWait) { if (ready(slot, body, up)) { S.cdWait = false; S.cdAt = t; } }
            else if (t - S.cdAt >= COUNTDOWN_S - EPS) {
               if (ready(slot, body, up)) { startTake(t, body); record(t, hands); }
               else S.cdWait = true;                                               // the hands are not there: it waits here, and counts again once they are
            }
            break;
         }
         case 'take':
            record(t, hands);
            if (t - S.rec.t0 >= TAKE_S - EPS) finishTake(t, out);
            break;
         case 'stop':
            if (t - S.stopAt >= STOP_S - EPS) {
               if (S.after === 'replay') startReplay(t);
               else if (S.after === 'done') finish(t, out);
               else toReady(t);
            }
            break;
         case 'replay': {
            if (fists) { S.fistSince = null; discard(t, out); break; }
            if (dbl && t - S.replay.t0 >= READY_GUARD_S - EPS) {                 // kept
               S.cur++;
               S.note = null; S.resultLine = null;
               if (WORD_ORDER.every(w => S.refs[w] && !S.refs[w].rec.fromSaved)) out.save.push({ key: 'runs/handtest/refs', value: { v: 1, session: id, refs: Object.fromEntries(WORD_ORDER.map(w => [w, saveOf(S.refs[w].rec)])) } });
               toReady(t);
            }
            break;
         }
         default: break;
      }
      out.view = render(t, body, up);
      return out;
   };

   return {
      step,
      // The saved references arrive (or not: null / unusable): until then a double pinch does not start the session.
      giveRefs(file) { if (saved !== 'wait') return; savedFile = file; saved = goodRefs(file) ? 'ok' : 'none'; },
      state: () => ({
         phase: S.phase, cur: S.cur, slot: S.plan[S.cur] || null, plan: S.plan, takes: S.takes, saved, panel: S.panel, note: S.note, resultLine: S.resultLine, cdWait: S.cdWait,
         refs: Object.fromEntries(WORD_ORDER.map(w => [w, S.refs[w] ? { keys: S.refs[w].poses.length, hands: S.refs[w].hands, n: S.refs[w].rec.n } : null])),
         frozen: S.frozen !== null, scale: S.frozen !== null ? S.frozen : (S.takes.some(r => r.block === 'tuning') ? tunedScale() : null), frozenAt: S.frozenAt,
         last: S.last ? S.last.n : null, result: S.result,
      }),
   };
};
