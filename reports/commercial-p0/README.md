# P0 comercial, fabricação e mobile — 30/12/2026

## Causas e correções

- Orçamento e PDV exibiam um segundo pesquisador de referência no formulário principal. Removidos somente esse controle e seu filtro local; modal de peças, confirmação comercial exata, quantidades padrão e revalidação do commit 3310621 permanecem. Catálogo e Estoque não foram modificados.
- Entrega repetia endereço e expunha logística no orçamento. O endereço do cliente é sugerido e persistido pelo servidor; a opção de endereço diferente expande os campos e permite retornar ao endereço cadastrado. Endereços antigos diferentes são reconhecidos e preservados. Transportadora, pesos, volumes e contato ficam disponíveis na venda; dados anteriores são mantidos no payload. Não há exigência nova para orçamento sem endereço ou retirada. Cadastro do cliente não é alterado. Previsão e planejamento preservados.
- O componente de parcelas usava `valor || 1`, impedindo manter vazio/zero. Agora preserva a string digitada e usa teclado numérico; validação compartilhada recusa cartão vazio, zero, decimal e acima de 12. Edição de condições da venda também preserva vazio e zero até validação. Cheque/boleto mantêm seus limites e cronogramas.
- O resumo compartilhado do cartão dividia centavos em grupos. Agora retorna somente `Nx`, mantendo intactos total, recebível, datas e cálculo financeiro. PDFs usam a mesma apresentação simples.
- A trava operacional considerava `type` uma característica física e comparava unidade mesmo se omitida. Agora apenas alteração efetiva de unidade e desativação acionam as proteções. Tipo e configurações padrão podem evoluir com orçamento aberto; proteções de unidade, estoque, árvores, desativação e produção continuam disponíveis.
- Planejamento por item já era um snapshot. Sem plano, a abertura continua buscando o cadastro vigente. Acrescentada a ação individual “Atualizar pelo cadastro do produto”, com confirmação antes de substituir o plano; recarga não solicita salvar a árvore padrão. Não aparece para ordem já vinculada. Mantém identidade, quantidade e demais campos comerciais do item. Quantidades são recalculadas pelos componentes existentes.
- Rodapé mobile no fluxo do formulário, três ações compactas e área segura inferior; datas com largura limitada e tratamento de Safari. Desktop e identidade visual preservados.

## Validação

- 34 testes direcionados aprovados: cartão, cheques, boleto, PDV, logística, PDF e comprovante, reabertura e IDs, pagamento misto com entrada e cartão 6x, endereço cadastrado/alternativo/ausente/retirada, cadastro padrão atualizado, preservação e recarga de personalização, conversão e geração idempotente de produção. Alterar árvore após gerar produção manteve os registros de tarefas idênticos.
- 20 verificações de referências comerciais aprovadas em esquema fictício com rollback.
- 12 configurações Edge/WebKit: desktop 1366×900, iPad 768×1024 e iPhone 390×844, temas claro/escuro. APIs fictícias: seleção coletiva/revalidação/409, quantidades, parcelas apagadas e reescritas, erros para vazio/zero/16, resumo 6x, endereço alternativo, datas sem extravasar, rodapé compacto, confirmação cancelada/aceita na recarga e preservação comercial ao voltar.
- Build aprovado; aviso preexistente de chunk grande. Sintaxe dos serviços alterados e `git diff --check` aprovados.
- Testes integrados executados exclusivamente na cópia privada local `olimen_p0_test_*`, com bloqueio explícito contra execução dos novos testes na base original. Backup privado usado para criar essa cópia; credenciais e dump excluídos do Git. Nenhuma migration de produção necessária.
- O antigo script `verify-quote-manufacturing.mjs` usa inclusão operacional direta, hoje recusada pelo fluxo comercial homologado. Seu cenário foi coberto pelo novo teste `commercialP0Manufacturing.test.js`, usando produto comercial vinculado.

## Limitações

WebKit automatizado em viewports móveis; não houve teste em aparelho físico com teclado iOS. Não foram efetuadas cobranças bancárias reais, alterações de registros reais ou auditoria geral fora do escopo. Evidências de publicação e conferência pública serão registradas em `deployment.json` e `public.json`.
## Publicação confirmada

Código funcional: `7fc46c0`; normalização do teste: `a669d44`. Ambos enviados ao develop. Implantação em 30/12/2026 às 13:33 UTC: backend e frontend PM2 online no checkout isolado, configuração salva, ambiente e uploads preservados.

32 verificações públicas aprovadas (backend direto, proxy e domínio público), bundle `/assets/index-CU37TTei.js` idêntico byte a byte ao build local. Modais reais de orçamento e PDV em WebKit/iPad selecionaram 11 peças confirmadas e revalidaram no servidor; códigos 80/58 continuam excluídos. Zero vendas/orçamentos persistidos nos testes públicos e zero operações bancárias.

Atualizar a aba do sistema para carregar o bundle publicado. As alterações anteriores do diretório principal foram preservadas.
