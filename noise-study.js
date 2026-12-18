/* Separate worker for stochastic diagnostics and paired trials. */
'use strict';
importScripts('noise.js?v=0.9.0-r1','physics.js?v=0.9.0-r1','experiment-tools.js?v=0.9.0-r1');
const E=VFPhysical,N=VPLNoise,X=VFExperiment;
const fmt=Number.isFinite;
function eventsFor(p,events,duration,seedIndex=0){
 const r={end:0,perturbations:[]};
 for(const z of events||[]){if(z.start>=duration)continue;let end=z.end; // Preserve full profile duration even if trial ends sooner.
  if(z.profile){let spec={...z.profile};if(['noise','white','pink','red','telegraph'].includes(spec.type))spec.seed=(spec.seed+seedIndex)>>>0;X.scheduleProfile(r,E.defs,z.key,spec,z.start,end);}
  else X.schedule(r,E.defs,z.key,z.percent,z.start,end,z.mode);
 }return r;
}
function trial(p,events,seconds,ref,steps,seedIndex=0){
 const r=eventsFor(p,events,seconds,seedIndex),out=[];p=N.normalize(p);
 let s={t:0,p,steps,referenceHz:ref},t=0;
 function append(stop,initial){const rows=E.crossings(s,stop,-Infinity,20000);for(const z of rows){if(out.length&&z.t<=out.at(-1).t+1e-9)continue;out.push({...z,pressure:s.p.pressure,temperature:s.p.temperature,humidity:s.p.humidity,gravity:s.p.gravity});}E.release(s);}
 while(t<seconds-1e-10||X.nextBoundary(r,seconds)===t){
  const edge=X.nextBoundary(r,seconds),stop=Math.min(seconds,edge,s.t+256*E.block(s));
  if(stop<t-1e-10)throw Error('Invalid trial boundary.');
  if(stop===t&&edge!==t)break;
  if(stop===edge){
   // At t=0 apply events BEFORE starting the oscillator.
   const plan=X.boundary(r,E.defs,s.p,edge),q=plan.p;X.applyBoundary(plan);
   if(stop===0)s={t:0,p:q,steps,referenceHz:ref};else{const initial=E.initialFrom(s,stop,q,false,true);append(stop);s={t:stop,p:q,initial,steps,referenceHz:ref};}
  }else{if(stop===seconds){append(stop);break;}const initial=E.initialFrom(s,stop,s.p,false,true);append(stop);s={...s,t:stop,initial};}
  t=stop;r.end=t;if(out.length>18000)throw Error('Trial exceeded 18,000 crossing limit.');
 }
 return N.report(out,ref);
}
function compare(j){
 const {p,events,seconds,ref,steps,mode,key,valueA,valueB}=j;const count=j.count??1;
 if(!(seconds>=20&&seconds<=7200&&count>=1&&count<=8&&Number.isInteger(count)))throw Error('Choose 20–7200 seconds and 1–8 seeds.');
 if(mode==='pair'&&(!E.defs[key]||!fmt(valueA)||!fmt(valueB)||[valueA,valueB].some(v=>v<E.defs[key][1]||v>E.defs[key][2])))throw Error('Check A and B parameter limits.');
 if(mode==='pair'&&events.some(z=>z.key===key))throw Error('Remove scheduled changes to the A/B parameter.');
 let variants=mode==='pair'?[{label:'A',p:{...p,[key]:valueA},events},{label:'B',p:{...p,[key]:valueB},events}]:[{label:'Noise off',p:N.off(p),events:[]}];
 if(mode==='isolate'){
  for(const k of N.flags.filter(k=>p[k]))variants.push({label:E.defs[k][4],p:{...N.off(p),[k]:p[k]},events:[]});
  if(events.length)variants.push({label:'Scheduled disturbances only',p:N.off(p),events});
  variants.push({label:'All enabled',p,events});
 }
 if(variants.length*count*seconds>57600)throw Error('Reduce duration or trial count (maximum 57,600 total simulated seconds).');
 const cases=[];let done=0;for(let i=0;i<count;i++)for(const a of variants){
  const q={...a.p,noiseSeed:(p.noiseSeed+i)>>>0,noiseMatched:1};const r=trial(q,a.events,seconds,ref,steps,i);
  cases.push({label:a.label,seed:q.noiseSeed,report:i===0?r:{cycles:r.cycles,meanRate:r.meanRate,sdRate:r.sdRate,sdMeasured:r.sdMeasured,sdAmp:r.sdAmp,allan:r.allan,measured:r.measured}});
  self.postMessage({progress:++done,total:variants.length*count});
 }return {cases,mode,key,valueA,valueB,seconds,ref,steps,events,initial:p};
}
self.onmessage=({data:j})=>{try{let result;if(j.kind==='analyze'){
 const events=X.crossings(E,j.run,-Infinity,18001,j.run.end,true);if(events.length>18000)throw Error('Select a shorter run, maximum 18,000 crossings in this diagnostic.');result={cases:[{label:j.run.name,seed:j.run.segments[0].p.noiseSeed??12345,report:N.report(events,j.run.segments[0].referenceHz??.5)}],mode:'history'};
 }else result=compare(j);self.postMessage({result});}catch(e){self.postMessage({error:e.message||String(e)});}};
