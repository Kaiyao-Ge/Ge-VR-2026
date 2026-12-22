import { clamp } from '../../render/core/cg.js';

export const hub=[0,.082,.033],bladeOffset=.48,seedLimit=56;

// Project onto the hand surface and remove only inward velocity. A seed
// can slide around the palm or pass between fingers that are far apart.
function slide(p,parts) {
   let hit=false;
   for(const {a,b,r} of parts) {
      const R=r+.003;
      if(Math.abs(p.x-a[0])>R+Math.abs(b[0]-a[0]) ||
         Math.abs(p.z-a[2])>R+Math.abs(b[2]-a[2]))continue;
      const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2];
      let x=p.x-a[0],y=p.y-a[1],z=p.z-a[2];
      const t=clamp((x*u+y*v+z*w)/(u*u+v*v+w*w||1));
      x-=t*u;y-=t*v;z-=t*w;
      const d=Math.sqrt(x*x+y*y+z*z);
      if(d>=R)continue;
      if(d) { x/=d;y/=d;z/=d; }
      else y=1;
      const inward=Math.min(0,p.vx*x+p.vy*y+p.vz*z);
      p.x+=x*(R-d);p.y+=y*(R-d);p.z+=z*(R-d);
      p.vx-=x*inward;p.vy-=y*inward;p.vz-=z*inward;
      hit=true;
   }
   return hit;
}

export function seedCloud() {
   const seeds=[];
   let carry=.8,serial=0;
   function advance(dt,mill,wind,parts) {
      if(!dt)return 0;
      const speed=Math.abs(mill.speed);
      if(speed>.045)carry+=Math.min(16,6*speed+Math.sqrt(speed))*dt;
      while(carry>=1) {
         carry--;
         if(seeds.length>=seedLimit)continue;
         const phase=serial*2.399963,a=mill.angle+bladeOffset+(serial++%4)*Math.PI/2;
         const c=Math.cos(a),s=Math.sin(a),kick=Math.sign(mill.speed)*(.078+.03*Math.min(5,speed));
         // The coloured blade tip is 7 mm off the arm axis. Release along its tangent.
         seeds.push({phase,age:0,life:13+3*Math.cos(phase),
            x:hub[0]+.007*c-.056*s,y:hub[1]+.007*s+.056*c,z:hub[2]+.003,
            vx:-kick*c-.04*s,vy:Math.max(-.04,-kick*s),vz:.14*Math.sin(phase+.7)});
      }
      if(!seeds.length)return 0;
      let count=0,hits=0;
      for(const p of seeds) {
         p.age+=dt;
         if(p.age>=p.life || Math.hypot(p.x,p.z)>.30)continue;
         const [u,v]=wind.sample(p.x,p.z),angle=p.phase+p.age*.91;
         // Light seeds follow a turn in moving air but coast in still air.
         const speed=Math.hypot(u,v),drag=Math.exp(-dt*(1.45+Math.min(20,90*speed)));
         const gain=Math.min(1,.45/(speed||1));
         p.vx=p.vx*drag+(1-drag)*(gain*u+.008*Math.sin(angle));
         p.vz=p.vz*drag+(1-drag)*(gain*v+.008*Math.cos(angle));
         const level=.064+.023*Math.cos(p.phase)+.009*Math.sin(2*angle);
         p.vy=(p.vy+dt*4*(level-p.y))*Math.exp(-3*dt);
         // Keep each move shorter than a fingertip, including on a slow frame.
         const steps=Math.max(1,Math.ceil(dt*Math.hypot(p.vx,p.vy,p.vz)/.006));
         let blocked=false;
         for(let i=0;i<steps;i++) {
            p.x+=dt*p.vx/steps;p.y+=dt*p.vy/steps;p.z+=dt*p.vz/steps;
            if(slide(p,parts))blocked=true;
         }
         if(blocked)hits++;
         seeds[count++]=p;
      }
      seeds.length=count;
      return hits;
   }
   return {seeds,advance};
}
