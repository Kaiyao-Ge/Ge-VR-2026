// The same lake mesh is seen from centimetres away on deck and from above
// the table. Evaluate reflections per eye to preserve stereo parallax.
export const surfaceShader=(unit,bedUnit)=>`
uniform mediump int uWindGrass, uWindLake;
uniform vec4 uWindEye;
---
if(uWindLake==1){
   // The lake has no normal texture. Reuse the tangent slots for flow.
   vTan=aWts0;
   vBi=aWts1;
}
if(uWindGrass==1){
   // Three fixed-length sections. The stiff base carries a softer, hanging tip.
   vec2 bend=aWts0.xy,lean=aWts1.xy;
   float u=aWts1.z,h=aWts0.z,load=length(bend);
   float d=length(uWindEye.xz-aPos.xz);
   vec2 b=.18*lean+.94*bend,m=.57*lean+1.7*bend,t=lean+2.3*bend;
   vec3 lower=normalize(vec3(b.x,1.-.59*load,b.y));
   vec3 middle=normalize(vec3(m.x,1.-.36*length(lean)-.69*load,m.y));
   vec3 upper=normalize(vec3(t.x,1.15-1.12*length(lean)-.77*load,t.y));
   // Integrate a quadratic tangent field instead of hinging at the joints.
   vec3 tangent=mix(mix(lower,middle,u),mix(middle,upper,u),u);
   vec3 point=aPos;
   if(aUV.y<0.) {
      // Both eyes see the same ribbon, oriented about the blade's tangent.
      float end=-aUV.y;
      float fade=1.-smoothstep(end-.016,end,d);
      vec3 side=cross(tangent,uWindEye.xyz-aPos);
      point+=side/max(.0001,length(side))*aUV.x*fade;
      vRGB*=1.+.2*sign(aUV.x);
      h*=fade;
   } else {
      h*=mix(1.,.25,(1.-smoothstep(.009,.034,d))*uWindEye.w);
   }
   point+=h*u*(lower+u*(middle-lower)+u*u/3.*(lower-2.*middle+upper));
   vNor=normalize(vec3(-tangent.x,.9,-tangent.z));
   worldNormal=mat3(transpose(uInvModel))*vNor;
   vRGB*=1.+u*load*(1.5+dot(vNor,vec3(-.48,.12,.4)));
   worldPosition=(uModel*vec4(point,1.)).xyz;
   pos=uProj*uView*vec4(worldPosition,1.);
   vAPos=point;
   vPos=pos.xyz;
}
***
uniform mediump int uWindLake, uWindSoil, uWindGrass, uWindSky, uWindHand;
uniform vec2 uWindHandY;
uniform vec4 uWindBoat,uWindPatch;
uniform float uWindBoatY;

float windGrain(vec2 p) {
   vec3 q=fract(vec3(p.xyx)*.1031);
   q+=dot(q,q.yzx+33.33);
   return fract((q.x+q.y)*q.z);
}

vec2 windFolds(vec2 p,float detail) {
   vec2 a=sin(mat2(339.,116.,175.,-580.)*p);
   return a+detail*.72*sin(mat2(1273.,-969.,941.,1869.)*p+1.7*a);
}

// The shelf is fixed. Refraction and the caustic displacement follow the normal.
vec3 windBed(vec2 p,float detail,vec2 slope) {
   vec2 uv=p*(254./32.);
   vec3 bed=texture(uSampler[${bedUnit}],uv).rgb;
   float light=texture(uSampler[${bedUnit}],uv+mat2(.117,-.056,.04,.109)*slope).a;
   return mix(vec3(.76,.79,.54),bed+vec3(.18,.21,.15)*light,detail);
}

vec3 windReflection(vec3 pos,vec3 ray,float rotor) {
   vec2 d=ray.xz/max(.001,length(ray.xz));
   float slope=ray.y/max(.001,length(ray.xz));
   float along=dot(pos.xz,d);
   vec2 across=pos.xz-along*d;
   float r=length(across);
   float run=sqrt(max(0.,.063-r*r))-along;
   vec2 bank=pos.xz+run*d;
   float hills=(.04-.11*bank.y)+.014*sin(42.*bank.x+20.*bank.y)+.006*sin(87.*bank.x);
   float y=pos.y+run*slope;
   vec3 sky=mix(vec3(.93,.94,.84),vec3(.26,.65,.93),smoothstep(.04,.65,ray.y));
   vec3 image=mix(vec3(.22,.43,.26),sky,smoothstep(hills-.018,hills+.018,y));
   if(along<0. && r<.075) {
      float h=pos.y-along*slope;
      if(r<.055 && h<.014)image=vec3(.24,.36,.12);
      if(r<.023 && h<.081)image=h<.021?vec3(.81,.30,.12):vec3(.97,.9,.72);
      if(h>.079 && r<.03-(h-.079))image=vec3(.83,.26,.1);
      if(abs(ray.z)>.05) {
         float t=(.033-pos.z)/ray.z;
         vec2 p=pos.xy+t*ray.xy-vec2(0.,.082);
         float c=cos(rotor),s=sin(rotor);
         vec2 blade=abs(mat2(c,-s,s,c)*p);
         if(t>0. && min(blade.x,blade.y)<.006 && max(blade.x,blade.y)<.057)
            image=vec3(.98,.94,.82);
      }
   }
   vec2 boat=uWindBoat.xy-pos.xz;
   float t=dot(boat,d),w=length(boat-t*d);
   float h=pos.y+t*slope-uWindBoatY;
   if(t>0. && w<.026 && h>-.004 && h<.076) {
      if(h<.005)image=vec3(.48,.18,.08);
      else if(w<.0012)image=vec3(.09,.15,.22);
      else if(h>.03 && w<(.076-h)*.47)image=vec3(1.,.72,.33);
   }
   return image;
}
---
if(uWindHand==1){
   float depth=-(vAPos.y*uWindHandY.x+uWindHandY.y);
   float wet=smoothstep(0.,.006,depth);
   fragColor=vec4(mix(sqrt(color*vRGB),vec3(.08,.44,.62),wet*.83),uOpacity);
   return;
}
if(uWindSky==1){
   vec3 eye=world2Obj(-transpose(mat3(uView))*uView[3].xyz);
   float facing=abs(dot(normalize(vNor),normalize(eye-vAPos)));
   float rim=pow(1.-min(facing,1.),2.);
   vec3 mist=mix(vec3(.68,.88,.98),vec3(.98,1.,1.),rim);
   fragColor=vec4(mist,uOpacity*(.08+.92*rim));
   return;
}
if(uWindGrass==1 && vUV.y>=0.){
   float h=mod(vUV.y,2.);
   float phase=vUV.y-h;
   float x=vUV.x*(11.5-2.4*h)+1.38*sin(phase+vUV.x*7.+h*1.8)*h*h;
   float blade=floor(x+.5);
   float tone=fract(phase*.391+blade*.73);
   float tip=.62+.38*tone;
   float width=(.45-.1*tone)*(1.-h*h/(tip*tip));
   x+=.28*h*sin(phase+blade*13.7+h*1.6);
   if(abs(x-blade)>width)discard;
   color*=vec3(.89+tone*.4,.87+tone*.24,.84+tone*.3);
}
if(uWindSoil==1){
   vec2 p=vAPos.xz+vAPos.y*vec2(.42,-.36);
   float fleck=windGrain(floor(5300.*p))-.5;
   float grass=windGrain(floor(1820.*p))-.5;
   color*=1.+.1*grass+.32*fleck*(1.-smoothstep(.0002,.0007,length(fwidth(p))));
   color*=1.+vec3(1.18,.77,.32)*vUV.x;
   color*=mix(vec3(.64,.75,.77),vec3(1.),smoothstep(.0002,.0026,vAPos.y-vUV.y));
}
if(uWindLake==1){
   vec3 origin=world2Obj(-transpose(mat3(uView))*uView[3].xyz);
   vec3 look=normalize(origin-vAPos);
   vec2 p=vAPos.xz;
   float detail=1.-smoothstep(.001,.006,length(fwidth(p)));
   vec2 ripples=mix(windFolds(p-vTan.xy,detail),windFolds(p-vec2(vTan.z,vBi.x),detail),vBi.z);
   float rough=vBi.y;
   vec2 slope=ripples*(.0016+.049*rough);
   float glint=0.,rise=0.;
   vec2 local=(p-uWindPatch.xy)*uWindPatch.zw;
   if(all(greaterThan(local,vec2(.018))) && all(lessThan(local,vec2(.982)))){
      vec4 wake=texture(uSampler[${unit}],local);
      vec2 tilt=(wake.rg*(255./256.)-.5)*1.5;
      slope+=tilt;
      glint=wake.b+length(tilt);
      rise=wake.a*(255./256.)-.5;
   }
   vec3 n=normalize(vNor+vec3(slope.x,0.,slope.y));
   vec3 ray=reflect(-look,n);
   float edge=max(0.,vUV.x+1.8*vAPos.y);
   float facing=clamp(dot(look,n),0.,1.);
   float fresnel=.12+.79*pow(1.-facing,4.);
   float depth=.001+.026*(1.-exp(-edge*25.));
   float clear=exp(-depth*93./(.64+.36*facing));
   vec3 water=mix(vec3(.016,.32,.46),vec3(.09,.66,.68),exp(-edge*29.));
   float bedLight=max(0.,clear-.095);
   if(bedLight>0.){
      vec3 rayDown=refract(-look,n,.75);
      vec2 bed=p+rayDown.xz*(depth/max(.45,-rayDown.y));
      water=mix(water,windBed(bed,detail,n.xz),.94*bedLight);
   }
   water+=.015*rough*(ripples.x+ripples.y)+vAPos.y*38.+.24*rise;
   vec3 lake=mix(water,windReflection(vAPos,ray,vUV.y),fresnel);
   float sun=clamp(dot(ray,normalize(vec3(-.42,.45,-.82))),0.,1.);
   lake+=vec3(1.,.94,.72)*(.12*pow(sun,32.)+.97*pow(sun,1700.));
   vec2 b=mat2(uWindBoat.z,uWindBoat.w,-uWindBoat.w,uWindBoat.z)*(p-uWindBoat.xy);
   lake*=1.-.35*(1.-smoothstep(.67,1.5,length(b/vec2(.036,.010))))*(1.-smoothstep(0.,.035,uWindBoatY));
   lake+=.12*(1.-smoothstep(.0003,.0019,abs(edge-.0017+.001*rough*ripples.x)));
   lake=mix(lake,vec3(.77,1.,.98),min(.5,.37*glint));
   fragColor=vec4(lake,1.-(.14+.28*clear)*(1.-fresnel));
   return;
}
`;
