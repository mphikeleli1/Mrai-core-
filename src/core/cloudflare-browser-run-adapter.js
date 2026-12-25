function validText(value,max=240){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function hostAllowed(host,domains){return domains.includes(host);}
/** Shared task-scoped Browser Run handoff. It never submits, pays or collects credentials. */
export function createCloudflareBrowserRunAdapter({browserBinding,puppeteer,portalRegistry,clock,fetchImpl=globalThis.fetch,keepAliveMs=600000}){
 if(!browserBinding||!puppeteer||typeof puppeteer.launch!=="function")throw new TypeError("Cloudflare Browser Run binding and Puppeteer launcher are required");
 if(!portalRegistry||typeof portalRegistry.resolvePortal!=="function")throw new TypeError("Trusted official portal registry is required");
 if(!clock||typeof clock.now!=="function")throw new TypeError("Clock is required");
 if(typeof fetchImpl!=="function")throw new TypeError("Official source verification fetch is required");
 if(!Number.isSafeInteger(keepAliveMs)||keepAliveMs<60000||keepAliveMs>1200000)throw new TypeError("Browser session keep-alive must be between one and twenty minutes");
 return Object.freeze({
  readiness:"CONFIGURED",
  async openOfficialPortal({actorId,taskId,portalRef}){
   if(!validText(actorId)||!validText(taskId)||!validText(portalRef))return Object.freeze({outcome:"rejected",code:"BROWSER_HANDOFF_CONTEXT_INVALID"});
   const portal=portalRegistry.resolvePortal(portalRef);
   if(!portal||!Array.isArray(portal.allowedDomains)||portal.allowedDomains.length===0)return Object.freeze({outcome:"rejected",code:"OFFICIAL_PORTAL_NOT_REGISTERED"});
   const source=typeof portalRegistry.resolveSource==="function"?portalRegistry.resolveSource(portal.sourceRef):null;
   const sourceCheckedAt=Date.parse(source?.lastCheckedAt??"");
   const nowForSource=Date.parse(clock.now());
   let sourceUrl,evidenceUrl;
   try{sourceUrl=new URL(source?.url);evidenceUrl=new URL(source?.verificationEvidenceUrl);}catch{return Object.freeze({outcome:"rejected",code:"OFFICIAL_SOURCE_NOT_VERIFIED_OR_FRESH"});}
   if(!source||source.sourceType!=="OFFICIAL_GOVERNMENT"||source.jurisdiction!=="ZA"||source.verificationStatus!=="VERIFIED"||sourceUrl.protocol!=="https:"||evidenceUrl.protocol!=="https:"||!portal.allowedDomains.includes(sourceUrl.hostname)||!Number.isFinite(sourceCheckedAt)||!Number.isFinite(nowForSource)||sourceCheckedAt>nowForSource||nowForSource-sourceCheckedAt>30*24*60*60*1000)return Object.freeze({outcome:"rejected",code:"OFFICIAL_SOURCE_NOT_VERIFIED_OR_FRESH"});
   let sourceResponse;
   try{
    sourceResponse=await fetchImpl(sourceUrl.toString(),{method:"GET",redirect:"error",headers:{accept:"text/html,application/xhtml+xml"}});
   }catch{return Object.freeze({outcome:"rejected",code:"OFFICIAL_SOURCE_LIVE_CHECK_FAILED"});}
   let checkedResponseUrl;
   try{checkedResponseUrl=typeof sourceResponse?.url==="string"&&sourceResponse.url?new URL(sourceResponse.url):sourceUrl;}catch{return Object.freeze({outcome:"rejected",code:"OFFICIAL_SOURCE_LIVE_CHECK_FAILED"});}
   if(!sourceResponse?.ok||checkedResponseUrl.protocol!=="https:"||checkedResponseUrl.hostname!==sourceUrl.hostname)return Object.freeze({outcome:"rejected",code:"OFFICIAL_SOURCE_LIVE_CHECK_FAILED"});
   let url;try{url=new URL(portal.url);}catch{return Object.freeze({outcome:"rejected",code:"OFFICIAL_PORTAL_URL_INVALID"});}
   if(url.protocol!=="https:"||!hostAllowed(url.hostname,portal.allowedDomains))return Object.freeze({outcome:"rejected",code:"OFFICIAL_PORTAL_HOST_NOT_ALLOWED"});
   let browser=null,handedOff=false;
   try{
    browser=await puppeteer.launch(browserBinding,{keep_alive:keepAliveMs,guardrails:{allowedDomains:portal.allowedDomains}});
    const page=await browser.newPage();
    await page.goto(url.toString(),{waitUntil:"domcontentloaded",timeout:30000});
    const finalUrl=new URL(page.url());
    if(finalUrl.protocol!=="https:"||!hostAllowed(finalUrl.hostname,portal.allowedDomains))return Object.freeze({outcome:"rejected",code:"OFFICIAL_PORTAL_REDIRECT_BLOCKED"});
    const cdp=await page.createCDPSession();
    const liveView=await cdp.send("Cloudflare.getLiveView",{mode:"tab",expiresInMs:300000});
    if(!validText(liveView?.devtoolsFrontendUrl,4096)||!liveView.devtoolsFrontendUrl.startsWith("https://live.browser.run/"))return Object.freeze({outcome:"unknown",code:"BROWSER_HANDOFF_LINK_UNAVAILABLE"});
    const now=Date.parse(clock.now());
    if(!Number.isFinite(now))return Object.freeze({outcome:"unknown",code:"BROWSER_HANDOFF_CLOCK_INVALID"});
    await browser.disconnect();handedOff=true;
    return Object.freeze({outcome:"handoff_ready",actorId,taskId,portalRef,authority:portal.authority,officialUrl:finalUrl.toString(),handoffUrl:liveView.devtoolsFrontendUrl,handoffUrlExpiresAt:new Date(now+300000).toISOString(),sessionKeepAliveMs:keepAliveMs,requiresUserAction:true,submissionPerformed:false,credentialsCollected:false});
   }catch{return Object.freeze({outcome:"unknown",code:"BROWSER_HANDOFF_UNAVAILABLE"});}
   finally{if(browser&&!handedOff){try{await browser.close();}catch{}}}
  }
 });
}
