// The flight of a thrown ball in the room, very simply: a constant gravity, the four walls, the ceiling, the floor, and the bin. Pure
// functions on plain arrays and objects, no Clay, no DOM, no wall clock; the room frame (metres, y up).
//
//   createPhysics(cfg, walls?) -> { ball(p, v), step(ball, dt) }
//
//   ball(p, v)     a new ball { p: [x, y, z] (its centre), v: [x, y, z] (m/s), t (seconds flown), rest } with copies of p and v
//   step(ball, dt) advances the ball by up to dt seconds (in pieces of at most PHYS_MAX_STEP_S) and returns the first thing that happened,
//                  or null:
//        { kind: 'wall', wall (the wall's id), cu, cv }   the centre came within BALL_R of a wall's plane, going towards it, over the wall
//                                                         (cv held to the wall's height). The ball is where it hit. Ends the flight.
//        { kind: 'bin' }                                  the centre crossed the rim's height going down inside the opening (or the
//                                                         ball started inside it). The ball is at the opening. Ends the flight.
//        { kind: 'bounce', surface: 'ceiling' | 'floor' | 'bin' }   it bounced and goes on
//        { kind: 'rest' }                                 a floor bounce left both speeds under REST_V: v = 0, ball.rest = true. Ends it.
//   After an event the step is over: `ball.t` has moved only as far as the event, so the caller (who counts ball.t against its own clock)
//   steps again for the rest of its time. A ball at rest, or a dt that is not a positive number, does nothing. Nothing is allocated in a
//   step but the event object itself.
//
// Each piece is exact for a constant gravity (p += v dt - g dt^2 / 2) and the walls, the floor, the ceiling and the rim are met at the
// moment the centre reaches them (the crossing time is solved, not guessed from the end of the piece), so a fast ball never passes
// through one, whatever the step. The bin is an open cylinder: the side is a keep-out zone of radius BIN_R + BALL_R below the rim,
// and a ball that ends a piece inside it is put back on its surface (and bounces if it was moving in).
//
// Decisions the numbers leave open: a ball that comes down on the rim between BIN_R and BIN_R + BALL_R is pushed out to the zone's edge
// and slides off (no bounce of its own); a wall is only hit when the ball moves towards it, so one let go next to a wall can leave it.

import * as CONFIG from './config.js';
import { walls as roomWalls } from './room.js';

const EPS = 1e-9;
const OUT = 1e-9;      // how far outside the keep-out zone a pushed-out ball is put, so that the next piece does not find it inside

const isNum = x => typeof x === 'number' && Number.isFinite(x);

export const createPhysics = (cfg = CONFIG, wallList = roomWalls(cfg.ROOM)) => {
   const R = cfg.BALL_R, G = cfg.GRAVITY, STEP = cfg.PHYS_MAX_STEP_S;
   const top = Math.max(...wallList.map(w => w.h)) - R;              // the highest the centre goes (the ceiling)
   const [bx, bz] = cfg.BIN_AT, binR = cfg.BIN_R, binH = cfg.BIN_H, zone = binR + R;

   // The kinds of what the earliest crossing of a piece can be.
   const NONE = 0, WALL = 1, FLOOR = 2, CEIL = 3, BIN = 4;

   // One piece of at most `h` seconds. Returns the event or null (and moves the ball as far as the event, or all of `h`).
   const piece = (ball, h) => {
      const p = ball.p, v = ball.v;
      let tau = h, what = NONE, hitWall = null;

      // The walls: the centre within R of the plane, going towards it, and over the wall.
      for (const w of wallList) {
         const vn = v[0] * w.n[0] + v[2] * w.n[2];
         if (!(vn < 0)) continue;
         const d0 = (p[0] - w.o[0]) * w.n[0] + (p[2] - w.o[2]) * w.n[2];
         const t = d0 <= R ? 0 : (d0 - R) / -vn;
         if (t > tau) continue;
         const cu = (p[0] + v[0] * t - w.o[0]) * w.u[0] + (p[2] + v[2] * t - w.o[2]) * w.u[2];
         if (cu < -EPS || cu > w.w + EPS) continue;
         tau = t; what = WALL; hitWall = w;
      }

      // The floor (the centre at R, coming down) and the ceiling (the centre at the top, coming up).
      const y0 = p[1], vy = v[1];
      if (y0 - R <= 0) { if (vy < 0 && 0 <= tau) { tau = 0; what = FLOOR; } }
      else if (y0 + vy * h - 0.5 * G * h * h <= R) {
         const t = (vy + Math.sqrt(vy * vy + 2 * G * (y0 - R))) / G;
         if (t <= tau) { tau = Math.min(t, h); what = FLOOR; }
      }
      const peak = vy > 0 && vy / G < h ? y0 + vy * vy / (2 * G) : Math.max(y0, y0 + vy * h - 0.5 * G * h * h);
      if (y0 >= top) { if (vy > 0 && 0 <= tau) { tau = 0; what = CEIL; } }
      else if (peak >= top) {
         const t = (vy - Math.sqrt(Math.max(vy * vy - 2 * G * (top - y0), 0))) / G;
         if (t <= tau) { tau = Math.max(Math.min(t, h), 0); what = CEIL; }
      }

      // The bin: a ball that starts inside the opening below the rim is in it; one whose centre comes down through the rim's height
      // inside the opening is swallowed.
      if (y0 < binH) {
         if (Math.hypot(p[0] - bx, p[2] - bz) < binR) { tau = 0; what = BIN; }
      } else if (y0 + vy * h - 0.5 * G * h * h < binH) {
         const t = (vy + Math.sqrt(vy * vy + 2 * G * (y0 - binH))) / G;
         if (t <= tau && Math.hypot(p[0] + v[0] * t - bx, p[2] + v[2] * t - bz) < binR) { tau = Math.min(t, h); what = BIN; }
      }

      // Move to the moment of the event (or the end of the piece), exactly.
      p[0] += v[0] * tau; p[1] += vy * tau - 0.5 * G * tau * tau; p[2] += v[2] * tau;
      v[1] = vy - G * tau;
      ball.t += tau;

      if (what === WALL) {
         return { kind: 'wall', wall: hitWall.id, cu: (p[0] - hitWall.o[0]) * hitWall.u[0] + (p[2] - hitWall.o[2]) * hitWall.u[2], cv: Math.min(Math.max(p[1] - hitWall.o[1], 0), hitWall.h) };
      }
      if (what === BIN) return { kind: 'bin' };

      // The side of the bin: the centre inside the keep-out zone below the rim is put back on its surface; going in, the horizontal
      // velocity is reflected about the radial normal and scaled.
      let sideHit = false;
      if (p[1] < binH) {
         const dx = p[0] - bx, dz = p[2] - bz, d = Math.hypot(dx, dz);
         if (d < zone) {
            const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
            p[0] = bx + nx * (zone + OUT); p[2] = bz + nz * (zone + OUT);
            const vn = v[0] * nx + v[2] * nz;
            if (vn < 0) {
               v[0] = cfg.BIN_BOUNCE * (v[0] - 2 * vn * nx);
               v[2] = cfg.BIN_BOUNCE * (v[2] - 2 * vn * nz);
               sideHit = true;
            }
         }
      }

      if (what === FLOOR) {
         p[1] = R;
         const up = -v[1] * cfg.FLOOR_BOUNCE;
         v[0] *= cfg.FLOOR_FRICTION; v[2] *= cfg.FLOOR_FRICTION;
         if (up < cfg.REST_V && Math.hypot(v[0], v[2]) < cfg.REST_V) {
            v[0] = 0; v[1] = 0; v[2] = 0;
            ball.rest = true;
            return { kind: 'rest' };
         }
         v[1] = up;
         return { kind: 'bounce', surface: 'floor' };
      }
      if (what === CEIL) {
         p[1] = top;
         v[1] = -v[1] * cfg.CEIL_BOUNCE;
         return { kind: 'bounce', surface: 'ceiling' };
      }
      return sideHit ? { kind: 'bounce', surface: 'bin' } : null;
   };

   return {
      ball: (p, v) => ({ p: [p[0], p[1], p[2]], v: [v[0], v[1], v[2]], t: 0, rest: false }),

      step(ball, dt) {
         if (ball.rest || !isNum(dt) || !(dt > 0)) return null;
         let left = dt;
         while (left > EPS) {
            const h = Math.min(left, STEP);
            const ev = piece(ball, h);
            if (ev) return ev;
            left -= h;
         }
         return null;
      },
   };
};
