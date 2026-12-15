import { add, clamp, cross, distance, dot, mix, norm, scale, subtract } from '../../render/core/cg.js';
import { HANDS } from '../handtest/judge.js';
import { canvasQuad } from '../rails/canvasQuad.js';
import { releaseTextures } from '../rails/textures.js';

const blue = [.055,.49,1], warm = [1,.14,.035], glow = [.35,.94,1];
const unit = v => scale(v,1/(norm(v)||1));
const tau = Math.PI*2;
const plus = (p,n,r) => [p[0]+n[0]*r,p[1]+n[1]*r,p[2]+n[2]*r];

// One deforming triangle mesh per hand, including rounded fingertips, a tapered palm and
// a closed cuff. Each row is an ellipse perpendicular to the skeleton at that joint.
export function skin(clay,root,key) {
   const segments = 12, stride = 16;
   const mesh = new Float32Array(50*segments*6*stride);
   const rows = new Float32Array(2*segments*stride);
   const node = root.add(key).dull().color([.98,1.19,1.62,.12,.18,.22,0,0,0,1]);
   node.ignore=true;
   let n, prev, rgb;
   function vertex(i) {
      for(let a=i*stride,end=a+stride; a<end; a++) mesh[n++]=rows[a];
   }
   function row(p,tangent,axis,rx,ry=rx,cap=0) {
      const z=unit(tangent), y=unit(cross(z,axis)), x=cross(y,z);
      const next=prev===0?segments:0;
      for (let i=0; i<segments; i++) {
         const a=i*tau/segments, u=Math.cos(a), v=Math.sin(a);
         const q=plus(plus(p,x,u*rx),y,v*ry);
         const normal=unit(plus(plus(scale(x,u*ry),y,v*rx),z,cap*Math.max(rx,ry)));
         const rim=1-Math.abs(dot(unit(q),normal));
         const l=.68+.10*normal[1]+.36*rim, b=.24*rim*rim;
         clay.vertexArrayComponents(rows,(next+i)*stride,...q,...normal,0,0,rgb[0]*l+b,rgb[1]*l+b,rgb[2]*l+b);
      }
      if(prev>=0) for(let i=0; i<segments; i++){
         const j=(i+1)%segments;
         vertex(prev+i); vertex(prev+j); vertex(next+i);
         vertex(next+i); vertex(prev+j); vertex(next+j);
      }
      prev=next;
   }
   return (P,alpha,hint,flash,ring,hold) => {
      node.ignore=!P || alpha<.01;
      if(node.ignore)return 0;
      n=0; prev=-1;
      const w=P[0], width=distance(P[6],P[21]), forward=unit(subtract(P[11],w));
      const across=unit(subtract(P[6],P[21])), normal=unit(cross(forward,across));
      const tint=i=>mix(blue,warm,hint && (hint.measure==='finger'?hint.finger===i:i===-1) ? flash:0);
      if(ring!==undefined || hold!==undefined){
         rgb=glow;
         const pause=hold!==undefined;
         const r=width*(pause?.70:.55+.19*(1-clamp(ring*2))**2);
         const steps=pause?Math.max(1,Math.ceil(32*(1-hold))):32;
         for(let i=0;i<=steps;i++){
            const a=pause?tau*(.25-i/steps*(1-hold)):tau*i/32;
            const p=plus(plus(w,across,Math.cos(a)*r),normal,Math.sin(a)*r*.78);
            const t=plus(scale(across,-Math.sin(a)),normal,Math.cos(a)*.78);
            row(p,t,forward,width*(pause?.036:.026));
         }
      } else {
         rgb=tint(-1);
         const top=mix(P[6],P[21],.5);
         const palm=(t,x,y,cap=0)=>row(mix(w,top,t),forward,across,width*x,width*y,cap);
         palm(-.016,.003,.003,-10);
         palm(-.012,.39,.205,-1);
         palm(.02,.46,.25);
         palm(.29,.55,.31);
         palm(.64,.685,.30);
         palm(.88,.69,.255);
         palm(.99,.65,.207,.5);
         palm(1.045,.49,.115,1);
         palm(1.055,.005,.005,10);
         for(let finger=0;finger<5;finger++){
            prev=-1; rgb=tint(finger);
            const base=5*finger+1;
            const joints=P.slice(base,base+4);
            // The thumb starts at the thenar eminence, inside the palm.
            if(!finger) joints.unshift(mix(w,P[6],.4));
            else joints.unshift(mix(P[base],w,.15));
            const thick=width*[.208,.169,.177,.16,.147][finger];
            let axis=finger?normal:across, t;
            for(let j=0; j<joints.length; j++){
               const p=joints[j];
               t=unit(subtract(joints[Math.min(j+1,4)],joints[Math.max(j-1,0)]));
               if(norm(cross(t,axis))<.08)axis=Math.abs(t[0])<.8?[1,0,0]:[0,1,0];
               axis=unit(cross(cross(t,axis),t));
               if(j===4){
                  const r=thick*.75;
                  row(plus(p,t,-r*.75),t,axis,r);
                  row(plus(p,t,-r*.22),t,axis,r*.84,r*.84,.55);
                  row(plus(p,t,r*.13),t,axis,r*.48,r*.48,1.5);
                  row(plus(p,t,r*.22),t,axis,r*.01,r*.01,8);
               }else row(p,t,axis,thick*[.8,1,.94,.84][j]);
            }
         }
      }
      // A fresh view makes Clay upload a moving single hand even if it was the last mesh drawn.
      const used=mesh.subarray(0,n);
      used.isTriangles=true;
      clay.defineMesh(key,used);
      node.opacity(alpha);
      return 1;
   };
}

// One short-lived mesh for both hands. The sparks leave the joints in 3D, facing the viewer.
const starsKey='waitingHandStars';
function scatter(clay,root,hands,start) {
   const node=root.add(starsKey).dull().color([1.7,2,2.3,0,0,0,0,0,0,1]);
   const points=HANDS.flatMap(h=>hands[h]);
   const data=new Float32Array(points.length*8*3*16);
   return t=>{
      const u=(t-start)/.68;
      if(u<0 || u>=1) {
         root.remove(node);
         delete clay.formMesh()[starsKey];
         return null;
      }
      let n=0;
      points.forEach((p,i)=>{
         const a=i*2.4, k=i*17%29/29;
         const v=[.13*Math.cos(a),.11+.12*Math.sin(a),.17*(k-.5)];
         const q=add(p,scale(v,u*(1.65-.65*u)));
         q[1]-=.08*u*u;
         const z=unit(scale(q,-1)), x=unit(cross([0,1,0],z)), y=cross(z,x);
         const size=(.003+.007*k)*(.86+.2*Math.cos(13*u+a))*(1-u*u);
         const tip=j=>{
            const b=j*tau/8+.23*Math.sin(a+4*u), r=j%2?size*.22:size;
            return plus(plus(q,x,r*Math.cos(b)),y,r*Math.sin(b));
         };
         const vertex=(p,r,g)=>{
            clay.vertexArrayComponents(data,n,...p,...z,0,0,r,g,1); n+=16;
         };
         let prev=tip(0);
         for(let j=1;j<=8;j++){
            const next=tip(j);
            vertex(q,.8,1); vertex(prev,.08,.42); vertex(next,.08,.42);
            prev=next;
         }
      });
      const mesh=data.subarray();
      mesh.isTriangles=true;
      clay.defineMesh(starsKey,mesh);
      node.opacity(.98*(1-u*u));
      return true;
   };
}

// A ribbon facing the eyes keeps the shaft legible even when a turn is seen edge-on.
const arrowsKey='waitingHandArrows';
function directionArrows(clay,root) {
   const steps=20, data=new Float32Array(4*(steps*6+3)*16);
   const node=root.add(arrowsKey).dull().color([1.15,1.32,1.44,0,0,0,0,0,0,1]);
   let brightness=1;
   return (v,t,dt)=>{
      node.ignore=!v.trail;
      if(node.ignore){brightness=1;return;}
      brightness+=((v.emphasis?1:.58)-brightness)*(1-Math.exp(-dt/.1));
      let n=0;
      for(const [h,{axis,delta,joint,ref}] of Object.entries(v.trail)){
         const hand=v.guide[h], w=hand[joint||0], eye=unit(scale(w,-1));
         const s=clamp(norm(w)/.45,.66,1.3)*(joint ? .68 : 1);
         const flat=d=>plus(d,eye,-dot(d,eye));
         // Project onto the cue's plane so a fingertip closer than the wrist still clears the tip.
         const depth=norm(w)-.026*s;
         const extent=d=>Math.max(...hand.map(p=>dot(p,d)*depth/Math.max(.08,-dot(p,eye))));
         let center=plus(w,eye,.026*s), along=unit(delta), radial;
         if(axis){
            // Choose the visible side once per stroke, even if the wrist crosses the line of sight.
            const z=unit(axis), view=unit(scale(ref,-1)), facing=dot(z,view);
            const across=cross(z,view);
            if(norm(cross(along,view))<.32)
               along=scale(unit(across),dot(across,delta)<0?-1:1);
            else along=plus(along,view,-dot(along,view));
            along=unit(flat(along));
            const sign=Math.abs(facing)<.15 ? (Math.abs(z[0])>Math.abs(z[1])?z[0]:z[1]) : facing;
            const out=scale(cross(along,eye),sign<0?-1:1);
            radial=plus(out,eye,dot(cross(along,z),eye)*.28);
            center=plus(center,out,extent(out)-.009*s);
         }else{
            // Foreshortened reach gestures need a visible slope, with no jump at the threshold.
            const slope=clamp((.6-norm(flat(along)))/.5);
            const out=unit(flat(plus(along,[0,1,0],(dot(along,eye)>0?-.6:.6)*slope*slope)));
            center=plus(center,out,extent(out)+.022*s);
            along=unit(plus(out,eye,dot(along,eye)*.8));
         }
         // A dark rim behind the arrow keeps it readable against bright passthrough.
         for(const rim of [.0018*s,0]){
            const vertex=(p,b)=>{
               if(rim) clay.vertexArrayComponents(data,n,...scale(p,1.008),...eye,0,0,.01,.065,.12);
               else clay.vertexArrayComponents(data,n,...p,...eye,0,0,brightness*(.055+.75*b),brightness*(.72+.22*b),brightness*(.9+.1*b));
               n+=16;
            };
            let a,b,light;
            for(let i=0;i<=steps;i++){
               const u=i/steps, angle=1.72*u-.99;
               const x=Math.sin(angle),y=Math.cos(angle);
               const p=axis?plus(plus(center,radial,.062*s*y),along,.075*s*x):plus(center,along,.064*u*s);
               const tangent=axis?unit(plus(scale(along,y),radial,-.84*x)):along;
               const side=unit(cross(eye,tangent)), width=(.003+.002*u)*s+rim;
               const q=i?p:plus(p,tangent,-rim);
               const c=plus(q,side,-width),d=plus(q,side,width);
               const shine=Math.max(0,1-Math.abs(u-(t*1.7%1.6-.3))*3);
               if(i){
                  vertex(a,light);vertex(c,shine);vertex(d,shine);
                  vertex(a,light);vertex(d,shine);vertex(b,light);
               }
               a=c;b=d;light=shine;
               if(i===steps){
                  const base=plus(p,tangent,-rim), r=.013*s+1.7*rim;
                  vertex(plus(base,side,-r),1);
                  vertex(plus(p,tangent,.023*s+2*rim),1);
                  vertex(plus(base,side,r),1);
               }
            }
         }
      }
      const mesh=data.subarray(0,n);
      mesh.isTriangles=true;
      clay.defineMesh(arrowsKey,mesh);
   };
}

const font=(size,bold)=> (bold?'600 ':'500 ')+size+'px system-ui, sans-serif';

function fitText(c,text,size,limit,bold) {
   c.font=font(size,bold);
   const width=c.measureText(text).width;
   if (width<=limit) return width;
   c.font=font(Math.floor(size*limit/width),bold);
   return c.measureText(text).width;
}

function drawTimeline(c,lines,t,progress) {
   const {labels,pairs,prep,index,half,tally,review}=t;
   const cx=c.canvas.width/2, width=1080, h=lines[2]?292:246;
   const accent=review?.length?'#ffca6f':review?'#88efcd':'#54dcff';
   const box=(x,y,w,h,r,color)=>{
      c.fillStyle=color;
      c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
   };
   const text=(s,x,y,size,max,color,bold=false)=>{
      const width=fitText(c,s,size,max,bold);
      c.fillStyle=color; c.fillText(s,x,y);
      return width;
   };
   const top=(c.canvas.height-h)/2;
   c.save();
   c.translate(cx,top);
   box(-width/2,0,width,h,46,'rgba(2,7,17,.97)');
   c.lineWidth=3; c.strokeStyle='#253c53'; c.stroke();
   c.font=font(46,true);
   const tw=c.measureText(tally).width;
   const main=text(lines[0],-tw/2-18,54,62,width-104-tw,'#f6fbff',true);
   c.font=font(46,true); c.fillStyle=accent; c.fillText(tally,main/2+18,54);
   if (lines[1]) text(lines[1],0,116,44,width-56,review?.length?accent:'#c1dbf4');
   if (lines[2]) text(lines[2],0,264,36,width-56,'#aac0d9');
   // Keep the step named by the final suggestion visible after scrolling.
   const focus=review?.at(-1)??index;
   const count=Math.min(5,labels.length), start=clamp(focus-2,0,labels.length-count);
   const span=(width-68)/count;
   for (let i=start;i<start+count;i++) {
      const x=span*(i-start-count/2)+9, w=span-18;
      const done=review || i<index, active=!done && i===index;
      const missed=review?.includes(i), halves=pairs && i>=prep?2:1;
      const color=missed?accent:done?'#84e8cf':active?'#49d9ff':'#a0b4cc';
      for(let j=0;j<halves;j++){
         const left=x+j*(w+5)/halves, length=(w+5)/halves-5;
         const u=done || (active && j<half)?1:active && j===half?progress:0;
         box(left,155,length,15,6,active && j===half?'#1d516d':'#22344a');
         if (u>0) box(left,155,length*u,15,6,color);
      }
      const mid=x+w/2;
      const labelWidth=text(labels[i],mid+(done?17:0),204,39,w-(done?36:2),active?'#fff':color,active);
      if (done) {
         const mark=mid-labelWidth/2-22;
         c.strokeStyle=color; c.lineWidth=6; c.lineJoin=c.lineCap='round';
         c.beginPath();
         if (missed) c.arc(mark,207,10,0,tau);
         else { c.moveTo(mark-12,206);c.lineTo(mark-3,215);c.lineTo(mark+13,197); }
         c.stroke();
      }
   }
   c.restore();
}
function caption(root,owned,px,size) {
   const q=canvasQuad(root,owned,{px,size,colour:[2,2.1,2.2]});
   let previous='';
   return (lines,point,bar,timeline) => {
      q.face.ignore=!lines[0];
      if(q.face.ignore)return;
      q.face.identity().move(point).scale(size[0]/2,size[1]/2,1);
      const step=timeline?Math.round(timeline.progress*16):bar===undefined?-1:Math.round(bar*60);
      const key=[...lines,step,timeline?.tally,timeline?.index,
         timeline?.half,timeline?.labels,timeline?.review].join('|');
      if(key===previous)return;
      previous=key;
      const c=q.ctx, [w,h]=px;
      c.clearRect(0,0,w,h);
      const small=lines.length===1;
      const texts=lines.filter(Boolean);
      const full=small? h-12: 108+(texts.length-1)*62;
      const top=(h-full)*.5;
      c.textAlign='center'; c.textBaseline='middle';
      if (timeline) {
         drawTimeline(c,lines,timeline,step/16);
         q.touch();
         return;
      }
      const sizes=texts.map((_,i)=>small?45:i===0?64:46);
      const dw=Math.min(w-16,Math.max(...texts.map((s,i)=>{
         c.font=font(sizes[i],i===0);return c.measureText(s).width;
      }))+96);
      c.fillStyle='rgba(3,8,18,.96)';
      c.beginPath();c.roundRect((w-dw)/2,top,dw,full,Math.min(44,full/2));c.fill();
      texts.forEach((s,i)=>{
         fitText(c,s,sizes[i],dw-40,i===0);
         c.fillStyle=i===0?'#f6fbff':i===1?'#b7e4ff':'#d4deeb';
         c.fillText(s,w/2,small?h/2:top+56+i*62);
      });
      if(step>=0){
         c.fillStyle='#6cdbff';
         c.fillRect((w-dw)/2+42,top+full-10,(dw-84)*step/60,6);
      }
      q.touch();
   };
}

export function createView(model) {
   const clay=window.clay, owned=[],root=model.add(), hud=model.add();
   const message=caption(hud,owned,[1200,308],[.94,.241]);
   const labels=Array.from({length:3},()=>caption(root,owned,[384,88],[.145,.033]));
   const shapes=Array.from({length:6},(_,i)=>skin(clay,root,'waitingHand'+i));
   const arrows=directionArrows(clay,root);
   let heat=0, oldHint=null, alpha=0, previous, stars;
   function draw(v,t) {
      root.ignore=hud.ignore=!v.body;
      if(root.ignore)return 0;
      const {o,f}=v.body;
      root.setMatrix([-f[1],0,f[0],0, 0,1,0,0, -f[0],0,-f[1],0, ...o,1]);
      if(v.burst)stars=scatter(clay,root,v.burst,t);
      if(stars && !stars(t)) stars=null;
      // Only the instructions follow the centre-eye pose. The hands and shelf stay in body space.
      hud.setMatrix(clay.pose.transform.matrix);
      message([v.title,v.detail,v.extra],[0,.13,-1],v.recorded,v.timeline);
      const dt=clamp(t-(previous??t),0,.1);
      arrows(v,t,dt);
      previous=t;
      if(v.hint)oldHint=v.hint;
      heat+=((v.hint?1:0)-heat)*(1-Math.exp(-dt/.085));
      alpha=v.phase==='welcome'||v.replaying||v.alpha===0||alpha===0?v.alpha:alpha+(v.alpha-alpha)*(1-Math.exp(-dt/.085));
      let count=0;
      for(let i=0;i<3;i++){
         const tile=v.shelf[i];
         labels[i]([tile && !tile.holding ? tile.label:''],tile && add(tile.center,[0,-.091,0]));
         for(let j=0;j<2;j++){
            const h=HANDS[j], hand=shapes[2*i+j];
            if(tile) hand(tile.pose[h],tile.alpha);
            else if(i===0 && v.ring && v.ring.sides.includes(h))
               hand(v.ring.frame[h],.92*Math.sin(Math.PI*v.ring.u)**.65,null,0,v.ring.u);
            else if(i===0 && v.guide)
               count+=hand(v.guide[h],alpha,oldHint?.hand===h?oldHint:null,heat);
            else if(i===1 && v.hold!==undefined)
               hand(v.guide[h],.94,null,0,undefined,v.hold);
            else hand(null);
         }
      }
      return count;
   }
   return {draw,dispose(){
      model.remove(root);
      model.remove(hud);
      releaseTextures(owned);
      delete clay.formMesh()[arrowsKey];
      delete clay.formMesh()[starsKey];
      for(let i=0;i<shapes.length;i++)delete clay.formMesh()['waitingHand'+i];
   }};
}
