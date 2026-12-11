export async function lookupBrazilianZip(rawZip) {
  const zip=String(rawZip||'').replace(/\D/g,'');
  if (!/^\d{8}$/.test(zip)) return {status:400,body:{message:'Informe um CEP com oito dígitos.'}};
  try {
    const response=await fetch(`https://viacep.com.br/ws/${zip}/json/`,{signal:AbortSignal.timeout(5000)});
    if (!response.ok) return {status:503,body:{message:'Consulta de CEP indisponível. Preencha o endereço manualmente.'}};
    const data=await response.json();
    if(data.erro) return {status:200,body:{found:false,message:'CEP não encontrado. Preencha o endereço manualmente.'}};
    return {status:200,body:{found:true,address:data.logradouro||'',neighborhood:data.bairro||'',city:data.localidade||'',state:data.uf||''}};
  } catch {
    return {status:503,body:{message:'Consulta de CEP indisponível ou demorou para responder. Preencha o endereço manualmente.'}};
  }
}
