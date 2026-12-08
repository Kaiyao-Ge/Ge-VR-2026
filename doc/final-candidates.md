# Final project: three candidates (record, 2026-12-07)

The assignment: describe three candidate final projects (text, images, video; "casting of a live prototype" welcome), each built
on the course's software base; next week's class narrows them to one. Individual or pair.

## How they were chosen (the author's criteria)
- It shows how an XR headset becomes part of everyday work or life: something a person keeps using, not a demo tried once.
- Substantive value: no games, toys or novelty pieces.
- Less is more: a minimal complete system. Every component carries real value; removing any one badly breaks the whole.
- It needs the headset for more than a head direction, and it must be buildable on a Meta Quest 3S in the Clay/WebXR framework.

All three stand on what the semester built: Clay and the class server, HW11's room alignment and fingertip touch on real surfaces
(about 2 cm), HW9's laptop-headset link, and the course's `js/util/screenAnchor.js`.

---

## 1. Past the Bezel: the laptop screen continues into the room (the author's idea)

**In one sentence.** Drag a window with the real mouse past the edge of the real laptop screen and it keeps going, onto a virtual
screen in the same plane, anywhere above the keyboard, while the app keeps running.

**The everyday moment.** Anyone who works on a laptop: 13–16 inches is too small for a document beside a browser, and in a dorm,
a café or on a train there is no room for a second monitor.

**Why XR.** Only a headset can put pixels in the air beside the real screen, in its exact plane. The real screen stays on and is
seen through passthrough, so the two read as one display.

**Three components (remove one and it breaks).**
1. **A virtual monitor on the laptop.** An indirect display driver (the open-source, signed Virtual Display Driver) gives Windows
   real-looking extra monitors left of, right of and above the built-in screen (tiling the plane above the keyboard), same
   scaling and aligned edges, so a window keeps its size as it crosses; the first build starts with one on the right. Windows itself then
   moves the cursor and windows across, keeps the apps running and handles DPI. Without it, a window has nowhere to go.
2. **The stream.** The laptop's Chrome captures that monitor (`getDisplayMedia`) and sends it by WebRTC (hardware H.264) to the
   headset page; signalling goes over the class server. The cursor position is sent separately and drawn in the headset, so it
   follows the hand. Without it, there is nothing to see.
3. **The fit.** The real screen's pose comes from `screenAnchor.js` (four ArUco markers shown on the screen, found in the headset's
   cast), refined by a manual vernier and saved. The video is drawn in that plane, edge to edge with the bezel. Without it, it is a
   floating virtual monitor like every product's.

**Left out.** Capturing single windows (the cursor cannot leave the desktop, and off-screen windows may stop painting), hand
gestures on the virtual screen, hands hiding the virtual screen, AI.

**Demo (2 minutes).** Open the laptop; drag a browser window past the bezel; it continues beside the screen; type into it; play a
video across the seam; show the measured seam (a millisecond timer straddling it, read from one cast frame).

**What already exists, and what is new.**
- Shipped: Vision Pro Mac Virtual Display, Quest with Windows 11 Mixed Reality Link, Virtual Desktop, Immersed, Viture
  SpaceWalker and Spacetop stream a desktop and keep its apps running. But either the physical screen goes dark or the virtual
  screens float. None found keeps the real screen on with a coplanar, edge-adjacent extension.
- Precedents (so not "the first"):
  - Rekimoto and Saitoh, Augmented Surfaces (CHI 1999): hyperdragging from a laptop onto the table and wall.
  - Reipschläger et al., Augmented Displays (CHI 2020).
  - Pavanatto et al. (IEEE VR 2021): a physical centre monitor with virtual side monitors at 2 m, 1.5× larger. They note that a
    single screen with a coplanar extension was not tested.
  - Acer (US11328493) and Sightful (US12189422) patents.
- The claim: built on a consumer Quest 3S in WebXR, with the seam measured (mm of misalignment, ms of crossing lag, the legibility
  gap). Not "seamless" as a slogan; a seam that is measured.

**Risks, ranked.**
1. **The video pipeline in immersive-ar on the 3S.** It must reach 1080p at 60 fps, under 100 ms, without overheating.
   - A WebXR media layer (sharper text) fed by a live stream is unverified; the fallback is a video texture on a Clay quad.
   - Connection setup (WebRTC's mDNS addresses) and the laptop's two GPUs (black frames) may break the pipeline.
   - It is the precondition for the rest.
2. **The seam.**
   - Misalignment: about 7–10 mm after automatic calibration, 1–2 mm after the vernier.
   - The bezel: 5–8 mm of real bezel.
   - Drag lag: 70–120 ms of latency puts the two halves of a dragged window 1–2 cm apart while it moves (none at rest).
3. **Legibility.** At 50 cm, 12 pt text is about 10 headset pixels tall on a 20 PPD Quest 3S: legible, not comfortable. The seam
   needs 1:1 size, so both screens go to 175–200% scaling.

**First test (one day).** Install the driver and drag a window across; stream to the headset; try the media layer and the Clay
texture; record frame rate, decode time, heat over 10 minutes, the crossing lag and 12 pt legibility.

---

## 2. Cue: the reminder waits at the thing

**In one sentence.** Pin what you mean to do on the real thing it concerns; it stays invisible until you face that thing (and it
is due), and a touch of your fingertip marks it done.

**The everyday moment.** At night you remember: take the umbrella, the pills, the library book. A phone alarm rings at the wrong
time and place (in bed); a sticky note is always there, has no condition and no one knows whether it was done.

**Why XR.** It needs the position of a thing to a few centimetres (a phone's geofence knows the building), knowing what you face,
and your touch as the "done" signal.

**Three components.**
1. **Drop.** Touch the thing with a fingertip and type one line. Without it, there is no content and no place.
2. **The store.** Pins are kept in the room frame (HW11's alignment), saved on the class server; no limit of 8 persistent anchors.
   Without it, everything is forgotten at the next session.
3. **Shown when faced, done by touch.** Head within about 15° and nearer than 1.5 m (and due) shows it; a touch completes it.
   Without it, it is a sticky note.

**Left out.** AI, object recognition, cameras, recurrence, sharing. Later verbs on the same store (not built): ask "where is it?"
and get an arrow; others leave a pin for you.

**Demo (2 minutes).** Pin the umbrella, the pills and a book; switch the clock to "next morning 8:00" (a demo switch, said
openly); walk to the door: only the umbrella lights; touch it: ✓.

**Risk.** Re-alignment every time the headset goes on (must be ≤ 30 s and ≤ 5 cm, or nobody will use it daily).
**First test.** A week of real use at home: half of the reminders on sticky notes, half in Cue; compare what was missed.

---

## 3. Hand over Hand: teach once, in place

**In one sentence.** The person who knows does it once in the headset; later anyone at the same device sees those hands, life-size
and from their own point of view, one step at a time, and the next step plays only when their own hand gets there.

**The everyday moment.** Only one person knows how to reset the router, clear the printer jam, start the lab instrument or the
classroom projector. When they are away you are stuck; a video shows someone else's device from someone else's angle.

**Why XR.** Only a headset records hands (25 joints each, no camera) and plays them back 1:1 on the real controls from the
learner's own view, and it can tell whether the learner's hand has followed.

**Three components.**
1. **Record.** The expert does it once; the hand joints are recorded and split into steps wherever a fingertip dwells on a
   control. Without it, there is no knowledge to pass on.
2. **The device frame.** Touch two points on the device, so the recording is attached to it (it still works if the device moves).
   Without it, ghost hands float in the air: a video.
3. **Follow.** Only the current step plays, looping; when the learner's fingertip reaches that step's place, the next one plays.
   Without it, it is an animation that runs on whether you keep up or not.

**Left out.** AI, cameras, voice (one optional line of text per step).

**Demo (2 minutes).** Record "turn on the classroom projector" (4 steps); a classmate who has never seen it follows with no words
from anyone; another classmate gets a written instruction; compare.

**Risks.** Controls smaller than about 1 cm are below hand-tracking accuracy; hands hidden behind the device lose tracking. It is
used whenever something is unfamiliar, not every day.
**What exists.** Microsoft Dynamics 365 Guides puts step cards on factory equipment, authored in a PC app. New here: the tutorial is
made by doing it once, and what it shows is the hands themselves.

---

## Directions considered and dropped (short)
- **AI watching what you do not face** (the HW10 thesis): the Quest 3S opens only its two front colour cameras to web pages, and
  their image is narrower than the passthrough view; a laptop webcam doing the seeing would make the headset pointless.
- **Input follows where you face** (the keyboard types into the screen you look at): it only uses a head direction; it is hard
  with many devices.
- **An attention filter for the room**, built on the microphone and an LLM: it has no direction, and phone Focus modes already
  cover most of it.
- **Curtain** (hide part of the room) and **Show** (a window placed in shared space is seen by everyone in the room): too weak for a
  final project; visionOS 26 already shares windows with people nearby.
- **Others:** cooking stations, a memory palace, a daily body check, ambient time, a shoulder-rehab wall ladder, a workbench step
  runner (absorbed into Hand over Hand), furniture planning.
