// Exercise the headset's input path. All coordinates are metres, time is seconds.
const assert=require('node:assert/strict');
const load=require('./esm.cjs');
const {makeHand}=require('./handtest.test.cjs');
const {hand,grip}=require('./hand-experiments.cjs');
const {observeOrbit}=require('./windlab-replay.cjs');
const head={o:[0,.285,.43],d:[0,0,-1]};
function fan(x,z=.115,y=.078,face=[1,0,0]) {
   const joints=makeHand({wrist:[x,y,z+.093],N:face,D:[0,0,-1]});
   return {joints};
}
// The generator splays the fingertips to 1.85 palm widths. Align the four
// fingers with their knuckles for the closed, upright windbreak.
function flat(x,z=.115,y=.078) {
   const h=fan(x,z,y);
   for(const i of [6,11,16,21])for(let j=i+1;j<=i+3;j++)h.joints[j][1]=h.joints[i][1];
   return h;
}
// Flex just the index finger across the top blade, then lift it away.
function flick(sign,z=0) {
   return Array.from({length:22},(_,i)=>{
      const h=hand(-.015,.128,.033+z),t=Math.max(0,(i-12)/60);
      for(let j=7;j<=9;j++) {
         h.joints[j][0]+=sign*(.018-.32*Math.min(.11,t))*(j-6)/3;
         h.joints[j][2]+=.55*Math.max(0,t-.081)*(j-6)/3;
      }
      return h;
   });
}
module.exports={fan,flat,head,flick};

async function run() {
   const {createWind}=await load('js/physics/wind.js');
   // A pulse must travel, superpose and dissipate. A baffle behind it cannot intercept it.
   function impulse(other=[],baffles=[]) {
      const w=createWind();
      w.step(.01,[{x:-.18,z:0,vx:.5,vz:0},...other],baffles);
      assert.deepEqual(w.sample(0,0),[0,0]);
      let result=0;
      for(let i=0;i<100;i++) {
         w.step(.01,[],baffles);
         result+=w.sample(0,0)[0];
         assert.equal(w.sample(0,.24)[0],0);
      }
      assert.equal(w.puffs.length,0);
      return result;
   }
   const alone=impulse();
   assert(alone>0);
   assert(Math.abs(impulse([{x:.18,z:0,vx:-.5,vz:0}]))<1e-8);
   const wall={x:-.08,z:0,nx:1,nz:0,area:1};
   assert(impulse([],[wall])<alone*.12);
   assert.equal(impulse([],[{...wall,x:.08}]),alone);
   function split(baffle) {
      const w=createWind();
      w.step(.01,[{x:-.18,z:0,vx:.5,vz:0}],[baffle]);
      const branches=[0,0];
      for(let i=0;i<60;i++) {
         w.step(.01,[],[baffle]);
         for(const [j,sign] of [-1,1].entries())branches[j]+=sign*w.sample(0,sign*.08)[1];
         assert(w.puffs.length<=3,'a diverted gust must not divide again');
      }
      return branches;
   }
   const [left,right]=split(wall);
   assert(left>alone*.1 && Math.abs(left-right)<1e-8,'a centred palm divides flow equally');
   const tilted=split({...wall,nx:.8,nz:.6});
   assert(tilted[0]>tilted[1]*3,'turning the palm must redirect the flow');

   // After a circular sweep, sample the air itself, not the inertia of a
   // drifting seed. By this time even the last direct gust has left the table.
   function stir(rate,sign) {
      const w=createWind(),r=.085;
      for(let i=0;i<2*rate;i++) {
         const a=sign*i*2*Math.PI/rate,c=Math.cos(a),s=Math.sin(a);
         w.step(1/rate,[{x:r*c,z:r*s,vx:-sign*.5*s,vz:sign*.5*c}],[]);
      }
      for(let i=0;i<.7*rate;i++)w.step(1/rate,[],[]);
      assert(!w.puffs.length);
      const speeds=[w.sample(r,0)[1],-w.sample(0,r)[0],-w.sample(-r,0)[1],w.sample(0,-r)[0]];
      assert(speeds.every(x=>sign*x>.01),'a swirl must survive its source and follow its direction');
      // A palm inserted after the sweep should cut the local current. Even
      // all four paused hands plus both live hands cannot create new wind.
      const shields=Array.from({length:6},(_,id)=>({id,x:r,z:0,nx:0,nz:1,area:1}));
      for(let i=0;i<.25*rate;i++)w.step(1/rate,[],shields.slice(0,1));
      assert(Math.abs(w.sample(r,0)[1])<speeds[0]*sign*.35 && -sign*w.sample(-r,0)[1]>.004);
      for(let i=0;i<4*rate;i++)w.step(1/rate,[],shields);
      assert(!w.peak);
      assert.deepEqual(w.sample(r,0),[0,0]);
      return sign*speeds.reduce((a,b)=>a+b)/4;
   }
   const swirls=[stir(30,1),stir(60,-1),stir(90,1)];
   assert(Math.max(...swirls)<1.25*Math.min(...swirls),'circulation depends on refresh rate');
   for(const sign of [-1,1]) {
      const w=createWind();
      for(let i=0;i<36;i++)w.step(1/60,[{x:0,z:sign*(-.12+.006*i),vx:0,vz:sign*.46}],[]);
      for(let i=0;i<36;i++)w.step(1/60,[],[]);
      assert(!w.puffs.length);
      w.step(1/60,[{x:-.108,z:0,vx:.43,vz:0}],[]);
      for(let i=0;i<12;i++)w.step(1/60,[],[]);
      assert(sign*w.puffs[0].dz>.005,'residual crosswind must turn a later gust');
   }

   const {seedCloud,hub,seedLimit}=await load('js/scenes/windlab/seeds.js');
   const {handParts}=await load('js/scenes/hands/shape.js');
   const cloud=seedCloud(),idleMill={speed:0,angle:0},spin={speed:4,angle:1};
   const breeze={sample:()=>[.4,0]},calm={sample:()=>[0,0]};
   cloud.advance(.1,idleMill,breeze,[]);
   assert.equal(cloud.seeds.length,0,'wind alone is not a seed emitter');
   cloud.advance(.015,spin,calm,[]);
   const first=cloud.seeds[0];
   assert(Math.abs(Math.hypot(first.x-hub[0],first.y-hub[1])-.056)<.004);
   for(let i=0;i<60;i++)cloud.advance(1/60,idleMill,calm,[]);
   assert.equal(cloud.seeds[0],first,'a seed must outlive the gust');
   for(let i=0;i<300;i++)cloud.advance(1/60,spin,calm,[]);
   assert.equal(cloud.seeds.length,seedLimit);
   for(let i=0;i<17*30;i++)cloud.advance(1/30,idleMill,calm,[]);
   assert(!cloud.seeds.length);
   const shield=flat(0,0).joints;
   function blow(y,z,parts) {
      const p={age:1,life:10,phase:0,x:-.038,y,z,vx:.4,vy:0,vz:0};
      cloud.seeds[0]=p;
      const hits=cloud.advance(.15,idleMill,breeze,parts.flatMap(pose=>handParts(pose)));
      return {x:p.x,hits};
   }
   assert(blow(.078,.04,[]).x>.015);
   const palmHit=blow(.078,.04,[shield]);
   assert(palmHit.hits && palmHit.x<-.01,'a gust pushed a seed through the palm');
   const fingerHit=blow(shield[8][1],shield[8][2],[shield]);
   assert(fingerHit.hits && fingerHit.x<0,'a gust pushed a seed through a finger');
   assert(blow(.16,.04,[shield]).x>0,'an overhead seed hit an invisible wall');

   // One gust crosses a 12 cm strip of meadow. The second bank should still
   // be rising when the first has released, without reversing or ringing.
   const {canopy}=await load('js/physics/elastic.js');
   for(const rate of [30,60,90]) {
      const wind=createWind(),roots=[.01,.07,.13].map(x=>({x,y:0,z:0,dx:0,dz:0,
         nx:1,nz:0,halfWidth:.07,offset:x-.07,length:.014}));
      const bend=canopy(roots),peak=[0,0,0],when=[];
      for(let i=0;i<2*rate;i++) {
         wind.step(1/rate,i<rate*.16?[{x:-.031,z:0,vx:.32,vz:0}]:[],[]);
         bend(1/rate,wind,[]);
         roots.forEach(({dx},j)=>{
            assert(dx>=0 && dx<=1);
            if(dx>peak[j]){peak[j]=dx;when[j]=i/rate;}
         });
      }
      assert(peak.every(x=>x>.6) && roots.every(p=>p.dx<.015));
      assert(when[0]<when[1] && when[1]<when[2] && when[2]-when[0]>.6 && when[2]-when[0]<1);
   }

   const {createLab}=await load('js/scenes/windlab/lab.js');
   const {shore,island,innerBank,outerBank,inside,height,rim}=await load('js/scenes/windlab/terrain.js');
   {
      const {meadow}=await load('js/scenes/windlab/sea.js');
      const {mIdentity,mTranslate,mScale}=await load('js/render/core/cg.js');
      let mesh;
      const clay={
         defineMesh(name,m){mesh=m;},
         vertexArrayComponents(m,k,x,y,z,nx,ny,nz,u,v){m[k]=x;m[k+2]=z;m[k+7]=v;}
      };
      const plants=[-.24,.24].map(x=>({x,z:0,length:.012,dx:0,dz:0}));
      const view=x=>({viewMatrix:mTranslate(-x,0,0),projectionMatrix:mScale(10)});
      const draw=meadow(clay,plants,2),eye=[.24,.018,0];
      clay.views=plants.map(p=>view(p.x));
      draw(eye,mIdentity());
      const both=mesh.length;
      assert(mesh[0]<0 && mesh.at(-16)>0,'keep grass visible to either eye');
      draw(eye,mTranslate(0,0,1));
      assert.equal(mesh.length,0);
      plants[1].dx=.42;
      clay.views=[view(.24)];
      draw(eye,mIdentity());
      assert(mesh.length>0 && mesh.length<both);
      for(let i=0;i<mesh.length;i+=16)assert(mesh[i]>0 && Math.abs(mesh[i+9]-.42)<1e-6);
      clay.views=[view(.13)];
      draw(eye,mIdentity());
      assert(mesh.some((v,i)=>i%16===7 && v<0 && mesh[i-7]>.23),'a bent tip may reach past the edge');
      clay.views=[view(.24)];
      draw([.285,.018,0],mIdentity());
      assert(mesh.some((v,i)=>i%16===7 && v<0));
      for(let i=0;i<mesh.length;i+=16)if(mesh[i+7]<0)
         assert(Math.hypot(mesh[i]-.285,mesh[i+2])<=-mesh[i+7]+1e-6,'fully faded blade submitted');

      // Table and low-resolution miniature views can share the same detail level.
      const shared=meadow(clay,plants,1);
      shared(eye);
      const table=mesh.length;
      shared(eye,mIdentity());
      assert(mesh.length>0 && mesh.length<table);
      shared(eye);
      assert.equal(mesh.length,table);
   }
   const {dock}=await load('js/scenes/windlab/world.js');
   const startX=dock().x;
   const {lakeWater}=await load('js/scenes/windlab/water.js');
   const {createCurrent}=await load('js/physics/current.js');
   // Match the original wind input at both weak and saturating speeds.
   for(const speed of [.04,1]) {
      const lake=lakeWater(),wind={sample:(x,z)=>[speed*z,-speed*x]};
      const reference=createCurrent({size:23,spacing:.023,damping:.43,limit:.045,inside});
      const dt=1/60;
      for(let i=0;i<90;i++) {
         for(const {x,z} of reference.cells) {
            const [u,v]=wind.sample(x,z);
            if(Math.hypot(u,v)>.002)reference.push(x,z,u*dt*.35,v*dt*.35);
         }
         reference.step(dt);
         lake.step(dt,wind,[],null);
      }
      const old=reference.sample(startX,.115),reduced=lake.current.sample(startX,.115);
      assert(Math.hypot(...old)>.001 && old.every((u,i)=>Math.abs(.25*u-reduced[i])<1e-7));
      assert(lake.surface.flow.some((x,i)=>i%5===4 && x>.01));
   }
   const stillLake=lakeWater(),b=dock();
   stillLake.step(.10,calm,[],b);
   assert(stillLake.surface.flow.every(x=>x===0) && !stillLake.foam.some(p=>p.wake && !p.age));
   b.vx=.04;b.turn=.5;
   stillLake.step(.10,calm,[],b);
   const trail=stillLake.foam.filter(p=>p.wake && !p.age);
   assert(trail.length===2 && trail[0].strength!==trail[1].strength);
   const spread=trail[1].z-trail[0].z;
   stillLake.step(.1,calm,[],null);
   assert(trail[1].z-trail[0].z>spread && trail.every(p=>p.age>0));
   // A forefinger, part of a palm and a replay hand share the same volume rule.
   const air=[{a:[.117,.022,0],b:[.117,.035,0],r:.01}];
   const dip=[{a:[.117,-.004,0],b:[.117,.015,0],r:.01}];
   const testSurface=lakeWater().water;
   testSurface.displace(dip,null);testSurface.displace(dip,dip);
   assert(!testSurface.at(.117,0),'tracking acquisition or a static hand moved the water');
   testSurface.displace(dip,air);
   assert(testSurface.at(.117,0)>.0001);
   testSurface.displace(air,dip);
   assert(Math.abs(testSurface.at(.117,0))<1e-8,'withdrawal must cancel the displaced volume');
   // A single translated capsule must move water in the direction of travel.
   const {createShallows}=await load('js/physics/shallows.js');
   const finger=(x,y=0,z=0)=>[{a:[x,y,z],b:[x,y+.04,z],r:.01}];
   const deep=createShallows(1,()=>true);
   const dipStep=(now,old)=>deep.step(1/60,[{now,old}],()=>0);
   dipStep(finger(0));
   assert(deep.contacts && !deep.peak,'tracking acquisition injected energy');
   for(let i=1;i<=18;i++)dipStep(finger(.005*i),finger(.005*(i-1)));
   assert(deep.at(.11,0)>.0001 && deep.at(.07,0)<-.0001,'a stroke needs a crest and a trough');
   assert.equal(deep.at(.09,.35),0,'a local stroke reached the far water too fast');
   const here=deep.at(.11,0);
   deep.step(.00001,[{now:finger(.58)}],()=>0);
   assert(Math.abs(deep.at(.11,0)-here)<.00001,'moving the grid to a new hand dragged the wake');
   for(let i=0;i<120;i++)dipStep(finger(.58),finger(.58));
   assert(deep.peak<.00005 && deep.contacts,'still fingers must not keep emitting waves');
   deep.step(0,[],()=>0);
   assert(!deep.active && !deep.peak,'time discontinuity left water behind');
   // Compare the same stroke through open water, a palm, and a finger gap.
   function transmitted(hz,barriers) {
      const field=createShallows(1,()=>true);
      const source=t=>{
         const x=-.21+.15*Math.min(1,2*t);
         return [{a:[x,-.004,-.06],b:[x,-.004,.06],r:.012}];
      };
      let peak=0;
      for(let i=1;i<=hz;i++) {
         field.step(1/hz,[{now:source(i/hz),old:source((i-1)/hz)},{now:barriers}],()=>0);
         peak=Math.max(peak,field.at(.04,0));
      }
      return peak;
   }
   const wallSection=(a,b)=>({a:[0,-.018,a],b:[0,-.018,b],r:.023});
   const open=[30,60,90].map(rate=>transmitted(rate,[]));
   assert(Math.min(...open)>.0002 && Math.max(...open)<1.2*Math.min(...open));
   const blockedWave=transmitted(60,[wallSection(-.085,.085)]);
   const gapWave=transmitted(60,[wallSection(-.085,-.043),wallSection(.043,.085)]);
   assert(blockedWave<.15*open[1] && gapWave>.3*open[1] && gapWave<open[1]);
   // Trace the whole waterline, including the two narrow capes. Even at
   // the limit of travel the bow must be able to pivot through a full turn.
   const angles=Array.from({length:180},(_,i)=>i*Math.PI/90);
   assert(Math.max(...angles.map(shore))-Math.min(...angles.map(shore))>.06);
   assert(Math.max(...angles.map(a=>height(a,.7*rim(a)+.3*shore(a))))>.05);
   for(const a of angles) {
      assert(shore(a)<rim(a) && innerBank(a)<outerBank(a));
      assert(rim(a)-shore(a)>.08 && height(a,shore(a)+.035)<.01,'steep or narrow lakeside meadow');
      assert(height(a,shore(a))===0 && height(a,island(a))===0);
      for(const r of [innerBank(a),outerBank(a)])for(let i=0;i<36;i++) {
         const turn=i*Math.PI/18;
         assert(inside(r*Math.sin(a)+.036*Math.sin(turn),r*Math.cos(a)+.036*Math.cos(turn)));
      }
   }
   let v,t,lab,hz;
   const travel=()=>v.boat.x-startX;
   const feed=(right=null,left=null,count=1)=>{
      for(let i=0;i<count;i++)v=lab.step({t:t+=1/hz,head,hands:{left,right}});
      return v;
   };
   function fresh(rate=60){lab=createLab();hz=rate;t=1;feed()}
   function press(id) {
      const button=v.buttons.find(b=>b.id===id);
      assert(button && !button.disabled,'unavailable '+id);
      feed();feed(hand(...button.center),null,Math.ceil(.82*hz));feed();
   }
   function sweep(z=.115,face=[1,0,0],block=null) {
      feed(fan(-.235,z,.078,face),block,Math.ceil(.36*hz));
      for(let i=1;i<=Math.round(.32*hz);i++)
         feed(fan(-.235+.118*i/Math.round(.32*hz),z,.078,face),block);
      feed(fan(-.117,z,.078,face),block,Math.ceil(.22*hz));
   }
   fresh();
   assert(v.current.cells.every(({x,z})=>inside(x,z)));
   assert(v.grass.every(({x,y,z})=>Math.abs(y-height(Math.atan2(x,z),Math.hypot(x,z)))<1e-7));
   feed(fan(-.18),null,40);
   feed(fan(-.055));feed();feed(fan(-.16));feed(null,null,90);
   assert.equal(v.boat.x,startX,'tracking jumps or idle hands emitted wind');
   assert.equal(v.mill.speed,0);
   // Isolate the axle from the air. A typical 1.2 s lull should not stall it.
   v.mill.speed=1;
   feed(null,null,72);
   assert(v.mill.speed>.3 && v.mill.speed<.55);
   feed(null,null,600);
   assert(v.mill.speed<.005);
   v.mill.speed=8;
   feed(null,null,72);
   assert(v.mill.speed<1.5,'fast blades should lose speed more quickly');
   fresh();flick(1,.045).forEach(h=>feed(h));
   assert(!v.ready && !v.mill.speed,'a near miss armed Keep');
   fresh();flick(-1).forEach(h=>feed(h));
   assert(v.mill.speed< -2 && v.cloud.seeds.length,'a reverse flick should also shed seeds');
   feed(flat(0,.034),null,20);
   assert(Math.abs(v.mill.speed)<.01,'a still palm did not brake the rotor');
   fresh();flick(1).forEach(h=>feed(h));
   assert(v.ready && v.hint.includes('Flick') && v.mill.speed>3 && !v.wind.peak && !v.wind.puffs.length);
   press('keep');press('shore');
   const tap=v.loops[0];
   for(const phase of [0,Math.PI/4]) {
      v.mill.angle=phase;v.mill.speed=0;
      tap.time=tap.duration+.449;tap.rate=2;
      let hits=0;
      for(let i=0;i<17;i++) {
         feed();
         if(!v.contacts.length)continue;
         const g=v.ghosts[0];
         assert(g.active && g.skyPose===g.pose && g.near===1,'invisible hit or solid return arc');
         hits++;
      }
      if(phase)assert(!hits && !v.mill.speed,'the recording hit an empty gap');
      else assert(hits && v.mill.speed>2,'a recorded finger should drive the actual blade');
   }
   fresh();
   for(let i=0;i<=13;i++)feed(flat(startX-.068+i*.003,.115,.024));
   assert(v.contacts.some(h=>h.body?.part==='hull') && v.boat.vx>.04 && v.boat.vx<=.065);
   fresh();
   const wallPose=flat(startX+.06,.115,.022).joints;
   v.loops.push({time:0,duration:1,rate:1,paused:true,frames:[{pose:wallPose,t:0},{pose:wallPose,t:1}]});
   v.boat.vx=.06;
   feed(null,null,70);
   assert(v.contacts[0].body.part==='hull' && travel()<.018 && Math.abs(v.boat.vx)<.001);
   v.boat.vx=-.035;feed();
   assert(v.boat.vx<-.03,'a paused hand trapped a departing boat');
   for(const trim of [1,0]) {
      fresh();v.boat.trim=trim;
      for(let i=0;i<=13;i++)feed(hand(startX+.017,.034,.085+i*.003));
      if(trim)assert(v.contacts[0].sail>0 && v.boat.belly>.5);
      else assert(!v.contacts.length,'a reefed sail kept its old collision width');
      feed(null,null,hz);
      assert(Math.abs(v.boat.belly)<.01,'the released sheet should settle');
   }
   const moves=[];
   for(const hz of [30,60,90]) {
      fresh(hz);sweep();feed(null,null,hz);
      moves.push(travel());
      assert(travel()>.035,'a moderate, open palm stroke must move the boat');
   }
   assert(Math.max(...moves)/Math.min(...moves)<1.18,'speed depends on refresh rate');
   fresh();sweep(.115,[0,1,0]);feed(null,null,60);
   assert(travel()<moves[1]*.5,'edge-on hand must displace less air');
   fresh();sweep(0);feed(null,null,30);
   assert(v.mill.angle>.4 && travel()<.005,'an off-axis sail must miss a centred gust');
   fresh();sweep(.115,undefined,flat(-.088));feed(null,flat(-.088),60);
   assert(travel()<moves[1]*.25,'an intervening live palm should shield the sail');
   const blocked=travel();
   fresh();sweep(.115,undefined,fan(-.088));feed(null,fan(-.088),60);
   assert(travel()>blocked*2 && travel()<moves[1],'a spread hand lets part of the wind through');
   function field(shape) {
      fresh();
      let centre=0,edge=0;
      for(let i=0;i<75;i++) {
         feed(shape(-.235+.006*Math.min(i,20),0));
         centre+=v.wind.sample(0,0)[0];edge+=v.wind.sample(0,.09)[0];
      }
      return {centre,edge};
   }
   const narrow=field(flat),wide=field(fan);
   assert(narrow.centre>wide.centre*2 && wide.edge>narrow.edge && wide.edge>.01);
   // A closing arc must not be trimmed at the far side like an out-and-back
   // fan stroke. Play the take with no live hand and measure both banks.
   fresh();
   feed(flat(.085,0),null,18);
   for(let i=1;i<=120;i++)feed(flat(.085*Math.cos(i*Math.PI/30),.085*Math.sin(i*Math.PI/30)));
   feed(flat(.085,0),null,18);
   press('keep');
   const circle=v.loops[0];
   assert(circle.orbit?.sign===1 && circle.duration>.9 && circle.duration<1.1,'Keep lost part of a circular sweep');
   feed(null,null,180);
   assert(v.wind.sample(0,.085)[0]<-.005 && v.wind.sample(0,-.085)[0]>.005);
   t+=.22;feed();
   assert.equal(v.wind.peak,0,'tracking gap must discard stored air');
   // A faster ellipse straddles the shore. Vary height, leave on a partial
   // turn, then make a short movement on the way to the button.
   fresh();
   for(let i=0;i<140;i++) {
      const a=-i*2*Math.PI/38;
      feed(flat(.035+.139*Math.cos(a),.065+.106*Math.sin(a),.143+.037*Math.cos(a)));
   }
   feed(null,null,35);
   for(let i=0;i<=8;i++)feed(flat(.11-.009*i,.09,.16));
   feed(null,null,14);
   assert(v.hint.includes('Circle ready'));
   press('keep');
   const saved=v.loops[0];
   assert(saved.orbit?.sign===-1 && saved.duration>.55 && saved.duration<.7);
   // Follow actual seeds. A velocity measurement at an empty point could
   // pass even if every seed flew straight out of the circulating air.
   const observer=observeOrbit(saved.orbit);
   for(let i=0;i<240;i++)observer.step(feed().cloud.seeds);
   assert(observer.counts.half>=5,'no visible half-turns');
   fresh();
   for(let i=0;i<150;i++)feed(flat(.13*Math.sin(i*.16),.084+.004*Math.sin(i*.32)));
   feed(null,null,16);press('keep');
   assert(!v.loops[0].orbit,'a back-and-forth stroke became a vortex');
   // Pause a closed hand downstream. Its only effect is now on passing gusts.
   fresh();
   for(let i=0;i<40;i++)feed(flat(-.097+.006*Math.min(i,19)));
   press('keep');press('pause0');feed(null,null,60);
   assert(!v.wind.puffs.length && !v.ghosts[0].skyPose);
   sweep();
   assert(v.wind.puffs.some(p=>p.blocker?.id==='loop0') && v.wind.puffs.every(p=>p.source==='right'));
   // The short takes on Quest lasted 80–120 ms. At 2× and 36 Hz a complete
   // stroke may have only one displayed pose in the active part of the loop.
   fresh(90);
   for(let i=0;i<27;i++)feed(flat(-.21+.009*Math.min(i,7),0));
   press('keep');
   assert(v.loops[0].duration<.081);
   hz=36;
   function gusts() {
      feed(null,null,hz);
      let sum=0;
      for(let i=0;i<8*hz;i++) {
         const [x]=feed().millWind;
         assert(x>=0,'the return must stay quiet at every speed');
         sum+=x;
      }
      return sum;
   }
   const normal=gusts();press('speed0');
   const fast=gusts();press('speed0');
   const slow=gusts();
   assert(slow>0 && slow<normal*.45 && fast>normal*1.7 && fast<normal*2.3);
   fresh();
   assert(!v.ready && v.buttons[0].disabled);
   sweep();
   assert(v.ready && !v.loops.length,'a sweep is available without a recording mode');
   // Withdrawing from the water must not overwrite the incoming sweep.
   for(let i=1;i<=20;i++)feed(fan(-.117-.008*i));
   feed(fan(-.277),null,14);
   press('keep');
   assert.equal(v.loops.length,1);
   assert(!v.ready && v.buttons[0].disabled,'one press consumes the sweep');
   press('dock');
   let reverse=false;
   for(let i=0;i<210;i++){
      feed();
      reverse ||= v.wind.puffs.some(p=>p.dx<-.01);
   }
   assert(travel()>.075 && !reverse,'loop must blow even after hands leave, with a quiet return');
   assert(inside(v.boat.x,v.boat.z));
   press('pause0');
   feed(null,null,60);assert(!v.wind.puffs.length);
   // Dock resets the hull, not the water. Residual flow must carry it,
   // and then dissipate if the hand stays paused.
   press('dock');
   const drift=()=>Math.hypot(...v.current.sample(startX,.115));
   const initial=drift();
   feed(null,null,90);assert(initial>.005 && travel()>.005 && travel()<.01 && !v.wind.puffs.length);
   feed(null,null,900);assert(drift()<initial*.01);
   sweep(0);press('keep');feed(null,null,70);
   assert.equal(v.loops.length,2);assert(v.loops[0].paused && v.mill.speed>.1);
   assert(!v.ready,'playing hands must not record themselves');
   sweep();press('reset');assert(!v.loops.length && !v.ready && v.boat.x===startX);
   feed(fan(-.235),null,28);feed(fan(-.206));feed(fan(-.18));feed();
   feed(fan(-.11),null,42);assert(!v.ready,'do not save across tracking loss');
   fresh();
   feed(grip(startX,.04,.115),null,8);
   for(let i=1;i<=18;i++)feed(grip(startX+.005*i,.04,.115));
   assert(travel()>.075 && !v.wind.puffs.length && !v.ready,'pinch moves the boat without blowing');
   feed();feed(null,null,70);assert(Math.abs(v.boat.vx)<.001);
   // Rotate the same sweep around the island. No hand or button input
   // during the measured interval. A single repeated stroke now builds
   // circulation. Reversing it must reverse the travel, too.
   function turns(count,direction=1) {
      fresh();
      for(let i=0;i<count;i++) {
         const a=i*2*Math.PI/count;
         function rotated(x) {
            return {joints:fan(x*direction).joints.map(([x,y,z])=>
               [x*Math.cos(a)+z*Math.sin(a),y,z*Math.cos(a)-x*Math.sin(a)])};
         }
         feed(rotated(-.235),null,18);
         for(let k=1;k<=19;k++)feed(rotated(-.235+.118*k/19));
         feed(rotated(-.117),null,18);
         press('keep');
         assert.equal(v.loops.length,i+1);
      }
      press('dock');
      let prev=Math.atan2(v.boat.x,v.boat.z),angle=0;
      for(let i=0;i<1800;i++) {
         const {x,z}=feed().boat,d=Math.atan2(x,z)-prev;
         angle+=Math.atan2(Math.sin(d),Math.cos(d));prev+=d;
         const a=Math.atan2(x,z),r=Math.hypot(x,z);
         assert(r<=outerBank(a)+1e-6 && r>=innerBank(a)-1e-6);
      }
      return angle/(2*Math.PI);
   }
   const laps=[1,2,3,4].map(n=>turns(n));
   const reverseLap=turns(1,-1);
   console.log('Simulated laps in 30 s (1–4 hands, reversed stroke)',[...laps,reverseLap].map(x=>x.toFixed(2)));
   // One fan now carries the boat partway round. More fans must still help.
   assert(laps[0]>.25 && laps[0]<.75 && laps[3]>1.25 && reverseLap<-.25);
   assert(laps.slice(1).every((x,i)=>x>laps[i]));
   fresh();
   feed(grip(startX,.04,.115),null,6);feed(grip(-.145,.04,0));
   assert.equal(v.boat.x,startX,'a tracking jump during pinch teleported the boat');
   fresh();sweep();t+=.22;feed();
   assert(v.ready,'a brief tracking gap erased a finished sweep');
   feed(null,null,420);
   assert(!v.ready && !v.loops.length,'unused sweeps expire');
   fresh(90);feed(fan(-.22,.115,.16),null,10);
   for(let i=1;i<34;i++)feed(fan(-.22+.003*i,.115-.004*i,.16+.008*i));
   feed(fan(-.121,-.017,.424),null,30);
   assert(!v.ready,'reaching above the table extended a tiny movement into a sweep');
   fresh();
   // The same joint position can arrive on several successive frames.
   feed(fan(-.235),null,6);
   for(let i=1;i<=12;i++)feed(fan(-.235+i*.01),null,7);
   feed(fan(-.115),null,14);
   assert(v.ready,'short gaps between hand updates split a continuous sweep');
   press('keep');
   assert(v.loops[0].duration>1);
   fresh();
   for(let i=0;i<=24;i++)feed(null,fan(-.24+i*.006,0));
   feed(null,fan(-.096,0),12);
   press('keep');
   assert.equal(v.loops[0].side,'left','either hand may press Keep');
   // A grab is a rigid edit, not a re-recording or a stroke. The original
   // coordinates remain untouched. Turn +x into -z and verify the actual gust.
   const {mTransform,mInverse,mRotateY,add,subtract,distance}=await load('js/render/core/cg.js');
   const {hull,handles,landing,seat}=await load('js/scenes/windlab/mini.js');
   // Lift by the mast, release over land, then take the same hull back to water.
   fresh();
   for(let i=0;i<=24;i++)feed(grip(startX-.009*i,.04+.006*i,.115));
   const landX=v.boat.x;
   assert(v.grab==='right' && Math.abs(v.boat.y-.144)<1e-6 && !inside(landX,.115));
   feed(hand(landX,.184,.115));
   assert(!v.grab && v.boat.y>0 && v.boat.y<.144);
   feed(null,null,hz);
   assert(v.boat.x===landX && v.boat.y>=height(Math.atan2(landX,.115),Math.hypot(landX,.115))+.0039);
   assert(!v.boat.vx && !v.boat.vz);
   const grounded=v.boat.y;
   for(let i=0;i<=24;i++)feed(grip(landX+.009*i,grounded+.04+.004*i,.115));
   feed(null,null,hz);
   assert(!v.grab && v.boat.y===0 && Math.abs(v.boat.x-startX)<.001);
   fresh();
   v.boat.x=0;v.boat.z=outerBank(0);
   for(let i=0;i<=6;i++)feed(grip(0,.04,outerBank(0)+i*.002));
   feed();
   assert(!v.boat.y && v.boat.z>outerBank(0)+.009,'shallow water should neither strand nor snap the hull');
   feed(null,null,hz);
   assert(v.boat.z<=outerBank(0)+1e-5);

   const scoop=(side,x,y,z,up=1)=>({joints:makeHand({side,wrist:[x,y,z+.055],N:[0,up,0]})});
   const switchWith=(id,left)=>feed(hand(...v.buttons.find(b=>b.id===id).center),left,24);
   fresh();sweep();
   switchWith('shore',flat(0,.034));
   v.mill.speed=4;feed();
   assert(!v.ready && !v.loops.length && v.contacts.some(c=>c.id==='fixed-left' && c.paused));
   assert.equal(v.mill.speed,0,'frozen palm should still stop the rotor');
   fresh();
   for(let i=0;i<=31;i++)feed(null,scoop('left',startX,-.05+.001*i,.115));
   assert(!v.grab,'a grazing pass lifted the boat');
   fresh();
   for(let i=0;i<=22;i++)feed(null,scoop('left',startX,-.05+.008*i,.115));
   assert(v.boat.held.kind==='palm' && v.boat.y>.14);
   const supporting=scoop('left',startX,.126,.115);
   for(let i=0;i<=13;i++)feed(hand(v.boat.x+.017,v.boat.y+.034,v.boat.z-.03+i*.003),supporting);
   assert(v.contacts.some(c=>c.id==='right' && c.sail>0),'the lifted sail should still respond to the other hand');
   switchWith('shore',supporting);
   const high=v.boat.y;
   assert.deepEqual(Object.keys(v.frozen),['left']);
   assert(v.mode==='shore' && !v.ready && !v.loops.length && high>.14);
   feed(null,hand(.3,.1,.1,false,'left'),20);
   press('boat');
   assert(v.mode==='boat' && v.boat.y===high && v.eye[1]>.15 && !v.stroke.x);
   assert(distance(v.eye,mTransform(hull(v.boat),seat))<1e-7);
   press('table');feed(null,null,hz);
   assert(!v.grab && !v.frozen.left && v.boat.y===0);

   fresh();
   for(let i=0;i<=22;i++)feed(scoop('right',0,-.05+.008*i,landing[2],-1));
   assert(!v.scout.held,'back of the hand picked up the scout');
   feed();
   for(let i=0;i<=22;i++)feed(scoop('right',0,-.05+.008*i,landing[2]));
   assert(v.scout.held.kind==='palm' && v.scout.y>.15);
   feed(null,null,hz);
   assert(!v.scout.held && v.scout.y===landing[1]);
   for(let i=0;i<=20;i++)feed(null,grip(.005*i,landing[1]+.008*i,landing[2],'left'));
   const scoutGrip=grip(.1,landing[1]+.16,landing[2],'left');
   switchWith('shore',scoutGrip);
   const watch=[v.scout.x,v.scout.y,v.scout.z];
   assert(watch[1]>.17 && distance(v.eye,watch)<1e-7 && v.scout.held.kind==='pinch');
   feed(null,null,20);
   assert(distance(v.eye,watch)<1e-7,'lost miniature tracking dropped the frozen hand');
   switchWith('table',scoutGrip);
   assert(!v.frozen.left && v.scout.held && v.scout.y===watch[1]);
   feed(null,null,hz);
   assert(v.scout.x>.099 && v.scout.y<.04 && !v.scout.held);
   press('reset');
   assert(distance([v.scout.x,v.scout.y,v.scout.z],landing)<1e-7);

   // A kept lift replays by the live rules: on every pass it raises the scout
   // from below, lowers it and lets go, with no live hand in view.
   fresh();
   const beneath=y=>scoop('right',0,y,landing[2]);
   for(let i=0;i<=22;i++)feed(beneath(-.05+.008*i));
   assert(v.scout.held?.side==='right' && !v.ready);
   for(let i=1;i<=22;i++)feed(beneath(.126-.008*i));
   assert(!v.scout.held && v.scout.y===landing[1]);
   assert(v.ready && v.hint.startsWith('Carry ready'),'putting the scout down did not offer Keep');
   // Pulling the palm away past the docked boat must not replace the carry with a flick or a sweep.
   for(let i=1;i<=30;i++)feed(scoop('right',.009*i,.03,landing[2]));
   assert(v.hint.startsWith('Carry ready'),'pulling the hand away replaced the carry: '+v.hint);
   press('keep');
   const elevator=v.loops[0];
   assert(elevator.carry && elevator.lift===0 && elevator.duration>.6);
   let lifts=0,top=0,landed=0,was=false;
   for(let i=0;i<Math.ceil(3.4*hz);i++) {
      feed();
      const now=v.scout.held?.side==='loop0';
      if(now && !was)lifts++;
      if(now)top=Math.max(top,v.scout.y);
      if(was && !now && v.scout.y===landing[1])landed++;
      was=now;
   }
   assert(lifts>=2 && landed>=2 && top>.12,'a kept lift should raise and lower the scout on each pass: '+[lifts,landed,top]);
   // From the scout's eyes the recorded hand is a lift.
   press('shore');
   let eyeLow=Infinity,eyeHigh=-Infinity;
   for(let i=0;i<Math.ceil(1.8*hz);i++) { feed();eyeLow=Math.min(eyeLow,v.eye[1]);eyeHigh=Math.max(eyeHigh,v.eye[1]); }
   assert(v.mode==='shore' && eyeHigh-eyeLow>.09,'the scout view did not ride with the recorded hand: '+(eyeHigh-eyeLow));
   press('table');
   // Paused, it holds the scout up. A live hand can take it over; deleting the hand lets go.
   for(let i=0;i<3*hz && !(v.scout.held?.side==='loop0' && v.scout.y>.08);i++)feed();
   assert(v.scout.held?.side==='loop0');
   elevator.paused=true;
   const raised=v.scout.y;
   feed(null,null,30);
   assert(v.scout.held?.side==='loop0' && v.scout.y===raised,'a paused hand dropped the scout');
   feed(null,grip(v.scout.x,v.scout.y,v.scout.z,'left'));
   assert(v.scout.held?.side==='left' && !v.edit,'a live pinch could not take the scout from a recorded hand');
   feed(null,null,hz);
   assert(!v.scout.held && v.scout.y===landing[1]);
   elevator.paused=false;
   for(let i=0;i<3*hz && v.scout.held?.side!=='loop0';i++)feed();
   assert(v.scout.held?.side==='loop0','the hand did not pick the scout up again');
   elevator.paused=true;
   press('remove0');
   assert(!v.loops.length && !v.scout.held,'deleting the hand kept the scout held');
   feed(null,null,hz);
   assert(v.scout.y===landing[1]);

   fresh();sweep();press('keep');press('pause0');feed(null,null,55);
   const clip=v.loops[0],before=JSON.stringify(clip.frames),at=clip.time;
   const wrist=v.ghosts[0].pose[0],tip=v.ghosts[0].pose[9];
   const pin=grip(...wrist).joints;
   const centre=pin[4].map((x,k)=>(x+pin[9][k])/2);
   const turn=(p,u)=>add(add(centre,[.056*u,0,-.084*u]),mTransform(mRotateY(u*Math.PI/2),subtract(p,centre)));
   for(let i=0;i<=24;i++)feed({joints:pin.map(p=>turn(p,i/24))});
   assert.equal(v.edit.index,0);
   assert(distance(v.ghosts[0].pose[9],turn(tip,1))<1e-6);
   assert(!v.wind.puffs.length && !v.ready && clip.time===at);
   feed();
   assert(!v.edit && clip.paused && JSON.stringify(clip.frames)===before);
   press('pause0');feed(null,null,40);
   assert(v.wind.puffs.some(p=>p.dz<-.99) && v.wind.puffs.every(p=>Math.abs(p.dx)<.001));
   feed(grip(...v.ghosts[0].pose[0]));
   const heldAt=clip.time;
   feed(grip(...v.ghosts[0].pose[0]),null,50);
   assert(clip.time===heldAt && !v.wind.puffs.length);
   feed();assert(!v.edit && clip.time!==heldAt);
   sweep();press('keep');
   const second=v.loops[1];
   assert.equal(v.selected,1);
   assert.equal(v.buttons.filter(b=>b.id.startsWith('remove')).length,1);
   press('speed1');
   assert.equal(second.rate,2);
   assert.equal(clip.rate,1);
   press('select0');
   assert(!v.loops[0].paused && v.buttons.some(b=>b.id==='remove0'));
   const del=hand(...v.buttons.find(b=>b.id==='remove0').center);
   feed(del,null,30);assert.equal(v.loops.length,2);
   feed(del,null,90);feed();
   assert(v.loops.length===1 && v.loops[0]===second && !second.paused);
   assert.equal(v.buttons.find(b=>b.id==='speed0').label,'2×');
   press('speed0');assert.equal(second.rate,.3);
   press('speed0');assert.equal(second.rate,1);

   const ripple=()=>Math.max(...v.water.height.map(Math.abs));
   const bend=()=>Math.max(...v.grass.map(p=>Math.hypot(p.dx,p.dz)));
   fresh();
   const hill=v.grass.reduce((a,b)=>a.y>b.y?a:b);
   feed(hand(hill.x+.003,hill.y+hill.length*.6,hill.z),null,14);
   assert(hill.dx<-.15 && !ripple(),'touching uphill grass must not splash the lake');
   fresh();feed(null,null,30);
   assert.equal(ripple()+bend(),0,'nothing moves without input');
   sweep(0);
   assert(ripple()>.00005 && bend()>.05 && v.mill.angle>0);
   assert(v.cloud.seeds.length);
   press('reset');assert.equal(ripple()+bend()+v.cloud.seeds.length,0);
   for(let i=0;i<14;i++)feed(hand(.117,.023-.002*i,0));
   assert(ripple()>.0001 && !v.wind.puffs.length,'vertical finger dip');
   assert(v.splash.power>0);
   feed(null,null,270);assert(ripple()<.00001,'waves settle');
   fresh();press('shore');
   assert(v.mode==='shore' && distance(v.eye,landing)<1e-7);
   const toRoom=p=>mTransform(v.mini.toWorld,p);
   const tuft=v.grass[0];
   feed(hand(...toRoom([tuft.x+.001,.011,tuft.z])),null,14);
   assert(tuft.dx<-.2,'a miniature finger must brush the actual grass');
   feed();
   for(let i=0;i<14;i++)feed(hand(...toRoom([-.003+.0004*i,.003,.19])));
   assert.equal(ripple(),0,'hovering 12 cm above the lake in miniature must not make a wave');
   assert(!v.shallows.active);
   feed();
   for(let i=0;i<=20;i++)feed(hand(...toRoom([0,.007-.00035*i,.190])));
   assert(!ripple() && !v.wind.puffs.length && !v.ready,'a small finger disturbed the whole lake');
   assert(v.shallows.peak>.0001 && v.shallows.contacts);
   feed(hand(...toRoom([0,0,.19])),null,hz);
   assert(v.shallows.peak<.00005 && v.shallows.contacts,'a still fingertip only leaves a waterline');
   assert(v.splash.power<.001,'a stationary finger kept splashing');
   feed(hand(...toRoom([0,.00035,.19])));
   assert(v.shallows.peak>.00005,'lifting the finger should refill the dimple');
   feed(null,null,hz);
   const under=x=>hand(...toRoom([x,-.001,.185]));
   feed(under(0));
   assert(!v.shallows.peak,'reacquiring a submerged hand created a splash');
   for(let i=1;i<=24;i++)feed(under(i*.0002));
   assert(v.shallows.peak>.00005 && !ripple(),'underwater motion should stay local');
   feed(null,null,hz);
   assert(!v.shallows.active && !v.shallows.contacts);
   // The horizontal stroke also pushed a real current towards the boat.
   // Isolate the rudder test below in still water.
   fresh();press('shore');
   const moved=add(head.o,[.2,0,0]);
   v=lab.step({t:t+=1/hz,head:{...head,o:moved},hands:{}});
   assert(distance(v.eye,add(landing,[.005,0,0]))<1e-7);
   assert(distance(toRoom(v.eye),moved)<1e-7);
   feed();press('boat');
   assert(v.mode==='boat' && distance(v.eye,mTransform(hull(v.boat),seat))<1e-7);
   const crouch=add(head.o,[.1,-.57,0]);
   v=lab.step({t:t+=1/hz,head:{...head,o:crouch},hands:{}});
   assert(v.eye[1]>.0059 && distance(toRoom(v.eye),crouch)<1e-7,'a deep crouch clipped the deck');
   feed();assert(distance(v.eye,mTransform(hull(v.boat),seat))<1e-7);
   const pull=(p,dx,dz)=>grip(...toRoom(mTransform(hull(v.boat),add(p,[dx,0,dz]))));
   const {helm,sheet}=handles(v.boat);
   for(let i=0;i<=12;i++)feed(pull(helm,0,i*.00026));
   assert(v.control.id==='helm' && v.boat.rudder>.75 && v.boat.x===startX,'rudder cannot supply thrust');
   v.boat.vx=.05;
   for(let i=0;i<hz/2;i++)feed(pull(helm,0,.003));
   const course=Math.atan2(v.boat.vz,v.boat.vx);
   assert(course>.18 && course<.28 && v.boat.heading<0,'steer a moving boat without spinning the view');
   assert(distance(toRoom(v.eye),head.o)<1e-7);
   feed();assert(!v.control);
   for(let i=0;i<=15;i++)feed(pull(sheet,.00028*i,0));
   assert(v.control.id==='sheet' && v.boat.trim<.3);
   feed();press('table');
   assert(v.mode==='table' && !v.mini && v.boat.trim<.3 && !v.ready && !v.grab);
   fresh();sweep();press('keep');press('dock');
   const same=v.boat;
   press('shore');press('boat');feed(null,null,60);
   assert(v.boat===same && travel()>.05 && v.loops.length===1 && !v.ready);
   assert(!v.wind.puffs.some(p=>p.source!=='loop0'));
   press('table');assert(v.loops.length===1 && v.boat===same);
   // The wearer turns a quarter turn and looks down while the world runs.
   // The table button must be reachable in the relocated menu.
   press('shore');
   const turned=(d,right)=>lab.step({t:t+=1/hz,head:{...head,d},hands:{right}});
   const rightward=[1,0,0];
   v=turned(rightward);
   const p=mTransform(v.menu,v.buttons.find(b=>b.id==='table').center);
   assert(p[0]>.3 && distance(p,head.o)<.56);
   const clock=v.loops[0].time;
   v=turned([0,-1,0]);
   assert(v.loops[0].time!==clock && v.mini && Number.isFinite(v.yaw));
   for(let i=0;i<25;i++)v=turned(rightward,hand(...p));
   assert(v.mode==='table' && v.loops.length===1);
   fresh();press('shore');
   const exit=hand(...v.buttons.find(b=>b.id==='table').center);
   feed(exit,null,10);feed();feed(exit,null,10);
   assert.equal(v.mode,'shore','losing the finger must cancel dwell');
   t+=.4;feed(exit);
   assert.equal(v.hover.progress,0,'time away from the scene cannot press a button');
   for(let i=0;i<24;i++) {
      if(i%5===0)t+=.184;
      feed(exit);
   }
   assert.equal(v.mode,'table','a slow display should still allow leaving the miniature view');
   // Touch the water next to the rail. No wind or controls. The arm
   // travels 25 cm towards the body, then rises before its return.
   function paddle(side,y=-.255,x=.39,n=Math.round(.4*hz)) {
      const at=(z,h)=>hand(x*side,h,z,false,side>0?'right':'left');
      const frame=p=>side>0?feed(p):feed(null,p);
      for(let i=0;i<=n;i++)frame(at(-.04+.25*i/n,y));
      for(let i=1;i<=8;i++)frame(at(.21,y+i*.01));
      feed();
   }
   const trips=[];
   for(const rate of [30,60,90]) {
      fresh(rate);press('boat');
      paddle(1,-.17);assert(!v.ready && v.boat.x===startX,'dry hands must not row');
      paddle(1,-.255,.1);
      assert(!v.ready && v.boat.x===startX && !ripple() && !drift() && !v.shallows.active,
         'hands inside the hull touched the water');
      paddle(1);
      assert(v.ready && travel()>.002 && v.boat.heading>0 && !v.wind.puffs.length);
      press('keep');
      const loop=v.loops[0],start=v.boat.x;
      assert(loop.aboard && !v.ready);
      let rowWake=false;
      for(let i=0;i<rate*4;i++) {
         const before=loop.time;
         feed();
         if(i>rate && v.shallows.contacts && v.shallows.peak>.0001)rowWake=true;
         if(before>=loop.duration && loop.time>=before)assert.equal(v.stroke.x,0,'return applies no thrust');
      }
      assert(rowWake,'a recorded hand must also displace the water under its stroke');
      trips.push(v.boat.x-start);
      assert(v.boat.x>start+.025 && !v.ready && !v.wind.puffs.length);
      press('table');press('pause0');
      const pose=v.ghosts[0].pose[9],initial=hull(v.boat);
      const local=mTransform(mInverse(initial),pose);
      v.boat.heading+=Math.PI/2;feed();
      assert(distance(mTransform(hull(v.boat),local),v.ghosts[0].pose[9])<1e-7);
      assert(!v.stroke.x && !v.stroke.turn);
      const paused=loop.time;
      press('speed0');
      assert(loop.rate===2 && loop.time===paused && !v.stroke.x);
      press('pause0');
      const clock=loop.time;
      feed();
      assert(Math.abs(loop.time-(clock+2/hz)%(loop.duration+.45))<1e-8);
      press('remove0');assert.equal(v.loops.length,0);
   }
   assert(Math.max(...trips)/Math.min(...trips)<1.2);
   const pulls=[];
   for(const rate of [30,49,90]) {
      fresh(90);press('boat');paddle(1,-.255,.39,7);
      press('keep');press('table');press('speed0');press('dock');
      hz=rate;
      const loop=v.loops[0];
      assert(loop.duration<.081);
      let total=0,hit=false;
      for(let i=0;i<6*hz;i++) {
         const before=loop.time;
         feed();
         if(loop.time<before)hit=false;
         hit ||= v.stroke.x>0;
         total+=v.stroke.x;
         if(before<loop.duration && loop.time>=loop.duration)assert(hit,'lost a fast pull');
      }
      pulls.push(total);
   }
   assert(Math.min(...pulls)>.2 && Math.max(...pulls)/Math.min(...pulls)<1.05);
   fresh();press('boat');paddle(-1);
   assert(v.ready && travel()>0 && v.boat.heading<0,'reversing sides must reverse yaw');
   press('keep');paddle(1);press('keep');
   assert(v.loops.length===2 && v.loops.every(l=>l.aboard));
   const paired=v.boat.x;
   feed(null,null,100);
   assert(v.boat.x>paired+.017 && !v.wind.puffs.length && !v.ready);
   press('table');
   const clockBeforeGrab=v.loops[0].time;
   feed(grip(v.boat.x,.04,v.boat.z),null,10);
   assert(v.grab && v.loops[0].time===clockBeforeGrab && !v.stroke.x,'lifting the boat must suspend rowing');
   feed();assert(!v.grab && v.loops[0].time!==clockBeforeGrab);
   fresh();press('boat');
   // Two simultaneous pulls can reverse a drift, even while the water
   // underneath the hull is still moving the other way.
   for(let i=0;i<30;i++) { v.current.push(startX,.115,-.005,0);feed(); }
   assert(v.boat.vx<-.01 && v.drift[0]<-.03);
   for(let i=0;i<=24;i++) {
      const z=-.04+.25*i/24;
      feed(hand(.39,-.255,z),hand(-.39,-.255,z,false,'left'));
   }
   assert(v.boat.vx>.005 && v.drift[0]<-.02,'two hands could not row against the current');
   fresh();press('boat');
   const still=hand(.4,-.25,.02);
   feed(still);v.boat.vx=.04;v.boat.turn=.9;
   for(let i=0;i<75;i++) {
      feed(still);
      assert(!v.stroke.x && !v.stroke.z && !v.stroke.turn,'boat motion made an idle hand row');
   }
   assert(!v.ready);
   fresh();press('boat');
   feed(still);feed(hand(.4,-.25,.3));feed();feed(still);feed();
   assert(!v.ready && v.boat.x===startX,'a joint jump or reacquisition cannot propel the hull');
   // From rest at the bank a turn must be possible before the next gust.
   fresh();press('boat');
   v.boat.x=0;v.boat.z=outerBank(0);feed();
   const bow=()=>toRoom(mTransform(hull(v.boat),[.03,0,0]));
   const initialBow=bow();
   for(let i=0;i<=hz/2;i++)feed(pull(helm,0,Math.min(.003,i*.0003)));
   assert(v.boat.heading<-.1 && Math.abs(v.boat.x)<1e-8 && Math.abs(v.boat.z-outerBank(0))<1e-8);
   // Hold the same physical grip through the turn, then look to starboard.
   const rudder=v.boat.rudder,heading=v.boat.heading;
   feed(pull(helm,0,.003),null,hz);
   assert(heading-v.boat.heading>.4 && heading-v.boat.heading<Math.PI/6,'a held helm should turn steadily');
   assert(distance(bow(),initialBow)<1e-7,'the bow swung away from the seated player');
   assert(Math.abs(v.boat.rudder-rudder)<1e-7,'turning the hull changed a steady helm input');
   v=turned(rightward);
   assert(distance(bow(),initialBow)<1e-7 && Math.abs(v.yaw+Math.PI/2)<1e-7,'looking around moved the boat');
   console.log('Wind field, hands, occlusion, loops, boat and controls passed. Sweep travel (mm, 30/60/90 Hz)',moves.map(x=>Math.round(x*1000)));
}
if(require.main===module)run().catch(e=>{console.error(e.message,e.stack.split('\n').filter(l=>!l.includes('base64')).slice(1,5));process.exitCode=1});
