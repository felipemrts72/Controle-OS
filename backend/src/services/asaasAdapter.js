import {httpError} from '../utils/httpError.js';

export function asaasAdapter({environment,apiKey},transport=fetch){
  const root=environment==='production'?'https://api.asaas.com/v3':'https://api-sandbox.asaas.com/v3';
  async function request(path,method='GET',body){
    let response;
    try{response=await transport(root+path,{method,headers:{access_token:apiKey,'User-Agent':'OliMen-Gestao/1.0','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});}catch{
      throw httpError(503,'A instituição não confirmou a resposta. Consulte a cobrança antes de tentar emitir novamente.',{code:'BANK_UNCERTAIN'});
    }
    if(!response.ok)throw httpError(response.status===401?401:response.status===403?403:502,response.status===401?'Chave inválida, expirada ou de outro ambiente. Confira a chave na Asaas.':response.status===403?'Acesso recusado pela Asaas. Confira as permissões e os IPs autorizados.':'A Asaas recusou a operação. Confira os dados ou tente novamente mais tarde.',{code:'BANK_REJECTED'});
    return response.json();
  }
  return {
    pixKeys:(offset=0)=>request('/pix/addressKeys?status=ACTIVE&limit=100&offset='+offset),
    createStaticPix:data=>request('/pix/qrCodes/static','POST',data),
    deleteStaticPix:id=>request('/pix/qrCodes/static/'+encodeURIComponent(id),'DELETE'),
    staticPixPayments:id=>request('/payments?pixQrCodeId='+encodeURIComponent(id)+'&limit=100'),
    test:()=>request('/customers?limit=1'),
    customers:tax=>request('/customers?cpfCnpj='+encodeURIComponent(tax)),
    customer:id=>request('/customers/'+encodeURIComponent(id)),
    createCustomer:data=>request('/customers','POST',data),
    updateCustomer:(id,data)=>request('/customers/'+encodeURIComponent(id),'PUT',data),
    find:reference=>request('/payments?externalReference='+encodeURIComponent(reference)),
    create:data=>request('/payments','POST',data),
    get:id=>request('/payments/'+encodeURIComponent(id)),
    cancel:id=>request('/payments/'+encodeURIComponent(id),'DELETE'),
    update:(id,data)=>request('/payments/'+encodeURIComponent(id),'PUT',data),
    pix:id=>request('/payments/'+encodeURIComponent(id)+'/pixQrCode'),
    identificationField:id=>request('/payments/'+encodeURIComponent(id)+'/identificationField'),
    webhooks:()=>request('/webhooks?limit=100'),
    createWebhook:data=>request('/webhooks','POST',data),
    webhook:id=>request('/webhooks/'+encodeURIComponent(id)),
    updateWebhook:(id,data)=>request('/webhooks/'+encodeURIComponent(id),'PUT',data),
  };
}
