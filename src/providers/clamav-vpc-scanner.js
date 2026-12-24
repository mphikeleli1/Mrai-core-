const MAX_SCAN_BYTES=10*1024*1024;
const MAX_REPLY_BYTES=4096;
const CHUNK_BYTES=64*1024;
const encoder=new TextEncoder();
const decoder=new TextDecoder();

function hex(bytes){return Array.from(bytes,v=>v.toString(16).padStart(2,"0")).join("");}
async function sha256(bytes){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));}
function frameLength(size){
 return new Uint8Array([(size>>>24)&255,(size>>>16)&255,(size>>>8)&255,size&255]);
}
async function withTimeout(promise,timeoutMs,label){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label)),timeoutMs);})]);}finally{if(timer)clearTimeout(timer);}}
async function readReply(socket,timeoutMs){
 const read=async()=>{
  const reader=socket.readable.getReader();
  const parts=[];let size=0;
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(!(value instanceof Uint8Array))throw new Error("Invalid ClamAV reply");
    size+=value.length;if(size>MAX_REPLY_BYTES)throw new Error("ClamAV reply too large");
    parts.push(value);
   }
  }finally{reader.releaseLock();}
  const joined=new Uint8Array(size);let offset=0;
  for(const part of parts){joined.set(part,offset);offset+=part.length;}
  return decoder.decode(joined).replace(/\0/g,"").trim();
 };
 return withTimeout(read(),timeoutMs,"ClamAV reply timeout");
}
async function command(socketBinding,command,writeBody,timeoutMs){
 const socket=socketBinding.connect("clamav.internal:3310");
 try{
  await withTimeout(socket.opened,timeoutMs,"ClamAV connection timeout");
  const writer=socket.writable.getWriter();
  try{
   await writer.write(encoder.encode("z"+command+"\0"));
   if(writeBody)await writeBody(writer);
  }finally{await withTimeout(writer.close(),timeoutMs,"ClamAV socket write close timeout");writer.releaseLock();}
  return await readReply(socket,timeoutMs);
 }finally{try{socket.close();}catch{}}
}
export function createClamAvVpcScanner({socketBinding,clock=()=>new Date().toISOString(),timeoutMs=12000}={}){
 if(!socketBinding||typeof socketBinding.connect!=="function")throw new TypeError("Private ClamAV VPC TCP service binding is required");
 if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)throw new TypeError("ClamAV timeout must be between 1 and 30 seconds");
 return Object.freeze({
  async scan({bytes,contentType,fileName}={}){
   if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_SCAN_BYTES||typeof contentType!=="string"||typeof fileName!=="string")throw new TypeError("Invalid file scan request");
   const version=await command(socketBinding,"VERSION",null,timeoutMs);
   const match=/^ClamAV\s+([^/]+)\/(\d+)\/(.+)$/i.exec(version);
   if(!match)throw new Error("ClamAV version or signature date unavailable");
   const signatureUpdatedAt=new Date(`${match[3]} UTC`).toISOString();
   const signatureAge=Date.parse(clock())-Date.parse(signatureUpdatedAt);
   if(!Number.isFinite(signatureAge)||signatureAge< -5*60*1000||signatureAge>48*60*60*1000)throw new Error("ClamAV signatures are stale or clock is invalid");
   const reply=await command(socketBinding,"INSTREAM",async writer=>{
    for(let offset=0;offset<bytes.length;offset+=CHUNK_BYTES){
     const chunk=bytes.subarray(offset,Math.min(offset+CHUNK_BYTES,bytes.length));
     await withTimeout(writer.write(frameLength(chunk.length)),timeoutMs,"ClamAV chunk write timeout");
     await withTimeout(writer.write(chunk),timeoutMs,"ClamAV data write timeout");
    }
    await withTimeout(writer.write(frameLength(0)),timeoutMs,"ClamAV stream close timeout");
   },timeoutMs);
   if(/\bFOUND\b/i.test(reply))return{outcome:"infected",engine:"ClamAV "+match[1],signatureVersion:match[2],signatureUpdatedAt,scannedAt:clock(),sha256:await sha256(bytes)};
   if(!/^stream:\s*OK$/i.test(reply))throw new Error("ClamAV returned an ambiguous scan result");
   return{outcome:"clean",engine:"ClamAV "+match[1],signatureVersion:match[2],signatureUpdatedAt,scannedAt:clock(),sha256:await sha256(bytes)};
  }
 });
}
