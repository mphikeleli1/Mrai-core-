import {createClamAvVpcScanner} from "./providers/clamav-vpc-scanner.js";
import {createGreenApiCoreComposition} from "./core/green-api-composition.js";
import {createCloudflareBrowserRunAdapter} from "./core/cloudflare-browser-run-adapter.js";
import {createGovernmentPortalRegistry} from "./core/government-services.js";
import {createRuleBookLoader} from "./core/rule-book-loader.js";

function nonEmpty(value,min=1,max=8192){return typeof value==="string"&&value.length>=min&&value.length<=max&&value.trim().length>0;}
function configured(env){
 return !!(env?.MRAI_DB&&typeof env.MRAI_DB.prepare==="function"&&typeof env.MRAI_DB.batch==="function"&&
  env.AI&&typeof env.AI.run==="function"&&
  nonEmpty(env.MRAI_INTERPRETER_MODEL,1,200)&&
  nonEmpty(env.GREEN_API_WEBHOOK_TOKEN,32,4096)&&
  nonEmpty(env.GREEN_API_INSTANCE_ID,1,200)&&
  nonEmpty(env.GREEN_API_URL,9,2048)&&/^https:\/\//i.test(env.GREEN_API_URL)&&
  nonEmpty(env.GREEN_API_TOKEN,1,8192)&&
  nonEmpty(env.MRAI_SUBJECT_HASH_KEY,32,4096)&&
  nonEmpty(env.MRAI_PROOF_SIGNING_KEY,32,4096)&&
  env.MRAI_SUBJECT_HASH_KEY!==env.MRAI_PROOF_SIGNING_KEY&&
  typeof env.MRAI_ARTIFACT_KEY_HEX==="string"&&/^[a-f0-9]{64}$/i.test(env.MRAI_ARTIFACT_KEY_HEX));
}
async function compose(env){
 const ruleBookConfig=env.MRAI_RULEBOOKS?await createRuleBookLoader({store:env.MRAI_RULEBOOKS}).load():{capabilities:[],domainPacks:[]};
 let browserRunAdapter=null;
 if(env.MRAI_BROWSER){
  const puppeteerModule=await import("@cloudflare/puppeteer");
  browserRunAdapter=createCloudflareBrowserRunAdapter({
   browserBinding:env.MRAI_BROWSER,
   puppeteer:puppeteerModule.default??puppeteerModule,
   portalRegistry:createGovernmentPortalRegistry(),
   fetchImpl:fetch,
   clock:{now:()=>new Date().toISOString()}
  });
 }
 return createGreenApiCoreComposition({
  db:env.MRAI_DB,
  webhookToken:env.GREEN_API_WEBHOOK_TOKEN,
  instanceId:env.GREEN_API_INSTANCE_ID,
  apiUrl:env.GREEN_API_URL,
  apiToken:env.GREEN_API_TOKEN,
  subjectHashKey:env.MRAI_SUBJECT_HASH_KEY,
  proofSigningKey:env.MRAI_PROOF_SIGNING_KEY,
  artifactKeyHex:env.MRAI_ARTIFACT_KEY_HEX,
  vaultBucket:env.MRAI_VAULT_BUCKET??null,
  vaultKeyHex:env.MRAI_VAULT_KEY_HEX??null,
  vaultMalwareScanner:env.MRAI_VAULT_SCANNER?createClamAvVpcScanner({socketBinding:env.MRAI_VAULT_SCANNER}):null,
  browserBinding:env.MRAI_BROWSER??null,\n  puppeteer,
  ai:env.AI,
  interpreterModel:env.MRAI_INTERPRETER_MODEL,
  ruleBookCapabilities:ruleBookConfig.capabilities,
  ruleBooks:ruleBookConfig.domainPacks,
  clock:{now:()=>new Date().toISOString()}
 });
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname!=="/api/v25/webhook/greenapi")return new Response("mrAI Core is not configured",{status:503,headers:{"content-type":"text/plain; charset=utf-8"}});
  if(!configured(env))return new Response("mrAI Core runtime is not fully configured",{status:503});
  try{const composition=await compose(env);return await composition.router.fetch(request);}
  catch{return new Response("mrAI Core runtime is temporarily unavailable",{status:503});}
 },
 scheduled(controller,env,ctx){
  if(!configured(env))return;
  const run=(async()=>{
   const composition=await compose(env);
   await composition.outboxReconciler.reconcileBatch({workerId:"green-api-scheduled",limit:25});
   await composition.executionService.recoverExpiredBatch({limit:25});
   await composition.executionService.reconcileUnknownBatch({limit:25});
   await composition.executionService.dispatchBatch({workerId:"green-api-scheduled",limit:25});
   await composition.outboundDispatcher.dispatchBatch({workerId:"green-api-scheduled",limit:25});
  })();
  ctx.waitUntil(run);
 }
};
