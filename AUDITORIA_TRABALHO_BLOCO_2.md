# Auditoria de trabalho — Bloco 2 (06/11/2026)

## Escopo executado
Auditoria independente, em leitura incremental, dos arquivos oficiais disponibilizados para o projeto. Nenhum relatório de homologação do aplicativo foi alterado para indicar aprovação.

## Integridade ZIP (CRC)
Todos os arquivos ZIP abaixo passaram por verificação integral de CRC (`testzip`), sem entradas corrompidas:

| Base | Entradas | Conteúdo descompactado |
|---|---:|---:|
| COTAHIST diário 30/10/2026 | 1 | 3,96 MiB |
| COTAHIST anual 2026 | 1 | 792,92 MiB |
| DFP 2025 | 19 | 271,11 MiB |
| Informe mensal FII 2026 | 3 | 8,65 MiB |
| Informe mensal FIAGRO 09/2026 | 2 | 0,37 MiB |

## COTAHIST oficial
- Diário: 16.811 registros `TIPREG=01`; 857 registros de mercado à vista padrão (`TPMERC=010`, `CODBDI` 02/12/14); 857 chaves distintas `(ticker, data, mercado, código BDI)`; nenhuma repetição nesse recorte.
- Anual 2026: 3.366.150 registros `TIPREG=01`; 174.304 registros de mercado à vista padrão; nenhuma repetição de chave no recorte. Auditoria feita em streaming com índice SQLite temporário, sem carregar o TXT anual inteiro em memória.
- A ordem dos registros não é ordenada globalmente por ticker: o arquivo diário apresentou 6.412 inversões na sequência `(data, CODBDI, ticker, TPMERC)`. Portanto, deduplicação apenas por comparação com a linha anterior não deve ser descrita como deduplicação global/exata.
- Preços oficiais `PREULT` em 30/10/2026, confirmados nos dois arquivos:
  - BBAS3: R$ 16,47 (1647)
  - ITUB4: R$ 38,69 (3869)
  - HGLG11: R$ 149,50 (14950)
  - MXRF11: R$ 8,88 (888)
  - SNAG11: R$ 9,58 (958)

## Estrutura das bases CVM
- DFP 2025: 19 CSVs, delimitador `;`; arquivos de balanço, resultado, fluxo de caixa, DMPL, DRA, DVA, composição de capital e parecer identificados pelos cabeçalhos.
- Informe mensal FII 2026: 3 CSVs (`ativo_passivo`, `complemento`, `geral`), delimitador `;`.
- Informe mensal FIAGRO 09/2026: 2 CSVs (`inf_mensal_fiagro` e `subclasse`), delimitador `;`.

## Ajuste no código neste bloco
O comentário do parser foi corrigido para descrever com precisão a deduplicação existente: ela só reconhece registros consecutivos, não um índice global. O comportamento funcional e o contador foram preservados para não quebrar os testes existentes.

## Limitações ainda abertas
1. O teto configurado controla buffers ativos do streaming, mas não limita com garantia o heap total do navegador.
2. `extrairArquivosDeZipOffline` ainda acumula o conteúdo textual extraído em arrays/string; portanto não deve ser usado para alegar processamento integral de ZIP de 793 MiB com memória limitada. A rota de importação precisa consumir os streams diretamente até os parsers/validadores.
3. A suíte T01–T48 ainda não foi executada neste ambiente: dependências não estão instaladas. Não foram criados resultados fictícios para T49–T70.
4. A verificação independente dos ZIPs comprova integridade e conteúdo das fontes, mas não equivale à homologação de ponta a ponta do aplicativo.
