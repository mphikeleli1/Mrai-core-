function valid(v,max=1200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
/** Deterministic, non-approving replies. This component never treats a reply as consent. */
export function createDefaultReplyComposer(){
 return Object.freeze({async compose({result}){
  if(result?.outcome==="clarification_required")return ["I couldn't identify your request reliably. Please describe what you need in a little more detail. Nothing has been started or changed."];
  const summary=result?.proposal?.summary;
  if(result?.outcome==="proposal_ready"&&valid(summary))return ["I understand you're asking: "+summary+". Nothing has been started or changed. Add any details I've missed so I can prepare the right next step."];
  return ["I couldn't safely interpret that request. Please explain what you need in a little more detail. Nothing has been started or changed."];
 }});
}
