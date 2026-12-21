# Funcionários e Pix Asaas sem identificação prévia

Publicado em https://os.torneadorauniversal.com.br. Implementação em develop: 12b57be e fb92ce4.

## Funcionários

- Data de desligamento persistente, obrigatória em novos desligamentos, padrão America/Cuiaba no formulário e validação contra a admissão também no backend e no banco. Ficha e listagem exibem a informação. Datas antigas ausentes continuam ausentes; auditoria registra as alterações.
- Listagem inicia com Status Ativo, Situação funcional Todas, pesquisa vazia e nome crescente. Preferências locais por usuário/navegador sobrevivem à navegação, recarga e reentrada; Restaurar filtros repõe o padrão. A ordenação no servidor precede a paginação, com whitelist e restrição das colunas salariais por permissão. Há controles equivalentes no celular.
- O cadastro existente possui situação funcional, sem um segundo indicador persistente de ativação. Status Ativo representa vínculo não desligado; a situação funcional permite distinguir Ativo e Afastado. O dashboard financeiro inicia explicitamente em situação Ativo, excluindo desligados e afastados por padrão.
- Cadastro completo e rápido aceitam informações complementares ausentes para usuários autorizados. Nome e CPF permanecem essenciais nos novos cadastros; formato, unicidade, permissões salariais e operações específicas são preservados. Cadastro incompleto é indicado e não bloqueia operações autorizadas.
- Botão Indicadores junto de Novo funcionário, com modal responsivo e quatro abas: Visão geral, Salários, Alimentação e Por setor. Usa somente valores mensais vigentes do cadastro, sem somar históricos ou simular folha. Valores ausentes são identificados; totais incompletos e o denominador das médias são explícitos. Funcionários sem setor permanecem nos totais. Custo médio por setor considera somente cadastros com ambos os valores informados.

Permissões adicionadas, concedidas inicialmente somente ao perfil administrador:

- employees.incomplete.save — Permitir salvar cadastro de funcionário incompleto.
- employees.indicators.view — Visualizar indicadores de funcionários.

A segunda permissão não concede acesso a remuneração: employees.salary.view e employees.meal_allowance.view continuam obrigatórias para os respectivos valores individuais e consolidados. O backend não retorna esses valores sem autorização.

## Pix sem cliente prévio

Reutilizadas integração, cobranças, recebimentos, auditoria, worker, modal, expiração e regeneração existentes. O novo caminho é exclusivo do PDV com Consumidor padrão e Pix imediato; clientes identificados continuam usando a cobrança convencional.

O QR Code personalizado utiliza addressKey, valor exato, format ALL, expirationSeconds 300, allowsMultiplePayments false e externalReference único de venda/tentativa. O pixQrCodeId é persistido na cobrança existente. Não são criados clientes fictícios nem substituído o cliente interno pelos dados do pagador.

Webhooks autenticados despertam a conciliação pelo ID do QR Code, dentro da mesma integração. A consulta bancária confirma identidade, modalidade, valor e situação atual antes de reutilizar o recebimento idempotente existente. Duplicatas, eventos antigos, pagamento durante cancelamento, recebimentos manuais prévios e movimentações que exigem revisão não geram baixa duplicada ou devolução automática.

A invalidação utiliza o endpoint específico do QR Code, exige ID correspondente e deleted true e consulta novamente os recebimentos. Cancelamento da venda e regeneração só prosseguem após confirmação; falhas preservam a venda e a tentativa. Boleto mantém seu próprio fluxo e não recebe a expiração de cinco minutos.

Cliente identificado é exigido para cheques, boletos e condições futuras, inclusive pagamentos mistos e renegociação. Pix convencional, dinheiro, débito e crédito imediatos continuam admitindo Consumidor padrão. Parcelamento do cartão e ordenação comercial anteriores foram preservados.

## Validação

48 testes direcionados aprovados em banco dedicado codex_employee_pix_20261221, contendo somente o esquema e fixtures fictícias, com rollback das operações. Cobertura: desligamento, datas inválidas/legadas, cadastro incompleto autorizado e negado, cadastro rápido, paginação/ordenação global, totais/ausências/permissões, novo Pix, duplicidade, eventos fora de ordem, falha de comunicação, expiração/invalidação, regeneração, pagamento durante cancelamento, cancelamento integrado e identificação obrigatória. Regressões direcionadas cobrem cartão, cheque, pesquisa comercial, pagamentos de funcionários e compensação cadastral existentes.

16 combinações visuais aprovadas: Chromium e WebKit, 1440/1024/768/390 px, temas claro/escuro. Incluem navegação e retorno da ficha, filtros persistentes, restauração, ordenação, desligamento, quatro abas, cadastro completo/rápido incompleto, Pix sem abertura obrigatória de cliente e configurações Asaas. As APIs foram interceptadas; nenhum dado real foi gravado nesses testes. WebKit 390 px/escuro foi repetido no frontend público.

Build e git diff --check aprovados. Permanece somente o aviso já existente de tamanho do bundle.

## Validação bancária e configuração necessária

Consultas de leitura confirmaram uma chave ativa no Sandbox e duas em Produção, sem revelar credenciais ou chaves no relatório. No Sandbox, a emissão de um QR Code de R$ 1,00 confirmou identidade, referência, pagamento único, imagem/payload e expiração; consulta retornou zero pagamentos; invalidação retornou ID correspondente e deleted true. Nenhum pagamento foi simulado nessa verificação e nenhuma emissão foi realizada em Produção. O Sandbox também confirmou o limite de 37 caracteres na descrição; a emissão comercial usa a descrição curta Venda + número.

O novo modo permanece DESATIVADO em todas as integrações. Para usar: Financeiro → Integrações bancárias → selecionar conta/ambiente Asaas → Consultar chaves Pix da conta → selecionar chave ativa → Ativar Pix automático sem identificação → confirmar configuração e salvar. São necessárias PIX_CREDIT:WRITE, PIX_ADDRESS_KEY:READ e PAYMENT:READ na credencial do respectivo ambiente, além do webhook de cobranças existente.

Pendência do administrador: escolher a chave de Produção, habilitar a opção e homologar um pagamento autorizado de ponta a ponta, incluindo webhook e recebimento real. A emissão/invalidação foi verificada no Sandbox; a compensação e o webhook bancário da nova modalidade foram validados por simulação isolada, sem alegação de homologação real inexistente.

Limitação técnica: se a resposta de emissão se perder antes do retorno do ID do QR Code, não há endpoint documentado para recuperar um QR não pago pela referência. A tentativa permanece em conferência e a regeneração é bloqueada; não se presume cancelamento nem recebimento. Exige conciliação autorizada na instituição. Eventos sem identificação segura permanecem no histórico para conferência.

Documentação oficial consultada: [criar QR Code](https://docs.asaas.com/reference/criar-qrcode-estatico), [guia de identificação e consulta](https://docs.asaas.com/docs/o-que-e-qr-code-estatico), [Pix](https://docs.asaas.com/docs/pix), [webhooks](https://docs.asaas.com/docs/webhook-para-cobrancas), [remover QR Code](https://docs.asaas.com/reference/deletar-qrcode-estatico), [chaves](https://docs.asaas.com/reference/listar-chaves) e [consultar cobranças](https://docs.asaas.com/reference/listar-cobrancas).

## Migração e publicação

Backup custom PostgreSQL: tmp/db-backups/pre-employee-pix-20261221.dump, 193.320.257 bytes, catálogo validado com pg_restore --list. Arquivo privado e fora do Git.

Aplicada somente 20261221_employee_insights_anonymous_pix.sql, registrada no controle existente. A comparação transacional confirmou que os registros de funcionários anteriores permaneceram idênticos, desconsiderando apenas a nova coluna vazia. Não foram alterados salários, benefícios, vendas ou recebimentos reais. Zero migrações pendentes; três divergências históricas de checksum já existentes permanecem preservadas, sem reparo ou reaplicação.

Frontend e backend públicos HTTP 200, listagem e indicadores autenticados HTTP 200 e indicadores sem autenticação HTTP 401. Asset público index-sYfKI1JF.js coincide com o build final. PM2 controle-os-backend e controle-os-frontend online, ambos em employees-anonymous-pix/Controle-OS, com atualização final controlada e configuração salva. Checkout anterior credit-item-order/Controle-OS preservado para retorno; uploads persistentes reutilizados.

Evidências neste diretório: ui.json, public-ui.json, public.json, pm2.json, rollback.json, asaas-availability.json e asaas-sandbox-contract.json.
