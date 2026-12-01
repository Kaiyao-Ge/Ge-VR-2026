// Every tunable number of the "walls as screens" scene lives in this file, as a named constant; no other file hard-codes one.
// Plain data, no imports: the pure modules and the tests load it in Node. The gesture thresholds are in the gesture section
// below; the fold and throw timings are added here as well.

// The room in metres, as the author measured it. Wall 0 (C0 -> C1) is the anchor wall: the long wall that the author touches in align
// mode, left corner first, facing it from inside the room. Its length is `length`.
export const ROOM = {
   length: 3.93,  // measured by the author (the anchor wall, and the wall opposite it)
   depth: 3.43,   // measured by the author (the other two walls: the width of the room)
   height: 2.65,  // measured by the author (floor to ceiling)
};

// The "standard state" of a window.
export const FOV_H_DEG = 96;          // horizontal field of view of the headset, degrees
export const STANDARD_FRACTION = 0.7; // a standard window covers this fraction of the field of view
export const ASPECT = 16 / 10;        // window width / height
export const MARGIN = 0.05;           // metres kept free between a window and the edge of its wall
export const MAX_WINDOWS = 4;
export const MIN_WINDOW_W = 0.25;     // metres: resizing cannot make a window narrower than this

// Align mode and dragging.
export const REALIGN_S = 1.5;         // both strict fists, raised in front of the face, held this long re-enter align mode (in align mode itself: start the corners over)
export const FIST_STRICT_R = 0.06;    // ... a strict fist: all four fingertips closer than this to the palm centre (the author's relaxed hands reach 0.064-0.078, the tighter fists 0.057-0.06)
export const REALIGN_FACE_R = 0.45;   // ... each strict fist (its palm centre) within this of the head ...
export const REALIGN_BELOW_HEAD = 0.35;  // ... and not more than this below the head (so fists at the waist, resting, never start over)
export const ALIGN_TOL = 0.30;        // metres: a second corner must be this near the anchor wall's length from the first (on the floor plan), or it is refused
export const CORNER_MIN_MOVE = 1.0;   // metres: a pinch with the corner hand nearer than this (floor plan) to the first corner is no attempt at the second: no refusal, a hint
export const WALK_HINT_S = 2.0;       // that hint ("Walk to the RIGHT corner of the same wall first.") replaces the step text of the panel this long
export const REFUSE_FLASH_S = 0.5;    // a refusal (a corner, a window) flashes the dot (and the hint panel) red this long
export const USE_REFUSAL_S = 2.5;     // the panel of an empty room in use mode keeps the reason of a refused window this long (the red is over after REFUSE_FLASH_S, the reason stays long enough to read)
export const DRAG_GAIN = 2.5;         // a window moves this many times the hand's motion along the wall
export const DRAG_START = 0.01;       // metres: a pinch must move this far before the window follows (a tap, or the first pinch of a double pinch, moves nothing)

// The wall-key strip and the laptop keyboard.
export const KEY_SIZE = 0.06;         // metres, each key is a square
export const KEY_GAP = 0.015;         // metres between keys
export const KEY_STRIP_HEIGHT = 0.95; // default height of the strip's centre on the anchor wall, metres ...
export const KEY_STRIP_END_GAP = 0.10; // ... and the gap between its right end and the wall's right end (a standard window, centred on the viewer, stays clear of it)
export const MOVE_STRIP_S = 1.0;      // an index-tip touch held this long on an empty wall spot moves the strip there
export const TYPING_GUARD_S = 1.0;    // window gestures and wall touches are ignored this long after a key from the laptop
export const HOLD_MOVE = 0.03;        // metres: a touch that wanders further than this from where it began is a slide, not a hold
export const KEY_LIFT = 0.008;        // metres: the strip floats this far in front of its wall (windows float WINDOW_LIFT, so the keys are on top)
export const KEY_PX = 128;            // pixels along one side of a key on the strip's canvas (the gaps keep the same proportion)
export const MAX_TEXT_CHARS = 5000;   // a window's text never grows past this (typing stops there; deleting still works)
export const MAX_KEYS_PER_FRAME = 200;  // at most this many keys from the laptop are taken in one frame (a flood is cut)
export const KEY_NAME_MAX = 16;       // a key name longer than this (in code units) is not a key
export const STATUS_KEYS = 5;         // the laptop's status shows this many of the last keys it sent

// Gestures from hand joints (gestures.js). Distances in metres, times in seconds.
export const PINCH_ON = 0.02;         // thumb tip to index tip closer than this starts a pinch ...
export const PINCH_OFF = 0.035;       // ... and the pinch ends only when they are further apart than this
export const PINCH_MIN_S = 0.08;      // a pinch counts only after it has held this long (rejects brief dips while typing)
export const FIST_R = 0.065;          // a fist: all four fingertips closer than this to the palm centre (a relaxed hand reaches 0.064-0.078, an open one 0.10-0.11) ...
export const FIST_OFF_R = 0.085;      // ... and it ends when any fingertip is further than this
export const FIST_MIN_S = 0.25;       // a fist counts only after it has held this long
export const HAND_MIN_SPREAD = 0.05;  // a hand whose joints are all within this of its wrist is not tracked (the framework leaves them at one default point): it is lost
export const DOUBLE_S = 0.8;          // two pinches (down to down) within this make a double pinch (the author's own intervals: 0.33, 0.50, 0.69 s) ...
export const DOUBLE_HOLD_S = 0.5;     // ... the first held shorter than this ...
export const DOUBLE_MOVE = 0.06;      // ... with the wrist moving less than this from the first pinch to the second one's start
export const BOTH_MIN_XZ = 0.03;      // two pinching hands closer than this on the floor plan give no direction to turn by
export const TOUCH_HOVER = 0.065;     // index tip closer than this to a wall (in front of it): hovering
export const TOUCH_PRESS = 0.035;     // ... closer than this, coming from further away: a press (once per touch). The fingertip joint is a few mm short of the skin and the alignment is a cm or two off
export const TOUCH_RELEASE = 0.055;   // ... a pressed tip further than this: the touch is over
export const TOUCH_BEHIND = 0.10;     // a tip more than this behind a wall plane is not touching it (tracking glitch)
export const VEL_WINDOW_S = 0.12;     // hand velocity is the wrist's motion over this last stretch of time

// Folding a window into a ball, throwing it, and where it lands (throw.js). Times in seconds.
export const FOLD_S = 0.4;            // the window shrinks into a ball and the ball glides to the fist
export const FLY_S = 0.4;             // a ball that flies on the guided arc (home from a rest, a lost hand or a guarded release; out of the bin) takes this long
export const UNFOLD_S = 0.5;          // the landed ball flattens onto the wall and grows into the window
export const THROW_MIN_SPEED = 0.6;   // m/s: a hand slower than this when it opens drops the ball with the hand's own velocity (no gain, no aim); a hand lost this fast throws
export const ARC = 0.15;              // the guided curve is pulled up toward a point ARC times the flight length above the middle (it rises half that)
export const LOST_RETURN_S = 1.0;     // a hand lost holding the ball: the ball waits this long, then flies home

// Throwing with simple physics (physics.js, throw.js). The room frame, metres, seconds, m/s.
export const THROW_GAIN = 2.0;        // the ball leaves at this many times the hand's velocity (the last VEL_WINDOW_S): the author's logged flicks were 1-3 m/s and must cross the room
export const THROW_MAX_SPEED = 10;    // m/s: the launch speed is capped here
export const THROW_AIM = 0.2;         // the launch direction is turned this much towards the head ray (0 = the hand's way, 1 = the gaze): a light aim help, the speed is kept
export const GRAVITY = 3;             // m/s^2, down: lighter than real, for the same reason as the gain
export const PHYS_MAX_STEP_S = 0.005; // the flight is stepped in pieces no longer than this, so that nothing is passed through at THROW_MAX_SPEED
export const CEIL_BOUNCE = 0.5;       // the ball keeps this much of its speed when it bounces off the ceiling ...
export const FLOOR_BOUNCE = 0.4;      // ... and this much off the floor,
export const FLOOR_FRICTION = 0.7;    // its horizontal speed is multiplied by this at every floor bounce,
export const REST_V = 0.3;            // and when a floor bounce leaves both the bounce speed and the horizontal speed under this (m/s) the ball rests
export const REST_HOME_S = 1.5;       // a ball at rest flies home (guided arc) after this long
export const FLIGHT_MAX_S = 4;        // a ball that has been in the air this long flies home
export const SWALLOW_S = 0.3;         // the ball shrinks down into the bin's opening this long
export const GRAB_R = 0.2;            // a fist this near (metres) to a ball in flight or at rest catches it

// The bin: an open cylinder standing on the floor, a fixed spot of the room frame.
export const BIN_AT = [ROOM.length - 0.4, 0.4];   // its axis, room x and z: 0.4 m out from both walls, at the right end of the anchor wall (seen from inside)
export const BIN_R = 0.15;            // metres, its radius (30 cm across) ...
export const BIN_H = 0.4;             // ... and its height
export const BIN_BOUNCE = 0.4;        // a ball that hits its side keeps this much of its horizontal speed, reflected
export const BIN_RAY_MARGIN = 0.05;   // the head ray is "on the bin" within BIN_R + this of its axis, up to BIN_H + this high
export const BIN_MOUTH_DROP = 0.04;   // the dark disk that is the bin's opening lies this far below its rim ...
export const BIN_BALL_R = 0.05;       // ... and the plain ball that sits in it while the bin holds a window has this radius (a swallowed ball shrinks to it; a restored one grows from it)
// How the bin looks (view.js, binMesh.js): an open tube for the body, a dark disk for the opening, a donut for the rim (it lights up while the head ray is on the bin).
export const BIN_SIDES = 32;          // facets round the tube, the disk and the rim
export const BIN_RIM_R = 0.014;       // metres: the rim's own thickness (its tube's radius)
export const BIN_BODY_RGB = [0.3, 0.42, 0.58];
export const BIN_MOUTH_RGB = [0.02, 0.03, 0.05];
export const BIN_RIM_RGB = [0.78, 0.88, 1];
export const BIN_RIM_LIT_RGB = [1, 0.85, 0.25];    // (the colour of the head-ray dot)
export const BIN_BALL_RGB = [1, 0.6, 0.2];         // the plain ball in the opening while the bin holds a window
// What a window shows, and how the scene draws and talks to the server (view.js, walls.js).
export const GRID_COLS = 50;          // a window's text is a fixed grid of this many characters across ...
export const GRID_ROWS = 25;          // ... and this many rows down, whatever the size of the window
export const WINDOW_PX = [1024, 640]; // a window's canvas in pixels (about 20 x 26 px a character)
export const BALL_R = 0.08;           // metres: the radius of a folded window
export const WINDOW_LIFT = 0.005;     // metres: a window floats this far in front of its wall, so that the two never fight over a pixel
export const CURSOR_DEG = 1.0;        // the head-ray dot looks this many degrees across, near or far (0.7 was too small to find in the first headset session)
export const EDGE_WIDTH = 0.015;      // metres: the lines along the edges of the room
export const EDGE_RGB = { align: [0.35, 0.9, 1], use: [0.5, 0.75, 0.9] };   // their colour: bright while aligning, quiet afterwards
export const EDGE_OPACITY = { align: 1, use: 0.5 };                          // (0.5 in use mode: still seen against the passthrough)
export const WALL_RGB = [0.45, 0.8, 1];   // the four faint squares on the walls, drawn in align mode only (in use mode they would only cost overdraw)
export const WALL_OPACITY = 0.2;
export const CURSOR_RGB = [1, 0.85, 0.25];         // the head-ray dot
export const CURSOR_REFUSED_RGB = [1, 0.15, 0.1];  // ... red for REFUSE_FLASH_S after a refusal, and all the while that saving is blocked
export const CORNER_RGB = [0.4, 1, 0.5];           // the small balls that mark the corners taken in align mode
export const CORNER_BALL_R = 0.03;                 // metres: their radius
// The hint panel: a head-locked banner. In align mode it reuses the canvas of the key strip (not shown then); in use mode, while the room
// has no window, it reuses the canvas of the last window slot (all four are free then; the strip is drawn).
export const HINT_W = 0.9;            // metres across (its height follows the canvas of the key strip)
export const HINT_DIST = 1.2;         // metres in front of the head
export const HINT_RISE = 0.22;        // metres above the line of sight (it stays clear of the hands at the walls' corners)
export const HINT_COLS = 52;          // characters across a line of its text ...
export const HINT_LINES = 2;          // ... and at most this many lines of it
export const SAVE_DELAY_S = 1.0;      // the room is saved this long after its last change
export const LOAD_RETRIES = 3;        // the saved room is asked for again this many times when the answer is not "no such file" and not the file ...
export const LOAD_RETRY_S = 1.0;      // ... this long after each failure; if it is still not known, nothing is saved in this session
export const LOG_FLUSH_S = 0.25;      // what happened goes to the server log at most this often ...
export const LOG_MAX = 200;           // ... and at most this many lines at a time (the rest is counted, not sent)
export const LOOK_LOG_S = 3;          // in use mode a `look` line (the head ray and the cursor, in the room frame) goes to the log this often, so that a session can be read afterwards
export const HAND_STALE_S = 0.15;     // a hand whose joints have not been updated for this long is not tracked

// More kinds of wall objects (kinds.js, windows.js, app.js, view.js). A window has a `kind`: 'text' (the default), 'board', 'clock' or 'photo'.
export const KINDS = ['text', 'board', 'clock', 'photo'];
export const BOARD_MAX_POINTS = 3000; // a board keeps at most this many stroke points in all (more are not taken; the file stays small)
export const STROKE_JOIN_S = 0.35;    // a touch on a board that starts again within this long ...
export const STROKE_JOIN_M = 0.05;    // ... and this near (metres) to where the last stroke ended goes on with it (the author's lines broke into dashes: lifts of 0.1-0.3 s)
export const BOARD_MIN_STEP = 0.005;  // metres: a fingertip point closer than this to the last one of the stroke is skipped
export const BOARD_LINE_PX = 7;       // pixels: the width of a stroke on the board's canvas
export const TIMER_S = 1500;          // the clock's focus timer: 25 minutes
export const DONE_S = 60;             // the clock says "Done" this long after the timer runs out
export const PINCH_TAP_S = 0.3;       // a short pinch (pinchDown to pinchUp) on a clock or a photo: shorter than this ...
export const PINCH_TAP_MOVE = 0.02;   // ... and the hand moved less than this (metres): not a drag
export const PHOTOS = ['photos/me.png'];   // the pictures of the photo frame, relative to this folder (view.js resolves them with import.meta.url)
// The shelf on the anchor wall, where new objects come from: three balls (a fist that closes within GRAB_R of one makes a window of that kind and folds it into that fist).
export const SHELF_AT = { wall: 0, cu: 3.6, cv: 1.25 };   // the middle ball: on this wall, just above the key strip
export const SHELF_KINDS = ['board', 'clock', 'photo'];   // left to right (along the wall), 0.15 m apart
export const SHELF_GAP = 0.15;        // metres between the balls
export const SHELF_OUT = 0.1;         // metres: the balls (and the front of the plank) are this far out from the wall
export const SHELF_BALL_R = 0.05;     // metres: the radius of a shelf ball
export const SHELF_NEW_W = 0.9;       // metres: a window taken from the shelf is this wide (16:10)
export const SHELF_PLANK_H = 0.02;    // metres: the plank under the balls
export const SHELF_PLANK_RGB = [0.55, 0.38, 0.22];
export const SHELF_RGB = { board: [1, 1, 1], clock: [0.3, 0.55, 1], photo: [1, 0.6, 0.2] };   // white, blue, orange
