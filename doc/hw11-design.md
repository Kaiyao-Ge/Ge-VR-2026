# HW11: walls as screens — design

## 1. Intent

The assignment: decorate a physical room with virtual objects you can interact with in useful or interesting ways; start by
measuring the room and fitting four transparent squares to its walls, then superimpose the virtual and physical rooms.

The author's idea: in their own room, any wall becomes a virtual display, with a keyboard to type into it. Everything is done
with the two hands and the head — no controllers at all. The interactions should be fun as well as useful: a window folds into a
ball you can grab and throw to another wall, where it flies, lands and unfolds. It must run simply and lightly on a
Meta Quest 3S in the existing Clay/WebXR framework.

Success: in the author's room, they align the virtual room to the real one with their hands, open windows on the walls, move,
resize, fold, throw and type, and everything stays put on the real walls.

## 2. Hardware and framework facts that shape the design

- **No eye tracking on Quest 3S.** "Gaze" means the head's forward ray. A small dot at the centre of the view shows where it hits;
  that is what is selected. (The `gaze-tracking` feature the framework now requests gives no eye data on a 3S.)
- **Hand tracking loses fast motion.** A throw cannot rely on physics from the release frame; it must succeed with a gentle flick.
- **Hand tracking and alignment each carry about 1 cm of error**, so anything touched on a real wall must be big (≥ 4 cm keys).
- **Field of view** of the Quest 3S is about 96° horizontal × 90° vertical.
- **The GPU is the limit on the head** (seen in HW9): few draw calls, textures uploaded only when their content changes.
- **The framework already has**: an `immersive-ar` session on `local-floor` (the floor height is right; only the horizontal
  position and the yaw of the room need aligning); `clay.handsWidget` with 25 joints per hand and `pinch`, `fist`, `point`
  flags; keyboard events from a laptop to the headset (`kbdEvents.js`, and the instructor's new `textEdit2.js`, a multi-window text
  editor typed from a computer, whose to-do list includes "wrap windows around me").
- **The local-floor origin changes every session**, so the alignment is redone each time (it takes seconds; see 4.1).

## 3. Goals, non-goals, anti-goals

- **Goals:** hands-and-head only; walls as screens; the standard state (4.3); move, resize, fold, throw, fly, unfold; type with a
  real keyboard and press big keys on the real wall; alignment by touching two corners; light enough to stay smooth.
- **Non-goals:** controllers; eye tracking; physics simulation; showing a computer's screen (screen streaming); saving the
  alignment across sessions (it is redone each time); more than one user.
- **Anti-goals (a failure even if it works):** windows that float off the wall or drift; gestures that fire by accident while the
  hands rest or type; a throw that misses and loses the window; text too small to read in the standard state.

## 4. The design (decided with the author)

### 4.1 The room and its alignment
- The room is four walls (transparent squares, floor to ceiling, from the author's measurements: length, width, height) plus the
  floor. Edges are drawn as clear lines so that matching corners and skirting lines show a good fit in passthrough.
- **Coarse alignment:** touch two real corners with the index fingertip (anywhere up the vertical corner edge) and pinch with the
  other hand to confirm each one. The two points give the room's yaw and position.
- **Fine alignment:** pinch with both hands and move them: the room slides with the mean hand motion and turns with the change of
  the line between the hands. Release to finish.
- **Align mode (my call):** the scene starts in align mode — walls drawn bright, window gestures off, so no pinch is taken for
  "move" or "create". The two corners touched are the two corners of one chosen wall (the "anchor wall", see section 7), left
  corner first as you face it. A double pinch ends align mode; the walls fade to faint lines. Both fists raised in front of the face for 1.5 s re-enter
  align mode at any time (after tracking drift or a recentre). Windows are stored in room coordinates, so they move with the room
  while it is being aligned.

### 4.2 Gestures (hands and head only)
| Action | Gesture |
|---|---|
| Select | the head ray's dot on a window; the window highlights |
| Create, or restore to standard | **double pinch** (two quick pinches): on an empty wall it creates a window there in the standard state; on a window it brings that window back to the standard state |
| Move | single pinch and hold on a window, move the hand; the window slides along its wall; release |
| Resize | pinch with both hands on a window, pull apart or together; the window stays inside its wall |
| Fold into a ball | make a fist while looking at a window: it crumples into a ball (≈ 0.4 s) that flies into the fist |
| Throw | holding the ball, flick and open the hand: it flies with simple physics (4.4) and unfolds on the wall it hits (≈ 0.5 s); into the bin, it is deleted (4.9) |
| Type (A) | the laptop keyboard types into the selected window |
| Wall keys (B) | touch big keys on the real wall with the index fingertip |
| Align the room | 4.1 |

### 4.3 The standard state
A window in the standard state is centred where the head ray hits the wall and spans about 70 % of the horizontal field of view
(≈ 67°), with a fixed aspect ratio (16:10). Its world size is `2 · d · tan(33.5°)` wide, d being the distance from the head to the
hit point, so the same window is small on a near wall and large on a far one. It is kept inside its wall (a 5 cm margin); if it
would not fit, it shrinks, keeping its aspect, and its centre shifts to stay on the wall. Once created, a window follows only the
gestures; the double pinch on it brings it back to the standard state wherever the head now points on its wall. (To bring a
window to another wall, fold and throw it, then double-pinch it.)

### 4.4 Fold, throw, fly, unfold (the throw revised after the first headset sessions: the author's decision)
- **Fold:** the window's quad shrinks towards its centre and fades while a sphere carrying the same texture grows; the ball then
  moves to the fist.
- **Throw, with simple physics, in any direction:** at release the ball takes the hand's velocity over its last ≈ 0.1 s, scaled by
  ≈ 2 (a gentle flick must cross the room; the author's logged flicks were 1–3 m/s), its direction turned ≈ 20 % towards the head ray (a light aim help; the speed is
  kept). It then flies under a light gravity (≈ 3 m/s², lighter than real for the same reason). A hand lost during a fast flick
  throws with its last velocity.
- **What the ball meets:** a wall: it unfolds there, centred on the hit. The ceiling: it bounces down. The floor: it bounces once or
  twice and comes to rest; after ≈ 1.5 s at rest it flies home. The bin (4.9): the window is deleted. A flight that lasts
  longer than ≈ 4 s also ends at home. A release during the typing guard sends the ball home (Ruling 9).
- **Flying home** (from a rest, a slow loss or a guarded release) keeps the guided curve of the first version, faster (≈ 0.4 s), so
  a throw never loses a window.
- **Unfold:** the sphere flattens onto the wall and the quad grows from the landing point to the window's size (its previous size,
  kept inside the new wall).

### 4.5 The keyboard: A and B together
- **A, the laptop keyboard:** key events from the laptop (the framework's existing channel) go to the selected window — the one
  the head ray is on, or the last one selected. Long text is typed here.
- **B, keys on the real wall:** a small strip of big keys (Enter, Backspace, Space, ←, →, Close) on a wall. A key highlights when
  the fingertip is within 5 cm of the wall over it, and presses when the fingertip reaches the wall plane (within 2.8 cm, since the tip joint sits ~1 cm inside the skin; moving
  towards it); one press per touch.

### 4.6 Who owns what (my call)
The headset owns all window state (positions, sizes, text, which window is selected). The laptop runs the same scene as a second
client and only forwards its key presses to the headset through the class server, as the HW9 link did. The instructor's
`textEdit2.js` shared global (which the master overwrites every 3 s) is not used for state; only its text-drawing ideas are.

### 4.7 Saved windows (the author's decision)
Windows are saved: their wall, position and size on the wall (in room coordinates) and their text. After the next session's
alignment they come back on the same walls, so the room stays decorated. The headset saves through the class server
(`server.set` / `server.get`, a JSON file at the server's root, kept out of git) a moment after any change, and loads it when the
scene starts.

### 4.8 What a window shows
Text, as in `textEdit2.js`: a fixed grid of characters drawn on one canvas, scaled with the window so that text keeps the same
angular size in the standard state. (Real browser content was weighed after the first headset sessions; the author left it out
of this homework.)

### 4.9 The bin and undo (the author's decision)
- A virtual 3D bin stands on the floor: an open cylinder ≈ 30 cm across and ≈ 40 cm high, at a fixed spot of the room frame
  (my call: 0.4 m out from both walls at the right end of the anchor wall; one config value).
- A ball that drops in through its opening is swallowed and its window deleted. A ball that hits its side bounces off.
- **Undo:** the bin keeps the last deleted window, saved with the room. A double pinch with the head ray on the bin sends that
  window flying back to its place (its wall, position and size) and empties the bin. An empty bin refuses (a red flash), as does a
  room that already holds 4 windows. The bin shows when it holds a window.

### 4.10 More kinds of objects, one hand language (the author's decision)
To decorate the room with more than text, a window has a kind; every kind folds, flies, lands, goes into the bin, comes back by
undo and is saved like any window (still at most 4, one canvas each).
- **Text:** as in 4.8. Double-pinching an empty wall still makes one.
- **Board:** a whiteboard. The index fingertip touching the real wall inside it draws; the wall key Backspace removes the last stroke.
- **Clock:** an analog clock with the time. A short pinch on it starts a 25-minute focus timer (a countdown with an emptying ring);
  another stops it.
- **Photo:** a framed picture of the author's own (`js/scenes/walls/photos/`).
- **The shelf:** three balls (board, clock, photo) on a small shelf on the anchor wall above the wall keys (my call). Closing a fist
  at a ball takes a new object of that kind as a ball in the hand, to throw onto any wall.

## 5. Approaches considered

| | Approach | Trade-off | Picked |
|---|---|---|---|
| Throw | Physics from the release velocity | Realistic, but misses walls when tracking drops a fast hand | no |
| Throw | A guided curve to the wall picked from the hand's motion and the head ray | Always lands; tunable feel; a few lines of math | first version |
| Throw | Simple physics (scaled release velocity, light gravity, a light aim help, bounces), the guided curve only for flying home | Any direction, and a bin to throw into; a lost hand throws with its last velocity; a miss rests on the floor and goes home | **yes** (after the headset tests) |
| Pointing | A hand ray (wrist to index) | Familiar from Quest menus; jittery at walls 2–3 m away | no |
| Pointing | The head ray, with the hands doing the action | Steady; frees the hands; matches "look and pinch" | **yes** |
| Keyboard | Laptop keyboard only | Best typing, no wall interaction | part |
| Keyboard | A virtual QWERTY on the wall | Fun, but tiring and error-prone at 1 cm accuracy | no |
| Keyboard | A + a few big wall keys (B) | Real typing plus a tangible wall | **yes** |

## 6. Constraints for the build

- The existing framework only (Clay, `clay.handsWidget`, the keyboard channel); no new libraries.
- One scene file plus a few small modules (room and alignment; gestures; windows and their states; animation; wall keys).
- The pure math (wall planes and ray hits, two-corner alignment, the standard-state size, throw target selection, the gesture
  state machine with hysteresis and debounce) lives in functions testable in Node, as in earlier homework.
- About 20 drawn objects at most; one canvas texture per window, uploaded only when its text changes; the ball reuses it.
  **At most 4 windows** (my call; texture slots and draw calls); the room edges and the wall-key strip are one mesh each.
- **Tuning on the device (my call):** every gesture threshold is a named constant in one place, and the headset logs gesture events
  (start, end, kind, values) to the server log, as HW9 did, so thresholds are tuned from the author's test sessions. Known traps:
  the framework's `fist` is not updated while `pinch` is set, and a fist often reads as a pinch (thumb on index); the gesture
  layer resolves fist before pinch from the joint bends itself.
- **Throw targets:** the four walls and the bin (4.4, 4.9); the ceiling and the floor only bounce the ball.
- A new branch `hw11` from `hw10`, with the instructor's latest upstream changes merged in first.

## 7. Inputs still needed from the author

- The room: 3.93 m × 3.43 m × 2.65 m (measured by the author). The anchor wall is a long wall (3.93 m) unless the author asks to swap.

## 8. Left to the builder

Colours and styling; exact timings and easing within the stated durations; the debounce and hysteresis thresholds (tuned so that
resting or typing hands never trigger a gesture); the curve height of a throw; the wall-key strip's exact placement method.
