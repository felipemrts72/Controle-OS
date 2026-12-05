import {check} from './saleHub.js';
import {moneyCents,decimalMoney} from '../../../shared/finance.js';
import QRCode from 'qrcode';

function field(id,value){
  const size=Buffer.byteLength(value,'utf8');
  check(size<=99,'Campo Pix excede o tamanho permitido.');
  return id+String(size).padStart(2,'0')+value;
}
function ascii(value,limit){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9 .-]/g,'').slice(0,limit)}
export function pixPayload(account,value,reference='***'){
  check(account.active&&account.pix_key&&account.beneficiary&&account.city,'Complete a chave Pix, o beneficiário e a cidade da conta.');
  check(/^(?:[A-Za-z0-9]{1,25}|\*\*\*)$/.test(reference),'Referência Pix inválida.');
  const amount=moneyCents(value);check(amount>0,'Valor Pix inválido.');
  const key=String(account.pix_key).trim();check(key.length<=77&&!/\s/.test(key),'Chave Pix inválida.');
  let payload=field('00','01')+field('26',field('00','br.gov.bcb.pix')+field('01',key))+field('52','0000')+field('53','986')+field('54',decimalMoney(amount))+field('58','BR')+field('59',ascii(account.beneficiary,25))+field('60',ascii(account.city,15))+field('62',field('05',reference))+'6304';
  let crc=0xffff;
  for(const byte of Buffer.from(payload,'utf8')){crc^=byte<<8;for(let bit=0;bit<8;bit++)crc=((crc&0x8000)?(crc<<1)^0x1021:crc<<1)&0xffff}
  return payload+crc.toString(16).toUpperCase().padStart(4,'0');
}
export async function staticPix(account,value,reference){
  const payload=pixPayload(account,value,reference);
  return {payload,image:await QRCode.toDataURL(payload,{width:320,margin:2}),notice:'Pix sem confirmação bancária automática'};
}
