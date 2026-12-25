function valid(v,max=1200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function list(values){return Array.isArray(values)&&values.length?values.join(", "):"not provided";}
function profileReply(profile,question){
 const lines=[
  "Here is a first draft of your work profile, based only on what you told me:",
  "Your profession: "+profile.profession,
  "Your area of work: "+(profile.specialisation??"not yet specified"),
  "The work you do: "+list(profile.practiceAreas),
  "Your responsibilities: "+list(profile.responsibilities),
  "Tools you use: "+list(profile.tools),
  "Standards you follow: "+list(profile.standards),
  "Your experience: "+profile.experienceLevel,
  "How you work: "+profile.workMode,
  "Where you work: "+(profile.jurisdiction??"not yet specified")
 ];
 if(question)lines.push(question);
 else lines.push("What would you like me to correct or add?");
 lines.push("This is only a draft for you to check. I have not saved it or started any work. I will only save it after you ask me to, and any separate permission needed will be explained clearly.");
 return lines.join("\n");
}
function clarificationReply(result){
 const question=result?.proposal?.clarificationQuestion;
 const summary=result?.proposal?.summary;
 if(valid(question,500))return question;
 if(valid(summary))return "I think you want: "+summary+". What would you like me to know before I take the next step?";
 return "I’m not quite sure what you need yet. Could you explain what you want me to do? Nothing has been started or changed.";
}
const NSFAS_BASE_QUESTIONS = Object.freeze([
 ["nsfas_student_category","Are you a new NSFAS applicant, or are you a continuing university or TVET student?"],
 ["nsfas_academic_year","Which academic funding year is this about?"],
 ["nsfas_portal_status","What exact status does your myNSFAS account show?"],
 ["nsfas_rejection_reason","What reason does myNSFAS give for stopping or rejecting the funding?"]
]);
const NSFAS_APPEAL_QUESTIONS = Object.freeze([
 ["nsfas_outcome_received_date","When did you receive the message or notice about this rejection?"],
 ["nsfas_appeal_option_visible","Does your myNSFAS account currently show an option to appeal?"],
 ["nsfas_appeal_ground","What has changed or what do you believe NSFAS got wrong?"]
]);
function nsfasQuestion(result){
 const entities=Array.isArray(result?.proposal?.entities)?result.proposal.entities:[];
 const known=new Set(entities.filter(x=>x&&typeof x.type==="string"&&typeof x.value==="string"&&x.value.trim()).map(x=>x.type));
 const status=entities.find(x=>x?.type==="nsfas_portal_status")?.value?.trim().toUpperCase().replace(/[ -]+/g,"_");
 const questions=status==="REJECTED"?[...NSFAS_BASE_QUESTIONS,...NSFAS_APPEAL_QUESTIONS]:NSFAS_BASE_QUESTIONS;
 const next=questions.find(([type])=>!known.has(type));
 if(next)return next[1];
 if(result?.outcome==="clarification_required")return "I have the details, but I want to make sure I understood correctly. What exact status does your myNSFAS account show?";
 return "I have the main details. May I save them in a private NSFAS case so I can help with the next steps? Nothing has been saved yet.";
}
/** User-facing replies use everyday language and never grant consent or imply execution. */
export function createDefaultReplyComposer(){
 return Object.freeze({async compose({result}){
  const profile=result?.proposal?.professionalProfile;
  if(profile)return [profileReply(profile,result.proposal.profileQuestion)];
  if(result?.proposal?.domainRef==="nsfas.student-funding-support")return [nsfasQuestion(result)];
  if(result?.outcome==="clarification_required")return [clarificationReply(result)];
  const summary=result?.proposal?.summary;
  if(result?.outcome==="proposal_ready"&&valid(summary))return ["I understand. You want me to: "+summary+". I haven’t started anything. Is there anything important I should know before I prepare this for you?"];
  return ["I’m not sure I understood that. Could you explain what you need in a little more detail? Nothing has been started or changed."];
 }});
}
