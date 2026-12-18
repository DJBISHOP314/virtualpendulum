// All monetary values are integer nanodollars ($1 = 1e9).
// Conservative GPT-4o-mini standard (uncached) prices: $0.15/$0.60 per 1M tokens.
// A request reserves the entire documented 128k context plus capped output.
export const DOLLAR = 1_000_000_000;
export const USER_LIMIT = 10 * DOLLAR;
export const MAX_OUTPUT = 1800;
export const INPUT_PRICE = 150, OUTPUT_PRICE = 600;
export const RESERVATION = 128000 * INPUT_PRICE + MAX_OUTPUT * OUTPUT_PRICE;
export const MODEL = 'gpt-4o-mini';
export const monthOf = (now = Date.now()) => new Date(now).toISOString().slice(0,7);
export const totalLimit = env => {
 const value = env.VF_MONTHLY_TOTAL_DOLLARS === undefined ? 100 : Number(env.VF_MONTHLY_TOTAL_DOLLARS);
 if (!Number.isSafeInteger(value) || value < 10 || value > 10000) throw new Error('Invalid aggregate budget');
 return value * DOLLAR;
};
export function usageCost(usage) {
 const i=usage?.input_tokens, o=usage?.output_tokens;
 if (!Number.isSafeInteger(i)||!Number.isSafeInteger(o)||i<0||o<0||i>128000||o>MAX_OUTPUT) return null;
 return i*INPUT_PRICE+o*OUTPUT_PRICE;
}
export const fresh = () => ({spent:0,reserved:0,uncertain:0,requests:0,completed:0});
export const publicUsage = (u,cap) => ({...u,cap,available:Math.max(0,cap-u.spent-u.reserved-u.uncertain)});
const usageKey = (id,month) => 'usage:'+id+':'+month;
const keyName = name => name.trim().normalize('NFKC').toLowerCase();
export async function digest(token) {
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
export function makeToken() {
 return 'vpl_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
}
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
// Durable Object is reachable only through its private binding. Every authorization,
// reservation, settlement and revocation is committed in one storage transaction.
export class UsageLedger {
 constructor(ctx,env){this.storage=ctx.storage;this.env=env;}
 async fetch(req){
  try {
   const path=new URL(req.url).pathname, payload=await req.json();
   const now=Date.now(),month=monthOf(now), cap=totalLimit(this.env);
   if(path==='/create'||path==='/rotate'){
    const token=makeToken(),hash=await digest(token);
    return await this.storage.transaction(async tx=>{
     const users=await tx.get('users')||{};
     if(path==='/create'){
      const name=typeof payload.name==='string'?payload.name.trim().normalize('NFKC'):'';
      if(!name||name.length>120)return json({error:'Enter a name (1–120 characters).'},400);
      if(Object.values(users).some(u=>keyName(u.name)===keyName(name)))return json({error:'That name already exists. Rotate its access code instead.'},409);
      if(Object.keys(users).length>=200)return json({error:'Pilot account limit reached.'},409);
      const id=crypto.randomUUID(); users[id]={id,name,hash,active:true,createdAt:now};
      await tx.put('users',users);await tx.put('token:'+hash,id);
      return json({id,name,token});
     }
     const u=Object.hasOwn(users,payload.id)?users[payload.id]:null;
     if(!u)return json({error:'Unknown user'},404);
     await tx.delete('token:'+u.hash);u.hash=hash;u.active=true;
     await tx.put('users',users);await tx.put('token:'+hash,u.id);
     return json({id:u.id,name:u.name,token});
    });
   }
   return await this.storage.transaction(async tx=>{
    const users=await tx.get('users')||{};
    if(path==='/revoke'){
     const u=Object.hasOwn(users,payload.id)?users[payload.id]:null;
     if(!u)return json({error:'Unknown user'},404);
     u.active=false;await tx.delete('token:'+u.hash);await tx.put('users',users);
     return json({ok:true});
    }
    if(path==='/list'){
     const result=[];
     for(const u of Object.values(users)){
      const usage=await tx.get(usageKey(u.id,month))||fresh();
      result.push({id:u.id,name:u.name,active:u.active,createdAt:u.createdAt,usage:publicUsage(usage,USER_LIMIT)});
     }
     return json({month,users:result,total:publicUsage(await tx.get(usageKey('total',month))||fresh(),cap),hold:!!(await tx.get('hold'))});
    }
    if(path==='/settle'){
     const key='request:'+payload.id, reservation=await tx.get(key);
     if(!reservation)return json({ok:true,duplicate:true});
     const k=usageKey(reservation.user,reservation.month),g=usageKey('total',reservation.month);
     for(const ukey of [k,g]){
      const u=await tx.get(ukey)||fresh();u.reserved-=RESERVATION;
      if(Number.isSafeInteger(payload.cost)&&payload.cost>=0&&payload.cost<=RESERVATION){u.spent+=payload.cost;u.completed++;}
      else{u.uncertain+=RESERVATION;}
      await tx.put(ukey,u);
     }
     if(payload.invalidUsage===true)await tx.put('hold',true);
     await tx.delete(key);return json({ok:true});
    }
    const hash=payload.hash;
    if(typeof hash!=='string'||!/^[0-9a-f]{64}$/.test(hash))return json({error:'Invalid access code.'},401);
    const id=await tx.get('token:'+hash),user=id&&Object.hasOwn(users,id)?users[id]:null;
    if(!user?.active||user.hash!==hash)return json({error:'Invalid or revoked access code.'},401);
    const key=usageKey(id,month),gkey=usageKey('total',month);
    const u=await tx.get(key)||fresh(),g=await tx.get(gkey)||fresh();
    if(path==='/usage')return json({month,name:user.name,usage:publicUsage(u,USER_LIMIT),hold:!!(await tx.get('hold'))});
    if(path!=='/reserve')return json({error:'Not found'},404);
    if(await tx.get('hold'))return json({error:'AI access paused for administrator review.'},503);
    if(u.spent+u.reserved+u.uncertain+RESERVATION>USER_LIMIT)return json({error:'Your $10 monthly AI allowance has been reached. Standard commands still work.'},429);
    if(g.spent+g.reserved+g.uncertain+RESERVATION>cap)return json({error:'The laboratory monthly AI budget has been reached. Standard commands still work.'},429);
    const minute=Math.floor(now/60000), rate=await tx.get('rate:'+id)||{minute,count:0};
    if(rate.minute!==minute){rate.minute=minute;rate.count=0;}
    if(rate.count>=15)return json({error:'Please wait a minute before another AI request.'},429);
    rate.count++;await tx.put('rate:'+id,rate);
    const requestId=crypto.randomUUID();
    for(const v of [u,g]){v.reserved+=RESERVATION;v.requests++;}
    await tx.put(key,u);await tx.put(gkey,g);await tx.put('request:'+requestId,{user:id,month,createdAt:now});
    return json({requestId,month});
   });
  } catch{return json({error:'Usage ledger unavailable. AI requests have been blocked.'},503);}
 }
}
