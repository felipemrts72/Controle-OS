# Peças de reposição, PDV e Cobranças emitidas — 29/12/2026

## Causas verificadas

- **Conclusão do PDV:** o diálogo principal usa `overflow:hidden` e limite de altura; a área `.pdv-result` não tinha `flex:1`, `min-height:0` e rolagem própria. Conteúdo extenso ficava inacessível. Agora há cabeçalho e rodapé fora da área central rolável.
- **Venda 847:** consulta somente leitura confirmou três condições: boleto 1/1, outro boleto independente 1/1 e dinheiro. A repetição de “Parcela 1” era ambígua, sem erro nos identificadores ou valores. O título agora associa o identificador da parcela ao snapshot da condição: “Condição 1 · Parcela 1/1” e “Condição 2 · Parcela 1/1”.
- **Cobranças emitidas:** antes desta entrega, o domínio já servia `/assets/index-btrfiBss.js`, idêntico ao build de `5ce8a8d`, contendo `IssuedChargesPage` e “Atualizar lista”. A rota real é `/financeiro/cobrancas`; não se confunde com `/financeiro/receber`. Não foi constatada publicação antiga no servidor. Não há evidência suficiente para afirmar a causa da divergência vista na sessão do administrador. A rota foi validada sem polling em testes e recebe nova validação pública nesta publicação. O HTML passa a exigir revalidação para reduzir permanência de versões antigas em novas navegações; abas já abertas precisam ser atualizadas.
- **WebKit:** dentro do novo diálogo, o seletor perdia foco antes do clique na opção. Impedir o `mousedown` padrão na lista preserva a seleção sem alterar a pesquisa. Testado também por toque. O seletor de relacionamento recebe aparência controlada para evitar corte do texto nativo do Safari.

## Implementação

- Modal compartilhado em criação/edição de orçamento e PDV; reutiliza identidades e vínculos existentes. Nenhuma referência ou quantidade cadastrada foi reconstruída.
- Seletor limitado a identidades marcadas como referência e ativas em um dos cadastros associados; pesquisa normalizada existente preservada.
- A pesquisa comercial existente aceita referência opcional, incluindo equipamento e todos os relacionamentos. `related_only` retorna exclusivamente os vínculos para o modal, com código, nome, preço, unidade e quantidade padrão comerciais. Produto comercial ativo permanece elegível com operacional ausente ou inativo.
- Modal apresenta peças/componentes/acessórios por padrão, variantes em filtro separado, pesquisa interna, seleção individual/coletiva sobre resultados filtrados, seleção persistente na pesquisa, confirmação na troca de equipamento e validação central das unidades. Edição de quantidade não grava cadastro. Valores NUMERIC do banco como `2.000000` são convertidos para edição como `2`, removendo somente zeros decimais; o padrão persistido permanece intacto.
- Inclusão simultânea preserva itens e ordenação. Duplicados oferecem soma à linha existente, preservando preço/desconto, ou nova linha com preço vigente carregado. Permissões comerciais e validações do servidor permanecem aplicadas.
- Estoque `/produtos` combina referência compartilhada com os filtros existentes.
- PDV envia `promised_date`, campo interno já utilizado no orçamento e no acompanhamento da venda; disponível nas quatro modalidades. Consulta e edição posteriores permanecem nos fluxos existentes da Central de Vendas. Nenhuma data foi preenchida em vendas antigas.
- Conclusão do PDV mostra resumo financeiro, previsão, todas as condições e recebimentos alocados, cobranças identificadas por condição/parcela e ações documentais existentes. PDFs mantêm “Cartão de crédito — 6x”.
- Cobranças emitidas mantém carregamento inicial, filtros/paginação, atualização manual e atualização individual localizada; botão com texto estável, indicador de carregamento separado e grade com quebra de linha e separação entre banco e recebimento.
- Nenhuma migration. Nenhum endpoint, parâmetro ou processo bancário externo foi modificado. Webhooks, conciliação, expiração, fabricação, estoque e painéis de TV preservados. Venda 582 não foi alterada.

## Validação

- `scripts/test-product-references-isolated.mjs`: esquema fictício e rollback; referências, H6/H-6/H3.5/H3,5, vínculos compartilhados, quantidades distintas, precisão, concorrência, catálogo e busca comercial; inclusão de comercial sem operacional e com operacional inativo.
- `tests/sparePartsPersistence.test.js`: dados fictícios com rollback; inclusão de múltiplos produtos no orçamento e PDV; itens existentes; previsão persistida nas quatro modalidades e refletida em `sale_hub`; nenhuma cobrança ou ordem criada pelos cenários.
- Seleção final de 22 testes passou: unidades, inclusão, duplicados, parcelas, logística, cartão/PDF, ordenação e persistência. Outros 13 testes documentais passaram na execução inicial; dois casos compatíveis de `directSalePdv` passaram.
- Teste antigo “PDV usa orçamento interno...” falha ao solicitar pagamento futuro sem cliente identificado. Mesma falha reproduzida em `5ce8a8d`; regra comercial preservada.
- O caso integrado “códigos comerciais em busca...” de `financeCommercialCorrections` exige banco cujo nome comece por `codex_`; a proteção de ambiente o bloqueou antes de alterações. Foi excluído da seleção final; testes específicos desta entrega cobrem busca, persistência e rotas por esquema/transação isolados e GETs reais. Não houve chamada bancária nos testes.
- `verify-spare-pdv-ui`: Edge e WebKit, desktop 1366×900, iPad vertical 768×1024 e iPhone 390×844, claro/escuro. Criação e edição de orçamento, inclusão no PDV, previsão, todas as modalidades de pagamento, 2/6/12 cobranças, acesso à última cobrança, cabeçalho/rodapé visíveis, ações acessíveis, ausência de polling e atualização localizada do Financeiro. Após correção do foco, WebKit repetido nas seis configurações e Edge novamente no desktop.
- `verify-spare-filters-ui`: seis configurações WebKit, inclusive toque; Estoque, filtro comercial combinado, confirmação de troca, quantidade inválida, soma/nova linha e geometria de modal com 25 itens. Inspeção visual de capturas; ajuste final do seletor conferido no iPhone claro/escuro. Emulação por navegador; não houve acesso a dispositivos físicos.
- `verify-spare-backend`: 10 GETs autenticados contra a aplicação nova, sem iniciar workers; referências, buscas de orçamento/PDV, Estoque, resumo/parcelas da 847 e listagem financeira.
- Build aprovado (aviso preexistente de chunk grande); sintaxe de backend e `git diff --check` aprovados.

## Publicação

A implementação foi enviada a `develop` em `4146071`, seguida de `ddf40ef`, que normaliza as quantidades NUMERIC. Produção confirmada em **29/12/2026 às 20:45:26 UTC**, com código `ddf40ef` e asset `/assets/index-Dv3FVNR1.js` idêntico byte a byte ao build local.

Backend direto (3333), frontend/proxy (4173) e domínio público responderam HTTP 200. As 22 verificações GET abrangeram saúde, referências, busca de orçamento/PDV, Estoque, resumo da venda 847, unidades e Cobranças emitidas. Os dois processos `controle-os-backend` e `controle-os-frontend` estão online no worktree `tmp/spare-parts-release`; configuração salva no PM2. Ambiente e uploads preservados.

A navegação pública em WebKit/iPad confirmou `/financeiro/cobrancas`, criação de orçamento, o diálogo real de Nova venda e seu modal de peças, a seleção de referência com validação das quantidades reais e `/produtos`. Cobranças emitidas realizou uma carga inicial, exibiu “Atualizar lista” e permaneceu sem recarregamento periódico durante a observação. Nenhuma gravação foi permitida pelo teste; pulsos automáticos do calendário foram bloqueados apenas na sessão de teste. Não houve emissão, cancelamento ou movimentação bancária de teste.

As evidências estão em `deployment.json` e `public.json`. O diretório principal e suas alterações anteriores permanecem preservados; entrega em worktree próprio. A conclusão com múltiplas cobranças foi exercitada na interface integrada com APIs fictícias, sem concluir vendas reais em produção.

**Após a publicação, atualizar a aba aberta do sistema para carregar a nova versão.**
