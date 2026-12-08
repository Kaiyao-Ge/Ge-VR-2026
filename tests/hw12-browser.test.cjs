// HW12 in a real browser (headless Chromium) on file://: the page's headings, and the checks every figure passes (it draws, it
// moves, it turns by drag, it holds still with reduced motion, it survives a hidden canvas, a high-DPI screen and a narrow one),
// the Bezel figure's window (a drag that starts on it moves it, one that starts off it orbits, it stays in the dashed region), and
// a figure that throws does not stop the others. Nothing is served: the page is opened by path, as a double-click would.
// Run: P=~/.cache/doorways-pw; LD_LIBRARY_PATH=$(find $P/libs -type d | tr '\n' ':') NODE_PATH=$P/pw/node_modules \
//        timeout 300 node tests/hw12-browser.test.cjs
// The screenshots go to $HW12_SHOTS (default: the system temp folder).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PAGE = pathToFileURL(path.join(__dirname, '..', 'hw12', 'index.html')).href;
const SHOTS = process.env.HW12_SHOTS || os.tmpdir();
const FIGURES = ['bezel', 'cue', 'hands'];
const ANIMATED = new Set(['cue', 'hands']);          // the Bezel figure has no idle motion: only the viewer's mouse moves its window
const H2 = ['1. Past the Bezel', '2. Cue', '3. Hand over Hand'];

let passed = 0;
const check = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sel = name => `canvas.fig[data-fig="${name}"]`;

// The canvas's pixels: how many are drawn (the canvas is transparent where nothing is drawn), and a hash of all of them.
const snap = (page, name) => page.evaluate(s => {
   const c = document.querySelector(s), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
   let drawn = 0, h = 2166136261;
   for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 16) drawn++;
      h = Math.imul(h ^ d[i + 3] ^ (d[i] << 8) ^ (d[i + 1] << 16), 16777619);
   }
   return { drawn, hash: h, w: c.width, h: c.height };
}, sel(name));

// Scroll a figure to the middle of the window (figures off screen are paused), then give the loop a moment to draw it.
const show = async (page, name) => {
   await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), sel(name));
   await sleep(400);
};

(async () => {
   const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
   const consoleErrors = [], pageErrors = [];
   // A page in a fresh context; every page's console errors and page errors are collected for the one check at the end.
   const open = async (opts = {}, init) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
      if (init) await context.addInitScript(init);
      const page = await context.newPage();
      page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      page.on('pageerror', e => pageErrors.push(String(e)));
      await page.goto(PAGE);
      return { context, page };
   };
   try {
      const { context, page } = await open();

      await check('the title and the three section headings', async () => {
         assert.equal(await page.textContent('h1'), 'Three candidates for a final project');
         assert.deepEqual(await page.$$eval('h2', hs => hs.map(h => h.textContent.trim())), H2);
      });

      for (const name of FIGURES) {
         await check(`${name}: no error, it draws, and ${ANIMATED.has(name) ? 'it moves' : 'it holds still'}`, async () => {
            await show(page, name);                      // a figure below the fold is paused until it is on screen
            await sleep(1000);
            assert.equal(await page.getAttribute(sel(name), 'data-error'), null);
            assert.ok((await snap(page, name)).drawn > 400, 'drawn pixels');
            if (!ANIMATED.has(name)) {
               const a = await snap(page, name); await sleep(1500);
               assert.equal((await snap(page, name)).hash, a.hash, 'no idle animation');
               return;
            }
            // The loop rests for a second and a half, so one pair of snapshots may fall in a rest: allow three tries.
            let moved = false;
            for (let i = 0; i < 3 && !moved; i++) {
               const a = await snap(page, name); await sleep(1500); const b = await snap(page, name);
               moved = a.hash !== b.hash;
               if (!moved) await sleep(700);
            }
            assert.ok(moved, 'two snapshots 1.5 s apart differ');
         });
      }
      await context.close();

      // Reduced motion: one still frame. A drag still turns it, even when the pointer leaves the canvas; a double-click puts it back.
      // The same page is at devicePixelRatio 2, where the canvas's backing store is twice its CSS size and the screenshots are crisp.
      {
         const { context, page } = await open({ reducedMotion: 'reduce', deviceScaleFactor: 2, hasTouch: true });
         for (const name of FIGURES) {
            await show(page, name);
            const first = await snap(page, name);
            await check(`${name}: reduced motion gives one non-blank still frame`, async () => {
               assert.ok(first.drawn > 400, 'drawn pixels');
               await sleep(1000);
               assert.equal((await snap(page, name)).hash, first.hash);
            });
            await check(`${name}: at devicePixelRatio 2 the backing store is twice the CSS size`, async () => {
               const css = await page.$eval(sel(name), c => [c.clientWidth, c.clientHeight]);
               assert.deepEqual([first.w, first.h], [css[0] * 2, css[1] * 2]);
            });
            await check(`${name}: a drag turns it, also outside the canvas, and a double-click restores it`, async () => {
               const box = await page.locator(sel(name)).boundingBox(), x = box.x + 24, y = box.y + box.height - 24;   // a corner: off the Bezel window
               await page.mouse.move(x, y); await page.mouse.down();
               await page.mouse.move(x + 60, y, { steps: 6 }); await sleep(150);
               const inside = await snap(page, name);
               await page.mouse.move(x + 60 + box.width, y + 20, { steps: 6 }); await sleep(150);   // well outside the canvas
               const outside = await snap(page, name);
               await page.mouse.up();
               assert.notEqual(inside.hash, first.hash, 'a drag of 60 px changes the pixels');
               assert.notEqual(outside.hash, inside.hash, 'the drag goes on outside the canvas');
               await page.mouse.dblclick(x, y); await sleep(150);
               assert.equal((await snap(page, name)).hash, first.hash, 'a double-click restores the default view');
            });
            await check(`${name}: a touch drag turns it, and the browser does not scroll the page`, async () => {
               assert.equal(await page.$eval(sel(name), c => getComputedStyle(c).touchAction), 'none');
               const box = await page.locator(sel(name)).boundingBox(), x = box.x + 24, y = box.y + box.height - 24;
               const cdp = await context.newCDPSession(page), touch = (type, dx) =>
                  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dx / 4 }] });
               const before = await snap(page, name), y0 = await page.evaluate(() => scrollY);
               await touch('touchStart', 0);
               for (let dx = 20; dx <= 120; dx += 20) await touch('touchMove', dx);
               await touch('touchEnd', 0); await sleep(150);
               assert.notEqual((await snap(page, name)).hash, before.hash, 'a touch drag changes the pixels');
               assert.equal(await page.evaluate(() => scrollY), y0, 'the page did not scroll');
               await page.mouse.dblclick(x, y);
            });
            await page.locator(sel(name)).screenshot({ path: path.join(SHOTS, `hw12-${name}.png`) });
         }
         await check('the screenshot of the whole page', async () => {
            await page.evaluate(() => scrollTo(0, 0));
            await page.screenshot({ path: path.join(SHOTS, 'hw12-page.png'), fullPage: true });
         });

         // The Bezel window. stats.bezel has win = [s, t] (the window's middle on the lid's plane, in metres), px (its middle on the
         // canvas, CSS px) and bounds = [s0, s1, t0, t1] (where the middle may go). Every drag below starts at the window's middle.
         await show(page, 'bezel');
         const info = () => page.evaluate(() => ({ ...HW12.stats.bezel }));
         const box = () => page.locator(sel('bezel')).boundingBox();
         const css = () => page.$eval(sel('bezel'), c => getComputedStyle(c).cursor);
         const dragWindow = async (to, up = true) => {   // press on the window's middle, drag to a canvas pixel (may be outside the canvas)
            const a = await info(), b = await box();
            await page.mouse.move(b.x + a.px[0], b.y + a.px[1]); await page.mouse.down();
            await page.mouse.move(b.x + to[0], b.y + to[1], { steps: 8 }); await sleep(150);
            const during = await info();
            if (up) await page.mouse.up();
            await sleep(100);
            return { a, during, b };
         };
         const base = await snap(page, 'bezel'), start = await info();
         await check('bezel: it starts with the window straddling the right bezel', async () => {
            assert.ok(start.win[0] > 0.148 && start.win[0] < 0.16, 'the window is across the right edge of the glass: ' + start.win);
         });
         await check('bezel: the arrow follows the pointer over the display, the system cursor is hidden there, and the arrow rests off it', async () => {
            const b = await box();
            await page.mouse.move(b.x + start.px[0] - 100, b.y + start.px[1] + 10); await sleep(150);   // on the glass, off the window
            assert.equal(await css(), 'none');
            assert.notEqual((await snap(page, 'bezel')).hash, base.hash, 'the arrow moved');
            await page.mouse.move(b.x + 6, b.y + b.height - 6); await sleep(150);                       // in the canvas, off the display
            assert.equal(await css(), 'grab');
            assert.equal((await snap(page, 'bezel')).hash, base.hash, 'the arrow is back on the title bar');
            await page.mouse.move(b.x + start.px[0] - 100, b.y + start.px[1] + 10); await sleep(100);
            await page.mouse.move(b.x - 40, b.y - 40); await sleep(150);                                // out of the canvas
            assert.equal((await snap(page, 'bezel')).hash, base.hash, 'the arrow rests when the pointer leaves');
         });
         await check('bezel: a press off the window orbits and does not move the window', async () => {
            const b = await box();
            for (const from of [[start.px[0] - 90, start.px[1] + 10], [24, b.height - 24]]) {    // on the glass off the window; off the display
               await page.mouse.move(b.x + from[0], b.y + from[1]); await page.mouse.down();
               await page.mouse.move(b.x + from[0] + 70, b.y + from[1] - 30, { steps: 6 }); await sleep(150);
               await page.mouse.up();
               assert.notEqual((await snap(page, 'bezel')).hash, base.hash, 'the view turned');
               assert.deepEqual((await info()).win, start.win, 'the window did not move');
               await page.mouse.dblclick(b.x + from[0], b.y + from[1]); await sleep(150);          // the double-click resets the view only
               assert.deepEqual((await info()).win, start.win);
               assert.equal((await snap(page, 'bezel')).hash, base.hash);
            }
         });
         await check('bezel: a drag that starts on the window moves it with the pointer, and it stays where it is left', async () => {
            const { a, during } = await dragWindow([start.px[0] - 120, start.px[1] - 60]);
            assert.ok(Math.abs(during.px[0] - (a.px[0] - 120)) < 4 && Math.abs(during.px[1] - (a.px[1] - 60)) < 4, 'the window follows the pointer: ' + during.px);
            assert.ok(Math.hypot(during.win[0] - a.win[0], during.win[1] - a.win[1]) > 0.1, 'its plane position changed');
            assert.notEqual((await snap(page, 'bezel')).hash, base.hash, 'the pixels changed');
            await sleep(300);
            assert.deepEqual((await info()).win, during.win, 'it stays after the pointer is released');
         });
         await check('bezel: a drag far to the left and up, or far right and down, keeps the window inside the dashed region', async () => {
            const inside = w => { const B = start.bounds; return w[0] >= B[0] - 1e-9 && w[0] <= B[1] + 1e-9 && w[1] >= B[2] - 1e-9 && w[1] <= B[3] + 1e-9; };
            const b = await box();
            let w = (await dragWindow([-150, -80])).during.win;     // up and to the left, out of the canvas
            assert.ok(inside(w) && (w[0] < start.bounds[0] + 1e-6 || w[1] > start.bounds[3] - 1e-6), 'clamped at the left or top: ' + w);
            w = (await dragWindow([b.width + 150, b.height + 80])).during.win;
            assert.ok(inside(w) && (w[0] > start.bounds[1] - 1e-6 || w[1] < start.bounds[2] + 1e-6), 'clamped at the right or bottom: ' + w);
         });
         await check('bezel: a touch drag that starts on the window moves it, and the page does not scroll', async () => {
            const b0 = await box();
            await dragWindow([b0.width / 2, b0.height / 3]);                    // to the middle, away from the edges of the display
            const b = await box(), a = await info(), y0 = await page.evaluate(() => scrollY), cdp = await context.newCDPSession(page);
            const touch = (type, dx, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: b.x + a.px[0] + dx, y: b.y + a.px[1] + dy }] });
            await touch('touchStart', 0, 0);
            for (let i = 1; i <= 5; i++) await touch('touchMove', 12 * i, 6 * i);
            await touch('touchEnd', 0, 0); await sleep(150);
            const after = await info();
            assert.ok(Math.abs(after.px[0] - (a.px[0] + 60)) < 4 && Math.abs(after.px[1] - (a.px[1] + 30)) < 4, 'the window followed the finger: ' + after.px);
            assert.equal(await page.evaluate(() => scrollY), y0, 'the page did not scroll');
         });
         await check('bezel: the screenshot with the window dragged up and left onto the virtual display', async () => {
            await dragWindow([150, 105]);
            await page.mouse.move((await box()).x - 40, 5);          // the pointer leaves: the arrow rests on the title bar
            await sleep(200);
            await page.locator(sel('bezel')).screenshot({ path: path.join(SHOTS, 'hw12-bezel-dragged.png') });
         });
         await context.close();
      }

      // A narrow screen: no sideways scroll, and every figure draws when it comes into view.
      {
         const { context, page } = await open({ viewport: { width: 375, height: 800 } });
         await check('375 px: no sideways scroll, and every figure draws', async () => {
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 375, 'sideways scroll');
            for (const name of FIGURES) { await show(page, name); assert.ok((await snap(page, name)).drawn > 400, name); }
         });
         await context.close();
      }

      // Review Focus 1: a canvas that is hidden (0 x 0) when it mounts must not throw, and must draw once it is shown.
      {
         // The style is in place before the page's scripts run, so the canvas has no box when it mounts.
         const { context, page } = await open({}, () => new MutationObserver((_, mo) => {
            if (!document.head) return;
            mo.disconnect();
            const st = document.createElement('style'); st.textContent = 'canvas.fig { display: none !important; }';
            document.head.appendChild(st); setTimeout(() => st.remove(), 1000);
         }).observe(document, { childList: true, subtree: true }));
         await check('a canvas hidden at mount draws within a second of being shown', async () => {
            await sleep(500);
            assert.equal((await snap(page, FIGURES[0])).drawn, 0);
            await sleep(500 + 400);
            let drawn = 0;
            for (let i = 0; i < 10 && drawn <= 400; i++) { drawn = (await snap(page, FIGURES[0])).drawn; if (drawn <= 400) await sleep(100); }
            assert.ok(drawn > 400, 'drawn pixels ' + drawn);
            assert.equal(await page.getAttribute(sel(FIGURES[0]), 'data-error'), null);
         });
         await context.close();
      }

      // Review Focus 5: a figure whose draw throws, and one whose setup throws, are marked, and the real figure goes on.
      {
         const { context, page } = await open({}, () => document.addEventListener('DOMContentLoaded', () => {
            for (const n of ['boom', 'bang']) {
               const c = document.createElement('canvas'); c.className = 'fig'; c.dataset.fig = n;
               c.style.cssText = 'width: 100px; height: 80px; margin: 0;';   // small, and first on the page, so that it is on screen
               document.body.prepend(c);
            }
            HW12.register('boom', () => ({ draw() { throw new Error('boom in draw'); } }));
            HW12.register('bang', () => { throw new Error('bang in setup'); });
         }));
         await check('a figure that throws gets data-error, and the others go on', async () => {
            await sleep(1000);
            assert.match(await page.getAttribute(sel('boom'), 'data-error'), /boom in draw/);
            assert.match(await page.getAttribute(sel('bang'), 'data-error'), /bang in setup/);
            assert.equal(await page.getAttribute(sel('bezel'), 'data-error'), null);
            await show(page, 'cue');                    // an animated figure, scrolled into view
            const f0 = await page.evaluate(() => HW12.stats.cue.frames);
            await sleep(500);
            assert.ok(await page.evaluate(() => HW12.stats.cue.frames) > f0 + 5, 'the real figures keep drawing');
         });
         await context.close();
      }

      await check('no console error and no page error in the whole run', async () => {
         assert.deepEqual(consoleErrors, []); assert.deepEqual(pageErrors, []);
      });
   } finally {
      await browser.close().catch(() => {});
   }
   console.log(`${passed} hw12 browser checks passed.`);
})().catch(e => { console.error(e); process.exit(1); });
