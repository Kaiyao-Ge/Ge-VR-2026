// What the "walls as screens" scene draws, in Clay, with nodes made once and reused (nothing is made or removed while it runs):
//   the room's twelve edges as ONE mesh of thin square rods, four faint squares on the walls (align mode only), up to MAX_WINDOWS windows
//   (each one quad with its own canvas, and a sphere that shares the canvas texture: the ball it folds into), the strip of wall keys
//   (one quad, one canvas, only in use mode), the dot where the head ray meets a wall (red for a moment after a refusal, and all the
//   while that saving is blocked; on the bin while the head ray is on it) and the bin on the floor: three nodes (an open tube for the body, a
//   dark disk for the opening a little below the rim, a donut for the rim, which lights up while the head ray is on the bin) and, while the bin
//   holds a window, a small plain ball in its opening. Drawn nodes at most: in use mode the edges, 4 windows and their 4 balls, the strip, the dot and
//   the bin (3 + its ball) = 1 + 4 + 4 + 1 + 1 + 4 = 15 (while the room has no window, the how-to panel instead of the windows: 1 + 1 + 1 + 1 + 4 = 8);
//   in align mode the edges, 4 wall squares, the windows (and balls) of a room that is being aligned again, the hint panel, two corner balls and the
//   bin = 1 + 4 + 8 + 1 + 2 + 4 = 20.
//   The shelf (use mode only; the plank under the balls is a cube, the three balls are spheres: board white, clock blue, photo orange) adds 4: in use
//   mode at most 15 + 4 = 19 (the empty room's panel: 8 + 4 = 12). A window's kind decides what its canvas shows: text (the grid), a board (its strokes),
//   a clock (repainted when the second changes, or the countdown does) or a photo (once it has loaded: kinds.js); a window is painted again only when
//   its kind, its strokes (`rev`), its picture or its clock's second changes (`sig` below).
//   Canvases: 4 windows + the strip = 5, never more. The hint panel of align mode shows the strip's canvas (the strip is not drawn then); the
//   panel of use mode, shown only while the room has no window (so that all four window canvases are free), shows the canvas of the last window
//   slot, painted with the panel (a window painted there later repaints it, and the panel is repainted if a window was there: slot.kind).
// Clay pays for every drawn node and uploads a mesh's vertices again whenever the mesh drawn is not the one drawn just before, so the
// nodes are in groups by mesh: the edges, the bin's three, then all the squares (walls and windows), then all the spheres (balls and the dot).
// All of it hangs below one node that carries the room's pose, so the room frame is the frame of everything here. A window's canvas
// is painted again only when what it shows changes (its text, its highlight), then uploaded once.
// What is fixed to the head or to a point in the model frame hangs below the parent instead, not below the posed node: the hint panel of
// align mode (head-locked) and the balls that mark the corners the hands touched (they are where the fingertip was, before any pose).
// That group is drawn FIRST: the panel is opaque and the wall squares and edges are see-through, so a wall square that is nearer than the
// panel (before the room is aligned, the head can be anywhere in it) tints it instead of cutting it off, as it would if it came later.
//
// createView(parent, cfg, owned) -> { update(snapshot), stats, dispose() }; `snapshot` is app.js's view (the same object each frame);
// `owned` collects the canvas textures to give back on leaving (rails/textures.js releaseTextures).
import { canvasQuad } from '../rails/canvasQuad.js';
import { unlit, colourOf } from '../rails/glyphs.js';
import { layoutText } from './textGrid.js';
import { KEYS } from './keys.js';
import { alignHint, useHint, EMPTY_WINDOW_HINT, EMPTY_WINDOW_HINT_ROWS } from './hints.js';
import { binMeshes } from './binMesh.js';
import { paintBoard, paintClock, paintPhoto } from './kinds.js';
import * as CONFIG from './config.js';

const BALL_LOOK = [1, 1, 1];
// How a window looks by how it is picked: none, the last selected, the one under the head ray.
const LOOK = [{ border: '#2d4262', edge: 6 }, { border: '#6aa8ff', edge: 10 }, { border: '#ffd24a', edge: 12 }];
const PAPER = '#0b1220', INK = '#e3ecf8', DIM = '#5b7088', CARET = '#ffd24a';
// The hint panels: the plate (red for a moment after a refusal), its rim, the step, the note, and the red of "Not saving".
const HINT_PLATE = '#070d18', HINT_PLATE_RED = '#5a1218', HINT_RIM = '#35c9ee', HINT_RIM_RED = '#ff5a5a', HINT_TAG = '#7fd8ff', HINT_NOTE = '#8aa0b8', HINT_WARN = '#ff7a7a';
// The wall keys: the plate, a key at rest, under a fingertip (within 5 cm), pressed, and Close (a muted red, since it takes a window away).
const PLATE = '#070d18', KEY_FACE = '#1b2b46', KEY_CLOSE = '#44222c', KEY_HOVER = '#2f6fbd', KEY_DOWN = '#ffd24a', KEY_INK_DOWN = '#10151f';

const clayOf = () => globalThis.window?.clay ?? globalThis.clay;
const kids = n => n.children || n._children || [];
// The nodes below n that are drawn: not hidden, nor below a hidden one, and with a mesh of their own.
export const drawn = n => (n.ignore ? 0 : ((n.form || n._form) ? 1 : 0) + kids(n).reduce((a, c) => a + drawn(c), 0));

let counter = 0;
export function createView(parent, cfg = CONFIG, owned = []) {
   const clay = clayOf();
   const id = counter++;
   const hud = parent.add();                       // (made first, so that it is drawn first: see the end of the header comment)
   const root = parent.add();                      // carries the room pose
   const edgesH = root.add(), binH = root.add(), shelfH = root.add(), squaresH = root.add(), spheresH = root.add();

   // The room's edges: floor, ceiling and the four corners, as one mesh in the room frame.
   const L = cfg.ROOM.length, D = cfg.ROOM.depth, H = cfg.ROOM.height;
   const edgeName = `wallsEdges_${id}`;
   const corners = [[0, 0, 0], [L, 0, 0], [L, 0, D], [0, 0, D]];
   const rods = [];
   corners.forEach((c, i) => {
      const n = corners[(i + 1) % 4];
      rods.push([c, n], [[c[0], H, c[2]], [n[0], H, n[2]]], [c, [c[0], H, c[2]]]);
   });
   clay.defineDataMesh(edgeName, rods.map(([a, b]) => ({ type: 'rod', a, b, width: cfg.EDGE_WIDTH, nSides: 4, aLineCap: 'square', bLineCap: 'square', rgb: [1, 1, 1] })), {});
   const EDGE_LOOK = { align: unlit(cfg.EDGE_RGB.align), use: unlit(cfg.EDGE_RGB.use) };
   const edges = edgesH.add(edgeName).dull().color(EDGE_LOOK.align).opacity(cfg.EDGE_OPACITY.align);

   // The bin: three meshes of its own (binMesh.js; the tube is open, so that it reads as a bin and not as a can), at BIN_AT on the floor, in the room frame.
   const binParts = binMeshes(cfg);
   const binNames = ['Body', 'Mouth', 'Rim'].map(k => `wallsBin${k}_${id}`);
   [binParts.body, binParts.mouth, binParts.rim].forEach((verts, i) => clay.defineMesh(binNames[i], clay.trianglesMesh(verts)));
   const binM = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, cfg.BIN_AT[0], 0, cfg.BIN_AT[1], 1];
   const RIM_LOOK = [cfg.BIN_RIM_RGB, unlit(cfg.BIN_RIM_LIT_RGB)];
   const binBody = binH.add(binNames[0]).dull().color(cfg.BIN_BODY_RGB);
   binBody.setMatrix(binM);
   const binMouth = binH.add(binNames[1]).dull().color(unlit(cfg.BIN_MOUTH_RGB));
   binMouth.setMatrix(binM);
   const binRim = binH.add(binNames[2]).dull().color(RIM_LOOK[0]);
   binRim.setMatrix(binM);
   let rimLit = false;

   // The shelf on the anchor wall (use mode only): a plank (a cube) under three balls, each the colour of the kind it makes. Fixed in the room frame: placed once.
   const shelfPlank = shelfH.add('cube').dull().color(cfg.SHELF_PLANK_RGB);
   shelfPlank.ignore = true;
   const shelfNodes = cfg.SHELF_KINDS.map(kind => { const n = spheresH.add('sphere').dull().color(unlit(cfg.SHELF_RGB[kind])); n.ignore = true; return n; });
   let shelfPlaced = false, shelfShown = false;

   // The four wall squares: a 2 x 2 square faces +z, so x is along the wall (half its width), y up (half its height), z the normal.
   const matrix = () => new Array(16).fill(0);
   const wallNodes = [];
   const setFace = (m, wall, cu, cv, hw, hh, lift) => {
      m[0] = wall.u[0] * hw; m[1] = 0; m[2] = wall.u[2] * hw; m[3] = 0;
      m[4] = 0; m[5] = hh; m[6] = 0; m[7] = 0;
      m[8] = wall.n[0]; m[9] = 0; m[10] = wall.n[2]; m[11] = 0;
      m[12] = wall.o[0] + cu * wall.u[0] + lift * wall.n[0]; m[13] = cv; m[14] = wall.o[2] + cu * wall.u[2] + lift * wall.n[2]; m[15] = 1;
      return m;
   };
   let walls = null;
   const placeWalls = list => {
      walls = list;
      list.forEach((w, i) => {
         if (!wallNodes[i]) wallNodes[i] = squaresH.add('square').dull().color(unlit(cfg.WALL_RGB)).opacity(cfg.WALL_OPACITY);
         wallNodes[i].setMatrix(setFace(matrix(), w, w.w / 2, w.h / 2, w.w / 2, w.h / 2, 0));
      });
   };

   // The windows: a canvas quad and a ball each, made now (their textures must be in the GPU before the first frame).
   const [PW, PH] = cfg.WINDOW_PX, PAD = 14;
   const cw = (PW - 2 * PAD) / cfg.GRID_COLS, ch = (PH - 2 * PAD) / cfg.GRID_ROWS;
   const slots = [];
   for (let i = 0; i < cfg.MAX_WINDOWS; i++) {
      const slot = { id: null, text: null, look: -1, open: null, caret: -1, kind: 'window', wkind: 'text', sig: 0, q: null, ball: null, faceM: matrix(), ballM: matrix() };
      slot.q = canvasQuad(squaresH, owned, { px: cfg.WINDOW_PX, size: [2, 2], colour: [1, 1, 1], paint: q => paintWindow(q.ctx, null, 0, 0) });
      slot.q.face.ignore = true;
      slots.push(slot);
   }
   for (const slot of slots) {
      slot.ball = spheresH.add('sphere').dull().color(unlit(BALL_LOOK)).txtr(slot.q.unit);
      slot.ball.ignore = true;
   }
   // The strip of wall keys: one canvas, KEY_PX pixels a key and the gaps in the same proportion as KEY_GAP to KEY_SIZE.
   const KP = cfg.KEY_PX, GP = Math.round(KP * cfg.KEY_GAP / cfg.KEY_SIZE), NK = KEYS.length;
   const SW = NK * KP + (NK - 1) * GP, stripW = NK * cfg.KEY_SIZE + (NK - 1) * cfg.KEY_GAP;
   const stripQ = canvasQuad(squaresH, owned, { px: [SW, KP], size: [2, 2], colour: [1, 1, 1], paint: q => paintStrip(q.ctx, null, null) });
   stripQ.face.ignore = true;
   const stripM = matrix();
   let stripKey = '', stripHover = null, stripDown = null;
   const DOT_LOOK = [unlit(cfg.CURSOR_RGB), unlit(cfg.CURSOR_REFUSED_RGB)];
   const dot = spheresH.add('sphere').dull().color(DOT_LOOK[0]);
   dot.ignore = true;
   // The plain ball in the bin's opening, while the bin holds a window (a swallowed ball shrinks to this size and a restored one grows from it).
   const binBall = spheresH.add('sphere').dull().color(unlit(cfg.BIN_BALL_RGB));
   binBall.setMatrix([cfg.BIN_BALL_R, 0, 0, 0, 0, cfg.BIN_BALL_R, 0, 0, 0, 0, cfg.BIN_BALL_R, 0, cfg.BIN_AT[0], cfg.BIN_H - cfg.BIN_MOUTH_DROP, cfg.BIN_AT[1], 1]);
   binBall.ignore = true;
   let binBallShown = false;
   const dotM = matrix();
   let dotRed = false;

   // Below the parent, not the posed node: the hint panel of align mode (a square that shows the strip's canvas), the panel of use mode while the
   // room is empty (a square of the same size and place that shows the canvas of the last window slot: the windows fill the slots from the first,
   // and this panel is shown only while there is no window) and the two corner balls.
   const hintFace = hud.add('square').color(colourOf([1, 1, 1])).txtr(stripQ.unit);
   hintFace.ignore = true;
   const panelSlot = slots[slots.length - 1];
   const useFace = hud.add('square').color(colourOf([1, 1, 1])).txtr(panelSlot.q.unit);
   useFace.ignore = true;
   const hintM = matrix(), hintHalfH = cfg.HINT_W / 2 * KP / SW;
   const cornerBalls = [0, 1].map(() => { const n = hud.add('sphere').dull().color(unlit(cfg.CORNER_RGB)); n.ignore = true; return n; });
   const cornerM = matrix();
   let canvasShows = 'strip', hintSeen = { step: -1, flash: false, blocked: false, refusal: null, walk: false }, alignNow = null;
   const useSeen = { flash: false, blocked: false, reason: null };
   let useNow = null, lastHint = null;

   // The pictures of a photo frame (cfg.PHOTOS, next to this file): each is loaded the first time it is shown, and the frame is painted again when it is there.
   const photos = cfg.PHOTOS.map(() => ({ img: null, state: 'idle' }));
   const photoOf = i => {
      const p = photos[i];
      if (!p) return { img: null, state: 'failed' };
      if (p.state === 'idle') {
         p.state = 'loading';
         try {
            const img = new Image();
            img.onload = () => { p.state = 'ok'; };
            img.onerror = () => { p.state = 'failed'; };
            img.src = new URL(cfg.PHOTOS[i], import.meta.url).href;
            p.img = img;
         } catch (e) { p.state = 'failed'; }
      }
      return p;
   };
   const PHOTO_STATES = { idle: 0, loading: 0, ok: 1, failed: 2 };
   const clockC = { h: 0, m: 0, s: 0, left: -1, total: cfg.TIMER_S };
   // What a kind of window shows changes with more than its text: its `sig` is a number that differs whenever its picture should (a board's `rev`; a clock's
   // second and its countdown; a photo's index and whether it has loaded).
   const sigOf = (win, now) => {
      if (win.kind === 'board') return win.rev;
      if (win.kind === 'photo') return win.photo * 4 + PHOTO_STATES[photoOf(win.photo).state];
      if (win.kind !== 'clock') return 0;
      let left = -1;
      if (win.timer) { const el = now - win.timer.t0; left = el < cfg.TIMER_S ? cfg.TIMER_S - el : el < cfg.TIMER_S + cfg.DONE_S ? 0 : -1; }
      clockC.left = left;
      return Math.floor(Date.now() / 1000) * 4000 + (left > 0 ? Math.ceil(left) : left === 0 ? 0 : -1) + 1;
   };
   function paintKind(slot, win, look, caret) {
      const lk = LOOK[look] || LOOK[0], ctx = slot.q.ctx;
      if (win.kind === 'board') paintBoard(ctx, PW, PH, win.strokes, lk, cfg.BOARD_LINE_PX);
      else if (win.kind === 'clock') { const d = new Date(); clockC.h = d.getHours(); clockC.m = d.getMinutes(); clockC.s = d.getSeconds(); paintClock(ctx, PW, PH, clockC, lk); }
      else if (win.kind === 'photo') { const p = photoOf(win.photo); paintPhoto(ctx, PW, PH, p.img, p.state, lk); }
      else paintWindow(ctx, win, look, caret);
   }

   // A window's canvas: the paper, its border (by how it is picked), the text on the grid one character at a time (so it lines up
   // whatever the browser's monospace is), and the caret at the end of the text of a window that is open.
   function paintWindow(ctx, win, look, caretAt) {
      const lk = LOOK[look] || LOOK[0];
      ctx.fillStyle = PAPER; ctx.fillRect(0, 0, PW, PH);
      ctx.strokeStyle = lk.border; ctx.lineWidth = lk.edge; ctx.strokeRect(lk.edge / 2, lk.edge / 2, PW - lk.edge, PH - lk.edge);
      ctx.font = `bold ${Math.round(ch * 0.78)}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const text = win ? win.text : '';
      const g = layoutText(text, cfg.GRID_COLS, cfg.GRID_ROWS, caretAt);
      if (win && text === '') {             // an empty window says how to type and how to use the hands, on rows of its own grid
         ctx.fillStyle = DIM;
         EMPTY_WINDOW_HINT.forEach((line, i) => { for (let k = 0; k < line.length; k++) ctx.fillText(line[k], PAD + (k + 0.5) * cw, PAD + (EMPTY_WINDOW_HINT_ROWS[i] + 0.5) * ch); });
      }
      ctx.fillStyle = INK;
      g.lines.forEach((line, r) => { for (let k = 0; k < line.length; k++) if (line[k] !== ' ') ctx.fillText(line[k], PAD + (k + 0.5) * cw, PAD + (r + 0.5) * ch); });
      if (win && win.state === 'open') { ctx.fillStyle = CARET; ctx.fillRect(PAD + g.caret.col * cw + 1, PAD + g.caret.row * ch + 2, 3, ch - 4); }
   }

   // The strip: the six keys on the plate; the one under a fingertip lights up, the pressed one is yellow. Each label is scaled to fit its key.
   function paintStrip(ctx, hover, down) {
      ctx.fillStyle = PLATE; ctx.fillRect(0, 0, SW, KP);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      KEYS.forEach((k, i) => {
         const x = i * (KP + GP), arrow = k.label.length === 1;
         ctx.fillStyle = k.name === down ? KEY_DOWN : k.name === hover ? KEY_HOVER : k.name === 'Close' ? KEY_CLOSE : KEY_FACE;
         ctx.fillRect(x, 0, KP, KP);
         ctx.fillStyle = k.name === down ? KEY_INK_DOWN : INK;
         let px = Math.round(KP * (arrow ? 0.55 : 0.24));
         ctx.font = `bold ${px}px monospace`;
         const w = ctx.measureText(k.label).width;
         if (w > KP * 0.86) { px = Math.floor(px * KP * 0.86 / w); ctx.font = `bold ${px}px monospace`; }
         ctx.fillText(k.label, x + KP / 2, KP / 2 + (arrow ? -KP * 0.03 : 0));
      });
   }

   // The hint panel: the step and the note on a line of their own, then what to do, in the biggest letters that fit HINT_COLS characters across.
   // The plate and the rim go red while a refusal flashes. It is drawn as a picture SW x KP (the strip's canvas); on a canvas of another size
   // (`stretch` = [sx, sy], the window canvas) the drawing is scaled to fill it, and the quad that shows it undoes that.
   function paintHint(ctx, h, stretch = null) {
      ctx.save();
      if (stretch) ctx.scale(stretch[0], stretch[1]);
      const pad = 16, avail = SW - 2 * pad;
      ctx.fillStyle = h.red ? HINT_PLATE_RED : HINT_PLATE; ctx.fillRect(0, 0, SW, KP);
      ctx.strokeStyle = h.red ? HINT_RIM_RED : HINT_RIM; ctx.lineWidth = 4; ctx.strokeRect(2, 2, SW - 4, KP - 4);
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'left'; ctx.fillStyle = HINT_TAG; ctx.fillText(h.tag, pad, 22);
      // The note (how to start over) is a sentence: it takes the room between the step and "Not saving", in the biggest letters that fit.
      const noteAvail = SW - 2 * (pad + 150);
      const noteW = ctx.measureText(h.note).width;
      if (noteW > noteAvail) ctx.font = `bold ${Math.floor(22 * noteAvail / noteW)}px monospace`;
      ctx.textAlign = 'center'; ctx.fillStyle = HINT_NOTE; ctx.fillText(h.note, SW / 2, 22);
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'right'; ctx.fillStyle = HINT_WARN; ctx.fillText(h.warn, SW - pad, 22);
      let px = 28;
      ctx.font = `bold ${px}px monospace`;
      const w = ctx.measureText('M'.repeat(cfg.HINT_COLS)).width;
      if (w > avail) { px = Math.floor(px * avail / w); ctx.font = `bold ${px}px monospace`; }
      ctx.textAlign = 'left'; ctx.fillStyle = INK;
      h.lines.forEach((line, i) => ctx.fillText(line, pad, 56 + i * 40));
      ctx.restore();
   }

   // The panel stands HINT_DIST in front of the head, HINT_RISE above the line of sight, facing the head and level with the floor (the
   // head's roll is not followed): its right is forward x up, its up is up made square to forward, its front is back toward the head.
   const placed = new Set();
   function placeHint(head, face) {
      const [dx, dy, dz] = head.d, flat = Math.hypot(dx, dz);
      if (flat < 1e-3) return placed.has(face);   // looking straight up or down: it stays where it was (and is not drawn if it never was placed)
      const rx = -dz / flat, rz = dx / flat, ux = -dx * dy / flat, uy = flat, uz = -dz * dy / flat, hw = cfg.HINT_W / 2, m = hintM;
      m[0] = rx * hw; m[1] = 0; m[2] = rz * hw; m[3] = 0;
      m[4] = ux * hintHalfH; m[5] = uy * hintHalfH; m[6] = uz * hintHalfH; m[7] = 0;
      m[8] = -dx; m[9] = -dy; m[10] = -dz; m[11] = 0;
      m[12] = head.o[0] + dx * cfg.HINT_DIST + ux * cfg.HINT_RISE; m[13] = head.o[1] + dy * cfg.HINT_DIST + uy * cfg.HINT_RISE; m[14] = head.o[2] + dz * cfg.HINT_DIST + uz * cfg.HINT_RISE; m[15] = 1;
      face.setMatrix(m);
      placed.add(face);
      return true;
   }

   let poseKey = '', modeShown = null, drawnCount = 0, repaints = 0, edgeOpacity = cfg.EDGE_OPACITY.align;
   const poseM = matrix();
   const tanHalfDot = Math.tan(cfg.CURSOR_DEG * Math.PI / 360);

   function update(snap) {
      if (!walls) placeWalls(snap.walls);
      // The room's pose: rotY(yaw) and the shift (tx, 0, tz), as Clay's mRotateY.
      const p = snap.pose, key = `${p.yaw},${p.tx},${p.tz}`;
      if (key !== poseKey) {
         poseKey = key;
         const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
         poseM[0] = c; poseM[1] = 0; poseM[2] = -s; poseM[3] = 0; poseM[4] = 0; poseM[5] = 1; poseM[6] = 0; poseM[7] = 0;
         poseM[8] = s; poseM[9] = 0; poseM[10] = c; poseM[11] = 0; poseM[12] = p.tx; poseM[13] = 0; poseM[14] = p.tz; poseM[15] = 1;
         root.setMatrix(poseM);
      }
      if (snap.mode !== modeShown) {
         modeShown = snap.mode;
         const align = snap.mode === 'align';
         edgeOpacity = align ? cfg.EDGE_OPACITY.align : cfg.EDGE_OPACITY.use;
         edges.color(align ? EDGE_LOOK.align : EDGE_LOOK.use).opacity(edgeOpacity);
         for (const n of wallNodes) n.ignore = !align;          // the squares are for aligning only: in use mode they would only cost overdraw
      }

      slots.forEach((slot, i) => {
         const win = snap.windows[i];
         if (!win) { slot.q.face.ignore = true; slot.ball.ignore = true; slot.id = null; return; }
         const look = win.id === snap.hover ? 2 : win.id === snap.selected ? 1 : 0;
         const open = win.state === 'open';
         const at = snap.carets ? snap.carets.get(win.id) : undefined, caret = at === undefined ? win.text.length : Math.min(at, win.text.length);
         const sig = sigOf(win, snap.now);
         if (slot.id !== win.id || slot.text !== win.text || slot.look !== look || slot.open !== open || slot.caret !== caret || slot.kind !== 'window' || slot.wkind !== win.kind || slot.sig !== sig) {      // repaint only on a change, then upload once
            slot.id = win.id; slot.text = win.text; slot.look = look; slot.open = open; slot.caret = caret; slot.kind = 'window'; slot.wkind = win.kind; slot.sig = sig;
            paintKind(slot, win, look, caret);
            slot.q.touch();
            repaints++;
         }
         // The quad is drawn at (1 - ball) of its size, the ball at `ball` of the ball's size (throw.js: win.anim.ball).
         const a = win.anim, ball = open || !a ? 0 : a.ball;
         const flat = 1 - ball;
         const wall = snap.walls[win.wall];
         if (flat > 0.01 && wall) {
            slot.q.face.setMatrix(setFace(slot.faceM, wall, win.cu, win.cv, win.w / 2 * flat, win.h / 2 * flat, cfg.WINDOW_LIFT));
            slot.q.face.ignore = false;
         } else slot.q.face.ignore = true;
         if (ball > 0.01 && a) {
            const r = cfg.BALL_R * ball * (a.size === undefined ? 1 : a.size), m = slot.ballM;
            m[0] = r; m[1] = 0; m[2] = 0; m[3] = 0; m[4] = 0; m[5] = r; m[6] = 0; m[7] = 0; m[8] = 0; m[9] = 0; m[10] = r; m[11] = 0;
            m[12] = a.pos[0]; m[13] = a.pos[1]; m[14] = a.pos[2]; m[15] = 1;
            slot.ball.setMatrix(m);
            slot.ball.ignore = false;
         } else slot.ball.ignore = true;
      });

      // The hint panel of align mode: on the strip's canvas, head-locked; repainted when the step, the flash, "Not saving", the refusal or
      // the walk hint changes. The balls mark the corners that were touched.
      const aligning = snap.mode === 'align' && !!snap.headModel;
      if (aligning) {
         const hs = hintSeen, step = snap.step, flash = snap.flash, blocked = snap.saveBlocked, refusal = snap.refusal, walk = !!snap.walkHint;
         if (canvasShows !== 'hint' || hs.step !== step || hs.flash !== flash || hs.blocked !== blocked || hs.refusal !== refusal || hs.walk !== walk) {
            hs.step = step; hs.flash = flash; hs.blocked = blocked; hs.refusal = refusal; hs.walk = walk;
            alignNow = alignHint({ step, refusal, flash, notSaving: blocked, walk }, cfg);
            paintHint(stripQ.ctx, alignNow);
            canvasShows = 'hint';
            stripQ.touch();
            repaints++;
         }
         hintFace.ignore = !placeHint(snap.headModel, hintFace);
      } else hintFace.ignore = true;

      // The panel of use mode while the room has no window (nothing open, no ball): what to look at, how to open one, how to align again. On the
      // canvas of the last window slot (all of them are free now); repainted when the flash, "Not saving" or the reason of a refusal changes, or
      // when a window had the canvas. It is gone with the first window, which paints its own canvas before the next frame is drawn.
      const empty = snap.mode === 'use' && !!snap.headModel && snap.windows.length === 0;
      if (empty) {
         const hs = useSeen, flash = snap.flash, blocked = snap.saveBlocked, reason = snap.useRefusal;
         if (panelSlot.kind !== 'hint' || hs.flash !== flash || hs.blocked !== blocked || hs.reason !== reason) {
            hs.flash = flash; hs.blocked = blocked; hs.reason = reason;
            useNow = useHint({ reason, flash, notSaving: blocked }, cfg);
            paintHint(panelSlot.q.ctx, useNow, [PW / SW, PH / KP]);
            panelSlot.kind = 'hint';
            panelSlot.q.touch();
            repaints++;
         }
         useFace.ignore = !placeHint(snap.headModel, useFace);
      } else useFace.ignore = true;
      lastHint = aligning ? alignNow : empty ? useNow : null;
      cornerBalls.forEach((ball, i) => {
         const c = snap.mode === 'align' && snap.corners ? snap.corners[i] : null;
         if (!c) { ball.ignore = true; return; }
         const m = cornerM;
         m[0] = cfg.CORNER_BALL_R; m[5] = cfg.CORNER_BALL_R; m[10] = cfg.CORNER_BALL_R; m[15] = 1; m[12] = c[0]; m[13] = c[1]; m[14] = c[2];
         ball.setMatrix(m);
         ball.ignore = false;
      });

      // The strip of wall keys, in use mode only: at its place on its wall, in front of the windows; repainted when a key lights up or goes out
      // (or when the canvas has been the hint panel's).
      const kz = snap.keys, kwall = kz && kz.shown ? snap.walls[kz.wall] : null;
      if (kwall) {
         if (kz.hover !== stripHover || kz.down !== stripDown || canvasShows !== 'strip') {
            stripHover = kz.hover; stripDown = kz.down;
            paintStrip(stripQ.ctx, stripHover, stripDown);
            canvasShows = 'strip';
            stripQ.touch();
            repaints++;
         }
         const key = `${kz.wall},${kz.cu},${kz.cv}`;
         if (key !== stripKey || stripQ.face.ignore) {
            stripKey = key;
            stripQ.face.setMatrix(setFace(stripM, kwall, kz.cu, kz.cv, stripW / 2, cfg.KEY_SIZE / 2, cfg.KEY_LIFT));
            stripQ.face.ignore = false;
         }
      } else stripQ.face.ignore = true;

      // The bin: its rim lights up while the head ray is on it, and the plain ball sits in its opening while it holds a window.
      const bin = snap.bin, onBin = !!(bin && bin.on);
      if (onBin !== rimLit) { rimLit = onBin; binRim.color(RIM_LOOK[onBin ? 1 : 0]); }
      const full = !!(bin && bin.full);
      if (full !== binBallShown) { binBallShown = full; binBall.ignore = !full; }

      // The shelf: in use mode only (placed once, from the balls' places that the brain says).
      const shelfOn = !!(snap.shelf && snap.shelf.shown);
      if (shelfOn && !shelfPlaced && snap.walls[cfg.SHELF_AT.wall]) {
         shelfPlaced = true;
         const wall = snap.walls[cfg.SHELF_AT.wall], R = cfg.SHELF_BALL_R, hd = (cfg.SHELF_OUT + R) / 2, hw = (cfg.SHELF_KINDS.length - 1) / 2 * cfg.SHELF_GAP + R + 0.03, hh = cfg.SHELF_PLANK_H / 2;
         const cv = cfg.SHELF_AT.cv - R - hh;
         shelfPlank.setMatrix([wall.u[0] * hw, 0, wall.u[2] * hw, 0, 0, hh, 0, 0, wall.n[0] * hd, 0, wall.n[2] * hd, 0,
                               wall.o[0] + cfg.SHELF_AT.cu * wall.u[0] + hd * wall.n[0], cv, wall.o[2] + cfg.SHELF_AT.cu * wall.u[2] + hd * wall.n[2], 1]);
         snap.shelf.balls.forEach((b, i) => shelfNodes[i].setMatrix([R, 0, 0, 0, 0, R, 0, 0, 0, 0, R, 0, b.pos[0], b.pos[1], b.pos[2], 1]));
      }
      if (shelfOn !== shelfShown) { shelfShown = shelfOn; shelfPlank.ignore = !shelfOn; for (const n of shelfNodes) n.ignore = !shelfOn; }

      // The dot where the head ray meets a wall: the same angle across at any distance, a little in front of the wall. On the bin while the head ray is on it.
      const c = snap.cursor;
      if (onBin || c) {
         if (onBin) {
            const r = Math.max(bin.dist * tanHalfDot, 0.004);
            dotM[0] = r; dotM[5] = r; dotM[10] = r; dotM[15] = 1;
            dotM[12] = bin.point[0]; dotM[13] = bin.point[1]; dotM[14] = bin.point[2];
         } else {
            const r = Math.max(c.dist * tanHalfDot, 0.004), n = c.wall.n;
            dotM[0] = r; dotM[5] = r; dotM[10] = r; dotM[15] = 1;
            dotM[12] = c.point[0] + n[0] * 0.012; dotM[13] = c.point[1]; dotM[14] = c.point[2] + n[2] * 0.012;
         }
         dot.setMatrix(dotM);
         dot.ignore = false;
         const red = !!(snap.flash || snap.saveBlocked);          // a refusal, or saving blocked: red
         if (red !== dotRed) { dotRed = red; dot.color(DOT_LOOK[red ? 1 : 0]); }
      } else dot.ignore = true;
      drawnCount = drawn(root) + drawn(hud);
   }

   return {
      update,
      // (hint: what the panel says now, or null; dotRed, edgeOpacity, walls: what the view asked for; binLit: the bin's rim is lit; binBall: the plain ball is in its opening;
      // units: the texture channel of each window)
      get stats() {
         return { drawn: drawnCount, canvases: slots.length + 1, repaints, hint: lastHint, dotRed, edgeOpacity, binLit: rimLit, binBall: binBallShown, walls: wallNodes.filter(n => !n.ignore).length, units: slots.map(sl => sl.q.unit) };
      },
      dispose() {
         if (clay && clay.formMesh) { delete clay.formMesh()[edgeName]; for (const name of binNames) delete clay.formMesh()[name]; }
         parent.remove(root);
         parent.remove(hud);
      },
   };
}
