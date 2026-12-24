const RESUMABLE_STATUSES = new Set(["NEEDS_INPUT","UNDERSTANDING","PREPARING","PAUSED"]);
const MAX_CANDIDATES = 10;

function validId(value){return typeof value==="string"&&value.trim().length>0&&value.length<=200;}
function validGoalSummary(value){return typeof value==="string"&&value.trim().length>0&&value.length<=1200;}
function clarify(code){return Object.freeze({outcome:"clarification_required",code,task:null,sideEffects:false});}

/**
 * Validates the AI Front Door's proposed request-thread association.
 * The model may select only from the authenticated owner's bounded candidate
 * list; it cannot manufacture task IDs or attach work across owners.
 */
export function createRequestContinuityResolver(){
  return Object.freeze({
    resolve({actorId,proposal,candidates}){
      if(!validId(actorId)||!proposal||typeof proposal!=="object"||Array.isArray(proposal)||!Array.isArray(candidates))return clarify("REQUEST_CONTEXT_INVALID");
      const safeCandidates=candidates.slice(0,MAX_CANDIDATES);
      if(new Set(safeCandidates.map(task=>task?.taskId)).size!==safeCandidates.length)return clarify("REQUEST_CONTEXT_DUPLICATE_TASK");
      if(safeCandidates.some(task=>!task||task.ownerActorId!==actorId||!validId(task.taskId)||!validId(task.threadId)||!RESUMABLE_STATUSES.has(task.status)))return clarify("REQUEST_CONTEXT_UNTRUSTED");
      if(proposal.requestDisposition==="new")return Object.freeze({outcome:"new_request",task:null,sideEffects:false});
      if(["continue","pause","resume"].includes(proposal.requestDisposition)){
        if(!validId(proposal.taskId))return clarify("REQUEST_CONTINUATION_UNSPECIFIED");
        const matches=safeCandidates.filter(task=>task.taskId===proposal.taskId);
        if(matches.length!==1)return clarify("REQUEST_CONTINUATION_NOT_AVAILABLE");
        if(!validGoalSummary(matches[0].goalSummary))return clarify("REQUEST_CONTEXT_SUMMARY_UNAVAILABLE");
        if(proposal.requestDisposition==="pause"&&!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(matches[0].status)&&!(matches[0].status==="PAUSED"&&["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(matches[0].pausedFromStatus)))return clarify("REQUEST_PAUSE_NOT_SAFE");
        if(proposal.requestDisposition==="resume"&&(matches[0].status!=="PAUSED"||!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(matches[0].pausedFromStatus)))return clarify("REQUEST_NOT_PAUSED");
        if(proposal.requestDisposition==="continue"&&matches[0].status==="PAUSED")return clarify("REQUEST_IS_PAUSED");
        return Object.freeze({outcome:proposal.requestDisposition+"_request",task:Object.freeze({...matches[0]}),sideEffects:false});
      }
      return clarify("REQUEST_CONTINUATION_AMBIGUOUS");
    }
  });
}

export const REQUEST_RESUMABLE_STATUSES=Object.freeze([...RESUMABLE_STATUSES]);
