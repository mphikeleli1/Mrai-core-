const READINESS = new Set(["CONFIGURED","VERIFIED","PREPARATION_ONLY","NOT_CONFIGURED","UNAVAILABLE","RETIRED"]);
const FORBIDDEN_PACK_KEYS = new Set(["stateMachine","states","transitions","interpreter","execute","handler","workflowEngine","approvalEngine","taskMutation","providerCall"]);

function record(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function nonEmpty(v){return typeof v==="string"&&v.trim().length>0&&v.length<=300;}
function deepFreeze(value){
  if(value&&typeof value==="object"&&!Object.isFrozen(value)){
    for(const child of Object.values(value))deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
function clonePlain(value,seen=new Set()){
  if(value===null||["string","number","boolean"].includes(typeof value))return value;
  if(typeof value!=="object"||seen.has(value))throw new TypeError("Domain configuration must be acyclic plain data");
  if(!Array.isArray(value)&&!record(value))throw new TypeError("Domain configuration must contain plain data only");
  seen.add(value);
  const result=Array.isArray(value)?value.map(v=>clonePlain(v,seen)):Object.fromEntries(Object.entries(value).map(([k,v])=>[k,clonePlain(v,seen)]));
  seen.delete(value);
  return result;
}
function assertNoForbiddenKeys(value,path="pack"){
  if(Array.isArray(value)){value.forEach((v,i)=>assertNoForbiddenKeys(v,path+"["+i+"]"));return;}
  if(!record(value))return;
  for(const [key,child] of Object.entries(value)){
    if(FORBIDDEN_PACK_KEYS.has(key))throw new TypeError("Domain pack cannot own Core behavior: "+path+"."+key);
    assertNoForbiddenKeys(child,path+"."+key);
  }
}
const SEARCH_STOP_WORDS=new Set(["a","an","and","are","for","from","help","i","in","is","it","me","my","of","on","please","the","to","with","you"]);
function searchTokens(value){
 return String(value??"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g," ").trim().split(/\s+/).filter(token=>token.length>1&&!SEARCH_STOP_WORDS.has(token));
}
function destinationSearchScore(destination,queryTokens){
 const fields=[destination.ref,destination.name,destination.authority,destination.description,...(destination.aliases??[]),...(destination.discoveryTerms??[])];
 const searchable=new Set(fields.flatMap(searchTokens));
 let score=0;
 for(const token of queryTokens)if(searchable.has(token))score+=1;
 const phrase=fields.some(field=>typeof field==="string"&&field.toLowerCase().includes(queryTokens.join(" ")));
 return score+(phrase?2:0);
}

function validateCapability(cap){
  if(!record(cap)||!nonEmpty(cap.ref)||!nonEmpty(cap.operation))throw new TypeError("Capability requires ref and operation");
  if(!record(cap.inputSchema)||cap.inputSchema.type!=="object"||!record(cap.inputSchema.properties))throw new TypeError("Capability inputSchema must be an object schema");
  if(!Array.isArray(cap.riskClasses)||cap.riskClasses.length===0||cap.riskClasses.some(v=>!nonEmpty(v)))throw new TypeError("Capability requires riskClasses");
  if(!Array.isArray(cap.actions)||cap.actions.some(v=>!nonEmpty(v)))throw new TypeError("Capability actions must be declared");
  return cap;
}
function validatePack(pack,capabilityRefs){
  if(!record(pack)||!nonEmpty(pack.id)||!nonEmpty(pack.description))throw new TypeError("Domain pack requires id and description");
  assertNoForbiddenKeys(pack);
  if(!Array.isArray(pack.capabilityRefs)||pack.capabilityRefs.length===0||pack.capabilityRefs.some(v=>!capabilityRefs.has(v))||new Set(pack.capabilityRefs).size!==pack.capabilityRefs.length)throw new TypeError("Domain pack has an unknown capability or duplicate capability reference");
  if(!Array.isArray(pack.authoritativeSources)||!Array.isArray(pack.providerRefs))throw new TypeError("Domain pack requires source and provider registries");
  for(const source of pack.authoritativeSources){
    if(!record(source)||!nonEmpty(source.id)||!nonEmpty(source.authority)||!nonEmpty(source.url)||!source.url.startsWith("https://"))throw new TypeError("Each authoritative source needs an HTTPS URL, id and authority");
  }
  for(const provider of pack.providerRefs){
    if(!record(provider)||!nonEmpty(provider.ref)||!READINESS.has(provider.readiness))throw new TypeError("Provider reference has invalid readiness");
  }
  if(!Array.isArray(pack.consentScopes)||!Array.isArray(pack.evidenceSchemas))throw new TypeError("Domain pack requires consent and evidence declarations");
  if(pack.interpretationInstructions!==undefined&&(!Array.isArray(pack.interpretationInstructions)||pack.interpretationInstructions.some(v=>!nonEmpty(v)||v.length>4000)))throw new TypeError("Rule-book interpretation instructions must be bounded declarative text");
  if(pack.destinations!==undefined){
    if(!Array.isArray(pack.destinations))throw new TypeError("Domain destinations must be an array");
    const seen=new Set();
    for(const destination of pack.destinations){
      if(!record(destination)||!nonEmpty(destination.ref)||!nonEmpty(destination.name)||!nonEmpty(destination.authority)||!READINESS.has(destination.readiness)||!nonEmpty(destination.capabilityRef))throw new TypeError("Destination requires ref, name, authority, valid readiness and a registered capability reference");
      if(seen.has(destination.ref))throw new TypeError("Duplicate destination reference: "+destination.ref);
      seen.add(destination.ref);
      if(destination.capabilityRef&&!pack.capabilityRefs.includes(destination.capabilityRef))throw new TypeError("Destination capability must belong to its domain pack");
      if(destination.discoveryTerms!==undefined&&(!Array.isArray(destination.discoveryTerms)||destination.discoveryTerms.some(term=>!nonEmpty(term)||term.length>200)))throw new TypeError("Destination discovery terms must be bounded strings");
      if(destination.aliases!==undefined&&(!Array.isArray(destination.aliases)||destination.aliases.some(alias=>!nonEmpty(alias)||alias.length>200)))throw new TypeError("Destination aliases must be bounded strings");
      if(destination.sourceRef&&!pack.authoritativeSources.some(source=>source.id===destination.sourceRef))throw new TypeError("Destination references an unknown authoritative source");
      if(destination.providerRef&&!pack.providerRefs.some(provider=>provider.ref===destination.providerRef))throw new TypeError("Destination references an unknown provider");
    }
  }
  return pack;
}

/**
 * Immutable metadata registry only. It has no task, approval, interpreter,
 * execution or provider-call behavior. Core remains the only lifecycle owner.
 */
export function createCapabilityRegistry({capabilities,domainPacks}){
  if(!Array.isArray(capabilities)||!Array.isArray(domainPacks))throw new TypeError("Capability and domain pack arrays are required");
  const capMap=new Map();
  for(const raw of capabilities){
    const cap=clonePlain(raw);
    assertNoForbiddenKeys(cap,"capability");
    validateCapability(cap);
    if(capMap.has(cap.ref))throw new TypeError("Duplicate capability reference: "+cap.ref);
    capMap.set(cap.ref,deepFreeze(cap));
  }
  const refs=new Set(capMap.keys()),packMap=new Map(),destinationMap=new Map(),portalMap=new Map(),sourceMap=new Map();
  for(const raw of domainPacks){
    const pack=clonePlain(raw);
    validatePack(pack,refs);
    if(packMap.has(pack.id))throw new TypeError("Duplicate domain pack: "+pack.id);
    for(const source of pack.authoritativeSources){\n      const priorSource=sourceMap.get(source.id);\n      if(priorSource&&JSON.stringify(priorSource)!==JSON.stringify(source))throw new TypeError("Conflicting authoritative source reference: "+source.id);\n      if(!priorSource)sourceMap.set(source.id,deepFreeze(source));\n    }\n    for(const portal of pack.portals??[]){\n      if(!record(portal)||!nonEmpty(portal.ref)||!nonEmpty(portal.authority)||typeof portal.url!=="string"||!portal.url.startsWith("https://")||!Array.isArray(portal.allowedDomains)||portal.allowedDomains.length===0||portal.allowedDomains.some(host=>!nonEmpty(host))||!Array.isArray(portal.supportedOperations)||portal.supportedOperations.length===0||portal.supportedOperations.some(op=>!nonEmpty(op))||!READINESS.has(portal.readiness)||!sourceMap.has(portal.sourceRef))throw new TypeError("Official portal metadata is invalid or references an unknown source");\n      if(portalMap.has(portal.ref))throw new TypeError("Duplicate official portal reference: "+portal.ref);\n      portalMap.set(portal.ref,deepFreeze(portal));\n    }\n    for(const destination of pack.destinations??[]){
      if(destinationMap.has(destination.ref))throw new TypeError("Duplicate destination reference: "+destination.ref);
      destinationMap.set(destination.ref,deepFreeze({...destination,domainRef:pack.id}));
    }
    packMap.set(pack.id,deepFreeze(pack));
  }
  return Object.freeze({
    resolveCapability(ref){return capMap.get(ref)??null;},
    resolvePortal(ref){return portalMap.get(ref)??null;},
    listPortals(){return Object.freeze([...portalMap.values()].sort((a,b)=>a.ref.localeCompare(b.ref)));},
    resolveSource(ref){return sourceMap.get(ref)??null;},
    resolveDomainPack(id){return packMap.get(id)??null;},
    listDomainPacks(){return Object.freeze([...packMap.values()].sort((a,b)=>a.id.localeCompare(b.id)));},
    resolveDestination(ref){return destinationMap.get(ref)??null;},
    listDestinations(){return Object.freeze([...destinationMap.values()].sort((a,b)=>a.ref.localeCompare(b.ref)));},
    searchDestinations(query,{limit=20}={}){
      if(!nonEmpty(query,1200)||!Number.isInteger(limit)||limit<1||limit>50)return Object.freeze([]);
      const tokens=searchTokens(query);
      if(!tokens.length)return Object.freeze([]);
      return Object.freeze([...destinationMap.values()].map(destination=>({destination,score:destinationSearchScore(destination,tokens)}))
        .filter(item=>item.score>0).sort((a,b)=>b.score-a.score||a.destination.ref.localeCompare(b.destination.ref))
        .slice(0,limit).map(item=>deepFreeze({...item.destination,matchScore:item.score})));
    },
    isExecutableAction({capabilityRef,actionRef,providerRef}){
      const capability=capMap.get(capabilityRef);
      if(!capability||!capability.actions.includes(actionRef))return false;
      return [...packMap.values()].some(pack=>pack.capabilityRefs.includes(capabilityRef)&&pack.providerRefs.some(provider=>provider.ref===providerRef&&provider.readiness==="VERIFIED"));
    },
    capabilitiesForDomain(id){
      const pack=packMap.get(id);
      return pack?Object.freeze(pack.capabilityRefs.map(ref=>capMap.get(ref))):Object.freeze([]);
    },
    listDomainIds(){return Object.freeze([...packMap.keys()].sort());}
  });
}
