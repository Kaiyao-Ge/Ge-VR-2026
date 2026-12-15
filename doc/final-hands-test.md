# The judging test (throwaway spike, 2026-12-12)

**Question:** on a Quest 3S, can three simple measures (fingers, palm, place) tell a movement done right from one done wrong?
If not, hands that wait and correct cannot be built (`doc/final-hands-design.md`).

**Pass:** for each of the three words, at least 9 of 10 right attempts accepted and at least 9 of 10 wrong attempts refused, on
attempts that were not used for tuning. The same person makes the reference and the attempts, which is the easiest case: a pass
means "worth going on", not "proved".

Keep it small: this is code to throw away. No interface beyond one text panel and the replayed hands.

## The words
| Word | Right | Hands |
|---|---|---|
| WANT | palms up, hands open in front of you; pull them towards you while the fingers curl into claws | both |
| YES | a fist at chest height, palm forward; nod it at the wrist, twice | one |
| PLAY | thumb and little finger out, the other fingers folded, palms towards you; twist the wrists out and back, twice | both |

The first pose is held before GO and the last pose until STOP, so a take has no approach or retreat in it.

Wrong attempts (the panel says exactly what to do wrong, and to do the rest right):
| Word | finger a | finger b | palm | place a | place b |
|---|---|---|---|---|---|
| WANT | fingers stay straight | the right hand does not curl | palms down | 25 cm to your right | 25 cm higher |
| YES | little finger out | open flat hand | palm towards you | 25 cm to the side | 25 cm lower |
| PLAY | little fingers folded too | index fingers out too | palms away from you | 25 cm to your right | 25 cm higher |

## The session (about 15 minutes, at the author's pace)
1. **Reference:** one take of each word. It is replayed as life-size blue hands, placed from the current head position, and
   loops until the author answers: a double pinch keeps it, both fists redo it. A reference in which the hands hardly moved
   (fewer than 2 key poses after merging) is not offered: the panel says "No movement seen" and it is taken again.
2. **Tuning:** for each word 3 right and 3 wrong (finger a, palm, place a). The panel shows the result after each. Then one
   number, the common scale of all tolerances, is chosen from these 18 takes and frozen.
3. **Scoring:** for each word 10 right and 10 wrong (finger a 2, finger b 2, palm 3, place a 2, place b 1), in shuffled order. The
   panel does not show whether a take was accepted, so that the author does not adjust to it.
4. **Result:** a table per word (right accepted, wrong refused, the kind of mistake named correctly), PASS or FAIL, takes lost.

**Nothing moves on by itself** (the first run in the headset, 2026-12-13, failed because the panel did: 8.8 s per take, too
fast to read, and two references were recorded with still hands). Each take:
1. **Ready screen.** The word, big; then one line in large type: "Do it right", or for a wrong take only what is different
   ("Palms DOWN", in orange), with "rest as usual" under it. At the foot: "Double pinch: GO". It waits as long as it takes.
   When the last take can be redone, also "Both fists up 1 s: redo the last". The first ready screen of each word, after its
   reference, loops the reference as blue hands with the word's one-line description, so that the author sees the sign again.
2. **Countdown, 3 s:** 3, 2, 1, "get into the first pose", with the blue hands frozen in the reference's first pose, life-size, at
   the place the reference had relative to the head now. (For a wrong take too: the author changes only what was asked.)
3. **GO, 3 s:** a bar that empties shows the time left. No blue hands.
4. **STOP** for 0.8 s, then the next ready screen.

If the hands the word needs are not tracked at the end of the countdown, it waits on the countdown ("Show both hands") and
starts it again once they are. A double pinch starts the session. **Redo:** both hands in strict fists, raised in front of the
face, held 1 s (the HW11 realign gesture, `js/scenes/walls/config.js` REALIGN_*), listened to on the ready screen and in the
replay only. Text: at most 4 short lines under the heading, at least 60 px type on the 1024 px canvas.

A take in which a needed hand was tracked in under 70% of the frames is "lost": it is counted, not judged, and repeated.

## The judge (`js/scenes/handtest/judge.js`, pure)
- **The body frame** is fixed at GO: the origin is the head position, the axes follow the heading of the head (yaw only). All
  joints are stored in it.
- **Joints:** 25 per hand, number = 5 * finger + joint, as in `js/scenes/walls/gestures.js` (0 wrist; tips 4, 9, 14, 19, 24;
  knuckles 6, 11, 16, 21).
- **Fingers:** for index to little finger, the sum of the angles between successive bones from the metacarpal to the tip, divided
  by 240 degrees and clamped to 0..1. For the thumb, the distance from its tip to the little finger's knuckle (21) divided by the
  palm width (6 to 21). Error = absolute difference, over `FINGER_TOL` 0.3 and `THUMB_TOL` 0.4; the largest of the five counts.
- **Palm:** two unit vectors, the palm normal (out of the palm, for either hand) and the direction from the wrist to the middle
  knuckle. Error = the larger of the two angles between reference and attempt, over `PALM_TOL_DEG` 35.
- **Place:** the distance between the wrists in the body frame, over `PLACE_TOL` 0.12 m.
- **Error of a frame against a key pose** = the largest of the three, over all needed hands. Infinite if a needed hand is missing.
- **Key poses of a reference:** its first and last frames, and between them the moments where the hands almost stop or turn back
  (local minima of the speed of the measures, smoothed over about 0.15 s, clearly lower than the peaks on both sides, at least
  0.25 s apart). Neighbouring key poses closer than 0.5 in error are merged. At most 8.
- **Score of an attempt:** the smallest scale at which the key poses are all met, in order, at increasing times. With e(i, t) the
  error of frame t against key pose i: best(i, t) = max(e(i, t), min over t' < t of best(i-1, t')); the score is the smallest
  best(last, t). An attempt is accepted when score <= the frozen scale.
- **The named mistake:** follow the best path back to the key pose with the largest error and say which measure, hand and finger
  caused it.
- **The scale** from tuning: the middle between the highest right score and the lowest wrong one when they are apart, otherwise the
  value with the fewest mistakes; kept within 0.5 to 2.

A one-handed word uses the hand whose wrist is higher in the reference, and attempts are judged on that same hand.

## Files
- `js/scenes/handtest/judge.js`, pure: measures, key poses, score, scale.
- `js/scenes/handtest/session.js`, pure: the state machine. `step({ t, head: { o, d } | null, hands: { left, right } })`, a hand
  being `{ joints: [25 x [x, y, z]] }` or null (the frame format of `js/scenes/walls.js`), returns what to show and what to save. No
  clock of its own, no `Math.random` (the shuffle takes a seed).
- `js/scenes/handtest.js`, the shell: hardware, panel, replayed hands, saving. Registered as `handtest` in `js/scenes/scenes.js`.
- `tests/handtest.test.cjs` (Node) and `tests/handtest-browser.test.cjs` (one smoke test).
- `tests/handtest-report.cjs`: recomputes the table and lists every score from the saved takes of a session, so that tolerances can
  be examined later without wearing the headset again.

## Saving
`server.set` with keys under `runs/handtest/` (ignored by git; the folder exists). One file per take, because the server refuses
fields over 2 MB: `runs/handtest/<session>-<nnn>`, joints as whole millimetres in the body frame at 30 frames a second, with the word,
block, what was asked (right, or the kind of mistake), lost or not, score, the named mistake. The references also go to
`runs/handtest/refs`, and the table to `runs/handtest/<session>-result`. With `?handtestRef=saved` the session starts from the saved
references and skips step 1, so that another person can be tested against the author's.
