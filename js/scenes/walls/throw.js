// Folding a window into a ball, holding it in the fist, throwing it (simple physics, in any direction), its flight, and its unfolding on the
// wall it lands on, or its swallowing by the bin. Pure functions and plain objects, no Clay and no DOM, and no wall clock: every timer runs
// on the `now` (seconds) that the caller passes in, so the same calls always give the same result.
//
// Everything is in the room frame (metres, y up). A window is as windows.js makes it: { id, wall (the wall's id), cu, cv, w, h,
// text } with a run-time `state` and `anim`. The tosser owns `state` and `anim` of the windows it is given, and moves the window
// (wall, cu, cv, w, h) only at the moment it lands; the scene never has to touch them while a window is not 'open'.
//
//   launchVelocity(handVelocity, headDir, cfg) -> [vx, vy, vz]
//   flightPoint(from, to, s, cfg) -> [x, y, z]
//   createTosser(cfg, walls?) -> { fold, hold, release, fling, send, lost, catchable, step, cancel, cancelAll }
//
// What the view reads: win.state is 'open' | 'folding' | 'held' | 'flying' | 'resting' | 'swallowing' | 'unfolding'. While it is not
// 'open', win.anim is { s, ball, size, pos, from, to, home, lost, phys }
//   s     0..1, how far through the current state it is (folding, flying (a guided flight: of FLY_S; a thrown one: of FLIGHT_MAX_S), resting
//         (of REST_HOME_S), swallowing, unfolding; 1 while held)
//   ball  0..1, how much of it is a ball and how much a flat window: the quad is drawn at 1 - ball of its size and the sphere at
//         ball of its size. Folding 0 -> 1, held, flying, resting and swallowing 1, unfolding 1 -> 0. (A ball that is taken back is 1 all through.)
//   size  1, except while it is swallowed (and while a restored ball comes out of the bin): the sphere's size is BALL_R * ball * size
//   pos   [x, y, z] the centre of the ball: gliding from the window to the fist (folding), in the fist (held), on the arc or on its
//         physical path (flying), where it lies (resting), going down into the opening (swallowing), at the landing point (unfolding)
//   from, to   the two ends of the current movement (folding: window centre and fist; guided flying and unfolding: start and landing;
//         swallowing: where it went in and the opening's middle)
//   home  true while the ball is on its way back to where it came from (a rest, a timeout, a lost hand, a release in the typing guard,
//         a window restored from the bin)
//   lost  true while the hand that held the ball is lost (the ball hangs in the air, then flies home)
//   phys  true while the ball is under the physics (flying or resting: a fist can catch it)
// When it is 'open' again, win.anim is null.

import * as CONFIG from './config.js';
import { walls as roomWalls } from './room.js';
import { fit } from './windows.js';
import { createPhysics } from './physics.js';

const EPS = 1e-9;     // slack for comparing times that were added up, and the smallest direction worth following

const isNum = x => typeof x === 'number' && Number.isFinite(x);
const isVec = v => !!v && typeof v === 'object' && v.length >= 3 && isNum(v[0]) && isNum(v[1]) && isNum(v[2]);
const copy = v => [v[0], v[1], v[2]];
const len = v => Math.hypot(v[0], v[1], v[2]);
const lerp = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
const clamp01 = x => Math.min(Math.max(x, 0), 1);
const smooth = s => s * s * (3 - 2 * s);

// The point on a wall that is cu along it and cv up from the floor.
const pointOn = (wall, cu, cv) => [wall.o[0] + cu * wall.u[0], wall.o[1] + cv, wall.o[2] + cu * wall.u[2]];

// The wall with this id (or the id of this wall object) in the list, or null.
const wallById = (wallList, ref) => {
   const id = ref && typeof ref === 'object' ? ref.id : ref;
   return wallList.find(w => w.id === id) || null;
};

// The velocity a ball leaves the hand with. handVelocity: the hand's velocity in m/s (gestures.js velocity(): its last VEL_WINDOW_S);
// headDir: the head's forward direction or null. A hand at least THROW_MIN_SPEED fast throws: the ball gets THROW_GAIN times its speed
// (at most THROW_MAX_SPEED), in a direction turned THROW_AIM of the way towards the head's: normalize((1 - a) v + a h) * speed, so the
// speed is kept and the aim only bends the direction. A slower hand is no throw and no special case either: the ball just drops with the
// hand's own velocity, unscaled and unaimed, and falls under the same physics. Always a new array; rubbish gives [0, 0, 0].
export const launchVelocity = (handVelocity, headDir, cfg = CONFIG) => {
   if (!isVec(handVelocity)) return [0, 0, 0];
   const speed = len(handVelocity);
   if (!(speed >= cfg.THROW_MIN_SPEED)) return copy(handVelocity);
   const out = Math.min(speed * cfg.THROW_GAIN, cfg.THROW_MAX_SPEED);
   let d = [handVelocity[0] / speed, handVelocity[1] / speed, handVelocity[2] / speed];
   if (isVec(headDir) && len(headDir) > EPS) {
      const a = cfg.THROW_AIM, hn = len(headDir);
      const m = [0, 1, 2].map(k => (1 - a) * d[k] + a * headDir[k] / hn);
      if (len(m) > EPS) d = [m[0] / len(m), m[1] / len(m), m[2] / len(m)];      // (a head exactly against the hand and a = 0.5 would cancel out: the hand's own way)
   }
   return [d[0] * out, d[1] * out, d[2] * out];
};

// A point of the flight from `from` to `to` ([x, y, z] each), s = 0 at the start and 1 at the landing (s outside 0..1 stays on
// the ends). A quadratic curve whose control point is the middle of the straight line lifted by ARC times its length, so the ball
// rises on its way (at s = 0.5, by ARC / 2 times the length) and comes down exactly at `to`.
export const flightPoint = (from, to, s, cfg = CONFIG) => {
   const t = isNum(s) ? clamp01(s) : 0;
   const lift = cfg.ARC * Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
   const c = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + lift, (from[2] + to[2]) / 2];
   const a = (1 - t) * (1 - t), m = 2 * (1 - t) * t, e = t * t;
   return [0, 1, 2].map(k => a * from[k] + m * c[k] + e * to[k]);
};

// The tosser drives windows through open -> folding -> held -> flying -> unfolding -> open, and the new ways out of flying: resting (on the
// floor, then home), swallowing (the bin: the window leaves the room) and a catch (back to folding). `walls` (the four walls of the room
// frame) defaults to the room of cfg, as for createWindows.
//
//   fold(win, now)              an open window starts to fold (FOLD_S): the ball glides from the window to the fist. Also takes back a
//                               ball: one whose hand was lost (see lost) while it waits or flies home, and one that was thrown, in the
//                               air or at rest (see catchable): it glides from where it is into the new fist. Returns whether it did anything.
//   hold(win, handPos)          the fist is here: the ball follows it (folding and held). Call it every frame.
//   release(win, target, now)   the hand opened and the ball goes on a guided arc (FLY_S): a target ({ wall, cu, cv, w, h }) sends it to the wall
//                               where it lands, the window takes the target's place and size, and unfolds (UNFOLD_S); null sends it back to
//                               its own place the same way (home). Works while it is still folding too.
//   fling(win, velocity, now)   the hand opened and the ball is thrown: it leaves the ball's place with `velocity` ([x, y, z] m/s, see
//                               launchVelocity) and flies under the physics (physics.js). A wall: it lands centred on the hit, the window takes
//                               that place with its own size (kept inside the wall) and unfolds. The bin: it is swallowed (SWALLOW_S) and
//                               the update says 'binned'. The floor: it bounces, and rests; REST_HOME_S later it flies home (guided). In the air
//                               for FLIGHT_MAX_S: home. Works while it is still folding too.
//   send(win, from, now)        an open window, just put at its place in the list, comes out of `from` (the bin) as a ball and flies (guided,
//                               FLY_S) to its place and unfolds there. Returns false for a window that is not open.
//   catchable(win)              true while the ball flies under the physics or lies at rest: a fist near it can fold() it back.
//   lost(win, now)              the hand is no longer tracked: the ball hangs where it is for LOST_RETURN_S, then flies home
//                               (unless it is taken back by a new fist by then).
//   step(now)                   moves time on for all windows. Returns the changes of state since the last step as a list of
//                               { id, win, from, state, moved, home, lost }: moved is true when the window got a new place (it
//                               landed on a target), home that the ball was on its way back, lost that its hand was lost. Besides the
//                               changes of state: { kind: 'bounce', surface } (state and from both 'flying') for every bounce of a thrown ball,
//                               and state 'binned' when the bin has swallowed the window (win.state is 'open' and win.anim null again: the scene
//                               takes the window out of the room, as it is no longer anyone's).
//   cancel(win)                 forget the window at once (it is removed, or replaced by a load): back to 'open', no anim, and
//                               the updates that were queued for it are dropped.
//   cancelAll()                 the same for every window, and every queued update goes too. Returns how many it let go of.
//
// Calls that do not fit the state (hold on an open window, release on a flying ball, ...) change nothing and return false.
// After a lost hand, a fist from the same hand gives a new fistDown when tracking comes back; the scene passes it to fold() and
// the ball is taken back (a ball that was sent home on purpose cannot be caught, nor a window that is already unfolding).
export const createTosser = (cfg = CONFIG, wallList = roomWalls(cfg.ROOM)) => {
   const recs = new Map();      // window -> its private record, for every window that is not 'open'
   let queue = [];              // changes of state since the last step()
   const phys = createPhysics(cfg, wallList);
   const [bx, bz] = cfg.BIN_AT;
   const mouth = [bx, cfg.BIN_H - cfg.BIN_MOUTH_DROP, bz];      // the middle of the bin's opening: where a swallowed ball goes, and a restored one comes out
   const binSize = cfg.BIN_BALL_R / cfg.BALL_R;                  // the ball's size there (the plain ball that sits in the opening)

   // The record: t0 (when the current state began), now (the last time given), hand (the last fist position), lost and lostAt,
   // home, target ({ wall, cu, cv, w, h } to land on, or null), caught (a ball that was taken back: it is a ball all through),
   // ball (the physical ball while it flies or rests: { p, v, t, rest }; null otherwise), restAt (when it came to rest), emerge (a ball that comes out of the bin).
   const homeOf = win => {
      const wall = wallById(wallList, win.wall);
      return wall && isNum(win.cu) && isNum(win.cv) ? pointOn(wall, win.cu, win.cv) : null;
   };
   const done = (since, now, duration) => now - since >= duration - EPS;
   const frac = (since, now, duration) => (duration > 0 ? clamp01((now - since) / duration) : 1);
   const holdable = win => win.state === 'folding' || win.state === 'held';
   const newRec = now => ({ t0: now, now, hand: null, lost: false, lostAt: 0, home: false, target: null, caught: false, ball: null, restAt: 0, emerge: false });

   const enter = (win, rec, state, moved = false) => {
      queue.push({ id: win.id, win, from: win.state, state, moved, home: rec.home, lost: rec.lost });
      win.state = state;
   };

   // Bring win.anim up to the time `now`.
   const place = (win, rec, now) => {
      const a = win.anim;
      rec.now = now;
      a.size = 1;
      if (win.state === 'folding') {
         const s = frac(rec.t0, now, cfg.FOLD_S);
         a.s = s;
         a.ball = rec.caught ? 1 : s;
         a.to = rec.hand ? copy(rec.hand) : copy(a.from);
         a.pos = lerp(a.from, a.to, smooth(s));
      } else if (win.state === 'held') {
         a.s = 1; a.ball = 1;
         if (rec.hand) a.to = copy(rec.hand);
         if (rec.hand && !rec.lost) a.pos = copy(rec.hand);       // a lost hand leaves the ball where it was
      } else if (win.state === 'flying' && rec.ball) {
         a.s = clamp01((now - rec.t0) / cfg.FLIGHT_MAX_S); a.ball = 1;     // (a.pos is the physical ball's own position, kept up to date by fly())
      } else if (win.state === 'flying') {
         const s = frac(rec.t0, now, cfg.FLY_S);
         a.s = s; a.ball = 1;
         a.pos = flightPoint(a.from, a.to, s, cfg);
         if (rec.emerge) a.size = binSize + (1 - binSize) * smooth(s);
      } else if (win.state === 'resting') {
         a.s = frac(rec.restAt, now, cfg.REST_HOME_S); a.ball = 1;
      } else if (win.state === 'swallowing') {
         const s = frac(rec.t0, now, cfg.SWALLOW_S);
         a.s = s; a.ball = 1;
         a.pos = lerp(a.from, a.to, smooth(s));
         a.size = 1 + (binSize - 1) * smooth(s);
      } else if (win.state === 'unfolding') {
         const s = frac(rec.t0, now, cfg.UNFOLD_S);
         a.s = s; a.ball = 1 - s;
         a.pos = copy(a.to);
      }
      a.home = rec.home;
      a.lost = rec.lost;
      a.phys = !!rec.ball;
   };

   // Start the guided flight at time t from where the ball is: to `goal` ({ rect, point }) or, with null, back to the window's own place.
   const launch = (win, rec, t, goal) => {
      const a = win.anim;
      a.from = copy(a.pos);
      rec.ball = null;
      rec.target = goal ? goal.rect : null;
      rec.home = !goal;
      a.to = goal ? goal.point : (homeOf(win) || copy(a.from));
      rec.t0 = t;
      enter(win, rec, 'flying');
      place(win, rec, t);
   };

   // The window lands on `goal` ({ rect, point }) at time t: it takes the place and unfolds there.
   const land = (win, rec, t, goal) => {
      const a = win.anim, r = goal.rect;
      a.from = copy(a.pos); a.to = goal.point;
      rec.ball = null; rec.target = r;
      win.wall = r.wall; win.cu = r.cu; win.cv = r.cv; win.w = r.w; win.h = r.h;
      rec.t0 = t;
      enter(win, rec, 'unfolding', true);
      place(win, rec, t);
   };

   // Run the physical flight up to `now`. Bounces are told; a wall, the bin or a rest ends the flight (and true is returned: the state changed),
   // and so does the end of FLIGHT_MAX_S (the ball flies home).
   const fly = (win, rec, now) => {
      const b = rec.ball, a = win.anim;
      const until = Math.min(now - rec.t0, cfg.FLIGHT_MAX_S);
      while (b.t < until - EPS) {
         const ev = phys.step(b, until - b.t);
         if (!ev) break;
         const t = rec.t0 + b.t;
         if (ev.kind === 'bounce') {
            queue.push({ id: win.id, win, from: 'flying', state: 'flying', moved: false, home: false, lost: false, kind: 'bounce', surface: ev.surface });
         } else if (ev.kind === 'rest') {
            rec.restAt = t;
            enter(win, rec, 'resting');
            place(win, rec, t);
            return true;
         } else if (ev.kind === 'bin') {
            a.from = copy(b.p); a.to = copy(mouth);
            rec.ball = null; rec.t0 = t;
            enter(win, rec, 'swallowing');
            place(win, rec, t);
            return true;
         } else {                                                    // a wall: it lands there (a wall that is not ours sends the ball home)
            const goal = readTarget({ wall: ev.wall, cu: ev.cu, cv: ev.cv }, win);
            if (goal) land(win, rec, t, goal); else launch(win, rec, t, null);
            return true;
         }
      }
      if (now - rec.t0 >= cfg.FLIGHT_MAX_S - EPS) { launch(win, rec, rec.t0 + cfg.FLIGHT_MAX_S, null); return true; }
      place(win, rec, now);
      return false;
   };

   // Run the clock of one window up to `now`, through as many states as it has passed.
   const advance = (win, rec, now) => {
      for (let guard = 0; guard < 16; guard++) {
         const state = win.state;
         if (state === 'folding' && done(rec.t0, now, cfg.FOLD_S)) {
            place(win, rec, rec.t0 + cfg.FOLD_S);
            enter(win, rec, 'held');
         } else if (holdable(win) && rec.lost && done(rec.lostAt, now, cfg.LOST_RETURN_S)) {
            const t = rec.lostAt + cfg.LOST_RETURN_S;
            place(win, rec, t);
            launch(win, rec, t, null);
         } else if (state === 'flying' && rec.ball) {
            if (!fly(win, rec, now)) return;
         } else if (state === 'resting' && done(rec.restAt, now, cfg.REST_HOME_S)) {
            const t = rec.restAt + cfg.REST_HOME_S;
            place(win, rec, t);
            launch(win, rec, t, null);
         } else if (state === 'swallowing' && done(rec.t0, now, cfg.SWALLOW_S)) {
            place(win, rec, rec.t0 + cfg.SWALLOW_S);
            queue.push({ id: win.id, win, from: 'swallowing', state: 'binned', moved: false, home: false, lost: false });
            win.state = 'open';
            win.anim = null;
            recs.delete(win);
            return;
         } else if (state === 'flying' && done(rec.t0, now, cfg.FLY_S)) {
            const t = rec.t0 + cfg.FLY_S;
            place(win, rec, t);
            const r = rec.target;
            if (r) { win.wall = r.wall; win.cu = r.cu; win.cv = r.cv; win.w = r.w; win.h = r.h; }
            rec.t0 = t;
            enter(win, rec, 'unfolding', !!r);
         } else if (state === 'unfolding' && done(rec.t0, now, cfg.UNFOLD_S)) {
            enter(win, rec, 'open');
            win.anim = null;
            recs.delete(win);
            return;
         } else break;
      }
      place(win, rec, now);
   };

   // A target as the place to land: the wall must be one of ours and cu, cv numbers; a size that is missing is the window's own.
   // The window is fitted into the wall again (a target from a wall hit already is, and stays as it is).
   const readTarget = (target, win) => {
      if (!target || typeof target !== 'object' || !isNum(target.cu) || !isNum(target.cv)) return null;
      const wall = wallById(wallList, target.wall);
      if (!wall) return null;
      const sized = isNum(target.w) && isNum(target.h) && target.w > 0 && target.h > 0;
      const r = fit({ wall: wall.id, cu: target.cu, cv: target.cv, w: sized ? target.w : win.w, h: sized ? target.h : win.h }, wall, cfg);
      return { rect: { wall: r.wall, cu: r.cu, cv: r.cv, w: r.w, h: r.h }, point: pointOn(wall, r.cu, r.cv) };
   };

   const catchable = win => {
      const rec = recs.get(win);
      return !!rec && !!rec.ball && (win.state === 'flying' || win.state === 'resting');
   };

   return {
      fold(win, now) {
         if (!win || typeof win !== 'object' || !isNum(now)) return false;
         let rec = recs.get(win);
         if (!rec) {
            const c = win.state === 'open' ? homeOf(win) : null;
            if (!c) return false;
            rec = newRec(now);
            recs.set(win, rec);
            win.anim = { s: 0, ball: 0, size: 1, pos: copy(c), from: copy(c), to: copy(c), home: false, lost: false, phys: false };
            enter(win, rec, 'folding');
            place(win, rec, now);
            return true;
         }
         // A ball can be taken back until it lands: one whose hand was lost (it hangs or flies home), and one that was thrown (in the air or at
         // rest). It glides from where it is into the new fist.
         const back = rec.lost ? (holdable(win) || win.state === 'flying') : catchable(win);
         if (!back) return false;
         place(win, rec, now);
         win.anim.from = copy(win.anim.pos);
         rec.lost = false; rec.home = false; rec.target = null; rec.caught = true; rec.ball = null; rec.emerge = false; rec.t0 = now;
         enter(win, rec, 'folding');
         place(win, rec, now);
         return true;
      },

      hold(win, handPos) {
         const rec = recs.get(win);
         if (!rec || rec.lost || !holdable(win) || !isVec(handPos)) return false;
         rec.hand = copy(handPos);
         place(win, rec, rec.now);
         return true;
      },

      release(win, target, now) {
         const rec = recs.get(win);
         if (!rec || rec.lost || !holdable(win) || !isNum(now)) return false;
         place(win, rec, now);
         launch(win, rec, now, readTarget(target, win));
         return true;
      },

      fling(win, velocity, now) {
         const rec = recs.get(win);
         if (!rec || rec.lost || !holdable(win) || !isVec(velocity) || !isNum(now)) return false;
         place(win, rec, now);
         const a = win.anim;
         a.from = copy(a.pos);
         rec.ball = phys.ball(a.pos, velocity);
         a.pos = rec.ball.p;                      // the ball's own position array: the physics moves it, the view reads it
         rec.target = null; rec.home = false; rec.t0 = now;
         enter(win, rec, 'flying');
         place(win, rec, now);
         return true;
      },

      send(win, from, now) {
         if (!win || typeof win !== 'object' || !isVec(from) || !isNum(now) || win.state !== 'open' || recs.has(win)) return false;
         const c = homeOf(win);
         if (!c) return false;
         const rec = newRec(now);
         recs.set(win, rec);
         rec.emerge = true;
         win.anim = { s: 0, ball: 1, size: 1, pos: copy(from), from: copy(from), to: copy(c), home: true, lost: false, phys: false };
         launch(win, rec, now, null);
         return true;
      },

      catchable,

      lost(win, now) {
         const rec = recs.get(win);
         if (!rec || rec.lost || !holdable(win) || !isNum(now)) return false;
         rec.lost = true;
         rec.lostAt = now;
         win.anim.lost = true;
         return true;
      },

      step(now) {
         if (isNum(now)) for (const [win, rec] of [...recs]) advance(win, rec, now);
         const out = queue;
         queue = [];
         return out;
      },

      // Forget one window at once and drop the updates that were queued for it (nobody should hear of a window that is gone).
      cancel(win) {
         if (!recs.delete(win)) return false;
         win.state = 'open';
         win.anim = null;
         queue = queue.filter(u => u.win !== win);
         return true;
      },

      // Forget every window at once, with every queued update (before the window list is replaced by a load). Returns how many
      // windows it let go of.
      cancelAll() {
         const n = recs.size;
         for (const win of recs.keys()) { win.state = 'open'; win.anim = null; }
         recs.clear();
         queue = [];
         return n;
      },
   };
};
