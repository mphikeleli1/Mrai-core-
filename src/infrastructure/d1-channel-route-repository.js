function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function statement(db,sql,values){return db.prepare(sql).bind(...values);}
async function subjectHash(key,value){
 const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode("whatsapp:"+value)));
 return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
/** Stores provider destinations only as authenticated ciphertext. Provisioning is intentionally not exposed as a public endpoint. */
export function createD1ChannelRouteRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async registerVerifiedRoute({identityId,actorId,subjectHash,channel,providerAccountId,sealedRoute,createdAt,provisioningEventId}){
   if(!valid(identityId)||!valid(actorId)||!valid(subjectHash,128)||channel!=="whatsapp"||!valid(providerAccountId)||!valid(provisioningEventId,512)||!(sealedRoute?.ciphertext instanceof Uint8Array)||!valid(sealedRoute.hash,128)||!valid(createdAt,80)||Number.isNaN(Date.parse(createdAt)))throw new TypeError("Invalid verified channel route");
   const result=await statement(db,"INSERT INTO channel_routes (identity_id,channel,provider_account_id,route_ciphertext,route_hash,route_version,provisioning_event_id,created_at,revoked_at) SELECT ?,?,?, ?,?,1,?, ?,NULL WHERE EXISTS (SELECT 1 FROM channel_identities WHERE identity_id=? AND actor_id=? AND channel=? AND subject_hash=? AND revoked_at IS NULL) ON CONFLICT(identity_id,channel,provider_account_id) DO UPDATE SET route_ciphertext=excluded.route_ciphertext,route_hash=excluded.route_hash,route_version=channel_routes.route_version+1,provisioning_event_id=excluded.provisioning_event_id,created_at=excluded.created_at,revoked_at=NULL WHERE channel_routes.provisioning_event_id<>excluded.provisioning_event_id",[identityId,channel,providerAccountId,sealedRoute.ciphertext,sealedRoute.hash,provisioningEventId,createdAt,identityId,actorId,channel,subjectHash]).run();
   if(result?.success===false||![0,1].includes(result?.meta?.changes))throw new Error("Active identity route write failed or was ambiguous");
   if(result.meta.changes===1)return {outcome:"provisioned"};
   const existing=await statement(db,"SELECT provisioning_event_id FROM channel_routes WHERE identity_id=? AND channel=? AND provider_account_id=?",[identityId,channel,providerAccountId]).first();
   if(existing?.provisioning_event_id===provisioningEventId)return {outcome:"duplicate"};
   throw new Error("Route provisioning conflict");
  },
  async revokeRoute({identityId,channel,providerAccountId,revokedAt}){
   if(!valid(identityId)||channel!=="whatsapp"||!valid(providerAccountId)||!valid(revokedAt,80)||Number.isNaN(Date.parse(revokedAt)))throw new TypeError("Invalid route revocation");
   const result=await statement(db,"UPDATE channel_routes SET revoked_at=? WHERE identity_id=? AND channel=? AND provider_account_id=? AND revoked_at IS NULL",[revokedAt,identityId,channel,providerAccountId]).run();
   if(result?.success===false||!Number.isSafeInteger(result?.meta?.changes))throw new Error("Channel route revocation failed or ambiguous");
   return result.meta.changes===1;
  },
  async findActiveRoute({identityId,channel,providerAccountId}){
   if(!valid(identityId)||channel!=="whatsapp"||!valid(providerAccountId))return null;
   const result=await statement(db,"SELECT r.identity_id,r.channel,r.provider_account_id,r.route_ciphertext,r.route_hash,r.route_version FROM channel_routes r INNER JOIN channel_identities i ON i.identity_id=r.identity_id AND i.revoked_at IS NULL WHERE r.identity_id=? AND r.channel=? AND r.provider_account_id=? AND r.revoked_at IS NULL LIMIT 1",[identityId,channel,providerAccountId]).first();
   if(!result)return null;
   if(result.identity_id!==identityId||result.channel!==channel||result.provider_account_id!==providerAccountId||!(result.route_ciphertext instanceof Uint8Array)||!valid(result.route_hash,128)||!Number.isSafeInteger(result.route_version))throw new Error("Stored recipient route is invalid");
   return result;
  }
 });
}
/** Resolves a provider destination only after D1 identity ownership and AES-GCM context checks. */
export function createEncryptedWhatsAppRecipientResolver({routeRepository,artifactSealer,providerAccountId}){
 if(!routeRepository||typeof routeRepository.findActiveRoute!=="function"||!artifactSealer||typeof artifactSealer.open!=="function"||!valid(providerAccountId))throw new TypeError("Encrypted route resolver dependencies are required");
 return Object.freeze({async resolve({identityId,channel}){
  if(channel!=="whatsapp"||!valid(identityId))return null;
  const row=await routeRepository.findActiveRoute({identityId,channel,providerAccountId});
  if(!row)return null;
  if(row.identity_id!==identityId||row.channel!==channel||row.provider_account_id!==providerAccountId)throw new Error("Recipient route ownership mismatch");
  const opened=await artifactSealer.open({ciphertext:row.route_ciphertext,hash:row.route_hash},{ownerId:identityId,eventId:identityId,purpose:"channel_route"});
  const chatId=opened?.chatId;
  if(typeof chatId!=="string"||!/^\d{6,20}@c\.us$/.test(chatId))throw new Error("Decrypted WhatsApp route is invalid");
  return Object.freeze({chatId});
 }});
}

/** Internal onboarding port: only an already-active identity whose HMAC matches the exact WhatsApp chat may receive a route. */
export function createEncryptedWhatsAppRouteProvisioner({routeRepository,identityRepository,artifactSealer,subjectHashKey,providerAccountId,audit,clock}){
 if(!routeRepository||typeof routeRepository.registerVerifiedRoute!=="function"||typeof identityRepository?.findActiveIdentity!=="function"||typeof artifactSealer?.seal!=="function"||!valid(subjectHashKey,4096)||!valid(providerAccountId)||typeof audit?.record!=="function"||typeof clock?.now!=="function")throw new TypeError("Verified route provisioning dependencies are required");
 return Object.freeze({async provision({identityId,chatId,actorId,provisioningEventId}){
  if(!valid(identityId)||!valid(actorId)||!valid(provisioningEventId,512)||typeof chatId!=="string"||!/^[0-9]{6,20}@c[.]us$/.test(chatId))return {outcome:"rejected",code:"INVALID_VERIFIED_ROUTE"};
  const hash=await subjectHash(subjectHashKey,chatId);
  const identity=await identityRepository.findActiveIdentity({channel:"whatsapp",subjectHash:hash});
  if(!identity||identity.identityId!==identityId||identity.actorId!==actorId)return {outcome:"rejected",code:"IDENTITY_ROUTE_MISMATCH"};
  const sealedRoute=await artifactSealer.seal({chatId},{ownerId:identityId,eventId:identityId,purpose:"channel_route"});
  const createdAt=clock.now();
  await audit.record({kind:"WHATSAPP_ROUTE_PROVISIONING_AUTHORIZED",eventId:provisioningEventId,actorId,identityId,eventType:"identity_route"});
  const saved=await routeRepository.registerVerifiedRoute({identityId,actorId,subjectHash:hash,channel:"whatsapp",providerAccountId,sealedRoute,createdAt,provisioningEventId});
  return saved?.outcome==="duplicate"?{outcome:"already_provisioned"}:{outcome:"provisioned"};
 }});
}

/** Internal, actor-bound route revocation port. Identity revocation also blocks route resolution at query time. */
export function createEncryptedWhatsAppRouteRevoker({routeRepository,identityRepository,providerAccountId,audit,clock}){
 if(typeof routeRepository?.revokeRoute!=="function"||typeof identityRepository?.findActiveIdentity!=="function"||!valid(providerAccountId)||typeof audit?.record!=="function"||typeof clock?.now!=="function")throw new TypeError("Verified route revocation dependencies are required");
 return Object.freeze({async revoke({identityId,actorId,revocationEventId}){
  if(!valid(identityId)||!valid(actorId)||!valid(revocationEventId,512))return {outcome:"rejected",code:"INVALID_ROUTE_REVOCATION"};
  const identity=await identityRepository.findActiveIdentityById?.({identityId});
  if(!identity||identity.identityId!==identityId||identity.actorId!==actorId)return {outcome:"rejected",code:"IDENTITY_ROUTE_MISMATCH"};
  const revokedAt=clock.now();
  await audit.record({kind:"WHATSAPP_ROUTE_REVOCATION_AUTHORIZED",eventId:revocationEventId,actorId,identityId,eventType:"identity_route"});
  const revoked=await routeRepository.revokeRoute({identityId,channel:"whatsapp",providerAccountId,revokedAt});
  return {outcome:revoked?"revoked":"already_inactive"};
 }});
}
