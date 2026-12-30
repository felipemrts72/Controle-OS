# P0 — Salvamento do produto operacional

## Por que a correção anterior foi insuficiente

A mensagem exata tinha uma ocorrência no backend, em `assertProductChangeSafety`, sem literal duplicado no frontend. É utilizada por `saveProduct` (`PUT /api/products/:id`, chamado por Estoque → Produtos → Editar → Dados completos do cadastro) e pela organização de produtos. O editor de árvore usa outra rota: `PUT /api/products/:id/tree`.

A correção anterior retirou `type` da comparação física, mas manteve `deactivating || physicalChange && previous.measurement_unit_code` consultando orçamentos abertos e bloqueando a gravação inteira. Os únicos campos capazes de gerar aquela mensagem eram unidade efetivamente diferente e `is_active: true → false`; custo, peso, volumes, setor, referência, roteiro e componentes não participavam dessa comparação. Valores numéricos e seus formatos não acionam essa proteção.

Reprodução comprovada com backend anterior e payload integral capturado do formulário: produto fictício UN ligado a orçamento aberto; salvar sem alterações retornou 200; mudar unidade para KG retornou 409 com a mensagem exata. Isso comprova a falha remanescente sem atribuir o problema a cache. O bundle público anterior era byte a byte igual ao build anterior; PM2 apontava para `commercial-p0-release`, onde a condição remanescente estava presente. O payload específico da tentativa do administrador não foi fornecido; não foi presumido qual produto ou campo ele alterou.

Consulta de leitura aos produtos vinculados a orçamentos também encontrou cadastros antigos com unidade nula. Nesse caso, a exigência de unidade no formulário/normalizador impedia manutenção sem regularização, embora não fosse a mesma mensagem 409. Não foram modificados registros reais para investigar.

## Regra corrigida

- A mera existência de orçamento aberto não bloqueia mais alteração da unidade padrão nem manutenção cadastral. A consulta de orçamentos fica restrita à desativação explícita, com mensagem específica; não é executada em edições comuns.
- Unidade é comparada por identidade central normalizada, tolerando representações equivalentes. Atribuir a primeira unidade a cadastro legado não é tratado como conversão de uma unidade anterior inexistente.
- Cadastro existente sem unidade pode ser salvo mantendo a ausência quando ela já existia. Campo omitido mantém a unidade anterior. Cadastro novo continua exigindo unidade; apagar unidade existente continua inválido. Referências com quantidades continuam exigindo unidade válida.
- Permanecem proteções de exclusão/desativação, mudança real de unidade com produção ativa e dependências de árvore. Permissões, regras próprias de referências, custos e tipos continuam validadas.
- Modal de etapa passa a ser renderizado fora do formulário principal e interrompe a propagação de submit. Salvar uma etapa atualiza o rascunho; o produto só é enviado no botão Salvar produto. O formulário principal ignora submit de subformulário.
- Nenhuma alteração nos serviços de geração de produção, snapshots personalizados, botão de recarga de planejamento ou TVs.

## Evidências e testes específicos

`verify-product-save-p0.mjs` usa navegador Edge, formulário completo compilado, rotas HTTP/autenticação reais e cópia privada local `olimen_p0_test_*`. Bloqueia outras escritas de navegação e registra o payload/resultado dos PUTs em `before.json` e `after.json`.

Resultado final: 17 verificações de fluxo, 12 PUTs 200 e uma rejeição 409 esperada de unidade com produção ativa. Casos separados: sem alterações; alteração de unidade com orçamento; unidade nula sem alterações; primeira unidade; somente tipo; marcar referência; adicionar referência; roteiro; componentes; reabrir e conferir persistência; preservar itens comerciais; recarregar e salvar planejamento pelo botão do orçamento; editar tipo, desmarcar referência sem dependentes e editar roteiro padrão com OP existente. Tarefas existentes e os dois planejamentos permaneceram idênticos após as edições do cadastro padrão.

Cinco testes direcionados adicionais aprovados: comparações de campos omitidos, preservação cadastral/comercial, planejamento personalizado, recarga e produção idempotente. Build aprovado (aviso preexistente de chunk grande), sintaxe do backend e `git diff --check` aprovados. Nenhuma migration necessária.

Limitação: validação do formulário no Edge desktop; não houve nova rodada mobile, testes gerais ou escrita em produção. O teste antes/depois usa fixtures fictícias e a reprodução antes usa o checkout anterior preservado. A identificação exata da tentativa particular do administrador depende do produto/payload informado por ele.

Publicação e verificação dos processos, código e bundle constam em `deployment.json` e `public.json`.
## Publicação confirmada

Commit funcional `2ede8c2`, enviado ao develop e publicado em 30/12/2026 às 14:19 UTC. Backend reiniciado (PID 3732) e frontend reiniciado (PID 17436), ambos online no checkout `product-save-p0-release`, configuração PM2 salva. O horário de início dos processos é posterior ao código/build finais. Conferidos o hash do serviço corrigido, a ausência da mensagem antiga e o ramo restrito à desativação.

Bundle público `/assets/index-dibclO2B.js` idêntico byte a byte ao build. Seis GETs aprovados: saúde e consulta de produto no backend direto, proxy e domínio público. Nenhum PUT/POST de produção usado na conferência; zero gravações em registros reais e nenhuma operação bancária. Não houve migration.
