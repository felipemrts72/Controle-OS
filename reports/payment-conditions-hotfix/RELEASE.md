# Correção urgente das condições de pagamento

Commit funcional: `9a73d24` — enviado para develop e publicado.

Causa confirmada: `changePaymentType` e os campos de quantidade/data limpavam o cronograma com `installments: []`. No backend, arrays vazios eram considerados uma lista explícita de parcelas e comparados com a quantidade (1 ou 3), provocando o erro “Informe todas as parcelas da condição de pagamento”. A prévia visual calculava os valores sem enviar essas parcelas; a mensagem de fechamento verificava apenas a soma das condições. Cheque também estava incorretamente classificado como modalidade não parcelável.

Correções:

- Array vazio ou ausente solicita geração automática. Listas preenchidas são validadas sem descartar valores e datas individuais. Metadados de instituição sem valores explícitos continuam compatíveis com a geração bancária existente.
- Validação e cronograma compartilhados entre frontend e backend, com condição, modalidade, campo e diferença monetária identificados. O formulário permanece aberto, preserva os dados e posiciona o erro. Divergência da soma destaca os valores das parcelas; a indicação de fechamento positivo considera a validade do cronograma.
- Cheque disponível no PDV e Orçamentos, com descrição, valor/percentual, quantidade padrão 1, primeiro vencimento e intervalo padrão 30 dias. O intervalo é exigido somente para múltiplas parcelas e aceita dias corridos inteiros de 1 a 36500. A prévia permite editar cada valor e vencimento. As datas geradas são persistidas na estrutura existente; ao reabrir, o intervalo é inferido dos primeiros vencimentos, preservando as datas individuais, inclusive quando irregulares.
- Crédito à vista e parcelado com quantidade padrão 1, divisão exata dos centavos e recebimento comercial integral na data atual. Cheques permanecem pendentes de confirmação efetiva; não são tratados como dinheiro nem enviados à Asaas.
- Quantidade ausente em condições antigas é inferida das parcelas existentes ou como uma parcela. A troca de modalidade limpa campos incompatíveis. Nenhuma regularização de recebimentos ou alteração de registros históricos foi executada.

Testes:

- 33 testes direcionados aprovados: Pix, cheque único, cheques independentes, parcelamento em 15/30/45/60 dias, centavos, edição de vencimentos, mensagens específicas, crédito à vista/três parcelas, PDV e regras de recebimento.
- Orçamento fictício de R$ 230.000,00 reproduzido: Pix de R$ 100.000,00 e quatro cheques de R$ 32.500,00 nos vencimentos solicitados. Salvamento, edição, duplicação, PDF e conversão aprovados. Salvar orçamento não criou venda, recebimento ou cobrança bancária.
- Fixtures executadas em transações encerradas com rollback. Asaas inteiramente simulada nos testes de boleto/Pix dinâmico. Não foram usadas vendas nem cobranças reais.
- 36 cenários de interface aprovados em desktop, iPad e iPhone, incluindo cheques no PDV, prévia de R$ 32.500,00 por parcela, edição individual e crédito nos Orçamentos. APIs interceptadas, sem operações reais.
- Build e git diff --check aprovados. Permanece o aviso preexistente do Vite sobre tamanho do bundle; nenhum trabalho de empacotamento fora do escopo foi realizado.

Publicação:

- Backend e frontend PM2 online, sem reinicializações por falha, no checkout `C:\Users\Win 10\.codex\worktrees\payment-conditions-hotfix\Controle-OS`. Configuração salva com pm2 save.
- `/api/health` público e frontend HTTP 200. Asset público `/assets/index-BkOeD1MJ.js` corresponde ao build local. Rotas do PDV conferidas com payloads inválidos, sem criar registros.
- Checkout anterior preservado para retorno; `.env` fora do Git e uploads persistentes mantidos por junction.
- Nenhuma alteração de esquema, migração ou backup de banco necessários. Não houve mudança de endpoints ou parâmetros Asaas, permissões financeiras ou demais módulos.

Limites: continua fora do escopo uma gestão completa de cheques e recebíveis das operadoras. A confirmação/compensação de cheques segue o recebimento financeiro autorizado existente. Os testes de geração de PDF usam a prévia do mesmo serviço documental, sem persistir uma emissão oficial real.
