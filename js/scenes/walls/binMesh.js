// The triangles of the bin, as vertex lists for Clay (clay.trianglesMesh): { body, mouth, rim }, each a list of { pos, nor }, three vertices to a
// triangle, counter-clockwise seen from the side that is drawn (Clay culls the back). Pure, no Clay and no DOM, so that Node checks them.
// Everything is in the bin's own frame: its axis is x = z = 0 and its floor y = 0; view.js puts it at BIN_AT.
//   body   an open tube, BIN_R across and BIN_H high, with no top and no bottom: drawn on both sides (the outer face looks out, the inner face
//          looks in), so that it is seen from above too, whatever side the viewer is on.
//   mouth  a disk the size of the tube BIN_MOUTH_DROP below its rim, facing up: dark, so that the bin reads as open (a hole), not as a closed can.
//   rim    a donut (a torus of tube radius BIN_RIM_R) round the top edge: the part that lights up when the head ray is on the bin.
import * as CONFIG from './config.js';

export const binMeshes = (cfg = CONFIG) => {
   const n = Math.max(3, Math.round(cfg.BIN_SIDES)), R = cfg.BIN_R, H = cfg.BIN_H, y0 = H - cfg.BIN_MOUTH_DROP, rr = cfg.BIN_RIM_R;
   const body = [], mouth = [], rim = [];
   const at = i => 2 * Math.PI * i / n;
   const tri = (list, a, b, c) => { list.push(a, b, c); };

   // The tube: for each facet two triangles on each side.
   for (let i = 0; i < n; i++) {
      const a0 = at(i), a1 = at(i + 1);
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const out = (c, s, y) => ({ pos: [R * c, y, R * s], nor: [c, 0, s] });
      const inn = (c, s, y) => ({ pos: [R * c, y, R * s], nor: [-c, 0, -s] });
      tri(body, out(c0, s0, 0), out(c0, s0, H), out(c1, s1, 0));
      tri(body, out(c1, s1, 0), out(c0, s0, H), out(c1, s1, H));
      tri(body, inn(c0, s0, 0), inn(c1, s1, 0), inn(c0, s0, H));
      tri(body, inn(c1, s1, 0), inn(c1, s1, H), inn(c0, s0, H));
   }

   // The opening: a fan of triangles round its middle, facing up.
   for (let i = 0; i < n; i++) {
      const a0 = at(i), a1 = at(i + 1);
      const up = [0, 1, 0];
      tri(mouth, { pos: [0, y0, 0], nor: up }, { pos: [R * Math.cos(a1), y0, R * Math.sin(a1)], nor: up }, { pos: [R * Math.cos(a0), y0, R * Math.sin(a0)], nor: up });
   }

   // The rim: a torus round the top edge, the tube of it in facets of the same number.
   const m = 12;
   const P = (i, j) => {
      const th = at(i), ph = 2 * Math.PI * j / m, ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(ph), sp = Math.sin(ph);
      return { pos: [(R + rr * cp) * ct, H + rr * sp, (R + rr * cp) * st], nor: [cp * ct, sp, cp * st] };
   };
   for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const A = P(i, j), B = P(i + 1, j), C = P(i, j + 1), D = P(i + 1, j + 1);
      tri(rim, A, C, B);
      tri(rim, B, C, D);
   }
   return { body, mouth, rim };
};
