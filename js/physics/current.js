// Horizontal flow on a staggered grid. Only faces shared by two fluid
// cells carry velocity, so the same projection works around banks and towers.
export function createCurrent({size:n,spacing,inside,damping,limit,advect=false}) {
   const half=(n-1)/2,field=()=>new Float32Array(n*n);
   const wet=field(),fx=field(),fz=field(),cells=[];
   let u=field(),v=field(),oldU=advect&&field(),oldV=advect&&field();
   for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++) {
      const x=(i-half)*spacing,z=(j-half)*spacing,k=i+j*n;
      if(!inside(x,z))continue;
      const edge=Math.min(1,.25*Math.min(i,j,n-1-i,n-1-j));
      wet[k]=1;cells.push({x,z,k,i,j,edge});
   }
   for(const c of cells) {
      const k=c.k;
      c.degree=wet[k+1]+wet[k-1]+wet[k+n]+wet[k-n];
   }
   // A displacement of a tool transfers momentum over a small patch.
   function push(x,z,dx,dz) {
      if(!inside(x,z))return;
      const a=x/spacing+half,b=z/spacing+half;
      for(let j=Math.round(b)-1;j<=Math.round(b)+1;j++)
         for(let i=Math.round(a)-1;i<=Math.round(a)+1;i++) {
            if(i<1 || j<1 || i>=n-1 || j>=n-1)continue;
            const k=i+n*j,w=1-((i-a)**2+(j-b)**2)/2.25;
            if(wet[k] && w>0) { fx[k]+=dx*w;fz[k]+=dz*w; }
         }
   }
   // Distribute angular impulse across the swept disk. The tangential
   // velocity is zero at the centre and falls smoothly to zero at the edge.
   function spin(x,z,r,angle) {
      for(const c of cells) {
         const dx=c.x-x,dz=c.z-z,d2=dx*dx+dz*dz;
         if(d2>=r*r)continue;
         const w=angle*(1-d2/(r*r))**2;
         fx[c.k]-=w*dz;fz[c.k]+=w*dx;
      }
   }
   // Remove a fraction of the cell's normal velocity in place. Overlapping
   // obstacles only remove what remains after the previous constraint.
   function block(x,z,nx,nz,amount) {
      const i=Math.round(x/spacing+half),j=Math.round(z/spacing+half),k=i+j*n;
      if(i<1 || j<1 || i>=n-1 || j>=n-1 || !wet[k])return;
      const d=.5*amount*(nx*(u[k]+u[k-1])+nz*(v[k]+v[k-n]));
      u[k]-=d*nx*wet[k+1];u[k-1]-=d*nx*wet[k-1];
      v[k]-=d*nz*wet[k+n];v[k-n]-=d*nz*wet[k-n];
   }
   // Backtrace each face using the perpendicular velocity interpolated
   // from its four neighbours. Read both components from the same old field.
   function transport(dt) {
      [oldU,u]=[u,oldU];[oldV,v]=[v,oldV];
      const h=dt/spacing;
      for(const {k,i,j} of cells) {
         if(wet[k+1]) {
            const z=.25*(oldV[k]+oldV[k+1]+oldV[k-n]+oldV[k-n+1]);
            u[k]=at(oldU,i-h*oldU[k],j-h*z);
         }
         if(wet[k+n]) {
            const x=.25*(oldU[k]+oldU[k+n]+oldU[k-1]+oldU[k+n-1]);
            v[k]=at(oldV,i-h*x,j-h*oldV[k]);
         }
      }
   }
   function step(dt) {
      if(advect)transport(dt);
      const decay=Math.exp(-damping*dt);
      for(const {k} of cells) {
         if(wet[k+1])u[k]=decay*(u[k]+.5*(fx[k]+fx[k+1]));
         if(wet[k+n])v[k]=decay*(v[k]+.5*(fz[k]+fz[k+n]));
      }
      fx.fill(0);fz.fill(0);
      // Over-relax the air projection to reduce spurious outward drift in
      // a rotating flow. Keep the original shore solver for water.
      const relaxation=advect ? 1.65 : 1;
      for(let pass=0;pass<6;pass++)for(let i=0;i<cells.length;i++) {
         const {k,degree}=cells[pass%2?cells.length-1-i:i];
         if(!degree)continue;
         const d=relaxation*(u[k]-u[k-1]+v[k]-v[k-n])/degree;
         u[k]-=d*wet[k+1];u[k-1]+=d*wet[k-1];
         v[k]-=d*wet[k+n];v[k-n]+=d*wet[k-n];
      }
      if(advect) {
         let peak=0;
         for(const {k,edge} of cells) {
            // Absorb outgoing air over the last few rows of the table.
            const speed2=u[k]*u[k]+v[k]*v[k];
            const gain=speed2>limit*limit ? edge*limit/Math.sqrt(speed2) : edge;
            u[k]*=gain;v[k]*=gain;
            peak=Math.max(peak,speed2*gain*gain);
         }
         return Math.sqrt(peak);
      }
   }
   function clear() {
      u.fill(0);v.fill(0);fx.fill(0);fz.fill(0);
   }
   function at(field,x,z) {
      const i=Math.floor(x),j=Math.floor(z),k=i+n*j,a=x-i,b=z-j;
      if(i<0 || j<0 || i>=n-1 || j>=n-1)return 0;
      return (field[k]*(1-a)+field[k+1]*a)*(1-b)+(field[k+n]*(1-a)+field[k+n+1]*a)*b;
   }
   function sample(x,z) {
      if(!inside(x,z))return [0,0];
      const a=x/spacing+half,b=z/spacing+half;
      return limitVelocity(at(u,a-.5,b),at(v,a,b-.5));
   }
   // At a known wet cell centre the four adjacent faces suffice.
   function centre(k) {
      return limitVelocity(.5*(u[k-1]+u[k]),.5*(v[k-n]+v[k]));
   }
   function limitVelocity(dx,dz) {
      if(advect)return [dx,dz]; // limited at the grid faces
      // Keep weak flow responsive without letting several fans swamp the helm.
      const gain=1/Math.hypot(1,dx/limit,dz/limit);
      return [dx*gain,dz*gain];
   }
   return {cells,push,spin,block,step,sample,centre,clear};
}
