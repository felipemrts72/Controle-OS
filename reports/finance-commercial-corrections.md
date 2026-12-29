# Correções financeiras e comerciais — 29/12/2026

Base da entrega: develop 5b91f69. Trabalho em worktree isolado, sem modificar a árvore original nem a revisão que estava servindo produção.

## Causas e correções

1. **Cobranças emitidas:** um intervalo de cinco segundos incrementava a versão da página; cada incremento apagava rows, buscava a lista e as opções financeiras novamente, alternando a listagem com “Carregando financeiro”. A tela agora tem carregamento próprio, debounce de pesquisa, cancelamento de requisições obsoletas, atualização explícita e paginação/filtros persistidos por usuário na sessão. Consulta, cancelamento e resolução manual buscam somente a cobrança afetada; totais financeiros da mesma venda são propagados aos registros relacionados já visíveis. A consulta explícita chama o processador financeiro existente uma vez, sob seus locks, e mantém a fila para eventual processamento já em andamento. Não há polling de listagem.
2. **Situações e layout:** o badge usava width:max-content, ultrapassando sua célula. Larguras e quebras agora respeitam a grade. A situação bancária aparece separada da venda e do total de recebimentos efetivamente registrados. A apresentação distingue aguardando pagamento, recebida, vencida, expirada, cancelada, emissão não concluída e conferências. Expiração encerrada só é indicada a partir do marcador existente; uma emissão incerta não vira cancelamento ou pagamento por suposição.
3. **Integrações:** o formulário técnico era a entrada principal e o Pix sem identificação surgia antes do contexto da conta. Agora há resumo de instituição, ambiente selecionado, conexão, webhooks, modalidades, chave mascarada, ativação e evidências de homologação. Conta e ambiente são seletores de visualização; nenhuma alteração bancária é salva por essa seleção. Etapas, chaves de API, tokens e configurações de webhook continuam disponíveis em “Configurações técnicas avançadas e homologação”. O Pix sem identificação tem consulta de chaves, seleção mascarada, explicação de impedimentos e confirmação administrativa. Respostas antigas de outra integração não substituem a seleção atual.
4. **Cartão nos PDFs:** a descrição reutilizava a distribuição detalhada de centavos e a data. A apresentação documental agora mostra “Cartão de crédito — Nx”; em pagamentos mistos, os totais por modalidade continuam presentes. Cálculos, recebíveis, recebimentos e detalhamento de cheques/boletos permanecem iguais.
5. **CEP:** expressões como current.address || data.address impediam substituir os dados antigos. A consulta bem-sucedida agora substitui logradouro, bairro, cidade e UF, inclusive limpando campos retornados vazios. Número/complemento são preservados editáveis, com aviso para conferência. Falhas preservam os dados e respostas atrasadas de outro CEP não sobrescrevem o formulário. O comportamento é compartilhado pelo cadastro convencional, edição, PDV e orçamento.
6. **Código comercial:** consulta não destrutiva confirmou no Martelo H-2 número comercial 35, referência textual MART-UN2 e código operacional 25. O catálogo exibia commercial_number, mas busca e gravação priorizavam commercial_code. Novas seleções e snapshots passam a usar o número comercial, com fallback da própria referência comercial quando necessário; código operacional e vínculo seguem internos. Conversão usa o snapshot comercial congelado. Edição e duplicação preservam a identidade histórica, sem substituir indiscriminadamente códigos antigos. A altura de linhas do PDF de orçamento agora considera também o código, evitando truncamento de códigos longos.

## Preservação e limites

- Sem alterações nos serviços de worker financeiro, adapter Asaas, resolução manual, webhooks ou Pix anônimo; o fluxo f7cd054 e seus bloqueios permanecem preservados.
- Nenhuma migration ou correção retroativa em produção. Não foram alterados produtos, vínculos, endereços existentes ou configurações bancárias reais. Não há necessidade de backup de dados para esta entrega de código reversível; a revisão anterior permanece disponível para rollback.
- A venda nº 582, cancelada pelo administrador, não foi usada como fixture nem modificada. Testes usam banco codex_employee_pix_20261221 com transações revertidas, transporte bancário simulado e APIs de interface interceptadas.
- O schema atual não possui registro específico de homologação do Pix sem identificação. A interface informa essa ausência e não apresenta a ativação como prova de homologação. O resumo de boleto/Pix identificado usa registros de Sandbox e validação de webhook existentes. Esta entrega não cria uma certificação nem ativa modalidades.
- A lista apresenta indicadores da página visível, identificados como “Nesta página”; não são anunciados como totais globais.
- A matriz móvel usa emulação de viewport e WebKit; não substitui teste físico em aparelhos do administrador.

## Validação direcionada

- `node scripts/test-finance-commercial-fixes.mjs`: 44 testes aprovados, incluindo endpoints de leitura/autorização/consulta localizada, valores e recebimentos internos, PDFs reais de orçamento e venda em 1x/6x/8x/12x, mistos com cheque, códigos comerciais versus operacionais, itens manuais, conversão, duplicação, preservação de snapshots antigos e código longo no PDF. Inclui regressões de CEP, cancelamento, emissão incerta, recebimentos, resolução manual e webhook posterior idempotente.
- Cenário adicional isolado `Pix Asaas sem cliente` em employeeInsightsAnonymousPix.test.js: aprovado, cobrindo identificação, confirmação, duplicidade, expiração, regeneração e cancelamento; somente transporte fictício.
- `scripts/verify-finance-commercial-ui.mjs`: Edge desktop 1440×1000, WebKit iPad 768×1024 e WebKit iPhone 390×844, nos temas claro e escuro. Validados ausência de polling, atualização manual e localizada, filtros/página, resolução/cancelamento fictícios, ausência de sobreposição/rolagem horizontal, configuração de integração sem salvamento automático e CEP convencional/PDV/orçamento. Evidências privadas em tmp/finance-commercial-ui/.
- Build Vite e git diff --check. Aviso de tamanho de bundle permanece; otimização geral não integra esta tarefa.

## Referência oficial consultada

[QR Code estático Asaas](https://docs.asaas.com/reference/criar-qrcode-estatico) e [eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas). Emissão de valor fixo, pagamento único e expiração de cinco minutos não foram alterados; nenhum endpoint ou parâmetro bancário foi modificado.

## Publicação

Código, commit e verificação pública serão registrados após a troca dos processos. Rollback operacional: restaurar controle-os-backend e controle-os-frontend para C:/Users/Win 10/Documents/Controle-OS/tmp/bank-manual-resolution (revisão 5b91f69), sem reverter dados ou schema.
