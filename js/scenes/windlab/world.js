import { clamp } from '../../render/core/cg.js';
import { spring } from '../../physics/elastic.js';
import { innerBank, outerBank } from './terrain.js';

export const dock=()=>({x:-.057,y:0,z:.115,vx:0,vz:0,heading:0,turn:0,rudder:0,trim:1,belly:0,bend:spring(3,.57)});
export const afloat=b=>!b.held && b.y===0;

export function spin(m,dt,wind,contacts) {
   // Wind drives the usual direction. A fingertip can turn the axle either way.
   m.speed=Math.min(18,m.speed*Math.exp(-(.5+.6*Math.abs(m.speed))*dt)+dt*105*Math.hypot(...wind));
   let target=0,n=0;
   for(const {blade,paused} of contacts)if(blade!==undefined) {
      if(paused) { m.speed=0;return; }
      target+=Math.abs(blade)<.55?0:blade;
      n++;
   }
   if(n)m.speed+=(target/n-m.speed)*(1-Math.exp(-32*dt));
   m.angle+=m.speed*dt;
}

// Boat axes are +x forward and +z starboard. A hand on the tiller can
// pivot the hull even at rest, but cannot add any translational energy.
export function sail(b,dt,wind,[cx,cz]=[0,0],stroke={x:0,z:0,turn:0},contacts=[]) {
   const [x,z]=wind.sample(b.x,b.z);
   const c=Math.cos(b.heading),s=Math.sin(b.heading);
   const side=x*s+z*c,forward=x*c-z*s;
   let pressure=side*5+.95*Math.hypot(x,z);
   for(const hit of contacts)pressure+=hit.sail||0;
   b.belly=b.bend(clamp(pressure,-1,1)*b.trim,dt);
   if(!afloat(b)) {
      b.vx=b.vz=b.turn=0;b.outer=false;
      return [x,z];
   }
   if(dt) {
      // Resolve drag against the moving water. The keel resists sideways
      // slip, and a crosswind fills the sail and can drive the bow forward.
      const drive=1.65*dt*(.15+.85*b.trim);
      const along=((b.vx-cx)*c-(b.vz-cz)*s)*Math.exp(-1.35*dt)+stroke.x+
         drive*(forward+.56*Math.abs(side));
      const across=((b.vx-cx)*s+(b.vz-cz)*c)*Math.exp(-5*dt)+stroke.z+drive*.60*side;
      const align=clamp(19*across+4*side*b.trim,-1.3,1.3);
      // The seat turns with the hull. Limit the hull itself so the view never lags the controls.
      const target=-align*(1-Math.abs(b.rudder))-Math.PI/6*b.rudder;
      b.turn=clamp(target+(b.turn-target)*Math.exp(-8*dt)+stroke.turn,-Math.PI/4,Math.PI/4);
      b.heading+=dt*b.turn;
      const a=Math.cos(b.heading),h=Math.sin(b.heading);
      let vx=cx+along*a+across*h,vz=cz-along*h+across*a;
      // A stationary palm only removes closing speed. Sliding and escaping
      // are free, and a fast stroke cannot teleport the seat.
      for(const {body} of contacts)if(body) {
         const {nx,nz,speed}=body;
         if(speed<-.018)continue;
         const push=clamp((speed-.018)*.32,0,.065);
         const dv=clamp(push-vx*nx-vz*nz,0,push ? .66*dt : .065);
         vx+=dv*nx;vz+=dv*nz;
      }
      const limit=Math.max(1,Math.hypot(vx,vz)/.065);
      b.vx=vx/limit;b.vz=vz/limit;
      b.x+=b.vx*dt;b.z+=b.vz*dt;
   }
   const a=Math.atan2(b.x,b.z),d=Math.hypot(b.x,b.z);
   const outer=outerBank(a);
   b.outer=d>=outer-.00001;
   const bank=d<innerBank(a)?innerBank:d>outer?outerBank:null;
   if(bank) {
      const r=bank(a),x=Math.sin(a),z=Math.cos(a);
      // A hand can set the boat afloat in the shallow strip beyond the sailing lane.
      const radius=d-clamp(d-r,-.1*dt,.1*dt);
      b.x=x*radius;b.z=z*radius;
      // The normal on a sloping coastline differs from the radial direction.
      const slope=(bank(a+.001)-bank(a-.001))/(.002*r),scale=Math.hypot(1,slope);
      const nx=(x-z*slope)/scale,nz=(z+x*slope)/scale;
      const normal=b.vx*nx+b.vz*nz;
      if(normal*(d-r)>0) { b.vx-=normal*nx;b.vz-=normal*nz; }
   }
   return [x,z];
}
