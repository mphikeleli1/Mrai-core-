function fromHex(value){if(typeof value!=="string"||!/^[a-f0-9]{64}$/i.test(value))throw new TypeError("Artifact key must be 32-byte hex");return Uint8Array.from(value.match(/.{2}/g),x=>parseInt(x,16));}
function toHex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha256(bytes){return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));}
function aad(context){
 if(!context||typeof context!=="object"||typeof context.ownerId!=="string"||!context.ownerId.trim()||typeof context.eventId!=="string"||!context.eventId.trim()||typeof context.purpose!=="string"||!context.purpose.trim()||(context.messageId!==undefined&&(typeof context.messageId!=="string"||!context.messageId.trim())))throw new TypeError("Artifact owner, event and purpose context are required");
 return new TextEncoder().encode(JSON.stringify({ownerId:context.ownerId,eventId:context.eventId,purpose:context.purpose,messageId:context.messageId??null}));
}
export function createAesGcmArtifactSealer({keyHex}){
 const raw=fromHex(keyHex);
 let keyPromise;
 const key=()=>keyPromise??=(crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]));
 return Object.freeze({
  async seal(value,context){
   const additionalData=aad(context);
   const plaintext=new TextEncoder().encode(JSON.stringify(value));
   const nonce=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData},await key(),plaintext));
   const ciphertext=new Uint8Array(nonce.length+encrypted.length);ciphertext.set(nonce);ciphertext.set(encrypted,nonce.length);
   return {ciphertext,hash:"sha256:"+await sha256(plaintext)};
  },
  async open({ciphertext,hash},context){
   const additionalData=aad(context);
   if(!(ciphertext instanceof Uint8Array)||ciphertext.length<29||typeof hash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(hash))throw new TypeError("Invalid sealed artifact");
   const nonce=ciphertext.slice(0,12),encrypted=ciphertext.slice(12);
   const plaintext=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:nonce,additionalData},await key(),encrypted));
   if("sha256:"+await sha256(plaintext)!==hash)throw new Error("Artifact integrity check failed");
   return JSON.parse(new TextDecoder().decode(plaintext));
  }
 });
}
