// What a window's text looks like on its fixed grid of characters (50 columns by 25 rows, see config.js): where each line is cut,
// which rows show, and where the caret is. Pure, so that Node can check it; view.js draws the result on the window's canvas.

// Lays text out on a grid of `cols` by `rows`. Lines are cut at the columns (a longer line goes on in the next row), a tab is two
// spaces, other control characters (a carriage return too) are dropped. The caret is at index `caretAt` of the text (the end when it is not
// given or is no number; held to the ends of the text when it is outside). A row that is exactly full puts a caret at the end of that line
// on a fresh row. When there are more lines than rows, the last rows show, since the end of the text is where the typing is; but a caret
// above them pulls the rows up so that it is the top row. `hidden` counts the lines that scrolled away at the top. Any input is safe:
// what is not a string is an empty text, and a grid of no size is a grid of one character.
export const layoutText = (text, cols = 50, rows = 25, caretAt) => {
   const c = Math.max(1, Math.floor(cols) || 1), r = Math.max(1, Math.floor(rows) || 1);
   const s = typeof text === 'string' ? text : '';
   const at = typeof caretAt === 'number' && Number.isFinite(caretAt) ? Math.min(Math.max(Math.trunc(caretAt), 0), s.length) : s.length;
   const show = raw => raw.replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f]/g, '');       // what a stretch of text puts on the grid
   const lines = [];
   let caret = { row: 0, col: 0 }, offset = 0;
   for (const raw of s.split('\n')) {
      const line = show(raw), first = lines.length;
      if (line.length === 0) lines.push('');
      else for (let i = 0; i < line.length; i += c) lines.push(line.slice(i, i + c));
      if (at >= offset && at <= offset + raw.length) {                                          // the caret is in this line
         const n = show(raw.slice(0, at - offset)).length;
         if (n === line.length && n > 0 && n % c === 0) { lines.push(''); caret = { row: first + n / c, col: 0 }; }
         else caret = { row: first + Math.floor(n / c), col: n % c };
      }
      offset += raw.length + 1;
   }
   const top = Math.min(Math.max(0, lines.length - r), caret.row);
   return { lines: lines.slice(top, top + r), caret: { row: caret.row - top, col: caret.col }, hidden: top };
};
