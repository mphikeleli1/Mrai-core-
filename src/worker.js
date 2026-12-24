import {createGreenApiCoreComposition} from "./core/green-api-composition.js";

function configured(env){
 return !!(env?.MRAI_DB&&typeof env.MRAI_DB.prepare==="function"&&typeof env.MRAI_DB.batch==="function"&&
  env.AI&&typeof env.AI.run==="function"&&
  typeof env.MRAI_INTERPRETER_MODEL==="string"&&env.MRAI_INTERPRETER_MODEL.length>0&&
  typeof env.GREEN_API_WEBHOOK_TOKEN==="string"&&
  typeof env.GREEN_API_INSTANCE_ID==="string"&&
  typeof env.MRAI_SUBJECT_HASH_KEY==="string"&&
  typeof env.MRAI_PROOF_SIGNING_KEY==="string"&&
  typeof env.MRAI_ARTIFACT_KEY_HEX==="string");
}

/**
 * Green API ingress is connected to the shared Core. Missing runtime ports or
 * secrets fail closed; the Worker never accepts messages on a partial setup.
 */
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname!=="/api/v25/webhook/greenapi")return new Response("mrAI Core is not configured",{status:503,headers:{"content-type":"text/plain; charset=utf-8"}});
  if(!configured(env))return new Response("mrAI Core runtime is not fully configured",{status:503});
  try{
   const composition=createGreenApiCoreComposition({
    db:env.MRAI_DB,
    webhookToken:env.GREEN_API_WEBHOOK_TOKEN,
    instanceId:env.GREEN_API_INSTANCE_ID,
    subjectHashKey:env.MRAI_SUBJECT_HASH_KEY,
    proofSigningKey:env.MRAI_PROOF_SIGNING_KEY,
    artifactKeyHex:env.MRAI_ARTIFACT_KEY_HEX,
    ai:env.AI,
    interpreterModel:env.MRAI_INTERPRETER_MODEL,
    clock:{now:()=>new Date().toISOString()}
   });
   return await composition.router.fetch(request);
  }catch{return new Response("mrAI Core runtime is temporarily unavailable",{status:503});}
 }
};
