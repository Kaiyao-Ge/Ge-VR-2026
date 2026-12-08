# HW12: three final-project candidates, one page (short design)

## Intent
The assignment: describe three candidate final projects (text, images, video) built on the course software; next week's class
narrows them to one. The candidates are fixed in `doc/final-candidates.md`: **Past the Bezel**, **Cue**, **Hand over Hand**. The
reader is Professor Perlin and the class; success is a reader who understands each candidate's core loop in seconds and can
compare the three.

## Decided with the author
- **One page in Perlin's lecture-note style** (the author's reference photo of his "Bsplines" notes). White page, black
  Helvetica/Arial text, a bold title, plain paragraphs, and drawings beside the text. Only thin lines and dots, in black plus
  one dark blue (red only for "wrong"). No navigation bar, no cards, no boxes.
- **Figures are light wireframe 3D, not AI images.** Each figure loops its candidate's core moment, and a drag turns the view.
  They are drawn on a 2D canvas with our own perspective projection, not WebGL: canvas lines are antialiased and come in any
  width, dashes and labels are easy, and WebGL lines are 1 px.
- **The figure order:** the first figure is built first and shown to the author for the style; then the other two.

## Goals, non-goals, anti-goals
- **Goals:**
  - The page `hw12/index.html` with the three sections in the candidates' structure: the sentence, the moment, why a headset,
    three parts each with "without it", and what is new or the risk.
  - Three looping figures.
  - It opens by double-click (`file://`), like HW10.
- **Non-goals:**
  - Video (it may be added later if the Past the Bezel spike runs before class).
  - Libraries, a build step, a navigation bar.
- **Anti-goals:**
  - Decoration, gradients or shading.
  - Figures that need explaining.
  - Text that reads as marketing ("seamless", "first").
  - A heavy page: the headset is not the target, but laptops are.

## The figures (what each loop shows)
1. **Bezel** (revised by the author: driven by the mouse, not a loop). The window is dragged by the viewer's mouse anywhere in
   the lid's plane above the hinge (one large dashed blue region); a drag elsewhere turns the view. The original loop:
   - A wireframe laptop, with a dashed virtual screen in the lid's plane to its right, same height, touching the bezel.
   - A window, its title bar a line, is dragged by a small cursor arrow from the real screen across the bezel onto the virtual
     screen, pauses there, and returns.
   - The part of the window on the real screen is black; the part on the virtual screen is blue.
2. **Cue.**
   - A corner of a room with a door. By the door stand an umbrella, a pill box on a small table and a book; each carries a pin.
   - A person (a head dot with a view cone) walks to the door at "8:00".
   - A pin lights blue with its label only when that object is inside the cone (within 15°), nearer than 1.5 m, and due. Only the
     umbrella is due; the pills (due at 21:00) stay grey as the person passes facing them.
   - A hand dot touches the umbrella: ✓, and the pin fades.
3. **Hands.**
   - A device with four round buttons, labelled 1 to 4.
   - A blue stick hand taps button k again and again. A black stick hand (the learner) reaches towards it.
   - When the black index tip reaches button k, the button gets a ✓ and the blue hand moves to k + 1. After 4 steps it starts over.
   - A small label reads "step k of 4".

## Constraints
- Plain classic scripts (no modules), as in HW10, so `file://` works.
- One shared drawing file; one file per figure.
- Colours are CSS variables.
- A figure that throws marks itself and does not stop the others.
- Figures pause when off screen or when the tab is hidden. With reduced motion, each draws one still frame.
- At a 375 px wide screen the figures stack under their text with no horizontal scroll.
- Tests: one simple browser test (Playwright, `file://`).

## Left to the builder
Exact sizes, camera angles, timings and easing within the loops; the stick-hand geometry.
