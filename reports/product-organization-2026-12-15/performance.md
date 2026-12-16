# Medições de documentos — 15/12/2026

Consultas de leitura autenticadas foram autorizadas pelo administrador. Tokens ficaram somente em memória e em cabeçalhos HTTPS para o domínio oficial; não foram registrados. Não houve chamadas de emissão à Asaas.

## Antes da publicação

| Amostra | Primeiro byte público | Transferência completa pública | Tamanho original | Tamanho novo local |
|---|---:|---:|---:|---:|
| Comprovantes simples de venda, 3 amostras | 105–224 ms na segunda rodada | 105–225 ms | 2,4–2,6 KB | 2,4–2,6 KB |
| Orçamento com catálogo A | 572 ms | 32.267 ms | 9.963.897 bytes | 1.629.201 bytes |
| Orçamento com catálogo B | 630 ms | 44.367 ms | 14.191.421 bytes | 2.615.754 bytes |
| Orçamento C | 251 ms | 5.330 ms | 1.418.507 bytes | 393.345 bytes |

Na primeira rodada pública, os dois arquivos grandes excederam o limite de 15 segundos; na segunda, o limite foi ampliado para medir a transferência completa. Os dados mostram geração e primeiro byte rápidos, seguidos por transferência pública lenta. A demora de cinco minutos relatada no notebook não foi reproduzida integralmente; a limitação de transferência dos PDFs grandes foi reproduzida.

O backend local gerou os comprovantes em 12–54 ms. Os endpoints de orçamento otimizado responderam localmente em aproximadamente 83–423 ms na rodada após otimizar o logotipo, incluindo leitura, geração e recebimento do arquivo. A variação inclui primeira geração e cache de imagens.

## Alterações e limites

- Reutilização do mesmo objeto de imagem no PDF, evitando incorporar novamente o logotipo a cada página.
- Fotografias PNG opacas convertidas para JPEG com qualidade 95 e crominância 4:4:4, mantendo as dimensões. Imagens com transparência são preservadas. Os originais e seus hashes de proveniência não mudam.
- Logotipo usado no cabeçalho limitado a 600 pixels, resolução superior a 500 dpi para os 76 pontos máximos de largura no documento. Transparência preservada.
- Cache limitado de imagens por hash de conteúdo e cache de prévias por conteúdo comercial, assinatura, marca, imagens congeladas e atualização do orçamento. Leituras simultâneas da mesma prévia compartilham a geração.
- PDFs oficiais já armazenados continuam intactos; não são regravados para reduzir tamanho.
- Download, visualização e impressão usam o mesmo caminho autenticado. URLs temporárias de download permanecem válidas por 60 segundos para não serem liberadas antes de o navegador iniciar o consumo.

As metas de geração de documentos simples e primeiro byte foram atendidas nas amostras locais. As metas de transferência pública e abertura de impressão precisam da medição após publicação e dependem também do tamanho do catálogo e da conexão. Não se declara a demora do notebook resolvida apenas por essas medições.

O tempo do provedor Asaas não foi incluído nesses números: os comprovantes internos não consultam a Asaas durante a geração. Abertura de boletos oficiais e homologação financeira devem ser medidas separadamente, sem emitir cobranças reais de teste.

## Após publicação — 16/12/2026

| Amostra | Primeiro byte público | Transferência completa | Tamanho |
|---|---:|---:|---:|
| Comprovantes simples, 3 amostras | 117–211 ms | 117–212 ms | 2,4–2,6 KB |
| Orçamento A | 176 ms | 2.612 ms | 1.629.201 bytes |
| Orçamento B | 247 ms | 2.587 ms | 2.615.754 bytes |
| Orçamento C | 201 ms | 523 ms | 393.345 bytes |

Medição adicional na interface pública, Chromium/Edge headless, notebook servidor, sessão autenticada de leitura:

| Orçamento | Feedback do download | Download iniciado | Feedback de impressão | Iframe carregado | Preparado para chamar impressão |
|---|---:|---:|---:|---:|---:|
| A | 3,0 ms | 2.959 ms | 2,4 ms | 1.596 ms | 1.847 ms |
| B | 2,4 ms | 1.821 ms | 2,3 ms | 1.757 ms | 2.008 ms |
| C | 1,1 ms | 428 ms | 1,1 ms | 423 ms | 673 ms |

O diálogo foi interceptado no momento da chamada a `print`; nenhum trabalho foi enviado à impressora. Esses tempos medem a preparação no navegador, não a interação humana no diálogo do sistema ou a impressão física. O download foi cancelado depois do evento de início, sem salvar documentos privados no relatório. Todas as gravações de API foram bloqueadas durante essa medição. Não houve requisições financeiras de emissão.

As amostras medidas atenderam às metas de feedback, início de download e preparação de impressão. Isso não garante os mesmos tempos em toda conexão ou equipamento. Não foi feita medição de um boleto real do provedor: não havia cobranças persistidas disponíveis para esse teste e não se emitiu cobrança de teste em produção.

Geração interna dos comprovantes após publicação: 10,6–47,3 ms; quatro consultas por documento, individualmente entre 0,3 e 5,8 ms; CPU de 0–62 ms de usuário e 0–16 ms de sistema, variação de RSS entre 1,0 e 4,5 MB. Processo publicado observado com aproximadamente 112 MB no backend e 73 MB no frontend, sem reinício espontâneo. Os PDFs usam fontes locais do PDFKit, sem carregamento de fonte externa. Não se identificou espera de banco, timeout ou repetição automática como causa principal nas amostras reproduzidas. O fluxo de download anterior revogava o blob imediatamente; agora permite o início do consumo pelo navegador.

Evidências: `http-performance-after.jsonl`, `browser-performance.json` e `release-verification.json`, nesta pasta. Dados de cliente, conteúdo documental e credenciais não foram incluídos.
