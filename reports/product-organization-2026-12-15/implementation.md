# Entrega publicada — Unidades, organização cadastral e consolidação comercial

Publicação realizada em 16/12/2026 no domínio https://os.torneadorauniversal.com.br seguindo `docs/DEPLOYMENT.md`. Backend e frontend usam o mesmo checkout isolado `C:\Users\Win 10\.codex\worktrees\consolidacao-cadastral\Controle-OS`. O checkout original, suas alterações alheias e os arquivos persistentes foram preservados.

## Acesso às ferramentas

- Configurações → Unidades de medida: `/configuracoes/unidades`.
- Estoque → Organização cadastral: `/organizacao-cadastral`.
- Comparação de duplicidades: `/organizacao-cadastral/duplicidades`.
- Vínculos comerciais: `/organizacao-cadastral/vinculos`.
- Unidades antigas e pendências: `/organizacao-cadastral/unidades`.
- Auditoria: `/organizacao-cadastral/historico`.
- Histórico e recuperação de mesclagens: acessível pela ferramenta de duplicidades.

## Unidades e quantidades

Foi ampliada a tabela existente `measurement_units`, sem cadastro paralelo. Há 26 unidades, incluindo todas as 16 solicitadas. Os códigos preexistentes CONJ, BARRA e CHAPA foram preservados; CJ, BR e CH coexistem sem conversão física implícita. Código único, nome, descrição, situação, fracionamento e precisões comercial/industrial são administráveis com auditoria e permissão `measurement_units.manage`. O código não é renomeado pelo formulário. Não há operação de exclusão física disponível.

Indivisíveis usam precisão comercial zero; fracionáveis começam com duas casas. Precisão industrial independente chega a seis casas e preserva consumo fracionado de componentes indivisíveis na venda. Alterações em quantidades industriais são verificadas no servidor, sem invalidar retroativamente quantidades históricas intactas.

O seletor compartilhado é utilizado em produtos novos/edição, catálogo, criação operacional contextual, árvore, planejamento, compras, PDV, itens manuais de PDV e orçamento e edição cadastral rápida/em massa. Permite busca por código/nome/aliases pelo teclado. A consulta do catálogo de unidades compartilha requisições concorrentes e cache breve, invalidado após edição administrativa.

A validação comercial do frontend e do servidor consulta os metadados centrais. Unidades arbitrárias, quantidades não inteiras para indivisíveis e excesso de casas são rejeitados, sem arredondamento silencioso. Itens manuais novos começam em UN; produtos antigos sem unidade continuam sem preenchimento automático. Novas operações que dependem deles exigem regularização. A unidade de produto comercial vinculado vem do operacional; itens comerciais independentes podem guardar sua própria unidade válida, inclusive KG.

No cadastro operacional atual foram encontrados UN (39), CONJ (5), KIT (4), JG (3), PC (1), G (1) e 166 vazios. Todos os valores preenchidos já são canônicos: nenhum produto precisou ser convertido ou teve unidade alterada pela publicação. Textos históricos `un` e `UND` têm sugestão inequívoca UN no relatório, mas os documentos originais permaneceram intactos. O texto histórico `1` permanece pendente. CJ passa a ser reconhecido após o cadastro central. O relatório completo e atualizável está em `unit-mappings.json` e na interface.

## Central cadastral

Os indicadores consultam a base atual e abrem filas por ativos/inativos, unidade, código, revisão, peso, utilização identificada, duplicidades e vínculos. A tabela oferece edição de nome, código, unidade, tipo, peso, setor, situação e revisão, seleção múltipla, exportação CSV e abertura da ficha completa. Pesquisa, filtros, paginação, seleção e posição são preservados por sessão do usuário.

Alterações em massa aceitam somente os campos explicitamente escolhidos, exigem prévia e confirmação e registram antes/depois, usuário e data. Não permitem repetir o mesmo código para vários produtos. Versões exatas dos registros impedem sobrescrever edição concorrente. Validações de aprovação, setor, custos, unidades, códigos e dependências continuam aplicadas. Desativação não exclui histórico e bloqueia dependências operacionais ativas. Produtos inativos ficam fora das novas seleções comerciais/operacionais por padrão; documentos antigos continuam consultáveis.

Indicadores públicos autenticados após a publicação: 219 produtos, 208 ativos, 11 inativos, 166 sem unidade, 110 sem código, 219 sem peso informado, 33 sem utilização identificada, 32 comerciais sem vínculo e 12 operacionais com múltiplos vínculos comerciais. Esses números diferem do diagnóstico anterior porque são calculados na base atual. Ausência de referência identificada não autoriza exclusão.

## Duplicidades e mesclagem

Os 75 grupos do diagnóstico inicial foram incorporados como referência da análise atualizável, com critérios por nome, especificações, unidade válida e referências. Campos vazios em comum não geram alta confiança. Nomes genéricos e diferenças de modelo/dimensão/material permanecem sujeitos à revisão. Nomes coincidentes são agrupados, evitando uma fila redundante de todos os pares.

A comparação lado a lado inclui cadastro, imagens disponíveis, árvores, vínculos, utilização e demais referências conhecidas. Decisões de distintos, duplicidade confirmada, candidato principal e adiamento são persistidas com impressão dos dados analisados; mudanças posteriores podem reabrir a revisão. Sugestão de principal depende de completude e evidência, sem seleção automática baseada apenas na contagem de uso.

A prévia de mesclagem varre chaves estrangeiras, referências UUID sem constraint e snapshots JSON, apresenta referências e conflitos e repete a análise dentro da transação com bloqueio dos produtos. Execução exige permissão `products.merge.manage`, confirmação e versões esperadas. O caso implementado com segurança consolida secundários sem referências em um principal ativo, com unidade/tipo compatíveis, desativação lógica, vínculo ao principal e livro de auditoria. Recuperação restaura o estado anterior somente se não houve alteração posterior.

Secundários com referências operacionais, históricas, árvores ou outros impedimentos permanecem bloqueados com motivo explícito. Não foi implementado redirecionamento indiscriminado desses vínculos: cada categoria exige estratégia específica antes de liberar execução. Não há soma de saldos, alteração de árvores, demandas em andamento ou snapshots. Mesclagem e recuperação foram executadas somente com fixtures em esquema isolado e rollback. Nenhum produto real foi mesclado ou desativado pela entrega.

## Vínculos, códigos e produção

A fila comercial diferencia sem vínculo, múltiplos vínculos, operacional inativo, unidades incompatíveis, pendentes e revisados. Oferece pesquisa inteligente por nome/código, seleção explícita de operacional, revisão justificada, adiamento e reconhecimento de item que legitimamente não necessita vínculo. Vínculos múltiplos são permitidos. Mudanças incompatíveis com unidades, produção ativa ou catálogos técnicos usados são bloqueadas. Não houve vinculação/desvinculação automática por semelhança textual.

Novos códigos operacionais usam a sequência já existente `products_internal_code_seq`, com verificação de colisões. A regularização dos 110 antigos permanece individual e valida unicidade; nenhum código existente foi renumerado. Código comercial permanece separado. Criação contextual no Comercial e em Compras exige unidade central válida; salvar item manual no Catálogo não cria operacional automaticamente.

O histórico de ordens oferece filtros reais por status, vínculo comercial, período, produto e setor. Permanecem 2 `in_progress`, 51 `shipped` e 52 `deleted`. Nenhuma ordem foi alterada. A ausência de vínculo comercial em ordens antigas continua permitida. A interface da árvore, TVs, painéis e alarmes não foi redesenhada.

## Fluxo comercial e financeiro

Orçamentos e catálogo reutilizam o campo monetário brasileiro do PDV. Pagamento único acompanha o total; pagamentos mistos preservam distribuição explícita. O método da parcela é respeitado independentemente da condição à vista/parcelado, por ajuste da view `sale_installments`, sem alterar snapshots.

Conversão por boleto/Pix integrado verifica os dados reais do cliente antes de registrar a venda. Dados faltantes abrem a complementação contextual e a conversão continua com os dados comerciais preservados. O snapshot de cliente do orçamento antigo não é regravado; a venda nova usa o cadastro completado. Consumidor padrão continua permitido nas formas convencionais.

A finalização de PDV e orçamento utiliza a emissão automática existente, preservando conta explicitamente escolhida, integração autorizada, idempotência, reconciliação de respostas incertas e recebimentos existentes. Cobrança emitida não equivale a recebida. Falhas preservam venda e parcelas e permitem consultar/reprocessar pendências sem repetir cobranças confirmadas. Os testes usam integração simulada; nenhuma cobrança real foi emitida.

A conclusão mostra número, cliente, total, comprovante, parcelas, vencimentos, estados, links oficiais, linha digitável e Pix copia e cola/QR quando retornados pela Asaas. Consulta de situação é somente leitura. Linha digitável é obtida do endpoint oficial e invalidada quando necessário; nunca é inventada. Boletos abrem individualmente o documento oficial do provedor. Agrupamento de vários boletos em um PDF único não está disponibilizado, pois exigiria obtenção/autorização e composição desses documentos externos.

Comprovantes incluem empresa, cliente, unidade/quantidade, valores, descontos, métodos, parcelas, instituição selecionada e entrega. Para boletos incluem ciência das condições e campos de assinatura, sem afirmar quitação. Visualizar, imprimir e baixar são ações distintas com bloqueio durante processamento.

Documentação oficial consultada: https://docs.asaas.com/reference/criar-nova-cobranca, https://docs.asaas.com/reference/criar-novo-cliente, https://docs.asaas.com/reference/obter-linha-digitavel-do-boleto e https://docs.asaas.com/docs/cobrancas-via-boleto. Não foram alteradas credenciais, ambientes ou configurações de juros/multa.

## Desempenho

O problema reproduzido foi transferência de PDFs com fotografias PNG grandes e logotipo repetido, e não geração de cinco minutos no servidor. Os orçamentos A/B/C passaram de 32,27/44,37/5,33 segundos para 2,61/2,59/0,52 segundos na medição HTTP pública. Otimização preserva os originais e hashes, usa JPEG de alta qualidade para fotos opacas, mantém transparência e reutiliza imagens e prévias com invalidação por conteúdo. PDFs históricos oficiais não são regravados.

Na interface pública, feedback de 1–3 ms, download iniciado em 0,43–2,96 s e preparação de impressão em 0,67–2,01 s. A impressão física e interação com o diálogo não foram medidas. As metas foram atingidas nessas amostras, sem garantia universal por conexão/equipamento. Não havia cobrança real disponível para medir a latência dos boletos da Asaas. O relatório `performance.md` detalha protocolo, tamanhos, SQL, CPU/memória e limites.

## Testes e publicação

- 57 testes direcionados aprovados na validação da entrega: unidades/precisões, permissões, edição, duplicidades, regras de mesclagem, PDF/imagens/cache, vínculo contextual, itens manuais KG, conversão, escolha bancária, recuperação financeira simulada, cancelamento/Pix, logística e fabricação. Os cinco testes de PDV e cinco de organização/permissões foram reexecutados nas correções finais.
- Três verificações transacionais isoladas aprovadas: migrações/cadastro central/compras, organização/auditoria/concorrência e mesclagem/recuperação/bloqueios. Fixtures descartadas por rollback; não se organizou a base real.
- Matriz visual: 96 cenários com APIs simuladas, Chromium e WebKit, desktop/iPad vertical/horizontal/iPhone e temas claro/escuro. Inclui edição, comparação, bloqueio de mesclagem, persistência de revisão, busca de unidade por nome e conclusão comercial simulada.
- Pós-publicação: 13 verificações de rotas, sete configurações de navegador/dispositivo com temas claro e escuro, sem erros JavaScript; POSTs inválidos ou interceptados, nenhuma venda/cobrança de teste real.
- Build Vite aprovado e `git diff --check` aprovado. Permanece aviso de chunk principal grande, sem erro de compilação.
- Verificação pública autenticada aprovou unidades, organização, duplicidades, auditoria, ordens em andamento, banco e correspondência do asset `/assets/index-D0LfMMo7.js`. Acesso anônimo às ferramentas retornou 401.

Backup anterior às migrações: `tmp/db-backups/pre-product-organization-2026-12-16T15-05-04-695Z.dump`, 176.792.159 bytes, SHA-256 `c87df191b69864388a3a9b1c3db8b17af4fdb97b3346a7a8a602cfd793e7e1e6`, catálogo de restauração validado. O backup privado não foi versionado.

Oito migrações novas foram aplicadas em transação por allowlist explícita no script de entrega, que exige backup recente e hash íntegro. Permanecem três divergências históricas, não reparadas/reaplicadas: `20261117_employee_payments.sql`, `20261130_personal_calendar.sql`, `20261208_asaas_guided_setup.sql`. Status final: 78 aplicadas compatíveis, zero pendentes e três divergências anteriores preservadas.

Commits de implementação enviados a develop: `d95a51b` (unidades/organização/consolidação), `3f0c31f` (PDF/desempenho), `18faf99` (entrega/instituição nos comprovantes), `6848009` (filas de incompatibilidade e revisão comercial). Relatórios e evidências têm commit adicional de documentação.

PM2 foi atualizado primeiro para backend e depois frontend, usando os mesmos arquivos `.env` e uploads persistentes; `VACATION_DOCUMENT_DIR` conferido; `pm2 save` executado. Houve um 502 transitório na consulta imediatamente após reinicialização; nova verificação com os serviços inicializados confirmou saúde local e pública, sem rollback necessário. Os demais processos PM2 não foram alterados.

## Estoque futuro e limites operacionais

O diagnóstico complementar não encontrou um livro confiável de saldos/movimentações físicas. Isso não indica estoque físico zero. A proposta em `docs/PRODUCT_ORGANIZATION_AND_FUTURE_STOCK.md` cobre locais, inventário, abertura aprovada, entradas/saídas, reservas, consumo, fabricados, transferências, ajustes compensatórios e histórico auditável. Não foi implementado controle completo de saldos nesta etapa.

A regularização dos registros reais e decisões de duplicidade continuam sob controle administrativo, conforme solicitado. Mesclagens de produtos referenciados permanecem bloqueadas por integridade. A integração externa foi verificada com testes simulados e documentação; emissão financeira real e tempos do provedor aguardam homologação específica, sem emissão automática de teste em produção.
