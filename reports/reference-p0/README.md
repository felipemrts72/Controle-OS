# P0 — Confirmação comercial de peças por referência

## Causa exata e origem

A consulta anterior identificava o produto relacionado por `COALESCE(cp.operational_product_id,cp.id)`. Assim, **todos os comerciais ligados ao mesmo operacional herdavam a classificação e a quantidade daquele operacional**, sem distinguir em qual ficha comercial o administrador havia confirmado a associação. A ficha comercial também lia essa identidade compartilhada, tornando a herança aparentemente uma classificação do próprio comercial.

Referência exata do H-3.5: `d7e64a7c-2177-4b4c-b7d2-08dbc1ee7b21`.

| Comercial indevido | Vínculo operacional existente | Confirmação comercial que originou a herança | Quantidade herdada |
|---|---|---|---|
| 80 — Alimentador para britador | `162af0a3-7b3c-4f9b-bf45-88b92efea6a5` — Lateral Superior Grande | Código 79 — Lateral Superior Média; auditoria `21503fb7-dcc6-4371-a285-358a2c326abb`, seguida por `fc59b54f-536e-4212-bba9-b098164126b9` | 2 UN |
| 58 — Britador 30-20 | `7bf63d1b-2932-4449-bc70-de0730e7b605` — Telhado Completo | Código 66 — Telhado Completo; auditoria `e6df10a0-ac5b-4c12-900d-3bb01bf4c718` | 1 UN |

Os pares de auditoria foram comprovados por ID de identidade, ID do comercial, ator e timestamp da mesma transação. Não há gravação de compatibilidade H-3.5 confirmada especificamente para 80 ou 58. Não foi utilizada árvore de fabricação, semelhança de nomes/códigos nem associação a outro equipamento. Não há JOIN cartesiano: o erro era a expansão de uma identidade operacional para vários comerciais.

Catálogo Comercial, orçamento e PDV utilizavam a mesma condição compartilhada; portanto, o Catálogo também estava exposto ao problema. Não foi criada uma exceção por código, nome ou preço.

## Regra corrigida

- O registro central de referências continua sendo `product_reference_identities`, com os mesmos IDs. Os vínculos operacionais originais continuam em `product_reference_links`.
- A migration aditiva `20261229_commercial_reference_confirmation.sql` registra a confirmação por **ID comercial exato** em `commercial_reference_configurations` e `commercial_reference_links`. Aproveita exclusivamente as configurações comprovadamente salvas na mesma transação de uma ficha comercial, sem inferência pelo vínculo operacional atual. Casos ambíguos não são aproveitados automaticamente.
- A migration não atualiza, exclui ou recria produtos, identidades ou vínculos antigos; não altera nomes, códigos, unidades, preços, quantidades padrão nem árvores. A preservação é conferida por contagens e checksums antes/depois na mesma transação. O backup completo verificado precede a aplicação.
- Catálogo, pesquisa convencional de orçamento e PDV usam a mesma condição comercial. O equipamento principal exige marcação comercial confirmada; relacionados exigem o par exato comercial/referência confirmado. A situação operacional não exclui um comercial ativo confirmado, e um operacional compartilhado não concede compatibilidade a outro comercial.
- O modal usa os mesmos vínculos comerciais, excluindo o equipamento principal e respeitando os tipos escolhidos. **Selecionar todas as peças de reposição adiciona somente `spare_part`** dos resultados filtrados; componentes/acessórios/variantes continuam disponíveis para seleção explícita conforme o filtro.
- Antes de incluir, o modal consulta o servidor novamente. O servidor valida referência exata, produto ativo, unidade e precisão centrais, quantidade positiva e versão da confirmação/tipo/quantidade padrão/nome/código/preço/vínculo operacional. Relação ausente ou desatualizada bloqueia toda a inclusão com HTTP 409; não há inclusão parcial. A validação não grava dados.
- A ficha comercial passa a mostrar somente suas confirmações. O botão existente de carregar referências do operacional permanece como revisão explícita, seguida de salvamento. Alterações operacionais não sobrescrevem as quantidades comerciais confirmadas, nem salvamentos comerciais sobrescrevem os vínculos operacionais.
- O filtro do Estoque mantém sua fonte operacional e os filtros existentes. Seleção individual, edição de quantidade, subtotais, duplicados, permissões, ordenação e fluxos comerciais anteriores permanecem disponíveis.

## Revisão cadastral manual necessária

Os vínculos comerciais/operacionais de **80** e **58** têm descrições incompatíveis e devem ser revisados pelo administrador. O **79** tem nome comercial “Lateral Superior Média” e operacional “Lateral Superior Grande”; essa diferença também foi registrada para revisão. Nenhum desses cadastros foi corrigido automaticamente. A compatibilidade comercial explicitamente salva do 79 permanece válida na seleção, com sua quantidade cadastrada.

## Testes direcionados

- `test-reference-p0-isolated.mjs`: 20 verificações em esquema fictício com rollback integral: recuperação apenas de confirmações comerciais; referências exatas; 80/58 fictícios com operacional incorreto; comercial sem operacional; múltiplas referências e quantidades 2/4; independência de alterações operacionais/comerciais; igualdade Catálogo/orçamento/PDV; equipamento principal; variantes/componentes; inativos; validação vigente; bloqueios de referência diferente, relacionamento removido/alterado e dados comerciais alterados; preservação de Estoque e registros antigos.
- `test-product-references-isolated.mjs`: regressões atualizadas para exigir confirmação comercial; referências exclusivas, normalização H6/H-6/H3.5/H3,5, precisão, concorrência, inclusão/remoção explícita e adoção de identidade sem alteração automática dos vínculos operacionais.
- Sete testes de unidades, representação NUMERIC, inclusão, duplicados e identificação de parcelas passaram.
- `verify-reference-p0-ui.mjs`: 12 configurações Edge/WebKit, desktop 1366×900, iPad vertical 768×1024 e iPhone 390×844, claro/escuro, inclusive toque. Modais integrados de orçamento/PDV, seleção coletiva somente de `spare_part`, bloqueio HTTP 409 sem inclusão, revalidação antes de adicionar e quantidades preservadas. APIs fictícias, sem conclusão de venda.
- Build aprovado (aviso já existente de chunk grande), sintaxe de backend e `git diff --check` aprovados.
- Em produção, a verificação dirigida compara as três APIs, confirma exclusão de 80/58 e preservação de 154/104/70/79/81, valida sem gravação, verifica Estoque e exercita os modais reais com rascunhos locais descartáveis. Nenhuma venda real é concluída; nenhuma cobrança é emitida ou cancelada e nenhum estoque é movimentado.

## Publicação

Evidências finais: `migration.json` (backup e preservação), `deployment.json` (commit e PM2) e `public.json` (bundle e validação pública). As alterações do diretório principal permanecem preservadas; correção em worktree isolado.

Após publicar, **atualizar a aba do sistema** para carregar o novo bundle e os novos tokens de confirmação. Seleções abertas na versão anterior devem ser refeitas.

## Resultado confirmado em produção

Código publicado em develop: **3310621**. Verificação pública concluída em **2026-12-29T21:32:18.693Z**, com o asset **/assets/index-CwT_fSJq.js** idêntico byte a byte ao build local. Backend direto, proxy/frontend e domínio público passaram em 32 verificações dirigidas. Ambos os processos PM2 estão online no worktree reference-p0-release, com configuração salva e uploads/ambiente preservados.

O H-3.5 retornou os códigos comerciais **154, 104, 70, 79, 81, 153, 65, 17, 67, 155, 66**. Os códigos **80 e 58 foram excluídos** da seleção por ausência de confirmação comercial própria. Os modais reais de orçamento e PDV, em WebKit/iPad vertical, selecionaram os 11 registros spare_part e passaram pela revalidação do servidor antes de inclusão apenas em rascunhos locais descartáveis. Nenhum orçamento ou venda foi salvo e não houve operação bancária ou de estoque.

A migration registrou 13 configurações e 11 vínculos comerciais comprovados pela auditoria. As 13 identidades compartilhadas, 11 vínculos originais, 155 produtos comerciais, 229 produtos operacionais, 153 catálogos, 26 unidades e as duas tabelas de árvore/componentes mantiveram exatamente as contagens e checksums anteriores. Não houve correção cadastral de 80, 58 ou 79.

Backup privado verificado: pre-reference-p0-2026-12-29T21-21-52-568Z.dump, 205.334.947 bytes, em tmp/db-backups deste worktree; hash e preservação registrados em migration.json.
