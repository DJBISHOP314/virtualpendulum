/* Virtual Pendulum Laboratory physical pendulum engine, 0.9.2. SI internally.
   Numerical RK4, pulse-edge aligned; cubic Hermite waveform interpolation.
   Model: rigid composite pendulum, uniform bob/rod temperature, approximate
   harmonic unsteady hydrodynamic impedance, molecular transition, finite-Re drag, generalized suspension. */
(function(root){
'use strict';
const N=root.VPLNoise||(typeof require==='function'?(require('./noise.js'),root.VPLNoise):null);
const PI=Math.PI,TAU=2*PI,D=PI/180,G=9.80665;
const bobMaterials=[['Brass',8500,19e-6],['Lead',11340,29e-6],['Tungsten',19300,4.5e-6],['Steel',7850,11.7e-6],['Aluminum',2700,23e-6],['Invar',8050,1.2e-6],['Fused silica',2200,.55e-6],['Copper',8960,16.7e-6]];
const rodMaterials=[['Steel',11.7e-6],['Invar',1.2e-6],['Fused silica',.55e-6],['Brass',19e-6],['Aluminum',23e-6],['Tungsten',4.5e-6],['Carbon fiber (nominal axial)',0]];
const bobShapes=[['Sphere'],['Cylinder, axis along rod'],['Cylinder, axis normal to swing plane'],['Cylinder, axis along motion']];
// Elastic moduli are editable engineering starting values, NOT material-Q data.
const suspensionMaterials=[['Phosphor bronze',110],['Beryllium copper',128],['Spring steel',200],['Fused silica',72],['Custom',110]];
const lossModes=[['Manual'],['Calculated'],['Measured']];
const bendingMethods=[['Uniform strip bending'],['Specified bending stiffness']];
const lossDefaults={
 lossMode:[0,0,2,1,'Suspension loss mode'],
 suspMaterial:[0,0,4,1,'Suspension material'],
 suspYoung:[110,1,500,.01,'Young modulus (GPa)'],
 suspMaterialQ:[5000,10,1e9,'any','Intrinsic material Q (estimate or measured)'],
 suspBendMethod:[0,0,1,1,'Bending energy model'],
 suspLeaves:[2,1,32,1,'Identical strips'],
 suspWidth:[5,.01,200,'any','Strip width (mm)'],
 suspThickness:[.1,.001,10,'any','Strip thickness (mm)'],
 suspActiveLength:[10,.01,500,'any','Active bending length (mm)'],
 suspBendK:[.1,0,1e5,'any','Positive bending-energy stiffness (N·m/rad)'],
 measuredTotalQ:[15000,10,1e12,'any','Measured total Q'],
 measuredPressure:[1013.25,0,1200,'any','Reference pressure (hPa)'],
 measuredTemp:[20,-30,60,'any','Reference temperature (°C)'],
 measuredRH:[50,0,100,'any','Reference humidity (%)'],
 measuredAmp:[2,.01,20,'any','Reference semi-arc (°)'],
 measuredResidualQ:[0,0,1e12,'any','Calibrated residual Q (0 = not calibrated)']
};
const defs={...lossDefaults,
 amp:[2,0,20,.01,'Initial / adjusted amplitude (°)'],
 gravity:[9.80665,9,11,'any','Local gravity (m/s²)'],
 length:[.9936,.05,3,.000001,'Length at 20 °C (m)'],
 pressure:[1013.25,0,1200,'any','Atmospheric pressure (hPa)'],
 temperature:[20,-30,60,.01,'Ambient temperature (°C)'],
 humidity:[50,0,100,.1,'Relative humidity (%)'],
 bobMaterial:[0,0,bobMaterials.length-1,1,'Bob material'],
 bobMass:[.346,.02,20,.001,'Bob mass (kg)'],
 rodMaterial:[0,0,rodMaterials.length-1,1,'Rod material'],
 rodMass:[.266,0,10,.001,'Rod mass (kg; measured)'],
 rodLength:[1.2192,.01,4,.0001,'Total rod length at 20 °C (m)'],
 rodDiameter:[6.35,0,100,.01,'Rod outside diameter at 20 °C (mm)'],
 vgplMode:[0,0,1,1,'Aluminum-bob compensation'],
 vgplRodCTE:[2.2,-20,100,.001,'Invar rod CTE (ppm/°C)'],
 vgplBobCTE:[23.6,-20,100,.001,'Aluminum bob CTE (ppm/°C)'],
 vgplLever:[25,0,300,.001,'Internal nut below bob CG at 20 °C (mm)'],
 vgplTrimMass:[0,0,1,.001,'Brass fine-adjust disk mass (kg; unknown)'],
 vgplTrimDiv:[0,-1200,1200,1,'Fine-adjust disk divisions from reference'],
 vgplTrimPosition:[.3048,0,4,.0001,'Fine disk reference position from pivot (m)'],
 bobShape:[1,0,bobShapes.length-1,1,'Bob geometry / orientation'],
 bobAspect:[3.5,.1,20,.01,'Cylinder length / diameter'],
 addedMass:[100,0,200,1,'Added air mass scale (%)'],
 bobDrag:[100,0,200,1,'Bob drag scale (%)'],
 rodDrag:[100,0,200,1,'Rod drag scale (%)'],
 steadyGas:[100,0,200,1,'Steady viscous drag (%)'],
 unsteadyGas:[100,0,200,1,'Unsteady viscous drag (%)'],
 reactiveGas:[100,0,200,1,'Viscous added inertia (%)'],
 nonlinearGas:[100,0,200,1,'Finite-Re drag correction (%)'],
 molecularGas:[100,0,200,1,'Molecular drag (%)'],
 accessoryDrag:[0,0,10000,.001,'Accessory continuum drag (µN·s/m)'],
 accessoryPosition:[1.1224,0,4,.0001,'Accessory distance from pivot (m)'],
 accessorySize:[10,.01,1000,.01,'Accessory characteristic diameter (mm)'],
 thermalTau:[600,0,864000,1,'Thermal time constant (s)'],
 torquePlus:[0.703163822,0,100,.000001,'Positive impulse torque (mN·m)'],
 torqueMinus:[0.703163822,0,100,.000001,'Negative impulse magnitude (mN·m)'],
 widthPlus:[50,1,250,1,'Positive pulse width (ms)'],
 widthMinus:[50,1,250,1,'Negative pulse width (ms)'],
 offsetPlus:[0,-200,200,.1,'Positive pulse center from BDC (ms)'],
 offsetMinus:[0,-200,200,.1,'Negative pulse center from BDC (ms)'],
 suspensionQ:[100000,10,1e9,1,'Suspension Q (loss only)'],
 compensation:[0,0,100,.1,'Circular-error compensation (%)'],
 k1:[0,-20,20,.000001,'Linear K1 (N·m/rad)'],
 k3:[0,-200,200,.000001,'Cubic K3 (N·m/rad³)'],
 k5:[0,-2000,2000,.000001,'Quintic K5 (N·m/rad⁵)'],
 k7:[0,-20000,20000,.000001,'Seventh-order K7 (N·m/rad⁷)'],
 tc1:[0,-100000,100000,1,'K1 temperature coefficient (ppm/°C)'],
 tc3:[0,-100000,100000,1,'K3 temperature coefficient (ppm/°C)'],
 tc5:[0,-100000,100000,1,'K5 temperature coefficient (ppm/°C)'],
 tc7:[0,-100000,100000,1,'K7 temperature coefficient (ppm/°C)'],
 suspensionTau:[600,0,864000,1,'Suspension thermal time constant (s)'],
 lossAngle:[0,0,.1,.000001,'Anelastic loss factor at 0.5 Hz'],
 relaxationTau:[.318309886,.02,20,.000001,'Anelastic relaxation time (s)'],
 creep:[0,-100000,100000,.001,'Stiffness creep (ppm/day; all K terms)'],
 stretch:[0,-1000,1000,.001,'Suspension elongation rate (µm/day)'],
 externalTorque:[0,-100,100,.000001,'External torque (mN·m)'],
 vibrationTorque:[0,0,100,.000001,'Sinusoidal disturbance amplitude (mN·m)'],
 vibrationFrequency:[1,.001,100,.001,'Disturbance frequency (Hz)'],
 vibrationPhase:[0,-360,360,.1,'Disturbance phase (°)']
};
Object.assign(defs,N.defs);
function atmosphere(p){const T=p.temperature+273.15,pressure=p.pressure*100;
 const sat=611.21*Math.exp((18.678-p.temperature/234.5)*(p.temperature/(257.14+p.temperature)));
 const vapor=Math.min(pressure,sat*p.humidity/100);
 const rho=(pressure-vapor)/(287.058*T)+vapor/(461.495*T),mu=1.716e-5*(T/273.15)**1.5*(273.15+111)/(T+111),Rgas=rho>0?pressure/(rho*T):287.058;return {rho,mu,Rgas,cbar:Math.sqrt(8*Rgas*T/PI)};
}
// Geometry is defined at 20 C; the measured masses are independent inputs.
// A nominal cylinder is solid with volume mass/density; its diameter follows from aspect ratio.
// Rod mass includes the full rod. Rod air displacement and drag exclude the section inside the bob.
function suspensionLoss(p,I,w){
 const mode=p.lossMode??0, manual=p.suspensionQ??100000, materialQ=p.suspMaterialQ??5000;
 let bendK=0, b=I*w/manual, equivalentQ=manual, calibrated=false;
 if(mode===1){
  // For identical uniform-curvature strips, the angular strain energy is
  // (1/2) N E (width * thickness^3 / 12) / activeLength * theta^2.
  // Complex suspensions need their actual positive bending-energy stiffness.
  bendK=(p.suspBendMethod??0)===1?(p.suspBendK??.1):
   (p.suspLeaves??2)*(p.suspYoung??110)*1e9*((p.suspWidth??5)*1e-3)*((p.suspThickness??.1)*1e-3)**3/(12*(p.suspActiveLength??10)*1e-3);
  // Structural loss at the carrier mapped to a narrowband viscous coefficient.
  // Use positive strain energy, never signed NET K1 (which may cancel).
  b=bendK/(w*materialQ); equivalentQ=b>0?I*w/b:Infinity;
 }else if(mode===2&&p.measuredResidualQ>0){
  equivalentQ=p.measuredResidualQ; b=I*w/equivalentQ; calibrated=true;
 }
 return {mode,b,bendK,materialQ,equivalentQ,calibrated,elasticFraction:bendK/(I*w*w)};
}
function model(p,T,Ts=T,creepLog=0,extension=0,frequencyHint=0){
 const [_,density,abMaterial]=bobMaterials[p.bobMaterial],active=p.vgplMode===1,ab=active?(p.vgplBobCTE??23.6)*1e-6:abMaterial,ar=active?(p.vgplRodCTE??2.2)*1e-6:rodMaterials[p.rodMaterial][1],sr=1+ar*(T-20),sb=1+ab*(T-20),lever=active?(p.vgplLever??0)/1000:0,L=(p.length+lever)*sr-lever*sb+extension,M=p.bobMass,V0=M/density,shape=p.bobShape??0,aspect=p.bobAspect??3.5;
 const trimMass=active?(p.vgplTrimMass??0):0,trimL=((p.vgplTrimPosition??.3048)+(p.vgplTrimDiv??0)*.0254/(40*30))*sr+extension;
 const R=(shape===0?Math.cbrt(3*V0/(4*PI)):Math.cbrt(V0/(2*PI*aspect)))*sb,H=shape===0?2*R:2*R*aspect,V=V0*sb**3;
 const endOn=shape===3,axisNormal=shape===2,radial=shape===1?H/2:R,A=shape===0||endOn?PI*R*R:2*R*H;
 const jcm=shape===0?.4*R*R:axisNormal?.5*R*R:(3*R*R+H*H)/12;
 const mr=p.rodMass??0,lr=(p.rodLength??p.length)*sr,d=(p.rodDiameter??0)/1000*sr,area=PI*d*d/4;
 const air=atmosphere(p),rho=air.rho,mu=air.mu;
 const lambda=rho>0?mu/(p.pressure*100)*Math.sqrt(PI*air.Rgas*(p.temperature+273.15)/2):Infinity;
 const airScale=(p.addedMass??0)/100,slipAdd=D=>D>0&&rho>0?1/(1+2*lambda/D):0;
 const cm=shape===0?.5:endOn?8*R/(3*PI*H):1; // ideal sphere / long cylinder / thin disk limit; finite cylinder approximation
 const bobAdded=airScale*cm*rho*V*L*L*slipAdd(2*R);
 const intervals=[],base=extension,tip=lr+extension,left=Math.min(tip,Math.max(base,L-radial)),right=Math.min(tip,Math.max(base,L+radial));
 if(left>base)intervals.push([base,left]);if(tip>right)intervals.push([right,tip]);
 let moment1=0,moment2=0,rodPoints=[];
 // Four-point Gauss-Legendre quadrature on each exposed rod interval.
 for(const [a,b] of intervals){moment1+=(b*b-a*a)/2;moment2+=(b**3-a**3)/3;
  for(const [x,w] of [[-.8611363115940526,.3478548451374538],[-.3399810435848563,.6521451548625461],[.3399810435848563,.6521451548625461],[.8611363115940526,.3478548451374538]])rodPoints.push([(a+b)/2+x*(b-a)/2,w*(b-a)/2]);}
 const rodAdded=airScale*rho*area*moment2*slipAdd(d),Ib=M*(L*L+jcm),Ir=mr*(lr*lr/3+lr*extension+extension*extension+d*d/16),Ibase=Ib+Ir+bobAdded+rodAdded+trimMass*trimL*trimL;
 const firstMoment=M*L+mr*(lr/2+extension)+trimMass*trimL;
 const K=(p.gravity??G)*(firstMoment-rho*(V*L+area*moment1+trimMass/8500*trimL));
 const ks=[1,3,5,7].map(n=>(p['k'+n]??0)*(1+(p['tc'+n]??0)*1e-6*(Ts-20))*Math.exp(creepLog));
 const rt=p.relaxationTau??.318309886,x=PI*rt,dk=(p.lossAngle??0)*Math.abs(ks[0])*(1+x*x)/x,storage=dk*x*x/(1+x*x);
 const stiffness=K+ks[0]+storage;
 // Narrowband impedance evaluated self-consistently at nominal oscillation frequency,
 // or at the explicit frequency in a tuning calculation. No time-domain Basset convolution.
 let w=Math.sqrt(stiffness/Ibase),gas=null,I=Ibase;
 for(let i=0;i<4;i++){gas=gasImpedance(p,{rho,mu,lambda,cbar:air.cbar,R,H,V,A,L,d,lr,shape,endOn,moment2,extension},frequencyHint>0?frequencyHint:w);I=Ibase+gas.reactive;w=Math.sqrt(stiffness/I);}

 if(!(K+ks[0]>0&&I>0&&Number.isFinite(w)&&L>0&&lr+extension>0))throw Error('Unstable suspension or invalid pendulum geometry: net relaxed linear stiffness must be positive.');
 const slip=D=>{if(!rho||D<=0)return 0;const kn=2*lambda/D;return 1/(1+kn*(1.257+.4*Math.exp(-1.1/Math.max(kn,1e-30))))};
 const suspension=suspensionLoss(p,I,w);
 return {L,R,H,V,A,I,K,w,firstMoment,trimL,trimMass,lever,gas,ks,dk,storage,rt,Ts,creepLog,extension,b:suspension.b,suspension,rho,mu,ar,ab,sr,sb,Ib,Ir,bobAdded,rodAdded,rodPoints,d,lr,shape,endOn,slipBob:slip(2*R),slipRod:slip(d),bobDragScale:(p.bobDrag??100)/100,rodDragScale:(p.rodDrag??100)/100};
}
// Linear gas impedance. Sphere: exact harmonic unsteady Stokes in unbounded
// continuum creeping flow. Cylinder bob: volume-equivalent sphere with
// approximate aspect/orientation corrections. Rod: finite-length low-frequency
// logarithmic cylinder impedance, joined to the high-frequency boundary layer.
function gasImpedance(p,m,w){
 const {rho,mu,lambda,cbar,R,H,V,A,L,d,lr,shape,endOn,moment2,extension}=m;
 const result={delta:Infinity,lambda,steadyBob:0,steadyRod:0,unsteadyBob:0,unsteadyRod:0,molecularBob:0,molecularRod:0,accessory:0,reactive:0,reactiveBob:0,reactiveRod:0,bobContinuum:0,rodContinuum:0,nonlinear:(p.nonlinearGas??100)/100};
 if(!(rho>0&&w>0))return result;
 const delta=Math.sqrt(2*mu/(rho*w)),a=Math.cbrt(3*V/(4*PI)),aspect=H/(2*R),s=shape===0?1:Math.max(.65,Math.min(2,Math.pow(aspect, endOn?-.12:.12)));
 const b0=6*PI*mu*a*s,bu=6*PI*mu*a*a/delta*s;
 // Free molecular, low-speed Epstein sphere; projected-area scaling for cylinders.
 const diffuse=1+PI/8,fb=4/3*diffuse*rho*cbar*(shape===0?PI*a*a:A);
 const blend=(continuum,molecular)=>continuum>0&&molecular>0?molecular/(continuum+molecular):0;
 const wb=blend(b0+bu,fb),bm=1-wb,bs=(p.bobDrag??100)/100,rs=(p.rodDrag??100)/100;
 const st=(p.steadyGas??100)/100,un=(p.unsteadyGas??100)/100,mo=(p.molecularGas??100)/100,react=(p.reactiveGas??100)/100;
 // Blend continuum drag with the molecular asymptote via a Knudsen-like
 // resistance crossover; use its continuum weight for reactive impedance.
 // Weight interpolation chosen so full molecular drag is recovered as P→0.
 // Harmonic resistance bridge: C*F/(C+F). Split the same bridged value
 // into regime contributions using an additional smooth regime weight.
 result.delta=delta;result.bobContinuum=wb;
 result.steadyBob=bs*st*wb*wb*b0*L*L;result.unsteadyBob=bs*un*wb*wb*bu*L*L;result.molecularBob=bs*mo*bm*bm*fb*L*L;
 result.reactiveBob=react*wb*bu/w*L*L;
 if(d>0&&lr>0&&moment2>0){
  const r=d/2,log0=Math.max(1,Math.log(2*lr/r)-.5),bSteady=4*PI*mu/log0;
  const logDyn=Math.max(.5,Math.log(2*delta/r)-.5772156649),phi=PI/4,den=logDyn*logDyn+phi*phi;
  const lowReal=4*PI*mu*logDyn/den,lowImag=4*PI*mu*phi/den,high=4*PI*mu*r/delta,t=(r/delta)**2/(1+(r/delta)**2);
  const bdyn=Math.max(bSteady,(1-t)*lowReal+t*high),bExtra=bdyn-bSteady,imag=(1-t)*lowImag+t*high;
  const fm=4/3*diffuse*rho*cbar*d,wr=blend(bdyn,fm),rm=1-wr;
  result.rodContinuum=wr;
  result.steadyRod=rs*st*wr*wr*bSteady*moment2;result.unsteadyRod=rs*un*wr*wr*bExtra*moment2;result.molecularRod=rs*mo*rm*rm*fm*moment2;
  result.reactiveRod=react*wr*imag/w*moment2;
 }
 const ba=(p.accessoryDrag??0)*1e-6,ra=(p.accessoryPosition??1.1224)+extension,da=(p.accessorySize??10)/1000,fa=4/3*diffuse*rho*cbar*PI*da*da/4,wa=blend(ba,fa);
 result.accessory=(st*wa*wa*ba+mo*(1-wa)**2*fa)*ra*ra*(ba>0?1:0);
 result.reactive=result.reactiveBob+result.reactiveRod;
 return result;
}
function cylinderCd(re,aspect){
 if(re<=0)return 0;
 // Engineering approximation: low-Re Oseen form limited by finite aspect ratio,
 // blended into a subcritical cylinder cross-flow fit. Not an unsteady-flow CFD model.
 const low=8*PI/(re*Math.max(.5,Math.min(2.002-Math.log(Math.min(re,1)),Math.log(Math.max(2,2*aspect))+.5)));
 const mid=1.1+10/Math.pow(re,.7),blend=Math.max(0,Math.min(1,Math.log10(re)+1));
 return low*(1-blend)+mid*blend;
}
function sphereCd(re){return re<1000?24/re*(1+.15*re**.687):.44}
function dragTorque(m,v){
 if(!m.rho||v===0)return {bob:0,rod:0,accessory:0,total:0};
 const g=m.gas,u=m.L*v,re=m.rho*2*m.R*Math.abs(u)/m.mu;
 // Finite-Re excess only; do not count steady Stokes drag a second time.
 const cd=m.shape===0?sphereCd(re):m.endOn?Math.max(1.17,sphereCd(re)):cylinderCd(re,m.H/(2*m.R));
 const a=Math.cbrt(3*m.V/(4*PI)),base=6*PI*m.mu*a*(m.shape===0?1:Math.max(.65,Math.min(2,Math.pow(m.H/(2*m.R),m.endOn?-.12:.12))));
 const qBob=Math.max(0,.5*m.rho*cd*m.A*Math.abs(u)-base)*u*m.L*g.bobContinuum*m.bobDragScale*g.nonlinear;
 const bob=(g.steadyBob+g.unsteadyBob+g.molecularBob)*v+qBob;
 let qRod=0;
 if(m.d>0&&m.rodDragScale>0&&g.nonlinear>0){const b0=4*PI*m.mu/Math.max(1,Math.log(4*m.lr/m.d)-.5);for(const [r,w] of m.rodPoints){let z=r*v,re=m.rho*m.d*Math.abs(z)/m.mu;if(re>0)qRod+=Math.max(0,.5*m.rho*cylinderCd(re,m.lr/m.d)*m.d*Math.abs(z)-b0)*z*r*w;}qRod*=g.rodContinuum*m.rodDragScale*g.nonlinear;}
 const rod=(g.steadyRod+g.unsteadyRod+g.molecularRod)*v+qRod,accessory=g.accessory*v;
 return {bob,rod,accessory,total:bob+rod+accessory};
}
function temperature(p,initial,dt){return p.thermalTau===0?p.temperature:p.temperature+(initial-p.temperature)*Math.exp(-dt/p.thermalTau);}
function suspensionTemperature(p,initial,dt){const tau=p.suspensionTau??600;return tau===0?p.temperature:p.temperature+(initial-p.temperature)*Math.exp(-dt/tau);}
function creepState(c,t){return c.creepLog0+(c.p.creep??0)*1e-6*t/86400;}
function extensionState(c,t){return c.extension0+(c.p.stretch??0)*1e-6*t/86400;}
function modelAt(c,t){return model(c.p,temperature(c.p,c.T0,t),suspensionTemperature(c.p,c.Ts0,t),creepState(c,t),extensionState(c,t));}
function config(s){const p=s.p,T0=s.initial?.T??p.temperature,Ts0=s.initial?.Ts??p.temperature,creepLog0=s.initial?.creepLog??0,extension0=s.initial?.extension??0,c={p,T0,Ts0,creepLog0,extension0,origin:s.t,reference:s.referenceHz??.5,legacyClock:s.legacyClock};const nom=modelAt(c,0),block=TAU/nom.w;return {...c,noise:N.configure(p),w:nom.w,constant:(T0===p.temperature||p.thermalTau===0)&&(Ts0===p.temperature||p.suspensionTau===0)&&!p.creep&&!p.stretch?nom:null,block,step:Math.min(block/(s.steps??512),p.vibrationTorque?1/(32*p.vibrationFrequency):Infinity,nom.dk>0?nom.rt/8:Infinity,p.researchBase?.length?p.researchBaseStep/4:Infinity)};}
function copy(x){return {...x,accounts:x.accounts.slice(),windows:x.windows.map(w=>({...w}))};}
function pulse(p,dir,c,beat=0){if(!p.drive)return null;let plus=dir>0,mag=plus?p.torquePlus:p.torqueMinus,width=(plus?p.widthPlus:p.widthMinus)/1000,offset=(plus?p.offsetPlus:p.offsetMinus)/1000;const n=N.impulse(p,beat);mag*=n.scale;offset+=n.dt;return mag?{dir,start:c+offset-width/2,end:c+offset+width/2,torque:dir*mag/1000}:null;}
function initial(s,c){const p=c.p,T=temperature(p,c.T0,0),m=modelAt(c,0),prior=s.initial,theta=prior?.theta??0,v=prior?.v??(Math.sqrt(2*(potential(p,m,p.amp*D)+.5*m.storage*(p.amp*D)**2)/m.I)),ph=((Math.atan2(theta,v/m.w)%TAU)+TAU)%TAU,half=PI/m.w*(1+(1-p.compensation/100)*(Math.hypot(theta,v/m.w)**2)/16),rel=ph/PI,dir=rel<1?-1:1,next=(Math.ceil(rel+1e-10)-rel)*half;
 let x={t:0,theta,v,T,Ts:m.Ts,creepLog:m.creepLog,extension:m.extension,z:prior?.z??(m.dk>0?-v*m.rt/(1+(m.w*m.rt)**2):theta),phase:prior?.phase??ph,half:prior?.pulseState?.half??half,windows:[],lastCross:prior?.pulseState?.lastCross??null,lastPos:prior?.cycleState?.lastPos??null,peak:Math.abs(theta),beatPeak:prior?.beatPeak??Math.abs(theta),loss:0,gasLoss:0,suspLoss:0,energyInt:0,elapsed:0,measurement:null,beats:prior?.beats??0,clockError:prior?.clockError??0,accounts:Array(7).fill(0)};
 if(prior?.cycleState)Object.assign(x,prior.cycleState,{accounts:prior.cycleState.accounts.slice()});
 const previousDir=-dir,previous=pulse(p,previousDir,next-half,x.beats),following=pulse(p,dir,next,x.beats+1);
 if(prior?.pulseState)x.windows=prior.pulseState.windows.map(w=>({...w}));else{if(previous&&previous.end>0)x.windows.push(previous);if(following)x.windows.push(following);}
 // An initial positive BDC at t=0 is a valid start of the first cycle.
 if(!prior&&Math.abs(theta)<1e-13&&v>0){x.lastCross=0;x.lastPos=0;}
 return x;}
function driveAt(x,t){let torque=0;for(const w of x.windows)if(t>=w.start&&t<w.end)torque+=w.torque;return torque;}
function potential(p,m,a){const c=p.compensation/100,a2=a*a;return m.K*((1-c)*2*Math.sin(a/2)**2+c*a2/2)+a2*(m.ks[0]/2+a2*(m.ks[1]/4+a2*(m.ks[2]/6+a2*m.ks[3]/8)));}
function restoringTorque(p,m,a){const c=p.compensation/100,a2=a*a;return m.K*((1-c)*Math.sin(a)+c*a)+a*(m.ks[0]+a2*(m.ks[1]+a2*(m.ks[2]+a2*m.ks[3])));}
function external(p,t){return ((p.externalTorque??0)+(p.vibrationTorque??0)*Math.sin(TAU*(p.vibrationFrequency??1)*t+(p.vibrationPhase??0)*D))/1000;}
// Signed, piecewise-linear torque and recorded horizontal base acceleration.
function researchInterp(rows,x,col,strict=false){
 if(!rows?.length)return 0;
 if(x<rows[0][0]-1e-10||x>rows[rows.length-1][0]+1e-10){if(strict)throw Error('Pendulum exceeded the imported torque curve angle range. Supply a wider curve.');return 0;}
 let l=0,h=rows.length-1;while(h-l>1){let m=(l+h)>>1;if(rows[m][0]<=x)l=m;else h=m;}
 let q=rows[l],r=rows[h],f=Math.max(0,Math.min(1,(x-q[0])/(r[0]-q[0])));return q[col]+f*(r[col]-q[col]);
}
function researchExternal(p,m,t,a,v){let z=0;if(p.researchTorque?.length)z+=researchInterp(p.researchTorque,a/D,a*v>=0?1:2,true)/1000;
 if(p.researchBase?.length)z-=m.firstMoment*researchInterp(p.researchBase,t,1)*Math.cos(a);
 return z;
}
function derivatives(p,m,T,theta,v,z,torque,Idot,ext){
 const parts=dragTorque(m,v),drag=parts.total,delta=theta-z,relax=m.dk>0?delta/m.rt:0,loss=m.b*v*v+drag*v+m.dk*delta*relax;
 return [(torque+ext-restoringTorque(p,m,theta)-m.dk*delta-m.b*v-drag-Idot*v)/m.I,loss,.5*m.I*v*v+potential(p,m,theta)+.5*m.dk*delta*delta,relax,drag*v,m.b*v*v+m.dk*delta*relax,torque*v,ext*v,parts.bob*v,parts.rod*v,parts.accessory*v,m.b*v*v,m.dk*delta*relax];
}
function step(x,h,c,emit,emitCrossing){
 const p=c.p,t=x.t,T=temperature(p,c.T0,t+h/2),m=c.constant??modelAt(c,t+h/2),u=driveAt(x,t+h/2),a=x.theta,v=x.v,z=x.z;
 const nd=N.mechanical(c.noise,m,c.origin+t+h/2),firstMoment=m.firstMoment,ext=(tt,theta,velocity)=>external(p,c.origin+tt)+nd.torque-firstMoment*nd.accel*Math.cos(theta)+((p.researchTorque||p.researchBase)?researchExternal(p,m,c.origin+tt,theta,velocity):0);
 const Idot=c.constant?0:(modelAt(c,t+h/2+.005).I-modelAt(c,t+h/2-.005).I)/.01;
 const k1=derivatives(p,m,T,a,v,z,u,Idot,ext(t,a,v)),v2=v+h*k1[0]/2,k2=derivatives(p,m,T,a+h*v/2,v2,z+h*k1[3]/2,u,Idot,ext(t+h/2,a+h*v/2,v2)),v3=v+h*k2[0]/2,k3=derivatives(p,m,T,a+h*v2/2,v3,z+h*k2[3]/2,u,Idot,ext(t+h/2,a+h*v2/2,v3)),v4=v+h*k3[0],k4=derivatives(p,m,T,a+h*v3,v4,z+h*k3[3],u,Idot,ext(t+h,a+h*v3,v4));
 const b=a+h*(v+2*v2+2*v3+v4)/6,w=v+h*(k1[0]+2*k2[0]+2*k3[0]+k4[0])/6,zz=m.dk>0?z+h*(k1[3]+2*k2[3]+2*k3[3]+k4[3])/6:b;
 const loss=h*(k1[1]+2*k2[1]+2*k3[1]+k4[1])/6,energy=h*(k1[2]+2*k2[2]+2*k3[2]+k4[2])/6;
 const gasLoss=h*(k1[4]+2*k2[4]+2*k3[4]+k4[4])/6,suspLoss=h*(k1[5]+2*k2[5]+2*k3[5]+k4[5])/6;
 const account=Array.from({length:7},(_,i)=>h*(k1[i+6]+2*k2[i+6]+2*k3[i+6]+k4[i+6])/6);
 let phaseDelta=Math.atan2(b,w/m.w)-Math.atan2(a,v/m.w);if(phaseDelta>PI)phaseDelta-=TAU;else if(phaseDelta< -PI)phaseDelta+=TAU;
 let peak=Math.max(Math.abs(a),Math.abs(b));
 if(v*w<0){const f=v/(v-w),f2=f*f,f3=f2*f;peak=Math.max(peak,Math.abs((2*f3-3*f2+1)*a+(f3-2*f2+f)*h*v+(-2*f3+3*f2)*b+(f3-f2)*h*w));}
 let crossing=(a<0&&b>=0)||(a>0&&b<=0);
 if(crossing){
  let lo=0,hi=1;for(let i=0;i<(c.noise.matched||N.mechActive(p)||p.impulseRMS||p.impulseJitter?42:24);i++){let f=(lo+hi)/2,f2=f*f,f3=f2*f,y=(2*f3-3*f2+1)*a+(f3-2*f2+f)*h*v+(-2*f3+3*f2)*b+(f3-f2)*h*w;if((y>=0)===(a>=0))lo=f;else hi=f;}
  const f=(lo+hi)/2,tc=t+h*f,dir=b>=0?1:-1;
  x.beats++;x.clockError=1000*(x.beats/(2*c.reference)-(c.origin+tc));
  if(emitCrossing)emitCrossing({t:tc,dir,amp:Math.max(x.beatPeak,peak)/D,clockError:c.legacyClock?NaN:x.clockError,beat:x.beats,...N.detector(p,x.beats,c.origin+tc)});
  x.beatPeak=Math.abs(b);
  if(x.lastCross!==null&&tc>x.lastCross+1e-6)x.half=tc-x.lastCross;
  x.lastCross=tc;
  // Correct a pulse whose predicted start is still in the future.
  let active=x.windows.find(z=>z.dir===dir&&z.end>tc);
  if(active&&active.start>=t+h){let corrected=pulse(p,dir,tc,x.beats);if(corrected){active.start=Math.max(t+h,corrected.start);active.end=Math.max(active.start,corrected.end);}}
  let next=pulse(p,-dir,tc+x.half,x.beats+1);if(next)x.windows.push(next);
  if(dir>0){
   if(x.lastPos!==null&&tc-x.lastPos>1e-6){let period=tc-x.lastPos,L=x.loss+loss*f,E=x.energyInt+energy*f,elapsed=x.elapsed+h*f;
    const scale=elapsed>0?TAU*E/elapsed:NaN,gl=x.gasLoss+gasLoss*f,sl=x.suspLoss+suspLoss*f;const record={t:tc,f:1/period,amp:Math.max(x.peak,peak)/D,q:L>0?scale/L:NaN,qGas:gl>0?scale/gl:Infinity,qSusp:sl>0?scale/sl:Infinity,clockError:c.legacyClock?NaN:x.clockError,energy:1e6*E/elapsed};
    const a=x.accounts.map((v,i)=>v+account[i]*f);['driveWork','externalWork','bobLoss','rodLoss','accessoryLoss','viscLoss','anelasticLoss'].forEach((k,i)=>record[k]=1e6*a[i]);
    ['qBob','qRod','qAccessory','qVisc','qAnelastic'].forEach((k,i)=>record[k]=a[i+2]>0?scale/a[i+2]:Infinity);
    x.measurement=record;if(emit)emit(record);
   }
   x.lastPos=tc;x.peak=Math.abs(b);x.loss=loss*(1-f);x.gasLoss=gasLoss*(1-f);x.suspLoss=suspLoss*(1-f);x.energyInt=energy*(1-f);x.elapsed=h*(1-f);x.accounts=account.map(a=>a*(1-f));
  }else{x.peak=Math.max(x.peak,peak);x.loss+=loss;x.gasLoss+=gasLoss;x.suspLoss+=suspLoss;x.energyInt+=energy;x.elapsed+=h; x.accounts=x.accounts.map((v,i)=>v+account[i]);}
 }else{x.peak=Math.max(x.peak,peak);x.loss+=loss;x.gasLoss+=gasLoss;x.suspLoss+=suspLoss;x.energyInt+=energy;x.elapsed+=h; x.accounts=x.accounts.map((v,i)=>v+account[i]);}
 if(!crossing)x.beatPeak=Math.max(x.beatPeak,peak);
 x.t=t+h;x.theta=b;x.v=w;x.T=temperature(p,c.T0,x.t);x.Ts=suspensionTemperature(p,c.Ts0,x.t);x.creepLog=creepState(c,x.t);x.extension=extensionState(c,x.t);x.z=zz;x.phase+=phaseDelta;x.windows=x.windows.filter(z=>z.end>x.t+1e-12);
 if(!Number.isFinite(b)||!Number.isFinite(w)||!Number.isFinite(zz)||Math.abs(b)>PI/2)throw Error('Pendulum exceeded the ±90° model range. Reduce impulse magnitude or start a new run.');
}
function integrate(x,end,c,emit,wave,emitCrossing){if(wave)wave.push(copy(x));while(x.t<end-1e-12){
 let h=Math.min(c.step,end-x.t);const ne=N.nextEdge(c.noise,c.origin+x.t)-(c.origin+x.t);if(ne>1e-12&&ne<h)h=ne;for(const w of x.windows)for(const edge of [w.start,w.end])if(edge>x.t+1e-12&&edge<x.t+h)h=edge-x.t;
 step(x,h,c,emit,emitCrossing);if(wave)wave.push(copy(x));
 }return x;}
const caches=new WeakMap();
function cache(s){let c=caches.get(s);if(!c){const cfg=config(s);const first=initial(s,cfg);c={cfg,points:[first],cycles:[],crossings:Math.abs(first.theta)<1e-13&&Math.abs(first.v)>1e-13?[{t:0,dir:Math.sign(first.v),beat:s.initial?.beats??0,...N.detector(s.p,s.initial?.beats??0,s.t)}]:[],waves:new Map()};caches.set(s,c);}return c;}
function ensure(c,k){while(c.points.length<=k){let j=c.points.length-1,x=copy(c.points[j]);integrate(x,(j+1)*c.cfg.block,c.cfg,z=>c.cycles.push(z),null,z=>c.crossings.push(z));c.points.push(x);}}
function getWave(c,k){let w=c.waves.get(k);if(w){c.waves.delete(k);c.waves.set(k,w);return w;}ensure(c,k);w=[];integrate(copy(c.points[k]),(k+1)*c.cfg.block,c.cfg,null,w);c.waves.set(k,w);if(c.waves.size>8)c.waves.delete(c.waves.keys().next().value);return w;}
function before(a,t,key='t'){let l=0,h=a.length;while(l<h){const m=(l+h)>>1;if(a[m][key]<=t+1e-11)l=m+1;else h=m;}return l-1;}
function state(s,t){const c=cache(s),dt=Math.max(0,t-s.t),k=Math.floor(dt/c.cfg.block);ensure(c,k);
 if(Math.abs(dt-k*c.cfg.block)<1e-10)return copy(c.points[k]);
 const wave=getWave(c,k),j=Math.max(0,before(wave,dt)),a=wave[j],b=wave[Math.min(j+1,wave.length-1)],h=b.t-a.t;
 if(!h)return copy(a);let f=Math.max(0,Math.min(1,(dt-a.t)/h)),f2=f*f,f3=f2*f,theta=(2*f3-3*f2+1)*a.theta+(f3-2*f2+f)*h*a.v+(-2*f3+3*f2)*b.theta+(f3-f2)*h*b.v,v=((6*f2-6*f)*a.theta+(-6*f2+6*f)*b.theta)/h+(3*f2-4*f+1)*a.v+(3*f2-2*f)*b.v;
 const crossed=b.lastCross!==a.lastCross&&b.lastCross!==null&&b.lastCross<=dt;const timing=crossed?b:a;
 return {...a,t:dt,theta,v,beats:timing.beats,clockError:timing.clockError,windows:timing.windows,half:timing.half,lastCross:timing.lastCross,beatPeak:crossed?Math.abs(theta):Math.max(a.beatPeak,Math.abs(theta)),T:temperature(c.cfg.p,c.cfg.T0,dt),Ts:suspensionTemperature(c.cfg.p,c.cfg.Ts0,dt),creepLog:creepState(c.cfg,dt),extension:extensionState(c.cfg,dt),z:a.z+f*(b.z-a.z),phase:a.phase+f*(b.phase-a.phase),measurement:b.measurement&&b.measurement.t<=dt?b.measurement:a.measurement};}
function sample(s,t){const x=state(s,t),m=x.measurement,torque=driveAt(x,x.t)*1000,dir=x.v>=0,mm=cache(s).cfg.constant??model(s.p,x.T,x.Ts,x.creepLog,x.extension),a2=x.theta*x.theta;const nd=N.mechanical(cache(s).cfg.noise,mm,t),det=N.detector(s.p,x.beats,t);return{...m,t,measuredAngle:x.theta/D+det.position,noiseTorque:1000*(nd.torque-mm.firstMoment*nd.accel*Math.cos(x.theta)),clockError:s.legacyClock?NaN:x.clockError,external:external(s.p,t)*1000,energy:1e6*(.5*mm.I*x.v*x.v+potential(s.p,mm,x.theta)+.5*mm.dk*(x.theta-x.z)**2),angle:x.theta/D,velocity:x.v/D,torque,amp:m?.amp??NaN,f:m?.f??NaN,q:m?.q??NaN,qGas:m?.qGas??NaN,qSusp:m?.qSusp??NaN,rate:m?86400*(m.f/(s.referenceHz??.5)-1):NaN,phase:x.phase,delay:dir?s.p.offsetPlus:s.p.offsetMinus,temperature:x.T,ambientTemperature:s.p.temperature,pressure:s.p.pressure,humidity:s.p.humidity,gravity:s.p.gravity??G,suspensionTemperature:x.Ts,suspensionTorque:-1000*(x.theta*(mm.ks[0]+a2*(mm.ks[1]+a2*(mm.ks[2]+a2*mm.ks[3])))+mm.dk*(x.theta-x.z)),sense:x.v/D*10};}
function cycles(s,end){const c=cache(s),dt=Math.max(0,end-s.t);ensure(c,Math.ceil(dt/c.cfg.block));return c.cycles.slice(0,before(c.cycles,dt)+1).map(z=>({...z,t:z.t+s.t}));}
// Actual BDC crossings, including both swing directions; no synthetic frequency points.
// Advance checkpoint cache without building an interpolated waveform.
function advanceTo(s,end){const c=cache(s);ensure(c,Math.ceil(Math.max(0,end-s.t)/c.cfg.block));}
function recentCycles(s,end,n){const c=cache(s),dt=Math.max(0,end-s.t);ensure(c,Math.ceil(dt/c.cfg.block));const j=before(c.cycles,dt)+1;return c.cycles.slice(Math.max(0,j-n),j).map(z=>({...z,t:z.t+s.t}));}
// Return already calculated measurements only. Never reconstruct an imported run on the UI thread.
function cachedCycles(s,end){const c=caches.get(s),dt=Math.max(0,end-s.t);if(!c||dt>(c.points.length-1)*c.cfg.block+1e-10)return null;return c.cycles.slice(0,before(c.cycles,dt)+1).map(z=>({...z,t:z.t+s.t}));}
function crossings(s,end,after=-Infinity,limit=50000){
 const c=cache(s),dt=Math.max(0,end-s.t);ensure(c,Math.ceil(dt/c.cfg.block));
 const start=before(c.crossings,after-s.t)+1,stop=Math.min(before(c.crossings,dt)+1,start+limit);
 return c.crossings.slice(start,stop).map(z=>({...z,t:z.t+s.t}));
}
function precedingCrossing(s,t){
 const c=cache(s),dt=Math.max(0,t-s.t);ensure(c,Math.ceil(dt/c.cfg.block));
 const i=before(c.crossings,dt-1e-8);return i>=0?{...c.crossings[i],t:c.crossings[i].t+s.t}:null;
}
function initialFrom(s,t,p,adjust,preserveCycle=false){const c=cache(s),dt=Math.max(0,t-s.t),k=Math.floor(dt/c.cfg.block);ensure(c,k);const x=copy(c.points[k]);integrate(x,dt,c.cfg,null,null,null);if(adjust){const m=model(p,x.T,x.Ts,x.creepLog,x.extension),phase=Math.atan2(x.theta,x.v/m.w),a=p.amp*D;x.theta=a*Math.sin(phase);x.v=Math.sign(Math.cos(phase))*Math.sqrt(Math.max(0,2*(potential(p,m,a)-potential(p,m,x.theta)+.5*m.storage*(a*a-x.theta*x.theta))/m.I));x.z=m.dk>0?(x.theta-x.v*m.rt)/(1+(m.w*m.rt)**2):x.theta;x.beatPeak=Math.abs(x.theta);}const sameDrive=!adjust&&['drive','torquePlus','torqueMinus','widthPlus','widthMinus','offsetPlus','offsetMinus','noiseSeed','impulseRMS','impulseKind','impulseJitter','impulseTimingKind','noiseOctaves','teleDwell'].every(k=>p[k]===s.p[k]);
 const pulseState=sameDrive?{half:x.half,lastCross:x.lastCross===null?null:x.lastCross-x.t,windows:x.windows.filter(w=>w.end>x.t).map(w=>({...w,start:w.start-x.t,end:w.end-x.t}))}:undefined;
 const cycleState=preserveCycle&&!adjust?{lastPos:x.lastPos===null?null:x.lastPos-x.t,peak:x.peak,loss:x.loss,gasLoss:x.gasLoss,suspLoss:x.suspLoss,energyInt:x.energyInt,elapsed:x.elapsed,accounts:x.accounts,measurement:x.measurement?{...x.measurement,t:x.measurement.t-x.t}:null}:undefined;
 return{pulseState,cycleState,beats:x.beats,clockError:x.clockError,beatPeak:Math.max(x.beatPeak??0,Math.abs(x.theta)),theta:x.theta,v:x.v,T:x.T,Ts:x.Ts,z:x.z,creepLog:x.creepLog,extension:x.extension,phase:x.phase};}
// Conservative equilibrium reference period from the energy integral. The
// Maxwell branch is represented by its storage stiffness at the target frequency.
// No damping, drive or evolving creep during this reference measurement.
function referenceFrequency(p,amplitude,target=.5,creepLog=0,extension=0){
 const m=model(p,p.temperature,p.temperature,creepLog,extension,TAU*target),A=amplitude*D,xx=TAU*target*m.rt,storage=m.dk*xx*xx/(1+xx*xx);
 if(A===0)return Math.sqrt((m.K+m.ks[0]+storage)/m.I)/TAU;
 if(!(A>0&&A<=20*D))throw Error('Tuning amplitude must be 0–20 degrees.');
 // Substitute theta=A*sin(u). Evaluate potential difference in factored form.
 // cos(theta)-cos(A)=2*sin((A+theta)/2)*sin((A-theta)/2).
 function gap(a){const a2=a*a,A2=A*A,delta=(A-a)*(A+a),c=p.compensation/100;
 return m.K*((1-c)*2*Math.sin((A+a)/2)*Math.sin((A-a)/2)+c*delta/2)+delta*((m.ks[0]+storage)/2+m.ks[1]*(A2+a2)/4+m.ks[2]*(A2*A2+A2*a2+a2*a2)/6+m.ks[3]*(A2**3+A2*A2*a2+A2*a2*a2+a2**3)/8);}
 // Reject a restoring torque reversal within the chosen swing (unstable/non-monotonic potential).
 for(let j=1;j<=64;j++){let a=A*j/64;if(!(restoringTorque(p,m,a)+storage*a>0))throw Error('Suspension restoring torque reverses within the tuning amplitude.');}
 const N=128,du=PI/(2*N);let sum=0;
 for(let j=0;j<N;j++){let u=(j+.5)*du,a=A*Math.sin(u),v2=2*gap(a)/m.I;if(!(v2>0))throw Error('No stable oscillation at this amplitude.');sum+=A*Math.cos(u)/Math.sqrt(v2);}
 return 1/(4*sum*du);
}
function tuneLength(p,target=.5,amplitude=p.amp,creepLog=0,extension=0){
 if(!(target>0&&Number.isFinite(target)))throw Error('Target frequency must be positive.');
 const lo=defs.length[1],hi=defs.length[2],current=p.length,evalAt=L=>referenceFrequency({...p,length:L},amplitude,target,creepLog,extension)-target;
 // Composite pendula can have two solutions. Search for all brackets and use nearest bob position.
 const probes=[lo,hi,current,...Array.from({length:161},(_,i)=>lo+(hi-lo)*i/160)].sort((a,b)=>a-b),roots=[];let prev=null;
 for(const L of probes){let y;try{y=evalAt(L)}catch{prev=null;continue}if(Math.abs(y)<1e-13)roots.push(L);if(prev&&y*prev.y<0){let a=prev.L,b=L,fa=prev.y;for(let i=0;i<55;i++){let mid=(a+b)/2,fm=evalAt(mid);if(Math.abs(fm)<1e-13){a=b=mid;break;}if(fa*fm<=0)b=mid;else{a=mid;fa=fm;}}roots.push((a+b)/2);}prev={L,y};}
 if(!roots.length)throw Error('Target frequency is not reachable within the 0.05–3 m bob position range for these settings.');
 const length=roots.sort((a,b)=>Math.abs(a-current)-Math.abs(b-current))[0];return {length,delta:length-current,frequency:referenceFrequency({...p,length},amplitude,target,creepLog,extension),target,amplitude,temperature:p.temperature,approximate:(p.lossAngle??0)>0&&p.k1!==0};
}
// VGPL: independently tune bob position and nut lever for equal conservative
// finite-amplitude frequencies at two equilibrium temperatures.
function tuneCompensation(p,target,low,high,amplitude=p.amp){
 if(!(p.vgplMode===1&&target>0&&high>low&&low>=-30&&high<=60))throw Error('Enable compensation and choose valid increasing temperatures and a positive frequency.');
 const q={...p},f=(l,h,T)=>referenceFrequency({...q,length:l,vgplLever:h,temperature:T},amplitude,target);
 let l=tuneLength({...q,temperature:low},target,amplitude).length,h=q.vgplLever;
 // Scale residuals by the temperature difference to keep conditioning reasonable.
 for(let i=0;i<15;i++){
  const a=f(l,h,low)-target,b=(f(l,h,high)-f(l,h,low))/(high-low);
  if(Math.abs(a)<1e-11&&Math.abs(b)<1e-13){
   const m=model({...q,length:l,vgplLever:h},20);
   if(h<0||h>300||l<.05||l>3)throw Error('Compensation solution lies outside allowed geometry. Alter the bob or CTE values.');
   return {length:l,lever:h,fLow:f(l,h,low),fHigh:f(l,h,high),radius:m.R,radial:m.shape===1?m.H/2:m.R};
  }
  const dl=1e-5,dh=.5,al=(f(l+dl,h,low)-f(l-dl,h,low))/(2*dl),ah=(f(l,h+dh,low)-f(l,h-dh,low))/(2*dh);
  const slope=(ll,hh)=>(f(ll,hh,high)-f(ll,hh,low))/(high-low),bl=(slope(l+dl,h)-slope(l-dl,h))/(2*dl),bh=(slope(l,h+dh)-slope(l,h-dh))/(2*dh),det=al*bh-ah*bl;
  if(Math.abs(det)<1e-15)throw Error('No independent two-temperature tuning solution for these parameters.');
  l-=(bh*a-ah*b)/det;h-=(-bl*a+al*b)/det;
  if(!(l>.045&&l<3.1&&Math.abs(h)<1000))throw Error('Compensation solution is outside the modeled geometry.');
 }
 throw Error('Two-temperature calibration did not converge.');
}
// Tune equal positive/negative impulse magnitudes, preserving widths and phase.
// Start each private trial at the requested amplitude and equilibrium temperature;
// evaluate the actual driven peak-amplitude drift after initial pulse transients.
function tuneDrive(p,amplitude=p.amp,creepLog=0,extension=0){
 if(!Number.isFinite(amplitude)||amplitude<.01||amplitude>20)throw Error('Drive tuning amplitude must be 0.01–20 degrees.');
 const q={...p,amp:amplitude,drive:true,creep:0,stretch:0},m=model(q,q.temperature,q.temperature,creepLog,extension);
 const f=referenceFrequency(q,amplitude,m.w/TAU,creepLog,extension),w=TAU*f,A=amplitude*D,period=1/f;
 // Harmonic energy-balance estimate provides a starting bracket.
 let loss=0;const N=256;
 for(let i=0;i<N;i++){let v=A*w*Math.cos(TAU*(i+.5)/N);loss+=(dragTorque(m,v).total*v+m.b*v*v)*period/N;}
 const xx=w*m.rt;loss+=PI*m.dk*A*A*xx/(1+xx*xx);
 const workPerMilli=2*A/1000*(Math.sin(w*q.widthPlus/2000)*Math.cos(w*q.offsetPlus/1000)+Math.sin(w*q.widthMinus/2000)*Math.cos(w*q.offsetMinus/1000));
 if(!(workPerMilli>0))throw Error('These pulse timings do not supply positive net work. Adjust pulse timing or width.');
 const estimate=loss/workPerMilli;
 // Every trial uses the same engine and crossing-based pulse scheduling as a real run.
 const trial=torque=>{
  const seg={t:0,p:{...q,torquePlus:torque,torqueMinus:torque},initial:{T:q.temperature,Ts:q.temperature,creepLog,extension}};
  const z=cycles(seg,8.5*period);
  if(z.length<6)throw Error('Unable to sustain a regular oscillation for this amplitude and timing.');
  const a=z[2],b=z[5];return {drift:(b.amp-a.amp)/3,amp:b.amp,frequency:b.f};
 };
 const tolerance=Math.max(1e-10,amplitude*1e-9);
 let lo=0,l=trial(lo);if(Math.abs(l.drift)<=tolerance)return {torque:0,amplitude,estimatedLoss:loss,estimatedWork:0,drift:l.drift,trialAmplitude:l.amp,frequency:l.frequency};
 let hi=Math.min(100,Math.max(.00000001,estimate*1.35)),h=trial(hi);
 while(h.drift<0&&hi<100){hi=Math.min(100,hi*2);h=trial(hi);}
 if(l.drift>0||h.drift<0)throw Error('No sustaining equal-torque setting found within 0–100 mN·m. Check impulse phase and amplitude.');
 let t=hi,res=h;
 for(let i=0;i<16;i++){
  const sec=lo-l.drift*(hi-lo)/(h.drift-l.drift),mid=sec>lo&&sec<hi?sec:(lo+hi)/2;
  t=mid;res=trial(t);
  if(Math.abs(res.drift)<=tolerance||hi-lo<1e-10)break;
  if(res.drift>0){hi=t;h=res;}else{lo=t;l=res;}
 }
 if(Math.abs(res.drift)>Math.max(tolerance*20,amplitude*1e-6))throw Error('Drive tuning did not converge; try a smaller amplitude or simpler pulse timing.');
 return {torque:t,amplitude,estimatedLoss:loss,estimatedWork:workPerMilli*t,drift:res.drift,trialAmplitude:res.amp,frequency:res.frequency};
}
// Calibrate once, with the same aerodynamic engine and the current geometry.
 // Reference conditions are independent of the live environment. The residual
 // is saved, not recalculated every time the user changes pressure.
function calibrateSuspension(p){
 const ref={...p,...Object.fromEntries(Object.entries(N.defs).map(([k,v])=>[k,v[0]])),
  pressure:p.measuredPressure,temperature:p.measuredTemp,humidity:p.measuredRH,amp:p.measuredAmp,
  drive:false,decay:true,externalTorque:0,vibrationTorque:0,creep:0,stretch:0,lossMode:0,suspensionQ:Infinity};
 if(!Number.isFinite(p.measuredTotalQ)||p.measuredTotalQ<10||!Number.isFinite(ref.amp)||ref.amp<.01)throw Error('Enter a valid measured total Q and reference semi-arc.');
 const m=model(ref,ref.temperature),seg={t:0,p:ref,steps:1024};
 const z=cycles(seg,2.1*TAU/m.w)[0];
 if(!z||!Number.isFinite(z.energy))throw Error('Could not complete a reference oscillation.');
 const gasInv=Number.isFinite(z.qGas)?1/z.qGas:0, anInv=Number.isFinite(z.qAnelastic)?1/z.qAnelastic:0;
 const residualInv=1/p.measuredTotalQ-gasInv-anInv;
 if(!(residualInv>0))throw Error('Measured Q is at or above the modeled gas/anelastic limit. No positive residual loss can be inferred; check the measurement and gas model.');
 const residualQ=1/residualInv;
 if(!(residualQ>=10&&residualQ<=1e12))throw Error('Inferred residual Q is outside the supported range (10 to 1e12); the loss may not be resolved by this measurement.');
 return {residualQ,gasQ:gasInv?1/gasInv:Infinity,anelasticQ:anInv?1/anInv:Infinity,measuredQ:p.measuredTotalQ};
}
function archiveLong(s,end){
 const dt=s.rates?.long;if(!(dt>=60)||end<=s.t)return;
 const rows=[];for(let i=0,t=s.t;t<end-1e-10;i++,t=s.t+i*dt){const z=sample(s,t);rows.push({...z,current:z.torque});}
 s.longData=rows;
}
const vgplNominal={vgplMode:1,bobMaterial:4,bobMass:2.2239999306564093,bobShape:2,bobAspect:.125,rodMaterial:1,rodMass:.2732608117011828,rodDiameter:11.1125,rodLength:.35,length:.2268131492949126,vgplLever:41.32766347236329,torquePlus:.04562754642146669,torqueMinus:.04562754642146669,accessoryPosition:.3048};
root.VFPhysical={vgplNominal,potential,restoringTorque,researchExternal,lossDefaults,lossModes,bendingMethods,suspensionMaterials,calibrateSuspension,suspensionLoss,archiveLong,release:s=>caches.delete(s),advanceTo,recentCycles,cachedCycles,tuneCompensation,tuneDrive,gasImpedance,crossings,precedingCrossing,referenceFrequency,tuneLength,defs,bobMaterials,rodMaterials,bobShapes,atmosphere,model,dragTorque,sample,cycles,initialFrom,state,block:s=>cache(s).cfg.block};
})(typeof window!=='undefined'?window:globalThis);

