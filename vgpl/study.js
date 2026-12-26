/* Reproducible local frequency and dissipation studies using the physical kernel. */
(function(root){
'use strict';
const E=root.VFPhysical;
function trial(p,steps=512,cycles=24){
 const s={t:0,p,steps,referenceHz:.5},a=E.cycles(s,(cycles+2)*E.block(s)).slice(-Math.max(4,Math.floor(cycles/2)));
 if(a.length<4)throw Error('Not enough complete cycles; increase initial amplitude.');
 const mean=k=>a.reduce((v,z)=>v+z[k],0)/a.length;
 const out={f:mean('f'),amp:mean('amp'),q:mean('q')};
 for(const k of ['energy','driveWork','externalWork','bobLoss','rodLoss','accessoryLoss','viscLoss','anelasticLoss','qBob','qRod','qAccessory','qVisc','qAnelastic'])out[k]=mean(k);
 E.release(s);return out;
}
function study(p,extra,delta,steps=512){
 const base=trial(p,steps),rows=[];
 const specs=[['Ambient temperature (°C)',['temperature'],.1],['Pressure (hPa)',['pressure'],1],['Humidity (% RH)',['humidity'],1],['Initial amplitude (°)',['amp'],.01],['Common impulse timing (ms)',['offsetPlus','offsetMinus'],.5],['Common impulse torque (mN·m)',['torquePlus','torqueMinus'],.001],['Linear suspension stiffness (N·m/rad)',['k1'],.0001],['Cubic stiffness (N·m/rad³)',['k3'],.01],['Gravity (m/s²)',['gravity'],.00001]];
 if(extra&&E.defs[extra]&&Number.isFinite(delta)&&delta>0)specs.push([E.defs[extra][4],[extra],delta]);
 for(const [label,keys,h] of specs){try{
  const lo=Math.max(-h,...keys.map(k=>E.defs[k][1]-p[k])),hi=Math.min(h,...keys.map(k=>E.defs[k][2]-p[k]));
  if(!(hi>lo))throw Error('No valid difference interval.');
  const config=x=>({...p,...Object.fromEntries(keys.map(k=>[k,p[k]+x]))});
  const a=lo===0?base:trial(config(lo),steps),b=hi===0?base:trial(config(hi),steps),ppm=1e6*(b.f-a.f)/(base.f*(hi-lo));
  rows.push({label,lo,hi,ppm,msPerDay:ppm*86.4});
 }catch(e){rows.push({label,error:e.message});}}
 return {base,rows,initialAmplitude:p.amp};
}
function convergence(p){const a=trial(p,512),b=trial(p,1024),c=trial(p,2048);return {a:a.f,b:b.f,c:c.f,coarseMsDay:86400000*(a.f-c.f)/c.f,fineMsDay:86400000*(b.f-c.f)/c.f};}
root.VFStudy={trial,study,convergence};
})(typeof window!=='undefined'?window:globalThis);
