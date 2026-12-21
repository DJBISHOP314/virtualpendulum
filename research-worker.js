importScripts('noise.js?v=0.9.2','physics.js?v=0.9.2','research-engine.js?v=0.9.2');
onmessage=e=>{try{const {p,opt}=e.data;const t=performance.now();const rows=VPLResearch[opt.mode](p,opt,x=>postMessage({progress:x}));postMessage({rows,elapsed:(performance.now()-t)/1000});}catch(e){postMessage({error:e.message});}};
