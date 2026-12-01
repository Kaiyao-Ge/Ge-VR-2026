// The room and where it is: four walls in the room frame, ray-wall hits, and the room pose that maps the room frame into
// Clay's model frame. Pure functions on plain arrays, no Clay and no DOM, so Node tests load it.
//
// Room frame (y up, floor y = 0): corners C0 = (0,0,0), C1 = (L,0,0), C2 = (L,0,D), C3 = (0,0,D). Wall i runs from Ci to
// C(i+1). Wall 0 is the anchor wall; seen from inside, C0 is its left end.
//
// Room pose { yaw, tx, tz }: model point = rotY(yaw) * room point + (tx, 0, tz). rotY is Clay's mRotateY (js/render/core/cg.js),
// written out here so this file needs no import: x' = cos(yaw) x + sin(yaw) z, z' = -sin(yaw) x + cos(yaw) z, y unchanged.
// So a positive yaw turns room +x towards model -z, and the model's up axis is shared with the room's.

import * as CONFIG from './config.js';

const ROOM = CONFIG.ROOM;

// Wall i: { id, o: its left-bottom corner, u: unit vector along it (left to right seen from inside), n: unit inward normal,
// w: width, h: height }. A point on it is o + cu*u + cv*(0,1,0).
export const walls = (room = ROOM) => {
   const L = room.length, D = room.depth, H = room.height;
   const corners = [[0, 0, 0], [L, 0, 0], [L, 0, D], [0, 0, D]];
   return corners.map((o, id) => {
      const next = corners[(id + 1) % 4];
      const w = Math.hypot(next[0] - o[0], next[2] - o[2]);
      const u = [(next[0] - o[0]) / w, 0, (next[2] - o[2]) / w];
      // The inward normal is u x up, because the corners run round the room so that its inside is on the left of the walk.
      // (0 - u[2] rather than -u[2], so that a zero stays +0.)
      return { id, o, u, n: [0 - u[2], 0, u[0]], w, h: H };
   });
};

// The first wall that a ray hits going forward, as { wall, cu, cv, dist, point } (point in the room frame, dist in metres
// along the ray, cu and cv in wall metres), or null. A wall is hit from either side: a head slightly outside the aligned room
// looking in still meets the near wall first, not the far one. Only a hit in front of the ray counts (a wall behind it, or a
// ray parallel to the wall, is skipped). `ray.d` need not be a unit vector.
export const rayWallHit = (ray, wallList) => {
   const len = Math.hypot(ray.d[0], ray.d[1], ray.d[2]);
   if (!(len > 0)) return null;
   const d = [ray.d[0] / len, ray.d[1] / len, ray.d[2] / len];
   let best = null;
   for (const wall of wallList) {
      const toward = d[0] * wall.n[0] + d[2] * wall.n[2];          // 0 when the ray runs along the wall
      if (!(Math.abs(toward) > 1e-9)) continue;
      const t = ((wall.o[0] - ray.o[0]) * wall.n[0] + (wall.o[2] - ray.o[2]) * wall.n[2]) / toward;
      if (!(t > 1e-9) || (best && t >= best.dist)) continue;
      const point = [ray.o[0] + t * d[0], ray.o[1] + t * d[1], ray.o[2] + t * d[2]];
      const cu = (point[0] - wall.o[0]) * wall.u[0] + (point[2] - wall.o[2]) * wall.u[2];
      const cv = point[1] - wall.o[1];
      if (cu < 0 || cu > wall.w || cv < 0 || cv > wall.h) continue;
      best = { wall, cu, cv, dist: t, point };
   }
   return best;
};

// Where the dot of the head ray goes in use mode: rayWallHit's hit, and when the ray hits no wall (it leaves over the ceiling line or
// into the floor: the author looking up at their own hand) the wall that the ray's FLOOR-PLAN direction meets, at the height the ray
// has there, held to [0, h] (so at the top of the wall or at its foot). The answer has the shape of rayWallHit's plus `clamped: true`
// (point at the clamped height, dist = from the ray origin to that point); a real hit has no `clamped` at all. Null only when the
// floor-plan direction is shorter than MIN_FLAT (straight up or down, or no direction), or no wall is met (a head outside the room
// looking away). rayWallHit itself is unchanged: the throws use it, and cursorHit starts with it.
const MIN_FLAT = 1e-3;
export const cursorHit = (ray, wallList) => {
   const real = rayWallHit(ray, wallList);
   if (real) return real;
   const len = Math.hypot(ray.d[0], ray.d[1], ray.d[2]);
   if (!(len > 0)) return null;
   const d = [ray.d[0] / len, ray.d[1] / len, ray.d[2] / len], flat = Math.hypot(d[0], d[2]);
   if (!(flat >= MIN_FLAT)) return null;
   let best = null;
   for (const wall of wallList) {                       // the nearest wall plane that the ray reaches within the wall's length, whatever the height there
      const toward = d[0] * wall.n[0] + d[2] * wall.n[2];
      if (!(Math.abs(toward) > 1e-9)) continue;
      const t = ((wall.o[0] - ray.o[0]) * wall.n[0] + (wall.o[2] - ray.o[2]) * wall.n[2]) / toward;      // along the unit ray, to the wall's plane
      if (!(t > 1e-9) || (best && t >= best.t)) continue;
      const cu = (ray.o[0] + t * d[0] - wall.o[0]) * wall.u[0] + (ray.o[2] + t * d[2] - wall.o[2]) * wall.u[2];
      if (cu < 0 || cu > wall.w) continue;
      best = { wall, cu, t };
   }
   if (!best) return null;
   const { wall, cu, t } = best, cv = Math.min(Math.max(ray.o[1] + t * d[1] - wall.o[1], 0), wall.h);
   const point = [wall.o[0] + cu * wall.u[0], wall.o[1] + cv, wall.o[2] + cu * wall.u[2]];
   return { wall, cu, cv, dist: Math.hypot(point[0] - ray.o[0], point[1] - ray.o[1], point[2] - ray.o[2]), point, clamped: true };
};

// Where a ray (the head ray, in the room frame) meets the bin, as the scene sees it: the ray passes within BIN_R + BIN_RAY_MARGIN of the bin's axis at a
// height between 0 and BIN_H + BIN_RAY_MARGIN (a cylinder a little bigger than the bin, so that it can be aimed at). Returns { dist, point } of the
// first such point in front of the ray (dist in metres along the ray), or null. A ray that starts inside that cylinder is on the bin at once
// (dist 0). `ray.d` need not be a unit vector. The caller says whether a wall hit is nearer. With `out` ({ dist, point: [x, y, z] }) the answer is written
// into it and it is returned (a frame makes no new objects); without, a new one is made.
export const rayBinHit = (ray, cfg = CONFIG, out = null) => {
   const len = Math.hypot(ray.d[0], ray.d[1], ray.d[2]);
   if (!(len > 0)) return null;
   const dx = ray.d[0] / len, dy = ray.d[1] / len, dz = ray.d[2] / len;
   const r = cfg.BIN_R + cfg.BIN_RAY_MARGIN, top = cfg.BIN_H + cfg.BIN_RAY_MARGIN;
   const fx = ray.o[0] - cfg.BIN_AT[0], fz = ray.o[2] - cfg.BIN_AT[1];
   const a = dx * dx + dz * dz, c = fx * fx + fz * fz - r * r;
   let lo = 0, hi = Infinity;
   if (a < 1e-12) {                                    // straight up or down: inside the column or not at all
      if (c > 0) return null;
   } else {
      const b = fx * dx + fz * dz, disc = b * b - a * c;
      if (disc < 0) return null;
      const sq = Math.sqrt(disc);
      lo = Math.max(lo, (-b - sq) / a); hi = (-b + sq) / a;
   }
   if (Math.abs(dy) > 1e-12) {                         // and between the floor and the top
      const t0 = (0 - ray.o[1]) / dy, t1 = (top - ray.o[1]) / dy;
      lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
   } else if (ray.o[1] < 0 || ray.o[1] > top) return null;
   if (!(lo <= hi)) return null;
   const hit = out || { dist: 0, point: [0, 0, 0] };
   hit.dist = lo;
   hit.point[0] = ray.o[0] + dx * lo; hit.point[1] = ray.o[1] + dy * lo; hit.point[2] = ray.o[2] + dz * lo;
   return hit;
};

// The yaw (in the pose's convention) of a floor-plan vector (dx, dz), meaning the yaw that turns room +x onto it.
// Hand-pair angles for the fine alignment must be measured the same way, so that the two signs agree.
export const yawOf = (dx, dz) => {
   const yaw = Math.atan2(-dz, dx);
   return yaw === 0 ? 0 : yaw;      // never -0
};

// The pose from the two touched corners, a = C0 and b = C1, both in the model frame (their heights are ignored). The yaw is the direction of a
// to b. The touches may be short of the real corners (the author cannot reach them: the boundary of the play area is near the walls) or past
// them: the difference to the measured length of the anchor wall is split evenly between the two ends, so C0 is placed that much before a
// along the line (half the shortfall; after a when the touches are too far apart) and C1 the same beyond b. Touches that are the wall's length
// apart pin C0 at a, as they always did.
// error = how far the touched distance is from the measured length of the anchor wall, in metres.
export const alignFromCorners = (a, b, length) => {
   const dx = b[0] - a[0], dz = b[2] - a[2], dist = Math.hypot(dx, dz), yaw = yawOf(dx, dz);
   const half = (length - dist) / 2, ux = Math.cos(yaw), uz = -Math.sin(yaw);       // the unit vector a -> b on the floor plan (room +x turned by the yaw)
   return { pose: { yaw, tx: a[0] - ux * half, tz: a[2] - uz * half }, error: Math.abs(dist - length) };
};

// Fine alignment, one step: slide by dMean = [dx, dz] and turn by dAngle (the same sign as yaw, see yawOf) about `pivot`
// = [x, z], the point between the hands in the model frame. Without a pivot the room turns about its own C0 corner.
// Returns a new pose.
export const nudge = (pose, dMean, dAngle, pivot = [pose.tx, pose.tz]) => {
   const c = Math.cos(dAngle), s = Math.sin(dAngle);
   const rx = pose.tx - pivot[0], rz = pose.tz - pivot[1];
   return { yaw: pose.yaw + dAngle, tx: c * rx + s * rz + pivot[0] + dMean[0], tz: -s * rx + c * rz + pivot[1] + dMean[1] };
};

export const toModel = (pose, p) => {
   const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
   return [c * p[0] + s * p[2] + pose.tx, p[1], -s * p[0] + c * p[2] + pose.tz];
};

export const toRoom = (pose, p) => dirToRoom(pose, [p[0] - pose.tx, p[1], p[2] - pose.tz]);

// A direction (or any offset) from the model frame to the room frame: the turn only, no translation.
export const dirToRoom = (pose, d) => {
   const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
   return [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]];
};
