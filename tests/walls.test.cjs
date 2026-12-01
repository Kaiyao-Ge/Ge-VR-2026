// HW11 "walls as screens" in Node: the pure modules under js/scenes/walls/ (room geometry, gestures, windows, throwing, keys),
// checked without a browser or Clay.
// Run: source ~/.nvm/nvm.sh && nvm use 18 && node tests/walls.test.cjs
const assert = require('node:assert/strict');
const load = require('./esm.cjs');

// WALLS_KEEP_GOING=1 runs on after a failed check and lists them all at the end (to see everything that is red at once).
let passed = 0;
const failed = [];
const only = process.env.WALLS_ONLY ? new RegExp(process.env.WALLS_ONLY) : null;      // WALLS_ONLY=<regex>: run only the checks whose name matches
const check = async (name, fn) => {
   if (only && !only.test(name)) return;
   try { await fn(); passed++; console.log('ok -', name); } catch (e) {
      if (!process.env.WALLS_KEEP_GOING) throw e;
      failed.push(name); console.log('FAIL -', name, '::', String(e.message).split('\n').slice(0, 3).join(' | '));
   }
};
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const nearVec = (a, b, e = 1e-9) => { assert.equal(a.length, b.length, `${a} vs ${b}`); a.forEach((x, i) => near(x, b[i], e)); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

(async () => {
   const C = await load('js/scenes/walls/config.js');
   const R = await load('js/scenes/walls/room.js');
   const L = C.ROOM.length, D = C.ROOM.depth, H = C.ROOM.height;
   const walls = R.walls();

   // ---- Task 1: config, room geometry and alignment ----

   await check('config: the room size and the shared constants', () => {
      assert.ok(L > 0 && D > 0 && H > 0, 'a room with a size');
      assert.equal(C.FOV_H_DEG, 96);
      assert.equal(C.STANDARD_FRACTION, 0.7);
      assert.equal(C.ASPECT, 16 / 10);
      assert.equal(C.MARGIN, 0.05);
      assert.equal(C.MAX_WINDOWS, 4);
   });

   await check('walls: four walls with inward normals and the right sizes', () => {
      assert.equal(walls.length, 4);
      const w0 = walls[0];
      assert.equal(w0.id, 0);
      assert.deepEqual(w0.o, [0, 0, 0]);
      assert.deepEqual(w0.u, [1, 0, 0]);
      assert.deepEqual(w0.n, [0, 0, 1]);
      assert.equal(w0.w, L);
      assert.equal(w0.h, H);
      // Walls 1-3 go round the rectangle C0 -> C1 -> C2 -> C3 -> C0.
      const corners = [[0, 0, 0], [L, 0, 0], [L, 0, D], [0, 0, D]];
      const widths = [L, D, L, D];
      const centre = [L / 2, 0, D / 2];
      walls.forEach((w, i) => {
         assert.equal(w.id, i);
         nearVec(w.o, corners[i]);
         assert.equal(w.w, widths[i]);
         assert.equal(w.h, H);
         near(Math.hypot(...w.u), 1);
         near(Math.hypot(...w.n), 1);
         near(dot(w.u, w.n), 0);
         near(w.u[1], 0); near(w.n[1], 0);
         // The wall runs from its own corner to the next one ...
         nearVec([w.o[0] + w.w * w.u[0], w.o[1] + w.w * w.u[1], w.o[2] + w.w * w.u[2]], corners[(i + 1) % 4]);
         // ... and its normal points into the room.
         assert.ok(dot([centre[0] - w.o[0], 0, centre[2] - w.o[2]], w.n) > 0, `wall ${i} normal points inward`);
         // Left to right seen from inside: facing the wall (along -n), "right" is (-n) x up, which must be u.
         const f = [-w.n[0], 0, -w.n[2]];   // facing the wall from inside means looking along -n
         nearVec([-f[2], 0, f[0]], w.u);    // right = forward x up (y up), and that is u
      });
   });

   await check('walls: the default is ROOM, and another room size is used when given', () => {
      assert.deepEqual(R.walls(), R.walls(C.ROOM));
      const big = R.walls({ length: 6, depth: 5, height: 3 });
      assert.deepEqual([big[0].w, big[1].w, big[2].w, big[3].w], [6, 5, 6, 5]);
      assert.deepEqual(big[2].o, [6, 0, 5]);
      assert.equal(big[3].h, 3);
   });

   await check('rayWallHit: a ray from the room centre along -z hits wall 0 at cu = L/2', () => {
      const hit = R.rayWallHit({ o: [L / 2, 1.5, D / 2], d: [0, 0, -1] }, walls);
      assert.ok(hit);
      assert.equal(hit.wall.id, 0);
      near(hit.cu, L / 2);
      near(hit.cv, 1.5);
      near(hit.dist, D / 2);
      nearVec(hit.point, [L / 2, 1.5, 0]);
   });

   await check('rayWallHit: the nearest forward hit, with a distance in metres even for a long direction', () => {
      // Along +x from near wall 3 it is wall 1 (not wall 3, which is behind).
      let hit = R.rayWallHit({ o: [0.5, 1, 1], d: [3, 0, 0] }, walls);
      assert.equal(hit.wall.id, 1);
      near(hit.dist, L - 0.5);
      near(hit.cu, 1);            // wall 1 runs along +z from z = 0
      // Along +z it is wall 2 and cu runs along -x, so cu = L - x.
      hit = R.rayWallHit({ o: [1, 1, 1], d: [0, 0, 1] }, walls);
      assert.equal(hit.wall.id, 2);
      near(hit.cu, L - 1);
      near(hit.dist, D - 1);
      // A slanted ray reaches the nearer of two walls.
      hit = R.rayWallHit({ o: [L - 0.2, 1, 0.5], d: [1, 0, -1] }, walls);   // wall 1 is 0.2 away, wall 0 is 0.5 away
      assert.equal(hit.wall.id, 1);
      near(hit.dist, 0.2 * Math.SQRT2);
      hit = R.rayWallHit({ o: [L - 0.5, 1, 0.2], d: [1, 0, -1] }, walls);   // now wall 0 is nearer
      assert.equal(hit.wall.id, 0);
      near(hit.cu, L - 0.5 + 0.2);   // it moves 0.2 along +x while it travels 0.2 to the wall
   });

   await check('rayWallHit: a ray above the ceiling or below the floor hits nothing', () => {
      const o = [L / 2, 1.5, D / 2];
      assert.equal(R.rayWallHit({ o, d: [0, 1, 0] }, walls), null, 'straight up');
      assert.equal(R.rayWallHit({ o, d: [0, -1, 0] }, walls), null, 'straight down');
      assert.equal(R.rayWallHit({ o, d: [0, 1, -0.1] }, walls), null, 'steeply up reaches the wall plane above the ceiling');
      assert.equal(R.rayWallHit({ o, d: [0, -1, -0.1] }, walls), null, 'steeply down reaches the wall plane below the floor');
      assert.ok(R.rayWallHit({ o, d: [0, 0.2, -1] }, walls), 'a gentle upward ray still lands on the wall');
      assert.equal(R.rayWallHit({ o, d: [0, 0, 0] }, walls), null, 'no direction, no hit');
   });

   await check('rayWallHit: a wall is hit from either side, and a wall behind the ray is not hit', () => {
      // A head just outside the aligned room, looking in: the nearest wall in front is wall 0, not the far wall 2.
      let hit = R.rayWallHit({ o: [1, 1, -0.1], d: [0, 0, 1] }, walls);
      assert.equal(hit.wall.id, 0);
      near(hit.dist, 0.1);
      near(hit.cu, 1);
      near(hit.cv, 1);
      // Further outside it is still wall 0 first (the ray reaches the plane of wall 0 before any other).
      hit = R.rayWallHit({ o: [1, 1, -1], d: [0, 0, 1] }, walls);
      assert.equal(hit.wall.id, 0);
      near(hit.dist, 1);
      // Looking out of the room from outside wall 0 there is nothing in front.
      assert.equal(R.rayWallHit({ o: [1, 1, -0.1], d: [0, 0, -1] }, walls), null);
      // A wall behind the ray is not hit: with wall 0 left out, nothing is in front of a ray going towards -z.
      assert.equal(R.rayWallHit({ o: [1, 1, 1], d: [0, 0, -1] }, [walls[1], walls[2], walls[3]]), null);
      // A ray from inside the room still meets the near wall, never one beyond it.
      hit = R.rayWallHit({ o: [1, 1, 1], d: [0, 0, -1] }, walls);
      assert.equal(hit.wall.id, 0);
      near(hit.dist, 1);
   });

   // ---- the cursor always lands on a wall (headset fix round 2) ----

   await check('cursorHit: a ray that rayWallHit answers gets the same answer, with no clamped flag', () => {
      for (const ray of [{ o: [L / 2, 1.5, D / 2], d: [0, 0, -1] }, { o: [0.5, 1, 1], d: [3, 0, 0] }, { o: [1, 1, -0.1], d: [0, 0, 1] },
                         { o: [L / 2, 1.5, D / 2], d: [0.3, 0.1, 1] }, { o: [L - 0.2, 1, 0.5], d: [1, 0, -1] }, { o: [1, 1, 1], d: [-1, 0.1, 0.3] }]) {
         const want = R.rayWallHit(ray, walls), got = R.cursorHit(ray, walls);
         assert.ok(want, 'a ray that hits a wall');
         assert.deepEqual(got, want);
         assert.ok(!('clamped' in got), 'a real hit is not clamped');
      }
   });

   await check('cursorHit: a ray that leaves over the ceiling lands at the top of the wall it leaves by (cv = h), one into the floor at its foot (cv = 0)', () => {
      const o = [L / 2, 1.6, D / 2];
      // Up and to the right: rayWallHit finds nothing (the ray is far above the 2.65 m wall when it gets to wall 1).
      let ray = { o, d: [1, 2, 0] };
      assert.equal(R.rayWallHit(ray, walls), null);
      let hit = R.cursorHit(ray, walls);
      assert.ok(hit);
      assert.equal(hit.wall, walls[1]);
      assert.equal(hit.clamped, true);
      near(hit.cu, D / 2); near(hit.cv, H);
      nearVec(hit.point, [L, H, D / 2]);
      near(hit.dist, Math.hypot(L / 2, H - 1.6), 1e-9);
      // Into the floor, to the right: the foot of the same wall.
      ray = { o, d: [1, -2, 0] };
      assert.equal(R.rayWallHit(ray, walls), null);
      hit = R.cursorHit(ray, walls);
      assert.equal(hit.wall, walls[1]);
      assert.equal(hit.clamped, true);
      near(hit.cu, D / 2); near(hit.cv, 0);
      nearVec(hit.point, [L, 0, D / 2]);
      near(hit.dist, Math.hypot(L / 2, 1.6), 1e-9);
      // The author's headset session: the head was at eye height looking up at their hand, over the ceiling line of the anchor wall.
      // A slanted ray towards wall 0, not a unit vector: cu is where the floor plan meets the wall.
      ray = { o: [1, 1.5, 1], d: [0.5, 3, -1] };
      assert.equal(R.rayWallHit(ray, walls), null);
      hit = R.cursorHit(ray, walls);
      assert.equal(hit.wall, walls[0]);
      near(hit.cu, 1.5); near(hit.cv, H);
      nearVec(hit.point, [1.5, H, 0]);
      near(hit.dist, Math.hypot(0.5, H - 1.5, 1), 1e-9);
      // The other two walls too, and a head outside the room that looks in over the ceiling (a wall is hit from either side).
      hit = R.cursorHit({ o, d: [0, 1.5, 1] }, walls);
      assert.equal(hit.wall, walls[2]); near(hit.cu, L / 2); near(hit.cv, H); assert.equal(hit.clamped, true);
      hit = R.cursorHit({ o, d: [-1, -3, 0.2] }, walls);
      assert.equal(hit.wall, walls[3]); near(hit.cv, 0); near(hit.cu, D / 2 - 0.2 * (L / 2)); assert.equal(hit.clamped, true);
      hit = R.cursorHit({ o: [1, 1, -1], d: [0, 2, 1] }, walls);
      assert.equal(hit.wall, walls[0]); near(hit.cu, 1); near(hit.cv, H); near(hit.dist, Math.hypot(1, H - 1), 1e-9); assert.equal(hit.clamped, true);
   });

   await check('cursorHit: nothing only when the ray has no floor-plan direction (straight up or down, or no direction at all) or meets no wall (a head outside, looking away)', () => {
      const o = [L / 2, 1.6, D / 2];
      assert.equal(R.cursorHit({ o, d: [0, 1, 0] }, walls), null, 'straight up');
      assert.equal(R.cursorHit({ o, d: [0, -1, 0] }, walls), null, 'straight down');
      assert.equal(R.cursorHit({ o, d: [0, 5, 0] }, walls), null, 'the direction need not be a unit vector');
      assert.equal(R.cursorHit({ o, d: [0, 0, 0] }, walls), null, 'no direction');
      assert.equal(R.cursorHit({ o, d: [0, 1, 0.0005] }, walls), null, 'a floor-plan direction shorter than 1e-3');
      const steep = R.cursorHit({ o, d: [0, 1, 0.01] }, walls);
      assert.ok(steep && steep.clamped && steep.wall.id === 2, 'just above that limit it lands on the wall it leans to');
      assert.equal(R.cursorHit({ o: [1, 1, -1], d: [0, 1, -1] }, walls), null, 'outside, looking away from the room');
      assert.equal(R.cursorHit({ o: [L + 2, 1, D / 2], d: [1, 0.5, 0] }, walls), null, 'outside, looking away (the other side)');
   });

   await check('cursorHit: every direction from inside the room lands on a wall within its extent, on its plane; the real hits are rayWallHit\'s own', () => {
      let clamped = 0, real = 0;
      for (const o of [[L / 2, 1.6, D / 2], [0.6, 0.4, 0.5], [L - 0.3, 2.4, D - 0.2]]) {
         for (let az = 0; az < 360; az += 7.3) for (let el = -89; el <= 89; el += 4.1) {
            const a = az * Math.PI / 180, e = el * Math.PI / 180;
            const ray = { o, d: [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)] };
            const hit = R.cursorHit(ray, walls), real0 = R.rayWallHit(ray, walls);
            assert.ok(hit, `az ${az} el ${el}`);
            assert.ok(hit.cu >= 0 && hit.cu <= hit.wall.w && hit.cv >= 0 && hit.cv <= H, `inside the wall: ${hit.cu} ${hit.cv}`);
            near(dot([hit.point[0] - hit.wall.o[0], 0, hit.point[2] - hit.wall.o[2]], hit.wall.n), 0, 1e-9);
            near(hit.point[1], hit.cv, 1e-9);
            near(Math.hypot(hit.point[0] - o[0], hit.point[1] - o[1], hit.point[2] - o[2]), hit.dist, 1e-9);
            if (real0) { real++; assert.deepEqual(hit, real0); } else { clamped++; assert.equal(hit.clamped, true); assert.ok(hit.cv === 0 || hit.cv === H, 'at the top or the foot'); }
         }
      }
      assert.ok(real > 100 && clamped > 100, `both kinds were seen: ${real} real, ${clamped} clamped`);
   });

   await check('alignFromCorners: corners (1,0,2) and (1,0,2-L) give yaw +pi/2 (rotY as Clay mRotateY) and translation (1,.,2), error 0', () => {
      const { pose, error } = R.alignFromCorners([1, 0, 2], [1, 0, 2 - L], L);
      near(pose.yaw, Math.PI / 2);
      near(pose.tx, 1);
      near(pose.tz, 2);
      near(error, 0);
      // The corners land where they were touched: C0 on a, C1 on b.
      nearVec(R.toModel(pose, [0, 0, 0]), [1, 0, 2]);
      nearVec(R.toModel(pose, [L, 0, 0]), [1, 0, 2 - L]);
      // The room's interior lies on the side of its wall 0 that the model's +x points to (room +z -> model +x).
      nearVec(R.toModel(pose, [0, 0, 1]), [2, 0, 2]);
   });

   await check('alignFromCorners: other directions, a tilted pair, and a model-frame y that is ignored', () => {
      // Wall 0 running along model +x: no turn.
      let r = R.alignFromCorners([0.5, 0, 0.5], [0.5 + L, 0, 0.5], L);
      near(r.pose.yaw, 0); near(r.pose.tx, 0.5); near(r.pose.tz, 0.5); near(r.error, 0);
      // Along model +z: room +x -> model +z, which is yaw = -pi/2.
      r = R.alignFromCorners([0, 0, 0], [0, 0, L], L);
      near(r.pose.yaw, -Math.PI / 2);
      nearVec(R.toModel(r.pose, [L, 0, 0]), [0, 0, L]);
      // Along model -x: yaw = pi (either sign).
      r = R.alignFromCorners([0, 0, 0], [-L, 0, 0], L);
      near(Math.abs(r.pose.yaw), Math.PI);
      nearVec(R.toModel(r.pose, [L, 0, 0]), [-L, 0, 0]);
      // A tilted pair, with different heights for the two fingertips: the height plays no part.
      const a = [0.3, 1.1, -0.4], b = [0.3 + L * Math.cos(0.4), 1.7, -0.4 - L * Math.sin(0.4)];
      r = R.alignFromCorners(a, b, L);
      near(r.pose.yaw, 0.4);
      near(r.error, 0);
      nearVec(R.toModel(r.pose, [L, 0, 0]), [b[0], 0, b[2]]);
      // Both corners on one spot: no direction to read, so no turn, and the error is the whole length.
      r = R.alignFromCorners([1, 0, 1], [1, 0, 1], L);
      assert.equal(r.pose.yaw, 0);
      near(r.error, L);
   });

   await check('alignFromCorners: touches short of the corners (or past them) are centred: the shortfall is split between the two ends, so the room is not shifted along the wall', () => {
      // The author cannot reach the real corners: both touches 0.1 m inside each end of the 3.93 m wall. The real pose is recovered, not shifted by 0.1 m.
      const truth = { yaw: 0.7, tx: 1.3, tz: -0.4 };
      const place = (cu) => R.toModel(truth, [cu, 1.2, 0]);
      for (const [inA, inB] of [[0.1, 0.1], [0.12, 0.08], [-0.1, -0.1], [0.2, 0], [0, 0.2], [0.18, -0.02]]) {
         const a = place(inA), b = place(L - inB);
         const { pose, error } = R.alignFromCorners(a, b, L);
         near(error, Math.abs(L - inA - inB - L), 1e-9);
         near(pose.yaw, truth.yaw, 1e-12);
         // C0 and C1 of the room are where the touches would be if they had been at the corners, the shortfall split evenly: the midpoint of the touches is the wall's midpoint.
         const mid = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
         const mid0 = R.toModel(pose, [L / 2, 0, 0]);
         near(mid0[0], mid[0], 1e-9); near(mid0[2], mid[1], 1e-9);
         // With touches symmetric about the middle of the wall the room is exactly the real one; with an uneven shortfall it is off by half of the difference only.
         const c0 = R.toModel(pose, [0, 0, 0]), c1 = R.toModel(pose, [L, 0, 0]);
         const real0 = R.toModel(truth, [0, 0, 0]), real1 = R.toModel(truth, [L, 0, 0]);
         const shift = (inA - inB) / 2;                     // the middle of the touches is this far along the wall from the real middle
         const ux = [Math.cos(truth.yaw), -Math.sin(truth.yaw)];
         near(c0[0], real0[0] + ux[0] * shift, 1e-9); near(c0[2], real0[2] + ux[1] * shift, 1e-9);
         near(c1[0], real1[0] + ux[0] * shift, 1e-9); near(c1[2], real1[2] + ux[1] * shift, 1e-9);
      }
      // Symmetric shortfall or excess: C0 and C1 at the real corners within 1e-9.
      for (const inside of [0.1, 0.25, -0.15]) {
         const { pose } = R.alignFromCorners(place(inside), place(L - inside), L);
         nearVec(R.toModel(pose, [0, 0, 0]), R.toModel(truth, [0, 0, 0]), 1e-9);
         nearVec(R.toModel(pose, [L, 0, 0]), R.toModel(truth, [L, 0, 0]), 1e-9);
      }
      // Heights are still ignored, and a touch that is exactly the wall's length is pinned at the first touch as before.
      const flat = R.alignFromCorners([1, 0.3, 2], [1, 1.9, 2 - (L - 0.2)], L);
      nearVec(R.toModel(flat.pose, [0, 0, 0]), [1, 0, 2 + 0.1], 1e-9);
      nearVec(R.toModel(flat.pose, [L, 0, 0]), [1, 0, 2 + 0.1 - L], 1e-9);
      const exact = R.alignFromCorners([1, 0, 2], [1, 0, 2 - L], L);
      nearVec(R.toModel(exact.pose, [0, 0, 0]), [1, 0, 2], 1e-12);
   });

   await check('alignFromCorners reports error 0.1 when |ab| = L-0.1', () => {
      const { pose, error } = R.alignFromCorners([1, 0, 2], [1, 0, 2 - (L - 0.1)], L);
      near(error, 0.1, 1e-9);
      near(pose.yaw, Math.PI / 2);
      // A distance that is too long gives the same error.
      near(R.alignFromCorners([1, 0, 2], [1, 0, 2 - (L + 0.1)], L).error, 0.1, 1e-9);
      // Only the floor plan counts (a height difference of 0.5 m adds nothing).
      near(R.alignFromCorners([1, 0, 2], [1, 0.5, 2 - L], L).error, 0, 1e-9);
   });

   await check('the pose convention is the one of Clay mRotateY (column-major, x\' = cos x + sin z, z\' = -sin x + cos z)', async () => {
      const cg = await load('js/render/core/cg.js');
      for (const yaw of [0, 0.7, Math.PI / 2, -2.3, 3]) {
         const m = cg.mRotateY(yaw);
         // The matrix applied to a point, column-major as Clay does it (the translation is in m[12..14], zero here).
         const apply = p => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2],
                             m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
         for (const p of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1.3, 0.4, -2.1]]) {
            const pose = { yaw, tx: 0, tz: 0 };
            nearVec(R.toModel(pose, p), apply(p), 1e-12);
            nearVec(R.dirToRoom(pose, apply(p)), p, 1e-12);
         }
         // alignFromCorners finds the yaw whose mRotateY carries room +x onto the corners' direction.
         const b = [m[0] * L, 0, m[2] * L];
         near(R.alignFromCorners([0, 0, 0], b, L).pose.yaw, Math.atan2(Math.sin(yaw), Math.cos(yaw)), 1e-12);
      }
   });

   await check('toRoom(toModel(p)) = p, toModel(toRoom(p)) = p, and dirToRoom ignores the translation', () => {
      const poses = [{ yaw: 0, tx: 0, tz: 0 }, { yaw: Math.PI / 2, tx: 1, tz: 2 }, { yaw: -0.8, tx: -3.2, tz: 0.7 },
                     R.alignFromCorners([1, 0, 2], [1, 0, 2 - L], L).pose];
      for (const pose of poses) {
         for (const p of [[0, 0, 0], [1, 2, 3], [-2.5, 1.7, 0.4], [L, 0, D]]) {
            nearVec(R.toRoom(pose, R.toModel(pose, p)), p, 1e-12);
            nearVec(R.toModel(pose, R.toRoom(pose, p)), p, 1e-12);
            near(R.toModel(pose, p)[1], p[1]);   // height is untouched
         }
         // A direction: only the turn, and its length stays.
         const d = [0.3, -0.5, 1.2];
         const dr = R.dirToRoom(pose, d);
         near(Math.hypot(...dr), Math.hypot(...d), 1e-12);
         near(dr[1], d[1]);
         nearVec(R.dirToRoom(pose, [0, 0, 0]), [0, 0, 0]);
         // dirToRoom is toRoom without the translation.
         nearVec(R.dirToRoom(pose, d), R.toRoom(pose, [pose.tx + d[0], d[1], pose.tz + d[2]]), 1e-12);
      }
      // After aligning on the corners of the example: model -z is room +x.
      nearVec(R.dirToRoom(poses[3], [0, 0, -1]), [1, 0, 0], 1e-12);
   });

   await check('nudge turns about the mean point, not the origin', () => {
      const pose = { yaw: 0.3, tx: 1, tz: 2 };
      const mean = [2, 1];                                   // where the hands are, in the model frame (x, z)
      const roomPoint = R.toRoom(pose, [mean[0], 0, mean[1]]);   // the room point that is under the hands
      // Pure turn: the room point under the hands stays under the hands.
      let p2 = R.nudge(pose, [0, 0], 0.5, mean);
      near(p2.yaw, 0.8);
      nearVec(R.toModel(p2, roomPoint), [mean[0], 0, mean[1]], 1e-12);
      // Slide and turn: the point under the hands follows the mean motion.
      p2 = R.nudge(pose, [0.2, -0.1], -0.4, mean);
      near(p2.yaw, -0.1);
      nearVec(R.toModel(p2, roomPoint), [mean[0] + 0.2, 0, mean[1] - 0.1], 1e-12);
      // A point away from the hands moves on a circle around the hands (its distance from them stays).
      const far = R.toModel(pose, [3, 0, 1]);
      const far2 = R.toModel(R.nudge(pose, [0, 0], 0.5, mean), R.toRoom(pose, far));
      near(Math.hypot(far2[0] - mean[0], far2[2] - mean[1]), Math.hypot(far[0] - mean[0], far[2] - mean[1]), 1e-12);
      // The turn is not about the model origin: the room corner is not simply rotated about (0,0).
      const c0 = R.toModel(R.nudge(pose, [0, 0], 0.5, mean), [0, 0, 0]);
      const aboutOrigin = [Math.cos(0.5) * 1 + Math.sin(0.5) * 2, -Math.sin(0.5) * 1 + Math.cos(0.5) * 2];
      assert.ok(Math.hypot(c0[0] - aboutOrigin[0], c0[2] - aboutOrigin[1]) > 0.1);
      // With no mean point given it turns about the room's own C0 corner, and the pose is not mutated.
      p2 = R.nudge(pose, [0.1, 0.2], 0.25);
      near(p2.yaw, 0.55); near(p2.tx, 1.1); near(p2.tz, 2.2);
      assert.deepEqual(pose, { yaw: 0.3, tx: 1, tz: 2 });
      // No change at all returns an equal pose.
      assert.deepEqual(R.nudge(pose, [0, 0], 0, mean), pose);
   });

   // ---- Task 2: gestures from joints ----

   const G = await load('js/scenes/walls/gestures.js');

   // Synthetic hands. A hand is { joints: [25 x [x, y, z]] }, joint index 5 * finger + joint: finger 0 is the thumb, then index,
   // middle, ring, pinky; (0,0) is the wrist, the tips are 4, 9, 14, 19, 24, the knuckles 6, 11, 16, 21. The model is a rough adult
   // hand (about 19 cm from the wrist to the middle fingertip): fingers are straight when open and curl towards the palm.
   const KNUCKLE = [
      { x: -0.030, z: 0.095, len: [0.042, 0.025, 0.021] },   // index
      { x: -0.010, z: 0.098, len: [0.046, 0.028, 0.022] },   // middle
      { x:  0.010, z: 0.094, len: [0.043, 0.026, 0.021] },   // ring
      { x:  0.028, z: 0.088, len: [0.034, 0.020, 0.018] },   // pinky
   ];
   const fingerJoints = (k, curl) => {
      // The bends add up along the finger: knuckle, then the two middle joints.
      const a1 = curl * 1.5, a2 = a1 + curl * 1.75, a3 = a2 + curl * 1.2;
      const along = (p, a, len) => [p[0], p[1] - Math.sin(a) * len, p[2] + Math.cos(a) * len];
      const base = [k.x, 0, k.z], j2 = along(base, a1, k.len[0]), j3 = along(j2, a2, k.len[1]), tip = along(j3, a3, k.len[2]);
      return [[k.x * 0.6, 0, k.z * 0.45], base, j2, j3, tip];
   };
   const OPEN_THUMB = [[-0.020, -0.005, 0.030], [-0.040, -0.005, 0.058], [-0.055, 0, 0.082], [-0.065, 0, 0.100]];
   // curls: the four fingers; gap: thumb tip to index tip. The fist keeps its thumb on the index, as real fists often do.
   const POSES = {
      open:  { curls: [0, 0, 0, 0],             gap: 0.09 },
      pinch: { curls: [0.5, 0.15, 0.15, 0.15],  gap: 0.01 },
      fist:  { curls: [1, 1, 1, 1],             gap: 0.012 },
      point: { curls: [0, 1, 1, 1],             gap: 0.08 },
      rest:  { curls: [0.4, 0.4, 0.4, 0.4],     gap: 0.04 },   // relaxed fingers over a keyboard
   };
   // hand(pose, { at: wrist position (default [0,1,0]), tip: put the index tip here instead, yaw: turn about y in the room pose's
   // sense, gap, curls })
   const DEFAULT_POINT = [0, 1.681, 0.5];   // where the framework leaves the joints of a hand that is not tracked (as seen in the author's first session)
   const hand = (pose, o = {}) => {
      if (pose === 'collapsed') {            // all 25 joints at one point (o.at, else the default point), each off by at most o.jitter metres
         const at = o.at || DEFAULT_POINT, j = o.jitter || 0;
         return { joints: Array.from({ length: 25 }, (_, i) => [at[0] + j * Math.sin(7 * i + 1), at[1] + j * Math.sin(11 * i + 2), at[2] + j * Math.sin(13 * i + 3)]) };
      }
      const P = POSES[pose];
      const joints = new Array(25);
      joints[0] = [0, 0, 0];
      (o.curls || P.curls).forEach((c, i) => fingerJoints(KNUCKLE[i], c).forEach((p, j) => { joints[5 * (i + 1) + j] = p; }));
      // The thumb tip sits `gap` metres from the index tip; the other thumb joints are spread between the open thumb and it.
      const target = [0, 1, 2].map(k => joints[9][k] + (o.gap ?? P.gap) * [-0.8, 0.6, 0][k]);
      OPEN_THUMB.forEach((p, n) => { joints[1 + n] = p.map((x, k) => x + (target[k] - OPEN_THUMB[3][k]) * (n + 1) / 4); });
      const c = Math.cos(o.yaw || 0), s = Math.sin(o.yaw || 0);
      const turned = joints.map(p => [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]);
      const shift = o.tip ? [0, 1, 2].map(k => o.tip[k] - turned[9][k]) : (o.at || [0, 1, 0]);
      return { joints: turned.map(p => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]]) };
   };

   const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
   const mid3 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
   const pinchPoint = h => mid3(h.joints[4], h.joints[9]);
   const palmOf = J => [0, 1, 2].map(k => [J[0], J[6], J[11], J[16], J[21]].reduce((sum, p) => sum + p[k], 0) / 5);
   const reachOf = J => Math.max(...[9, 14, 19, 24].map(i => dist3(J[i], palmOf(J))));
   // The four curls that give an open-thumbed hand this reach (a fist is 0.036 m, a relaxed hand 0.064-0.078, an open hand 0.10-0.12).
   const curlsFor = reach => {
      let lo = 0, hi = 1.1;
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (reachOf(hand('open', { curls: [m, m, m, m] }).joints) > reach) lo = m; else hi = m; }
      return [lo, lo, lo, lo];
   };

   // Playing frames into an engine for `until` seconds, at 60 Hz unless said otherwise, starting at time `from`. handsAt(t) ->
   // { left, right }. Every returned event gets the frame time `t` added (the engine itself does not report times). The walls
   // are given only to the wall touch checks: the other checks hold their hands anywhere, even at a corner of the room.
   const DT = 1 / 60;
   const play = (g, handsAt, until, { dt = DT, wallList = [], from = 0 } = {}) => {
      const out = [];
      for (let i = 0; i * dt < until - 1e-9; i++) {
         const t = from + i * dt;
         for (const e of g.step({ t, head: null, hands: handsAt(t) }, wallList)) out.push({ ...e, t });
      }
      return out;
   };
   // A one-hand script: [seconds, pose, opts] steps, one after another; opts may be a function of the time since the step began;
   // a pose of null is a hand that is not tracked.
   const script = (steps, side = 'right') => {
      const spans = [];
      let t0 = 0;
      for (const st of steps) { spans.push([t0, t0 + st[0], st]); t0 += st[0]; }
      const at = t => {
         const [from, , st] = spans.find(sp => t >= sp[0] - 1e-9 && t < sp[1] - 1e-9) || spans[spans.length - 1];
         const h = st[1] ? hand(st[1], typeof st[2] === 'function' ? st[2](t - from) : st[2]) : null;
         return { left: side === 'left' ? h : null, right: side === 'right' ? h : null };
      };
      return { at, end: t0 };
   };
   const run = (steps, opts) => {
      const sc = script(steps);
      const g = G.createGestures(C);
      return play(g, sc.at, sc.end, opts);
   };
   const types = events => events.map(e => e.type);

   await check('test hands: the poses are what their names say (so the gesture tests mean something)', () => {
      const gapOf = h => dist3(h.joints[4], h.joints[9]);
      for (const pose of Object.keys(POSES)) assert.equal(hand(pose).joints.length, 25, pose);
      let h = hand('open');
      assert.ok(reachOf(h.joints) > C.FIST_OFF_R && gapOf(h) > C.PINCH_OFF, 'open: fingers out, thumb away');
      h = hand('pinch');
      assert.ok(gapOf(h) < C.PINCH_ON && reachOf(h.joints) > C.FIST_OFF_R, 'pinch: thumb on index, the other fingers out');
      h = hand('fist');
      assert.ok(reachOf(h.joints) < C.FIST_STRICT_R && gapOf(h) < C.PINCH_ON, 'fist: tips in the palm (a strict fist) and the thumb on the index');
      h = hand('point');
      assert.ok(dist3(h.joints[9], palmOf(h.joints)) > C.FIST_OFF_R && gapOf(h) > C.PINCH_OFF, 'point: index out');
      assert.ok([14, 19, 24].every(i => dist3(h.joints[i], palmOf(h.joints)) < C.FIST_R), 'point: other fingers curled');
      h = hand('rest');
      assert.ok(reachOf(h.joints) > C.FIST_R, 'rest: curled but not a fist');
      // The options: exact gap, the index tip placed, a turn that keeps the shape.
      near(gapOf(hand('open', { gap: 0.033 })), 0.033, 1e-12);
      nearVec(hand('point', { tip: [1, 2, 3] }).joints[9], [1, 2, 3], 1e-12);
      const a = hand('pinch'), b = hand('pinch', { yaw: 0.9 });
      near(dist3(a.joints[9], a.joints[24]), dist3(b.joints[9], b.joints[24]), 1e-12);
   });

   await check('config: the gesture thresholds', () => {
      assert.equal(C.PINCH_ON, 0.02);
      assert.equal(C.PINCH_OFF, 0.035);
      assert.equal(C.PINCH_MIN_S, 0.08);
      // A fist is a tight one: the author's relaxed hands measured 0.064-0.078 m of reach and the tighter fists 0.057-0.06 m, so a relaxed hand is no fist.
      assert.equal(C.FIST_R, 0.065);
      assert.equal(C.FIST_OFF_R, 0.085);
      assert.equal(C.FIST_MIN_S, 0.25);
      assert.equal(C.FIST_STRICT_R, 0.06);
      // The double pinch is as quick as a real hand makes it: two pinches 0.8 s apart (down to down), the first held under 0.5 s, 6 cm of wrist wobble.
      assert.equal(C.DOUBLE_S, 0.8);
      assert.equal(C.DOUBLE_HOLD_S, 0.5);
      assert.equal(C.DOUBLE_MOVE, 0.06);
      // A hand whose joints are all within 5 cm of one another is not a hand, it is a hand that is not tracked.
      assert.equal(C.HAND_MIN_SPREAD, 0.05);
      assert.equal(C.TOUCH_HOVER, 0.065);
      // A press within 3.5 cm: on the headset a finger flat on the real wall read 0-2.8 cm from the aligned wall and the attempts that missed 2.8 cm
      // came to 2.9-3.9 cm (the fingertip joint sits short of the skin, and the alignment is a centimetre or two off).
      assert.equal(C.TOUCH_PRESS, 0.035);
      assert.equal(C.TOUCH_RELEASE, 0.055);
      assert.equal(C.VEL_WINDOW_S, 0.12);
      // Hysteresis: each "off" threshold is looser than its "on".
      assert.ok(C.PINCH_OFF > C.PINCH_ON && C.FIST_OFF_R > C.FIST_R && C.TOUCH_RELEASE > C.TOUCH_PRESS && C.TOUCH_HOVER > C.TOUCH_RELEASE);
   });

   await check('pinch: one pinchDown after the minimum hold and one pinchUp, with the pinch point', () => {
      const events = run([[0.3, 'open'], [0.5, 'pinch'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp']);
      const [down, up] = events;
      assert.equal(down.hand, 'right');
      assert.equal(up.hand, 'right');
      near(down.t, 0.3 + C.PINCH_MIN_S, DT + 1e-9);     // the fingers met at 0.3 s, the pinch counts PINCH_MIN_S later
      near(up.t, 0.8, DT + 1e-9);                        // and ends as the thumb leaves
      assert.equal(up.lost, undefined);
      nearVec(down.at, pinchPoint(hand('pinch')), 1e-9);   // the point between thumb tip and index tip
      nearVec(up.at, pinchPoint(hand('open')), 1e-9);
      // The left hand has its own state and its own name.
      const left = play(G.createGestures(C), script([[0.3, 'open'], [0.3, 'pinch'], [0.2, 'open']], 'left').at, 0.8);
      assert.deepEqual(types(left), ['pinchDown', 'pinchUp']);
      assert.equal(left[0].hand, 'left');
   });

   await check('pinch: hysteresis between PINCH_ON and PINCH_OFF, and a dip shorter than PINCH_MIN_S is no pinch', () => {
      // A gap between ON and OFF never starts a pinch.
      assert.deepEqual(run([[0.2, 'open'], [0.5, 'pinch', { gap: 0.027 }]]), []);
      // Once pinching, a gap inside the band keeps the pinch; above OFF it ends.
      let events = run([[0.2, 'open'], [0.3, 'pinch'], [0.4, 'pinch', { gap: 0.03 }], [0.2, 'pinch', { gap: 0.04 }]]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp']);
      near(events[1].t, 0.9, DT + 1e-9);
      // A 50 ms dip is no pinch, a 120 ms one is.
      assert.deepEqual(run([[0.2, 'open'], [0.05, 'pinch'], [0.3, 'open']]), []);
      assert.deepEqual(types(run([[0.2, 'open'], [0.12, 'pinch'], [0.3, 'open']])), ['pinchDown', 'pinchUp']);
      // A dip that goes on in the hysteresis band does not grow into a pinch: the time under PINCH_ON is what counts.
      assert.deepEqual(run([[0.2, 'open'], [0.05, 'pinch'], [0.4, 'pinch', { gap: 0.03 }], [0.2, 'open']]), []);
      // A hand that arrives already pinching is no pinch until it has opened once.
      events = run([[0.4, 'pinch'], [0.2, 'open'], [0.3, 'pinch'], [0.2, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp']);
      assert.ok(events[0].t > 0.6, 'the pinch is the second one');
   });

   await check('double pinch: two quick pinches on one hand give one doublePinch, at the second pinchDown (not at its release)', () => {
      let events = run([[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.15, 'pinch'], [0.4, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'pinchDown', 'doublePinch', 'pinchUp']);
      const dp = events[3];
      assert.equal(dp.hand, 'right');
      assert.equal(dp.t, events[2].t, 'in the frame of the second pinchDown: the feedback is at once, while the fingers are still together');
      assert.ok(dp.t < events[4].t, 'and before the second pinch is released');
      nearVec(dp.at, events[2].at);
      // A third quick pinch starts afresh: pinches 2 and 3 do not make another double pinch.
      events = run([[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.15, 'pinch'], [0.4, 'open']]);
      assert.equal(types(events).filter(x => x === 'doublePinch').length, 1);
      // Pinches on two different hands are not a double pinch.
      const g = G.createGestures(C);
      const both = play(g, t => ({ left: hand(t >= 0.3 && t < 0.45 ? 'pinch' : 'open', { at: [-0.2, 1, 0] }),
                                   right: hand(t >= 0.6 && t < 0.75 ? 'pinch' : 'open', { at: [0.2, 1, 0] }) }), 1.2);
      assert.equal(types(both).filter(x => x === 'doublePinch').length, 0);
      assert.equal(types(both).filter(x => x === 'pinchDown').length, 2);
   });

   await check('double pinch: the intervals of a real hand count (0.33, 0.50 and 0.69 s down to down, the author\'s own), 1.0 s apart is two pinches', () => {
      const count = gapS => types(run([[0.3, 'open'], [0.15, 'pinch'], [gapS - 0.15, 'open'], [0.15, 'pinch'], [0.4, 'open']])).filter(x => x === 'doublePinch').length;
      for (const downToDown of [0.33, 0.50, 0.69, 0.75]) assert.equal(count(downToDown), 1, `${downToDown} s down to down`);
      for (const downToDown of [0.9, 1.0, 1.5]) assert.equal(count(downToDown), 0, `${downToDown} s down to down`);
      // The first pinch may be held for nearly DOUBLE_HOLD_S (0.5 s), and the second one is let go whenever the hand likes.
      const held = (first, second) => types(run([[0.3, 'open'], [first, 'pinch'], [0.1, 'open'], [second, 'pinch'], [0.4, 'open']])).filter(x => x === 'doublePinch').length;
      assert.equal(held(0.4, 0.15), 1, 'first pinch held 0.4 s');
      assert.equal(held(0.15, 0.9), 1, 'the second pinch\'s own length is not checked: the double pinch was sent when it began');
      assert.equal(held(0.7, 0.15), 0, 'first pinch held 0.7 s');
   });

   await check('double pinch: not when the first pinch is held long, the pinches are far apart in time, or the hand moves between them (more than DOUBLE_MOVE)', () => {
      const count = steps => types(run(steps)).filter(x => x === 'doublePinch').length;
      assert.equal(count([[0.3, 'open'], [0.15, 'pinch'], [1.0, 'open'], [0.15, 'pinch'], [0.3, 'open']]), 0, 'second pinch too late');
      assert.equal(count([[0.3, 'open'], [0.7, 'pinch'], [0.15, 'open'], [0.15, 'pinch'], [0.3, 'open']]), 0, 'first pinch held long');
      // The hand moves 8 cm between the pinches (DOUBLE_MOVE is 6 cm) ...
      assert.equal(count([[0.3, 'open'], [0.15, 'pinch'], [0.1, 'open'], [0.1, 'open', { at: [0.08, 1, 0] }],
                          [0.15, 'pinch', { at: [0.08, 1, 0] }], [0.3, 'open', { at: [0.08, 1, 0] }]]), 0, 'moved between');
      // ... or travels 12 cm in the 0.08 s that the second pinch takes to count (the wrist counts up to the frame of the second pinchDown).
      assert.equal(count([[0.3, 'open'], [0.15, 'pinch'], [0.1, 'open'], [0.3, 'pinch', d => ({ at: [1.5 * d, 1, 0] })], [0.3, 'open', { at: [0.45, 1, 0] }]]), 0, 'moved into the second pinch');
      // A wobble of 2 cm, even of 5 cm, is still a double pinch.
      for (const wobble of [0.02, 0.05]) assert.equal(count([[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open', { at: [wobble, 1, 0] }], [0.15, 'pinch', { at: [wobble, 1, 0] }],
                                                              [0.3, 'open']]), 1, `a wobble of ${wobble} m`);
   });

   await check('double pinch: a pinch that is held and dragged is not a double pinch (and no pinch that follows it is the second of one)', () => {
      // One pinch held 0.8 s and dragged 12 cm: never a double pinch.
      const drag = [[0.3, 'open'], [0.8, 'pinch', d => ({ at: [0.15 * d, 1, 0] })], [0.4, 'open', { at: [0.12, 1, 0] }]];
      assert.equal(types(run(drag)).filter(x => x === 'doublePinch').length, 0, 'a pinch-hold-drag');
      // ... and the quick pinch after it does not pair with it: the first pinch was held longer than DOUBLE_HOLD_S.
      assert.equal(types(run([...drag, [0.15, 'pinch', { at: [0.12, 1, 0] }], [0.4, 'open', { at: [0.12, 1, 0] }]])).filter(x => x === 'doublePinch').length, 0, 'a pinch right after a pinch-hold-drag');
      // A pinch-hold-drag that follows a quick pinch is a double pinch from its first frame on (what comes later is the pinch's business).
      const events = run([[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.8, 'pinch', d => ({ at: [0.01 * d, 1, 0] })], [0.4, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'pinchDown', 'doublePinch', 'pinchUp']);
   });

   await check('fist: fistDown after FIST_MIN_S, fistUp on opening, and never a pinch although the thumb rests on the index', () => {
      const events = run([[0.3, 'open'], [0.6, 'fist'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp']);
      const [down, up] = events;
      assert.equal(down.hand, 'right');
      near(down.t, 0.3 + C.FIST_MIN_S, DT + 1e-9);
      near(up.t, 0.9, DT + 1e-9);
      nearVec(down.at, palmOf(hand('fist').joints), 1e-9);   // the palm centre: the wrist and the four finger bases
      assert.equal(up.lost, undefined);
      // The hysteresis: a fist that opens a little (all tips still within FIST_OFF_R) stays a fist.
      const loose = { curls: [0.6, 0.6, 0.6, 0.6] };       // reach 0.076: between FIST_R (0.065) and FIST_OFF_R (0.085)
      assert.ok(reachOf(hand('fist', loose).joints) > C.FIST_R && reachOf(hand('fist', loose).joints) < C.FIST_OFF_R);
      const looser = run([[0.3, 'open'], [0.3, 'fist'], [0.4, 'fist', loose], [0.2, 'open']]);
      assert.deepEqual(types(looser), ['fistDown', 'fistUp']);
      near(looser[1].t, 1.0, DT + 1e-9);   // the fist ends when the hand opens (1.0 s), not when it loosens (0.6 s)
      assert.deepEqual(run([[0.3, 'open'], [0.6, 'fist', { ...loose, gap: 0.06 }], [0.2, 'open']]), [], 'a loose hand from the start is no fist');
   });

   await check('fist beats pinch: closing into or opening out of a fist with the thumb on the index gives no spurious pinch', () => {
      // The thumb reaches the index for 40 ms just before the fist closes: too short to be a pinch.
      let events = run([[0.3, 'open'], [0.04, 'pinch'], [0.5, 'fist'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp']);
      // After the fist the thumb stays on the index while the other fingers open: not a pinch until the thumb has left once.
      events = run([[0.3, 'open'], [0.5, 'fist'], [0.4, 'pinch'], [0.2, 'open'], [0.3, 'pinch'], [0.2, 'open']]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp', 'pinchDown', 'pinchUp']);
      assert.ok(events[2].t > 1.4, 'the pinch is the later one');
      // A real pinch that is held, then closes into a fist: the pinch ends (not lost), the fist follows after its hold.
      events = run([[0.3, 'open'], [0.3, 'pinch'], [0.5, 'fist'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'fistDown', 'fistUp']);
      assert.equal(events[1].lost, undefined);
      assert.ok(events[1].t < events[2].t);
   });

   // Two hands for the next checks.
   const pairHands = (leftAt, rightAt, pose, o = {}) => ({ left: hand(pose, { at: leftAt, ...o }), right: hand(pose, { at: rightAt, ...o }) });

   await check('both-hand pinch: bothPinchDown, bothPinchMove with span and dMean, bothPinchUp', () => {
      const Lw = [-0.15, 1.2, -0.4], Rw = [0.15, 1.2, -0.4];
      // Both hands pinch from 0.3 to 1.1 s; the right hand moves +x at 0.5 m/s from 0.6 to 1.0 s (20 cm).
      const handsAt = t => {
         const pose = t >= 0.3 && t < 1.1 ? 'pinch' : 'open';
         return pairHands(Lw, [Rw[0] + Math.min(Math.max(t - 0.6, 0), 0.4) * 0.5, Rw[1], Rw[2]], pose);
      };
      const events = play(G.createGestures(C), handsAt, 1.4);
      const bp = events.filter(e => e.type.startsWith('bothPinch'));
      assert.equal(bp[0].type, 'bothPinchDown');
      assert.equal(bp[bp.length - 1].type, 'bothPinchUp');
      assert.ok(bp.length > 10 && bp.slice(1, -1).every(e => e.type === 'bothPinchMove'));
      // The second hand's own pinchDown comes first, in the same step.
      const downs = events.filter(e => e.type === 'pinchDown');
      assert.deepEqual(downs.map(e => e.hand), ['left', 'right']);
      assert.equal(downs[1].t, bp[0].t);
      assert.ok(events.indexOf(downs[1]) < events.indexOf(bp[0]));
      // At the start the hands are 30 cm apart (the pinch points differ by the wrist offset), and it is reported as span.
      const p0 = pinchPoint(hand('pinch', { at: Lw })), p1 = pinchPoint(hand('pinch', { at: Rw }));
      near(bp[0].span, dist3(p0, p1), 1e-9);
      nearVec(bp[0].mean, mid3(p0, p1), 1e-9);
      // Pulling apart by 20 cm: the span grows by 20 cm, the mean moves 10 cm along x, the line does not turn.
      near(bp[bp.length - 2].span, dist3(p0, p1) + 0.2, 1e-9);
      const sum = bp.slice(1, -1).reduce((acc, e) => [acc[0] + e.dMean[0], acc[1] + e.dMean[1], acc[2] + e.dMean[2], acc[3] + e.dAngle], [0, 0, 0, 0]);
      nearVec(sum, [0.1, 0, 0, 0], 1e-9);
      // The end: bothPinchUp carries the last known mean and span, and is not marked lost.
      const up = bp[bp.length - 1];
      near(up.span, dist3(p0, p1) + 0.2, 1e-9);
      assert.equal(up.lost, undefined);
      assert.deepEqual(types(events.filter(e => e.t >= up.t && e.t === up.t)), ['pinchUp', 'pinchUp', 'bothPinchUp']);
   });

   await check('both-hand pinch: a rigid turn of both hands by +theta about y reports dAngle = +theta, in the sign of the room pose', () => {
      const turnBy = total => {
         const Lw = [-0.12, 1.2, -0.35], Rw = [0.2, 1.25, -0.5];
         const c = mid3(pinchPoint(hand('pinch', { at: Lw })), pinchPoint(hand('pinch', { at: Rw })));
         // Both hands turn rigidly about their mean point (and about their own wrists by the same angle), 1 rad/s from 0.7 s on.
         const theta = t => Math.sign(total) * Math.min(Math.max(t - 0.7, 0), Math.abs(total));
         const place = (w, t) => {
            const q = R.toModel({ yaw: theta(t), tx: 0, tz: 0 }, [w[0] - c[0], w[1] - c[1], w[2] - c[2]]);
            return [q[0] + c[0], q[1] + c[1], q[2] + c[2]];
         };
         const handsAt = t => {
            const pose = t >= 0.3 && t < 1.7 ? 'pinch' : 'open';
            return { left: hand(pose, { at: place(Lw, t), yaw: theta(t) }), right: hand(pose, { at: place(Rw, t), yaw: theta(t) }) };
         };
         const events = play(G.createGestures(C), handsAt, 2.0);
         const moves = events.filter(e => e.type === 'bothPinchMove');
         return { events, moves, c, startSpan: dist3(pinchPoint(hand('pinch', { at: Lw })), pinchPoint(hand('pinch', { at: Rw }))) };
      };
      for (const total of [0.6, -0.4]) {
         const { moves, c, startSpan } = turnBy(total);
         near(moves.reduce((a, e) => a + e.dAngle, 0), total, 1e-9);
         assert.ok(moves.every(e => Math.sign(e.dAngle) === 0 || Math.sign(e.dAngle) === Math.sign(total)), 'every step turns the same way');
         assert.ok(moves.every(e => Math.abs(e.span - startSpan) < 1e-9), 'a rigid turn keeps the span');
         nearVec(moves.reduce((a, e) => [a[0] + e.dMean[0], a[1] + e.dMean[1], a[2] + e.dMean[2]], [0, 0, 0]), [0, 0, 0], 1e-9);
         nearVec(moves[moves.length - 1].mean, c, 1e-9);
      }
      // The room follows the hands: feeding dMean and dAngle to nudge (about the mean of the step before) keeps the room point that
      // was under the left hand under it.
      const { events } = turnBy(0.6);
      const Lw = [-0.12, 1.2, -0.35];
      const leftPoint = pinchPoint(hand('pinch', { at: Lw }));
      let pose = { yaw: 0.3, tx: 1, tz: 2 };
      const start = events.find(e => e.type === 'bothPinchDown');
      const roomPoint = R.toRoom(pose, leftPoint);
      for (const e of events.filter(x => x.type === 'bothPinchMove'))
         pose = R.nudge(pose, [e.dMean[0], e.dMean[2]], e.dAngle, [e.mean[0] - e.dMean[0], e.mean[2] - e.dMean[2]]);
      // Where the left pinch point ended up: turned by 0.6 about the mean point.
      const turned = R.toModel({ yaw: 0.6, tx: 0, tz: 0 }, [leftPoint[0] - start.mean[0], 0, leftPoint[2] - start.mean[2]]);
      const model = R.toModel(pose, roomPoint);
      near(model[0], turned[0] + start.mean[0], 1e-9);
      near(model[2], turned[2] + start.mean[2], 1e-9);
   });

   await check('both-hand pinch: one hand opening ends it, one hand lost ends it with lost: true, hands on top of each other give no turn', () => {
      const L0 = [-0.15, 1.2, -0.4], R0 = [0.15, 1.2, -0.4];
      // Both hands pinch from 0.3 s. The left hand opens at 0.9 s: pinchUp, then bothPinchUp (not lost); the right hand's pinch goes on.
      let events = play(G.createGestures(C), t => ({ left: hand(t >= 0.3 && t < 0.9 ? 'pinch' : 'open', { at: L0 }),
                                                    right: hand(t >= 0.3 ? 'pinch' : 'open', { at: R0 }) }), 1.3);
      let tail = events.filter(e => e.t >= 0.89 && e.type !== 'bothPinchMove');
      assert.deepEqual(types(tail), ['pinchUp', 'bothPinchUp']);
      assert.equal(tail[0].hand, 'left');
      assert.equal(tail[1].lost, undefined);
      assert.equal(types(events).filter(x => x === 'pinchUp').length, 1, 'the right hand is still pinching');
      // The right hand is lost at 0.9 s.
      events = play(G.createGestures(C), t => ({ left: hand(t >= 0.3 ? 'pinch' : 'open', { at: L0 }),
                                                right: t < 0.9 ? hand(t >= 0.3 ? 'pinch' : 'open', { at: R0 }) : null }), 1.3);
      tail = events.filter(e => e.t >= 0.89 && e.type !== 'bothPinchMove');
      assert.deepEqual(types(tail), ['pinchUp', 'bothPinchUp']);
      assert.equal(tail[0].hand, 'right');
      assert.equal(tail[0].lost, true);
      assert.equal(tail[1].lost, true);
      // Hands one above the other (the same spot on the floor plan): the angle has no meaning, so there is no turn.
      events = play(G.createGestures(C), t => ({ left: hand(t >= 0.3 ? 'pinch' : 'open', { at: [0, 1.0, -0.4] }),
                                                right: hand(t >= 0.3 ? 'pinch' : 'open', { at: [0.01 * Math.sin(8 * t), 1.4, -0.4 + 0.01 * Math.cos(8 * t)] }) }), 1.5);
      const moves = events.filter(e => e.type === 'bothPinchMove');
      assert.ok(moves.length > 10);
      assert.ok(moves.every(e => e.dAngle === 0));
   });

   // A fingertip on the wall: the index tip is placed exactly, the hand otherwise a pointing hand.
   const touchRun = (tipAt, until, o = {}) => {
      const g = G.createGestures(C);
      return play(g, t => ({ left: null, right: tipAt(t) && hand(o.pose || 'point', { tip: tipAt(t) }) }), until, { wallList: walls, ...o });
   };
   // z as a function of time through the given [t, z] corners (linear in between), the tip at x = 2, y = 1.1 on wall 0 (plane z = 0).
   const through = corners => t => {
      for (let i = 1; i < corners.length; i++)
         if (t <= corners[i][0]) return corners[i - 1][1] + (corners[i][1] - corners[i - 1][1]) * (t - corners[i - 1][0]) / (corners[i][0] - corners[i - 1][0]);
      return corners[corners.length - 1][1];
   };

   await check('wall touch: hover, one press, no second press while staying, touchUp when leaving, a new touch presses again', () => {
      const z = through([[0, 0.3], [0.2, 0.3], [0.4, 0.06], [0.5, 0.045], [0.6, 0.005], [1.1, 0.005], [1.3, 0.06], [1.5, 0.2], [1.7, 0.2], [1.9, 0.06], [2.0, 0.045], [2.1, 0.005], [2.4, 0.005], [2.6, 0.2]]);
      const events = touchRun(t => [2, 1.1, z(t)], 2.7);
      const kinds = events.map(e => e.type);
      // Hover frames first, then one press, hover frames while staying (marked pressed), one up, hover on the way out; again.
      const firstPress = kinds.indexOf('touchPress');
      assert.ok(firstPress > 3, 'hover events come before the press');
      assert.ok(kinds.slice(0, firstPress).every(k => k === 'touchHover'));
      assert.equal(kinds.filter(k => k === 'touchPress').length, 2, 'one press per touch, two touches');
      assert.equal(kinds.filter(k => k === 'touchUp').length, 2);
      // First touch.
      const press = events[firstPress];
      assert.equal(press.hand, 'right');
      assert.equal(press.wall, 0);
      near(press.cu, 2, 1e-9);
      near(press.cv, 1.1, 1e-9);
      assert.ok(press.dist < C.TOUCH_PRESS && press.dist > 0);
      assert.ok(press.t >= 0.5 && press.t < 0.6);
      nearVec(press.at, [2, 1.1, press.dist], 1e-9);
      const up = events.find(e => e.type === 'touchUp');
      assert.ok(up.t > 1.1 && up.t < 1.3, 'up as the tip passes TOUCH_RELEASE on its way out');
      assert.equal(up.wall, 0);
      assert.equal(up.lost, undefined);
      // While staying the tip is hovering and pressed; before the press and after the up it is hovering and not pressed.
      const stay = events.filter(e => e.type === 'touchHover' && e.t > 0.65 && e.t < 1.05);
      assert.ok(stay.length > 10 && stay.every(e => e.pressed === true));
      assert.ok(events.filter(e => e.type === 'touchHover' && e.t < press.t).every(e => e.pressed === false));
      // The hover frames stop when the tip is further than TOUCH_HOVER (z = 0.06 at 1.3 s, then away).
      assert.ok(events.filter(e => e.t > 1.35 && e.t < 1.9).length === 0, 'nothing while away');
      assert.ok(events.filter(e => e.type !== 'touchUp').every(e => e.dist === undefined || e.dist < C.TOUCH_HOVER), 'hover and press only inside TOUCH_HOVER (the up says where the tip was as it left)');
      // Every touch event of a frame is for that frame's tip: cu and cv are the projection.
      assert.ok(events.every(e => Math.abs(e.cu - 2) < 1e-9 && Math.abs(e.cv - 1.1) < 1e-9));
   });

   await check('wall touch: a press survives a wobble up to TOUCH_RELEASE (no second press), and ends beyond it', () => {
      // The press comes at about 0.33 s; the tip rises to 5 cm and sinks again (inside the band between TOUCH_PRESS and TOUCH_RELEASE); then it leaves.
      const z = through([[0, 0.3], [0.2, 0.3], [0.3, 0.05], [0.4, 0.005], [0.6, 0.05], [0.8, 0.005], [1.0, 0.05], [1.2, 0.07], [1.4, 0.07]]);
      const events = touchRun(t => [2, 1.1, z(t)], 1.4);
      assert.equal(events.filter(e => e.type === 'touchPress').length, 1);
      const ups = events.filter(e => e.type === 'touchUp');
      assert.equal(ups.length, 1);
      assert.ok(ups[0].t > 1.0 && ups[0].t < 1.1, `the up comes as the tip passes ${C.TOUCH_RELEASE} m: ${ups[0].t}`);
      assert.ok(ups[0].dist > C.TOUCH_RELEASE);
      assert.ok(events.filter(e => e.type === 'touchHover' && e.t > 0.45 && e.t < ups[0].t).every(e => e.pressed === true));
      // Before the press the tip is hovering only: z falls from 0.3 to 0.005 and the press is at the TOUCH_PRESS crossing.
      const press = events.find(e => e.type === 'touchPress');
      assert.ok(press.dist < C.TOUCH_PRESS && press.dist > C.TOUCH_PRESS - 0.01, `${press.dist}`);
   });

   await check('wall touch: the nearest wall in a corner, and no touch outside a wall, behind it, through a pinch or with a fist', () => {
      const D3 = C.ROOM.depth;
      // Near the corner of walls 0 and 3 (x = 0, z = 0): 2 cm from wall 3 and 4 cm from wall 0 -> wall 3 (cu runs along -z).
      let events = touchRun(() => [0.02, 1.1, 0.04], 0.2);
      assert.ok(events.length > 0 && events.every(e => e.type === 'touchHover' && e.wall === 3));
      near(events[0].cu, D3 - 0.04, 1e-9);
      near(events[0].cv, 1.1, 1e-9);
      near(events[0].dist, 0.02, 1e-9);
      // Above the ceiling, off the left end of wall 0 (outside the room), and behind the wall: no touch.
      assert.deepEqual(touchRun(() => [2, C.ROOM.height + 0.1, 0.02], 0.2), []);
      assert.deepEqual(touchRun(() => [-0.5, 1.1, 0.02], 0.2), []);
      assert.deepEqual(touchRun(() => [2, 1.1, -0.3], 0.2), [], 'far behind the plane is a tracking glitch, not a touch');
      assert.ok(touchRun(() => [2, 1.1, -0.01], 0.2).length > 0, 'a centimetre behind the plane is still a touch (alignment error)');
      // A fist or a pinching hand on the wall is not a touching finger.
      const touchesOnly = list => list.filter(e => e.type.startsWith('touch'));
      const approach = through([[0, 0.2], [0.2, 0.2], [0.3, 0.01], [0.6, 0.01]]);
      for (const pose of ['fist', 'pinch']) assert.deepEqual(touchesOnly(touchRun(t => [2, 1.1, approach(t)], 0.6, { pose })), [], pose);
      assert.ok(touchesOnly(touchRun(t => [2, 1.1, approach(t)], 0.6, { pose: 'point' })).some(e => e.type === 'touchPress'), 'a pointing finger does');
      // No walls given: no touch events at all.
      assert.deepEqual(play(G.createGestures(C), script([[0.2, 'point', { tip: [2, 1.1, 0.01] }]]).at, 0.2, { wallList: [] }), []);
      // A hand that appears already within the press distance does not press until it has come in again.
      const again = through([[0, 0.01], [0.3, 0.01], [0.4, 0.04], [0.5, 0.04], [0.6, 0.005], [0.8, 0.005]]);
      events = touchRun(t => [2, 1.1, again(t)], 0.9);
      assert.equal(events.filter(e => e.type === 'touchPress').length, 1);
      assert.ok(events.find(e => e.type === 'touchPress').t > 0.5, 'the press is the second approach');
   });

   await check('wall touch: a tip that stops 3.2 cm short of the wall (the fingertip joint is not the skin) still presses, once, and a 5 cm wobble does not release it', () => {
      const z = through([[0, 0.3], [0.2, 0.3], [0.4, 0.032], [0.7, 0.032], [0.8, 0.05], [0.9, 0.032], [1.2, 0.032], [1.4, 0.2]]);
      const events = touchRun(t => [2, 1.1, z(t)], 1.5);
      assert.equal(events.filter(e => e.type === 'touchPress').length, 1, 'one press at 3.2 cm, and none again after the wobble');
      const ups = events.filter(e => e.type === 'touchUp');
      assert.equal(ups.length, 1);
      assert.ok(ups[0].t > 1.2, 'the up comes when the finger leaves, not at the wobble');
      // A tip that stops at 4 cm does not press (it is only hovering).
      const near32 = through([[0, 0.3], [0.2, 0.3], [0.4, 0.04], [1.0, 0.04]]);
      assert.equal(touchRun(t => [2, 1.1, near32(t)], 1.0).filter(e => e.type === 'touchPress').length, 0);
   });

   await check('tuning data: pinch and fist events carry the measured gap (thumb-index) and reach (farthest fingertip to the palm) when they fire', () => {
      const gapOf = h => dist3(h.joints[4], h.joints[9]);
      const events = run([[0.3, 'open'], [0.5, 'pinch'], [0.3, 'open'], [0.5, 'fist'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'fistDown', 'fistUp']);
      const [pd, pu, fd, fu] = events;
      for (const [e, pose] of [[pd, 'pinch'], [pu, 'open'], [fd, 'fist'], [fu, 'open']]) {
         assert.ok(Number.isFinite(e.gap) && Number.isFinite(e.reach), `${e.type} has a gap and a reach`);
         near(e.gap, gapOf(hand(pose)), 1e-9);
         near(e.reach, reachOf(hand(pose).joints), 1e-9);
      }
      // They are the numbers the thresholds are judged by: a pinch starts under PINCH_ON, a fist under FIST_R, and they end beyond the off values.
      assert.ok(pd.gap < C.PINCH_ON && pu.gap > C.PINCH_OFF && fd.reach < C.FIST_R && fu.reach > C.FIST_OFF_R);
   });

   await check('tuning data: touchUp says how close the tip came during the touch, and a hover that ends without a press says it too', () => {
      // A touch: down to 6 mm, held, away (through the release distance).
      const z = through([[0, 0.3], [0.2, 0.3], [0.5, 0.04], [0.6, 0.006], [0.9, 0.006], [1.1, 0.03], [1.3, 0.06], [1.5, 0.2]]);
      let events = touchRun(t => [2, 1.1, z(t)], 1.6);
      const ups = events.filter(e => e.type === 'touchUp');
      assert.equal(ups.length, 1);
      near(ups[0].min, 0.006, 1e-9, 'the closest the tip came');
      assert.equal(events.filter(e => e.type === 'touchHoverEnd').length, 0, 'the touchUp said it: no second line for the same hover');
      // A hover that never presses: in to 4 cm and out again (a finger that came near and gave up).
      const h = through([[0, 0.3], [0.2, 0.3], [0.4, 0.04], [0.6, 0.04], [0.8, 0.3], [1.0, 0.3]]);
      events = touchRun(t => [2, 1.1, h(t)], 1.0);
      const ends = events.filter(e => e.type === 'touchHoverEnd');
      assert.equal(ends.length, 1, 'one line when the hover ends');
      assert.equal(ends[0].hand, 'right');
      assert.equal(ends[0].wall, 0);
      near(ends[0].min, 0.04, 1e-9);
      assert.equal(ends[0].lost, undefined);
      assert.ok(ends[0].t > 0.6 && ends[0].t < 0.8, 'when the tip goes beyond TOUCH_HOVER');
      assert.equal(events.filter(e => e.type === 'touchPress').length, 0);
      // The second touch in the same hover reports its own closest approach, not the first one's.
      const two = through([[0, 0.3], [0.2, 0.3], [0.4, 0.004], [0.6, 0.004], [0.7, 0.06], [0.8, 0.06], [0.9, 0.01], [1.1, 0.01], [1.2, 0.2]]);
      events = touchRun(t => [2, 1.1, two(t)], 1.3);
      const ups2 = events.filter(e => e.type === 'touchUp');
      assert.equal(ups2.length, 2);
      near(ups2[0].min, 0.004, 1e-9);
      near(ups2[1].min, 0.01, 1e-9);
      // A hand that is lost while hovering says how close it had come; so does one lost while pressing.
      events = touchRun(t => (t < 0.7 ? [2, 1.1, through([[0, 0.3], [0.2, 0.3], [0.4, 0.04]])(t)] : null), 1.0);
      const lostEnd = events.find(e => e.type === 'touchHoverEnd');
      assert.ok(lostEnd && lostEnd.lost === true);
      near(lostEnd.min, 0.04, 1e-9);
      events = touchRun(t => (t < 0.7 ? [2, 1.1, through([[0, 0.2], [0.3, 0.2], [0.4, 0.005]])(t)] : null), 1.0);
      const lostUp = events.find(e => e.type === 'touchUp');
      assert.equal(lostUp.lost, true);
      near(lostUp.min, 0.005, 1e-9);
   });

   await check('lost hand: the active gesture ends with lost: true, once, and the hand must open before it pinches again', () => {
      // Lost mid-pinch.
      let events = run([[0.3, 'open'], [0.4, 'pinch'], [0.3, null], [0.4, 'pinch']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp']);
      assert.equal(events[1].lost, true);
      assert.equal(events[1].hand, 'right');
      near(events[1].t, 0.7, DT + 1e-9);
      nearVec(events[1].at, pinchPoint(hand('pinch')), 1e-9);   // the last known pinch point
      // ... and a hand that comes back pinching gives no new pinch until it has opened.
      events = run([[0.3, 'open'], [0.4, 'pinch'], [0.3, null], [0.3, 'pinch'], [0.2, 'open'], [0.3, 'pinch']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'pinchDown']);
      // Lost mid-fist.
      events = run([[0.3, 'open'], [0.5, 'fist'], [0.3, null]]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp']);
      assert.equal(events[1].lost, true);
      // Lost mid-press on a wall.
      events = touchRun(t => (t < 0.7 ? [2, 1.1, through([[0, 0.2], [0.3, 0.2], [0.4, 0.005]])(t)] : null), 1.0);
      assert.equal(events.filter(e => e.type === 'touchPress').length, 1);
      const up = events.filter(e => e.type === 'touchUp');
      assert.equal(up.length, 1);
      assert.equal(up[0].lost, true);
      assert.equal(up[0].wall, 0);
      // Lost before a pinch counted (a 40 ms touch of the fingers), or while doing nothing: no events.
      assert.deepEqual(run([[0.3, 'open'], [0.04, 'pinch'], [0.3, null], [0.3, 'open']]), []);
      // A hand lost between the two pinches forgets the first one: the second is no double pinch.
      events = run([[0.3, 'open'], [0.15, 'pinch'], [0.1, 'open'], [0.1, null], [0.2, 'open'], [0.2, 'pinch'], [0.3, 'open']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'pinchDown', 'pinchUp']);
      // A second pinch that is lost was a double pinch from its first frame on, and ends lost.
      events = run([[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.2, 'pinch'], [0.3, null]]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp', 'pinchDown', 'doublePinch', 'pinchUp']);
      assert.equal(events[4].lost, true);
      // Unusable joints count as a lost hand, and an empty frame is fine.
      const g = G.createGestures(C);
      assert.deepEqual(g.step({ t: 0, head: null, hands: { left: null, right: null } }, walls), []);
      assert.deepEqual(g.step({ t: 0.1, head: null, hands: {} }, walls), []);
      assert.deepEqual(g.step({ t: 0.2, head: null, hands: { left: { joints: [[0, 0, 0]] }, right: { joints: hand('open').joints.map(() => [NaN, 0, 0]) } } }, walls), []);
   });

   // ---- the first headset session: a hand that is not tracked, relaxed hands that are no fists ----

   await check('collapsed hand: a hand with all its joints at one point (one that is not tracked) is a lost hand: no fist, no pinch, no touch, however long it stays', () => {
      assert.equal(C.HAND_MIN_SPREAD, 0.05);
      const spreadOf = h => Math.max(...h.joints.map(p => dist3(p, h.joints[0])));
      for (const o of [{}, { at: [0, 1.688, 0.5] }, { at: [0, 0, 0] }, { at: [-3, 0.2, 2] }, { jitter: 0.002 }, { jitter: 0.01 }]) {
         assert.ok(spreadOf(hand('collapsed', o)) < C.HAND_MIN_SPREAD, JSON.stringify(o) + ' is collapsed');
         assert.deepEqual(play(G.createGestures(C), () => ({ left: hand('collapsed', o), right: hand('collapsed', o) }), 2.0), [], JSON.stringify(o));
      }
      // At a wall, with the walls given: a collapsed hand whose joints are on the wall presses nothing.
      const atWall = hand('collapsed', { at: [2, 1.1, 0.005] });
      assert.deepEqual(play(G.createGestures(C), () => ({ left: atWall, right: null }), 1.0, { wallList: walls }), []);
      // The tightest real fist is a hand: the spread of every pose of the test hand is well over the limit.
      for (const pose of Object.keys(POSES)) assert.ok(spreadOf(hand(pose)) > 2 * C.HAND_MIN_SPREAD, pose);
      assert.deepEqual(types(run([[0.3, 'open'], [0.6, 'fist'], [0.3, 'open']])), ['fistDown', 'fistUp']);
      // A hand that was collapsed and comes back as a real one works at once (it has to open before it pinches, as any new hand).
      assert.deepEqual(types(run([[0.5, 'collapsed'], [0.3, 'open'], [0.4, 'pinch'], [0.3, 'open']])), ['pinchDown', 'pinchUp']);
   });

   await check('collapsed hand: a hand that collapses in the middle of a gesture ends it as a lost hand (lost: true), once', () => {
      // Mid-pinch, and a hand that comes back as a pinch gives no new pinch until it has opened.
      let events = run([[0.3, 'open'], [0.4, 'pinch'], [0.3, 'collapsed'], [0.4, 'pinch']]);
      assert.deepEqual(types(events), ['pinchDown', 'pinchUp']);
      assert.equal(events[1].lost, true);
      near(events[1].t, 0.7, DT + 1e-9);
      nearVec(events[1].at, pinchPoint(hand('pinch')), 1e-9);
      // Mid-fist.
      events = run([[0.3, 'open'], [0.6, 'fist'], [0.3, 'collapsed', { at: [0, 1.681, 0.5] }]]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp']);
      assert.equal(events[1].lost, true);
      // Mid-press on a wall.
      const z = through([[0, 0.2], [0.3, 0.2], [0.4, 0.005]]);
      events = play(G.createGestures(C), t => ({ left: null, right: t < 0.7 ? hand('point', { tip: [2, 1.1, z(t)] }) : hand('collapsed', { at: [2, 1.1, 0.005] }) }), 1.0, { wallList: walls });
      assert.equal(events.filter(e => e.type === 'touchPress').length, 1);
      const up = events.filter(e => e.type === 'touchUp');
      assert.deepEqual([up.length, up[0].lost, up[0].wall], [1, true, 0]);
      // Mid both-hand pinch: the pinch of that hand and the both-hand pinch end lost.
      const L0 = [-0.15, 1.2, -0.4], R0 = [0.15, 1.2, -0.4];
      events = play(G.createGestures(C), t => ({ left: t < 0.9 ? hand(t >= 0.3 ? 'pinch' : 'open', { at: L0 }) : hand('collapsed', { at: L0 }), right: hand(t >= 0.3 ? 'pinch' : 'open', { at: R0 }) }), 1.3);
      const ups = events.filter(e => e.type === 'pinchUp' || e.type === 'bothPinchUp');
      assert.deepEqual(ups.map(e => [e.type, e.lost]), [['pinchUp', true], ['bothPinchUp', true]]);
      assert.equal(ups[0].hand, 'left');
   });

   await check('fist: a relaxed hand (reach 0.07 m) is no fist however long it stays; a fist of reach 0.06 m counts after FIST_MIN_S (0.25 s) but is not a strict fist', () => {
      const relaxed = { curls: curlsFor(0.07) }, firm = { curls: curlsFor(0.06) };
      near(reachOf(hand('open', relaxed).joints), 0.07, 1e-6);
      near(reachOf(hand('open', firm).joints), 0.06, 1e-6);
      for (const reach of [0.07, 0.078, 0.084]) assert.deepEqual(run([[0.3, 'open'], [3.0, 'open', { curls: curlsFor(reach) }], [0.3, 'open']]), [], `reach ${reach} is no fist`);
      let events = run([[0.3, 'open'], [0.6, 'open', firm], [0.3, 'open']]);
      assert.deepEqual(types(events), ['fistDown', 'fistUp']);
      near(events[0].t, 0.3 + C.FIST_MIN_S, DT + 1e-9);
      assert.ok(events[0].reach < C.FIST_R && events[0].reach > C.FIST_STRICT_R, 'a fist, but not a strict one: ' + events[0].reach);
      assert.deepEqual(run([[0.3, 'open'], [0.2, 'open', firm], [0.3, 'open']]), [], 'a grip of 0.2 s is no fist');
      assert.ok(reachOf(hand('fist').joints) < C.FIST_STRICT_R, 'the test fist is a strict one');
   });

   await check('typing: a 3 s typing sequence gives no pinchDown and no fistDown (Review Focus 1)', () => {
      // Curled, relaxed fingers over a keyboard; the thumb keeps passing the index at 3 to 5 cm; four brief 50 ms dips of the
      // thumb under 2 cm (one of them followed by a stay at 3.2 cm, inside the hysteresis band) and four brief 50 ms
      // curls of all fingers to a fist-like grip (these last 0.12 s, under half of FIST_MIN_S, as the pinch dips are under PINCH_MIN_S).
      const inDip = (t, list, len = 0.05) => list.some(d => t >= d - 1e-9 && t < d + len - 1e-9);
      const thumbDips = [0.4, 1.1, 1.8, 2.5], fistDips = [0.7, 1.4, 2.1, 2.8];
      const handsAt = t => {
         const swing = 0.04 + 0.01 * Math.sin(2 * Math.PI * 1.3 * t);                 // 3 .. 5 cm
         const gap = inDip(t, thumbDips) ? 0.012 : (t >= 1.15 && t < 1.45 ? 0.032 : swing);
         const curl = inDip(t, fistDips, 0.12) ? [0.95, 0.95, 0.95, 0.95] : [0.4, 0.4, 0.4, 0.4];
         const drift = [0.004 * Math.sin(7 * t), 0, 0.004 * Math.cos(5 * t)];
         return { left: hand('rest', { at: [-0.2 + drift[0], 0.85, -0.3 + drift[2]], gap: swing, curls: curl }),
                  right: hand('rest', { at: [0.2 + drift[0], 0.85, -0.3 + drift[2]], gap }) };
      };
      for (const dt of [1 / 60, 1 / 72, 1 / 90]) {
         const events = play(G.createGestures(C), handsAt, 3.0, { dt });
         assert.deepEqual(types(events), [], `no gesture events at ${Math.round(1 / dt)} Hz`);
      }
      // The same sequence is not vacuous: a dip of the thumb that lasts 150 ms and a grip that lasts 300 ms do fire a pinch and a fist.
      const long = t => {
         const h = handsAt(t);
         if (t >= 0.4 && t < 0.55) h.right = hand('rest', { at: [0.2, 0.85, -0.3], gap: 0.012 });
         if (t >= 0.7 && t < 1.0) h.left = hand('rest', { at: [-0.2, 0.85, -0.3], curls: [0.95, 0.95, 0.95, 0.95] });
         return h;
      };
      const events = play(G.createGestures(C), long, 1.0);
      assert.ok(events.some(e => e.type === 'pinchDown' && e.hand === 'right'));
      assert.ok(events.some(e => e.type === 'fistDown' && e.hand === 'left'));
   });

   await check('velocity: the wrist motion over the last VEL_WINDOW_S, as metres per second', () => {
      const g = G.createGestures(C);
      assert.deepEqual(g.velocity('left'), [0, 0, 0], 'nothing seen yet');
      assert.deepEqual(g.velocity('right'), [0, 0, 0]);
      // The right wrist rests for 0.5 s, moves 1 m/s along +x for 1 s, then rests; the left wrist sinks at 0.5 m/s all the time.
      const x = t => Math.min(Math.max(t - 0.5, 0), 1);
      const handsAt = t => ({ left: hand('open', { at: [-0.3, 1 - 0.5 * t, 0] }), right: hand('open', { at: [x(t), 1.2, -0.5] }) });
      play(g, handsAt, 1.0);
      nearVec(g.velocity('right'), [1, 0, 0], 1e-9);
      nearVec(g.velocity('left'), [0, -0.5, 0], 1e-9);
      // Once the wrist has rested for a whole window, the velocity is 0.
      play(g, handsAt, 1.0, { from: 1.0 });
      nearVec(g.velocity('right'), [0, 0, 0], 1e-9);
      nearVec(g.velocity('left'), [0, -0.5, 0], 1e-9);
      // It is a time window, not the last instant: a wrist that started 3 m/s along -z only 33 ms before the last frame (0.95 s to
      // 0.9833 s) gives the average over the last 0.1167 s: 10 cm in 7/60 s.
      const g4 = G.createGestures(C);
      play(g4, t => ({ left: null, right: hand('open', { at: [0, 1, -3 * Math.max(t - 0.95, 0)] }) }), 59.5 / 60);
      near(g4.velocity('right')[2], -0.1 / (7 / 60), 1e-9);
      // When the hand is lost, the last known velocity stays (a throw needs it), and each answer is a fresh array.
      const g5 = G.createGestures(C);
      play(g5, t => ({ left: null, right: t < 0.8 ? hand('open', { at: [t, 1, 0] }) : null }), 1.0);
      nearVec(g5.velocity('right'), [1, 0, 0], 1e-9);
      assert.notEqual(g5.velocity('right'), g5.velocity('right'));
   });

   await check('timing runs on the frame time: the same motion at 30, 72 and 120 Hz gives the same events', () => {
      const steps = [[0.3, 'open'], [0.15, 'pinch'], [0.15, 'open'], [0.15, 'pinch'], [0.3, 'open'], [0.5, 'fist'], [0.3, 'open']];
      const sc = script(steps);
      const seqOf = dt => types(play(G.createGestures(C), sc.at, sc.end, { dt }));
      const want = ['pinchDown', 'pinchUp', 'pinchDown', 'doublePinch', 'pinchUp', 'fistDown', 'fistUp'];
      for (const dt of [1 / 30, 1 / 72, 1 / 120]) assert.deepEqual(seqOf(dt), want, `at ${Math.round(1 / dt)} Hz`);
      // Two engines given the same frames give the same events (no hidden clock): and a start time that is not 0 changes nothing.
      const a = play(G.createGestures(C), sc.at, sc.end);
      const b = play(G.createGestures(C), sc.at, sc.end);
      assert.deepEqual(a, b);
      const shifted = [];
      const g = G.createGestures(C);
      for (let i = 0; i * DT < sc.end - 1e-9; i++) for (const e of g.step({ t: 1000 + i * DT, head: null, hands: sc.at(i * DT) })) shifted.push(e.type);
      assert.deepEqual(shifted, want);
   });

   // ---- Task 3: windows, the standard state, and saving ----

   const W = await load('js/scenes/walls/windows.js');
   const TAN = Math.tan((C.FOV_H_DEG * C.STANDARD_FRACTION / 2) * Math.PI / 180);   // tan of half the standard width, 33.6 degrees
   const M = C.MARGIN;
   // A hit as rayWallHit hands it over: the wall, where on it, and how far from the head.
   const hitAt = (wall, cu, cv, dist) => ({ wall, cu, cv, dist, point: [0, 0, 0] });
   // Is the window inside its wall, with the margin? (a hair of slack for the float arithmetic)
   const inside = (win, wall, e = 1e-9) =>
      win.w > 0 && win.h > 0 &&
      win.cu - win.w / 2 >= M - e && win.cu + win.w / 2 <= wall.w - M + e &&
      win.cv - win.h / 2 >= M - e && win.cv + win.h / 2 <= wall.h - M + e;
   const rectOf = (wall, cu, cv, w) => ({ wall, cu, cv, w, h: w / C.ASPECT });
   const insideAll = (list, wallList = walls) => list.every(win => inside(win, wallList[win.wall]));

   await check('config: a minimum window width for resizing', () => {
      assert.ok(C.MIN_WINDOW_W > 0 && C.MIN_WINDOW_W < 1);
   });

   await check('standardRect: 1 m and 2 m away give 1.33 m and 2.66 m wide windows (67.2 degrees), 16:10, centred on the hit', () => {
      const head = [L / 2, 1.6, 1];
      const near1 = W.standardRect(head, hitAt(walls[0], L / 2, 1.5, 1), walls, C);
      near(near1.w, 2 * 1 * TAN);
      assert.ok(Math.abs(near1.w - 1.33) < 0.01, `${near1.w}`);
      near(near1.h, near1.w / C.ASPECT);
      near(near1.w / near1.h, 16 / 10);
      assert.equal(near1.wall, 0, 'the wall is given as its id, like a saved window');
      near(near1.cu, L / 2);
      near(near1.cv, 1.5);
      const far2 = W.standardRect(head, hitAt(walls[0], L / 2, 1.5, 2), walls, C);
      near(far2.w, 2 * 2 * TAN);
      assert.ok(Math.abs(far2.w - 2.66) < 0.01, `${far2.w}`);
      near(far2.cu, L / 2);
      near(far2.cv, 1.5);
      // The window spans 70 % of the field of view: from the head, its width is 67.2 degrees.
      near(2 * Math.atan(far2.w / 2 / 2) * 180 / Math.PI, C.FOV_H_DEG * C.STANDARD_FRACTION);
      assert.deepEqual(Object.keys(far2).sort(), ['cu', 'cv', 'h', 'w', 'wall']);
   });

   await check('standardRect: works from a real head ray, and a wall given as an object or an id', () => {
      const head = [L / 2, 1.6, D / 2];
      const hit = R.rayWallHit({ o: head, d: [0, 0, -1] }, walls);   // 1.5 m from wall 0, at its middle
      const a = W.standardRect(head, hit, walls, C);
      near(a.w, 2 * D / 2 * TAN);
      const b = W.standardRect(head, { ...hit, wall: hit.wall.id }, walls, C);
      assert.deepEqual(b, a);
      // The default cfg is the config module.
      assert.deepEqual(W.standardRect(head, hit, walls), a);
   });

   await check('standardRect: a hit with no distance is measured from the head; an unusable hit gives null', () => {
      const head = [L / 2, 1.5, 2];
      const a = W.standardRect(head, { wall: 0, cu: L / 2, cv: 1.5 }, walls, C);   // the wall point is 2 m in front of the head
      near(a.w, 2 * 2 * TAN);
      assert.equal(W.standardRect(head, { wall: 9, cu: 1, cv: 1, dist: 1 }, walls, C), null, 'no such wall');
      assert.equal(W.standardRect(head, { wall: 0, cu: NaN, cv: 1, dist: 1 }, walls, C), null);
      assert.equal(W.standardRect(null, { wall: 0, cu: 1, cv: 1 }, walls, C), null, 'no distance and no head');
      assert.equal(W.standardRect(head, null, walls, C), null);
   });

   await check('standardRect: on a wall 2.0 m wide, 2 m away, it shrinks to fit with the 5 cm margin and keeps its aspect', () => {
      const narrow = R.walls({ length: 2.0, depth: 3, height: 2.6 });
      const r = W.standardRect([1, 1.6, 2], hitAt(narrow[0], 1.0, 1.3, 2), narrow, C);
      near(r.w, 2.0 - 2 * M);
      near(r.w / r.h, C.ASPECT);
      near(r.cu, 1.0);
      near(r.cv, 1.3);
      assert.ok(inside(r, narrow[0]));
      // A low wall limits the height instead; the width follows from the aspect.
      const low = R.walls({ length: 6, depth: 3, height: 1.0 });
      const r2 = W.standardRect([3, 0.5, 2], hitAt(low[0], 3, 0.5, 2), low, C);
      near(r2.h, 1.0 - 2 * M);
      near(r2.w, (1.0 - 2 * M) * C.ASPECT);
      assert.ok(inside(r2, low[0]));
   });

   await check('standardRect: a hit 0.2 m from a wall edge moves the centre inward, and keeps the size', () => {
      const w1 = 2 * 1 * TAN;
      const left = W.standardRect([1, 1.5, 1], hitAt(walls[0], 0.2, 1.5, 1), walls, C);
      near(left.w, w1);
      near(left.cu, M + w1 / 2);
      near(left.cv, 1.5);
      const right = W.standardRect([1, 1.5, 1], hitAt(walls[0], L - 0.2, 1.5, 1), walls, C);
      near(right.cu, L - M - w1 / 2);
      const floor = W.standardRect([1, 1.5, 1], hitAt(walls[0], L / 2, 0.2, 1), walls, C);
      near(floor.cv, M + w1 / C.ASPECT / 2);
      near(floor.cu, L / 2);
      const ceiling = W.standardRect([1, 1.5, 1], hitAt(walls[0], L / 2, H - 0.1, 1), walls, C);
      near(ceiling.cv, H - M - w1 / C.ASPECT / 2);
      assert.ok([left, right, floor, ceiling].every(r => inside(r, walls[0])));
   });

   await check('fit: shrinks too big rects keeping the aspect, shifts the centre inside, leaves a good rect alone, does not mutate', () => {
      const wall = walls[1];   // D wide, H high
      const good = { wall: 1, cu: D / 2, cv: 1.2, w: 1, h: 0.625 };
      assert.deepEqual(W.fit(good, wall, C), good);
      const huge = { wall: 1, cu: 0, cv: 0, w: 5, h: 3.125 };
      const copy = { ...huge };
      const f = W.fit(huge, wall, C);
      assert.deepEqual(huge, copy);
      near(f.w, D - 2 * M);
      near(f.w / f.h, 1.6);
      assert.ok(inside(f, wall));
      // Taller than the wall: shrinks by the height.
      const tall = W.fit({ wall: 1, cu: 1, cv: 1, w: 1, h: 4 }, wall, C);
      near(tall.h, H - 2 * M);
      near(tall.w / tall.h, 0.25);
      assert.ok(inside(tall, wall));
      // A rect whose centre is far off the wall is pulled to the edge, with its size kept.
      const off = W.fit({ wall: 1, cu: -10, cv: 99, w: 1, h: 0.625 }, wall, C);
      near(off.w, 1);
      near(off.cu, M + 0.5);
      near(off.cv, H - M - 0.3125);
      // The wall in the result is the wall it was fitted to.
      assert.equal(W.fit({ cu: 1, cv: 1, w: 0.5, h: 0.3 }, walls[2], C).wall, 2);
   });

   await check('createWindows: create, list, byId, text, remove; ids are stable and never reused; state starts open', () => {
      const ws = W.createWindows(C);
      assert.deepEqual(ws.list(), []);
      const a = ws.create(rectOf(0, 1, 1.4, 1.2), 'hello');
      const b = ws.create(rectOf(1, 1.5, 1.4, 0.9));
      assert.ok(a && b && a.id !== b.id);
      assert.deepEqual([a.wall, a.cu, a.cv, a.w, a.text], [0, 1, 1.4, 1.2, 'hello']);
      near(a.h, 1.2 / C.ASPECT);
      assert.equal(a.state, 'open');
      assert.equal(b.text, '', 'the text defaults to an empty string');
      assert.deepEqual(ws.list().map(w => w.id), [a.id, b.id], 'in creation order');
      assert.equal(ws.byId(a.id), a, 'the live window object, so the tosser and the view can set state and anim');
      assert.equal(ws.byId(999), null);
      assert.equal(ws.setText(a.id, 'new text')?.text, 'new text');
      assert.equal(ws.byId(a.id).text, 'new text');
      assert.equal(ws.setText(999, 'x'), null);
      assert.equal(ws.setText(a.id, 42).text, '', 'text is always a string');
      assert.equal(ws.remove(a.id), true);
      assert.equal(ws.remove(a.id), false);
      assert.equal(ws.byId(a.id), null);
      assert.equal(ws.list().length, 1);
      const c = ws.create(rectOf(2, 1.5, 1.4, 0.9));
      assert.ok(c.id !== a.id && c.id !== b.id, 'an id is not handed out twice');
      // list() is a copy: changing it does not change the windows.
      ws.list().length = 0;
      assert.equal(ws.list().length, 2);
   });

   await check('createWindows: create returns null for a fifth window, and works again after a remove; MAX_WINDOWS comes from cfg', () => {
      const ws = W.createWindows(C);
      const made = [0, 1, 2, 3].map(i => ws.create(rectOf(i, 1.5, 1.4, 0.8)));
      assert.ok(made.every(Boolean));
      assert.equal(ws.create(rectOf(0, 3, 1.4, 0.8)), null);
      assert.equal(ws.list().length, 4);
      ws.remove(made[2].id);
      assert.ok(ws.create(rectOf(0, 3, 1.4, 0.8)));
      const two = W.createWindows({ ...C, MAX_WINDOWS: 2 });
      assert.ok(two.create(rectOf(0, 1, 1.4, 0.8)) && two.create(rectOf(0, 3, 1.4, 0.8)));
      assert.equal(two.create(rectOf(1, 1, 1.4, 0.8)), null);
   });

   await check('createWindows: create and restore refuse a rect with no wall or bad numbers, and fit the rest into the wall', () => {
      const ws = W.createWindows(C);
      assert.equal(ws.create({ wall: 7, cu: 1, cv: 1, w: 1, h: 0.6 }), null);
      assert.equal(ws.create({ wall: 0, cu: NaN, cv: 1, w: 1, h: 0.6 }), null);
      assert.equal(ws.create({ wall: 0, cu: 1, cv: 1, w: 0, h: 0.6 }), null);
      assert.equal(ws.create({ wall: 0, cu: 1, cv: 1, w: 1, h: -1 }), null);
      assert.equal(ws.create(null), null);
      assert.equal(ws.list().length, 0, 'a refused rect uses no slot');
      // Larger than its wall, and a centre off the wall: it comes out inside (Review Focus 4).
      const big = ws.create({ wall: 0, cu: -3, cv: 9, w: 9, h: 9 / 1.6 }, 'big');
      assert.ok(inside(big, walls[0]));
      near(big.w / big.h, 1.6);
      // restore: puts the window at the rect, on another wall if asked, fitted; text and id stay.
      const w = ws.create(rectOf(0, 1, 1.4, 0.8), 'keep me');
      const back = ws.restore(w.id, rectOf(2, 0.1, 5, 40));
      assert.equal(back, w);
      assert.equal(w.wall, 2);
      assert.ok(inside(w, walls[2]));
      assert.equal(w.text, 'keep me');
      const r = ws.restore(w.id, rectOf(1, 1.5, 1.4, 1.1));
      assert.deepEqual([r.wall, r.cu, r.cv, r.w], [1, 1.5, 1.4, 1.1]);
      assert.equal(ws.restore(999, rectOf(1, 1.5, 1.4, 1.1)), null);
      assert.equal(ws.restore(w.id, { wall: 1, cu: NaN, cv: 1, w: 1, h: 1 }), null);
      assert.equal(w.wall, 1, 'a refused restore changes nothing');
      // restore does not touch the state or anim: the tosser owns those.
      w.state = 'unfolding'; w.anim = { s: 0.5 };
      ws.restore(w.id, rectOf(1, 1.5, 1.4, 1.1));
      assert.equal(w.state, 'unfolding');
      assert.deepEqual(w.anim, { s: 0.5 });
   });

   await check('move: shifts the window along the wall and cannot be dragged past an edge (Review Focus 4)', () => {
      const ws = W.createWindows(C);
      const w = ws.create(rectOf(0, 2, 1.4, 1.0));
      ws.move(w.id, 0.3, -0.2);
      near(w.cu, 2.3); near(w.cv, 1.2);
      near(w.w, 1.0);
      for (const [du, dv] of [[100, 0], [-100, 0], [0, 100], [0, -100], [100, 100], [-100, -100], [1e9, -1e9]]) {
         ws.move(w.id, du, dv);
         assert.ok(inside(w, walls[0]), `after move ${du}, ${dv}: ${JSON.stringify(w)}`);
      }
      // Dragged against the right edge: it sits exactly at the margin; against the left edge too.
      ws.move(w.id, 100, 0);
      near(w.cu, L - M - 0.5);
      ws.move(w.id, -100, 0);
      near(w.cu, M + 0.5);
      // Nonsense deltas change nothing instead of poisoning the window.
      const before = { cu: w.cu, cv: w.cv };
      ws.move(w.id, NaN, undefined);
      assert.deepEqual({ cu: w.cu, cv: w.cv }, before);
      assert.equal(ws.move(999, 1, 1), null);
      assert.equal(ws.move(w.id, 0, 0), w);
   });

   await check('resize: scales about the centre, keeps the aspect, never leaves the wall or goes below the minimum (Review Focus 4)', () => {
      const ws = W.createWindows(C);
      const w = ws.create(rectOf(0, 2, 1.4, 1.0));
      ws.resize(w.id, 1.5);
      near(w.w, 1.5); near(w.h, 1.5 / C.ASPECT);
      near(w.cu, 2); near(w.cv, 1.4);
      ws.resize(w.id, 0.5);
      near(w.w, 0.75);
      for (const f of [1000, 0.0001, 1e9, 1e-9, 1000, 2, 0.5]) {
         ws.resize(w.id, f);
         assert.ok(inside(w, walls[0]), `after resize ${f}: ${JSON.stringify(w)}`);
         near(w.w / w.h, C.ASPECT);
         assert.ok(w.w >= C.MIN_WINDOW_W - 1e-9, `not smaller than the minimum: ${w.w}`);
      }
      ws.resize(w.id, 0.0001);
      near(w.w, C.MIN_WINDOW_W);
      // The biggest window is the one that fills the wall minus the margin (the limit here is the width).
      ws.resize(w.id, 1e6);
      assert.ok(Math.abs(w.w - (L - 2 * M)) < 1e-6 || Math.abs(w.h - (H - 2 * M)) < 1e-6, 'fills the wall: ' + JSON.stringify(w));
      // Near an edge: growing pushes the centre inward so that it stays inside.
      const e = ws.create(rectOf(1, 0.6, 1.4, 0.8));
      ws.resize(e.id, 2);
      assert.ok(inside(e, walls[1]));
      near(e.w, 1.6);
      near(e.cu, M + 0.8);
      // Bad factors are ignored.
      const keep = { w: e.w, h: e.h, cu: e.cu };
      for (const bad of [NaN, 0, -2, Infinity, undefined, '2']) ws.resize(e.id, bad);
      assert.deepEqual({ w: e.w, h: e.h, cu: e.cu }, keep);
      assert.equal(ws.resize(999, 2), null);
   });

   await check('toJSON -> load round-trips (also through JSON text), keeping ids, text and positions; state is not saved', () => {
      const ws = W.createWindows(C);
      const a = ws.create(rectOf(0, 1, 1.4, 1.2), 'one\ntwo "quoted" é');
      const b = ws.create(rectOf(2, 2, 1.0, 0.7), 'second');
      ws.remove(ws.create(rectOf(3, 1.5, 1.4, 0.8)).id);      // ids are not dense after a remove
      const c = ws.create(rectOf(1, 1.5, 1.4, 0.9), '');
      a.state = 'flying'; a.anim = { s: 0.3 };
      const saved = ws.toJSON();
      assert.equal(saved.v, 1);
      assert.equal(saved.windows.length, 3);
      assert.deepEqual(Object.keys(saved.windows[0]).sort(), ['cu', 'cv', 'h', 'id', 'text', 'w', 'wall']);
      assert.deepEqual(saved.windows.map(w => w.id), [a.id, b.id, c.id]);
      assert.equal(JSON.stringify(ws), JSON.stringify(saved), 'JSON.stringify(windows) works as the save');
      // The saved object is a copy.
      saved.windows[0].text = 'changed';
      assert.equal(ws.byId(a.id).text, 'one\ntwo "quoted" é');
      for (const form of [x => x, x => JSON.stringify(x)]) {
         const other = W.createWindows(C);
         const res = other.load(form(ws.toJSON()), walls);
         assert.equal(res.ok, true);
         assert.equal(res.loaded, 3);
         assert.equal(res.dropped, 0);
         assert.deepEqual(other.toJSON(), ws.toJSON());
         const a2 = other.byId(a.id);
         assert.equal(a2.state, 'open');
         assert.equal(a2.anim, null);
         // New windows after a load get ids that do not collide with the loaded ones.
         const n = other.create(rectOf(0, 3, 1.4, 0.8));
         assert.ok(![a.id, b.id, c.id].includes(n.id));
      }
   });

   await check('load: a window 5 m wide from a bigger room is fitted into the current walls (Review Focus 5)', () => {
      const bigRoom = R.walls({ length: 9, depth: 7, height: 3.5 });
      const src = W.createWindows(C, bigRoom);
      src.create({ wall: 0, cu: 6, cv: 3, w: 5, h: 3.125 }, 'wide');
      src.create({ wall: 2, cu: 8.5, cv: 1.5, w: 1, h: 0.625 }, 'far right');
      const saved = src.toJSON();
      assert.equal(saved.windows[0].w, 5);
      const ws = W.createWindows(C);
      const res = ws.load(JSON.stringify(saved), walls);
      assert.equal(res.loaded, 2);
      assert.equal(ws.list().length, 2);
      assert.ok(insideAll(ws.list()));
      const wide = ws.list()[0];
      near(wide.w / wide.h, 1.6);
      assert.ok(wide.w <= L - 2 * M + 1e-9);
      assert.equal(wide.text, 'wide');
      assert.ok(Math.abs(ws.list()[1].cu - (L - M - 0.5)) < 1e-9, 'pulled in from beyond the right edge');
      // After a load the windows are bound to the walls given: a move cannot leave them.
      ws.move(wide.id, 50, 50);
      assert.ok(insideAll(ws.list()));
      // A wall that the current room does not have: that entry is dropped, the others stay.
      const small = R.walls({ length: 4, depth: 3, height: 2.6 }).slice(0, 2);
      const ws2 = W.createWindows(C);
      const res2 = ws2.load(saved, small);
      assert.deepEqual([res2.loaded, res2.dropped], [1, 1]);
   });

   await check('load: broken JSON text, a wrong version, or nothing at all never throws and changes nothing (Review Focus 5)', () => {
      const ws = W.createWindows(C);
      const w = ws.create(rectOf(0, 2, 1.4, 1.0), 'precious');
      const before = JSON.stringify(ws);
      const junk = ['{"v":1,"windows":[{"id":1,', '', '   ', 'not json', '{v:2}', '{"v":2,"windows":[]}', '{"v":0,"windows":[]}', '{}', '[]', 'null',
         'true', '42', '"text"', '{"v":1}', '{"v":1,"windows":{}}', '{"v":1,"windows":"x"}', '{"v":"1","windows":[]}',
         null, undefined, 42, true, [], {}, { v: 2, windows: [] }, { v: 1 }, { v: 1, windows: null }, () => 1, Symbol.iterator];
      for (const j of junk) {
         let res;
         assert.doesNotThrow(() => { res = ws.load(j, walls); }, `load(${String(j)})`);
         assert.equal(res.ok, false, `load(${String(j)})`);
         assert.equal(res.loaded, 0);
         assert.equal(JSON.stringify(ws), before, `load(${String(j)}) changed the windows`);
      }
      assert.equal(ws.byId(w.id), w, 'the same window object');
      // Bad walls arguments do not throw either (the windows are kept on the walls they already have).
      const good = JSON.stringify(ws);
      for (const bad of [undefined, null, [], 'x', 7]) {
         assert.doesNotThrow(() => ws.load(good, bad));
         assert.equal(ws.list().length, 1);
      }
      // An empty but valid file does clear the list.
      assert.equal(ws.load({ v: 1, windows: [] }, walls).ok, true);
      assert.equal(ws.list().length, 0);
   });

   await check('load: entries with bad numbers are dropped, the good ones are kept, text and ids are repaired (Review Focus 5)', () => {
      const ok = (id, cu = 2) => ({ id, wall: 0, cu, cv: 1.4, w: 1, h: 0.625, text: 't' + id });
      const file = { v: 1, windows: [
         ok(1),
         { ...ok(2), cu: 'two' }, { ...ok(3), cv: null }, { ...ok(4), w: -1 }, { ...ok(5), h: 0 }, { ...ok(6), w: Infinity },
         { ...ok(7), cu: NaN }, { ...ok(8), wall: 4 }, { ...ok(9), wall: -1 }, { ...ok(10), wall: 0.5 }, { ...ok(11), wall: '0' },
         { id: 12, wall: 0 }, 'a string', 7, null, undefined, [], { ...ok(13), w: undefined },
         ok(14, 3),
         { ...ok(15, 1), text: 99 },                      // bad text: kept, with an empty text
         { wall: 1, cu: 1, cv: 1.4, w: 1, h: 0.625 },     // no id and no text: kept, with a new id
         ok(14, 1),                                       // an id that is already taken: kept, with a new id
         ok(0, 1), ok(-3, 1), ok(2.5, 1), ok('x', 1),     // ids that are not positive integers: new ids
      ] };
      const ws = W.createWindows(C);
      let res;
      assert.doesNotThrow(() => { res = ws.load(JSON.parse(JSON.stringify(file)), walls); });
      // Nine entries are usable; the cut keeps the first four: ok(1), ok(14,3), the text-99 one and the one without an id.
      assert.deepEqual(ws.list().map(w => w.text), ['t1', 't14', '', '']);
      assert.equal(res.loaded, 4);
      assert.equal(res.dropped, file.windows.length - 4);
      const ids = ws.list().map(w => w.id);
      assert.deepEqual(ids.slice(0, 2), [1, 14], 'good ids are kept');
      assert.equal(new Set(ids).size, 4, 'all ids are different');
      assert.ok(ids.every(id => Number.isInteger(id) && id >= 1));
      assert.ok(insideAll(ws.list()));
      // The same file through JSON text gives the same answer.
      const ws2 = W.createWindows(C);
      ws2.load(JSON.stringify(file), walls);
      assert.deepEqual(ws2.toJSON(), ws.toJSON());
      // Take away the cut: all the bad ones are dropped and every good one stays.
      const ws3 = W.createWindows({ ...C, MAX_WINDOWS: 40 });
      const res3 = ws3.load(file, walls);
      assert.equal(res3.loaded, 9);
      assert.equal(res3.dropped, file.windows.length - 9);
      assert.equal(new Set(ws3.list().map(w => w.id)).size, 9);
   });

   await check('load: six windows are cut to four, and the first four are kept (Review Focus 5)', () => {
      const six = { v: 1, windows: [1, 2, 3, 4, 5, 6].map(i => ({ id: i, wall: i % 4, cu: 1.2, cv: 1.3, w: 0.6, h: 0.375, text: 'w' + i })) };
      const ws = W.createWindows(C);
      const res = ws.load(JSON.stringify(six), walls);
      assert.equal(ws.list().length, 4);
      assert.deepEqual(ws.list().map(w => w.text), ['w1', 'w2', 'w3', 'w4']);
      assert.deepEqual([res.loaded, res.dropped], [4, 2]);
      assert.equal(ws.create(rectOf(0, 3, 1.4, 0.8)), null, 'and the list is full');
      // Bad entries are dropped before the cut: two bad ones in front do not eat into the four.
      const mixed = { v: 1, windows: [{ id: 1, wall: 9, cu: 1, cv: 1, w: 1, h: 1 }, { id: 2, wall: 0, cu: NaN, cv: 1, w: 1, h: 1 }, ...six.windows] };
      const ws2 = W.createWindows(C);
      ws2.load(mixed, walls);
      assert.deepEqual(ws2.list().map(w => w.text), ['w1', 'w2', 'w3', 'w4']);
   });

   await check('load: replaces what was there, and ids stay unique and never go back to one that was used', () => {
      const ws = W.createWindows(C);
      ws.create(rectOf(0, 1, 1.4, 0.8)); ws.create(rectOf(0, 3, 1.4, 0.8));      // ids 1 and 2 (or whatever)
      const used = ws.list().map(w => w.id);
      ws.load({ v: 1, windows: [{ id: 50, wall: 3, cu: 1, cv: 1.3, w: 0.8, h: 0.5, text: 'x' }] }, walls);
      assert.deepEqual(ws.list().map(w => w.id), [50]);
      const n = ws.create(rectOf(0, 2, 1.4, 0.8));
      assert.ok(n.id > 50 && !used.includes(n.id));
      // Loading a file with smaller ids does not make the counter go back.
      ws.load({ v: 1, windows: [] }, walls);
      assert.ok(ws.create(rectOf(0, 2, 1.4, 0.8)).id > n.id);
   });

   await check('keys: the wall-key strip place is carried through save and load unchanged when valid, and dropped when not', () => {
      const ws = W.createWindows(C);
      assert.equal(ws.keys(), null);
      assert.equal('keys' in ws.toJSON(), false, 'no place known: no keys in the file');
      assert.equal(ws.setKeys({ wall: 2, cu: 1.234, cv: 1.1 }), true);
      assert.deepEqual(ws.keys(), { wall: 2, cu: 1.234, cv: 1.1 });
      assert.deepEqual(ws.toJSON().keys, { wall: 2, cu: 1.234, cv: 1.1 });
      ws.keys().cu = 99;
      assert.equal(ws.keys().cu, 1.234, 'keys() gives a copy');
      for (const form of [x => x, x => JSON.stringify(x)]) {
         const other = W.createWindows(C);
         other.create(rectOf(0, 1, 1.4, 0.8));
         other.load(form(ws.toJSON()), walls);
         assert.deepEqual(other.keys(), { wall: 2, cu: 1.234, cv: 1.1 });
         assert.deepEqual(other.toJSON().keys, { wall: 2, cu: 1.234, cv: 1.1 });
      }
      // A file without a valid place drops it (and forgets an older one).
      const wrong = [undefined, null, 5, 'x', [], {}, { wall: 9, cu: 1, cv: 1 }, { wall: 0, cu: NaN, cv: 1 }, { wall: 0, cu: 1, cv: '1' },
         { wall: 0, cu: -0.5, cv: 1 }, { wall: 0, cu: L + 0.1, cv: 1 }, { wall: 0, cu: 1, cv: H + 0.1 }, { wall: 1.5, cu: 1, cv: 1 }, { wall: 0, cu: 1 }];
      for (const k of wrong) {
         const other = W.createWindows(C);
         other.setKeys({ wall: 0, cu: 2, cv: 1.1 });
         assert.doesNotThrow(() => other.load({ v: 1, windows: [], keys: k }, walls), String(JSON.stringify(k)));
         assert.equal(other.keys(), null, `dropped: ${JSON.stringify(k)}`);
         assert.equal('keys' in other.toJSON(), false);
      }
      // The edge of the wall is a valid place; and a place from a bigger room that is off this room's wall is dropped.
      assert.deepEqual(W.createWindows(C).load({ v: 1, windows: [], keys: { wall: 1, cu: D, cv: 0 } }, walls).ok, true);
      const edge = W.createWindows(C); edge.load({ v: 1, windows: [], keys: { wall: 1, cu: D, cv: 0 } }, walls);
      assert.deepEqual(edge.keys(), { wall: 1, cu: D, cv: 0 });
      const far = W.createWindows(C); far.load({ v: 1, windows: [], keys: { wall: 1, cu: D + 3, cv: 1 } }, walls);
      assert.equal(far.keys(), null);
      // setKeys refuses a bad place and clears on null.
      assert.equal(ws.setKeys({ wall: 7, cu: 1, cv: 1 }), false);
      assert.deepEqual(ws.keys(), { wall: 2, cu: 1.234, cv: 1.1 }, 'a refused place changes nothing');
      assert.equal(ws.setKeys(null), true);
      assert.equal(ws.keys(), null);
      // An unreadable file leaves the place alone, like the windows.
      ws.setKeys({ wall: 0, cu: 2, cv: 1.1 });
      ws.load('broken', walls);
      assert.deepEqual(ws.keys(), { wall: 0, cu: 2, cv: 1.1 });
   });

   // ---- Task 4: fold, hold, throw, fly, unfold ----

   const T = await load('js/scenes/walls/throw.js');
   const pointOn = (wall, cu, cv) => [wall.o[0] + cu * wall.u[0], wall.o[1] + cv, wall.o[2] + cu * wall.u[2]];
   const lerp3 = (a, b, s) => a.map((x, k) => x + (b[k] - x) * s);
   const len3 = v => Math.hypot(v[0], v[1], v[2]);
   await check('config: the fold, flight, unfold and throw constants', () => {
      assert.equal(C.FOLD_S, 0.4);
      assert.equal(C.FLY_S, 0.4);
      assert.equal(C.UNFOLD_S, 0.5);
      assert.equal(C.THROW_MIN_SPEED, 0.6);
      assert.equal(C.ARC, 0.15);
      assert.equal(C.LOST_RETURN_S, 1.0);
   });

   // ---- launchVelocity ----

   await check('launchVelocity: THROW_GAIN times the hand\'s speed, capped at THROW_MAX_SPEED, the direction turned THROW_AIM towards the head (speed kept)', () => {
      const lv = (v, head) => T.launchVelocity(v, head, C);
      // No head: the hand's own direction, scaled by the gain.
      nearVec(lv([1, 0, 0], null), [2, 0, 0]);
      nearVec(lv([0, -1.5, 0], null), [0, -3, 0]);
      nearVec(lv([0.3, 0.4, 0.5], undefined), [0.6, 0.8, 1.0]);
      // The cap.
      near(len3(lv([3, 4, 0], null)), 10, 1e-12);
      nearVec(lv([30, 0, 0], null), [10, 0, 0]);
      nearVec(lv([5, 0, 0], null), [10, 0, 0], 1e-12);
      nearVec(lv([4.9, 0, 0], null), [9.8, 0, 0], 1e-12);
      // The aim: normalize((1 - a) v^ + a h^) * speed, whatever the length of the head's vector.
      const a = C.THROW_AIM;
      const v = [2, 0, 0], head = [0, 0, -3];
      const m = [(1 - a) * 1, 0, a * -1], mn = len3(m);
      nearVec(lv(v, head), m.map(x => x / mn * 4), 1e-12);
      near(len3(lv(v, head)), 4, 1e-12);
      // Against the hand: still the hand's way (the gaze is only a 20 % pull).
      const back = lv([2, 0, 0], [-1, 0, 0]);
      assert.ok(back[0] > 0 && Math.abs(back[1]) < 1e-12);
      near(len3(back), 4, 1e-12);
      // A throw upward with the head level is turned a little down towards it, and keeps its speed.
      const up = lv([0, 2, 0], [0, 0, 1]);
      assert.ok(up[2] > 0 && up[1] > 0);
      near(len3(up), 4, 1e-12);
      // THROW_AIM and THROW_GAIN come from cfg.
      nearVec(T.launchVelocity([1, 0, 0], [0, 0, -1], { ...C, THROW_AIM: 0, THROW_GAIN: 3 }), [3, 0, 0]);
      const half = T.launchVelocity([1, 0, 0], [0, 1, 0], { ...C, THROW_AIM: 0.5 });
      nearVec(half, [2 * Math.SQRT1_2, 2 * Math.SQRT1_2, 0], 1e-12);
      // A release slower than THROW_MIN_SPEED is no special case: the ball just drops with the hand's own velocity (no gain, no aim, no cap).
      const slow = C.THROW_MIN_SPEED * 0.99;
      nearVec(lv([slow, 0, 0], [0, 0, -1]), [slow, 0, 0]);
      nearVec(lv([0.2, -0.3, 0.1], [0, 1, 0]), [0.2, -0.3, 0.1]);
      nearVec(lv([0, 0, 0], [0, 0, -1]), [0, 0, 0]);
      nearVec(lv([C.THROW_MIN_SPEED, 0, 0], null), [2 * C.THROW_MIN_SPEED, 0, 0], 1e-12);
      assert.deepEqual(T.launchVelocity([1, 0, 0], null, { ...C, THROW_MIN_SPEED: 1.5 }), [1, 0, 0]);
      // Always a new array, the inputs untouched, rubbish is no velocity at all.
      const input = [1, 2, 3];
      assert.notEqual(lv(input, null), input);
      assert.notEqual(lv([0.1, 0, 0], null), input);
      assert.deepEqual(input, [1, 2, 3]);
      for (const bad of [null, undefined, [NaN, 0, 0], [1, 2], 'x', {}]) assert.deepEqual(lv(bad, [0, 0, -1]), [0, 0, 0]);
      assert.ok(lv([1, 0, 0], [NaN, 0, 0]).every(Number.isFinite), 'a head that is rubbish is no head');
      nearVec(lv([1, 0, 0], [0, 0, 0]), [2, 0, 0]);
   });

   // ---- flightPoint ----

   await check('flightPoint: starts at from, ends at to, and arcs above the straight line by ARC times the distance', () => {
      const from = [1, 1.2, 0.5], to = [3.5, 1.6, 2.5];
      nearVec(T.flightPoint(from, to, 0, C), from);
      nearVec(T.flightPoint(from, to, 1, C), to);
      const dist = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      const m = T.flightPoint(from, to, 0.5, C);
      near(m[0], (from[0] + to[0]) / 2);
      near(m[2], (from[2] + to[2]) / 2);
      near(m[1], (from[1] + to[1]) / 2 + 0.5 * C.ARC * dist);      // the curve passes half way to its control point
      assert.ok(m[1] > (from[1] + to[1]) / 2, 'higher than the straight line');
      // Above the straight line everywhere between, by the quadratic 2 s (1 - s) ARC dist.
      for (let s = 0.05; s < 1; s += 0.05) {
         const p = T.flightPoint(from, to, s, C);
         near(p[1] - (from[1] + (to[1] - from[1]) * s), 2 * s * (1 - s) * C.ARC * dist, 1e-9);
         near(p[0], from[0] + (to[0] - from[0]) * s);
         near(p[2], from[2] + (to[2] - from[2]) * s);
      }
      // ARC comes from cfg: none is a straight line, double is twice as high.
      nearVec(T.flightPoint(from, to, 0.5, { ...C, ARC: 0 }), [2.25, 1.4, 1.5]);
      near(T.flightPoint(from, to, 0.5, { ...C, ARC: 2 * C.ARC })[1] - 1.4, 2 * (m[1] - 1.4));
      // s outside 0..1 stays on the ends; from == to is a point; the inputs are not changed.
      nearVec(T.flightPoint(from, to, -3, C), from);
      nearVec(T.flightPoint(from, to, 7, C), to);
      nearVec(T.flightPoint(from, from, 0.5, C), from);
      assert.ok(T.flightPoint(from, to, NaN, C).every(Number.isFinite));
      assert.deepEqual([from, to], [[1, 1.2, 0.5], [3.5, 1.6, 2.5]]);
      assert.notEqual(T.flightPoint(from, to, 0, C), from, 'a new array');
      assert.deepEqual(T.flightPoint(from, to, 0.3), T.flightPoint(from, to, 0.3, C), 'the default cfg is the config module');
   });

   // ---- the simple physics of a thrown ball (task 10) ----

   const PH = await load('js/scenes/walls/physics.js');
   const BR = C.BALL_R, [BX, BZ] = C.BIN_AT;

   await check('config: the physics, the throw, the bin: every number is a constant of config.js', () => {
      assert.equal(C.GRAVITY, 3);
      assert.equal(C.PHYS_MAX_STEP_S, 0.005);
      assert.equal(C.CEIL_BOUNCE, 0.5);
      assert.equal(C.FLOOR_BOUNCE, 0.4);
      assert.equal(C.FLOOR_FRICTION, 0.7);
      assert.equal(C.REST_V, 0.3);
      assert.equal(C.THROW_GAIN, 2.0);
      assert.equal(C.THROW_MAX_SPEED, 10);
      assert.equal(C.THROW_AIM, 0.2);
      assert.equal(C.REST_HOME_S, 1.5);
      assert.equal(C.FLIGHT_MAX_S, 4);
      assert.equal(C.SWALLOW_S, 0.3);
      assert.equal(C.GRAB_R, 0.2);
      assert.equal(C.FLY_S, 0.4, 'the guided flight home is faster now');
      assert.equal(C.THROW_HEAD_BLEND, undefined, 'the blend of the guided throw is gone');
      assert.deepEqual(C.BIN_AT, [L - 0.4, 0.4], '0.4 m out from both walls, at the right end of the anchor wall');
      assert.equal(C.BIN_R, 0.15);
      assert.equal(C.BIN_H, 0.4);
      assert.equal(C.BIN_BOUNCE, 0.4);
      assert.ok(C.BIN_RAY_MARGIN > 0);
      assert.ok(C.BIN_AT[0] - C.BIN_R - BR > 0 && C.BIN_AT[0] + C.BIN_R + BR < L && C.BIN_AT[1] - C.BIN_R - BR > 0, 'the bin stands inside the room, clear of the walls');
   });

   // Runs a ball until something other than a bounce happens (or `limit` seconds): { events: [...], ball, t }.
   const fly = (phys, p, v, { dt = 1 / 60, limit = 12, stopAtBounce = false } = {}) => {
      const ball = phys.ball(p, v), events = [];
      while (ball.t < limit - 1e-12) {
         const ev = phys.step(ball, dt);
         if (ev) { events.push(ev); if (ev.kind !== 'bounce' || stopAtBounce) break; }
         if (ball.rest) break;
      }
      return { events, ball, t: ball.t };
   };
   const phys = PH.createPhysics(C);
   const lastOf = r => r.events[r.events.length - 1];

   await check('physics: a ball thrown horizontally at 3 m/s from (2, 1.5, 2) towards -z hits wall 0 where the closed-form parabola (g = 3) says', () => {
      const r = fly(phys, [2, 1.5, 2], [0, 0, -3], { dt: 1 / 60 });
      const ev = lastOf(r);
      assert.equal(ev.kind, 'wall');
      assert.equal(ev.wall, 0, 'an id');
      const T0 = (2 - BR) / 3;                                    // the centre is BALL_R from the plane z = 0 when it hits
      near(r.t, T0, 1e-9);
      near(ev.cu, 2, 1e-9);
      near(ev.cv, 1.5 - 0.5 * C.GRAVITY * T0 * T0, 1e-9);
      nearVec(r.ball.p, [2, 1.5 - 0.5 * 3 * T0 * T0, BR], 1e-9);
      // The same at a very different step (events are found by the segment, not by the step).
      for (const dt of [1 / 30, 1 / 240, 0.0123, 0.3]) {
         const q = fly(phys, [2, 1.5, 2], [0, 0, -3], { dt });
         near(lastOf(q).cv, ev.cv, 1e-9); near(lastOf(q).cu, ev.cu, 1e-9); near(q.t, r.t, 1e-9);
      }
      // The other three walls, with the id and the place along the wall: wall 1 (x = L, u = +z), 2 (z = D, u = -x), 3 (x = 0, u = -z).
      const w1 = lastOf(fly(phys, [2, 1.5, 1], [5, 0, 0]));
      assert.deepEqual([w1.kind, w1.wall], ['wall', 1]); near(w1.cu, 1, 1e-9);
      const w2 = lastOf(fly(phys, [1, 1.5, 1], [0, 0, 5]));
      assert.deepEqual([w2.kind, w2.wall], ['wall', 2]); near(w2.cu, L - 1, 1e-9);
      const w3 = lastOf(fly(phys, [1, 1.5, 1], [-5, 0, 0]));
      assert.deepEqual([w3.kind, w3.wall], ['wall', 3]); near(w3.cu, D - 1, 1e-9);
      // cv is held to [0, h] (a wall is never hit by a centre above the ceiling or below the floor).
      for (const e of [w1, w2, w3, ev]) assert.ok(e.cv >= 0 && e.cv <= H);
   });

   await check('physics: a ball that is next to a wall and moves away from it, or along it, is not stopped by that wall', () => {
      const r = fly(phys, [2, 1.5, BR / 2], [0, 0, 1], { limit: 0.3 });           // inside BALL_R of wall 0, moving off it
      assert.deepEqual(r.events, [], 'no event: it leaves the wall');
      const s = fly(phys, [2, 1.5, BR / 2], [1, 0, 0], { limit: 0.3 });           // moving along it
      assert.deepEqual(s.events, []);
      const t = fly(phys, [2, 1.5, BR / 2], [0, 0, -1], { limit: 0.3 });          // moving into it: stuck at once
      assert.equal(t.events[0].kind, 'wall');
   });

   await check('physics: the ceiling bounces the ball down with CEIL_BOUNCE of its speed (and no friction), once, and the ball goes on', () => {
      const y0 = 2.0, vy = 2.5, vx = 1.0;
      const r = fly(phys, [2, y0, 2], [vx, vy, 0.5], { stopAtBounce: true });
      const ev = lastOf(r);
      assert.deepEqual(ev, { kind: 'bounce', surface: 'ceiling' });
      const top = H - BR;
      const vHit = Math.sqrt(vy * vy - 2 * C.GRAVITY * (top - y0));              // its upward speed at the ceiling
      near(r.ball.p[1], top, 1e-9);
      near(r.ball.v[1], -vHit * C.CEIL_BOUNCE, 1e-9);
      near(r.ball.v[0], vx, 1e-12); near(r.ball.v[2], 0.5, 1e-12);
      near(r.t, (vy - vHit) / C.GRAVITY, 1e-9);
      // It keeps flying: down to the floor, a floor bounce, never through the ceiling.
      const more = phys.step(r.ball, 0.2);
      assert.equal(more, null);
      assert.ok(r.ball.p[1] < top);
   });

   await check('physics: the floor bounces with FLOOR_BOUNCE, the horizontal speed loses FLOOR_FRICTION at each bounce, and the ball ends at rest in a bounded time', () => {
      const y0 = 1.0, h0 = 0.6;
      const r = fly(phys, [2, y0, 2], [h0, 0, 0], { stopAtBounce: true });
      assert.deepEqual(lastOf(r), { kind: 'bounce', surface: 'floor' });
      const vHit = Math.sqrt(2 * C.GRAVITY * (y0 - BR));
      near(r.ball.p[1], BR, 1e-9);
      near(r.ball.v[1], vHit * C.FLOOR_BOUNCE, 1e-9);
      near(r.ball.v[0], h0 * C.FLOOR_FRICTION, 1e-12);
      // To the end: bounces and a rest, in well under the 4 s of a flight, the ball at rest on the floor.
      const all = fly(phys, [2, y0, 2], [h0, 0, 0]);
      const kinds = all.events.map(e => e.kind + (e.surface ? ':' + e.surface : ''));
      assert.equal(kinds[kinds.length - 1], 'rest');
      assert.ok(kinds.slice(0, -1).every(k => k === 'bounce:floor') && kinds.length >= 2 && kinds.length <= 8, kinds.join(','));
      assert.ok(all.t < 2.5, `at rest after ${all.t} s`);
      assert.deepEqual(all.ball.v, [0, 0, 0]);
      near(all.ball.p[1], BR, 1e-12);
      assert.equal(all.ball.rest, true);
      // A rested ball stays put and says nothing more.
      const p = [...all.ball.p];
      assert.equal(phys.step(all.ball, 1), null);
      assert.deepEqual(all.ball.p, p);
      // The rest rule: both the bounce speed AND the horizontal speed must be under REST_V.
      const fast = fly(phys, [2, BR + 0.0005, 2], [2, 0, 0], { stopAtBounce: true });
      assert.equal(lastOf(fast).kind, 'bounce', 'a slow bounce with a fast slide is no rest');
      const still = fly(phys, [2, BR + 0.01, 2], [0.2, 0, 0]);
      assert.equal(lastOf(still).kind, 'rest', 'a little drop and a slow slide rest at once');
      assert.ok(still.t < 0.2);
      // A ball that is thrown down at the floor from just above it bounces by what it hits with.
      const down = fly(phys, [2, 0.5, 2], [0, -4, 0], { stopAtBounce: true });
      assert.ok(down.ball.v[1] > 0 && down.ball.v[1] > 0.4 * 4 - 1e-9);
   });

   await check('physics: stepping is continuous: a 10 m/s ball at dt = 1/30 passes through no wall, no floor, no ceiling and no side of the bin', () => {
      let seed = 12345;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
      const R2 = C.BIN_R + BR;
      let shots = 0, bins = 0, walls_ = 0, binBounces = 0, rests = 0;
      for (let n = 0; n < 3000; n++) {
         const p = [BR + rnd() * (L - 2 * BR), BR + rnd() * (H - 2 * BR), BR + rnd() * (D - 2 * BR)];
         if (p[1] < C.BIN_H && Math.hypot(p[0] - BX, p[2] - BZ) < R2) continue;      // not starting inside the bin
         const speed = rnd() < 0.5 ? 10 : rnd() * 10, az = rnd() * 2 * Math.PI, el = (rnd() - 0.5) * Math.PI;
         const v = [speed * Math.cos(el) * Math.cos(az), speed * Math.sin(el), speed * Math.cos(el) * Math.sin(az)];
         const ball = phys.ball(p, v);
         shots++;
         for (let i = 0; i < 400; i++) {
            const ev = phys.step(ball, 1 / 30);
            const q = ball.p;
            const tol = 1e-9;
            assert.ok(q[0] > BR - tol && q[0] < L - BR + tol && q[2] > BR - tol && q[2] < D - BR + tol, `inside the walls: ${q}`);
            assert.ok(q[1] > BR - tol && q[1] < H - BR + tol, `between floor and ceiling: ${q}`);
            const d = Math.hypot(q[0] - BX, q[2] - BZ);
            if (!ev || ev.kind !== 'bin') assert.ok(!(q[1] < C.BIN_H - tol && d < R2 - 1e-6), `outside the bin: ${q} d=${d}`);
            if (ev) {
               if (ev.kind === 'bin') { bins++; assert.ok(d < C.BIN_R + 1e-9, 'swallowed through the opening: ' + d); near(q[1], C.BIN_H, 1e-9); break; }
               if (ev.kind === 'wall') { walls_++; break; }
               if (ev.kind === 'rest') { rests++; break; }
               if (ev.surface === 'bin') binBounces++;
            }
         }
      }
      assert.ok(shots > 2800 && bins > 0 && walls_ > 500 && rests > 100 && binBounces > 0, `${shots} shots, ${bins} bins, ${walls_} walls, ${rests} rests, ${binBounces} bin bounces`);
   });

   await check('physics: a ball dropped from above the bin\'s opening is swallowed (bin), one that lands on the rim or beside it is not', () => {
      for (const [dx, dz] of [[0, 0], [0.1, 0], [0, -0.1], [-0.07, 0.07]]) {
         const r = fly(phys, [BX + dx, 1.2, BZ + dz], [0, 0, 0]);
         assert.deepEqual(lastOf(r), { kind: 'bin' }, `${dx},${dz}`);
         near(r.ball.p[1], C.BIN_H, 1e-9);
      }
      // Thrown in a slanted fall through the opening.
      const slant = fly(phys, [BX - 0.5, 1.4, BZ], [0.5 / Math.sqrt(2 * (1.4 - C.BIN_H) / C.GRAVITY), 0, 0]);   // crosses the rim's height over the axis
      assert.equal(lastOf(slant).kind, 'bin');
      // Beside the opening (from the rim out to the side wall of the ball): no bin; it ends at rest outside.
      for (const off of [0.16, 0.2, 0.22, 0.3, 0.5]) {
         const r = fly(phys, [BX + off, 1.2, BZ], [0, 0, 0]);
         assert.equal(lastOf(r).kind, 'rest', `${off}: ${JSON.stringify(r.events.map(e => e.kind))}`);
         assert.ok(Math.hypot(r.ball.p[0] - BX, r.ball.p[2] - BZ) >= C.BIN_R + BR - 1e-6, 'at rest outside the bin');
      }
   });

   await check('physics: a ball thrown at the side of the bin bounces off it (horizontal velocity reflected about the radial normal, times BIN_BOUNCE), never bin', () => {
      const y = 0.2;                                               // below the rim
      // Straight at the axis along -x from the +x side: head-on, the horizontal velocity is reversed and scaled.
      const ball = phys.ball([BX + 1.0, y, BZ], [-3, 0, 0]);
      let ev = null;
      for (let i = 0; i < 400 && !ev; i++) ev = phys.step(ball, 1 / 60);
      assert.deepEqual(ev, { kind: 'bounce', surface: 'bin' });
      near(Math.hypot(ball.p[0] - BX, ball.p[2] - BZ), C.BIN_R + BR, 1e-6);
      near(ball.v[0], 3 * C.BIN_BOUNCE, 1e-9);
      near(ball.v[2], 0, 1e-9);
      // A glancing hit keeps its tangential part (reflected about the normal, then scaled).
      const g = phys.ball([BX + 1.0, y, BZ + 0.12], [-3, 0, 0]);
      ev = null;
      for (let i = 0; i < 400 && !ev; i++) ev = phys.step(g, 1 / 60);
      assert.equal(ev.surface, 'bin');
      const nx = (g.p[0] - BX) / (C.BIN_R + BR), nz = (g.p[2] - BZ) / (C.BIN_R + BR);
      const vn = -3 * nx;                                           // the radial part before
      near(g.v[0], C.BIN_BOUNCE * (-3 - 2 * vn * nx), 1e-6);
      near(g.v[2], C.BIN_BOUNCE * (0 - 2 * vn * nz), 1e-6);
      // Whatever the direction, a ball that flies at the bin below its rim never ends in it (a sweep of 360 azimuths and 6 speeds).
      let bounced = 0;
      for (let k = 0; k < 360; k++) for (const sp of [1, 3, 6, 10]) {
         const az = k * Math.PI / 180, start = [BX + 0.5 * Math.cos(az), 0.1 + (k % 7) * 0.04, BZ + 0.5 * Math.sin(az)];
         if (start[0] < BR || start[0] > L - BR || start[2] < BR || start[2] > D - BR) continue;
         const b = phys.ball(start, [-sp * Math.cos(az), 0, -sp * Math.sin(az)]);
         for (let i = 0; i < 300; i++) {
            const e = phys.step(b, 1 / 30);
            assert.ok(!e || e.kind !== 'bin', 'never swallowed from the side');
            if (e && e.kind === 'bounce' && e.surface === 'bin') bounced++;
            if (e && (e.kind === 'wall' || e.kind === 'rest')) break;
         }
      }
      assert.ok(bounced > 500, `${bounced} bounces off the side`);
   });

   await check('physics: a ball at rest beside the bin stays outside it (and a ball dropped inside the opening from the hand is swallowed at once)', () => {
      const r = phys.ball([BX + C.BIN_R + BR, BR, BZ], [0, 0, 0]);
      r.rest = true;
      assert.equal(phys.step(r, 1), null);
      assert.ok(Math.hypot(r.p[0] - BX, r.p[2] - BZ) >= C.BIN_R + BR - 1e-12);
      // Rolling along the floor into the bin's side stops outside.
      const roll = fly(phys, [BX + 1, BR, BZ], [-1.5, 0, 0]);
      const end = roll.ball.p;
      assert.ok(Math.hypot(end[0] - BX, end[2] - BZ) >= C.BIN_R + BR - 1e-6, 'outside: ' + end);
      assert.ok(roll.events.every(e => e.kind !== 'bin'));
      // The hand lets go inside the opening, below the rim: the ball is in the bin.
      assert.deepEqual(lastOf(fly(phys, [BX, 0.2, BZ], [0, 0, 0])), { kind: 'bin' });
   });

   await check('physics: a step makes no new ball arrays, and a ball is not moved by a zero or bad dt', () => {
      const ball = phys.ball([2, 1.5, 2], [1, 2, 0.5]);
      const p = ball.p, v = ball.v;
      for (let i = 0; i < 20; i++) phys.step(ball, 1 / 90);
      assert.equal(ball.p, p); assert.equal(ball.v, v);
      const at = [...ball.p], t = ball.t;
      for (const bad of [0, -1, NaN, undefined, Infinity]) assert.equal(phys.step(ball, bad), null);
      assert.deepEqual(ball.p, at); assert.equal(ball.t, t);
      // The caller's arrays are copied into the ball, not kept.
      const pin = [1, 1, 1], vin = [0, 0, 0], b2 = phys.ball(pin, vin);
      b2.p[0] = 9; assert.equal(pin[0], 1);
   });

   await check('physics: a smaller step or a bigger one gives the same flight (the steps are exact for a constant gravity)', () => {
      const a = fly(phys, [1, 1.7, 1], [2.5, 3, 1.5], { dt: 1 / 240, stopAtBounce: true });
      const b = fly(phys, [1, 1.7, 1], [2.5, 3, 1.5], { dt: 1 / 20, stopAtBounce: true });
      assert.deepEqual(a.events, b.events);
      nearVec(a.ball.p, b.ball.p, 1e-9); nearVec(a.ball.v, b.ball.v, 1e-9); near(a.t, b.t, 1e-9);
      // The step is cut in pieces of PHYS_MAX_STEP_S at most: a coarse ball can not pass what a fine one meets.
      const cfg2 = { ...C, PHYS_MAX_STEP_S: 0.05 };
      const coarse = PH.createPhysics(cfg2);
      const c = fly(coarse, [1, 1.7, 1], [2.5, 3, 1.5], { dt: 1 / 20, stopAtBounce: true });
      assert.deepEqual(c.events, a.events);
   });

   // ---- the tosser ----

   const mk = (cfg = C) => {
      const ws = W.createWindows(cfg), ts = T.createTosser(cfg);
      const win = ws.create({ wall: 0, cu: 2, cv: 1.5, w: 0.8, h: 0.5 }, 'hi');
      return { ws, ts, win };
   };
   const HOME = pointOn(walls[0], 2, 1.5);        // the centre of that window
   const FIST = [1.6, 1.2, 1.2];
   const sig = u => `${u.from}>${u.state}`;
   const isHomeFlight = win => win.state === 'flying' && win.anim.home;

   const timeline = cfg => {
      const { ws, ts, win } = mk(cfg);
      const seen = [];
      const step = now => { const u = ts.step(now); seen.push(...u); return u; };
      assert.equal(win.state, 'open');
      assert.equal(win.anim, null);
      assert.deepEqual(ts.step(5), [], 'nothing to do while open');

      // Fold: the window shrinks to a ball over FOLD_S and the ball glides from the window to the fist.
      assert.equal(ts.fold(win, 10), true);
      assert.equal(win.state, 'folding');
      assert.equal(ts.hold(win, FIST), true);
      nearVec(win.anim.pos, HOME, 1e-9);
      near(win.anim.s, 0); near(win.anim.ball, 0);
      step(10 + cfg.FOLD_S / 2);
      assert.equal(win.state, 'folding');
      near(win.anim.s, 0.5); near(win.anim.ball, 0.5);
      nearVec(win.anim.pos, lerp3(HOME, FIST, 0.5));
      step(10 + cfg.FOLD_S * 0.99);
      assert.equal(win.state, 'folding');
      assert.ok(win.anim.s > 0.98 && win.anim.s < 1);
      step(10 + cfg.FOLD_S);
      assert.equal(win.state, 'held');
      near(win.anim.s, 1); near(win.anim.ball, 1);
      nearVec(win.anim.pos, FIST);

      // Held: for as long as it takes, and the ball is in the hand.
      step(50);
      assert.equal(win.state, 'held');
      assert.equal(ts.hold(win, [1, 1, 1]), true);
      nearVec(win.anim.pos, [1, 1, 1]);
      step(51);
      nearVec(win.anim.pos, [1, 1, 1]);

      // Throw it at wall 1: flies for FLY_S on the arc, and the window is still on its old wall until it lands.
      const target = { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 };
      const there = pointOn(walls[1], 1.5, 1.4);
      assert.equal(ts.release(win, target, 60), true);
      assert.equal(win.state, 'flying');
      assert.equal(win.anim.home, false);
      nearVec(win.anim.from, [1, 1, 1]);
      nearVec(win.anim.to, there);
      near(win.anim.s, 0);
      nearVec(win.anim.pos, [1, 1, 1]);
      step(60 + cfg.FLY_S / 2);
      near(win.anim.s, 0.5); near(win.anim.ball, 1);
      nearVec(win.anim.pos, T.flightPoint([1, 1, 1], there, 0.5, cfg));
      assert.ok(win.anim.pos[1] > ([1, 1, 1][1] + there[1]) / 2, 'on an arc');
      step(60 + cfg.FLY_S * 0.99);
      assert.equal(win.state, 'flying');
      assert.equal(win.wall, 0, 'the window has not moved before it lands');
      step(60 + cfg.FLY_S);
      assert.equal(win.state, 'unfolding');
      assert.deepEqual([win.wall, win.cu, win.cv], [1, 1.5, 1.4], 'it lands where the target says');
      near(win.anim.s, 0); near(win.anim.ball, 1);
      nearVec(win.anim.pos, there);

      // Unfold: the ball flattens onto the wall over UNFOLD_S.
      step(60 + cfg.FLY_S + cfg.UNFOLD_S / 2);
      assert.equal(win.state, 'unfolding');
      near(win.anim.s, 0.5); near(win.anim.ball, 0.5);
      step(60 + cfg.FLY_S + cfg.UNFOLD_S * 0.99);
      assert.equal(win.state, 'unfolding');
      step(60 + cfg.FLY_S + cfg.UNFOLD_S);
      assert.equal(win.state, 'open');
      assert.equal(win.anim, null);
      assert.ok(inside(win, walls[1]));
      assert.equal(win.text, 'hi', 'the text came along');
      assert.deepEqual(ts.step(70), [], 'and nothing more happens');

      // What the scene was told, once each, in order.
      assert.deepEqual(seen.map(sig), ['open>folding', 'folding>held', 'held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.deepEqual(seen.map(u => u.moved), [false, false, false, true, false], 'only the landing changed the window place');
      assert.ok(seen.every(u => u.win === win && u.id === win.id && u.home === false && u.lost === false));
   };

   await check('tosser: folding, held, flying, unfolding, open, with the durations of the constants', () => timeline(C));

   await check('tosser: the durations come from cfg (not literals)', () => timeline({ ...C, FOLD_S: 1.3, FLY_S: 2.1, UNFOLD_S: 0.7 }));

   await check('tosser: a release with no target (a slow throw) flies home, unfolds on the old place and changes nothing', () => {
      const { ts, win } = mk();
      const seen = [];
      ts.fold(win, 0); ts.hold(win, FIST);
      seen.push(...ts.step(C.FOLD_S));
      assert.equal(win.state, 'held');
      assert.equal(ts.release(win, null, 5), true);
      assert.equal(win.state, 'flying');
      assert.equal(win.anim.home, true);
      assert.equal(win.anim.lost, false);
      nearVec(win.anim.from, FIST);
      nearVec(win.anim.to, HOME);
      seen.push(...ts.step(5 + C.FLY_S / 2));
      nearVec(win.anim.pos, T.flightPoint(FIST, HOME, 0.5, C));
      seen.push(...ts.step(5 + C.FLY_S));
      assert.equal(win.state, 'unfolding');
      assert.equal(win.anim.home, true);
      nearVec(win.anim.pos, HOME);
      seen.push(...ts.step(5 + C.FLY_S + C.UNFOLD_S));
      assert.equal(win.state, 'open');
      assert.deepEqual([win.wall, win.cu, win.cv, win.w, win.h], [0, 2, 1.5, 0.8, 0.5]);
      assert.deepEqual(seen.map(sig), ['open>folding', 'folding>held', 'held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.deepEqual(seen.map(u => u.moved), [false, false, false, false, false]);
      assert.ok(seen.slice(2).every(u => u.home) && !seen[0].home, 'the updates say it was a way home');
   });

   await check('tosser: the ball can be released while it is still folding (a short fist), from where it is', () => {
      const { ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST);
      ts.step(C.FOLD_S / 2);
      const mid = win.anim.pos.slice();
      assert.equal(ts.release(win, { wall: 3, cu: 1, cv: 1.2, w: 0.8, h: 0.5 }, C.FOLD_S / 2), true);
      assert.equal(win.state, 'flying');
      nearVec(win.anim.from, mid);
      ts.step(C.FOLD_S / 2 + C.FLY_S + C.UNFOLD_S + 1e-6);
      assert.equal(win.state, 'open');
      assert.equal(win.wall, 3);
   });

   await check('tosser: a target that is off its wall, or given with the wall object, still lands as a window inside its wall', () => {
      const { ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      // Off the corner of wall 2 and bigger than it could take.
      assert.equal(ts.release(win, { wall: walls[2], cu: -3, cv: 99, w: 0.8, h: 0.5 }, 1), true);
      assert.equal(win.anim.to.every(Number.isFinite), true);
      ts.step(1 + C.FLY_S + C.UNFOLD_S);
      assert.equal(win.state, 'open');
      assert.equal(win.wall, 2, 'the wall object was turned into its id');
      assert.ok(inside(win, walls[2]));
      // A target without its size uses the window's own.
      const r = mk();
      r.ts.fold(r.win, 0); r.ts.hold(r.win, FIST); r.ts.step(1);
      r.ts.release(r.win, { wall: 1, cu: 1.5, cv: 1.4 }, 1);
      r.ts.step(5);
      assert.deepEqual([r.win.wall, r.win.cu, r.win.cv, r.win.w, r.win.h], [1, 1.5, 1.4, 0.8, 0.5]);
   });

   await check('tosser: rubbish as a target means the ball flies home', () => {
      for (const bad of [undefined, 5, 'x', {}, { wall: 9, cu: 1, cv: 1 }, { wall: '1', cu: 1, cv: 1 }, { wall: 1, cu: NaN, cv: 1 }, { wall: 1, cu: 1, cv: Infinity }, { wall: 1 }]) {
         const { ts, win } = mk();
         ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
         assert.equal(ts.release(win, bad, 1), true, JSON.stringify(bad));
         assert.equal(win.anim.home, true, JSON.stringify(bad));
         ts.step(5);
         assert.equal(win.state, 'open');
         assert.deepEqual([win.wall, win.cu, win.cv], [0, 2, 1.5]);
      }
   });

   await check('tosser: a hand lost while holding the ball (Review Focus 2): it hangs for LOST_RETURN_S, then flies home and unfolds', () => {
      const { ts, win } = mk();
      const seen = [];
      ts.fold(win, 0); ts.hold(win, FIST);
      seen.push(...ts.step(C.FOLD_S));
      assert.equal(win.state, 'held');
      assert.equal(ts.lost(win, 2), true);
      assert.equal(win.anim.lost, true);
      assert.equal(ts.lost(win, 2.5), false, 'once is enough, the first moment counts');
      // Until LOST_RETURN_S has passed the ball stays where the hand left it.
      seen.push(...ts.step(2 + C.LOST_RETURN_S / 2));
      seen.push(...ts.step(2 + C.LOST_RETURN_S - 0.01));
      assert.equal(win.state, 'held');
      nearVec(win.anim.pos, FIST);
      assert.equal(ts.hold(win, [0, 0, 0]), false, 'a lost hand cannot move it');
      nearVec(win.anim.pos, FIST);
      assert.equal(ts.release(win, { wall: 1, cu: 1, cv: 1, w: 0.8, h: 0.5 }, 2.5), false, 'nor throw it');
      // Then it goes home along the arc, in FLY_S, and unfolds in UNFOLD_S.
      const t = 2 + C.LOST_RETURN_S;
      seen.push(...ts.step(t));
      assert.equal(win.state, 'flying');
      assert.equal(win.anim.home, true);
      assert.equal(win.anim.lost, true);
      nearVec(win.anim.from, FIST);
      nearVec(win.anim.to, HOME);
      near(win.anim.s, 0);
      seen.push(...ts.step(t + C.FLY_S / 2));
      nearVec(win.anim.pos, T.flightPoint(FIST, HOME, 0.5, C));
      seen.push(...ts.step(t + C.FLY_S));
      assert.equal(win.state, 'unfolding');
      seen.push(...ts.step(t + C.FLY_S + C.UNFOLD_S));
      assert.equal(win.state, 'open');
      assert.deepEqual([win.wall, win.cu, win.cv, win.w, win.h], [0, 2, 1.5, 0.8, 0.5], 'back on the old place, unchanged');
      assert.deepEqual(seen.map(sig), ['open>folding', 'folding>held', 'held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.ok(seen.slice(2).every(u => u.lost && u.home && !u.moved));
   });

   await check('tosser: LOST_RETURN_S comes from cfg, and a loss during the fold is timed from the loss', () => {
      const cfg = { ...C, LOST_RETURN_S: 0.25 };
      const { ts, win } = mk(cfg);
      ts.fold(win, 0); ts.hold(win, FIST);
      ts.step(0.1);
      assert.equal(ts.lost(win, 0.1), true, 'a hand lost while the ball is still folding');
      ts.step(0.1 + 0.2);
      assert.notEqual(win.state, 'flying');
      ts.step(0.1 + 0.25);
      assert.ok(isHomeFlight(win), `the loss clock ran from 0.1: ${win.state}`);
      ts.step(0.1 + 0.25 + cfg.FLY_S + cfg.UNFOLD_S);
      assert.equal(win.state, 'open');
   });

   await check('tosser (decision): a fist from the same hand after a loss re-grabs the returning ball: while it waits, or flies home, not once it unfolds', () => {
      // a) it is waiting: the hand comes back after 0.3 s in a fist
      let { ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      ts.lost(win, 2);
      ts.step(2.3);
      assert.equal(ts.fold(win, 2.3), true);
      assert.equal(win.state, 'folding');
      assert.equal(win.anim.lost, false, 'no longer on its way home');
      assert.equal(win.anim.home, false);
      near(win.anim.ball, 1, 1e-9);
      nearVec(win.anim.pos, FIST);                       // it starts from where it hung
      const FIST2 = [1.7, 1.25, 1.1];
      assert.equal(ts.hold(win, FIST2), true);
      ts.step(2.3 + C.FOLD_S / 2);
      assert.ok(win.anim.ball === 1 && win.state === 'folding');
      nearVec(win.anim.pos, lerp3(FIST, FIST2, 0.5));    // it glides into the new fist
      ts.step(2.3 + C.FOLD_S);
      assert.equal(win.state, 'held');
      nearVec(win.anim.pos, FIST2);
      ts.step(2 + C.LOST_RETURN_S + 0.5);                 // the old deadline has passed, and nothing happens
      assert.equal(win.state, 'held');
      assert.equal(win.anim.lost, false);
      // ... and it can be thrown as usual.
      assert.equal(ts.release(win, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 4), true);
      ts.step(4 + C.FLY_S + C.UNFOLD_S);
      assert.equal(win.state, 'open');
      assert.equal(win.wall, 1);

      // b) it is already on its way home when the fist comes back
      ({ ts, win } = mk());
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      ts.lost(win, 2);
      const t = 2 + C.LOST_RETURN_S;
      ts.step(t + C.FLY_S / 2);
      assert.ok(isHomeFlight(win) && win.anim.lost);
      const ballAt = win.anim.pos.slice();
      assert.equal(ts.fold(win, t + C.FLY_S / 2), true);
      assert.equal(win.state, 'folding');
      assert.equal(win.anim.home, false);
      nearVec(win.anim.pos, ballAt);                      // the ball did not jump
      nearVec(win.anim.from, ballAt);
      ts.hold(win, FIST2);
      ts.step(t + C.FLY_S / 2 + C.FOLD_S);
      assert.equal(win.state, 'held');
      nearVec(win.anim.pos, FIST2);
      ts.step(t + 10);                                    // it never goes home on its own now
      assert.equal(win.state, 'held');

      // c) it has landed and is unfolding: it is a window again, a fist cannot take it
      ({ ts, win } = mk());
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      ts.lost(win, 2);
      ts.step(2 + C.LOST_RETURN_S + C.FLY_S + 0.01);
      assert.equal(win.state, 'unfolding');
      assert.equal(ts.fold(win, 2 + C.LOST_RETURN_S + C.FLY_S + 0.01), false);
      assert.equal(win.state, 'unfolding');

      // d) a ball that was released (slow throw home, or a real throw) is not a lost one: a fist does not catch it
      for (const target of [null, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }]) {
         ({ ts, win } = mk());
         ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
         ts.release(win, target, 1);
         ts.step(1.2);
         assert.equal(ts.fold(win, 1.2), false);
         assert.equal(win.state, 'flying');
         assert.equal(win.anim.home, target === null);
      }

      // e) a re-grabbed ball that is lost again starts a new wait from the new loss
      ({ ts, win } = mk());
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      ts.lost(win, 2);
      ts.fold(win, 2.5); ts.hold(win, FIST2); ts.step(3);
      ts.lost(win, 3);
      ts.step(3 + C.LOST_RETURN_S - 0.01);
      assert.equal(win.state, 'held');
      ts.step(3 + C.LOST_RETURN_S);
      assert.ok(isHomeFlight(win));
   });

   await check('tosser: a ball lost while it is still folding can be re-grabbed too', () => {
      const { ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST);
      ts.step(0.1);
      ts.lost(win, 0.1);
      assert.equal(ts.fold(win, 0.3), true);
      assert.equal(win.state, 'folding');
      assert.equal(win.anim.lost, false);
      ts.hold(win, FIST);
      ts.step(0.3 + C.FOLD_S + 2);
      assert.equal(win.state, 'held');
   });

   await check('tosser: calls that do not fit the state are refused and change nothing', () => {
      const { ts, win } = mk();
      // An open window has no ball to hold, release or lose.
      assert.equal(ts.hold(win, FIST), false);
      assert.equal(ts.release(win, null, 0), false);
      assert.equal(ts.lost(win, 0), false);
      assert.equal(win.state, 'open');
      assert.equal(win.anim, null);
      // Bad arguments.
      for (const bad of [null, undefined, 5, 'x']) assert.equal(ts.fold(bad, 0), false);
      assert.equal(ts.fold(win, NaN), false);
      assert.equal(ts.fold(win, undefined), false);
      assert.equal(win.state, 'open');
      // A window the tosser does not know that is not open is not picked up.
      assert.equal(ts.fold({ ...win, state: 'unfolding' }, 0), false);
      assert.equal(ts.fold({ ...win, wall: 9 }, 0), false, 'a wall that is not in the room');
      // Folding.
      assert.equal(ts.fold(win, 0), true);
      assert.equal(ts.fold(win, 0.1), false, 'a window that is folding cannot be folded again');
      ts.hold(win, FIST);
      for (const bad of [[NaN, 0, 0], [1, 2], 'x', null, undefined]) {
         assert.equal(ts.hold(win, bad), false);
      }
      ts.step(1);
      assert.equal(ts.fold(win, 1), false, 'nor when it is held');
      assert.equal(ts.release(win, null, NaN), false);
      assert.equal(ts.lost(win, NaN), false);
      assert.equal(win.state, 'held');
      nearVec(win.anim.pos, FIST);
      // Flying: no hold, no release, no loss.
      ts.release(win, null, 2);
      assert.equal(ts.hold(win, FIST), false);
      assert.equal(ts.release(win, null, 2.1), false);
      assert.equal(ts.lost(win, 2.1), false);
      assert.equal(win.state, 'flying');
      // step with no time does nothing.
      ts.step(2.1);
      assert.deepEqual(ts.step(NaN), []);
      assert.deepEqual(ts.step(undefined), []);
      assert.equal(win.state, 'flying');
   });

   await check('tosser: steps are by the time given: a long pause passes through every state once, the same time twice does nothing, time never runs backwards into an error', () => {
      const { ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST);
      ts.step(1);
      ts.release(win, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 1);
      const ups = ts.step(100);                      // the frame loop stalled for 99 s
      assert.deepEqual(ups.map(sig), ['held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.equal(win.state, 'open');
      assert.equal(win.wall, 1);
      assert.deepEqual(ts.step(100), []);
      assert.deepEqual(ts.step(50), []);
      // Time going back while something is happening only holds it at the start.
      const { ts: t2, win: w2 } = mk();
      t2.fold(w2, 10); t2.hold(w2, FIST);
      t2.step(5);
      assert.equal(w2.state, 'folding');
      near(w2.anim.s, 0);
      nearVec(w2.anim.pos, HOME);
      // A pause across the fold and the wait: every transition comes once, in order.
      const { ts: t3, win: w3 } = mk();
      t3.fold(w3, 0); t3.hold(w3, FIST);
      t3.lost(w3, 0.2);
      const all = t3.step(50);
      assert.deepEqual(all.map(sig), ['open>folding', 'folding>held', 'held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.equal(w3.state, 'open');
   });

   await check('tosser: the same calls stepped at 20, 60 or 240 Hz give the same changes of state, the same ball on the arc, and the same end', () => {
      const target = { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 };
      const runAt = hz => {
         const { ws, ts, win } = mk();
         const sigs = [];
         let pos = null;
         for (let i = 0; i / hz <= 4 + 1e-9; i++) {
            const now = i / hz;
            const at = x => Math.abs(now - x) < 1e-6;
            if (i === 0) ts.fold(win, now);
            if (at(0.1)) ts.hold(win, FIST);
            if (at(1.0)) ts.release(win, target, now);
            sigs.push(...ts.step(now).map(sig));
            if (at(1 + C.FLY_S / 2)) pos = win.anim.pos.slice();
         }
         return { sigs, pos, win: JSON.stringify(ws), state: win.state };
      };
      const base = runAt(60);
      assert.deepEqual(base.sigs, ['open>folding', 'folding>held', 'held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.equal(base.state, 'open');
      nearVec(base.pos, T.flightPoint(FIST, pointOn(walls[1], 1.5, 1.4), 0.5, C));
      for (const hz of [20, 240]) {
         const other = runAt(hz);
         assert.deepEqual(other.sigs, base.sigs, `${hz} Hz`);
         assert.equal(other.win, base.win);
         nearVec(other.pos, base.pos);
      }
   });

   await check('tosser: it runs on the time it is given, never on the wall clock', () => {
      const realNow = Date.now, realPerf = typeof performance === 'object' ? performance.now : null;
      const boom = () => { throw new Error('the wall clock was read'); };
      Date.now = boom;
      if (realPerf) performance.now = boom;
      try {
         const { ts, win } = mk();
         ts.fold(win, 1000); ts.hold(win, FIST); ts.step(1000.5);
         ts.release(win, { wall: 2, cu: 2, cv: 1.2, w: 0.8, h: 0.5 }, 1001);
         ts.step(1001 + C.FLY_S + C.UNFOLD_S);
         assert.equal(win.state, 'open');
         assert.equal(win.wall, 2);
         assert.ok(T.flightPoint(HOME, FIST, 0.5, C));
         assert.ok(T.launchVelocity([2, 0, 0], null, C));
      } finally {
         Date.now = realNow;
         if (realPerf) performance.now = realPerf;
      }
   });

   await check('tosser: two windows, one in each hand, are driven independently', () => {
      const ws = W.createWindows(C), ts = T.createTosser(C);
      const a = ws.create({ wall: 0, cu: 1, cv: 1.5, w: 0.8, h: 0.5 }), b = ws.create({ wall: 2, cu: 1, cv: 1.5, w: 0.8, h: 0.5 });
      ts.fold(a, 0); ts.hold(a, FIST);
      ts.fold(b, 0.2); ts.hold(b, [2, 1.2, 1.2]);
      ts.step(0.5);
      assert.deepEqual([a.state, b.state], ['held', 'folding']);
      ts.lost(b, 0.5);                                           // b flies home LOST_RETURN_S later; a is thrown so that it is unfolding by then
      const relA = 0.5 + C.LOST_RETURN_S - C.FLY_S - C.UNFOLD_S / 2;
      ts.step(relA);
      ts.release(a, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, relA);
      ts.step(relA + 0.1);
      assert.deepEqual([a.state, b.state], ['flying', 'held']);
      const ups = ts.step(0.5 + C.LOST_RETURN_S);
      assert.deepEqual([a.state, b.state], ['unfolding', 'flying']);
      assert.ok(ups.some(u => u.win === a && u.moved) && ups.some(u => u.win === b && u.lost));
      ts.step(10);
      assert.deepEqual([a.state, b.state], ['open', 'open']);
      assert.deepEqual([a.wall, b.wall], [1, 2]);
   });

   await check('tosser: cancel drops a window from the animation (for a window that is removed or reloaded mid-flight)', () => {
      const { ts, win } = mk();
      assert.equal(ts.cancel(win), false, 'nothing to cancel for an open window');
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      ts.release(win, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 1);
      ts.step(1.2);
      assert.equal(ts.cancel(win), true);
      assert.equal(win.state, 'open');
      assert.equal(win.anim, null);
      assert.deepEqual([win.wall, win.cu, win.cv], [0, 2, 1.5], 'it stays where it was');
      assert.deepEqual(ts.step(10), [], 'and the tosser has forgotten it');
      assert.equal(ts.fold(win, 11), true, 'it can be folded again');
   });

   await check('tosser (ruling 5): cancel also drops that window\'s queued updates, and cancelAll lets go of every window and every update', () => {
      const { ws, ts, win: a } = mk();
      const b = ws.create({ wall: 2, cu: 2, cv: 1.5, w: 0.8, h: 0.5 }, 'b');
      // The update of a fold is delivered with the next step: cancelling the window must take it back.
      ts.fold(a, 0); ts.fold(b, 0);
      assert.equal(ts.cancel(a), true);
      const ups = ts.step(0.1);
      assert.deepEqual(ups.map(u => u.id), [b.id], 'only the other window\'s update is left');
      assert.equal(a.state, 'open');
      // A release queues its `flying` update; cancelling right after it takes that back too.
      ts.hold(b, FIST); ts.step(1);
      ts.release(b, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 1);
      assert.equal(ts.cancel(b), true);
      assert.deepEqual(ts.step(1.1), [], 'nothing left of it');
      assert.deepEqual([b.state, b.anim], ['open', null]);
      // cancelAll: two windows in different states, plus queued updates of both.
      const c = ws.create({ wall: 3, cu: 1, cv: 1.5, w: 0.8, h: 0.5 }, 'c');
      ts.fold(a, 5); ts.fold(c, 5); ts.hold(a, FIST); ts.step(6);
      ts.release(a, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 6);
      ts.fold(b, 6);                                     // its `folding` update is still queued
      assert.equal(ts.cancelAll(), 3, 'the number of windows it let go');
      assert.deepEqual([a, b, c].map(w => [w.state, w.anim]), [['open', null], ['open', null], ['open', null]]);
      assert.deepEqual(ts.step(20), [], 'no update of an old window survives');
      assert.equal(ts.cancelAll(), 0, 'nothing more to let go of');
      assert.equal(ts.fold(c, 21), true, 'and every window can be folded again');
   });

   await check('tosser: the default walls are those of cfg.ROOM, and another room is used when given', () => {
      const room = { length: 6, depth: 5, height: 3 };
      const bigWalls = R.walls(room);
      const cfg = { ...C, ROOM: room };
      const ws = W.createWindows(cfg), ts = T.createTosser(cfg);
      const win = ws.create({ wall: 2, cu: 3, cv: 2, w: 0.8, h: 0.5 });
      ts.fold(win, 0);
      nearVec(win.anim.pos, pointOn(bigWalls[2], 3, 2));
      const own = W.createWindows(C), ts2 = T.createTosser(C, bigWalls);
      const w2 = own.create({ wall: 1, cu: 1, cv: 1, w: 0.8, h: 0.5 });
      ts2.fold(w2, 0);
      nearVec(w2.anim.pos, pointOn(bigWalls[1], 1, 1));
      assert.deepEqual(T.createTosser().step(0), []);
   });

   await check('tosser with the window list: after a throw the saved file has the window on its new wall, without state or anim', () => {
      const { ws, ts, win } = mk();
      ts.fold(win, 0); ts.hold(win, FIST); ts.step(1);
      const t = { wall: 1, cu: 1.5, cv: 1.4, w: win.w, h: win.h };
      assert.equal(ts.release(win, t, 1), true);
      ts.step(10);
      const saved = JSON.parse(JSON.stringify(ws));
      assert.deepEqual(saved.windows, [{ id: win.id, wall: 1, cu: t.cu, cv: t.cv, w: win.w, h: win.h, text: 'hi' }]);
      assert.ok(inside(ws.byId(win.id), walls[1]));
      // It is an ordinary window again: it can be moved and resized, and it stays inside its new wall.
      ws.move(win.id, 99, 99);
      ws.resize(win.id, 50);
      assert.ok(inside(ws.byId(win.id), walls[1]));
   });

   // ---- throwing with physics: the tosser flings, rests, swallows, lets a fist catch, and sends a window out of the bin ----

   const BINM = [C.BIN_AT[0], C.BIN_H - C.BIN_MOUTH_DROP, C.BIN_AT[1]];           // the middle of the bin's opening
   const held = (cfg = C, at = FIST) => {                                          // a window in a fist, its ball held (time 1)
      const r = mk(cfg);
      r.ts.fold(r.win, 0); r.ts.hold(r.win, at); r.ts.step(1);
      assert.equal(r.win.state, 'held');
      return r;
   };
   const kinds = ups => ups.map(u => u.kind ? `${u.kind}:${u.surface}` : sig(u));

   await check('tosser fling: a ball flies under the physics and lands where the parabola says, then unfolds there with the window\'s own size', () => {
      const { ws, ts, win } = held();
      const seen = [];
      const v = [4, 0, 0];
      assert.equal(ts.fling(win, v, 1), true);
      assert.equal(win.state, 'flying');
      assert.equal(win.anim.phys, true);
      assert.equal(win.anim.home, false);
      assert.equal(ts.catchable(win), true);
      nearVec(win.anim.pos, FIST);
      const T0 = (L - C.BALL_R - FIST[0]) / 4;                                      // when the centre is BALL_R from wall 1
      seen.push(...ts.step(1 + T0 / 2));
      nearVec(win.anim.pos, [FIST[0] + 2 * T0, FIST[1] - 0.5 * C.GRAVITY * (T0 / 2) ** 2, FIST[2]], 1e-9);
      assert.equal(win.state, 'flying');
      assert.equal(win.wall, 0, 'the window has not moved before it lands');
      seen.push(...ts.step(1 + T0 - 0.01));
      assert.equal(win.state, 'flying');
      seen.push(...ts.step(1 + T0 + 0.01));
      assert.equal(win.state, 'unfolding');
      assert.equal(win.anim.phys, false);
      const y = FIST[1] - 0.5 * C.GRAVITY * T0 * T0;
      assert.deepEqual([win.wall, win.w, win.h], [1, 0.8, 0.5]);
      near(win.cu, FIST[2], 1e-9); near(win.cv, y, 1e-9);                           // centred on the hit (cu along wall 1 is z)
      nearVec(win.anim.to, pointOn(walls[1], FIST[2], y), 1e-9);
      near(win.anim.s, 0.01 / C.UNFOLD_S, 1e-9);                                      // the unfolding began at the landing, not at the next frame
      seen.push(...ts.step(1 + T0 + C.UNFOLD_S));
      assert.equal(win.state, 'open');
      assert.deepEqual(kinds(seen), ['held>flying', 'flying>unfolding', 'unfolding>open']);
      assert.deepEqual(seen.map(u => u.moved), [false, true, false]);
      assert.equal(win.text, 'hi');
      assert.ok(inside(ws.byId(win.id), walls[1]));
   });

   await check('tosser fling: a window thrown at a corner or an edge lands inside its wall (fit), a window bigger than the wall shrinks', () => {
      // Hits wall 3 (x = 0) at z = 0.3, near its end: the window is brought inside the wall's margin.
      const r = held(C, [0.8, 1.2, 0.3]);
      r.ts.fling(r.win, [-5, 0, 0], 1);
      r.ts.step(10);
      assert.equal(r.win.wall, 3);
      assert.ok(inside(r.win, walls[3]));
      near(r.win.cu + r.win.w / 2, D - C.MARGIN, 1e-9);            // hit 0.3 m from the far end of wall 3: the window is brought back inside
      // A huge window shrinks to the wall.
      const big = held();
      big.win.w = 9; big.win.h = 5.625;
      big.ts.fling(big.win, [4, 0, 0], 1);
      big.ts.step(10);
      assert.ok(inside(big.win, walls[1]) && big.win.w <= walls[1].w - 2 * C.MARGIN + 1e-9);
      near(big.win.w / big.win.h, 1.6, 1e-9);
   });

   await check('tosser fling: the floor bounces (told, once each), the ball rests, a fist can catch it, and REST_HOME_S later it flies home and unfolds on its own place', () => {
      const { ts, win } = held(C, [2, 0.6, 1.2]);
      const seen = [];
      assert.equal(ts.fling(win, [0.5, 0, 0], 1), true);
      let restAt = null;
      for (let t = 1; t < 5 && !restAt; t += 1 / 60) {
         const ups = ts.step(t);
         seen.push(...ups);
         if (ups.some(u => u.state === 'resting')) restAt = t;
      }
      assert.ok(restAt && restAt < 3, `at rest at ${restAt}`);
      const bounces = seen.filter(u => u.kind === 'bounce');
      assert.ok(bounces.length >= 1 && bounces.every(u => u.surface === 'floor' && u.state === 'flying' && u.from === 'flying' && u.win === win && u.id === win.id));
      assert.equal(win.state, 'resting');
      assert.equal(ts.catchable(win), true);
      assert.equal(win.anim.phys, true);
      near(win.anim.pos[1], C.BALL_R, 1e-9);
      const lying = win.anim.pos.slice();
      seen.push(...ts.step(restAt + C.REST_HOME_S / 2));
      assert.equal(win.state, 'resting');
      nearVec(win.anim.pos, lying);
      near(win.anim.s, 0.5, 0.05);
      // After REST_HOME_S it flies home on the guided arc (FLY_S), unfolds there, and nothing about the window changed.
      const tHome = ts.step(restAt + C.REST_HOME_S + 0.02);
      seen.push(...tHome);
      assert.ok(isHomeFlight(win), win.state);
      assert.equal(win.anim.phys, false);
      assert.equal(ts.catchable(win), false, 'a ball on its way home cannot be caught');
      nearVec(win.anim.to, HOME);
      seen.push(...ts.step(restAt + C.REST_HOME_S + C.FLY_S + C.UNFOLD_S + 0.1));
      assert.equal(win.state, 'open');
      assert.deepEqual([win.wall, win.cu, win.cv, win.w, win.h], [0, 2, 1.5, 0.8, 0.5]);
      const flow = seen.filter(u => !u.kind).map(sig);
      assert.deepEqual(flow, ['held>flying', 'flying>resting', 'resting>flying', 'flying>unfolding', 'unfolding>open']);
      assert.deepEqual(seen.filter(u => !u.kind).map(u => u.moved), [false, false, false, false, false], 'home: the window does not move');
      assert.ok(seen.filter(u => u.state === 'flying' && u.from === 'resting').every(u => u.home === true));
   });

   await check('tosser fling: REST_HOME_S and FLIGHT_MAX_S come from cfg; a ball that has been in the air FLIGHT_MAX_S flies home from where it is', () => {
      const cfg = { ...C, REST_HOME_S: 0.25 };
      const a = held(cfg, [2, 0.2, 1.2]);
      a.ts.fling(a.win, [0, 0, 0], 1);
      let rest = null;
      for (let t = 1; t < 3 && !rest; t += 1 / 120) if (a.ts.step(t).some(u => u.state === 'resting')) rest = t;
      assert.ok(rest);
      a.ts.step(rest + 0.24);
      assert.equal(a.win.state, 'resting');
      a.ts.step(rest + 0.26);
      assert.ok(isHomeFlight(a.win), 'home after 0.25 s, not 1.5');
      // A ball thrown straight up stays in the air longer than a (short) FLIGHT_MAX_S: it is sent home from the air.
      const cfg2 = { ...C, FLIGHT_MAX_S: 0.5 };
      const b = held(cfg2, [2, 1.0, 1.2]);
      b.ts.fling(b.win, [0, 3, 0], 1);
      const seen = b.ts.step(1.49);
      assert.equal(b.win.state, 'flying');
      assert.equal(b.win.anim.home, false);
      seen.push(...b.ts.step(1.5 + 0.01));
      assert.ok(isHomeFlight(b.win), 'home');
      const y = 1.0 + 3 * 0.5 - 0.5 * C.GRAVITY * 0.25;
      nearVec(b.win.anim.from, [2, y, 1.2], 1e-9);                                       // from where it was in the air at FLIGHT_MAX_S
      near(b.win.anim.s, 0.01 / C.FLY_S, 1e-9);
      b.ts.step(10);
      assert.equal(b.win.state, 'open');
      assert.deepEqual([b.win.wall, b.win.cu, b.win.cv], [0, 2, 1.5]);
   });

   await check('tosser fling: the ceiling bounces a thrown ball down (told), and a long throw ends: on a wall, at rest, or home', () => {
      const { ts, win } = held(C, [2, 2.2, 1.2]);
      ts.fling(win, [0, 4, 0], 1);
      const seen = [];
      for (let t = 1; t < 12; t += 1 / 60) seen.push(...ts.step(t));
      const ceil = seen.filter(u => u.kind === 'bounce' && u.surface === 'ceiling');
      assert.equal(ceil.length >= 1, true, kinds(seen).join(' '));
      assert.equal(win.state, 'open');
      assert.deepEqual([win.wall, win.cu, win.cv], [0, 2, 1.5], 'a throw into the ceiling and the floor ends at home');
      // (a throw is never lost: whatever it does, the window is open at the end, on some wall of the room)
      for (const [vx, vy, vz] of [[3, 2, -1], [-9, 1, 2], [0.2, -1, 0.1], [6, -3, 6], [0, 10, 0], [-7, 0, 7]]) {
         const r = held();
         r.ts.fling(r.win, [vx, vy, vz], 1);
         for (let t = 1; t < 12; t += 1 / 30) r.ts.step(t);
         assert.equal(r.win.state, 'open', `${vx},${vy},${vz}`);
         assert.ok(inside(r.win, walls[r.win.wall]));
      }
   });

   await check('tosser fling: a ball dropped over the bin\'s opening is swallowed: it shrinks into the opening (SWALLOW_S), then the update says binned, and the window is the scene\'s to remove', () => {
      const { ts, win } = held(C, [C.BIN_AT[0], 1.2, C.BIN_AT[1]]);
      ts.fling(win, [0, 0, 0], 1);
      const seen = ts.step(1.2);
      const tIn = Math.sqrt(2 * (1.2 - C.BIN_H) / C.GRAVITY);
      assert.equal(win.state, 'flying');
      seen.push(...ts.step(1 + tIn + 0.001));
      assert.equal(win.state, 'swallowing');
      assert.equal(win.anim.phys, false);
      assert.equal(ts.catchable(win), false, 'a swallowed ball is gone');
      near(win.anim.size, 1, 0.01);
      near(win.anim.ball, 1);
      const t0 = 1 + tIn;
      seen.push(...ts.step(t0 + C.SWALLOW_S / 2));
      assert.equal(win.state, 'swallowing');
      near(win.anim.s, 0.5, 1e-6);
      assert.ok(win.anim.size < 1 && win.anim.size > C.BIN_BALL_R / C.BALL_R);
      assert.ok(win.anim.pos[1] < C.BIN_H && win.anim.pos[1] > BINM[1], 'on its way down into the opening');
      seen.push(...ts.step(t0 + C.SWALLOW_S * 0.99));
      assert.equal(win.state, 'swallowing');
      seen.push(...ts.step(t0 + C.SWALLOW_S + 0.001));
      assert.equal(win.state, 'open', 'the tosser has let go of it');
      assert.equal(win.anim, null);
      assert.deepEqual(kinds(seen), ['held>flying', 'flying>swallowing', 'swallowing>binned']);
      assert.equal(seen[2].state, 'binned');
      assert.equal(seen[2].win, win);
      assert.deepEqual([win.wall, win.cu, win.cv, win.w, win.h, win.text], [0, 2, 1.5, 0.8, 0.5, 'hi'], 'the window keeps its old place and text (it is the trash now)');
      assert.deepEqual(ts.step(20), [], 'nothing more');
      // the swallowing ends at the middle of the opening and at the size of the plain ball that sits there
      const s2 = held(C, [C.BIN_AT[0], 1.2, C.BIN_AT[1]]);
      s2.ts.fling(s2.win, [0, 0, 0], 1);
      s2.ts.step(1 + tIn + 0.001);
      s2.ts.step(1 + tIn + C.SWALLOW_S * 0.999999);
      nearVec(s2.win.anim.pos, BINM, 1e-4);
      near(s2.win.anim.size, C.BIN_BALL_R / C.BALL_R, 1e-3);
   });

   await check('tosser fling: the bin\'s side bounces a ball off, and a ball that meets nothing but the bin\'s rim slides off it (no swallowing)', () => {
      const { ts, win } = held(C, [C.BIN_AT[0] - 1.0, 0.2, C.BIN_AT[1]]);
      ts.fling(win, [3, 0, 0], 1);
      const seen = [];
      for (let t = 1; t < 3; t += 1 / 60) seen.push(...ts.step(t));
      assert.ok(seen.some(u => u.kind === 'bounce' && u.surface === 'bin'), kinds(seen).join(' '));
      assert.ok(!seen.some(u => u.state === 'swallowing' || u.state === 'binned'));
   });

   await check('tosser catch: a fist takes a ball in the air or at rest back (folding with the ball kept, from where it is); a ball on its way home, swallowed or unfolding cannot be caught', () => {
      // In the air.
      const a = held();
      a.ts.fling(a.win, [3, 1, 0], 1);
      a.ts.step(1.2);
      const where = a.win.anim.pos.slice();
      assert.equal(a.ts.catchable(a.win), true);
      assert.equal(a.ts.fold(a.win, 1.2), true);
      assert.equal(a.win.state, 'folding');
      assert.equal(a.win.anim.ball, 1, 'it is a ball all through');
      assert.equal(a.win.anim.phys, false);
      assert.equal(a.ts.catchable(a.win), false);
      nearVec(a.win.anim.pos, where);
      const FIST2 = [2, 1.2, 1.5];
      assert.equal(a.ts.hold(a.win, FIST2), true);
      a.ts.step(1.2 + C.FOLD_S / 2);
      nearVec(a.win.anim.pos, lerp3(where, FIST2, 0.5), 1e-9);
      a.ts.step(1.2 + C.FOLD_S);
      assert.equal(a.win.state, 'held');
      nearVec(a.win.anim.pos, FIST2);
      // ... and it can be thrown again, from the new fist, with the new velocity.
      assert.equal(a.ts.fling(a.win, [-4, 0, 0], 1.7), true);
      a.ts.step(20);
      assert.equal(a.win.state, 'open');
      assert.equal(a.win.wall, 3);
      // At rest.
      const b = held(C, [2, 0.2, 1.2]);
      b.ts.fling(b.win, [0, 0, 0], 1);
      let rest = null;
      for (let t = 1; t < 3 && !rest; t += 1 / 120) if (b.ts.step(t).some(u => u.state === 'resting')) rest = t;
      assert.equal(b.win.state, 'resting');
      assert.equal(b.ts.fold(b.win, rest + 0.5), true);
      assert.equal(b.win.state, 'folding');
      b.ts.hold(b.win, FIST2); b.ts.step(rest + 0.5 + C.FOLD_S);
      assert.equal(b.win.state, 'held');
      b.ts.step(rest + 20);
      assert.equal(b.win.state, 'held', 'a caught ball does not fly home on the rest clock');
      // Not catchable: a guided flight (home), unfolding, a window that is open, a held ball, a swallowed ball.
      const c = held();
      c.ts.release(c.win, null, 1);
      assert.equal(c.ts.catchable(c.win), false);
      c.ts.step(1.1);
      assert.equal(c.ts.fold(c.win, 1.1), false);
      const d = held();
      d.ts.release(d.win, { wall: 1, cu: 1.5, cv: 1.4, w: 0.8, h: 0.5 }, 1);
      d.ts.step(1 + C.FLY_S + 0.1);
      assert.equal(d.win.state, 'unfolding');
      assert.equal(d.ts.catchable(d.win), false);
      assert.equal(d.ts.fold(d.win, 1.6), false);
      assert.equal(held().ts.catchable(held().win), false);
      assert.equal(mk().ts.catchable(mk().win), false);
      assert.equal(T.createTosser(C).catchable({}), false);
   });

   await check('tosser send: a window put at its place in the list comes out of the bin as a ball (growing from the plain ball\'s size), flies the guided arc to its place and unfolds there', () => {
      const { ts, win } = mk();
      const seen = [];
      assert.equal(ts.send(win, BINM, 5), true);
      assert.equal(win.state, 'flying');
      assert.equal(win.anim.home, true);
      assert.equal(win.anim.phys, false);
      nearVec(win.anim.from, BINM); nearVec(win.anim.to, HOME);
      near(win.anim.size, C.BIN_BALL_R / C.BALL_R, 1e-9);
      near(win.anim.ball, 1);
      seen.push(...ts.step(5 + C.FLY_S / 2));
      nearVec(win.anim.pos, T.flightPoint(BINM, HOME, 0.5, C));
      assert.ok(win.anim.size > C.BIN_BALL_R / C.BALL_R && win.anim.size < 1);
      seen.push(...ts.step(5 + C.FLY_S + 0.01));
      assert.equal(win.state, 'unfolding');
      near(win.anim.size, 1, 1e-9);
      seen.push(...ts.step(5 + C.FLY_S + C.UNFOLD_S));
      assert.equal(win.state, 'open');
      assert.deepEqual([win.wall, win.cu, win.cv, win.w, win.h], [0, 2, 1.5, 0.8, 0.5]);
      assert.deepEqual(seen.map(sig), ['open>flying', 'flying>unfolding', 'unfolding>open']);
      assert.deepEqual(seen.map(u => u.moved), [false, false, false], 'the window does not move');
      assert.deepEqual(ts.step(0).length, 0);
      // Refused for a window that is not open (or not in its place), and for rubbish.
      const f = mk();
      f.ts.fold(f.win, 0);
      assert.equal(f.ts.send(f.win, BINM, 1), false);
      assert.equal(ts.send(null, BINM, 1), false);
      assert.equal(ts.send(win, [NaN, 0, 0], 1), false);
      assert.equal(ts.send(win, BINM, NaN), false);
      assert.equal(ts.send({ state: 'open', wall: 9, cu: 1, cv: 1 }, BINM, 1), false, 'a window with no wall has no home');
   });

   await check('tosser fling: refused for a ball that is not held (open, flying, lost, rubbish), and a fling can be cancelled', () => {
      const o = mk();
      assert.equal(o.ts.fling(o.win, [1, 0, 0], 1), false, 'an open window');
      const h = held();
      assert.equal(h.ts.fling(h.win, [1, NaN, 0], 1), false);
      assert.equal(h.ts.fling(h.win, [1, 0], 1), false);
      assert.equal(h.ts.fling(h.win, [1, 0, 0], NaN), false);
      assert.equal(h.ts.fling(h.win, [1, 0, 0], 1), true);
      assert.equal(h.ts.fling(h.win, [1, 0, 0], 1.1), false, 'already flying');
      const l = held();
      l.ts.lost(l.win, 1);
      assert.equal(l.ts.fling(l.win, [1, 0, 0], 1.1), false, 'a lost hand cannot throw');
      // A flight that is cancelled leaves no update and no state.
      const c = held();
      c.ts.fling(c.win, [3, 0, 0], 1);
      c.ts.step(1.2);
      assert.equal(c.ts.cancel(c.win), true);
      assert.deepEqual(c.ts.step(10), []);
      assert.deepEqual([c.win.state, c.win.anim], ['open', null]);
      // And a throw while the ball is still folding goes from where the ball is.
      const f = mk();
      f.ts.fold(f.win, 0); f.ts.hold(f.win, FIST); f.ts.step(0.2);
      const at = f.win.anim.pos.slice();
      assert.equal(f.ts.fling(f.win, [0, 0, 0], 0.2), true);
      nearVec(f.win.anim.pos, at);
      assert.equal(f.win.state, 'flying');
   });

   await check('tosser fling: the same flight at 20, 60 or 240 Hz gives the same updates, the same landing and the same bounces', () => {
      const runAt = hz => {
         const { ts, win, ws } = mk();
         const sigs = [];
         for (let i = 0; i / hz <= 8 + 1e-9; i++) {
            const now = i / hz;
            if (i === 0) ts.fold(win, now);
            if (i === Math.round(0.1 * hz)) ts.hold(win, [1.6, 0.9, 1.0]);
            if (i === Math.round(1 * hz)) ts.fling(win, [2.5, 1.5, 0.7], now);
            sigs.push(...ts.step(now).map(u => kinds([u])[0]));
         }
         return { sigs, file: ws.toJSON().windows[0], state: win.state };
      };
      const base = runAt(60);
      assert.equal(base.state, 'open');
      assert.ok(base.sigs.includes('bounce:floor') || base.sigs.includes('flying>resting') || base.sigs.includes('flying>unfolding'), base.sigs.join(' '));
      for (const hz of [20, 240]) {
         const other = runAt(hz);
         assert.deepEqual(other.sigs, base.sigs, `${hz} Hz`);
         assert.deepEqual([other.file.wall, other.file.id, other.file.text], [base.file.wall, base.file.id, base.file.text]);
         near(other.file.cu, base.file.cu, 1e-9); near(other.file.cv, base.file.cv, 1e-9);
      }
   });

   // ---- wiring: the gesture engine feeds the tosser the way the scene will ----

   // What the scene does with one hand and one window: a fist folds it (a fist after a lost hand re-grabs the ball), the palm
   // holds the ball, an open hand throws it with the hand's velocity, a lost hand starts the return. Returns what the window did.
   const wire = (win, ts, handsAt, until, headDir) => {
      const g = G.createGestures(C);
      const states = [];
      const log = [];
      for (let i = 0; i * DT < until - 1e-9; i++) {
         const t = i * DT;
         const hands = handsAt(t);
         for (const e of g.step({ t, head: null, hands }, walls)) {
            if (e.type === 'fistDown') log.push(['fold', t, ts.fold(win, t)]);
            if (e.type === 'fistUp' && e.lost) log.push(['lost', t, ts.lost(win, t)]);
            if (e.type === 'fistUp' && !e.lost) {
               const v = T.launchVelocity(g.velocity(e.hand), headDir, C);
               log.push(['release', t, ts.fling(win, v, t), v]);
            }
         }
         if (hands.right) ts.hold(win, palmOf(hands.right.joints));
         ts.step(t);
         if (states[states.length - 1] !== win.state) states.push(win.state);
      }
      return { states, log };
   };

   await check('wiring: a fist, a flick and an open hand, through the gesture engine, throw the window to the next wall', () => {
      const { ws, ts, win } = mk();
      const A = [1.4, 1.2, 1.5];
      const sc = script([
         [0.3, 'open', { at: A }],
         [0.7, 'fist', { at: A }],                                                // folds and is held
         [0.2, 'fist', tau => ({ at: [A[0] + 1.5 * tau, A[1], A[2]] })],          // a flick toward +x at 1.5 m/s
         [3, 'open', { at: [A[0] + 0.3, A[1], A[2]] }],                           // the hand opens: released
      ]);
      const { states, log } = wire(win, ts, sc.at, sc.end, [1, 0, 0]);
      assert.deepEqual(states, ['open', 'folding', 'held', 'flying', 'unfolding', 'open']);
      assert.deepEqual(log.map(e => e[0]), ['fold', 'release']);
      near(log[1][3][0], 3.0, 0.15);                                         // THROW_GAIN times the hand's 1.5 m/s, towards wall 1
      assert.equal(win.wall, 1);
      assert.ok(inside(win, walls[1]));
      assert.ok(Math.abs(log[1][1] - 1.2) < 0.05, 'thrown as the hand opened, at about 1.2 s');
      // The same with no movement: a slow release is no throw, the ball drops under the same physics, rests, and flies home after REST_HOME_S.
      const slow = mk();
      const sc2 = script([
         [0.3, 'open', { at: A }],
         [0.7, 'fist', { at: A }],
         [5, 'open', { at: A }],
      ]);
      const r2 = wire(slow.win, slow.ts, sc2.at, sc2.end, [1, 0, 0]);
      assert.deepEqual(r2.states, ['open', 'folding', 'held', 'flying', 'resting', 'flying', 'unfolding', 'open']);
      assert.ok(len3(r2.log[1][3]) < C.THROW_MIN_SPEED, 'the hand\'s own (tiny) velocity, unscaled');
      assert.deepEqual([slow.win.wall, slow.win.cu, slow.win.cv], [0, 2, 1.5]);
   });

   await check('wiring: the hand is lost holding the ball, comes back still in a fist, and the ball is re-grabbed (not lost, not a second ball)', () => {
      const A = [1.4, 1.2, 1.5];
      // Lost for 0.4 s, back in a fist: the fistDown that the engine gives must find the ball.
      const back = mk();
      const sc = script([[0.3, 'open', { at: A }], [0.8, 'fist', { at: A }], [0.4, null], [3, 'fist', { at: A }]]);
      const r = wire(back.win, back.ts, sc.at, sc.end, [1, 0, 0]);
      assert.deepEqual(r.log.map(e => e.slice(0, 1).concat(e[2])), [['fold', true], ['lost', true], ['fold', true]], 'the second fistDown re-grabs');
      assert.equal(back.win.state, 'held', 'and it is still held 3 s later, long after LOST_RETURN_S');
      assert.equal(back.win.anim.lost, false);
      // Lost and not back: the ball returns on its own.
      const gone = mk();
      const sc2 = script([[0.3, 'open', { at: A }], [0.8, 'fist', { at: A }], [4, null]]);
      const r2 = wire(gone.win, gone.ts, sc2.at, sc2.end, [1, 0, 0]);
      assert.deepEqual(r2.log.map(e => e[0]), ['fold', 'lost']);
      assert.deepEqual(r2.states, ['open', 'folding', 'held', 'flying', 'unfolding', 'open']);
      assert.deepEqual([gone.win.wall, gone.win.cu, gone.win.cv], [0, 2, 1.5]);
   });


   // ---- Task 5: the text grid of a window, and the scene's brain (app.js) ----

   const TG = await load('js/scenes/walls/textGrid.js');

   await check('config: the grid of a window, 50 x 25 characters, and the view constants', () => {
      assert.equal(C.GRID_COLS, 50);
      assert.equal(C.GRID_ROWS, 25);
      assert.ok(C.WINDOW_PX[0] / C.GRID_COLS >= 16 && C.WINDOW_PX[1] / C.GRID_ROWS >= 16, 'a cell is at least 16 px');
      assert.ok(C.BALL_R > 0 && C.CURSOR_DEG > 0 && C.EDGE_WIDTH > 0);
   });

   await check('textGrid: lines wrap at the columns, show the last rows, keep tabs and control characters out, and say where the caret is', () => {
      const g = TG.layoutText('', 50, 25);
      assert.deepEqual(g.lines, ['']);
      assert.deepEqual(g.caret, { row: 0, col: 0 });
      assert.equal(g.hidden, 0);
      const h = TG.layoutText('hello\nworld', 50, 25);
      assert.deepEqual(h.lines, ['hello', 'world']);
      assert.deepEqual(h.caret, { row: 1, col: 5 });
      // 120 characters wrap into 50 + 50 + 20; an exact multiple puts the caret on a fresh row.
      const long = 'x'.repeat(120);
      assert.deepEqual(TG.layoutText(long, 50, 25).lines.map(l => l.length), [50, 50, 20]);
      const exact = TG.layoutText('y'.repeat(100), 50, 25);
      assert.deepEqual(exact.lines.map(l => l.length), [50, 50, 0]);
      assert.deepEqual(exact.caret, { row: 2, col: 0 });
      // More lines than rows: the last rows show (the end is where the typing is), and `hidden` counts what scrolled away.
      const many = TG.layoutText(Array.from({ length: 40 }, (_, i) => 'line' + i).join('\n'), 50, 25);
      assert.equal(many.lines.length, 25);
      assert.equal(many.lines[0], 'line15');
      assert.equal(many.lines[24], 'line39');
      assert.equal(many.hidden, 15);
      assert.deepEqual(many.caret, { row: 24, col: 6 });
      // A tab is two spaces; other control characters are dropped; a carriage return is no line break; any input is safe.
      assert.deepEqual(TG.layoutText('a\tb\r\u0007c', 50, 25).lines, ['a  bc']);
      for (const bad of [null, undefined, 42, {}, []]) assert.ok(Array.isArray(TG.layoutText(bad, 50, 25).lines));
      assert.deepEqual(TG.layoutText('abc', 0, 0).lines.length >= 1, true, 'a grid of no size is still a grid');
   });

   // ---- the final review: feedback in the headset ----

   const HT = await load('js/scenes/walls/hints.js');
   const isRgb = c => Array.isArray(c) && c.length === 3 && c.every(x => typeof x === 'number' && x >= 0 && x <= 1);

   await check('config: the colours and opacities of the room drawing, the hint panel, the red of a refusal and the corner balls are constants of config.js', () => {
      assert.ok(isRgb(C.EDGE_RGB.align) && isRgb(C.EDGE_RGB.use) && isRgb(C.WALL_RGB) && isRgb(C.CURSOR_RGB) && isRgb(C.CURSOR_REFUSED_RGB) && isRgb(C.CORNER_RGB));
      assert.equal(C.EDGE_OPACITY.align, 1);
      assert.equal(C.EDGE_OPACITY.use, 0.5, 'the edges are still seen against the passthrough in use mode');
      assert.ok(C.WALL_OPACITY > 0 && C.WALL_OPACITY < 1, 'wall squares are faint, and drawn in align mode only');
      assert.ok(C.CURSOR_REFUSED_RGB[0] > 0.8 && C.CURSOR_REFUSED_RGB[1] < 0.3 && C.CURSOR_REFUSED_RGB[2] < 0.3, 'a refusal is red');
      for (const k of ['HINT_W', 'HINT_DIST', 'HINT_COLS', 'HINT_LINES', 'CORNER_BALL_R', 'REFUSE_FLASH_S', 'ALIGN_TOL', 'KEY_STRIP_END_GAP']) assert.ok(C[k] > 0, k + ' is a constant of config.js');
      assert.equal(typeof C.HINT_RISE, 'number');
   });

   await check('hints: the align panel says the three steps in the words of the plan, wrapped to the panel, with the restart note and "Not saving"', () => {
      const steps = [0, 1, 2].map(step => HT.alignHint({ step }, C));
      assert.deepEqual(steps.map(h => h.tag), ['ALIGN 1/3', 'ALIGN 2/3', 'ALIGN 3/3']);
      assert.equal(steps[0].lines.join(' '), 'Face the long anchor wall. Touch its LEFT corner with one index finger, pinch with the other hand.');
      assert.equal(steps[1].lines.join(' '), 'Now its RIGHT corner.');
      assert.equal(steps[2].lines.join(' '), 'Pinch both hands and move to fine-tune. Double pinch to finish.');
      for (const h of steps) {
         assert.ok(h.lines.length >= 1 && h.lines.length <= C.HINT_LINES, `${h.tag}: ${h.lines.length} lines`);
         assert.ok(h.lines.every(l => l.length <= C.HINT_COLS), `${h.tag}: every line fits the panel`);
      }
      assert.equal(steps[0].note, '', 'nothing to start over at the first step');
      assert.ok(steps[1].note.includes('fists') && steps[2].note.includes('fists'), 'the way to start over is said once a corner is taken');
      assert.deepEqual(steps.map(h => [h.warn, h.red]), [['', false], ['', false], ['', false]]);
      assert.equal(HT.alignHint({ step: 0, notSaving: true }, C).warn, 'Not saving');
      assert.equal(HT.alignHint({ step: 0, flash: true }, C).red, true);
      // A refused second corner says how far apart the corners were and what to do.
      const refused = HT.alignHint({ step: 1, refusal: { dist: 2.1, expected: 3.93 } }, C);
      const said = refused.lines.join(' ');
      assert.ok(said.includes('2.10 m') && said.includes('3.93 m') && said.includes('RIGHT corner'), said);
      assert.ok(refused.lines.length <= C.HINT_LINES && refused.lines.every(l => l.length <= C.HINT_COLS));
      // Bad input is still a panel.
      assert.deepEqual(HT.alignHint({ step: 7 }, C).tag, 'ALIGN 3/3');
      assert.ok(HT.alignHint(undefined, C).lines.length >= 1);
   });

   await check('hints: wrapWords wraps on spaces without losing a word, and cuts a word that is longer than a line', () => {
      assert.deepEqual(HT.wrapWords('aa bb cc dd', 5), ['aa bb', 'cc dd']);
      assert.deepEqual(HT.wrapWords('aa bb cc', 20), ['aa bb cc']);
      assert.deepEqual(HT.wrapWords('abcdefghij kl', 4), ['abcd', 'efgh', 'ij', 'kl']);
      assert.deepEqual(HT.wrapWords('', 10), ['']);
      assert.deepEqual(HT.wrapWords('  a   b ', 10), ['a b']);
   });

   await check('hints: an empty window tells how to use it in three short lines that fit its grid', () => {
      assert.deepEqual(HT.EMPTY_WINDOW_HINT, ['type on the laptop keyboard', 'Pinch and move: drag. Both hands: resize.', 'Fist: fold. Flick and open: throw.']);
      assert.ok(HT.EMPTY_WINDOW_HINT.every(l => l.length <= C.GRID_COLS), 'each line fits the 50 characters of a row');
      assert.ok(HT.EMPTY_WINDOW_HINT_ROWS.length === 3 && HT.EMPTY_WINDOW_HINT_ROWS.every(r => r >= 0 && r < C.GRID_ROWS), 'on rows of the grid');
      assert.deepEqual([...HT.EMPTY_WINDOW_HINT_ROWS].sort((a, b) => a - b), HT.EMPTY_WINDOW_HINT_ROWS, 'top to bottom');
   });

   const A = await load('js/scenes/walls/app.js');

   // The scene tests use the room of config.js (the author's measured one): they read its sizes and make no assumption about them beyond a wall
   // that is wide enough for a window (about 2.7 m at 2 m away) and a strip.
   const CFG = { ...C, ROOM: { ...C.ROOM } };
   const RL = CFG.ROOM.length;
   const rw = R.walls(CFG.ROOM);

   // The room is held at this pose in the model frame; hands, head and corners are given in the model frame, as the scene reads them.
   const POSE = { yaw: 0.4, tx: 1, tz: 2 };
   const toM = p => R.toModel(POSE, p);
   const MD = d => [Math.cos(POSE.yaw) * d[0] + Math.sin(POSE.yaw) * d[2], d[1], -Math.sin(POSE.yaw) * d[0] + Math.cos(POSE.yaw) * d[2]];
   const C0m = toM([0, 1.2, 0]), C1m = toM([RL, 1.2, 0]);
   const EYE = [RL / 2, 1.6, 2.0];                         // in the room: the middle of the anchor wall, 2 m from it
   const HEAD = { o: toM(EYE), d: MD([0, 0, -1]) };         // looking at the anchor wall
   const LOOK = { wall0: HEAD, wall1: { o: toM(EYE), d: MD([1, 0, 0]) }, wall2: { o: toM(EYE), d: MD([0, 0, 1]) }, wall3: { o: toM(EYE), d: MD([-1, 0, 0]) } };
   const LI = { pose: 'open', at: toM([1.6, 1.1, 1.4]) }, RI = { pose: 'open', at: toM([2.4, 1.1, 1.4]) };    // idle hands, far from any wall
   // Fists raised in front of the face, the sign to start over: each palm about 0.3 m from the head (1.6 m high, 2 m from the anchor wall).
   const faceAt = (side, o = {}) => toM([EYE[0] + side * 0.12, o.y ?? 1.45, o.z ?? 1.7]);
   const FACE_L = faceAt(-1), FACE_R = faceAt(1);
   const spec = (s, u) => s && hand(s.pose, { ...s, at: typeof s.at === 'function' ? s.at(u) : s.at, tip: typeof s.tip === 'function' ? s.tip(u) : s.tip });

   // A scene brain with a log, and a way to play [seconds, { left, right, head }] steps into it at 30 Hz. A hand left out is idle,
   // a hand of null is not tracked.
   const sim = (cfg = CFG) => {
      const logs = [], app = A.createApp(cfg, { log: e => logs.push(e) });
      const o = { app, logs, t: 0, head: HEAD, acts: [] };
      o.run = (steps, dt = 1 / 30) => {
         const out = [];
         for (const [dur, st = {}] of steps) {
            const n = Math.max(1, Math.round(dur / dt));
            for (let i = 0; i < n; i++) {
               o.t += dt;
               const u = i * dt;
               const left = 'left' in st ? st.left : LI, right = 'right' in st ? st.right : RI;
               const acts = app.step({ t: o.t, head: 'head' in st ? st.head : o.head, hands: { left: spec(left, u), right: spec(right, u) } });
               out.push(...acts);
            }
         }
         o.acts.push(...out);
         return out;
      };
      o.state = () => app.state();
      return o;
   };
   const cornersSteps = [
      [0.3, { left: { pose: 'point', tip: C0m } }],
      [0.2, { left: { pose: 'point', tip: C0m }, right: { pose: 'pinch', at: RI.at } }],
      [0.3, { left: { pose: 'point', tip: C0m } }],
      [0.4, { left: { pose: 'point', tip: C1m } }],
      [0.2, { left: { pose: 'point', tip: C1m }, right: { pose: 'pinch', at: RI.at } }],
      [0.9, { left: { pose: 'point', tip: C1m } }],            // settle: longer than a double pinch takes
   ];
   const dbl = (hand = 'right', at) => {
      const p = { pose: 'pinch', at: at || (hand === 'right' ? RI.at : LI.at) };
      return [[0.15, { [hand]: p }], [0.15, {}], [0.15, { [hand]: p }], [0.4, {}]];
   };
   const aligned = () => { const s = sim(); s.run(cornersSteps); s.run(dbl()); return s; };
   const names = acts => acts.map(a => a.act);
   // The width of a standard window at `dist` metres, from the field of view alone (not from windows.js).
   const expectedRect = (headO, hit) => {
      const w = 2 * hit.dist * Math.tan(C.FOV_H_DEG * C.STANDARD_FRACTION / 2 * Math.PI / 180);
      return { w, h: w / C.ASPECT };
   };

   await check('app: starts in align mode with no window, and idle hands do nothing', () => {
      const s = sim();
      const acts = s.run([[1.5, {}]]);
      assert.deepEqual(acts, []);
      const st = s.state();
      assert.equal(st.mode, 'align');
      assert.equal(st.step, 0);
      assert.deepEqual(st.windows, []);
      assert.equal(st.selected, null);
      assert.equal(st.canSave, false, 'nothing may be saved before the saved room has been looked for');
      assert.deepEqual(s.logs, [], 'idle hands log nothing');
      assert.deepEqual(st.pose, { yaw: 0, tx: 0, tz: 0 });
   });

   await check('app align: the left then the right corner come from the index tip of the other hand on each pinch, and give the pose', () => {
      const s = sim();
      const acts = s.run(cornersSteps);
      assert.deepEqual(names(acts), ['cornerTaken', 'cornerTaken', 'aligned']);
      assert.deepEqual(acts.filter(a => a.act === 'cornerTaken').map(a => a.which), [0, 1]);
      const st = s.state();
      assert.equal(st.mode, 'align', 'two corners do not end align mode');
      assert.equal(st.step, 2);
      near(st.pose.yaw, POSE.yaw, 1e-9); near(st.pose.tx, POSE.tx, 1e-9); near(st.pose.tz, POSE.tz, 1e-9);
      near(st.error, 0, 1e-9);
      // The corner is where the pointing finger was, in the model frame (not the pinching hand's thumb).
      nearVec(acts[0].at, C0m, 1e-9);
      nearVec(acts[1].at, C1m, 1e-9);
      // Every one of them was logged as an action, and every gesture event as a gesture.
      assert.ok(s.logs.some(e => e.ev === 'action' && e.act === 'cornerTaken'));
      assert.ok(s.logs.filter(e => e.ev === 'gesture' && e.type === 'pinchDown').length >= 2);
   });

   await check('app align: a distance a little off the wall length (within ALIGN_TOL) shows as the error; a pinch with the other hand not tracked takes no corner', () => {
      const s = sim();
      s.run([[0.3, { left: { pose: 'point', tip: C0m } }], [0.2, { left: { pose: 'point', tip: C0m }, right: { pose: 'pinch', at: RI.at } }],
             [0.5, { left: { pose: 'point', tip: toM([RL - 0.2, 1.2, 0]) } }], [0.2, { left: { pose: 'point', tip: toM([RL - 0.2, 1.2, 0]) }, right: { pose: 'pinch', at: RI.at } }]]);
      near(s.state().error, 0.2, 1e-9);
      assert.equal(s.state().step, 2, 'taken: it is within the tolerance');
      // The pinching hand alone (no pointing hand in the frame) is no corner.
      const t = sim();
      t.run([[0.3, { left: null }], [0.3, { left: null, right: { pose: 'pinch', at: RI.at } }], [0.3, { left: null }]]);
      assert.equal(t.state().step, 0);
   });

   // A corner touch: the index tip of the left hand rests at `tip` and the right hand pinches, as in cornersSteps.
   const pinchR = { pose: 'pinch', at: RI.at };
   const cornerSteps = tip => [[0.4, { left: { pose: 'point', tip } }], [0.2, { left: { pose: 'point', tip }, right: pinchR }], [0.3, { left: { pose: 'point', tip } }]];
   const flashOf = s => s.app.snapshot().flash;

   await check('app align: a second corner that is not the anchor wall\'s length (ALIGN_TOL = 0.30 m) from the first is refused: step stays 1, the first corner is kept, the refusal is flashed', () => {
      assert.equal(C.ALIGN_TOL, 0.30);
      assert.equal(C.REFUSE_FLASH_S, 0.5);
      for (const off of [-0.4, 0.4, -RL + 1.2, 1.5]) {                    // too near (even 1.2 m from the first), too far
         const s = sim();
         s.run(cornersSteps.slice(0, 3));
         assert.equal(s.state().step, 1);
         assert.equal(flashOf(s), false, 'no flash before a refusal');
         const tip = toM([RL + off, 1.2, 0]);
         const acts = s.run(cornerSteps(tip).slice(0, 2));
         const refused = acts.filter(a => a.act === 'cornerRefused');
         assert.equal(refused.length, 1, `offset ${off}: refused once`);
         assert.equal(refused[0].reason, 'distance');
         near(refused[0].dist, RL + off, 1e-9); near(refused[0].expected, RL, 1e-9);
         assert.ok(!acts.some(a => a.act === 'cornerTaken' || a.act === 'aligned'));
         const st = s.state();
         assert.deepEqual([st.mode, st.step], ['align', 1], 'it waits for the right corner again');
         nearVec(st.corners[0], C0m, 1e-9); assert.equal(st.corners[1], null);
         assert.deepEqual(st.pose, { yaw: 0, tx: 0, tz: 0 }, 'no pose from a refused corner');
         assert.equal(flashOf(s), true, 'the refusal flashes');
         assert.ok(s.app.snapshot().refusal && Math.abs(s.app.snapshot().refusal.dist - (RL + off)) < 1e-9, 'and the panel can say how far apart they were');
         assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'cornerRefused' && l.reason === 'distance'), 'said in the log');
         // The right corner afterwards works (the first one was kept).
         const later = s.run(cornerSteps(C1m));
         assert.deepEqual(names(later), ['cornerTaken', 'aligned']);
         assert.equal(s.state().step, 2);
         assert.equal(s.app.snapshot().refusal, null, 'the refusal is over once a corner is taken');
      }
      // The edge of the tolerance, measured on the floor plan (the heights of the tips do not count).
      for (const [off, ok] of [[0.29, true], [-0.29, true], [0.31, false], [-0.31, false]]) {
         const s = sim();
         s.run(cornersSteps.slice(0, 3));
         s.run(cornerSteps(toM([RL + off, 1.9, 0])));
         assert.equal(s.state().step, ok ? 2 : 1, `${off} m off the wall length`);
      }
   });

   await check('app align: the flash lasts REFUSE_FLASH_S; a corner refused for the untracked other hand flashes too; a refusal is no change to save', () => {
      const s = sim();
      s.run(cornersSteps.slice(0, 3));
      const rev = s.app.revision;
      s.run(cornerSteps(toM([RL - 1, 1.2, 0])).slice(0, 2));
      assert.equal(flashOf(s), true);
      s.run([[C.REFUSE_FLASH_S - 0.2, {}]]);
      assert.equal(flashOf(s), true, 'still red inside the half second');
      s.run([[0.4, {}]]);
      assert.equal(flashOf(s), false, 'and over after it');
      assert.equal(s.app.revision, rev);
      const t = sim();
      t.run([[0.3, { left: null }], [0.3, { left: null, right: pinchR }]]);
      assert.ok(t.acts.some(a => a.act === 'cornerRefused'));
      assert.equal(flashOf(t), true, 'a pinch with nothing to take a corner from flashes');
   });

   await check('app align: both strict fists raised in front of the face, held for REALIGN_S, start the alignment over (step 0, corners forgotten); a shorter hold does not; at step 0 there is nothing to restart', () => {
      assert.equal(C.REALIGN_S, 1.5);
      const L2 = { pose: 'fist', at: FACE_L }, R2 = { pose: 'fist', at: FACE_R };
      const s = sim();
      s.run(cornersSteps.slice(0, 3));
      assert.equal(s.state().step, 1);
      s.run([[C.REALIGN_S - 0.3, { left: L2, right: R2 }], [0.5, {}]]);
      assert.equal(s.state().step, 1, 'released early: the corner is still taken');
      assert.ok(!s.acts.some(a => a.act === 'alignRestart'));
      s.run([[C.REALIGN_S + 0.3, { left: L2, right: R2 }]]);
      let st = s.state();
      assert.deepEqual([st.mode, st.step], ['align', 0]);
      assert.deepEqual(st.corners, [null, null]);
      assert.equal(st.error, null);
      assert.equal(s.acts.filter(a => a.act === 'alignRestart').length, 1, 'one restart, however long the fists are held');
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'alignRestart'));
      s.run([[C.REALIGN_S + 1, { left: L2, right: R2 }]]);
      assert.equal(s.acts.filter(a => a.act === 'alignRestart').length, 1, 'holding on does nothing more at step 0');
      // The corners can be taken again, and the restart also works once both are taken (step 2), keeping the room where it was until then.
      s.run([[0.5, {}]]);
      s.run(cornersSteps);
      assert.equal(s.state().step, 2);
      const pose = s.state().pose;
      s.run([[0.5, {}], [C.REALIGN_S + 0.3, { left: L2, right: R2 }]]);
      st = s.state();
      assert.deepEqual([st.mode, st.step], ['align', 0]);
      assert.deepEqual(st.pose, pose, 'the room stays where it was until new corners are taken');
      assert.equal(s.acts.filter(a => a.act === 'alignRestart').length, 2);
      // Nothing to restart at the very start.
      const fresh = sim();
      fresh.run([[C.REALIGN_S + 0.5, { left: L2, right: R2 }]]);
      assert.ok(!fresh.acts.some(a => a.act === 'alignRestart'));
   });

   await check('app: a refused window (a fifth one, or none under the head ray) flashes; while saving is blocked the snapshot says so', () => {
      const s = aligned();
      assert.equal(flashOf(s), false);
      assert.equal(s.app.snapshot().saveBlocked, false);
      s.head = { o: toM([RL / 2, 1.6, 2.0]), d: MD([0, 1, 0]) };           // straight up: no wall
      s.run([[0.2], ...dbl()]);
      assert.ok(s.acts.some(a => a.act === 'createRefused' && a.reason === 'no wall'));
      assert.equal(flashOf(s), true);
      s.run([[C.REFUSE_FLASH_S + 0.2, {}]]);
      assert.equal(flashOf(s), false);
      // Blocked saving: the GET failed for good.
      const b = sim();
      for (let i = 0; i < C.LOAD_RETRIES; i++) b.app.answerLoad('error', 'Internal Server Error');
      assert.equal(b.app.snapshot().saveBlocked, false, 'still trying');
      b.app.answerLoad('error', 'Internal Server Error');
      assert.equal(b.app.snapshot().saveBlocked, true);
      assert.equal(b.state().saveBlocked, true);
      // The window ones: after a good answer nothing is blocked.
      const g = sim(); g.app.answerLoad('missing');
      assert.equal(g.app.snapshot().saveBlocked, false);
   });

   await check('app align: the snapshot gives the view the step, the corners taken (as balls) and the head, and says nothing of them in use mode', () => {
      const s = sim();
      let snap = s.app.snapshot();
      assert.deepEqual([snap.mode, snap.step], ['align', 0]);
      assert.deepEqual(snap.corners, [null, null]);
      s.run(cornersSteps.slice(0, 3));
      snap = s.app.snapshot();
      assert.equal(snap.step, 1);
      nearVec(snap.corners[0], C0m, 1e-9); assert.equal(snap.corners[1], null);
      nearVec(snap.headModel.o, HEAD.o, 1e-9);
      s.run(cornersSteps.slice(3));
      assert.equal(s.app.snapshot().step, 2);
      nearVec(s.app.snapshot().corners[1], C1m, 1e-9);
      s.run(dbl());
      snap = s.app.snapshot();
      assert.equal(snap.mode, 'use');
   });

   await check('app align: a double pinch ends align mode only once both corners are taken and the corner pinches are over', () => {
      // No corners yet: nothing happens (two quick pinches would otherwise take both corners at once).
      const early = sim();
      early.run(dbl());
      assert.equal(early.state().mode, 'align');
      // Right after the second corner: a quick second pinch is the corner's own pinch, not a double pinch to end with.
      const quick = sim();
      quick.run(cornersSteps.slice(0, 4));
      quick.run([[0.15, { left: { pose: 'point', tip: C1m }, right: { pose: 'pinch', at: RI.at } }], [0.15, { left: { pose: 'point', tip: C1m } }],
                 [0.15, { left: { pose: 'point', tip: C1m }, right: { pose: 'pinch', at: RI.at } }], [0.4, { left: { pose: 'point', tip: C1m } }]]);
      assert.equal(quick.state().step, 2);
      assert.equal(quick.state().mode, 'align', 'a double pinch within a double pinch\'s own time of the corner does not end align mode');
      // After the settle time it does.
      const s = sim();
      s.run(cornersSteps);
      assert.equal(s.state().mode, 'align');
      const acts = s.run(dbl());
      assert.deepEqual(names(acts), ['useMode']);
      assert.equal(s.state().mode, 'use');
      assert.ok(s.logs.some(e => e.ev === 'gesture' && e.type === 'doublePinch'));
   });

   await check('app align: both hands pinching nudge the pose about the point between them, in the model frame', () => {
      const s = sim();
      s.run(cornersSteps);
      const before = s.state().pose;
      const mean = [0.0, 1.2, 0.0];
      const L0 = [-0.2, 0, 0], R0 = [0.2, 0, 0];            // the hands about a point, in the model frame
      const at = (c, d) => c.map((x, i) => x + d[i]);
      // Slide by (0.12, 0.05) and turn by 0.3 rad (the sense of the yaw) about the middle of the hands, over a second.
      const turn = (v, a) => [Math.cos(a) * v[0] + Math.sin(a) * v[2], v[1], -Math.sin(a) * v[0] + Math.cos(a) * v[2]];
      const mid0 = at(mean, [1.5, 0, 0.5]);
      const handsAt = (k, u) => { const a = 0.3 * k, d = [0.12 * k, 0, 0.05 * k]; return [at(at(mid0, d), turn(L0, a)), at(at(mid0, d), turn(R0, a))]; };
      const steps = [[0.3, { left: { pose: 'pinch', tip: handsAt(0)[0] }, right: { pose: 'pinch', tip: handsAt(0)[1] } }]];
      for (let i = 1; i <= 30; i++) { const [l, r] = handsAt(i / 30); steps.push([1 / 30, { left: { pose: 'pinch', tip: l }, right: { pose: 'pinch', tip: r } }]); }
      steps.push([0.3, {}]);
      const acts = s.run(steps);
      assert.ok(!names(acts).includes('useMode'));
      const after = s.state().pose;
      near(after.yaw - before.yaw, 0.3, 0.02);
      // The pinch points are what the engine reports, so check the property that matters: the room point under the hands' middle stays under it.
      const p0 = pinchPoint(hand('pinch', { tip: handsAt(0)[0] })), q0 = pinchPoint(hand('pinch', { tip: handsAt(0)[1] }));
      const p1 = pinchPoint(hand('pinch', { tip: handsAt(1)[0] })), q1 = pinchPoint(hand('pinch', { tip: handsAt(1)[1] }));
      const m0 = mid3(p0, q0), m1 = mid3(p1, q1);
      nearVec(R.toRoom(after, m1), R.toRoom(before, m0), 0.03);
      // In align mode without the corners nothing nudges.
      const t = sim();
      t.run([[0.3, { left: { pose: 'pinch', tip: handsAt(0)[0] }, right: { pose: 'pinch', tip: handsAt(0)[1] } }], [0.3, { left: { pose: 'pinch', tip: handsAt(1)[0] }, right: { pose: 'pinch', tip: handsAt(1)[1] } }]]);
      assert.deepEqual(t.state().pose, { yaw: 0, tx: 0, tz: 0 });
   });

   await check('app use: the head ray drives the cursor; no window, nothing is hovered or selected', () => {
      const s = aligned();
      s.run([[0.2, {}]]);
      const v = s.app.snapshot();
      assert.equal(v.mode, 'use');
      assert.ok(v.cursor, 'a cursor');
      assert.equal(v.cursor.wall.id, 0);
      near(v.cursor.cu, RL / 2, 1e-6); near(v.cursor.cv, 1.6, 1e-6); near(v.cursor.dist, 2, 1e-6);
      assert.equal(v.hover, null);
      assert.equal(v.selected, null);
      // Looking at the floor or with no head: no cursor on a wall, no error.
      s.run([[0.1, { head: { o: HEAD.o, d: [0, 1, 0] } }]]);
      assert.equal(s.app.snapshot().cursor, null);
      s.run([[0.1, { head: null }]]);
      assert.equal(s.app.snapshot().cursor, null);
      assert.equal(s.state().mode, 'use');
   });

   await check('app use: a double pinch on an empty wall creates a window in the standard state and selects it; the fifth is refused', () => {
      const s = aligned();
      const rev0 = s.app.revision;
      const acts = s.run(dbl());
      assert.deepEqual(names(acts), ['create']);
      const st = s.state();
      assert.equal(st.windows.length, 1);
      const w = st.windows[0];
      const e = expectedRect(null, { dist: 2 });
      near(w.w, e.w, 1e-6); near(w.h, e.h, 1e-6);
      near(w.w / w.h, C.ASPECT, 1e-9);
      assert.deepEqual([w.wall, w.state, w.text], [0, 'open', '']);
      near(w.cu, RL / 2, 1e-6); near(w.cv, 1.6, 1e-6);
      assert.equal(st.selected, w.id);
      assert.ok(s.app.revision > rev0, 'a change to save');
      const sr = W.standardRect(R.toRoom(POSE, HEAD.o), R.rayWallHit({ o: R.toRoom(POSE, HEAD.o), d: R.dirToRoom(POSE, HEAD.d) }, rw), rw, CFG);
      near(w.w, sr.w, 1e-9);
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'create' && l.id === w.id));
      // Three more, on the other walls (the head turns), then a fifth is refused (and says so in the log).
      for (const k of ['wall1', 'wall2', 'wall3']) {
         s.head = LOOK[k];
         const made = s.run([[0.2], ...dbl()]);
         assert.deepEqual(names(made), ['create'], k + ' ' + JSON.stringify(made.map(a => [a.act, a.reason])));
      }
      assert.equal(s.state().windows.length, 4);
      assert.deepEqual(s.state().windows.map(x => x.wall), [0, 1, 2, 3]);
      const rev = s.app.revision;
      // A spot with no window: on wall 2, to the side of its window (the window is centred on the head, 1 m away, 1.33 m wide).
      s.head = { o: toM([0.4, 1.0, 2.0]), d: MD([0, 0, 1]) };
      const refused = s.run([[0.2], ...dbl()]);
      assert.deepEqual(names(refused), ['createRefused']);
      assert.equal(refused[0].reason, 'max');
      assert.equal(s.state().windows.length, 4);
      assert.equal(s.app.revision, rev, 'a refusal changes nothing to save');
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'createRefused' && l.reason === 'max'));
   });

   await check('app use: a double pinch on a window brings it back to the standard state at the current hit, keeping its text', () => {
      const s = aligned();
      s.run(dbl());
      const id = s.state().windows[0].id;
      s.app.setText(id, 'abc');
      const win = () => s.state().windows[0];
      // Shrink it with both hands (as the resize check does), then look at it from where it is and double pinch.
      const dirx = MD([1, 0, 0]), at = toM([2.0, 1.1, 1.0]);
      const hands = span => [at.map((x, k) => x - dirx[k] * span / 2), at.map((x, k) => x + dirx[k] * span / 2)];
      const shrink = [[0.3, { left: { pose: 'pinch', tip: hands(0.4)[0] }, right: { pose: 'pinch', tip: hands(0.4)[1] } }]];
      for (let i = 1; i <= 15; i++) { const [l, r] = hands(0.4 - 0.2 * i / 15); shrink.push([1 / 30, { left: { pose: 'pinch', tip: l }, right: { pose: 'pinch', tip: r } }]); }
      shrink.push([0.3]);
      s.run(shrink);
      const small = win().w;
      assert.ok(small < 0.7 * expectedRect(null, { dist: 2 }).w, 'smaller now');
      // The head turns a little to the right: the hit moves 0.4 m along the wall, still on the window.
      s.head = { o: HEAD.o, d: MD([0.2, 0, -1]) };
      const rev = s.app.revision;
      const acts = s.run([[0.2], ...dbl()]);
      assert.deepEqual(names(acts), ['restore']);
      assert.equal(win().text, 'abc', 'the text stays');
      near(win().w, expectedRect(null, { dist: Math.hypot(2, 0.4) }).w, 1e-6);
      near(win().cu, RL / 2 + 0.4, 1e-6);          // (the new standard window is 2.67 m wide: it still fits at cu = 2.4)
      assert.equal(s.state().windows.length, 1, 'no second window');
      assert.equal(s.state().selected, id);
      assert.ok(s.app.revision > rev);
   });

   await check('app use: pinch and hold on a window drags it along the wall by DRAG_GAIN times the hand\'s motion; release ends it', () => {
      const s = aligned();
      s.run(dbl());
      const w0 = { ...s.state().windows[0] };
      const dirx = MD([1, 0, 0]);
      const P = toM([2.0, 1.1, 1.0]);
      const steps = [[0.3, { right: { pose: 'pinch', at: P } }]];
      for (let i = 1; i <= 15; i++) steps.push([1 / 30, { right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1 * i / 15) } }]);
      steps.push([0.2, { right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1) } }], [0.3, {}]);
      const acts = s.run(steps);
      assert.deepEqual(names(acts), ['dragStart', 'dragEnd']);
      const w1 = s.state().windows[0];
      near(w1.cu - w0.cu, C.DRAG_GAIN * 0.1, 1e-6);
      near(w1.cv, w0.cv, 1e-6);
      assert.equal(w1.w, w0.w);
      assert.equal(acts[1].id, w1.id);
      // No more motion once released.
      s.run([[0.5, { right: { pose: 'open', at: P.map((x, k) => x + dirx[k] * 0.5) } }]]);
      near(s.state().windows[0].cu, w1.cu, 1e-12);
      // Dragged far, it stops inside the wall with its margin.
      const far = [[0.3, { right: { pose: 'pinch', at: P } }]];
      for (let i = 1; i <= 15; i++) far.push([1 / 30, { right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1 * i) } }]);
      far.push([0.3, {}]);
      s.run(far);
      const w2 = s.state().windows[0];
      near(w2.cu, RL - C.MARGIN - w2.w / 2, 1e-9);
      // A pinch that does not start on a window drags nothing: look at the other side of the wall.
      const t = aligned();
      t.run(dbl());
      const edge = { o: HEAD.o, d: MD([-1.3, 0, -1]) };    // the left part of the wall, outside the window (window spans cu 0.67 .. 3.33)
      t.run([[0.2, { head: edge }]]);
      assert.equal(t.app.snapshot().hover, null);
      const none = t.run([[0.3, { head: edge, right: { pose: 'pinch', at: P } }], [0.3, { head: edge, right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1) } }], [0.2, { head: edge }]]);
      assert.deepEqual(none, []);
   });

   await check('app use: pinching with both hands on a window resizes it by the ratio of the spans, inside its wall', () => {
      const s = aligned();
      s.run(dbl());
      const w0 = { ...s.state().windows[0] };
      const dirx = MD([1, 0, 0]);
      const C_ = toM([2.0, 1.1, 1.0]);
      const hands = span => [C_.map((x, k) => x - dirx[k] * span / 2), C_.map((x, k) => x + dirx[k] * span / 2)];
      const steps = [[0.3, { left: { pose: 'pinch', tip: hands(0.4)[0] }, right: { pose: 'pinch', tip: hands(0.4)[1] } }]];
      for (let i = 1; i <= 15; i++) { const [l, r] = hands(0.4 - 0.2 * i / 15); steps.push([1 / 30, { left: { pose: 'pinch', tip: l }, right: { pose: 'pinch', tip: r } }]); }
      steps.push([0.3, { left: { pose: 'pinch', tip: hands(0.2)[0] }, right: { pose: 'pinch', tip: hands(0.2)[1] } }], [0.3, {}]);
      const acts = s.run(steps);
      assert.deepEqual(names(acts).filter(n => n.startsWith('resize')), ['resizeStart', 'resizeEnd']);
      const w1 = s.state().windows[0];
      // (the pinch points are 5 mm off the tips, the same for both spans, so the ratio is the spans' within a few percent)
      near(w1.w / w0.w, 0.5, 0.03);
      near(w1.w / w1.h, C.ASPECT, 1e-9);
      assert.ok(w1.cu - w1.w / 2 >= C.MARGIN - 1e-9 && w1.cu + w1.w / 2 <= RL - C.MARGIN + 1e-9);
      // The first hand's pinch had started a drag: it is cancelled, the window did not slide.
      near(w1.cu, w0.cu, 1e-6);
      // Growing past the wall stops at the wall.
      const grow = [[0.3, { left: { pose: 'pinch', tip: hands(0.2)[0] }, right: { pose: 'pinch', tip: hands(0.2)[1] } }]];
      for (let i = 1; i <= 15; i++) { const [l, r] = hands(0.2 + 1.6 * i / 15); grow.push([1 / 30, { left: { pose: 'pinch', tip: l }, right: { pose: 'pinch', tip: r } }]); }
      grow.push([0.3, {}]);
      s.run(grow);
      const w2 = s.state().windows[0];
      assert.ok(w2.w <= RL - 2 * C.MARGIN + 1e-9 && w2.w > w1.w);
      // The log has the start and the end of the both-hand pinch, not a line for each frame of it.
      const bothLogs = s.logs.filter(e => e.ev === 'gesture' && e.type.startsWith('bothPinch')).map(e => e.type);
      assert.deepEqual([...new Set(bothLogs)].sort(), ['bothPinchDown', 'bothPinchUp']);
      assert.ok(w2.cu - w2.w / 2 >= C.MARGIN - 1e-9 && w2.cu + w2.w / 2 <= RL - C.MARGIN + 1e-9);
   });

   // A window, a fist on it, and a flick: the throw.
   const FIST_AT = toM([2.0, 1.2, 1.3]);
   const flick = (vx, dur = 0.2) => {
      const dirx = MD([1, 0, 0]);
      const steps = [];
      const n = Math.round(dur * 30);
      for (let i = 1; i <= n; i++) steps.push([1 / 30, { right: { pose: 'fist', at: FIST_AT.map((x, k) => x + dirx[k] * vx * i / 30) } }]);
      return steps;
   };
   const HOME_AFTER_DROP = 5.0;       // seconds: a ball dropped from a fist at 1.2 m falls, rests (about 1.3 s) and flies home (REST_HOME_S + FLY_S + UNFOLD_S)
   const states = (s, steps) => {
      const seen = [];
      const w = () => s.state().windows[0] && s.state().windows[0].state;
      seen.push(w());
      for (const st of steps) { s.run([st]); const x = w(); if (x !== seen[seen.length - 1]) seen.push(x); }
      return seen;
   };

   await check('app use: a fist on a window folds it into the hand; opening it with a flick throws it to the wall it flies at', () => {
      const s = aligned();
      s.run(dbl());
      const id = s.state().windows[0].id;
      const seen = states(s, [[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.5, { right: { pose: 'fist', at: FIST_AT } }], ...flick(2.0), [0.2, { right: { pose: 'open', at: FIST_AT.map((x, k) => x + MD([1, 0, 0])[k] * 0.4) } }]]);
      assert.deepEqual(seen, ['open', 'folding', 'held', 'flying']);
      assert.equal(s.state().held.right, null, 'the ball is let go');
      // The head keeps looking at wall 0: the flick turns 0.2 of the way to it, the ball still flies at the side wall (the physics: THROW_GAIN times the hand's 2 m/s).
      s.run([[1.5, {}]]);
      const w = s.state().windows[0];
      assert.equal(w.state, 'open');
      assert.equal(w.wall, 1);
      assert.equal(w.id, id);
      const acts = s.acts.filter(a => ['fold', 'throw', 'landed'].includes(a.act));
      assert.deepEqual(names(acts), ['fold', 'throw', 'landed']);
      assert.equal(acts[2].wall, 1);
      assert.ok(acts[1].speed > C.THROW_MIN_SPEED);
      assert.ok(acts[1].speed > 1.0 && acts[1].speed < 2.1, 'the hand\'s speed over its last 0.12 s: ' + acts[1].speed);       // (the flick of the test stops just before the fist opens)
      near(Math.hypot(...acts[1].v), C.THROW_GAIN * acts[1].speed, 0.03);                 // THROW_GAIN times the hand's speed
      assert.equal(acts[1].aim, C.THROW_AIM);
      assert.ok(acts[1].v[1] < 0.3 && acts[1].v[1] > -0.3, 'level: the ball flies along the floor plan');
      const fell = 1.2 - 0.5 * C.GRAVITY * ((RL - C.BALL_R - 2.4) / acts[1].v[0]) ** 2;           // the ball fell as far as the flight to the wall took (the hand let go at x = 2.4)
      near(acts[2].cv, Math.max(fell, C.MARGIN + w.h / 2), 0.1);                                    // (the window is brought up if it would stick out of the floor)
      assert.ok(s.app.revision > 0);
      // A window is inside its wall after the throw.
      assert.ok(w.cu - w.w / 2 >= C.MARGIN - 1e-9 && w.cu + w.w / 2 <= rw[1].w - C.MARGIN + 1e-9, 'inside wall 1');
   });

   await check('app use: a slow opening of the fist drops the ball with the hand own velocity: it falls, rests and flies home after REST_HOME_S; a window that is not open is not touched', () => {
      const s = aligned();
      s.run(dbl());
      const w0 = { ...s.state().windows[0] };
      const rev = s.app.revision;
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'held');
      // While it is a ball, a pinch-drag by the other hand and a double pinch do nothing to it.
      const dirx = MD([1, 0, 0]);
      const P = toM([1.6, 1.1, 1.0]);
      const d = [[0.3, { left: { pose: 'pinch', at: P } }]];
      for (let i = 1; i <= 10; i++) d.push([1 / 30, { left: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1 * i / 10) } }]);
      d.push([0.2, {}]);
      const during = s.run([[0.1, { right: { pose: 'fist', at: FIST_AT } }], ...d.map(([t, o]) => [t, { ...o, right: { pose: 'fist', at: FIST_AT } }]), ...dbl('left').map(([t, o]) => [t, { ...o, right: { pose: 'fist', at: FIST_AT } }])]);
      assert.deepEqual(names(during).filter(n => ['dragStart', 'create', 'restore', 'dragEnd'].includes(n)), [], 'nothing was done to the ball');
      assert.deepEqual([s.state().windows[0].wall, s.state().windows[0].cu, s.state().windows[0].w], [w0.wall, w0.cu, w0.w]);
      // Open the fist without moving: no throw at all, the ball just drops with the hand's own (tiny) velocity.
      s.run([[0.3, { right: { pose: 'open', at: FIST_AT } }], [0.4, {}]]);
      const seen = [s.state().windows[0].state];
      for (let i = 0; i < 80; i++) { s.run([[0.1, {}]]); const x = s.state().windows[0].state; if (x !== seen[seen.length - 1]) seen.push(x); }
      assert.deepEqual(seen, ['flying', 'resting', 'flying', 'unfolding', 'open'], 'it fell to the floor, lay there REST_HOME_S, and flew home');
      assert.ok(s.acts.some(a => a.act === 'bounce' && a.surface === 'floor') && s.acts.some(a => a.act === 'rest'));
      const w = s.state().windows[0];
      assert.equal(w.state, 'open');
      assert.deepEqual([w.wall, w.cu, w.cv], [w0.wall, w0.cu, w0.cv], 'home again');
      const throws = s.acts.filter(a => a.act === 'throw');
      assert.equal(throws.length, 1);
      assert.ok(throws[0].speed < C.THROW_MIN_SPEED && throws[0].aim === 0, 'no gain and no aim for a slow hand: ' + JSON.stringify(throws[0]));
      assert.ok(Math.hypot(...throws[0].v) < C.THROW_MIN_SPEED, 'the ball left with the hand\'s velocity');
      assert.equal(s.app.revision, rev, 'a throw that comes home changes nothing to save');
   });

   await check('app use: a hand lost holding the ball: the same hand\'s fist takes it back, the other hand\'s does not, and left alone it flies home', () => {
      const mk = () => { const s = aligned(); s.run(dbl()); s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]); return s; };
      // Lost 0.4 s, back as a fist: re-grabbed, still held 3 s later.
      const a = mk();
      a.run([[0.4, { right: null }]]);
      assert.equal(a.state().windows[0].state, 'held');
      assert.equal(a.state().held.right, null, 'no hand holds it now');
      a.run([[0.5, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.ok(a.acts.some(x => x.act === 'fold' && x.regrab === true), 're-grab is logged as one');
      a.run([[3, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(a.state().windows[0].state, 'held');
      assert.equal(a.state().held.right, a.state().windows[0].id);
      // The other hand's fist while the ball waits is not allowed to take it (and the window is not open, so the head ray finds nothing).
      const b = mk();
      b.run([[0.4, { right: null }]]);
      const acts = b.run([[0.3, { left: { pose: 'fist', at: toM([1.6, 1.2, 1.3]) }, right: null }]]);
      assert.deepEqual(names(acts), []);
      assert.equal(b.state().held.left, null);
      assert.equal(b.state().windows[0].state, 'held', 'the ball still waits for its own hand');
      // Lost for good: after LOST_RETURN_S it flies home and unfolds.
      const c = mk();
      c.run([[C.LOST_RETURN_S + C.FLY_S + C.UNFOLD_S + 0.5, { right: null }]]);
      assert.equal(c.state().windows[0].state, 'open');
      assert.equal(c.state().windows[0].wall, 0);
      assert.ok(c.acts.some(x => x.act === 'lost'));
   });

   await check('app use: both strict fists raised in front of the face, held for REALIGN_S, go back to align mode (and a ball in the fist goes home); a shorter hold does not', () => {
      const L2 = { pose: 'fist', at: FACE_L }, R2 = { pose: 'fist', at: FACE_R };
      const s = aligned();
      s.run([[C.REALIGN_S - 0.3, { left: L2, right: R2 }], [0.5, {}]]);
      assert.equal(s.state().mode, 'use', 'released early');
      s.run([[C.REALIGN_S + 0.2, { left: L2, right: R2 }]]);
      assert.equal(s.state().mode, 'align');
      assert.equal(s.state().step, 0, 'the corners are taken again');
      assert.ok(s.acts.some(a => a.act === 'alignMode'));
      // The room is where it was until new corners are taken.
      near(s.state().pose.yaw, POSE.yaw, 1e-9);
      // With a window in the head ray: one fist folds it, and both fists for a second bring the ball home and align.
      const t = aligned();
      t.run(dbl());
      t.run([[0.3, { right: R2 }], [C.REALIGN_S + 0.4, { left: L2, right: R2 }]]);
      assert.equal(t.state().mode, 'align');
      t.run([[C.FLY_S + C.UNFOLD_S + 0.5, {}]]);
      assert.equal(t.state().windows[0].state, 'open', 'it came home');
      assert.equal(t.state().held.right, null);
      // Window gestures are off in align mode: a double pinch does not create anything while the corners are not taken.
      t.run(dbl());
      assert.equal(t.state().windows.length, 1);
   });

   const SAVED_ONE = { v: 1, windows: [{ id: 7, wall: 2, cu: 2, cv: 1.5, w: 1.2, h: 0.75, text: 'hello' }], keys: { wall: 0, cu: 2, cv: 1.1 } };

   await check('app: the saved room is applied after the first alignment, MERGED (saved first) with windows made meanwhile, and the merge is saved', () => {
      const saved = SAVED_ONE;
      const s = sim();
      assert.equal(s.state().canSave, false);
      assert.equal(s.app.answerLoad('file', saved), null, 'a good file needs no retry');
      assert.equal(s.state().windows.length, 0, 'not before the alignment');
      s.run(cornersSteps);
      assert.equal(s.state().windows.length, 0, 'not while aligning');
      const rev = s.app.revision;
      s.run(dbl());
      assert.equal(s.state().windows.length, 1);
      assert.deepEqual(s.state().windows[0], { id: 7, wall: 2, cu: 2, cv: 1.5, w: 1.2, h: 0.75, text: 'hello', state: 'open', kind: 'text', strokes: 0, timer: false });
      assert.equal(s.app.revision, rev, 'loading is not a change to save');
      assert.equal(s.state().canSave, true);
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'load' && l.loaded === 1));
      assert.deepEqual(s.app.savePoll(0), []);
      assert.deepEqual(s.app.savePoll(5000), [], 'a load alone writes nothing');
      // A saved room that is late: the windows made meanwhile are merged in after the saved ones, never dropped, never alone.
      const t = aligned();
      t.run(dbl());
      const mine = t.state().windows[0];
      const revT = t.app.revision;
      assert.deepEqual(t.app.savePoll(0), [], 'while the file is not known nothing is written');
      assert.deepEqual(t.app.savePoll(60000), []);
      t.app.answerLoad('file', saved);
      const ws = t.state().windows;
      assert.equal(ws.length, 2);
      assert.deepEqual(ws[0], { id: 7, wall: 2, cu: 2, cv: 1.5, w: 1.2, h: 0.75, text: 'hello', state: 'open', kind: 'text', strokes: 0, timer: false }, 'the saved window first');
      assert.deepEqual([ws[1].wall, ws[1].cu, ws[1].cv, ws[1].w, ws[1].h, ws[1].text], [mine.wall, mine.cu, mine.cv, mine.w, mine.h, mine.text], 'then the new one');
      assert.notEqual(ws[1].id, 7, 'ids stay unique');
      assert.equal(t.state().selected, ws[1].id, 'the selection follows the window to its new id');
      assert.ok(t.app.revision > revT, 'the merge is a change to save');
      assert.equal(t.state().canSave, true);
      assert.ok(t.logs.some(l => l.ev === 'action' && l.act === 'load' && l.merged === true));
      assert.ok(!t.logs.some(l => l.act === 'loadSkipped'), 'never skipped');
      assert.deepEqual(t.app.savePoll(70000), []);
      const writes = t.app.savePoll(71000);
      assert.deepEqual(writes.map(w => w.key), ['wallsRoom']);
      assert.equal(writes[0].value.windows.length, 2);
      assert.equal(writes[0].value.windows[0].id, 7);
      assert.deepEqual(writes[0].value.keys, saved.keys, 'the saved keys are kept');
      // Nothing saved (the file is not there): saving is allowed, nothing is loaded, no backup.
      const u = sim();
      u.app.answerLoad('missing');
      assert.equal(u.state().canSave, true);
      u.run(cornersSteps); u.run(dbl());          // (the double pinch that ends align mode makes no window)
      u.run(dbl());
      assert.equal(u.state().windows.length, 1);
      u.app.savePoll(0);
      assert.deepEqual(u.app.savePoll(1000).map(w => w.key), ['wallsRoom']);
   });

   await check('app: a file that cannot be read, or lost entries in the reading, is copied to wallsRoomPrev before the first save replaces it', () => {
      // Rubbish never throws, leaves an empty room, and its original is written to wallsRoomPrev first, once.
      for (const bad of ['{', '[]', { v: 2 }, 42, { v: 1, windows: 'no' }]) {
         const x = sim();
         x.app.answerLoad('file', bad);
         x.run(cornersSteps); x.run(dbl());
         assert.equal(x.state().mode, 'use');
         assert.equal(x.state().windows.length, 0, 'nothing loaded');
         x.run(dbl());
         assert.equal(x.state().windows.length, 1, 'only the window just made');
         assert.equal(x.state().canSave, true);
         assert.deepEqual(x.app.savePoll(0), []);
         const writes = x.app.savePoll(1000);
         assert.deepEqual(writes.map(w => w.key), ['wallsRoomPrev', 'wallsRoom'], JSON.stringify(bad));
         assert.deepEqual(writes[0].value, bad, 'the original, as it was');
         x.run([[0.2, { head: LOOK.wall1 }]]); x.head = LOOK.wall1; x.run(dbl());
         x.app.savePoll(1001);
         assert.deepEqual(x.app.savePoll(2001).map(w => w.key), ['wallsRoom'], 'the original is copied once');
      }
      // Some entries dropped (bad ones): the good one loads, the original is copied first, the keys are kept.
      const part = { v: 1, windows: [SAVED_ONE.windows[0], 'junk', { wall: 9 }], keys: SAVED_ONE.keys };
      const p = sim();
      p.app.answerLoad('file', part);
      p.run(cornersSteps); p.run(dbl());
      assert.deepEqual(p.state().windows.map(w => w.id), [7]);
      assert.ok(p.logs.some(l => l.act === 'load' && l.ok === true && l.dropped === 2));
      p.head = LOOK.wall1; p.run([[0.2]]); p.run(dbl());
      assert.equal(p.state().windows.length, 2);
      p.app.savePoll(0);
      const pw = p.app.savePoll(1000);
      assert.deepEqual(pw.map(w => w.key), ['wallsRoomPrev', 'wallsRoom']);
      assert.deepEqual(pw[0].value, part);
      assert.deepEqual(pw[1].value.keys, SAVED_ONE.keys, 'the keys survive');
      // A clean file needs no copy.
      const q = sim();
      q.app.answerLoad('file', SAVED_ONE);
      q.run(cornersSteps); q.run(dbl());
      q.head = LOOK.wall1; q.run([[0.2]]); q.run(dbl());
      assert.equal(q.state().windows.length, 2);
      q.app.savePoll(0);
      assert.deepEqual(q.app.savePoll(1000).map(w => w.key), ['wallsRoom']);
      // The keys of a file whose windows list is broken are not lost either.
      const k = sim();
      k.app.answerLoad('file', { v: 1, windows: 'no', keys: SAVED_ONE.keys });
      k.run(cornersSteps); k.run(dbl()); k.run(dbl());
      assert.equal(k.state().windows.length, 1);
      k.app.savePoll(0);
      assert.deepEqual(k.app.savePoll(1000)[1].value.keys, SAVED_ONE.keys);
   });

   await check('app: a GET that failed, or that is still on its way, never lets the saved room be overwritten: retries, then no saving at all', () => {
      // An answer that is not "no such file" (a network failure, an error page, a truncated read): retry a few times, then block.
      const s = sim();
      for (let i = 0; i < C.LOAD_RETRIES; i++) {
         assert.deepEqual(s.app.answerLoad('error', i === 0 ? '' : 'Internal Server Error'), { retryAfterS: C.LOAD_RETRY_S }, 'retry ' + (i + 1));
         assert.equal(s.state().loadState, 'waiting');
      }
      assert.ok(!s.logs.some(l => l.act === 'saveBlocked'), 'not yet');
      assert.equal(s.app.answerLoad('error', 'Internal Server Error'), null, 'no more tries');
      assert.equal(s.state().loadState, 'blocked');
      assert.equal(s.state().canSave, false);
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'saveBlocked'), 'said in the log');
      s.run(cornersSteps); s.run(dbl()); s.run(dbl());
      s.head = LOOK.wall1; s.run([[0.2]]); s.run(dbl());
      assert.equal(s.state().windows.length, 2, 'the scene itself goes on working');
      for (const now of [0, 1000, 60000, 1e9]) assert.deepEqual(s.app.savePoll(now), [], 'nothing is ever written');
      assert.deepEqual(s.app.flushWrites(1e9), []);
      s.app.answerLoad('file', SAVED_ONE);
      assert.equal(s.state().loadState, 'blocked', 'a late answer does not unblock it: the session stays blocked');
      assert.deepEqual(s.app.savePoll(2e9), []);
      // A try that works after a failure is as good as the first.
      const u = sim();
      assert.deepEqual(u.app.answerLoad('error', ''), { retryAfterS: C.LOAD_RETRY_S });
      assert.equal(u.app.answerLoad('file', SAVED_ONE), null);
      u.run(cornersSteps); u.run(dbl());
      assert.deepEqual(u.state().windows.map(w => w.id), [7]);
      // A GET that is slow: windows made meanwhile, nothing written however long it takes.
      const w = aligned();
      w.run(dbl());
      for (const now of [0, 5000, 600000]) assert.deepEqual(w.app.savePoll(now), []);
      assert.equal(w.state().loadState, 'waiting');
      // A change made just before the scene is left is written at once when that is allowed, and never when it is not.
      const f = aligned();
      f.app.answerLoad('missing');
      f.run(dbl());
      assert.deepEqual(f.app.flushWrites(0).map(x => x.key), ['wallsRoom']);
      assert.deepEqual(f.app.flushWrites(1), [], 'only once');
      assert.deepEqual(w.app.flushWrites(0), [], 'not while the file is not known');
   });

   await check('app: a load lets go of windows in the air, and no ghost comes down later', () => {
      const saved = SAVED_ONE;
      // A window that was in the air when the load comes is let go of first (no stale animation).
      const y = aligned();
      y.run(dbl());
      y.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(y.state().windows[0].state, 'held');
      assert.ok(y.app.load(saved).ok);
      assert.deepEqual(y.state().windows.map(w => [w.id, w.state]), [[7, 'open']]);
      assert.equal(y.state().held.right, null);
      y.run([[1, { right: { pose: 'fist', at: FIST_AT } }]]);       // the old fist: no ghost updates, no error
      // A window in flight when the load comes: the load lets it go, and it does not come down later as a ghost (no landing, nothing to save).
      const z = aligned();
      z.run(dbl());
      z.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }], ...flick(2.0), [0.1, { right: { pose: 'open', at: FIST_AT.map((x, k) => x + MD([1, 0, 0])[k] * 0.4) } }]]);
      assert.equal(z.state().windows[0].state, 'flying');
      const revZ = z.app.revision;
      z.app.load(saved);
      const after = z.run([[C.FLY_S + C.UNFOLD_S + 0.5, {}]]);
      assert.deepEqual(after.filter(a => a.act === 'landed' || a.act === 'returned'), [], 'nothing lands');
      assert.equal(z.app.revision, revZ, 'and no ghost makes a change to save');
      assert.deepEqual(z.state().windows.map(w => [w.id, w.wall, w.state]), [[7, 2, 'open']]);
   });

   await check('app: every gesture event but the per-frame ones (wall hover, both-hand move) is logged, with the actions, as plain numbers rounded to the millimetre', () => {
      const s = aligned();
      s.run(dbl());
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }], ...flick(2.0), [0.2, { right: { pose: 'open', at: FIST_AT.map((x, k) => x + MD([1, 0, 0])[k] * 0.4) } }], [1.5, {}]]);
      const types_ = new Set(s.logs.filter(e => e.ev === 'gesture').map(e => e.type));
      for (const t of ['pinchDown', 'pinchUp', 'doublePinch', 'fistDown', 'fistUp']) assert.ok(types_.has(t), t + ' logged');
      assert.ok(!types_.has('touchHover') && !types_.has('bothPinchMove'), 'these come every frame: not logged');
      const acts = new Set(s.logs.filter(e => e.ev === 'action').map(e => e.act));
      for (const a of ['cornerTaken', 'aligned', 'useMode', 'create', 'fold', 'throw', 'landed']) assert.ok(acts.has(a), a + ' logged');
      for (const e of s.logs) {
         assert.ok(Number.isFinite(e.t) && (e.ev === 'gesture' || e.ev === 'action'));
         const text = JSON.stringify(e);
         assert.deepEqual(JSON.parse(text), e, 'JSON-safe');
         for (const m of text.matchAll(/-?\d+\.\d+/g)) assert.ok(m[0].split('.')[1].length <= 3, `${m[0]} in ${text} is rounded`);
      }
      // The throw logs what is needed to tune it: the hand's speed, the velocity the ball left with (2 decimals) and how much it was aimed.
      const th = s.logs.find(e => e.act === 'throw');
      assert.ok(Number.isFinite(th.speed) && th.hand === 'right' && th.aim === C.THROW_AIM && Array.isArray(th.v) && th.v.length === 3);
      assert.ok(th.v.every(x => Math.abs(Math.round(x * 100) / 100 - x) < 1e-12), 'two decimals: ' + th.v);
      assert.ok(s.logs.some(e => e.act === 'landed' && e.wall === 1));
   });

   await check('app: a frame without a time, or with rubbish in it, does nothing and does not throw', () => {
      const app = A.createApp(C, {});
      for (const f of [null, undefined, {}, { t: 'x' }, { t: NaN, hands: {} }, { t: 1, head: 5, hands: 3 }, { t: 1, head: { o: [NaN, 0, 0], d: [0, 0, 0] }, hands: { left: { joints: [] }, right: 7 } }])
         assert.deepEqual(app.step(f), []);
      assert.equal(app.state().mode, 'align');
   });

   // ---- Task 5, review round 1: store.js decides when the saved room may be read, merged, backed up and written ----

   const ST = await load('js/scenes/walls/store.js');
   const mkStore = () => ST.createStore(CFG, rw);
   const FILE_NOW = { v: 1, windows: [{ id: 1, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 'x' }] };
   const SAVED_TWO = { v: 1, windows: [{ id: 7, wall: 2, cu: 2, cv: 1.5, w: 1.2, h: 0.75, text: 'hello' }, { id: 8, wall: 3, cu: 1.5, cv: 1.4, w: 1, h: 0.625, text: 'two' }], keys: { wall: 0, cu: 2, cv: 1.1 } };

   await check('config: the number of tries and the time between them for the saved room', () => {
      assert.ok(Number.isInteger(C.LOAD_RETRIES) && C.LOAD_RETRIES >= 1);
      assert.ok(C.LOAD_RETRY_S > 0);
   });

   await check('store: waiting -> ready (no file) | pending (a file) | blocked (anything else, after the tries); nothing is written until it is ready', () => {
      const a = mkStore();
      assert.deepEqual([a.state, a.canSave, a.hasPending], ['waiting', false, false]);
      a.changed(1, 0);
      assert.deepEqual(a.poll(1e9, () => FILE_NOW), [], 'nothing while the file is not known');
      assert.deepEqual(a.flush(1e9, () => FILE_NOW), []);
      assert.equal(a.answer('missing'), null);
      assert.deepEqual([a.state, a.canSave], ['ready', true]);
      assert.deepEqual(a.poll(1e9, () => FILE_NOW), [{ key: 'wallsRoom', value: FILE_NOW }], 'the change made while waiting is written now');
      // Only "no such file" is no file. Anything else is retried, then blocks for good.
      const b = mkStore();
      for (let i = 0; i < C.LOAD_RETRIES; i++) { assert.deepEqual(b.answer('error', ''), { retryAfterS: C.LOAD_RETRY_S }, 'try ' + i); assert.equal(b.state, 'waiting'); }
      assert.equal(b.answer('error', 'x'), null);
      assert.deepEqual([b.state, b.canSave], ['blocked', false]);
      b.changed(1, 0);
      assert.deepEqual(b.poll(1e9, () => FILE_NOW), []);
      assert.deepEqual(b.flush(1e9, () => FILE_NOW), []);
      assert.equal(b.answer('file', SAVED_TWO), null);
      assert.equal(b.answer('missing'), null);
      assert.equal(b.state, 'blocked', 'blocked for the session');
      // A try that works after a failure.
      const c = mkStore();
      assert.ok(c.answer('error', 'down'));
      assert.equal(c.answer('file', SAVED_TWO), null);
      assert.deepEqual([c.state, c.hasPending, c.canSave], ['pending', true, false]);
      // A file that is here is not the room yet: nothing is written while it waits to be applied.
      c.changed(1, 0);
      assert.deepEqual(c.poll(1e9, () => FILE_NOW), []);
      // Answers after the first good one are ignored.
      assert.equal(c.answer('missing'), null);
      assert.equal(c.state, 'pending');
   });

   await check('store: resolve gives the saved windows as they are when there are none of ours, and the store is ready', () => {
      const p = mkStore();
      p.answer('file', SAVED_TWO);
      const r = p.resolve(null);
      assert.deepEqual(r.report, { ok: true, loaded: 2, dropped: 0, merged: false });
      assert.deepEqual(r.file.windows, SAVED_TWO.windows);
      assert.deepEqual(r.file.keys, SAVED_TWO.keys);
      assert.deepEqual([p.state, p.canSave, p.hasPending], ['ready', true, false]);
      p.changed(0, 0);
      assert.deepEqual(p.poll(1e9, () => FILE_NOW), [], 'a load is no change');
      assert.equal(p.resolve(null), null, 'once');
   });

   await check('store: resolve MERGES windows made meanwhile after the saved ones (ids unique, keys of the file kept), up to MAX_WINDOWS when loaded', () => {
      const mine = { v: 1, windows: [1, 2, 3].map(i => ({ id: i, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 'm' + i })), keys: { wall: 1, cu: 1, cv: 1 } };
      const m = mkStore();
      m.answer('file', SAVED_TWO);
      const r = m.resolve(mine);
      assert.deepEqual(r.report, { ok: true, loaded: 2, dropped: 0, merged: true });
      assert.deepEqual(r.file.windows.map(w => w.text), ['hello', 'two', 'm1', 'm2', 'm3']);
      assert.deepEqual(r.file.windows.map(w => w.id), [7, 8, 9, 10, 11]);
      assert.deepEqual(r.idMap, { 1: 9, 2: 10, 3: 11 });
      assert.deepEqual(r.file.keys, SAVED_TWO.keys);
      const loaded = W.createWindows(CFG, rw);
      loaded.load(r.file, rw);
      assert.deepEqual(loaded.list().map(w => w.text), ['hello', 'two', 'm1', 'm2'], 'the saved windows are never the ones that are cut');
      // Ids that clash are made new; keys come from our side only when the file has none.
      const clash = { v: 1, windows: [{ id: 1, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 's1' }, { id: 2, wall: 1, cu: 1.5, cv: 1.5, w: 1, h: 0.625, text: 's2' }] };
      const n = mkStore();
      n.answer('file', clash);
      const rn = n.resolve({ v: 1, windows: [{ id: 1, wall: 3, cu: 1.5, cv: 1.5, w: 1, h: 0.625, text: 'mine' }], keys: { wall: 1, cu: 1, cv: 1 } });
      assert.deepEqual(rn.file.windows.map(w => [w.id, w.text]), [[1, 's1'], [2, 's2'], [3, 'mine']]);
      assert.deepEqual(rn.file.keys, { wall: 1, cu: 1, cv: 1 });
      // A file that cannot be read merges nothing: our windows stay as they are.
      const bad = mkStore();
      bad.answer('file', { v: 2 });
      const rb = bad.resolve(mine);
      assert.equal(rb.report.ok, false);
      assert.equal(rb.file, null, 'nothing to apply: ours are not replaced');
   });

   await check('store: a file that cannot be read, or loses entries, is written to wallsRoomPrev before the first save over it, once', () => {
      const BAD = { v: 2, windows: [] };
      const u = mkStore();
      u.answer('file', BAD);
      const ru = u.resolve(null);
      assert.equal(ru.report.ok, false);
      assert.equal(ru.file, null, 'nothing to apply');
      assert.deepEqual([u.state, u.canSave], ['ready', true]);
      u.changed(1, 0);
      const w = u.poll(5000, () => FILE_NOW);
      assert.deepEqual(w.map(x => x.key), ['wallsRoomPrev', 'wallsRoom']);
      assert.deepEqual(w[0].value, BAD);
      assert.deepEqual(w[1].value, FILE_NOW);
      u.changed(2, 5000);
      assert.deepEqual(u.poll(9000, () => FILE_NOW).map(x => x.key), ['wallsRoom'], 'the copy is made once');
      // Entries lost in the reading.
      const part = { ...SAVED_TWO, windows: [SAVED_TWO.windows[0], 'junk', { wall: 9 }] };
      const d = mkStore();
      d.answer('file', part);
      assert.deepEqual(d.resolve(null).report, { ok: true, loaded: 1, dropped: 2, merged: false });
      d.changed(1, 0);
      assert.deepEqual(d.poll(5000, () => FILE_NOW).map(x => x.key), ['wallsRoomPrev', 'wallsRoom']);
      // More windows than fit: the cut ones are in the copy.
      const many = { v: 1, windows: [1, 2, 3, 4, 5, 6].map(i => ({ id: i, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 't' + i })) };
      const e = mkStore();
      e.answer('file', many);
      assert.deepEqual(e.resolve(null).report, { ok: true, loaded: 4, dropped: 2, merged: false });
      e.changed(1, 0);
      assert.deepEqual(e.poll(5000, () => FILE_NOW)[0], { key: 'wallsRoomPrev', value: many });
      // A clean file and a file that is not there need no copy.
      const g = mkStore();
      g.answer('file', SAVED_TWO); g.resolve(null); g.changed(1, 0);
      assert.deepEqual(g.poll(5000, () => FILE_NOW).map(x => x.key), ['wallsRoom']);
      // The keys of a file whose windows list is broken are kept (and the file is copied).
      const k = mkStore();
      k.answer('file', { v: 1, windows: 'no', keys: SAVED_TWO.keys });
      const rk = k.resolve(null);
      assert.equal(rk.report.ok, false);
      assert.deepEqual(rk.file, { v: 1, windows: [], keys: SAVED_TWO.keys });
      k.changed(1, 0);
      assert.deepEqual(k.poll(5000, () => FILE_NOW).map(x => x.key), ['wallsRoomPrev', 'wallsRoom']);
      // Not text, not an object: a copy only when there is something to copy.
      for (const odd of [null, 42, '{', []]) {
         const o = mkStore();
         o.answer('file', odd);
         assert.equal(o.resolve(null).report.ok, false);
         o.changed(1, 0);
         const keys = o.poll(5000, () => FILE_NOW).map(x => x.key);
         assert.deepEqual(keys, odd === null ? ['wallsRoom'] : ['wallsRoomPrev', 'wallsRoom'], JSON.stringify(odd));
      }
   });

   await check('store: the debounce: a change is written SAVE_DELAY_S after the last one; flush writes it now; the same revision changes nothing', () => {
      const s = mkStore();
      s.answer('missing');
      const f = () => FILE_NOW;
      assert.deepEqual(s.poll(0, f), [], 'no change, nothing to write');
      s.changed(1, 1000);
      s.changed(1, 1500);                                        // the same revision: the clock does not restart
      assert.deepEqual(s.poll(1999, f), []);
      assert.deepEqual(s.poll(2000, f), [{ key: 'wallsRoom', value: FILE_NOW }]);
      assert.deepEqual(s.poll(9000, f), [], 'written once');
      s.changed(2, 10000);
      s.changed(3, 10600);                                       // a newer change restarts it
      assert.deepEqual(s.poll(11500, f), []);
      assert.deepEqual(s.poll(11600, f).map(x => x.key), ['wallsRoom']);
      s.changed(4, 12000);
      assert.deepEqual(s.flush(12010, f).map(x => x.key), ['wallsRoom'], 'flush: now');
      assert.deepEqual(s.flush(12020, f), []);
      assert.deepEqual(s.poll(99999, f), []);
   });

   // ---- Task 6: the keyboard (laptop keys, wall keys, the typing guard) ----

   const K = await load('js/scenes/walls/keys.js');
   // Where the strip stands until it is moved: the anchor wall, near its right end (a standard window is centred on the viewer and stops
   // short of it), KEY_STRIP_HEIGHT up.
   const PLATE_W = 6 * C.KEY_SIZE + 5 * C.KEY_GAP;
   const DEF_PLACE = { wall: 0, cu: RL - C.KEY_STRIP_END_GAP - PLATE_W / 2, cv: C.KEY_STRIP_HEIGHT };

   await check('config: the keyboard constants (strip, guard, hold) and the numbers of Task 6', () => {
      assert.equal(C.KEY_SIZE, 0.06);
      assert.equal(C.KEY_GAP, 0.015);
      assert.equal(C.KEY_STRIP_HEIGHT, 0.95);
      assert.equal(C.KEY_STRIP_END_GAP, 0.10);
      assert.equal(C.MOVE_STRIP_S, 1.0);
      assert.equal(C.TYPING_GUARD_S, 1.0);
      for (const k of ['HOLD_MOVE', 'KEY_LIFT', 'KEY_PX', 'MAX_TEXT_CHARS', 'MAX_KEYS_PER_FRAME', 'KEY_NAME_MAX', 'STATUS_KEYS']) assert.ok(C[k] > 0, k + ' is a constant of config.js');
      assert.ok(C.KEY_SIZE >= 0.04, 'keys of at least 4 cm (the hands carry about 1 cm of error)');
   });

   await check('keys: the strip has six keys, KEY_SIZE square, KEY_GAP apart, centred on the place given (a wall or its id)', () => {
      const strip = K.keyStrip(C);
      assert.deepEqual(K.KEYS.map(k => k.name), ['Enter', 'Backspace', 'Space', 'ArrowLeft', 'ArrowRight', 'Close']);
      for (const wallArg of [rw[1], 1]) {
         const keys = strip.layout(wallArg, 2.0, 1.2);
         assert.equal(keys.length, 6);
         assert.deepEqual(keys.map(k => k.name), K.KEYS.map(k => k.name));
         keys.forEach((k, i) => {
            assert.equal(k.wall, 1);
            assert.equal(k.size, C.KEY_SIZE);
            near(k.cv, 1.2);
            if (i) near(k.cu - keys[i - 1].cu, C.KEY_SIZE + C.KEY_GAP, 1e-12);
         });
         near((keys[0].cu + keys[5].cu) / 2, 2.0, 1e-12);
         near(keys[5].cu - keys[0].cu + C.KEY_SIZE, 6 * C.KEY_SIZE + 5 * C.KEY_GAP, 1e-12);
         assert.deepEqual(keys.map(k => k.label).slice(3, 5), ['←', '→'], 'the arrows are drawn as arrows');
      }
      near(strip.size().w, 6 * C.KEY_SIZE + 5 * C.KEY_GAP, 1e-12);
      near(strip.size().h, C.KEY_SIZE, 1e-12);
   });

   await check('keys: the default place is the anchor wall near its right end, 0.95 m up; a touchPress inside a key gives its name, outside gives null', () => {
      const strip = K.keyStrip(CFG);
      assert.deepEqual(strip.place(), DEF_PLACE);
      const keys = strip.layout(0, DEF_PLACE.cu, C.KEY_STRIP_HEIGHT);
      const press = (cu, cv, extra = {}) => strip.press({ type: 'touchPress', hand: 'right', wall: 0, cu, cv, ...extra });
      for (const k of keys) {
         assert.equal(press(k.cu, k.cv), k.name, k.name + ' at its centre');
         const h = C.KEY_SIZE / 2 - 1e-6;
         for (const [dx, dy] of [[h, h], [-h, h], [h, -h], [-h, -h]]) assert.equal(press(k.cu + dx, k.cv + dy), k.name, k.name + ' in its corners');
      }
      // The gap between two keys, above, below, to the sides of the strip, and on another wall: no key.
      assert.equal(press((keys[0].cu + keys[1].cu) / 2, C.KEY_STRIP_HEIGHT), null, 'in the gap');
      assert.equal(press(keys[2].cu, C.KEY_STRIP_HEIGHT + C.KEY_SIZE / 2 + 0.001), null, 'above');
      assert.equal(press(keys[2].cu, C.KEY_STRIP_HEIGHT - C.KEY_SIZE / 2 - 0.001), null, 'below');
      assert.equal(press(keys[0].cu - C.KEY_SIZE / 2 - 0.001, C.KEY_STRIP_HEIGHT), null, 'left of the strip');
      assert.equal(press(keys[5].cu + C.KEY_SIZE / 2 + 0.001, C.KEY_STRIP_HEIGHT), null, 'right of the strip');
      assert.equal(press(keys[0].cu, keys[0].cv, { wall: 1 }), null, 'another wall');
      assert.equal(press(NaN, 1), null);
      assert.equal(strip.press(null), null);
      assert.equal(strip.press({}), null);
      // Only a press counts: a hover or an up on a key is no press.
      assert.equal(press(keys[0].cu, keys[0].cv, { type: 'touchHover' }), null);
      assert.equal(press(keys[0].cu, keys[0].cv, { type: 'touchUp' }), null);
      // keyAt and contains answer the same question for the hover; contains is the whole plate, the gaps too.
      assert.equal(strip.keyAt(0, keys[1].cu, keys[1].cv), 'Backspace');
      assert.equal(strip.keyAt(rw[0], keys[1].cu, keys[1].cv), 'Backspace');
      assert.equal(strip.contains(0, (keys[0].cu + keys[1].cu) / 2, C.KEY_STRIP_HEIGHT), true);
      assert.equal(strip.contains(0, keys[2].cu, C.KEY_STRIP_HEIGHT + 0.2), false);
      // Moving the place moves the keys.
      assert.equal(strip.setPlace({ wall: 2, cu: 1.5, cv: 1.3 }), true);
      assert.equal(strip.press({ type: 'touchPress', wall: 0, cu: keys[0].cu, cv: keys[0].cv }), null, 'not where it was');
      const moved = strip.layout(2, 1.5, 1.3);
      assert.equal(strip.press({ type: 'touchPress', wall: 2, cu: moved[4].cu, cv: moved[4].cv }), 'ArrowRight');
      assert.equal(strip.setPlace({ wall: 'x' }), false, 'rubbish is refused and changes nothing');
      assert.deepEqual(strip.place(), { wall: 2, cu: 1.5, cv: 1.3 });
      strip.setPlace(null);
      assert.deepEqual(strip.place(), DEF_PLACE, 'null is the default again');
   });

   await check('keys: the strip\'s default place is inside its wall and does not cover a standard window on the anchor wall (seen from the middle, up to 2 m away)', () => {
      const strip = K.keyStrip(CFG), p = strip.place();
      const plate = { x0: p.cu - PLATE_W / 2, x1: p.cu + PLATE_W / 2, y0: p.cv - C.KEY_SIZE / 2, y1: p.cv + C.KEY_SIZE / 2 };
      assert.ok(plate.x0 >= C.MARGIN && plate.x1 <= RL - C.MARGIN && plate.y0 >= C.MARGIN, 'inside the wall');
      assert.deepEqual(strip.clampPlace(rw[0], p.cu, p.cv), p, 'the clamp leaves it where it is');
      for (const dist of [1.0, 1.5, 2.0]) {
         const eye = [RL / 2, 1.6, dist];
         const rect = W.standardRect(eye, R.rayWallHit({ o: eye, d: [0, 0, -1] }, rw), rw, CFG);
         const covered = rect.cu + rect.w / 2 > plate.x0 && rect.cu - rect.w / 2 < plate.x1 && rect.cv + rect.h / 2 > plate.y0 && rect.cv - rect.h / 2 < plate.y1;
         assert.equal(covered, false, `at ${dist} m: window ${rect.cu - rect.w / 2}..${rect.cu + rect.w / 2}, strip ${plate.x0}..${plate.x1}`);
      }
      // The old place (the middle of the wall, 1.1 m up) was under the window: the test would have caught it.
      const old = { x0: RL / 2 - PLATE_W / 2, x1: RL / 2 + PLATE_W / 2, y0: 1.1 - C.KEY_SIZE / 2, y1: 1.1 + C.KEY_SIZE / 2 };
      const eye2 = [RL / 2, 1.6, 2.0], r2 = W.standardRect(eye2, R.rayWallHit({ o: eye2, d: [0, 0, -1] }, rw), rw, CFG);
      assert.ok(r2.cu + r2.w / 2 > old.x0 && r2.cu - r2.w / 2 < old.x1 && r2.cv + r2.h / 2 > old.y0 && r2.cv - r2.h / 2 < old.y1, 'the old place is covered');
   });

   await check('keys: deliverKeys hands every key of a batch on, and one that throws neither stops the rest nor escapes (a throw in the sync callback replays the batch every frame)', () => {
      const got = [];
      const r = K.deliverKeys({ 0: { key: 'a' }, 1: { key: 'b' }, 2: { key: 'c' } }, key => { if (key === 'b') throw new Error('boom'); got.push(key); }, C);
      assert.deepEqual(got, ['a', 'c']);
      assert.deepEqual([r.done, r.failed], [2, 1]);
      assert.equal(r.error.message, 'boom');
      let all;
      assert.doesNotThrow(() => { all = K.deliverKeys({ 0: { key: 'a' }, 1: { key: 'b' } }, () => { throw new Error('x'); }, C); });
      assert.deepEqual([all.done, all.failed], [0, 2]);
      assert.deepEqual(K.deliverKeys(null, () => { throw new Error('never'); }, C), { done: 0, failed: 0, error: null });
      assert.deepEqual(K.deliverKeys({ 0: { key: 5 }, 1: { key: '' } }, () => { throw new Error('never'); }, C), { done: 0, failed: 0, error: null }, 'what is no key is not delivered');
   });

   await check('keys: clampPlace keeps the whole strip inside its wall with the margin (and centres it on a wall that is too narrow)', () => {
      const strip = K.keyStrip(CFG), w = strip.size().w, h = strip.size().h;
      const c = (cu, cv, wall = rw[0]) => strip.clampPlace(wall, cu, cv);
      assert.deepEqual(c(2, 1.1), { wall: 0, cu: 2, cv: 1.1 }, 'a good place is left alone');
      near(c(0, 1.1).cu, C.MARGIN + w / 2, 1e-12);
      near(c(99, 1.1).cu, RL - C.MARGIN - w / 2, 1e-12);
      near(c(2, 0).cv, C.MARGIN + h / 2, 1e-12);
      near(c(2, 99).cv, rw[0].h - C.MARGIN - h / 2, 1e-12);
      assert.equal(c(2, 1.1, rw[1]).wall, 1);
      const narrow = { id: 1, w: 0.3, h: 2.6 };
      near(c(0.1, 1, narrow).cu, 0.15, 1e-12);
      assert.equal(strip.clampPlace(rw[0], NaN, 1.1), null, 'rubbish gives null');
   });

   await check('keys: editText types, spaces, breaks lines, deletes and moves the caret (by characters, not code units)', () => {
      const e = (text, caret, key) => K.editText(text, caret, key, C);
      assert.deepEqual(e('', 0, 'a'), { text: 'a', caret: 1 });
      assert.deepEqual(e('ac', 1, 'b'), { text: 'abc', caret: 2 }, 'inserts at the caret');
      assert.deepEqual(e('ab', 2, ' '), { text: 'ab ', caret: 3 });
      assert.deepEqual(e('ab', 1, 'Space'), { text: 'a b', caret: 2 }, 'the strip says Space');
      assert.deepEqual(e('ab', 2, 'Enter'), { text: 'ab\n', caret: 3 });
      assert.deepEqual(e('abc', 2, 'Backspace'), { text: 'ac', caret: 1 });
      assert.deepEqual(e('abc', 0, 'Backspace'), { text: 'abc', caret: 0 }, 'nothing before the caret');
      assert.deepEqual(e('abc', 2, 'ArrowLeft'), { text: 'abc', caret: 1 });
      assert.deepEqual(e('abc', 0, 'ArrowLeft'), { text: 'abc', caret: 0 });
      assert.deepEqual(e('abc', 2, 'ArrowRight'), { text: 'abc', caret: 3 });
      assert.deepEqual(e('abc', 3, 'ArrowRight'), { text: 'abc', caret: 3 });
      // An emoji is two code units and one character.
      assert.deepEqual(e('a😀', 3, 'Backspace'), { text: 'a', caret: 1 });
      assert.deepEqual(e('a😀', 3, 'ArrowLeft'), { text: 'a😀', caret: 1 });
      assert.deepEqual(e('a😀b', 1, 'ArrowRight'), { text: 'a😀b', caret: 3 });
      assert.deepEqual(e('', 0, '😀'), { text: '😀', caret: 2 }, 'a typed emoji is a printable key');
      // Anything that is not a key of the editor gives null: names of other keys, control characters, rubbish.
      for (const key of ['Shift', 'Tab', 'Escape', 'F5', 'Delete', 'ab', '', '\u0007', '\u007f', null, undefined, 5, {}]) assert.equal(e('abc', 1, key), null, String(key));
      // A caret outside the text is held to its ends; one that is no number is the end.
      assert.deepEqual(e('ab', 99, 'c'), { text: 'abc', caret: 3 });
      assert.deepEqual(e('ab', -3, 'c'), { text: 'cab', caret: 1 });
      assert.deepEqual(e('ab', NaN, 'c'), { text: 'abc', caret: 3 });
      assert.deepEqual(e('ab', undefined, 'c'), { text: 'abc', caret: 3 });
      assert.deepEqual(e(undefined, 0, 'a'), { text: 'a', caret: 1 }, 'a text that is not a string is an empty one');
      // A text never grows past MAX_TEXT_CHARS.
      const full = 'x'.repeat(C.MAX_TEXT_CHARS);
      assert.deepEqual(e(full, full.length, 'y'), { text: full, caret: full.length });
      assert.deepEqual(e(full, full.length, 'Enter'), { text: full, caret: full.length });
      assert.equal(e(full, full.length, 'Backspace').text.length, C.MAX_TEXT_CHARS - 1, 'but it can still shrink');
   });

   await check('keys: forwardKey gives the key of a browser keydown that the laptop sends, and null for what is not ours', () => {
      const f = (key, extra = {}) => K.forwardKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...extra });
      for (const key of ['a', 'Z', '7', '.', '?', 'ä', '中', '😀']) assert.equal(f(key), key, key);
      assert.equal(f(' '), ' ');
      for (const key of ['Enter', 'Backspace', 'ArrowLeft', 'ArrowRight']) assert.equal(f(key), key);
      assert.equal(f('A', { shiftKey: true }), 'A', 'shift is part of the character');
      for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape', 'F5', 'Delete', 'ArrowUp', 'ArrowDown', 'Home', 'Dead', 'Process', 'Unidentified', '']) assert.equal(f(key), null, key);
      assert.equal(f('c', { ctrlKey: true }), null, 'Ctrl+C is the laptop\'s own');
      assert.equal(f('r', { metaKey: true }), null, 'so is Cmd+R');
      assert.equal(f('Backspace', { ctrlKey: true }), null);
      assert.equal(f('@', { ctrlKey: true, altKey: true }), '@', 'AltGr (Ctrl+Alt on Windows) makes characters');
      assert.equal(f('a', { isComposing: true }), null, 'half of a composition');
      assert.equal(K.forwardKey(null), null);
      assert.equal(K.forwardKey({}), null);
      assert.equal(K.forwardKey({ key: 5 }), null);
   });

   await check('keys: readKeys takes the keys of a batch of messages in order, at most MAX_KEYS_PER_FRAME, and nothing that is not a key', () => {
      assert.deepEqual(K.readKeys({ 0: { key: 'a' }, 1: { key: 'b' }, 2: { key: 'Enter' } }, C), ['a', 'b', 'Enter']);
      assert.deepEqual(K.readKeys({ 10: { key: 'c' }, 2: { key: 'a' }, 3: { key: 'b' } }, C), ['a', 'b', 'c'], 'in the order of the indices, not of the writing');
      assert.deepEqual(K.readKeys({ 0: { key: 'a' }, 1: null, 2: 'b', 3: { key: 5 }, 4: { key: '' }, 5: { key: 'x'.repeat(40) }, 6: {}, 7: { key: 'z' } }, C), ['a', 'z']);
      for (const bad of [null, undefined, 3, 'abc', []]) assert.deepEqual(K.readKeys(bad, C), []);
      const many = {};
      for (let i = 0; i < C.MAX_KEYS_PER_FRAME + 50; i++) many[i] = { key: 'k' };
      assert.equal(K.readKeys(many, C).length, C.MAX_KEYS_PER_FRAME);
   });

   // A window and a document that only remember the listeners, and let the test fire an event through them the way the browser does:
   // in the order they were added, until one stops it.
   const fakeWin = () => {
      const listeners = {};
      const win = {
         listeners,
         addEventListener(type, f, o) { (listeners[type] = listeners[type] || []).push({ f, o }); },
         removeEventListener(type, f) { listeners[type] = (listeners[type] || []).filter(x => x.f !== f); },
         fire(type, e) {
            const ev = { defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...e };
            for (const x of [...(listeners[type] || [])]) { if (ev.stopped) break; x.f(ev); }
            return ev;
         },
      };
      return win;
   };
   const fakeDoc = () => {
      const made = [];
      return { made, body: { appendChild(el) { el.parentNode = this; made.push(el); }, removeChild(el) { el.parentNode = null; made.splice(made.indexOf(el), 1); } },
               createElement() { return { style: {}, textContent: '', id: '' }; } };
   };
   const kd = (key, extra = {}) => ({ key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: 'BODY' }, ...extra });

   await check('keys: the laptop listener (capture phase) sends the keys of the editor, keeps them from the page, and leaves the rest alone', () => {
      const win = fakeWin(), doc = fakeDoc(), sent = [];
      let on = true;
      const lk = K.createLaptopKeys({ win, doc, send: key => { sent.push(key); return true; }, active: () => on });
      assert.ok(win.listeners.keydown.every(x => x.o === true || (x.o && x.o.capture === true)), 'in the capture phase, ahead of the page\'s own listeners');
      let pageSaw = 0;
      win.addEventListener('keydown', () => pageSaw++, { capture: true });         // the page's, added later
      // Taken: sent, prevented, and not passed on (the viewer's `h` must not toggle the header, Space must not scroll).
      for (const key of ['h', ' ', 'Backspace', 'Enter', 'ArrowLeft', 'ArrowRight', 'A']) {
         const ev = win.fire('keydown', kd(key));
         assert.equal(ev.defaultPrevented, true, key);
         assert.equal(ev.stopped, true, key);
      }
      assert.deepEqual(sent, ['h', ' ', 'Backspace', 'Enter', 'ArrowLeft', 'ArrowRight', 'A']);
      assert.equal(pageSaw, 0, 'the page saw none of them');
      // Not ours: Ctrl+R, Tab, F5, a key typed in a form field, a key while the page is not the laptop.
      for (const e of [kd('r', { ctrlKey: true }), kd('Tab'), kd('F5'), kd('x', { target: { tagName: 'INPUT' } }), kd('x', { target: { tagName: 'TEXTAREA' } }), kd('x', { target: { tagName: 'DIV', isContentEditable: true } })]) {
         const ev = win.fire('keydown', e);
         assert.equal(ev.defaultPrevented, false, e.key);
         assert.equal(ev.stopped, false, e.key);
      }
      assert.equal(sent.length, 7);
      on = false;
      assert.equal(win.fire('keydown', kd('q')).defaultPrevented, false, 'a page that is the headset takes nothing');
      on = true;
      assert.equal(sent.length, 7);
      assert.equal(lk.stats.sent, 7);
      assert.deepEqual(lk.keys().slice(-3), ['ArrowLeft', 'ArrowRight', 'A']);
      // A key that the channel refused is left to the page.
      const refuse = K.createLaptopKeys({ win: fakeWin(), doc: fakeDoc(), send: () => false });
      assert.equal(refuse.stats.sent, 0);
      lk.dispose(); refuse.dispose();
   });

   await check('keys: the keyup of a key that was taken is taken too (the viewer\'s `h` runs on keyup), and no other; Space never reaches the viewer\'s Space+K mode', () => {
      const win = fakeWin(), sent = [];
      const lk = K.createLaptopKeys({ win, doc: fakeDoc(), send: key => { sent.push(key); return true; } });
      let viewer = [];
      win.addEventListener('keyup', e => viewer.push(e.key), { capture: true });
      win.fire('keydown', kd('h'));
      assert.equal(win.fire('keyup', kd('h')).stopped, true, 'taken');
      assert.deepEqual(viewer, []);
      assert.equal(win.fire('keyup', kd('h')).stopped, false, 'only once');
      assert.equal(win.fire('keyup', kd('Shift')).stopped, false, 'a key we never took');
      assert.deepEqual(viewer, ['h', 'Shift']);
      // The window lost the keyboard while a key was down: the keyup that never comes must not be remembered for ever.
      win.fire('keydown', kd('k'));
      win.fire('blur', {});
      assert.equal(win.fire('keyup', kd('k')).stopped, false);
      assert.equal(sent.join(''), 'hk');
      lk.dispose();
   });

   await check('keys: the laptop status says what the page does, shows the last keys, and goes away when the scene does', () => {
      const win = fakeWin(), doc = fakeDoc();
      const lk = K.createLaptopKeys({ win, doc, send: () => true });
      assert.equal(doc.made.length, 1);
      const text = lk.status(true);
      assert.ok(/forwarding keys to the headset/.test(text), text);
      assert.equal(doc.made[0].style.display, 'block');
      win.fire('keydown', kd('o')); win.fire('keydown', kd('k')); win.fire('keydown', kd('Enter'));
      assert.ok(/o k Enter/.test(lk.status(true)), lk.status(true));
      lk.status(false);
      assert.equal(doc.made[0].style.display, 'none', 'hidden while this page is the headset');
      lk.dispose();
      assert.equal(doc.made.length, 0, 'the status is removed');
      assert.equal((win.listeners.keydown || []).length, 0, 'and so are the listeners');
      assert.equal((win.listeners.keyup || []).length, 0);
      assert.equal(win.fire('keydown', kd('x')).defaultPrevented, false);
      assert.doesNotThrow(() => lk.dispose());
   });

   await check('textGrid: the caret can be anywhere in the text, on its own row and column, and the rows follow it', () => {
      const L2 = (t, at, cols = 50, rows = 25) => TG.layoutText(t, cols, rows, at);
      assert.deepEqual(L2('abc', 1).caret, { row: 0, col: 1 });
      assert.deepEqual(L2('abc', 3).caret, { row: 0, col: 3 }, 'the end, as before');
      assert.deepEqual(L2('abc').caret, { row: 0, col: 3 }, 'no caret given: the end');
      assert.deepEqual(L2('ab\ncd', 2).caret, { row: 0, col: 2 }, 'the end of the first line');
      assert.deepEqual(L2('ab\ncd', 3).caret, { row: 1, col: 0 }, 'the start of the second');
      assert.deepEqual(L2('a\tb', 2).caret, { row: 0, col: 3 }, 'a tab is two columns wide');
      assert.deepEqual(L2('a\u0007b', 2).caret, { row: 0, col: 1 }, 'a control character takes no column');
      assert.deepEqual(L2('abcdef', 4, 3).caret, { row: 1, col: 1 }, 'a wrapped line');
      assert.deepEqual(L2('abc', -5).caret, { row: 0, col: 0 });
      assert.deepEqual(L2('abc', 99).caret, { row: 0, col: 3 });
      assert.deepEqual(L2('abc', NaN).caret, { row: 0, col: 3 });
      // A line that is exactly full, with the caret at its end, gives the caret a fresh row, in the middle of a text too.
      const full = L2('x'.repeat(50) + '\nfoo', 50);
      assert.deepEqual(full.lines.map(l => l.length), [50, 0, 3]);
      assert.deepEqual(full.caret, { row: 1, col: 0 });
      assert.deepEqual(L2('x'.repeat(50) + '\nfoo', 3).caret, { row: 0, col: 3 }, 'no fresh row when the caret is elsewhere');
      assert.deepEqual(L2('x'.repeat(50) + '\nfoo', 3).lines.length, 2);
      // More lines than rows: the last rows show, unless the caret is above them: then it is the top row.
      const many = Array.from({ length: 40 }, (_, i) => 'line' + i).join('\n');
      assert.equal(L2(many).hidden, 15);
      assert.equal(L2(many, many.length).lines[24], 'line39');
      const top = L2(many, 0);
      assert.equal(top.hidden, 0);
      assert.equal(top.lines[0], 'line0');
      assert.deepEqual(top.caret, { row: 0, col: 0 });
      const mid = L2(many, many.indexOf('line10'));
      assert.equal(mid.hidden, 10);
      assert.equal(mid.lines[0], 'line10');
      assert.deepEqual(mid.caret, { row: 0, col: 0 });
      const inside = L2(many, many.indexOf('line30') + 2);
      assert.equal(inside.hidden, 15, 'a caret inside the last rows leaves them as they are');
      assert.deepEqual(inside.caret, { row: 15, col: 2 });
   });

   // ---- the keys at work in the scene's brain ----
   const typed = s => s.state().windows[0].text;
   const withWindow = () => { const s = aligned(); s.run(dbl()); return s; };
   // Looking at wall 1 (no window there), where a double pinch makes a window: it shows whether the gestures were heard.
   const makesWindowOnWall1 = s => { s.head = LOOK.wall1; const acts = s.run([[0.2], ...dbl()]); s.head = HEAD; return acts; };
   // A finger pointing at the wall point (wall id, cu, cv): the tip `z` metres in front of it, in the model frame.
   const NORMAL = [[0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 0]];
   const tipAt = (wall, cu, cv, z) => { const w = rw[wall]; return toM([w.o[0] + cu * w.u[0] + z * w.n[0], cv, w.o[2] + cu * w.u[2] + z * w.n[2]]); };
   // A touch: the finger comes in from 20 cm, is on the wall (5 mm) for `stay` seconds, and goes away again.
   const touch = (wall, cu, cv, stay = 0.3, hand = 'right') => [
      [0.3, { [hand]: { pose: 'point', tip: tipAt(wall, cu, cv, 0.2) } }],
      [stay, { [hand]: { pose: 'point', tip: tipAt(wall, cu, cv, 0.005) } }],
      [0.3, { [hand]: { pose: 'point', tip: tipAt(wall, cu, cv, 0.2) } }],
   ];
   const keyCentre = (s, name) => { const k = s.state().keys.keys.find(x => x.name === name); return [k.cu, k.cv]; };

   await check('app keys: the laptop\'s keys edit the selected window, in order, with the caret; nothing is logged of what was typed', () => {
      const s = withWindow();
      const id = s.state().windows[0].id;
      const rev = s.app.revision;
      for (const k of 'hello'.split('')) assert.equal(s.app.key(k), true);
      assert.equal(typed(s), 'hello');
      assert.ok(s.app.revision > rev, 'typing is a change to save');
      s.app.key(' '); s.app.key('w'); s.app.key('Enter'); s.app.key('x'); s.app.key('Backspace');
      assert.equal(typed(s), 'hello w\n');
      s.app.key('ArrowLeft'); s.app.key('ArrowLeft'); s.app.key('Z');
      assert.equal(typed(s), 'hello Zw\n', 'inserted at the caret');
      s.app.key('ArrowRight'); s.app.key('ArrowRight'); s.app.key('ArrowRight'); s.app.key('!');
      assert.equal(typed(s), 'hello Zw\n!', 'the caret stopped at the end');
      assert.equal(s.state().windows[0].id, id);
      // A caret move changes no text and nothing to save, but the view is told where the caret is.
      const rev2 = s.app.revision;
      s.app.key('ArrowLeft');
      assert.equal(s.app.revision, rev2);
      assert.equal(s.app.snapshot().carets.get(id), typed(s).length - 1);
      // Keys that are not the editor's change nothing (and say so).
      assert.equal(s.app.key('Shift'), false);
      assert.equal(s.app.key(''), false);
      assert.equal(s.app.key(null), false);
      assert.equal(typed(s), 'hello Zw\n!');
      const keyLogs = s.logs.filter(l => l.ev === 'action' && l.act === 'key');
      assert.ok(keyLogs.length > 10 && keyLogs.every(l => l.source === 'laptop' && l.id === id));
      assert.ok(keyLogs.some(l => l.kind === 'char') && keyLogs.some(l => l.kind === 'Enter'));
      assert.ok(!JSON.stringify(s.logs).includes('hello'), 'the text typed is not in the log');
      assert.ok(keyLogs.every(l => l.key === undefined), 'not even a key');
   });

   await check('app keys: they go to the head-ray window, else the last selected one; with no window they go nowhere; a window the tosser owns is never typed into', () => {
      const s = withWindow();
      const first = s.state().windows[0].id;
      s.app.key('a');
      s.run([[1.2]]);                                          // (the guard of that key is over)
      // A second window on wall 1; the head looks at it: that one takes the keys.
      s.head = LOOK.wall1; s.run([[0.2], ...dbl()]);
      const second = s.state().windows[1].id;
      s.app.key('b');
      assert.deepEqual(s.state().windows.map(w => w.text), ['a', 'b']);
      // The head looks at the floor: the last selected one (the second) still takes them.
      s.head = { o: HEAD.o, d: [0, -1, 0] };
      s.run([[0.2]]);
      assert.equal(s.state().selected, second);
      s.app.key('c');
      assert.deepEqual(s.state().windows.map(w => w.text), ['a', 'bc']);
      // The head goes back to the first.
      s.head = HEAD; s.run([[0.2]]);
      s.app.key('d');
      assert.deepEqual(s.state().windows.map(w => w.text), ['ad', 'bc']);
      assert.equal(s.state().selected, first);
      // A window in a fist (a ball) is the tosser's: no key reaches it, whatever the head says.
      s.run([[1.2]]);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'held');
      assert.equal(s.app.key('e'), false);
      assert.equal(s.app.key('Backspace'), false);
      assert.deepEqual(s.state().windows.map(w => w.text), ['ad', 'bc']);
      // No window at all: false, and no error.
      const empty = aligned();
      assert.equal(empty.app.key('a'), false);
      assert.equal(sim().app.key('a'), false, 'not even aligned');
   });

   await check('app keys: a window loaded from the saved room, or set from outside, takes the caret to the end of its text', () => {
      const s = withWindow();
      s.app.key('a'); s.app.key('b'); s.app.key('ArrowLeft');
      const id = s.state().windows[0].id;
      s.app.setText(id, 'new text');
      s.app.key('!');
      assert.equal(typed(s), 'new text!');
      for (let i = 0; i < 6; i++) s.app.key('ArrowLeft');                       // the caret is in the middle of it now
      assert.equal(s.app.snapshot().carets.get(id), 3);
      s.app.load({ v: 1, windows: [{ id, wall: 0, cu: 2, cv: 1.6, w: 1, h: 0.625, text: 'saved text, a long one' }] });
      assert.equal(s.app.snapshot().carets.size, 0, 'a load forgets the carets');
      s.run([[0.2]]);
      s.app.key('?');
      assert.equal(typed(s), 'saved text, a long one?', 'typed at the end, not where the caret of the old text was');
   });

   await check('typing guard: for TYPING_GUARD_S after a laptop key no window gesture starts (a double pinch, a pinch, a fist); after that they do', () => {
      const s = withWindow();
      s.app.key('a');
      assert.equal(s.state().guard, C.TYPING_GUARD_S, 'the guard is on, to start with the next frame');
      const during = makesWindowOnWall1(s);
      assert.equal(s.state().windows.length, 1, 'no window was made');
      assert.ok(during.some(a => a.act === 'typingGuard' && a.type === 'doublePinch'), JSON.stringify(names(during)));
      assert.ok(!names(during).includes('create'));
      assert.ok(s.logs.some(l => l.act === 'typingGuard'), 'and the log says so');
      // The guard is a second long, counted from the first frame after the key; the 1.05 s of that try have used it up.
      assert.equal(s.state().guard, 0, 'over');
      const after = makesWindowOnWall1(s);
      assert.deepEqual(names(after), ['create'], 'the same gesture works now');
      // A pinch on a window does not drag it, and a fist does not fold it, during the guard.
      const w0 = { ...s.state().windows[0] };
      s.app.key('b');
      const dirx = MD([1, 0, 0]), P = toM([2.0, 1.1, 1.0]);
      const drag = [[0.3, { right: { pose: 'pinch', at: P } }]];
      for (let i = 1; i <= 8; i++) drag.push([1 / 30, { right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * 0.1 * i / 8) } }]);
      const dr = s.run([...drag, [0.1, {}]]);
      assert.ok(!names(dr).includes('dragStart'), JSON.stringify(names(dr)));
      assert.equal(s.state().windows[0].cu, w0.cu);
      s.app.key('c');
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'open', 'a fist while typing folds nothing');
      assert.ok(s.logs.some(l => l.act === 'typingGuard' && l.type === 'pinchDown'));
      assert.ok(s.logs.some(l => l.act === 'typingGuard' && l.type === 'fistDown'));
   });

   await check('typing guard: every key starts it afresh; the end of a gesture is never held back (a ball in a fist is still let go, never stuck)', () => {
      const s = withWindow();
      s.app.key('a'); s.run([[0.6]]);
      s.app.key('b'); s.run([[0.6]]);
      assert.ok(s.state().guard > 0, 'a second key 0.6 s after the first starts it again');
      s.run([[0.5]]);
      assert.equal(s.state().guard, 0);
      // A ball in the fist: a key arrives; the fist opens during the guard: the throw still happens, the ball does not stay stuck.
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'held');
      s.app.key('c');                                          // refused for the ball, but the guard starts
      s.run([[0.1, { right: { pose: 'fist', at: FIST_AT } }], [0.3, { right: { pose: 'open', at: FIST_AT } }], [2.0]]);
      const w = s.state().windows[0];
      assert.equal(w.state, 'open', 'the ball came home');
      assert.equal(s.state().held.right, null);
   });

   await check('typing guard: in align mode too: a pinch while typing takes no corner and a double pinch does not end the alignment', () => {
      const s = sim();
      s.app.key('x');
      s.run([[0.3, { left: { pose: 'point', tip: C0m } }], [0.2, { left: { pose: 'point', tip: C0m }, right: { pose: 'pinch', at: RI.at } }], [0.3, { left: { pose: 'point', tip: C0m } }]]);
      assert.equal(s.state().step, 0, 'no corner was taken');
      assert.ok(s.acts.some(a => a.act === 'typingGuard' && a.type === 'pinchDown'));
      s.run([[0.8]]);
      s.run(cornersSteps);
      assert.equal(s.state().step, 2, 'after the guard the corners are taken');
      // Both hands pinching nudge the room (step 2); not within the guard of a key.
      const apart = d => [[0.3, { left: { pose: 'pinch', at: toM([1.6 + d, 1.1, 1.4]) }, right: { pose: 'pinch', at: toM([2.4 + d, 1.1, 1.4]) } }]];
      const slide = () => { const steps = apart(0); for (let i = 1; i <= 10; i++) steps.push([1 / 30, { left: { pose: 'pinch', at: toM([1.6 + 0.02 * i, 1.1, 1.4]) }, right: { pose: 'pinch', at: toM([2.4 + 0.02 * i, 1.1, 1.4]) } }]); steps.push([0.3]); return steps; };
      const pose0 = { ...s.state().pose };
      s.app.key('y');
      s.run(slide());
      assert.deepEqual(s.state().pose, pose0, 'the room did not move while typing');
      s.run([[0.8]]);
      s.run(slide());
      assert.notDeepEqual(s.state().pose, pose0, 'the same slide a second later moves it');
   });

   await check('typing guard (I1): a drag under way stops where it is when a key comes, the hand moves the window no more, and a new drag works after the guard', () => {
      const s = withWindow();
      const w0 = { ...s.state().windows[0] };
      const dirx = MD([1, 0, 0]), P = toM([2.0, 1.1, 1.0]);
      const hand = d => ({ right: { pose: 'pinch', at: P.map((x, k) => x + dirx[k] * d) } });
      const start = [[0.3, hand(0)]];
      for (let i = 1; i <= 10; i++) start.push([1 / 30, hand(0.1 * i / 10)]);
      assert.ok(names(s.run(start)).includes('dragStart'));
      const cu1 = s.state().windows[0].cu;
      assert.ok(cu1 - w0.cu > 0.2, 'the window follows the hand: ' + (cu1 - w0.cu));
      s.app.key('a');
      const rest = [];
      for (let i = 1; i <= 15; i++) rest.push([1 / 30, hand(0.1 + 0.1 * i / 15)]);                  // the hand goes on, still pinching
      rest.push([0.2, hand(0.2)], [0.3, {}]);
      const acts = s.run(rest);
      near(s.state().windows[0].cu, cu1, 1e-12);
      assert.deepEqual(names(acts).filter(n => n.startsWith('drag') || n === 'typingGuard'), ['dragEnd'], 'the drag ended once, at the key');
      assert.equal(acts.find(a => a.act === 'dragEnd').id, w0.id);
      assert.equal(typed(s), 'a', 'and the key went into the window');
      // A pinch after the guard drags again.
      s.run([[1.3]]);
      const again = [[0.3, hand(0)]];
      for (let i = 1; i <= 10; i++) again.push([1 / 30, hand(0.1 * i / 10)]);
      again.push([0.3, {}]);
      s.run(again);
      near(s.state().windows[0].cu - cu1, C.DRAG_GAIN * 0.1, 1e-6);
   });

   await check('typing guard (I1): a two-hand resize under way ends at the key, the window keeps its size, and a new resize works after the guard', () => {
      const s = withWindow();
      const w0 = { ...s.state().windows[0] };
      const dirx = MD([1, 0, 0]), C_ = toM([2.0, 1.1, 1.0]);
      const hands = span => [C_.map((x, k) => x - dirx[k] * span / 2), C_.map((x, k) => x + dirx[k] * span / 2)];
      const both = span => { const [l, r] = hands(span); return { left: { pose: 'pinch', tip: l }, right: { pose: 'pinch', tip: r } }; };
      const start = [[0.3, both(0.4)]];
      for (let i = 1; i <= 8; i++) start.push([1 / 30, both(0.4 - 0.1 * i / 8)]);
      assert.ok(names(s.run(start)).includes('resizeStart'));
      const w1 = s.state().windows[0].w;
      assert.ok(w1 < 0.9 * w0.w, 'it shrank: ' + w1 + ' of ' + w0.w);
      s.app.key('b');
      const rest = [];
      for (let i = 1; i <= 12; i++) rest.push([1 / 30, both(0.3 - 0.1 * i / 12)]);
      rest.push([0.2, both(0.2)], [0.3, {}]);
      const acts = s.run(rest);
      near(s.state().windows[0].w, w1, 1e-12);
      assert.deepEqual(names(acts).filter(n => n.startsWith('resize')), ['resizeEnd'], 'the resize ended once, at the key');
      // After the guard, a new resize works.
      s.run([[1.3]]);
      const again = [[0.3, both(0.4)]];
      for (let i = 1; i <= 8; i++) again.push([1 / 30, both(0.4 - 0.1 * i / 8)]);
      again.push([0.3, {}]);
      s.run(again);
      assert.ok(s.state().windows[0].w < 0.9 * w1, 'smaller again');
   });

   await check('typing guard (I1): a fist opened inside the guard lets the ball go but does not throw it: it flies home, never stuck; without the key the same flick lands on the other wall', () => {
      const fly = key => {
         const s = withWindow();
         s.run([[1.2]]);
         s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
         assert.equal(s.state().windows[0].state, 'held');
         if (key) s.app.key('c');
         const acts = s.run([[0.1, { right: { pose: 'fist', at: FIST_AT } }], ...flick(2.0), [0.2, { right: { pose: 'open', at: FIST_AT.map((x, k) => x + MD([1, 0, 0])[k] * 0.4) } }], [3.0]]);
         return { s, acts, w: s.state().windows[0] };
      };
      const free = fly(false);
      assert.equal(free.w.wall, 1, 'the flick throws it to wall 1');
      assert.ok(free.acts.find(a => a.act === 'throw').v[0] > 2);
      const typing = fly(true);
      const th = typing.acts.find(a => a.act === 'throw');
      assert.ok(th && th.home === true && th.v === undefined && th.speed > C.THROW_MIN_SPEED, 'a fast flick, but not thrown: ' + JSON.stringify(th));
      assert.equal(typing.w.wall, 0, 'the ball came home to its own wall');
      assert.equal(typing.w.state, 'open');
      assert.equal(typing.s.state().held.right, null, 'not stuck in the hand');
      assert.ok(names(typing.acts).includes('returned') && !names(typing.acts).includes('landed'));
      assert.ok(!names(typing.acts).includes('typingGuard'), 'the end of a gesture is not a start: it is not "ignored", it is sent home');
   });

   await check('app wall keys: a touch on a key presses it once; Backspace and Enter edit the selected window, Space types a space, the arrows move the caret', () => {
      const s = withWindow();
      for (const k of 'abc') s.app.key(k);
      s.run([[1.2]]);                                                         // the guard of those keys is over
      const press = name => { const [cu, cv] = keyCentre(s, name); return s.run(touch(0, cu, cv)); };
      let acts = press('Backspace');
      assert.equal(typed(s), 'ab');
      assert.deepEqual(names(acts).filter(n => n === 'wallKey'), ['wallKey']);
      assert.equal(acts.find(a => a.act === 'wallKey').key, 'Backspace');
      press('Space'); assert.equal(typed(s), 'ab ');
      press('Enter'); assert.equal(typed(s), 'ab \n');
      press('ArrowLeft'); press('ArrowLeft'); press('Backspace');
      assert.equal(typed(s), 'a \n', 'the caret was moved by two keys: one before the space');
      press('ArrowRight'); press('ArrowRight'); press('ArrowRight');
      press('Space');
      assert.equal(typed(s), 'a \n ');
      // Staying on a key for a second is still one press.
      const [cu, cv] = keyCentre(s, 'Backspace');
      const held = s.run(touch(0, cu, cv, 0.8));
      assert.equal(names(held).filter(n => n === 'wallKey').length, 1);
      assert.equal(typed(s), 'a \n');
      // The strip keys are drawn where the layout says: a touch beside the strip presses nothing.
      const before = typed(s);
      const [cu2, cv2] = keyCentre(s, 'Close');
      s.run(touch(0, cu2 + C.KEY_SIZE, cv2));
      assert.equal(typed(s), before);
      assert.equal(s.state().windows.length, 1);
   });

   await check('app wall keys: pressing a wall key does not start the typing guard, so keys can follow one another', () => {
      const s = withWindow();
      s.app.setText(s.state().windows[0].id, 'abcdef');
      const [cu, cv] = keyCentre(s, 'Backspace');
      const quick = [];
      for (let i = 0; i < 3; i++) quick.push([0.2, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.2) } }], [0.2, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.005) } }]);
      s.run([[0.3, {}], ...quick, [0.3]]);
      assert.equal(typed(s), 'abc', 'three presses 0.4 s apart: three letters gone');
      assert.equal(s.state().guard, 0);
   });

   await check('app wall keys: the hover and the press show in state().keys; they are not shown while typing', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const [cu, cv] = keyCentre(s, 'Enter');
      s.run([[0.3, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.2) } }]]);
      assert.equal(s.state().keys.hover, null);
      s.run([[0.03, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.04) } }]]);
      let k = s.state().keys;
      assert.deepEqual([k.hover, k.down], ['Enter', null], 'within 5 cm: highlighted, not pressed');
      s.run([[0.1, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.005) } }]]);
      k = s.state().keys;
      assert.deepEqual([k.hover, k.down], ['Enter', 'Enter'], 'on the wall: pressed');
      assert.equal(s.app.snapshot().keys.down, 'Enter', 'the view reads the same');
      s.run([[0.4, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.2) } }]]);
      k = s.state().keys;
      assert.deepEqual([k.hover, k.down], [null, null]);
      // A key typed on the laptop: the hover is not shown (the press would not count).
      s.app.key('a');
      s.run([[0.1, { right: { pose: 'point', tip: tipAt(0, cu, cv, 0.04) } }]]);
      assert.equal(s.state().keys.hover, null);
      // In align mode there is no strip to touch.
      const al = sim();
      assert.equal(al.state().keys.shown, false);
      assert.equal(s.state().keys.shown, true);
   });

   await check('app wall keys: no wall touch counts within TYPING_GUARD_S of a laptop key, and it does after', () => {
      const s = withWindow();
      s.app.setText(s.state().windows[0].id, 'abc');
      s.run([[1.2]]);
      const [cu, cv] = keyCentre(s, 'Backspace');
      s.app.key('x');                                                      // typing: 'abcx'
      s.run([[0.05]]);
      const early = s.run(touch(0, cu, cv, 0.3));                          // 0.3 + 0.3 + 0.3 s later: inside the second
      assert.equal(typed(s), 'abcx', 'the touch was ignored');
      assert.ok(early.some(a => a.act === 'typingGuard' && a.type === 'touchPress'));
      assert.ok(!names(early).includes('wallKey'));
      s.run([[0.5]]);
      s.run(touch(0, cu, cv, 0.3));
      assert.equal(typed(s), 'abc', 'the same touch a second later deletes one letter');
   });

   await check('app wall keys: Close removes the selected window (once, and not one the tosser owns); with none selected it does nothing', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const [cu, cv] = keyCentre(s, 'Close');
      // A ball is not closed: the right fist holds the window, the left hand touches Close.
      const fist = { pose: 'fist', at: FIST_AT };
      s.run([[0.3, { right: fist }], [0.6, { right: fist }]]);
      assert.equal(s.state().windows[0].state, 'held');
      s.run(touch(0, cu, cv, 0.3, 'left').map(([t, o]) => [t, { ...o, right: fist }]));
      assert.equal(s.state().windows.length, 1, 'the ball is still there');
      assert.equal(s.state().windows[0].state, 'held');
      s.run([[0.3, { right: { pose: 'open', at: FIST_AT } }], [HOME_AFTER_DROP]]);       // (it drops, rests, and comes home)
      assert.equal(s.state().windows[0].state, 'open');
      const id = s.state().windows[0].id;
      s.app.key('a'); s.app.key('ArrowLeft');
      s.run([[1.2]]);
      const rev = s.app.revision;
      assert.equal(s.app.snapshot().carets.has(id), true);
      const acts = s.run(touch(0, cu, cv));
      assert.deepEqual(s.state().windows, [], 'the window is gone');
      assert.ok(names(acts).includes('remove') && acts.find(a => a.act === 'remove').id === id);
      assert.equal(s.app.snapshot().carets.has(id), false, 'and so is its caret');
      assert.ok(s.app.revision > rev, 'a change to save');
      assert.equal(s.state().selected, null);
      s.run(touch(0, cu, cv));
      assert.equal(s.state().windows.length, 0);
      assert.equal(s.app.key('a'), false, 'no window to type into');
   });

   await check('app wall keys: a touch held for MOVE_STRIP_S on an empty wall spot moves the strip there, saved in the file\'s keys; earlier or elsewhere it does not', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const was = { ...s.state().keys.place };
      assert.deepEqual(was, DEF_PLACE);
      assert.equal(s.app.toJSON().keys, undefined, 'a strip that was never moved has no place in the file');
      // Wall 1 has no window: hold 0.8 s and go away: nothing.
      s.run(touch(1, 1.5, 1.2, 0.8));
      assert.deepEqual(s.state().keys.place, was);
      // Hold 1.2 s: moved, to the touched point.
      const rev = s.app.revision;
      const acts = s.run(touch(1, 1.5, 1.2, 1.3));
      assert.ok(names(acts).includes('moveKeys'));
      const place = s.state().keys.place;
      assert.equal(place.wall, 1);
      near(place.cu, 1.5, 1e-6); near(place.cv, 1.2, 1e-6);
      assert.equal(names(acts).filter(n => n === 'moveKeys').length, 1, 'once for a touch, however long');
      assert.ok(s.app.revision > rev, 'a change to save');
      assert.deepEqual(s.app.toJSON().keys, place, 'the place is in the save file');
      assert.equal(s.app.toJSON().v, 1);
      // The keys are there now, and not where they were.
      const [cu, cv] = keyCentre(s, 'Space');
      s.app.setText(s.state().windows[0].id, 'ab');
      s.run(touch(1, cu, cv));
      assert.equal(typed(s), 'ab ');
      const [ou, ov] = [DEF_PLACE.cu, DEF_PLACE.cv];
      s.run(touch(0, ou, ov));
      assert.equal(typed(s), 'ab ', 'the old place is a plain wall now');
      // A hold on a window, on a key, or that wanders more than HOLD_MOVE: no move.
      const here = { ...s.state().keys.place };
      s.run(touch(0, 3.0, 2.2, 1.5));                                       // on the window (wall 0, up to cu 3.33, cv 2.43)
      s.run(touch(1, cu, cv, 1.5));                                         // on a key of the strip
      const k0 = s.state().keys.keys;
      s.run(touch(1, (k0[0].cu + k0[1].cu) / 2, k0[0].cv, 1.5));            // in a gap between two keys: still the strip's plate
      assert.deepEqual(s.state().keys.place, here);
      const wander = [[0.3, { right: { pose: 'point', tip: tipAt(2, 1.0, 1.2, 0.2) } }]];
      for (let i = 0; i <= 80; i++) wander.push([1 / 30, { right: { pose: 'point', tip: tipAt(2, 1.0 + i * 0.01, 1.2, 0.005) } }]);    // 1 cm a frame for 2.7 s: a slide
      wander.push([0.3, { right: { pose: 'point', tip: tipAt(2, 1.8, 1.2, 0.2) } }]);
      s.run(wander);
      assert.deepEqual(s.state().keys.place, here, 'a finger that slides is not holding');
   });

   await check('app wall keys: the strip is kept inside its wall (a hold near a corner puts it as near as it fits), and the saved place comes back with the room', () => {
      const s = withWindow();
      s.run([[1.2]]);
      s.run(touch(1, 0.05, 0.05, 1.3));
      const p = s.state().keys.place;
      const w = K.keyStrip(CFG).size();
      assert.equal(p.wall, 1);
      near(p.cu, C.MARGIN + w.w / 2, 1e-9);
      near(p.cv, C.MARGIN + w.h / 2, 1e-9);
      // Save, then a fresh scene loads it: the strip is there.
      const file = JSON.parse(JSON.stringify(s.app.toJSON()));
      assert.deepEqual(file.keys, p);
      const t = aligned();
      t.app.load(file);
      assert.deepEqual(t.state().keys.place, p);
      // A saved place off the wall (a smaller room) is brought inside for drawing and touching; the file keeps what it had.
      const odd = { ...file, keys: { wall: 1, cu: rw[1].w - 0.01, cv: rw[1].h - 0.01 } };
      t.app.load(odd);
      const q = t.state().keys.place;
      assert.ok(q.cu <= rw[1].w - C.MARGIN - w.w / 2 + 1e-9 && q.cv <= rw[1].h - C.MARGIN - w.h / 2 + 1e-9, JSON.stringify(q));
      assert.deepEqual(t.app.toJSON().keys, odd.keys, 'what was saved is not changed by looking at it');
      // A file without keys: the default.
      t.app.load({ ...file, keys: undefined });
      assert.deepEqual(t.state().keys.place, DEF_PLACE);
      assert.equal(t.app.toJSON().keys, undefined);
   });

   await check('app wall keys: a hold during the typing guard, or one that a key interrupts, moves nothing; a hold that began before a key does not finish after it', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const was = { ...s.state().keys.place };
      s.app.key('a');
      s.run(touch(1, 1.5, 1.2, 0.6));                                       // a press inside the guard never starts a hold ...
      s.run([[0.6, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.005) } }]]);   // ... and one that began later is a different touch
      assert.deepEqual(s.state().keys.place, was);
      // A hold that is under way when a key comes is cancelled.
      s.run([[1.2]]);
      const run = [[0.3, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.2) } }], [0.5, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.005) } }]];
      s.run(run);
      s.app.key('b');
      s.run([[1.5, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.005) } }], [0.3, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.2) } }]]);
      assert.deepEqual(s.state().keys.place, was);
   });

   await check('app keys: a lost hand ends a hold, and going back to align mode puts the hold and the hover away', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const was = { ...s.state().keys.place };
      const on = { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.005) } };
      // 0.6 s of a hold, the hand is lost, and comes back on the wall (with no approach: no new touch) for 1.5 s: the 0.6 s are not kept.
      s.run([[0.3, { right: { pose: 'point', tip: tipAt(1, 1.5, 1.2, 0.2) } }], [0.6, on], [0.2, { right: null }], [1.5, on], [0.3]]);
      assert.deepEqual(s.state().keys.place, was, 'a hand that was lost holds nothing');
      // Both fists, raised, for REALIGN_S: align mode; the strip is not shown there.
      s.run([[C.REALIGN_S + 0.3, { left: { pose: 'fist', at: FACE_L }, right: { pose: 'fist', at: FACE_R } }]]);
      assert.equal(s.state().mode, 'align');
      assert.equal(s.state().keys.shown, false);
      assert.equal(s.app.snapshot().keys.shown, false);
      assert.equal(s.state().keys.hover, null);
   });

   // ---- the first headset session (HW11 fix round 1): untracked hands, the double pinch, a pinch near the first corner, relaxed hands ----

   const COLLAPSED = { pose: 'collapsed' };                       // a hand that is not tracked: every joint at the default point
   const dist3m = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
   const gestureLogs = s => s.logs.filter(l => l.ev === 'gesture').map(l => l.type);
   const WALK = 'Walk to the RIGHT corner of the same wall first.';

   await check('app align: hands that are not tracked (all their joints at one point) are no fist, no pinch, no corner; two of them never restart the alignment, raised or not', () => {
      // The author's log: both hands at [0, 1.68, 0.5] gave fistDown, fistDown and, a second later, alignRestart.
      const s = sim();
      s.run(cornersSteps.slice(0, 3));
      assert.equal(s.state().step, 1);
      const was = s.logs.length;
      s.run([[C.REALIGN_S + 2, { left: { pose: 'collapsed', at: [0, 1.681, 0.5] }, right: { pose: 'collapsed', at: [0, 1.688, 0.5] } }]]);
      s.run([[C.REALIGN_S + 2, { left: { pose: 'collapsed', at: FACE_L }, right: { pose: 'collapsed', at: FACE_R } }]]);        // even at the face
      s.run([[C.REALIGN_S + 2, { left: { pose: 'collapsed', at: FACE_L, jitter: 0.004 }, right: { pose: 'collapsed', at: FACE_R, jitter: 0.004 } }]]);
      assert.equal(s.state().step, 1, 'the first corner is kept');
      assert.deepEqual(s.logs.slice(was), [], 'no gesture, no action: nothing happened');
      assert.ok(!s.acts.some(a => a.act === 'alignRestart'));
      // A collapsed hand beside a real one: the real hand's pinch has no corner to take (the hand that should point is not tracked).
      const t = sim();
      t.run([[0.4, { left: COLLAPSED }], [0.3, { left: COLLAPSED, right: pinchR }], [0.3, { left: COLLAPSED }]]);
      assert.equal(t.state().step, 0);
      assert.ok(!t.acts.some(a => a.act === 'cornerTaken'));
      assert.deepEqual(t.acts.filter(a => a.act === 'cornerRefused').map(a => a.reason), ['the other hand is not tracked']);
      // The second corner from a hand that is not tracked is not taken either (no "dist" from the default point).
      const u = sim();
      u.run(cornersSteps.slice(0, 3));
      u.run([[0.4, { left: { pose: 'collapsed', at: [0, 1.688, 0.5] } }], [0.3, { left: { pose: 'collapsed', at: [0, 1.688, 0.5] }, right: pinchR }]]);
      assert.equal(u.state().step, 1);
      assert.deepEqual(u.acts.filter(a => a.act === 'cornerRefused').map(a => [a.reason, a.dist, a.at]), [['the other hand is not tracked', undefined, undefined]]);
      // A collapsed right hand cannot pinch: the left hand's corner is not taken from it either.
      const v = sim();
      v.run([[0.4, { left: { pose: 'point', tip: C0m }, right: COLLAPSED }], [0.4, { left: { pose: 'point', tip: C0m }, right: COLLAPSED }]]);
      assert.equal(v.state().step, 0);
      assert.deepEqual(v.logs, [], 'a hand that is not tracked does nothing');
   });

   await check('app use: untracked hands do nothing (no fold, no restart), and a hand holding a ball that collapses is a lost hand', () => {
      const s = aligned();
      s.run(dbl());
      s.run([[C.REALIGN_S + 2, { left: { pose: 'collapsed', at: FACE_L }, right: { pose: 'collapsed', at: FACE_R } }]]);
      assert.equal(s.state().mode, 'use');
      assert.equal(s.state().windows[0].state, 'open');
      assert.ok(!s.acts.some(a => a.act === 'fold' || a.act === 'alignMode'));
      // A fist holds the ball; the hand then collapses: it is lost (the ball waits for it), not a fist that goes on.
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'held');
      s.run([[0.5, { right: { pose: 'collapsed', at: FIST_AT } }]]);
      assert.ok(s.acts.some(a => a.act === 'lost'), 'the hand was lost with the ball in it');
      assert.equal(s.state().held.right, null);
   });

   await check('app use: a double pinch makes its window when the second pinch BEGINS, not when it is let go; the second pinch then drags nothing', () => {
      const s = aligned();
      assert.equal(s.state().windows.length, 0);
      const acts = s.run([[0.15, { right: pinchR }], [0.15, {}], [0.2, { right: pinchR }]]);          // the second pinch is still held
      assert.deepEqual(names(acts).filter(n => n === 'create'), ['create'], 'the window is there while the fingers are still together');
      assert.equal(s.state().windows.length, 1);
      s.run([[0.3, {}]]);
      assert.equal(s.state().windows.length, 1);
      // The second pinch of a double pinch on a window restores it, and if the hand moves while it is held the window does not follow.
      const w = { ...s.state().windows[0] };
      const dirx = MD([1, 0, 0]);
      const moving = [];
      for (let i = 1; i <= 10; i++) moving.push([1 / 30, { right: { pose: 'pinch', at: RI.at.map((x, k) => x + dirx[k] * 0.15 * i / 10) } }]);
      const more = s.run([[0.15, { right: pinchR }], [0.15, {}], [0.15, { right: pinchR }], ...moving, [0.3, {}]]);
      assert.ok(names(more).includes('restore'), 'a double pinch on the window');
      assert.ok(!names(more).includes('dragStart') && !names(more).includes('dragEnd'), 'and no drag');
      const w2 = s.state().windows[0];
      assert.deepEqual([w2.wall, w2.cu, w2.cv], [w.wall, w.cu, w.cv]);
      // A pinch that is held and dragged on its own still drags the window (the double pinch did not take the drag away).
      const drag = [[0.3, { right: pinchR }]];
      for (let i = 1; i <= 10; i++) drag.push([1 / 30, { right: { pose: 'pinch', at: RI.at.map((x, k) => x + dirx[k] * 0.1 * i / 10) } }]);
      const dragged = s.run([...drag, [0.3, {}]]);
      assert.ok(names(dragged).includes('dragStart'), 'a pinch-hold-drag drags');
      assert.ok(!names(dragged).includes('create') && !names(dragged).includes('restore'), 'and is no double pinch');
      assert.notEqual(s.state().windows[0].cu, w2.cu);
    });

   await check('app align: a double pinch that began DOUBLE_S after the corner pinch ends align mode at once; one that pairs with the corner pinch itself does not', () => {
      const corner2 = () => { const s = sim(); s.run(cornersSteps.slice(0, 5)); assert.equal(s.state().step, 2); return s; };
      // The first pinch of the double begins 0.85 s after the corner pinch did (more than DOUBLE_S = 0.8 s): not the corner pinch's pair.
      const s = corner2();
      s.run([[0.65, { left: { pose: 'point', tip: C1m } }], [0.15, { left: { pose: 'point', tip: C1m }, right: pinchR }], [0.15, { left: { pose: 'point', tip: C1m } }],
             [0.15, { left: { pose: 'point', tip: C1m }, right: pinchR }], [0.3, { left: { pose: 'point', tip: C1m } }]]);
      assert.equal(s.state().mode, 'use', 'finished by a double pinch 1.2 s after the corner');
      // The second pinch 0.4 s after the corner pinch pairs with it: that is the corner's own, nothing ends.
      const q = corner2();
      q.run([[0.3, { left: { pose: 'point', tip: C1m } }], [0.15, { left: { pose: 'point', tip: C1m }, right: pinchR }], [0.6, { left: { pose: 'point', tip: C1m } }]]);
      assert.equal(q.state().mode, 'align');
    });

   await check('app align: a pinch with the corner hand less than CORNER_MIN_MOVE from the first corner is no corner attempt: no refusal, no flash, the panel says to walk for WALK_HINT_S; 1 m or more that misses the wall length is still refused', () => {
      assert.equal(C.CORNER_MIN_MOVE, 1.0);
      assert.equal(C.WALK_HINT_S, 2.0);
      const hintOf = s => { const sn = s.app.snapshot(); return HT.alignHint({ step: sn.step, refusal: sn.refusal, flash: sn.flash, walk: sn.walkHint }, C); };
      const s = sim();
      s.run(cornersSteps.slice(0, 3));
      assert.equal(s.state().step, 1);
      assert.equal(s.app.snapshot().walkHint, false, 'nothing to say before an attempt');
      assert.equal(hintOf(s).lines.join(' '), 'Now its RIGHT corner.');
      const rev = s.app.revision;
      // The author's attempts to finish, with the corner hand still at the first corner, and a pinch up to 0.99 m from it.
      for (const d of [0.014, 0.038, 0.041, 0.5, 0.99]) {
         const acts = s.run(cornerSteps(toM([d, 1.2, 0])).slice(0, 2));
         assert.ok(!acts.some(a => a.act === 'cornerRefused' || a.act === 'cornerTaken'), `${d} m: no refusal, no corner`);
         assert.equal(flashOf(s), false, `${d} m: no red flash`);
         assert.equal(s.app.snapshot().walkHint, true, `${d} m: the walk hint`);
         assert.equal(hintOf(s).lines.join(' '), WALK);
         assert.equal(hintOf(s).red, false);
         assert.equal(s.state().step, 1);
         nearVec(s.state().corners[0], C0m, 1e-9);
         assert.equal(s.state().corners[1], null);
      }
      assert.equal(s.app.revision, rev, 'nothing to save');
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'cornerTooNear'), 'the log says that the pinch was too near the first corner');
      assert.ok(!s.logs.some(l => l.act === 'cornerRefused'));
      // The hint lasts WALK_HINT_S from the last attempt (the panel is repainted by it), then the normal text is back.
      s.run([[C.WALK_HINT_S - 0.3, {}]]);
      assert.equal(s.app.snapshot().walkHint, true);
      s.run([[0.5, {}]]);
      assert.equal(s.app.snapshot().walkHint, false);
      assert.equal(hintOf(s).lines.join(' '), 'Now its RIGHT corner.');
      // The floor plan decides, not the height: a tip 0.8 m along the wall and a metre above the corner is still near.
      s.run(cornerSteps(toM([0.8, 2.2, 0])).slice(0, 2));
      assert.equal(s.app.snapshot().walkHint, true);
      // 1 m or more from the first corner that is not the wall's length: refused, red, as before (and the hint is gone at once).
      for (const d of [1.01, 2.0, RL + 0.4]) {
         const t = sim();
         t.run(cornersSteps.slice(0, 3));
         t.run(cornerSteps(toM([0.5, 1.2, 0])).slice(0, 2));          // a near pinch first: the hint is up ...
         assert.equal(t.app.snapshot().walkHint, true);
         const acts = t.run(cornerSteps(toM([d, 1.2, 0])).slice(0, 2));   // ... and the next attempt, far enough, is judged as a corner
         const refused = acts.filter(a => a.act === 'cornerRefused');
         assert.equal(refused.length, 1, `${d} m: refused`);
         assert.equal(refused[0].reason, 'distance');
         assert.equal(flashOf(t), true, `${d} m: red`);
         assert.equal(t.app.snapshot().walkHint, false, `${d} m: no walk hint over a refusal`);
         assert.ok(/Not the wall's length/.test(HT.alignHint({ step: 1, refusal: t.app.snapshot().refusal, flash: true, walk: t.app.snapshot().walkHint }, C).lines.join(' ')));
      }
      // The right corner (the wall's length away) is taken, and the hint never comes back after it (nor after a start over).
      const u = sim();
      u.run(cornersSteps.slice(0, 3));
      u.run(cornerSteps(toM([0.3, 1.2, 0])).slice(0, 2));
      assert.equal(u.app.snapshot().walkHint, true);
      u.run(cornerSteps(C1m));
      assert.equal(u.state().step, 2);
      assert.equal(u.app.snapshot().walkHint, false);
      assert.equal(HT.alignHint({ step: 2, walk: true }, C).lines.join(' '), 'Pinch both hands and move to fine-tune. Double pinch to finish.', 'the hint is for the right-corner step only');
      assert.equal(HT.alignHint({ step: 1, walk: true, refusal: { dist: 2.1, expected: 3.93 }, flash: true }, C).lines.join(' '), WALK, 'it takes the place of a refusal\'s text too');
      assert.ok(HT.alignHint({ step: 1, walk: true }, C).lines.length <= C.HINT_LINES && HT.alignHint({ step: 1, walk: true }, C).lines.every(l => l.length <= C.HINT_COLS));
      const w = sim();
      w.run(cornersSteps.slice(0, 3));
      w.run(cornerSteps(toM([0.3, 1.2, 0])).slice(0, 2));
      w.run([[C.REALIGN_S + 0.3, { left: { pose: 'fist', at: FACE_L }, right: { pose: 'fist', at: FACE_R } }]]);
      assert.equal(w.state().step, 0);
      assert.equal(w.app.snapshot().walkHint, false, 'a start over clears it');
    });

   // Hands in front of the face, for the checks that follow. `rest` is the other hand.
   const raised = (pose, o = {}) => ({ left: { pose, ...o, at: FACE_L }, right: { pose, ...o, at: FACE_R } });
   const strict = raised('fist');
   const firm = raised('open', { curls: curlsFor(0.063) });         // a fist (0.063 m is under FIST_R) but not a strict one (FIST_STRICT_R is 0.06 m)
   const relaxed = raised('open', { curls: curlsFor(0.07) });       // a relaxed hand (the author's measured 0.064-0.078 m)

   await check('app align: the start over is deliberate: relaxed hands, fists that are not strict, fists at the waist or too far from the face, or no head never restart it; two strict fists at the face do, after REALIGN_S', () => {
      // The test positions mean what they say: the palms are near the face and above head height - 0.35 m, the fists are strict.
      const J = hand('fist', { at: FACE_L }).joints, head = HEAD.o;
      assert.ok(dist3(palmOf(J), head) < C.REALIGN_FACE_R && palmOf(J)[1] > head[1] - C.REALIGN_BELOW_HEAD);
      assert.equal(C.FIST_STRICT_R, 0.06);
      assert.equal(C.REALIGN_FACE_R, 0.45);
      assert.equal(C.REALIGN_BELOW_HEAD, 0.35);
      const restarted = (hands, { head: hd, hold = C.REALIGN_S + 1.5 } = {}) => {
         const s = sim();
         s.run(cornersSteps.slice(0, 3));
         s.run([[hold, hd === undefined ? hands : { ...hands, head: hd }]]);
         return { s, n: s.acts.filter(a => a.act === 'alignRestart').length };
      };
      // The author's session: relaxed hands (fistDown at 0.078 and 0.064) wiped a finished alignment.
      const a = restarted(relaxed);
      assert.deepEqual([a.n, a.s.state().step], [0, 1]);
      assert.ok(!gestureLogs(a.s).includes('fistDown'), 'a relaxed hand is not even a fist');
      for (const reach of [0.064, 0.078]) assert.equal(restarted(raised('open', { curls: curlsFor(reach) })).n, 0, `reach ${reach}`);
      // A fist that is not strict (0.06 m) held in front of the face for a long time: still no restart.
      assert.equal(restarted(firm, { hold: 4 }).n, 0, 'not strict');
      // A strict fist in one hand and a firm one in the other.
      assert.equal(restarted({ left: strict.left, right: firm.right }, { hold: 4 }).n, 0);
      // Two strict fists held low (at the waist), too far from the face, or just under head height - 0.35 m although near.
      const waist = { left: { pose: 'fist', at: toM([EYE[0] - 0.12, 0.95, 1.7]) }, right: { pose: 'fist', at: toM([EYE[0] + 0.12, 0.95, 1.7]) } };
      assert.equal(restarted(waist, { hold: 4 }).n, 0, 'at the waist');
      const lowNear = { left: { pose: 'fist', at: toM([EYE[0] - 0.08, 1.22, 1.9]) }, right: { pose: 'fist', at: toM([EYE[0] + 0.08, 1.22, 1.9]) } };
      const lowJ = hand('fist', lowNear.left).joints;
      assert.ok(dist3(palmOf(lowJ), head) < C.REALIGN_FACE_R && palmOf(lowJ)[1] < head[1] - C.REALIGN_BELOW_HEAD, 'low but near');
      assert.equal(restarted(lowNear, { hold: 4 }).n, 0, 'near but more than 0.35 m under the head');
      const highFar = { left: { pose: 'fist', at: toM([EYE[0] - 0.12, 1.5, 1.3]) }, right: { pose: 'fist', at: toM([EYE[0] + 0.12, 1.5, 1.3]) } };
      const farJ = hand('fist', highFar.left).joints;
      assert.ok(dist3(palmOf(farJ), head) > C.REALIGN_FACE_R && palmOf(farJ)[1] > head[1] - C.REALIGN_BELOW_HEAD, 'high but far');
      assert.equal(restarted(highFar, { hold: 4 }).n, 0, 'at head height but 0.7 m out');
      // One raised fist is not enough, and with no head there is no face to be in front of.
      assert.equal(restarted({ left: strict.left, right: { pose: 'open', at: FACE_R } }, { hold: 4 }).n, 0, 'one fist');
      assert.equal(restarted(strict, { head: null, hold: 4 }).n, 0, 'no head');
      // Held for a shorter time, or interrupted: the time starts over.
      assert.equal(restarted(strict, { hold: C.REALIGN_S - 0.3 }).n, 0, 'too short');
      const interrupted = sim();
      interrupted.run(cornersSteps.slice(0, 3));
      interrupted.run([[C.REALIGN_S - 0.4, strict], [0.3, raised('open')], [C.REALIGN_S - 0.4, strict], [0.3, {}]]);
      assert.equal(interrupted.acts.filter(a => a.act === 'alignRestart').length, 0, 'two shorter holds are no long one');
      assert.equal(interrupted.state().step, 1);
      // And two strict fists raised in front of the face, held REALIGN_S: the corners start over, once.
      const b = restarted(strict, { hold: C.REALIGN_S + 0.3 });
      assert.equal(b.n, 1);
      assert.deepEqual([b.s.state().mode, b.s.state().step], ['align', 0]);
      assert.equal(restarted(strict, { hold: C.REALIGN_S + 2.5 }).n, 1, 'once, however long they are held');
      // A little looser (0.05 m) is still strict: the strict limit is 0.06.
      assert.equal(restarted(raised('open', { curls: curlsFor(0.05) })).n, 1);
    });

   await check('app use: relaxed hands never fold a window or restart; strict fists at the waist do not restart; two strict fists raised in front of the face do; a held strict fist still folds a window', () => {
      const s = aligned();
      s.run(dbl());
      assert.equal(s.state().windows.length, 1);
      // Relaxed hands in front of the face for 5 s, under the window ray: nothing.
      s.run([[5, relaxed]]);
      assert.deepEqual([s.state().mode, s.state().windows[0].state], ['use', 'open']);
      assert.ok(!s.acts.some(a => a.act === 'fold' || a.act === 'alignMode'));
      assert.ok(!gestureLogs(s).includes('fistDown'));
      s.run([[1, {}]]);
      // Strict fists at the waist (the window folds into the first, which is as before), held long: no align mode.
      const waist = { left: { pose: 'fist', at: toM([EYE[0] - 0.12, 0.95, 1.7]) }, right: { pose: 'fist', at: toM([EYE[0] + 0.12, 0.95, 1.7]) } };
      s.run([[C.REALIGN_S + 2, waist]]);
      assert.equal(s.state().mode, 'use');
      assert.ok(!s.acts.some(a => a.act === 'alignMode'));
      s.run([[C.FLY_S + C.UNFOLD_S + 2, {}]]);
      // Two strict fists raised in front of the face for REALIGN_S: align mode (the ball, if any, goes home).
      s.run([[C.REALIGN_S - 0.3, strict], [0.4, {}]]);
      assert.equal(s.state().mode, 'use', 'a shorter hold is nothing');
      s.run([[C.FLY_S + C.UNFOLD_S + 2, {}]]);
      s.run([[C.REALIGN_S + 0.3, strict]]);
      assert.equal(s.state().mode, 'align');
      assert.equal(s.acts.filter(a => a.act === 'alignMode').length, 1);
      // A strict fist (reach 0.036 m) held on the window under the head ray still folds it.
      const t = aligned();
      t.run(dbl());
      assert.ok(reachOf(hand('fist').joints) < C.FIST_STRICT_R);
      t.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [C.FIST_MIN_S + 0.4, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(t.state().windows[0].state, 'held');
      assert.ok(t.acts.some(a => a.act === 'fold'));
      // A firm fist (0.06 m) folds as well; a relaxed hand (0.07 m) does not.
      const u = aligned();
      u.run(dbl());
      u.run([[0.3, { right: { pose: 'open', curls: curlsFor(0.06), at: FIST_AT } }], [C.FIST_MIN_S + 0.4, { right: { pose: 'open', curls: curlsFor(0.06), at: FIST_AT } }]]);
      assert.equal(u.state().windows[0].state, 'held', 'a firm fist folds');
      const v = aligned();
      v.run(dbl());
      v.run([[0.3, { right: { pose: 'open', curls: curlsFor(0.07), at: FIST_AT } }], [2, { right: { pose: 'open', curls: curlsFor(0.07), at: FIST_AT } }]]);
      assert.deepEqual([v.state().windows[0].state, v.acts.some(a => a.act === 'fold')], ['open', false], 'a relaxed hand does not');
    });

   await check('hints: the note of the align panel tells how to start over (raise both fists in front of the face for REALIGN_S seconds) from the first corner on', () => {
      const h1 = HT.alignHint({ step: 1 }, C), h2 = HT.alignHint({ step: 2 }, C);
      assert.equal(h1.note, 'Raise both fists in front of your face for 1.5 s to start over.');
      assert.equal(h2.note, h1.note);
      assert.equal(HT.alignHint({ step: 0 }, C).note, '', 'nothing to start over at the first step');
      assert.equal(HT.alignHint({ step: 1 }, { ...C, REALIGN_S: 2 }).note, 'Raise both fists in front of your face for 2 s to start over.', 'the number is the config\'s');
    });

   // ---- the second headset session (HW11 fix round 2): the cursor always lands on a wall, the empty room says what to do, the head ray is logged ----

   const looks = s => s.logs.filter(l => l.ev === 'action' && l.act === 'look');
   const is3 = x => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-6;     // a number rounded to the millimetre
   const entryOf = (s, act, from = 0) => s.logs.slice(from).find(l => l.ev === 'action' && l.act === act);

   await check('config: the dot is 1 degree across, and the look line comes every LOOK_LOG_S = 3 s', () => {
      assert.equal(C.CURSOR_DEG, 1.0);
      assert.equal(C.LOOK_LOG_S, 3);
      assert.ok(C.USE_REFUSAL_S > C.REFUSE_FLASH_S, 'the reason of a refused window stays longer than the red flash (long enough to read)');
   });

   await check('hints: the use-mode panel of an empty room says where to look, what to pinch and how to align again, in the words of the plan', () => {
      const h = HT.useHint({}, C);
      assert.equal(h.tag, 'WALLS');
      assert.deepEqual(h.lines, ['Look at a wall: the yellow dot shows where.', 'Double-pinch (two quick pinches) to open a window.']);
      assert.equal(h.note, 'Both fists raised before your face 1.5 s: align again.');
      assert.deepEqual([h.warn, h.red, h.refusal], ['', false, '']);
      assert.ok(h.lines.length <= C.HINT_LINES && h.lines.every(l => l.length <= C.HINT_COLS), 'fits the panel');
      assert.equal(HT.useHint({}, { ...C, REALIGN_S: 2 }).note, 'Both fists raised before your face 2 s: align again.', 'the seconds are the config\'s');
      assert.equal(HT.useHint({ notSaving: true }, C).warn, 'Not saving');
      assert.equal(HT.useHint(undefined, C).tag, 'WALLS', 'no argument is still a panel');
   });

   await check('hints: a refused window puts its reason in the place of the first line and goes red; every reason of app.js has words', () => {
      const words = { 'no wall': 'No wall under your gaze.', max: 'Four windows at most.' };
      for (const [reason, text] of Object.entries(words)) {
         const h = HT.useHint({ reason, flash: true }, C);
         assert.equal(h.red, true);
         assert.equal(h.refusal, text);
         assert.deepEqual(h.lines, [text, 'Double-pinch (two quick pinches) to open a window.']);
      }
      for (const reason of ['no wall', 'no size', 'max', 'bad', 'something else', undefined]) {
         const h = HT.useHint({ reason, flash: false }, C);
         assert.equal(h.red, false, 'red is the flash\'s, not the reason\'s');
         if (reason === undefined) assert.equal(h.refusal, '');
         else assert.ok(h.refusal.length > 3 && h.lines[0] === h.refusal && h.lines.length <= C.HINT_LINES && h.lines.every(l => l.length <= C.HINT_COLS), `${reason}: ${h.refusal}`);
      }
      assert.equal(HT.useHint({ reason: 'max' }, { ...C, MAX_WINDOWS: 3 }).refusal, 'Three windows at most.', 'the number is the config\'s');
      assert.notEqual(HT.useHint({ reason: 'no size' }, C).refusal, HT.useHint({ reason: 'no wall' }, C).refusal);
   });

   await check('app use: the cursor lands on the wall even when the head ray leaves over the ceiling or into the floor (clamped), and is a real hit otherwise', () => {
      const s = aligned();
      s.run([[0.2, {}]]);
      assert.ok(!('clamped' in s.app.snapshot().cursor), 'a real hit has no flag');
      assert.equal(s.state().cursor.clamped, false);
      // Looking up at the author's own hand: the ray passes over the 2.65 m top of the anchor wall.
      s.run([[0.2, { head: { o: HEAD.o, d: MD([0, 1, -1]) } }]]);
      let c = s.app.snapshot().cursor;
      assert.ok(c, 'a cursor');
      assert.equal(c.clamped, true);
      assert.equal(c.wall.id, 0);
      near(c.cu, RL / 2, 1e-6); near(c.cv, C.ROOM.height, 1e-9);
      near(c.point[1], C.ROOM.height, 1e-9);
      near(c.dist, Math.hypot(2, C.ROOM.height - 1.6), 1e-6);
      assert.deepEqual([s.state().cursor.wall, s.state().cursor.clamped], [0, true]);
      // Down into the floor: the foot of the wall.
      s.run([[0.2, { head: { o: HEAD.o, d: MD([0.3, -1, -1]) } }]]);
      c = s.app.snapshot().cursor;
      assert.equal(c.clamped, true);
      near(c.cv, 0, 1e-9); near(c.cu, RL / 2 + 0.6, 1e-6);
      // Straight up has no floor-plan direction: no cursor (and no error); no head: none.
      s.run([[0.1, { head: { o: HEAD.o, d: [0, 1, 0] } }]]);
      assert.equal(s.app.snapshot().cursor, null);
      s.run([[0.1, { head: null }]]);
      assert.equal(s.app.snapshot().cursor, null);
      s.run([[0.1, { head: HEAD }]]);
      assert.ok(s.app.snapshot().cursor && !s.app.snapshot().cursor.clamped, 'and back to a real hit');
   });

   await check('app use: a double pinch made while looking over the ceiling (the author\'s refusal) opens a window at the top of that wall; looking into the floor, at its foot', () => {
      const s = aligned();
      s.head = { o: HEAD.o, d: MD([0, 1, -1]) };
      const acts = s.run([[0.2], ...dbl()]);
      assert.deepEqual(names(acts), ['create'], JSON.stringify(acts.map(a => [a.act, a.reason])));
      let w = s.state().windows[0];
      assert.equal(w.wall, 0);
      near(w.cu, RL / 2, 1e-6);
      assert.ok(w.cv + w.h / 2 <= C.ROOM.height - C.MARGIN + 1e-9 && w.cv + w.h / 2 > C.ROOM.height - C.MARGIN - 1e-6, 'its top is at the top margin of the wall');
      near(w.w, expectedRect(null, { dist: Math.hypot(2, C.ROOM.height - 1.6) }).w, 1e-6, 'the size is the standard one at the distance of the clamped hit');
      assert.equal(s.state().selected, w.id);
      const t = aligned();
      t.head = { o: HEAD.o, d: MD([0, -1, -1]) };
      assert.deepEqual(names(t.run([[0.2], ...dbl()])), ['create']);
      w = t.state().windows[0];
      assert.ok(w.cv - w.h / 2 >= C.MARGIN - 1e-9 && w.cv - w.h / 2 < C.MARGIN + 1e-6, 'its foot is at the bottom margin of the wall');
      // Straight up still refuses: there is no wall to look at.
      const u = aligned();
      u.head = { o: HEAD.o, d: [0, 1, 0] };
      assert.deepEqual(u.run([[0.2], ...dbl()]).map(a => a.reason), ['no wall']);
   });

   await check('app use: every double pinch outcome (create, restore, createRefused) logs the head ray in the room frame and the cursor, rounded to the millimetre', () => {
      const s = aligned();
      s.run([[0.3, {}]]);
      let from = s.logs.length;
      s.run(dbl());
      const create = entryOf(s, 'create', from);
      assert.ok(create, 'create');
      assert.deepEqual(Object.keys(create.head).sort(), ['d', 'o']);
      nearVec(create.head.o, EYE, 1e-3); nearVec(create.head.d, [0, 0, -1], 1e-3);
      assert.ok([...create.head.o, ...create.head.d, create.cursor.cu, create.cursor.cv].every(is3), 'rounded to 3 decimals');
      assert.deepEqual(create.cursor, { wall: 0, cu: Math.round(RL / 2 * 1000) / 1000, cv: 1.6, clamped: false });
      // The standard state on that window, from a head that turned a little to the right.
      s.head = { o: HEAD.o, d: MD([0.2, 0, -1]) };
      from = s.logs.length;
      s.run([[0.2], ...dbl()]);
      const restore = entryOf(s, 'restore', from);
      assert.ok(restore, 'restore');
      nearVec(restore.head.d, [0.196, 0, -0.98], 2e-3);
      assert.deepEqual([restore.cursor.wall, restore.cursor.clamped], [0, false]);
      near(restore.cursor.cu, RL / 2 + 0.4, 1e-3);
      // A refusal with no wall (straight up): the head is there, the cursor is null.
      s.head = { o: HEAD.o, d: [0, 1, 0] };
      from = s.logs.length;
      s.run([[0.2], ...dbl()]);
      let refused = entryOf(s, 'createRefused', from);
      assert.equal(refused.reason, 'no wall');
      assert.deepEqual(refused.head.d, [0, 1, 0]);
      assert.equal(refused.cursor, null);
      // No head at all: both null.
      s.head = null;
      from = s.logs.length;
      s.run([[0.2], ...dbl()]);
      refused = entryOf(s, 'createRefused', from);
      assert.deepEqual([refused.reason, refused.head, refused.cursor], ['no wall', null, null]);
      // Looking over the ceiling: the cursor says clamped.
      const t = aligned();
      t.head = { o: HEAD.o, d: MD([0, 1, -1]) };
      from = t.logs.length;
      t.run([[0.2], ...dbl()]);
      const up = entryOf(t, 'create', from);
      assert.deepEqual(up.cursor, { wall: 0, cu: Math.round(RL / 2 * 1000) / 1000, cv: C.ROOM.height, clamped: true });
      // The fifth window refused for the limit says where the head was too.
      for (const k of ['wall1', 'wall2', 'wall3']) { t.head = LOOK[k]; t.run([[0.2], ...dbl()]); }
      assert.equal(t.state().windows.length, 4);
      t.head = { o: toM([0.4, 1.0, 2.0]), d: MD([0, 0, 1]) };
      from = t.logs.length;
      t.run([[0.2], ...dbl()]);
      refused = entryOf(t, 'createRefused', from);
      assert.equal(refused.reason, 'max');
      assert.deepEqual([refused.head.o, refused.cursor.wall, refused.cursor.clamped], [[0.4, 1, 2], 2, false]);
      // The returned actions are the logged ones.
      assert.ok(t.acts.filter(a => a.act === 'createRefused').every(a => a.head && 'cursor' in a));
   });

   await check('app use: one look line every LOOK_LOG_S seconds of use mode (the first at once), never in align mode and never per frame; head and cursor in the room frame, null if none', () => {
      const s = sim();
      s.run(cornersSteps);
      s.run([[C.LOOK_LOG_S + 2, {}]]);
      assert.equal(looks(s).length, 0, 'none in align mode');
      s.run(dbl());
      assert.equal(s.state().mode, 'use');
      const t0 = s.t;
      s.run([[3.5, {}]]);
      s.head = { o: HEAD.o, d: MD([0, 1, -1]) };                        // over the ceiling
      s.run([[3, {}]]);
      s.head = { o: HEAD.o, d: [0, 1, 0] };                             // straight up
      s.run([[3, {}]]);
      s.head = null;                                                    // lost
      s.run([[3, {}]]);
      const ls = looks(s);
      assert.equal(ls.length, 5, `5 lines in about ${(s.t - t0).toFixed(1)} s: ${ls.map(l => l.t).join(' ')}`);
      assert.ok(ls[0].t <= t0, 'the first one as use mode begins');
      for (let i = 1; i < ls.length; i++) {
         const gap = ls[i].t - ls[i - 1].t;
         assert.ok(gap >= C.LOOK_LOG_S - 1e-9 && gap <= C.LOOK_LOG_S + 1 / 30 + 1e-6, `gap ${gap}`);
      }
      assert.deepEqual(Object.keys(ls[0]).sort(), ['act', 'cursor', 'ev', 'head', 't']);
      nearVec(ls[0].head.o, EYE, 1e-3); nearVec(ls[0].head.d, [0, 0, -1], 1e-3);
      assert.deepEqual(ls[0].cursor, { wall: 0, cu: Math.round(RL / 2 * 1000) / 1000, cv: 1.6, clamped: false });
      assert.ok(ls.every(l => [...l.head ? [...l.head.o, ...l.head.d] : []].every(is3)), 'rounded');
      const kinds = ls.map(l => (l.head === null ? 'no head' : l.cursor === null ? 'no cursor' : l.cursor.clamped ? 'clamped' : 'wall'));
      assert.deepEqual(kinds, ['wall', 'wall', 'clamped', 'no cursor', 'no head']);
      // Not returned as an action of the frame, and not in the log of gestures.
      assert.ok(!s.acts.some(a => a.act === 'look'));
   });

   await check('app use: the look line goes on while a window is open, and the log of an idle minute is only look lines', () => {
      const s = aligned();
      s.run(dbl());
      const was = s.logs.length;
      s.run([[60, {}]]);
      const fresh = s.logs.slice(was);
      assert.ok(fresh.length >= 19 && fresh.length <= 21, `${fresh.length} lines in a minute`);
      assert.ok(fresh.every(l => l.ev === 'action' && l.act === 'look'), 'nothing else is logged by idle hands');
   });

   await check('app use: a refused window says why for USE_REFUSAL_S (useRefusal), red for REFUSE_FLASH_S; a window made afterwards clears it; align mode has none', () => {
      const s = aligned();
      assert.equal(s.app.snapshot().useRefusal, null);
      assert.equal(s.state().useRefusal, null);
      s.head = { o: HEAD.o, d: [0, 1, 0] };
      s.run([[0.2], ...dbl()]);
      const at = entryOf(s, 'createRefused').t;
      let v = s.app.snapshot();
      assert.deepEqual([v.useRefusal, v.flash], ['no wall', true]);
      assert.equal(s.state().useRefusal, 'no wall');
      s.run([[at + C.REFUSE_FLASH_S + 0.1 - s.t, {}]]);
      v = s.app.snapshot();
      assert.deepEqual([v.useRefusal, v.flash], ['no wall', false], 'red is over, the reason is still there');
      s.run([[at + C.USE_REFUSAL_S - 0.1 - s.t, {}]]);
      assert.equal(s.app.snapshot().useRefusal, 'no wall');
      s.run([[0.2, {}]]);
      assert.equal(s.app.snapshot().useRefusal, null, 'gone after USE_REFUSAL_S');
      // The reason is the last refusal's: a new one replaces it, a window made clears it.
      s.run([[0.2], ...dbl()]);
      assert.equal(s.app.snapshot().useRefusal, 'no wall');
      s.head = HEAD;
      s.run([[0.2], ...dbl()]);
      assert.equal(s.state().windows.length, 1);
      assert.equal(s.app.snapshot().useRefusal, null, 'a window made clears the reason');
      // The fifth window: 'max'.
      for (const k of ['wall1', 'wall2', 'wall3']) { s.head = LOOK[k]; s.run([[0.2], ...dbl()]); }
      s.head = { o: toM([0.4, 1.0, 2.0]), d: MD([0, 0, 1]) };
      s.run([[0.2], ...dbl()]);
      assert.equal(s.app.snapshot().useRefusal, 'max');
      // Going back to align mode forgets it (and align mode never has one).
      const u = aligned();
      u.head = { o: HEAD.o, d: [0, 1, 0] };
      u.run([[0.2], ...dbl()]);
      assert.equal(u.app.snapshot().useRefusal, 'no wall');
      u.run([[0.3, {}], [C.REALIGN_S + 0.3, strict]]);
      assert.equal(u.state().mode, 'align');
      assert.equal(u.app.snapshot().useRefusal, null);
   });

   // ---- a hand lost in the middle of a flick throws the ball (headset fix round 2, fix 4) ----

   await check('config: the speed that makes a throw is the same for a hand that is lost (THROW_MIN_SPEED), no number of its own', () => {
      assert.equal(C.THROW_MIN_SPEED, 0.6);
   });

   const lostFlick = (vx, o = {}) => {
      const s = withWindow();
      s.run([[1.2]]);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(s.state().windows[0].state, 'held');
      if (o.key) s.app.key('c');                                // a key from the laptop while the ball is in the fist: the guard starts
      const dirx = MD([1, 0, 0]), dur = o.dur || 0.3, end = FIST_AT.map((x, k) => x + dirx[k] * vx * dur);
      const pre = s.run([[0.1, { right: { pose: 'fist', at: FIST_AT } }], ...flick(vx, dur), ...(o.still ? [[o.still, { right: { pose: 'fist', at: end } }]] : [])]);
      const acts = pre.concat(s.run([[0.3, { right: null }], [o.after === undefined ? 3.5 : o.after]]));
      return { s, acts, w: s.state().windows[0] };
   };

   await check('app use: a hand lost in the middle of a fast flick throws the ball at once, with the velocity of its last frames and the head ray, like a release (throw with lost: true)', () => {
      const r = lostFlick(2.0);
      const th = r.acts.filter(a => a.act === 'throw');
      assert.equal(th.length, 1, 'one throw');
      assert.equal(th[0].lost, true, 'it says the hand was lost');
      near(th[0].speed, 2.0, 0.05);
      assert.ok(th[0].v[0] > 2 && Math.abs(th[0].v[1]) < 0.3, 'in the direction of the flick, THROW_GAIN times as fast: ' + th[0].v);
      assert.ok(!names(r.acts).includes('lost'), 'not the lost-hand wait');
      assert.ok(r.acts.some(a => a.act === 'landed'), 'it landed');
      assert.deepEqual([r.w.state, r.w.wall], ['open', 1]);
      assert.equal(r.s.state().held.right, null);
      assert.ok(r.w.cu - r.w.w / 2 >= C.MARGIN - 1e-9 && r.w.cu + r.w.w / 2 <= rw[1].w - C.MARGIN + 1e-9, 'inside wall 1');
      // The same as a release of the same flick (the lost hand throws where the opened hand does).
      const open = withWindow();
      open.run([[1.2]]);
      open.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      const dirx = MD([1, 0, 0]);
      const rel = open.run([[0.1, { right: { pose: 'fist', at: FIST_AT } }], ...flick(2.0, 0.3), [0.2, { right: { pose: 'open', at: FIST_AT.map((x, k) => x + dirx[k] * 0.6) } }], [3.5]]);
      const ot = rel.find(a => a.act === 'throw');
      assert.equal(ot.lost, undefined, 'a release says nothing of lost');
      near(Math.atan2(ot.v[2], ot.v[0]), Math.atan2(th[0].v[2], th[0].v[0]), 0.03);      // the same direction (the speeds differ: the test hand stops before it opens)
      assert.equal(ot.aim, th[0].aim);
      // The log has the lost fistUp and the throw (with lost), and no `lost` or `returned` line.
      assert.ok(r.s.logs.some(l => l.ev === 'gesture' && l.type === 'fistUp' && l.lost === true));
      assert.ok(r.s.logs.some(l => l.ev === 'action' && l.act === 'throw' && l.lost === true && l.v && l.v[0] > 2));
      assert.ok(!r.s.logs.some(l => l.ev === 'action' && (l.act === 'lost' || l.act === 'returned')));
   });

   await check('app use: a lost hand throws only when its last frames were as fast as THROW_MIN_SPEED; a slower or a still hand keeps the old way (the ball waits, then flies home)', () => {
      const slow = lostFlick(0.4);
      assert.ok(names(slow.acts).includes('lost') && !names(slow.acts).includes('throw'), 'a slow loss: the ball hangs');
      assert.deepEqual([slow.w.state, slow.w.wall], ['open', 0], 'and comes home');
      assert.ok(names(slow.acts).includes('returned'));
      const fast = lostFlick(0.8);
      assert.ok(names(fast.acts).includes('throw') && !names(fast.acts).includes('lost'), '0.8 m/s throws');
      // A hand that flicked and then stopped for a moment before it vanished (its last frames are still): home.
      const stopped = lostFlick(2.0, { still: 0.4 });
      assert.ok(names(stopped.acts).includes('lost') && !names(stopped.acts).includes('throw'), 'the last 0.1 s decide, not the flick before');
      assert.equal(stopped.w.wall, 0);
      // A hand that was never moving.
      const still = lostFlick(0, { dur: 0.1 });
      assert.ok(names(still.acts).includes('lost') && !names(still.acts).includes('throw'));
      assert.equal(still.w.wall, 0);
      // The old wait is intact: the same hand's fist takes a slowly lost ball back.
      const s = withWindow();
      s.run([[1.2]]);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }], [0.4, { right: null }]]);
      s.run([[0.5, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.ok(s.acts.some(a => a.act === 'fold' && a.regrab === true));
   });

   await check('app use: a lost-hand throw inside the typing guard lets the ball go without throwing it (it flies home, never stuck)', () => {
      const typing = lostFlick(2.0, { key: true, after: 3.5 });
      const th = typing.acts.find(a => a.act === 'throw');
      assert.ok(th && th.lost === true && th.home === true && th.v === undefined && th.speed > C.THROW_MIN_SPEED, JSON.stringify(th));
      assert.deepEqual([typing.w.state, typing.w.wall], ['open', 0], 'home');
      assert.equal(typing.s.state().held.right, null);
      assert.ok(names(typing.acts).includes('returned') && !names(typing.acts).includes('landed'));
      assert.ok(!names(typing.acts).includes('typingGuard'));
      // (the guard is 1 s from the first frame after the key: the flick and the loss are inside it)
   });

   // ---- task 10: the bin keeps the last deleted window; undo; catching; the throw with physics in the scene ----

   const TRASH1 = { id: 5, wall: 1, cu: 1.5, cv: 1.2, w: 1.2, h: 0.75, text: 'gone' };

   await check('windows: the bin holds one window (a copy), is saved as `trash`, comes back with the file, and an old file loads with an empty bin', () => {
      const ws = W.createWindows(C);
      assert.equal(ws.trash(), null);
      assert.equal('trash' in ws.toJSON(), false, 'an empty bin is not in the file');
      assert.equal(ws.setTrash(TRASH1), true);
      const t = ws.trash();
      assert.deepEqual(t, TRASH1);
      t.text = 'changed'; assert.equal(ws.trash().text, 'gone', 'a copy');
      const own = { ...TRASH1 }; ws.setTrash(own); own.text = 'z'; assert.equal(ws.trash().text, 'gone', 'the bin keeps its own copy');
      assert.deepEqual(ws.toJSON().trash, TRASH1);
      // The window that was there is replaced.
      assert.equal(ws.setTrash({ ...TRASH1, id: 6, text: 'second' }), true);
      assert.deepEqual(ws.trash().id, 6);
      // A save and a load keep it (through JSON text), with the windows and the keys.
      ws.create({ wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625 }, 'here');
      ws.setKeys({ wall: 0, cu: 2, cv: 1.1 });
      const text = JSON.stringify(ws);
      const back = W.createWindows(C);
      assert.equal(back.load(text, walls).ok, true);
      assert.deepEqual(back.trash(), { ...TRASH1, id: 6, text: 'second' });
      assert.deepEqual(back.list().map(w => w.text), ['here']);
      assert.deepEqual(back.keys(), { wall: 0, cu: 2, cv: 1.1 });
      // Ids never clash with the one in the bin: a new window gets an id above it.
      assert.ok(back.create({ wall: 2, cu: 1, cv: 1, w: 1, h: 0.6 }).id > 6);
      // A file without `trash` loads with an empty bin (also over one that was there); the files of before still load.
      back.load({ v: 1, windows: [] }, walls);
      assert.equal(back.trash(), null);
      back.setTrash(TRASH1);
      assert.equal(back.load(SAVED_ONE, walls).ok, true);
      assert.equal(back.trash(), null, 'the old file has no bin');
      assert.equal(back.list().length, 1);
      // A trash that cannot be kept is dropped, and the windows are not.
      for (const bad of [{ ...TRASH1, wall: 7 }, { ...TRASH1, w: 0 }, { ...TRASH1, cu: NaN }, { ...TRASH1, id: 0 }, { ...TRASH1, id: 'x' }, 'text', 5, [], { ...TRASH1, wall: 1.5 }]) {
         const r = back.load({ v: 1, windows: [{ id: 1, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 'k' }], trash: bad }, walls);
         assert.equal(r.ok, true); assert.equal(back.trash(), null, JSON.stringify(bad)); assert.equal(back.list().length, 1);
      }
      // setTrash refuses what load drops, changes nothing, and null empties; a text that is not a string is ''.
      back.setTrash(TRASH1);
      assert.equal(back.setTrash({ ...TRASH1, wall: 9 }), false);
      assert.deepEqual(back.trash(), TRASH1);
      assert.equal(back.setTrash({ ...TRASH1, text: 5 }), true);
      assert.equal(back.trash().text, '');
      assert.equal(back.setTrash(null), true);
      assert.equal(back.trash(), null);
      // Unreadable files change nothing, the bin included.
      back.setTrash(TRASH1);
      back.load('broken', walls); back.load({ v: 2 }, walls);
      assert.deepEqual(back.trash(), TRASH1);
   });

   await check('windows: create takes the window\'s old id when it is free (ids stay unique), else a new one', () => {
      const ws = W.createWindows(C);
      const a = ws.create({ wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.6 }, 'a');             // id 1
      const kept = ws.create({ wall: 1, cu: 1.5, cv: 1.5, w: 1, h: 0.6 }, 'k', 9);
      assert.equal(kept.id, 9, 'a free id is kept');
      const next = ws.create({ wall: 2, cu: 2, cv: 1.5, w: 1, h: 0.6 }, 'n');
      assert.ok(next.id > 9, 'and the counter goes on above it');
      const clash = ws.create({ wall: 3, cu: 1, cv: 1.5, w: 1, h: 0.6 }, 'c', a.id);
      assert.notEqual(clash.id, a.id, 'an id that a window has is not given twice');
      assert.equal(new Set(ws.list().map(w => w.id)).size, ws.list().length);
      for (const bad of [0, -3, 1.5, NaN, 'x', null, undefined]) {
         const w2 = W.createWindows(C).create({ wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.6 }, '', bad);
         assert.equal(w2.id, 1, `${bad}: the next id`);
      }
      assert.equal(ws.create({ wall: 3, cu: 1, cv: 1.5, w: 1, h: 0.6 }, 'five'), null, 'the fifth is refused as ever');
   });

   await check('store: the window in the bin comes through the saved room (applied, merged: the file\'s wins, ours when it has none), and the backup rule still holds', () => {
      const T1 = { id: 5, wall: 1, cu: 1.5, cv: 1.2, w: 1.2, h: 0.75, text: 'file' }, T2 = { id: 9, wall: 2, cu: 2, cv: 1.2, w: 1, h: 0.6, text: 'ours' };
      const withT = { ...SAVED_TWO, trash: T1 };
      const a = mkStore(); a.answer('file', withT);
      const ra = a.resolve(null);
      assert.deepEqual(ra.file.trash, T1);
      assert.deepEqual(ra.report, { ok: true, loaded: 2, dropped: 0, merged: false });
      // Merged with windows of ours: the file's bin wins; if it has none, ours stays.
      const mine = { v: 1, windows: [{ id: 1, wall: 0, cu: 2, cv: 1.5, w: 1, h: 0.625, text: 'm' }], trash: T2 };
      const b = mkStore(); b.answer('file', withT);
      assert.deepEqual(b.resolve(mine).file.trash, T1);
      const c = mkStore(); c.answer('file', SAVED_TWO);
      const rc = c.resolve(mine);
      assert.deepEqual(rc.file.trash, T2);
      assert.deepEqual(rc.file.windows.map(w => w.text), ['hello', 'two', 'm']);
      assert.equal(rc.report.merged, true);
      // A bin of ours with no window of ours is still a state of ours: it is merged in (and so saved), not lost.
      const d = mkStore(); d.answer('file', SAVED_TWO);
      const rd = d.resolve({ v: 1, windows: [], trash: T2 });
      assert.deepEqual([rd.file.trash, rd.report.merged, rd.file.windows.length], [T2, true, 2]);
      // The one that applies as it is: no bin of ours, none in the file.
      const e = mkStore(); e.answer('file', SAVED_TWO);
      assert.equal('trash' in e.resolve(null).file, false);
      // The whole path into a window list: the bin arrives, and a bin that cannot be read is dropped, never the windows.
      const l = W.createWindows(CFG, rw); l.load(ra.file, rw);
      assert.deepEqual(l.trash(), T1);
      const g = mkStore(); g.answer('file', { ...SAVED_TWO, trash: { ...T1, wall: 17 } });
      const rg = g.resolve(null), l2 = W.createWindows(CFG, rw); l2.load(rg.file, rw);
      assert.equal(l2.trash(), null); assert.equal(l2.list().length, 2); assert.equal(l2.hasTrash(), false); assert.equal(l.hasTrash(), true);
      // ... and that unreadable bin counts as dropped, so the file is backed up before the first save replaces it.
      assert.equal(rg.report.dropped, 1);
      g.changed(1, 0);
      assert.deepEqual(g.poll(1e9, () => FILE_NOW).map(w => w.key), ['wallsRoomPrev', 'wallsRoom']);
      // The backup rule is untouched: a file that loses entries, or cannot be read, is copied to wallsRoomPrev before the first save, bin or no bin.
      const h = mkStore(); h.answer('file', { ...withT, windows: [...withT.windows, { id: 3, wall: 99 }] });
      assert.equal(h.resolve(null).report.dropped, 1);
      h.changed(1, 0);
      assert.deepEqual(h.poll(1e9, () => FILE_NOW).map(w => w.key), ['wallsRoomPrev', 'wallsRoom']);
      const i = mkStore(); i.answer('file', withT); i.resolve(null); i.changed(1, 0);
      assert.deepEqual(i.poll(1e9, () => FILE_NOW).map(w => w.key), ['wallsRoom'], 'a good file with a bin is not backed up');
   });

   await check('room rayBinHit: a ray within BIN_R + BIN_RAY_MARGIN of the bin\'s axis at a height from 0 to BIN_H + BIN_RAY_MARGIN is on the bin', () => {
      const [bx, bz] = C.BIN_AT, r = C.BIN_R + C.BIN_RAY_MARGIN, top = C.BIN_H + C.BIN_RAY_MARGIN;
      const hit = (o, d) => R.rayBinHit({ o, d }, C);
      // From the eye at the middle of the room, 1.6 m up, looking at the bin's middle.
      const eye = [L / 2, 1.6, 2.0], at = [bx, 0.2, bz];
      const d = at.map((x, k) => x - eye[k]);
      const h = hit(eye, d);
      assert.ok(h && h.dist > 0 && h.dist < len3(d));
      near(len3(h.point.map((x, k) => x - eye[k])), h.dist, 1e-9);
      const outside = Math.hypot(h.point[0] - bx, h.point[2] - bz);
      assert.ok(outside <= r + 1e-9 && h.point[1] >= -1e-9 && h.point[1] <= top + 1e-9);
      near(hit(eye, d.map(x => 5 * x)).dist, h.dist, 1e-12);                       // a long direction is the same ray
      // Just inside and just outside the margin (a horizontal ray at 0.3 m height), and just under / over the top.
      const side = (off, y) => hit([bx - 1, y, bz + off], [1, 0, 0]);
      assert.ok(side(r - 0.002, 0.3)); assert.equal(side(r + 0.002, 0.3), null);
      assert.ok(side(0, top - 0.002)); assert.equal(side(0, top + 0.002), null);
      assert.ok(side(0, 0.002)); assert.equal(side(0, -0.002), null);
      near(side(0, 0.3).dist, 1 - r, 1e-9);
      // Looking down into the opening from above (steeply, from a head far above it), and straight down.
      const down = hit([bx + 0.1, 1.8, bz], [0, -1, 0]);
      near(down.dist, 1.8 - top, 1e-9);
      assert.equal(hit([bx + 0.3, 1.8, bz], [0, -1, 0]), null);
      assert.ok(hit([bx + 0.5, 1.7, bz], [-0.5, -1.2, 0]), 'a steep look at the near rim');
      // A ray that starts inside it is on it at once; a ray that points away, or passes over the top, is not.
      assert.equal(hit([bx, 0.2, bz], [1, 0, 0]).dist, 0);
      assert.equal(hit([bx - 1, 0.3, bz], [-1, 0, 0]), null, 'pointing away');
      assert.equal(hit([bx - 1, 0.9, bz], [1, 0, 0]), null, 'over the top');
      assert.equal(hit([bx - 1, 0.9, bz], [1, -0.1, 0]), null, 'a gentle slope that is still over it at the axis');
      assert.ok(hit([bx - 1, 0.9, bz], [1, -0.5, 0]), 'a steeper one comes down onto it');
      assert.equal(hit(eye, [0, 0, 0]), null);
      assert.equal(hit([bx, 0.2, bz + 5], [0, 0, 0]), null);
      // With an `out` the answer goes into it (no new object, a miss leaves it alone and says null).
      const out = { dist: -1, point: [9, 9, 9] };
      assert.equal(R.rayBinHit({ o: eye, d }, C, out), out);
      assert.deepEqual(out, { dist: h.dist, point: h.point });
      assert.equal(R.rayBinHit({ o: [bx - 1, 0.9, bz], d: [1, 0, 0] }, C, out), null);
      assert.equal(out.dist, h.dist);
   });

   await check('hints: the bin\'s refusals have their words, and four windows at most the same as for a fifth window', () => {
      assert.equal(HT.refusalText('bin empty', C), 'The bin is empty.');
      assert.equal(HT.refusalText('four windows at most', C), HT.refusalText('max', C));
      const h = HT.useHint({ reason: 'bin empty', flash: true }, C);
      assert.equal(h.refusal, 'The bin is empty.');
      assert.equal(h.lines[0], 'The bin is empty.');
      assert.equal(h.red, true);
   });

   // ---- the scene: the bin and undo ----

   const [BINX, BINZ] = C.BIN_AT;
   // A wrist position that puts the palm of a hand of pose `pose` at the room point `p` (the throw and the catch are judged by the palm).
   const wristFor = (pose, p) => { const off = palmOf(hand(pose, { at: [0, 0, 0] }).joints), m = toM(p); return m.map((x, k) => x - off[k]); };
   const fistAtRoom = p => ({ pose: 'fist', at: wristFor('fist', p) });
   const openAtRoom = p => ({ pose: 'open', at: wristFor('open', p) });
   // The head looks at the bin from the middle of the room (the ray runs on to the floor beyond it, so the dot is on the bin and not on the wall).
   const BIN_LOOK = (() => { const dir = [BINX - EYE[0], 0.25 - EYE[1], BINZ - EYE[2]]; return { o: toM(EYE), d: MD(dir.map(x => x / Math.hypot(...dir))) }; })();
   const winOf = s => s.state().windows[0];
   // A window made on wall 0, held in the right fist, moved over the bin (still), and opened: it drops in. Returns the sim after the window was swallowed.
   const binIt = (s, over = [BINX, 1.0, BINZ]) => {
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(winOf(s).state, 'held');
      s.run([[0.5, { right: fistAtRoom(over) }], [0.3, { right: openAtRoom(over) }]]);
      return s;
   };
   const binned = s => s.acts.filter(a => a.act === 'binned');

   await check('app use: a release over the bin swallows the window: it is gone from the room and the bin holds it whole (wall, place, size, text, id), saved with the room', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const w0 = { ...winOf(s) };
      s.app.setText(w0.id, 'important');
      const rev = s.app.revision;
      assert.equal(s.state().bin.full, false);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      s.run([[0.5, { right: fistAtRoom([BINX, 1.0, BINZ]) }], [0.3, { right: openAtRoom([BINX, 1.0, BINZ]) }]]);
      assert.equal(winOf(s).state, 'flying', 'it falls');
      const seen = [];
      for (let i = 0; i < 40; i++) { s.run([[0.05, {}]]); const x = s.state().windows[0] ? s.state().windows[0].state : 'gone'; if (x !== seen[seen.length - 1]) seen.push(x); }
      assert.deepEqual(seen, ['flying', 'swallowing', 'gone'], 'the ball is swallowed over SWALLOW_S, then the window is gone');
      assert.deepEqual(s.state().windows, []);
      assert.equal(s.state().bin.full, true);
      const trash = s.state().bin.trash;
      assert.deepEqual(trash, { id: w0.id, wall: w0.wall, cu: w0.cu, cv: w0.cv, w: w0.w, h: w0.h, text: 'important' });
      assert.deepEqual(s.app.toJSON(), { v: 1, windows: [], trash });
      assert.ok(s.app.revision > rev, 'a change to save');
      assert.deepEqual(binned(s).map(a => [a.id, a.replaced]), [[w0.id, null]]);
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'binned' && l.id === w0.id && l.replaced === null));
      assert.ok(s.acts.some(a => a.act === 'throw' && a.speed < C.THROW_MIN_SPEED), 'a hand that lets go over the bin drops it in');
      assert.equal(s.state().selected, null, 'nothing selected: the window is gone');
      assert.ok(!s.acts.some(a => a.act === 'landed'));
      // The room is saved with it (the file the server gets), after the answer to the first GET.
      s.app.answerLoad('missing');
      const writes = s.app.flushWrites(1e9);
      assert.deepEqual(writes.map(w => w.key), ['wallsRoom']);
      assert.deepEqual(writes[0].value.trash, trash);
      assert.equal(JSON.parse(JSON.stringify(writes[0].value)).trash.text, 'important');
   });

   await check('app use: a second window thrown into the bin replaces the first (only the last deleted window is kept)', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const first = { ...winOf(s) };
      binIt(s); s.run([[1.5]]);
      assert.equal(s.state().bin.trash.id, first.id);
      s.head = LOOK.wall1;
      s.run([[0.2], ...dbl()]);
      s.head = HEAD;
      const second = winOf(s);
      s.app.setText(second.id, 'second');
      s.head = LOOK.wall1;
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      assert.equal(winOf(s).state, 'held');
      s.run([[0.5, { right: fistAtRoom([BINX, 1.0, BINZ]) }], [0.3, { right: openAtRoom([BINX, 1.0, BINZ]) }], [1.5, {}]]);
      assert.equal(s.state().windows.length, 0);
      assert.equal(s.state().bin.trash.text, 'second');
      assert.deepEqual(binned(s).map(a => [a.id, a.replaced]), [[first.id, null], [second.id, first.id]]);
   });

   await check('app use: a release beside the bin does not delete: a ball thrown at its side bounces off, a ball dropped on the floor beside it rests there and goes home', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const w0 = { ...winOf(s) };
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      const beside = [BINX - 0.4, 1.0, BINZ];                                   // 0.4 m from the axis: the floor beside the bin
      s.run([[0.5, { right: fistAtRoom(beside) }], [0.3, { right: openAtRoom(beside) }], [HOME_AFTER_DROP]]);
      assert.equal(s.state().bin.full, false);
      assert.ok(s.acts.some(a => a.act === 'bounce' && a.surface === 'floor'));
      assert.equal(binned(s).length, 0);
      const w = winOf(s);
      assert.deepEqual([w.state, w.wall, w.cu, w.cv, w.w], ['open', w0.wall, w0.cu, w0.cv, w0.w], 'it came home');
      assert.ok(s.acts.some(a => a.act === 'rest'));
   });

   await check('app use: a flick at the side of the bin bounces the ball off it (told in the log), and it is not deleted', () => {
      const s = withWindow();
      s.run([[1.2]]);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      // The hand carries the ball low, along -x towards the bin from its +x side, and flicks.
      const fromX = BINX - 1.4, y = 0.25;                                     // the hand starts 1.4 m from the bin's axis and lets go 0.6 m from it
      s.run([[0.5, { right: fistAtRoom([fromX, y, BINZ]) }]]);
      const flickRoom = [];
      for (let i = 1; i <= 8; i++) flickRoom.push([1 / 30, { right: fistAtRoom([fromX + 0.1 * i, y, BINZ]) }]);        // 3 m/s towards +x
      const acts = s.run([...flickRoom, [0.1, { right: openAtRoom([fromX + 0.8, y, BINZ]) }], [HOME_AFTER_DROP]]);
      assert.ok(acts.some(a => a.act === 'bounce' && a.surface === 'bin'), names(acts).join(' '));
      assert.equal(binned(s).length, 0);
      assert.equal(s.state().bin.full, false);
      assert.equal(winOf(s).state, 'open');
   });

   await check('app use: the head ray on the bin: the view gets the dot\'s place on it, the window behind it is not hovered, and a double pinch there does not make a window', () => {
      const s = withWindow();
      s.run([[1.2]]);
      assert.equal(s.app.snapshot().bin.on, false);
      assert.equal(s.state().hover, winOf(s).id, 'looking at the window');
      s.head = BIN_LOOK;
      s.run([[0.2]]);
      const snap = s.app.snapshot();
      assert.equal(snap.bin.on, true);
      assert.equal(s.state().bin.on, true);
      assert.equal(snap.bin.full, false);
      assert.ok(snap.bin.dist > 0 && snap.bin.dist < 3);
      assert.ok(Math.hypot(snap.bin.point[0] - BINX, snap.bin.point[2] - BINZ) <= C.BIN_R + C.BIN_RAY_MARGIN + 1e-9);
      assert.equal(s.state().hover, null);
      // A double pinch on the bin is the undo, never a new window (and the bin is empty: refused).
      const acts = s.run(dbl());
      assert.deepEqual(names(acts), ['restoreRefused']);
      assert.equal(s.state().windows.length, 1);
      s.head = HEAD;
      s.run([[0.2]]);
      assert.equal(s.app.snapshot().bin.on, false);
      // In align mode there is no bin to look at.
      const a = sim(); a.head = BIN_LOOK; a.run([[0.3]]);
      assert.equal(a.app.snapshot().bin.on, false);
   });

   await check('app use: a bin that is nearer than the wall hit counts, one behind it does not (the head ray looks along the floor at the wall beyond the bin)', () => {
      const s = aligned();
      // From the left end of the room looking at the bin's wall end, level: the ray hits the bin first, and the wall behind it.
      s.head = { o: toM([0.5, 0.25, BINZ]), d: MD([1, 0, 0]) };
      s.run([[0.2]]);
      assert.equal(s.app.snapshot().bin.on, true);
      // Standing behind the bin, looking away from it, at the wall: the bin is not on the ray.
      s.head = { o: toM([BINX + 0.28, 0.25, BINZ]), d: MD([1, 0, 0]) };
      s.run([[0.2]]);
      assert.equal(s.app.snapshot().bin.on, false);
      // A wall between the head and the bin (a head outside the room, looking in through wall 1 at the bin): the wall hit is nearer, the bin is not on the ray.
      s.head = { o: toM([RL + 1.0, 0.25, BINZ]), d: MD([-1, 0, 0]) };
      s.run([[0.2]]);
      assert.equal(s.app.snapshot().bin.on, false);
      assert.equal(s.state().cursor.wall, 1);
      // A head ray that runs along the wall past the bin's far side (0.5 m out of the way) is not on it.
      s.head = { o: toM([0.5, 0.25, BINZ + 0.5]), d: MD([1, 0, 0]) };
      s.run([[0.2]]);
      assert.equal(s.app.snapshot().bin.on, false);
   });

   await check('app use: undo: a double pinch with the head on the bin sends the window out of it to its old wall, place, size and text, with its id, and empties the bin (saved)', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const w0 = { ...winOf(s) };
      s.app.setText(w0.id, 'back again');
      binIt(s); s.run([[1.5]]);
      assert.deepEqual(s.state().windows, []);
      assert.equal(s.state().bin.full, true);
      s.app.answerLoad('missing'); s.app.flushWrites(1e9);               // (what was due is written)
      const rev = s.app.revision;
      s.head = BIN_LOOK;
      s.run([[0.3]]);
      const seen = [];
      const acts = [];
      for (const st of dbl()) { acts.push(...s.run([st])); const x = winOf(s) ? winOf(s).state : null; if (x !== null && x !== seen[seen.length - 1]) seen.push(x); }
      assert.deepEqual(names(acts), ['restored', 'returned'], 'it flies out and, as the double pinch is long, is already unfolding');
      assert.equal(acts[0].id, w0.id);
      assert.deepEqual([acts[0].wall, acts[0].cu, acts[0].cv, acts[0].w, acts[0].h], [w0.wall, w0.cu, w0.cv, w0.w, w0.h]);
      assert.equal(s.state().bin.full, false, 'the bin is empty');
      assert.equal(s.state().bin.trash, null);
      assert.ok(s.app.revision > rev, 'a change to save');
      assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'restored' && l.id === w0.id));
      assert.equal(s.state().selected, w0.id);
      // It is a ball that flies (the guided arc, FLY_S), then unfolds on the old place.
      const w = () => s.state().windows[0];
      s.head = HEAD;
      for (let i = 0; i < 40; i++) { s.run([[0.05, {}]]); if (w().state !== seen[seen.length - 1]) seen.push(w().state); }
      assert.deepEqual(seen, ['flying', 'unfolding', 'open']);
      assert.deepEqual([w().id, w().wall, w().cu, w().cv, w().w, w().h, w().text], [w0.id, w0.wall, w0.cu, w0.cv, w0.w, w0.h, 'back again']);
      assert.equal(s.app.toJSON().trash, undefined, 'the file has an empty bin');
      assert.equal(s.acts.filter(a => a.act === 'restoreRefused').length, 0);
      // The bin is empty now: a second undo refuses.
      s.head = BIN_LOOK;
      s.run([[0.3]]);
      const again = s.run(dbl());
      assert.ok(again.some(a => a.act === 'restoreRefused' && a.reason === 'bin empty'));
   });

   await check('app use: undo refuses with an empty bin (reason bin empty) and with four windows already (four windows at most): the dot flashes red, an empty room says why on its panel; nothing changes', () => {
      // An empty bin in an empty room: the panel says it.
      const e = aligned();
      e.head = BIN_LOOK;
      e.run([[0.3]]);
      const rev = e.app.revision;
      assert.equal(flashOf(e), false);
      const acts = e.run(dbl());
      const refused = acts.filter(a => a.act === 'restoreRefused');
      assert.equal(refused.length, 1);
      assert.equal(refused[0].reason, 'bin empty');
      assert.ok(refused[0].head && refused[0].cursor !== undefined, 'the log says where the head was');
      assert.equal(flashOf(e), true, 'the dot flashes red');
      assert.equal(e.app.snapshot().useRefusal, 'bin empty');
      assert.equal(e.app.revision, rev);
      assert.deepEqual(e.state().windows, []);
      assert.ok(e.logs.some(l => l.ev === 'action' && l.act === 'restoreRefused' && l.reason === 'bin empty'));
      e.run([[C.REFUSE_FLASH_S + 0.2]]);
      assert.equal(flashOf(e), false);
      // Four windows and a full bin.
      const s = aligned();
      const make = look => { s.head = look; s.run([[0.2], ...dbl()]); s.head = HEAD; };
      make(LOOK.wall0); make(LOOK.wall1); make(LOOK.wall2); make(LOOK.wall3);
      assert.equal(s.state().windows.length, 4);
      s.app.remove(s.state().windows[3].id);
      s.run([[0.2]]);
      // (bin one window by a drop, from the first window that is on wall 0)
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      s.run([[0.5, { right: fistAtRoom([BINX, 1.0, BINZ]) }], [0.3, { right: openAtRoom([BINX, 1.0, BINZ]) }], [1.5, {}]]);
      assert.equal(s.state().bin.full, true);
      assert.equal(s.state().windows.length, 2);
      make(LOOK.wall3);                                               // wall 3 again: now three, and a fourth
      s.head = { o: toM([1.0, 1.6, 1.0]), d: MD([0, 0, -1]) };
      s.run([[0.2], ...dbl()]);
      s.head = HEAD;
      assert.equal(s.state().windows.length, 4, 'four windows');
      const full = s.state().bin.trash;
      s.head = BIN_LOOK;
      s.run([[0.3]]);
      const r = s.run(dbl());
      assert.ok(r.some(a => a.act === 'restoreRefused' && a.reason === 'four windows at most'), names(r).join(' '));
      assert.equal(s.state().windows.length, 4);
      assert.deepEqual(s.state().bin.trash, full, 'the window stays in the bin');
      assert.equal(flashOf(s), true);
   });

   await check('app use: the bin holds a window through a save and a load (a new session): the saved file has it, a fresh scene applies it after the alignment, and undo works there', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const w0 = { ...winOf(s) };
      s.app.setText(w0.id, 'kept');
      binIt(s); s.run([[1.5]]);
      const file = JSON.parse(JSON.stringify(s.app.toJSON()));
      assert.equal(file.trash.text, 'kept');
      const t = sim();
      assert.equal(t.app.answerLoad('file', file), null);
      t.run(cornersSteps); t.run(dbl());
      assert.equal(t.state().mode, 'use');
      assert.equal(t.state().windows.length, 0);
      assert.equal(t.state().bin.full, true, 'the bin is as it was');
      assert.deepEqual(t.state().bin.trash, { id: w0.id, wall: w0.wall, cu: w0.cu, cv: w0.cv, w: w0.w, h: w0.h, text: 'kept' });
      assert.equal(t.app.revision, 0, 'a load is no change to save');
      t.head = BIN_LOOK; t.run([[0.3]]);
      const acts = t.run(dbl());
      assert.equal(names(acts)[0], 'restored');
      t.head = HEAD;
      t.run([[2]]);
      assert.deepEqual([winOf(t).wall, winOf(t).text, winOf(t).state, winOf(t).id], [w0.wall, 'kept', 'open', w0.id]);
      // A file with no bin loads with an empty one.
      const u = sim(); u.app.answerLoad('file', { v: 1, windows: [] });
      u.run(cornersSteps); u.run(dbl());
      assert.equal(u.state().bin.full, false);
      // The bin of a scene that made windows before the saved room came is merged in, not lost, and the saved one wins.
      const m = sim();
      m.run(cornersSteps); m.run(dbl());
      m.run(dbl());
      binIt(m); m.run([[1.5]]);
      assert.equal(m.state().bin.full, true);
      m.app.answerLoad('file', { v: 1, windows: [{ id: 3, wall: 1, cu: 1.5, cv: 1.5, w: 1, h: 0.6, text: 'old' }] });
      assert.equal(m.state().bin.full, true, 'ours is kept when the file has no bin');
      assert.deepEqual(m.state().windows.map(x => x.text), ['old']);
      const n = sim();
      n.run(cornersSteps); n.run(dbl()); n.run(dbl());
      binIt(n); n.run([[1.5]]);
      n.app.answerLoad('file', { v: 1, windows: [], trash: { id: 9, wall: 2, cu: 1, cv: 1, w: 1, h: 0.6, text: 'theirs' } });
      assert.equal(n.state().bin.trash.text, 'theirs', 'the saved bin wins');
   });

   // A chase: the hand holds a fist where the ball is (read from the snapshot), `n` frames of 1/30 s, from a given pose.
   const chase = (s, hand, n, off = [0, 0, 0], other = {}) => {
      for (let i = 0; i < n; i++) {
         const w = s.app.snapshot().windows[0];
         if (!w || !w.anim) break;
         const p = w.anim.pos.map((x, k) => x + off[k]);
         s.run([[1 / 30, { [hand]: fistAtRoom(p), ...other }]]);
      }
   };
   // The right hand lets the ball go (nearly still), the ball is in the air.
   const dropped = () => {
      const s = withWindow();
      s.run([[1.2]]);
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      s.run([[0.3, { right: openAtRoom([2.0, 1.2, 1.3]) }]]);
      assert.equal(winOf(s).state, 'flying');
      return s;
   };

   await check('app use: a fist of either hand within GRAB_R of a ball in the air catches it (held, as after a fold), and it can be thrown again', () => {
      assert.equal(C.GRAB_R, 0.2);
      for (const hand_ of ['left', 'right']) {
         const s = dropped();
         const id = winOf(s).id;
         chase(s, hand_, 14, [0, -0.05, 0.05], hand_ === 'left' ? { right: null } : { left: null });          // 0.07 m from the ball
         const caught = s.acts.filter(a => a.act === 'caught');
         assert.deepEqual(caught.map(a => [a.id, a.hand]), [[id, hand_]], hand_);
         assert.ok(winOf(s).state === 'folding' || winOf(s).state === 'held', winOf(s).state);
         assert.equal(s.state().held[hand_], id);
         assert.ok(s.logs.some(l => l.ev === 'action' && l.act === 'caught' && l.id === id && l.hand === hand_));
         assert.equal(s.acts.filter(a => a.act === 'fold').length, 1, 'a catch is not a fold (only the window\'s own fold, before the throw)');
         s.run([[0.6, { [hand_]: fistAtRoom([2.2, 1.0, 1.2]) }]]);
         assert.equal(winOf(s).state, 'held');
         // and it flies again when the hand opens (a drop, with the hand's own velocity)
         s.run([[0.3, { [hand_]: openAtRoom([2.2, 1.0, 1.2]) }]]);
         assert.equal(winOf(s).state, 'flying');
         assert.equal(s.acts.filter(a => a.act === 'throw').length, 2);
      }
   });

   await check('app use: a fist farther than GRAB_R from the ball does not catch it, and nearer does (a ball at rest, exactly); a ball on its way home cannot be caught', () => {
      const far = dropped();
      chase(far, 'left', 14, [0.45, 0, 0]);
      assert.equal(far.acts.filter(a => a.act === 'caught').length, 0);
      assert.ok(winOf(far).state === 'flying' || winOf(far).state === 'resting', 'the ball goes on');
      // A ball at rest: the palm at a distance from it, just inside and just outside GRAB_R.
      const lying = () => {
         const r = withWindow();
         r.run([[1.2]]);
         r.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
         r.run([[0.5, { right: fistAtRoom([1.5, 0.15, 1.3]) }], [0.3, { right: openAtRoom([1.5, 0.15, 1.3]) }], [0.4, {}]]);
         assert.equal(winOf(r).state, 'resting');
         assert.ok(r.acts.some(a => a.act === 'rest'));
         return r;
      };
      for (const [d, caught] of [[0.17, true], [0.19, true], [0.21, false], [0.3, false]]) {
         const r = lying();
         const at = r.app.snapshot().windows[0].anim.pos.slice();
         r.run([[0.6, { left: fistAtRoom([at[0], at[1] + d, at[2]]) }]]);
         assert.deepEqual(r.acts.filter(a => a.act === 'caught').map(a => a.hand), caught ? ['left'] : [], `${d} m`);
         assert.equal(['folding', 'held'].includes(winOf(r).state), caught, `${d} m: ${winOf(r).state}`);
         if (caught) {
            r.run([[C.REST_HOME_S + 2, { left: fistAtRoom([1.5, 1.0, 1.3]) }]]);
            assert.equal(winOf(r).state, 'held', 'a caught ball stays caught: the rest clock is off');
         }
      }
      // A ball the hand lost and that waits (or flies home) is the same hand's to take back: another hand's fist next to it does nothing.
      const h = withWindow();
      h.run([[1.2]]);
      h.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }], [0.2, { right: null }]]);
      const hanging = h.app.snapshot().windows[0].anim.pos.slice();
      h.run([[0.6, { right: null, left: fistAtRoom([hanging[0], hanging[1] + 0.05, hanging[2]]) }]]);
      assert.equal(h.acts.filter(a => a.act === 'caught').length, 0);
      assert.equal(h.state().held.left, null);
   });

   await check('app use: a release at the floor rests at once and flies home REST_HOME_S later; the ball does not stick to a hand that opens inside the bin\'s opening (it is swallowed)', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const w0 = { ...winOf(s) };
      s.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      s.run([[0.5, { right: fistAtRoom([1.5, 0.15, 1.3]) }], [0.3, { right: openAtRoom([1.5, 0.15, 1.3]) }]]);
      const seen = [winOf(s).state];
      assert.equal(seen[0], 'resting', 'within 0.3 s of the release it lies on the floor');
      for (let i = 0; i < 100; i++) {
         s.run([[0.05, {}]]);
         const x = winOf(s).state;
         if (x !== seen[seen.length - 1]) seen.push(x);
      }
      assert.deepEqual(seen, ['resting', 'flying', 'unfolding', 'open']);
      assert.deepEqual([winOf(s).wall, winOf(s).cu, winOf(s).cv], [w0.wall, w0.cu, w0.cv]);
      assert.equal(s.acts.filter(a => a.act === 'rest').length, 1);
      assert.ok(s.acts.filter(a => a.act === 'returned').length === 1);
      // A hand that opens with the palm inside the bin's opening below the rim: swallowed at once.
      const t = withWindow();
      t.run([[1.2]]);
      t.run([[0.3, { right: { pose: 'fist', at: FIST_AT } }], [0.6, { right: { pose: 'fist', at: FIST_AT } }]]);
      t.run([[0.5, { right: fistAtRoom([BINX, 0.3, BINZ]) }], [0.3, { right: openAtRoom([BINX, 0.3, BINZ]) }], [1.2, {}]]);
      assert.equal(binned(t).length, 1);
   });

   await check('app use: the log has the throw (id, hand, speed, v to 2 decimals, aim), every bounce (id, surface), landed, rest, binned, restored, restoreRefused and caught', () => {
      const s = withWindow();
      s.run([[1.2]]);
      const id = winOf(s).id;
      binIt(s); s.run([[1.5]]);
      s.head = BIN_LOOK; s.run([[0.3]]);
      s.run(dbl());                                  // restored
      s.run(dbl());                                  // restoreRefused (empty)
      const lines = s.logs.filter(e => e.ev === 'action');
      const one = act => lines.find(l => l.act === act);
      const th = one('throw');
      assert.deepEqual(Object.keys(th).sort(), ['act', 'aim', 'ev', 'hand', 'id', 'speed', 't', 'v'].sort());
      assert.deepEqual([th.id, th.hand], [id, 'right']);
      assert.ok(th.v.every(x => Math.abs(Math.round(x * 100) / 100 - x) < 1e-12));
      assert.deepEqual(Object.keys(one('binned')).sort(), ['act', 'ev', 'id', 'replaced', 't']);
      assert.deepEqual(Object.keys(one('restored')).filter(k => ['id', 'act', 'ev', 't'].includes(k)).sort(), ['act', 'ev', 'id', 't']);
      assert.equal(one('restoreRefused').reason, 'bin empty');
      // not per frame: a long idle session adds no lines
      const n = lines.length;
      s.head = HEAD;
      s.run([[5]]);
      assert.ok(s.logs.filter(e => e.ev === 'action').length - n <= 3, 'only the look lines (one in 3 s) and the return of the restored window');
   });

   await check('app use: while the room is being aligned again a flight goes on, and a restored window is not lost when the typing guard is on', () => {
      const s = withWindow();
      s.run([[1.2]]);
      binIt(s); s.run([[1.5]]);
      s.head = BIN_LOOK; s.run([[0.3]]);
      s.app.key('c');
      const acts = s.run([[0.1], ...dbl()]);
      assert.ok(names(acts).includes('typingGuard') && !names(acts).includes('restored'), 'inside the typing guard a double pinch is not heard');
      assert.equal(s.state().bin.full, true);
   });

   // ---- the bin's triangles ----

   const BM = await load('js/scenes/walls/binMesh.js');

   await check('binMesh: an open tube drawn on both sides, a disk below the rim, a donut round the rim: counter-clockwise, the normals agree with the faces, in the bin\'s own frame', () => {
      const m = BM.binMeshes(C);
      const N = C.BIN_SIDES;
      assert.deepEqual([m.body.length / 3, m.mouth.length / 3, m.rim.length / 3], [4 * N, N, 24 * N]);
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const sub = (a, b) => a.map((x, k) => x - b[k]);
      for (const [name, list] of Object.entries(m)) {
         for (const v of list) {
            assert.ok(v.pos.length === 3 && v.nor.length === 3 && [...v.pos, ...v.nor].every(Number.isFinite), name);
            near(Math.hypot(...v.nor), 1, 1e-12);
         }
         for (let i = 0; i < list.length; i += 3) {
            const [a, b, c] = [list[i], list[i + 1], list[i + 2]];
            const g = cross(sub(b.pos, a.pos), sub(c.pos, a.pos));
            assert.ok(Math.hypot(...g) > 1e-9, name + ': no degenerate triangle');
            const nsum = [0, 1, 2].map(k => a.nor[k] + b.nor[k] + c.nor[k]);
            assert.ok(dot(g, nsum) > 0, `${name} triangle ${i / 3} faces the way its normal says`);
         }
      }
      // The tube: radius BIN_R, from the floor to BIN_H, both faces (half of the triangles look in).
      for (const v of m.body) { near(Math.hypot(v.pos[0], v.pos[2]), C.BIN_R, 1e-12); assert.ok(v.pos[1] >= 0 && v.pos[1] <= C.BIN_H + 1e-12); }
      const inward = m.body.filter(v => dot(v.nor, [v.pos[0], 0, v.pos[2]]) < 0).length;
      assert.equal(inward, m.body.length / 2);
      // The opening: BIN_MOUTH_DROP below the rim, as wide as the tube, facing up.
      for (const v of m.mouth) { near(v.pos[1], C.BIN_H - C.BIN_MOUTH_DROP, 1e-12); assert.ok(Math.hypot(v.pos[0], v.pos[2]) <= C.BIN_R + 1e-12); assert.deepEqual(v.nor, [0, 1, 0]); }
      // The rim: on the top edge, BIN_RIM_R thick, all of it looking out.
      for (const v of m.rim) {
         const r = Math.hypot(v.pos[0], v.pos[2]);
         assert.ok(r <= C.BIN_R + C.BIN_RIM_R + 1e-9 && r >= C.BIN_R - C.BIN_RIM_R - 1e-9);
         assert.ok(Math.abs(v.pos[1] - C.BIN_H) <= C.BIN_RIM_R + 1e-9);
         near(Math.hypot(r - C.BIN_R, v.pos[1] - C.BIN_H), C.BIN_RIM_R, 1e-9);
      }
      // The numbers come from cfg.
      const big = BM.binMeshes({ ...C, BIN_R: 0.3, BIN_H: 0.8, BIN_SIDES: 8 });
      assert.equal(big.body.length / 3, 32);
      assert.ok(Math.max(...big.body.map(v => v.pos[1])) === 0.8);
      assert.ok(m.body !== BM.binMeshes(C).body, 'new arrays each time');
   });

   await check('config: the look of the bin is in config.js (colours as rgb in 0..1, the facets, the rim)', () => {
      for (const k of ['BIN_BODY_RGB', 'BIN_MOUTH_RGB', 'BIN_RIM_RGB', 'BIN_RIM_LIT_RGB', 'BIN_BALL_RGB']) assert.ok(isRgb(C[k]), k);
      assert.ok(C.BIN_MOUTH_RGB.every(x => x < 0.1), 'the opening is dark');
      assert.ok(C.BIN_SIDES >= 12 && C.BIN_RIM_R > 0 && C.BIN_RIM_R < C.BIN_R / 4);
      assert.ok(C.BIN_MOUTH_DROP > 0 && C.BIN_MOUTH_DROP < C.BIN_H / 2, 'the opening is a little below the rim');
      assert.ok(C.BIN_BALL_R > 0 && C.BIN_BALL_R < C.BIN_R, 'the plain ball fits in the opening');
   });

   // ---- Task 11: kinds of window (board, clock, photo) and the shelf they come from ----

   const kindRoom = windows => ({ v: 1, windows });
   const KR = { wall: 0, cu: RL / 2, cv: 1.6, w: 1.6, h: 1 };            // a window right where the head looks (the middle of the anchor wall, at eye height)
   const withKind = (kind, extra = {}, cfg = CFG) => { const s = sim(cfg); s.run(cornersSteps); s.run(dbl()); s.app.load(kindRoom([{ id: 1, ...KR, text: '', kind, ...extra }])); return s; };

   await check('kinds: a window\'s kind (and a board\'s strokes) is saved and loaded, kept in the bin file; an old file without a kind loads as text', () => {
      assert.deepEqual(C.KINDS, ['text', 'board', 'clock', 'photo']);
      const ws = W.createWindows(C, rw);
      const rect = { wall: 0, cu: 1, cv: 1.5, w: 0.5, h: 0.3125 };
      const text = ws.create(rect, 'hi'), board = ws.create({ ...rect, cu: 2 }, '', null, 'board'), clock = ws.create({ ...rect, cu: 3 }, '', null, 'clock'), photo = ws.create({ ...rect, cu: 3.5 }, '', null, 'photo');
      assert.deepEqual([text, board, clock, photo].map(w => w.kind), ['text', 'board', 'clock', 'photo']);
      assert.equal(W.createWindows(C, rw).create(rect, '', null, 'nonsense').kind, 'text', 'an unknown kind is text');
      assert.equal(ws.beginStroke(board.id, 0.1, 0.2), true);
      assert.equal(ws.extendStroke(board.id, 0.3, 0.4), true);
      assert.equal(ws.beginStroke(text.id, 0.1, 0.2), false, 'only a board has strokes');
      const file = JSON.parse(JSON.stringify(ws));
      assert.deepEqual(file.windows.map(w => w.kind), [undefined, 'board', 'clock', 'photo'], 'a text window writes no kind');
      assert.deepEqual(file.windows[1].strokes, [[[0.1, 0.2], [0.3, 0.4]]]);
      const back = W.createWindows(C, rw);
      assert.deepEqual(back.load(file, rw), { ok: true, loaded: 4, dropped: 0 });
      assert.deepEqual(back.list().map(w => w.kind), ['text', 'board', 'clock', 'photo']);
      assert.deepEqual(back.list()[1].strokes, [[[0.1, 0.2], [0.3, 0.4]]]);
      assert.deepEqual(JSON.parse(JSON.stringify(back)), file, 'a second round trip changes nothing');
      // An old file (no kind) and an unknown kind load as text.
      const old = W.createWindows(C, rw);
      old.load({ v: 1, windows: [{ id: 1, wall: 0, cu: 1, cv: 1.5, w: 0.5, h: 0.3, text: 'old' }, { id: 2, wall: 0, cu: 2, cv: 1.5, w: 0.5, h: 0.3, text: '', kind: 'nonsense', strokes: [[[0, 0]]] }], trash: { id: 3, wall: 0, cu: 3, cv: 1.5, w: 0.5, h: 0.3, text: '', kind: 'board', strokes: [[[0.5, 0.5], [2, -1]]] } }, rw);
      assert.deepEqual(old.list().map(w => [w.kind, w.strokes.length]), [['text', 0], ['text', 0]]);
      assert.deepEqual(old.trash().strokes, [[[0.5, 0.5], [1, 0]]], 'the bin keeps a board with its strokes (held to 0..1)');
      // Strokes: three decimals, and BOARD_MAX_POINTS in all.
      const many = W.createWindows(C, rw);
      many.load({ v: 1, windows: [{ id: 1, ...KR, text: '', kind: 'board', strokes: [Array.from({ length: C.BOARD_MAX_POINTS + 50 }, (_, i) => [i / 10000 + 0.00049, 0.5])] }] }, rw);
      assert.equal(many.points(1), C.BOARD_MAX_POINTS);
      assert.equal(many.list()[0].strokes[0][1][0], 0.001, 'rounded to 3 decimals');
      assert.equal(many.beginStroke(1, 0.5, 0.5), false, 'a full board takes no more');
   });

   await check('kinds board: a fingertip that lifts for a moment goes on with the same stroke (STROKE_JOIN_S, STROKE_JOIN_M); a longer or further lift starts a new one', () => {
      const s = withKind('board');
      const along = (cu, cv, z = 0.005) => [1 / 30, { right: { pose: 'point', tip: tipAt(0, cu, cv, z) } }];
      const line = (from, n) => Array.from({ length: n }, (_, i) => along(KR.cu - 0.1 + 0.01 * (from + i), KR.cv));
      s.run([along(KR.cu - 0.1, KR.cv, 0.2), ...line(0, 6), along(KR.cu - 0.04, KR.cv, 0.08), along(KR.cu - 0.035, KR.cv, 0.08), ...line(7, 6)]);   // a lift of 2 frames, 1.5 cm on
      assert.equal(s.app.toJSON().windows[0].strokes.length, 1, 'joined');
      s.run([along(KR.cu + 0.05, KR.cv, 0.2), [C.STROKE_JOIN_S + 0.1, { right: { pose: 'point', tip: tipAt(0, KR.cu + 0.05, KR.cv, 0.2) } }], ...line(14, 4), along(KR.cu + 0.1, KR.cv, 0.2)]);
      assert.equal(s.app.toJSON().windows[0].strokes.length, 2, 'a lift longer than STROKE_JOIN_S: a new stroke');
      s.run([along(KR.cu - 0.1, KR.cv + 0.15, 0.2), along(KR.cu - 0.1, KR.cv + 0.15), along(KR.cu - 0.09, KR.cv + 0.15), along(KR.cu - 0.09, KR.cv + 0.15, 0.2)]);
      assert.equal(s.app.toJSON().windows[0].strokes.length, 3, 'a quick touch far from the last end: a new stroke');
   });

   await check('kinds board: a press, hovers and an up draw one stroke in the window\'s own coordinates; a point under 5 mm from the last is skipped; the typing guard blocks it; Backspace takes the last stroke away', () => {
      const s = withKind('board');
      const x0 = KR.cu - KR.w / 2, y0 = KR.cv + KR.h / 2;
      const along = (cu, cv, z = 0.005) => [1 / 30, { right: { pose: 'point', tip: tipAt(0, cu, cv, z) } }];
      const path = [along(KR.cu, KR.cv, 0.2), along(KR.cu, KR.cv, 0.2)];
      for (let i = 0; i < 20; i++) path.push(along(KR.cu - 0.1 + 0.01 * i, KR.cv - 0.05 + 0.005 * i));    // 1 cm along, 5 mm up each frame
      path.push(along(KR.cu + 0.09, KR.cv + 0.045), along(KR.cu + 0.09, KR.cv + 0.045), along(KR.cu + 0.09, KR.cv + 0.045));    // the finger rests: no new point
      path.push(along(KR.cu + 0.09, KR.cv + 0.045, 0.2), along(KR.cu + 0.09, KR.cv + 0.045, 0.2));
      const acts = s.run(path);
      const file = s.app.toJSON().windows[0];
      assert.equal(file.kind, 'board');
      assert.equal(file.strokes.length, 1, 'one press, one stroke');
      const st = file.strokes[0];
      assert.ok(st.length >= 18 && st.length <= 21, `points ${st.length}`);
      assert.ok(st.flat().every(v => v >= 0 && v <= 1), 'in 0..1 of the window');
      near(st[0][0], (KR.cu - 0.1 - x0) / KR.w, 0.0011); near(st[0][1], (y0 - (KR.cv - 0.05)) / KR.h, 0.0011);
      near(st[st.length - 1][0], (KR.cu + 0.09 - x0) / KR.w, 0.0011); near(st[st.length - 1][1], (y0 - (KR.cv + 0.045)) / KR.h, 0.0011);
      assert.ok(st[1][1] < st[0][1], 'going up the wall is going up in the window (y down)');
      assert.deepEqual(acts.filter(a => a.act === 'stroke').map(a => a.points), [st.length]);
      assert.equal(s.state().windows[0].strokes, 1);
      assert.ok(s.app.revision > 0, 'a stroke is a change to save');
      // The window moves and the stroke goes with it (coordinates are the window's own): moved by a throw's landing or a drag, the numbers stay.
      assert.deepEqual(s.app.toJSON().windows[0].strokes, file.strokes);
      // A second stroke, then Backspace (the board is the selected window) takes the last one away, one at a time.
      s.run([[0.1, {}], ...[along(1.6, 1.4, 0.2), along(1.6, 1.4), along(1.65, 1.4), along(1.7, 1.4), along(1.7, 1.4, 0.2), along(1.7, 1.4, 0.2)]]);
      assert.equal(s.state().windows[0].strokes, 2);
      s.run([[1.2, {}]]);                                    // (the typing guard of the key below is for its own second)
      assert.equal(s.app.key('Backspace'), true);
      assert.equal(s.state().windows[0].strokes, 1);
      assert.deepEqual(s.app.toJSON().windows[0].strokes, file.strokes, 'the first stroke is left');
      // Inside the typing guard (a key came from the laptop) a touch draws nothing.
      s.run([[0.05, {}]]);
      s.run([along(1.6, 1.4, 0.2), along(1.6, 1.4), along(1.65, 1.4), along(1.7, 1.4), along(1.7, 1.4, 0.2)]);
      assert.equal(s.state().windows[0].strokes, 1, 'no stroke while the guard lasts');
      s.run([[1.5, {}]]);
      s.app.key('Backspace');
      assert.equal(s.state().windows[0].strokes, 0);
      assert.equal(s.app.key('Backspace'), true, 'a board with no stroke takes the key and does nothing');
      assert.equal(s.state().windows[0].text, '', 'no text goes into a board');
   });

   await check('kinds clock: a short pinch on it starts the 25-minute timer, a second one stops it; a pinch-drag and a double pinch do not; the timer is not saved', () => {
      assert.equal(C.TIMER_S, 1500);
      const s = withKind('clock');
      const R1 = { pose: 'pinch', at: RI.at };
      const timer = () => s.state().windows[0].timer;
      assert.equal(timer(), false);
      const a = s.run([[0.2], [0.15, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), true, 'a short pinch starts it');
      assert.deepEqual(a.filter(x => x.act === 'timer'), [{ act: 'timer', id: 1, on: true }]);
      assert.equal(s.app.toJSON().windows[0].timer, undefined, 'it is not saved');
      assert.deepEqual(Object.keys(s.app.toJSON().windows[0]).sort(), ['cu', 'cv', 'h', 'id', 'kind', 'text', 'w', 'wall']);
      s.run([[0.15, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), false, 'another one stops it');
      // A pinch that moves the hand (a drag) is not a tap: it moves the window and leaves the timer alone.
      const dirx = MD([1, 0, 0]);
      const before = s.state().windows[0].cu;
      s.run([[0.4, { right: { pose: 'pinch', at: u => RI.at.map((x, k) => x + dirx[k] * Math.min(u, 0.3) * 0.5) } }], [1.0, {}]]);
      assert.equal(timer(), false, 'a pinch-drag does not start it');
      assert.ok(Math.abs(s.state().windows[0].cu - before) > 0.05, 'it dragged the window');
      // A pinch held longer than PINCH_TAP_S is not a tap either.
      s.run([[0.6, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), false);
      // A double pinch restores the window and does nothing to the timer (its first pinch was a short one: taken back).
      const acts = s.run(dbl());
      assert.ok(names(acts).includes('restore'), names(acts).join());
      assert.equal(timer(), false);
      // Running, it stays on for TIMER_S + DONE_S whatever happens; a tap during "Done" stops it.
      s.run([[0.15, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), true);
      s.run([[C.TIMER_S + 10, {}]], 1);
      assert.equal(timer(), true, 'at zero it says Done for a minute (the view); the brain keeps the timer');
      s.run([[0.15, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), false, 'a tap in the Done minute stops it');
      s.run([[C.TIMER_S, {}]], 1);
      s.run([[0.15, { right: R1 }], [1.0, {}]]);
      assert.equal(timer(), true, 'after the Done minute a tap starts a new one');
   });

   await check('kinds photo: a short pinch shows the next picture of PHOTOS (one today: it stays), the list is in config.js', () => {
      assert.deepEqual(C.PHOTOS, ['photos/me.png']);
      const R1 = { pose: 'pinch', at: RI.at };
      const s = withKind('photo');
      assert.deepEqual(s.run([[0.2], [0.15, { right: R1 }], [1.0, {}]]).filter(x => x.act === 'photo'), [{ act: 'photo', id: 1, index: 0 }]);
      const two = withKind('photo', {}, { ...CFG, PHOTOS: ['a.png', 'b.png'] });
      const idx = [];
      for (let i = 0; i < 3; i++) idx.push(...two.run([[i ? 0 : 0.2], [0.15, { right: R1 }], [1.0, {}]]).filter(x => x.act === 'photo').map(x => x.index));
      assert.deepEqual(idx, [1, 0, 1]);
   });

   await check('shelf: three balls on the anchor wall; a fist that closes at one makes a held window of its kind (0.9 m wide, 16:10) and the ball stays; four windows refuse it', () => {
      const s = aligned();
      const balls = s.state().shelf;
      assert.deepEqual(balls.map(b => b.kind), ['board', 'clock', 'photo']);
      assert.equal(C.SHELF_NEW_W, 0.9);
      assert.deepEqual(C.SHELF_AT, { wall: 0, cu: 3.6, cv: 1.25 });
      balls.forEach((b, i) => {
         near(b.pos[0], C.SHELF_AT.cu + (i - 1) * C.SHELF_GAP, 1e-9); near(b.pos[1], C.SHELF_AT.cv, 1e-9); near(b.pos[2], C.SHELF_OUT, 1e-9);
      });
      for (const [i, kind] of ['board', 'clock', 'photo'].entries()) {
         const t = aligned();
         const fist = fistAtRoom(balls[i].pos);
         const acts = t.run([[0.3, { right: fist }], [0.6, { right: fist }]]);
         assert.ok(names(acts).includes('create') && names(acts).includes('fold'), names(acts).join());
         const st = t.state();
         assert.equal(st.windows.length, 1);
         const w = st.windows[0];
         assert.equal(w.kind, kind);
         assert.equal(w.state, 'held', 'folded into the fist at once');
         assert.equal(st.held.right, w.id);
         assert.equal(w.wall, 0);
         near(w.w, C.SHELF_NEW_W, 1e-9); near(w.h, C.SHELF_NEW_W / C.ASPECT, 1e-9);
         assert.deepEqual(st.shelf, balls.map(b => ({ kind: b.kind, pos: b.pos })), 'the ball stays on the shelf');
         assert.deepEqual(t.app.snapshot().shelf.shown, true);
         if (i === 1) {                                                // let go of the clock: it falls, rests, flies home and unfolds as a clock
            t.run([[0.3, { right: { pose: 'open', at: fist.at } }], [8, {}]]);
            assert.deepEqual([t.state().windows[0].kind, t.state().windows[0].state], ['clock', 'open']);
         }
      }
      // A fist farther than GRAB_R from every ball takes nothing; at four windows the shelf refuses.
      const far = aligned();
      far.run([[0.3, { right: fistAtRoom([1, 1.2, 1]) }], [0.6, { right: fistAtRoom([1, 1.2, 1]) }]]);
      assert.equal(far.state().windows.length, 0);
      const four = aligned();
      four.app.load(kindRoom([0, 1, 2, 3].map(i => ({ id: i + 1, wall: i, cu: 1.5, cv: 1.5, w: 0.8, h: 0.5, text: '' }))));
      const fist = fistAtRoom(balls[0].pos);
      const refused = four.run([[0.4, { right: fist }]]);
      assert.deepEqual(refused.filter(a => a.act === 'createRefused').map(a => [a.reason, a.kind, a.shelf]), [['four windows at most', 'board', true]]);
      assert.equal(four.state().windows.length, 4);
      assert.equal(four.state().held.right, null);
      assert.equal(four.state().flash, true, 'the dot flashes red');
      four.run([[0.6, { right: fist }]]);
      assert.equal(four.state().windows.length, 4, 'the fist that stays closed asks no more');
      // In align mode there is no shelf to take from.
      assert.equal(sim().app.snapshot().shelf.shown, false);
   });

   console.log(`${passed} walls checks passed.`);
   if (failed.length) { console.log(`${failed.length} FAILED:\n - ` + failed.join('\n - ')); process.exit(1); }
})().catch(err => { console.error(err); process.exit(1); });
