/* Research tools, 0.9.2. SI internally; CSV interfaces document units. */
(function(root){
'use strict';
const F=root.VFPhysical, D=Math.PI/180, PI=Math.PI;
const defaults=()=>({...Object.fromEntries(Object.entries(F.defs).map(([k,v])=>[k,F.vgplNominal[k]??v[0]])),drive:true,decay:true});
function parseCSV(text,type){
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(x=>x.trim()&&!x.trim().startsWith('#'));
 const headers=lines.shift()?.split(',').map(x=>x.trim().replace(/^"|"$/g,''))||[];
 const required={torque:['angle_deg','outbound_mNm','inbound_mNm'],base:['time_s','acceleration_m_s2'],env:['time_s']}[type];
 if(!required.every(k=>headers.includes(k))||new Set(headers).size!==headers.length)throw Error('Required CSV columns: '+required.join(', '));
 const cols=type==='env'?['time_s',...['temperature_C','pressure_hPa','humidity_pct'].filter(x=>headers.includes(x))]:required;
 if(type==='env'&&cols.length<2)throw Error('Supply at least one of temperature_C, pressure_hPa, humidity_pct.');
 if(lines.length<2||lines.length>250000)throw Error('Supply 2–250,000 data rows.');
 const rows=lines.map((line,i)=>{
  const values=line.split(',').map(v=>v.trim().replace(/^"|"$/g,''));
  return cols.map(k=>{let x=values[headers.indexOf(k)];if(x===''||x===undefined||!Number.isFinite(+x))throw Error('Invalid '+k+' on CSV line '+(i+2));return +x;});
 });
 for(let i=1;i<rows.length;i++)if(rows[i][0]<=rows[i-1][0])throw Error('First column must increase strictly.');
 if(type!=='torque'&&rows[0][0]!==0)throw Error('Time must start at 0 seconds.');
 if(type==='torque'&&!(rows[0][0]<0&&rows.at(-1)[0]>0))throw Error('Torque curve must span both signs of angle.');
 if(type==='env')for(const row of rows)for(let j=1;j<cols.length;j++){const [lo,hi]={temperature_C:[-30,60],pressure_hPa:[0,1200],humidity_pct:[0,100]}[cols[j]];if(row[j]<lo||row[j]>hi)throw Error(cols[j]+' outside supported range.');}
 return {cols,rows};
}
const rate=(f,ref)=>86400*(f/ref-1);
function conservative(p,m,A){
 let dt=0,loss=0;
 const A2=A*A,c=p.compensation/100,N=32,du=PI/(2*N);
 for(let j=0;j<N;j++){
  let u=(j+.5)*du,a=A*Math.sin(u),a2=a*a,delta=(A-a)*(A+a);
  let gap=m.K*((1-c)*2*Math.sin((A+a)/2)*Math.sin((A-a)/2)+c*delta/2)+delta*(m.ks[0]/2+m.ks[1]*(A2+a2)/4+m.ks[2]*(A2*A2+A2*a2+a2*a2)/6+m.ks[3]*(A2**3+A2*A2*a2+A2*a2*a2+a2**3)/8);
  if(!(gap>0&&F.restoringTorque(p,m,a)>0))throw Error('Unstable restoring curve.');
  let v=Math.sqrt(2*gap/m.I),dtheta=A*Math.cos(u)*du;
  dt+=dtheta/v;
  loss+=dtheta*(m.b*v+F.dragTorque(m,v).total);
 }
 return {H:2*dt,loss:2*loss};
}
function pulseHalf(p,m,A,H,dir){
 if(!p.drive)return [0,0,0];
 const w=PI/H;let de=0,dt=0,abs=0;
 for(const edge of [0,1]){
  const positive=(edge?-dir:dir)>0, suffix=positive?'Plus':'Minus';
  const center=edge*H+p['offset'+suffix]/1000,width=p['width'+suffix]/1000;
  const a=Math.max(0,center-width/2),b=Math.min(H,center+width/2);
  if(b<=a)continue;
  const tau=(positive?1:-1)*p['torque'+suffix]/1000;
  // First-order energy and BDC phase along an unperturbed sinusoid.
  const work=tau*dir*A*(Math.sin(w*b)-Math.sin(w*a));
  de+=work;abs+=Math.abs(work);
  dt+=tau*dir*(Math.cos(w*a)-Math.cos(w*b))/(m.I*A*w**3);
 }
 return [de,dt,abs];
}
function fast(p,opt,report=()=>{}){
 const unsupported=['lossAngle','creep','stretch','externalTorque','vibrationTorque','brownianGas','brownianSusp','torqueRMS','seismicRMS','magneticRMS','shockTorque','impulseRMS','impulseJitter','detectorJitter','detectorAmplitude','detectorPosition'];
 const bad=unsupported.filter(k=>Math.abs(p[k]||0)>0);
 if(bad.length||opt.torque||opt.base)throw Error('Reduced solver does not support imported torque/seismic or active perturbations: '+bad.join(', ')+'. Use full ODE.');
 if(!(p.amp>=.1&&p.amp<=5))throw Error('Reduced solver requires 0.1–5° amplitude throughout.');
 let A=p.amp*D,t=0,n=0,dir=1,prev=0,model,table,lo,hi,envI=0,lastRefresh=-Infinity,T=p.temperature,Ts=T;
 let outgoing=[],next=0,lastReported=-1,env=opt.env,ref=opt.reference,settings={...p};
 function update(){
  if(env){while(envI+1<env.rows.length&&env.rows[envI+1][0]<=t)envI++;
   for(let j=1;j<env.cols.length;j++)settings[{temperature_C:'temperature',pressure_hPa:'pressure',humidity_pct:'humidity'}[env.cols[j]]]=env.rows[envI][j];}
  const elapsed=Math.max(0,t-lastRefresh),oldAmbient=model?.ambient??settings.temperature;T=p.thermalTau>0&&Number.isFinite(elapsed)?oldAmbient+(T-oldAmbient)*Math.exp(-elapsed/p.thermalTau):settings.temperature;
  Ts=p.suspensionTau>0&&Number.isFinite(elapsed)?oldAmbient+(Ts-oldAmbient)*Math.exp(-elapsed/p.suspensionTau):settings.temperature;
  const changed=!model||T!==model.T||Ts!==model.Ts||settings.pressure!==model.pressure||settings.humidity!==model.humidity||settings.temperature!==model.ambient;
  if(changed){const old=model;model=F.model(settings,T,Ts);Object.assign(model,{T,Ts,pressure:settings.pressure,humidity:settings.humidity,ambient:settings.temperature});
   if(old)A*=Math.sqrt(old.I*old.w/(model.I*model.w));table=null;}
  lastRefresh=t;
 }
 function coefficients(){
  let x=A*A;
  if(!table||x<lo||x>hi){lo=Math.max((.09*D)**2,x*.8);hi=Math.max(x*1.25,lo*1.001);table=Array.from({length:17},(_,i)=>conservative(settings,model,Math.sqrt(lo+(hi-lo)*i/16)));}
  const z=Math.max(0,Math.min(16,(x-lo)/(hi-lo)*16)),i=Math.min(15,Math.floor(z)),f=z-i;
  return {H:table[i].H+(table[i+1].H-table[i].H)*f,loss:table[i].loss+(table[i+1].loss-table[i].loss)*f};
 }
 update();
 while(t<opt.duration){
  if(env&&(t-lastRefresh>=opt.refresh||envI+1<env.rows.length&&env.rows[envI+1][0]<=t))update();
  if(!(A>=.1*D&&A<=5*D))throw Error('Amplitude left 0.1–5° reduced-solver range at '+t.toFixed(1)+' s.');
  const {H,loss}=coefficients(),E=F.potential(settings,model,A),[de,dt,abs]=pulseHalf(settings,model,A,H,dir),q=PI*E/loss;
  if(q<500||abs/E>.01||Math.abs(dt/H)>.001)throw Error('Weak-drive/high-Q approximation failed at '+t.toFixed(1)+' s. Use full ODE.');
  const half=H+dt,period=prev+half;if(t+half>opt.duration)break;t+=half;n++;dir=-dir;prev=half;
  // Update turning energy with linearization of the exact potential (first order).
  A+=(de-loss)/F.restoringTorque(settings,model,A);
  if(n%2===0&&t>=next){let f=1/period;outgoing.push([t,rate(f,ref),f,A/D,1000*(n/(2*ref)-t),settings.pressure,settings.temperature,settings.humidity,q]);next=t+opt.sample;}
  if(n%100000===0&&Math.floor(t/opt.duration*100)!==lastReported){lastReported=Math.floor(t/opt.duration*100);report(Math.min(99,lastReported));}
 }
 return outgoing;
}
function full(p,opt,report=()=>{}){
 if(opt.env)throw Error('For full ODE environmental replay, use the main Experiments & data tab. This research replay requires reduced mode.');
 if(opt.duration>3600)throw Error('Research full ODE is limited to 3600 simulated seconds per run. Use main laboratory for longer ODE runs.');
 if(opt.torque){p.researchTorque=opt.torque.rows;if(opt.replace)p.drive=false;}
 if(opt.base){p.researchBase=opt.base.rows;p.researchBaseStep=opt.base.rows.slice(1).reduce((min,r,i)=>Math.min(min,r[0]-opt.base.rows[i][0]),Infinity);if(p.researchBaseStep<.0005)throw Error('Base sample interval must be at least 0.5 ms; resample with anti-alias filtering.');}
 const s={p,t:0,referenceHz:opt.reference,steps:opt.steps},out=[];let next=0,seen=-1;
 for(let end=Math.min(30,opt.duration);;end=Math.min(end+30,opt.duration)){
  const cycles=F.recentCycles(s,end,Math.ceil(35*F.model(p,p.temperature).w/(2*PI))+3);
  for(const z of cycles)if(z.t>seen+1e-8){seen=z.t;if(z.t>=next){out.push([z.t,rate(z.f,opt.reference),z.f,z.amp,z.clockError,p.pressure,p.temperature,p.humidity,z.q]);next=z.t+opt.sample;}}
  report(100*end/opt.duration);if(end>=opt.duration)break;
 }
 F.release(s);return out;
}
root.VPLResearch={defaults,parseCSV,fast,full};
})(typeof window!=='undefined'?window:globalThis);
