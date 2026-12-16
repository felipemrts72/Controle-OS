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
