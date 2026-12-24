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
/** User-facing replies use everyday language and never grant consent or imply execution. */
export function createDefaultReplyComposer(){
 return Object.freeze({async compose({result}){
  const profile=result?.proposal?.professionalProfile;
  if(profile)return [profileReply(profile,result.proposal.profileQuestion)];
  if(result?.outcome==="clarification_required")return [clarificationReply(result)];
  const summary=result?.proposal?.summary;
  if(result?.outcome==="proposal_ready"&&valid(summary))return ["I understand. You want me to: "+summary+". I haven’t started anything. Is there anything important I should know before I prepare this for you?"];
  return ["I’m not sure I understood that. Could you explain what you need in a little more detail? Nothing has been started or changed."];
 }});
}
