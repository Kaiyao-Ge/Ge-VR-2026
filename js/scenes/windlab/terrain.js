import { clamp } from '../../render/core/cg.js';

// Metres on the table. Angle zero points towards the landing.
export const shore=a=>.182+.018*Math.sin(3*a)+.014*Math.cos(2*a+.6)+.007*Math.sin(5*a-.6)
   +.004*Math.cos(7*a)+.0025*Math.cos(11*a);
export const island=a=>.052+.004*Math.sin(3*a+.7)+.003*Math.cos(5*a-.6);
export const rim=a=>.334-.036*Math.cos(a)+.016*Math.sin(3*a+.7)+.011*Math.cos(5*a-.6);
export const inside=(x,z)=>{
   const a=Math.atan2(x,z),r=Math.hypot(x,z);
   return r>island(a) && r<shore(a);
};

// Leave the near side low so the boat is visible across the table.
export function height(a,r) {
   if(r<.1) {
      const t=clamp((island(a)-r)/.028);
      return .013*t*(2-t);
   }
   const edge=shore(a),d=r-edge,t=clamp(d/(rim(a)-edge));
   const back=clamp(.78-.74*Math.cos(a));
   const ridge=.048+.026*Math.sin(3*a+.65)+.013*Math.cos(6*a+1.6)+.005*Math.sin(13*a);
   // A low, undulating apron gives way to a ridge well behind the waterline.
   const plain=.41+.06*Math.cos(4*a);
   const crest=Math.sin(clamp((t-plain)/(1-plain))*(2.02+.27*Math.cos(5*a)));
   const meadow=t*(.008+.003*Math.sin(12*a+6*t)+.002*Math.cos(21*a-5*t));
   return .002*clamp(d/.007)+meadow+crest*crest*(back*ridge+.004*Math.sin(23*a+t*6)*back+.003);
}

// Allow the 36 mm bow to turn at the bank, including on the steepest bends.
export const outerBank=a=>shore(a)-.044;
export const innerBank=a=>island(a)+.041;

// Build the island, meadow and exposed soil as one continuous triangle strip.
export function basin(clay) {
   const count=96,rows=[];
   function band(sample) {
      const row=new Float32Array((count+1)*16);
      for(let i=0;i<=count;i++) {
         const a=i*2*Math.PI/count;
         const [r,y,c,n]=sample(a);
         clay.vertexArrayComponents(row,i*16,r*Math.sin(a),y,r*Math.cos(a),...n,0,0,...c);
      }
      rows.push(row);
   }
   function earth(a,t) {
      const small=t<0,edge=small?island(a):shore(a);
      const r=small?edge*(t+1):edge+t*(rim(a)-edge);
      const y=height(a,r),s=Math.sin(a),c=Math.cos(a),x=r*s,z=r*c;
      const slope=(height(a,r+.0006)-height(a,r-.0006))/.0012;
      const turn=(height(a+.003,r)-height(a-.003,r))/(.006*r||1);
      const nx=-slope*s-turn*c,nz=-slope*c+turn*s,inv=1/Math.hypot(nx,1,nz);
      const sun=clamp((.82-.52*nx+.25*nz)*inv);
      const patch=.5+.22*Math.sin(78*x+41*z)+.17*Math.cos(139*z-52*x)+.11*Math.sin(320*x+177*z);
      const g=clamp((Math.abs(r-edge)-.002-.002*patch)/.006);
      const grass=[.084+.18*patch,.28+.21*patch,.044+.035*patch];
      const sand=[.61,.47,.25],stone=clamp((.69-inv)*4);
      const light=(.48+.71*sun)*(.84+.22*patch)*(.71+.29*clamp(y/.003));
      return [r,y,sand.map((v,i)=>light*(v*(1-g)+g*(grass[i]*(1-stone)+.23*stone))),[nx*inv,inv,nz*inv]];
   }
   for(const t of [-1,-.52,-.32,-.18,-.095])band(a=>earth(a,t));
   // The bottom stays under the wave troughs.
   for(const edge of [island,shore])for(const y of edge===island?[0,-.021]:[-.021,0])
      band(a=>[edge(a),y,y<0?[.04,.20,.23]:[.38,.28,.145],[0,1,0]]);
   const first=rows.length;
   for(const t of [.04,.10,.23,.36,.45,.53,.61,.69,.77,.85,.93,1])band(a=>earth(a,t));
   const last=rows.length;
   for(const [t,y,color] of [[1,0,[.12,.154,.052]],[.78,-.009,[.19,.10,.051]],
         [0,-.029,[.038,.024,.021]]])
      band(a=>[rim(a),t*height(a,rim(a))+y,color,[Math.sin(a),.05,Math.cos(a)]]);
   band(()=>[0,-.029,[.048,.031,.025],[0,-1,0]]);
   const mesh=new Float32Array((rows.length-1)*(2*count+4)*16);
   const sites=[],waterline=[];
   let k=0;
   for(let j=1;j<rows.length;j++) {
      for(let i=-1;i<=2*count+2;i++) {
         const n=clamp(i,0,2*count+1),index=(n>>1)*16;
         const row=j-(n&1);
         mesh.set(rows[row].subarray(index,index+16),k);
         if(mesh[k+1]===0 && row<last) {
            const a=(n>>1)*2*Math.PI/count;
            const r=row<first?island(a)+.008:shore(a)-.008;
            waterline.push({k,x:r*Math.sin(a),z:r*Math.cos(a)});
         }
         if(row>=first && row<last)sites.push({k,sector:(n>>1)%count});
         k+=16;
      }
   }
   clay.defineMesh('windBank',mesh);
   // Continue the moving highlights across gaps between distant tufts.
   // Bind bank vertices once to the closest root in adjacent angular sectors.
   let bound;
   return (grass,water)=>{
      for(const {k,x,z} of waterline)mesh[k+7]=water.at(x,z);
      if(grass!==bound) {
         bound=grass;
         const sectors=Array.from({length:count},()=>[]);
         for(const p of grass)if(p.x*p.x+p.z*p.z>.01) {
            const i=Math.round(count*Math.atan2(p.x,p.z)/(2*Math.PI));
            for(let j=i-1;j<=i+1;j++)sectors[(j+count)%count].push(p);
         }
         for(const site of sites) {
            let nearest=Infinity;
            for(const p of sectors[site.sector]) {
               const d=(mesh[site.k]-p.x)**2+(mesh[site.k+2]-p.z)**2;
               if(d<nearest) { nearest=d;site.root=p; }
            }
         }
      }
      for(const {k,root} of sites)if(root)mesh[k+6]=root.dx*root.dx+root.dz*root.dz;
   };
}
