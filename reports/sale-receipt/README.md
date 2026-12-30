# Comprovante comercial de venda — 30/12/2026

## Causa da inconsistência da venda 881

Consulta exclusivamente de leitura confirmou: venda 881 originada do orçamento comercial 414; produtos R$ 12.720,00; descontos por item R$ 0,00; desconto geral R$ 720,00; frete R$ 0,00; total R$ 12.000,00. Venda e orçamento possuem os mesmos valores. A conversão não perdeu o desconto. O gerador desenhava os itens e somente o total final, omitindo os descontos gerais no resumo.

O novo PDF da própria venda 881 foi gerado apenas por leitura e inspecionado visualmente: uma página A4, subtotal R$ 12.720,00, desconto geral R$ 720,00, total R$ 12.000,00, recebido R$ 3.500,00 e saldo R$ 8.500,00. Nenhum valor financeiro foi atualizado.

## Correções

- Ficha da venda: menu “Comprovante da venda” junto de Orçamento e Ações, com Visualizar comprovante, Baixar PDF e Imprimir comprovante. A aba Documentos mantém as ações. Ambos usam o mesmo componente de ações e o mesmo endpoint/gerador de PDF, também compartilhado pelo PDV e venda concluída.
- Resumo financeiro: subtotal bruto dos produtos, descontos por item, desconto geral, consolidação informativa quando ambos existem, acréscimos/frete apenas se registrados e positivos, total final, recebido e saldo. A consolidação não é subtraída novamente. A composição é validada com aritmética inteira em centavos contra os itens e cabeçalho armazenados; divergência gera mensagem objetiva, sem fabricar desconto ou modificar finanças.
- Configurações da empresa: seção Documentos comerciais, texto multilinha de declaração e aceite (até 10.000 caracteres), prévia em texto, salvamento pelo botão existente e restauração do padrão com confirmação. Usa a permissão administrativa `company_settings.edit`, validada no servidor. O texto inicial é exatamente o anterior.
- Cada nova geração lê o texto vigente. Identificação da empresa continua usando o snapshot da venda/orçamento. Observações da venda, números financeiros e assinatura permanecem separados. Nenhuma rotina reescreve PDFs/arquivos já armazenados, anexos ou documentos arquivados. Downloads antigos continuam iguais; gerar novamente cria um novo PDF com a configuração atual, conforme explicado na interface.
- Diagramação local ao comprovante: unidade mais larga (PAR/KIT/CONJ inteiros), títulos e espaçamentos compactos, entrega agrupada, títulos com espaço para o início do conteúdo, quebra controlada de textos longos com cabeçalho e rodapé em todas as páginas e reserva para assinatura. Identidade Torneadora Universal, cartão “6x” e natureza comercial não fiscal preservados. Não houve alteração nos helpers de outros PDFs.

## Testes e publicação

- `test-sale-receipt.mjs`: nove cenários em base isolada com dados fictícios: sem desconto, desconto individual, geral, ambos/frete, valores equivalentes aos da 881, unidades PAR/KIT/CONJ, PDV com ambos os descontos, declaração personalizada/histórico preservado e observações/declaração extensas. Pagamentos parciais e mistos, cartão 6x, campos inválidos e recusa de totais inconsistentes também conferidos. Casos curtos em uma página; caso extenso em cinco páginas, com paginação e limites de texto verificados.
- PDFs renderizados com Poppler e revisados visualmente, incluindo a venda 881 por leitura, cenário fictício equivalente, unidades e páginas de continuação/assinatura. Não há cortes ou sobreposições nas amostras.
- `verify-sale-receipt-ui.mjs`: desktop Edge, iPad e iPhone WebKit, claro/escuro (seis configurações). Visualização, download e acionamento de impressão pelo mesmo endpoint; acesso mantido em Documentos; prévia, confirmação de restauração cancelada/aceita, salvamento e reabertura das configurações; ausência de rolagem horizontal e erros de página. PUT de configurações por usuário sem permissão retorna 403.
- Build aprovado com aviso preexistente de chunk grande; sintaxe dos módulos e `git diff --check` aprovados.
- Migration aditiva `20261230_sale_receipt_declaration.sql`: uma coluna TEXT nullable em company_settings; fallback mantém a declaração anterior. Backup completo de 208.348.805 bytes, hash e conteúdo verificados antes da migration. Valores anteriores da empresa e finanças da 881 conferidos antes/depois e preservados. Evidências em `migration.json`.

Limitações: emulação WebKit, sem aparelho iOS ou impressora física. Fluxo de impressão validado pelo carregamento do mesmo PDF no iframe de impressão. Escritas de testes apenas na cópia isolada; nenhuma cobrança emitida, recebimento lançado ou dado financeiro real alterado. Em produção houve somente a migration administrativa autorizada e verificações de leitura.

Publicação e comparação do bundle público serão registradas em `deployment.json` e `public.json`.

## Resultado em produção

Commit funcional `d4857ac`, enviado ao develop e publicado em 30/12/2026 às 15:36 UTC. PM2 backend (PID 15268) e frontend (PID 20752) online no checkout sale-receipt-release, configuração salva, ambiente e uploads preservados.

Nove verificações públicas aprovadas: saúde, configurações da empresa e PDF 881 no backend direto, proxy e domínio público. O PDF corrigido da 881 possui uma página nos três acessos. Bundle `/assets/index-CTlbP1HR.js` idêntico byte a byte ao build. Valores financeiros da 881 conferidos novamente antes/depois da geração pública e intactos; nenhuma requisição de escrita financeira, recebimento ou cobrança foi realizada.
