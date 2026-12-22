import { hub } from './seeds.js';
import { scale } from './mini.js';

// Short mono textures, made once. Filter and position them in Web Audio
// so a dropped display frame doesn't interrupt the sound.
function texture(ctx,kind) {
   const hz=24000,buffer=ctx.createBuffer(1,4*hz,hz),data=buffer.getChannelData(0);
   let low=0,fizz=0,phase=0,step=0;
   for(let i=0;i<data.length;i++) {
      const t=i/hz,n=2*Math.random()-1;
      low+=.085*(n-low);
      let sample=n;
      if(kind==='wind')sample=low*2;
      if(kind==='grass')sample=n*(.24+.76*Math.abs(Math.sin(41*t+4*Math.sin(27*t))));
      if(kind==='cloth')sample=(low+.45*n)*(.18+.82*Math.sin(32*t+2*Math.sin(19*t))**6);
      if(kind==='wood')sample=low+.12*Math.sin(1160*t+6*Math.sin(30*t)+low);
      if(kind==='water') {
         if(Math.random()<.0014) { fizz=.32;step=.08+.23*Math.random(); }
         phase+=step*(1.4-fizz);fizz*=.996;
         sample=low*(.75+.3*Math.sin(10*t))+.13*n+fizz*Math.sin(phase);
      }
      data[i]=sample*Math.min(1,i/150,(data.length-1-i)/150);
   }
   return buffer;
}

export function ambience(ctx,output=ctx.destination) {
   const voices=[];
   function layer(kind,type,Q) {
      const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter();
      const gain=ctx.createGain(),pan=ctx.createPanner();
      source.buffer=texture(ctx,kind);
      source.loop=true;filter.type=type;filter.Q.value=Q;gain.gain.value=0;
      // Low-rate HRTF nearly collapses the lateral water cue in Chromium.
      if(ctx.sampleRate>=32000 && kind!=='wind' && kind!=='grass')pan.panningModel='HRTF';
      pan.rolloffFactor=.18;
      source.connect(filter).connect(gain).connect(pan).connect(output);
      source.start();
      voices.push({source,gain,pan});
      return (volume,hz,x,y,z)=>{
         const dx=x-eye[0],dy=y-eye[1],dz=z-eye[2],back=s*dx+c*dz;
         gain.gain.setTargetAtTime(volume,now,kind==='water' ? .036 : .085);
         filter.frequency.setTargetAtTime(hz,now,.09);
         pan.positionX.setTargetAtTime((c*dx-s*dz)*size,now,.035);
         pan.positionY.setTargetAtTime((up*dy+tilt*back)*size,now,.035);
         pan.positionZ.setTargetAtTime((up*back-tilt*dy)*size,now,.035);
      };
   }
   const wind=layer('wind','bandpass',1.3),grass=layer('grass','bandpass',.82);
   const water=layer('water','lowpass',.5),sail=layer('cloth','bandpass',.7);
   const axle=layer('wood','bandpass',2.7);
   let now,eye,c,s,up,tilt,size,playing=false;
   function update(v) {
      playing=true;
      now=ctx.currentTime;eye=v.eye;
      // Use the rider's heading, leaving the classroom's shared listener alone.
      const yaw=v.yaw+(v.mini?v.mini.stand.yaw-v.mini.body.yaw:0);
      c=Math.cos(yaw);s=Math.sin(yaw);size=v.mini?1/scale:1;
      up=Math.cos(v.pitch);tilt=Math.sin(v.pitch);
      // A quiet bed of circulating air outlasts the travelling gusts.
      let energy=4*v.wind.peak**2,x=0,z=0;
      for(const p of v.wind.puffs) {
         const e=p.power*(1-p.r/p.limit);
         energy+=e;x+=e*(p.x+p.dx*p.r);z+=e*(p.z+p.dz*p.r);
      }
      const gust=Math.min(1,Math.sqrt(energy*.55));
      wind(.28*gust,165+355*gust,x/(energy||1),.085,z/(energy||1));
      let bend=0,bank;
      for(let i=0;i<v.grass.length;i+=8) {
         const a=v.grass[i],b=a.dx*a.dx+a.dz*a.dz;
         if(b>bend) { bend=b;bank=a; }
      }
      const rustle=Math.min(1,Math.sqrt(bend));
      grass(.116*rustle,1750+2300*gust,bank?.x||0,.012,bank?.z||0);
      const b=v.boat,touch=v.splash,wake=Math.hypot(b.vx,b.vz)/.065;
      const wet=Math.min(1,touch.power+.55*wake),point=touch.power>.25*wake?touch:b;
      water(.25*wet,550+2450*wet,point.x,0,point.z);
      const billow=Math.min(1,Math.abs(b.belly));
      sail(.23*billow,230+620*billow,b.x,b.y+.05,b.z);
      const turn=Math.min(1,Math.sqrt(Math.abs(v.mill.speed)*.38));
      const creak=.12+.88*(.5+.5*Math.cos(4*v.mill.angle))**4;
      axle(.31*turn*creak,178+92*turn,...hub);
   }
   function mute() {
      if(playing)for(const v of voices)v.gain.gain.setTargetAtTime(0,ctx.currentTime,.03);
      playing=false;
   }
   function dispose() {
      for(const {source,pan} of voices) { source.stop();source.disconnect();pan.disconnect(); }
   }
   return {update,mute,dispose};
}

export function xrAmbience(ctx) {
   const meter=window.handsRaw ? ctx.createAnalyser() : null;
   if(meter) { meter.fftSize=512;meter.connect(ctx.destination); }
   const data=meter && new Float32Array(meter.fftSize);
   const sound=ambience(ctx,meter||ctx.destination);
   let session,tried=false;
   function mute() {
      tried=false;
      sound.mute();
   }
   function resume() {
      if(!session || session.visibilityState!=='visible' || document.hidden)return;
      if(ctx.state==='suspended') {
         tried=true;
         ctx.resume().catch(error=>console.warn('Wind audio',error));
      }
   }
   function bind(next) {
      if(next===session)return;
      session?.removeEventListener('visibilitychange',mute);
      session?.removeEventListener('end',mute);
      session?.removeEventListener('selectstart',resume);
      session=next;
      session?.addEventListener('visibilitychange',mute);
      session?.addEventListener('end',mute);
      session?.addEventListener('selectstart',resume);
      mute();
   }
   document.addEventListener('visibilitychange',mute);
   function update(v) {
      bind(window.isXR()?window.xrFrame?.session:null);
      // The course audio handler suspends on window blur, including the
      // transition into a visible headset. Retry once per interruption.
      if(!v.body || session?.visibilityState!=='visible' || document.hidden)mute();
      else if(ctx.state==='running') {
         tried=false;
         sound.update(v);
      } else if(!tried)resume();
      if(meter) {
         meter.getFloatTimeDomainData(data);
         let sum=0;
         for(const sample of data)sum+=sample*sample;
         v.audioRms=ctx.state==='running'?Math.sqrt(sum/data.length):0;
      }
   }
   function dispose() {
      document.removeEventListener('visibilitychange',mute);
      bind(null);
      sound.dispose();
      meter?.disconnect();
   }
   return {update,dispose};
}
