# Auditoria de trabalho — Bloco 10

Data: 06/11/2026  
Projeto: Plataforma Fundamentalista B3 — CC03

## Execução integral independente do COTAHIST anual

O arquivo oficial `/mnt/data/COTAHIST_A2026.ZIP` foi lido integralmente em streaming com `zipfile.open`, sem materializar o TXT descompactado completo em memória. A leitura percorreu o conteúdo integral e concluiu sem erro de CRC/integridade.

| Métrica | Resultado |
|---|---:|
| Tamanho descompactado | 831.439.545 bytes |
| Linhas físicas | 3.366.152 |
| Registros TIPREG 01 | 3.366.150 |
| Registros mercado à vista padrão (TPMERC 010; CODBDI 02/12/14) | 174.304 |
| Duplicidades globais de chave no mercado à vista padrão | 0 |
| Registros dos cinco ativos-alvo | 1.040 |
| Registros por ativo | 208 cada |
| Erros de comprimento / preço nos registros-alvo | 0 |

### Preços de referência em 30/10/2026

- BBAS3: R$ 16,47
- ITUB4: R$ 38,69
- HGLG11: R$ 149,50
- MXRF11: R$ 8,88
- SNAG11: R$ 9,58

Os cinco ativos possuem 208 registros cada no anual e o último pregão encontrado para cada um é 30/10/2026. Os preços coincidem com o arquivo diário auditado anteriormente.

## Verificações de código

- Typecheck direcionado do serviço de importação e Worker com TypeScript 5.8.3 global: **aprovado**. Comando: `tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --skipLibCheck --strict false __cc03_worker_globals.d.ts src/services/importacaoBasesPublicas/index.ts src/services/importacaoBasesPublicas/importacaoBasesPublicas.worker.ts`.
- HTML/TXT: **idênticos byte a byte** após sincronização.
- Comentário de deduplicação no parser atualizado para refletir a auditoria independente dos arquivos diário e anual.

## Limitações e escopo da evidência

- A leitura integral acima é uma auditoria independente do ZIP oficial, não uma execução do parser TypeScript dentro do Web Worker do navegador. Portanto, ela comprova integridade e conteúdo da fonte anual, mas não substitui homologação integrada do importador.
- `npm install --offline` falhou com `ENOTCACHED` para `@google/genai`; não há `node_modules` no projeto.
- `tsc --noEmit` completo continua bloqueado pela ausência de `vite/client`.
- Build Vite, execução real do Worker no navegador e suíte T01–T52 não foram executados neste bloco.
- A CC03 permanece em homologação; não declarar encerramento.

## Conclusão

O COTAHIST anual oficial foi integralmente percorrido fora do aplicativo, com integridade de leitura, 3.366.150 registros tipo 01, 174.304 registros do mercado à vista padrão e confirmação dos 1.040 registros dos cinco ativos-alvo, sem duplicidades globais no recorte. O próximo passo é executar o mesmo cenário no aplicativo/Worker e fechar build e testes automatizados.
