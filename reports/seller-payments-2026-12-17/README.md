# Pagamentos comerciais e cancelamento administrativo — entrega publicada

Publicado em https://os.torneadorauniversal.com.br em 17/12/2026 UTC (16/12, horário local), conforme `docs/DEPLOYMENT.md`.

## Autorização: emitir, alterar e cancelar são ações diferentes

A falha do vendedor vinha de `createDirectSale`: boleto/Pix exigiam `finance.charges.issue` antes de iniciar a transação. Na consulta direcionada dos dois dias anteriores, não foram encontrados orçamentos internos ou cobranças parciais desse perfil.

A nova permissão **`commercial.sales.charges.issue` permite emitir cobranças novas vinculadas às próprias vendas**. O backend verifica também a autorização de venda/conversão e o proprietário da venda. Ela não autoriza modificar valor/vencimento de boleto emitido, administrar bancos/credenciais, estornar ou cancelar cobranças financeiras em geral. As rotas financeiras mantêm suas permissões próprias. A reexecução de emissão devolve a cobrança existente; não altera seus valores ou vencimentos. Esse comportamento foi testado explicitamente.

A conferência pública revelou que `finance.charges.cancel` já estava concedida ao perfil Vendedor. A presença anterior foi confirmada lendo somente `role_permissions` do backup pré-migração. Essa autorização antiga foi preservada, sem ser incorporada à nova emissão comercial. Configuração de contas e integrações continua negada ao Vendedor.

## Cancelamento pelo Administrador

Faltava `commercial.sales.cancel` no perfil Administrador. O usuário raiz tinha uma exceção própria; administradores de perfil não recebiam essa autorização. A migração concede somente essa permissão específica ao perfil `admin`, sem retirar validações de recebimentos, produção, cobranças, confirmação e concorrência.

O teste cancelou somente uma venda fictícia em transação com rollback. Nenhum teste cancelou a venda real #236. A consulta final mostra essa venda cancelada, com auditoria `Venda cancelada` por perfil `admin` às 01:23:40 UTC, após a publicação.

## Campos compartilhados entre PDV e Orçamentos

| Modalidade | Campos apresentados |
|---|---|
| Dinheiro | Valor e data do pagamento |
| Pix convencional | Valor e data do pagamento |
| Pix dinâmico | Valor e pagamento imediato; sem data ou parcelas |
| Débito | Valor e data do pagamento |
| Crédito | Valor, data do pagamento e quantidade de parcelas |
| Boleto | Valor, parcelas, primeiro vencimento e datas/valores individuais |

A data do pagamento começa no dia atual e é apenas informação comercial: não registra uma baixa financeira. Datas de recebimento da operadora não são solicitadas ao vendedor. O pagamento único acompanha o total; o misto mostra saldo a distribuir. Foi corrigida uma disputa de atualização ao voltar de pagamento misto para uma modalidade única, que podia conservar um valor parcial.

O componente compacto de campos é compartilhado. Orçamentos armazenam a intenção de Pix dinâmico, mas salvar/gerar PDF não emite cobrança. A conversão escolhe a instituição autorizada e usa a data corrente para o Pix imediato. Parcelas de boletos preservam datas/valores informados. Itens e dados permanecem após erro; a chave idempotente da venda é reutilizada.

## Instituições

As duas entradas Asaas eram integrações da mesma conta: uma de produção ativa e outra Sandbox desabilitada. Nenhuma conta ou integração foi excluída. As opções comerciais agora compartilham a mesma consulta, somente com produção ativa, homologada e habilitada. Boleto e Pix usam os padrões configurados; ausência/conflito de padrão bloqueia com mensagem objetiva, sem escolher a primeira conta disponível. O vendedor não precisa escolher banco. Troca da instituição padrão é restrita a responsáveis financeiros e validada no backend.

## Pix de balcão: cinco minutos

O prazo é persistido no servidor em `finance_charges.pix_expires_at`, somente para novos Pix comerciais de balcão. O modal mostra QR, copia e cola, valor e contador; consulta os estados automaticamente e apresenta confirmação de recebimento. O servidor continua trabalhando mesmo se o navegador fechar.

A API de cobrança comum da Asaas não fornece um parâmetro para expiração curta desse QR. Por isso, um worker restrito aos Pix de balcão confere o provedor a cada cinco segundos e solicita a exclusão somente da cobrança ainda não paga após o prazo. A exclusão é confirmada por nova consulta. Indisponibilidade/resposta incerta mantém a pendência e bloqueia regeneração; o contador sozinho nunca autoriza emitir outra cobrança.

Regenerar exige cobrança expirada e cancelamento confirmado, mantendo venda e parcela. Há bloqueio transacional da venda, índice de uma cobrança ativa por parcela e vínculo único da substituição, evitando duplicação por cliques/repetições. Pagamento localizado durante o cancelamento impede novo Pix. O recebimento usa o fluxo existente, com verificação de saldo e chave idempotente; não há estorno automático.

O QR deixa de ser apresentado ao expirar ou ao receber confirmação. A exclusão bancária pode ocorrer alguns segundos após os cinco minutos, conforme o ciclo do worker e a resposta externa. Em falha do provedor, o sistema mantém a conferência e não declara cancelamento falso. Cobranças históricas sem esse prazo não são canceladas retroativamente. A configuração existente de baixa automática foi preservada e está habilitada na integração de produção consultada.

Documentação oficial consultada: [criar cobrança](https://docs.asaas.com/reference/criar-nova-cobranca), [QR dinâmico](https://docs.asaas.com/reference/obter-qr-code-para-pagamentos-via-pix) e [excluir cobrança](https://docs.asaas.com/reference/excluir-cobranca). Excluir cobrança não é estorno.

## Testes e publicação

- **18 testes de backend aprovados**, direcionados a autorização comercial, propriedade da venda, padrão bancário, emissão/repetição, imutabilidade de boleto existente, expiração/regeneração, pagamento durante cancelamento, recebimento idempotente, orçamento/conversão e cancelamento administrativo.
- **20 cenários de interface aprovados**, Chromium desktop e WebKit iPhone: campos por modalidade, parcelas de boleto, pagamentos mistos, preservação após erro, modal Pix, expiração, bloqueio, regeneração e confirmação. APIs/cobranças simuladas. Não foi repetida a matriz de 96 cenários.
- Verificações públicas: identidade/permissões reais de Vendedor e Administrador de perfil, acesso negado à administração bancária, uma opção de produção, fonte bancária compartilhada, revisão administrativa da venda indicada e correspondência de asset. Smoke obrigatório de rotas (13 verificações) e interface publicada (sete configurações, dados de cliente simulados) aprovados.
- Build e `git diff --check` aprovados. Permanece o aviso existente de chunk grande. Nenhuma cobrança real foi emitida pelos testes; dados financeiros de testes ficaram em transações com rollback e chamadas Asaas foram substituídas por mocks.

Backup pré-migração: `tmp/db-backups/pre-product-organization-2026-12-17T01-15-40-123Z.dump`, 178.317.599 bytes, SHA-256 `dd2b9b72cd88ccc07142dcb2e4b0f1bd22db92cccbb351f1ab554278a349ed8e`. Catálogo de restauração verificado; arquivo privado não versionado.

Migração aplicada: `20261217_seller_payments_pix_counter.sql`, por aplicador específico com verificação de backup/checksum e transação. Acrescenta a permissão comercial, o cancelamento no perfil Administrador, metadados de pagamento e controle/indexação do Pix. Zero migrações pendentes; três divergências históricas de checksum foram preservadas, sem reparo/reaplicação.

Commit de implementação enviado a develop: `cc02211`. Relatório/verificação têm commit adicional de documentação. Backend e frontend apontam para `C:\Users\Win 10\.codex\worktrees\seller-payment-fix\Controle-OS`, online e sem reinícios espontâneos. `.env`, uploads e diretório persistente de férias preservados; `pm2 save` executado. Asset público conferido: `/assets/index-rBwgsz_t.js`.

A emissão real pela Asaas não foi feita durante o desenvolvimento. O funcionamento externo de uma cobrança real deve ser acompanhado na homologação normal do usuário, sem confundir sucesso dos mocks com pagamento real.
