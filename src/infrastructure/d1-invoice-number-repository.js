const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const changed=r=>r!==null&&typeof r==="object"&&r.success!==false&&r.meta?.changes===1;

export function createD1InvoiceNumberRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async reserve({actorId,businessRef,invoiceId,series="MAIN",period,prefix,eventId,now}={}){
   if(![actorId,businessRef,invoiceId,series,period,prefix,eventId,now].every(valid)||
      !/^[A-Z0-9_-]{1,20}$/.test(series)||!/^[0-9]{4}(-[0-9]{2})?$/.test(period)||
      !/^[A-Z0-9]{1,12}$/.test(prefix))return{ok:false,code:"INVOICE_NUMBER_RESERVATION_INVALID"};
   const prior=await db.prepare("SELECT invoice_number,owner_actor_id,business_ref,invoice_id,series,period FROM invoice_number_reservations WHERE event_id=? LIMIT 1").bind(eventId).first();
   if(prior){
    if(prior.owner_actor_id!==actorId||prior.business_ref!==businessRef||prior.invoice_id!==invoiceId||prior.series!==series||prior.period!==period||!prior.invoice_number.startsWith(prefix+"-"+series+"-"+period+"-"))return{ok:false,code:"INVOICE_NUMBER_EVENT_REPLAY_MISMATCH"};
    return{ok:true,invoiceNumber:prior.invoice_number,reused:true};
   }
   const existing=await db.prepare("SELECT invoice_number,series,period FROM invoice_number_reservations WHERE owner_actor_id=? AND business_ref=? AND invoice_id=? LIMIT 1").bind(actorId,businessRef,invoiceId).first();
   if(existing){
    if(existing.series!==series||existing.period!==period)return{ok:false,code:"INVOICE_NUMBER_INVOICE_ALREADY_RESERVED"};
    return{ok:true,invoiceNumber:existing.invoice_number,reused:true};
   }
   const counter=await db.prepare("INSERT INTO invoice_number_counters(owner_actor_id,business_ref,series,period,last_sequence,updated_at) SELECT ?,?,?,?,1,? WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?) ON CONFLICT(owner_actor_id,business_ref,series,period) DO UPDATE SET last_sequence=invoice_number_counters.last_sequence+1,updated_at=excluded.updated_at RETURNING last_sequence").bind(actorId,businessRef,series,period,now,actorId).first();
   if(!counter||!Number.isSafeInteger(counter.last_sequence)||counter.last_sequence<1)return{ok:false,code:"INVOICE_NUMBER_COUNTER_UNAVAILABLE"};
   const invoiceNumber=prefix+"-"+series+"-"+period+"-"+String(counter.last_sequence).padStart(5,"0");
   const inserted=await db.prepare("INSERT INTO invoice_number_reservations(event_id,owner_actor_id,business_ref,invoice_id,series,period,sequence_number,invoice_number,reserved_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(eventId,actorId,businessRef,invoiceId,series,period,counter.last_sequence,invoiceNumber,now).run();
   if(!changed(inserted))return{ok:false,code:"INVOICE_NUMBER_RESERVATION_CONFLICT"};
   return{ok:true,invoiceNumber,reused:false};
  }
 });
}
