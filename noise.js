/* VPL 0.9: reproducible, independent stochastic sources. SI internally.
   Absolute simulated-time keys; pulse noise keyed by physical beat index.
   Held samples have one-sided low-frequency PSD = 2 sigma² dt. */
(function(root){
'use strict';
const KB=1.380649e-23,TAU=2*Math.PI;
const defs={
 noiseSeed:[12345,0,4294967295,1,'Noise seed'],
 noiseMatched:[0,0,1,1,'Matched integration mesh (0/1)'],
 brownianGas:[0,0,1,1,'Gas Brownian torque (0/1)'],
 brownianSusp:[0,0,1,1,'Suspension Brownian torque (0/1)'],
 brownianInterval:[.02,.001,1,.001,'Brownian hold interval (s)'],
 noiseInterval:[.05,.001,600,.001,'Excess mechanical noise hold (s)'],
 noiseOctaves:[10,2,16,1,'Colored-noise bandwidth (octaves)'],
 torqueRMS:[0,0,100,.000001,'Excess torque RMS (mN·m)'],
 torqueKind:[0,0,3,1,'Excess torque spectrum'],
 seismicRMS:[0,0,1,.0000001,'Horizontal base acceleration RMS (m/s²)'],
 seismicKind:[0,0,3,1,'Base acceleration spectrum'],
 magneticRMS:[0,0,100,.000001,'Equivalent magnetic torque RMS (mN·m)'],
 magneticKind:[0,0,3,1,'Magnetic torque spectrum'],
 shockTorque:[0,0,100,.000001,'Random shock torque RMS when active (mN·m)'],
 shockRate:[.01,0,100,.001,'Random shock rate (events/s)'],
 teleDwell:[10,.01,86400,.01,'Telegraph mean dwell (s)'],
 impulseRMS:[0,0,50,.001,'Impulse magnitude fluctuations RMS (%)'],
 impulseKind:[0,0,3,1,'Impulse magnitude spectrum'],
 impulseJitter:[0,0,50,.001,'Impulse timing jitter RMS (ms)'],
 impulseTimingKind:[0,0,3,1,'Impulse timing spectrum'],
 detectorJitter:[0,0,100000,.001,'Detector timestamp jitter RMS (µs)'],
 detectorKind:[0,0,3,1,'Detector timing spectrum'],
 detectorAmplitude:[0,0,2,.000001,'Amplitude readout RMS (degrees)'],
 detectorAmpKind:[0,0,3,1,'Amplitude readout spectrum'],
 detectorPosition:[0,0,2,.000001,'Position readout RMS (degrees)'],
 detectorPositionKind:[0,0,3,1,'Position readout spectrum']
};
const spectra=['White Gaussian','Pink / 1/f','Red / 1/f²','Random telegraph'];
const read=(p,k)=>p[k]??defs[k][0],normalize=p=>({...Object.fromEntries(Object.entries(defs).map(([k,v])=>[k,v[0]])),...p});
const flags=['brownianGas','brownianSusp','torqueRMS','seismicRMS','magneticRMS','shockTorque','impulseRMS','impulseJitter','detectorJitter','detectorAmplitude','detectorPosition'];
function mix(n){n=Math.imul(n^(n>>>16),0x21f0aaad);n=Math.imul(n^(n>>>15),0x735a2d97);return (n^(n>>>15))>>>0;}
function hash(i,s,k){return mix((i|0)^Math.imul(Math.floor(i/4294967296)|0,0x9e3779b9)^Math.imul(s|0,0x85ebca6b)^Math.imul(k|0,0xc2b2ae35));}
const uniform=(i,s,k)=>(hash(i,s,k)+.5)/4294967296;
const cache=new Map(),teleCache=new Map();
function gaussian(i,s,k){let a=cache.get(k);if(a&&a.i===i&&a.s===s)return a.z;let z=Math.sqrt(-2*Math.log(uniform(i,s,k)))*Math.cos(TAU*uniform(i,s,k+37261));cache.set(k,{i,s,z});return z;}
function bin(t,dt){const z=t/dt,r=Math.round(z);return Math.abs(z-r)<Math.max(2e-9,4*Number.EPSILON*Math.abs(z))?r:Math.floor(z);}
function telegraph(t,dwell,s,k){const block=16*dwell,i=bin(t,block),x=t-i*block;let a=teleCache.get(k);if(!a||a.i!==i||a.s!==s||a.dwell!==dwell){let arr=[],at=0;for(let j=0;j<150;j++){at-=dwell*Math.log(uniform(i,s,k+1009+37*j));if(at>=block)break;arr.push(at);}a={i,s,dwell,arr,sign:uniform(i,s,k+239)>.5?1:-1};teleCache.set(k,a);}let count=0;while(count<a.arr.length&&a.arr[count]<=x)count++;return a.sign*(count%2?-1:1);}
function signal(t,dt,kind,oct,s,k,dwell=10){if(kind===3)return telegraph(t,dwell,s,k);if(kind===0)return gaussian(bin(t,dt),s,k);let sum=0,norm=0;for(let j=0;j<oct;j++){const w=kind===2?Math.sqrt(2**j):1;sum+=w*gaussian(bin(t,dt*2**j),s,k+103*j);norm+=w*w;}return sum/Math.sqrt(norm);}
function estimate(p,m){const g=m.gas,bGas=g.steadyBob+g.unsteadyBob+g.molecularBob+g.steadyRod+g.unsteadyRod+g.molecularRod+g.accessory,bAn=m.dk*m.rt/(1+(m.w*m.rt)**2),bSusp=m.b+bAn,gasPSD=4*KB*(p.temperature+273.15)*bGas,suspPSD=4*KB*(m.Ts+273.15)*bSusp,A=p.amp*Math.PI/180;return {bGas,bSusp,bAn,gasPSD,suspPSD,gasASD:Math.sqrt(gasPSD),suspASD:Math.sqrt(suspPSD),frequency:m.w/TAU,idealAllan1s:A>0?Math.sqrt((gasPSD+suspPSD)/(4*m.I*m.I*A*A*m.w**4)):NaN};}
function mechActive(p){return ['brownianGas','brownianSusp','torqueRMS','seismicRMS','magneticRMS','shockTorque'].some(k=>p[k]>0);}
function active(p){return flags.some(k=>p[k]>0);}
function off(p){return {...p,...Object.fromEntries(flags.map(k=>[k,0]))};}
function configure(p){return {p,active:mechActive(p),matched:!!p.noiseMatched,intervals:[...new Set([...(p.noiseMatched||p.brownianGas||p.brownianSusp?[read(p,'brownianInterval')]:[]),...(p.noiseMatched||p.torqueRMS||p.seismicRMS||p.magneticRMS||p.shockTorque?[read(p,'noiseInterval')]:[])])],details:null};}
function nextEdge(c,t){let e=Infinity;for(const dt of c.intervals)e=Math.min(e,(bin(t,dt)+1)*dt);return e;}
function mechanical(c,m,t){const p=c.p;if(!c.active)return {torque:0,accel:0};const s=read(p,'noiseSeed'),dt=read(p,'noiseInterval'),oct=read(p,'noiseOctaves'),dwell=read(p,'teleDwell'),sig=(kind,k)=>signal(bin(t,dt)*dt,dt,read(p,kind),oct,s,k,dwell);let torque=0;
 if(p.brownianGas||p.brownianSusp){const v=estimate(p,m),h=read(p,'brownianInterval');if(p.brownianGas)torque+=Math.sqrt(v.gasPSD/(2*h))*gaussian(bin(t,h),s,11001);if(p.brownianSusp)torque+=Math.sqrt(v.suspPSD/(2*h))*gaussian(bin(t,h),s,14001);}
 if(p.torqueRMS)torque+=1e-3*p.torqueRMS*sig('torqueKind',21001);
 if(p.magneticRMS)torque+=1e-3*p.magneticRMS*sig('magneticKind',24001);
 if(p.shockTorque&&p.shockRate&&uniform(bin(t,dt),s,27001)<-Math.expm1(-p.shockRate*dt))torque+=1e-3*p.shockTorque*gaussian(bin(t,dt),s,27501);
 // Sample telegraph states at the hold grid; exact switch times are not integrated.
 const accel=p.seismicRMS?p.seismicRMS*sig('seismicKind',30001):0;return {torque,accel};}
function impulse(p,beat){const s=read(p,'noiseSeed'),o=read(p,'noiseOctaves'),d=read(p,'teleDwell'),sig=(kind,k)=>signal(beat,1,read(p,kind),o,s,k,d);
 return {scale:p.impulseRMS?Math.max(0,1+.01*p.impulseRMS*sig('impulseKind',33001)):1,dt:p.impulseJitter?1e-3*p.impulseJitter*sig('impulseTimingKind',36001):0};}
function detector(p,beat,t){const s=read(p,'noiseSeed'),o=read(p,'noiseOctaves'),d=read(p,'teleDwell'),sig=(k,salt)=>signal(beat,1,read(p,k),o,s,salt,d);
 return {jitter:p.detectorJitter?1e-6*p.detectorJitter*sig('detectorKind',39001):0,ampNoise:p.detectorAmplitude?p.detectorAmplitude*sig('detectorAmpKind',42001):0,position:p.detectorPosition?p.detectorPosition*signal(t,read(p,'noiseInterval'),read(p,'detectorPositionKind'),o,s,45001,d):0};}
function profile(spec,t,key){let salt=51001;for(const a of key)salt=mix(salt^a.charCodeAt(0));const code={white:0,pink:1,red:2,telegraph:3}[spec.type];return spec.amplitude*signal(t,spec.interval,code,spec.octaves??10,spec.seed,salt,spec.period??10);}
function fftPSD(data,dt){let n=1;while(n*2<=Math.min(data.length,8192))n*=2;if(n<32)return [];const a=data.slice(-n),avg=a.reduce((x,y)=>x+y,0)/n,c=(n-1)/2,slope=a.reduce((v,x,i)=>v+(i-c)*(x-avg),0)/(n*(n*n-1)/12),re=new Float64Array(n),im=new Float64Array(n);let power=0;for(let i=0;i<n;i++){let w=.5-.5*Math.cos(TAU*i/(n-1));power+=w*w;re[i]=(a[i]-avg-slope*(i-c))*w;}for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[re[i],re[j]]=[re[j],re[i]];}for(let len=2;len<=n;len*=2)for(let j=0;j<len/2;j++){const ar=Math.cos(-TAU*j/len),ai=Math.sin(-TAU*j/len);for(let k=j;k<n;k+=len){const h=k+len/2,r=re[h]*ar-im[h]*ai,v=re[h]*ai+im[h]*ar;re[h]=re[k]-r;im[h]=im[k]-v;re[k]+=r;im[k]+=v;}}return Array.from({length:n/2},(_,j)=>{const k=j+1;return [k/(n*dt),(k===n/2?1:2)*dt*(re[k]**2+im[k]**2)/power];});}
function allan(x,dt){let out=[];for(let m=1;m<=Math.floor((x.length-1)/4);m=Math.max(m+1,Math.ceil(m*1.8))){let s=0,n=x.length-2*m;for(let i=0;i<n;i++)s+=(x[i+2*m]-2*x[i+m]+x[i])**2;out.push([m*dt,Math.sqrt(s/(2*n*(m*dt)**2)),n]);}return out;}
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)));};
function corr(a,b){if(a.every(x=>x===a[0])||b.every(x=>x===b[0]))return null;const x=mean(a),y=mean(b),sx=sd(a),sy=sd(b);return sx>0&&sy>0?mean(a.map((z,i)=>(z-x)*(b[i]-y)))/(sx*sy):null;}
function report(events,ref){let rows=events.filter(z=>z.dir===1&&Number.isFinite(z.amp));let start=0;for(let i=1;i<rows.length;i++)if(rows[i].discontinuity||(Number.isFinite(rows[i].beat)&&Number.isFinite(rows[i-1].beat)&&rows[i].beat!==rows[i-1].beat+2))start=i;rows=rows.slice(start);if(rows.length<9)throw Error('Record at least nine consecutive full cycles.');const dt=1/ref,t0=rows[0].t,x=rows.map((z,i)=>i*dt-(z.t-t0)),obs=rows.map((z,i)=>x[i]-(z.jitter??0)),freq=rows.slice(1).map((z,i)=>dt/(z.t-rows[i].t)-1),meas=rows.slice(1).map((z,i)=>dt/(z.t+(z.jitter??0)-rows[i].t-(rows[i].jitter??0))-1);if(meas.some((v,i)=>!Number.isFinite(v)||v<=-1))throw Error('Detector jitter caused nonmonotonic timestamps. Reduce it.');const fields=['amp','pressure','temperature','humidity','gravity'],correlations=fields.map(k=>[k,corr(rows.slice(1).map(z=>z[k]),freq)]);return {cycles:rows.length,meanRate:mean(freq)*86400000,sdRate:sd(freq)*86400000,sdMeasured:sd(meas)*86400000,sdAmp:sd(rows.map(z=>z.amp)),allan:allan(x,dt),measured:allan(obs,dt),phasePSD:fftPSD(x,dt),frequencyPSD:fftPSD(freq,dt),measuredPSD:fftPSD(meas,dt),correlations,rows:rows.map((z,i)=>({t:z.t,amp:z.amp,observedAmp:z.amp+(z.ampNoise??0),phase:x[i],observedPhase:obs[i],rate:i?freq[i-1]:null,measuredRate:i?meas[i-1]:null,pressure:z.pressure,temperature:z.temperature,humidity:z.humidity,gravity:z.gravity}))};}
function preview(p,key,n=4096){const dt=read(p,'noiseInterval'),o=read(p,'noiseOctaves'),seed=read(p,'noiseSeed'),m=root.VFPhysical.model(p,p.temperature),v=estimate(p,m),h=read(p,'brownianInterval'),spec={gas:[h,0,Math.sqrt(v.gasPSD/(2*h))*1e9,11001,'nN·m'],susp:[h,0,Math.sqrt(v.suspPSD/(2*h))*1e9,14001,'nN·m'],torque:[dt,p.torqueKind,p.torqueRMS,21001,'mN·m'],seismic:[dt,p.seismicKind,p.seismicRMS,30001,'m/s²'],magnetic:[dt,p.magneticKind,p.magneticRMS,24001,'mN·m'],impulse:[1,p.impulseKind,p.impulseRMS,33001,'%'],impulseTime:[1,p.impulseTimingKind,p.impulseJitter,36001,'ms'],detector:[1,p.detectorKind,p.detectorJitter,39001,'µs'],amplitude:[1,p.detectorAmpKind,p.detectorAmplitude,42001,'°'],position:[dt,p.detectorPositionKind,p.detectorPosition,45001,'°']}[key];if(!spec)throw Error('Unknown source');let [step,kind,amp,salt,unit]=spec;const rows=Array.from({length:n},(_,i)=>[i*step,amp*signal(i*step,step,kind,o,seed,salt,p.teleDwell)]);return {rows,psd:fftPSD(rows.map(r=>r[1]),step),unit,dt:step,event:['impulse','impulseTime','detector','amplitude'].includes(key)};}
root.VPLNoise={defs,spectra,flags,normalize,off,active,mechActive,configure,nextEdge,mechanical,impulse,detector,estimate,signal,profile,allan,fftPSD,report,preview};
})(typeof window!=='undefined'?window:globalThis);
