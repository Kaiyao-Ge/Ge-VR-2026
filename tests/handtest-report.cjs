// The report of the hand test (doc/final-hands-test.md): recomputes the table of a session from the take files that the headset saved, and lists every
// score, so that the tolerances can be looked at again later without wearing the headset. The takes are judged by the same code as in the headset
// (js/scenes/handtest/), on the same millimetres, so with the default tolerances the table is the one the headset showed.
//
//   node tests/handtest-report.cjs [session] [--dir runs/handtest] [--scale 1.2] [--finger 0.3] [--thumb 0.4] [--palm 35] [--place 0.12]
//
// No session name: the newest one in the folder. --scale takes the place of the scale chosen from the tuning takes; the other options change a tolerance
// (finger and thumb: bend and thumb-distance units; palm: degrees; place: metres). Exit code 1 when the defaults do not give the saved table.
const fs = require('node:fs');
const path = require('node:path');
const load = require('./esm.cjs');

const DEFAULT_DIR = path.join(__dirname, '..', 'runs', 'handtest');

// The sessions in a folder (newest last), and the records of one: every `<session>-<nnn>.json` and the result, if it was written.
const sessionsIn = dir => [...new Set(fs.readdirSync(dir).map(f => /^(.+)-(\d{3})\.json$/.exec(f)).filter(Boolean).map(m => m[1]))].sort();
const readSession = (dir, session) => {
   const records = fs.readdirSync(dir).filter(f => f.startsWith(session + '-') && /-\d{3}\.json$/.test(f) && f.slice(0, -9) === session)
      .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
   const resultFile = path.join(dir, `${session}-result.json`);
   return { records, result: fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : null };
};

const f2 = x => x === Infinity || x === null ? 'none' : x.toFixed(2);
const same = (a, b) => a.pass === b.pass && Math.abs(a.scale - b.scale) < 1e-9 && a.rows.length === b.rows.length &&
   a.rows.every((r, i) => ['word', 'lost', 'pass'].every(k => r[k] === b.rows[i][k]) && r.right.accepted === b.rows[i].right.accepted && r.right.n === b.rows[i].right.n &&
      r.wrong.refused === b.rows[i].wrong.refused && r.wrong.n === b.rows[i].wrong.n && r.wrong.named === b.rows[i].wrong.named);

// { text, re (the rescored session), matches (the table is the saved one: true / false, null when there is no saved result) }
const report = async (records, { result = null, tol = null, scale = null, session = '' } = {}) => {
   const S = await load('js/scenes/handtest/session.js'), J = await load('js/scenes/handtest/judge.js');
   const t = { ...J.TOL, ...(tol || {}) };
   const re = S.rescore(records, t, scale);
   const out = [];
   const sorted = records.slice().sort((a, b) => a.n - b.n);
   const lost = sorted.filter(r => r.lost).length, refused = sorted.filter(r => r.refused).length, thrown = sorted.filter(r => r.discarded && !r.refused).length;
   out.push(`session ${session}: ${records.length} take files, ${lost} lost, ${thrown} thrown away` + (refused ? `, ${refused} refused (no movement)` : ''));
   out.push('references: ' + S.WORD_ORDER.map(w => `${w} ${re.refs[w] ? re.refs[w].poses.length + ' key poses (' + re.refs[w].hands.join('+') + ')' : 'none'}`).join(', '));
   const tuning = re.scored.filter(s => s.block === 'tuning').length;
   out.push(`tolerances: finger ${t.finger}, thumb ${t.thumb}, palm ${t.palmDeg} deg, place ${t.place} m; scale ${re.scale.toFixed(3)} ` +
            (scale !== null ? '(given)' : `(chosen from ${tuning} tuning takes)`) + (result ? `; the headset chose ${result.scale.toFixed(3)}` : ''));
   out.push('');
   out.push('  n  word block    ask      score  verdict   named');
   for (const r of sorted) {
      if (r.block === 'reference') { out.push(`${String(r.n).padStart(3)}  ${r.word.padEnd(4)} reference ${r.lost ? 'LOST' : r.refused ? 'refused (no movement)' : r.discarded ? 'thrown away' : (re.refs[r.word] ? re.refs[r.word].poses.length : '?') + ' key poses'}${r.fromSaved ? ' (saved)' : ''}`); continue; }
      const s = re.scored.find(x => x.n === r.n);
      const state = r.lost ? 'LOST' : r.refused ? 'refused' : r.discarded ? 'thrown away' : null;
      const verdict = state || (r.block === 'tuning' ? '' : (s.accepted ? 'accepted' : 'refused'));
      const named = s && r.ask !== 'right' ? `${S.namedText(s.named)}${s.namedRight ? '' : '  <- not what was asked'}` : '';
      out.push(`${String(r.n).padStart(3)}  ${r.word.padEnd(4)} ${r.block.padEnd(8)} ${r.ask.padEnd(8)} ${s ? f2(s.score).padStart(6) : '     -'}  ${verdict.padEnd(9)} ${named}`);
   }
   out.push('');
   out.push('scoring block, by word (right = accepted, wrong = refused; the pass needs 9 of 10 in both):');
   for (const row of re.table.rows) {
      const mine = re.scored.filter(s => s.block === 'scoring' && s.word === row.word);
      const rights = mine.filter(s => s.ask === 'right').map(s => s.score), kinds = {};
      for (const s of mine) if (s.ask !== 'right') kinds[s.ask] = Math.min(kinds[s.ask] === undefined ? Infinity : kinds[s.ask], s.score);
      out.push(`  ${row.word.padEnd(4)} right ${row.right.accepted}/${row.right.n}  wrong ${row.wrong.refused}/${row.wrong.n}  named ${row.wrong.named}/${row.wrong.n}  lost ${row.lost}  ${row.pass ? 'PASS' : 'FAIL'}` +
               `   | highest right ${f2(rights.length ? Math.max(...rights) : null)}; lowest wrong ` + Object.entries(kinds).map(([k, v]) => `${k} ${f2(v)}`).join(', '));
   }
   out.push(`  ${re.table.pass ? 'PASS' : 'FAIL'} (${re.table.lost} takes lost)`);
   const matches = result ? same(re.table, result) : null;
   if (matches !== null) out.push(matches ? 'the table matches the one the headset saved' : 'the table DIFFERS from the one the headset saved' + (scale !== null || tol ? ' (other tolerances or scale were asked for)' : ''));
   return { text: out.join('\n'), re, matches };
};

module.exports = { report, readSession, sessionsIn };

if (require.main === module) {
   (async () => {
      const args = process.argv.slice(2), opt = {}, pos = [];
      for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else pos.push(args[i]); }
      const dir = path.resolve(opt.dir || DEFAULT_DIR);
      const session = pos[0] || sessionsIn(dir).pop();
      if (!session) { console.error(`no take files in ${dir}`); process.exit(2); }
      const { records, result } = readSession(dir, session);
      const tol = {}, num = k => Number(opt[k]);
      if (opt.finger) tol.finger = num('finger');
      if (opt.thumb) tol.thumb = num('thumb');
      if (opt.palm) tol.palmDeg = num('palm');
      if (opt.place) tol.place = num('place');
      const r = await report(records, { result, tol: Object.keys(tol).length ? tol : null, scale: opt.scale ? num('scale') : null, session });
      console.log(r.text);
      if (r.matches === false && !opt.scale && !Object.keys(tol).length) process.exit(1);
   })().catch(err => { console.error(err); process.exit(2); });
}
