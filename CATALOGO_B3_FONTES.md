# Catálogo completo B3 — fontes, critérios e contagens

Gerado por `scripts/gerar_catalogo_b3.py` em 2026-12-12 (coleta),
pregão de referência dos instrumentos: **2026-12-11** (geração do
arquivo BVBG.028: 2026-12-11T18:42:22). Versão do catálogo: `20261211-6c18ef68`.

## Contagens

| Classe | Ativos | Sem CNPJ ligado |
|---|---:|---:|
| AÇÃO (ON/PN/PNA/PNB/PNC/PND/PNE/PNF/PRA/PRB/PNV + units) | 693 | 153 |
| FII (incl. classes/subclasses negociáveis) | 645 | 188 |
| FIAGRO (incl. classes/subclasses negociáveis) | 57 | 21 |
| **Total** | **1395** | **362** |

Ações sem código CVM ligado: 174 (campo fica ausente, nunca estimado).
Ações com segmento/subsetor oficial B3 classificado: 502 de 693
(as demais ficam sem setor — comparativo setorial indisponível, sem chute).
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
   ISIN + CNPJ da classe (204 ISINs); também exclui esses ISINs
   da lista de FIIs.
5. **B3 — Empresas listadas**
   (`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetInitialCompanies/...`):
   raiz do ticker → CNPJ, código CVM e segmento/subsetor da companhia
   (3594 registros).
6. **B3 — Fundos listados** (`fundsListedProxy/Search/GetListFunds`, tipos
   FIAGRO/FIAGRO-FII/FIAGRO-FIDC/FIAGRO-FIP): 52 registros,
   52 raízes de FIAGRO listados.
7. **CVM — Cadastro de companhias abertas**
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
  FIAGROs (critério abaixo), recibos, FIDC/FIP/infraestrutura e demais
  fundos da categoria 6 sem identificação imobiliária. Auditoria do
  gerador: nenhum ticker FIAGRO entra como FII.
- **FIAGROs**: `Mkt 10`, categoria 6, especificação CI/F11, identificados
  pela raiz na lista oficial de fundos listados da B3
  (54 tickers) ou pela descrição oficial do
  instrumento iniciada por "FIAGRO" (3
  tickers — classes AERR do fundo listado como TRAG, sem instrumento com a
  raiz TRAG no pregão de referência). Inclui classes/subclasses negociáveis
  (ex.: AGBI15, HCRA13/20/21); exclui recibos de subscrição (REC, categoria
  9) e direitos. CNPJ somente pelo ISIN exato no Informe Mensal FIAGRO
  (CNPJ da classe); sem ISIN no informe, o CNPJ fica ausente — o CNPJ do
  fundo exibido pela B3 pode diferir do CNPJ da classe (ex.: FZDA11) e
  geraria conflito na reconciliação do informe. O caso histórico
  "FIAGRO MULTI CREDITO" não consta das fontes atuais com ticker/ISIN/CNPJ
  ligáveis e segue pendente, sem vínculo por nome.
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
- Parte dos FIIs/FIAGROs não tem CNPJ ligado porque o ISIN da classe
  negociável não consta do Informe Mensal (classes novas/subclasses ou
  entrega em atraso); a importação do informe reconcilia esses casos por
  ISIN quando o registro aparecer, ou por associação manual — sem chute.
- Ações de companhias sem raiz no cadastro de empresas listadas (ex.:
  balcão não organizado) ficam sem CNPJ/código CVM; o COTAHIST reconcilia
  por ISIN/ticker e a DFP desses emissores segue para associação manual.
