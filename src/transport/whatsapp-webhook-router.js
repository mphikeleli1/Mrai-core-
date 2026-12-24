function valid(v,max=4096){return typeof v==="string"&&v.length>0&&v.length<=max;}
export function createGreenApiWebhookRouter({handler,path="/api/v25/webhook/greenapi"}){
  if(!handler||typeof handler.handle!=="function"||!valid(path,200)||!path.startsWith("/")) throw new TypeError("Green API webhook handler and fixed path are required");
  return Object.freeze({async fetch(request){
    const url=new URL(request.url);if(url.pathname!==path)return new Response("Not found",{status:404});
    if(request.method!=="POST")return new Response("Method not allowed",{status:405,headers:{Allow:"POST"}});
    const length=request.headers.get("content-length");if(length&&(!/^\d+$/.test(length)||Number(length)>1024*1024))return new Response("Payload too large",{status:413});
    let rawBody;try{rawBody=new Uint8Array(await request.arrayBuffer());}catch{return new Response("Invalid request body",{status:400});}
    let result;try{result=await handler.handle({rawBody,authorization:request.headers.get("authorization")});}catch{return new Response("Temporarily unavailable",{status:503});}
    if(result?.outcome==="accepted")return new Response("OK",{status:200});
    if(result?.outcome==="unauthorized")return new Response("Unauthorized",{status:401});
    if(result?.outcome==="rejected")return new Response("Invalid webhook",{status:400});
    // Green API retries non-200 responses; do not acknowledge incoming user work until durably accepted by Core.
    return new Response("Temporarily unavailable",{status:503});
  }});
}
