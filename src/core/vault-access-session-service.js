const text=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
const iso=v=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function digest(value){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));}
function randomToken(){const bytes=crypto.getRandomValues(new Uint8Array(32));return hex(bytes);}
export function createVaultAccessSessionService({repository,clock=()=>new Date().toISOString(),randomUUID=()=>crypto.randomUUID(),ttlMs=12*60*60*1000}){
 if(!repository||typeof repository.create!=="function"||typeof repository.findByTokenHash!=="function"||typeof repository.revoke!=="function"||typeof repository.revokeDevice!=="function")throw new TypeError("Vault session repository is required");
 if(!Number.isSafeInteger(ttlMs)||ttlMs<5*60*1000||ttlMs>7*24*60*60*1000)throw new TypeError("Vault session lifetime must be between five minutes and seven days");
 async function now(){const value=clock();if(!iso(value))throw new Error("Vault session clock unavailable");return value;}
 return Object.freeze({
  async issue({identityId,deviceId}){
   if(!text(identityId)||!text(deviceId))return{ok:false,code:"VAULT_SESSION_DEVICE_BINDING_REQUIRED"};
   let createdAt;try{createdAt=await now();}catch{return{ok:false,code:"VAULT_SESSION_CLOCK_UNAVAILABLE"};}
   const expiresAt=new Date(Date.parse(createdAt)+ttlMs).toISOString();
   let sessionId,grant;try{sessionId=randomUUID();grant="v1."+randomToken();}catch{return{ok:false,code:"VAULT_SESSION_RANDOMNESS_UNAVAILABLE"};}
   if(!text(sessionId)||!/^v1\\.[a-f0-9]{64}$/.test(grant))return{ok:false,code:"VAULT_SESSION_RANDOMNESS_UNAVAILABLE"};
   try{
    const created=await repository.create({sessionId,identityId,tokenHash:await digest(grant),deviceHash:await digest(deviceId),createdAt,expiresAt});
    if(!created?.ok||!text(created.actorId))return{ok:false,code:"VAULT_SESSION_PERSISTENCE_UNAVAILABLE"};
    return{ok:true,grant,sessionId,actorId:created.actorId,expiresAt};
   }catch{return{ok:false,code:"VAULT_SESSION_PERSISTENCE_UNAVAILABLE"};}
  },
  async verify({actorId,accessGrant,operation,now:requestedNow}){
   if(!text(actorId)||!text(accessGrant)||!["read","write","delete"].includes(operation))return{valid:false};
   let current=requestedNow;try{if(!iso(current))current=await now();}catch{return{valid:false};}
   let row;try{row=await repository.findByTokenHash({tokenHash:await digest(accessGrant)});}catch{return{valid:false};}
   if(!row||row.actorId!==actorId||row.revokedAt||!iso(row.expiresAt)||Date.parse(row.expiresAt)<=Date.parse(current))return{valid:false};
   return{valid:true,actorId:row.actorId,sessionId:row.sessionId,expiresAt:row.expiresAt};
  },
  async revoke({actorId,sessionId,eventId}){
   if(!text(actorId)||!text(sessionId)||!text(eventId))return{ok:false,code:"VAULT_SESSION_REVOCATION_INVALID"};
   try{return await repository.revoke({actorId,sessionId,eventId,revokedAt:await now()})?{ok:true}:{ok:false,code:"VAULT_SESSION_NOT_ACTIVE"};}catch{return{ok:false,code:"VAULT_SESSION_REVOCATION_UNAVAILABLE"};}
  },
  async revokeDevice({identityId,deviceId,eventId}){
   if(!text(identityId)||!text(deviceId)||!text(eventId))return{ok:false,code:"VAULT_DEVICE_REVOCATION_INVALID"};
   try{return{ok:true,revokedCount:await repository.revokeDevice({identityId,deviceHash:await digest(deviceId),eventId,revokedAt:await now()})};}catch{return{ok:false,code:"VAULT_DEVICE_REVOCATION_UNAVAILABLE"};}
  }
 });
}
