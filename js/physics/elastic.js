// Damped displacement of a sheet held along its edges.
export function spring(frequency,damping) {
   const w=2*Math.PI*frequency;
   let x=0,v=0;
   return (target,dt)=>{
      const steps=Math.max(1,Math.ceil(dt*w*2)),h=dt/steps;
      for(let i=0;i<steps;i++) {
         v+=h*(w*w*(target-x)-2*damping*w*v);
         x+=h*v;
      }
      return x;
   };
}

// A stand of flexible stems. A gust bends the exposed tips first, then a
// travelling band of stems. Store the short delay at 30 Hz, independent of XR.
export function canopy(roots) {
   const rate=30,slots=32,history=new Float32Array(roots.length*slots*2);
   let clock=0;
   return (dt,wind,touches)=>{
      if(!dt)return;
      const start=clock;
      clock+=dt*rate;
      const press=1-Math.exp(-dt*19),release=1-Math.exp(-dt*4.6);
      let k=0;
      for(const p of roots) {
         const [u,v]=wind.sample(p.x,p.z);
         const speed=Math.sqrt(u*u+v*v);
         if(speed>.0001) {
            // Distance into the stand along the prevailing wind. A reversal
            // enters from the opposite edge. Never delay a hand contact.
            const across=(u*p.nx+v*p.nz)/speed;
            const lag=Math.max(1,Math.min(slots-2,rate*5*(p.halfWidth+across*p.offset)));
            const a=start+lag,i=Math.floor(a),t=a-i;
            const j=k+2*(i%slots),l=k+2*((i+1)%slots),w=clock-start;
            history[j]+=u*w*(1-t);history[j+1]+=v*w*(1-t);
            history[l]+=u*w*t;history[l+1]+=v*w*t;
         }
         let x=0,z=0;
         for(let i=Math.floor(start);i<clock;i++) {
            const j=k+2*(i%slots),w=(Math.min(i+1,clock)-Math.max(i,start))/(clock-start);
            x+=history[j]*w;z+=history[j+1]*w;
            if(i+1<=clock)history[j]=history[j+1]=0;
         }
         k+=2*slots;
         const flex=6*p.length/.013;
         x=flex*(x+.16*u);z=flex*(z+.16*v);
         for(const t of touches) {
            if(t.y>p.y+p.length+t.r || t.y<p.y-t.r)continue;
            const dx=p.x-t.x,dz=p.z-t.z,radius=t.r+.011;
            if(Math.abs(dx)>radius || Math.abs(dz)>radius)continue;
            const d=Math.sqrt(dx*dx+dz*dz);
            if(d>=radius)continue;
            const push=3*(1-d/radius)**2/(d+.0007);
            x+=push*dx;z+=push*dz;
         }
         // Overdamped recovery keeps a swept trail without bouncing upright.
         const strength=x*x+z*z,gain=1/Math.sqrt(1+strength);
         const a=strength*gain*gain>p.dx*p.dx+p.dz*p.dz ? press : release;
         p.dx+=a*(x*gain-p.dx);p.dz+=a*(z*gain-p.dz);
      }
   };
}
