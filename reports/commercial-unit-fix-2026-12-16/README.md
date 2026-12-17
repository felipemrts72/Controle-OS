# Correções comerciais e PDV — publicação de 16/12/2026

Publicado em https://os.torneadorauniversal.com.br a partir do checkout isolado `C:\Users\Win 10\.codex\worktrees\commercial-unit-fix\Controle-OS`. Alterações anteriores e o checkout original foram preservados.

## Regularização efetivamente executada

- **120 produtos comerciais sem unidade efetiva receberam UN**, reutilizando o cadastro central.
- **27 unidades efetivas já válidas foram preservadas**, passando a ser armazenadas no campo comercial independente: UN (21), KIT (3), CONJ (1), JG (1) e PC (1).
- Total: **147 produtos comerciais com unidade própria válida**. Verificação posterior: **zero sem unidade e zero com unidade inválida**.
- **147 registros de auditoria** guardam usuário administrativo, data, valor anterior, valor novo e motivo. A rotina é transacional, exige backup íntegro para execução e é idempotente. Nova simulação após a publicação encontrou zero registros a alterar.
- Nenhuma unidade operacional, árvore, ordem, documento histórico, venda anterior, saldo ou vínculo foi alterado pela regularização. Não houve exclusão, mesclagem ou desativação.

A cópia das 27 unidades antes derivadas do operacional evita que a separação do campo comercial substitua uma unidade válida por UN. Registros que já possuíam unidade comercial própria são ignorados pela rotina; preservação de KG foi incluída nos testes.

## Correções de comportamento

A ficha do Catálogo permite editar a unidade comercial mesmo com vínculo operacional, usando as unidades ativas do seletor central. A autorização continua sendo `commercial.catalog.edit`, validada no backend; nenhuma permissão de Estoque ou administrativa foi concedida ao vendedor. Foi conferido que o perfil `vendedor` já possui criar, editar e publicar Catálogo e criar vendas.

Salvar somente a ficha comercial não tenta mais criar uma ficha técnica. Quando houver conteúdo técnico novo, seu fluxo de criação permanece disponível. Unidades comercial e operacional podem diferir; a ficha apresenta indicação clara. Não há conversão física implícita; planejamento de fabricação com unidades diferentes requer regra explícita.

PDV e Orçamentos usam a mesma função `searchCommercialQuoteProducts`. Ela consulta produtos comerciais ativos e mantém as restrições existentes de disponibilidade/publicação e vínculo operacional inativo. Retorna código/número comercial, nome, descrição, unidade comercial e preço de referência vigente. A pesquisa por código operacional foi retirada dessa fonte; não existe fallback para produtos somente do Estoque. A pesquisa operacional específica de Estoque/Produção/Árvore/vinculação permanece intacta. Itens manuais continuam disponíveis.

As quantidades usam a unidade comercial: indivisíveis inteiras, KG com até duas casas e demais unidades conforme cadastro central, com validação no cliente e servidor e sem arredondamento silencioso. Alterações de quantidades em orçamentos existentes também são verificadas no cliente. Precisão industrial e árvores permanecem preservadas.

Novos produtos comerciais e itens manuais iniciam em UN, com possibilidade de alteração. Unidade faltante/inválida abre uma correção contextual para quem pode editar o Catálogo, tanto ao incluir produto quanto quando o servidor detecta o problema. Salvar retorna à operação e conserva os itens, preços e demais dados. Sem permissão, a operação informa a necessidade de regularização e o backend bloqueia a edição.

Após login normal, o perfil `vendedor` com permissão efetiva `commercial.sales.create` abre o modal compacto Nova venda, com foco na pesquisa de produtos e consumidor padrão disponível. Não há nomes de funcionários ou IDs fixos. O sinal de abertura é consumido uma única vez; fechar, recarregar ou navegar internamente não o dispara novamente. Administradores e demais perfis mantêm o comportamento anterior. Uma URL direta solicitada antes do login é preservada e não abre o PDV sobre ela.

Esc fecha o PDV vazio imediatamente. Com venda em preenchimento, a confirmação permite cancelar o fechamento e preservar os dados ou confirmar o descarte. Um modal interno é fechado primeiro. O botão global + Nova venda continua disponível para reabrir normalmente.

## Testes direcionados

**13 testes de backend aprovados**: quatro testes novos de regularização/auditoria/idempotência, permissões, fonte comercial/precisão e ciclo de Orçamento; cinco testes existentes de PDV e preparação de boleto; dois de quantidades comerciais; dois de criação/vínculos contextuais do Catálogo.

O ciclo de Orçamento testou produto anteriormente sem unidade, item manual, quantidade, preço, desconto, salvamento, edição, geração do PDF pelo motor comercial e conversão em venda. Preparação de boleto e complementação de cliente passaram. Os testes de banco usaram transações com rollback. Não houve cobrança real, requisição de emissão à Asaas ou venda de teste persistida.

**16 verificações de interface direcionadas aprovadas**, em Chromium e WebKit: login do vendedor/foco, Esc vazio, não reabertura, proteção do rascunho, prioridade de modal interno, correção contextual no PDV e Orçamento, preservação de item/valor preenchido, edição e salvamento da unidade em ficha vinculada sem criação técnica, administrador, usuário sem permissão e URL direta. Todas as APIs dessas verificações foram simuladas. A matriz de 96 cenários não foi reexecutada.

Após publicação, foram realizadas as verificações previstas em `docs/DEPLOYMENT.md`: 13 verificações de rotas e smoke de interface publicado em sete configurações Chromium/WebKit, desktop/iPad/iPhone e temas claro/escuro. Os POSTs foram inválidos ou interceptados; nenhuma venda/cobrança real foi emitida. Não houve erros JavaScript nesses cenários.

Build aprovado e `git diff --check` aprovado. Permanece apenas o aviso existente de chunk JavaScript grande. A verificação pública confirmou a mesma pesquisa em PDV/Orçamentos, um produto anteriormente sem unidade disponível com UN, 147 unidades válidas, 147 auditorias e correspondência do asset `/assets/index-DzXSXUoZ.js` com o build local.

## Backup, commits e publicação

Backup anterior à regularização: `tmp/db-backups/pre-product-organization-2026-12-17T00-44-07-862Z.dump`, 176.814.207 bytes. Catálogo de restauração conferido e SHA-256 `84ed50ddd18674808eca11f98b460e60cebcd61947a38c2087e95a5cb4e58c7f`. O arquivo privado não foi versionado. A data UTC é 17/12; a execução ocorreu em 16/12 no fuso local.

Commit de implementação: `916fcb5` — `fix: decouple commercial units and restore seller quote and POS workflows`, enviado para `develop`. Relatório e evidências têm commit adicional de documentação.

Não foram necessárias novas migrações. Status conferido: zero pendentes; três divergências históricas de checksum continuam preservadas, sem reparo ou reaplicação. Backend e frontend foram trocados nessa ordem, com saúde local verificada antes de avançar, `.env` operacional e uploads persistentes preservados, `VACATION_DOCUMENT_DIR` conferido e `pm2 save` executado. Os demais processos não foram alterados.

Evidências desta pasta: `regularization.json`, `release-verification.json` e `ui-tests.json`. Não contêm tokens, credenciais ou dados pessoais de clientes.
