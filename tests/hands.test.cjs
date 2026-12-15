// Run with Node 18 from the repository root. Inputs use the same skeleton as the handtest spike.
const assert = require('node:assert/strict');
globalThis.crypto ??= require('node:crypto').webcrypto;
const load = require('./esm.cjs');
const { takeFrames, makeHand, wobble, mulberry, rotAbout, IDLE_OPEN, IDLE_PINCH, FISTS } = require('./handtest.test.cjs');

const series = fn => Array.from({ length: 90 }, (_, i) => ({ left: null, right: makeHand(fn(i / 89)) }));
const circle = series(t => ({ wrist: [.12 * Math.sin(2 * Math.PI * t), -.2 + .12 * Math.cos(2 * Math.PI * t), -.39] }));
const curl = series(t => ({ wrist: [.1, -.26, -.38], curl: [t, 0, 0, 0] }));
const sweep = series(t => ({ wrist: [.07 + .18 * t, -.23, -.37] }));
const example = name => takeFrames(name, 'right');
const repeat = (v, n = 90) => Array(n).fill(v);
const paused = (reverse=false, rest=22) => {
   const rand=mulberry(22);
   return Array.from({length:60+rest},(_,i)=>{
      const u=i<30 ? i/30 : i<30+rest ? 1 : 1+(reverse?-1:1)*(i-29-rest)/30;
      return {right:makeHand({wrist:[-.03+.15*u+(rand()-.5)*.005,-.25,-.38]})};
   });
};

(async () => {
   let count = 0;
   const check = (name, run) => { run(); console.log('ok -', name); count++; };
   const J = await load('js/scenes/handtest/judge.js');
   const cg=await load('js/render/core/cg.js');
   const M = await load('js/scenes/hands/motion.js');
   const pack = frames => frames.map(f => J.HANDS.map(h => f[h] ? J.packJoints(f[h]) : null));
   const plan = f => M.prepare(pack(f));
   const track = (p, fs) => {
      const step = M.follow(p);
      return fs.map(frame => step(frame));
   };
   const passes = (p, fs) => track(p, fs).some(v => v.done);

   check('a recorded rest separates even two collinear movements, without inventing stops at turns', () => {
      for (const reverse of [true,false]) {
         const path=paused(reverse), p=plan(path);
         assert.equal(p.parts.length,2);
         assert(Math.abs(p.parts[0].pause-22/J.FPS)<.14);
         assert.equal(M.fit(p,path[0]).parts[0].pause,p.parts[0].pause);
         assert(passes(p,path));
         assert(!passes(p,path.slice(0,53)));
      }
      const smoothTurn=series(t=>({wrist:[.06*Math.cos(2*Math.PI*t),-.23,-.37]}));
      for(const f of [smoothTurn,paused(true,6),sweep,circle,curl,...['WANT','PLAY','YES'].map(example)])
         assert(!plan(f).parts.some(p=>p.pause));
      const r=mulberry(901);
      for (let i=0;i<12;i++){
         const path=series(t=>({wrist:[.22*Math.min(1,t*2.7,(1-t)*2.7),-.21,-.38],noise:{rms:.002,r}}));
         assert(plan(path).parts.some(p=>p.pause>.5));
      }
   });
   check('unnamed circular, straight and finger-only recordings work without reading a word', () => {
      assert.equal(typeof M.prepare, 'function', 'missing recording analysis');
      for (const path of [circle, sweep, curl]) {
         const p = plan(path);
         assert.deepEqual(p.sides, ['right']);
         assert(passes(p, path));
         assert(passes(p, path.map((_, i) => path[Math.round(i * i / 89)])));
         assert(!passes(p, path.slice().reverse()));
         assert(!passes(p, repeat(path[44])));
         assert(!passes(p, path.slice(0, 45)));
      }
      assert(plan(circle).parts.length >= 4);
   });
   check('a blank, stationary or damaged take cannot be shared as a working reference', () => {
      for (const f of [[], [null], null, pack(repeat(sweep[30])), pack(repeat({})), pack(sweep).map(() => [null, Array(75).fill(0)])])
         assert.equal(M.prepare(f), null);
      const bad = pack(sweep);
      bad[45][1][33] = 1e99;
      assert.equal(M.prepare(bad), null);
      const broken = pack(sweep);
      for (let i = 25; i < 55; i++) broken[i][1] = null;
      assert.equal(M.prepare(broken), null);
      const brief = pack(sweep);
      brief[28][1] = null;
      assert(passes(M.prepare(brief), sweep));
      const two = plan(sweep.map(f => ({ ...f, left: IDLE_OPEN('left') })));
      assert.deepEqual(two.sides, ['right']);
   });
   check('different tempos pass, static hands and missing one reversal never pass (90 valid, 120 invalid)', () => {
      const refs = mulberry(101), rr = mulberry(7);
      for (const w of ['WANT', 'YES', 'PLAY']) {
         const p = plan(takeFrames(w, 'right', { wobble: wobble(refs, .5) }));
         assert.equal(p.sides.length, w === 'YES' ? 1 : 2);
         for (const speed of ['normal', 'slow', 'fast']) for (let i = 0; i < 10; i++) {
            const f = takeFrames(w, 'right', { wobble: wobble(rr), speed });
            assert(passes(p, J.unpackFrames(pack(f))), w + ' ' + speed + ' ' + i);
         }
         const rand = mulberry(9);
         for (const kind of (w === 'WANT' ? ['noTravel'] : w === 'YES' ? ['still', 'once'] : ['still'])) {
            for (let i = 0; i < 30; i++) {
               let f = takeFrames(w, 'right', { wobble: wobble(rand), cycles: kind === 'once' ? 1 : 2 });
               if (kind === 'noTravel') f = f.map(x => Object.fromEntries(p.sides.map(h =>
                  [h, x[h].map(([a,b,c]) => [a,b,c - x[h][0][2] + (f[0][h][0][2]+f[89][h][0][2])/2])])));
               if (kind === 'still') f = repeat(f[20]);
               assert(!passes(p, J.unpackFrames(pack(f))), w + ' ' + kind);
            }
         }
      }
   });
   check('follow moves with a wrong finger while corrections point to that finger at the matched phase', () => {
      const p = plan(example('YES'));
      const bad = track(p, takeFrames('YES', 'fingerA'));
      assert(bad.some(v => v.done));
      assert(bad.some(v => v.error.e > 1 && v.error.finger === 4 && v.error.hand === 'right'));
      const correct = track(plan(example('PLAY')), takeFrames('PLAY', 'right', { speed: 'fast' }));
      assert(correct.every(v => v.error.e < 1));
   });
   check('a small incidental twist cannot pin a pointing hand to the far side on its return', () => {
      const pointing=(x,a)=>({wrist:[x,-.26,-.39],curl:[.03,.87,.90,.92],
         N:[-Math.cos(a),0,-Math.sin(a)],D:[Math.sin(a),0,-Math.cos(a)]});
      const ref=series(t=>{
         const u=(1-Math.cos(t*2*Math.PI))*.5;
         return pointing(-.09+.40*u,(u-.5)*.45);
      });
      const p=plan(ref), plain=M.follow(p), logged=M.follow(p);
      const back=series(t=>pointing(.31-.40*t,.225));
      let info;
      for(const f of [...ref.slice(0,45),...repeat(ref[44],70),...back]){
         info={};
         assert.deepEqual(logged(f,false,info),plain(f));
      }
      assert.equal(info.part,1);
      assert(info.axes.rightW.travel>.9 && info.axes.rightR.travel<.1);
      assert(info.axes.rightW.endRatio<1 && info.axes.rightR.endRatio>1);
      assert(info.axes.rightW.drives && !info.axes.rightR.drives);
      assert(info.done && info.near && info.error.e<1);
      assert(info.target.right.w[0]<0 && back.at(-1).right[0][0]<0);
      const fixed=ref.map(f=>({right:makeHand(pointing(f.right[0][0],0))}));
      assert(passes(p,fixed));
      assert(!passes(p,[...fixed.slice(0,45),...repeat(fixed[44])]));
      assert(!passes(p,ref.map((f,i)=>({right:makeHand(pointing(-.09,(i/89-.5)*.45))}))));
      const short=series(t=>pointing(-.06+.045*(1-Math.cos(t*2*Math.PI)),.21*Math.cos(t*2*Math.PI)));
      assert(passes(plan(short),short.map(f=>({right:makeHand(pointing(f.right[0][0],0))}))));
   });
   check('ordinary differences in reach and depth still allow a reversal without rewarding tiny sweeps', () => {
      for(const width of [.12,.22,.40]){
         const path=(extent,tilt=0)=>series(t=>{
            const u=(1-Math.cos(t*Math.PI*2))/2;
            return {wrist:[-.06+u*extent,-.27+tilt*u,-.39+.02*u]};
         });
         const p=plan(path(width)), shorter=path(.81*width,.035);
         assert(passes(p,shorter),'shorter sweep, '+width);
         assert(!passes(p,path(.45*width)),'no half stroke');
         assert(!passes(p,shorter.slice(0,50)));
      }
      const drift=series(t=>({wrist:[.07+.18*t,-.23+.06*t,-.37]}));
      assert(passes(plan(sweep),drift));
      assert(!passes(plan(sweep),series(t=>({wrist:[.07+.18*t,-.23+.20*t,-.37]}))));
   });
   check('turning remains essential in a rotation-led gesture with incidental wrist motion', () => {
      const path=series(t=>({wrist:[.1+.06*t,-.25,-.37],N:[Math.sin(t*1.4),Math.cos(t*1.4),0]}));
      const p=plan(path);
      assert(passes(p,series(t=>({wrist:[.1,-.25,-.37],N:[Math.sin(t*1.4),Math.cos(t*1.4),0]}))));
      assert(!passes(p,series(t=>({wrist:[.1+.06*t,-.25,-.37]}))));
   });
   check('fast paired rotations keep both reversals at 30 Hz without bridging a gap or a jump', () => {
      const spin=(cycles,delay=0)=>Array.from({length:26+12*cycles},(_,i)=>{
         const turn=(side,offset)=>{
            const u=cg.clamp((i-12-offset)/12,0,cycles);
            const a=(1-Math.cos(2*Math.PI*u))*65*Math.PI/180*(side==='left'?-1:1);
            return makeHand({side,wrist:[side==='left'?-.1:.1,-.26,-.38],N:[Math.sin(a),Math.cos(a),0]});
         };
         return {left:turn('left',delay),right:turn('right',0)};
      });
      for (const delay of [0,1]) {
         const path=spin(2,delay), p=plan(path);
         assert(passes(p,path),'two observed wrist rotations');
         const logged=M.follow(p);
         const traces=path.map(f=>{const t={};logged(f,false,t);return t;});
         assert(traces.some(t=>t.interpolated));
         for (const t of traces) assert.equal(t.span[0],p.parts[t.part].a);
         assert(!passes(p,spin(1,delay)),'one rotation is still just one');
         assert(!passes(p,[path[0],path[18],path[24],path[30],...repeat(path[36])]));
         const next=M.follow(p), trace={};
         next(path[12]);next(path[13]);next({});next(path[15],false,trace);
         assert(!trace.interpolated && trace.gap);
      }
      const tail=spin(2).slice(0,35);
      assert(track(plan(tail),[...tail,...repeat(tail.at(-1),8)]).at(-1).done,'smoothing must preserve a moving last frame');
   });
   check('a continuous wrist turn needs no mid-arc stop, including a late hand and a wider return', () => {
      const spin=({cycles=3,hz=30,angle=130,period=.4,lag=0,offset=0,axisTilt=0,still,noise=0}={})=>{
         const rand=mulberry(82);
         return Array.from({length:Math.round((.72+period*cycles+lag)*hz)},(_,i)=>{
            const turn=side=>{
               const sign=side==='left'?-1:1;
               const u=cg.clamp((i/hz-.35-(sign<0?lag:0))/period,0,cycles);
               const a=(offset+(side===still?0:angle)*.5*(1-Math.cos(2*Math.PI*u)))*Math.PI/180;
               const axis=cg.normalize([.49+axisTilt,.79*sign,.24]);
               return makeHand({side,wrist:[sign*.15,-.22,-.20],noise:noise && {rms:noise,r:rand},
                  N:rotAbout(axis,a,[-.86*sign,-.16,-.46]),D:rotAbout(axis,a,[-.1*sign,.88,-.48])});
            };
            return {left:turn('left'),right:turn('right')};
         });
      };
      const p=plan(spin());
      assert.equal(p.parts.length,6,'three back-and-forth turns should have six strokes');
      const wide={cycles:1,angle:180,period:1.45};
      const widePlan=plan(spin(wide));
      assert(passes(widePlan,spin(wide)));
      assert(!passes(widePlan,spin({...wide,angle:-180})),'a half turn needs the right direction');
      const tryAt=options=>{
         const step=M.follow(p), frames=spin(options);
         return frames.map(f=>step(f,false,undefined,1/options.hz)).at(-1).done;
      };
      for(const hz of [30,72,90]) {
         const options={hz,lag:.055,period:.64,angle:142,axisTilt:.08,offset:-7,noise:.0015};
         assert(tryAt(options),'larger turn with staggered hands at '+hz+' Hz');
         assert(tryAt({...options,angle:108}),'shorter turn with staggered hands at '+hz+' Hz');
         assert(!tryAt({...options,cycles:2}));
         assert(!tryAt({...options,angle:44}));
         assert(!tryAt({...options,angle:-100}));
         for (const still of J.HANDS) assert(!tryAt({...options,still}));
      }
   });
   check('a small final turn can settle a little short, but must actually return', () => {
      const path=fraction=>series(t=>{
         const a=.9*(t<.5 ? 2*t : 1-(2*t-1)*fraction);
         return {wrist:[.1,-.26,-.38],N:[Math.sin(a),Math.cos(a),0]};
      });
      const p=plan(path(1));
      assert(passes(p,path(.74)));
      assert(!passes(p,path(.5)));
      assert(!passes(p,path(0)));
   });
   check('stopping freezes the guide and the entire pose is sampled from one bounded future instant', () => {
      for (const path of [sweep, circle, curl, example('PLAY'), example('YES')]) {
         const p = plan(path), frames = track(p, path);
         assert(frames.some(v => v.lead > v.at));
         for (const v of frames) {
            assert(v.lead - v.at <= 9.001 && v.lead >= v.at);
            for (const h of p.sides) {
               const a = J.measure(M.sample(p,v.at)[h],h), b = J.measure(M.sample(p,v.lead)[h],h);
               assert(Math.hypot(...a.w.map((x,k) => x-b.w[k])) <= .041);
               assert(J.handError(a,b,{ ...J.TOL, palmDeg:16.5, finger:.4, thumb:.5 }).e <= 1.01, 'rotation or finger lead');
            }
         }
      }
      const frozen = track(plan(sweep), [...sweep.slice(0,27), ...repeat(sweep[27])]);
      assert.equal(frozen.at(-1).lead, frozen.at(-55).lead);
   });
   check('a hand that reappears at the end must visibly travel again', () => {
      const stream = [...sweep.slice(0,10), ...repeat({},15), ...repeat(sweep[89])];
      assert(!passes(plan(sweep),stream));
      assert(!passes(plan(sweep),sweep.slice(0,56)));
      assert(!passes(plan(sweep),[sweep[0],...repeat(sweep[89])]),'one jump is not a stroke');
      assert(passes(plan(sweep),[...sweep.slice(0,36),{},...sweep.slice(36)]),'a single missed frame is recoverable');
   });
   check('short finger strokes can finish quickly after a visible start, never through a gap or one jump', () => {
      const finger=u=>({right:makeHand({wrist:[.1,-.25,-.38],curl:[u,0,0,0]})});
      const f=[...repeat(finger(0),14),...[.25,.5,.75].map(finger),...repeat(finger(1),14)];
      const p=plan(f);
      const trial=parts=>[...repeat(finger(0),4),...parts,...repeat(finger(1),10)];
      assert(passes(p,trial([finger(.26)])));
      assert(!passes(p,trial([])));
      assert(!passes(p,trial([finger(.26),{}])));
   });
   check('the guide demonstrates the full turning pose before asking for the return', () => {
      for(const word of ['YES','PLAY']) {
         const path=example(word), p=plan(path), turn=p.parts[0].b;
         const step=M.follow(p), before=path.slice(0,turn-1).map(stepFrame=>step(stepFrame));
         assert(before.every(v=>v.lead<=turn && v.part===0));
         assert(before.some(v=>v.lead===turn),'the peak is actually displayed');
         assert(passes(p,takeFrames(word,'right',{amp:.93,speed:'fast'})));
      }
   });
   check('the guide turns from the learner’s accepted peak without waiting for a long backtrack', () => {
      const path=w=>series(t=>({wrist:[-.13+w*(1-Math.cos(2*Math.PI*t))*.5,-.26,-.39]}));
      const ref=plan(path(.40)), shorter=path(.32);
      for(const hz of [30,90]) {
         const step=M.follow(ref);
         const run=f=>step(f,false,undefined,1/hz);
         shorter.slice(0,45).forEach(run);
         const waiting=repeat(shorter[44],Math.ceil(.32*hz)).map(run);
         assert.equal(waiting.at(-1).part,1);
         assert(!waiting.some(v=>v.done));
         assert(shorter.slice(45).map(run).some(v=>v.done));
      }
      assert.equal(track(ref,shorter.slice(0,53)).at(-1).part,1);
      assert(!passes(ref,[...path(.2),...repeat(shorter[0])]));
   });
   check('a slow shorter stroke has no visible lurch out to the teacher’s turn or finish', () => {
      const path=w=>series(t=>({wrist:[-.13+w*(1-Math.cos(2*Math.PI*t))*.5,-.26,-.39]}));
      const p=plan(path(.40)), f=path(.32);
      const seq=track(p,f).map((v,i)=>[M.sample(p,v.lead).right[0][0],f[i].right[0][0],v]);
      assert(seq.every(([x,real])=>Math.abs(x-real)<.052));
      assert(seq.every(([x],i)=>!i || Math.abs(x-seq[i-1][0])<.055));
   });
   check('jitter in a slow recording still leaves a visible half-step and survives a second load', () => {
      const ref=plan(takeFrames('WANT','right',{speed:'slow',noise:{rms:.003,r:mulberry(7)}}));
      const step=M.follow(ref);
      const frames=takeFrames('WANT','right',{speed:'slow'}).map(f=>step(f)).slice(24,57);
      const average=frames.reduce((n,f)=>n+f.lead-f.at,0)/frames.length;
      assert(average>5 && average<=9,'average lead '+average);
      assert(frames.every(f=>f.lead>=f.at));
      const reloaded=M.prepare(ref.source);
      assert.deepEqual(reloaded.frames,ref.frames);
   });
   check('noise at a turn does not steal part of the next stroke', () => {
      const r=mulberry(14);
      for(let i=0;i<50;i++){
         const p=plan(takeFrames('YES','right',{noise:{rms:.003,r},speed:'slow'}));
         const fs=takeFrames('YES','right',{noise:{rms:.003,r},wobble:wobble(r),speed:i%2?'fast':'slow'});
         assert(passes(M.fit(p,fs[0]),fs),'trial '+i);
      }
   });
   check('fit respects the recorded strokes, even when rescaling a small gesture', () => {
      const short=series(t=>({wrist:[.1+t*.07,-.25,-.42]}));
      for (const path of [short,sweep,circle]) {
         const ref=plan(path), smaller=path.map(f=>({right:f.right.map(p=>p.map(x=>x*.83))}));
         const fitted=M.fit(ref,smaller[ref.start]);
         assert.deepEqual(fitted.parts.map(p=>[p.a,p.b]),ref.parts.map(p=>[p.a,p.b]));
         assert(Math.abs(fitted.frames[ref.start].right[0][2]-smaller[ref.start].right[0][2])<.002);
         assert(passes(fitted,smaller.slice(fitted.start)));
      }
   });
   check('intermittent visibility of an idle hand does not spoil a one-handed take', () => {
      const p=plan(sweep.map((f,i)=>({...f,left:i>12?IDLE_OPEN('left'):null})));
      assert.deepEqual(p?.sides,['right']);
      const lost=example('WANT').map((f,i)=>({...f,left:i>40?null:f.left}));
      assert.equal(plan(lost),null,'do not silently discard a moving hand');
   });
   const S = await load('js/scenes/hands/session.js');
   const head = { o:[.4,1.63,-.6], d:[.8,-.27,-.6] };
   const chair = u => {
      const yaw=Math.atan2(head.d[0],-head.d[2])+.63*u;
      return {o:[head.o[0]+.14*u,head.o[1]-.09*u,head.o[2]+.3*u],d:[Math.sin(yaw),-.27-u,-Math.cos(yaw)]};
   };
   const open = { left:IDLE_OPEN('left'),right:IDLE_OPEN('right') };
   const fists = { left:FISTS('left'),right:FISTS('right') };
   const file = {v:1,id:'f'.repeat(32),frames:pack(sweep)};
   const palms = Object.fromEntries(J.HANDS.map(side=>[side,makeHand({
      side,wrist:[side==='left'?-.16:.16,-.27,-.37],curl:[.12,.15,.16,.2]
   })]));
   const closed = Object.fromEntries(J.HANDS.map(side=>[side,FISTS(side,{kind:'relaxed',y:-.28,z:-.37})]));
   const launch = (options,log) => {
      const session = S.createPractice(options);
      let view, now = 0;
      const effects = [];
      const give = (poses, dt = 1/30, camera = head) => {
         const hands = {}, origin=J.bodyOf(camera);
         for (const h of J.HANDS) if (poses[h]) hands[h] = {joints:poses[h].map(x=>J.fromBody(origin,x))};
         const frame={t:now+=dt,head:camera,hands}, trace=log && {};
         view = session.step(frame,trace);
         const copy=[view.title,view.detail,view.extra,view.timeline?.tally,...(view.timeline?.labels||[]),
            ...view.shelf.map(item=>item.label)].join(' ');
         assert.doesNotMatch(copy,/[\p{Script=Han}]|\b(?:undefined|null)\b/u);
         log?.frame(frame,view,trace);
         if (view.publish || view.keep || view.result) effects.push(view);
         return view;
      };
      const hold = (f, n) => {for(let i=0;i<n;i++) give(f); return view;};
      const wait = (phase,f,n=180) => {
         while(n-- > 0 && view.phase !== phase) give(f);
         assert.equal(view.phase,phase,view.title + ' ' + view.detail + ' expected ' + phase + ', at ' + now);
         return view;
      };
      const twice = (h = 'right') => {
         hold(open,8);
         for (let i=0; i<2; i++) {hold({...open,[h]:IDLE_PINCH(h)},5);hold(open,4);}
         return view;
      };
      const record = (path) => {
         twice(); wait('record',path[0]);
         for(const f of path) give(f);
         hold(path.at(-1),32);
         return view;
      };
      const pull = (distance, lost=false) => {
         const at = view.shelf[0].center;
         const point = d => {
            const j = IDLE_PINCH('right'), anchor=j[9];
            return {right:j.map(p=>p.map((x,k)=>x+at[k]-anchor[k]+(k===2?d:0)))};
         };
         hold(open,6);hold(point(0),5);hold(point(distance),5);
         return give(lost?{}:open);
      };
      return {give,hold,wait,twice,record,pull,session,effects,view:()=>view};
   };
   const create = (options,log) => {
      const a=launch(options,log);
      a.hold(palms,20);a.hold(closed,8);
      assert.equal(a.view().phase,'shelf');
      return a;
   };
   // A small preparation followed by complete, mirrored wrist turns. No word or clip metadata.
   const turnSequence=(strokes=6,prep=28,start=0)=>Array.from({length:24+strokes*12},(_,i)=>{
      const u=cg.clamp(i/12), angle=(prep*(1-u)+43*(1-Math.cos(Math.PI*cg.clamp((i-12)/12,0,strokes))))*Math.PI/180;
      return Object.fromEntries(J.HANDS.map(side=>{
         const sign=side==='right'?1:-1, a=sign*(angle+start);
         return [side,makeHand({side,wrist:[sign*.17,-.25,-.40],N:[Math.sin(a),0,Math.cos(a)],D:[0,1,0]})];
      }));
   });
   const pick=(path,options,log)=>{
      const a=create(options,log);
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
      return a;
   };
   check('a second round recovers when tracking returns with one wrist already turned', () => {
      const path=turnSequence(), a=pick(path);
      a.wait('follow',path[0]);
      for (const f of path) a.give(f);
      a.wait('finish',path.at(-1));
      a.wait('ready',{});
      a.wait('follow',path[0]);
      a.wait('ready',{left:path[0].left},12);
      const early={left:turnSequence(6,28,-38*Math.PI/180)[0].left,right:path[4].right};
      a.hold(early,20);
      a.hold(path[0],10);
      assert.equal(a.view().timeline.index,0);
      for (const f of path.slice(0,18)) a.give(f);
      assert.equal(a.view().timeline.index,1,'the next visible turn must leave the preparation');
      for (const f of path.slice(18)) a.give(f);
      assert.equal(a.effects.length,2);
      assert.equal(a.effects[1].timeline.progress,1);
   });
   check('a wider first reversal still requires three actual paired turns', () => {
      const path=turnSequence(), p=plan(path);
      // Continue past the preparation, then roll both wrists back with a temporary tilt.
      const wide=Array.from({length:20},(_,i)=>{
         const u=i<8 ? -(i+1)*5 : -40+(i-7)*10.5;
         const tilt=33*Math.PI/180*Math.min(1,(i+1)/7,(20-i)/7);
         return Object.fromEntries(J.HANDS.map(side=>{
            const sign=side==='right'?1:-1, a=sign*u*Math.PI/180, wrist=path[0][side][0];
            const j=makeHand({side,wrist,N:[Math.sin(a),0,Math.cos(a)],D:[0,1,0]});
            return [side,j.map(x=>cg.add(wrist,rotAbout([1,0,0],sign*tilt,cg.subtract(x,wrist))))];
         }));
      });
      const trial=[...path.slice(0,13),...wide,...path.slice(25)];
      assert(passes(p,trial),'a visible return from a wider peak must count');
      assert(!passes(p,trial.slice(0,-24)),'one return short');
      for (const h of J.HANDS) assert(!passes(p,trial.map(f=>({...f,[h]:path[0][h]}))));
   });
   check('a modest angle offset works both from rest and after rolling back into position', () => {
      const p=plan(turnSequence()), shifted=turnSequence(6,28,15*Math.PI/180);
      assert(passes(p,shifted));
      const back=shifted.slice(0,13).reverse();
      assert(passes(p,[...back,...shifted]),'rolling slightly past the start must not cost a repetition');
   });
   check('bringing both wrists back to the start cannot complete a short turn', () => {
      const path=turnSequence(0), p=plan(path);
      const approach=turnSequence(0,28,28*Math.PI/180).slice(0,13);
      const settled=[...approach,...repeat(path[0],12)];
      assert(!passes(p,settled),'only returned to the start');
      assert(passes(p,[...settled,...path]),'the actual turn can begin immediately');
      assert(passes(p,[approach[0],...settled.slice(13),...path]),'a quick correction never strands the learner');
   });
   check('a short preparation and three paired turns count only completed returns, never a preview', () => {
      const path=turnSequence(), a=pick(path);
      const start=a.view().timeline;
      assert(start,'show the whole exercise before the first move');
      assert.equal(start.pairs,3);
      assert.equal(start.labels.length,4);
      assert.match(start.labels[0],/start/i);
      assert.match(start.tally,/3 reps/);
      a.wait('follow',path[0]);
      const guided=path.slice(0,29).map(f=>a.give(f));
      const halfway=guided.at(-1).timeline;
      assert.equal(halfway.index,1);assert.equal(halfway.half,1);
      assert.match(halfway.tally,/Rep 1 of 3/);
      assert(halfway.progress>0 && halfway.progress<1);
      const replay=a.hold(path[28],78);
      assert(replay.replaying);
      assert.deepEqual(replay.timeline,halfway);
      assert.equal(a.give({}).timeline.index,1,'a blink keeps the count');
      a.give(path[28]);
      const rest=path.slice(29).map(f=>a.give(f));
      const second=rest.find(v=>v.timeline?.index===2);
      assert.equal(second.timeline.half,0);
      assert.match(second.timeline.tally,/Rep 2 of 3/);
      const last=rest.filter(v=>v.phase==='follow'&&v.timeline?.index===3);
      assert(last.some(v=>v.trail && /Last rep/i.test(v.title+v.detail+v.timeline.tally)));
      assert(last.some(v=>v.trail && v.timeline.half && /stop/i.test(v.title+v.detail)));
      assert(last.some(v=>!v.trail && /Hold/i.test(v.title)));
      const end=a.effects.at(-1);
      assert.equal(end.timeline.tally,'3 reps done');
      assert.deepEqual(end.result.levels,[1,1,1,1,1,1,1],'the original seven scores are preserved');
      const next=a.wait('ready',{});
      assert.equal(next.timeline.index,0);
      assert.equal(next.timeline.progress,0);
   });
   check('repeat detection uses the active hands, return direction and amplitude, not segment count', () => {
      for(const [path,n] of [[turnSequence(6,0),3],[example('PLAY'),2],[example('YES'),2]]){
         const t=pick(path).view().timeline;
         assert.equal(t.pairs,n);assert.equal(t.labels.length,n);
      }
      const sweepBack=series(t=>({wrist:[.12*Math.cos(t*4*Math.PI),-.25,-.38]}));
      assert.equal(pick(sweepBack).view().timeline.pairs,2);
      const broken=turnSequence(5,0);
      const uneven=series(t=>({wrist:[.05*Math.cos(t*4*Math.PI)+.24*t,-.23,-.37]}));
      for(const path of [circle,broken,uneven,curl,sweep]){
         const t=pick(path).view().timeline;
         assert.equal(t.pairs,0);
         assert.equal(t.labels.length,plan(path).parts.length);
      }
   });
   check('a recorded pause owns its own step during demonstration and practice', () => {
      const path=paused(true), a=pick(path,{isShared:()=>true});
      const preview=a.hold({},52);
      assert.equal(preview.phase,'demo');
      assert.match(preview.title,/Watch/);
      assert.equal(preview.timeline.index,1);
      assert.equal(a.wait('ready',{}).timeline.progress,0);
      const start=a.wait('follow',path[0]);
      assert.deepEqual(start.timeline.labels,['Right','Hold','Left']);
      const run=path.map(f=>a.give(f));
      assert(run.filter(v=>v.hold!==undefined).every(v=>v.timeline.index===1 && v.timeline.progress===v.hold));
      assert(run.some(v=>v.timeline?.index===2 && /left/i.test(v.title)));
      const end=a.wait('finish',path.at(-1));
      assert.equal(end.timeline.tally,'3 steps done');
      assert.deepEqual(a.effects[0].result.levels,[1,1]);
   });
   check('a blink freezes the pause ring and the independent finish instruction', () => {
      const path=paused(true);
      for(const solo of [false,true]) {
         const a=pick(path,solo?{progress:()=>({levels:[3,3]})}:{});
         a.wait('follow',path[0]);
         for (const f of path) {
            const v=a.give(f);
            if (solo ? v.title.startsWith('Hold still') : v.hold>.2) break;
         }
         const at=a.view(), blink=a.give({});
         assert.match(at.title,solo?/Hold/i:/Hold here/);
         assert.equal(blink.hold,at.hold);
         assert.equal(blink.title,at.title);
         assert.deepEqual(blink.timeline,at.timeline);
         assert(!blink.result && !blink.trail);
         if (solo) assert(!blink.guide && !blink.timeline);
      }
   });
   check('resting at a matching start and finish does not launch a new round', () => {
      for(const path of [example('PLAY'),paused(true)]) {
         const a=pick(path);
         a.wait('follow',path[0]);
         for(const f of path) a.give(f);
         a.wait('finish',path.at(-1));
         a.hold(path.at(-1),35);
         a.give({});
         const rest=a.hold(path.at(-1),75);
         assert.equal(rest.attempt,1);
         assert(!rest.guide && !rest.trail && !rest.replaying);
         assert.match(rest.title+rest.detail,/lower/i);
         const relaxed=Object.fromEntries(plan(path).sides.map(h=>
            [h,path.at(-1)[h].map(([x,y,z])=>[x,y-.13,z])]));
         assert.equal(a.hold(relaxed,35).attempt,1,'relaxing both wrists cannot request another round');
         a.hold({},12);
         const next=a.wait('follow',path[0],30);
         assert.equal(next.attempt,2);
         assert.equal(next.timeline.index,0);
         assert.equal(a.effects.length,1);
      }
   });
   check('after a round, lowering tracked hands is a break until the learner raises them again', () => {
      const path=turnSequence(), a=pick(path);
      a.wait('follow',path[0]);
      for (const f of path) a.give(f);
      a.wait('finish',path.at(-1));
      const lower=dy=>Object.fromEntries(J.HANDS.map(h=>[h,path[0][h].map(([x,y,z])=>[x,y-dy,z])]));
      const loweredEnd=Object.fromEntries(J.HANDS.map(h=>[h,path.at(-1)[h].map(([x,y,z])=>[x,y-.13,z])]));
      assert.equal(a.hold(loweredEnd,85).attempt,1);
      for (const frame of [lower(.29),{},lower(.25)]) {
         const v=a.hold(frame,75);
         assert.equal(v.attempt,1);
         assert(!v.hint && !v.trail && !v.replaying);
         assert.match(v.title,/when ready/i);
      }
      assert.equal(a.wait('follow',lower(.13)).attempt,2,'an intentional restart keeps the usual height tolerance');
      assert.equal(a.effects.length,1);
   });
   check('a missed rest marks the pause without penalizing the following movement', () => {
      const path=paused(true),a=pick(path);
      a.wait('follow',path[0]);
      for (const f of [...path.slice(0,30),...path.slice(52)])a.give(f);
      a.wait('finish',path.at(-1));
      const result=a.effects[0];
      assert.deepEqual(result.result.levels,[0,1]);
      assert.deepEqual(result.timeline.review,[1]);
      assert.match(result.detail,/hold/i);
      a.hold(path.at(-1),55);
      assert.equal(a.view().attempt,1);
      assert(!a.view().trail);
      a.hold(fists,40);
      assert.equal(a.view().phase,'shelf');
   });
   check('horizontal sweeps and finger repetitions never ask the learner to turn a wrist', () => {
      const sweeps=series(t=>({wrist:[.12*Math.cos(t*4*Math.PI),-.25,-.38]}));
      const bends=series(t=>({wrist:[.12,-.25,-.37],curl:[.5-.49*Math.cos(t*4*Math.PI),0,0,0]}));
      for(const path of [sweeps,bends]){
         const a=pick(path);
         a.wait('follow',path[0]);
         const cues=path.map(f=>a.give(f)).filter(v=>v.trail);
         assert.equal(cues[0].timeline.pairs,2);
         assert(!cues.some(v=>/\bturn\b/i.test(v.detail)));
         assert(cues.some(v=>/Last rep.*stop/i.test(v.detail)));
      }
   });
   check('a distinct first move is not silently counted as a preparation', () => {
      const path=turnSequence(4,0).map((f,i)=>Object.fromEntries(J.HANDS.map(h=>[
         h,f[h].map(([x,y,z])=>[x+.16*cg.clamp(1-i/10),y,z])
      ])));
      const steps=pick(path).view().timeline;
      assert.equal(steps.labels.length,5);
      assert.match(steps.labels[0],/left/i);
      assert.equal(steps.pairs,0);
   });
   check('mirrored wrist rolls still say out and back when the palms face each other', () => {
      const path=turnSequence(6,28,-2.14),a=pick(path);
      a.wait('follow',path[0]);
      const last=path.map(f=>a.give(f)).filter(v=>v.trail && v.timeline.index===3);
      assert.match(last[0].title,/turn both.*out/i);
      assert.match(last.at(-1).title,/turn.*in/i);
      assert.match(last.at(-1).detail,/turn back and stop/i);
   });
   check('fast wrist turns keep one readable instruction while the arrows reverse', () => {
      const path=turnSequence().filter((_,i)=>i%2===0), a=pick(path);
      a.wait('follow',path[0]);
      const views=path.map(f=>a.give(f)).filter(v=>v.trail);
      const first=views.filter(v=>v.timeline.index===1);
      assert.equal(new Set(first.map(v=>v.title+v.detail)).size,1);
      assert.match(first[0].title+first[0].detail,/turn.*out and back/i);
      assert(cg.dot(first[0].trail.right.axis,first.at(-1).trail.right.axis)<0);
      assert(views.filter(v=>v.timeline.index===3).every(v=>/turn back and stop/i.test(v.detail)));
   });
   check('a last return keeps its stop instruction when waiting and during a replay', () => {
      const path=turnSequence(),a=pick(path);
      a.wait('follow',path[0]);
      for(const f of path.slice(0,75))a.give(f);
      for(const n of [23,55]) {
         const v=a.hold(path[74],n);
         assert.equal(v.timeline.half,1);
         assert.match(v.title+v.detail,/stop/i);
         assert(v.trail && !v.result);
      }
   });
   // The private recordings stay in runs/. These frame ranges belong only to this session.
   const {existsSync,readFileSync}=require('node:fs');
   const sampleFile=n=>'runs/handtest/20261213-132554-00'+n+'.json';
   if ([3,4,6,8].every(n=>existsSync(sampleFile(n)))) {
      const recorded=n=>J.unpackFrames(JSON.parse(readFileSync(sampleFile(n),'utf8')).frames);
      const practice=(ref,trial)=>{
         const a=create();
         a.session.library([{...file,frames:pack(ref)}]);a.give(open);a.pull(.12);
         a.wait('follow',trial[0]);
         for (const f of trial) a.give(f);
         a.hold(trial.at(-1),12);
         return a.effects.at(-1)?.result;
      };
      check('local handtest recordings — all six pairings of independently recorded pulls', () => {
         const pulls=[[4,42,53],[6,42,54],[8,48,59]].map(([n,start,end])=>{
            const f=recorded(n).slice(start,end+1);
            return [...repeat(f[0],15),...f,...repeat(f.at(-1),15)];
         });
         for (const ref of pulls) for (const trial of pulls) if (ref!==trial)
            assert(practice(ref,trial)?.levels.every(level=>level===1));
      });
      check('local handtest recording — 30 Hz wrist turns with and without a return', () => {
         const f=recorded(3), start=plan(f).start;
         assert(practice(f,f.slice(start))?.levels.every(level=>level===1));
         assert(!practice(f,[...f.slice(start,56),...f.slice(70)]));
      });
   }
   check('entry waits for two upturned open palms, then blue hands descend from the opposite side', () => {
      const a=launch();
      a.session.library([file]);
      assert.match(a.give({}).title,/palms up/i);
      for(const pose of [fists, {left:palms.left}, {...palms,left:makeHand({side:'left',N:[0,-1,0]})}]){
         const v=a.hold(pose,40);
         assert.equal(v.phase,'welcome');
         assert(!v.guide && !v.shelf.length);
      }
      a.twice();
      assert.equal(a.view().phase,'welcome');
      a.hold({},14);
      const mid=a.hold(palms,8), rest=a.hold(palms,18);
      assert(mid.alpha>0 && mid.alpha<rest.alpha);
      assert.match(rest.title,/fists/i);
      for(const h of J.HANDS) {
         const blue=rest.guide[h], real=palms[h];
         assert(mid.guide[h][0][1]>blue[0][1]);
         const m=J.measure(blue,h==='left'?'right':'left');
         assert(m.n[1]<-.91 && m.d[2]>.88, 'the other person faces the learner');
         assert(blue[0][2]<real[14][2]-.05,'the partner’s wrist remains beyond the learner’s fingers');
      }
      const moving={...palms,right:palms.right.map(([x,y,z])=>[x+.073,y,z])};
      const shift=v=>v.guide.right[11][0]-rest.guide.right[11][0];
      assert(shift(a.give(moving))<.024,'a sudden hand movement cannot drag the partner along');
      assert(Math.abs(shift(a.hold(moving,12))-.073)<.008,'settle gently back onto the hand');
      assert.equal(a.hold({...closed,left:palms.left},15).phase,'welcome');
      assert.equal(a.give(closed).phase,'welcome');
      const enter=a.wait('shelf',closed,8);
      assert(enter.burst?.left && enter.burst?.right && !enter.guide);
      assert.equal(enter.shelf.length,1);
      assert.equal(a.effects.length,0);
      assert(!a.give(closed).burst);
   });
   check('the partner reaches to the finger roots, including tilted hands of different sizes', () => {
      for(const size of [.78,1,1.25])for(const bend of [0,.15,.25]){
         const a=launch(), f={};
         for(const side of J.HANDS){
            const x=side==='left'?-.14:.14;
            const j=makeHand({side,curl:Array(4).fill(bend),N:[x,.96,.18],D:[x,0,-1]});
            f[side]=j.map(p=>p.map((v,k)=>v*size+[x,-.23,-.31][k]));
         }
         const v=a.hold(f,35);
         for(const side of J.HANDS){
            const real=f[side], blue=v.guide[side], {n}=J.measure(real,side);
            const axis=cg.normalize(cg.subtract(cg.mix(real[6],real[21],.5),real[0]));
            const along=p=>cg.dot(cg.subtract(p,real[0]),axis);
            const root=cg.mix(real[11],real[16],.5);
            assert(along(blue[0])>along(real[14])+.054*size);
            for(const [i,k] of [[9,21],[14,16],[19,11],[24,6]]){
               const tip=blue[i], base=blue[i-3];
               const overlap=(along(base)-Math.max(along(tip),along(root)))/(along(base)-along(tip));
               assert(overlap>.80 && along(tip)<along(root)+(i===24?.029:.016)*size,'fingers reach the roots');
               assert(cg.dot(cg.subtract(tip,real[k]),n)>.008*size);
               const gap=Math.min(...[tip,blue[i-1],blue[i-2]].flatMap(p=>real.slice(k,k+4).map(q=>cg.distance(p,q))));
               assert(gap>.009*size && gap<.032*size);
            }
         }
      }
   });
   check('the partner has a separate hand pose, opens on approach and settles before the fist cue', () => {
      const a=launch(), poses=[];
      for(let i=0;i<90;i++)poses.push(a.give(palms,1/90));
      const arrival=poses.find(v=>v.alpha>.15), rest=poses.at(-1);
      assert(!arrival.title && rest.title.includes('fists'));
      const tip=v=>v.guide.right[14], curl=v=>J.measure(v.guide.right,'left').f[2];
      assert(tip(arrival)[2]<tip(rest)[2]-.060 && tip(arrival)[1]>tip(rest)[1]+.05);
      assert(Math.max(...poses.filter(v=>v.guide).map(curl))-Math.min(...poses.filter(v=>v.guide).map(curl))>.055);
      const still=palms.right.slice(), changed=makeHand({wrist:still[0],curl:[.88,.33,.32,.12],thumb:.95});
      for (const i of [1,2,3,4,7,8,9,12,13,14,17,18,19])still[i]=changed[i];
      const after=a.hold({...palms,right:still},12);
      for(const [i,p] of after.guide.right.entries())assert(cg.distance(p,rest.guide.right[i])<.001);
      assert.equal(after.phase,'welcome');
   });
   check('tracking loss cannot unlock the shelf and a brief gap while closing both hands is recoverable', () => {
      const a=launch();
      a.hold(palms,20);a.hold({},15);
      assert(!a.hold(closed,25).guide);
      assert.equal(a.view().phase,'welcome');
      a.hold(palms,20);a.hold({right:palms.right},3);
      assert.equal(a.hold(closed,9).phase,'shelf');
      const b=launch();
      b.hold(palms,20);b.give(closed,.8);b.hold(closed,10);
      assert.equal(b.view().phase,'welcome');
   });
   check('pointing with both index fingers is not a fist, and palms can be held open at different heights', () => {
      const a=launch(), pointing={}, tilted={};
      for(const side of J.HANDS){
         const x=side==='left'?-.14:.14;
         const wrist=[x,side==='left'?-.22:-.31,-.34];
         tilted[side]=makeHand({side,wrist,N:[x*2,.93,.18],curl:[.2,.25,.3,.18]});
         pointing[side]=makeHand({side,wrist,curl:[0,.9,.9,.9]});
      }
      assert(a.hold(tilted,35).guide);
      assert.equal(a.hold(pointing,10).phase,'welcome');
      assert.equal(a.hold(closed,7).phase,'shelf');
   });
   check('a cupped hand gives the partner time to lift clear before the burst', () => {
      const a=launch();
      const rest=a.hold(palms,32);
      const cupped=Object.fromEntries(J.HANDS.map(side=>[side,makeHand({
         side,wrist:palms[side][0],curl:[.63,.65,.66,.66]
      })]));
      const next=a.give(cupped), v=a.hold(cupped,13);
      assert(v.guide && v.phase==='welcome');
      for(const side of J.HANDS) {
         const height=p=>p.guide[side][14][1]-rest.guide[side][14][1];
         assert(height(next)<.015 && height(v)>.035);
      }
      const back=a.hold(palms,16);
      assert(cg.distance(back.guide.right[14],rest.guide.right[14])<.002);
      assert.equal(a.hold(closed,7).phase,'shelf');
   });
   check('the partner lifts before curling fingers can pass through the palm', () => {
      const a=launch(), rest=a.hold(palms,45);
      let v;
      for(let i=1;i<=12;i++){
         const pose=Object.fromEntries(J.HANDS.map(side=>[side,makeHand({side,wrist:palms[side][0],
            curl:[.12,.15,.16,.2].map(c=>c+.24*i/12)})]));
         v=a.give(pose,1/72);
      }
      assert(v.guide.right[14][1]>rest.guide.right[14][1]+.031);
   });
   check('invalid head tracking breaks the opening gesture even if callbacks still arrive', () => {
      const a=launch();
      a.hold(palms,20);
      for(let i=0;i<20;i++)a.give({},1/30,null);
      assert.equal(a.hold(closed,12).phase,'welcome');
   });
   const {createHardware}=await load('js/scenes/handtest/hardware.js',{'../../global.js':'data:text/javascript,export%20let%20gltfRoot'});
   check('one cached wrist sample cannot finish a fist or move with a new headset pose', () => {
      const matrices={};
      const hw={getMatrix:(h,f,j)=>matrices[h][5*f+j]};
      const {hardwareFrame}=createHardware({handsWidget:hw,inverseRootMatrix:cg.mIdentity()});
      const a=S.createPractice();
      globalThis.window={isXR:()=>true,handtracking:true,isHandsPractice:()=>true};
      const step=(i,pose)=>{
         const camera=chair(i/60);
         if(pose)for(const h of J.HANDS)
            matrices[h]=pose[h].map(p=>cg.mTranslate(...J.fromBody(J.bodyOf(camera),p)));
         return a.step({...hardwareFrame(camera),t:i/60});
      };
      try {
         for(let i=0;i<36;i++)step(i,palms);
         const contact=step(36,closed);
         for(let i=37;i<45;i++){
            const v=step(i);
            assert.equal(v.phase,'welcome');
            assert.deepEqual(v.guide,contact.guide);
         }
         for(let i=45;i<54;i++)step(i,closed);
         assert.equal(step(54,closed).phase,'shelf');
      } finally { delete globalThis.window; }
   });
   check('the greeting runs only on scene entry, never on return or in a take', () => {
      const a=create();
      a.session.library([file]);a.hold(palms,22);
      assert.equal(a.view().phase,'shelf');
      a.pull(.12);a.hold(fists,35);
      assert.equal(a.view().phase,'shelf');
      assert(!a.hold(palms,22).guide);
      a.twice();a.wait('record',palms);a.hold(closed,15);
      assert.equal(a.view().phase,'record');
      assert.equal(launch().give({}).phase,'welcome');
   });
   check('entry tolerates different sizes, a gradual fist, tracking jitter and frame rates', () => {
      const r=mulberry(801);
      for(const hz of [15,30,72,90])for(const size of [.8,1.2]) {
         const a=launch();
         let seen=false;
         for(let i=0; i<hz*1.6; i++) {
            const t=i/hz, curl=Math.min(.84,.16+Math.max(0,t-.6)*2);
            const pose={};
            for(const side of J.HANDS){
               const wrist=[side==='left'?-.14:.14,-.26,-.34];
               const joints=makeHand({side,curl:Array(4).fill(curl),N:[.36,.91,.21],noise:{rms:.002,r}});
               pose[side]=joints.map(j=>j.map((x,k)=>x*size+wrist[k]));
            }
            const v=a.give(pose,1/hz);
            if(v.alpha>.8) seen=true;
            if(t<.7)assert.equal(v.phase,'welcome');
            if(v.burst)break;
         }
         assert(seen && a.view().burst && a.view().phase==='shelf');
      }
   });
   const looking=(pose,camera)=>Object.fromEntries(J.HANDS.filter(h=>pose[h]).map(h=>
      [h,pose[h].map(p=>J.toBody(J.bodyOf(camera),J.fromBody(J.bodyOf(head),p)))]));
   const glance=u=>({...chair(u),o:head.o});
   check('looking between hands does not steer a recording or its preview', () => {
      const a=create(), b=create();
      for(const s of [a,b]){s.twice();s.wait('record',sweep[0]);}
      for(let i=0;i<120;i++){
         const f=sweep[Math.min(i,89)], camera=glance(Math.sin(i/45));
         a.give(f);b.give(looking(f,camera),1/30,camera);
         assert.deepEqual(b.view().body.f,J.bodyOf(head).f);
      }
      a.twice(); b.twice();
      assert.deepEqual(b.effects[0].keep.frames,a.effects[0].keep.frames);
   });
   check('turning the head alone cannot move either the guide or the match', () => {
      for(const path of [sweep,example('WANT')]) {
         const a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         const start=a.view();
         for(let i=0;i<39;i++){
            const camera=glance(Math.sin(i/12)), v=a.give(looking(path[0],camera),1/30,camera);
            assert.deepEqual(v.body,start.body);
            assert(Math.abs(v.at-start.at)<.001 && !v.hint);
         }
         for(const [i,f] of path.entries()){
            const camera=glance(Math.sin(i/22));
            a.give(looking(f,camera),1/30,camera);
         }
         assert(a.effects[0].result.levels[0]===1);
      }
   });
   check('a delayed wrist movement cannot turn the practice space after a glance', () => {
      const path=example('WANT'), a=create();
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      const camera=glance(.7), body=a.view().body;
      for(let i=0;i<24;i++)a.give(looking(path[0],camera),1/30,camera);
      for(let i=0;i<25;i++){
         const arms=glance(i/24*.7);
         const pose=Object.fromEntries(J.HANDS.map(h=>[h,path[0][h].map(p=>J.toBody(J.bodyOf(camera),J.fromBody(J.bodyOf(arms),p)))]));
         assert.deepEqual(a.give(pose,1/30,camera).body,body);
      }
   });
   check('the eye arc of a head turn cannot complete an eight centimetre sideways gesture', () => {
      const path=series(t=>({wrist:[.12-.08*t,-.23,-.36]})), a=create(), body=J.bodyOf(head);
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      const start=a.view().at;
      for(let i=0;i<140;i++){
         const u=Math.min(1,i/55,(139-i)/45), yaw=u*.63, camera=glance(u);
         camera.o=J.fromBody(body,[.12*Math.sin(yaw),0,.12*(1-Math.cos(yaw))]);
         const v=a.give(looking(path[0],camera),1/90,camera);
         assert(!v.hint && Math.abs(v.at-start)<3);
         assert(cg.distance(v.body.o,head.o)<.004);
      }
      assert(!a.effects.length);
      for(const f of path)a.give(f);
      assert(a.effects[0]?.result);
   });
   check('chair yaw survives wrist tracking noise without following a glance at headset frame rates', () => {
      const path=example('WANT'), rand=mulberry(811);
      for(const turn of [true,false]) {
         const a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         for(let i=0;i<100;i++) {
            const camera=glance(Math.min(1,i/75));
            const pose=turn?path[0]:looking(path[0],camera);
            const noise=Object.fromEntries(J.HANDS.map(h=>{
               const shift=Array.from({length:3},()=>(rand()-.5)*.004);
               return [h,pose[h].map(p=>cg.add(p,shift))];
            }));
            const v=a.give(noise,1/90,camera);
            if(i>80)assert(cg.distance(v.body.f,J.bodyOf(turn?camera:head).f)<.06);
            assert(!v.hint);
         }
      }
   });
   check('rolling and turning the chair together with both hands preserves the recording and preview', () => {
      const a=create(), b=create();
      const demo=example('WANT');
      for(const s of [a,b]) { s.twice();s.wait('record',demo[0]); }
      for(let i=0;i<120;i++){
         const pose=demo[Math.min(i,89)];
         a.give(pose);
         const camera=chair(i/120);
         const v=b.give(pose,1/30,camera);
         assert.deepEqual(v.body,J.bodyOf(camera));
      }
      assert.equal(b.view().phase,'review');
      assert.deepEqual(b.view().guide,a.view().guide);
      a.twice(); b.twice();
      const first=a.effects[0].keep.frames.flat(2),second=b.effects[0].keep.frames.flat(2);
      assert.deepEqual(second.length,first.length);
      assert(second.every((v,i)=>Math.abs(v-first[i])<=1),'within one millimetre of recording precision');
   });
   check('the guide, progress and wrist pulse follow a moving seat, including independent practice', () => {
      const demo=example('WANT');
      for(const level of [0,3]){
         const a=create({progress:()=>({levels:[level]})});
         a.session.library([{...file,frames:pack(demo)}]);a.give(open);a.pull(.12);
         for(let i=0;i<12;i++)a.give(demo[0],1/30,chair(1));
         assert.equal(a.view().phase,'follow');
         assert.equal(a.view().solo,level===3);
         const start=a.view().at;
         for(let i=0;i<=27;i++){
            const v=a.give(demo[0],1/30,chair(1-i/27));
            assert(Math.abs(v.at-start)<1e-6,'chair movement alone must not advance a stroke');
            assert(!v.hint);
         }
         let pulse=false;
         for(let i=0;i<demo.length;i++){
            const camera=chair(i/90), v=a.give(demo[i],1/30,camera);
            if(v.phase==='shelf') break;
            assert.deepEqual(v.body,J.bodyOf(camera));
            if(v.ring) {
               pulse=true;
               assert(Math.abs(v.ring.frame.right[0][2]-demo[i].right[0][2])<1e-6);
            }
         }
         assert(pulse);
         assert.equal(a.effects[0].result.mastered,level===3);
      }
   });
   check('a person sliding in the direction of a target cannot finish with motionless hands', () => {
      const a=create();
      a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      for(const f of sweep){
         const d=f.right[0][0]-sweep[0].right[0][0];
         const camera={d:head.d,o:J.fromBody(J.bodyOf(head),[d,0,0])};
         a.give(sweep[0],1/30,camera);
      }
      assert(!a.effects.length);
      assert(a.view().replaying);
   });
   const {createLog}=await load('js/scenes/hands/log.js');
   check('a diagnostic trace distinguishes true wrist movement, head turn, replay and the pose being judged', () => {
      const packets=[], log=createLog(packet=>packets.push(packet));
      const a=create({},log), b=create();
      for(const c of [a,b]) {
         c.session.library([file]); c.give(open); c.pull(.12);
         c.wait('follow',sweep[0]);
      }
      const turned=chair(1), turnedBody=J.bodyOf(turned);
      const stationary={right:sweep[0].right.map(p=>J.toBody(turnedBody,J.fromBody(J.bodyOf(head),p)))};
      for(let i=0;i<90;i++){
         const pose=i<6?stationary:sweep[0], camera=i<6?turned:head;
         assert.deepEqual(a.give(pose,1/30,camera),b.give(pose,1/30,camera));
      }
      assert(packets.length>1,'flush while stalled, before any action ends');
      a.give({},1/30,null); a.give({});
      a.hold(fists,34);
      const rows=packets.flatMap(p=>p.rows);
      const first=rows.find(r=>r.phase==='follow' && r.hands.right);
      assert.equal(first.guideAlpha,.84);
      const yawed=rows.find(r=>r.head?.yaw>30);
      assert(Math.abs(yawed.head.yaw-36.1)<.2);
      assert.equal(yawed.head.bodyYaw,0);
      assert.equal(yawed.head.bodyMM.length,3);
      assert.deepEqual(yawed.hands.right.fixed,first.hands.right.fixed);
      assert.deepEqual(yawed.hands.right.fixedTip,first.hands.right.fixedTip);
      assert.notDeepEqual(yawed.hands.right.tip,first.hands.right.tip);
      assert.deepEqual(first.hands.right.tip,J.packJoints(sweep[0].right).slice(27,30));
      assert.equal(first.hands.right.targetNormal.length,3);
      assert.notDeepEqual(yawed.hands.right.local,first.hands.right.local);
      assert.notDeepEqual(yawed.head.mm,[0,0,0]);
      assert(rows.some(r=>r.replay && r.hands.right.blue[0]>r.hands.right.target[0]+25 && r.axes.rightW));
      assert(rows.some(r=>r.head===null));
      assert(rows.some(r=>r.missing && !r.hands.right));
      assert.equal(rows.at(-1).phase,'shelf');
      assert(!JSON.stringify(rows).match(/joints|frames|localStorage|ffffffffffffffffffffffffffffffff/));
      const {summarize}=require('./hands-report.cjs');
      const raw=packets.map(p=>'hands '+JSON.stringify(p)).reverse();
      const report=summarize(['unrelated line','hands {',...raw,raw[0]].join('\n'));
      assert.match(report,/转头.*36\.1°/);
      assert.match(report,/转头最大.*头显位移.*右腕.*起始坐标.*食指尖/);
      assert.match(report,/练习朝向 0°/);
      assert.match(report,/练习原点/);
      assert.match(report,/蓝手不透明度 84%/);
      assert.match(report,/重播.*右腕.*目标.*蓝手/);
      assert.match(report,/追踪中断/);
      assert.match(report,/缺包 0/);
      assert.match(summarize(raw.slice(0,-1).join('\n')),/缺包 1/);
      assert.match(summarize('no session'),/没有找到/);
      assert.match(summarize('hands {"session":"11-42","seq":-1,"rows":[]}'),/已连接.*未收到练习采样/);
      assert.match(summarize('hands {"session":"1-2","seq":0,"rows":[{"ms":200,"phase":"follow","interpolated":true,"part":1,"from":0}]}'),/换段.*转腕/);
   });
   check('the diagnostic timeline distinguishes demonstration, recorded rests, waiting and replays', () => {
      const packets=[], a=create({isShared:()=>true},createLog(p=>packets.push(p)));
      const path=paused(true);
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
      a.wait('ready',{});a.wait('follow',path[0]);
      for(const f of path.slice(0,32))a.give(f);
      a.hold(path[31],10);
      a.give({});
      a.hold(path[31],103);
      for(const f of path.slice(52))a.give(f);
      a.hold(path.at(-1),10);
      const report=require('./hands-report.cjs').summarize(packets.map(p=>'hands '+JSON.stringify(p)).join('\n'));
      assert.match(report,/完整示范[\s\S]*开始跟练[\s\S]*示范中的停顿[\s\S]*停顿结束[\s\S]*等你继续.*left[\s\S]*开始重播[\s\S]*退出重播[\s\S]*本轮结束/);
      assert.equal(report.match(/停顿结束/g).length,1,'a blink should not create an extra pause');
   });
   check('diagnostics show the actual counter, a missed end and final confirmation', () => {
      const packets=[], log=createLog(p=>packets.push(p)), path=turnSequence();
      const a=pick(path,{},log);
      a.wait('follow',path[0]);
      for(const f of path) {
         if(/Hold/i.test(a.view().title))break;
         a.give(f);
      }
      assert.match(a.view().title,/Hold/i);
      for (const i of [79,77,76,77,78,79,80,81,82,83,84]) a.give(path[i]);
      a.wait('finish',path.at(-1),30);
      const rows=packets.flatMap(p=>p.rows);
      assert(rows.some(r=>/Rep 2 of 3/.test(r.tally)&&r.half===1));
      assert(rows.some(r=>/Last rep.*stop/i.test(r.detail)));
      assert.equal(rows.at(-1).cue,'round');
      assert(!JSON.stringify(rows).match(/"joints"|"labels"|"frames"|"room"/));
      assert(packets.every(p=>Buffer.byteLength(JSON.stringify(p))<60000));
      const report=require('./hands-report.cjs').summarize(packets.map(p=>'hands '+JSON.stringify(p)).join('\n'));
      assert.match(report,/Rep 2 of 3/);
      assert.match(report,/到达终点[\s\S]*离开终点[\s\S]*到达终点[\s\S]*本轮结束.*通过/);
   });
   check('diagnostics capture brief jumps and flush once on completion, even at headset frame rates', () => {
      const packets=[], log=createLog(p=>packets.push(p)), a=create({},log);
      a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      for(let i=0;i<24;i++)a.give(sweep[i===7?85:0],1/90);
      for(const f of sweep)a.give(f,1/90);
      a.wait('finish',sweep.at(-1));
      a.hold(sweep.at(-1),24);
      const rows=packets.flatMap(p=>p.rows);
      assert(rows.some(r=>r.jump>.56));
      const report=require('./hands-report.cjs').summarize(packets.map(p=>'hands '+JSON.stringify(p)).join('\n'));
      assert.match(report,/进度突跳/);
      assert.equal(rows.filter(r=>r.phase==='finish').length,1);
      assert(rows.length<52);
      assert(packets.every(p=>Buffer.byteLength(JSON.stringify(p))<60000));
   });
   check('a lost headset frame cannot bridge unseen travel during a recording', () => {
      const a=create();
      a.twice();a.wait('record',sweep[0]);a.hold(sweep[0],12);
      for(let i=0;i<16;i++)a.give({},1/30,null);
      const v=a.give(sweep[55]);
      assert.equal(v.phase,'shelf');
      assert.match(v.title,/interrupted/i);
      assert.equal(a.effects.length,0);
   });
   check('a blank recording returns to the shelf in English without any save', () => {
      assert.equal(typeof S.createPractice,'function','missing practice scene');
      const a=create();
      assert.equal(a.give({}).phase,'shelf');
      assert.match(a.view().detail,/pinch/i);
      assert.equal(a.record(repeat(open)).phase,'shelf');
      assert.match(a.view().title,/try again|record/i);
      assert.equal(a.effects.length,0);
   });
   check('confirm privately and fade over three clean rounds, then complete independently once', () => {
      const a=create();
      const preview=a.record(sweep);
      assert.equal(preview.phase,'review');
      assert(preview.guide.right && !preview.guide.left && preview.alpha>0);
      assert.equal(a.effects.length,0);
      a.twice();
      assert.equal(a.effects.filter(v=>v.keep).length,1);
      assert(!a.effects.some(v=>v.publish));
      const alpha = [];
      for (let round=0;round<4;round++) {
         a.wait('ready',sweep[0]);
         a.wait('follow',sweep[0]);
         for(const f of sweep.slice(0,22))a.give(f);
         alpha.push(a.view().alpha);
         assert.equal(a.view().solo, round===3);
         if(round===3)assert(!a.view().guide && a.view().title==='Solo practice');
         for (const f of sweep.slice(22)) a.give(f);
         a.wait('finish',sweep.at(-1),15);
         assert(a.view().ring && !a.view().guide);
         const end=a.effects.filter(v=>v.result).at(-1);
         assert.equal(end.title,round===3?'Mastered':'Round complete');
         assert(a.hold({},20).title);
         const result=end.result;
         assert.equal(result.mastered,round===3);
      }
      assert(alpha[0]>alpha[1]&&alpha[1]>alpha[2]&&alpha[2]>alpha[3]&&alpha[3]===0);
      a.wait('shelf',open);
      assert.equal(a.effects.filter(v=>v.result).length,4);
   });
   check('only explicit sharing publishes and a failed write leaves the complete preview available', () => {
      const a=create();a.record(example('WANT'));a.twice('left');
      assert.equal(a.view().phase,'sending');
      assert.equal(a.effects.length,1);
      const clip=a.effects[0].publish;
      assert.deepEqual(Object.keys(clip).sort(),['frames','id','v']);
      assert(M.prepare(clip.frames));
      a.session.sent(false);a.hold(open,25);
      assert.equal(a.view().phase,'review');
      assert.match(a.view().title,/not confirmed/i);
      a.twice('left');
      assert.equal(a.effects.at(-1).publish.id,clip.id);
      a.session.sent(true);
      assert.equal(a.give(open).phase,'ready');
   });
   check('holding the finish inside the loose start tolerance cannot start a second round', () => {
      for (const path of [
         series(t=>({wrist:[.08+.12*t,-.25,-.36]})),
         series(t=>({wrist:[.1,-.25,-.38],N:[Math.sin(t*.53),Math.cos(t*.53),0]}))
      ]) {
         const a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         for (const f of path) a.give(f);
         const v=a.hold(path.at(-1),63);
         assert.equal(v.phase,'ready');
         assert.equal(v.attempt,1);
         assert.match(v.title,/start/i);
         const next=a.wait('follow',path[0]);
         assert.equal(next.attempt,2);
         for (const f of path) a.give(f);
         a.hold(path.at(-1),8);
         assert.deepEqual(a.effects.at(-1).result.levels,[2]);
      }
   });
   check('a pinch inside the recording cannot count as half a sharing confirmation', () => {
      const a=create(), pinched={left:IDLE_PINCH('left')}, neutral={left:open.left};
      a.twice();a.wait('record',neutral);a.hold(neutral,109);
      a.hold(pinched,5);a.hold(neutral,6);
      assert.equal(a.view().phase,'review');
      a.hold(neutral,10);a.hold(pinched,5);
      assert.equal(a.view().phase,'review');
      assert.equal(a.effects.length,0);
   });
   check('a simultaneous double pinch never chooses the public option', () => {
      const a=create();
      a.record(sweep); a.hold(open,18);
      for(let i=0;i<2;i++){
         a.hold({left:IDLE_PINCH('left'),right:IDLE_PINCH('right')},5);
         a.hold(open,5);
      }
      assert.equal(a.effects.length,0);
      assert.equal(a.view().phase,'review');
   });
   check('re-grabbing a miniature cannot start recording over it', () => {
      const a=create();
      a.session.library([file]);a.give(open);
      const at=a.view().shelf[0].center;
      const center=j=>({right:j.map(p=>p.map((v,k)=>v+at[k]-IDLE_PINCH('right')[9][k]))});
      const release=center(open.right), grab=center(IDLE_PINCH('right'));
      a.hold(release,6);a.hold(grab,5);a.hold(release,4);
      assert(a.hold(grab,5).shelf[0]?.holding);
   });
   check('a shelf grab is cancellable and tracking loss cannot choose a recording', () => {
      const a=create();
      a.session.library([file]);a.give(open);
      assert.equal(a.pull(.01).phase,'shelf');
      assert.equal(a.pull(.12,true).phase,'shelf');
      assert.equal(a.pull(.12).phase,'ready');
      assert(a.view().guide && a.view().title,'release immediately shows the starting pose');
      a.hold(fists,40);
      assert.equal(a.view().phase,'shelf');
   });
   check('an unfamiliar shared gesture plays through once with no learner input or grading', () => {
      const a=create({isShared:()=>true}), path=paused(true);
      a.session.library([{...file,frames:pack(path)}]);a.give(open);
      assert.equal(a.pull(.12).phase,'demo');
      const seen=[];
      while(a.view().phase==='demo' && seen.length<200) seen.push(a.give({}));
      assert(seen.some(v=>v.guide && v.guide.right[0][0]>.11 && /pause/i.test(v.detail)));
      assert(seen.some(v=>v.at>77 && v.guide.right[0][0]<0));
      assert.equal(a.effects.length,0);
      assert.equal(a.view().phase,'ready');
      a.wait('follow',path[0]);
      assert.equal(a.view().attempt,1);
      const b=create({isShared:()=>true,progress:()=>({levels:[1]})});
      b.session.library([file]);b.give(open);
      assert.equal(b.pull(.12).phase,'ready');
   });
   check('the released miniature expands in place and settles at the starting pose before following', () => {
      const a=create();
      a.session.library([file]);a.give(open);
      const width=v=>Math.hypot(...v.guide.right[6].map((x,i)=>x-v.guide.right[21][i]));
      const initial=width(a.pull(.08));
      const mid=width(a.hold(open,3));
      const final=width(a.hold(open,3));
      assert(initial<mid && mid<final);
      assert.deepEqual(a.view().guide.right,plan(sweep).frames[plan(sweep).start].right);
   });
   check('a pause replays only the current stretch, movement interrupts it, and missing data earns no progress', () => {
      const a=create();
      a.session.library([file]);a.give(open);a.pull(.12);
      a.wait('follow',sweep[0]);
      for (const f of sweep.slice(0,25)) a.give(f);
      const at=a.view().at;
      assert.equal(a.hold(sweep[24],30).at,at);
      assert.match(a.view().title,/move right/i);
      assert(a.view().trail && a.view().hold===undefined);
      const replay=repeat(sweep[24],72).map(f=>a.give(f)).filter(v=>v.replaying);
      assert(replay.length>30 && replay.every(v=>v.lead>=at && v.at===at));
      assert(replay.every(v=>/right/i.test(v.title) && v.hold===undefined));
      a.give({});
      const back=a.give(sweep[24]);
      assert(back.guide && back.alpha>=.4 && !back.replaying && back.at===at);
      assert(!a.give(sweep[32]).replaying);
      a.hold({},20);
      assert.match(a.view().title,/hand|tracking/i);
      a.hold(sweep[89],40);
      assert(!a.effects.some(v=>v.result));
   });
   check('turns stay on both wrists through replay, position hints and resuming', () => {
      const f=turnSequence(), a=pick(f);
      a.wait('follow',f[0]);
      const move=(i,d)=>Object.fromEntries(J.HANDS.map(h=>[h,f[i][h].map(p=>cg.add(p,[0,0,h==='right'?-d:-.08]))]));
      const near=move(0,.09), far=move(0,.19);
      const replay=a.hold(near,80);
      assert(replay.replaying && replay.lead>replay.at);
      assert(cg.distance(J.measure(replay.guide.right,'right').n,J.measure(near.right,'right').n)>.05);
      const hint=a.hold(far,14);
      assert.match(hint.title,/right hand back/i);
      assert(!hint.replaying && hint.hint.measure==='place');
      for(const h of J.HANDS) assert(cg.distance(hint.guide[h][0],far[h][0])<.001);
      assert(!a.effects.length && a.give(near).replaying);
      const next=move(4,.09), resumed=a.give(next);
      assert(!resumed.replaying && resumed.at>replay.at);
      for(const h of J.HANDS) assert(cg.distance(resumed.guide[h][0],next[h][0])<.001);
   });
   check('each wrist follows its own motion immediately, even during the first turn', () => {
      const path=turnSequence().map(({left},i)=>({left,right:makeHand({wrist:[.06+.24*cg.clamp(i/18),-.25,-.4]})}));
      const a=pick(path);
      a.wait('follow',path[0]);
      const f=Object.fromEntries(J.HANDS.map(h=>[h,path[0][h].map(p=>cg.add(p,[0,0,-.05]))]));
      assert(cg.distance(a.give(f).guide.left[0],f.left[0])<.001);
      const v=a.hold(f,9);
      assert(v.guide.right[0][0]>f.right[0][0]+.02);
      assert(Math.abs(v.guide.right[0][2]-path[0].right[0][2])<.001);
   });
   check('starting at a different depth and changing from travel to rotation do not snap the guide', () => {
      const path=series(t=>{
         const angle=1.3*Math.max(0,2*t-1.1);
         return {wrist:[.04+.22*Math.min(1,2*t),-.27,-.4],D:[0,1,0],N:[Math.sin(angle),0,Math.cos(angle)]};
      });
      const a=pick(path);
      a.hold({},8);
      let prev=a.view().guide.right[0];
      for(const [i,f] of [...repeat(path[0],25),...path].entries()){
         const pose={right:f.right.map(j=>cg.add(j,[0,0,-.12-.06*cg.clamp((i-25)/20)]))};
         const v=a.give(pose);
         if(!v.guide) break;
         const wrist=v.guide.right[0];
         assert(cg.distance(wrist,prev)<.03,'wrist jumped at '+i);
         if(i===89) assert(cg.distance(wrist,pose.right[0])<.001);
         prev=wrist;
      }
      assert(a.effects[0]?.result);
   });
   check('leaving a sweep preview sheds its height offset gradually without moving the target', () => {
      const a=pick(sweep);
      a.wait('follow',sweep[0]);
      const raised=i=>({right:sweep[i].right.map(p=>cg.add(p,[0,.065,0]))});
      const replay=a.hold(raised(0),86);
      assert(replay.replaying && replay.alpha>.6);
      const resumed=a.give(raised(5));
      assert(!resumed.replaying);
      assert(Math.abs(replay.guide.right[0][1]-resumed.guide.right[0][1])<.02);
      assert(cg.distance(a.hold(raised(5),24).guide.right[0],sweep[14].right[0])<.01);
   });
   check('a brief preview never runs far ahead and sensor tremor does not cancel it', () => {
      const rng=mulberry(82);
      for(const w of [.1,.40]) {
         const f=series(t=>({wrist:[-.13+w*t,-.26,-.39]})), a=create();
         a.session.library([{...file,frames:pack(f)}]);a.give(open);a.pull(.12);a.wait('follow',f[0]);
         for (const p of f.slice(0,28))a.give(p);
         const still=repeat(f[27],155).map(p=>{
            const d=(rng()-.5)*.005;
            return a.give({right:p.right.map(j=>cg.add(j,[d,0,0]))});
         });
         assert(still.slice(85).every(v=>v.replaying && v.guide));
         assert(still.every(v=>v.guide.right[0][0]-f[27].right[0][0]<.045));
         for(const [i,v] of still.entries()) if(v.replaying && v.guide.right[0][0]<still[i-1].guide.right[0][0]-.01)
            assert(v.alpha<.06 && still[i-1].alpha<.06,'fade out before resetting a preview');
         assert(!a.give(f[36]).replaying);
      }
   });
   check('after an overshoot the next preview moves forward from the wrist and keeps the missed stop', () => {
      const path=paused(),a=create();
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      const across=series(t=>({wrist:[-.03+.30*t,-.25,-.38]}));
      for(const f of across.slice(0,71))a.give(f);
      const replay=repeat(across[70],120).map(f=>a.give(f)).filter(v=>v.replaying && v.alpha>.25);
      const dx=replay.map(v=>v.guide.right[0][0]-across[70].right[0][0]);
      assert(replay.length && replay.every(v=>/right/i.test(v.title)));
      assert(Math.min(...dx)>-.004 && Math.max(...dx)<.045 && Math.max(...dx)>.015);
      for(const f of across.slice(71))a.give(f);
      a.hold(across.at(-1),12);
      assert.deepEqual(a.effects[0]?.result.levels,[0,1]);
   });
   check('an unfamiliar movement can be learned by following only the visible guide after a hesitation', () => {
      const path=Array.from({length:88},(_,i)=>({right:makeHand({
         wrist:[-.10+.22*Math.min(1,i/30,(87-i)/30),-.26,-.39]
      })}));
      for (const delay of [4,9]) {
         const a=create({isShared:()=>true});
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
         a.wait('ready',{});
         const seen=[];
         let hand=a.view().guide.right, replay=false, ring=false;
         for(let i=0;i<450 && !a.effects.length;i++){
            // React to the displayed pose with a delay. The learner never reads the clip.
            const target=seen.length>delay?seen.shift():hand;
            if(i<48 || i>142) hand=hand.map((j,k)=>cg.mix(j,target[k],.28));
            const v=a.give({right:hand});
            seen.push(v.guide?.right || hand);
            if(v.replaying)replay=true;
            if(v.hold!==undefined)ring=true;
         }
         assert(replay && ring);
         assert.deepEqual(a.effects[0]?.result.levels,[1,1]);
      }
   });
   check('the pause rests on the learner’s wrist even after a shorter or longer reach', () => {
      const path=(width,reverse)=>Array.from({length:84},(_,i)=>{
         const u=(1-Math.cos(Math.min(1,i/30,(83-i)/30)*Math.PI))*.5;
         return {right:makeHand({wrist:[-.05+width*(!reverse && i>53?2-u:u),-.24,-.38]})};
      });
      for(const reverse of [true,false]) for(const width of [.255,.33]) {
         const f=path(width,reverse),a=create();
         a.session.library([{...file,frames:pack(path(.30,reverse))}]);a.give(open);a.pull(.12);a.wait('follow',f[0]);
         const views=[...f.slice(0,53),...repeat(f[52],19)].map(s=>a.give(s));
         const held=views.slice(31,53).filter(v=>v.hold!==undefined);
         assert(held.length>=17,'a little overshoot should not skip the pause');
         const first=views.indexOf(held[0]);
         assert(cg.distance(views[first-1].guide.right[0],held[0].guide.right[0])<.02);
         assert(held.every(v=>cg.distance(v.guide.right[0],f[32].right[0])<.012),'hold at the accepted wrist, not the recording');
         const lead=(views.at(-1).guide.right[0][0]-f[52].right[0][0])*(reverse?-1:1);
         assert(lead>.01 && lead<.045,'show the next direction from the held wrist');
         for (const s of f.slice(53)) a.give(s);
         a.hold(f.at(-1),12);
         assert.deepEqual(a.effects[0]?.result.levels,[1,1]);
      }
   });
   check('a correction after a pause never toggles the accepted wrist offset', () => {
      const f=paused(),a=pick(f);
      const reach=(i,d)=>({right:f[i].right.map(j=>cg.add(j,[0,0,-d]))});
      a.wait('follow',f[0]);
      for(let i=0;i<52;i++) {
         const z=a.view().guide.right[0][2];
         const next=a.give(reach(i,.054*cg.clamp(i/20)));
         assert(Math.abs(next.guide.right[0][2]-z)<.025);
      }
      const before=a.hold(reach(51,.054),22);
      const error=a.hold(reach(51,.08),3);
      assert.match(error.title,/hand back/i);
      assert(cg.distance(error.guide.right[0],before.guide.right[0])<.005);
   });
   check('a slow reach settles into a recorded rest without bouncing between depths', () => {
      const f=paused(), a=pick(f);
      let z=a.wait('follow',f[0]).guide.right[0][2], travel=0;
      for(let i=0;i<260 && a.view().hold===undefined;i++){
         const t=cg.clamp(i/225);
         const v=a.give({right:makeHand({wrist:[-.03+.15*t,-.25,-.38-.054*cg.clamp(2*t)]})},1/90);
         travel+=Math.abs(v.guide.right[0][2]-z);
         z=v.guide.right[0][2];
      }
      assert(a.view().hold!==undefined && travel<.06);
   });
   check('when the teacher stopped, the guide holds, releases on its own and points the way out', () => {
      for(const reverse of [false,true]){
         const path=paused(reverse), a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         const approach=path.slice(0,31).map(f=>a.give(f));
         assert(approach.some(v=>v.hold===undefined && /Pause at/i.test(v.title)));
         assert(approach.every(v=>v.hold!==undefined || v.trail),'the arrow stays visible until the actual pause');
         const still=repeat(path[30],33).map(f=>a.give(f));
         const rest=still.filter(v=>v.hold!==undefined);
         assert(rest.length>=15 && rest.length<29);
         assert(rest.every((v,i)=>/Hold here/.test(v.title) && !v.trail && !v.replaying &&
            (!i || (v.lead===rest[0].lead && v.hold>rest[i-1].hold))));
         assert.match(still.at(-1).title,reverse?/left/i:/right/i);
         assert(still.at(-1).trail.right.delta[0]*(reverse?-1:1)>.1);
         for (const f of path.slice(52)) a.give(f);
         a.hold(path.at(-1),10);
         assert.deepEqual(a.effects[0].result.levels,[1,1]);
      }
   });
   check('a learner who stops just before a hold can still see which way to go', () => {
      const f=Array.from({length:88},(_,i)=>({right:makeHand({
         wrist:[-.06+.1*Math.min(1,i/30,(87-i)/30),-.26,-.39]
      })})),a=create();
      a.session.library([{...file,frames:pack(f)}]);a.give(open);a.pull(.12);a.wait('follow',f[0]);
      for(const p of f.slice(0,21)) a.give(p);
      const v=a.hold(f[20],22);
      assert(v.waiting && v.hold===undefined && /right/i.test(v.title));
      assert(v.trail.right.delta[0]>.02,'the direction is visible even if the blue hand already reached its mark');
      for (const p of f.slice(21)) a.give(p);
      a.hold(f.at(-1),10);
      assert.deepEqual(a.effects[0].result.levels,[1,1]);
   });
   check('a smooth slow turn by itself does not satisfy a deliberate rest', () => {
      const curve=series(t=>({wrist:[.045*Math.cos(t*Math.PI*2),-.23,-.37]}));
      const ref=plan([...curve.slice(0,45),...repeat(curve[44],24),...curve.slice(45)]);
      assert(ref.parts[0].pause>.6);
      assert(track(ref,curve).some(v=>v.skipped));
      assert(!track(ref,[...curve.slice(0,45),...repeat(curve[44],24),...curve.slice(45)]).some(v=>v.skipped));
   });
   check('a single noisy wrist sample cannot dismiss the pause', () => {
      const path=paused(true), p=plan(path);
      const noisy=path.map((f,i)=>i===39?{right:f.right.map(j=>cg.add(j,[0,.025,0]))}:f);
      const trial=track(p,noisy);
      assert(trial[38].hold>0 && trial[40].hold>trial[38].hold);
      assert(trial.some(v=>v.done) && !trial.some(v=>v.skipped));
   });
   check('straight arrows follow the moving wrist or the bending finger', () => {
      for(const path of [sweep,example('WANT'),curl]){
         const a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
         const {left,right}=a.wait('follow',path[0]).trail;
         if(path===sweep) assert(!left && right.delta[0]>.1);
         else if(path===curl) assert(!left && right.joint===9 && cg.norm(right.delta)>.02);
         else assert(left.delta[2]>.1 && right.delta[2]>.1);
      }
   });
   check('the arrow stays through a slow stroke and a hesitation without competing with corrections', () => {
      const a=create();
      a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      const steps=[...sweep.slice(0,36),...repeat(sweep[35],21),...sweep.slice(36,63)].map(f=>a.give(f));
      assert(steps.every(v=>v.title && v.timeline) && steps.some(v=>v.waiting));
      assert(steps.every(v=>v.trail?.right.delta[0]>.1));
      assert(!a.give({}).trail);
      a.give(sweep[62]);
      const wrong={right:sweep[62].right.map(([x,y,z])=>[x,y-.24,z])};
      const v=a.hold(wrong,24);
      assert(v.hint && !v.trail);
   });
   check('the curved arrows turn with each palm, including opposite hands and reversals', () => {
      for(const [word,cue] of [['YES',/down/i],['PLAY',/out/i]]){
         const path=example(word),a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
         const v=a.wait('follow',path[0]);
         assert.match(v.title,cue);
         const {left,right}=v.trail;
         if(word==='PLAY') assert(left.axis[1]<0 && right.axis[1]>0);
         else assert(!left && right.axis[0]<0);
         for(const f of path.slice(0,31)) a.give(f);
         const back=a.view().trail;
         assert(cg.dot(back.right.axis,right.axis)<0);
         if(left) {
            assert(cg.dot(back.left.axis,left.axis)<0);
            assert.match(a.view().title,/turn.*in/i);
         }
      }
   });
   check('a skipped turn shows the last matched orientation and can be retried in place', () => {
      const path=series(t=>({wrist:[.1,-.26,-.39],N:[Math.sin(t*1.7),Math.cos(t*1.7),0]}));
      const a=create();
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      a.give(path[0]);
      const blocked=a.hold(path.at(-1),75);
      assert.match(blocked.title,/match.*blue hand/i);
      assert.equal(blocked.at,blocked.lead);
      assert(!blocked.trail && !blocked.replaying && !a.effects.length);
      for(const f of path) a.give(f);
      a.hold(path.at(-1),15);
      assert.equal(a.effects.length,1);
   });
   check('a burst of quick turns uses motion cues until the learner needs words', () => {
      const path=series(t=>{
         const a=.65*Math.cos(Math.min(4,t*6)*Math.PI*2);
         return {wrist:[.1,-.26,-.39],N:[Math.sin(a),Math.cos(a),0]};
      });
      const a=create();
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      const moving=path.slice(0,23).map(f=>a.give(f));
      assert(moving.some(v=>v.trail));
      assert(moving.every(v=>v.title && v.timeline));
      assert.equal(new Set(moving.slice(5).map(v=>v.title)).size,1,'keep one stable title through quick reversals');
      assert.match(a.hold(path[22],21).title,/turn/i);
   });
   check('a visible approach to a recorded pause keeps the ring even if the return is learned', () => {
      const path=paused(true),a=create({progress:()=>({levels:[1,3]})});
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      for (const f of path.slice(0,38)) a.give(f);
      assert(a.view().guide && a.view().hold>0);
      a.hold(path[37],22);
      assert(a.view().guide && a.view().alpha>=.4 && a.view().hold===undefined);
   });
   check('solo practice does not give away the pause and skipping it cannot earn mastery', () => {
      for(const wait of [0,22]){
         const path=paused(), a=create({progress:()=>({levels:[3,3]})});
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         for (const f of [...path.slice(0,30+wait),...path.slice(52),...repeat(path.at(-1),10)]){
            const v=a.give(f);
            if(v.solo) assert(!v.guide && !v.trail && !v.hold && !v.timeline && !/hold here|pause|right/i.test(v.title));
         }
         assert.equal(a.effects[0].result.mastered,!!wait);
      }
   });
   check('waiting at a shortened turning point shows a return, and that return interrupts the preview', () => {
      const path=w=>series(t=>({wrist:[-.1+w*(1-Math.cos(2*Math.PI*t))*.5,-.26,-.39]}));
      const a=create(), f=path(.325);
      a.session.library([{...file,frames:pack(path(.4))}]);a.give(open);a.pull(.12);a.wait('follow',f[0]);
      for (const s of f.slice(0,45)) a.give(s);
      const stuck=repeat(f[44],90).map(s=>a.give(s)).slice(12);
      assert(stuck.every(v=>!v.hint && !v.hold && v.guide.right[0][0]<f[44].right[0][0]+.01));
      assert(stuck.some(v=>v.replaying && /left/i.test(v.title)));
      for (const s of f.slice(45,54)) a.give(s);
      assert(!a.view().replaying);
      for (const s of f.slice(54)) a.give(s);
      a.hold(f.at(-1),10);
      assert(a.effects[0].result);
   });
   check('a real missing twist on the return is shown at the reached wrist, never as a move back', () => {
      for (const width of [.14,.36]){
         const gesture=(u,r)=>({wrist:[-.09+width*u,-.26,-.39],N:[-Math.cos(r),0,-Math.sin(r)],D:[Math.sin(r),0,-Math.cos(r)]});
         const path=series(t=>{
            const u=(1-Math.cos(t*Math.PI*2))*.5;
            return gesture(u,(u-.5)*.88);
         });
         const a=create();
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
         for(const f of path.slice(0,45)) a.give(f);
         for(const f of series(t=>gesture(1-t,.44))) a.give(f);
         const v=a.hold({right:makeHand(gesture(0,.44))},78);
         assert(!a.effects.length);
         assert.match(v.title,/turn your right wrist/i);
         assert(!v.replaying && !v.trail && v.guide.right[0][0]<-.06);
         for(const f of series(t=>gesture(0,.44-.88*t))) a.give(f);
         a.hold(path.at(-1),10);
         assert(a.effects[0]?.result);
      }
   });
   check('a late left wrist takes priority over a right finger until the hands catch up', () => {
      const path=example('PLAY'), wrong=takeFrames('PLAY','fingerA');
      const packets=[], log=createLog(p=>packets.push(p)), a=create({},log);
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      const late={left:path[0].left,right:wrong[18].right};
      const v=a.hold(late,21);
      assert.match(v.title,/turn your left wrist/i);
      assert(v.hint?.hand==='left' && v.hint.measure==='palm');
      const together=a.give({left:path[18].left,right:late.right});
      assert.match(together.title,/right pinky/i);
      assert(together.hint?.hand==='right' && together.hint.finger===4);
      log.flush();
      const rows=packets.flatMap(p=>p.rows);
      assert(rows.some(r=>r.hintHand==='left' && r.error.hand==='right' && r.hint==='palm'));
      assert.equal(rows.at(-1).hintHand,'right');
   });
   check('a stalled sweep tells the learner whether to raise, reach or pull back', () => {
      for (const [axis,drift,tip] of [[1,-.10,/raise your right hand/i],[2,.10,/right hand forward/i],[2,-.10,/right hand back/i]]) {
         const a=create();
         a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
         const f=series(t=>({wrist:[.07+.18*t,-.23+(axis===1?drift*t:0),-.37+(axis===2?drift*t:0)]}));
         for (const s of f) a.give(s);
         assert.match(a.hold(f.at(-1),26).title,tip);
         const v=a.hold(sweep.at(-1),8);
         assert(!v.hint && !tip.test(v.title));
         assert.deepEqual(a.effects.at(-1)?.result.levels,[1]);
      }
   });
   check('wrong fingers get a local hint, but cannot earn a fade or a mastery result', () => {
      const good=example('YES'), bad=takeFrames('YES','fingerA');
      const a=create();
      a.session.library([{...file,frames:pack(good)}]);a.give(open);a.pull(.15);
      a.wait('follow',bad[0],18);
      assert.equal(a.hold(bad[0],14).hint.finger,4);
      const guided=bad.map(f=>a.give(f));
      const corrected=guided.filter(v=>v.hint && v.timeline.index===1 && v.timeline.half===1);
      assert(corrected.length && corrected.every(v=>/stop/i.test(v.detail)));
      const arrived=guided.find(v=>v.title.startsWith('Hold still'));
      assert(arrived && !arrived.hint && !arrived.trail && /stop/i.test(arrived.detail));
      const outcome=a.effects.find(v=>v.result);
      assert(outcome && !outcome.result.mastered && outcome.result.levels.some(n=>n===0));
      assert.match(outcome.title,/Round over/);
      assert.match(outcome.detail,/lower your hands/i);
      assert(outcome.cue && !['success','round'].includes(outcome.cue) && !outcome.ring);
      assert(!outcome.trail && !outcome.hint);
      assert.match(outcome.detail,/Next time, .*right pinky/);
   });
   check('a short gap cannot jump to the finish or reset an otherwise continuous take', () => {
      for (const jump of [true,false]) {
         const a=create();a.session.library([file]);a.give(open);a.pull(.12);
         a.wait('follow',sweep[0]);
         for(const f of sweep.slice(0,34)) a.give(f);
         a.hold({},2);
         if(!jump) for(const f of sweep.slice(34)) a.give(f);
         a.hold(sweep[89],18);
         assert.equal(a.effects.length,jump?0:1);
      }
   });
   check('after losing sight of the hands, give the learner time to return before correcting', () => {
      const a=create();a.session.library([file]);a.give(open);a.pull(.12);
      a.wait('follow',sweep[0]);for (const f of sweep.slice(0,32)) a.give(f);
      const at=a.view().at, guide=a.view().guide;
      const blink=a.give({});
      assert(blink.phase==='follow' && blink.guide && !blink.hint && !/lost/i.test(blink.title));
      assert.deepEqual(blink.guide,guide);
      assert(Math.abs(a.give(sweep[31]).at-at)<.01);
      const missing=a.hold({},35);
      assert(missing.phase==='ready' && missing.guide && /in view/i.test(missing.title));
      const low={right:sweep[0].right.map(([x,y,z])=>[x,y-.24,z])};
      const back=a.hold(low,8);
      assert(back.guide && !back.hint && /start/i.test(back.title));
      assert.match(a.hold(low,16).title,/raise/i);
      assert(!a.effects.length);
      assert.equal(a.wait('follow',sweep[0]).at,plan(sweep).start);
   });
   check('merging wrist segments keeps shared progress without hiding an unfinished stroke', () => {
      const path=series(t=>({wrist:[.1,-.26,-.39],N:[Math.sin(2*t),Math.cos(2*t),0]}));
      for(const last of [1,3]) {
         const a=create({progress:()=>({levels:[3,last]})});
         a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
         assert.equal(a.wait('follow',path[0]).solo,last===3);
         for (const f of path) a.give(f);
         a.hold(path.at(-1),10);
         assert.deepEqual(a.effects[0].result.levels,[Math.min(3,last+1)]);
      }
   });
   check('a guided round keeps every learned turn visible, even after a correction clears', () => {
      const path=example('YES'), bad=takeFrames('YES','fingerA');
      const a=create({progress:()=>({levels:[3,1,3,3]})});
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);
      const start=a.wait('follow',path[0]);
      assert(!start.solo && start.guide && start.alpha>=.4);
      const hint=a.hold(bad[0],15);
      assert(hint.hint && hint.alpha>start.alpha);
      const restored=a.give(path[0]);
      assert(!restored.hint && restored.guide && restored.alpha>=.4);
      const guided=path.map(f=>a.give(f)).filter(v=>v.phase==='follow');
      assert(guided.every(v=>!v.solo && v.guide && v.alpha>=.4));
      assert(a.effects[0].result.levels[0]===2 && !a.effects[0].result.mastered);
   });
   check('a learner may stop and watch even when only the first of four turns needs work', () => {
      const path=example('PLAY'), a=create({progress:()=>({levels:[0,3,3,3]})});
      a.session.library([{...file,frames:pack(path)}]);a.give(open);a.pull(.12);a.wait('follow',path[0]);
      for(const f of path.slice(0,31))a.give(f);
      const still=repeat(path[30],84).map(f=>a.give(f));
      assert(still[0].alpha<still[20].alpha && still[20].trail);
      assert(still.some(v=>v.replaying));
      assert(still.every(v=>v.guide?.left && v.guide.right && (v.alpha>=.4 || (v.replaying && v.title))));
      for(const f of path.slice(31))a.give(f);
      assert.deepEqual(a.effects[0].result.levels,[1,3,3,3]);
      assert(!a.effects[0].result.mastered);
   });
   check('independent practice restores guidance on sustained error and requires a fresh unaided round', () => {
      const a=create({progress:()=>({levels:[3,3,3,3]})}), good=example('YES'), bad=takeFrames('YES','fingerA');
      a.session.library([{...file,frames:pack(good)}]);a.give(open);a.pull(.12);
      assert(!a.view().guide && a.view().solo);
      a.wait('follow',good[0]);
      assert(!a.hold(bad[0],4).hint,'ignore brief finger noise');
      const hint=a.hold(bad[0],10);
      assert(hint.guide && !hint.solo && hint.hint.finger===4 && /right pinky/i.test(hint.title));
      for(const f of good)a.give(f);
      const score=a.effects.find(v=>v.result).result;
      assert(!score.mastered && score.levels[0]===2 && score.levels[3]===3);
      assert.match(a.view().detail,/right pinky/i);
   });
   check('a corrected 200 ms deviation does not silently penalize the learner', () => {
      const a=create(), good=example('YES'), bad=takeFrames('YES','fingerA');
      a.session.library([{...file,frames:pack(good)}]);a.give(open);a.pull(.12);
      a.wait('follow',good[0]);a.hold(bad[0],6);
      for (const f of good)a.give(f);
      assert(a.effects[0].result.levels.every(n=>n===1));
   });
   check('similar errors across several fingers do not keep restarting the hint timer', () => {
      const a=create(), good=example('YES');
      const bad=takeFrames('YES','fingerB',{noise:{rms:.002,r:mulberry(12)}});
      a.session.library([{...file,frames:pack(good)}]);a.give(open);a.pull(.12);
      a.wait('follow',good[0]);
      const tips=bad.slice(0,26).map(f=>a.give(f).hint?.finger);
      assert(tips.slice(0,10).every(i=>i===undefined));
      assert(tips.slice(12).every(i=>Number.isInteger(i) && i===tips[12]),'one stable local correction');
      a.hold(good[25],3);
      assert(!a.view().hint,'clear the hint once corrected');
   });
   check('one complete twist cannot satisfy a two-twist recording, even with both hands visible', () => {
      const both=example('PLAY');
      assert(!passes(plan(both),[...both.slice(0,43),...repeat(both[42])]));
   });
   check('pausing and moving back before resuming interrupts a replay well below the old high point', () => {
      const a=create();a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      for(const f of sweep.slice(0,55))a.give(f);
      assert(a.hold(sweep[54],65).replaying);
      for(const f of sweep.slice(0,54).reverse())a.give(f);
      for(const f of sweep.slice(0,12))a.give(f);
      assert(!a.view().replaying);
   });
   check('the blue hand stops leading as soon as the learner can hold the finish', () => {
      for (const path of [sweep,turnSequence(),curl,paused(false)]) {
         const a=pick(path);
         a.wait('follow',path[0]);
         const i=path.findIndex(f=>a.give(f).title.startsWith('Hold still'));
         assert(i>0 && a.view().at<plan(path).end);
         const start=a.view();
         const holding=a.hold(path[i],3);
         assert(!holding.trail && !holding.result);
         assert.equal(holding.lead,start.lead);
         assert.deepEqual(holding.guide,start.guide);
         a.wait('finish',path[i],12);
         const rest=a.hold(path[i],110);
         assert.equal(rest.attempt,1,'holding exactly where asked must not start another round');
         assert(!rest.hint && !rest.replaying);
      }
   });
   check('arriving at the last pose asks for stillness, never another cycle, even after drifting off', () => {
      const a=create();
      a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      for(const f of [sweep[25],sweep[55],sweep[89]])a.give(f);
      const arrived=a.view();
      assert.match(arrived.title,/Hold/i);
      assert(!arrived.trail && !arrived.result && arrived.guide);
      const still=a.hold(sweep[89],2);
      assert(!still.result);
      assert.deepEqual(still.guide,arrived.guide);
      const missed=a.hold(sweep[43],75);
      assert.equal(missed.phase,'follow');
      assert(!missed.replaying && !missed.trail && !a.effects.length);
      assert.match(missed.title,/final pose/i);
      assert(cg.distance(missed.guide.right[0],sweep.at(-1).right[0])<.01);
      const back=a.give(sweep[75]);
      assert.equal(back.phase,'follow');
      assert(!a.hold(sweep.at(-1),2).result,'settling after a miss must restart the timer');
      const end=a.wait('finish',sweep.at(-1),16);
      assert.match(end.detail,/lower your hands/i);
      assert(end.cue && !end.guide && !end.trail && !end.hint);
      assert.equal(a.effects.length,1);
   });
   check('a final pose touched for only one frame does not finish a round', () => {
      const a=create();a.session.library([file]);a.give(open);a.pull(.12);a.wait('follow',sweep[0]);
      for (const f of [sweep[25],sweep[55],sweep[89]]) a.give(f);
      assert.equal(a.view().at,plan(sweep).end);
      a.hold(sweep[15],14);
      assert.equal(a.effects.length,0);
   });
   check('the visible lead damps wrist jitter, never lags behind the hand and stays within 300 ms', () => {
      const a=create(), rng=mulberry(17);
      a.session.library([file]);a.give(open);a.pull(.12);
      a.wait('follow',sweep[0]);
      for (let i=4;i<=36;i+=4) assert(a.give(sweep[i]).guide.right[0][0]>=sweep[i].right[0][0]-.001);
      let previous, total=0;
      for (let i=0;i<42;i++) {
         const v=a.give({right:sweep[36].right.map(p=>p.map(x=>x+(rng()-.5)*.007))});
         assert(v.lead>=v.at && v.lead<=v.at+9.001);
         const x=v.guide.right[0][0];
         if(i>=7)total+=Math.abs(x-previous);
         previous=x;
      }
      assert(total/35<.0016,'mean step while held in mm '+(total/35*1000));
      for (const f of sweep.slice(37)) a.give(f);
      assert(a.effects[0].result.levels[0]===1);
   });
   check('each of the three examples completes at learner speed including a small pause', () => {
      for(const word of ['WANT','YES','PLAY']) for(const speed of ['fast','slow']){
         const a=create(), rnd=mulberry(72);
         const path=takeFrames(word,'right',{speed,noise:{rms:.001,r:rnd}});
         a.session.library([{...file,frames:pack(example(word))}]);a.give(open);a.pull(.12);
         a.wait('follow',path[0]);
         for(const [i,f] of path.entries()){
            a.give(f);
            if(i===21)a.hold(f,12);
         }
         a.hold(path[89],15);
         const result=a.effects.find(v=>v.result)?.result;
         assert(result?.levels.every(n=>n===1),word+' '+speed+' '+JSON.stringify(a.view().title)+' '+JSON.stringify(result));
      }
   });
   const storage = new Map(), local = { getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v) };
   const L = await load('js/scenes/hands/share.js');
   check('a private clip and personal progress survive reload and cannot leak to another device or room', () => {
      assert.equal(typeof L.createLibrary,'function','missing local library');
      const mine=L.createLibrary('test',local);
      mine.keep(file);
      mine.remember({id:file.id,levels:[3],mastered:true});
      const reload=L.createLibrary('test',local);
      assert.deepEqual(reload.list(),[file]);
      assert(reload.progress(file.id).mastered);
      assert.deepEqual(L.createLibrary('other',local).list(),[]);
      assert.deepEqual(L.createLibrary('test',null).list(),[]);
      const denied=L.createLibrary('test',{ getItem(){throw Error();},setItem(){throw Error();} });
      denied.keep(file);
      assert(denied.list().length && denied.temporary);
   });
   const fetchOriginal=global.fetch;
   try {
      const lib=L.createLibrary('race',null), other={...file,id:'a'.repeat(32)};
      const response=data=>({ok:true,json:async()=>data});
      let finish;
      global.fetch=async (url,init)=>init.method==='POST' ? response({id:file.id}) : new Promise(r=>finish=r);
      const started=lib.refresh();
      await lib.publish(file);
      finish(response([]));
      await started;
      check('an older shelf response cannot hide a clip that just finished uploading', () => {
         assert.deepEqual(lib.list(),[file]);
      });
      lib.keep(file);
      lib.keep(other);
      check('a retry and a local save show the same clip only once with its actual source', () => {
         const a=create(lib);
         a.session.library(lib.list());
         assert.deepEqual(a.give(open).shelf.map(c=>c.label),['Right · Local','Right · Shared']);
      });
   } finally { global.fetch=fetchOriginal; }
   check('the guide follows a different body frame without shrinking either hand into the wrist', () => {
      const ref=plan(example('WANT')), other=ref.frames[ref.start];
      const resized={};
      for(const h of ref.sides) resized[h]=other[h].map(p=>p.map((x,k)=>other[h][0][k]*.9+(x-other[h][0][k])*1.13));
      const fitted=M.fit(ref,resized);
      assert(Math.abs(fitted.frames[fitted.start].right[0][2]-resized.right[0][2])<.015);
      assert(Math.abs(fitted.frames[fitted.start].right[11][2]-resized.right[11][2])<.015);
      assert.equal(fitted.parts.length,ref.parts.length);
   });
   check('the shelf gradually restores a learned movement after days away and offers a guided review', () => {
      const start=1_800_000_000_000, day=86400000;
      const a=create({progress:()=>({levels:[3],mastered:true,practiced:start}),now:()=>start+day});
      const b=create({progress:()=>({levels:[3],mastered:true,practiced:start}),now:()=>start+4*day});
      const c=create({progress:()=>({levels:[3],mastered:true,practiced:start}),now:()=>start+12*day});
      const items=[a,b,c].map(s=>{s.session.library([file]);return s.give(open).shelf[0];});
      assert.match(items[0].label,/Mastered/);
      assert(items[0].alpha>=.25 && items[0].alpha<items[1].alpha && items[1].alpha<items[2].alpha);
      assert.match(items[1].label,/Review/);
      b.pull(.12);assert(!b.view().solo && b.view().guide);
      b.wait('follow',sweep[0]);for(const f of sweep)b.give(f);
      assert.equal(b.effects[0].result.practiced,start+4*day);
   });
   check('holding a miniature preserves the pinch offset and dims the remaining movements', () => {
      const a=create();a.session.library([file,{...file,id:'e'.repeat(32)}]);
      const before=a.hold(open,10).shelf, center=before[1].center, j=IDLE_PINCH('left');
      const pinch={left:j.map(p=>p.map((x,k)=>x+center[k]-j[9][k]+(k===0?.045:0)))};
      const during=a.hold(pinch,8).shelf;
      assert(during[1].holding);
      assert(Math.abs(during[1].center[0]-center[0])<.005);
      assert(during[0].alpha<before[0].alpha);
   });
   console.log(count, 'groups passed');
})().catch(err => { console.error(err.message, err.stack?.split('\n').filter(s => s.includes('hands.test.cjs')).join('\n')); process.exitCode = 1; });
