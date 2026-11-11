# Auditoria de continuidade — Bloco 7

Data: 06/11/2026  
Projeto: Plataforma Fundamentalista B3 — CC03

## Resultado principal

Foi validado o código do Worker em Chromium real, fora da thread principal, usando o código-fonte atual do Worker e suas dependências, transpilados temporariamente com TypeScript 5.8.3 para um bundle isolado de navegador. O Worker foi criado com `new Worker(blobUrl)`, recebeu mensagens estruturadas e respondeu pelo protocolo de produção.

### 1. Smoke test do Worker

- Resultado: aprovado.
- Entrada sem arquivos, biblioteca vazia e modo de homologação.
- Protocolo PROCESSAR → RESULTADO recebido corretamente.
- Worker encerrado e URL temporária revogada.
- Evidência: `evidencias/worker_browser_smoke.json`.

### 2. COTAHIST anual integral pelo Worker real

- Arquivo: `COTAHIST_A2026.ZIP`.
- SHA-256: `113cb2b25d882269f91ea7966006502c3062d01367b5dcbd82c457ae356bcc0d`.
- Tamanho comprimido: 90.114.517 bytes.
- Tempo no Chromium: 33,4 segundos.
- Registros dos cinco ativos-alvo: 1.040 aceitos.
- Rejeitados: 0.
- Erros: 0.
- Pendências de correspondência: 0.
- Ativos: BBAS3, HGLG11, ITUB4, MXRF11 e SNAG11.
- Blocos processados: 13.125.
- Evidência: `evidencias/worker_browser_cotahist_anual.json`.

**Limite da evidência de memória:** o valor interno `picoMemoriaBytes=196608` é uma métrica do streaming, não do heap total. A API `performance.memory` não estava disponível. Não afirmar limite absoluto de heap do navegador.

### 3. Importação integrada B3 diário + CVM no Worker real

Executados juntos no Worker real:

- COTAHIST diário: 5 registros aceitos, sem rejeições.
- CVM DFP 2025: 1.181.144 registros contabilizados/aceitos.
- Informe Mensal FII 2026: 35.205 registros aceitos.
- Informe Mensal FIAGRO 09/2026: 1.009 registros aceitos, 5 avisos.
- Tempo: 16,1 segundos.
- Oito ativos reconciliados: B3SA3, BBAS3, HGLG11, ITUB4, MXRF11, PETR4, SNAG11 e VALE3.
- Pendências de correspondência: 1.737.
- Rejeitados: 0.
- Evidência: `evidencias/worker_browser_b3_cvm.json`.

As 1.737 pendências não foram resolvidas automaticamente; permanecem visíveis para decisão humana. Os cinco avisos FIAGRO também permanecem registrados.

### 4. Execução conjunta dos cinco ZIPs

Foi tentada uma única execução do Worker com os cinco arquivos (COTAHIST diário e anual, DFP, FII e FIAGRO). A sessão ultrapassou o limite de execução do ambiente. Não considerar essa execução aprovada. A cobertura foi obtida em duas execuções reais separadas: COTAHIST anual isolado e B3 diário + CVM integrados.

## Regressão e typecheck

Os logs existentes da rodada anterior registram:

- Suíte importador CC03: 56/56 aprovados.
- Suíte cliente Worker: 5/5 aprovados.
- Typecheck direcionado: aprovado.

Nenhum código funcional foi alterado neste bloco; foram adicionadas evidências reproduzíveis da execução real do Worker.

## Pendências finais

1. Build Vite integral e typecheck integral continuam pendentes: as dependências npm/Bun não estão instaladas e o registry permanece inacessível no ambiente de execução.
2. O Worker foi validado em Chromium real com bundle temporário transpilado diretamente do código-fonte, mas não com o bundle oficial emitido pelo Vite.
3. A execução dos cinco ZIPs simultaneamente no mesmo Worker não concluiu por timeout; os subconjuntos relevantes foram validados em execuções separadas.
4. Permanecem 1.737 pendências de correspondência e cinco avisos FIAGRO na importação CVM integrada; exigem revisão antes de confirmação de gravação ampla.

## Conclusão

O Worker real executou com sucesso no Chromium. O COTAHIST anual foi integralmente processado pelo Worker com os 1.040 registros dos cinco ativos aceitos e sem rejeições. A integração B3 diário + CVM também executou no Worker, com oito ativos reconciliados, 1.737 pendências explicitamente preservadas e zero rejeições.

A CC03 permanece em homologação parcial até o build Vite oficial, o typecheck integral e a execução integrada definitiva no bundle produzido pelo Vite. Não emitir status de homologação final antes dessas verificações.
