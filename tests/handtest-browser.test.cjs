// Playwright smoke test of the hand-judging test scene (doc/final-hands-test.md) in a real browser (headless Chromium), served by the class
// server (start your own copy on a free port: `node server/main.js <port> <wsPort>`; XR_TEST_URL is its address, default http://localhost:2026/).
// There are no hands on a laptop browser, so the test is the hands: a synthetic person (tests/handtest.test.cjs) drives a session in Node (the
// "shadow") and every frame it gives the shadow is fed to the page's scene too (`handtestDebug.feed(frame)`, in the model frame, exactly what the
// hardware layer would read), at the head the page really has. Both run the same session code on the same frames, so they must say the same.
// Nothing is written to the repository: the WebSocket goes to a fake relay, `/set` and `/log` are recorded and answered here, and the GET of
// `runs/handtest/refs.json` is answered from what the test's own `/set` wrote (404 until then, as the class server does).
// Checks:
//   1  the scene loads: no console error, a panel placed from the head, one canvas of its own, nothing saved.
//   2  a fed session gets through the first reference and its replay (which loops until a double pinch keeps it): the same phases as the shadow, the take saved under
//      `runs/handtest/<id>-001` (a file of its own, what the shadow saved, well under 2 MB, its line in the server log), the replayed hands
//      (two meshes from the wrists to the fingertips) there during the replay and gone after it; a screenshot of the panel with the replayed hands.
//   3  the three references: the refs file is written once all three are in; the pages state agrees with the shadow's; the first ready screen of
//      a word loops its reference as blue hands.
//  3b  the ready screen of a wrong take, the countdown with the blue first pose, and GO with its bar: what the panel says, pictures
//      (<HANDTEST_SHOT>-ready.png, -count.png, -go.png), and the smallest type under the heading (60 px).
//   4  the scene is left cleanly: the canvas and its texture channel given back.
//   5  a start from saved references (?handtestRef=saved): the GET of refs.json is answered, the three references come in as takes 1 to 3 with
//      fromSaved, and the first thing asked is the first tuning take; with no file (404) it says so and records the references itself.
// Run: source ~/.nvm/nvm.sh && nvm use 18; P=~/.cache/doorways-pw; LD_LIBRARY_PATH=$(find $P/libs -type d | tr '\n' ':') NODE_PATH=$P/pw/node_modules \
//      XR_TEST_URL=http://localhost:<port>/ HANDTEST_SHOT=<png> node tests/handtest-browser.test.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const load = require('./esm.cjs');
const { createAuthor } = require('./handtest.test.cjs');

const SHOT = process.env.HANDTEST_SHOT || path.join(os.tmpdir(), 'handtest.png');
const POSTS = new Set(['/log', '/set']);
const ID = 'bt1', SEED = 3;

// ---- a relay like the classroom's, the pages with their routes ---------------------------------------------------------------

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

// The text field of a multipart form body (the class server's client sends `key`, `value` and `log` that way).
const field = (body, name) => { const m = new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body || ''); return m ? m[1] : null; };

// disk: { files: { 'runs/handtest/refs.json': text } }, what the fake server holds (what /set wrote, as the class server writes a key + '.json').
const makePage = async (browser, relay, id, name, disk) => {
   const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
   page.setDefaultTimeout(20000);
   const rec = { page, id, name, errors: [], logs: [], saves: [], gets: [], others: [] };
   page.on('pageerror', e => { if (!['Empty gltf model', 'Requested device not found'].includes(e.message)) rec.errors.push(`${name}: ${e.message}\n${String(e.stack || '').split('\n').slice(0, 6).join('\n')}`); });
   page.on('console', m => {
      if (m.type() !== 'error') return;
      if (/404/.test(m.text()) && /\.json(\?|$)/.test(m.location().url || '')) return;       // a saved file that is not there yet
      if (/^(Empty gltf model|Failed to acquire camera feed|Requested device not found)/.test(m.text())) return;
      rec.errors.push(`${name}: ${m.text()} (${JSON.stringify(m.location())})`);
   });
   page.on('request', r => { if (r.method() === 'POST' && !POSTS.has(new URL(r.url()).pathname)) rec.errors.push(`${name}: unexpected POST ${r.url()}`); });
   await relay.join(page, id);
   await page.route('**/set', async route => {
      const body = route.request().postData() || '';
      const key = field(body, 'key'), value = field(body, 'value');
      if (key !== null && value !== null && key.startsWith('runs/handtest/')) { rec.saves.push({ key, text: value, value: JSON.parse(value) }); disk.files[key] = value; }
      else rec.others.push(key);                                    // the framework's own (not this scene's)
      await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
   });
   await page.route('**/log', async route => {
      for (const line of String(field(route.request().postData(), 'log') || '').split(/\r?\n/)) {
         const m = /^handtest (\{.*\})$/.exec(line);
         if (m) rec.logs.push(JSON.parse(m[1]));
      }
      await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
   });
   await page.route('**/runs/handtest/*.json*', async route => {
      if (route.request().method() !== 'GET') return route.continue();
      const key = new URL(route.request().url()).pathname.replace(/^\//, '');
      rec.gets.push(key);
      return key in disk.files
         ? route.fulfill({ status: 200, contentType: 'application/json', body: disk.files[key] })
         : route.fulfill({ status: 404, contentType: 'text/plain', body: `Cannot GET /${key}` });
   });
   return rec;
};

const run = (rec, f, a) => rec.page.evaluate(f, a);
const until = async (rec, f, a, tries = 300) => {
   for (let n = 0; n < tries; n++) { const v = await run(rec, f, a); if (v) return v; await rec.page.waitForTimeout(100); }
   throw new Error(`${rec.name} never became: ${f}`);
};
// The same for something the test itself has been told (what the fake server was sent).
const waitFor = async (rec, f, tries = 100) => {
   for (let n = 0; n < tries; n++) { const v = f(); if (v) return v; await rec.page.waitForTimeout(100); }
   throw new Error(`${rec.name} never got: ${f}`);
};
const noPageErrors = rec => {
   if (rec.errors.length) console.error(`PAGE ERRORS of ${rec.name} at ${new Date().toISOString()}:\n` + JSON.stringify(rec.errors, null, 1));
   assert.deepEqual(rec.errors, [], rec.name + ' had no page errors');
};
const scene = async (rec, name) => {
   await rec.page.getByText(name, { exact: true }).click();
   await rec.page.evaluate(() => document.querySelector('details')?.removeAttribute('open'));
};
const open = async (rec, url, query = '') => {
   await rec.page.goto(url.href + query);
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
const frames = (rec, n = 6) => run(rec, n => new Promise(done => { let k = 0; const f = () => ++k >= n ? done() : requestAnimationFrame(f); f(); }), n);
const enter = async (rec, url, query) => {
   await open(rec, url, query);
   rec.base = await stable(rec, () => ({ canvases: Object.keys(window._canvas_txtr || {}).length, channels: new Set(window.txtrChannel).size }));
   await scene(rec, 'handtest');
   await until(rec, () => !!(window.handtestDebug && window.handtestDebug.state));
   await frames(rec, 4);
};

(async () => {
   const url = new URL(process.env.XR_TEST_URL || 'http://localhost:2026/');
   const J = await load('js/scenes/handtest/judge.js');
   const S = await load('js/scenes/handtest/session.js');
   const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
   let passed = 0, open_ = null;
   const failed = [];
   const check = async (name, fn) => {
      try { await fn(); passed++; console.log('ok -', name); } catch (e) {
         if (!process.env.HANDTEST_KEEP_GOING) throw e;
         failed.push(name); console.log('FAIL -', name, '::', String(e.message).split('\n').slice(0, 2).join(' | ').slice(0, 300));
      }
   };

   // The shadow: a session of the same code, driven by the synthetic author at the page's own head; what it is given is queued for the page.
   const driver = (rec, camera, opts) => {
      const shadow = S.createSession({ id: opts.id, seed: opts.seed, savedRefs: opts.savedRefs });
      const A = createAuthor(J, { head: camera, dt: 1 / 30, events: opts.events || {} });
      const saves = [];
      let queue = [], view = null;
      const spy = { state: () => shadow.state(), step: f => { queue.push(f); const out = shadow.step(f); saves.push(...out.save); view = out.view; return out; } };
      // Plays frames into both, `batch` at a time, until stop(shadowState) is true (checked after every frame; the page gets exactly the same frames).
      const play = async (stop, { batch = 150, max = 200000 } = {}) => {
         let n = 0;
         while (n < max) {
            queue = [];
            while (queue.length < batch && n < max && !stop(shadow.state())) { A.step(spy); n++; }
            if (queue.length) await run(rec, list => { for (const f of list) window.handtestDebug.feed(f); }, queue);
            if (stop(shadow.state())) return n;
         }
         throw new Error(`the shadow never got to the stop in ${max} frames: ${shadow.state().phase}`);
      };
      return { shadow, A, saves, play, view: () => view };
   };
   const strip = takes => JSON.stringify(takes.map(r => ({ ...r, frames: Array.isArray(r.frames) ? r.frames.length : r.frames })));

   try {
      const relay = makeRelay(url);
      const disk = { files: {} };
      const rec = await makePage(browser, relay, 0, 'handtest', disk);
      open_ = rec;
      await enter(rec, url, `?handtestId=${ID}&handtestSeed=${SEED}`);
      let st = await run(rec, () => window.handtestDebug.state());

      await check('1: the scene loads without a console error: idle, a panel placed from the head, one canvas of its own, nothing saved, nothing replayed', async () => {
         assert.equal(st.phase, 'idle');
         assert.equal(st.errors, 0);
         assert.ok(st.camera && st.camera.o.every(Number.isFinite) && st.camera.d.every(Number.isFinite), 'the real head is read from the views');
         assert.equal(st.panelShown, true, 'the panel is there in idle');
         assert.equal(st.canvases, 1, 'one canvas');
         assert.equal(st.replayShown, 0);
         assert.deepEqual(st.writes, []);
         assert.equal(rec.saves.length, 0);
         assert.ok(st.repaints >= 1, 'the panel was painted');
         assert.equal(st.view.lines[0], '拇指和食指连捏两次开始');
         assert.equal(await run(rec, () => typeof window.handtestDebug.feed), 'function');
         assert.deepEqual(await run(rec, () => window.worldCoords), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 'the world stays where it is');
         noPageErrors(rec);
      });

      const camera = st.camera;
      const D = driver(rec, camera, { id: ID, seed: SEED });
      let shot = null;

      await check('2: a fed session gets through the first reference and its replay, saves the take, draws the replayed hands, and the page says what the shadow says', async () => {
         // up to the start of the replay of the first reference (a double pinch, the ready screen and its double pinch, the countdown, GO, the take, STOP)
         await D.play(s => s.phase === 'replay');
         await frames(rec, 3);
         assert.equal(D.shadow.state().takes.length, 1);
         // the replay loops until it is answered (the author double-pinches after 3 s). Almost a second into it: a picture.
         const t0 = D.A.t;
         await D.play(s => s.phase !== 'replay' || D.A.t > t0 + 0.8, { batch: 10 });
         let mid = await run(rec, () => window.handtestDebug.state());
         assert.equal(mid.phase, 'replay');
         assert.equal(mid.replayShown, 2, 'two complete hands, drawn');
         assert(await run(rec,()=>['left','right'].every(h=>clay.getMesh('replayHand'+h)?.isTriangles)));
         assert.equal(mid.panelShown, true);
         assert.equal(mid.view.replay, true);
         assert.equal(mid.takes.length, 1);
         await rec.page.keyboard.press('h');                 // the viewer's key that hides its header, which covers the panel's corner
         await frames(rec, 8);
         await rec.page.screenshot({ path: SHOT });
         await rec.page.keyboard.press('h');
         shot = fs.statSync(SHOT).size;
         assert.ok(shot > 5000, `a picture of ${shot} bytes`);
         // on to the end of it: the next reference is asked for, the replayed hands are gone
         await D.play(s => s.phase === 'ready' && s.slot.idx === 1);
         await frames(rec, 3);
         st = await run(rec, () => window.handtestDebug.state());
         assert.equal(st.replayShown, 0, 'the replayed hands are gone');
         assert.equal(st.view.sub, '示范 2/3');
         // the page agrees with the shadow on everything about the takes
         const sh = D.shadow.state();
         assert.equal(strip(st.takes), strip(sh.takes), 'the same takes (frames counted)');
         assert.equal(st.phase, sh.phase); assert.equal(st.cur, sh.cur);
         assert.deepEqual([st.view.tone, st.view.head, st.view.sub, st.view.lines], [D.view().tone, D.view().head, D.view().sub, D.view().lines], 'the same panel text');
         assert.ok(st.takes[0].keys >= 2, `key poses of the first reference: ${st.takes[0].keys}`);
         assert.equal(st.takes[0].lost, false);
         // the take is saved under its own key, with what the shadow saved, well under 2 MB; its line is in the server log
         await waitFor(rec, () => rec.saves.length >= 1);
         const w = rec.saves.find(s => s.key === `runs/handtest/${ID}-001.json`);
         assert.ok(w, `saved keys: ${rec.saves.map(s => s.key)}`);
         assert.ok(w.text.length < 2e6 && w.text.length > 1000, `the file is ${w.text.length} bytes`);
         const want = D.saves.find(s => s.key === `runs/handtest/${ID}-001`);
         assert.deepEqual(w.value, JSON.parse(JSON.stringify(want.value)), 'the file is the take the session made');
         assert.equal(w.value.word, 'WANT'); assert.equal(w.value.block, 'reference'); assert.equal(w.value.n, 1); assert.equal(w.value.frames.length, 90);
         assert.equal(w.value.frames[0].length, 2); assert.equal(w.value.frames[0][0].length, 75);
         const logged = await waitFor(rec, () => rec.logs.find(l => l.key === `runs/handtest/${ID}-001`));
         assert.deepEqual([logged.word, logged.block, logged.lost, logged.discarded], ['WANT', 'reference', false, false]);
         assert.equal(rec.saves.some(s => s.key === 'runs/handtest/refs.json'), false, 'the references file waits for all three');
         console.log(`the first take's file: ${w.text.length} bytes; the picture ${SHOT} (${shot} bytes)`);
         noPageErrors(rec);
      });

      await check('3: the three references: the references file is written once all three are in, with the three words; the page and the shadow agree', async () => {
         await D.play(s => s.phase === 'ready' && s.slot.idx === 3);
         await frames(rec, 3);
         st = await run(rec, () => window.handtestDebug.state());
         const sh = D.shadow.state();
         assert.equal(strip(st.takes), strip(sh.takes));
         assert.equal(st.takes.filter(r => r.block === 'reference' && !r.lost && !r.discarded).length, 3);
         await waitFor(rec, () => rec.saves.some(s => s.key === 'runs/handtest/refs.json'));
         const refs = rec.saves.filter(s => s.key === 'runs/handtest/refs.json');
         assert.equal(refs.length, 1, 'written once');
         assert.deepEqual(Object.keys(refs[0].value.refs).sort(), ['PLAY', 'WANT', 'YES']);
         assert.ok(refs[0].text.length < 2e6, `the references file is ${refs[0].text.length} bytes`);
         const keys = rec.saves.map(s => s.key);
         for (const n of ['001', '002', '003']) assert.ok(keys.includes(`runs/handtest/${ID}-${n}.json`), `${n} saved`);
         assert.equal(st.view.sub, '校准 1/18');
         assert.equal(st.replayShown, 2, 'the first ready screen of the word loops its reference as blue hands');
         assert.equal(st.errors, 0);
         noPageErrors(rec);
         console.log(`the references file: ${refs[0].text.length} bytes`);
      });

      await check('3b: the ready screen of a wrong take (orange, "Palms"-style line, "其他动作照常", fists hint, double pinch to GO), the countdown with the blue first pose, and GO with its bar; pictures; the type never under 60 px', async () => {
         const snap = async name => {
            await rec.page.keyboard.press('h');                 // the viewer's key that hides its header
            await frames(rec, 8);
            await rec.page.screenshot({ path: `${SHOT.replace(/\.png$/, '')}-${name}.png` });
            await rec.page.keyboard.press('h');
         };
         const now = () => run(rec, () => window.handtestDebug.state());
         // the ready screen of slot 4 (WANT, fingers stay straight): a wrong take
         await D.play(s => s.phase === 'ready' && s.slot.idx === 4);
         await frames(rec, 3);
         let v = (await now()).view;
         assert.deepEqual([v.phase, v.tone, v.hot, v.lines], ['ready', 'wrong', 1, ['手指始终伸直', '其他动作照常', '双拳举起一秒，重做上次动作', '连捏两次开始倒计时']]);
         assert.equal((await now()).replayShown, 0, 'no blue hands on this ready screen');
         await snap('ready');
         // the countdown, at "2": the blue hands in the first pose of the WANT reference
         await D.play(() => D.view().phase === 'countdown' && D.view().head === '2');
         await frames(rec, 3);
         let st3 = await now();
         assert.deepEqual([st3.view.phase, st3.view.tone, st3.view.head, st3.view.lines[0]], ['countdown', 'count', '2', '请摆好起始手势']);
         assert.equal(st3.replayShown, 2, 'the first pose as blue hands, both hands');
         await snap('count');
         // GO, with the bar at about half
         await D.play(() => D.view().phase === 'take' && D.view().bar <= 0.6);
         await frames(rec, 3);
         st3 = await now();
         assert.deepEqual([st3.view.phase, st3.view.tone, st3.view.head], ['take', 'go', '开始']);
         assert.ok(st3.view.bar > 0 && st3.view.bar <= 0.7, `the bar: ${st3.view.bar}`);
         assert.equal(st3.replayShown, 0, 'no blue hands during GO');
         await snap('go');
         // everything on the panel so far was painted with type of 60 px or more (the heading is bigger)
         assert.ok(st3.minText >= 60, `the smallest type under the heading: ${st3.minText} px`);
         assert.equal(st3.errors, 0);
         const sh = D.shadow.state();
         assert.equal(st3.phase, sh.phase); assert.equal(strip(st3.takes), strip(sh.takes));
         noPageErrors(rec);
      });

      await check('4: leaving the scene gives the canvas and its texture channel back, and the hook goes', async () => {
         await run(rec, () => window.chooseFlag('simple'));
         await until(rec, () => !window.handtestDebug);
         assert(await run(rec,()=>!clay.getMesh('replayHandleft')&&!clay.getMesh('replayHandright')));
         await rec.page.waitForTimeout(500);
         assert.equal(await run(rec, () => Object.keys(window._canvas_txtr || {}).length), rec.base.canvases, 'every canvas given back');
         assert.equal(await run(rec, () => new Set(window.txtrChannel).size), rec.base.channels, 'and every channel');
         noPageErrors(rec);
      });
      await rec.page.close(); open_ = null;

      await check('5: a start from saved references: the file is fetched and answered, the references become takes 1 to 3 (fromSaved), the first thing asked is a tuning take; with no file it says so', async () => {
         const again = await makePage(browser, relay, 1, 'handtest-saved', disk);
         open_ = again;
         await enter(again, url, `?handtestId=bt2&handtestSeed=4&handtestRef=saved`);
         await until(again, () => window.handtestDebug.state().saved === 'ok');
         assert.ok(again.gets.includes('runs/handtest/refs.json'), `GETs: ${again.gets}`);
         const s0 = await run(again, () => window.handtestDebug.state());
         assert.equal(s0.view.lines[0], '已加载示范');
         const cam = s0.camera;
         const E = driver(again, cam, { id: 'bt2', seed: 4, savedRefs: true });
         // the shadow gets the same file (the page's GET is answered with it)
         E.shadow.giveRefs(JSON.parse(disk.files['runs/handtest/refs.json']));
         await E.play(s => s.phase === 'ready');
         await frames(again, 3);
         const s1 = await run(again, () => window.handtestDebug.state());
         assert.equal(s1.view.sub, '校准 1/18');
         assert.equal(s1.plan, 78);
         assert.deepEqual(s1.takes.map(r => [r.n, r.word, r.fromSaved]), [[1, 'WANT', true], [2, 'YES', true], [3, 'PLAY', true]]);
         assert.equal(strip(s1.takes), strip(E.shadow.state().takes));
         const ks = again.saves.map(s => s.key);
         for (const n of ['001', '002', '003']) assert.ok(ks.includes(`runs/handtest/bt2-${n}.json`), `${n} written`);
         assert.equal(ks.includes('runs/handtest/refs.json'), false, 'the saved references are not written again');
         noPageErrors(again);
         await again.page.close(); open_ = null;
         // no file: a 404 for the GET
         delete disk.files['runs/handtest/refs.json'];
         const none = await makePage(browser, relay, 2, 'handtest-none', disk);
         open_ = none;
         await enter(none, url, `?handtestId=bt3&handtestSeed=5&handtestRef=saved`);
         await until(none, () => window.handtestDebug.state().saved === 'none');
         const s2 = await run(none, () => window.handtestDebug.state());
         assert.equal(s2.view.lines[0], '没有找到已保存的示范');
         assert.equal(s2.plan, 0);
         noPageErrors(none);
         await none.page.close(); open_ = null;
      });
   } catch (e) {
      if (open_) { try { console.error('the page at the failure:', JSON.stringify(await run(open_, () => window.handtestDebug && window.handtestDebug.state()).catch(() => null)).slice(0, 1500)); } catch (x) { /* gone */ } }
      throw e;
   } finally {
      await browser.close();
   }
   console.log(`${passed} handtest browser checks passed.`);
   if (failed.length) { console.log(`${failed.length} FAILED:\n - ` + failed.join('\n - ')); process.exit(1); }
})().catch(err => { console.error(err); process.exit(1); });
