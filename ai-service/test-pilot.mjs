import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{UsageLedger} from './worker.mjs';
import {USER_LIMIT,DOLLAR,RESERVATION,monthOf,digest,usageCost,MODEL} from './ledger.mjs';

// A serial in-memory transaction adapter for unit tests, not a Cloudflare emulator.
class Storage {
 data=new Map(); tail=Promise.resolve();
 transaction(fn){const task=this.tail.then(async()=>{const draft=structuredClone(this.data);const tx={get:async k=>structuredClone(draft.get(k)),put:async(k,v)=>{draft.set(k,structuredClone(v));},delete:async k=>draft.delete(k)};const result=await fn(tx);this.data=draft;return result;});this.tail=task.catch(()=>{});return task;}
}
const adminCode='administrator-'.repeat(6);
const site='https://djbishop314.github.io';
function setup(){
 const storage=new Storage(),env={VF_MONTHLY_TOTAL_DOLLARS:'100',VF_ADMIN_TOKEN:adminCode,OPENAI_API_KEY:'mock-not-a-real-key',VF_LIMIT:{limit:async()=>({success:true})}};
 const ledger=new UsageLedger({storage},env);
 env.VF_LEDGER={idFromName:()=>1,get:()=>({fetch:(u,o)=>ledger.fetch(new Request(u,o))})};
 const admin=(route,body={},auth=adminCode)=>worker.fetch(new Request('https://pilot.example/admin/api/'+route,{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json',Origin:'https://pilot.example'},body:JSON.stringify(body)}),env);
 const request=(code,path='/',payload={request:'complex experiment',context:{}})=>worker.fetch(new Request('https://pilot.example'+path,{method:'POST',headers:{Authorization:'Bearer '+code,'Content-Type':'application/json',Origin:site},body:JSON.stringify(payload)}),env);
 const internal=(route,body)=>ledger.fetch(new Request('https://ledger.internal/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
 const invite=async name=>{const r=await admin('create',{name});assert.equal(r.status,200);return r.json();};
 return {storage,env,admin,request,internal,invite};
}
const usage={input_tokens:4000,output_tokens:300};
const mockResult=()=>Response.json({usage,output:[{content:[{type:'output_text',text:JSON.stringify({actions:[{op:'perturb',key:'temperature',value:1,arg:'{"start":10,"end":20,"mode":"absolute"}'}],message:'Ready'})}]}]});
async function mocked(fn,handler=mockResult){
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/responses');const request=JSON.parse(options.body);assert.equal(request.model,MODEL);assert.equal(request.store,false);assert.equal(request.max_output_tokens,1800);calls++;return handler(url,options);};
 try{await fn(()=>calls);}finally{globalThis.fetch=original;}
}
test('invitation credentials, admin authentication, rotation and revoke',async()=>{
 const x=setup();assert.equal((await x.admin('list',{},'incorrect')).status,401);
 const a=await x.invite('John'),b=await x.invite('Bryan');
 assert.match(a.token,/^vpl_[0-9a-f]{64}$/);assert.notEqual(a.token,b.token);
 assert.equal((await x.admin('create',{name:' john '})).status,409);
 const list=await (await x.admin('list')).json();
 assert.equal(list.users.length,2);assert(!JSON.stringify(list).includes(a.token));assert(!JSON.stringify(list).includes(await digest(a.token)));
 assert(!JSON.stringify([...x.storage.data]).includes(a.token));
 assert.equal((await x.request(a.token,'/usage')).status,200);
 assert.equal((await x.request('wrong-code')).status,401);
 assert.equal((await x.admin('revoke',{id:a.id})).status,200);
 assert.equal((await x.request(a.token,'/usage')).status,401);
 const rotated=await (await x.admin('rotate',{id:a.id})).json();
 assert.equal(rotated.id,a.id);assert.notEqual(rotated.token,a.token);assert.equal((await x.request(rotated.token,'/usage')).status,200);
 assert.equal((await x.request(a.token,'/usage')).status,401);
});
test('token usage accounts separately; no charge for invalid codes, status checks, bad requests or CORS',async()=>mocked(async calls=>{
 const x=setup();const a=await x.invite('Alice'),b=await x.invite('Bob');
 assert.equal(usageCost(usage),780000);
 assert.equal((await x.request(a.token,'/usage')).status,200);
 assert.equal((await x.request('bad')).status,401);assert.equal(calls(),0);
 assert.equal((await x.request(a.token,'/',{request:'',context:{}})).status,400);assert.equal(calls(),0);
 const wrongOrigin=await worker.fetch(new Request('https://pilot.example/',{method:'POST',headers:{Origin:'https://evil.example',Authorization:'Bearer '+a.token},body:'{}'}),x.env);assert.equal(wrongOrigin.status,403);
 const result=await x.request(a.token);assert.equal(result.status,200);assert.equal((await result.json()).actions[0].op,'perturb');assert.equal(calls(),1);
 const au=await (await x.request(a.token,'/usage')).json(),bu=await (await x.request(b.token,'/usage')).json();
 assert.equal(au.usage.spent,780000);assert.equal(au.usage.reserved,0);assert.equal(au.usage.uncertain,0);assert.equal(au.usage.available,USER_LIMIT-780000);
 assert.equal(bu.usage.spent,0);assert.equal(bu.usage.available,USER_LIMIT);
 const r=await (await x.admin('rotate',{id:a.id})).json();assert.equal((await (await x.request(r.token,'/usage')).json()).usage.spent,780000);
}));
test('concurrent reservations cannot overspend individual budget; other invitee unaffected',async()=>{
 const x=setup(),a=await x.invite('Alice'),b=await x.invite('Bob');
 const hash=await digest(a.token),month=monthOf();
 x.storage.data.set('usage:'+a.id+':'+month,{spent:USER_LIMIT-RESERVATION,reserved:0,uncertain:0,requests:100,completed:100});
 const responses=await Promise.all(Array.from({length:10},()=>x.internal('reserve',{hash})));
 assert.equal(responses.filter(r=>r.status===200).length,1);assert.equal(responses.filter(r=>r.status===429).length,9);
 const requestId=(await responses.find(r=>r.ok).json()).requestId;
 assert.equal((await x.internal('reserve',{hash:await digest(b.token)})).status,200);
 await x.internal('settle',{id:requestId,cost:RESERVATION});
 await x.internal('settle',{id:requestId,cost:RESERVATION});
 const d=await (await x.request(a.token,'/usage')).json();assert.equal(d.usage.spent,USER_LIMIT);assert.equal(d.usage.reserved,0);assert.equal(d.usage.available,0);
 assert.equal((await x.request(a.token)).status,429);
});
test('aggregate cap and uncertain usage fail closed',async()=>mocked(async calls=>{
 const x=setup(),a=await x.invite('Alice');
 const r=await x.request(a.token);assert.equal(r.status,502);assert.equal(calls(),1);
 const d=await (await x.request(a.token,'/usage')).json();assert.equal(d.usage.uncertain,RESERVATION);assert.equal(d.usage.spent,0);assert.equal(d.usage.reserved,0);
 x.storage.data.set('usage:total:'+monthOf(),{spent:100*DOLLAR-RESERVATION+1,reserved:0,uncertain:0,requests:9,completed:9});
 assert.equal((await x.request(a.token)).status,429);assert.equal(calls(),1);
},()=>Response.json({error:'provider unavailable'},{status:503})));
test('invalid provider usage places persistent hold; revoked request not dispatched',async()=>mocked(async calls=>{
 const x=setup(),a=await x.invite('Alice'),b=await x.invite('Bob');
 const r=await x.request(a.token);assert.equal(r.status,503);assert.equal(calls(),1);
 assert.equal((await x.request(b.token)).status,503);assert.equal(calls(),1);
 await x.admin('revoke',{id:a.id});assert.equal((await x.request(a.token)).status,401);assert.equal(calls(),1);
 assert.equal((await (await x.admin('list')).json()).hold,true);
},()=>Response.json({usage:{input_tokens:128001,output_tokens:1},output:[]})));
test('previous month does not reduce current allowance; late settlement stays in dispatch month',async()=>{
 const x=setup(),a=await x.invite('Alice');
 const previous='2000-01';
 x.storage.data.set('usage:'+a.id+':'+previous,{spent:USER_LIMIT-RESERVATION,reserved:RESERVATION,uncertain:0,requests:1,completed:0});
 x.storage.data.set('usage:total:'+previous,{spent:USER_LIMIT-RESERVATION,reserved:RESERVATION,uncertain:0,requests:1,completed:0});
 x.storage.data.set('request:old',{user:a.id,month:previous,createdAt:0});
 assert.equal((await (await x.request(a.token,'/usage')).json()).usage.available,USER_LIMIT);
 await x.internal('settle',{id:'old',cost:RESERVATION});
 assert.equal(x.storage.data.get('usage:'+a.id+':'+previous).spent,USER_LIMIT);
 assert.equal((await (await x.request(a.token,'/usage')).json()).usage.available,USER_LIMIT);
});
test('per-user request rate and safe admin HTML',async()=>{
 const x=setup(),a=await x.invite('Alice'),hash=await digest(a.token);
 const results=await Promise.all(Array.from({length:16},()=>x.internal('reserve',{hash})));
 assert.equal(results.filter(r=>r.status===200).length,15);assert.equal(results.filter(r=>r.status===429).length,1);
 const res=await worker.fetch(new Request('https://pilot.example/admin'),x.env);assert.equal(res.status,200);assert(res.headers.get('Content-Security-Policy').includes("frame-ancestors 'none'"));const page=await res.text();assert(page.includes('Administrator access code'));assert(!page.includes(adminCode));assert(!page.includes(x.env.OPENAI_API_KEY));
});
test('one invite and one monthly allowance for all three labs, VTL uses its own mechanical prompt',async()=>mocked(async calls=>{
 const x=setup(),a=await x.invite('Shared tester');
 for(const laboratory of ['VPL','VFL','VTL'])assert.equal((await x.request(a.token,'/interpret',{request:'plan a test',context:{laboratory}})).status,200);
 assert.equal(calls(),3);const u=await (await x.request(a.token,'/usage')).json();
 assert.equal(u.usage.spent,3*usageCost(usage));assert.equal(u.usage.cap,USER_LIMIT);assert.equal(u.usage.available,USER_LIMIT-3*usageCost(usage));
},(_,options)=>{const r=JSON.parse(options.body),lab=JSON.parse(r.input).context.laboratory;if(lab==='VTL'){assert.match(r.instructions,/Virtual Tekippe Laboratory/);assert.match(r.instructions,/doubleWeight/);assert.match(r.instructions,/Torr/);}else assert.match(r.instructions,/Virtual Pendulum Laboratory/);return mockResult();}));
