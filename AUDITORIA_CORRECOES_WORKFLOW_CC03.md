# Correções do workflow CC03 após análise dos logs

## Problemas comprovados nos logs
- `bun run test:cc03` interrompia no T39 porque o teste de cancelamento chamava a fachada Worker; o cancelamento legítimo rejeitava a Promise e abortava a suíte.
- `tsc --noEmit` apontava incompatibilidade `Uint8Array<ArrayBufferLike>` com `BufferSource` na chamada WebCrypto e ausência de tipos Node em `process.cwd/exit/exitCode/env`.
- O teste Playwright não encontrava Chromium; a instalação falhava porque o runner `ubuntu-latest` foi resolvido para Ubuntu 26.04, não suportado pelo Playwright 1.56.1.
- O workflow usava pipelines `comando | tee` sem `pipefail`. O shell retornava o código do `tee`, mascarando falhas do comando principal e permitindo status geral incorreto.

## Alterações aplicadas
- Runner fixado em `ubuntu-24.04`.
- Todos os comandos com `tee` agora ativam `set -o pipefail`.
- T39 importa explicitamente `processarBasesPublicasParaPrevia` diretamente de `validadorBases.ts` e testa o processador de domínio, sem acionar o transporte Worker; a suíte de Worker possui teste próprio. A chamada direta é necessária para que o cancelamento retorne uma prévia cancelada, em vez de a fachada Worker rejeitar a Promise.
- `tsconfig.json` inclui `node` junto de `vite/client`.
- Removida declaração global parcial e conflitante de `process` em `__cc03_worker_globals.d.ts`.
- WebCrypto recebe um `ArrayBuffer` próprio por cópia (`Uint8Array.from(bytes).buffer`).
- Summary registra separadamente instalação do Playwright e do Chromium.

## Verificações locais executadas
- YAML do workflow parseado com PyYAML.
- Scripts Node passam em `node --check`.
- HTML e TXT permanecem byte-idênticos.

## Limitação
Não foi possível executar localmente Bun, TypeScript completo, testes CC03, Vite ou Chromium neste ambiente. A aprovação final depende de novo push e execução do GitHub Actions. Com `pipefail`, falhas reais não serão mais mascaradas.
