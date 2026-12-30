# Padronização CONJ → CJ

Solicitação expressa: converter todas as unidades CONJ em CJ e retirar a opção CONJ do sistema.

CJ e CONJ possuem as mesmas precisões (comercial 0, industrial 6, indivisíveis). Trata-se de padronização de código, sem multiplicar/dividir quantidades nem alterar valores ou regras de produção.

Migration aditiva/transacional localiza campos estruturados de unidade em tabelas operacionais e comerciais e chaves de unidade em JSON (planejamentos, snapshots e cache de árvore). Troca somente CONJ por CJ, inclusive nos itens antigos. O cadastro CJ mantém sua identidade e recebe os aliases antigos para compatibilidade de entrada. CONJ é removido do cadastro central, e uma constraint impede sua recriação. Logs/auditorias anteriores e PDFs já armazenados permanecem como emitidos; regenerações passam a usar CJ.

A migration é acompanhada de conferência por chave primária de cada registro afetado: o registro final deve ser idêntico ao original depois de trocar apenas seus códigos de unidade. Isso verifica preços, quantidades, descontos, posições, status, apontamentos, responsáveis, IDs e demais campos. As contagens das tabelas envolvidas também devem permanecer iguais. Falha provoca rollback.

O filtro fixo de Estoque não contém mais CONJ. O seletor mostra CJ mesmo para um valor antigo em memória; o cliente normaliza campos/params de unidade em rascunhos sem alterar nomes ou textos livres. FormData/arquivos são preservados. Backend aceita entradas legadas como alias de CJ, normaliza árvores/planejamentos e rejeita cadastrar novamente o código CONJ.

Testes direcionados aprovados em esquema fictício com rollback: conversão de produtos, comerciais, itens de orçamento, tarefa em andamento, árvore e cache JSON; preservação integral dos demais campos; auditoria antiga intacta; aliases; lista de unidades sem CONJ, inclusive consulta de inativas; bloqueio de recriação; compatibilidade de rascunhos; FormData preservado. Formulário em desktop Edge e iPhone WebKit: valor legado aparece como CJ, salva CJ e preserva nome/valores, sem rolagem horizontal. Build aprovado com aviso preexistente de chunk grande. Sintaxe e `git diff --check` aprovados.

Backup completo verificado antes da migration. Evidências de aplicação, quantidades reais e publicação: `migration.json`, `deployment.json` e `public.json`.

Publicado em produção e no develop no commit `cfbeb1e`, em 30/12/2026 às 15:47 UTC. Convertidos 5 produtos operacionais, 1 comercial, 5 itens de orçamento, 1 unidade de tarefa, 1 nó de árvore e os campos correspondentes de planejamento/snapshot/cache. A conferência por registro confirmou que todos os campos não relacionados à unidade ficaram idênticos. Não restam códigos CONJ nos campos de unidade pesquisados; o cadastro central CONJ foi removido.

Backend/frontend PM2 online; lista pública, inclusive unidades inativas, contém CJ e não contém CONJ. Os cinco produtos convertidos foram conferidos pela API pública. Bundle `/assets/index-BPHGkR_F.js` idêntico ao build. Os aliases de entrada legados resolvem para CJ. Nenhuma alteração de quantidades, valores financeiros, andamento de produção ou arquivos PDF armazenados.
