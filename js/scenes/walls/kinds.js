// What the board, the clock and the photo look like on a window's canvas (pure drawing on a 2D context: no Clay, no DOM of its own, so that
// view.js calls them and Node could too). Each takes the context, the canvas size, what to show, and `lk` ({ border, edge }: how the window
// is picked, as view.js LOOK), and ends by drawing that border at the canvas edge so that a picked window shows it, as a text window does.
// A board's strokes are in the window's own coordinates: x and y in 0..1 of its width and height, y down (as the canvas).
import { BOARD_HINT } from './hints.js';

const MAT = '#efe9dc', FRAME = '#2a2a2e', BOARD_PAPER = '#ffffff', BOARD_INK = '#14181f', BOARD_DIM = '#b4bcc8';
const CLOCK_PAPER = '#0b1220', CLOCK_INK = '#e3ecf8', CLOCK_DIM = '#2a3a52', CLOCK_HAND = '#6aa8ff', CLOCK_SEC = '#ffd24a';

const border = (ctx, W, H, lk) => { ctx.strokeStyle = lk.border; ctx.lineWidth = lk.edge; ctx.strokeRect(lk.edge / 2, lk.edge / 2, W - lk.edge, H - lk.edge); };

// A whiteboard: white paper, the strokes as dark round lines (a stroke of one point is a dot), the faint hint until the first stroke.
export const paintBoard = (ctx, W, H, strokes, lk, linePx) => {
   ctx.fillStyle = BOARD_PAPER; ctx.fillRect(0, 0, W, H);
   if (strokes.length === 0) {
      ctx.fillStyle = BOARD_DIM; ctx.font = `bold ${Math.round(H * 0.06)}px monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(BOARD_HINT, W / 2, H / 2);
   }
   ctx.strokeStyle = BOARD_INK; ctx.fillStyle = BOARD_INK; ctx.lineWidth = linePx; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
   for (const s of strokes) {
      if (s.length === 1) { ctx.beginPath(); ctx.arc(s[0][0] * W, s[0][1] * H, linePx / 2, 0, 2 * Math.PI); ctx.fill(); continue; }
      ctx.beginPath(); ctx.moveTo(s[0][0] * W, s[0][1] * H);
      for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0] * W, s[i][1] * H);
      ctx.stroke();
   }
   border(ctx, W, H, lk);
};

const two = n => (n < 10 ? '0' : '') + n;
const mmss = s => two(Math.floor(s / 60)) + ':' + two(Math.floor(s % 60));

// An analog clock face with the digital time under it: `c` = { h, m, s } (the time of day) and, while the focus timer runs, `left` (seconds
// left, above 0), `total` (the timer's length); `left` of 0 is the "Done" of a timer that has run out, and a negative `left` is no timer.
// The timer shows the countdown big with a ring that empties.
export const paintClock = (ctx, W, H, c, lk) => {
   ctx.fillStyle = CLOCK_PAPER; ctx.fillRect(0, 0, W, H);
   ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
   if (c.left >= 0) {
      const cx = W / 2, cy = H / 2, r = H * 0.4;
      ctx.lineWidth = H * 0.05; ctx.lineCap = 'round';
      ctx.strokeStyle = CLOCK_DIM; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.stroke();
      if (c.left > 0) {
         ctx.strokeStyle = CLOCK_HAND; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * c.left / c.total); ctx.stroke();
      }
      ctx.fillStyle = c.left > 0 ? CLOCK_INK : CLOCK_SEC; ctx.font = `bold ${Math.round(H * (c.left > 0 ? 0.2 : 0.26))}px monospace`;
      ctx.fillText(c.left > 0 ? mmss(Math.ceil(c.left)) : 'Done', cx, cy);
   } else {
      const cx = W / 2, cy = H * 0.42, r = H * 0.34;
      ctx.strokeStyle = CLOCK_DIM; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.stroke();
      ctx.strokeStyle = CLOCK_INK; ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) {
         const a = i * Math.PI / 6, r0 = r * (i % 3 === 0 ? 0.82 : 0.9);
         ctx.lineWidth = i % 3 === 0 ? 8 : 4;
         ctx.beginPath(); ctx.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); ctx.lineTo(cx + Math.sin(a) * r * 0.97, cy - Math.cos(a) * r * 0.97); ctx.stroke();
      }
      const hand = (turn, len, width, colour) => {
         const a = turn * 2 * Math.PI;
         ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(a) * r * len, cy - Math.cos(a) * r * len); ctx.stroke();
      };
      hand(((c.h % 12) + c.m / 60) / 12, 0.5, 12, CLOCK_INK);
      hand((c.m + c.s / 60) / 60, 0.78, 8, CLOCK_HAND);
      hand(c.s / 60, 0.86, 4, CLOCK_SEC);
      ctx.fillStyle = CLOCK_INK; ctx.beginPath(); ctx.arc(cx, cy, 10, 0, 2 * Math.PI); ctx.fill();
      ctx.font = `bold ${Math.round(H * 0.11)}px monospace`;
      ctx.fillText(two(c.h) + ':' + two(c.m) + ':' + two(c.s), W / 2, H * 0.9);
   }
   border(ctx, W, H, lk);
};

// A framed picture: a light mat, the image centred and letterboxed (its own aspect) with a thin dark frame; `state` is 'loading' (just the
// mat and an empty frame), 'ok' (draw `img`) or 'failed' (the frame and "photo missing").
export const paintPhoto = (ctx, W, H, img, state, lk) => {
   ctx.fillStyle = MAT; ctx.fillRect(0, 0, W, H);
   const m = Math.round(H * 0.07), bw = W - 2 * m, bh = H - 2 * m;
   ctx.strokeStyle = FRAME; ctx.lineWidth = 5;
   if (state === 'ok' && img && img.width > 0 && img.height > 0) {
      const s = Math.min(bw / img.width, bh / img.height), dw = img.width * s, dh = img.height * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.strokeRect(dx - 2.5, dy - 2.5, dw + 5, dh + 5);
   } else {
      ctx.strokeRect(m, m, bw, bh);
      if (state === 'failed' || state === 'ok') {
         ctx.fillStyle = FRAME; ctx.font = `bold ${Math.round(H * 0.08)}px monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
         ctx.fillText('photo missing', W / 2, H / 2);
      }
   }
   border(ctx, W, H, lk);
};
