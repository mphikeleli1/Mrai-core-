import test from "node:test";
import assert from "node:assert/strict";
import {createClamAvVpcScanner} from "../src/providers/clamav-vpc-scanner.js";

const now="2026-12-24T12:00:00.000Z";
function bindingWithReplies(replies){
 let index=0;
 return{connect(){
  const reply=replies[index++]??"";
  const encoded=new TextEncoder().encode(reply+"\0");
  return{
   opened:Promise.resolve(),
   writable:new WritableStream({write(){},close(){}}),
   readable:new ReadableStream({start(controller){controller.enqueue(encoded);controller.close();}}),
   close(){}
  };
 }};
}
const bytes=new TextEncoder().encode("%PDF-1.7\nprivate document");
test("private ClamAV scanner accepts only an exact clean INSTREAM result and reports signature provenance",async()=>{
 const scanner=createClamAvVpcScanner({socketBinding:bindingWithReplies(["ClamAV 1.4.3/28123/Wed Dec 24 10:00:00 2026","stream: OK"]),clock:()=>now});
 const result=await scanner.scan({bytes,contentType:"application/pdf",fileName:"proof.pdf"});
 assert.equal(result.outcome,"clean");
 assert.equal(result.engine,"ClamAV 1.4.3");
 assert.equal(result.signatureVersion,"28123");
 assert.equal(result.signatureUpdatedAt,"2026-12-24T10:00:00.000Z");
 assert.equal(result.sha256,Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join(""));
});
test("private ClamAV scanner rejects infected, ambiguous and stale-signature results",async()=>{
 const infected=createClamAvVpcScanner({socketBinding:bindingWithReplies(["ClamAV 1.4.3/28123/Wed Dec 24 10:00:00 2026","stream: Eicar-Test-Signature FOUND"]),clock:()=>now});
 assert.equal((await infected.scan({bytes,contentType:"application/pdf",fileName:"proof.pdf"})).outcome,"infected");
 const ambiguous=createClamAvVpcScanner({socketBinding:bindingWithReplies(["ClamAV 1.4.3/28123/Wed Dec 24 10:00:00 2026","stream: ERROR"]),clock:()=>now});
 await assert.rejects(()=>ambiguous.scan({bytes,contentType:"application/pdf",fileName:"proof.pdf"}));
 const stale=createClamAvVpcScanner({socketBinding:bindingWithReplies(["ClamAV 1.4.3/28123/Mon Dec 21 10:00:00 2026","stream: OK"]),clock:()=>now});
 await assert.rejects(()=>stale.scan({bytes,contentType:"application/pdf",fileName:"proof.pdf"}));
});
test("private ClamAV scanner requires its private VPC TCP binding",()=>{
 assert.throws(()=>createClamAvVpcScanner({socketBinding:null}),/VPC TCP service binding/);
});
