import { add, clamp, cross, distance, dot, ease, mix, normalize, scale, subtract } from '../../render/core/cg.js';
import { HANDS, measureFrame } from '../handtest/judge.js';
import { PINCH_ON } from '../walls/config.js';
import { fistReach } from '../walls/gestures.js';

const knuckles = j => mix(j[11],j[16],.5);
// Scale the fingertip test to the hand so a pointing index finger cannot count as a fist.
const closed = (j,f) => f.slice(1).filter(x=>x>.69).length>=3 && fistReach(j)<.96*distance(j[0],j[11]);

// Knuckle position, bone lengths and splay in millimetres, index to pinky.
const fingers = [
   [ 30, 4, 39,25,22, 5, 7],
   [ 10, 0, 43,28,23, 2, 0],
   [-10, 1, 40,26,22,-2, 0],
   [-29, 6, 34,21,19,-6, 1],
];

// Fit once to the supporting hand. Only the knuckle centre can steer the reach afterwards.
function partner(j,{n,d,f},side) {
   let at=knuckles(j), release=0;
   const size=clamp((distance(j[6],j[21])+distance(j[0],at))/.156,.74,1.30);
   const sideAxis=normalize(cross(n,d));
   const forward=cross(sideAxis,n), tips=subtract(mix(j[14],j[19],.5),at);
   const slope=clamp(Math.atan2(dot(tips,n),dot(tips,forward)),-.12,.77);
   const along=add(scale(forward,Math.cos(slope)),scale(n,Math.sin(slope)));
   const up=cross(along,sideAxis), across=scale(sideAxis,side==='right'?1:-1);
   return (hand,time,dt,curl)=>{
      at=mix(at,knuckles(hand),1-Math.exp(-dt/.115));
      // Make room for a closing fist without copying individual finger motion.
      const closing=curl.slice(1).every((x,i)=>x>f[i+1]+.08) || curl.slice(1).filter(x=>x>=.42).length>=3;
      release=clamp(release+(closing ? dt/.14 : -dt/.28));
      const away=ease(release);
      const reach=ease(time/.46), settle=ease((time-.34)/.23);
      const lift=80*(1-ease((time-.08)/.48))+22*Math.sin(Math.PI*reach)+64*away;
      const center=add(at,scale(add(scale(forward,145*(1-reach)+26*away),scale(n,lift)),size/1000));
      const point=(x,y,z)=>add(center,scale(add(scale(across,x),add(scale(up,y),scale(along,z))),size/1000));
      const pitch=.16+.22*(1-reach)-.45*slope-.05*settle;
      const palm=(x,y,z)=>point(x,25+y+z*Math.sin(pitch),91+z*Math.cos(pitch));
      const wrist=palm(0,0,94);
      const pose=[wrist,palm(25,-4,62),palm(44,-5,40),palm(56,-7,16),palm(62,-9,-5)];
      for(const [x,z,a,b,c,splay,arch] of fingers) {
         let height=25+arch+z*Math.sin(pitch), depth=91+z*Math.cos(pitch);
         const base=point(x,height,depth);
         pose.push(mix(wrist,base,.22),base);
         // Extend on the way in, then let the outer fingers relax a little later.
         const bend=.49*(1-ease(time/.31))+.14*ease((time-.34-.0007*(30-x))/.19);
         for(const [length,angle,spread] of [[a,.06,.45],[b,-.92,.76],[c,-1.85,1]]) {
            height+=length*Math.sin(bend*angle);
            depth-=length*Math.cos(bend*angle);
            pose.push(point(x+spread*splay,height,depth));
         }
      }
      return pose;
   };
}

export function createWelcome() {
   let opened, closing, missing, lastFlat, pose, guide;
   return (frame,t,dt) => {
      const hands=measureFrame(frame,HANDS);
      const visible=HANDS.every(h=>hands[h]);
      if (visible) missing=null;
      else missing??=t;
      const flat=visible && HANDS.every(h=>hands[h].n[1]>.70 &&
         hands[h].f.slice(1).filter(x=>x<.42).length>=3 && distance(frame[h][4],frame[h][9])>PINCH_ON);
      if (dt<0 || dt>.28 || (!visible && t-missing>.2) || (!flat && (!pose || t-lastFlat>2))) {
         opened=closing=pose=guide=null;
      }
      if (flat) {
         opened??=t;
         lastFlat=t;
         if (!pose && t-opened>=.12) {
            pose={};
            for (const h of HANDS) pose[h]=partner(frame[h],hands[h],h);
         }
      }
      if (!pose) return {title:'Palms up',detail:'Open both hands at chest height'};
      const time=t-opened-.12;
      if (visible) {
         guide={};
         for (const h of HANDS) guide[h]=pose[h](frame[h],time-(h==='left'?.024:0),dt,hands[h].f);
      }
      if (visible && HANDS.every(h=>closed(frame[h],hands[h].f))) closing??=t;
      else closing=null;
      if (closing!==null && t-closing>=.10 && time>=.60) return {burst:guide,cue:'ready'};
      return {guide,alpha:.86*ease(time/.30),title:!visible?'Keep both hands in view':time>.56?'Make two fists':'',detail:''};
   };
}
