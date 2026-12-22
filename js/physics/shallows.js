export const nx=128,nz=96;

// Local linear shallow water. Positions are in lake coordinates, heights
// and velocities in the player's metres. Store velocities on cell faces.
export function createShallows(scale,inside) {
   const dx=.01,cell=dx*scale;
   const grid=()=>new Float32Array(nx*nz);
   const h=grid(),u=grid(),v=grid(),loss=grid();
   const cover=grid(),pressure=grid(),vx=grid(),vz=grid();
   const patch={nx,nz,cell,x:0,z:0,height:h,cover,peak:0,contacts:0,active:false,step,at};
   let x0=nx,x1=0,z0=nz,z1=0;

   function at(x,z) {
      const i=Math.round((x-patch.x)/cell),j=Math.round((z-patch.z)/cell);
      return i<0||i>=nx||j<0||j>=nz?0:h[i+j*nx];
   }
   // Move by whole cells, keeping the overlap in lake coordinates.
   function move(x,z) {
      const a=Math.round((x-patch.x)/cell),b=Math.round((z-patch.z)/cell);
      for(const field of [h,u,v]) {
         if(!patch.active || Math.abs(a)>=nx || Math.abs(b)>=nz)field.fill(0);
         else {
            const offset=b*nx+a;
            field.copyWithin(Math.max(0,-offset),Math.max(0,offset));
            if(b>0)field.fill(0,(nz-b)*nx);
            if(b<0)field.fill(0,0,-b*nx);
            for(let k=0;k<field.length;k+=nx) {
               if(a>0)field.fill(0,k+nx-a,k+nx);
               if(a<0)field.fill(0,k,k-a);
            }
         }
      }
      patch.x+=a*cell;patch.z+=b*cell;
      if(patch.active) { x0-=a;x1-=a;z0-=b;z1-=b; }
      else { x0=nx;x1=0;z0=nz;z1=0; }
      // A sponge at the perimeter absorbs outgoing waves. Sample the fixed
      // bank in blocks only when the patch moves.
      for(let j=0;j<nz;j+=4)for(let i=0;i<nx;i+=4) {
         const water=inside(patch.x+(i+1.5)*cell,patch.z+(j+1.5)*cell);
         for(let z=j;z<j+4;z++)for(let x=i;x<i+4;x++) {
            const k=z*nx+x,d=Math.min(x,z,nx-1-x,nz-1-z);
            loss[k]=water && d?55*Math.max(0,1-d/10)**2:Infinity;
            if(!water || !d)h[k]=u[k]=v[k]=0;
         }
      }
   }
   // Project a capsule onto the water. Overlapping knuckles occupy a
   // column once. Vertical motion adds pressure, a stroke drags the flow.
   function stamp({a,b,r},old,y,dt,lift,phase) {
      const rate=(lift?-1:1)/(scale*dt);
      const sx=(a[0]-old.a[0])*rate,sy=(a[1]-old.a[1])*rate,sz=(a[2]-old.a[2])*rate;
      const ex=(b[0]-old.b[0])*rate,ey=(b[1]-old.b[1])*rate,ez=(b[2]-old.b[2])*rate;
      const offset=(lift?phase:phase-1)*dt/dx;
      const x=(a[0]-patch.x)/cell+sx*offset,z=(a[2]-patch.z)/cell+sz*offset,dy=(a[1]-y)/cell+sy*offset;
      const ax=(b[0]-a[0])/cell+(ex-sx)*offset,ay=(b[1]-a[1])/cell+(ey-sy)*offset,az=(b[2]-a[2])/cell+(ez-sz)*offset;
      const length=ax*ax+ay*ay+az*az||1,R=r/cell;
      const i0=Math.max(1,Math.ceil(x+Math.min(0,ax)-R-.6)),i1=Math.min(nx-2,x+Math.max(0,ax)+R+.6);
      const j0=Math.max(1,Math.ceil(z+Math.min(0,az)-R-.6)),j1=Math.min(nz-2,z+Math.max(0,az)+R+.6);
      let hit=false;
      for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++) {
         const k=j*nx+i;
         if(loss[k]===Infinity)continue;
         const t=Math.max(0,Math.min(1,((i-x)*ax+(j-z)*az-dy*ay)/length));
         const d=Math.sqrt((i-x-t*ax)**2+(j-z-t*az)**2),depth=-dy-t*ay;
         const wet=Math.min(1,R+.6-d)*Math.min(1,.5+.5*depth/R)*Math.min(1,1-(depth-R)/12);
         if(d>=R+.6 || depth<=-R || depth>=R+12 || wet<=cover[k])continue;
         hit=true;cover[k]=wet;
         x0=Math.min(x0,i);x1=Math.max(x1,i);z0=Math.min(z0,j);z1=Math.max(z1,j);
         const du=sx+t*(ex-sx),dv=sz+t*(ez-sz),up=sy+t*(ey-sy);
         const speed=Math.sqrt(du*du+dv*dv+up*up);
         const gain=speed>.015 && speed*dt<.06?Math.min(1,.75/speed):0;
         vx[k]=du*gain;vz[k]=dv*gain;
         pressure[k]=-.016*up*gain*wet;
      }
      if(hit && !lift)patch.contacts++;
   }
   function advance(dt) {
      const a=dt/dx,g=9.81*a,drag=1-Math.exp(-95*dt),decay=Math.exp(-6*dt);
      // The staggered stencil reaches just one more cell per substep.
      const l=Math.max(1,x0-1),r=Math.min(nx-2,x1+1),b=Math.max(1,z0-1),t=Math.min(nz-2,z1+1);
      for(let row=b;row<=t;row++)for(let k=row*nx+l;k<=row*nx+r;k++) {
         const damp=Math.max(0,decay-dt*loss[k]);
         const p=h[k]+pressure[k];
         let x=u[k]+g*(p-h[k+1]-pressure[k+1]),z=v[k]+g*(p-h[k+nx]-pressure[k+nx]);
         if(cover[k]+cover[k+1]+cover[k+nx]>0) {
            const i=cover[k]>cover[k+1]?k:k+1,j=cover[k]>cover[k+nx]?k:k+nx;
            x+=drag*cover[i]*(.5*vx[i]-x);
            z+=drag*cover[j]*(.5*vz[j]-z);
         }
         u[k]=damp*x;v[k]=damp*z;
      }
      let peak=0;
      x0=nx;x1=0;z0=nz;z1=0;
      for(let row=b;row<=t;row++)for(let i=l;i<=r;i++) {
         const k=row*nx+i;
         const div=u[k]-u[k-1]+v[k]-v[k-nx];
         const y=(h[k]-.011*a*div)*Math.max(0,decay-dt*loss[k]);
         if(Math.abs(y)<.000001 && Math.abs(u[k])+Math.abs(v[k])<.00003) {
            h[k]=u[k]=v[k]=0;
            continue;
         }
         x0=Math.min(x0,i);x1=Math.max(x1,i);z0=Math.min(z0,row);z1=Math.max(z1,row);
         h[k]=Math.max(-.01,Math.min(.01,y));
         peak=Math.max(peak,Math.abs(h[k]));
      }
      patch.peak=peak;
   }
   function step(dt,hands,level) {
      patch.contacts=0;
      let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity;
      const wet=[];
      if(dt)for(const {now,old} of hands)for(let i=0;i<now.length;i++) {
         const tip=now[i],last=old?.[i]||tip;
         const y=level((tip.a[0]+tip.b[0])*.5,(tip.a[2]+tip.b[2])*.5);
         // On emergence apply the last pressure change where the hand was wet.
         const lift=Math.min(tip.a[1],tip.b[1])-tip.r>=y;
         const p=lift?last:tip,{a,b,r}=p,x=(a[0]+b[0])*.5,z=(a[2]+b[2])*.5;
         if(Math.min(a[1],b[1])-r>=y || Math.max(a[1],b[1])+r<y-.12*scale || !inside(x,z))continue;
         left=Math.min(left,x);right=Math.max(right,x);
         back=Math.min(back,z);front=Math.max(front,z);
         wet.push({p,prior:lift?tip:last,y,lift});
      }
      if(!dt || !patch.active && !wet.length) {
         if(patch.active) { h.fill(0);u.fill(0);v.fill(0);cover.fill(0); }
         patch.active=false;patch.peak=0;
         return;
      }
      if(wet.length && (!patch.active || left<patch.x+12*cell || right>patch.x+(nx-12)*cell
         || back<patch.z+12*cell || front>patch.z+(nz-12)*cell))
         move((left+right-nx*cell)/2,(back+front-nz*cell)/2);
      // c = sqrt(g * 11 mm). Keep c * dt / dx below 1 / sqrt(2).
      const steps=Math.ceil(dt/.019);
      for(let i=0;i<steps;i++) {
         patch.contacts=0;
         cover.fill(0);pressure.fill(0);
         for(const {p,prior,y,lift} of wet)
            stamp(p,prior,y,dt,lift,(lift?i:i+1)/steps);
         advance(dt/steps);
      }
      patch.active=patch.contacts>0 || patch.peak>.000012;
      if(!patch.active) { patch.peak=0;h.fill(0); }
   }
   return patch;
}
