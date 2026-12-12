# Catálogo completo B3 — fontes, critérios e contagens

Gerado por `scripts/gerar_catalogo_b3.py` em 2026-12-12 (coleta),
pregão de referência dos instrumentos: **2026-12-11** (geração do
arquivo BVBG.028: 2026-12-11T18:42:22). Versão do catálogo: `20261211`.

## Contagens

| Classe | Ativos | Sem CNPJ ligado |
|---|---:|---:|
| AÇÃO (ON/PN/PNA/PNB/PNC/PND/PNE/PNF/PRA/PRB/PNV + units) | 693 | 153 |
| FII (incl. classes/subclasses negociáveis) | 645 | 188 |
| FIAGRO (só o SNAG11 já homologado, preservado) | 1 | 0 |
| **Total** | **1339** | **341** |

Ações sem código CVM ligado: 174 (campo fica ausente, nunca estimado).
Ticker e ISIN são únicos em todo o catálogo (validado no gerador).

## Fontes oficiais

1. **B3 — Cadastro de Instrumentos do pregão (BVBG.028.02)**, arquivo
   `IN261211.zip` da Pesquisa por Pregão
   (`https://www.b3.com.br/pesquisapregao/download?filelist=IN261211.zip`):
   universo de instrumentos listados com ticker, ISIN, categoria
   (`SctyCtgy`), especificação e nome oficial do emissor. Mercado à vista
   lote padrão = `Mkt 10`; categoria 11 = ações, 13 = units, 6 = cotas de
   fundos estruturados.
2. **B3 — COTAHIST anual 2026**
   (`https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A2026.ZIP`):
   `CODBDI 12` identifica fundo imobiliário que negociou no ano
   (449 tickers).
3. **CVM — Informe Mensal FII 2026**
   (`https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_2026.zip`):
   ISIN + CNPJ da classe (1221 ISINs no ano).
4. **CVM — Informe Mensal FIAGRO 202611+202610+202609**
   (`https://dados.cvm.gov.br/dados/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_202611+202610+202609.zip`):
   ISINs excluídos da lista de FIIs (204 ISINs).
5. **B3 — Empresas listadas**
   (`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetInitialCompanies/...`):
   raiz do ticker → CNPJ e código CVM da companhia (3594 registros).
6. **CVM — Cadastro de companhias abertas**
   (`https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv`):
   conferência CNPJ → `CD_CVM` (fonte preferencial do código CVM).

## Critérios de inclusão/exclusão

- **Ações**: `Mkt 10`, categoria 11, especificação ON/PN/PNA/PNB/PNC/PND/
  PNE/PNF (incl. variantes `*`), PRA/PRB/PNV; mais categoria 13 (UNT),
  exceto unit de fundo de índice. Excluídos: opções, fracionário,
  direitos, recibos (REC), bônus (BNS), CPA, DIA, BDRs e ETFs (categorias
  próprias no cadastro). Inclui papéis ilíquidos e de balcão que constam do
  cadastro de instrumentos à vista — "listado" não exige ter negociado.
- **FIIs**: `Mkt 10`, categoria 6, especificação CI/F11, identificados como
  fundo imobiliário por critério oficial, nesta ordem:
  BDI 12 no COTAHIST do ano (412); ISIN no Informe Mensal
  FII da CVM (103); classe/subclasse de mesma raiz de
  fundo já identificado (43); nome oficial do
  emissor no cadastro B3 com a forma legal de FII e sem marcadores de
  FIAGRO/FIP/infraestrutura (87). Excluídos:
  ISINs do Informe FIAGRO, recibos, FIDC/FIP/FIAGRO/infraestrutura e demais
  fundos da categoria 6 sem identificação imobiliária. Nenhum FIAGRO novo
  entra; o SNAG11 já homologado é preservado.
- **CNPJ/código CVM** só entram quando a ligação é inequívoca: ações pela
  raiz única do ticker no cadastro de empresas listadas da B3, com CNPJ de
  dígito verificador válido e código CVM conferido no cadastro da CVM pelo
  CNPJ; FIIs pelo ISIN exato no Informe Mensal. Sem ligação segura, o campo
  fica ausente (contado na tabela acima) — nunca completado por nome
  parecido. A classificação de FII pelo nome oficial (critério 4) não liga
  registros entre bases: só decide a classe do instrumento já listado, e a
  reconciliação de importação continua proibindo vínculo por nome.
- **Sem valores inventados**: o catálogo é só identidade. Cotação/LPA/VPA/
  DPA nascem ausentes ("aguardando importação das bases") e só são
  preenchidos pela importação COTAHIST/DFP/informe ou edição manual.

## Limitações conhecidas

- O cadastro de instrumentos é o do pregão de referência; listagens/
  deslistagens posteriores entram na próxima regeneração do catálogo.
- Parte dos FIIs não tem CNPJ ligado porque o ISIN da classe negociável não
  consta do Informe Mensal FII do ano (classes novas/subclasses); a
  importação do informe reconcilia esses casos por ISIN quando o registro
  aparecer, ou por associação manual — sem chute.
- Ações de companhias sem raiz no cadastro de empresas listadas (ex.:
  balcão não organizado) ficam sem CNPJ/código CVM; o COTAHIST reconcilia
  por ISIN/ticker e a DFP desses emissores segue para associação manual.
