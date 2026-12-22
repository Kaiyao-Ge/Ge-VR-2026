// Damped surface waves in a square grid centred at (0,0), metres, y up.
// A mask gives solid points a fixed height. Inputs are changes in vertical
// velocity, so a sustained load must be integrated over time by the caller.
export function createWaves({size,spacing,speed,damping,limit,inside}) {
   const n=size,half=(n-1)/2;
   const height=new Float32Array(n*n),velocity=new Float32Array(n*n),wet=new Uint8Array(n*n);
   const cells=[];
   for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++) {
      const k=i+j*n;
      if(!inside || inside((i-half)*spacing,(j-half)*spacing)) { wet[k]=1;cells.push(k); }
   }
   function at(x,z) {
      const a=x/spacing+half,b=z/spacing+half;
      if(a<0 || b<0 || a>=n-1 || b>=n-1)return 0;
      const i=Math.floor(a),j=Math.floor(b),k=i+j*n,u=a-i,v=b-j;
      return (height[k]*(1-u)+height[k+1]*u)*(1-v)
            +(height[k+n]*(1-u)+height[k+n+1]*u)*v;
   }
   function kick(x,z,dv,radius=1.6*spacing) {
      const a=x/spacing+half,b=z/spacing+half,r=radius/spacing;
      for(let j=Math.max(1,Math.ceil(b-r));j<=Math.min(n-2,b+r);j++)
         for(let i=Math.max(1,Math.ceil(a-r));i<=Math.min(n-2,a+r);i++) {
            const k=i+n*j,f=1-((i-a)**2+(j-b)**2)/(r*r);
            if(wet[k] && f>0)velocity[k]+=dv*f*f;
         }
   }
   // Measure the submerged interval of a vertical line through each capsule.
   // Overlapping joints displace the same column only once.
   const before=new Float32Array(n*n),after=new Float32Array(n*n);
   function columns(parts,out) {
      out.fill(0);
      for(const {a,b,r} of parts) {
         if(Math.min(a[1],b[1])>=r || Math.max(a[1],b[1])+r< -3*spacing)continue;
         const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],l=x*x+z*z;
         const slope=l>1e-10?y/Math.sqrt(l*(l+y*y)):0;
         const left=Math.max(1,Math.ceil(half+(Math.min(a[0],b[0])-r)/spacing));
         const right=Math.min(n-2,half+(Math.max(a[0],b[0])+r)/spacing);
         const back=Math.max(1,Math.ceil(half+(Math.min(a[2],b[2])-r)/spacing));
         const front=Math.min(n-2,half+(Math.max(a[2],b[2])+r)/spacing);
         for(let j=back;j<=front;j++)for(let i=left;i<=right;i++) {
            const k=i+n*j;
            if(!wet[k])continue;
            const u=(i-half)*spacing-a[0],v=(j-half)*spacing-a[2];
            const t=l>1e-10?(u*x+v*z)/l:0;
            const section=r*r-(u-t*x)**2-(v-t*z)**2;
            if(section<=0)continue;
            const shift=slope*Math.sqrt(section);
            const lo=l>1e-10?Math.max(0,Math.min(1,t-shift)):Number(y<0);
            const hi=l>1e-10?Math.max(0,Math.min(1,t+shift)):Number(y>=0);
            const bottom=a[1]+y*lo-Math.sqrt(Math.max(0,section-l*(t-lo)**2));
            const top=a[1]+y*hi+Math.sqrt(Math.max(0,section-l*(t-hi)**2));
            out[k]=Math.max(out[k],Math.min(0,top)-Math.max(-3*spacing,bottom));
         }
      }
   }
   function displace(parts,old) {
      // Never bridge tracking loss, the return arc or a placement edit.
      if(!old || ![parts,old].some(list=>list.some(p=>Math.min(p.a[1],p.b[1])<p.r)))return;
      columns(old,before);columns(parts,after);
      for(const k of cells) {
         const delta=after[k]-before[k];
         if(!delta)continue;
         // Soften large palm impulses without losing shallow fingertip dips.
         const d=limit*Math.tanh(.22*delta/limit);
         height[k]+=.5*d;
         for(const j of [k-1,k+1,k-n,k+n])if(wet[j])height[j]+=.125*d;
      }
   }
   function step(dt) {
      // Stay below the 2D wave equation's stability limit at any refresh rate.
      const count=Math.ceil(dt*speed/(.65*spacing));
      if(!count)return;
      const h=dt/count,decay=Math.exp(-damping*h),a=h*(speed/spacing)**2;
      for(let i=0;i<count;i++) {
         for(let j=0;j<cells.length;j++) {
            const k=cells[j];
            const lap=height[k-1]+height[k+1]+height[k-n]+height[k+n]-4*height[k];
            velocity[k]=(velocity[k]+a*lap)*decay;
         }
         for(let j=0;j<cells.length;j++) {
            const k=cells[j],y=height[k]+h*velocity[k];
            if(Math.abs(y)>limit) { velocity[k]=0;height[k]=Math.sign(y)*limit; }
            else height[k]=y;
         }
      }
   }
   return {size,spacing,height,at,kick,displace,step};
}
