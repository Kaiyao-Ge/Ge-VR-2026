// The actual Clay camera and hand samples are shared by the measurement spike and practice scene.
import * as cg from '../../render/core/cg.js';
import * as global from '../../global.js';
import { HAND_STALE_S } from '../walls/config.js';

export const nowS = () => performance.now() / 1000;
export function createHardware(clay) {
   // ---- keeping the world fixed (as walls.js) --------------------------------------------------------------------------------------
   const I = cg.mIdentity();
   const identity = m => !!m && m.length >= 16 && I.every((v, i) => m[i] === v);
   const keepWorld = () => {
      if (identity(window.worldCoords) && identity(clay.inverseRootMatrix)) return;
      window.worldCoords = cg.mIdentity();
      clay.inverseRootMatrix = cg.mIdentity();
      clay.root().setMatrix(window.worldCoords);
      if (global.gltfRoot) global.gltfRoot.matrix = window.worldCoords;
   };

   // ---- the hardware (copied from walls.js) ----------------------------------------------------------------------------------------
   // The real head (between the eyes, in the model frame): position m[12..14], forward -(m[8], m[9], m[10]).
   const cameraNow = () => {
      const views = clay.views;
      if (!views || !views.length || !views[0].viewMatrix) return null;
      const inv = v => cg.mInverse(v.viewMatrix);
      const m = cg.mMultiply(clay.inverseRootMatrix, views.length > 1 ? cg.mix(inv(views[0]), inv(views[1]), .5) : inv(views[0]));
      const d = [-m[8], -m[9], -m[10]], l = Math.hypot(...d);
      return l > 0 && m.every(Number.isFinite) ? { o: [m[12], m[13], m[14]], d: d.map(x => x / l) } : null;
   };
   // A hand's 25 joints in the model frame, or null. Joints are only updated while a hand is tracked (a lost hand keeps its last joints, and a hand never
   // seen has them all at the origin): so a hand is live while its wrist matrix is a new array (the framework makes one for every update) at most
   // HAND_STALE_S old, and away from the origin.
   const lastWrist = { left: null, right: null }, lastFresh = { left: -1e9, right: -1e9 };
   const handNow = (hand, now) => {
      const hw = clay.handsWidget;
      if (!hw) return null;
      const wrist = hw.getMatrix(hand, 0, 0);
      if (wrist !== lastWrist[hand]) { lastWrist[hand] = wrist; lastFresh[hand] = now; }
      // A cached world-space wrist and a new headset pose would create false motion in practice.
      else if (window.isHandsPractice?.()) return null;
      if (now - lastFresh[hand] > HAND_STALE_S || (wrist[12] === 0 && wrist[13] === 0 && wrist[14] === 0)) return null;
      const joints = [];
      for (let f = 0; f < 5; f++) for (let j = 0; j < 5; j++) {
         const m = hw.getMatrix(hand, f, j);
         const p = cg.mTransform(clay.inverseRootMatrix, [m[12], m[13], m[14]]);
         if (!p.every(Number.isFinite)) return null;
         joints.push([p[0], p[1], p[2]]);
      }
      return { joints };
   };
   const hardwareFrame = camera => {
      const now = nowS();
      const live = window.isXR?.() && window.handtracking;       // on a laptop (or with controllers) there are no hands: none are made up
      return { t: now, head: camera, hands: { left: live ? handNow('left', now) : null, right: live ? handNow('right', now) : null } };
   };

   return { keepWorld, cameraNow, hardwareFrame };
}
