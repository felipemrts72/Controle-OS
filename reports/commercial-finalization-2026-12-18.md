# Finalização comercial e integração financeira — 18/12/2026

Implementação baseada em `origin/develop` (4bbe716), preservando a revisão já publicada de permissões contextuais, Pix de balcão com validade de cinco minutos, expiração, cancelamento confirmado e regeneração. O diretório original, com alterações anteriores, foi preservado. Não foi necessário publicar novamente esse estado antigo: os recursos operacionais já estavam versionados em develop.

Funcionalidades entregues:

- Recebimentos manuais de hoje registrados na transação comercial, no PDV e na conversão de orçamento, usando `sale_receipts` e `sale_allocations`. Usuário, horário, modalidade, parcela, valor e origem da declaração ficam registrados. A autorização de finalização não concede acesso ao recebimento manual de outras vendas.
- Crédito parcelado recebido comercialmente quando o pagamento é de hoje, preservando o parcelamento no snapshot. Datas futuras permanecem pendentes; nenhuma rotina temporal foi criada para quitar parcelas. Nenhum recebimento histórico foi regularizado retroativamente.
- Boleto e Pix integrado separados dos pagamentos declarados. Pix integrado confirmado gera recebimento idempotente, inclusive sem exigir um segundo clique do vendedor. O prazo operacional de cinco minutos continua restrito ao Pix de balcão.
- Conclusão comercial com total recebido, saldo e situação consultados no mesmo financeiro; PDFs continuam apenas consultando os recebimentos existentes.
- Cancelamento integrado com pré-validação de permissões, produção, expedição e recebimentos; cobranças canceladas e verificadas antes da venda. Estados financeiros persistentes permitem retomar falhas parciais. Pagamento identificado interrompe a conclusão. Não há estorno ou devolução bancária automática.
- Cancelamento individual com motivo e confirmação bancária, também dentro da venda; preservação da venda, saldo e histórico.
- Renegociação preserva os recebimentos anteriores, bloqueia saldo com cobrança ativa e registra pagamentos manuais confirmados de hoje. Boleto, Pix dinâmico e pagamentos mistos reutilizam a seleção e emissão bancária existentes.
- Ações da Central de Vendas com identidade primária azul. Contas a receber com indicadores, filtros e tabela responsiva; valores originais, recebidos e pendentes separados. Cobranças emitidas com parcela comercial, data brasileira, pesquisa, filtros e acesso à venda.

Validação:

- 27 testes direcionados aprovados. Fixtures existentes ampliadas para modalidades manuais, crédito parcelado, datas futuras, repetição da requisição, PDF sem novos recebimentos, perfil vendedor, conversão, emissão de orçamento sem cobrança, cancelamento individual/integrado, falha parcial e retomada, troca de modalidade, preservação de crédito e consistência dos indicadores.
- Asaas simulada por transporte interceptado; operações no banco dos testes encerradas com rollback. Nenhuma emissão, alteração, baixa ou cancelamento bancário real foi executado pelos testes. Venda nº 302 e cobrança real não utilizadas.
- 20 cenários existentes de interface PDV/Pix aprovados com APIs simuladas.
- Contas a receber e cobranças verificadas em desktop, iPad e iPhone, claro e escuro, sem rolagem horizontal da página ou erros JavaScript. Capturas em `tmp/finance-finalization-ui/`, fora do Git.
- Build aprovado. `git diff --check` aprovado. Aviso de tamanho de bundle do Vite permanece; não foi feita refatoração de empacotamento fora do escopo.

Publicação:

- Commits funcionais: `2d58cb5` (backend e testes) e `782531c` (interfaces). Ajustes finais de alinhamento e filtros acompanham este relatório.
- Envio para develop efetuado. PM2 frontend/backend apontam para `C:\Users\Win 10\.codex\worktrees\commercial-finalization\Controle-OS`; configuração salva com `pm2 save`.
- Backend local e público: `/api/health` HTTP 200. Frontend público HTTP 200; conferência do asset com o build local. Rotas públicas do PDV verificadas com payload inválido, sem criar registros. Novas rotas financeiras autenticadas verificadas somente em leitura.
- Checkout anterior preservado em `C:\Users\Win 10\.codex\worktrees\seller-payment-fix\Controle-OS` para retorno. `.env` não versionado; uploads persistentes preservados por junction.
- Nenhuma migração nova, migração pendente ou alteração de esquema nesta entrega. Backup/migração de banco não necessários. `migrate:status` aponta 79 aplicadas, 0 pendentes e três divergências históricas de checksum (`20261117_employee_payments.sql`, `20261130_personal_calendar.sql`, `20261208_asaas_guided_setup.sql`); nenhuma foi reparada ou reaplicada.

Limites de homologação: operações reais de banco ficam para validação manual do administrador. A entrega não inclui taxas, antecipações ou liquidação de recebíveis das operadoras de cartão. O cancelamento depende de confirmação efetiva da instituição; indisponibilidade conserva a venda ativa.

A integração mantém o DELETE da cobrança e a consulta GET de confirmação conforme a [documentação oficial de exclusão](https://docs.asaas.com/reference/excluir-cobranca) e de [consulta de cobrança](https://docs.asaas.com/reference/recuperar-uma-unica-cobranca).
