// The hand test (throwaway spike, 2026-12-12; spec: doc/final-hands-test.md): can three measures (fingers, palm, place) tell a movement done right
// from one done wrong on a Quest 3S? About 15 minutes at the author's pace: record three words once, tune one number on 18 takes, then 60 scored takes. Nothing moves on by itself: each take waits for a double pinch.
//
// This file is the shell: it reads the hardware (or the test's feed), keeps the framework's world fixed, hands one frame at a time to the session
// (handtest/session.js, pure: the state machine and what to save), draws its panel (one canvas quad, fixed in the world, painted again only when its
// text changes) and the replayed reference as blue hands (handtest/judge.js scores, session.js decides), and writes what the session says to the class
// server: one file per take under runs/handtest/ (a file over 2 MB would be refused), `refs` and `<session>-result`.
//
// ?handtestRef=saved starts from the references of an earlier session (runs/handtest/refs) and skips step 1, so that another person can be tested
// against the author's. ?handtestId=<name> and ?handtestSeed=<n> choose the session's name and the shuffle (the browser test needs them).
//
// Test hook: window.handtestDebug = {
//    feed(frame | null)   hands the scene one frame in the model frame, { t, head: { o, d } | null, hands: { left, right } } with a hand being
//                         { joints: [25 x [x, y, z]] } or null, runs it at once and returns what the session said ({ view, save }); from then on the
//                         hardware is not read. feed(null) goes back to the hardware.
//    state()              the session's state (its takes without their frames: `frames` is the count), the view now (`view`, with the panel's text),
//                         what has been written (`writes`: key and size), the canvases (`canvases`), the replayed hands drawn (`replayShown`), errors,
//                         and the real head (`camera`, model frame) that a test puts its fed head at.
// }
import { skin } from './hands/draw.js';
import { createHardware, nowS } from './handtest/hardware.js';
import { canvasQuad } from './rails/canvasQuad.js';
import { releaseTextures } from './rails/textures.js';
import { createSession, COLS, MAX_LINES } from './handtest/session.js';

const PANEL_W = 1.2, PANEL_H = 0.675; // metres; the canvas is 1024 x 576
const PX = [1024, 576];
const SAVE_REFS_WAIT_S = 5;           // the saved references are given up on after this long

// ---- the panel's picture ---------------------------------------------------------------------------------------------------------
// plate and rim of each tone; GO is all green and STOP all red, so that nothing else on the panel can be taken for them. All text under the heading is 60 px
// or bigger on the 1024 px canvas; a line that would be wider than the canvas is shrunk, never cut.
const TONES = { info: ['#070d18', '#35c9ee'], wait: ['#1b1404', '#ffb020'], wrong: ['#190d05', '#ff8a2a'], count: ['#0a1530', '#7fd8ff'],
                go: ['#08842e', '#ffffff'], stop: ['#c1121f', '#ffffff'], done: ['#070d18', '#7dff9a'] };
const INK = '#e3ecf8', HOT = '#ff9a3c';
const TEXT_PX = 60, LINE_STEP = 74, EDGE = 34, INNER_W = PX[0] - 2 * EDGE;
const paintStats = { minText: Infinity };            // the smallest type used for any text under the heading (the test looks at it: it must stay at TEXT_PX)
const put = (ctx, text, x, y, size, align = 'left', maxW = INNER_W, heading = false) => {
   ctx.font = `bold ${size}px HandsSC, monospace`;
   const w = ctx.measureText(text).width;
   if (w > maxW) { size = Math.floor(size * maxW / w); ctx.font = `bold ${size}px HandsSC, monospace`; }
   if (!heading) paintStats.minText = Math.min(paintStats.minText, size);
   ctx.textAlign = align; ctx.fillText(text, x, y);
};
const paintPanel = (ctx, v) => {
   const [W, H] = PX, [plate, rim] = TONES[v.tone] || TONES.info;
   ctx.fillStyle = plate; ctx.fillRect(0, 0, W, H);
   ctx.strokeStyle = rim; ctx.lineWidth = 12; ctx.strokeRect(6, 6, W - 12, H - 12);
   ctx.textBaseline = 'alphabetic';
   const lines = v.lines.slice(0, MAX_LINES).map(l => l.slice(0, COLS)), hot = v.hot || 0;
   if (v.tone === 'count') {
      ctx.fillStyle = rim; put(ctx, v.head, W / 2, 300, 300, 'center', INNER_W, true);
      lines.forEach((line, i) => { ctx.fillStyle = i >= lines.length - hot ? HOT : INK; put(ctx, line, W / 2, 400 + i * LINE_STEP, TEXT_PX, 'center'); });
   } else if (v.tone === 'go') {
      ctx.fillStyle = '#ffffff'; put(ctx, v.head, W / 2, 200, 190, 'center', INNER_W, true);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8; ctx.strokeRect(EDGE, 235, INNER_W, 90);
      ctx.fillRect(EDGE + 6, 241, Math.round((INNER_W - 12) * (v.bar === null ? 0 : v.bar)), 78);
      lines.forEach((line, i) => put(ctx, line, W / 2, 425 + i * LINE_STEP, TEXT_PX, 'center'));
   } else if (v.tone === 'stop') {
      ctx.fillStyle = '#ffffff'; put(ctx, v.head, W / 2, 290, 250, 'center', INNER_W, true);
      lines.forEach((line, i) => put(ctx, line, W / 2, 410 + i * LINE_STEP, TEXT_PX, 'center'));
   } else {
      ctx.fillStyle = v.tone === 'done' ? rim : INK; put(ctx, v.head, EDGE, 118, 110, 'left', INNER_W * 0.6, true);
      if (v.sub) { ctx.fillStyle = rim; put(ctx, v.sub, W - EDGE, 118, TEXT_PX, 'right', INNER_W * 0.62); }
      lines.forEach((line, i) => { ctx.fillStyle = i < hot ? HOT : INK; put(ctx, line, EDGE, 215 + i * LINE_STEP, TEXT_PX); });
   }
};

let cleanup;
export const init = async (model, ctx = {}, ctxForever = {}) => {
   ctxForever.handtestCleanup?.();                    // a hot reload: the old one first
   const clay = window.clay;
   const { keepWorld, cameraNow, hardwareFrame } = createHardware(clay);
   let dead = false, fed = false, errors = 0, lastError = '', repaints = 0;

   // ---- the session ---------------------------------------------------------------------------------------------------------------
   const params = new URLSearchParams(globalThis.location?.search || '');
   const stamp = new Date(), two = n => String(n).padStart(2, '0');
   const id = (params.get('handtestId') || `${stamp.getFullYear()}${two(stamp.getMonth() + 1)}${two(stamp.getDate())}-${two(stamp.getHours())}${two(stamp.getMinutes())}${two(stamp.getSeconds())}`).replace(/[^\w-]/g, '');
   const seed = Number.isFinite(+params.get('handtestSeed')) && params.get('handtestSeed') !== null ? +params.get('handtestSeed') : Date.now() % 100000;
   const wantSaved = params.get('handtestRef') === 'saved';
   const session = createSession({ id, seed, savedRefs: wantSaved });
   let refsTimer = null, refsAnswered = false;
   const giveRefs = file => {
      if (refsAnswered || dead) return;
      refsAnswered = true; clearTimeout(refsTimer);
      try { session.giveRefs(file); } catch (e) { console.error('handtest:', e); session.giveRefs(null); }
   };
   if (wantSaved) {
      refsTimer = setTimeout(() => giveRefs(null), SAVE_REFS_WAIT_S * 1000);
      if (!window.server?.get) giveRefs(null);
      else try { window.server.get('runs/handtest/refs', file => giveRefs(file), () => giveRefs(null)); } catch (e) { giveRefs(null); }
   }

   // ---- the panel and the replayed hands ----------------------------------------------------------------------------------------
   const owned = [];
   const root = model.add();
   const panel = canvasQuad(root, owned, { px: PX, size: [PANEL_W, PANEL_H], colour: [2, 2.1, 2.2], paint: q => paintPanel(q.ctx, { tone: 'info', head: '手势测试', sub: '', lines: [], hot: 0, bar: null }) });
   panel.face.ignore = true;
   let shownSig = null, panelKey = '', lastView = null;
   document.fonts.load('500 24px HandsSC','手').then(() => { shownSig=null; })
      .catch(() => console.warn('中文字体加载失败，使用系统字体'));
   const panelM = new Array(16).fill(0);
   // Fixed in the world: centre c, facing back along the heading f (the author's right is (-fz, 0, fx)).
   const placePanel = p => {
      const m = panelM, hw = PANEL_W / 2, hh = PANEL_H / 2;
      m[0] = -p.f[1] * hw; m[1] = 0; m[2] = p.f[0] * hw; m[3] = 0;
      m[4] = 0; m[5] = hh; m[6] = 0; m[7] = 0;
      m[8] = -p.f[0]; m[9] = 0; m[10] = -p.f[1]; m[11] = 0;
      m[12] = p.c[0]; m[13] = p.c[1]; m[14] = p.c[2]; m[15] = 1;
      panel.face.setMatrix(m);
   };

   const hands = ['left','right'].map(h => skin(clay,root,'replayHand'+h));
   let replayShown = 0;
   const drawHands = replay => {
      replayShown = hands[0](replay?.left,.84) + hands[1](replay?.right,.84);
   };

   // ---- the writes --------------------------------------------------------------------------------------------------------------------
   const writes = [];
   const doSaves = list => {
      for (const w of list) {
         let size = 0;
         try { window.server?.set?.(w.key, w.value); size = JSON.stringify(w.value).length; } catch (e) { /* the server may be gone */ }
         writes.push({ key: w.key, size, t: Math.round(nowS() * 1000) / 1000 });
         const v = w.value;
         try { window.server?.log?.(`handtest ${JSON.stringify({ key: w.key, size, word: v.word, block: v.block, ask: v.ask, lost: v.lost, discarded: v.discarded, score: v.score, scale: v.scale ?? null })}`); } catch (e) { /* ditto */ }
      }
   };


   // ---- one frame ---------------------------------------------------------------------------------------------------------------------
   const process = frame => {
      const out = session.step(frame), v = out.view;
      lastView = v;
      if (out.save.length) doSaves(out.save);
      if (v.sig !== shownSig) { shownSig = v.sig; paintPanel(panel.ctx, v); panel.touch(); repaints++; }
      const key = v.panel ? v.panel.c.join(',') + ',' + v.panel.f.join(',') : '';
      if (key !== panelKey) { panelKey = key; if (v.panel) placePanel(v.panel); panel.face.ignore = !v.panel; }
      drawHands(v.replay);
      return out;
   };

   model.animate(() => {
      if (dead) return;
      try {
         keepWorld();
         if (!fed) process(hardwareFrame(cameraNow()));
      } catch (e) {
         errors++;
         const message = e.message + ' ' + (e.stack?.split('\n')[1]?.trim() || '');
         if (message !== lastError) console.error('handtest:', e);
         lastError = message;
      }
   });

   // ---- the test hook ----------------------------------------------------------------------------------------------------------------------
   window.handtestDebug = {
      feed(frame) {
         if (frame === null || frame === undefined) { fed = false; return null; }
         fed = true;
         return process(frame);
      },
      state() {
         const st = session.state();
         return { ...st, takes: st.takes.map(r => ({ ...r, frames: r.frames.length })), plan: st.plan.length, fed, errors, lastError, view: lastView && { ...lastView, replay: !!lastView.replay },
                  writes, canvases: owned.length, repaints, replayShown, panelShown: !panel.face.ignore, id, seed, camera: cameraNow(), minText: paintStats.minText };
      },
   };

   cleanup = ctxForever.handtestCleanup = () => {
      dead = true;
      clearTimeout(refsTimer);
      model.remove(root);
      for (const h of ['left','right']) delete clay.formMesh()['replayHand'+h];
      releaseTextures(owned);
      delete window.handtestDebug;
      delete ctxForever.handtestCleanup;
   };
};

export const deinit = () => { cleanup?.(); cleanup = null; };
