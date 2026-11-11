# CC03 — Continuidade Bloco 10: isolamento das dependências do teste de navegador

## Objetivo

Reduzir o risco de o teste de Worker no Chromium alterar ou interferir nas dependências do projeto durante o CI.

## Alterações aplicadas

1. O Playwright deixou de ser instalado na raiz do projeto pelo npm.
2. O workflow instala Playwright em `/tmp/cc03-browser`, isolado do `node_modules` gerenciado pelo Bun.
3. O script `test-worker-browser.mjs` aceita o caminho do módulo Playwright pela variável `CC03_PLAYWRIGHT_MODULE`, mantendo importação padrão quando a variável não está definida.
4. O Chromium é instalado pelo executável Playwright do diretório isolado.
5. A validação do Worker continua usando a página compilada pelo Vite e exige evento de Worker real, resposta válida, ausência de erros de página e status PASS.

## Verificações executadas nesta rodada

- `node --check scripts/test-worker-browser.mjs`: aprovado.
- `node --check scripts/verificar-build-cc03.mjs`: aprovado.
- `package.json`: JSON válido.
- HTML e TXT oficiais: idênticos byte a byte.
- `tsc --noEmit`: não executável neste ambiente; falhou antes da análise do projeto porque `vite/client` não está instalado (`TS2688`).

## Pendências ambientais

- Bun não está instalado neste ambiente.
- O cache npm local não contém as dependências do projeto.
- A tentativa anterior de acesso ao registry npm falhou por DNS (`EAI_AGAIN`).
- Portanto, não foi executado `bun install --frozen-lockfile`, o build Vite oficial, nem o smoke test Chromium com o bundle produzido nesta rodada.

## Evidências anteriores preservadas

O histórico do projeto contém evidências anteriores de 61/61 testes, Worker executado no Chromium com código transpilado diretamente do projeto e processamento do COTAHIST anual com 1.040 registros dos cinco ativos. Essas evidências não são apresentadas como execução do bundle de produção do Vite.

## Critério de encerramento

A CC03 somente poderá ser declarada homologada após execução bem-sucedida no CI de:

1. instalação congelada pelo `bun.lock`;
2. suítes CC03;
3. typecheck completo;
4. build de produção Vite e verificador de bundle;
5. build isolado do smoke test pelo Vite;
6. Chromium real executando o Worker gerado pelo Vite.

## Decisão

Este bloco melhora a confiabilidade do workflow, mas não altera o estado de homologação. A CC03 permanece em homologação parcial.
