/* Long integrations in a dedicated worker. Emits completed chunks; the page can stop
   the worker at any time and retain the last fully committed chunk. */
'use strict';
importScripts('noise.js?v=0.9.0-r1','physics.js?v=0.9.0-r1','experiment-tools.js?v=0.9.0-r1');
const E=VFPhysical,X=VFExperiment;
self.onmessage=({data:{run:r,target}})=>{
 lastPost=r.end;let sent=r.segments.length,replaceIndex=-1,archives=[];
 function append(p,event,preserve){
  const old=r.segments.at(-1),initial=E.initialFrom(old,r.end,p,false,preserve);
  E.model(p,p.thermalTau===0?p.temperature:initial.T,p.suspensionTau===0?p.temperature:initial.Ts,initial.creepLog,initial.extension);
  const seg={t:r.end,p:{...p},phase:initial.phase,initial,rates:old.rates,event,referenceHz:old.referenceHz??.5,steps:old.steps??512};
  if(r.end>old.t){E.archiveLong(old,r.end);if(old.longData)archives.push({index:r.segments.length-1,rows:old.longData});}
  if(r.end===0){delete seg.initial;seg.phase=0;r.segments[0]=seg;replaceIndex=0;}else r.segments.push(seg);
  E.release(old);
 }
 function post(done,error){
  const z=E.sample(r.segments.at(-1),r.end);
  self.postMessage({end:r.end,segments:r.segments.slice(sent),replace:replaceIndex>=0?r.segments[replaceIndex]:null,perturbations:r.perturbations,archives,measurement:{clockError:z.clockError,f:z.f,amp:z.amp,q:z.q},done,error});
  sent=r.segments.length;replaceIndex=-1;archives=[];
 }
 try{
  while(r.end<target||X.nextBoundary(r,target)===r.end){
   const seg=r.segments.at(-1),block=E.block(seg),checkpoint=seg.t+512*block,edge=X.nextBoundary(r,target),stop=Math.min(target,edge,checkpoint,r.end+128*block);
   if(stop<r.end)throw Error('An experiment boundary is in the past.');
   if(stop>r.end){E.advanceTo(seg,stop);r.end=stop;}
   if(stop===edge){try{const plan=X.boundary(r,E.defs,seg.p,edge);append(plan.p,'Timed perturbation: '+plan.messages.join('; '),false);X.applyBoundary(plan);}catch(e){for(const z of r.perturbations)if(z.status==='pending'&&z.start===edge){z.status='failed';z.error=e.message;}throw e;}}
   else if(stop===checkpoint)append(seg.p,'Numerical checkpoint',true);
   // Limit messages from rapidly sampled profiles.
   if(r.end===target||r.end-lastPost>=128*block){post(r.end===target);lastPost=r.end;}
  }
  if(r.end===target&&lastPost!==target)post(true);
 }catch(e){post(true,e.message);}
};
let lastPost=-Infinity;

