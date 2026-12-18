# Intervenção visual direcionada

Commit funcional publicado: `4215aa9`.

Alterações:

- Ficha de funcionários: abas em uma linha, sem rolagem vertical interna, espaçamento uniforme, rolagem horizontal suave e fina; seleção mantida visível. Nenhum campo ou dado cadastral alterado.
- PDV: largura proporcional maior no desktop, seções e condições mistas em grades fluidas, parcelas alinhadas, total destacado e rodapé com a ação de finalização acessível. Em telas menores o layout se reorganiza sem rolagem horizontal da página. Os handlers de teclado, fechamento, envio e abertura por perfil foram preservados.
- Pix dinâmico: modal centralizado, valor destacado, QR com proteção branca, contador grande e barra visual do prazo existente. Botão primário de cópia e confirmação visual; o código integral deixou de ser exposto em textarea. Estados recebido, expirado/cancelado, conferência e falha usam os mesmos dados e condições anteriores. Cálculo de tempo, offset de servidor, bloqueios e chamada de regeneração preservados.
- Central de Vendas: indicadores comercial e financeiro separados próximos à identificação, com contraste nos dois temas. O menu Ações existente foi padronizado em azul, com foco visível e ações destrutivas em vermelho; nenhuma ação ou permissão acrescentada.
- Comprovante comercial: cabeçalho, logo congelado do orçamento, dados da empresa/cliente, tabela de produtos e resumo financeiro com os componentes PDF já disponíveis. Quantidades formatadas pela precisão comercial, sem alterar os valores armazenados. Condições recebidas exibidas como recebidas apenas com os registros efetivos; parcelas pendentes mantêm valores e datas. Assinatura prevista para saldo pendente, informações de entrega/retirada, observações e indicação não fiscal preservadas. Tabelas continuam em múltiplas páginas com paginação.

Limites técnicos do escopo: o único serviço backend modificado é o renderizador do comprovante, com consultas SELECT para apresentação de recebimentos por parcela, logo e precisão das unidades. Não houve mudança nos serviços financeiros, autorizações, integrações, webhooks, expiração, geração/cancelamento de cobranças, parcelamento, recebimentos ou registros históricos. Nenhuma migração de banco de dados.

Validação:

- `scripts/verify-visual-polish.mjs`: 16 combinações (Chromium e WebKit; 1440, 1024, 768 e 390 px; claro e escuro). Abas, PDV misto, parcelas, Esc, menu Ações, indicadores e Pix pendente/recebido/expirado/falha/conferência verificados. Todas as APIs interceptadas; nenhuma cobrança ou venda real criada. Cópia validada com código integral fictício e regeneração bloqueada quando o cancelamento não está confirmado.
- `tests/saleCommercialPresentation.test.js`: 6 testes aprovados, incluindo documento imediato, misto, futuro e 95 produtos, soma dos recebimentos consultados, identificação de Pix convencional/dinâmico e quantidades UN/KG/unidade configurável. As fixtures recusam qualquer comando que não seja SELECT.
- PDFs renderizados com Poppler e inspecionados visualmente; texto conferido com PDF.js. Foram revisadas páginas de produtos, continuação e assinatura. Tempos de geração nas fixtures: aproximadamente 20–32 ms nos documentos curtos e 106 ms com 95 produtos, sem contar extração/inspeção de teste. Esses números não são um benchmark de carga de produção.
- Capturas inspecionadas em `tmp/visual-polish/`; PDFs fictícios em `tmp/pdfs/`, ambos ignorados pelo Git. Resultados resumidos das combinações em `ui.json`.
- Build e `git diff --check` aprovados. Aviso preexistente de tamanho do bundle mantido, sem refatoração de empacotamento fora do escopo.

Publicação:

- Enviado para develop e publicado pelo procedimento PM2 existente. Ambos os processos `controle-os-frontend` e `controle-os-backend` online, sem reinicializações por erro, apontando para `C:\Users\Win 10\.codex\worktrees\visual-polish\Controle-OS`; configuração salva com `pm2 save`.
- Frontend público, asset JavaScript e `/api/health`: HTTP 200. Asset `/assets/index-BrwxWtSs.js` igual ao build local.
- PDV publicado aberto e fechado por Esc em 1440 e 390 px, com APIs simuladas e sem erros JavaScript.
- `.env` não versionado; uploads persistentes mantidos por junction. Checkout anterior preservado para retorno. Não foram feitas migrações nem alterações de dados; backup de banco não foi necessário.

A homologação funcional e bancária permanece fora desta intervenção visual, conforme solicitado. Documentos fictícios e estados simulados foram utilizados para não interferir na operação do administrador.
