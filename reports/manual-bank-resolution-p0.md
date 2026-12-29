# Resolução manual de conferências bancárias — P0

Entrega limitada à resolução administrativa excepcional de cobranças, ao desbloqueio do fluxo comercial existente e à conciliação posterior. Base: develop cc48cc2. As alterações anteriores do diretório de trabalho original foram preservadas em seu lugar; esta entrega está em worktree próprio.

## Causa da venda nº 582

Consulta não destrutiva em 29/12/2026: venda confirmada; Pix de R$ 1,00; cobrança d767b816-23ff-4342-b6c0-4207dcc0f941; tentativa em 18/12/2026 17:46:19 UTC; external_id e external_status ausentes; nenhum dado de pagamento; nenhuma correspondência entre os 20 eventos bancários disponíveis da integração. O histórico contém pedidos de cancelamento desde 18/12, inclusive em 29/12.

Uma consulta GET ao Asaas por externalReference retornou data vazia e hasMore=false. O worker preserva attempted_at para impedir reemissão duplicada: ao não localizar a cobrança, retorna à situação uncertain; também não consegue confirmar o cancelamento sem localizar a identidade bancária. Essa combinação explica a trava persistente. A resposta original da emissão não foi preservada; portanto não é possível afirmar se houve timeout, recusa ou outra falha naquela primeira chamada. Não foi feita emissão, exclusão, cancelamento ou movimentação bancária nesta investigação.

## Solução

- Ação compartilhada em Comercial → Vendas → Financeiro, Financeiro → Cobranças emitidas e diretamente no modal de cancelamento.
- Três decisões, observação opcional e declaração obrigatória de responsabilidade para encerrar a pendência. Manter pendência preserva a trava e também gera auditoria.
- Permissão finance.charges.resolve_manual, concedida apenas ao perfil admin por padrão, validada na interface, middleware e serviço. Outros perfis só poderão receber acesso pela estrutura explícita de permissões existente.
- Auditoria inclui usuário, data/hora, venda, cobrança, registro anterior, decisão e observações. Identificadores, dados e histórico da emissão permanecem preservados.
- manual_resolution identifica a declaração administrativa. O estado técnico cancelled torna a tentativa inativa para as regras comerciais já existentes; a interface mostra **Conferência manual concluída** e a decisão, sem atribuí-la à API. external_status não é alterado pela decisão administrativa.
- Bloqueio para evidências de cobrança ativa, QR ou instruções bancárias emitidas, pagamento, recebimento registrado e eventos bancários financeiros. A resolução não baixa saldo, não emite cobrança, não cancela a venda nem executa operações na instituição.
- Exclusão da tentativa administrativa histórica do índice de tentativa ativa permite preservar um webhook real posterior mesmo quando já existe substituta explícita. As cobranças normais continuam protegidas pelo índice único e pelos locks existentes.
- Webhooks autenticados preservam eventos e idempotência. Eventos posteriores relacionados à tentativa resolvida vão para conferência administrativa e recebem auditoria. A conciliação dessa tentativa faz somente GET; não baixa recebimento, não reativa venda, não devolve valores e não cria outra cobrança. Divergências, inclusive de valor/referência, ficam bloqueadas para revisão.

## Banco e recuperação

Backup customizado verificado pelo pg_restore --list, 200.807.440 bytes, SHA-256 47dba5e3a0dcd2f92d3d3754573983d6603cced9fd31cdb4a084b5f55127bd2f. Arquivo e manifesto permanecem privados em tmp/db-backups/pre-manual-bank-resolution-2026-12-29T14-06-29-871Z.dump[.json].

Aplicação por lista explícita: 20261229_manual_bank_resolution.sql e 20261229_z_manual_bank_resolution_cancellation.sql. Não foram reparados checksums nem reaplicadas migrations anteriores. O status já apresentava divergências antigas em 20261117_employee_payments.sql, 20261130_personal_calendar.sql e 20261208_asaas_guided_setup.sql; foram preservadas.

Rollback operacional: voltar os dois processos controle-os-backend e controle-os-frontend ao worktree anterior C:/Users/Win 10/.codex/worktrees/employees-anonymous-pix/Controle-OS, revisão cc48cc2. As adições de schema são compatíveis com a revisão anterior; não remover a coluna nem dados de auditoria para reverter aplicação.

## Validação

- 24 testes direcionados aprovados: node scripts/test-manual-bank-isolated.mjs. O runner aponta exclusivamente ao banco codex_employee_pix_20261221; os cenários novos usam registros fictícios e transações revertidas. Cobrem decisões, manutenção da pendência, permissão, dados bancários conhecidos, recebimentos existentes, auditoria, preservação de identificador, edição das condições, cancelamento posterior, webhook repetido, substituta, pagamento real posterior sinalizado e cancelamento normal de cobrança ativa descoberta depois.
- Regressões direcionadas: cancelamento Asaas, recuperação de emissão, status Pix/boleto, seleção de instituição e recebimentos imediatos. O teste legado adminSaleCancellation também passou em execução anterior com transação revertida; não integra o runner isolado porque o banco dedicado não contém os grants antigos exigidos por esse fixture.
- Interface com API totalmente interceptada: Edge desktop 1440×1000; WebKit iPad 768×1024; WebKit iPhone 390×844. Confirmados declaração obrigatória, ausência de rolagem horizontal, atualização imediata, ação oculta sem permissão, diálogo dentro do cancelamento, preservação do motivo e ausência de cancelamento automático. Evidências locais: tmp/manual-bank-ui/.
- Build Vite e git diff --check executados. Aviso existente de tamanho de bundle permanece, sem ampliar escopo para otimização geral.

## Procedimento do administrador para a venda nº 582

1. Após a publicação, atualizar a página; se a permissão nova não aparecer na sessão, sair e entrar novamente.
2. Abrir Comercial → Vendas → venda nº 582 e iniciar Cancelar venda. Alternativamente, abrir a aba Financeiro da venda ou Financeiro → Cobranças emitidas e pesquisar 582.
3. Clicar **Resolver conferência bancária** na tentativa de Pix de R$ 1,00.
4. Selecionar **Cobrança não localizada na instituição financeira**; marcar a declaração de conferência direta e responsabilidade; preencher observação se desejar e confirmar a decisão.
5. Verificar **Conferência manual concluída**. A venda continua confirmada até a próxima ação administrativa.
6. No modal de cancelamento, selecionar o motivo, conferir as demais condições existentes e clicar **Confirmar cancelamento**. Se houver outra trava operacional, ela continua exigindo o procedimento normal.

A venda nº 582 não foi resolvida manualmente, cancelada, excluída ou alterada diretamente pela implementação. A decisão e o cancelamento devem ser realizados pessoalmente pelo administrador.

## Referências oficiais consultadas

[Eventos de cobrança e campos payment/externalReference](https://docs.asaas.com/docs/webhook-para-cobrancas), [idempotência dos eventos de webhook](https://docs.asaas.com/docs/eventos-de-webhooks) e [guia de cobranças e recuperação após resposta inconclusiva](https://docs.asaas.com/docs/guia-de-cobrancas). Nenhum endpoint ou parâmetro de emissão foi alterado.

## Publicação verificada

Código publicado: f7cd054451d21bcb67377ba91cd54602221eee71, enviado ao develop do repositório felipemrts72/Controle-OS. A identidade do destino foi conferida pelo conector GitHub: conta conectada proprietária e com permissão de administração/escrita; o bloqueio inicial da revisão automática de push foi resolvido após essa verificação.

Em 29/12/2026, frontend e backend foram trocados para este worktree, com health checks e pm2 save. Domínio público https://os.torneadorauniversal.com.br/api/health retornou HTTP 200; HTML e asset /assets/index-j0Ww7wsj.js correspondem ao build aprovado. A leitura autenticada da cobrança pelo backend retornou o estado esperado. O modal publicado foi aberto e fechado, sem confirmar decisão. Todos os métodos de gravação foram interceptados e bloqueados no navegador; a única tentativa de fundo bloqueada foi /api/calendar/notifications/pulse.

Conferência final de leitura: venda nº 582 confirmed, cobrança uncertain, manual_resolution NULL e zero eventos bank_manual_resolution na auditoria da venda. Nenhuma resolução ou cancelamento foi realizado pelo agente. Evidência privada estruturada: tmp/manual-bank-release-verification.json.
