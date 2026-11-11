# CC03 — Continuidade Bloco 9: validação real do Worker pelo bundle Vite

## Objetivo

Fechar a lacuna entre os testes com `FakeWorker` e a execução do Worker real emitido pelo Vite. O projeto passa a ter um smoke test de navegador isolado, incluído no workflow de CI.

## Alterações aplicadas

1. `tests/worker-browser.html`: página mínima de teste, fora da interface de produção.
2. `tests/worker-browser.ts`: importa `processarPreviaEmWorker` do serviço real e solicita uma prévia pequena com um arquivo CSV vazio. A operação deve completar pelo protocolo real do Worker e retornar uma prévia estruturada.
3. `tests/vite.worker-smoke.config.ts`: configuração Vite isolada que empacota a página de teste e o Worker referenciado por `new URL(..., import.meta.url)`, sem acrescentar a página de teste ao build de produção.
4. `scripts/test-worker-browser.mjs`: abre a página via Playwright, exige evento de Worker real, aguarda o resultado, captura erros de página e falha se o Worker não for iniciado.
5. `package.json`: comandos `build:worker-smoke` e `test:worker:browser`.
6. `.github/workflows/cc03-validation.yml`: instala Playwright/Chromium no runner, constrói o smoke test com Vite, inicia o preview e executa a verificação em navegador headless.

## Verificações realizadas localmente

- `node --check scripts/test-worker-browser.mjs`: aprovado.
- `node --check scripts/verificar-build-cc03.mjs`: aprovado.
- `package.json`: JSON válido.
- Workflow GitHub Actions: YAML parseado sem erro.
- Transpilação sintática TypeScript dos dois novos arquivos: aprovada.
- HTML/TXT oficiais: idênticos byte a byte.

## Limitações

O ambiente local continua sem Bun, sem cache npm e sem resolução DNS para `registry.npmjs.org`. Portanto, nesta rodada não foi possível executar `vite build`, instalar Playwright ou executar o smoke test no Chromium. O workflow foi preparado para realizar essas etapas em runner GitHub Actions com acesso à rede.

Este bloco não altera regras financeiras, parser B3/CVM, reconciliação, persistência ou interface principal. Não declara build, Worker Vite ou homologação final aprovados.

## Critério de aprovação no CI

O job só ficará verde se passar, em sequência:

1. `bun install --frozen-lockfile`;
2. suítes CC03;
3. typecheck integral;
4. build Vite de produção e verificador do bundle;
5. instalação do Playwright e Chromium;
6. build isolado da página smoke test pelo Vite;
7. execução em Chromium com evento `page.on('worker')` observado e retorno `RESULTADO` válido.

## Decisão

A próxima ação é executar o workflow `CC03 validation` em um repositório GitHub. Até que exista um log verde dessa execução, a CC03 permanece em homologação parcial.
