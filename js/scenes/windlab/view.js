import { mMultiply, mIdentity, subtract, normalize, cross } from '../../render/core/cg.js';
import { canvasQuad } from '../rails/canvasQuad.js';
import { releaseTextures } from '../rails/textures.js';
import { skin } from '../hands/draw.js';
import { HANDS } from '../handtest/judge.js';
import { panel, miniPanel } from './lab.js';
import { landscape } from './sea.js';
import { shore, height } from './terrain.js';
import { hub, bladeOffset, seedLimit } from './seeds.js';
import { span, rise, bulge } from './contact.js';
import { audioContext } from '../../util/positional-audio.js';
import { xrAmbience } from './audio.js';
import { handles, landing, hull as boatFrame, rail } from './mini.js';

const loops=[[.09,.94,.48],[.98,.19,.56],[1,.57,.06],[.63,.38,1]];
const accents=['#59e7af','#ff8bc8','#ffc466','#bd9cff'];
const cream=[1,.86,.57],navy=[.022,.067,.108],gold=[1,.47,.065],red=[.91,.11,.042];
const teal=[.035,.43,.49],white=[1.28,1.26,1.09];
const part=(parent,form,p,size,rgb)=>parent.add(form).move(p).scale(...size).color(rgb).dull();
const disk=(root,y,r,h,color)=>part(root,'tubeY',[0,y,0],[r,h,r],color);

// Bake the static scenery and the rotor once. Each becomes one draw per eye.
function group(root,key,build) {
   const template=root.add(),parts=[];
   build(template);
   function visit(node,parent) {
      const m=mMultiply(parent,node.getMatrix());
      if(node.getForm())parts.push([node.getForm(),m,node.get('color')]);
      for(let i=0;i<node.nChildren();i++)visit(node.child(i),m);
   }
   visit(template,mIdentity());
   root.remove(template);
   window.clay.defineMesh(key,window.clay.combineMeshes(parts));
   return root.add(key).dull();
}

function landingStage(root) {
   for(let i=-4;i<=4;i++)
      part(root,'cube',[0,.002,landing[2]+i*.0033],[.009,.00085,.00155],i%2?[.52,.31,.13]:[.44,.25,.11]);
   for(const side of [-1,1])for(const z of [.191,.211])
      part(root,'tubeY8',[side*.009,.001,z],[.001,.0045,.001],[.25,.13,.06]);
   // Small clusters of exposed stone at the waterline.
   for(let i=1;i<=15;i++)for(let j=0;j<3;j++) {
      const a=i*2.4+j*.048,r=shore(a)+.004*Math.sin(19*i+j),s=.006+.004*Math.cos(5*i+8*j);
      if(Math.cos(a)>.98)continue;
      part(root,'sphere6',[r*Math.sin(a),height(a,r)-s*.25,r*Math.cos(a)],
         [s*1.1,s*.72,s],[.28+.03*j,.29+.024*j,.24+.025*j]);
   }
}

function tower(root) {
   disk(root,.046,.022,.033,cream);
   disk(root,.021,.024,.005,red);
   disk(root,.077,.024,.004,navy);
   part(root,'coneY',[0,.094,0],[.029,.016,.029],red);
   part(root,'cube',[-.005,.032,.021],[.005,.011,.0017],navy);
   part(root,'cube',[.008,.054,.021],[.004,.004,.002],teal);
   for(const side of [-1,1]) {
      const shrub=root.add().move(side*.034,.021,-.009);
      part(shrub,'sphere6',[0,0,0],[.013,.017,.013],[.05,.32,.185]);
      part(shrub,'sphere6',[.003,-.004,.014],[.009,.011,.009],[.51,.76,.14]);
   }
   const axle=root.add().move(hub);
   part(axle,'tubeZ',[0,0,-.005],[.005,.005,.015],navy);
   part(axle,'sphere12',[0,0,.006],[.009,.009,.006],gold);
}

function rotor(blades) {
   for(let i=0;i<4;i++) {
      const arm=blades.add().turnZ(i*Math.PI/2);
      part(arm,'cube',[0,.029,0],[.0018,.028,.002],navy);
      part(arm,'cube',[.007,.037,0],[.006,.020,.0018],white);
      part(arm,'cube',[.007,.054,.0002],[.006,.003,.002],i?red:gold);
   }

}

// Bulge the sheets between mast and free edge. Parameterize the same
// double-sided triangular mesh for the jib and mainsail.
function cloth(hull,clay) {
   const points=[],n=7;
   for(const side of [1,-1])for(let i=0;i<n;i++)for(let j=0;j<n-i;j++) {
      const vertex=(x,y)=>[side,x/n,y/n];
      const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i,j+1);
      points.push(a,b,c,c,b,a);
      if(i+j+1<n)points.push(b,vertex(i+1,j+1),c,c,vertex(i+1,j+1),b);
   }
   const data=new Float32Array(points.length*16);
   hull.add('windCloth').color([1.24,1.19,1.08]).dull();
   return b=>{
      let k=0;
      for(const [side,u,v] of points) {
         const front=side>0,sag=4*u*(1-u-v);
         const x=side*(.002+u*span(b,side)),y=.031+v*rise(side);
         const shade=.81+.16*sag+.08*v;
         const rgb=v===0 && !front?red:front?gold:white;
         clay.vertexArrayComponents(data,k,x,y,bulge(b,u,v),0,0,1,0,0,rgb[0]*shade,rgb[1]*shade,rgb[2]*shade);
         k+=16;
      }
      const mesh=data.subarray();mesh.isTriangles=true;
      clay.defineMesh('windCloth',mesh);
   };
}

function sailboat(root,clay) {
   const flag=[[0,0],[1,0],[0,1]];
   clay.defineMesh('windSail',clay.trianglesMesh([1,-1].flatMap(sign=>
      (sign>0?flag:flag.slice().reverse()).map(([x,y])=>[x,y,0,0,0,sign]))));
   const hull=root.add(),sheets=cloth(hull,clay);
   group(hull,'windHull',base=>{
      part(base,'sphere12',[0,-.001,0],[.036,.003,rail],navy);
      part(base,'sphere12',[0,.0005,0],[.036,.003,rail],red);
      part(base,'sphere12',[0,.002,0],[.033,.0018,.007],cream);
      for(const side of [-1,1])
         part(base,'cube',[-.009,.003,.006*side],[.014,.00065,.00045],gold);
      part(base,'tubeY8',[0,.049,0],[.0011,.046,.0011],navy);
      part(base,'cube',[-.010,.0037,0],[.003,.0005,.006],navy);
   });
   // Keep triangles out of the hull's triangle strip.
   part(hull,'windSail',[0,.086,0],[.017,.01,1],red);
   const grips=['helm','sheet'].map((id,i)=>{
      const g=hull.add();
      part(g,'tubeY8',[0,-.0013,0],[.00055,.0013,.00055],cream);
      part(g,'sphere12',[0,0,0],[.0012,.0012,.0012],i?gold:red);
      return {id,g};
   });
   return v=>{
      const b=v.boat;
      hull.setMatrix(boatFrame(b));
      const pos=handles(b);
      for(const {id,g} of grips) {
         g.ignore=!v.mini;
         if(!g.ignore)g.identity().move(pos[id]).scale(v.control?.id===id?1.3:1);
      }
      sheets(b);
   };
}

function seeds(root,clay) {
   const node=root.add('windSeeds').color([1.75,1.65,1.45]).dull();
   const data=new Float32Array(seedLimit*7*3*16);
   return ({cloud,eye,mini})=>{
      let count=0;
      for(const {x,y,z,vx,vz,age,life,phase} of cloud.seeds) {
         const toEye=subtract(eye,[x,y,z]),d=Math.hypot(...toEye);
         if(d<.024)continue;
         const n=normalize(toEye);
         const side=cross(n,[vx,.056+.016*Math.sin(phase+3*age),vz]);
         const up=Math.hypot(...side)<.001 ? [0,0,1] : normalize(side);
         const along=cross(up,n);
         const size=mini?Math.min(.00036,(d-.024)*.003):.00076;
         const w=size*Math.min(1,.35+age*6,life-age,Math.max(0,(.30-Math.hypot(x,z))*25));
         function vertex(a,b,color=cream) {
            clay.vertexArrayComponents(data,count,
               x+w*(along[0]*a+up[0]*b),y+w*(along[1]*a+up[1]*b),z+w*(along[2]*a+up[2]*b),
               ...n,0,0,...color);
            count+=16;
         }
         vertex(-10,0,gold);vertex(-5,-1.3,gold);vertex(-5,1.3,gold);
         vertex(-6,0);vertex(0,-.7);vertex(0,.7);
         for(let i=-2;i<=2;i++) {
            const a=6-i*i;
            vertex(0,0);vertex(a+.6*i,2.7*i-.8);vertex(a-.6*i,2.7*i+.8);
         }
      }
      node.ignore=!count;
      if(count) {
         const mesh=data.subarray(0,count);mesh.isTriangles=true;
         clay.defineMesh('windSeeds',mesh);
      }
   };
}

function dashboard(root,owned) {
   const w=1165,h=418,board=root.add();
   const q=canvasQuad(board,owned,{px:[w,h],size:[panel.width,panel.height],colour:[1.68,1.8,1.88]});
   const c=q.ctx,progress=root.add('cube').color([.38,.09,.03]).dull();
   function box(x,y,a,b,r,color) {
      c.fillStyle=color;c.beginPath();c.roundRect(x,y,a,b,r);c.fill();
   }
   function text(s,x,y,max,sz,color) {
      c.textAlign='center';c.textBaseline='middle';c.fillStyle=color;
      c.font='600 '+sz+'px system-ui,sans-serif';c.fillText(s,x,y,max);
   }
   let prev;
   return (v,message)=>{
      const {width,center}=v.mini?miniPanel:panel;
      const px=w/width;
      board.identity().move(center).scale(width/panel.width);
      const hover=v.hover,button=hover && v.buttons.find(b=>b.id===hover.id);
      // A moving strip avoids re-uploading the entire canvas on every dwell frame.
      progress.ignore=!button || !hover.progress;
      if(!progress.ignore) {
         const [x,y,z]=button.center,span=button.width-22/px;
         progress.identity().move(x+span*(hover.progress-1)/2,y-41/px,z+.001)
            .scale(span*hover.progress/2,4/px,.0005);
      }
      const key=[v.mode,v.hint,v.mini?'':message,hover?.id,v.ready,v.selected,
         v.loops[v.selected]?.rate,...v.loops.map(l=>l.paused)].join('|');
      if(key===prev)return;
      prev=key;c.clearRect(0,0,w,h);
      box(2,3,w-4,v.mini?201:h-6,30,'#051222');
      for(const b of v.buttons) {
         const x=w/2+(b.center[0]-center[0])*px,y=h/2+(center[1]-b.center[1])*px;
         const a=b.width*px,over=b.id===hover?.id;
         const color=accents[+b.id.at(-1)]||'#7aebef';
         const light=over||b.active;
         const nav=['table','shore','boat'].includes(b.id);
         if(b.id!=='title')box(x-a/2,y-52,a,104,22,over?'#ffb354':b.active?color:
            b.disabled?'#0a1929':nav?'#104259':'#15314b');
         text(b.label,x,y,a-14,b.id==='title'||b.id.startsWith('remove')?36:42,light?'#031429':b.id==='title'?'#a3cad7':
            b.disabled?'#50697a':b.id.startsWith('remove')?'#ff9273':b.id.startsWith('select')?color:'#eff8fb');
      }
      text(v.hint,w/2,v.mini?164:316,w-50,44,'#faf6e9');
      if(!v.mini)text(message,w/2,374,w-40,32,'#a3cad7');
      q.touch();
   };
}

function lookout(world) {
   const head=world.add();
   group(head,'windScout',base=>{
      part(base,'tubeY8',[0,-.010,0],[.004,.006,.004],red);
      part(base,'sphere12',[0,0,0],[.004,.004,.004],cream);
      part(base,'tubeY8',[0,.003,0],[.007,.0006,.007],gold);
      part(base,'tubeY8',[0,.005,0],[.004,.002,.004],gold);
      part(base,'cube',[0,.0002,-.0036],[.0032,.001,.0008],navy);
   });
   return v=>{
      head.ignore=v.mode==='shore';
      const {x,y,z}=v.scout;
      if(!head.ignore)head.identity().move(x,y,z).turnY(v.yaw);
   };
}

export function createView(model) {
   const clay=window.clay,root=model.add(),hands=root.add().flag('uWindHand'),world=root.add(),owned=[];
   const sound=xrAmbience(audioContext);
   group(world,'windTable',base=>{ landingStage(base);tower(base); });
   const {draw:shore,shader}=landscape(world,clay,owned),scout=lookout(world);
   const blades=group(world.add().move(hub),'windBlades',rotor);
   const menu=root.add(),controls=dashboard(menu,owned);
   const boat=sailboat(world,clay),fluff=seeds(world,clay);
   const live=HANDS.map(h=>skin(clay,hands,'wind'+h));
   const still=skin(clay,world.add().flag('uWindSky'),'windStill');
   let lastStill;
   const ghost=loops.map((color,i)=>{
      const mount=world.add();
      return {mount,draw:skin(clay,mount,'windLoop'+i,color)};
   });
   const cuffs=loops.map(rgb=>world.add('torusZ').color(rgb).dull());
   const cursor=menu.add('sphere12').color([1.7,1.95,2]);
   return {
      draw(v,message) {
         root.ignore=!v.body;
         sound.update(v);
         if(!v.body)return;
         const {o,f}=v.body;
         root.setMatrix([-f[1],0,f[0],0,0,1,0,0,-f[0],0,-f[1],0,...o,1]);
         if(!window.isXR() && !v.mini)root.move(0,.036,-.155);
         world.setMatrix(v.mini?.toWorld||mIdentity());
         menu.setMatrix(v.menu||mIdentity());
         blades.identity().turnZ(v.mill.angle+bladeOffset);
         shore(v);scout(v);boat(v);fluff(v);controls(v,message);
         live.forEach((draw,i)=>draw(v.live[HANDS[i]],1));
         // One hand operates the menu, the other can stay at its exact table pose.
         const fixed=v.frozen.left||v.frozen.right;
         if(fixed!==lastStill) { still(fixed?.pose,.78);lastStill=fixed; }
         ghost.forEach(({mount,draw},i)=>{
            const g=v.ghosts[i],c=cuffs[i],editing=v.edit?.index===i;
            c.ignore=!g || g.aboard || !!v.mini;
            if(!c.ignore)c.identity().move(g.pose[0]).aimZ(subtract(g.pose[11],g.pose[0]))
               .scale(.023,.023,i===v.selected ? .009 : .005).color(editing?white:loops[i]);
            const sky=!!v.mini && !g?.aboard;
            mount.identity().flag('uWindSky',sky);
            if(sky) {
               const pose=g?.skyPose;
               if(pose)mount.move(0,(1-g.near)*Math.max(.065,.118-Math.min(...pose.map(p=>p[1]))),0);
               draw(pose,pose ? .46*g.glow : 0);
            } else draw(g?.pose,editing?1:g?.active?.93:g?.paused?.76:.62);
         });
         cursor.ignore=!v.hover;
         if(v.hover)cursor.identity().move(v.hover.p[0],v.hover.p[1],(v.mini?miniPanel:panel).center[2]+.007).scale(.005);
      },
      dispose() {
         sound.dispose();
         if(window.customShader===shader)root.customShader('');
         model.remove(root);releaseTextures(owned);
         for(const key of ['windTable','windBlades','windSail','windSeeds','windScout','windBank',
            'windHorizon','windLake','windFoam','windGrass','windHull','windCloth','windStill',...HANDS.map(h=>'wind'+h),
            ...loops.map((_,i)=>'windLoop'+i)])
            delete clay.formMesh()[key];
      }
   };
}
