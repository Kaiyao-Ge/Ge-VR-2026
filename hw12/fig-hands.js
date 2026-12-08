// Figure 3, Hand over Hand: the blue hand is where the learner's own hand should be, and the black hand (the learner's) moves into it.
// Both point away from the viewer, as in the learner's own view. The blue hand taps button k until the black index tip reaches it; then
// the button shows a check mark, the blue hand glides to button k + 1, and the black hand follows.
HW12.register('hands', fig => {
   const RAD = Math.PI / 180, STEP = 2.5, LOOP = 11, TAP = 0.7;   // a step lasts 2.5 s; a tap 0.7 s; the loop ends with 1 s of rest
   const TOUCH = 0.004, DIP = 0.015, PITCH = 12, SIZE = 0.95;      // fingertip height on a button; how far a tap lifts (m); the hand's tilt toward the fingertip; its scale
   const INK = { c: 'ink' }, BLUE = { c: 'blue' };
   const clamp = p => Math.max(0, Math.min(1, p)), ease = p => p * p * (3 - 2 * p), mix = (a, b, p) => a + (b - a) * p;
   const lerp3 = (a, b, p) => [mix(a[0], b[0], p), mix(a[1], b[1], p), mix(a[2], b[2], p)];

   // The device: a box with four round buttons on its top face (y = 0). A button's centre, for k = 0..3.
   const BTN = k => [-0.105 + 0.07 * k, 0, -0.015];
   const R = 0.02, X = 0.16, Z = 0.075, T = 0.03;                  // a button's radius; the box's half width, half depth and thickness
   const corners = y => [[-X, y, -Z], [X, y, -Z], [X, y, Z], [-X, y, Z]];
   const ring = k => { const c = BTN(k), pts = []; for (let i = 0; i < 24; i++) pts.push([c[0] + R * Math.cos(i * Math.PI / 12), 0, c[2] + R * Math.sin(i * Math.PI / 12)]); return pts; };

   // A pointing hand seen from above, in its own plane: a = to the right, b = along the hand from the wrist (metres). A right hand: the
   // thumb lies along the left side, the index finger is out, and the other three fingers are curled into a row of knuckles.
   const OUTLINE = [[-0.03, 0], [-0.04, 0.025], [-0.052, 0.05], [-0.052, 0.08], [-0.047, 0.105], [-0.04, 0.112], [-0.033, 0.105], [-0.028, 0.092],
      [-0.022, 0.09], [-0.021, 0.13], [-0.02, 0.16], [-0.018, 0.182], [-0.013, 0.192], [-0.007, 0.192], [-0.002, 0.182], [0, 0.16], [0.001, 0.13],
      [0.001, 0.1], [0.004, 0.113], [0.01, 0.116], [0.015, 0.112], [0.016, 0.106], [0.019, 0.11], [0.024, 0.111], [0.028, 0.106], [0.029, 0.1],
      [0.031, 0.101], [0.035, 0.098], [0.036, 0.088], [0.037, 0.05], [0.032, 0.015], [0.03, 0]];
   const EXTRA = [[[-0.0205, 0.128], [0.0005, 0.128]], [[-0.019, 0.158], [0, 0.158]],                  // the index finger's joints
      [[-0.03, 0], [-0.034, -0.04]], [[0.03, 0], [0.034, -0.04]]];                                     // the wrist
   const TIP = [-0.0095, 0.192];

   // Draw the hand with its index fingertip at `tip`; the plane tilts down toward the fingertip.
   function hand(tip, st) {
      const sp = Math.sin(PITCH * RAD), cp = Math.cos(PITCH * RAD), M = q => [q[0] * SIZE, -sp * q[1] * SIZE, -cp * q[1] * SIZE], m = M(TIP);
      const at = q => { const w = M(q); return [tip[0] + w[0] - m[0], tip[1] + w[1] - m[1], tip[2] + w[2] - m[2]]; };
      fig.path(OUTLINE.map(at), st, true);
      for (const seg of EXTRA) fig.path(seg.map(at), st);
   }

   const BLUE_WAIT = [-0.05, 0.05, 0.05], BLACK_WAIT = [-0.15, 0.03, 0.05];            // fingertips at rest, behind button 1
   const reach = k => { const b = BTN(k); return [b[0], TOUCH, b[2] + 0.006]; };       // the learner's fingertip on button k
   // The expert taps button j (a smooth bounce, touching at s = 0, 0.7, ...), glides to the next one, and rests aside after step 4.
   function blueTip(t) {
      const j = Math.min(3, Math.floor(t / STEP)), s = t - j * STEP, b = BTN(j);
      const tap = [b[0], TOUCH + DIP * Math.sin(Math.PI * s / TAP) ** 2, b[2]];
      if (j === 0 && s < 0.4) return lerp3(BLUE_WAIT, tap, ease(s / 0.4));
      if (s < 2.1) return tap;
      const u = clamp((s - 2.1) / 0.4), q = lerp3([b[0], TOUCH, b[2]], j < 3 ? [BTN(j + 1)[0], TOUCH, b[2]] : BLUE_WAIT, ease(u));
      return [q[0], q[1] + 0.02 * Math.sin(Math.PI * u), q[2]];
   }
   // The learner leaves a button late and eases to the next one, over a small arch; after step 4 they go back.
   function blackTip(t) {
      if (t >= 10) return lerp3(reach(3), BLACK_WAIT, ease(clamp((t - 10.1) / 0.8)));
      const j = Math.floor(t / STEP), e = ease(clamp((t - j * STEP - 0.6) / 1.45)), q = lerp3(j ? reach(j - 1) : BLACK_WAIT, reach(j), e);
      return [q[0], q[1] + 0.02 * Math.sin(Math.PI * e), q[2]];
   }

   fig.view({ target: [0, 0.02, 0.06], yaw: -8, pitch: 48, dist: 0.72, fov: 34 });

   return {
      still: 3.9,                                          // step 2: the expert's fingertip touches button 2; the learner's is a few cm short; button 1 has its check mark
      draw(t) {
         t %= LOOP;
         const learner = blackTip(t), step = Math.min(3, Math.floor(t / STEP));
         fig.path(corners(0), INK, true); fig.path(corners(-T), INK, true);
         for (const [x, , z] of corners(0)) fig.line([x, 0, z], [x, -T, z], INK);
         for (let k = 0; k < 4; k++) {
            const c = BTN(k), done = k < step || (k === step && Math.hypot(learner[0] - c[0], learner[1], learner[2] - c[2]) < 0.01);
            fig.path(ring(k), INK, true);
            fig.text([c[0], 0, -0.055], String(k + 1), { align: 'center' });
            if (done || t >= 10) fig.text(c, '✓', { align: 'center' });
         }
         fig.text([-X, 0, -Z], 'step ' + (step + 1) + ' of 4', { dy: -14 });
         hand(blueTip(t), BLUE);
         hand(learner, INK);
      },
   };
});
