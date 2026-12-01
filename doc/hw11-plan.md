# HW11 "Walls as screens" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hands-and-head-only mixed reality scene for the author's room: align a virtual room to the real one, open text
windows on the walls in a "standard state", move, resize, fold into a ball, throw to another wall (flight and unfold), type from
a laptop keyboard and press big keys on the real wall; windows are saved and come back.

**Architecture:** One scene `js/scenes/walls.js` wires small modules under `js/scenes/walls/`. All math and state live in pure,
Clay-free modules (room, gestures, windows, throw, keys, store) tested in Node; one view module draws with Clay using pooled
nodes and canvas textures. Everything is computed in the room frame (section "Room frame" below); the room pose from the alignment
maps it into Clay's model frame.

**Tech Stack:** Clay/WebXR (`immersive-ar`, `local-floor`), `clay.handsWidget` joints, the class server (`server.send/sync/init`,
`server.set/get`); Node 18 tests via `tests/esm.cjs`; Playwright from `~/.cache/doorways-pw`.

**Spec:** `doc/hw11-design.md` (read it whole). Framework facts below come from the codebase survey; file:line references are
the places to copy patterns from.

## Global Constraints

- No controllers anywhere. "Gaze" is the head's forward ray (Quest 3S has no eye tracking). Head pose: the mid-eye matrix
  (`rails.js:175-178`); position `m[12..14]`, forward `-(m[8],m[9],m[10])`, metres, y up, floor y = 0.
- Hand joints come from `clay.handsWidget.getMatrix(hand, finger, joint)` (thumb tip = (0,4), index tip = (1,4), wrist = (0,0)),
  copied before use, multiplied by `clay.inverseRootMatrix`. Gestures are computed from joint positions, never from the widget's
  `pinch/fist` flags (they are one frame old and a fist reads as a pinch).
- The world must not move: the framework drags/rotates the world on a thumb–pinky pinch (`inputEvents.js:118-160`). The scene
  undoes it every frame (keep `worldCoords` at identity) and a test proves a pinky pinch leaves the room in place.
- At most 4 windows; about 20 drawn nodes in total; pooled nodes, nothing created per frame; hide with `node.ignore = true`, never
  `.opacity(0)` (it draws opaque; use `.0001`). At most 5 canvas textures (4 windows + the key strip), repainted only on change
  (reuse `js/scenes/rails/canvasQuad.js` and `js/scenes/rails/textures.js`).
- All tunable numbers live in `js/scenes/walls/config.js` as named constants (room size, FOV, timings, thresholds).
- Saved state: `server.set('wallsRoom', …)` → `wallsRoom.json` at the repo root, added to `.gitignore`; loaded with `server.get`.
- Plain-English comments; no new libraries. Subagents do not commit or run state-changing git.

## Room frame and data shapes (fixed — every task uses these)

- **Room frame:** corners C0 = (0,0,0), C1 = (L,0,0), C2 = (L,0,D), C3 = (0,0,D); L = `ROOM.length` (the anchor wall), D =
  `ROOM.depth`, H = `ROOM.height`. Wall 0 = C0→C1 (the anchor wall; C0 is its left corner as you face it from inside), wall 1 =
  C1→C2, wall 2 = C2→C3, wall 3 = C3→C0.
- **Wall:** `{ id, o: [x,0,z] (its left-bottom corner), u: unit vector along it (left→right seen from inside), n: unit inward
  normal, w, h }`. A point on a wall: `o + cu·u + cv·(0,1,0)`.
- **Room pose:** `{ yaw, tx, tz }`; model point = `rotY(yaw)·room point + (tx, 0, tz)`.
- **Window (saved):** `{ id, wall, cu, cv, w, h, text }` (cu, cv = centre in wall metres). Runtime adds `state`:
  `'open' | 'folding' | 'held' | 'flying' | 'unfolding'` and `anim`.
- **Save file:** `{ v: 1, windows: [Window], keys: { wall, cu, cv } }`.
- **Frame input** (what the view/hardware layer hands the pure modules each frame, in the room frame):
  `{ t (s), head: { o:[x,y,z], d:[x,y,z] } | null, hands: { left: Hand | null, right: Hand | null } }`, `Hand = { joints: [25 × [x,y,z]] }`
  in the widget's joint order (index `5·finger + joint`).

## Review Focus

1. Hands resting on a desk or typing on the laptop must not fire gestures → Task 2 tests a recorded-style "typing" sequence
   (fingers curled, thumb near index for short moments) and asserts no `pinchDown`/`fistDown`; Task 6 adds the 1 s typing guard.
2. A hand lost mid-gesture (tracking drop while pinching or holding the ball) → Task 2: a lost hand ends its gesture with an
   `…Up` event marked `lost: true`; Task 4: a ball held by a lost hand returns to its wall after `LOST_RETURN_S`.
3. A throw toward a corner, the ceiling, the floor or straight back → Task 4: the target is always a point on some wall with the
   window inside it.
4. A window larger than its wall, or dragged/resized past an edge → Task 3: every operation leaves it inside the wall with the
   margin.
5. A saved file from another room size, an old version, or broken JSON → Task 3: loading never throws; windows are clamped into
   the current walls; bad entries are dropped; more than 4 are cut to 4.

## File Structure

| File | Responsibility |
|---|---|
| `js/scenes/walls/config.js` | every constant: `ROOM` (placeholders until the author measures), `FOV_H_DEG = 96`, `STANDARD_FRACTION = 0.7`, `ASPECT = 16/10`, `MARGIN = 0.05`, `MAX_WINDOWS = 4`, timings, gesture thresholds |
| `js/scenes/walls/room.js` | walls from `ROOM`; ray–wall hits; two-corner and two-hand alignment; room↔model transforms |
| `js/scenes/walls/gestures.js` | per-hand pinch / fist / double pinch / both-hand pinch / wall touch from joints; hand velocity |
| `js/scenes/walls/windows.js` | the window list: standard state, create, restore, move, resize, clamp, serialize/load |
| `js/scenes/walls/throw.js` | fold / hold / throw target / flight curve / unfold timing |
| `js/scenes/walls/keys.js` | the wall-key strip layout and press logic; laptop key forwarding helpers |
| `js/scenes/walls/view.js` | all Clay drawing (room edges, windows, ball, cursor dot, key strip) with pooled nodes |
| `js/scenes/walls.js` | the scene: input adapter, align mode, gesture → action wiring, save/load, `window.wallsDebug` |
| `tests/walls.test.cjs`, `tests/walls-browser.test.cjs` | Node and Playwright tests |

**Commands.** Node: `source ~/.nvm/nvm.sh && nvm use 18 && node tests/walls.test.cjs` → `N walls checks passed.`
Browser (safety: `free -m` ≥ 3000 MB available first; one browser; start and kill the class server inside the same command, or use
a running one; `http://127.0.0.1:2026`; `timeout 400`; afterwards `pgrep -af chrom` and `pgrep -af "server/main.js"` show nothing
you started; kill exact PIDs only, never `pkill -f`): set up as `tests/rails-browser.test.cjs` does (fake relay routes, open the
scene by name), → `N walls browser checks passed.`

**Before Task 1 (the author):** commit or stash the edited `doc/hw10-talk.md` on `hw10`, then `git switch -c hw11` and
`git merge upstream/main` (the instructor's textEdit2, keyboard and gaze-hook changes).

---

### Task 1: Config, room geometry and alignment

**Files:** Create `js/scenes/walls/config.js`, `js/scenes/walls/room.js`, `tests/walls.test.cjs`.

**Interfaces — produces:**
- `config.js`: `ROOM = { length: 3.93, depth: 3.43, height: 2.65 }` (measured by the author; the anchor wall is a long wall) and the other
  constants named in the File Structure (gesture thresholds are added in Task 2).
- `room.js`: `walls(room = ROOM) -> Wall[4]`; `rayWallHit(ray:{o,d}, walls) -> { wall, cu, cv, dist, point } | null` (nearest
  forward hit inside a wall); `alignFromCorners(a:[x,y,z], b:[x,y,z], length) -> { pose, error }` (`a`, `b` in the model frame
  are C0 and C1; `error` = | |ab|_xz − length |); `nudge(pose, dMean:[dx,dz], dAngle) -> pose`;
  `toModel(pose, p) -> p`, `toRoom(pose, p) -> p`, `dirToRoom(pose, d) -> d`.

- [ ] **Step 1: Failing tests** — `walls: four walls with inward normals and the right sizes` (wall 0: `o=[0,0,0]`, `u=[1,0,0]`,
  `n=[0,0,1]`, `w=L`, `h=H`; walls 1–3 likewise around the rectangle); `rayWallHit: a ray from the room centre along -z hits wall 0
  at cu = L/2`; `rayWallHit: a ray above the ceiling or below the floor hits nothing`; `alignFromCorners: corners
  (1,0,2) and (1,0,2-L) give yaw +π/2 (cg.mRotateY convention, Ruling 1) and translation (1,·,2), error 0`; `alignFromCorners reports error 0.1 when |ab| = L−0.1`;
  `toRoom(toModel(p)) = p`; `nudge` turns about the mean point, not the origin.
- [ ] **Step 2: Run; fails** (modules missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run; passes.**
- [ ] **Step 5: Report** (the controller snapshots).

### Task 2: Gestures from joints

**Files:** Create `js/scenes/walls/gestures.js`; add thresholds to `config.js`; tests in `tests/walls.test.cjs`.

**Interfaces — produces:** `createGestures(cfg) -> { step(frame, walls) -> Event[], velocity(hand) -> [vx,vy,vz] }`.
Events: `{ type: 'pinchDown'|'pinchUp'|'doublePinch'|'fistDown'|'fistUp'|'bothPinchDown'|'bothPinchMove'|'bothPinchUp'|
'touchHover'|'touchPress'|'touchUp', hand?, at:[x,y,z]?, lost?, mean?, dMean?, span?, dAngle?, wall?, cu?, cv? }`.
Rules: pinch when thumb tip–index tip < `PINCH_ON = 0.02` m, released above `PINCH_OFF = 0.035`; fist when all four fingertips are
within `FIST_R = 0.08` m of the palm centre (mean of wrist and the four finger bases) — a fist suppresses pinch; double pinch = two
`pinchDown` on one hand within `DOUBLE_S = 0.45` s, each held < 0.3 s, the hand moving < 0.03 m; both-hand pinch while both pinch
(reports mean point, its change, span between hands and the change of their angle about y); wall touch on the index tip: signed
distance to the nearest wall plane `< TOUCH_HOVER = 0.05` hover, `< TOUCH_PRESS = 0.015` press (once), `> TOUCH_RELEASE = 0.03`
up; a lost hand ends its active gesture (`…Up` with `lost: true`); velocity = wrist motion over the last `VEL_WINDOW_S = 0.12` s.

- [ ] **Step 1: Failing tests** (synthetic joint sequences built by a small test helper `hand(pose)` with poses `open`, `pinch`,
  `fist`, `point`): a pinch gives one `pinchDown` and one `pinchUp`; two quick pinches give `doublePinch`; a slow second pinch
  does not; a fist gives `fistDown` and never a pinch; both hands pinching give `bothPinchDown`, `bothPinchMove` with the right
  `span` and `dAngle`, `bothPinchUp`; the index tip moving to a wall gives `touchHover` then one `touchPress`, staying gives no
  second press, leaving gives `touchUp`; a hand lost mid-pinch gives `pinchUp` with `lost: true`; **Review Focus 1:** a 3 s
  "typing" sequence (curled fingers, thumb passing within 0.03–0.05 m of the index, brief 50 ms dips under 0.02 m) gives no
  `pinchDown` and no `fistDown` (add a minimum hold `PINCH_MIN_S = 0.08` s to reject dips); `velocity` of a hand moving 1 m/s
  along x is ≈ [1,0,0].
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run; passes.**
- [ ] **Step 5: Report.**

### Task 3: Windows, the standard state, and saving

**Files:** Create `js/scenes/walls/windows.js`; tests in `tests/walls.test.cjs`.

**Interfaces — produces:**
- `standardRect(headPos, hit:{wall,cu,cv,dist}, walls, cfg) -> { wall, cu, cv, w, h }`: `w = 2·dist·tan(FOV_H_DEG·STANDARD_FRACTION/2)`,
  `h = w / ASPECT`, then fitted (below).
- `fit(rect, wall, cfg) -> rect`: shrink keeping the aspect if `w > wall.w − 2·MARGIN` or `h > wall.h − 2·MARGIN`; shift the
  centre so the rect lies inside the wall with the margin.
- `createWindows(cfg) -> { list(), byId(id), create(rect, text='') -> Window | null (null at MAX_WINDOWS), restore(id, rect),
  move(id, dcu, dcv), resize(id, factor), remove(id), setText(id, text), toJSON() -> SaveFile, load(json, walls) }`.

- [ ] **Step 1: Failing tests** — `standardRect` at 1 m and 2 m gives widths ≈ 1.33 m and 2.66 m (67.2°), aspect 16:10, centred on
  the hit when it fits; on a wall 2.0 m wide at 2 m it shrinks to fit with the 5 cm margin, aspect kept; a hit 0.2 m from a wall
  edge moves the centre inward; `create` returns null for a fifth window; `move`/`resize` past an edge stay inside (**Review Focus
  4**); `toJSON` → `load` round-trips; **Review Focus 5:** `load` of broken JSON text, `{v:2}`, entries with bad numbers, a
  window 5 m wide from a bigger room, and six windows never throws, drops the bad entries, fits the rest into the current walls
  and keeps four.
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run; passes.**
- [ ] **Step 5: Report.**

### Task 4: Fold, hold, throw, fly, unfold

**Files:** Create `js/scenes/walls/throw.js`; add `FOLD_S = 0.4`, `FLY_S = 0.6`, `UNFOLD_S = 0.5`, `THROW_MIN_SPEED = 0.6`,
`THROW_HEAD_BLEND = 0.4`, `ARC = 0.15`, `LOST_RETURN_S = 1.0` to `config.js`; tests in `tests/walls.test.cjs`.

**Interfaces — produces:**
- `throwTarget(handPos, velocity, headDir, walls, size:{w,h}, cfg) -> { wall, cu, cv } | null`: `null` when speed <
  `THROW_MIN_SPEED`; otherwise direction = normalize((1−b)·v̂ + b·headDir); hit with `rayWallHit`; a direction with no hit
  (up, down) is flattened to horizontal first; the result is fitted so a window of `size` lies inside the wall.
- `flightPoint(from, to, s, cfg) -> [x,y,z]` for s ∈ [0,1]: a quadratic curve with control point = midpoint + (0, ARC·|to−from|, 0).
- `createTosser(cfg) -> { fold(win, now), hold(win, handPos), release(win, target|null, now), lost(win, now), step(now) ->
  updates }`, driving `win.state` through `folding → held → flying → unfolding → open`, or back to its old wall when the target is
  null or the hand is lost for `LOST_RETURN_S`. `anim` carries `s` (0..1) and the ball position for the view.

- [ ] **Step 1: Failing tests** — a fast throw toward wall 1 lands on wall 1; a slow one returns `null`; **Review Focus 3:** throws
  at a corner, straight up, straight down and straight back (behind the head) all land on some wall with the window inside it;
  `flightPoint(…,0)=from`, `(…,1)=to`, the midpoint is higher than the straight line; the tosser's states and durations follow the
  constants; a released-null throw flies home; **Review Focus 2:** a held ball whose hand is lost returns after `LOST_RETURN_S`.
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run; passes.**
- [ ] **Step 5: Report.**

### Task 5: The scene and its view

**Files:** Create `js/scenes/walls/view.js`, `js/scenes/walls.js`; modify `js/scenes/scenes.js` (register
`{ name: "walls", path: "./walls.js", public: true }`) and `.gitignore` (`wallsRoom.json`); create `tests/walls-browser.test.cjs`.

**Interfaces:**
- Consumes Tasks 1–4.
- Produces `window.wallsDebug = { feed(frameInput) | null, state() -> { mode:'align'|'use', pose, windows, selected, worldCoords } }`:
  when `feed` is set, the scene uses it instead of the hardware (the browser test's way in).
- Scene flow (spec 4.1–4.4, 4.7): start in **align mode** (walls bright; window gestures off); the left then the right corner of the
  anchor wall are taken from the index tip on each `pinchDown` of the *other* hand; then both-hand pinch nudges the pose; a
  `doublePinch` ends align mode (walls faint). Holding both fists for `REALIGN_S = 1.0` s re-enters it. In **use mode**: the head
  ray's hit drives the cursor dot and selection; `doublePinch` on an empty wall → create in the standard state, on a window →
  restore it to the standard state at the current hit; `pinchDown` on a window → drag (hand motion projected onto the wall, gain
  `DRAG_GAIN = 2.5`); `bothPinch` on a window → resize by the span ratio; `fistDown` on a window → fold to that hand; `fistUp` →
  throw (Task 4). Save with `server.set('wallsRoom', …)` 1 s after the last change; load with `server.get` at start (applied after
  alignment, in room coordinates).
- View: room edges as one line mesh; four faint wall squares; up to 4 window quads, each a `canvasQuad` (text drawn as a fixed
  grid, 50 × 25 characters, scaled with the window) and a sphere sharing the canvas texture for the ball; the cursor dot; pooled
  nodes only.

- [ ] **Step 1: Failing browser tests** (laptop page, `wallsDebug.feed`): the scene opens in align mode; feeding the two corner
  touches and a double pinch puts it in use mode with the expected pose; a double pinch at an empty wall point creates a window
  whose size matches `standardRect`; a pinch-drag moves it; a fist then a fast flick toward another wall moves it there through
  `folding/held/flying/unfolding` to `open`; a reload restores the window from `wallsRoom.json` (route `/set` and the GET as
  `rails-browser.test.cjs` does); every gesture event and every action is written to the server log (as `rails/report.js` did),
  so thresholds can be tuned from the author's sessions; **constraint:** a thumb–pinky pinch fed through the framework path leaves `worldCoords` at
  identity; drawn node count ≤ 20 with 4 windows; no console errors.
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both suites; pass.**
- [ ] **Step 5: Report.**

### Task 6: The keyboard: laptop keys (A) and wall keys (B)

**Files:** Create `js/scenes/walls/keys.js`; modify `js/scenes/walls.js`, `view.js` (the key strip); tests in both test files.

**Interfaces — produces:**
- Laptop side (the scene on a non-XR page): a capture-phase `keydown` listener (skip form fields; never use the inline viewer's
  Space+K mode, which has a known stuck-Space bug) that sends `{ key }` on channel `wallsKbd` with `server.send`.
- Headset side: `server.init('wallsKbd', {}, { accumulate: true })` and `server.sync` each frame, skipping its own messages;
  printable keys, `Enter`, `Backspace`, `ArrowLeft`, `ArrowRight`, `Space` edit the selected window (the head-ray window, else the
  last selected). Any key starts a typing guard: window gestures are ignored for `TYPING_GUARD_S = 1.0` s (**Review Focus 1**).
- `keyStrip(cfg) -> { layout(wall, cu, cv) -> Key[], press(touchEvent) -> keyName | null }`: six keys (Enter, Backspace, Space,
  ←, →, Close), each `KEY_SIZE = 0.06` m square with 0.015 m gaps, at the saved place (default: anchor wall, centred, 1.1 m high);
  an index-tip touch-and-hold of `MOVE_STRIP_S = 1.0` s on an empty wall spot moves the strip there; Close removes the selected
  window.

- [ ] **Step 1: Failing tests** — Node: key layout sizes and gaps; a `touchPress` inside a key returns its name, outside returns
  null; Browser: two pages through the real class server (laptop page and `?wallsRole=headset` page with `wallsDebug.feed`) — keys
  typed on the laptop page appear in the selected window on the headset page in order; a fed wall touch on "Backspace" deletes one
  character; gestures fed within 1 s of a key are ignored.
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both suites; pass.**
- [ ] **Step 5: Report.**
