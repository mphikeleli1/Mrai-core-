import test from "node:test";import assert from "node:assert/strict";import{createGovernmentPortalHandoffService}from"../src/core/government-portal-handoff-service.js";
const consentAuthorization={scope:"government:portal:handoff",taskId:"task-1",identityId:"identity-1",consentId:"consent-1",purposeHash:"sha256:"+"a".repeat(64)};
function setup({taskOverrides={},saveResult={ok:true,version:1},existing=null,handoffUrl="https://live.browser.run/session-secret",grantIdentityId="identity-1",onOpen=null,onGet=null}={}){const calls=[];let activeGrantIdentityId=grantIdentityId;const task={taskId:"task-1",ownerActorId:"actor-1",version:3,domainRef:"government.service-assistance",status:"PREPARING",...taskOverrides};const service=createGovernmentPortalHandoffService({browserRunAdapter:{async openOfficialPortal(args){calls.push(["open",args]);if(onOpen)onOpen({task,setGrantIdentityId:value=>{activeGrantIdentityId=value;}});return{outcome:"handoff_ready",...args,authority:"SASSA",officialUrl:"https://services.sassa.gov.za/",handoffUrl,handoffUrlExpiresAt:"2026-12-25T10:05:00.000Z",sessionKeepAliveMs:600000,submissionPerformed:false,credentialsCollected:false};}},requestIntakeCoordinator:{async contextForTask(){return task;}},workRecordService:{async get(){if(onGet)onGet({task,setGrantIdentityId:value=>{activeGrantIdentityId=value;}});return existing??{ok:false,code:"WORK_RECORD_NOT_FOUND"};},async put(args){calls.push(["put",args]);return saveResult;}},consentService:{async activeGrantForTask(args){return{consentId:"consent-1",actorId:"actor-1",identityId:activeGrantIdentityId,scope:"government:portal:handoff",purposeHash:consentAuthorization.purposeHash};}},clock:{now:()=>"2026-12-25T10:00:00.000Z"}});return{service,calls,task};}
test("government portal handoff is owner/task/version/consent bound and persisted before its bearer link is returned",async()=>{const h=setup();const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-1",consentAuthorization});assert.equal(result.outcome,"handoff_ready");assert.equal(result.handoffUrl,"https://live.browser.run/session-secret");const saved=h.calls.find(x=>x[0]==="put")[1];assert.equal(saved.record.browserHandoff.handoffUrl,result.handoffUrl);assert.equal(saved.record.browserHandoff.submissionPerformed,false);assert.equal(saved.consentAuthorization.taskId,"task-1");});
test("stale or foreign task context cannot launch a browser",async()=>{const h=setup({taskOverrides:{version:2}});const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-1",consentAuthorization});assert.equal(result.code,"GOVERNMENT_TASK_NOT_CURRENT");assert.equal(h.calls.length,0);});
test("browser handoff is not returned when encrypted persistence fails",async()=>{const h=setup({saveResult:{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}});const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-1",consentAuthorization});assert.equal(result.code,"WORK_RECORD_VERSION_CONFLICT");});
test("revoked portal consent cannot launch Browser Run",async()=>{
 const h=setup();
 const badConsent={...consentAuthorization,consentId:"revoked-consent"};
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-revoked",consentAuthorization:badConsent});
 assert.equal(result.code,"GOVERNMENT_HANDOFF_CONSENT_REQUIRED");
 assert.equal(h.calls.length,0);
});
test("portal consent granted to another WhatsApp identity cannot launch Browser Run",async()=>{
 const h=setup({grantIdentityId:"identity-other"});
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-wrong-identity",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_HANDOFF_CONSENT_REQUIRED");
 assert.equal(h.calls.length,0);
});
test("handoff requires exact task-bound government write consent",async()=>{const h=setup();const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-1",consentAuthorization:{...consentAuthorization,taskId:"other-task"}});assert.equal(result.code,"GOVERNMENT_HANDOFF_REQUEST_INVALID");assert.equal(h.calls.length,0);});

test("an unexpired handoff link is reused only for the same task version and WhatsApp identity",async()=>{const prior={ok:true,version:1,record:{confirmed:true,taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/old-secret",handoffUrlExpiresAt:"2026-12-25T10:04:00.000Z",submissionPerformed:false,credentialsCollected:false}}};const h=setup({existing:prior});const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-2",consentAuthorization});assert.equal(result.reused,true);assert.equal(result.handoffUrl,"https://live.browser.run/old-secret");assert.equal(h.calls.length,0);});
test("an unexpired handoff link is not reused by another identity",async()=>{const prior={ok:true,version:1,record:{confirmed:true,taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/old-secret",handoffUrlExpiresAt:"2026-12-25T10:04:00.000Z",submissionPerformed:false,credentialsCollected:false}}};const h=setup({existing:prior,grantIdentityId:"identity-2"});const result=await h.service.open({actorId:"actor-1",identityId:"identity-2",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-3",consentAuthorization:{...consentAuthorization,identityId:"identity-2"}});assert.equal(result.outcome,"handoff_ready");assert.equal(result.reused,false);assert.equal(h.calls.filter(x=>x[0]==="open").length,1);});

test("government handoff accepts a valid long Cloudflare Live View URL within the 4096-character limit",async()=>{const handoffUrl="https://live.browser.run/session?token="+ "x".repeat(350);const h=setup({handoffUrl});const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-long-url",consentAuthorization});assert.equal(result.outcome,"handoff_ready");assert.equal(result.handoffUrl,handoffUrl);});

test("return from official portal is recorded against the same encrypted task without claiming submission",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,eventId:"event-return",portalRef:"sassa.services",consentAuthorization});
 assert.equal(result.outcome,"return_recorded");assert.equal(result.submissionVerified,false);
 const saved=h.calls.find(x=>x[0]==="put")[1];assert.equal(saved.expectedVersion,4);assert.equal(saved.record.browserHandoff.returnStatus,"USER_REPORTED_RETURN");assert.equal(saved.record.browserHandoff.submissionVerified,false);
});
test("return from official portal rejects a revoked or mismatched consent grant",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,eventId:"event-return",portalRef:"sassa.services",consentAuthorization:{...consentAuthorization,consentId:"revoked-consent"}});
 assert.equal(result.code,"GOVERNMENT_RETURN_CONSENT_REQUIRED");assert.equal(h.calls.length,0);
});
test("return from official portal cannot attach to another WhatsApp identity",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing,grantIdentityId:"identity-2"});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-2",taskId:"task-1",taskVersion:3,eventId:"event-return",portalRef:"sassa.services",consentAuthorization:{...consentAuthorization,identityId:"identity-2"}});
 assert.equal(result.code,"GOVERNMENT_HANDOFF_NOT_MATCHED");assert.equal(h.calls.length,0);
});

test("task version changes during Browser Run and prevents a bearer link from being persisted",async()=>{
 const h=setup({onOpen:({task})=>{task.version=4;}});
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-task-race",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_TASK_CHANGED_DURING_HANDOFF");
 assert.equal(h.calls.some(x=>x[0]==="put"),false);
});
test("revoking or changing identity consent during Browser Run prevents bearer link persistence",async()=>{
 const h=setup({onOpen:({setGrantIdentityId})=>{setGrantIdentityId("identity-other");}});
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-consent-race",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_HANDOFF_CONSENT_REVOKED_DURING_HANDOFF");
 assert.equal(h.calls.some(x=>x[0]==="put"),false);
});
test("portal return verifies the active grant for the exact WhatsApp identity",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,eventId:"event-return-identity",portalRef:"sassa.services",consentAuthorization});
 assert.equal(result.outcome,"return_recorded");
});

test("revoked consent during existing-record lookup prevents reuse of a saved bearer link",async()=>{
 const existing={ok:true,version:1,record:{confirmed:true,taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/old-secret",handoffUrlExpiresAt:"2026-12-25T10:04:00.000Z",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing,onGet:({setGrantIdentityId})=>setGrantIdentityId("identity-other")});
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-reuse-revoked",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_HANDOFF_CONSENT_REVOKED_BEFORE_REUSE");
 assert.equal(h.calls.some(x=>x[0]==="open"||x[0]==="put"),false);
});
test("task version change during existing-record lookup prevents handoff reuse",async()=>{
 const existing={ok:true,version:1,record:{confirmed:true,taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/old-secret",handoffUrlExpiresAt:"2026-12-25T10:04:00.000Z",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing,onGet:({task})=>{task.version=4;}});
 const result=await h.service.open({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,portalRef:"sassa.services",eventId:"event-reuse-task-change",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_TASK_CHANGED_BEFORE_HANDOFF_REUSE");
 assert.equal(h.calls.some(x=>x[0]==="open"||x[0]==="put"),false);
});

test("revoked consent while loading a portal return record prevents recording the return",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing,onGet:({setGrantIdentityId})=>setGrantIdentityId("identity-other")});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,eventId:"event-return-revoked-race",portalRef:"sassa.services",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_RETURN_CONSENT_REVOKED_DURING_RETURN");
 assert.equal(h.calls.some(x=>x[0]==="put"),false);
});
test("task version change while loading a portal return record prevents recording the return",async()=>{
 const existing={ok:true,version:4,record:{taskId:"task-1",taskVersion:3,identityId:"identity-1",browserHandoff:{portalRef:"sassa.services",handoffUrl:"https://live.browser.run/session-secret",submissionPerformed:false,credentialsCollected:false}}};
 const h=setup({existing,onGet:({task})=>{task.version=4;}});
 const result=await h.service.recordReturn({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,eventId:"event-return-task-race",portalRef:"sassa.services",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_TASK_CHANGED_DURING_RETURN");
 assert.equal(h.calls.some(x=>x[0]==="put"),false);
});
