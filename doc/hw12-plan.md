# HW12 page: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three looping wireframe-3D figures for the one-page description of three final-project candidates.

**Architecture:**
- `hw12/index.html` (the copy) and `hw12/style.css` (the look) are written by the controller.
- `hw12/wire.js` is a small shared drawing layer: perspective projection, canvas lines, dots and labels, orbit by drag, and
  the animation loop.
- Each figure is one classic script that registers a `setup` function returning `draw(t)`.

**Tech Stack:** plain JavaScript (classic scripts, no modules, no libraries); Canvas 2D; Playwright for one browser test.

**Spec:** `doc/hw12-design.md` (read it first; the figures' loops are described there).

## Global Constraints
- The page opens by `file://` (double-click); classic scripts only; no libraries; no WebGL.
- Colours come only from the CSS variables in `hw12/style.css`: `--ink`, `--blue`, `--red`, `--faint`. No literal colours in
  the JS.
- The style is thin lines and dots only. Default line width 1.5 CSS px. No fills except small dots, no shading, no gradients.
- Labels use the page's font (Helvetica, Arial, sans-serif), 12–13 CSS px.
- Do not edit `hw12/index.html` text or `hw12/style.css` (the controller owns them). A task may add `<script>` tags to the head.
- Comments in English; people are "the author", "the learner" or they/them.
- The author commits; the subagents make no commits and no state-changing git commands.

## Review Focus
1. A canvas whose CSS size is 0 when it mounts (hidden, narrow layout): it must not throw, and it must draw once it has a size.
2. A high-DPI screen (devicePixelRatio 2): the lines stay crisp, at the same CSS width.
3. A drag that leaves the canvas, or a touch drag: the orbit keeps working and the page does not scroll while dragging.
4. Reduced motion: one still frame that shows the loop's key moment, not a blank or a mid-motion blur.
5. A figure that throws: its canvas gets `data-error`, and the others still run.

---

### Task 1: the drawing layer, the Bezel figure, the browser test

**Files:**
- Create: `hw12/wire.js`, `hw12/fig-bezel.js`, `tests/hw12-browser.test.cjs`

**Interfaces (produced):**
- `globalThis.HW12.register(name: string, setup: (fig) => { draw(t: number): void, still?: number })`
  - `name` matches `canvas.fig[data-fig="<name>"]`.
  - `setup` runs once at mount.
  - `draw(t)` is called every frame with t in seconds since the mount.
  - `still` is the t used for the reduced-motion frame (default 0).
- The `fig` drawing API, in world units (metres, y up):
  - `fig.view({ target: [x,y,z], yaw: deg, pitch: deg, dist: m, fov: deg })` sets the default camera. Call it in setup; a drag
    changes yaw and pitch, and a double-click restores the default.
  - `fig.line(a, b, style?)`; `fig.path(points, style?, closed = false)`; `fig.dot(p, style?)` (style.r in px, default 3);
    `fig.text(p, str, style?)` (a screen-aligned label; style.dx and style.dy in px; style.align as in canvas).
  - `style = { c: 'ink' | 'blue' | 'red' | 'faint' (default 'ink'), w: px (default 1.5), dash: bool, a: 0..1 (alpha) }`.
- `HW12.mountAll()` runs on DOMContentLoaded. `HW12.stats[name] = { frames, error }` is kept for the test.
- `canvas.dataset.error` holds the message if setup or draw throws (the figure stops; the others go on).

- [ ] **Step 1: Write the browser test `tests/hw12-browser.test.cjs`.** Open `hw12/index.html` by file:// with Playwright
  Chromium at 1280×900, the same harness style as `tests/hw10-browser.test.cjs` (its top lines show the run command). Checks:
  - The h1 text is `Three candidates for a final project`.
  - The h2 texts, in order: `1. Past the Bezel`, `2. Cue`, `3. Hand over Hand`.
  - For each name in `FIGURES = ['bezel']` (Task 2 adds `'cue'` and `'hands'`):
    - The canvas has no `data-error`.
    - After 1 s, more than 400 pixels differ from the page background.
    - Two snapshots 1.5 s apart differ (it animates).
    - A mouse drag of 120 px across it changes its pixels.
  - With `reducedMotion: 'reduce'`, each figure is non-blank, and two snapshots 1 s apart are identical.
  - At 375×800: `document.documentElement.scrollWidth <= 375`, and every figure is non-blank.
  - No `pageerror` and no console errors during the run.
  - Review Focus 1: hide a figure's canvas (`display: none`) before load with an init script, show it after 1 s. It must not
    throw, and within 1 s it must be non-blank.
  - Review Focus 5: register a figure `boom` whose draw throws, on an extra `<canvas class="fig" data-fig="boom">` injected by an
    init script. Its canvas gets `data-error`, and `bezel` still animates.
  - Review Focus 2: at deviceScaleFactor 2, the canvas's backing width is twice its CSS width.
  - Save screenshots `hw12-page.png` (full page) and `hw12-bezel.png` (the canvas only) to the scratchpad path given by the
    controller.
- [ ] **Step 2: Run it; it fails** (wire.js is missing).
- [ ] **Step 3: Implement `hw12/wire.js`** to the interface above.
  - The projection: a look-at view matrix from yaw, pitch and dist around the target; a perspective with fov; lines clipped
    at the near plane.
  - Size the canvas from its CSS box × devicePixelRatio on mount and on resize.
  - Pointer events with capture for the orbit; pitch clamped to ±80°.
  - Pause with IntersectionObserver and on `visibilitychange`.
  - Reduced motion: `matchMedia('(prefers-reduced-motion: reduce)')` → draw once at `still`.
- [ ] **Step 4: Implement `hw12/fig-bezel.js`**, figure 1 as `doc/hw12-design.md` describes. Loop about 8 s:
  - The window starts centred on the real screen.
  - The cursor arrow drags it right until it sits on the virtual screen; it pauses about 1.5 s, then comes back.
  - The real screen's outline and the laptop are `ink`. The virtual screen's outline is `blue` and dashed.
  - The window's part on the real screen is `ink`, its part past the bezel is `blue`: split the rectangle at the screen edge.
  - Two small labels: `real screen` and `virtual, same plane`.
  - The camera looks from the front left, a little above, so the shared plane reads clearly.
  - `still` = the moment the window straddles the bezel.
- [ ] **Step 5: Run the test; it passes.** Then check that no `chrom` process of the run is left (exact PIDs; never `pkill -f`).

### Task 2: the Cue and Hands figures

**Files:**
- Create: `hw12/fig-cue.js`, `hw12/fig-hands.js`
- Modify: `hw12/index.html` (only the two `<script defer>` tags after `fig-bezel.js`), `tests/hw12-browser.test.cjs`
  (`FIGURES = ['bezel', 'cue', 'hands']`, and the screenshots `hw12-cue.png`, `hw12-hands.png`)

**Interfaces (consumed):** `HW12.register` and the `fig` API from Task 1.

- [ ] **Step 1:** Extend `FIGURES` in the test; run it; it fails for `cue` and `hands`.
- [ ] **Step 2: Implement `hw12/fig-cue.js`** as the design describes. Loop about 10 s.
  - A label `8:00` at the top.
  - Each pin is a small dot above its object, `faint`. The rule is pure and drawn every frame: the angle between the head's
    facing direction and the object is ≤ 15°, the distance is < 1.5 m, and the object is due. Then the pin turns `blue` and
    its label shows (`umbrella`).
  - The pills (`pills, 21:00`) stay `faint` while the person passes facing them.
  - At the door the hand dot touches the umbrella; the label becomes `umbrella ✓`, and the pin fades over 1 s.
  - `still` = the moment the umbrella's pin is lit.
- [ ] **Step 3: Implement `hw12/fig-hands.js`** as the design describes. Loop: 4 steps of about 2.5 s.
  - A stick hand: a wrist, a palm polygon, and five fingers of three segments each.
  - The blue hand taps button k (the index tip dips onto it and lifts) until the black hand's index tip reaches button k.
    Then button k shows `✓` and the blue hand moves to k + 1.
  - The black hand eases in with a lag.
  - A label `step k of 4`.
  - `still` = the black hand nearly at button 2 while the blue hand taps it.
- [ ] **Step 4: Run the test; it passes.** Then check that no `chrom` process of the run is left.
