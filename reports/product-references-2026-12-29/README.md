# Produtos de referência — Etapa 1

Implementação publicada no commit fe0bd8c, enviado para develop, a partir da revisão 576ac9d, em worktree separado. As alterações locais anteriores do diretório principal foram preservadas.

## Funcionalidades

- Marcação manual de produtos comerciais e operacionais como referência, inclusive sem vínculo entre os módulos.
- Identidade central compartilhada quando há vínculo comercial/operacional explícito; sem duplicar referência. Configurações conflitantes bloqueiam a alteração do vínculo. O botão “Carregar referências do produto operacional vinculado” permite revisar os dados antes de salvar.
- Vários vínculos por produto, com variante, peça de reposição, acessório ou componente; quantidade padrão inicial 1, unidade do cadastro e observação opcional. Validação da precisão das unidades compartilhadas, duplicidade, auto-vínculo e revisão concorrente.
- Seletores pesquisáveis apresentam somente referências. Busca por nome/código normaliza H6, H-6, H3.5 e H3,5.
- Filtro no Catálogo Comercial inclui o próprio equipamento e os vínculos reais, combina pesquisa, status, catálogo técnico, ordenação e paginação. “Todos os produtos de referência” remove a restrição; “Produtos sem referência” exclui equipamentos marcados e produtos vinculados.
- Desmarcação de referência usada é bloqueada. Auditoria das alterações. Nenhuma demanda, composição, movimentação ou interface de peças em orçamento/PDV foi adicionada.
- No novo produto operacional, a seção fica junto do cadastro inicial. Em produtos existentes, abra “Dados completos do cadastro”.

## Migration e backup

Migration exclusiva: 20261229_product_references.sql. Cria product_reference_identities e product_reference_links, com chaves estrangeiras, unicidade do par produto/referência e índice reverso. Não marca, exclui nem modifica produtos existentes.

Backup custom do PostgreSQL realizado antes da aplicação: pre-product-organization-2026-12-29T18-02-41-036Z.dump, 202.310.510 bytes; índice de recuperação verificado; SHA-256 39eec2d09523cef605c0de447943b10268b0744e500ab540717e8c9e2bf4066f. Arquivo privado em tmp/db-backups do worktree de publicação (fora do Git).

O status identificou três divergências históricas de checksum em 20261117_employee_payments.sql, 20261130_personal_calendar.sql e 20261208_asaas_guided_setup.sql. Foram preservadas. O aplicador desta entrega executa somente a nova migration, sem repair/replay do histórico.

## Validação

- scripts/test-product-references-isolated.mjs: esquema fictício isolado e rollback integral; marcação, independência dos módulos, referências exclusivas, pesquisa normalizada, múltiplos equipamentos, quantidades distintas, precisão, persistência e novo salvamento sem recarregar, edição/remoção, duplicidade, auto-vínculo, desmarcação protegida, concorrência, compartilhamento/conflitos e catálogo combinado/paginado/ordenado.
- scripts/verify-product-references-ui.mjs: 48 verificações de página, APIs totalmente simuladas; Chromium/Edge e WebKit; desktop 1366×900, iPad 768×1024 e iPhone 390×844; claro/escuro. Catálogo, ficha comercial, ficha operacional e criação operacional, sem transbordamento horizontal. Inclui seleção, quantidades, remoção, salvamento repetido e recarga.
- Regressões relacionadas: 28 testes passaram em productEditing, productTree, catalogQuickProduct, commercialOperationalProducts, commercialQuantity e nos dois casos compatíveis de catalogConsolidation. Após os últimos ajustes de integração, os seis testes de productTree/catalogQuickProduct/commercialOperationalProducts foram executados novamente e passaram.
- Três casos antigos de catalogConsolidation falham também na revisão anterior de produção 576ac9d, com os mesmos erros: expectativas de criação implícita de gêmeo e cadastro rápido sem unidade. Não foram alterados nesta etapa.
- Build de produção aprovado; aviso existente de chunk grande. git diff --check aprovado.
- Publicação verificada em 29/12/2026 às 18:58 UTC: backend direto (3333), frontend/proxy (4173) e domínio público retornaram HTTP 200 para saúde, seletor e catálogo. Acesso anônimo ao seletor retornou 401. O asset público /assets/index-btrfiBss.js coincide com o build local. Ambos os processos PM2 estão online no worktree product-references-release; configuração salva com pm2 save. Evidências em public-verification.json e deployment.json.

## Como começar

1. Abra a ficha do equipamento no Comercial ou Estoque, marque “Utilizar como produto de referência” e salve. Nenhum equipamento foi marcado automaticamente.
2. Abra a peça ou variante, vá a “Produtos de referência”, adicione o equipamento, tipo, quantidade e observação, e salve. Repita para outros equipamentos quando necessário.
3. Quando Comercial e Estoque estiverem vinculados, os dados são compartilhados. Ao criar um vínculo novo com classificações já cadastradas, use o botão de carregar referências e revise; conflitos não são mesclados silenciosamente.
4. Em Comercial → Catálogo, selecione “Produto de referência”, combine os demais filtros e clique em “Buscar”.
