function fromHex(value){if(typeof value!=="string"||!/^[a-f0-9]{64}$/i.test(value))throw new TypeError("Artifact key must be 32-byte hex");return Uint8Array.from(value.match(/.{2}/g),x=>parseInt(x,16));}
function toHex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha256(bytes){return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));}
export function createAesGcmArtifactSealer({keyHex}){
 const raw=fromHex(keyHex);
 let keyPromise;
 const key=()=>keyPromise??=(crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]));
 return Object.freeze({
  async seal(value){
   const plaintext=new TextEncoder().encode(JSON.stringify(value));
   const nonce=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:new TextEncoder().encode("mrai-core-artifact-v1")},await key(),plaintext));
   const ciphertext=new Uint8Array(nonce.length+encrypted.length);ciphertext.set(nonce);ciphertext.set(encrypted,nonce.length);
   return {ciphertext,hash:"sha256:"+await sha256(plaintext)};
  },
  async open({ciphertext,hash}){
   if(!(ciphertext instanceof Uint8Array)||ciphertext.length<29||typeof hash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(hash))throw new TypeError("Invalid sealed artifact");
   const nonce=ciphertext.slice(0,12),encrypted=ciphertext.slice(12);
   const plaintext=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:nonce,additionalData:new TextEncoder().encode("mrai-core-artifact-v1")},await key(),encrypted));
   if("sha256:"+await sha256(plaintext)!==hash)throw new Error("Artifact integrity check failed");
   return JSON.parse(new TextDecoder().decode(plaintext));
  }
 });
}
