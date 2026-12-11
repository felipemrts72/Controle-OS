# Publicação do OliMen Gestão neste servidor

O domínio `os.torneadorauniversal.com.br` é servido por dois processos PM2 no Windows: `controle-os-frontend` (`server.js`, porta 4173) e `controle-os-backend` (`backend/src/server.js`, porta 3333). O frontend encaminha `/api` ao backend local. O push em `develop` não reinicia esses processos nem substitui o build servido.

## Preparação

1. Publique commits em `develop` e crie ou atualize um worktree limpo nessa revisão. Preserve o diretório de trabalho original quando houver alterações locais.
2. Forneça ao worktree o `.env` operacional sem colocar credenciais no Git. Aponte `uploads` para os diretórios persistentes já usados pelo serviço. Confira também `VACATION_DOCUMENT_DIR` antes de iniciar o backend.
3. Execute testes direcionados, `npm run build` e `git diff --check` no worktree.
4. Execute `npm run migrate:status` contra o banco configurado no `.env`. Revise divergências de checksum e migrations pendentes antes de aplicar qualquer uma. Use `npm run migrate` somente depois dessa revisão e de confirmar a recuperação disponível. Não repare checksums nem reaplique migrations antigas apenas para limpar o status.

## Troca dos processos

Registre os caminhos atuais dos dois processos com `pm2 jlist`. Troque primeiro o backend e confira `/api/health`; depois troque o frontend. Os comandos `pm2 stop`, `pm2 delete` e `pm2 start <script absoluto> --name <nome> --cwd <worktree>` devem apontar ambos para a mesma revisão. Se a inicialização falhar, restaure os caminhos anteriores. Depois da verificação, execute `pm2 save`.

## Verificação

- Compare o arquivo `/assets/index-*.js` do HTML público com `dist/index.html` do worktree.
- Execute `node scripts/check-pdv-routes.mjs` com `PDV_CHECK_BASE` apontando ao domínio público. Os POSTs dessa verificação têm payload inválido e não criam registros.
- Use `PDV_UI_BASE` com `scripts/verify-pdv-ui.mjs` para testar a interface publicada com cadastro simulado no navegador. O script não finaliza vendas nem emite cobranças.
- Confira PM2, logs recentes e migrations após a troca. Emissão financeira real exige teste manual autorizado pelo administrador.
