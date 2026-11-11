# CC03 — Continuidade, Bloco 3

## Objetivo

Preparar uma execução reproduzível de testes, typecheck e build em um ambiente externo com acesso ao registry, já que o ambiente de trabalho atual não resolve `registry.npmjs.org` (`EAI_AGAIN`) e não possui Bun nem dependências instaladas.

## Alterações

1. Adicionado o script `test:cc03` ao `package.json`, executando a suíte `tests/test_importacao_bases_publicas_cc03.ts` com Bun.
2. Atualizado `scripts/validar-ambiente-cc03.sh` para executar, em sequência, instalação congelada, suíte CC03, typecheck, build Vite e verificação de `dist/index.html`.
3. Adicionado `.github/workflows/cc03-validation.yml`, acionável manualmente e em alterações nos arquivos relevantes. O workflow usa `bun install --frozen-lockfile`, roda os testes, o typecheck e o build.

## Verificações nesta sessão

- Confirmado que `package.json` e `bun.lock` já incluem as dependências do projeto; nenhuma dependência nova foi adicionada.
- Confirmado que o ambiente não possui Bun.
- Confirmado que `npm view vite` falha com `EAI_AGAIN` ao resolver `registry.npmjs.org`.
- O script de validação termina corretamente com código 20 e mensagem clara quando Bun não está instalado.
- O `tsc` global não substitui o typecheck do projeto: falta `vite/client`, que vem das dependências instaladas.

## Limitações

- O workflow ainda não foi executado: depende de o pacote ser colocado em um repositório GitHub e de o workflow ser disparado.
- Build Vite não foi executado nesta sessão.
- Worker no navegador real não foi validado nesta sessão.
- A homologação anterior do COTAHIST anual no pipeline TypeScript permanece uma evidência separada; não equivale a executar o Worker no navegador.

## Estado

Este bloco prepara a recuperação do ambiente por CI, mas não declara a CC03 homologada. O próximo resultado decisivo será a execução verde do workflow e, em seguida, o teste de navegador do Worker.
