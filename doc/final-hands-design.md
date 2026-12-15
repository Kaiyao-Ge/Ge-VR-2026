# Final project: hands that wait for you (short design, 2026-12-12)

Grew out of candidate 3, Hand over Hand (`doc/final-candidates.md`).
当前中文原型见[练习说明](hands.md)。下文保留最初的设计设想，实机判断精度仍待验证。

## In one sentence
A pair of hands that waits for you. When you have learned the movement they disappear; when you are about to forget it they
come back.

## What it is for
Learning bare-hand movements where the manner matters, starting with American Sign Language words made in front of the chest.
Teaching videos are mostly filmed from the front, so the learner has to turn the movement round in their head; here it is seen
from the learner's own eyes. No real object is involved, so nothing has to pretend to be touched: the recorded hands answer the
learner's live hands, the one real thing the headset measures.

## The system
1. **Choose.** Three to five small pairs of hands (about a quarter size) float in front of the learner, each repeating its
   movement slowly, with its word under it. How solid a pair is shows how well it is known; here it never goes below about 20%,
   so that it can still be found. Pull one to the chest: it grows to life size and the others go away. Once the hands have let go
   and rested for a second, the place of the chest is fixed for this round.
2. **Follow.** The recording keeps every frame and is cut into ordered key poses. The shown hands move half a step ahead along
   the recorded path and wait at the next key pose. Reaching it opens the next one. A wrong finger or palm turns red. After 2
   seconds without progress the hands show that stretch again.
3. **Fade.** Mastery is kept for each stretch and changes only at the end of a round, never from frame to frame (which would
   make the hands flicker). Better known means fainter, down to nothing. If the learner stalls, the hands come back at once, and
   that stretch loses a level at the end of the round.
4. **Come back.** A movement left alone for some days slowly becomes visible again: time to practise.
5. **Join** (second stage). A whole sentence, recorded in one go by a signer and marked with which stretch is which word. Not
   words glued together: the transitions between signs change.

当前版本只将主动分享的示范存到课程服务器，熟练度保留在各自的头显里。电脑端改名和删除尚未实现。

## How a pose is judged
- **Fingers:** how far each finger is bent, coarsely (straight, half, closed). A study of the Quest 2 found a mean joint-angle
  error of about 10 degrees.
- **Palm:** which way the hand faces and points.
- **Place:** where the hand is relative to the head position and heading fixed at the start of the round, with a loose tolerance.

## Left out
Adapting to the learner's habits, AI, real objects, piano, anything that touches the face (the headset covers it) or crosses the
hands, a card or menu system in the headset.

## To be straight about
- Fading ghost hands driven by the learner's errors were published for piano on a Quest 3 (Skill-Adaptive Ghost Instructors, CHI
  2026). MirrorFugue (MIT, from 2010) is the ancestor the professor pointed to. No claim to be first.
- Facial expression is part of sign language and is not covered. The demonstrations should come from a fluent signer.
- The judging may not be reliable enough on a Quest 3S. That is what the test is for.
