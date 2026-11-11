# CC03 — Continuidade Bloco 8: endurecimento da verificação do build

## Alteração aplicada

O verificador pós-build `scripts/verificar-build-cc03.mjs` anteriormente aceitava a presença das palavras `PROCESSAR` e `RESULTADO` em qualquer bundle JavaScript. Isso poderia produzir falso positivo se os marcadores estivessem somente no cliente principal, sem comprovar a emissão do Worker dedicado.

A verificação agora exige:

1. `dist/index.html` existente e não vazio;
2. HTML e TXT oficiais idênticos byte a byte;
3. pelo menos um bundle JavaScript;
4. arquivo JavaScript dedicado com nome `importacaoBasesPublicas.worker` emitido pelo Vite;
5. presença dos marcadores `PROCESSAR`, `RESULTADO` e `PROGRESSO` no próprio bundle do Worker;
6. referência à inicialização de Worker no bundle do cliente.

## Limitações desta rodada

- Não foi possível executar `bun install --frozen-lockfile` nem `npm install`, pois o ambiente permanece sem resolução DNS para `registry.npmjs.org` (`EAI_AGAIN`).
- Consequentemente, não há `dist/` oficial produzido pelo Vite nesta rodada.
- A nova verificação foi revisada estaticamente, mas ainda precisa ser executada pelo workflow GitHub Actions em ambiente com acesso ao registry.
- A execução real anterior do Worker no Chromium foi feita a partir do código-fonte transpilado, não do bundle Vite.

## Próximo passo objetivo

Publicar o conteúdo deste pacote em um repositório GitHub e executar manualmente o workflow `CC03 validation`. O workflow instala as dependências pelo `bun.lock`, roda as suítes, typecheck, build e verificação pós-build. O artefato `plataforma-b3-cc03-dist` será publicado como artefato da execução.

## Decisão

Nenhuma funcionalidade financeira ou regra de importação foi alterada. Esta rodada apenas tornou mais rigorosa a verificação do bundle do Worker, para evitar declarar o build aprovado com base em marcadores encontrados no bundle errado.
