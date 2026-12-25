const MAX_RULE_BOOKS = 1000;
const MAX_RULE_BOOK_BYTES = 1024 * 1024;
const PREFIX = "rulebooks/";

function isRecord(value){return value!==null&&typeof value==="object"&&!Array.isArray(value);}
function deepFreeze(value){
 if(value&&typeof value==="object"&&!Object.isFrozen(value)){
  for(const child of Object.values(value))deepFreeze(child);
  Object.freeze(value);
 }
 return value;
}

/**
 * Loads declarative rule-book JSON from one bound Cloudflare KV namespace.
 * The loader has no task, consent, approval, provider or execution behavior.
 * Every loaded pack is subsequently validated by the shared Core registry.
 */
export function createRuleBookLoader({store,prefix=PREFIX}={}){
 if(!store||typeof store.list!=="function"||typeof store.get!=="function")throw new TypeError("A Cloudflare KV rule-book store is required");
 if(typeof prefix!=="string"||!prefix.startsWith(PREFIX)||prefix.length>120)throw new TypeError("Rule-book key prefix is invalid");
 return Object.freeze({
  async load(){
   const keys=[];
   let cursor;
   do{
    const page=await store.list({prefix,limit:1000,...(cursor?{cursor}:{})});
    if(!isRecord(page)||!Array.isArray(page.keys))throw new Error("Rule-book listing is unavailable");
    keys.push(...page.keys);
    if(keys.length>MAX_RULE_BOOKS)throw new Error("Rule-book catalogue exceeds the supported limit");
    cursor=page.list_complete===false?page.cursor:null;
    if(page.list_complete===false&&!cursor)throw new Error("Rule-book listing did not provide a continuation cursor");
   }while(cursor);
   const capabilities=[],domainPacks=[];
   const seen=new Set();
   for(const key of keys){
    if(!isRecord(key)||typeof key.name!=="string"||!key.name.startsWith(prefix)||seen.has(key.name))throw new Error("Rule-book key is invalid or duplicated");
    seen.add(key.name);
    const raw=await store.get(key.name,"text");
    if(typeof raw!=="string"||raw.length===0||raw.length>MAX_RULE_BOOK_BYTES)throw new Error("Rule-book file is missing or exceeds the size limit: "+key.name);
    let parsed;
    try{parsed=JSON.parse(raw);}catch{throw new Error("Rule-book file is not valid JSON: "+key.name);}
    if(!isRecord(parsed)||!Array.isArray(parsed.capabilities)||!isRecord(parsed.domainPack))throw new Error("Rule-book file must contain capabilities and one domainPack: "+key.name);
    capabilities.push(...parsed.capabilities);
    domainPacks.push(parsed.domainPack);
   }
   return deepFreeze({capabilities,domainPacks,loadedCount:domainPacks.length});
  }
 });
}
