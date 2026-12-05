import {httpError} from '../utils/httpError.js';

export function asaasAdapter({environment,apiKey},transport=fetch){
  const root=environment==='production'?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3';
  async function request(path,method='GET',body){
    let response;
    try{response=await transport(root+path,{method,headers:{access_token:apiKey,'User-Agent':'OliMen-Gestao/1.0','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});}catch{
      throw httpError(503,'A instituição não confirmou a resposta. Consulte a cobrança antes de tentar emitir novamente.',{code:'BANK_UNCERTAIN'});
    }
    if(!response.ok)throw httpError(response.status===401?401:502,response.status===401?'Credencial bancária recusada.':'A instituição recusou a operação. Confira os dados e consulte sua situação.',{code:'BANK_REJECTED'});
    return response.json();
  }
  return {
    test:()=>request('/customers?limit=1'),
    customers:tax=>request('/customers?cpfCnpj='+encodeURIComponent(tax)),
    createCustomer:data=>request('/customers','POST',{...data,notificationDisabled:true}),
    find:reference=>request('/payments?externalReference='+encodeURIComponent(reference)),
    create:data=>request('/payments','POST',data),
    get:id=>request('/payments/'+encodeURIComponent(id)),
    cancel:id=>request('/payments/'+encodeURIComponent(id),'DELETE'),
    update:(id,data)=>request('/payments/'+encodeURIComponent(id),'PUT',data),
    pix:id=>request('/payments/'+encodeURIComponent(id)+'/pixQrCode'),
  };
}
