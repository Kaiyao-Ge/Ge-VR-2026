// HW12 drawing layer: perspective projection, thin antialiased lines, dots and labels on a 2D canvas (no WebGL, no libraries),
// orbit by drag, and one animation loop for every figure on the page.
// A figure file calls HW12.register(name, setup). setup(fig) runs once at mount, and returns { draw(t), still?, animated?, pointer? }.
// animated: false = the figure draws only when something changes (a size, a drag), with no idle loop. pointer = { down(px, py) -> bool,
// move(px, py), up(), leave() } in canvas CSS px: down returns true to take the drag (no orbit); move is also called on hover.
// World units are metres, y up. A figure that throws gets canvas.dataset.error and stops; the others go on.
(function () {
   'use strict';
   const NEAR = 0.05, RAD = Math.PI / 180, DASH = [6, 4], SOLID = [], NONE = {};
   const setups = {}, figs = [], stats = {};
   const mq = matchMedia('(prefers-reduced-motion: reduce)');
   let running = false, last = 0;

   function register(name, setup) { setups[name] = setup; mountAll(); }

   function mountAll() {
      for (const canvas of document.querySelectorAll('canvas.fig[data-fig]')) {
         const name = canvas.dataset.fig;
         if (!setups[name] || canvas._hw12) continue;
         canvas._hw12 = true;
         stats[name] = { frames: 0, error: null };
         const f = makeFig(canvas, name);
         try {
            f.g = setups[name](f);
            if (!f.g || typeof f.g.draw !== 'function') throw new Error('setup must return { draw }');
         } catch (e) { fail(f, e); continue; }
         figs.push(f);
         if (window.ResizeObserver) new ResizeObserver(() => { f.size(); kick(); }).observe(canvas); else f.size();
         if (window.IntersectionObserver) new IntersectionObserver(es => { f.vis = es[es.length - 1].isIntersecting; kick(); }).observe(canvas);
         else f.vis = true;
      }
      kick();
   }

   function fail(f, e) {
      f.error = true;
      f.canvas.dataset.error = stats[f.name].error = String(e && e.message || e);
      console.warn('HW12 figure "' + f.name + '" stopped:', e);
   }

   // One loop for all figures. It runs only while a figure is on screen and moving, and the tab is shown.
   function kick() { if (running || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); }

   function frame(now) {
      running = false;
      const dt = Math.min((now - last) / 1000, 0.1);   // a long gap (a hidden tab) must not jump the loop
      let live = false;
      last = now;
      for (const f of figs) {
         if (f.error || !f.vis || !f.w || !f.h) continue;
         const hold = mq.matches || f.g.animated === false;   // one still frame, redrawn only when something changes
         if (!hold) { f.t += dt; live = true; } else if (!f.dirty) continue;
         f.dirty = false;
         try { f.begin(); f.g.draw(hold ? f.g.still || 0 : f.t); stats[f.name].frames++; } catch (e) { fail(f, e); }
      }
      if (live && !document.hidden) { running = true; requestAnimationFrame(frame); }
   }

   function makeFig(canvas, name) {
      const ctx = canvas.getContext('2d'), cs = getComputedStyle(canvas);
      const col = {}, cam = {}, def = {}, k = {}, A = {}, B = {};   // colours; current and default camera; the frame's basis; scratch points
      for (const n of ['ink', 'blue', 'red', 'faint']) col[n] = cs.getPropertyValue('--' + n).trim();
      const font = '13px ' + cs.fontFamily;
      const f = { canvas, name, stats: stats[name], g: null, w: 0, h: 0, dpr: 1, t: 0, dirty: true, vis: false, error: false, drag: null };

      f.view = o => {
         def.target = o.target || [0, 0, 0]; def.yaw = o.yaw || 0; def.pitch = o.pitch || 0; def.dist = o.dist || 2; def.fov = o.fov || 40;
         Object.assign(cam, def);
      };
      f.view({});

      // Canvas size = CSS box x devicePixelRatio, so the lines stay crisp at the same CSS width. A hidden canvas (0 x 0) is skipped.
      f.size = () => {
         const w = canvas.clientWidth, h = canvas.clientHeight, d = window.devicePixelRatio || 1;
         if (w === f.w && h === f.h && d === f.dpr) return;
         f.w = w; f.h = h; f.dpr = d; f.dirty = true;
         if (w && h) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      };
      f.size();

      // Look-at basis from yaw, pitch and dist around the target. The camera is at yaw 0 on +z looking down -z; positive yaw moves it to +x.
      const basis = () => {
         const y = cam.yaw * RAD, p = cam.pitch * RAD, cp = Math.cos(p), t = cam.target;
         k.fx = -Math.sin(y) * cp; k.fy = -Math.sin(p); k.fz = -Math.cos(y) * cp;          // forward, from the eye to the target
         k.rx = Math.cos(y); k.rz = -Math.sin(y);                                            // right (horizontal)
         k.ux = -k.rz * k.fy; k.uy = k.rz * k.fx - k.rx * k.fz; k.uz = k.rx * k.fy;           // up = right x forward
         k.ex = t[0] - k.fx * cam.dist; k.ey = t[1] - k.fy * cam.dist; k.ez = t[2] - k.fz * cam.dist;
         k.focal = f.h / 2 / Math.tan(cam.fov * RAD / 2);
      };
      f.begin = () => {
         basis();
         ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
         ctx.clearRect(0, 0, f.w, f.h);
         ctx.lineCap = ctx.lineJoin = 'round'; ctx.font = font; ctx.textBaseline = 'middle';
      };

      const view = (p, o) => {
         const dx = p[0] - k.ex, dy = p[1] - k.ey, dz = p[2] - k.ez;
         o.x = dx * k.rx + dz * k.rz; o.y = dx * k.ux + dy * k.uy + dz * k.uz; o.z = dx * k.fx + dy * k.fy + dz * k.fz;
      };
      const screen = o => { const s = k.focal / o.z; o.sx = f.w / 2 + o.x * s; o.sy = f.h / 2 - o.y * s; };
      const toNear = (o, q) => { const s = (NEAR - o.z) / (q.z - o.z); o.x += (q.x - o.x) * s; o.y += (q.y - o.y) * s; o.z = NEAR; };
      const clip = (a, b) => {     // project a segment into A and B, cut at the near plane; false if it is behind the camera
         view(a, A); view(b, B);
         if (A.z < NEAR && B.z < NEAR) return false;
         if (A.z < NEAR) toNear(A, B); else if (B.z < NEAR) toNear(B, A);
         screen(A); screen(B);
         return true;
      };
      f.project = p => { view(p, A); if (A.z < NEAR) return null; screen(A); return [A.sx, A.sy]; };   // a world point -> canvas CSS px
      // The canvas pixel (CSS px) -> [s, t] on the plane origin + s*u + t*v, by a ray from the camera; null if it misses (behind, parallel).
      f.toPlane = (px, py, o, u, v) => {
         if (!f.h) return null;
         basis();
         const x = (px - f.w / 2) / k.focal, y = -(py - f.h / 2) / k.focal;
         const dx = x * k.rx + y * k.ux + k.fx, dy = y * k.uy + k.fy, dz = x * k.rz + y * k.uz + k.fz;
         const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
         const lam = (nx * (o[0] - k.ex) + ny * (o[1] - k.ey) + nz * (o[2] - k.ez)) / (nx * dx + ny * dy + nz * dz);
         if (!(lam > 0) || !isFinite(lam)) return null;
         const wx = k.ex + lam * dx - o[0], wy = k.ey + lam * dy - o[1], wz = k.ez + lam * dz - o[2], nn = nx * nx + ny * ny + nz * nz;
         return [((wy * v[2] - wz * v[1]) * nx + (wz * v[0] - wx * v[2]) * ny + (wx * v[1] - wy * v[0]) * nz) / nn,    // (w x v).n / n.n
                 ((u[1] * wz - u[2] * wy) * nx + (u[2] * wx - u[0] * wz) * ny + (u[0] * wy - u[1] * wx) * nz) / nn];  // (u x w).n / n.n
      };
      const pen = st => {
         st = st || NONE;
         ctx.strokeStyle = ctx.fillStyle = col[st.c || 'ink'];
         ctx.lineWidth = st.w || 1.5;
         ctx.globalAlpha = st.a === undefined ? 1 : st.a;
         ctx.setLineDash(st.dash ? DASH : SOLID);
      };

      f.line = (a, b, st) => f.path([a, b], st);
      f.path = (pts, st, closed) => {
         const n = pts.length;
         let px = NaN, py = NaN;
         pen(st); ctx.beginPath();
         for (let i = 0; i < (closed ? n : n - 1); i++) {
            if (!clip(pts[i], pts[(i + 1) % n])) continue;
            if (A.sx !== px || A.sy !== py) ctx.moveTo(A.sx, A.sy);   // a new stroke only where the line was cut or hidden
            ctx.lineTo(B.sx, B.sy); px = B.sx; py = B.sy;
         }
         ctx.stroke();
      };
      f.dot = (p, st) => {
         view(p, A);
         if (A.z < NEAR) return;
         screen(A); pen(st);
         ctx.beginPath(); ctx.arc(A.sx, A.sy, (st && st.r) || 3, 0, 2 * Math.PI); ctx.fill();
      };
      f.text = (p, str, st) => {
         view(p, A);
         if (A.z < NEAR) return;
         screen(A); pen(st); st = st || NONE;
         ctx.textAlign = st.align || 'left';
         ctx.fillText(str, A.sx + (st.dx || 0), A.sy + (st.dy || 0));
      };

      // Orbit by drag, unless the figure's pointer.down takes the drag (pointer capture keeps it going outside the canvas;
      // touch-action: none in the CSS keeps the page still).
      const ping = () => { f.dirty = true; kick(); };
      const xy = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      canvas.addEventListener('pointerdown', e => {
         if (e.button || f.drag) return;
         const q = f.g && f.g.pointer, p = xy(e);
         f.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, own: !!(q && q.down(p[0], p[1])) };
         if (q && !f.drag.own) q.leave();
         canvas.setPointerCapture(e.pointerId);
         e.preventDefault(); ping();
      });
      canvas.addEventListener('pointermove', e => {
         const d = f.drag, q = f.g && f.g.pointer, p = xy(e);
         if (!d) { if (q) { q.move(p[0], p[1]); ping(); } return; }           // hover
         if (d.id !== e.pointerId) return;
         if (d.own) q.move(p[0], p[1]);
         else {
            cam.yaw -= (e.clientX - d.x) * 0.4;
            cam.pitch = Math.max(-80, Math.min(80, cam.pitch + (e.clientY - d.y) * 0.4));
            d.x = e.clientX; d.y = e.clientY;
         }
         ping();
      });
      const end = e => {
         const d = f.drag;
         if (!d || d.id !== e.pointerId) return;
         f.drag = null;
         if (d.own) f.g.pointer.up();
         ping();
      };
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, end);
      canvas.addEventListener('pointerleave', () => { if (!f.drag && f.g && f.g.pointer) { f.g.pointer.leave(); ping(); } });
      canvas.addEventListener('dblclick', () => { Object.assign(cam, def); f.dirty = true; kick(); });
      return f;
   }

   const redraw = () => { for (const f of figs) { f.size(); f.dirty = true; } kick(); };
   window.addEventListener('resize', redraw);          // a zoom changes devicePixelRatio
   mq.addEventListener ? mq.addEventListener('change', redraw) : mq.addListener(redraw);
   document.addEventListener('visibilitychange', kick);
   window.HW12 = { register, mountAll, stats };
   if (document.readyState === 'complete') mountAll(); else document.addEventListener('DOMContentLoaded', mountAll);
})();
