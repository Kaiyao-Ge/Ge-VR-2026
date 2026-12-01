// Playwright test: the "walls as screens" scene in a real browser (headless Chromium), served by the class server (start it
// first; XR_TEST_URL defaults to http://localhost:2026/). The pages of phases A-G are forced to the headset role (?wallsRole=headset: a
// page that is not in an XR session is the laptop otherwise), but there are no hands on a laptop browser, so the test is the
// hands. `wallsDebug.feed(frame)` hands the scene one frame of head and hand joints (in the model frame, exactly what the
// hardware layer reads) and runs it at once; `wallsDebug.state()` says what the scene thinks. Nothing is written to the
// repository: the WebSocket is routed to a fake relay, `/set` and `/log` are recorded and answered here, and the GET of
// `wallsRoom.json` is answered from what the last `/set` of the test wrote (404 until then, as the class server does).
// Phases:
//   A  the scene opens in align mode; two corner touches (the index tip of one hand, a pinch of the other) and a double pinch
//      give use mode with the expected pose; one pinch does not end align mode; the world is where it was.
//   B  a double pinch at an empty wall point creates a window of the size `standardRect` gives; a pinch-drag moves it; a fist and
//      a fast flick toward another wall throws it with simple physics (THROW_GAIN times the hand's speed, gravity): through folding /
//      held / flying / unfolding to open on the wall it flies at.
//   C  the server log has every gesture event (never the wall hover) and every action; nothing is saved before a change, and the
//      room is saved a second after the last one; a reload brings the window back from `wallsRoom.json` after the alignment.
//   D  four windows: at most 20 drawn nodes and 4 canvases of its own, the fifth refused, and the textures given back on leaving.
//   E  the world does not move: a thumb-to-pinky pinch (the framework's world drag) fed through the framework's own path moves the
//      world in another scene, and leaves `worldCoords` at identity in this one.
//   F  hands that are not tracked give no gesture; no console error anywhere; a screenshot of the room (WALLS_SHOTS=<dir>).
//   G  the saved room is never overwritten by a state that is not the author's (a late GET, a failing GET, a change on leaving).
//   I  feedback in the headset (the final review): the align panel for each step with a ball on each corner taken, a second corner
//      that is too far from the first refused (red flash, said on the panel, the step kept), a pinch with the corner hand still at the
//      first corner only told to walk, hands that are not tracked doing nothing, both strict fists raised in front of the face starting the corners over,
//      and in use mode no panel, the wall squares hidden, the edges at half opacity; tuning numbers (gap, reach, the closest a tip
//      came) in the server log; an empty window's two lines of hands help; a window refused or saving blocked: the dot is red.
//   J  the second headset session: a head ray that leaves over the ceiling still gives a dot on the wall (clamped) and a window made there; an
//      empty room in use mode shows the head-locked how-to panel (on the canvas of the last window slot: five canvases all the while, the
//      panel never on a window and no window on the panel), red with the reason on a refused window, gone with the first window and back
//      when the last one is closed; the head ray and the cursor are in the log (create, look lines).
//   K  the bin: a window dropped into it from the fist is gone and state() shows the bin full (the plain ball in its opening, the rim not lit);
//      with the head ray on the bin the dot sits on it and its rim lights up; a double pinch there sends the window out of the bin to its old
//      place (the bin empty again, saved); a second one is refused (red); the bin is three drawn nodes (and a ball while full), five canvases;
//      a picture of the bin (WALLS_SHOTS: walls-bin.png).
//   H  the keyboard, with TWO pages on the real class server: a laptop page (no role asked for) and a headset page. The laptop page
//      loads and saves nothing, runs no gesture and says what it does; real keys typed on it arrive in the selected window of the
//      headset page in order (and do not toggle the viewer's header); a fed touch on a wall key presses it once; gestures and touches
//      fed within a second of a key are ignored, and work after; Close removes the window; a touch held on an empty spot moves the
//      strip and the saved room has its place; a picture of the strip and a window typed into.
//   L  more kinds of window (HW11 task 11): a board, a clock and a photo are taken from the shelf on the anchor wall with a fist (fed hands) and
//      thrown (the kind kept through fold, throw and landing): three windows of three kinds, five canvases, drawn within 20 nodes, no error; a touch
//      on the board draws a stroke (repainted, saved with the room, kind and strokes); the photo's canvas has the picture of photos/me.png;
//      a picture of the three on their walls (WALLS_SHOTS: walls-kinds.png).
// Run with NODE_PATH pointing to an installation containing playwright (see the commands in doc/hw11-plan.md).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SHOTS = process.env.WALLS_SHOTS || '';
const POSTS = new Set(['/log', '/set']);

// ---- a relay like the classroom's, the pages with their routes ----------------------------------------------------------

const makeRelay = url => {
   const socketURL = `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}/`;
   const peers = new Map();
   const announce = () => { for (const peer of peers.values()) peer.send(JSON.stringify({ global: 'clients', value: [...peers.keys()] })); };
   const join = async (page, id) => {
      await page.routeWebSocket(socketURL, socket => {
         peers.set(id, socket);
         socket.send(JSON.stringify({ type: 'welcome', clientID: id }));
         announce();
         socket.onMessage(data => { for (const [other, peer] of peers) if (other !== id) peer.send(data); });
         socket.onClose(() => { if (peers.get(id) === socket) { peers.delete(id); announce(); } });
      });
   };
   return { join };
};

// The "file" wallsRoom.json of the fake server: what the last /set wrote, or nothing.
const makeDisk = () => ({ text: null });

// The text field of a multipart form body (the class server's client sends `key`, `value` and `log` that way).
const field = (body, name) => { const m = new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body || ''); return m ? m[1] : null; };

// options: delayGet (ms: the GET of wallsRoom.json is answered this late), abortGet (the GET fails at the network level, every time).
// `real`: the page keeps its own WebSocket to the class server instead of the fake relay (phase H).
const makePage = async (browser, relay, id, name, disk, { delayGet = 0, abortGet = false, real = false, ...options } = {}) => {
   const page = await browser.newPage({ viewport: { width: 960, height: 600 }, ...options });
   page.setDefaultTimeout(20000);
   const rec = { page, id, name, errors: [], logs: [], saves: [], sets: 0 };
   page.on('pageerror', e => { if (!['Empty gltf model', 'Requested device not found'].includes(e.message)) rec.errors.push(`${name}: ${e.message}\n${String(e.stack || '').split('\n').slice(0, 6).join('\n')}`); });
   page.on('console', m => {
      if (m.type() !== 'error') return;
      if (/404/.test(m.text()) && /\.json(\?|$)/.test(m.location().url || '')) return;       // the saved room that is not there yet
      if (abortGet && /ERR_FAILED/.test(m.text()) && /wallsRoom\.json/.test(m.location().url || '')) return;   // the GET this page was told to lose
      if (/^(Empty gltf model|Failed to acquire camera feed|Requested device not found)/.test(m.text())) return;
      rec.errors.push(`${name}: ${m.text()} (${JSON.stringify(m.location())})`);
   });
   page.on('request', r => { if (r.method() === 'POST' && !POSTS.has(new URL(r.url()).pathname)) rec.errors.push(`${name}: unexpected POST ${r.url()}`); });
   if (!real) await relay.join(page, id);
   await page.route('**/set', async route => {
      const body = route.request().postData() || '';
      const key = field(body, 'key'), value = field(body, 'value');
      rec.sets++;
      if (key === 'wallsRoom.json' && value !== null) { rec.saves.push({ at: performance.now(), value: JSON.parse(value), text: value }); disk.text = value; }
      await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
   });
   await page.route('**/log', async route => {
      for (const line of String(field(route.request().postData(), 'log') || '').split(/\r?\n/)) {
         const m = /^walls (\{.*\})$/.exec(line);
         if (m) rec.logs.push(JSON.parse(m[1]));
      }
      await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
   });
   rec.gets = 0;
   await page.route('**/wallsRoom.json*', async route => {
      rec.gets++;
      if (abortGet) return route.abort('failed');
      if (delayGet) await new Promise(done => setTimeout(done, delayGet));
      return disk.text === null
         ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Cannot GET /wallsRoom.json' })
         : route.fulfill({ status: 200, contentType: 'application/json', body: disk.text });
   });
   return rec;
};

const run = (rec, f, a) => rec.page.evaluate(f, a);
const BIN = 3;        // the drawn nodes of the bin (an open tube, its opening, its rim), always there; a plain ball in its opening is one more while it holds a window
const SHELF = 4;      // the drawn nodes of the shelf in use mode (the plank under the balls, and the three balls)
const until = async (rec, f, a, tries = 300) => {
   for (let n = 0; n < tries; n++) { const v = await run(rec, f, a); if (v) return v; await rec.page.waitForTimeout(100); }
   throw new Error(`${rec.name} never became: ${f}`);
};
const untilLog = async (rec, test, tries = 100) => {
   for (let n = 0; n < tries; n++) { const l = rec.logs.find(test); if (l) return l; await rec.page.waitForTimeout(100); }
   throw new Error(`${rec.name}: no log line like ${test}: ${JSON.stringify(rec.logs.slice(-12))}`);
};
const noPageErrors = rec => {
   if (rec.errors.length) console.error(`PAGE ERRORS of ${rec.name} at ${new Date().toISOString()}:\n` + JSON.stringify(rec.errors, null, 1));
   assert.deepEqual(rec.errors, [], rec.name + ' had no page errors');
};
const scene = async (rec, name) => {
   await rec.page.getByText(name, { exact: true }).click();
   await rec.page.evaluate(() => document.querySelector('details')?.removeAttribute('open'));
};
const asRole = (url, role) => { const u = new URL(url.href); if (role) u.searchParams.set('wallsRole', role); return u; };
const open = async (rec, url, role = null) => {
   await rec.page.goto(asRole(url, role).href);
   await until(rec, () => window.clientID !== undefined && window.clients?.length > 0);
};
// The value of f once it has been the same three times, 400 ms apart (the page makes a few textures of its own in its first seconds).
const stable = async (rec, f) => {
   let last, same = 0;
   for (let n = 0; n < 100; n++) {
      const v = JSON.stringify(await run(rec, f));
      same = v === last ? same + 1 : 0; last = v;
      if (same >= 3) return JSON.parse(v);
      await rec.page.waitForTimeout(400);
   }
   throw new Error(`${rec.name}: ${f} never settled (${last})`);
};
// role: 'headset' (the default: the pages of the tests are the headset), 'laptop', or null for the page's own choice (a laptop browser: the laptop).
const enter = async (rec, url, role = 'headset') => {
   await open(rec, url, role);
   rec.base = await stable(rec, () => ({ canvases: Object.keys(window._canvas_txtr || {}).length, channels: new Set(window.txtrChannel).size }));
   await scene(rec, 'walls');
   await until(rec, () => !!(window.wallsDebug && window.wallsDebug.state));
};
const frames = (rec, n = 6) => run(rec, n => new Promise(done => { let k = 0; const f = () => ++k >= n ? done() : requestAnimationFrame(f); f(); }), n);

// ---- a synthetic hand (the model of tests/walls.test.cjs) and the geometry of the room --------------------------------

const KNUCKLE = [
   { x: -0.030, z: 0.095, len: [0.042, 0.025, 0.021] },
   { x: -0.010, z: 0.098, len: [0.046, 0.028, 0.022] },
   { x: 0.010, z: 0.094, len: [0.043, 0.026, 0.021] },
   { x: 0.028, z: 0.088, len: [0.034, 0.020, 0.018] },
];
const fingerJoints = (k, curl) => {
   const a1 = curl * 1.5, a2 = a1 + curl * 1.75, a3 = a2 + curl * 1.2;
   const along = (p, a, len) => [p[0], p[1] - Math.sin(a) * len, p[2] + Math.cos(a) * len];
   const base = [k.x, 0, k.z], j2 = along(base, a1, k.len[0]), j3 = along(j2, a2, k.len[1]), tip = along(j3, a3, k.len[2]);
   return [[k.x * 0.6, 0, k.z * 0.45], base, j2, j3, tip];
};
const OPEN_THUMB = [[-0.020, -0.005, 0.030], [-0.040, -0.005, 0.058], [-0.055, 0, 0.082], [-0.065, 0, 0.100]];
const POSES = {
   open: { curls: [0, 0, 0, 0], gap: 0.09 },
   pinch: { curls: [0.5, 0.15, 0.15, 0.15], gap: 0.01 },
   fist: { curls: [1, 1, 1, 1], gap: 0.012 },
   point: { curls: [0, 1, 1, 1], gap: 0.08 },
};
// hand(pose, { at: the wrist, tip: put the index tip here instead }) -> { joints: [25 x [x, y, z]] }
const hand = (pose, o = {}) => {
   if (pose === 'collapsed') return { joints: Array.from({ length: 25 }, () => [...(o.at || [0, 1.681, 0.5])]) };     // a hand that is not tracked: every joint at one point
   const P = POSES[pose];
   const joints = new Array(25);
   joints[0] = [0, 0, 0];
   P.curls.forEach((c, i) => fingerJoints(KNUCKLE[i], c).forEach((p, j) => { joints[5 * (i + 1) + j] = p; }));
   const target = [0, 1, 2].map(k => joints[9][k] + P.gap * [-0.8, 0.6, 0][k]);
   OPEN_THUMB.forEach((p, n) => { joints[1 + n] = p.map((x, k) => x + (target[k] - OPEN_THUMB[3][k]) * (n + 1) / 4); });
   const shift = o.tip ? [0, 1, 2].map(k => o.tip[k] - joints[9][k]) : (o.at || [0, 1, 0]);
   return { joints: joints.map(p => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]]) };
};

// The room pose of the model frame: model = rotY(yaw) room + (tx, 0, tz), rotY as Clay's mRotateY.
const toModel = (pose, p) => { const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw); return [c * p[0] + s * p[2] + pose.tx, p[1], -s * p[0] + c * p[2] + pose.tz]; };
const dirModel = (pose, d) => { const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw); return [c * d[0] + s * d[2], d[1], -s * d[0] + c * d[2]]; };
const yawOf = (dx, dz) => Math.atan2(-dz, dx) || 0;

const poseOf = st => st.pose;

// Two fists raised in front of the face (the sign to start over): the wrists 25 cm in front of the head, 12 cm to each side and 15 cm down.
const faceFists = head => {
   const f = Math.hypot(head.d[0], head.d[2]), fx = head.d[0] / f, fz = head.d[2] / f;
   const at = side => [head.o[0] + 0.25 * fx - side * 0.12 * fz, head.o[1] - 0.15, head.o[2] + 0.25 * fz + side * 0.12 * fx];
   return { left: { pose: 'fist', at: at(-1) }, right: { pose: 'fist', at: at(1) } };
};

// The pose that puts the real camera at room point `eye` looking along room direction `look` (both horizontal).
const poseFor = (camera, eye, look) => {
   const f = [camera.d[0], 0, camera.d[2]];
   const yaw = yawOf(f[0], f[2]) - yawOf(look[0], look[2]);
   const c = Math.cos(yaw), s = Math.sin(yaw);
   return { yaw, tx: camera.o[0] - (c * eye[0] + s * eye[2]), tz: camera.o[2] - (-s * eye[0] + c * eye[2]) };
};

// ---- playing frames into the scene --------------------------------------------------------------------------------------

// The state of the scene, plus a clock of frame times (the scene runs on the `t` of the frames it is fed).
const mkPlayer = rec => {
   const p = { rec, t: 100, head: null, idle: { left: null, right: null }, dt: 1 / 30 };
   const spec = (s, u) => s && hand(s.pose, { at: typeof s.at === 'function' ? s.at(u) : s.at, tip: typeof s.tip === 'function' ? s.tip(u) : s.tip });
   // steps: [seconds, { left, right, head }], a hand left out is idle, null is a hand that is not tracked.
   p.frames = steps => {
      const out = [];
      for (const [dur, st = {}] of steps) {
         const n = Math.max(1, Math.round(dur / p.dt));
         for (let i = 0; i < n; i++) {
            p.t += p.dt;
            const u = i * p.dt;
            out.push({ t: p.t, head: 'head' in st ? st.head : p.head,
               hands: { left: spec('left' in st ? st.left : p.idle.left, u), right: spec('right' in st ? st.right : p.idle.right, u) } });
         }
      }
      return out;
   };
   // Plays them and returns, for each frame, "mode|state,state,..." (the states of the windows).
   p.play = async steps => {
      const fs_ = p.frames(steps);
      return run(rec, list => list.map(f => { wallsDebug.feed(f); const s = wallsDebug.state(); return s.mode + '|' + s.windows.map(w => w.state).join(','); }), fs_);
   };
   // Plays them and returns the actions that the scene reports for every frame (in order).
   p.acts = async steps => run(rec, list => list.flatMap(f => wallsDebug.feed(f)), p.frames(steps));
   p.state = () => run(rec, () => wallsDebug.state());
   return p;
};

(async () => {
   const url = new URL(process.env.XR_TEST_URL || 'http://localhost:2026/');
   const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
   const pages = [];
   const keep = rec => { pages.push(rec); return rec; };
   const close = async rec => { await rec.page.close(); pages.splice(pages.indexOf(rec), 1); };
   let passed = 0;
   // WALLS_ONLY=<regex> runs only the checks whose name matches (the phases A-F lean on each other, G does not).
   const only = process.env.WALLS_ONLY ? new RegExp(process.env.WALLS_ONLY) : null;
   // WALLS_KEEP_GOING=1 runs on after a failed check and lists them at the end (the checks lean on each other, so later ones may fail with it).
   const failed = [];
   const check = async (name, fn) => {
      if (only && !only.test(name)) return;
      try { await fn(); passed++; console.log('ok -', name); } catch (e) {
         if (!process.env.WALLS_KEEP_GOING) throw e;
         failed.push(name); console.log('FAIL -', name, '::', String(e.message).split('\n').slice(0, 2).join(' | ').slice(0, 220));
      }
   };
   const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} vs ${b}`);
   try {
      const relay = makeRelay(url);
      const disk = makeDisk();
      let rec = keep(await makePage(browser, relay, 0, 'walls', disk));
      await enter(rec, url);
      await frames(rec, 4);
      let P = mkPlayer(rec);
      const cfg = await run(rec, async () => { const c = await import('/js/scenes/walls/config.js'); return { L: c.ROOM.length, D: c.ROOM.depth, H: c.ROOM.height, ...c }; });
      const L = cfg.L, D = cfg.D, H = cfg.H;
      const EX = L / 2, EZ = Math.min(2.0, D * 2 / 3);      // where the viewer stands in the room: the middle of the anchor wall, 2 m from it (less in a small room)

      // ---- A: align mode, two corners, a double pinch -------------------------------------------------------------------
      let pose, eye, HEADS, C0, C1;
      await check('A: the scene opens in align mode, with no window, the world in place, nothing saved or asked of the server', async () => {
         const st = await P.state();
         assert.equal(st.mode, 'align');
         assert.equal(st.step, 0);
         assert.deepEqual(st.windows, []);
         assert.equal(st.selected, null);
         assert.deepEqual(st.worldCoords, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
         assert.ok(st.camera && st.camera.o.every(Number.isFinite) && st.camera.d.every(Number.isFinite), 'the real head is read from the views');
         assert.ok(st.drawn > 0 && st.drawn <= 20, `drawn nodes in align mode: ${st.drawn}`);
         assert.equal(st.wallsShown, 4, 'the four wall squares are drawn in align mode');
         assert.equal(st.edgeOpacity, cfg.EDGE_OPACITY.align);
         assert.equal(rec.saves.length, 0, 'nothing saved at the start');
         assert.equal(await run(rec, () => typeof wallsDebug.feed), 'function');
         // Hands that are not tracked (a laptop page): none are read, and no gesture comes of them.
         await frames(rec, 10);
         assert.equal((await P.state()).hands, null, 'a laptop page has no hands');
         assert.equal(rec.logs.filter(l => l.ev === 'gesture').length, 0);
      });

      await check('A: two corner touches and a double pinch put the scene in use mode with the pose of the room', async () => {
         const cam = (await P.state()).camera;
         eye = [EX, cam.o[1], EZ];
         pose = poseFor(cam, eye, [0, 0, -1]);
         const m = p => toModel(pose, p);
         HEADS = { wall0: { o: m(eye), d: dirModel(pose, [0, 0, -1]) }, wall1: { o: m(eye), d: dirModel(pose, [1, 0, 0]) },
                   wall2: { o: m(eye), d: dirModel(pose, [0, 0, 1]) }, wall3: { o: m(eye), d: dirModel(pose, [-1, 0, 0]) } };
         near(HEADS.wall0.o[0], cam.o[0], 1e-9); near(HEADS.wall0.o[2], cam.o[2], 1e-9);
         P.head = HEADS.wall0;
         const idleL = { pose: 'open', at: m([EX - 0.4, 1.1, EZ - 0.6]) }, idleR = { pose: 'open', at: m([EX + 0.4, 1.1, EZ - 0.6]) };
         P.idle = { left: idleL, right: idleR };
         P.m = m; P.idleL = idleL; P.idleR = idleR;
         C0 = m([0, 1.2, 0]); C1 = m([L, 1.2, 0]);
         const pinchR = { pose: 'pinch', at: idleR.at };
         const point = tip => ({ pose: 'point', tip });
         await P.play([[0.5]]);
         await P.play([
            [0.3, { left: point(C0) }], [0.2, { left: point(C0), right: pinchR }], [0.3, { left: point(C0) }],
            [0.4, { left: point(C1) }], [0.2, { left: point(C1), right: pinchR }], [0.9, { left: point(C1) }],
         ]);
         let st = await P.state();
         assert.equal(st.mode, 'align', 'two corners do not end align mode');
         assert.equal(st.step, 2);
         near(st.pose.yaw, pose.yaw, 1e-6, 'yaw'); near(st.pose.tx, pose.tx, 1e-6, 'tx'); near(st.pose.tz, pose.tz, 1e-6, 'tz');
         near(st.error, 0, 1e-6, 'error');
         // One pinch does not end it; a double pinch does.
         await P.play([[0.3, { right: pinchR }], [0.6]]);
         assert.equal((await P.state()).mode, 'align');
         const dbl = [[0.15, { right: pinchR }], [0.15], [0.15, { right: pinchR }], [0.4]];
         await P.play(dbl);
         st = await P.state();
         assert.equal(st.mode, 'use');
         near(st.pose.yaw, pose.yaw, 1e-6); near(st.pose.tx, pose.tx, 1e-6);
         assert.deepEqual(st.worldCoords, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 'the world did not move');
         // Use mode: the edges at half opacity (seen against the passthrough), the wall squares hidden, and the how-to panel of the empty room.
         assert.equal(st.edgeOpacity, cfg.EDGE_OPACITY.use);
         assert.equal(st.wallsShown, 0, 'the wall squares are hidden in use mode');
         assert.equal(st.hint.tag, 'WALLS', 'the room is empty: the how-to panel');
         assert.deepEqual(st.hint.lines, ['Look at a wall: the yellow dot shows where.', 'Double-pinch (two quick pinches) to open a window.']);
         P.dbl = dbl;
         // The pointing hand's index tip was the corner: the scene saw the corner pinches as actions with the corner in them.
         assert.equal(st.cursor.wall, 0);
         near(st.cursor.cu, L / 2, 1e-6); near(st.cursor.dist, EZ, 1e-6);
      });

      // ---- B: create, drag, fold and throw ------------------------------------------------------------------------------
      let win;
      await check('B: a double pinch at an empty wall point creates a window of the size standardRect gives, selected', async () => {
         assert.equal((await P.state()).windows.length, 0);
         await P.play(P.dbl);
         const st = await P.state();
         assert.equal(st.windows.length, 1);
         win = st.windows[0];
         const expected = await run(rec, async () => {
            const W = await import('/js/scenes/walls/windows.js'), Rm = await import('/js/scenes/walls/room.js'), C = await import('/js/scenes/walls/config.js');
            const s = wallsDebug.state(), cam = s.head;
            const w = Rm.walls(), pose = s.pose;
            const o = Rm.toRoom(pose, cam.o), d = Rm.dirToRoom(pose, cam.d);
            const hit = Rm.rayWallHit({ o, d }, w);
            return W.standardRect(o, hit, w, C);
         });
         near(win.w, expected.w, 1e-6, 'w'); near(win.h, expected.h, 1e-6, 'h'); near(win.cu, expected.cu, 1e-6, 'cu'); near(win.cv, expected.cv, 1e-6, 'cv');
         assert.equal(win.wall, 0);
         assert.equal(win.state, 'open');
         // 67.2 degrees across at the distance of the wall, or as big as the wall takes (5 cm margins, 16:10).
         near(win.w, Math.min(2 * EZ * Math.tan(96 * 0.7 / 2 * Math.PI / 180), L - 2 * cfg.MARGIN, (H - 2 * cfg.MARGIN) * 1.6), 1e-6, 'a standard window');
         near(win.w / win.h, 1.6, 1e-9);
         assert.equal(st.selected, win.id);
         assert.equal(st.hover, win.id, 'the head ray is on it');
      });

      await check('B: a pinch-drag moves the window along its wall by DRAG_GAIN times the hand', async () => {
         const dirx = dirModel(pose, [1, 0, 0]);
         const at0 = P.m([EX, 1.1, EZ - 1.0]);
         const pinchAt = d => ({ pose: 'pinch', at: at0.map((x, k) => x + dirx[k] * d) });
         const steps = [[0.3, { right: pinchAt(0) }]];
         for (let i = 1; i <= 15; i++) steps.push([1 / 30, { right: pinchAt(0.1 * i / 15) }]);
         steps.push([0.2, { right: pinchAt(0.1) }], [0.3]);
         await P.play(steps);
         const w1 = (await P.state()).windows[0];
         near(w1.cu - win.cu, cfg.DRAG_GAIN * 0.1, 1e-6, 'moved by gain x hand');
         near(w1.cv, win.cv, 1e-6, 'height unchanged');
         assert.equal(w1.w, win.w);
         win = w1;
      });

      await check('B: a fist then a fast flick toward another wall: folding, held, flying, unfolding, open on the other wall', async () => {
         const dirx = dirModel(pose, [1, 0, 0]);
         const fistAt = P.m([EX, 1.2, EZ - 0.7]);
         const at = d => fistAt.map((x, k) => x + dirx[k] * d);
         const steps = [[0.3, { right: { pose: 'fist', at: at(0) } }], [0.6, { right: { pose: 'fist', at: at(0) } }]];
         for (let i = 1; i <= 6; i++) steps.push([1 / 30, { right: { pose: 'fist', at: at(2.0 * i / 30) } }]);
         steps.push([0.2, { right: { pose: 'open', at: at(0.5) } }], [3.0]);
         const seen = await P.play(steps);
         const sequence = [];
         for (const s of seen) { const state = s.split('|')[1]; if (sequence[sequence.length - 1] !== state) sequence.push(state); }
         assert.deepEqual(sequence, ['open', 'folding', 'held', 'flying', 'unfolding', 'open'], 'through every state, in order');
         const w1 = (await P.state()).windows[0];
         assert.equal(w1.wall, 1, 'it landed on the wall it was thrown at');
         assert.equal(w1.id, win.id);
         assert.ok(w1.cu - w1.w / 2 >= cfg.MARGIN - 1e-9 && w1.cu + w1.w / 2 <= D - cfg.MARGIN + 1e-9, 'inside its new wall');
         near(w1.w / w1.h, 1.6, 1e-9);
         win = w1;
      });

      // ---- C: the server log, saving, reload ----------------------------------------------------------------------------
      let lastChange;
      await check('C: every gesture event and every action reaches the server log, and the wall hover does not', async () => {
         await untilLog(rec, l => l.ev === 'action' && l.act === 'landed');
         const gestures = new Set(rec.logs.filter(l => l.ev === 'gesture').map(l => l.type));
         for (const t of ['pinchDown', 'pinchUp', 'doublePinch', 'fistDown', 'fistUp']) assert.ok(gestures.has(t), `gesture ${t} logged`);
         assert.ok(!gestures.has('touchHover'), 'the hover (every frame) is not logged');
         // The numbers that the thresholds are tuned by: the gap and the reach at every pinch and fist event.
         for (const t of ['pinchDown', 'pinchUp', 'fistDown', 'fistUp']) {
            const l = rec.logs.find(x => x.ev === 'gesture' && x.type === t && !x.lost);
            assert.ok(l && Number.isFinite(l.gap) && Number.isFinite(l.reach), `${t} has its gap and reach in the log: ${JSON.stringify(l)}`);
         }
         const acts = new Set(rec.logs.filter(l => l.ev === 'action').map(l => l.act));
         for (const a of ['cornerTaken', 'aligned', 'useMode', 'create', 'dragStart', 'dragEnd', 'fold', 'throw', 'landed']) assert.ok(acts.has(a), `action ${a} logged`);
         const th = rec.logs.find(l => l.act === 'throw');
         assert.ok(Number.isFinite(th.speed) && th.v.length === 3 && th.v[0] > 1 && th.aim === cfg.THROW_AIM, JSON.stringify(th));
         assert.ok(rec.logs.length < 400, `throttled: ${rec.logs.length} lines`);
      });

      await check('C: the room is saved a second after the last change, not before, with the text and without run-time fields', async () => {
         await run(rec, id => wallsDebug.setText(id, 'hello walls'), win.id);
         lastChange = performance.now();
         await P.play([[0.3]]);
         await rec.page.waitForTimeout(500);
         // (the saves of the earlier steps may have come; this one has not, the debounce is not over)
         const before = rec.saves.filter(s => s.at >= lastChange && s.value.windows[0].text === 'hello walls').length;
         assert.equal(before, 0, 'not within a second of the last change');
         for (let n = 0; n < 60 && !rec.saves.some(s => s.value.windows[0] && s.value.windows[0].text === 'hello walls'); n++) await rec.page.waitForTimeout(100);
         const saved = rec.saves.find(s => s.value.windows[0] && s.value.windows[0].text === 'hello walls');
         assert.ok(saved, 'saved');
         assert.ok(saved.at - lastChange >= 900 && saved.at - lastChange < 4000, `saved ${Math.round(saved.at - lastChange)} ms after the change`);
         assert.equal(saved.value.v, 1);
         assert.equal(saved.value.windows.length, 1);
         const sw = saved.value.windows[0];
         assert.deepEqual(Object.keys(sw).sort(), ['cu', 'cv', 'h', 'id', 'text', 'w', 'wall']);
         assert.equal(sw.wall, 1);
         near(sw.cu, win.cu, 1e-9); near(sw.w, win.w, 1e-9);
      });

      await check('C: a reload brings the window back from wallsRoom.json after the alignment, in room coordinates', async () => {
         const was = (await P.state()).windows[0];
         noPageErrors(rec);
         await close(rec);
         const again = keep(await makePage(browser, relay, 1, 'walls2', disk));
         await enter(again, url);
         const Q = mkPlayer(again);
         const st0 = await Q.state();
         assert.equal(st0.mode, 'align');
         assert.deepEqual(st0.windows, [], 'not before the alignment');
         const cam = st0.camera;
         const pose2 = poseFor(cam, [EX, cam.o[1], EZ], [0, 0, -1]);
         const m = p => toModel(pose2, p);
         const idleR = { pose: 'open', at: m([EX + 0.4, 1.1, EZ - 0.6]) };
         Q.idle = { left: { pose: 'open', at: m([EX - 0.4, 1.1, EZ - 0.6]) }, right: idleR };
         Q.head = { o: m([EX, cam.o[1], EZ]), d: dirModel(pose2, [0, 0, -1]) };
         Q.m = m; Q.idleR = idleR;
         const pinchR = { pose: 'pinch', at: idleR.at }, point = tip => ({ pose: 'point', tip });
         await Q.play([[0.3, { left: point(m([0, 1.2, 0])) }], [0.2, { left: point(m([0, 1.2, 0])), right: pinchR }], [0.4, { left: point(m([L, 1.2, 0])) }],
                       [0.2, { left: point(m([L, 1.2, 0])), right: pinchR }], [0.9, { left: point(m([L, 1.2, 0])) }]]);
         assert.deepEqual((await Q.state()).windows, [], 'still not: the alignment is not over');
         await Q.play([[0.15, { right: pinchR }], [0.15], [0.15, { right: pinchR }], [0.5]]);
         const st = await Q.state();
         assert.equal(st.mode, 'use');
         assert.equal(st.windows.length, 1, 'the window is back');
         const w = st.windows[0];
         assert.deepEqual([w.id, w.wall, w.text], [was.id, was.wall, 'hello walls']);
         for (const k of ['cu', 'cv', 'w', 'h']) near(w[k], was[k], 1e-9, k);
         assert.equal(w.state, 'open');
         await again.page.waitForTimeout(1500);
         assert.equal(again.saves.length, 0, 'loading the room is not a change: nothing is saved');
         // The rest of the test goes on with this page.
         rec = again; P = Q; pose = pose2; P.m = m; P.idleR = idleR;
      });

      // ---- D: four windows, the node and canvas budget, the textures given back ------------------------------------------
      await check('D: four windows draw at most 20 nodes and use five canvases of their own (with the key strip); the fifth is refused', async () => {
         const m = P.m;
         const eyeNow = (await P.state()).head.o;
         const heads = { wall0: { o: eyeNow, d: dirModel(pose, [0, 0, -1]) }, wall1: { o: eyeNow, d: dirModel(pose, [1, 0, 0]) },
                         wall2: { o: eyeNow, d: dirModel(pose, [0, 0, 1]) }, wall3: { o: eyeNow, d: dirModel(pose, [-1, 0, 0]) } };
         const dbl = [[0.15, { right: { pose: 'pinch', at: P.idleR.at } }], [0.15], [0.15, { right: { pose: 'pinch', at: P.idleR.at } }], [0.4]];
         // (the thrown window sits on wall 1: three more, on walls 0, 2 and 3)
         for (const k of ['wall0', 'wall2', 'wall3']) { P.head = heads[k]; await P.play([[0.2], ...dbl]); }
         const st = await P.state();
         assert.equal(st.windows.length, 4);
         assert.deepEqual(st.windows.map(w => w.wall).sort(), [0, 1, 2, 3]);
         assert.ok(st.drawn <= 20, `drawn nodes with 4 windows: ${st.drawn}`);
         // Counted again from the model itself (every node that has a mesh and is not hidden, below the model), not by the view.
         const model = await run(rec, () => { const kids = n => n._children || []; const count = n => (n.ignore ? 0 : (n._form ? 1 : 0) + kids(n).reduce((a, c) => a + count(c), 0)); return count(clay.model); });
         assert.ok(model <= 20 && model >= 5, `drawn nodes in the whole model: ${model}`);
         console.log(`drawn nodes with 4 windows: ${st.drawn} (the model's own count: ${model}), canvases of its own: 5`);
         const canvases = await run(rec, () => Object.keys(window._canvas_txtr || {}).length);
         assert.equal(canvases - rec.base.canvases, 5, 'five canvases of its own: four windows and the strip of wall keys');
         // The fifth, on a spot of wall 0 with no window: refused, said in the log, and nothing changes to be saved.
         P.head = { o: eyeNow, d: dirModel(pose, [0.3 - EX, 0, -EZ]) };      // wall 0 at 0.3 m from its left corner: no window there
         await P.play([[0.2], ...dbl]);
         assert.equal((await P.state()).windows.length, 4);
         await untilLog(rec, l => l.act === 'createRefused' && l.reason === 'max');
         const flashed = await P.state();
         assert.equal(flashed.flash, true, 'the refusal flashes');
         assert.equal(flashed.dotRed, true, 'the head-ray dot is red');
         await P.play([[cfg.REFUSE_FLASH_S + 0.3]]);
         assert.equal((await P.state()).dotRed, false, 'and back to its colour after half a second');
      });

      await check('D: no frame threw, and every canvas and texture channel is given back when the scene is left', async () => {
         const st = await P.state();
         assert.equal(st.errors, 0, 'no frame of the scene threw');
         // Leave the scene by going to another one: its canvases and channels are given back.
         await run(rec, () => window.chooseFlag('simple'));
         await until(rec, () => !window.wallsDebug);
         await rec.page.waitForTimeout(500);
         const canvases = await run(rec, () => Object.keys(window._canvas_txtr || {}).length);
         assert.equal(canvases, rec.base.canvases, 'every canvas given back');
         assert.equal(await run(rec, () => new Set(window.txtrChannel).size), rec.base.channels, 'and every channel');
         noPageErrors(rec);                      // the page of phases A-D: create, throw, reload, four windows, leaving the scene
      });

      // ---- E: the world does not move -----------------------------------------------------------------------------------
      // The framework's own path: clientData[clientID][hand].fingers is [joint 2, joint 3, thumb tip, index tip, middle tip, ring
      // tip, pinky tip]; a thumb-pinky pinch (tips closer than 2.5 cm) with a moving index tip drags the world every frame.
      const fakePinky = both => {
         const id = window.clientID;
         let x = 0;
         const set = () => {
            x += 0.04;
            clientData[id] = clientData[id] || {};
            const hand = (side, pinky) => {
               const o = side * 0.3;
               return [[o, 1, -0.5], [o, 1, -0.5], [o, 1, -0.5], [o + x, 1, -0.5], [o, 1.05, -0.5], [o, 1.1, -0.5], pinky ? [o + 0.01, 1, -0.5] : [o + 0.2, 1.2, -0.5]];
            };
            clientData[id].left = clientData[id].left || {}; clientData[id].right = clientData[id].right || {};
            clientData[id].left.fingers = hand(-1, true);
            clientData[id].right.fingers = hand(1, !!both);
            window.__fakeFrames = (window.__fakeFrames || 0) + 1;
            window.__fakeRaf = requestAnimationFrame(set);
         };
         set();
      };
      const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      const watch = (page, n) => run(page, n => new Promise(done => {
         const out = []; let k = 0;
         const tick = () => { out.push(window.worldCoords.slice()); if (++k >= n) done(out); else requestAnimationFrame(tick); };
         tick();
      }), n);
      await check('E: the framework drags and turns the world on a thumb-pinky pinch in another scene (so the test feeds the real path)', async () => {
         const control = keep(await makePage(browser, relay, 2, 'control', disk));
         await open(control, url);
         await scene(control, 'simple');
         await frames(control, 5);
         await run(control, fakePinky, false);
         await until(control, () => window.__fakeFrames > 15);
         const moved = await run(control, () => window.worldCoords.slice());
         assert.ok(moved.some((x, i) => Math.abs(x - identity[i]) > 0.05), `one hand drags the world in the control scene: ${moved}`);
         await run(control, () => { cancelAnimationFrame(window.__fakeRaf); window.__fakeFrames = 0; window.worldCoords = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; });
         await run(control, fakePinky, true);
         await until(control, () => window.__fakeFrames > 15);
         const turned = await run(control, () => window.worldCoords.slice());
         assert.ok(turned.every(Number.isFinite) && turned.some((x, i) => Math.abs(x - identity[i]) > 0.05), `two hands turn the world in the control scene: ${turned}`);
         await run(control, () => cancelAnimationFrame(window.__fakeRaf));
         await close(control);
      });

      await check('E: in the walls scene the same pinch, with one hand and with both, leaves worldCoords at identity every frame', async () => {
         const fresh = keep(await makePage(browser, relay, 3, 'walls3', disk));
         await enter(fresh, url);
         await frames(fresh, 4);
         for (const both of [false, true]) {
            await run(fresh, fakePinky, both);
            const seen = await watch(fresh, 40);
            assert.ok((await run(fresh, () => window.__fakeFrames)) >= 30, 'the pinch was fed all the while');
            for (const m of seen) assert.deepEqual(m, identity, `worldCoords at identity at the start of every frame (${both ? 'both hands' : 'one hand'})`);
            assert.deepEqual((await run(fresh, () => wallsDebug.state())).worldCoords, identity);
            assert.deepEqual(await run(fresh, () => Array.from(clay.inverseRootMatrix)), identity, 'and so is the inverse that the hands are read through');
            await run(fresh, () => { cancelAnimationFrame(window.__fakeRaf); window.__fakeFrames = 0; });
         }
         assert.equal((await run(fresh, () => wallsDebug.state())).errors, 0);
         noPageErrors(fresh);
         await close(fresh);
      });

      // ---- F: pictures, and no errors ------------------------------------------------------------------------------------
      // Aligns a page's room so that the real head stands at room point `eye2` looking along room direction `look`, with the corner
      // touches (and, with `finish`, the double pinch); returns the player, the pose and a way to turn room points into the model frame.
      const alignPage = async (page, eye2, look, finish) => {
         const S = mkPlayer(page);
         const cam = (await S.state()).camera;
         const pose3 = poseFor(cam, [eye2[0], cam.o[1], eye2[2]], look);
         const m = p => toModel(pose3, p);
         S.idle = { left: { pose: 'open', at: m([eye2[0] - 0.4, 1.1, eye2[2] - 0.6]) }, right: { pose: 'open', at: m([eye2[0] + 0.4, 1.1, eye2[2] - 0.6]) } };
         S.head = { o: m([eye2[0], cam.o[1], eye2[2]]), d: dirModel(pose3, look) };
         const pinchR = { pose: 'pinch', at: S.idle.right.at }, point = tip => ({ pose: 'point', tip });
         await S.play([[0.3, { left: point(m([0, 1.2, 0])) }], [0.2, { left: point(m([0, 1.2, 0])), right: pinchR }], [0.4, { left: point(m([L, 1.2, 0])) }],
                       [0.2, { left: point(m([L, 1.2, 0])), right: pinchR }], [0.9, { left: point(m([L, 1.2, 0])) }]]);
         if (finish) await S.play([[0.15, { right: pinchR }], [0.15], [0.15, { right: pinchR }], [0.5]]);
         S.m = m; S.pinchR = pinchR;
         return S;
      };
      // The strip's canvas (the hint panel's too: it is the one canvas of the key strip's size), as a picture of its own, large enough to read.
      const saveStripCanvas = async (page, name) => {
         if (!SHOTS) return;
         const width = 6 * cfg.KEY_PX + 5 * Math.round(cfg.KEY_PX * cfg.KEY_GAP / cfg.KEY_SIZE);
         const data = await run(page, w => { for (const k of Object.keys(window._canvas_txtr || {})) { const c = window._canvas_txtr[k].src; if (c && c.width === w) return c.toDataURL('image/png'); } return null; }, width);
         assert.ok(data, 'the strip has a canvas');
         fs.mkdirSync(SHOTS, { recursive: true });
         fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data.split(',')[1], 'base64'));
      };
      const shoot = async (page, name) => {
         await frames(page, 8);
         if (!SHOTS) return;
         fs.mkdirSync(SHOTS, { recursive: true });
         await page.page.evaluate(() => { const h = document.getElementById('header'); if (h) h.hidden = true; });
         await page.page.screenshot({ path: path.join(SHOTS, name) });
      };

      await check('F: the room in align mode (bright), and in use mode with a few saved windows; both drawn within 20 nodes', async () => {
         const shot = keep(await makePage(browser, relay, 4, 'shot', disk));
         disk.text = JSON.stringify({ v: 1, windows: [
            { id: 1, wall: 0, cu: 1.5, cv: 1.5, w: 1.9, h: 1.19, text: 'walls as screens\n\nany wall is a display.\nlook at it, double pinch,\nand it opens here.' },
            { id: 2, wall: 1, cu: 1.5, cv: 1.5, w: 1.5, h: 0.94, text: 'notes\n- fold into a ball\n- throw it at a wall\n- type on the laptop' },
            { id: 3, wall: 3, cu: 1.5, cv: 1.4, w: 1.2, h: 0.75, text: 'todo\n[x] align the room\n[ ] measure the walls' },
         ] });
         await enter(shot, url);
         // The viewer stands near a corner and looks across the room, so that two walls show.
         const S = await alignPage(shot, [L - 0.9, 0, D - 0.5], [-0.6, 0, -1], false);
         let st = await S.state();
         assert.equal(st.mode, 'align');
         assert.ok(st.drawn <= 20, `drawn in align mode: ${st.drawn}`);
         await shoot(shot, 'walls-align.png');
         await S.play([[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]]);
         st = await S.state();
         assert.equal(st.mode, 'use');
         assert.equal(st.windows.length, 3, 'the saved room came back');
         assert.ok(st.drawn <= 20, `drawn: ${st.drawn}`);
         await shoot(shot, 'walls-room.png');
         // Fold the window under the dot into a fist in front of the face, take a picture of the ball, flick it away to the left and take
         // another one in the air.
         const cam = st.camera, y = cam.o[1];
         const fistAt = S.m([L - 0.9 - 0.31, y - 0.25, D - 0.5 - 0.52]);
         const flickLeft = [];
         const away = S.m([L - 0.9 - 0.31 - 1, y - 0.25, D - 0.5 - 0.52]).map((v, k) => v - fistAt[k]);
         for (let i = 1; i <= 6; i++) flickLeft.push([1 / 30, { right: { pose: 'fist', at: fistAt.map((v, k) => v + away[k] * 0.05 * i) } }]);       // 1.5 m/s: the ball leaves at 3 m/s and is still in the air a third of a second later
         await S.play([[0.3, { right: { pose: 'fist', at: fistAt } }], [0.7, { right: { pose: 'fist', at: fistAt } }]]);
         assert.equal((await S.state()).windows[0].state, 'held');
         await shoot(shot, 'walls-ball.png');
         await S.play([...flickLeft, [0.1, { right: { pose: 'open', at: fistAt.map((v, k) => v + away[k] * 0.05 * 6) } }], [0.25]]);
         assert.equal((await S.state()).windows[0].state, 'flying');
         await shoot(shot, 'walls-flight.png');
         await S.play([[2.5]]);
         assert.equal((await S.state()).windows[0].state, 'open');
         noPageErrors(shot);
         await close(shot);
      });

      await check('F: a new window in the standard state (67 degrees at 2 m) with its text on the 50 x 25 grid, looked at head on', async () => {
         const empty = makeDisk();
         const shot = keep(await makePage(browser, relay, 5, 'standard', empty));
         await enter(shot, url);
         const S = await alignPage(shot, [EX, 0, EZ], [0, 0, -1], true);
         await S.play([[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]]);
         const st = await S.state();
         assert.equal(st.windows.length, 1);
         // An empty window says how to use the hands in two more lines (rows 2 and 3 of its grid, dim ink; the blank row 1 and row 4 stay clean).
         const dimRows = await run(shot, ([unit, W, H, rowsN]) => {
            const c = window._canvas_txtr[unit].src, g = c.getContext('2d');
            const pad = 14, ch = (H - 2 * pad) / rowsN, out = [];
            for (let r = 0; r < 6; r++) {
               const d = g.getImageData(pad, Math.round(pad + r * ch), W - 2 * pad, Math.round(ch)).data;
               let n = 0;
               for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x5b) < 28 && Math.abs(d[i + 1] - 0x70) < 28 && Math.abs(d[i + 2] - 0x88) < 28) n++;
               out.push(n);
            }
            return out;
         }, [st.windowUnits[0], cfg.WINDOW_PX[0], cfg.WINDOW_PX[1], cfg.GRID_ROWS]);
         assert.ok(dimRows[0] > 100 && dimRows[2] > 100 && dimRows[3] > 100, `dim hint ink in rows 0, 2 and 3: ${dimRows}`);
         assert.ok(dimRows[1] === 0 && dimRows[4] === 0 && dimRows[5] === 0, `and none in rows 1, 4 and 5: ${dimRows}`);
         await shoot(shot, 'walls-empty-window.png');
         // The strip of wall keys is not over this window (the viewer is in the middle of the anchor wall, 2 m away): the window ends before the strip begins.
         const plate = { x0: st.keys.place.cu - (6 * cfg.KEY_SIZE + 5 * cfg.KEY_GAP) / 2, y1: st.keys.place.cv + cfg.KEY_SIZE / 2 };
         assert.ok(st.windows[0].cu + st.windows[0].w / 2 < plate.x0, `window right edge ${st.windows[0].cu + st.windows[0].w / 2} < strip left edge ${plate.x0}`);
         near(st.keys.place.cv, 0.95, 1e-9, 'the strip is 0.95 m up');
         const rows = [];
         for (let r = 0; r < 25; r++) rows.push(String(r + 1).padStart(2, '0') + ' ' + 'abcdefghij'.repeat(5).slice(0, 44) + (r === 24 ? '' : ''));
         await run(shot, ([id, text]) => wallsDebug.setText(id, text), [st.windows[0].id, rows.join('\n')]);
         await shoot(shot, 'walls-standard.png');
         noPageErrors(shot);
         await close(shot);
      });

      // ---- G: the author's saved room is never overwritten by a state that is not theirs ----------------------------------------
      // A pre-existing wallsRoom.json with two windows (what the author saved in an earlier session).
      const TWO = { v: 1, windows: [
         { id: 1, wall: 2, cu: L / 2, cv: 1.4, w: 1.2, h: 0.75, text: 'saved one' },
         { id: 2, wall: 3, cu: D / 2, cv: 1.4, w: 1.0, h: 0.625, text: 'saved two' }], keys: { wall: 0, cu: L / 2, cv: 1.1 } };
      const TWO_TEXT = JSON.stringify(TWO);
      // The page makes one window (a double pinch on the empty anchor wall) as soon as it is in use mode.
      const makeOne = async S => { await S.play([[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]]); };

      await check('G: a GET that comes 6 s late: the file is not touched meanwhile, then the saved windows and the new one are merged and saved', async () => {
         const disk2 = makeDisk();
         disk2.text = TWO_TEXT;
         const late = keep(await makePage(browser, relay, 6, 'late', disk2, { delayGet: 6000 }));
         await enter(late, url);
         const S = await alignPage(late, [EX, 0, EZ], [0, 0, -1], true);
         await makeOne(S);
         let st = await S.state();
         assert.equal(st.loadState, 'waiting', 'the answer has not come yet (the test is quick enough)');
         assert.equal(st.windows.length, 1, 'a window was made while the file was on its way');
         await late.page.waitForTimeout(2500);                  // longer than the second that a save waits
         assert.equal(late.saves.length, 0, 'nothing written while the file is not known');
         assert.equal(disk2.text, TWO_TEXT, 'the file on disk is as the author left it');
         for (let n = 0; n < 150 && !(await S.state()).canSave; n++) await late.page.waitForTimeout(100);
         st = await S.state();
         assert.equal(st.windows.length, 3, 'the two saved windows and the new one');
         assert.equal(st.loadState, 'ready');
         assert.deepEqual(st.windows.map(w => w.text), ['saved one', 'saved two', ''], 'the saved ones first');
         assert.equal(new Set(st.windows.map(w => w.id)).size, 3, 'ids unique');
         for (let n = 0; n < 60 && !late.saves.length; n++) await late.page.waitForTimeout(100);
         assert.equal(late.saves.length, 1, 'then the merge is saved');
         const out = late.saves[0].value;
         assert.deepEqual(out.windows.slice(0, 2), TWO.windows, 'the two saved windows exactly as they were');
         assert.equal(out.windows[2].wall, 0);
         assert.deepEqual(out.keys, TWO.keys);
         assert.equal(late.gets, 1, 'one GET');
         noPageErrors(late);
         await close(late);
      });

      await check('G: a GET that fails (aborted, every try): the scene works, retries, says saveBlocked, and the file on disk is never written', async () => {
         const disk3 = makeDisk();
         disk3.text = TWO_TEXT;
         const gone = keep(await makePage(browser, relay, 7, 'gone', disk3, { abortGet: true }));
         await enter(gone, url);
         const S = await alignPage(gone, [EX, 0, EZ], [0, 0, -1], true);
         await makeOne(S);
         assert.equal((await S.state()).windows.length, 1, 'the scene works without the file');
         await gone.page.waitForTimeout(4500);                  // the first try and the retries, a second apart
         // More changes, then longer than a save takes: nothing is written, the file is as it was.
         let st = await S.state();
         await run(gone, id => wallsDebug.setText(id, 'typed after the failure'), st.windows[0].id);
         S.head = { o: S.head.o, d: dirModel(poseOf(st), [1, 0, 0]) };
         await S.play([[0.2], [0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]]);
         await gone.page.waitForTimeout(2500);
         assert.equal(gone.saves.length, 0, 'nothing written');
         assert.equal(disk3.text, TWO_TEXT, 'the file is as the author left it');
         st = await S.state();
         assert.equal(st.windows.length, 2, 'the scene still takes changes');
         assert.equal(gone.gets, 1 + cfg.LOAD_RETRIES, 'the first try and the retries');
         assert.equal(st.loadState, 'blocked', 'after the tries');
         assert.equal(st.canSave, false);
         assert.equal(st.saveBlocked, true);
         await S.play([[0.3]]);
         assert.equal((await S.state()).dotRed, true, 'with saving blocked the head-ray dot stays red');
         // Align mode (both fists, raised in front of the face) says "Not saving" on its panel.
         const fistsB = faceFists(S.head);
         await S.play([[0.3, fistsB], [cfg.REALIGN_S + 0.4, fistsB], [0.3]]);
         st = await S.state();
         assert.equal(st.mode, 'align');
         assert.equal(st.hint.warn, 'Not saving');
         await saveStripCanvas(gone, 'walls-hint-notsaving.png');
         await untilLog(gone, l => l.act === 'saveBlocked');
         noPageErrors(gone);
         await close(gone);
      });

      await check('G: a change made in the last second before the scene is left is written then, not lost', async () => {
         const disk4 = makeDisk();
         const quick = keep(await makePage(browser, relay, 8, 'quick', disk4));
         await enter(quick, url);
         const S = await alignPage(quick, [EX, 0, EZ], [0, 0, -1], true);
         await untilLog(quick, l => l.act === 'start');
         for (let n = 0; n < 100 && !(await S.state()).canSave; n++) await quick.page.waitForTimeout(100);   // (the 404 has come: saving is allowed)
         await makeOne(S);
         assert.equal((await S.state()).windows.length, 1);
         assert.equal(quick.saves.length, 0, 'not saved yet: the second has not passed');
         await run(quick, () => window.chooseFlag('simple'));
         for (let n = 0; n < 50 && !quick.saves.length; n++) await quick.page.waitForTimeout(100);
         assert.equal(quick.saves.length, 1, 'written when the scene was left');
         assert.equal(quick.saves[0].value.windows.length, 1);
         assert.equal(disk4.text, quick.saves[0].text);
         noPageErrors(quick);
         await close(quick);
      });
      // ---- I: feedback in the headset (the final review) -----------------------------------------------------------------------------
      await check('I: the align panel says each step and marks the corners taken; a second corner too far from the first is refused with a red flash and the reason; both fists start over; use mode has the how-to panel until the first window', async () => {
         const fb = keep(await makePage(browser, relay, 11, 'feedback', makeDisk()));
         await enter(fb, url);
         const S = mkPlayer(fb);
         const cam = (await S.state()).camera;
         const eye2 = [EX, cam.o[1], EZ], pose4 = poseFor(cam, eye2, [0, 0, -1]);
         const m = p => toModel(pose4, p);
         S.idle = { left: { pose: 'open', at: m([EX - 0.4, 1.1, EZ - 0.6]) }, right: { pose: 'open', at: m([EX + 0.4, 1.1, EZ - 0.6]) } };
         S.head = { o: m(eye2), d: dirModel(pose4, [0, 0, -1]) };
         const pinchR = { pose: 'pinch', at: S.idle.right.at }, point = tip => ({ pose: 'point', tip });
         const fists = faceFists(S.head);
         const corner = tip => [[0.4, { left: point(tip) }], [0.2, { left: point(tip), right: pinchR }], [0.3, { left: point(tip) }]];
         const C0p = m([0, 1.2, 0]), C1p = m([L, 1.2, 0]);
         await S.play([[0.5]]);
         // Step 1/3.
         let st = await S.state();
         assert.equal(st.mode, 'align');
         assert.deepEqual([st.hint.tag, st.hint.red, st.hint.warn, st.hint.note], ['ALIGN 1/3', false, '', '']);
         assert.equal(st.hint.lines.join(' '), 'Face the long anchor wall. Touch its LEFT corner with one index finger, pinch with the other hand.');
         assert.equal(st.drawn, 1 + 4 + 1 + BIN, 'the edges, the four wall squares, the panel and the bin');
         await shoot(fb, 'walls-align-1.png');
         await saveStripCanvas(fb, 'walls-hint-1.png');
         // The left corner: 2/3, one ball.
         await S.play(corner(C0p));
         st = await S.state();
         assert.equal(st.step, 1);
         assert.equal(st.hint.tag, 'ALIGN 2/3');
         assert.equal(st.hint.lines.join(' '), 'Now its RIGHT corner.');
         assert.equal(st.hint.note, 'Raise both fists in front of your face for 1.5 s to start over.');
         assert.equal(st.drawn, 1 + 4 + 1 + 1 + BIN, 'and a ball on the corner');
         await shoot(fb, 'walls-align-2.png');
         await saveStripCanvas(fb, 'walls-hint-2.png');
         // Hands that are not tracked (all their joints at one point) are no fists, even raised: they never start the corners over.
         const gone = { left: { pose: 'collapsed', at: fists.left.at }, right: { pose: 'collapsed', at: fists.right.at } };
         await S.play([[cfg.REALIGN_S + 1.5, gone], [0.3]]);
         st = await S.state();
         assert.equal(st.step, 1, 'the corner is kept');
         assert.ok(!fb.logs.some(l => l.act === 'alignRestart' || (l.ev === 'gesture' && /^fist/.test(l.type))), 'no fist, no restart');
         // A pinch with the corner hand still at the first corner (the author finishing): no refusal, no red, and the panel says to walk.
         await S.play(corner(C0p).slice(0, 2));
         st = await S.state();
         assert.equal(st.step, 1);
         assert.deepEqual([st.flash, st.hint.red, st.walkHint], [false, false, true]);
         assert.equal(st.hint.lines.join(' '), 'Walk to the RIGHT corner of the same wall first.');
         await untilLog(fb, l => l.act === 'cornerTooNear');
         assert.ok(!fb.logs.some(l => l.act === 'cornerRefused'), 'no refusal for it');
         await saveStripCanvas(fb, 'walls-hint-walk.png');
         await S.play([[cfg.WALK_HINT_S + 0.5]]);
         st = await S.state();
         assert.equal(st.hint.lines.join(' '), 'Now its RIGHT corner.');
         // A right corner 1 m short of the wall's length: refused, the red flash, the reason on the panel, the step kept, the ball kept.
         await S.play(corner(m([L - 1.0, 1.2, 0])).slice(0, 2));
         st = await S.state();
         assert.equal(st.step, 1, 'still the right corner');
         assert.equal(st.flash, true);
         assert.equal(st.hint.red, true, 'the panel flashes red');
         assert.ok(/Not the wall's length: 2\.93 m apart, it is 3\.93 m/.test(st.hint.lines.join(' ')), st.hint.lines.join(' '));
         assert.equal(st.drawn, 1 + 4 + 1 + 1 + BIN);
         await untilLog(fb, l => l.act === 'cornerRefused' && l.reason === 'distance');
         await shoot(fb, 'walls-align-refused.png');
         await saveStripCanvas(fb, 'walls-hint-refused.png');
         await S.play([[0.5 + cfg.REFUSE_FLASH_S]]);
         st = await S.state();
         assert.deepEqual([st.flash, st.hint.red, st.step], [false, false, 1], 'the flash is over, the corner is still wanted');
         // The right corner at the wall's length: 3/3, two balls.
         await S.play([...corner(C1p), [0.9, { left: point(C1p) }]]);
         st = await S.state();
         assert.equal(st.step, 2);
         assert.equal(st.hint.tag, 'ALIGN 3/3');
         assert.equal(st.hint.lines.join(' '), 'Pinch both hands and move to fine-tune. Double pinch to finish.');
         assert.equal(st.drawn, 1 + 4 + 1 + 2 + BIN);
         await shoot(fb, 'walls-align-3.png');
         await saveStripCanvas(fb, 'walls-hint-3.png');
         // Both fists for REALIGN_S: the corners start over (no balls, step 1/3), the room stays.
         await S.play([[0.3, fists], [cfg.REALIGN_S + 0.4, fists], [0.4]]);
         st = await S.state();
         assert.deepEqual([st.mode, st.step, st.hint.tag], ['align', 0, 'ALIGN 1/3']);
         assert.deepEqual(st.corners, [null, null]);
         assert.equal(st.drawn, 1 + 4 + 1 + BIN);
         await untilLog(fb, l => l.act === 'alignRestart');
         // Align again and finish: the panel and the wall squares are gone, the edges are at half opacity, the strip and the dot are there.
         await S.play([...corner(C0p), ...corner(C1p), [0.9, { left: point(C1p) }], [0.15, { right: pinchR }], [0.15], [0.15, { right: pinchR }], [0.5]]);
         st = await S.state();
         assert.equal(st.mode, 'use');
         assert.equal(st.hint.tag, 'WALLS', 'no window yet: the how-to panel');
         assert.deepEqual([st.wallsShown, st.edgeOpacity], [0, cfg.EDGE_OPACITY.use]);
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the edges, the how-to panel, the strip of keys, the dot and the bin');
         assert.equal(st.dotRed, false);
         await shoot(fb, 'walls-use-edges.png');
         // A standard window: with the strip at its default place on the same wall they do not overlap.
         await S.play([[0.15, { right: pinchR }], [0.15], [0.15, { right: pinchR }], [0.5]]);
         st = await S.state();
         assert.equal(st.windows.length, 1);
         assert.equal(st.hint, null, 'a window: no panel');
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the edges, the window, the strip of keys, the dot and the bin');
         await shoot(fb, 'walls-use-window.png');
         noPageErrors(fb);
         await close(fb);
      });

      // ---- H: the keyboard, a laptop page and a headset page on the real class server ------------------------------------------------
      // (Both pages keep their own WebSocket to the class server at XR_TEST_URL; the saved room and the log are still the test's.)
      const WALL = [{ o: [0, 0, 0], u: [1, 0, 0], n: [0, 0, 1] }, { o: [L, 0, 0], u: [0, 0, 1], n: [-1, 0, 0] },
                    { o: [L, 0, D], u: [-1, 0, 0], n: [0, 0, -1] }, { o: [0, 0, D], u: [0, 0, -1], n: [1, 0, 0] }];
      const wallPoint = (id, cu, cv, z) => { const w = WALL[id]; return [w.o[0] + cu * w.u[0] + z * w.n[0], cv, w.o[2] + cu * w.u[2] + z * w.n[2]]; };
      const keyOf = (st, name) => { const k = st.keys.keys.find(x => x.name === name); return [k.cu, k.cv]; };
      // A finger that comes to a wall point from 20 cm, rests on it for `stay` seconds (5 mm from the wall), and leaves.
      const touchSteps = (S, wall, cu, cv, stay = 0.3) => {
         const at = z => ({ pose: 'point', tip: S.m(wallPoint(wall, cu, cv, z)) });
         return [[0.3, { right: at(0.2) }], [stay, { right: at(0.005) }], [0.3, { right: at(0.2) }]];
      };
      const dblPinch = S => [[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.4]];
      const textOf = async rec => (await rec.page.evaluate(() => wallsDebug.state())).windows.map(w => w.text);
      const untilText = async (rec, expected, tries = 150) => {
         for (let n = 0; n < tries; n++) { const t = await textOf(rec); if (JSON.stringify(t) === JSON.stringify(expected)) return; await rec.page.waitForTimeout(100); }
         assert.deepEqual(await textOf(rec), expected, `${rec.name}: the text never became what was typed: ${JSON.stringify(await textOf(rec))} instead of ${JSON.stringify(expected)}`);
      };

      const roomH = makeDisk();
      let laptop, head, S;
      await check('H: a laptop page (no role asked for) is the laptop: it says so, never asks for or saves the room, and runs no gesture', async () => {
         laptop = keep(await makePage(browser, relay, 10, 'laptop', makeDisk(), { real: true }));
         await enter(laptop, url, null);
         await frames(laptop, 10);
         const st = await run(laptop, () => wallsDebug.state());
         assert.equal(st.role, 'laptop');
         assert.equal(st.mode, 'align');
         const status = await run(laptop, () => document.getElementById('walls-status') && { text: document.getElementById('walls-status').textContent, shown: getComputedStyle(document.getElementById('walls-status')).display });
         assert.ok(status && /forwarding keys to the headset/.test(status.text) && status.shown !== 'none', JSON.stringify(status));
         // The feed is the headset's: here it does nothing and nothing is run.
         assert.deepEqual(await run(laptop, () => wallsDebug.feed({ t: 5, head: null, hands: { left: null, right: null } })), []);
         assert.equal((await run(laptop, () => wallsDebug.state())).fed, false);
         await laptop.page.waitForTimeout(1500);
         assert.equal(laptop.gets, 0, 'the laptop never asks for wallsRoom.json');
         assert.equal(laptop.saves.length, 0);
         assert.equal(laptop.logs.filter(l => l.ev === 'gesture').length, 0);
      });

      await check('H: a headset page (forced) loads the room, and a window is made on it', async () => {
         head = keep(await makePage(browser, relay, 11, 'headset', roomH, { real: true }));
         await enter(head, url, 'headset');
         assert.equal((await run(head, () => wallsDebug.state())).role, 'headset');
         S = await alignPage(head, [EX, 0, EZ], [0, 0, -1], true);
         for (let n = 0; n < 100 && !(await S.state()).canSave; n++) await head.page.waitForTimeout(100);
         await makeOne(S);
         const st = await S.state();
         assert.equal(st.windows.length, 1);
         assert.equal(st.selected, st.windows[0].id);
         assert.ok(head.gets >= 1, 'the headset asked for the room');
         assert.equal(st.keys.shown, true);
         assert.deepEqual(st.keys.place, { wall: 0, cu: L - cfg.KEY_STRIP_END_GAP - (6 * cfg.KEY_SIZE + 5 * cfg.KEY_GAP) / 2, cv: 0.95 }, 'the strip is on the anchor wall, near its right end, 0.95 m up');
      });

      await check('H: keys typed on the laptop page arrive in the selected window of the headset page, in order, and the viewer\'s own keys do not run', async () => {
         const headerBefore = await run(laptop, () => { const h = document.getElementById('header'); return h ? h.hidden : null; });
         await laptop.page.bringToFront();
         await laptop.page.keyboard.type('hello');                     // (the `h` would hide the viewer's header)
         await laptop.page.keyboard.press('Backspace');
         await laptop.page.keyboard.type('p');
         await laptop.page.keyboard.press('Enter');
         await laptop.page.keyboard.type('wall');
         await laptop.page.keyboard.press('ArrowLeft');
         await laptop.page.keyboard.press('ArrowLeft');
         await laptop.page.keyboard.type('X');
         await laptop.page.keyboard.press('ArrowRight');
         await laptop.page.keyboard.press('ArrowRight');
         await laptop.page.keyboard.press('Tab');                      // not the editor's: left to the page, never sent
         await laptop.page.keyboard.type(' ok');
         await untilText(head, ['hellp\nwaXll ok']);
         assert.equal((await run(laptop, () => wallsDebug.state())).keysSent, 20, 'twenty keys were sent (the Tab was not)');
         assert.equal((await run(head, () => wallsDebug.state())).keysIn, 20, 'and all of them arrived, once');
         assert.equal(await run(laptop, () => { const h = document.getElementById('header'); return h ? h.hidden : null; }), headerBefore, 'the header was not hidden by the h');
         const shown = await run(laptop, () => document.getElementById('walls-status').textContent);
         assert.ok(/keys: .*o k$/.test(shown), shown);
         assert.equal((await run(head, () => wallsDebug.state())).keysSent, 0, 'the headset sent none of its own');
         // The headset page itself takes no key from its own keyboard: the page is not a laptop.
         await head.page.bringToFront();
         await head.page.keyboard.type('zz');
         await head.page.waitForTimeout(600);
         assert.deepEqual(await textOf(head), ['hellp\nwaXll ok']);
         assert.equal((await run(head, () => wallsDebug.state())).keysSent, 0);
      });

      await check('H: a fed touch on the wall key Backspace presses it once and deletes one character; one on Close takes the window away', async () => {
         const st0 = await S.state();
         const [cu, cv] = keyOf(st0, 'Backspace');
         await S.play([[1.3]]);                                               // the second of the typing guard is over
         const acts = await S.acts(touchSteps(S, 0, cu, cv, 0.6));
         assert.equal(acts.filter(a => a.act === 'wallKey' && a.key === 'Backspace').length, 1, 'one press for one touch, though it stayed 0.6 s');
         assert.deepEqual(await textOf(head), ['hellp\nwaXll o'], 'one character gone');
         // Enter and Space from the strip too, then Close.
         await S.acts(touchSteps(S, 0, ...keyOf(st0, 'Space')));
         await S.acts(touchSteps(S, 0, ...keyOf(st0, 'Enter')));
         assert.deepEqual(await textOf(head), ['hellp\nwaXll o \n']);
         await untilLog(head, l => l.act === 'wallKey' && l.key === 'Enter');
         assert.ok(head.logs.filter(l => l.act === 'wallKey').every(l => ['Backspace', 'Space', 'Enter', 'Close'].includes(l.key)), 'only key names are logged');
         // The closest the fingertip came is in the log for every touch (to tune the press distance by).
         await untilLog(head, l => l.ev === 'gesture' && l.type === 'touchUp' && Number.isFinite(l.min));
         const up = head.logs.find(l => l.ev === 'gesture' && l.type === 'touchUp');
         assert.ok(up.min > 0 && up.min < cfg.TOUCH_PRESS, `a touch that stayed 5 mm from the wall: min ${up.min}`);
         const closeActs = await S.acts(touchSteps(S, 0, ...keyOf(st0, 'Close')));
         assert.ok(closeActs.some(a => a.act === 'remove'));
         assert.equal((await S.state()).windows.length, 0);
         await makeOne(S);                                                    // a window again for the checks that follow (and the picture)
         assert.equal((await S.state()).windows.length, 1);
      });

      await check('H: a gesture or a wall touch fed within a second of a laptop key is ignored, and the same one a second later works', async () => {
         await S.play([[1.3]]);
         await run(head, id => wallsDebug.setText(id, 'abc'), (await S.state()).windows[0].id);
         await laptop.page.bringToFront();
         await laptop.page.keyboard.type('z');
         await untilText(head, ['abcz']);
         assert.equal((await S.state()).guard, cfg.TYPING_GUARD_S, 'the guard starts with the next frame');
         // Looking at wall 1 (no window there): a double pinch within the second makes none, a touch on Backspace deletes none.
         const eye = (await S.state()).head;
         const toWall1 = { o: eye.o, d: dirModel(poseOf(await S.state()), [1, 0, 0]) };
         S.head = toWall1;
         const [cu, cv] = keyOf(await S.state(), 'Backspace');
         const early = await S.acts([[0.25], ...dblPinch(S)]);
         assert.equal((await S.state()).windows.length, 1, 'no window made while typing');
         assert.ok(early.some(a => a.act === 'typingGuard' && a.type === 'doublePinch'), JSON.stringify(early.map(a => a.act)));
         assert.equal((await S.state()).guard, 0, 'the second has passed');
         await laptop.page.keyboard.type('y');
         await untilText(head, ['abczy']);
         const touched = await S.acts(touchSteps(S, 0, cu, cv));
         assert.deepEqual(await textOf(head), ['abczy'], 'the touch was ignored');
         assert.ok(touched.some(a => a.act === 'typingGuard' && a.type === 'touchPress'));
         assert.ok(!touched.some(a => a.act === 'wallKey'));
         // A second later both work.
         await S.play([[1.3]]);
         const later = await S.acts(touchSteps(S, 0, cu, cv));
         assert.deepEqual(await textOf(head), ['abcz'], 'now it deletes');
         assert.ok(later.some(a => a.act === 'wallKey'));
         const made = await S.acts(dblPinch(S));
         assert.ok(made.some(a => a.act === 'create'), 'and a double pinch makes the window');
         assert.equal((await S.state()).windows.length, 2);
         S.head = { o: eye.o, d: dirModel(poseOf(await S.state()), [0, 0, -1]) };
         await S.play([[0.3]]);
         assert.equal((await S.state()).selected, (await S.state()).windows[0].id, 'the head is back on the first window');
      });

      await check('H: the strip of wall keys and a window typed into from the laptop, in the headset view (a picture): a key lights under the fingertip, and is yellow when pressed', async () => {
         await S.play([[1.3]]);
         const st = await S.state();
         assert.equal(st.keys.place.wall, 0);
         await run(head, id => wallsDebug.setText(id, ''), st.windows[0].id);
         await laptop.page.bringToFront();
         const lines = ['walls as screens', '', 'typed on the laptop,', 'and a letter deleted from', 'the wall: the keys below.'];
         for (const [n, line] of lines.entries()) { if (n) await laptop.page.keyboard.press('Enter'); await laptop.page.keyboard.type(line); }
         await laptop.page.keyboard.type('x');
         await untilText(head, [lines.join('\n') + 'x', ...(await textOf(head)).slice(1)]);
         await S.play([[1.3]]);
         const [cu, cv] = keyOf(st, 'Backspace');
         const at = z => ({ right: { pose: 'point', tip: S.m(wallPoint(0, cu, cv, z)) } });
         await S.play([[0.3, at(0.2)], [0.1, at(0.04)]]);
         assert.equal((await S.state()).keys.hover, 'Backspace');
         await shoot(head, 'walls-keys.png');
         if (SHOTS) {                                                         // the strip's own canvas, large enough to read the labels
            const width = 6 * cfg.KEY_PX + 5 * Math.round(cfg.KEY_PX * cfg.KEY_GAP / cfg.KEY_SIZE);
            const url = await run(head, w => { for (const k of Object.keys(window._canvas_txtr || {})) { const c = window._canvas_txtr[k].src; if (c && c.width === w) return c.toDataURL('image/png'); } return null; }, width);
            assert.ok(url, 'the strip has a canvas');
            fs.writeFileSync(path.join(SHOTS, 'walls-keys-canvas.png'), Buffer.from(url.split(',')[1], 'base64'));
         }
         const acts = await S.acts([[0.1, at(0.005)]]);
         assert.ok(acts.some(a => a.act === 'wallKey' && a.key === 'Backspace'));
         const down = await S.state();
         assert.deepEqual([down.keys.hover, down.keys.down], ['Backspace', 'Backspace']);
         assert.equal(down.windows[0].text, lines.join('\n'), 'the x is gone: the wall key deleted it');
         await shoot(head, 'walls-keys-pressed.png');
         await S.play([[0.4, at(0.2)]]);
      });

      await check('H: a touch held for MOVE_STRIP_S on an empty wall spot moves the strip, and the saved room has its place', async () => {
         await S.play([[1.3]]);
         const st0 = await S.state();
         const was = st0.keys.place;
         await S.acts(touchSteps(S, 2, L / 2, 1.3, 0.7));                    // too short (wall 2 has no window)
         assert.deepEqual((await S.state()).keys.place, was);
         const acts = await S.acts(touchSteps(S, 2, L / 2, 1.3, 1.4));
         assert.equal(acts.filter(a => a.act === 'moveKeys').length, 1);
         const st = await S.state();
         assert.equal(st.keys.place.wall, 2);
         near(st.keys.place.cu, L / 2, 1e-6); near(st.keys.place.cv, 1.3, 1e-6);
         for (let n = 0; n < 80 && !head.saves.some(x => x.value.keys && x.value.keys.wall === 2); n++) await head.page.waitForTimeout(100);
         const saved = head.saves.find(x => x.value.keys && x.value.keys.wall === 2);
         assert.ok(saved, 'saved after the move');
         near(saved.value.keys.cu, L / 2, 1e-6); near(saved.value.keys.cv, 1.3, 1e-6);
         assert.equal(saved.value.windows.length, 2);
         // The strip is there now, and not on wall 0: a touch on the old place does nothing.
         const [cu, cv] = keyOf(st, 'Space');
         const texts = await textOf(head);
         await S.acts(touchSteps(S, 2, cu, cv));
         assert.equal((await textOf(head))[0], texts[0] + ' ');
         await S.acts(touchSteps(S, 0, was.cu, was.cv));
         assert.equal((await textOf(head))[0], texts[0] + ' ', 'the old place is a plain wall now');
      });

      await check('H: leaving the scene takes the laptop\'s status and key listener away (the page\'s own keys work again), and no page had an error', async () => {
         const press = () => run(laptop, () => { const e = new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', cancelable: true, bubbles: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
         const sentBefore = (await run(laptop, () => wallsDebug.state())).keysSent;
         assert.equal(await press(), true, 'in the scene the laptop takes the key');
         assert.equal((await run(laptop, () => wallsDebug.state())).keysSent, sentBefore + 1);
         await run(laptop, () => window.chooseFlag('simple'));
         await until(laptop, () => !window.wallsDebug);
         assert.equal(await run(laptop, () => document.getElementById('walls-status')), null, 'the status is gone');
         assert.equal(await press(), false, 'and the key is the page\'s again');
         noPageErrors(laptop);
         noPageErrors(head);
         await close(laptop); await close(head);
      });

      // ---- J: the second headset session: the dot always on a wall, the empty room says what to do, the head ray in the log ----------------------------
      await check('J: an empty room in use mode shows the how-to panel on a window canvas (five canvases all the while), red with the reason on a refused window, gone with the first window made while looking over the ceiling, back when it is closed; four windows and all closed again', async () => {
         const jp = keep(await makePage(browser, relay, 12, 'howto', makeDisk()));
         await enter(jp, url);
         const S = await alignPage(jp, [EX, 0, EZ], [0, 0, -1], true);
         const [PW, PH] = cfg.WINDOW_PX;
         const PLATE = [7, 13, 24], PLATE_RED = [90, 18, 24], RIM = [53, 201, 238], RIM_RED = [255, 90, 90], PAPER = [11, 18, 32], INK = [227, 236, 248];
         const px = (unit, x, y) => run(jp, ([u, x, y]) => Array.from(window._canvas_txtr[u].src.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)), [unit, x, y]);
         const ink = (unit, y0, y1) => run(jp, ([u, y0, y1, w, want]) => {
            const d = window._canvas_txtr[u].src.getContext('2d').getImageData(0, y0, w, y1 - y0).data;
            let n = 0;
            for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - want[0]) < 40 && Math.abs(d[i + 1] - want[1]) < 40 && Math.abs(d[i + 2] - want[2]) < 40) n++;
            return n;
         }, [unit, y0, y1, PW, INK]);
         const colourIs = (got, want, what) => assert.ok(got.every((v, k) => Math.abs(v - want[k]) <= 1), `${what}: ${got} is not ${want}`);
         const canvasesOwn = async () => (await run(jp, () => Object.keys(window._canvas_txtr || {}).length)) - jp.base.canvases;
         const dbl2 = [[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]];
         let st = await S.state();
         const pose5 = st.pose, level = d => ({ o: S.head.o, d: dirModel(pose5, d) });
         const headLevel = S.head;
         const unit = st.windowUnits[st.windowUnits.length - 1];                // the canvas that carries the panel
         // The empty room: the panel is there, on that canvas, and says its words.
         assert.deepEqual([st.mode, st.windows.length], ['use', 0]);
         assert.equal(st.hint.tag, 'WALLS');
         assert.deepEqual(st.hint.lines, ['Look at a wall: the yellow dot shows where.', 'Double-pinch (two quick pinches) to open a window.']);
         assert.equal(st.hint.note, 'Both fists raised before your face 1.5 s: align again.');
         assert.deepEqual([st.hint.red, st.hint.warn, st.hint.refusal], [false, '', '']);
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the edges, the panel, the strip of keys, the dot and the bin');
         assert.equal(await canvasesOwn(), 5, 'five canvases of its own');
         colourIs(await px(unit, 12, PH / 2), PLATE, 'the plate of the panel');
         colourIs(await px(unit, PW / 2, 8), RIM, 'its rim');
         assert.ok(await ink(unit, 230, 330) > 300, 'the first line is written on it');
         assert.ok(await ink(unit, 270, 370) > 300 || await ink(unit, 330, 420) > 300, 'and the second');
         await shoot(jp, 'walls-use-panel.png');
         // The window canvases beside it are the windows' (blank paper), not the panel.
         colourIs(await px(st.windowUnits[0], 30, PH / 2), PAPER, 'a window canvas stays a window canvas');
         // A window that cannot be made (looking straight up: no floor-plan direction): red with the reason, then the reason alone, then the words again.
         S.head = { o: S.head.o, d: [0, 1, 0] };
         await S.play([[0.2], ...dbl2.slice(0, 3)]);
         st = await S.state();
         assert.equal(st.windows.length, 0);
         assert.deepEqual([st.hint.red, st.hint.refusal, st.hint.lines[0], st.flash, st.useRefusal], [true, 'No wall under your gaze.', 'No wall under your gaze.', true, 'no wall']);
         assert.equal(st.hint.lines[1], 'Double-pinch (two quick pinches) to open a window.');
         colourIs(await px(unit, 12, PH / 2), PLATE_RED, 'the plate flashes red');
         colourIs(await px(unit, PW / 2, 8), RIM_RED, 'and its rim');
         await untilLog(jp, l => l.act === 'createRefused' && l.reason === 'no wall' && l.cursor === null && Array.isArray(l.head.o));
         await S.play([[cfg.REFUSE_FLASH_S + 0.3]]);
         st = await S.state();
         assert.deepEqual([st.hint.red, st.hint.lines[0]], [false, 'No wall under your gaze.'], 'the red is over, the reason stays to be read');
         colourIs(await px(unit, 12, PH / 2), PLATE, 'the plate is back');
         colourIs(await px(unit, PW / 2, 8), RIM, 'and its rim');
         await S.play([[cfg.USE_REFUSAL_S]]);
         st = await S.state();
         assert.equal(st.hint.lines[0], 'Look at a wall: the yellow dot shows where.', 'after USE_REFUSAL_S the words are the first ones again');
         // The author's session: the head looks up over the ceiling line of the anchor wall. The dot is on the wall (at its top), and a double pinch opens a window.
         S.head = level([0, 1, -1]);
         await S.play([[0.3]]);
         st = await S.state();
         assert.deepEqual([st.cursor.wall, st.cursor.clamped], [0, true]);
         near(st.cursor.cv, H, 1e-9);
         near(st.cursor.cu, EX, 1e-6);
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the dot is drawn at the top of the wall: edges, panel, strip, dot, bin');
         await shoot(jp, 'walls-use-ceiling.png');
         await S.play(dbl2);
         st = await S.state();
         assert.equal(st.windows.length, 1, 'the window the author could not open');
         assert.equal(st.windows[0].wall, 0);
         assert.ok(st.windows[0].cv + st.windows[0].h / 2 <= H - cfg.MARGIN + 1e-9, 'inside the wall');
         assert.equal(st.hint, null, 'the panel is gone with the first window');
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the edges, the window, the strip of keys, the dot and the bin');
         assert.equal(await canvasesOwn(), 5);
         colourIs(await px(st.windowUnits[0], 30, PH / 2), PAPER, 'the window is on its own canvas');
         // What the log says: the head ray in the room frame, the cursor with its clamp, and the look lines.
         const made = await untilLog(jp, l => l.act === 'create' && l.cursor && l.cursor.clamped === true);
         assert.deepEqual(Object.keys(made.head).sort(), ['d', 'o']);
         near(made.head.o[0], EX, 2e-3); near(made.head.o[2], EZ, 2e-3);
         near(made.head.d[1], 1 / Math.SQRT2, 2e-3);
         assert.deepEqual([made.cursor.wall, made.cursor.cv], [0, H]);
         const look = await untilLog(jp, l => l.act === 'look');
         assert.ok(look.head && look.cursor && look.cursor.wall === 0, JSON.stringify(look));
         assert.ok(jp.logs.filter(l => l.act === 'look').length < 12, 'a look line is not per frame');
         // Close it (the wall key; the window is the selected one): the panel is back, on the same canvas, repainted.
         S.head = headLevel;
         await S.play([[0.3]]);
         st = await S.state();
         await S.acts(touchSteps(S, 0, ...keyOf(st, 'Close')));
         st = await S.state();
         assert.equal(st.windows.length, 0);
         assert.equal(st.hint.tag, 'WALLS', 'the room is empty again: the panel is back');
         colourIs(await px(unit, 12, PH / 2), PLATE, 'the panel on its canvas');
         assert.ok(await ink(unit, 230, 330) > 300);
         assert.equal(await canvasesOwn(), 5);
         // Four windows (one on each wall): the panel is gone, the last window slot is a window again (not the panel) ...
         const heads = [headLevel, level([1, 0, 0]), level([0, 0, 1]), level([-1, 0, 0])];
         for (const h of heads) { S.head = h; await S.play([[0.2], ...dbl2]); assert.equal((await S.state()).hint, null); }
         st = await S.state();
         assert.equal(st.windows.length, 4);
         assert.ok(st.drawn <= 20, `drawn ${st.drawn}`);
         colourIs(await px(unit, 12, PH / 2), PAPER, 'the canvas that carried the panel is the fourth window\'s now');
         assert.equal(await canvasesOwn(), 5);
         // ... and closing all four brings the panel back, painted over the window that was there.
         for (const k of [3, 2, 1, 0]) {
            S.head = heads[k];
            await S.play([[0.3]]);
            await S.acts(touchSteps(S, 0, ...keyOf(await S.state(), 'Close')));
            assert.equal((await S.state()).windows.length, k, `closed the window on wall ${k}`);
         }
         st = await S.state();
         assert.equal(st.hint.tag, 'WALLS');
         colourIs(await px(unit, 12, PH / 2), PLATE, 'the panel is painted over the closed window');
         assert.ok(await ink(unit, 230, 330) > 300, 'with its words');
         assert.equal(await canvasesOwn(), 5);
         assert.equal(st.errors, 0, 'no frame threw');
         noPageErrors(jp);
         await close(jp);
      });

      // ---- K: the bin ------------------------------------------------------------------------------------------------------------------------------
      await check('K: a window dropped into the bin from the fist is gone and the bin is full; with the head on the bin its rim lights and a double pinch sends the window back to its place; a second one is refused; three nodes (and a ball), five canvases', async () => {
         const kp = keep(await makePage(browser, relay, 13, 'bin', makeDisk()));
         await enter(kp, url);
         const [BX, BZ] = cfg.BIN_AT;
         const eye2 = [BX - 1.7, 0, BZ + 2.4];                                        // 3 m from the bin: it is in the lower part of what the camera sees
         const S = await alignPage(kp, eye2, [BX - eye2[0], 0, BZ - eye2[2]], true);
         let st = await S.state();
         const camY = st.camera.o[1], pose6 = st.pose, eyeRoom = [eye2[0], camY, eye2[2]];
         const lookAt = p => ({ o: S.head.o, d: dirModel(pose6, p.map((x, k) => x - eyeRoom[k])) });
         const dblK = [[0.15, { right: S.pinchR }], [0.15], [0.15, { right: S.pinchR }], [0.5]];
         const canvasesOwn = async () => (await run(kp, () => Object.keys(window._canvas_txtr || {}).length)) - kp.base.canvases;
         assert.equal(st.mode, 'use');
         assert.deepEqual(st.bin, { on: false, full: false, trash: null });
         assert.equal(st.binLit, false); assert.equal(st.binBall, false);
         // A window on wall 0, with a text.
         S.head = lookAt([1.8, 1.4, 0]);
         await S.play([[0.2], ...dblK]);
         st = await S.state();
         assert.equal(st.windows.length, 1);
         const w0 = st.windows[0];
         await run(kp, id => wallsDebug.setText(id, 'bin test'), w0.id);
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF, 'the edges, the window, the strip of keys, the dot and the bin (no ball in it yet)');
         // The fist folds it (the head ray is on it), carries the ball over the bin (the hand jumps there and keeps still), and opens: the ball drops in.
         const A = S.m([2.0, 1.2, 1.6]), OVER = S.m([BX, 1.0, BZ]);
         const seen = await S.play([[0.3, { right: { pose: 'fist', at: A } }], [0.6, { right: { pose: 'fist', at: A } }],
                                    [0.5, { right: { pose: 'fist', at: OVER } }], [0.3, { right: { pose: 'open', at: OVER } }], [2.0]]);
         const seq = [];
         for (const f of seen) { const state = f.split('|')[1] || 'none'; if (seq[seq.length - 1] !== state) seq.push(state); }
         assert.deepEqual(seq.filter(x => x !== 'none'), ['open', 'folding', 'held', 'flying', 'swallowing'], 'folded, held, dropped, swallowed: ' + seq);
         assert.equal(seq[seq.length - 1], 'none', 'and then the window is gone from the room');
         st = await S.state();
         assert.deepEqual(st.windows, []);
         assert.equal(st.bin.full, true);
         assert.deepEqual(st.bin.trash, { id: w0.id, wall: w0.wall, cu: w0.cu, cv: w0.cv, w: w0.w, h: w0.h, text: 'bin test' });
         assert.equal(st.binBall, true, 'a small plain ball sits in the opening');
         assert.equal(st.binLit, false);
         assert.equal(st.hint.tag, 'WALLS', 'the room is empty: its panel');
         assert.equal(st.drawn, 1 + 1 + 1 + 1 + BIN + SHELF + 1, 'the edges, the panel, the strip, the dot, the bin and the ball in it');
         assert.equal(await canvasesOwn(), 5);
         const th = await untilLog(kp, l => l.act === 'throw');
         assert.ok(th.speed < cfg.THROW_MIN_SPEED && th.aim === 0, 'dropped with the hand\'s own velocity: ' + JSON.stringify(th));
         await untilLog(kp, l => l.act === 'binned' && l.id === w0.id && l.replaced === null);
         // It is saved with the room (a second after the change).
         await until(kp, () => true);
         for (let n = 0; n < 60 && !(kp.saves.length && kp.saves[kp.saves.length - 1].value.trash); n++) { await S.play([[0.1]]); await kp.page.waitForTimeout(100); }
         const file = kp.saves[kp.saves.length - 1].value;
         assert.deepEqual(file.windows, []);
         assert.deepEqual(file.trash, st.bin.trash, 'the saved room has the window in the bin');
         // The head ray on the bin: the dot sits on it, the rim lights up. A picture.
         S.head = lookAt([BX, 0.2, BZ]);
         await S.play([[0.3]]);
         st = await S.state();
         assert.deepEqual([st.bin.on, st.binLit], [true, true]);
         assert.equal(st.cursor.wall !== undefined, true);
         await shoot(kp, 'walls-bin.png');
         // A double pinch there: the window comes out of the bin as a ball and flies back to its place.
         const acts = await S.acts(dblK);
         assert.ok(acts.some(a => a.act === 'restored' && a.id === w0.id), JSON.stringify(acts.map(a => a.act)));
         st = await S.state();
         assert.equal(st.windows.length, 1);
         assert.deepEqual([st.windows[0].id, st.windows[0].wall, st.windows[0].cu, st.windows[0].cv, st.windows[0].w, st.windows[0].text], [w0.id, w0.wall, w0.cu, w0.cv, w0.w, 'bin test']);
         assert.equal(st.bin.full, false);
         assert.equal(st.binBall, false, 'the ball is out of the opening');
         assert.ok(st.drawn <= 20, `drawn ${st.drawn}`);
         assert.equal(await canvasesOwn(), 5);
         await S.play([[1.5]]);
         st = await S.state();
         assert.equal(st.windows[0].state, 'open', 'it unfolded on its place');
         // The bin is empty: a second double pinch is refused (red flash, a log line), and nothing changes.
         S.head = lookAt([BX, 0.2, BZ]);
         await S.play([[0.3]]);
         const refused = await S.acts(dblK.slice(0, 3));                               // (the flash is half a second: look right after the second pinch)
         assert.ok(refused.some(a => a.act === 'restoreRefused' && a.reason === 'bin empty'), JSON.stringify(refused.map(a => a.act)));
         st = await S.state();
         assert.deepEqual([st.dotRed, st.flash, st.windows.length], [true, true, 1]);
         await S.play([[cfg.REFUSE_FLASH_S + 0.3]]);
         assert.equal((await S.state()).dotRed, false, 'the red is over');
         await untilLog(kp, l => l.act === 'restoreRefused' && l.reason === 'bin empty');
         await untilLog(kp, l => l.act === 'restored' && l.id === w0.id);
         assert.equal(st.errors, 0, 'no frame threw');
         noPageErrors(kp);
         await close(kp);
      });
      // ---- L: the shelf and the three kinds of window --------------------------------------------------------------------------------------------
      await check('L: a board, a clock and a photo taken from the shelf and thrown keep their kind: three windows, five canvases, within 20 drawn nodes; the board draws and saves its stroke; the photo shows its picture', async () => {
         const lp = keep(await makePage(browser, relay, 14, 'kinds', makeDisk()));
         await enter(lp, url);
         const S = await alignPage(lp, [0.8, 0, 1.2], [1, 0, 0], true);          // in the room's left part, looking at the right wall: walls 0, 1 and 2 are in view
         const canvasesOwn = async () => (await run(lp, () => Object.keys(window._canvas_txtr || {}).length)) - lp.base.canvases;
         let st = await S.state();
         assert.equal(st.mode, 'use');
         assert.deepEqual(st.shelf.map(b => b.kind), cfg.SHELF_KINDS);
         assert.ok(st.drawn <= 20, `drawn ${st.drawn}`);
         const dirOf = d => dirModel(st.pose, d);
         // A fist at the ball of `kind` (the palm is 7.5 cm in front of the wrist of the test's hand), carried away at `speed` m/s along the room direction `dir`, and opened.
         const takeAndThrow = async (kind, dir, speed) => {
            const ball = st.shelf.find(b => b.kind === kind).pos, palm = S.m(ball), at0 = [palm[0], palm[1], palm[2] - 0.075], d = dirOf(dir);
            const steps = [[0.3, { right: { pose: 'open', at: at0 } }], [0.3, { right: { pose: 'fist', at: at0 } }], [0.6, { right: { pose: 'fist', at: at0 } }]];
            await S.play(steps);
            let now = await S.state();
            assert.deepEqual(now.windows.map(w => [w.kind, w.state]).filter(([k]) => k === kind), [[kind, 'held']], `${kind} is in the fist`);
            if (speed > 0) {
               const away = i => at0.map((x, k) => x + d[k] * speed * i / 30);
               const flick = [];
               for (let i = 1; i <= 6; i++) flick.push([1 / 30, { right: { pose: 'fist', at: away(i) } }]);
               await S.play([...flick, [0.2, { right: { pose: 'open', at: away(6) } }]]);
            } else await S.play([[0.2, { right: { pose: 'open', at: at0 } }]]);
            await S.play([[7.5]]);
            now = await S.state();
            const w = now.windows.find(x => x.kind === kind);
            assert.equal(w.state, 'open', `${kind} landed and is open`);
            assert.deepEqual(now.shelf, st.shelf, 'the balls stay on the shelf');
            return w;
         };
         const board = await takeAndThrow('board', [0, 0, 1], 3.5);
         const photo = await takeAndThrow('photo', [1, 0, 0], 3.0);
         const clock = await takeAndThrow('clock', [0, 0, 0], 0);
         st = await S.state();
         assert.deepEqual(st.windows.map(w => w.kind).sort(), ['board', 'clock', 'photo']);
         for (const w of [board, photo, clock]) near(w.w / w.h, 1.6, 1e-9);
         assert.ok(st.drawn <= 20, `drawn ${st.drawn}`);
         assert.equal(await canvasesOwn(), 5);
         // A touch on the board draws: the index tip in from 20 cm, along a line on the wall, out again.
         const corners = [[0, 0], [L, 0], [L, D], [0, D]];
         const wallOf = id => { const a = corners[id], b = corners[(id + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / len, 0, (b[1] - a[1]) / len]; return { o: [a[0], 0, a[1]], u, n: [-u[2], 0, u[0]] }; };
         const bw = wallOf(board.wall);
         const tip = (cu, cv, z) => S.m([bw.o[0] + cu * bw.u[0] + z * bw.n[0], cv, bw.o[2] + cu * bw.u[2] + z * bw.n[2]]);
         const at = (cu, cv, z) => [1 / 30, { right: { pose: 'point', tip: tip(cu, cv, z) } }];
         const line = [at(board.cu - 0.3, board.cv, 0.2), at(board.cu - 0.3, board.cv, 0.2)];
         for (let i = 0; i <= 12; i++) line.push(at(board.cu - 0.3 + 0.05 * i, board.cv + 0.12 * Math.sin(i / 2), 0.005));
         line.push(at(board.cu + 0.3, board.cv, 0.2), at(board.cu + 0.3, board.cv, 0.2));
         const before = (await S.state()).repaints;
         const acts = await run(lp, list => list.flatMap(f => wallsDebug.feed(f)), S.frames(line));
         st = await S.state();
         assert.equal(st.windows.find(w => w.kind === 'board').strokes, 1, 'one stroke on the board');
         assert.ok(acts.some(a => a.act === 'stroke' && a.points >= 10), JSON.stringify(acts.filter(a => a.act === 'stroke')));
         assert.ok(st.repaints > before, 'the board was painted again');
         await S.play([[0.3]]);
         for (let n = 0; n < 60 && !lp.saves.some(x => x.value.windows.some(w => w.kind === 'board' && w.strokes && w.strokes.length === 1)); n++) { await S.play([[0.1]]); await lp.page.waitForTimeout(100); }
         const saved = lp.saves[lp.saves.length - 1].value;
         assert.deepEqual(saved.windows.map(w => w.kind).sort(), ['board', 'clock', 'photo']);
         const sb = saved.windows.find(w => w.kind === 'board');
         assert.ok(sb.strokes.length === 1 && sb.strokes[0].length >= 10 && sb.strokes[0].flat().every(v => v >= 0 && v <= 1), 'the stroke is saved, in 0..1 of the window');
         assert.equal(saved.windows.find(w => w.kind === 'clock').timer, undefined);
         // The photo's canvas shows the picture (anything but the mat, once it has loaded).
         const unit = st.windowUnits[st.windows.findIndex(w => w.kind === 'photo')];
         const picture = await until(lp, async ([u, PW, PH]) => {
            const d = window._canvas_txtr[u].src.getContext('2d').getImageData(0, 0, PW, PH).data;
            let n = 0;
            for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 239) + Math.abs(d[i + 1] - 233) + Math.abs(d[i + 2] - 220) > 60) n++;
            return n > 20000 ? n : 0;
         }, [unit, ...cfg.WINDOW_PX]);
         assert.ok(picture > 20000, 'the photo is drawn on its canvas');
         // A look at all three (the viewer, the walls and the shelf), with the strip hidden by nothing.
         await S.play([[0.5]]);
         await shoot(lp, 'walls-kinds.png');
         st = await S.state();
         assert.equal(st.errors, 0, 'no frame threw');
         assert.equal(await canvasesOwn(), 5);
         noPageErrors(lp);
         await close(lp);
      });
   } finally {
      for (const r of pages) await r.page.close().catch(() => {});
      await browser.close().catch(() => {});
   }
   console.log(`${passed} walls browser checks passed.`);
   if (failed.length) { console.log(`${failed.length} FAILED:\n - ` + failed.join('\n - ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
