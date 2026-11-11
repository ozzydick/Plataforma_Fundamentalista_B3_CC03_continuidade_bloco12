# CC03 — Continuidade Bloco 11: robustez do pipeline de CI

Data: 2026-11-10

## Objetivo

Melhorar a capacidade de executar e diagnosticar a homologação final em ambiente externo, sem alterar regras financeiras ou o comportamento funcional do importador.

## Alterações aplicadas

1. Adicionado `scripts/verificar-lockfile-cc03.mjs` e o comando `check:lockfile`.
2. O verificador compara os grupos `dependencies` e `devDependencies` do `package.json` com o workspace raiz do `bun.lock`, detectando dependências ausentes, extras e versões divergentes.
3. O GitHub Actions agora executa também em `pull_request`, além de `push` e `workflow_dispatch`.
4. Adicionada política `concurrency` para cancelar execuções antigas da mesma referência.
5. Ampliado o timeout do job para 30 minutos.
6. Os passos de instalação, testes, typecheck, build e navegador registram logs individuais.
7. O resumo do job informa os resultados dos testes, build e Worker Chromium.
8. O upload de evidências passa a ocorrer com `if: always()`, preservando logs mesmo quando uma etapa falha.

## Verificações executadas neste ambiente

- `node scripts/verificar-lockfile-cc03.mjs`: aprovado; 11 dependências e 9 dependências de desenvolvimento consistentes.
- Sintaxe do workflow YAML: aprovada por parser YAML.
- Referências de IDs dos steps no resumo: verificadas.
- `node --check` nos scripts de verificação e browser: aprovado.
- `bash -n scripts/validar-ambiente-cc03.sh`: aprovado.
- `package.json`: JSON válido.
- HTML/TXT: idênticos; SHA-256 de ambos: `534a51e431b40277ed943e19b99e3d832e44bac10d56dc0ef8697eb955ff60bc`.

## Bloqueios que permanecem

- `bun` não está instalado neste ambiente.
- Cache npm vazio e resolução DNS para `registry.npmjs.org` indisponível.
- `tsc --noEmit` para o projeto completo falha antes da análise dos arquivos por ausência de `vite/client`.
- Build oficial Vite não foi executado.
- Worker emitido pelo bundle oficial Vite não foi validado.
- Não há acesso a um repositório remoto autenticado nesta execução; portanto, o GitHub Actions foi preparado, mas não disparado daqui.

## Evidências anteriores preservadas, não reexecutadas neste bloco

O pacote mantém os logs anteriores de 56 testes CC03, 5 testes do cliente Worker e os relatórios de execução do Worker em Chromium transpilado isoladamente. Esses resultados não são apresentados como execução do bundle Vite.

## Veredito

Este bloco melhora a rastreabilidade e a execução da validação contínua. Não fecha a homologação CC03. A conclusão depende de uma execução verde do workflow em ambiente com Bun, dependências instaláveis e Chromium, seguida da validação do Worker gerado pelo build oficial.
