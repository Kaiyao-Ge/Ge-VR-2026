// Presentation only. Neither the playhead nor the stored skill levels use these groups.
import { clamp, distance, dot, norm } from '../../render/core/cg.js';
import { turn } from './motion.js';

function reverses(a,b,preparing=false) {
   if (a.drive.length!==b.drive.length) return false;
   return a.drive.every(({k,v})=>{
      const other=b.drive.find(d=>d.k===k);
      if (!other) return false;
      const x=k.endsWith('R')?turn(a.first[k],a.last[k]):v;
      const y=k.endsWith('R')?turn(b.first[k],b.last[k]):other.v;
      // The same hands must reverse on the same axes and return close to their start.
      if (dot(x,y)>=-.85*norm(x)*norm(y)) return false;
      if (preparing) return norm(x)<.55*norm(y);
      return distance(a.first[k],b.last[k]) < .4*Math.max(norm(v),norm(other.v));
   });
}

function repetitions(parts) {
   const offset=parts.length%2;
   if (parts.length<4 || parts.some(p=>p.pause)) return 0;
   // An unmatched full swing could just as easily be an unfinished last repetition.
   if (offset && !reverses(parts[0],parts[1],true)) return 0;
   for (let i=offset+1;i<parts.length;i++)
      if (!reverses(parts[i-1],parts[i])) return 0;
   return (parts.length-offset)/2;
}

export function timeline(plan,directions) {
   const {parts}=plan, pairs=repetitions(parts), prep=pairs && parts.length%2;
   const labels=[], steps=[];
   for (const [i,p] of parts.entries()) {
      const half=pairs && i>=prep ? (i-prep)%2 : 0;
      if (!half) labels.push(i<prep?'Start':pairs?'Rep '+(labels.length+1-prep):directions[i]);
      steps.push({index:labels.length-1,half});
      if (p.pause) labels.push('Hold');
   }
   const count=pairs||labels.length, unit=pairs?'Rep':'Step';
   const overview=count+' '+unit.toLowerCase()+(count===1?'':'s');
   function show(part,at,hold) {
      const step=steps[part], p=parts[part];
      const index=step.index-(hold!==undefined?1:0), n=index+1-prep;
      const tally=part<prep ? overview : unit+' '+n+' of '+count;
      const frame=clamp(at-p.a,0,p.b-p.a), j=Math.floor(frame);
      const progress=hold??(p.phase[j]+(frame-j)*((p.phase[j+1]??1)-p.phase[j]));
      return {labels,pairs,prep,index,half:step.half,progress,tally};
   }
   return {
      show,
      ready:{...show(0,plan.start),tally:overview},
      index:part=>steps[part].index,
      finish(review) {
         return {...show(parts.length-1,plan.end),progress:1,tally:overview+' done',
            review:[...review]};
      }
   };
}
