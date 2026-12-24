function valid(v,max=1200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function list(values){return Array.isArray(values)&&values.length?values.join(", "):"not provided";}
function profileReply(profile,question){
 const lines=[
  "I have drafted this professional-work profile from what you explicitly told me:",
  "Profession: "+profile.profession,
  "Specialisation: "+(profile.specialisation??"not yet specified"),
  "Practice areas: "+list(profile.practiceAreas),
  "Responsibilities: "+list(profile.responsibilities),
  "Tools: "+list(profile.tools),
  "Standards: "+list(profile.standards),
  "Experience: "+profile.experienceLevel,
  "Work mode: "+profile.workMode,
  "Jurisdiction: "+(profile.jurisdiction??"not yet specified")
 ];
 if(question)lines.push(question);
 else lines.push("Please tell me what to correct or add.");
 lines.push("This is only a draft. Nothing has been saved and no workspace or work item has been created. Saving will require your review, an exact approval and the required separate consent.");
 return lines.join("\\n");
}
/** Deterministic, non-approving replies. This component never treats a reply as consent. */
export function createDefaultReplyComposer(){
 return Object.freeze({async compose({result}){
  const profile=result?.proposal?.professionalProfile;
  if(profile)return [profileReply(profile,result.proposal.profileQuestion)];
  if(result?.outcome==="clarification_required")return ["I couldn't identify your request reliably. Please describe what you need in a little more detail. Nothing has been started or changed."];
  const summary=result?.proposal?.summary;
  if(result?.outcome==="proposal_ready"&&valid(summary))return ["I understand you're asking: "+summary+". Nothing has been started or changed. Add any details I've missed so I can prepare the right next step."];
  return ["I couldn't safely interpret that request. Please explain what you need in a little more detail. Nothing has been started or changed."];
 }});
}
