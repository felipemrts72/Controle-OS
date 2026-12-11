import { pool, transaction } from '../backend/src/database/pool.js';
import { decryptFinancialSecret } from '../backend/src/services/financeSecrets.js';

const apply=process.argv.includes('--apply');
try {
  const events=(await pool.query('SELECT integration_id,event_id,payload FROM finance_bank_events WHERE processed_at IS NULL ORDER BY received_at LIMIT 500')).rows;
  let unlinked=0,linked=0,invalid=0;
  for(const event of events){
    let payload;
    try{payload=decryptFinancialSecret(event.payload)}catch{invalid++;continue}
    const paymentId=payload?.payment?.id,reference=String(payload?.payment?.externalReference||'');
    if(!paymentId){invalid++;continue}
    const sale=(await pool.query('SELECT 1 FROM finance_charges WHERE integration_id=$1 AND (external_id=$2 OR id::text=$3) LIMIT 1',[event.integration_id,paymentId,reference])).rowCount>0;
    const sandbox=(await pool.query('SELECT 1 FROM finance_asaas_sandbox_charges WHERE integration_id=$1 AND external_id=$2 LIMIT 1',[event.integration_id,paymentId])).rowCount>0;
    if(sale||sandbox){linked++;continue}
    unlinked++;
    if(apply)await transaction(async db=>{await db.query("UPDATE finance_bank_events SET processed_at=now(),disposition='external_unlinked' WHERE integration_id=$1 AND event_id=$2 AND processed_at IS NULL",[event.integration_id,event.event_id])});
  }
  console.log(JSON.stringify({scanned:events.length,external_unlinked:unlinked,linked_unprocessed:linked,invalid,applied:apply}));
}finally{await pool.end()}
