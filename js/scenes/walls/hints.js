// The words the scene shows in the headset: the hint panel of align mode, the one of use mode while the room is empty, and what an empty window says. Pure (no Clay, no DOM), so that
// Node checks that they fit; view.js only draws them.
import * as CONFIG from './config.js';

// What to do at each step of the alignment (step 0 = the left corner is next, 1 = the right one, 2 = both taken).
export const ALIGN_STEPS = [
   'Face the long anchor wall. Touch its LEFT corner with one index finger, pinch with the other hand.',
   'Now its RIGHT corner.',
   'Pinch both hands and move to fine-tune. Double pinch to finish.',
];

// An empty window says how to type, and how to use the hands. The lines are drawn on these rows of its text grid (a blank row between).
export const EMPTY_WINDOW_HINT = ['type on the laptop keyboard', 'Pinch and move: drag. Both hands: resize.', 'Fist: fold. Flick and open: throw.'];
export const EMPTY_WINDOW_HINT_ROWS = [0, 2, 3];

// `text` cut into lines of at most `cols` characters, on spaces (a word longer than a line is cut). Runs of spaces count as one.
export const wrapWords = (text, cols) => {
   const lines = [];
   let line = '';
   for (let word of String(text).split(/\s+/).filter(Boolean)) {
      while (word.length > cols) {
         if (line) { lines.push(line); line = ''; }
         lines.push(word.slice(0, cols));
         word = word.slice(cols);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += ' ' + word;
      else { lines.push(line); line = word; }
   }
   lines.push(line);
   return lines;
};

// What the panel says for WALK_HINT_S after a pinch with the corner hand still at the first corner (the author is finishing, not taking a corner).
export const WALK_HINT = 'Walk to the RIGHT corner of the same wall first.';

// How to start over (once a corner is taken): the sign is deliberate, so it is said in full. The seconds are the config's.
export const restartNote = cfg => `Raise both fists in front of your face for ${cfg.REALIGN_S} s to start over.`;

// The panel of align mode, as { tag (the step), lines (what to do), note (how to start over, once a corner is taken), warn ("Not saving" while
// saving is blocked), red (a refusal has just flashed) }. `refusal` ({ dist, expected }) is a second corner that was too far from or too near
// the first: the panel says by how much, and what to do. `walk` (a pinch too near the first corner, at the right-corner step) puts WALK_HINT in
// the place of the step's text, a refusal's too. A step outside 0..2 is the last one.
export const alignHint = ({ step = 0, refusal = null, flash = false, notSaving = false, walk = false } = {}, cfg = CONFIG) => {
   const n = Math.min(Math.max(Math.trunc(Number.isFinite(step) ? step : 0), 0), ALIGN_STEPS.length - 1);
   const text = n === 1 && walk ? WALK_HINT
      : n === 1 && refusal && Number.isFinite(refusal.dist) && Number.isFinite(refusal.expected)
      ? `Not the wall's length: ${refusal.dist.toFixed(2)} m apart, it is ${refusal.expected.toFixed(2)} m. Touch its RIGHT corner again.`
      : ALIGN_STEPS[n];
   return { tag: `ALIGN ${n + 1}/${ALIGN_STEPS.length}`, lines: wrapWords(text, cfg.HINT_COLS), note: n > 0 ? restartNote(cfg) : '', warn: notSaving ? 'Not saving' : '', red: !!flash };
};

// The panel of use mode while the room has no window (nothing open, no ball): what to look at, how to open a window, how to align again. Same shape
// as alignHint's, plus `refusal` (the words of the refused window, '' when there is none): `reason` is app.js's reason of a refused create ('no wall',
// 'no size', 'max', 'bad', and for an undo from the bin 'bin empty', 'four windows at most'); its words take the place of the first line. `flash` (a refusal has just flashed) makes the panel red, `notSaving` says so.
export const USE_LOOK = 'Look at a wall: the yellow dot shows where.';
export const USE_OPEN = 'Double-pinch (two quick pinches) to open a window.';
export const useNote = cfg => `Both fists raised before your face ${cfg.REALIGN_S} s: align again.`;
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const refusalText = (reason, cfg = CONFIG) => {
   switch (reason) {
      case 'no wall': return 'No wall under your gaze.';
      case 'no size': return 'No room for a window there.';
      case 'max': return `${NUMBER_WORDS[cfg.MAX_WINDOWS] || cfg.MAX_WINDOWS} windows at most.`;
      case 'bad': return 'A window could not be made there.';
      case 'bin empty': return 'The bin is empty.';
      case 'four windows at most': return `${NUMBER_WORDS[cfg.MAX_WINDOWS] || cfg.MAX_WINDOWS} windows at most.`;
      default: return reason ? 'No window could be opened.' : '';
   }
};
export const useHint = ({ reason = null, flash = false, notSaving = false } = {}, cfg = CONFIG) => {
   const refusal = refusalText(reason, cfg);
   return { tag: 'WALLS', lines: [refusal || USE_LOOK, USE_OPEN].flatMap(t => wrapWords(t, cfg.HINT_COLS)), note: useNote(cfg), warn: notSaving ? 'Not saving' : '', red: !!flash, refusal };
};

// The one faint line of an empty whiteboard (kinds.js), until its first stroke. (Only a text window shows EMPTY_WINDOW_HINT.)
export const BOARD_HINT = 'Touch the wall to draw';
