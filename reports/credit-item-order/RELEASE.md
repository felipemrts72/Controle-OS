# Cartão de crédito e ordenação comercial

Implementação: 531d05f, enviada para develop e publicada em https://os.torneadorauniversal.com.br.

## Alterações

- Cartão com valor total, descrição, data do pagamento e quantidade entre 1 e 12, validada no frontend e backend. Data padrão em America/Cuiaba. Sem campos individuais de vencimento, intervalo ou valores das parcelas.
- Resumo exato, inclusive com centavos: R$ 200,00 em 6 parcelas aparece como 2x de R$ 33,34 + 4x de R$ 33,33. Aplicado aos formulários, consulta de orçamento, PDF e comprovante.
- A condição conserva a quantidade comercial de parcelas, mas cria apenas um recebível interno pelo valor total. Pagamento hoje mantém recebimento integral; futuro mantém o total pendente. Recebimentos existentes permanecem preservados.
- Setas acessíveis em cada produto/item manual no orçamento e PDV, com limites desabilitados e áreas de toque adaptadas. Estado e rascunho acompanham imediatamente a nova ordem.
- Reutilizado line_order. Edição atualiza os itens existentes pelo ID, sem recriá-los para reordenar. Preservados dados, snapshots, planejamento e vínculos. Ordem confirmada ao reabrir, duplicar, converter, finalizar e gerar documentos. Registros antigos não foram reordenados.
- Pesquisa comercial 300f946, apresentação 4215aa9 e demais modalidades preservadas. Sem alteração de endpoints bancários ou permissões.

## Validação

37 testes direcionados passaram: creditAndItemOrder, paymentConditionsHotfix, directSalePdv, sellerPayments, saleCommercialPresentation e commercialProductSearch. Incluem cartão 1/6/8/12, rejeição acima de 12, datas futuras, pagamentos mistos, conversão, IDs e conteúdo dos itens, cheque/boleto, idempotência bancária simulada e ordem extraída dos PDFs.

16 combinações visuais passaram: Chromium e WebKit, 1440/1024/768/390 px, temas claro/escuro. Cliques reais das setas, limites, campos do cartão, resumo, pagamentos mistos, rascunho e payloads de salvamento/finalização verificados com APIs simuladas. PDFs fictícios renderizados e inspecionados visualmente.

Build e git diff --check passaram. Build mantém o aviso já existente de bundle grande.

## Publicação

- Frontend público HTTP 200 e asset /assets/index-BX5cX26w.js idêntico ao build local.
- Backend público /api/health HTTP 200, status ok.
- PM2 controle-os-backend e controle-os-frontend online, sem reinícios, ambos no worktree credit-item-order/Controle-OS. Configuração salva com pm2 save.
- Interface publicada validada também em WebKit 390 px/escuro com APIs fictícias; nenhum salvamento real.
- Verificação pública das rotas PDV passou: consultas 200, payloads vazios rejeitados 400 e acesso sem autenticação 401.
- Checkout anterior commercial-product-search-fix preservado para retorno. Uploads persistentes reutilizados.

## Banco e limites

Sem migração ou alteração estrutural; backup de banco não necessário para esta entrega. Status: zero migrations pendentes e três divergências históricas de checksum já existentes (employee_payments, personal_calendar, asaas_guided_setup), preservadas sem reparo ou reaplicação.

Testes de integração usam fixtures com rollback; testes de interface interceptam as APIs. Nenhuma venda/cobrança real foi modificada e nenhuma operação bancária real foi executada. Não implementada gestão de recebíveis da operadora. Registros históricos não foram convertidos retroativamente para o novo formato; novas confirmações comerciais usam a condição simplificada.

Evidências: ui.json, public-ui.json, public.json e pm2.json neste diretório.
