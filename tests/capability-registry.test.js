import test from "node:test";
import assert from "node:assert/strict";
import {createCapabilityRegistry} from "../src/core/capability-registry.js";
import {createDefaultCapabilityCatalogue} from "../src/core/default-capability-catalogue.js";

const sharedCapabilities=[
 {ref:"shared.discover",operation:"discover",inputSchema:{type:"object",properties:{query:{type:"string"}}},riskClasses:["LOW"],actions:["search"]},
 {ref:"shared.prepare",operation:"prepare",inputSchema:{type:"object",properties:{evidenceRefs:{type:"array"}}},riskClasses:["MEDIUM","HIGH"],actions:["prepare"]},
 {ref:"shared.track",operation:"track",inputSchema:{type:"object",properties:{taskRef:{type:"string"}}},riskClasses:["LOW"],actions:["read-status"]}
];
function pack(id,refs){
 return {id,description:"Declarative destination configuration",capabilityRefs:refs,
  authoritativeSources:[{id:"official-source",authority:"Official authority",url:"https://example.gov.za"}],
  providerRefs:[{ref:"official-provider",readiness:"PREPARATION_ONLY"}],
  consentScopes:["read-profile"],evidenceSchemas:[{id:"identity-evidence",sensitivity:"HIGH"}],
  jurisdiction:["ZA"],eligibilityRules:[{sourceRef:"official-source"}]};
}
test("many destination packs compose the same shared capabilities",()=>{
 const registry=createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[
  pack("public-services.home-affairs",["shared.discover","shared.prepare","shared.track"]),
  pack("procurement.tenders",["shared.discover","shared.prepare","shared.track"]),
  pack("trades",["shared.discover","shared.prepare","shared.track"]),
  pack("professional-work",["shared.discover","shared.prepare","shared.track"])
 ]});
 assert.deepEqual(registry.listDomainIds(),["procurement.tenders","professional-work","public-services.home-affairs","trades"]);
 assert.equal(registry.capabilitiesForDomain("trades")[1].ref,"shared.prepare");
 assert.equal(registry.capabilitiesForDomain("professional-work")[1].ref,"shared.prepare");
});
test("rejects unknown capability references",()=>{
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[pack("bad",["department.private-engine"])]}),/unknown capability/);
});
test("rejects destination-owned workflow engines and state machines",()=>{
 const bad={...pack("bad",["shared.discover"]),workflowEngine:{run:"separate"}};
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[bad]}),/cannot own Core behavior/);
});
test("rejects unknown provider readiness rather than implying integration",()=>{
 const bad=pack("bad",["shared.discover"]);bad.providerRefs[0].readiness="LIVE";
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[bad]}),/invalid readiness/);
});
test("registry metadata is immutable and lookups do not expose mutable internals",()=>{
 const registry=createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[pack("trades",["shared.discover"])]});
 const found=registry.resolveDomainPack("trades");
 assert.equal(Object.isFrozen(found),true);
 assert.equal(Object.isFrozen(found.authoritativeSources),true);
 assert.equal(registry.resolveDomainPack("missing"),null);
});
test("rejects duplicate capability references",()=>{
 assert.throws(()=>createCapabilityRegistry({capabilities:[...sharedCapabilities,sharedCapabilities[0]],domainPacks:[]}),/Duplicate capability/);
});

test("rejects non-HTTPS authoritative source locations",()=>{
 const bad=pack("bad",["shared.discover"]);bad.authoritativeSources[0].url="http://example.gov.za";
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[bad]}),/HTTPS URL/);
});
test("capability metadata cannot smuggle executable behavior",()=>{
 const bad={...sharedCapabilities[0],execute:"provider call"};
 assert.throws(()=>createCapabilityRegistry({capabilities:[bad],domainPacks:[]}),/cannot own Core behavior/);
});

test("only declared actions with a VERIFIED provider are executable",()=>{
 const verified=pack("verified-domain",["shared.prepare"]);verified.providerRefs[0].readiness="VERIFIED";
 const registry=createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[verified]});
 assert.equal(registry.isExecutableAction({capabilityRef:"shared.prepare",actionRef:"prepare",providerRef:"official-provider"}),true);
 assert.equal(registry.isExecutableAction({capabilityRef:"shared.prepare",actionRef:"invented-action",providerRef:"official-provider"}),false);
 assert.equal(registry.isExecutableAction({capabilityRef:"shared.prepare",actionRef:"prepare",providerRef:"other-provider"}),false);
 const preparationOnly=createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[pack("not-ready",["shared.prepare"])]});
 assert.equal(preparationOnly.isExecutableAction({capabilityRef:"shared.prepare",actionRef:"prepare",providerRef:"official-provider"}),false);
});

test("new destinations register centrally without adding Core branches",()=>{
 const destination={ref:"future.city-permits",name:"City permits",authority:"Municipality",readiness:"PREPARATION_ONLY",sourceRef:"official-source",providerRef:"official-provider",capabilityRef:"shared.discover"};
 const registry=createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[{...pack("future-services",["shared.discover"]),destinations:[destination]}]});
 assert.equal(registry.resolveDestination("future.city-permits").domainRef,"future-services");
 assert.equal(registry.resolveDestination("future.city-permits").capabilityRef,"shared.discover");
 assert.equal(registry.listDestinations().length,1);
});
test("destination references cannot cross-wire capabilities, sources or providers",()=>{
 const bad={...pack("bad",["shared.discover"]),destinations:[{ref:"bad.destination",name:"Bad",authority:"Authority",readiness:"PREPARATION_ONLY",capabilityRef:"other.capability"}]};
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[bad]}),/capability must belong/);
});
test("duplicate destination references across packs are rejected",()=>{
 const d={ref:"same.ref",name:"Same",authority:"Authority",readiness:"PREPARATION_ONLY",capabilityRef:"shared.discover"};
 assert.throws(()=>createCapabilityRegistry({capabilities:sharedCapabilities,domainPacks:[{...pack("one",["shared.discover"]),destinations:[d]},{...pack("two",["shared.discover"]),destinations:[d]}]}),/Duplicate destination/);
});

test("a new rule book and unlimited destinations plug into the default Core catalogue without engine edits",()=>{
 const futureCapability={ref:"future.permit.prepare",operation:"permit.prepare",inputSchema:{type:"object",properties:{permitType:{type:"string"}}},riskClasses:["PREPARATION_ONLY"],actions:["prepare"]};
 const futurePack={...pack("future-city-services",["future.permit.prepare"]),interpretationInstructions:["Ask for the municipality and permit type before preparing a city permit."],destinations:[
  {ref:"future.city-permits",name:"City permits",authority:"Municipality",readiness:"PREPARATION_ONLY",sourceRef:"official-source",capabilityRef:"future.permit.prepare"},
  {ref:"future.business-licences",name:"Business licences",authority:"Municipality",readiness:"PREPARATION_ONLY",sourceRef:"official-source",capabilityRef:"future.permit.prepare"},
  {ref:"future.waste-permits",name:"Waste permits",authority:"Municipality",readiness:"PREPARATION_ONLY",sourceRef:"official-source",capabilityRef:"future.permit.prepare"}
 ]};
 const catalogue=createDefaultCapabilityCatalogue(createCapabilityRegistry,{capabilities:[futureCapability],domainPacks:[futurePack]});
 assert.equal(catalogue.resolveDestination("future.city-permits").capabilityRef,"future.permit.prepare");
 assert.equal(catalogue.resolveDestination("future.business-licences").domainRef,"future-city-services");
 assert.equal(catalogue.resolveDestination("future.waste-permits").readiness,"PREPARATION_ONLY");
 assert.deepEqual(catalogue.resolveDomainPack("future-city-services").interpretationInstructions,futurePack.interpretationInstructions);
});
