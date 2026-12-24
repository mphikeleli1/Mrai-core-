function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function statement(db,sql,values){return db.prepare(sql).bind(...values);}
/** Stores provider destinations only as authenticated ciphertext. Provisioning is intentionally not exposed as a public endpoint. */
export function createD1ChannelRouteRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async findActiveRoute({identityId,channel,providerAccountId}){
   if(!valid(identityId)||channel!=="whatsapp"||!valid(providerAccountId))return null;
   const result=await statement(db,"SELECT identity_id,channel,provider_account_id,route_ciphertext,route_hash,route_version FROM channel_routes WHERE identity_id=? AND channel=? AND provider_account_id=? AND revoked_at IS NULL LIMIT 1",[identityId,channel,providerAccountId]).first();
   if(!result)return null;
   if(!(result.route_ciphertext instanceof Uint8Array)||!valid(result.route_hash,128)||!Number.isSafeInteger(result.route_version))throw new Error("Stored recipient route is invalid");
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
  const opened=await artifactSealer.open({ciphertext:row.route_ciphertext,hash:row.route_hash},{ownerId:identityId,eventId:identityId,purpose:"channel_route"});
  const chatId=opened?.chatId;
  if(typeof chatId!=="string"||!/^\d{6,20}@c\.us$/.test(chatId))throw new Error("Decrypted WhatsApp route is invalid");
  return Object.freeze({chatId});
 }});
}
