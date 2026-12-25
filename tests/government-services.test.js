import test from "node:test";
import assert from "node:assert/strict";
import {createGovernmentPortalRegistry,GOVERNMENT_SERVICE_CAPABILITY,SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK} from "../src/core/government-services.js";
import {createCloudflareBrowserRunAdapter} from "../src/core/cloudflare-browser-run-adapter.js";
import {createCapabilityRegistry} from "../src/core/capability-registry.js";
import {createDefaultCapabilityCatalogue} from "../src/core/default-capability-catalogue.js";
test("government services are a declarative destination on shared Core capabilities",()=>{
 const registry=createGovernmentPortalRegistry();
 assert.equal(GOVERNMENT_SERVICE_CAPABILITY.ref,"government.service-assistance");
 assert.deepEqual(SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK.capabilityRefs,["government.service-assistance"]);
 assert.equal(SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK.providerRefs[0].readiness,"NOT_CONFIGURED");
 assert.equal(registry.resolvePortal("sassa.services").url,"https://services.sassa.gov.za/portal/r/sassa/sassa/home/");
 assert.equal(registry.resolvePortal("government.eservices").url,"https://www.eservices.gov.za/");
 assert.equal(registry.resolvePortal("government.contact-directory").url,"https://www.gov.za/about-government/contact-directory");
 assert.equal(registry.resolveSource("south-african-eservices-portal").verificationEvidenceUrl,"https://www.gov.za/services/online-services");
 assert.equal(registry.resolvePortal("unknown"),null);
 const social=registry.resolveService("sassa.social-assistance");assert.equal(social.authority,"South African Social Security Agency");assert.equal(social.portalRef,"sassa.services");
 assert.equal(registry.resolveService("dha.identity-and-civil-registration").authority,"Department of Home Affairs");
 assert.equal(registry.resolveService("dha.immigration-and-citizenship").portalRef,"dha.online");
 assert.equal(registry.resolveService("sars.tax-services").portalRef,"sars.home");
 assert.equal(registry.resolveService("nsfas.student-funding").authority,"National Student Financial Aid Scheme");
 assert.equal(registry.resolveService("unmapped-service"),null);
 assert.ok(registry.listServices().length>=6);
 const sassaSource=registry.resolveSource("sassa-services-portal");assert.equal(sassaSource.jurisdiction,"ZA");assert.equal(sassaSource.verificationStatus,"VERIFIED");assert.equal(sassaSource.lastCheckedAt,"2026-12-25");assert.equal(sassaSource.freshnessPolicy,"MAX_AGE_30_DAYS");assert.equal(sassaSource.verificationEvidenceUrl,"https://services.sassa.gov.za/portal/r/sassa/sassa/home/");
 assert.deepEqual(registry.resolvePortal("sassa.services").supportedOperations,["discover","open-official-portal"]);
 const catalogue=createDefaultCapabilityCatalogue(createCapabilityRegistry);
 assert.ok(catalogue.resolveDomainPack("south-african-government"));
 assert.ok(catalogue.resolveCapability("government.service-assistance"));
 assert.equal(catalogue.resolveDestination("sassa.social-assistance").capabilityRef,"government.service-assistance");
 assert.equal(catalogue.resolveDestination("nsfas.student-funding").capabilityRef,"nsfas.student-funding-support");
 assert.equal(catalogue.resolveDestination("nsfas.student-funding").domainRef,"nsfas-student-support");
 assert.equal(catalogue.resolveCapability("nsfas.student-funding-support").ref,"nsfas.student-funding-support");
});
function harness({redirectUrl=null,liveViewUrl="https://live.browser.run/ui/view?mode=tab&wss=signed",sourceAvailable=true}={}){
 const calls=[];
 const page={async goto(url,options){calls.push(["goto",url,options]);},url(){return redirectUrl??"https://services.sassa.gov.za/portal/r/sassa/sassa/home/";},async createCDPSession(){return{async send(method,args){calls.push(["cdp",method,args]);return{devtoolsFrontendUrl:liveViewUrl};}};}};
 const browser={async newPage(){return page;},async disconnect(){calls.push(["disconnect"]);},async close(){calls.push(["close"]);}};
 const puppeteer={async launch(binding,options){calls.push(["launch",binding,options]);return browser;}};
 const registry=createGovernmentPortalRegistry();const verifiedRegistry={resolvePortal:ref=>registry.resolvePortal(ref),resolveSource:ref=>{const source=registry.resolveSource(ref);return source?{...source,verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25T07:59:00.000Z"}:null;}};const adapter=createCloudflareBrowserRunAdapter({browserBinding:{id:"binding"},puppeteer,portalRegistry:verifiedRegistry,clock:{now:()=>"2026-12-25T08:00:00.000Z"},fetchImpl:async(url,options)=>{calls.push(["source-fetch",url,options]);return{ok:sourceAvailable,status:sourceAvailable?200:503,url};}});
 return{adapter,calls};
}
test("opens only a catalogued official HTTPS portal and returns a short-lived handoff",async()=>{
 const{adapter,calls}=harness();const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});
 assert.equal(result.outcome,"handoff_ready");assert.equal(result.submissionPerformed,false);assert.equal(result.credentialsCollected,false);
 assert.equal(result.handoffUrlExpiresAt,"2026-12-25T08:05:00.000Z");
 assert.ok(calls.some(x=>x[0]==="source-fetch"&&x[1]==="https://services.sassa.gov.za/portal/r/sassa/sassa/home/"));
 assert.equal(calls.find(x=>x[0]==="source-fetch")[2].redirect,"error");
 assert.deepEqual(calls.find(x=>x[0]==="launch")[2].guardrails.allowedDomains,["services.sassa.gov.za"]);
 assert.ok(calls.some(x=>x[0]==="disconnect"));assert.ok(!calls.some(x=>x[0]==="close"));
});
test("rejects unknown portals before opening a browser",async()=>{
 const{adapter,calls}=harness();const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"attacker.site"});
 assert.equal(result.code,"OFFICIAL_PORTAL_NOT_REGISTERED");assert.equal(calls.some(x=>x[0]==="launch"),false);
});
test("closes a session if the portal redirects outside its exact host allowlist",async()=>{
 const{adapter,calls}=harness({redirectUrl:"https://fake-sassa.example/login"});const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});
 assert.equal(result.code,"OFFICIAL_PORTAL_REDIRECT_BLOCKED");assert.ok(calls.some(x=>x[0]==="close"));assert.ok(!calls.some(x=>x[0]==="disconnect"));
});
test("fails closed when a live handoff URL is not returned",async()=>{
 const{adapter,calls}=harness({liveViewUrl:"https://evil.example/session"});const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});
 assert.equal(result.outcome,"unknown");assert.ok(calls.some(x=>x[0]==="close"));
});
test("requires a real Browser Run binding and Puppeteer launcher",()=>assert.throws(()=>createCloudflareBrowserRunAdapter({}),/binding and Puppeteer/));

test("does not open a portal when its official source has not been freshly verified",async()=>{
 const calls=[];const page={async goto(){calls.push("goto");},url(){return"https://services.sassa.gov.za/portal/r/sassa/sassa/home/";},async createCDPSession(){return{async send(){return{devtoolsFrontendUrl:"https://live.browser.run/session"};}};}};
 const browser={async newPage(){return page;},async disconnect(){},async close(){}};
 const base=createGovernmentPortalRegistry();const unverifiedRegistry={resolvePortal:ref=>base.resolvePortal(ref),resolveSource:ref=>{const source=base.resolveSource(ref);return source?{...source,verificationStatus:"NOT_VERIFIED_IN_THIS_BUILD"}:null;}};
 const adapter=createCloudflareBrowserRunAdapter({browserBinding:{id:"binding"},puppeteer:{async launch(){calls.push("launch");return browser;}},portalRegistry:unverifiedRegistry,clock:{now:()=>"2026-12-25T08:00:00.000Z"}});
 const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});
 assert.equal(result.code,"OFFICIAL_SOURCE_NOT_VERIFIED_OR_FRESH");assert.deepEqual(calls,[]);
});

test("rejects an official source whose verification is older than 30 days",async()=>{
 const base=createGovernmentPortalRegistry();const staleRegistry={resolvePortal:ref=>base.resolvePortal(ref),resolveSource:ref=>{const source=base.resolveSource(ref);return source?{...source,lastCheckedAt:"2026-11-23T00:00:00.000Z"}:null;}};
 const page={async goto(){},url(){return"https://services.sassa.gov.za/portal/r/sassa/sassa/home/";},async createCDPSession(){return{async send(){return{devtoolsFrontendUrl:"https://live.browser.run/session"};}};}};const browser={async newPage(){return page;},async disconnect(){},async close(){}};
 const adapter=createCloudflareBrowserRunAdapter({browserBinding:{id:"binding"},puppeteer:{async launch(){return browser;}},portalRegistry:staleRegistry,clock:{now:()=>"2026-12-25T08:00:00.000Z"}});
 const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});assert.equal(result.code,"OFFICIAL_SOURCE_NOT_VERIFIED_OR_FRESH");
});

test("every registered government portal is bound to a verified source and exact HTTPS hostname",()=>{
 const registry=createGovernmentPortalRegistry();
 for(const portal of registry.listPortals()){
  const source=registry.resolveSource(portal.sourceRef);assert.ok(source,portal.ref+" must resolve its source");assert.equal(source.sourceType,"OFFICIAL_GOVERNMENT");assert.equal(source.jurisdiction,"ZA");assert.equal(source.verificationStatus,"VERIFIED");assert.ok(source.verificationEvidenceUrl);
  const url=new URL(portal.url);assert.equal(url.protocol,"https:");assert.ok(portal.allowedDomains.includes(url.hostname));assert.ok(portal.supportedOperations.includes("open-official-portal"));assert.equal(portal.readiness,"PREPARATION_ONLY");
 }
});

test("fails closed when the official source cannot be reached at handoff time",async()=>{
 const{adapter,calls}=harness({sourceAvailable:false});
 const result=await adapter.openOfficialPortal({actorId:"person-1",taskId:"task-1",portalRef:"sassa.services"});
 assert.equal(result.code,"OFFICIAL_SOURCE_LIVE_CHECK_FAILED");
 assert.ok(calls.some(x=>x[0]==="source-fetch"));
 assert.equal(calls.some(x=>x[0]==="launch"),false);
});
