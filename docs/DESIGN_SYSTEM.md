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
