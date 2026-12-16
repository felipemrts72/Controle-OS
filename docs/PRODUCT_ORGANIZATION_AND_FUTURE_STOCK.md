# Organização cadastral e futura implantação de estoque

## Estrutura encontrada em 15/12/2026

O cadastro central existente é `measurement_units`; `products.measurement_unit_code` referencia seu código. As precisões comercial e industrial são campos independentes. A validação comercial usa a configuração central; a árvore continua usando suas quantidades industriais.

Existe uma sequência `products_internal_code_seq`, utilizada na criação operacional contextual pelo Comercial, com tentativa de reserva e prevenção de colisões. Códigos históricos alfanuméricos permanecem válidos. A organização cadastral permite preencher códigos individualmente e valida unicidade, sem renumerar a base. O código comercial e a numeração comercial são identificadores diferentes.

A inspeção complementar de `information_schema.columns` não encontrou tabelas ou colunas com nomes relativos a stock, inventory, warehouse, armazém, estoque, movimentação, reserva, saldo ou quantidade disponível. A busca nos serviços e migrations encontrou referências a saldo financeiro e quantidades ainda não expedidas, sem evidência de um livro de movimentos físicos. Isso não demonstra saldo físico zero.

`saleDelivery` controla quantidades de entrega em relação à venda. `sold_items` e `internal_tasks` representam demanda e execução de produção. Componentes e nós de árvores descrevem composição. Os itens de compras e seus recebimentos documentam aquisições. Nenhum desses mecanismos deve ser somado para presumir um saldo físico confiável.

As ordens consultadas continuam distribuídas em 2 `in_progress`, 51 `shipped` e 52 `deleted`. A consulta foi somente de leitura. A ausência de vínculo comercial permanece permitida e não classifica uma ordem como incorreta.

## Proposta para a próxima etapa

1. Definir locais físicos e a unidade de contagem de cada produto regularizado. Qualquer conversão de unidade exige fator explícito, vigência e aprovação.
2. Abrir uma sessão de inventário com data de corte, contagens por produto/local, recontagem e aprovação. Ausência de contagem significa desconhecido.
3. Aprovar o saldo inicial por produto/local e registrá-lo como movimento de abertura. Registrar responsável, data, evidências e justificativa.
4. Implementar um livro imutável de movimentos com quantidade industrial decimal, produto, local, unidade, origem, chave idempotente, ator e instante. Correções usam movimentos compensatórios; não alteram lançamentos antigos.
5. Registrar entradas por recebimento de compras; saídas por expedição confirmada; transferências como pares de movimentos na mesma transação; ajustes por aprovação administrativa.
6. Separar reservas de movimentos físicos. Reservar após confirmação comercial, liberar em cancelamento e consumir na expedição. Disponibilidade = saldo físico aprovado menos reservas vigentes, segundo política explícita.
7. Consumir matéria-prima conforme apontamento real de produção e versão congelada da árvore. Registrar perdas e devoluções separadamente. Entrada de fabricados exige conclusão e local de destino explícitos.
8. Manter saldo materializado reconciliável com o livro de movimentos, bloqueio por produto/local, política de saldo negativo, estoque mínimo e alertas. Reconciliar periodicamente compras, fabricação, expedição e inventário.

Esta etapa não cria saldos, movimentos físicos nem inventário fictício.

## Mesclagem suportada

A ferramenta identifica referências por chaves estrangeiras do banco, apresenta os impedimentos e oferece execução apenas para secundários sem referências e com unidade/tipo compatíveis. O principal deve estar ativo. A transação bloqueia os produtos, repete a inspeção, desativa os secundários e grava o vínculo ao principal no livro de mesclagens e na auditoria. Não há alteração de quantidade ou exclusão física.

A recuperação restaura a situação anterior somente quando os secundários não foram alterados depois da execução. Grupos com árvores, documentos ou outras referências nos secundários permanecem bloqueados até existir uma estratégia específica e testada para esses vínculos. Nenhuma mesclagem real é executada durante o desenvolvimento ou publicação.
