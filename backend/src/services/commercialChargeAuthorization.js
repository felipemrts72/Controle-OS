import {hasPermission} from './permissionService.js';
import {httpError} from '../utils/httpError.js';
export const canIssueCommercialCharges=user=>hasPermission(user,'commercial.sales.charges.issue')||hasPermission(user,'finance.charges.issue');
export function assertCommercialChargeAccess(user,sale){
 if(hasPermission(user,'finance.charges.issue'))return;
 if(!hasPermission(user,'commercial.sales.charges.issue')||!['commercial.sales.create','commercial.quotes.approve'].some(code=>hasPermission(user,code))||sale&&String(sale.approved_by)!==String(user.id))throw httpError(403,'Sem autorização comercial para emitir cobranças nesta venda.');
}
