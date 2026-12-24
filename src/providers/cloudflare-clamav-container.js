import {DurableObject} from "cloudflare:workers";
import {createClamAvVpcScanner} from "./clamav-vpc-scanner.js";

const MAX_SCAN_BYTES=10*1024*1024;
const CONTAINER_INSTANCE="standard-1";
const CONTAINER_START_RETRY_MS=1000;
const CONTAINER_START_RETRIES=30;

/**
 * Private Durable Object front door for the ClamAV Container.
 * The only caller should be the Worker's internal scanner binding.
 * No public Worker route is added for this class.
 */
export class MraiClamAvContainer extends DurableObject {
 async fetch(request){
  if(request.method!=="POST"||new URL(request.url).pathname!=="/scan")return new Response("Not found",{status:404});
  const declaredLength=Number(request.headers.get("content-length")??0);
  if(!Number.isSafeInteger(declaredLength)||declaredLength<1||declaredLength>MAX_SCAN_BYTES)return new Response("Invalid scan size",{status:413});
  const contentType=request.headers.get("x-mrai-content-type");
  const fileName=request.headers.get("x-mrai-file-name");
  if(typeof contentType!=="string"||contentType.length>160||typeof fileName!=="string"||fileName.length>255)return new Response("Invalid scan metadata",{status:400});
  const bytes=new Uint8Array(await request.arrayBuffer());
  if(bytes.length<1||bytes.length>MAX_SCAN_BYTES||bytes.length!==declaredLength)return new Response("Invalid scan body",{status:400});
  const container=this.ctx.container;
  if(!container) return new Response("Scanner container unavailable",{status:503});
  try{
   if(!container.running){
    container.start({image:container.images.base,instance:CONTAINER_INSTANCE,enableInternet:true});
   }
   const scanner=createClamAvVpcScanner({socketBinding:container.getTcpPort(3310)});
   let lastError;
   for(let attempt=0;attempt<CONTAINER_START_RETRIES;attempt++){
    try{
     const result=await scanner.scan({bytes,contentType,fileName});
     return Response.json(result,{headers:{"cache-control":"no-store"}});
    }catch(error){
     lastError=error;
     if(attempt<CONTAINER_START_RETRIES-1)await new Promise(resolve=>setTimeout(resolve,CONTAINER_START_RETRY_MS));
    }
   }
   console.error("mrai-clamav-scan-unavailable",String(lastError?.message??"unknown"));
   return new Response("Malware scanner unavailable",{status:503,headers:{"cache-control":"no-store"}});
  }catch(error){
   console.error("mrai-clamav-container-error",String(error?.message??"unknown"));
   return new Response("Malware scanner unavailable",{status:503,headers:{"cache-control":"no-store"}});
  }
 }
}

/** Worker-side adapter. The namespace is private and is not exposed as a route. */
export function createCloudflareContainerMalwareScanner({namespace,clock=()=>new Date().toISOString()}={}){
 if(!namespace||typeof namespace.idFromName!=="function"||typeof namespace.get!=="function")throw new TypeError("Cloudflare ClamAV Durable Object namespace is required");
 const stub=namespace.get(namespace.idFromName("mrai-clamav-private"));
 return Object.freeze({
  async scan({bytes,contentType,fileName}={}){
   if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_SCAN_BYTES||typeof contentType!=="string"||typeof fileName!=="string")throw new TypeError("Invalid file scan request");
   const response=await stub.fetch("https://mrai-clamav.internal/scan",{
    method:"POST",
    headers:{"content-type":"application/octet-stream","content-length":String(bytes.length),"x-mrai-content-type":contentType,"x-mrai-file-name":fileName},
    body:bytes
   });
   if(!response.ok)throw new Error("Cloudflare ClamAV scanner unavailable");
   const result=await response.json();
   if(!result||!['clean','infected'].includes(result.outcome)||typeof result.sha256!=="string"||typeof result.engine!=="string"||typeof result.signatureVersion!=="string"||typeof result.signatureUpdatedAt!=="string"||typeof result.scannedAt!=="string")throw new Error("Cloudflare ClamAV scanner returned an invalid result");
   return {...result,scannedAt:result.scannedAt||clock()};
  }
 });
}
