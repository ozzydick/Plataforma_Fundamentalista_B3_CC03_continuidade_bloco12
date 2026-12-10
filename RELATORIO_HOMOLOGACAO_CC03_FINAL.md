# Relatório de Validação Final — CC03 (B3 + CVM)

**Data da execução:** 06/11/2026  
**Base do trabalho:** pacote integrado CC03 B3/CVM recebido na etapa anterior.  
**Decisão:** **HOMOLOGAÇÃO PARCIAL — NÃO LIBERAR COMO VERSÃO FINAL**.

## 1. Resumo executivo

A suíte funcional da CC03 e a suíte de contrato do cliente Worker foram executadas com sucesso. O typecheck direcionado dos módulos de importação, Worker e testes também passou. A importação integrada real de COTAHIST diário + DFP + Informe Mensal FII + Informe Mensal FIAGRO foi concluída sem rejeições de arquivo. Durante essa execução foi identificada e corrigida uma classificação excessivamente ampla no parser DFP, que tratava o catálogo geral e o arquivo de pareceres como demonstrativos contábeis. Um teste de regressão T56 foi incluído.

A homologação integral permanece pendente por três bloqueios ambientais: dependências npm não disponíveis (DNS `EAI_AGAIN`), build Vite não executável (`vite: not found`) e navegador local bloqueado pela política do ambiente (`ERR_BLOCKED_BY_ADMINISTRATOR`), impedindo a validação do Worker real em Chromium.

## 2. Suítes automatizadas

| Suíte | Resultado | Evidência |
|---|---:|---|
| Importador CC03 — T01 a T56 | **56 aprovados / 0 reprovados** | Executada com Node 22 + loader ts-node ESM em modo transpile-only |
| Cliente Worker — W01 a W05 | **5 aprovados / 0 reprovados** | Executada com FakeWorker para validar protocolo, cancelamento, timeout e callback |
| Total | **61 aprovados / 0 reprovados** | Duas execuções independentes |

Observação: T56 cobre o tratamento dos arquivos auxiliares oficiais `dfp_cia_aberta_2025.csv` e `dfp_cia_aberta_parecer_2025.csv`, garantindo que não sejam classificados como demonstrativos contábeis. O teste T53 teve seu comparador de mensagem normalizado para minúsculas; a regra de bloqueio da importação parcial já estava presente e foi confirmada pelo teste.

## 3. Typecheck direcionado

**Aprovado.** Comando executado:

```bash
tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler \
  --lib ES2022,DOM --skipLibCheck --esModuleInterop \
  --typeRoots /opt/nvm/versions/node/v22.16.0/lib/node_modules/ts-node/node_modules/@types \
  --types node \
  tests/test_importacao_bases_publicas_cc03.ts \
  tests/test_importacao_worker_client.ts \
  src/services/importacaoBasesPublicas/importacaoBasesPublicas.worker.ts
```

Esse resultado cobre os módulos importados pelas duas suítes e o entrypoint do Worker. **Não equivale ao typecheck integral de todo o projeto React/Vite.**

## 4. Importação integrada B3 + CVM — arquivos oficiais

Execução real de `processarBasesPublicasParaPrevia`, com quatro ZIPs oficiais na mesma chamada, em modo de homologação, blocos de 256 KiB, lotes de 2.000 linhas e orçamento configurado de 512 MiB.

| Fonte | Registros reportados | Rejeições | Erros | Avisos |
|---|---:|---:|---:|---:|
| COTAHIST diário 30/10/2026 | 5 | 0 | 0 | 0 |
| CVM DFP 2025 | 1.181.144 | 0 | 0 | 0 |
| CVM Informe Mensal FII 2026 | 35.205 | 0 | 0 | 0 |
| CVM Informe Mensal FIAGRO 09/2026 | 1.009 | 0 | 0 | 5 |

**Tempo da chamada integrada:** 23,25 segundos.  
**Reconciliados:** B3SA3, BBAS3, HGLG11, ITUB4, MXRF11, PETR4, SNAG11 e VALE3.  
**Pendências de correspondência:** 1.737.  
**Itens rejeitados no resumo:** 0.  
**Métrica de pico interno reportada:** 87.471.328 bytes (~83,4 MiB). É métrica do medidor interno do importador, não garantia de limite de RSS/heap total.

### 4.1 Ajuste DFP aplicado

O parser DFP reconhecia qualquer nome contendo `DFP_CIA_ABERTA`, incluindo o catálogo geral e os pareceres de auditoria, cujos cabeçalhos não correspondem ao schema de demonstrativos. O critério foi restringido aos grupos de demonstrativos (`BPA`, `BPP`, `DRE`, `DFC`, `DMPL`, `DRA`, `DVA`) e composição de capital. T56 cobre a classificação. A reexecução integrada passou a apresentar zero erros/rejeições no arquivo DFP.

### 4.2 Ressalvas de FIAGRO e correspondência

Os cinco avisos do Informe Mensal FIAGRO são alertas de identidade/subclasse ambígua; os registros foram preservados, sem descarte automático. As 1.737 pendências de correspondência permanecem como pendências para revisão/vínculo, não foram convertidas em vínculos por similaridade de nome.

## 5. COTAHIST anual

O relatório anterior da etapa de continuidade documentou a execução integral do `COTAHIST_A2026.ZIP` pelo pipeline TypeScript em modo de homologação: 1.040 registros dos cinco ativos, 1.040 aceitos, zero rejeições e zero pendências, em 47,3 segundos, no fallback Node.

**Nesta rodada**, uma repetição do processamento anual não terminou dentro do limite de execução de 180 segundos; por isso, a evidência anterior é mantida como evidência histórica, mas não é declarada como reexecução confirmada nesta etapa. A auditoria independente do arquivo anual já havia contado 3.366.152 linhas físicas e 174.304 registros de mercado à vista padrão, com zero duplicidades para a chave auditada.

## 6. Worker em navegador real

**Não validado.** O teste automatizado W01–W05 usa FakeWorker e confirma a lógica do cliente, não o runtime real do navegador. A tentativa de abrir a página local em Chromium/Playwright foi bloqueada pela política do ambiente (`ERR_BLOCKED_BY_ADMINISTRATOR` / `127.0.0.1 is blocked`). Não há evidência suficiente para declarar o Worker real aprovado.

## 7. Build e dependências

| Verificação | Resultado |
|---|---|
| Resolução do registry npm | Bloqueada por DNS `EAI_AGAIN` |
| `npm run build` | Falhou por ausência do executável Vite (`vite: not found`) |
| Typecheck integral (`tsc -p tsconfig.json`) | Não executado com dependências completas; `vite/client` indisponível |
| Typecheck direcionado | Aprovado (seção 3) |

Não foram substituídos nem reescritos `package.json` ou `bun.lock` para mascarar o problema ambiental.

## 8. Integridade dos artefatos

- `public/plataforma_b3_CC01.html` e `public/plataforma_b3_CC01.txt` continuam idênticos byte a byte.
- SHA-256 de ambos: `534a51e431b40277ed943e19b99e3d832e44bac10d56dc0ef8697eb955ff60bc`.
- O escopo funcional homologado não foi ampliado nesta rodada.

## 9. Decisão final

**Status: HOMOLOGAÇÃO PARCIAL — NÃO HOMOLOGADA PARA RELEASE.**

A lógica funcional testada está aprovada nas 61 verificações executadas, o typecheck direcionado passou e a importação integrada diária B3 + CVM foi concluída sem rejeições de arquivo. A liberação final permanece condicionada a:

1. disponibilizar as dependências do projeto e executar `npm/bun install`;
2. executar o build completo Vite e o typecheck integral;
3. abrir o aplicativo no navegador e validar o Worker real com dados de homologação;
4. repetir o COTAHIST anual pelo Worker real e reconciliar o resultado com a auditoria independente;
5. revisar as 1.737 pendências de correspondência e os cinco avisos FIAGRO antes de qualquer importação integral de dados.

Nenhum desses itens pendentes foi marcado como aprovado por inferência.

## 10. Apuração das pendências de correspondência (1.737) e dos 5 avisos FIAGRO — recomendações finais

Investigação realizada sobre o mesmo pipeline de importação, em 10/12/2026, com as amostras do projeto (`public/amostras_cc03/`). Os arquivos oficiais completos usados na homologação (DFP com 1.181.144 registros, Informe Mensal FIAGRO completo) não estão presentes neste ambiente — apenas as amostras — por isso o total de 1.737 **não foi recomputado aqui**; a classificação abaixo é pelo mecanismo que gera as pendências, verificada em escala de amostra.

### 10.1 O que são as 1.737 pendências

São registros lidos dos quatro arquivos oficiais que **não possuem vínculo de identidade inequívoco** (ISIN exato ou CNPJ vinculado) com nenhum ativo do catálogo homologado (8 ativos: BBAS3, ITUB4, PETR4, VALE3, B3SA3, HGLG11, MXRF11, SNAG11) nem com a biblioteca do usuário. A reconciliação por semelhança de nome é proibida por regra de projeto (Seção 9 do contrato CC03) — um DFP de empresa, um ticker B3 ou um fundo só é vinculado por ISIN/CNPJ validado ou por associação manual confirmada pelo usuário. As pendências **não são erros nem rejeições**: na execução homologada houve 0 registros rejeitados e os gates de qualidade aprovaram o lote; os registros ficam preservados como "pendentes de correspondência" para revisão/vínculo, sem vínculo inventado.

Evidência em escala de amostra (prévia integrada com os 4 ZIPs de amostra, mesmo pipeline): 5 reconciliados, **2 pendentes**, 0 rejeitados. Os 2 pendentes são os dois registros do FIAGRO de CNPJ `19.123.456/0001-77` (ver 10.2) — ou seja, no universo de amostra, 100% das pendências são o mesmo caso de identidade ambígua dos avisos FIAGRO, e os 5 ativos do catálogo presentes na amostra reconciliaram sem falsos pendentes.

### 10.2 Os 5 avisos do Informe Mensal FIAGRO

O parser FIAGRO gera avisos em 3 situações, todas com os registros **preservados** (nenhum descarte automático):

1. **Mesmo CNPJ com múltiplas classes distintas** (ex.: "FIAGRO MULTI CREDITO — CLASSE SENIOR" vs "CLASSE SUBORDINADA", CNPJ `19.123.456/0001-77`, ambas sem ISIN): sem ISIN, não há como saber qual classe corresponde a qual ticker;
2. **Subclasse sem união automática por ambiguidade** entre múltiplas classes do mesmo CNPJ;
3. **Subclasse sem registro principal correspondente**.

Na amostra do projeto, 3 registros FIAGRO consolidados geram **1 aviso**, da categoria 1 (o mesmo CNPJ `19.123.456/0001-77` acima). Os 5 avisos da execução com os arquivos completos são da mesma natureza — casos de identidade/subclasse ambígua em que o arquivo não traz ISIN ou nome de classe inequívoco.

### 10.3 O que foi resolvido e o que depende de decisão do Rodrigo

**Resolvido com segurança:** nada precisou ser corrigido no código — a investigação confirmou que pendências e avisos são o comportamento correto e deliberado do sistema (não vincular sem identidade inequívoca), e que nenhum registro é descartado. Nenhuma pendência foi convertida em vínculo por similaridade de nome.

**Pendente de decisão do Rodrigo (não adivinhado):**

1. **Quais ativos ele quer acompanhar.** Resolver as 1.737 pendências exige ampliar o catálogo homologado (`VINCULOS_IDENTIDADE_OFICIAIS`, em `src/services/importacaoBasesPublicas/reconciliador.ts`) com ISIN + CNPJ + ticker verificados para cada ativo que ele quiser importar — ou associar manualmente os registros que lhe interessam. Sem essa lista, qualquer vínculo seria chute.
2. **O caso FIAGRO `19.123.456/0001-77`.** Confirmar (por ISIN da B3 ou pelo nome de classe) qual das duas classes — SENIOR ou SUBORDINADA — corresponde a qual ticker, se alguma delas for do interesse dele. Enquanto isso, os dois registros seguem pendentes e preservados.
3. **Associação manual na interface.** O critério `ASSOCIACAO_MANUAL_USUARIO` já existe no reconciliador, mas não há tela para o usuário vincular um registro pendente a um ativo — é escopo novo, não implementado nesta etapa por não ter sido aprovado.

Enquanto essas decisões não forem tomadas, as pendências permanecem como estão: visíveis na prévia de importação, sem bloqueio da importação dos ativos já vinculados e sem nenhum dado fabricado.
