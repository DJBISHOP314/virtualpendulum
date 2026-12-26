/* Run with node test-vf.cjs. Integration checks in a minimal DOM harness;
   these exercise the actual page script, not a reimplementation. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
const html=read('index.html'),elements=new Map();
class El {
 constructor(id='',tag='div'){this.id=id;this.tagName=tag;this.type='';this.value='';this.checked=false;this.options=[];this.children=[];this.style={};this.dataset={};this.classList={toggle(){},remove(){},add(){},contains(){return false;}};}
 add(o){this.options.push(o);if(!this.value)this.value=o.value;}
 append(...a){this.children.push(...a);} prepend(...a){this.children.unshift(...a);}
 replaceChildren(){this.options=[];this.children=[];}
 setAttribute(k,v){this[k]=v;}
 getBoundingClientRect(){return {width:0,height:0};}
 click(){this.onclick?.({target:this});}
 set innerHTML(v){parse(v);this._html=v;}
 get innerHTML(){return this._html;}
}
function get(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);}
function parse(source){
 for(const m of source.matchAll(/<(\w+)\b([^>]*?\bid="([^"]+)"[^>]*)>/g)){
  const [_,tag,attr,id]=m,e=get(id);e.tagName=tag;e.type=attr.match(/\btype="([^"]+)"/)?.[1]||'';e.value=attr.match(/\bvalue="([^"]*)"/)?.[1]||'';e.checked=/\bchecked\b/.test(attr);
  if(tag==='select'){const i=m.index+m[0].length,end=source.indexOf('</select>',i);const opts=[...source.slice(i,end).matchAll(/<option\b([^>]*)>(.*?)<\/option>/g)];for(const o of opts){let val=o[1].match(/\bvalue="([^"]+)"/)?.[1]||o[2];e.options.push({value:val});if(!e.value||/\bselected\b/.test(o[1]))e.value=val;}}
 }
}
parse(html);
const doc={getElementById:get,createElement:(tag)=>new El('',tag),createTextNode:t=>t,body:new El('body'),head:new El('head'),querySelector:()=>new El(),querySelectorAll:()=>[],addEventListener(){}};
const ctx=vm.createContext({console,document:doc,performance,Date,Math,Number,URLSearchParams,location:{search:'?selftest=1'},requestAnimationFrame(){},setTimeout,clearTimeout,Option:function(label,value){this.label=label;this.value=value;},devicePixelRatio:1,Blob,URL});
ctx.window=ctx;ctx.globalThis=ctx;
for(const f of ['noise.js','physics.js','experiment-tools.js'])vm.runInContext(read(f),ctx,{filename:f});
const scripts=[...html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(s=>s.trim());
for(const [i,s] of scripts.entries())vm.runInContext(s,ctx,{filename:'index-script-'+i});
vm.runInContext(read('noise-ui.js'),ctx,{filename:'noise-ui.js'});
const ev=s=>vm.runInContext(s,ctx),j=s=>JSON.parse(ev('JSON.stringify('+s+')'));
assert.match(doc.body.dataset.test,/^PASS/);console.log(doc.body.dataset.test);
const g=j('(()=>{const p={...defaults(),pressure:0,drive:false,compensation:100};return {ratio:VFPhysical.model({...p,gravity:p.gravity*1.01},20).w/VFPhysical.model(p,20).w,equator:VFExperiment.normalGravity(0),pole:VFExperiment.normalGravity(90)}})()');
assert.ok(Math.abs(g.ratio-Math.sqrt(1.01))<1e-12&&g.equator<g.pole);console.log('Gravity:',g);
ev("schedulePerturbation('pressure',1,5.25,10.75);schedulePerturbation('temperature',-5,7.5,13.25);schedulePerturbation('humidity',10,6,12);");
assert.throws(()=>ev("schedulePerturbation('pressure',2,6,7)"),/Overlapping/);
ev('advance(8.25)');
assert.equal(ev('run.end'),8.25);
let p=j('physicalSegment(run,run.end).p');
assert.equal(p.pressure,1013.25*1.01);assert.equal(p.temperature,19);assert.ok(Math.abs(p.humidity-55)<1e-10);
ev('advance(11.75)');assert.equal(ev('run.end'),20);assert.deepEqual(j('run.segments.map(z=>z.t)'),[0,5.25,6,7.5,10.75,12,13.25]);
p=j('physicalSegment(run,run.end).p');assert.equal(p.pressure,1013.25);assert.equal(p.temperature,20);assert.equal(p.humidity,50);
const rows=j('VFExperiment.rangeBeats(VFPhysical,run,0,20)');
console.log('Beats:',rows.length,rows.slice(4,12).map(b=>[b.t,b.amp,b.pressure,b.temperature,b.humidity]));
assert.ok(rows.length>=18&&rows.every(x=>x.amp>0&&x.dt>0));assert.ok(rows.some(b=>b.temperature===19)&&rows.some(b=>b.humidity>50)&&rows.some(b=>b.pressure>1013.25));
assert.ok(rows.some(b=>b.t>13.25&&b.temperature===20&&b.humidity===50&&b.pressure===1013.25));
const range=j('VFExperiment.rangeBeats(VFPhysical,run,8,12)');assert.deepEqual(range.map(b=>b.t),rows.filter(b=>b.t>=8&&b.t<=12).map(b=>b.t));
const csv=ev('VFExperiment.csv(VFExperiment.rangeBeats(VFPhysical,run,0,20),run.createdAt)');assert.match(csv,/timestamp_utc,simulated_time_s,seconds_per_beat,bps,amplitude_deg,pressure_hPa,temperature_C,humidity_pct/);
assert.ok(csv.includes('1023.38250000'));console.log('CSV sample:',csv.split('\r\n').slice(0,2));
const mst=ev('VFExperiment.mst(VFExperiment.rangeBeats(VFPhysical,run,0,20),run.createdAt,2)');assert.ok(mst.startsWith('1007\r\n'));assert.equal(mst.split('\r\n')[23].split('\t').length,7);assert.equal(mst.split('\r\n').length-24,Math.floor(rows.length/2));console.log('MST sample:',mst.split('\r\n')[23]);
const packet=j('VFMicroSetSource(null,null)');assert.equal(packet.crossings.filter(b=>b.t>0).length,rows.length);assert.ok(packet.crossings.some(b=>b.temperature===19));
const snap=j('snapshot()');assert.ok(snap.perturbations.every(z=>z.status==='completed'));
ev("schedulePerturbation('pressure',-2,21,25);advance(1);");assert.ok(ev("run.perturbations.at(-1).status==='active'"));ev("advance(4)");assert.equal(ev('physicalSegment(run,run.end).p.pressure'),1013.25);
assert.equal(ev("vfVoice.localPlan('set gravity to 9.81 meters per second squared')[0].key"),'gravity');console.log(j("vfVoice.localPlan('schedule gravity by -0.1 percent from 30 seconds to 40 seconds')"));
ev("vfVoice.applyPlan(vfVoice.localPlan('set gravity to 9.81'))");assert.equal(ev('physicalSegment(run,run.end).p.gravity'),9.81);
ev("schedulePerturbation('gravity',-.1,30,40);advance(15)");assert.equal(ev('physicalSegment(run,run.end).p.gravity'),9.81);assert.ok(j('run.segments.map(s=>s.t)').includes(30));
console.log('PASS: gravity, timed boundaries, overlapping different parameters, restoration, historical beats, formats, range, popup packets, voice and snapshot.');
// Test actual worker script & historical data reconstruction independent of the live cache.
const workerCtx=vm.createContext({console,performance,Math,Date,self:null});
workerCtx.self=workerCtx;workerCtx.globalThis=workerCtx;
workerCtx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(read(f.split('?')[0]),workerCtx,{filename:f}));
vm.runInContext(read('data-worker.js'),workerCtx,{filename:'data-worker.js'});
let reply;workerCtx.postMessage=x=>reply=x;
workerCtx.onmessage({data:{id:1,jobs:[{run:snap,a:0,b:snap.end,kind:'microset',cap:500000,fields:[]}]}});
assert.ok(!reply.error,reply.error);assert.equal(reply.rows[0].length,rows.length);
assert.ok(reply.rows[0].some(b=>b.temperature===19&&b.pressure>1013.25));
console.log('PASS: worker replay and historical environment export');
const spoken=j("vfVoice.localPlan('decrease temperature by five percent from ten minutes to twenty minutes')");
assert.equal(spoken[0].value,-5);assert.deepEqual(JSON.parse(spoken[0].arg),{start:600,end:1200});
assert.equal(ev("vfVoice.localPlan('export MicroSet data as MST')[0].key"),'microMST');
const compatibility=j("(()=>{const s={...run,segments:run.segments.map(z=>({...z,p:{...z.p}}))};for(const x of s.segments)delete x.p.gravity;return s})()");
ctx.legacy=compatibility;ev("importRun({format:'vf-run-6',run:legacy})");assert.equal(ev("stored.at(-1).segments[0].p.gravity"),9.80665);
console.log('PASS: spoken percent/time commands, MST command, legacy run import');

// New release: absolute steps from zero, sampled profiles, clock error and energy.
ev("start({...defaults(),pressure:0,drive:false,compensation:100});schedulePerturbation('externalTorque',.01,2,3,'absolute');advance(4)");
assert.equal(ev('physicalSegment(run,2.5).p.externalTorque'),.01);
assert.equal(ev('physicalSegment(run,4).p.externalTorque'),0);
assert.equal(ev("vfVoice.localPlan('increase temperature by one degree from 10 seconds to 20 seconds')[0].key"),'temperature');
assert.equal(ev("JSON.parse(vfVoice.localPlan('increase temperature by one degree from 10 seconds to 20 seconds')[0].arg).mode"),'absolute');
assert.equal(ev("vfVoice.axis('accumulated clock error')"),'clockError');
assert.equal(ev("vfVoice.localPlan('calculate error budget')[0].key"),'budget');
assert.equal(ev("vfVoice.localPlan('run for one week')[0].value"),604800);
const E=workerCtx.VFPhysical,X2=workerCtx.VFExperiment;
const nom=Object.fromEntries(Object.entries(E.defs).map(([k,v])=>[k,v[0]]));nom.drive=true;nom.decay=true;
let profileRun={end:0,perturbations:[]};
X2.scheduleProfile(profileRun,E.defs,'temperature',{type:'sine',amplitude:2,interval:1,period:4,seed:1},0,4);
let pp={...nom},observed=[];
for(let t=0;t<=4;t++){const plan=X2.boundary(profileRun,E.defs,pp,t);pp=plan.p;X2.applyBoundary(plan);observed.push(pp.temperature);}
assert.deepEqual(observed,[20,22,20,18,20]);
const noises=()=>{let rr={end:0,perturbations:[]},p={...nom};X2.scheduleProfile(rr,E.defs,'temperature',{type:'noise',amplitude:1,interval:1,period:4,seed:123},0,4);let a=[];for(let t=0;t<4;t++){let plan=X2.boundary(rr,E.defs,p,t);p=plan.p;X2.applyBoundary(plan);a.push(p.temperature);}return a;};assert.deepEqual(noises(),noises());
console.log('PASS: absolute steps, deterministic profiles, voice axes and tools');
// Native kernel testing avoids VM overhead in the extended convergence run.
require('./physics.js');require('./study.js');const N=global.VFPhysical;
const q={...nom,pressure:0,drive:false,compensation:100,suspensionQ:1e9};
const seg={t:0,p:q,referenceHz:.5,steps:512,rates:{raw:.01,cycle:2,long:60}};
const end=64*N.block(seg),split=32*N.block(seg),all=N.cycles(seg,end),ini=N.initialFrom(seg,split,q,false,true);
const tail={t:split,p:q,referenceHz:.5,steps:512,initial:ini,rates:seg.rates};
const got=N.cycles(tail,end).at(-1),expected=all.at(-1);
assert.ok(Math.abs(got.clockError-expected.clockError)<.001,JSON.stringify({got,expected}));
assert.ok(Math.abs(got.f-expected.f)<1e-9);
const driveSeg={t:0,p:nom,referenceHz:.5,steps:512};
const rec=N.cycles(driveSeg,12*N.block(driveSeg)).at(-1);
assert.ok(rec.driveWork>0&&rec.bobLoss>0&&rec.rodLoss>0&&rec.viscLoss>0);
const sum=rec.bobLoss+rec.rodLoss+rec.accessoryLoss+rec.viscLoss+rec.anelasticLoss;
assert.ok(Math.abs(rec.q-2*Math.PI*rec.energy/sum)/rec.q<1e-10);
const conv=global.VFStudy.convergence(nom);
assert.ok(Math.abs(conv.coarseMsDay)<1&&Math.abs(conv.fineMsDay)<1);
console.log('PASS: clock continuity and Q accounting; convergence',conv);
// Exercise actual dedicated worker, including a completed checkpoint and archive.
const runCtx=vm.createContext({console,performance,Math,Date,self:null});runCtx.self=runCtx;runCtx.globalThis=runCtx;
runCtx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(read(f.split('?')[0]),runCtx,{filename:f}));
vm.runInContext(read('run-worker.js'),runCtx,{filename:'run-worker.js'});
const p0={...nom,pressure:0,humidity:0,drive:false,compensation:100};
let workerRun={id:'long',name:'Worker continuity',end:0,perturbations:[],segments:[{t:0,p:p0,rates:{raw:.01,cycle:2,long:60},phase:0,event:'Run started',referenceHz:.5,steps:512}]};
const target=N.block(workerRun.segments[0])*513;
let lastReply;runCtx.postMessage=m=>{lastReply=m;if(m.replace)workerRun.segments[0]=m.replace;workerRun.segments.push(...m.segments);for(const a of m.archives)workerRun.segments[a.index].longData=a.rows;workerRun.end=m.end;workerRun.perturbations=m.perturbations;};
runCtx.onmessage({data:{run:JSON.parse(JSON.stringify(workerRun)),target}});
assert.equal(lastReply.done,true);assert.ok(!lastReply.error,lastReply.error);assert.equal(workerRun.end,target);assert.ok(workerRun.segments.length>=2);assert.ok(workerRun.segments[0].longData.length>5);
const workerExpected=N.sample({...workerRun.segments[0],longData:undefined},target);
assert.ok(Math.abs(lastReply.measurement.clockError-workerExpected.clockError)<.001);
workerCtx.onmessage({data:{id:2,jobs:[{run:workerRun,a:0,b:workerRun.end,kind:'long',cap:50000,fields:['t','clockError']}]}});
assert.ok(!reply.error,reply.error);assert.ok(reply.rows[0].length>5);
console.log('PASS: long worker, checkpoint, clock error continuity and archived slow stream.');


assert.equal(ev("vfVoice.localPlan('open noise laboratory')[0].key"),'openNoise');
assert.equal(ev("vfVoice.localPlan('calculate Allan deviation')[0].key"),'noiseAnalyze');
ev("vfVoice.applyPlan(vfVoice.localPlan('set noise seed to 123'))");assert.equal(ev("readP().noiseSeed"),123);
ev("vfVoice.applyPlan(vfVoice.localPlan('set torque spectrum to pink'))");assert.equal(ev("readP().torqueKind"),1);
console.log('PASS noise page voice commands and parameter controls');
// Suspension controls and calibration must travel through the same live segments as other edits.
ev("$('defaults').click();");
assert.equal(ev("readP().lossMode"),0);
ev("vfVoice.applyPlan(vfVoice.localPlan('set suspension loss mode to calculated'));vfVoice.applyPlan(vfVoice.localPlan('set material q to 5000'));vfVoice.applyPlan(vfVoice.localPlan('set strip thickness to 0.15 mm'));");
assert.equal(ev('readP().lossMode'),1);assert.equal(ev('readP().suspThickness'),.15);
ev("vfVoice.applyPlan(vfVoice.localPlan('set suspension loss mode to measured'));vfVoice.applyPlan(vfVoice.localPlan('set measured total q to 100000'));vfVoice.applyPlan(vfVoice.localPlan('set reference pressure to 0 torr'));vfVoice.applyPlan(vfVoice.localPlan('set reference humidity to 0 percent'));vfVoice.applyPlan(vfVoice.localPlan('calibrate residual q'));");
assert.equal(ev('readP().lossMode'),2);assert.ok(Math.abs(ev('readP().measuredResidualQ')-100000)<.01);
ev("vfVoice.applyPlan(vfVoice.localPlan('set pressure to 4 torr'));");
assert.ok(Math.abs(ev('readP().measuredResidualQ')-100000)<.01);
assert.ok(ev("validP((()=>{let p=defaults();for(const k of Object.keys(VFPhysical.lossDefaults))delete p[k];return p})())"));
ev("$('measuredTotalQ').value=1000000;$('measuredPressure').value=1013.25;$('calibrateQ').click()");
assert.match(ev("$('lossCalibrationMsg').textContent"),/No positive residual/);
assert.ok(Math.abs(ev('readP().measuredResidualQ')-100000)<.01);
ev("$('defaults').click()");
assert.equal(ev('readP().lossMode'),0);
console.log('PASS suspension modes, voice + units, retained calibration, rejection, legacy defaults and reset.');
