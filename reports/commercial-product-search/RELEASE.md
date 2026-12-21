# P0 — Pesquisa de produtos comerciais

Commit funcional: `300f946`, enviado para develop e publicado.

Causa efetiva:

- A consulta da seleção excluía um Produto Comercial ativo se o Produto operacional vinculado estivesse inativo (`cp.operational_product_id IS NULL OR p.is_active=TRUE`). O código comercial 15 estava nessa situação e era omitido inclusive ao pesquisar o próprio código.
- O salvamento repetia o bloqueio baseado no vínculo operacional, impedindo comercializar esse Produto Comercial mesmo se fosse selecionado.
- Existia um limite oculto de 40 resultados. Não era a causa da ausência do código 15 na busca exata, mas podia omitir produtos válidos em pesquisas mais amplas.

Correção direcionada:

- Disponibilidade comercial definida por `commercial_products.is_active`. Relacionamentos de Produto operacional, catálogo, versão técnica e unidade continuam opcionais na consulta, sem excluir o Produto Comercial ativo por situação operacional.
- Retirado o bloqueio operacional indevido para itens comerciais no salvamento. Não foram ativados Produtos operacionais nem alteradas regras de produção.
- Removido o corte oculto de 40 resultados; correspondências por nome, descrição e código continuam filtradas e a coincidência exata do código tem prioridade.
- Orçamentos e PDV permanecem usando a mesma função e fonte comercial. Nome, código e unidade vêm do Produto Comercial; preço vem de seu registro comercial em `product_catalogs`, sem usar o preço ou a identidade do Produto operacional.
- Respostas de pesquisa com `Cache-Control: private, no-store`. As duas interfaces cancelam consultas anteriores ao trocar a pesquisa, evitando que uma resposta atrasada substitua os resultados atuais. Falhas reais de pesquisa passam a apresentar mensagem compreensível.
- Preservadas permissões, validação da unidade comercial, regras financeiras, vínculos e registros reais.

Validação:

- `tests/commercialProductSearch.test.js`: teste integrado com fixtures temporárias e rollback. Retorno de 66 correspondências sem corte, produto comercial com operacional inativo, produto sem vínculo/catálogo/SOP/setor/peso, dados comerciais distintos dos operacionais e busca imediatamente após criação/edição das fixtures. Salvamento de orçamento e venda direta comprovados nas fixtures, sem emissão bancária e sem geração indevida de produção.
- `scripts/verify-commercial-product-search.mjs`: conferência das duas APIs para “moinho”, “H-5”, “Moinho Universal H-5” e códigos 6, 7, 15 e 33. Resultados comparados com a consulta direta dos Produtos Comerciais ativos correspondentes, sem paginação oculta; respostas das APIs idênticas.
- Os quatro produtos reais foram encontrados e selecionados pela interface nos Orçamentos e no PDV, antes e depois da publicação. Nome, código, unidade e preço comparados com seus cadastros comerciais. Todas as requisições de gravação foram bloqueadas no navegador: nenhum orçamento/venda real foi salvo pelo teste.
- Os dados dos códigos 6, 7, 15 e 33 foram comparados antes/depois e permaneceram inalterados. Não foi criado produto real nem utilizado item manual como solução.
- Build e `git diff --check` aprovados. Somente testes relacionados à pesquisa foram executados.

Publicação confirmada:

- Frontend e `/api/health` públicos HTTP 200; asset `/assets/index-l2lTRqG-.js` correspondente ao build local.
- PM2 frontend/backend online, sem reinicializações por erro, no checkout `C:\Users\Win 10\.codex\worktrees\commercial-product-search-fix\Controle-OS`; configuração salva com `pm2 save`.
- Checkout anterior preservado; `.env` fora do Git e uploads persistentes mantidos. Nenhuma migração de banco necessária.
- A situação e os vínculos operacionais reais não foram corrigidos ou alterados nesta entrega; sua governança permanece separada da disponibilidade comercial.
