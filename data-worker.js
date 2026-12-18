/* Historical data reconstruction worker. Never accesses the DOM or the live run. */
'use strict';
importScripts('noise.js?v=0.9.0-r1','physics.js?v=0.9.0-r1','experiment-tools.js?v=0.9.0-r1','study.js?v=0.9.0-r1');
const E=self.VFPhysical,runs=new Map();
function remember(run){
 let existing=runs.get(run.id);
 const segments=run.segments.map((s,i)=>{
  const old=existing?.segments[i],sig=JSON.stringify(s);
  return old&&old.sig===sig?old:{sig,seg:s};
 });
 const result={id:run.id,end:run.end,segments};runs.delete(run.id);runs.set(run.id,result);
 while(runs.size>3)runs.delete(runs.keys().next().value);
 return result;
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function at(r,t){let a=r.segments,l=0,h=a.length-1;while(l<h){let m=Math.ceil((l+h)/2);if(a[m].seg.t<=t)l=m;else h=m-1;}return sample(a[l].seg,t);}
function sample(s,t){const z=E.sample(s,t);return {...z,current:z.torque};}
function collect(r,a,b,kind,cap,fields){
 a=clamp(a,0,r.end);b=clamp(b,a,r.end);const out=[],simple=fields.every(k=>['t','amp','f','rate','q','qGas','qSusp','clockError','driveWork','externalWork','bobLoss','rodLoss','accessoryLoss','viscLoss','anelasticLoss','qBob','qRod','qAccessory','qVisc','qAnelastic'].includes(k));
 const push=z=>{if(out.length>=cap)throw Error('Too many samples; shorten the selected range or choose a slower stream.');out.push(z);};
 if(kind==='grid'){let n=cap;for(let i=0;i<=n;i++)pushGrid(a+(b-a)*i/n);return out;function pushGrid(t){out.push(at(r,t));}}
 // Fail quickly before doing costly reconstruction for overlarge raw requests.
 if(kind!=='cycle'){let count=0;for(let j=0;j<r.segments.length;j++){let s=r.segments[j].seg,stop=j+1<r.segments.length?r.segments[j+1].seg.t:r.end;if(stop<a||s.t>b)continue;const dt=s.rates[kind];if(!(dt>0))throw Error('Invalid sample interval.');const n=Math.max(0,Math.ceil((a-s.t)/dt-1e-9)),last=Math.min(b,stop);count+=Math.max(0,Math.floor((last-s.t)/dt-n+1e-9)+1);if(count>cap+r.segments.length)throw Error('Too many samples; shorten the selected range or choose a slower stream.');}}
 for(let j=0;j<r.segments.length;j++){let s=r.segments[j].seg,stop=j+1<r.segments.length?r.segments[j+1].seg.t:r.end;if(stop<a||s.t>b)continue;
  if(kind==='long'&&Array.isArray(s.longData)&&j+1<r.segments.length){for(const z of s.longData)if(z.t>=a-1e-10&&z.t<=b+1e-10&&z.t<stop-1e-10)push(z);continue;}
  if(kind==='cycle'){for(const z of E.cycles(s,Math.min(b,stop))){if(z.t<a||z.t>b)continue;push({...(!simple?sample(s,z.t):{}),...z,rate:86400*(z.f/(s.referenceHz??.5)-1)});}}
  else{let dt=s.rates[kind],n=Math.max(0,Math.ceil((a-s.t)/dt-1e-9)),limit=Math.min(b,stop);for(let t=s.t+n*dt;t<=limit+1e-10;n++,t=s.t+n*dt){if(j+1<r.segments.length&&t>=stop-1e-10)break;push(sample(s,t));}}
  if(j<r.segments.length-1)E.release(s);
 }
 return out;
}
self.onmessage=e=>{
 const {id,jobs}=e.data;
 try{const started=performance.now(),rows=jobs.map(j=>{
  if(j.kind==='budget')return VFStudy.study(j.p,j.key,j.delta,j.steps);
  if(j.kind==='convergence')return VFStudy.convergence(j.p);
  if(j.kind==='microset'){
   const r=remember(j.run),run={end:r.end,segments:r.segments.map(z=>z.seg)};
   // Include the crossing immediately before the selected interval to time the first beat.
   // No samples after the requested end, and do not silently truncate a long export.
   return VFExperiment.rangeBeats(E,run,j.a,j.b,j.cap,true);
  }
  return collect(remember(j.run),j.a,j.b,j.kind,j.cap,j.fields||[]);
 });self.postMessage({id,rows,ms:performance.now()-started});}
 catch(e){self.postMessage({id,error:e.message||String(e)});}
};
