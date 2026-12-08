// Figure 1, Past the Bezel: the whole plane of the lid is one big virtual display (dashed). The viewer drags a window anywhere in it.
// A window line is black where it is on the real screen's glass, blue where it is outside the lid, and not drawn on the bezel strip.
HW12.register('bezel', fig => {
   const TILT = 14 * Math.PI / 180, C = Math.cos(TILT), S = Math.sin(TILT);
   // The lid's plane: s to the right of the lid's middle, t up the lid from the hinge line (a point, and the unit steps of s and t).
   const P = (s, t) => [s, t * C, -t * S], O = P(0, 0), US = P(1, 0), UT = P(0, 1);
   const LID = 0.16, LT = 0.21, XR = 0.148, V0 = 0.012, V1 = 0.198;     // the lid's half width and height; the glass is s in +-XR, t in V0..V1
   const RW = 0.6, RT = 0.6;                                            // the virtual display: s in +-RW, t in 0..RT, on the hinge line
   const WH = 0.11, WV = 0.07, TB = 0.028;                              // the window's half width and half height; its title bar
   const B = [-RW + WH, RW - WH, WV, RT - WV];                          // where the window's middle may go: s0, s1, t0, t1
   const rect = (s0, s1, t0, t1) => [P(s0, t0), P(s1, t0), P(s1, t1), P(s0, t1)];
   const INK = { c: 'ink' }, BLUE = { c: 'blue' }, VIRT = { c: 'blue', dash: true };
   const XS = [-LID, -XR, XR, LID], YS = [0, V0, V1, LT];               // the lines where a segment changes colour

   const base = [[-LID, 0, 0], [LID, 0, 0], [LID, 0, 0.21], [-LID, 0, 0.21]];
   const pad = [[-0.04, 0, 0.14], [0.04, 0, 0.14], [0.04, 0, 0.19], [-0.04, 0, 0.19]];
   const lid = rect(-LID, LID, 0, LT), glass = rect(-XR, XR, V0, V1), region = rect(-RW, RW, 0, RT);
   const ARROW = [[0, 0], [0, -1], [0.26, -0.78], [0.42, -1.12], [0.58, -1.06], [0.42, -0.72], [0.74, -0.72]];   // a cursor, tip first, 0.04 m tall

   // A segment in plane coordinates, cut at the glass and the lid: black on the glass, blue outside the lid, nothing on the bezel strip.
   const cls = (s, t) => (s > -XR && s < XR && t > V0 && t < V1) ? INK : (s < -LID || s > LID || t < 0 || t > LT) ? BLUE : null;
   const seg = (s0, t0, s1, t1) => {
      const ls = [0, 1];
      for (const c of XS) { const l = (c - s0) / (s1 - s0); if (l > 0 && l < 1) ls.push(l); }
      for (const c of YS) { const l = (c - t0) / (t1 - t0); if (l > 0 && l < 1) ls.push(l); }
      ls.sort((a, b) => a - b);
      for (let i = 0; i + 1 < ls.length; i++) {
         const a = ls[i], b = ls[i + 1], st = cls(s0 + (s1 - s0) * (a + b) / 2, t0 + (t1 - t0) * (a + b) / 2);
         if (st) fig.line(P(s0 + (s1 - s0) * a, t0 + (t1 - t0) * a), P(s0 + (s1 - s0) * b, t0 + (t1 - t0) * b), st);
      }
   };

   let win = [(XR + LID) / 2, (V0 + V1) / 2];           // the window's middle: it starts straddling the right bezel
   let grab = null, mouse = null, cursor = '';          // the grab offset while dragging; the pointer's pixel while it is over the canvas
   const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
   const at = (px, py) => fig.toPlane(px, py, O, US, UT);
   const move = (px, py) => {
      mouse = [px, py];
      const h = grab && at(px, py);
      if (h) win = [clamp(h[0] - grab[0], B[0], B[1]), clamp(h[1] - grab[1], B[2], B[3])];
   };
   fig.stats.bounds = B; fig.stats.win = win;
   fig.view({ target: [-0.11, 0.24, 0], yaw: -22, pitch: 14, dist: 1.62, fov: 34 });

   return {
      animated: false,                                  // no idle motion: it draws when the window or the view changes
      pointer: {
         down(px, py) {                                 // a press on the window grabs it, anywhere else orbits
            const h = at(px, py);
            if (!h || Math.abs(h[0] - win[0]) > WH || Math.abs(h[1] - win[1]) > WV) return false;
            grab = [h[0] - win[0], h[1] - win[1]]; move(px, py);
            return true;
         },
         move, up() { grab = null; }, leave() { mouse = null; },
      },
      draw() {
         fig.path(region, VIRT, true);
         fig.path(base, INK, true); fig.path(pad, INK, true); fig.path(lid, INK, true); fig.path(glass, INK, true);
         fig.text(P(0, LT), 'real screen', { align: 'center', dy: -14 });
         fig.text(P(RW, RT), 'virtual, same plane', { c: 'blue', align: 'right', dx: -6, dy: 16 });

         const [s, t] = win, l = s - WH, r = s + WH, b = t - WV, top = t + WV;
         seg(l, top, r, top); seg(l, b, r, b); seg(l, b, l, top); seg(r, b, r, top); seg(l, top - TB, r, top - TB);
         seg(l + 0.02, t + 0.01, r - 0.03, t + 0.01); seg(l + 0.02, t - 0.015, r - 0.07, t - 0.015); seg(l + 0.02, t - 0.04, r - 0.04, t - 0.04);

         // The arrow follows the pointer while it is over the display; otherwise it rests on the window's title bar.
         const h = mouse && at(mouse[0], mouse[1]), over = !!h && h[0] > -RW && h[0] < RW && h[1] > 0 && h[1] < RT;
         const tip = over ? h : [l + 0.03, top - 0.006];
         for (let i = 0; i < ARROW.length; i++) {
            const a = ARROW[i], c = ARROW[(i + 1) % ARROW.length];
            seg(tip[0] + a[0] * 0.04, tip[1] + a[1] * 0.04, tip[0] + c[0] * 0.04, tip[1] + c[1] * 0.04);
         }
         const want = over ? 'none' : '';                // hide the system cursor over the display (the CSS gives grab elsewhere)
         if (want !== cursor) fig.canvas.style.cursor = cursor = want;
         fig.stats.win = win; fig.stats.px = fig.project(P(s, t));
      },
   };
});
