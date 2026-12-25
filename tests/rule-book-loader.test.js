import test from "node:test";
import assert from "node:assert/strict";
import {createRuleBookLoader} from "../src/core/rule-book-loader.js";

function pack(id,ref){return{capabilities:[],domainPack:{id,description:"Declarative destination rules",capabilityRefs:["shared.discover"],authoritativeSources:[],providerRefs:[],consentScopes:[],evidenceSchemas:[],destinations:[{ref,name:ref,authority:"Authority",readiness:"PREPARATION_ONLY",capabilityRef:"shared.discover"}]}};}

test("loads multiple declarative rule-book files from the shared KV catalogue",async()=>{
 const docs={"rulebooks/city.json":JSON.stringify(pack("city","city.permits")),"rulebooks/education.json":JSON.stringify(pack("education","education.grants"))};
 const store={async list({cursor}){return cursor?{keys:[{name:"rulebooks/education.json"}],list_complete:true}:{keys:[{name:"rulebooks/city.json"}],list_complete:false,cursor:"next"};},async get(key){return docs[key]??null;}};
 const loaded=await createRuleBookLoader({store}).load();
 assert.equal(loaded.loadedCount,2);
 assert.deepEqual(loaded.domainPacks.map(x=>x.id),["city","education"]);
 assert.equal(loaded.domainPacks[0].destinations[0].ref,"city.permits");
 assert.equal(Object.isFrozen(loaded.domainPacks),true);
});

test("fails closed when a rule-book file is invalid or unavailable",async()=>{
 const invalid=createRuleBookLoader({store:{async list(){return{keys:[{name:"rulebooks/bad.json"}],list_complete:true};},async get(){return"{broken";}}});
 await assert.rejects(()=>invalid.load(),/valid JSON/);
 const missing=createRuleBookLoader({store:{async list(){return{keys:[{name:"rulebooks/missing.json"}],list_complete:true};},async get(){return null;}}});
 await assert.rejects(()=>missing.load(),/missing or exceeds/);
});

test("rejects rule-book keys outside the configured namespace",async()=>{
 const loader=createRuleBookLoader({store:{async list(){return{keys:[{name:"other/pack.json"}],list_complete:true};},async get(){return"{}";}}});
 await assert.rejects(()=>loader.load(),/key is invalid/);
});

test("requires a Cloudflare KV-compatible store and safe rule-book prefix",()=>{
 assert.throws(()=>createRuleBookLoader({}),/KV rule-book store/);
 assert.throws(()=>createRuleBookLoader({store:{list(){},get(){}},prefix:"other/"}),/prefix is invalid/);
});
