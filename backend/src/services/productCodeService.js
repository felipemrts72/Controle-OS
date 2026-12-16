import { httpError } from '../utils/httpError.js';
export async function nextInternalProductCode(client){
 for(let attempt=0;attempt<1000;attempt++){
  const code=String((await client.query("SELECT nextval('products_internal_code_seq') value")).rows[0].value);
  if(!(await client.query('SELECT 1 FROM products WHERE internal_code=$1',[code])).rowCount)return code;
 }
 throw httpError(409,'Não foi possível reservar um código operacional. Revise a sequência administrativa.');
}
