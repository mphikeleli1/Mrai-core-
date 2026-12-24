function valid(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
export function createD1AuditRepository(db,{idFactory,clock}={}){
 if(!db||typeof db.prepare!=="function")throw new TypeError("D1 database is required");
 if(!idFactory||typeof idFactory.create!=="function"||!clock||typeof clock.now!=="function")throw new TypeError("Audit ID factory and clock are required");
 return Object.freeze({async record(entry){
  if(!entry||!valid(entry.kind,80)||!valid(entry.eventId)||!valid(entry.actorId)||(entry.identityId!==undefined&&!valid(entry.identityId,200))||(entry.eventType!==undefined&&!valid(entry.eventType,80)))throw new TypeError("Invalid audit event");
  const auditId=idFactory.create({eventId:entry.eventId,kind:entry.kind});
  const occurredAt=clock.now();
  if(!valid(auditId)||typeof occurredAt!=="string"||Number.isNaN(Date.parse(occurredAt)))throw new TypeError("Invalid audit metadata");
  const identityId=entry.identityId??null,eventType=entry.eventType??null;
  const result=await db.prepare("INSERT INTO audit_events (audit_id,event_id,actor_id,identity_id,event_type,kind,occurred_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(event_id,kind) DO NOTHING").bind(auditId,entry.eventId,entry.actorId,identityId,eventType,entry.kind,occurredAt).run();
  if(result?.success===false||![0,1].includes(result?.meta?.changes))throw new Error("Audit write failed or ambiguous");
  const stored=await db.prepare("SELECT event_id,actor_id,identity_id,event_type,kind FROM audit_events WHERE event_id=? AND kind=?").bind(entry.eventId,entry.kind).first();
  if(!stored||stored.event_id!==entry.eventId||stored.actor_id!==entry.actorId||stored.identity_id!==identityId||stored.event_type!==eventType||stored.kind!==entry.kind)throw new Error("Audit idempotency conflict");
  return true;
 }});
}
