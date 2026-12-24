function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
/** Live account readiness probe. VERIFIED is returned only for Green API's explicit authorized state. */
export function createGreenApiReadinessPort({apiUrl,instanceId,apiToken,fetchImpl=fetch,timeoutMs=5000}){
 if(!valid(apiUrl,2048)||!/^https:\/\//i.test(apiUrl)||!valid(instanceId)||!valid(apiToken,8192)||typeof fetchImpl!=="function"||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>15000)throw new TypeError("Invalid Green API readiness configuration");
 const endpoint=apiUrl.replace(/\/+$/,"")+"/waInstance"+encodeURIComponent(instanceId)+"/getStateInstance/"+encodeURIComponent(apiToken);
 return Object.freeze({async getStatus(){
  try{
   const response=await fetchImpl(endpoint,{method:"GET",headers:{Accept:"application/json"},signal:AbortSignal.timeout(timeoutMs)});
   if(!response.ok)return "UNAVAILABLE";
   const body=await response.json();
   return body?.stateInstance==="authorized"?"VERIFIED":"UNAVAILABLE";
  }catch{return "UNAVAILABLE";}
 }});
}
