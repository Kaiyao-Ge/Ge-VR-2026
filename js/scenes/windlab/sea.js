import { shore, island, height, rim, basin } from './terrain.js';
import { mMultiply } from '../../render/core/cg.js';
import { ownTexture, uploadNow } from '../rails/textures.js';
import { getArbitraryChannel } from '../../render/core/textureManager.js';
import { surfaceShader } from './surface.js';
import { nx,nz } from '../../physics/shallows.js';
import { bladeOffset } from './seeds.js';

// A level horizon for the seated views. The skyline stays in the lake's
// frame when the player turns or the boat changes direction.
function horizon(root,clay) {
   const mesh=[],vertex=(a,r,y,color)=>[r*Math.cos(a),y,r*Math.sin(a),0,1,0,0,0,...color];
   function section(a) {
      const hills=.045+.016*Math.sin(7*a)+.009*Math.cos(16*a)+.003*Math.sin(38*a);
      return [
         vertex(a,0,.73,[.036,.24,.54]),
         vertex(a,.59,.41,[.11,.46,.80]),
         vertex(a,.69,.145,[.39,.77,.89]),
         vertex(a,.68,hills,[.98,.85,.60]),
         vertex(a,.68,hills,[.24,.56,.60]),
         vertex(a,.61,.012,[.08,.34,.41]),
         vertex(a,.60,0,[.035,.27,.32]),
         vertex(a,0,-.08,[.02,.15,.22])
      ];
   }
   let left=section(0);
   for(let i=1;i<=72;i++) {
      const right=section(i*Math.PI/36);
      for(let j=1;j<left.length;j++) {
         if(j===4)continue;
         mesh.push(left[j-1],left[j],right[j-1],right[j-1],left[j],right[j]);
      }
      left=right;
   }
   clay.defineMesh('windHorizon',clay.trianglesMesh(mesh));
   return root.add('windHorizon').color([1.14,1.19,1.17]).dull();
}

// Reuse one strip across all of the water. Clamp the far corners of the
// square grid onto the shore instead of clipping the lake with a square.
function lake(clay,{size:n,spacing},surface,stride) {
   const vertices=new Float32Array(n*n*16),order=[],sites=[];
   const {size:m,flow}=surface;
   for(let j=0;j<n;j+=stride)for(let i=0;i<n;i+=stride) {
      const k=i+j*n,x=(i-(n-1)/2)*spacing,z=(j-(n-1)/2)*spacing;
      const a=Math.atan2(x,z),r=Math.hypot(x,z),edge=Math.min(1,(shore(a)+.002)/r);
      const depth=Math.min(r-island(a),shore(a)-r);
      // Cache the correspondence between the two grids for this mesh LOD.
      const u=x*edge/surface.spacing+(m-1)/2,v=z*edge/surface.spacing+(m-1)/2;
      const col=Math.floor(u),row=Math.floor(v);
      sites.push({k,x:x*edge,z:z*edge,depth,q:5*(col+m*row),fx:u-col,fz:v-row});
      if(j===n-1)continue;
      if(j && !i)order.push(order.at(-1),k);
      order.push(k,k+n*stride);
   }
   const mesh=new Float32Array(order.length*16);
   clay.defineMesh('windLake',mesh);
   return ({height:h},rotor)=>{
      const y=2*spacing;
      for(const {k,x,z,depth,q,fx,fz} of sites) {
         const dx=(h[k-1]||0)-(h[k+1]||0),dz=(h[k-n]||0)-(h[k+n]||0);
         const inv=1/Math.sqrt(dx*dx+y*y+dz*dz);
         clay.vertexArrayComponents(vertices,k*16,x,h[k],z,dx*inv,y*inv,dz*inv,depth,rotor);
         for(let j=0;j<5;j++) {
            const a=q+j,b=a+5*m;
            vertices[k*16+9+j]=(1-fz)*((1-fx)*flow[a]+fx*flow[a+5])+fz*((1-fx)*flow[b]+fx*flow[b+5]);
         }
         vertices[k*16+14]=surface.blend;
      }
      for(let i=0;i<order.length;i++) {
         const start=order[i]*16;
         for(let j=0;j<16;j++)mesh[i*16+j]=vertices[start+j];
      }
   };
}

// Transform each eye's six clip planes into the grass mesh's local metres.
function clipPlanes(view,model) {
   const m=mMultiply(view.projectionMatrix,mMultiply(view.viewMatrix,model)),planes=[];
   for(let i=0;i<3;i++)for(const sign of [-1,1]) {
      const x=m[3]+sign*m[i],y=m[7]+sign*m[4+i],z=m[11]+sign*m[8+i];
      const length=Math.hypot(x,y,z);
      if(!length)continue; // An infinite projection has no far plane.
      const inv=1/length;
      planes.push(x*inv,y*inv,z*inv,(m[15]+sign*m[12+i])*inv);
   }
   return planes;
}

function visible(views,{x,y,z,radius}) {
   for(const p of views) {
      let j=0;
      for(;j<p.length;j+=4)
         if(x*p[j]+y*p[j+1]+z*p[j+2]+p[j+3] < -radius)break;
      if(j===p.length)return true;
   }
   return false;
}

// The far layer uses cut-out fans. Add individual jointed blades within reach.
export function meadow(clay,grass,level) {
   // Degenerate endpoints join strips. Walk each fan backwards for the back face.
   const fan=[0,0,1,2,3,2,1,0,0,0];
   const blade=[0,0,0,1,2,3,4,5,6,7,8,9,10,10];
   const groups=[];
   const refresh=.009;
   let k=0,centre,packed,mesh=new Float32Array(grass.length*24*16);
   function add(p,i,near=false,close=false) {
      const small=Math.hypot(p.x,p.z)<.1;
      let seed=Math.imul(i+157,1073676287)+(near?31891:0);
      const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
      const gold=.5+.25*Math.sin(78*p.x+41*p.z)+.25*Math.cos(139*p.z-52*p.x);
      const count=near?(close?24:7):level===2?2:level===1?1+i%2:1;
      for(let j=0;j<count;j++) {
         const span=small?.005:near?.009:.012;
         const x=p.x+(random()-.5)*2*span,z=p.z+(random()-.5)*2*span;
         const r=Math.hypot(x,z),a=Math.atan2(x,z);
         const margin=small?island(a)-r:Math.min(r-shore(a),rim(a)-r);
         if(margin<.001 || z>.186 && z<.22 && Math.abs(x)<.009)continue;
         const h=p.length*((near?.66:.78)+.63*random());
         const theta=random()*Math.PI*2,c=Math.cos(theta),s=Math.sin(theta);
         const lean=near?.35+1.15*random():.25+.63*random(),t=.75*gold+.25*random();
         const w=near?(.009+.011*random())*h:Math.min(.88*margin,(small?.006:.012)+.004*random());
         const phase=2*Math.floor(random()*64),fade=near ? (j<7 ? .051 : .030) : 0;
         // Consume the full seed sequence before skipping a blade outside this patch.
         if(near && (x-centre[0])**2+(z-centre[2])**2>(fade+refresh)**2)continue;
         const root=side=>{
            const u=x-w*s*side,v=z+w*c*side;
            return height(Math.atan2(u,v),Math.hypot(u,v))-.0006;
         };
         const left=near?height(a,r)-.0006:root(-1),right=near?left:root(1);
         if(k+blade.length*16>mesh.length) {
            const next=new Float32Array(mesh.length+8192*16);
            next.set(mesh);mesh=next;
         }
         const start=k;
         for(const index of near?blade:fan) {
            const side=index===10?0:index%2?1:-1;
            const u=near?(index>>1)/5:index>>1;
            const width=near?0:w*side;
            const y=(left+right+side*(right-left))/2;
            clay.vertexArrayComponents(mesh,k,x-width*s,y,z+width*c,0,1,0,
               near?w*side*(1-.65*u):side,near?-fade:phase+u,
               .027+.036*t+u*(.125+.36*t),.092+.07*t+u*(.38+.25*t),.023+.078*u,
               0,0,h,c*lean,s*lean,u);
            k+=16;
         }
         // The tip can swing a full stem length from either end of the sloping base.
         const radius=h+Math.hypot(w,(right-left)/2);
         groups.push({p,start,end:k,x,y:(left+right)/2,z,radius,fade2:fade*fade,dx:0,dz:0});
      }
   }
   for(const [i,p] of grass.entries())if(level || i%2)add(p,i);
   const base=k,n=groups.length;
   return (eye,model)=>{
      // Refresh only the outer margin. The shader fades the tips before the
      // edge, so walking or sailing cannot swap in a whole patch at once.
      if(!centre || !!model!==!!packed || level===2 && (eye[0]-centre[0])**2+(eye[2]-centre[2])**2>refresh**2) {
         centre=eye;
         k=base;groups.length=n;
         if(level===2)for(const [i,p] of grass.entries()) {
            const d=(p.x-eye[0])**2+(p.z-eye[2])**2;
            if(d<.074**2)add(p,i,true,d<.053**2);
         }
         if(!model) {
            packed=null;
            clay.defineMesh('windGrass',mesh.subarray(0,k));
         } else {
            if(!packed || packed.length!==mesh.length)packed=new Float32Array(mesh.length);
            for(const g of groups)if(g.data?.buffer!==mesh.buffer)g.data=mesh.subarray(g.start,g.end);
         }
      }
      const views=model && clay.views.map(v=>clipPlanes(v,model));
      let used=0;
      for(const g of groups) {
         const {dx,dz}=g.p;
         if(Math.abs(dx-g.dx)+Math.abs(dz-g.dz)>=.0002) {
            g.dx=dx;g.dz=dz;
            for(let i=g.start;i<g.end;i+=16) {
               mesh[i+9]=dx;mesh[i+10]=dz;
            }
         }
         if(views) {
            if(g.fade2 && (g.x-eye[0])**2+(g.z-eye[2])**2>g.fade2)continue;
            if(!visible(views,g))continue;
            packed.set(g.data,used);
            used+=g.data.length;
         }
      }
      if(views)clay.defineMesh('windGrass',packed.subarray(0,used));
   };
}

// Bake the periodic sand, pebbles and light pattern once, instead of
// hashing and evaluating six sines per shallow-water pixel in each eye.
function shelf() {
   const n=512,image=new ImageData(n,n),data=image.data;
   const fract=x=>x-Math.floor(x);
   const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
   for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k+=4) {
      const x=(i+.5)/n,z=(j+.5)/n,t=2*Math.PI;
      const u=Math.sin(t*(2*x-3*z)),v=Math.sin(t*(5*x+2*z));
      const a=x*32+.36*u,b=z*32+.36*v;
      const seed=fract(Math.sin((Math.floor(a)&31)*73+(Math.floor(b)&31)*127)*13343);
      const dx=fract(a)-.5+.33*(fract(seed*9)-.5);
      const dz=1.5*(fract(b)-.5+.33*(fract(seed*17)-.5))+dx*(fract(seed*35)-.5);
      const stone=smooth((seed-.48)/.37)*smooth((.106-(dx*dx+dz*dz)*(2-seed))/.041);
      const grain=.09*(fract(k*.618034+seed)-.5);
      const shade=grain+stone*(.16*seed+.24*(dx-dz)-grain);
      data[k]=255*(.76+shade-.42*stone);
      data[k+1]=255*(.79+shade-.35*stone);
      data[k+2]=255*(.54+shade-.17*stone);
      const p=t*(9*x-3*z)+1.45*u,q=t*(5*x+10*z)+1.45*v;
      const line=Math.sin(p)+Math.sin(q)+.81*Math.sin(p+q+u);
      data[k+3]=255*smooth((.24-Math.abs(line))/.22);
   }
   return image;
}

export function landscape(root,clay,owned) {
   function upload(image) {
      const unit=getArbitraryChannel();
      root.txtrSrc(unit,image,true);
      ownTexture(owned,unit,image);
      uploadNow(unit,image);
      return owned.at(-1);
   }
   const gl=clay.gl,image=new ImageData(nx,nz),pixels=image.data;
   const {channel:unit,texture}=upload(image);
   const shader=surfaceShader(unit,upload(shelf()).channel);
   root.customShader(shader);
   const shade=basin(clay);
   root.add('windBank').color([1.12,1.15,1.08]).flag('uWindSoil').dull();
   root.add('windLake').color([.03,.38,.48]).flag('uWindLake').dull();
   root.add('windGrass').color([1.14,1.19,1.1]).flag('uWindGrass').dull();
   const flecks=root.add('windFoam').color([1.12,1.28,1.24]).dull();
   const background=horizon(root,clay);
   // One persistent slope map for both eyes. No GPU readback or per-finger draws.
   function detailWater(v) {
      const {active,height:h,cover:c,x,z,cell}=v.shallows;
      if(!v.mini || !active) {
         clay.model.setUniform('4f','uWindPatch',0,0,0,0);
         return;
      }
      for(let k=nx+1;k<h.length-nx-1;k++) {
         const i=4*k,dx=c[k-1]-c[k+1],dz=c[k-nx]-c[k+nx];
         pixels[i]=128+12800*(h[k-1]-h[k+1])+26*dx;
         pixels[i+1]=128+12800*(h[k-nx]-h[k+nx])+26*dz;
         pixels[i+2]=105*(Math.abs(dx)+Math.abs(dz));
         pixels[i+3]=128+12800*h[k];
      }
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,nx,nz,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      clay.model.setUniform('4f','uWindPatch',x-.5*cell,z-.5*cell,1/(nx*cell),1/(nz*cell));
   }
   let water,drawLake,drawGrass,detail,data;
   function draw(v) {
      background.ignore=!v.mini;
      // Do not draw subpixel blades in a distant or low-resolution view.
      const level=Number(!!v.mini)+Number(clay.views[0].viewport.height>=480);
      if(water!==v.water || detail!==level) {
         detail=level;water=v.water;
         drawLake=lake(clay,water,v.surface,4>>level);drawGrass=meadow(clay,v.grass,level);
         data=new Float32Array(v.foam.length*3*16);
      }
      const b=v.boat;
      clay.model.setUniform('4f','uWindBoat',b.x,b.z,Math.cos(b.heading),Math.sin(b.heading));
      clay.model.setUniform('1f','uWindBoatY',b.y);
      clay.model.setUniform('4f','uWindEye',...v.eye,level===2?1:0);
      clay.model.setUniform('2f','uWindHandY',v.mini?.toMini[5]??1,v.mini?.toMini[13]??0);
      detailWater(v);
      drawLake(v.water,v.mill.angle+bladeOffset);
      drawGrass(v.eye,v.mini && root.getGlobalMatrix());
      shade(v.grass,v.water);
      let k=0;
      for(const p of v.foam) {
         if(p.wake && p.age>=.96)continue;
         const speed=Math.hypot(p.u,p.v);
         if(!(speed>.002))continue;
         const gain=p.wake?p.strength*(1-p.age/.96):Math.min(1,speed*42,p.age*4,(4-p.age)*4);
         const dx=p.u*gain/speed,dz=p.v*gain/speed;
         function vertex(a,b,light) {
            const x=p.x+dx*a-dz*b,z=p.z+dz*a+dx*b;
            clay.vertexArrayComponents(data,k,x,water.at(x,z)+.00024,z,0,1,0,0,0,light,light+.35,light+.5);
            k+=16;
         }
         const width=p.wake?.0015:.001;
         vertex(0,width,.59);vertex(0,-width,.59);vertex(-.010,0,.035);
      }
      flecks.ignore=k===0;
      if(k) {
         const mesh=data.subarray(0,k);mesh.isTriangles=true;
         clay.defineMesh('windFoam',mesh);
      }
   }
   return {draw,shader};
}
