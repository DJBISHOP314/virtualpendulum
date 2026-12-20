/* Shared timed perturbation and MicroSet export helpers. No DOM dependencies. */
(function(root){
'use strict';
const excluded=new Set(['amp','bobMaterial','rodMaterial','bobShape','lossMode','suspMaterial','suspBendMethod','suspLeaves','measuredTotalQ','measuredPressure','measuredTemp','measuredRH','measuredAmp','measuredResidualQ',...Object.keys(root.VPLNoise?.defs??{})]);
const isParameter=(defs,key)=>Object.hasOwn(defs,key)&&!excluded.has(key);
const normalGravity=(latitude,height=0)=>{
 if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(height)||height< -500||height>10000)throw Error('Latitude must be −90…90° and elevation −500…10,000 m.');
 const s=Math.sin(latitude*Math.PI/180)**2;
 return 9.7803253359*(1+.00193185265241*s)/Math.sqrt(1-.00669437999013*s)-3.086e-6*height;
};
function perturbedValue(defs,key,baseline,percent,mode="percent"){
 if(!isParameter(defs,key)||!Number.isFinite(baseline)||!Number.isFinite(percent)||percent===0)throw Error('Choose a numerical physical parameter and a nonzero signed change.');
 const value=mode==="absolute"?baseline+percent:baseline*(1+percent/100),d=defs[key];
 if(mode!=="absolute"&&baseline===0)throw Error(d[4]+' is zero. A percentage change cannot perturb zero; choose a nonzero baseline.');
 if(!Number.isFinite(value)||value<d[1]||value>d[2])throw Error(d[4]+' would become '+value+'; allowed range '+d[1]+' to '+d[2]+'.');
 return value;
}
function schedule(r,defs,key,percent,start,end,mode="percent"){
 if(!isParameter(defs,key))throw Error('Choose a continuous physical parameter.');
 if(![percent,start,end].every(Number.isFinite)||!percent||start<r.end||end<=start||end>315360000)throw Error('Enter a nonzero signed change, start at or after the current elapsed time, and end after start (up to ten years).');
 const list=r.perturbations??(r.perturbations=[]);
 if(list.length>=100)throw Error('Maximum 100 perturbations per run.');
 if(list.some(e=>e.key===key&&['pending','active'].includes(e.status)&&start<e.end&&end>e.start))throw Error('Overlapping perturbations of the same parameter are not allowed. Different parameters may overlap.');
 const event={id:(list.at(-1)?.id??0)+1,key,percent,mode,start,end,status:'pending'};
 list.push(event);return event;
}
function nextBoundary(r,target){
 let t=Infinity;
 for(const e of r.perturbations??[]){const b=e.status==='pending'?e.start:e.status==='active'?Math.min(e.end,e.next??Infinity):Infinity;if(b<=target&&b<t)t=b;}
 return t;
}
function boundary(r,defs,p,t){
 // End existing pulses first, then take the new baseline for any adjacent pulse.
 const ending=(r.perturbations??[]).filter(e=>e.status==='active'&&e.end===t);
 const starting=(r.perturbations??[]).filter(e=>e.status==='pending'&&e.start===t);
 const q={...p},updates=[],messages=[];
 for(const e of ending){q[e.key]=e.baseline;updates.push([e,{status:'completed'}]);messages.push(defs[e.key][4]+' restored to '+e.baseline);}
 for(const e of [...starting,...(r.perturbations??[]).filter(e=>e.status==='active'&&e.next===t&&e.end!==t)]){
  const base=e.status==='active'?e.baseline:q[e.key],i=e.status==='active'?(e.index??0)+1:0;
  let value,next;
  if(e.profile){const v=e.profile;let amount=0;
   if(v.type==='sine')amount=v.amplitude*Math.sin(2*Math.PI*i*v.interval/v.period);
   else if(v.type==='noise'){let n=(v.seed+i*2654435761)>>>0;n=Math.imul(n^(n>>>16),0x21f0aaad);n=Math.imul(n^(n>>>15),0x735a2d97);amount=v.amplitude*(2*((n^(n>>>15))>>>0)/4294967295-1);}
   else if(['white','pink','red','telegraph'].includes(v.type))amount=root.VPLNoise.profile(v,i*v.interval,e.key);
   else if(v.type==='csv')amount=v.values[i][1]-base;
   value=['white','pink','red','telegraph'].includes(v.type)?Math.max(defs[e.key][1],Math.min(defs[e.key][2],base+amount)):amount===0?base:perturbedValue(defs,e.key,base,amount,'absolute');
   next=v.type==='csv'?(v.values[i+1]?.[0]??e.end):e.start+(i+1)*v.interval;
  }else value=perturbedValue(defs,e.key,base,e.percent,e.mode);
  q[e.key]=value;updates.push([e,{status:'active',baseline:base,value,index:i,next}]);messages.push(defs[e.key][4]+' '+(e.profile?e.profile.type+' sample':(e.percent>0?'+':'')+e.percent+(e.mode==='absolute'?' units':'%'))+' ('+base+' → '+value+')');
 }
 return {p:q,updates,messages};
}
function scheduleProfile(r,defs,key,spec,start,end){
 if(!isParameter(defs,key))throw Error('Choose a continuous physical parameter.');
 if(!['sine','noise','csv','white','pink','red','telegraph'].includes(spec.type))throw Error('Choose a profile type.');
 if(spec.type==='csv'){if(!Array.isArray(spec.values)||!spec.values.length||spec.values[0][0]!==start||spec.values.some(([t,v],i)=>!Number.isFinite(t)||!Number.isFinite(v)||v<defs[key][1]||v>defs[key][2]||t>=end||(i&&t<=spec.values[i-1][0])))throw Error('Invalid CSV times or parameter range.');}
 else if(![spec.amplitude,spec.interval,spec.period,spec.seed].every(Number.isFinite)||spec.amplitude<0||spec.interval<=0||spec.period<=0||Math.ceil((end-start)/spec.interval)>10000)throw Error('Enter valid amplitude, interval, period and seed; maximum 10,000 samples per profile.');
 if(spec.octaves!==undefined&&(!Number.isInteger(spec.octaves)||spec.octaves<2||spec.octaves>16))throw Error('Choose 2–16 octaves.');
 const event=schedule(r,defs,key,1,start,end,'absolute');event.profile=spec;return event;
}
function applyBoundary(plan){for(const [e,u] of plan.updates)Object.assign(e,u);}
function crossings(E,r,after=-Infinity,limit=500000,stopAt=r.end,release=false){
 const out=[],segs=r.segments;
 for(let i=0;i<segs.length&&out.length<limit;i++){
  const seg=segs[i],stop=Math.min(stopAt,i+1<segs.length?segs[i+1].t:r.end);
  if(stop<after||stop<seg.t)continue;
  const a=E.crossings(seg,stop,after,limit-out.length);
  if(i>0&&a.length&&/^(?:amp =|Nominal settings restored|Configuration loaded)/i.test(seg.event)){
   const first=E.crossings(seg,stop,-Infinity,1)[0];if(first&&Math.abs(first.t-a[0].t)<1e-8)a[0].discontinuity=true;
  }
  if(release)E.release(seg);
  for(const z of a){if(out.length&&z.t<=out.at(-1).t+1e-8)continue;
   let j=i;while(j+1<segs.length&&segs[j+1].t<=z.t+1e-10)j++;
   const p=segs[j].p;out.push({...z,pressure:p.pressure,temperature:p.temperature,humidity:p.humidity,gravity:p.gravity??9.80665});
  }
 }
 return out;
}
function rangeBeats(E,r,a,b,cap=500000,release=false){
 // Locate the last BDC strictly before the interval, even across a parameter boundary.
 let previous=null;
 for(let i=r.segments.length-1;i>=0;i--){const seg=r.segments[i],stop=Math.min(a,i+1<r.segments.length?r.segments[i+1].t:r.end);
  if(stop<seg.t)continue;const z=E.precedingCrossing(seg,stop);
  if(z){previous=z;break;}
 }
 const records=crossings(E,r,previous?previous.t-1e-7:a-1e-7,cap+2,b,release);
 if(records.length>=cap+2)throw Error('Too many MicroSet beats in selected interval; choose a shorter time range.');
 return appendBeats(records).rows.filter(z=>z.t>=a-1e-9&&z.t<=b+1e-9);
}
function appendBeats(records,previous=null,gap=0){
 const rows=[];
 for(const q of records){
  if(!Number.isFinite(q.t)||![1,-1].includes(q.dir)||(previous&&q.t<=previous.t+1e-8))continue;
  if(previous){const dt=(q.t+(q.jitter??0))-(previous.t+(previous.jitter??0));if(q.dir!==previous.dir&&dt>1e-8&&!q.discontinuity)rows.push({...q,trueAmp:q.amp,amp:Number.isFinite(q.amp)?Math.max(0,q.amp+(q.ampNoise??0)):q.amp,dt,gap});else gap++;}
  previous=q;
 }
 return {rows,last:previous,gap};
}
function groupedBeats(raw,n){
 // MicroSet pre-averaging: independent groups of N consecutive measured beats.
 // Sensor values and timestamp are the sample at the last beat of each group.
 n=Math.max(1,Math.min(1000,Math.floor(n)||1));const out=[];let count=0,sum=0,group=null;
 for(const b of raw){if(b.gap!==group){count=0;sum=0;group=b.gap;}sum+=b.dt;count++;
  if(count===n){out.push({...b,dt:sum/n,beats:n});count=0;sum=0;}
 }return out;
}
function timestamp(epoch,t){return new Date(epoch+t*1000);}
function csv(raw,epoch,n=1){
 const rows=groupedBeats(raw,n);
 return ['timestamp_utc,simulated_time_s,seconds_per_beat,bps,amplitude_deg,pressure_hPa,temperature_C,humidity_pct,gravity_m_s2,beats_averaged,direction,continuity_group,detector_jitter_us',...rows.map(b=>[timestamp(epoch,b.t).toISOString(),b.t.toFixed(9),b.dt.toFixed(12),(1/b.dt).toFixed(12),Number.isFinite(b.amp)?b.amp.toFixed(8):'',b.pressure.toPrecision(12),b.temperature.toPrecision(12),b.humidity.toPrecision(12),b.gravity.toPrecision(12),b.beats,b.dir,b.gap,((b.jitter??0)*1e6).toPrecision(9)].join(','))].join('\r\n')+'\r\n';
}
function mst(raw,epoch,n=1){
 // Format 1007, based on a genuine MicroSet data file. Timing is seconds per
 // beat; local clock times, degree amplitude, inHg, °F, % RH, auxiliary (0).
 const rows=groupedBeats(raw,n);
 if(!rows.length)throw Error('Not enough complete beats for this export average.');
 const first=timestamp(epoch,rows[0].t),date=[String(first.getMonth()+1).padStart(2,'0'),String(first.getDate()).padStart(2,'0'),first.getFullYear()].join('-');
 const mean=rows.reduce((sum,b)=>sum+b.dt,0)/rows.length,maxDeviation=rows.reduce((a,b)=>Math.max(a,Math.abs(b.dt-mean)),0);
 const scale=(fn,minimum)=>{let lo=Infinity,hi=-Infinity;for(const b of rows){const v=fn(b);lo=Math.min(lo,v);hi=Math.max(hi,v);}return ((lo+hi)/2).toPrecision(9)+'\t'+Math.max(minimum,(hi-lo)*.55).toPrecision(8);};
 const header=['1007',mean.toFixed(12)+'\t'+Math.max(.000001,maxDeviation*1.1).toPrecision(8),' 0\t 1',' 1\t 2',' 1\t'+date,' 0\t '+date,scale(b=>b.temperature*1.8+32,.1),' 2\t 0',scale(b=>b.pressure/33.8638866667,.001),' 2\t 1',scale(b=>b.humidity,.1),' 2\t 1',scale(b=>Number.isFinite(b.amp)?b.amp:0,.01),' 2\t 1',' 0.0\t .000625',' 2\t 1',' 8454016\t 33023',' 49152\t 16711935',' 16776960\t 0',' 0\t 0','A\tB','C\tD','E\tF'];
 const line=b=>{const d=timestamp(epoch,b.t),h=d.getHours(),time=(h%12||12)+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0')+' '+(h<12?'AM':'PM');
  return [' '+b.dt.toFixed(12),time,Number.isFinite(b.amp)?b.amp.toFixed(6):'0.000000',(b.pressure/33.8638866667).toFixed(6),(b.temperature*1.8+32).toFixed(6),b.humidity.toFixed(6),'0.000000000'].join('\t');};
 return [...header,...rows.map(line)].join('\r\n')+'\r\n';
}
root.VFExperiment={scheduleProfile,isParameter,normalGravity,perturbedValue,schedule,nextBoundary,boundary,applyBoundary,crossings,rangeBeats,appendBeats,groupedBeats,csv,mst};
})(typeof window!=='undefined'?window:globalThis);

