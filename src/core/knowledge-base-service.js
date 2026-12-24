const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
const SOURCES=new Set(["OFFICIAL_SOURCE","VERIFIED_OUTCOME","QUALIFIED_REVIEW","OWNER_LESSON"]);
const CONFIDENCE=new Set(["LOW","MEDIUM","HIGH"]);
function safeContent(value){try{return value&&typeof value==="object"&&!Array.isArray(value)&&JSON.stringify(value).length<=100000;}catch{return false;}}
export function createKnowledgeBaseService({repository,consentRepository,artifactSealer,reviewAuthority,clock=()=>new Date().toISOString()}){
 if(!repository||!["get","list","put"].every(k=>typeof repository[k]==="function"))throw new TypeError("Knowledge repository is required");
 if(!consentRepository||typeof consentRepository.hasActiveGrant!=="function")throw new TypeError("Knowledge consent repository is required");
 if(!artifactSealer||typeof artifactSealer.seal!=="function"||typeof artifactSealer.open!=="function")throw new TypeError("Knowledge encryption is required");
 const sharedOwner="mrai-knowledge-base";
 async function seal(value,{visibility,ownerActorId,knowledgeId,eventId}){return artifactSealer.seal(value,{ownerId:visibility==="SHARED"?sharedOwner:ownerActorId,eventId,purpose:"knowledge:"+visibility+":"+knowledgeId});}
 async function open(row){const ownerId=row.visibility==="SHARED"?sharedOwner:row.ownerActorId;return artifactSealer.open({ciphertext:row.contentCiphertext,hash:row.contentHash},{ownerId,eventId:row.lastEventId,purpose:"knowledge:"+row.visibility+":"+row.knowledgeId});}
 return Object.freeze({
  async savePrivateLesson({actorId,eventId,knowledgeId,expectedVersion=0,domain,jurisdiction,knowledgeType,title,lesson,sourceRef,sourcePublisher,observedAt,confidence="MEDIUM"}){
   if(![actorId,eventId,knowledgeId,domain,knowledgeType,title,sourceRef,sourcePublisher,observedAt].every(valid)||!safeContent(lesson)||!CONFIDENCE.has(confidence)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0)return{ok:false,code:"KNOWLEDGE_ENTRY_INVALID"};
   if(!await consentRepository.hasActiveGrant({actorId,scope:"knowledge:private:write",now:clock()}))return{ok:false,code:"KNOWLEDGE_CONSENT_REQUIRED"};
   const row={knowledgeId,visibility:"PRIVATE",ownerActorId:actorId,contributorActorId:actorId,domain,jurisdiction:jurisdiction??null,knowledgeType,sourceType:"OWNER_LESSON",sourceRef,sourcePublisher,observedAt,freshUntil:null,confidence,status:"PRIVATE",reviewedBy:null,reviewedAt:null,reviewEventId:null,version:expectedVersion+1,lastEventId:eventId,createdAt:clock(),updatedAt:clock()};
   const sealed=await seal({title,lesson},{visibility:"PRIVATE",ownerActorId:actorId,knowledgeId,eventId});
   const saved=await repository.put({...row,titleCiphertext:sealed.ciphertext,contentCiphertext:sealed.ciphertext,contentHash:sealed.hash,expectedVersion});
   return saved?{ok:true,knowledgeId,version:row.version,visibility:"PRIVATE"}:{ok:false,code:"KNOWLEDGE_VERSION_CONFLICT"};
  },
  async proposeSharedKnowledge({actorId,eventId,knowledgeId,expectedVersion=0,domain,jurisdiction,knowledgeType,title,lesson,sourceType,sourceRef,sourcePublisher,observedAt,freshUntil,confidence="MEDIUM",ownerConfirmedShare,containsPersonalData}){
   if(![actorId,eventId,knowledgeId,domain,knowledgeType,title,sourceRef,sourcePublisher,observedAt].every(valid)||(freshUntil!==undefined&&freshUntil!==null&&!valid(freshUntil))||!safeContent(lesson)||!SOURCES.has(sourceType)||sourceType==="OWNER_LESSON"||!CONFIDENCE.has(confidence)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||ownerConfirmedShare!==true||containsPersonalData!==false)return{ok:false,code:"SHARED_KNOWLEDGE_REQUIRES_EXPLICIT_SAFE_CONTRIBUTION"};
   if(!await consentRepository.hasActiveGrant({actorId,scope:"knowledge:share",now:clock()}))return{ok:false,code:"KNOWLEDGE_SHARING_CONSENT_REQUIRED"};
   const now=clock();
   const row={knowledgeId,visibility:"SHARED",ownerActorId:null,contributorActorId:actorId,domain,jurisdiction:jurisdiction??null,knowledgeType,sourceType,sourceRef,sourcePublisher,observedAt,freshUntil:freshUntil??null,confidence,status:"PENDING_REVIEW",reviewedBy:null,reviewedAt:null,version:expectedVersion+1,lastEventId:eventId,createdAt:now,updatedAt:now};
   const sealed=await seal({title,lesson},{visibility:"SHARED",knowledgeId,eventId});
   const saved=await repository.put({...row,titleCiphertext:sealed.ciphertext,contentCiphertext:sealed.ciphertext,contentHash:sealed.hash,expectedVersion});
   return saved?{ok:true,knowledgeId,version:row.version,status:row.status}:{ok:false,code:"KNOWLEDGE_VERSION_CONFLICT"};
  },
  async verifySharedKnowledge({knowledgeId,expectedVersion,reviewerId,eventId}){
   if(![knowledgeId,reviewerId,eventId].every(valid)||!Number.isSafeInteger(expectedVersion)||expectedVersion<1||!reviewAuthority||typeof reviewAuthority.verify!=="function")return{ok:false,code:"KNOWLEDGE_REVIEW_UNAVAILABLE"};
   const row=await repository.get({knowledgeId,visibility:"SHARED"});
   if(!row||row.status!=="PENDING_REVIEW"||row.version!==expectedVersion)return{ok:false,code:"KNOWLEDGE_REVIEW_CONFLICT"};
   const content=await open(row);
   const verdict=await reviewAuthority.verify({reviewerId,entry:{...row,title:content.title,lesson:content.lesson}});
   if(!verdict||verdict.verified!==true||verdict.independent!==true||verdict.sourceVerified!==true||verdict.privacyCleared!==true||verdict.freshnessChecked!==true)return{ok:false,code:"KNOWLEDGE_NOT_VERIFIED"};
   const saved=await repository.put({...row,status:"VERIFIED",reviewedBy:reviewerId,reviewedAt:clock(),reviewEventId:eventId,updatedAt:clock(),expectedVersion});
   return saved?{ok:true,knowledgeId,status:"VERIFIED",version:expectedVersion+1}:{ok:false,code:"KNOWLEDGE_VERSION_CONFLICT"};
  },
  async searchShared({domain,jurisdiction,knowledgeType,now=clock(),limit=50}){
   if(!valid(domain)||!Number.isSafeInteger(limit)||limit<1||limit>100)return{ok:false,code:"KNOWLEDGE_SEARCH_INVALID"};
   const rows=await repository.list({visibility:"SHARED",domain,jurisdiction:jurisdiction??null,knowledgeType:knowledgeType??null,status:"VERIFIED",limit});
   const entries=[];
   for(const row of rows){if(row.freshUntil&&Date.parse(row.freshUntil)<=Date.parse(now))continue;const content=await open(row);entries.push({knowledgeId:row.knowledgeId,domain:row.domain,jurisdiction:row.jurisdiction,knowledgeType:row.knowledgeType,title:content.title,lesson:content.lesson,sourceType:row.sourceType,sourceRef:row.sourceRef,sourcePublisher:row.sourcePublisher,observedAt:row.observedAt,freshUntil:row.freshUntil,confidence:row.confidence,reviewedAt:row.reviewedAt,version:row.version});}
   return{ok:true,entries,asOf:now,readOnly:true};
  },
  async getPrivateLesson({actorId,knowledgeId}){
   if(!valid(actorId)||!valid(knowledgeId))return{ok:false,code:"KNOWLEDGE_REFERENCE_INVALID"};
   if(!await consentRepository.hasActiveGrant({actorId,scope:"knowledge:private:read",now:clock()}))return{ok:false,code:"KNOWLEDGE_CONSENT_REQUIRED"};
   const row=await repository.get({knowledgeId,visibility:"PRIVATE",ownerActorId:actorId});
   if(!row)return{ok:false,code:"KNOWLEDGE_NOT_FOUND"};
   return{ok:true,entry:{...row,...await open(row)}};
  }
 });
}
