# Complemento P0 — Caso Moinho Universal H-1

A identificação enviada pelo administrador permitiu localizar uma segunda proteção, além da trava de orçamento já removida. Consulta exclusivamente de leitura confirmou no H-1 (`1eefd4f9-a0c3-4ef7-b073-5b1b0a2871a0`): cadastro global KIT/Plasma; raiz da árvore já UN/Solda; componente “Moinho Universal H-1 (Plasma)” KIT/Plasma; nenhuma OP ativa. Nenhum cadastro real foi alterado.

A proteção anterior tratava qualquer presença de árvore como impedimento para mudar a unidade global. Assim, recusava inclusive alinhar o cadastro à unidade já utilizada na própria composição. O mesmo bloqueio existia sem depender de orçamento aberto.

Ajuste restrito ao serviço de segurança: alteração efetiva de unidade verifica as ocorrências do próprio produto nas composições, comparando a unidade informada com a unidade de cada ocorrência. A simples existência de sua árvore e das linhas de seus componentes não gera bloqueio. Referências legadas como material de outro produto e ocorrências com unidade incompatível continuam protegidas. Desativação e produção ativa mantêm as proteções anteriores. Nenhuma unidade, setor, componente ou planejamento é atualizado automaticamente.

Teste `verify-product-root-p0.mjs`: reprodução pelo formulário completo com fixtures globais KIT/Plasma, raiz UN/Solda, componente KIT/Plasma e orçamento personalizado previamente salvo. Backend anterior retorna 409 pela árvore; corrigido retorna 200 para UN/Solda. Árvore e snapshot do orçamento permanecem idênticos. Recarga pelo botão, com confirmação cancelada e depois aceita, mantém raiz UN/Solda e componente KIT/Plasma, IDs, quantidades e total. Tentativa de unidade KG incompatível continua recusada. A fixture cria o orçamento antes de introduzir a divergência cadastral, reproduzindo a sequência histórica sem contornar as validações comerciais na criação do orçamento.

Cinco testes adicionais direcionados de comparações, planejamento e produção idempotente aprovados. Build, sintaxe do serviço e `git diff --check` aprovados. Frontend não teve mudança de código neste complemento; o build anterior e o atual são idênticos. Sem migration. Não foram realizados testes gerais, escritas em registros reais ou operações bancárias.

Evidências: `before.json`, `after.json`, `deployment.json`, `public.json`.

Publicado no develop e em produção no commit `f2c2886`, em 30/12/2026 às 14:38 UTC. Backend e frontend reiniciados e online no PM2. Verificação do código em execução, seis consultas HTTP de leitura e comparação byte a byte do bundle público aprovadas. O cadastro real do H-1 permanece inalterado para edição pelo administrador.
