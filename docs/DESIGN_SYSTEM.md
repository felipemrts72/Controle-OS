# Design system do OliMen Gestão

## Aplicação inicial

Este padrão rege o Financeiro e os componentes compartilhados que ele utiliza. Preserve as rotas, permissões e regras de negócio existentes.

## Estrutura

Use o menu lateral como navegação principal. Cada página tem um título, uma ação principal clara e filtros próximos da lista. Evite repetir a navegação em abas horizontais. Use painéis apenas para formulários ou agrupamentos que facilitem a leitura.

## Tipografia e espaçamento

Use as fontes, cores e variáveis CSS existentes. Títulos de página seguem `page__title`; ações seguem `button` e `button_primary`. Mantenha espaçamento de 8 a 20 px entre controles relacionados e 20 a 32 px entre seções. Limite a largura de formulários longos e agrupe os campos por assunto.

## Formulários e feedback

Rótulos ficam visíveis acima dos campos. Identifique campos obrigatórios e explique termos bancários em linguagem comum. Não mostre segredos depois de salvos. Use `role="alert"` para erros e `role="status"` para confirmações. Desabilite ações durante o envio. Confirme ações irreversíveis.

## Listas e estados

Alinhe valores e ações. Use situação textual além de cor. Mostre um estado vazio com explicação e próximo passo. Estados de carregamento devem indicar a área em atualização. Exiba apenas ações pertinentes à situação do registro.

## Responsividade e temas

Use grades fluidas, campos de pelo menos 16 px no celular e botões alcançáveis sem rolagem horizontal. Use variáveis de tema (`--color-*`) para claro e escuro; não fixe fundo branco ou texto preto. Inspecione desktop, tablet e celular antes de publicar.

## Integração Asaas

Siga a documentação oficial vigente para URLs, cabeçalhos, webhooks e eventos. Sandbox e produção não compartilham credenciais nem dados. A emissão real exige homologação e aprovação expressa. Nunca exiba credenciais completas em respostas, logs ou telas após salvar.

## Operações comerciais rápidas

O PDV abre em diálogo amplo sobre a página administrativa, preservando pesquisa e formulário da tela de origem. No tablet e celular, o diálogo ocupa a tela. Produto, cliente, pagamento e entrega aparecem em grupos curtos; informações bancárias só surgem quando a modalidade exige. Rascunhos em andamento devem sobreviver à abertura de subdiálogos e ao fechamento acidental.

Ao concluir a venda, mostre número, valor, modalidade, situação do recebimento e resultado de cada emissão. Emissão de cobrança e recebimento são estados distintos. Use ações primárias azuis para concluir; consulta, cópia e download são ações secundárias. Confirmações extras são reservadas para cancelamento e outras operações irreversíveis, não para repetir a autorização dada na finalização da venda.

Campos de cliente permanecem opcionais no cadastro comum quando a operação não os exige. Para boleto, destaque exatamente os campos faltantes junto ao formulário. A consulta de CEP é acionada por botão e nunca bloqueia a digitação manual. Em listas, mantenha filtros, ordenação, página e rolagem ao abrir e voltar de um registro.

## Quantidade, valores e logística comercial

Mostre a unidade junto da quantidade. Em vendas e orçamentos, unidades indivisíveis usam passos inteiros; KG usa centésimos e vírgula na digitação. Valide também no servidor sem alterar a precisão das árvores de fabricação. Valores em reais aparecem com duas casas decimais, sem controles nativos que ocultem os dígitos. Uma única forma de pagamento acompanha o total; em pagamentos mistos, mostre o saldo a distribuir.

No PDV, preserve a largura do diálogo e use linhas compactas para produto, quantidade, preço, desconto e subtotal. Ações secundárias por item podem usar ícones com nome acessível. Itens manuais devem ser claramente identificados e não criam cadastro ou estoque por padrão.

O peso unitário pertence ao Produto operacional e pode estar ausente. No envio, mostre a estimativa e indique se faltam pesos; não substitua o peso informado manualmente. Transportadora e endereço de entrega pertencem à venda e podem ser completados na Expedição. A busca de Produto operacional deve ser progressiva, com identificação de código, unidade, tipo e situação; preserve o vínculo selecionado até uma alteração explícita.
