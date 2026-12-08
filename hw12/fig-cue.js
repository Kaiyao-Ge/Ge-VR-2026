// Figure 2, Cue: the person walks to the door at 8:00. A pin lights (blue, with its label) only when its object is inside the view
// cone (within 15 degrees), nearer than 1.5 m, and due. The umbrella is due; the pills (21:00) and the book are not, so their pins
// stay grey while the person faces them. A touch on the umbrella marks it done, and its pin fades.
HW12.register('cue', fig => {
   const RAD = Math.PI / 180, W = 4.3, D = 1.9, H = 2.2;      // the room corner: floor x 0..W, z 0..D; back wall at z = 0, left wall at x = 0
   const HEAD = 1.55, RANGE = 1.5, HALF = 15;               // head height (m); the cone's reach (m) and half angle (degrees)
   const LOOP = 10, TOUCH = 7.7;                            // the loop's length; the moment the hand reaches the umbrella (s)
   const START = [0.35, 1.5], END = [2.75, 0.7], AHEAD = 16; // the walk's ends (x, z), and the gaze straight ahead (0 = +x, 90 = the back wall)
   const INK = { c: 'ink' }, BLUE = { c: 'blue' }, FAINT = { c: 'faint', w: 1 };
   const clamp = p => Math.max(0, Math.min(1, p)), ease = p => p * p * (3 - 2 * p);
   const mix = (a, b, p) => a + (b - a) * p;
   const turn = (to, a) => ((to - a + 540) % 360) - 180;                     // the signed angle from a to `to`, in degrees
   const bearing = (o, x, z) => Math.atan2(z - o.at[1], o.at[0] - x) / RAD;   // the direction from the person at (x, z) to a thing (0 = +x, 90 = the back wall)
   const ramp = (t, a, b, c, d) => ease(clamp(Math.min((t - a) / (b - a), (d - t) / (d - c))));   // 0, up from a to b, 1, down from c to d

   // The three things by the door; `at` is x, z on the floor, `top` where the pin's stem starts, `pin` the pin's height.
   const PILLS = { at: [0.9, 0.3], top: 0.97, pin: 1.45, label: 'pills, 21:00' };
   const BOOK = { at: [1.85, 0.12], top: 1.1, pin: 1.5, label: 'book, Sat' };
   const UMB = { at: [3, 0.2], top: 1.3, pin: 1.65, label: 'umbrella', due: true };

   const box = (x0, y0, z0, x1, y1, z1) => {
      fig.path([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], INK, true);
      fig.path([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], INK, true);
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) fig.line([x, y0, z], [x, y1, z], INK);
   };
   const arc = (cx, cy, rx, ry, z, a0, a1) => {
      const pts = [];
      for (let i = 0; i <= 12; i++) { const a = mix(a0, a1, i / 12) * RAD; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a), z]); }
      return pts;
   };

   function room() {
      fig.path([[0, 0, 0], [W, 0, 0], [W, 0, D], [0, 0, D]], INK, true);                              // the floor
      fig.path([[0, 0, D], [0, H, D], [0, H, 0], [W, H, 0], [W, 0, 0]], INK);                         // the left wall and the back wall
      fig.line([0, 0, 0], [0, H, 0], INK);
      fig.path([[3.45, 0, 0], [3.45, 1.95, 0], [4.2, 1.95, 0], [4.2, 0, 0]], INK);                    // the door
      fig.dot([3.58, 1, 0], { r: 2 });
   }

   function things() {
      fig.path([[0.55, 0.85, 0.08], [1.25, 0.85, 0.08], [1.25, 0.85, 0.55], [0.55, 0.85, 0.55]], INK, true);   // the small table with the pill box
      for (const [x, z] of [[0.6, 0.13], [1.2, 0.13], [1.2, 0.5], [0.6, 0.5]]) fig.line([x, 0, z], [x, 0.85, z], INK);
      box(0.8, 0.85, 0.2, 1, 0.97, 0.38);
      fig.path([[1.5, 1.05, 0], [2.2, 1.05, 0], [2.2, 1.05, 0.25], [1.5, 1.05, 0.25]], INK, true);        // the shelf with the book
      box(1.7, 1.05, 0.03, 2, 1.1, 0.21);
      fig.line([3, 0.05, 0.2], [3, 1.05, 0.2], INK);                                                   // the umbrella: shaft, hook, canopy
      fig.path(arc(2.95, 0.05, 0.05, 0.05, 0.2, 0, -180), INK);
      fig.path(arc(3, 1.05, 0.32, 0.22, 0.2, 180, 0), INK, true);
      fig.line([3, 1.27, 0.2], [3, 1.32, 0.2], INK);
   }

   const PATH = Math.hypot(END[0] - START[0], END[1] - START[1]), HEADING = Math.atan2(START[1] - END[1], END[0] - START[0]) / RAD;
   const progress = t => { const u = clamp((t - 0.4) / 5.8); return 0.5 * u + 0.5 * ease(u); };   // how far along the walk, 0..1

   // A minimal stick figure: head dot, body, two legs that swing while it walks, two arms. The right arm reaches the umbrella at the end.
   // The view cone is at head height, two lines and an arc.
   function person(t, x, z, gaze, alpha, reach) {
      const st = { c: 'ink', a: alpha }, head = [x, HEAD, z], cone = [head];
      for (let i = -4; i <= 4; i++) cone.push([x + RANGE * Math.cos((gaze + HALF * i / 4) * RAD), HEAD, z - RANGE * Math.sin((gaze + HALF * i / 4) * RAD)]);
      fig.path(cone.concat([head]), st);
      const body = HEADING + turn(bearing(UMB, x, z), HEADING) * ramp(t, 5.6, 6.4, 99, 100);       // the body faces the way it walks, then the umbrella
      const fx = Math.cos(body * RAD), fz = -Math.sin(body * RAD);
      const at = (ahead, right, y) => [x + fx * ahead - fz * right, y, z + fz * ahead + fx * right];   // a point of the body: ahead of it, to its right, at height y
      const swing = 0.2 * Math.sin(progress(t) * PATH * 8) * ramp(t, 0.3, 0.7, 5.6, 6.2), hip = at(0, 0, 0.9), shoulder = at(0, 0, 1.35);
      fig.line(head, hip, st);
      fig.line(hip, at(swing, -0.12, 0), st); fig.line(hip, at(-swing, 0.12, 0), st);               // the legs
      fig.line(shoulder, at(-swing * 0.6, -0.16, 0.78), st);                                          // the left arm
      const rest = at(swing * 0.6, 0.16, 0.78), hand = [mix(rest[0], 3, reach), mix(rest[1], 0.9, reach), mix(rest[2], 0.2, reach)];
      fig.line(shoulder, hand, st);                                                                   // the right arm, ending in the hand dot
      if (reach > 0) fig.dot(hand, { c: 'ink', a: alpha, r: 4 });
      fig.dot(head, { c: 'ink', a: alpha, r: 5 });
   }

   // A pin: a dot on a stem above its object, and its label.
   function pin(o, st, label, labelAlpha) {
      fig.line([o.at[0], o.top, o.at[1]], [o.at[0], o.pin, o.at[1]], st);
      fig.dot([o.at[0], o.pin, o.at[1]], { c: st.c, a: st.a, r: st.c === 'blue' ? 5 : 3.5 });
      if (label) fig.text([o.at[0], o.pin, o.at[1]], label, { c: st.c, a: labelAlpha === undefined ? st.a : labelAlpha, align: 'center', dy: -28 });
   }

   fig.view({ target: [2.15, 0.85, 0.75], yaw: 30, pitch: 25, dist: 7.4, fov: 34 });

   return {
      still: 6.3,                                          // the umbrella's pin is lit; the hand has not moved yet
      draw(t) {
         t %= LOOP;
         const s = progress(t), x = mix(START[0], END[0], s), z = mix(START[1], END[1], s);      // the walk, and the gaze, as pure functions of t
         let a = AHEAD;
         for (const [o, w] of [[PILLS, ramp(t, 1, 1.6, 2.3, 2.8)], [BOOK, ramp(t, 3.2, 3.6, 4.1, 4.6)], [UMB, ramp(t, 5, 5.6, 8.8, 9.3)]]) {
            a += turn(bearing(o, x, z), a) * w;
         }
         room(); things();
         fig.text([W / 2, H + 0.2, 0], '8:00', { align: 'center' });

         // The rule, every frame: facing within 15 degrees, nearer than 1.5 m, and due. The angle and the distance are taken on the floor.
         for (const o of [PILLS, BOOK, UMB]) {
            const d = Math.hypot(o.at[0] - x, o.at[1] - z);
            const off = Math.abs(turn(bearing(o, x, z), a));
            const seen = d < RANGE && off <= HALF, done = o.due && t >= TOUCH;
            if (done) pin(o, { c: 'blue', a: clamp(1 - (t - TOUCH)) }, 'umbrella ✓', Math.min(1, (LOOP - t) / 0.5));   // the pin fades in 1 s; the ✓ stays
            else if (seen && o.due) pin(o, BLUE, o.label);
            else pin(o, o === UMB ? { c: 'faint', w: 1, a: clamp(t / 0.6) } : FAINT, seen ? o.label : '');
         }

         // The person fades out at the end of the loop, and in at the start; the hand reaches the umbrella's shaft at TOUCH.
         person(t, x, z, a, Math.min(1, t / 0.5, (LOOP - t) / 0.5), ease(clamp((t - 6.9) / (TOUCH - 6.9))));
      },
   };
});
