/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { criarPacoteZipOffline } from './zipExtractor';
import { EntradaArquivoImportacaoPublica } from './validadorBases';

/**
 * Constrói uma linha posicional exata de 245 caracteres conforme o layout oficial COTAHIST da B3
 */
export function construirLinhaCotahist245(params: {
  tipReg?: '01';
  dataPregao: string; // YYYYMMDD (8)
  codBdi: string;     // 2 chars ("02", "12", "96", "78")
  ticker: string;     // até 12 chars
  tpMerc: string;     // 3 chars ("010", "020", "070")
  nomeResumido: string; // até 12 chars
  especificacao: string; // até 10 chars ("ON      NM", "PN      N1", "CI")
  moeda?: string;     // 4 chars ("R$  ")
  preAbe: number;     // R$
  preMax: number;
  preMin: number;
  preMed: number;
  preUlt: number;
  preOfc: number;
  preOfv: number;
  totNeg: number;
  quaTot: number;
  volTot: number;
  fatCot?: number;
  isin: string;       // 12 chars
}): string {
  const padRight = (s: string, len: number) => (s || '').slice(0, len).padEnd(len, ' ');
  const padZero = (n: number, len: number) =>
    String(Math.max(0, Math.round(n))).slice(0, len).padStart(len, '0');

  const fatCot = params.fatCot ?? 1;
  const toCentavos = (val: number) => Math.round(val * 100 * fatCot);

  const p01_02 = '01';
  const p03_10 = padRight(params.dataPregao, 8);
  const p11_12 = padRight(params.codBdi, 2);
  const p13_24 = padRight(params.ticker, 12);
  const p25_27 = padZero(Number(params.tpMerc), 3);
  const p28_39 = padRight(params.nomeResumido, 12);
  const p40_49 = padRight(params.especificacao, 10);
  const p50_52 = '   '; // PRAZOT (3)
  const p53_56 = padRight(params.moeda || 'R$  ', 4);
  const p57_69 = padZero(toCentavos(params.preAbe), 13);
  const p70_82 = padZero(toCentavos(params.preMax), 13);
  const p83_95 = padZero(toCentavos(params.preMin), 13);
  const p96_108 = padZero(toCentavos(params.preMed), 13);
  const p109_121 = padZero(toCentavos(params.preUlt), 13);
  const p122_134 = padZero(toCentavos(params.preOfc), 13);
  const p135_147 = padZero(toCentavos(params.preOfv), 13);
  const p148_152 = padZero(params.totNeg, 5);
  const p153_170 = padZero(params.quaTot, 18);
  const p171_188 = padZero(Math.round(params.volTot * 100), 18);
  const p189_201 = padZero(0, 13); // PREEXE (13)
  const p202_202 = '0';            // INDOPC (1)
  const p203_210 = '99991231';     // DATVEN (8)
  const p211_217 = padZero(fatCot, 7); // FATCOT (7)
  const p218_230 = padZero(0, 13); // PTOEXE (13)
  const p231_242 = padRight(params.isin, 12); // CODISI (12)
  const p243_245 = '100';          // DISMES (3)

  const linha =
    p01_02 +
    p03_10 +
    p11_12 +
    p13_24 +
    p25_27 +
    p28_39 +
    p40_49 +
    p50_52 +
    p53_56 +
    p57_69 +
    p70_82 +
    p83_95 +
    p96_108 +
    p109_121 +
    p122_134 +
    p135_147 +
    p148_152 +
    p153_170 +
    p171_188 +
    p189_201 +
    p202_202 +
    p203_210 +
    p211_217 +
    p218_230 +
    p231_242 +
    p243_245;

  if (linha.length !== 245) {
    throw new Error(`Erro interno ao construir linha COTAHIST: tamanho ${linha.length} !== 245.`);
  }
  return linha;
}

export function construirHeaderCotahist245(nomeInterno = 'COTAHIST.2026', dataGeracao = '20261030'): string {
  // CC03.3 — item médio 14 (regressão revelada pelo validador passar a
  // consultar b3Final.valido): o nome interno do layout COTAHIST tem 13
  // posições. 'COTAHIST.A2026' tem 14 caracteres e padEnd(13) NÃO trunca —
  // o nome transbordava 1 posição e corrompia a data de geração do header
  // (lida como "2026103") e o total do trailer, tornando o arquivo anual
  // de referência inválido. Trunca para 13 antes de completar.
  const prefix = `00${nomeInterno.slice(0, 13).padEnd(13, ' ')}BOVESPA ${dataGeracao.padEnd(8, ' ')}`;
  return prefix.padEnd(245, ' ');
}

export function construirTrailerCotahist245(totalLinhas: number, nomeInterno = 'COTAHIST.2026', dataGeracao = '20261030'): string {
  // CC03.3 — item médio 14: mesmo truncamento do header (ver acima) — sem
  // ele, o total do trailer era lido deslocado e divergia das linhas lidas.
  const prefix = `99${nomeInterno.slice(0, 13).padEnd(13, ' ')}BOVESPA ${dataGeracao.padEnd(8, ' ')}${String(totalLinhas).padStart(11, '0')}`;
  return prefix.padEnd(245, ' ');
}

/**
 * Gera o texto de COTAHIST_D30102026.TXT com os 5 ativos reais (BBAS3, ITUB4, HGLG11, MXRF11, SNAG11)
 * + registros de mercado fracionário e opções para validar o isolamento de TPMERC.
 */
export function gerarTextoCotahistDiarioReferencia(): string {
  const header = construirHeaderCotahist245('COTAHIST.2026', '20261030');
  const linhas01 = [
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '02',
      ticker: 'BBAS3',
      tpMerc: '010',
      nomeResumido: 'BRASIL',
      especificacao: 'ON      NM',
      preAbe: 16.30,
      preMax: 16.65,
      preMin: 16.20,
      preMed: 16.48,
      preUlt: 16.47,
      preOfc: 16.46,
      preOfv: 16.48,
      totNeg: 34210,
      quaTot: 18500000,
      volTot: 525030000.00,
      fatCot: 1,
      isin: 'BRBBASACNOR3'
    }),
    // Fracionário BBAS3F (TPMERC 020 / CODBDI 96) — deve ser isolado e nunca misturado com o lote padrão
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '96',
      ticker: 'BBAS3F',
      tpMerc: '020',
      nomeResumido: 'BRASIL',
      especificacao: 'ON      NM',
      preAbe: 28.15,
      preMax: 28.70,
      preMin: 28.00,
      preMed: 28.42,
      preUlt: 28.52,
      preOfc: 28.50,
      preOfv: 28.55,
      totNeg: 4120,
      quaTot: 95400,
      volTot: 2711268.00,
      fatCot: 1,
      isin: 'BRBBASACNOR3'
    }),
    // Opção de compra BBASK290 (TPMERC 070 / CODBDI 78) — deve ser isolada
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '78',
      ticker: 'BBASK290',
      tpMerc: '070',
      nomeResumido: 'BRASIL',
      especificacao: 'ON      NM',
      preAbe: 0.85,
      preMax: 0.98,
      preMin: 0.79,
      preMed: 0.88,
      preUlt: 0.92,
      preOfc: 0.91,
      preOfv: 0.93,
      totNeg: 980,
      quaTot: 620000,
      volTot: 545600.00,
      fatCot: 1,
      isin: 'BRBBASACNOR3'
    }),
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '02',
      ticker: 'ITUB4',
      tpMerc: '010',
      nomeResumido: 'ITAUUNIBANCO',
      especificacao: 'PN  ED  N1',
      preAbe: 38.20,
      preMax: 39.10,
      preMin: 38.00,
      preMed: 38.70,
      preUlt: 38.69,
      preOfc: 38.68,
      preOfv: 38.70,
      totNeg: 41890,
      quaTot: 24300000,
      volTot: 867024000.00,
      fatCot: 1,
      isin: 'BRITUBACNPR1'
    }),
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '12',
      ticker: 'HGLG11',
      tpMerc: '010',
      nomeResumido: 'FII CSHG LOG',
      especificacao: 'CI',
      preAbe: 148.90,
      preMax: 150.20,
      preMin: 148.50,
      preMed: 149.55,
      preUlt: 149.50,
      preOfc: 149.49,
      preOfv: 149.51,
      totNeg: 6420,
      quaTot: 48500,
      volTot: 7694525.00,
      fatCot: 1,
      isin: 'BRHGLGCTF004'
    }),
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '12',
      ticker: 'MXRF11',
      tpMerc: '010',
      nomeResumido: 'FII MAXI REN',
      especificacao: 'CI',
      preAbe: 8.85,
      preMax: 8.92,
      preMin: 8.82,
      preMed: 8.88,
      preUlt: 8.88,
      preOfc: 8.87,
      preOfv: 8.89,
      totNeg: 19450,
      quaTot: 1320000,
      volTot: 12988800.00,
      fatCot: 1,
      isin: 'BRMXRFCTF008'
    }),
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '12',
      ticker: 'SNAG11',
      tpMerc: '010',
      nomeResumido: 'FIAGRO SUNO',
      especificacao: 'CI',
      preAbe: 9.54,
      preMax: 9.62,
      preMin: 9.50,
      preMed: 9.58,
      preUlt: 9.58,
      preOfc: 9.57,
      preOfv: 9.59,
      totNeg: 5310,
      quaTot: 380000,
      volTot: 3841800.00,
      fatCot: 1,
      isin: 'BRSNAGCTF000'
    })
  ];
  const trailer = construirTrailerCotahist245(linhas01.length + 2, 'COTAHIST.2026', '20261030');
  return [header, ...linhas01, trailer].join('\r\n') + '\r\n';
}

/**
 * Gera o texto de COTAHIST_A2026.TXT com série histórica de pregões em 2026
 */
export function gerarTextoCotahistAnualReferencia(): string {
  const header = construirHeaderCotahist245('COTAHIST.A2026', '20261030');
  const datas = [
    { dt: '20260331', bbas: 26.90, itub: 33.40, hglg: 156.20, mxrf: 9.72, snag: 9.98 },
    { dt: '20260630', bbas: 27.40, itub: 34.25, hglg: 157.50, mxrf: 9.78, snag: 10.04 },
    { dt: '20260930', bbas: 27.95, itub: 35.10, hglg: 158.20, mxrf: 9.82, snag: 10.09 }
    // CC03.3 — item médio 12: o pregão 2026-10-30 NÃO é gerado com valores
    // calculados aqui — ele reutiliza as 5 linhas do arquivo diário de
    // referência, byte a byte. Diário e anual descrevem o mesmo pregão, e
    // a conferência diário↔anual (agora com 9 campos) exige que os dois
    // concordem em todos os campos conferidos para as datas comuns.
  ];

  const linhas01: string[] = [];
  for (const p of datas) {
    linhas01.push(
      construirLinhaCotahist245({
        dataPregao: p.dt,
        codBdi: '02',
        ticker: 'BBAS3',
        tpMerc: '010',
        nomeResumido: 'BRASIL',
        especificacao: 'ON      NM',
        preAbe: Number((p.bbas - 0.25).toFixed(2)),
        preMax: Number((p.bbas + 0.30).toFixed(2)),
        preMin: Number((p.bbas - 0.35).toFixed(2)),
        preMed: Number((p.bbas - 0.05).toFixed(2)),
        preUlt: p.bbas,
        preOfc: Number((p.bbas - 0.01).toFixed(2)),
        preOfv: Number((p.bbas + 0.01).toFixed(2)),
        totNeg: 31000,
        quaTot: 16000000,
        volTot: 16000000 * p.bbas,
        isin: 'BRBBASACNOR3'
      }),
      construirLinhaCotahist245({
        dataPregao: p.dt,
        codBdi: '02',
        ticker: 'ITUB4',
        tpMerc: '010',
        nomeResumido: 'ITAUUNIBANCO',
        especificacao: 'PN  ED  N1',
        preAbe: Number((p.itub - 0.20).toFixed(2)),
        preMax: Number((p.itub + 0.25).toFixed(2)),
        preMin: Number((p.itub - 0.30).toFixed(2)),
        preMed: Number((p.itub - 0.04).toFixed(2)),
        preUlt: p.itub,
        preOfc: Number((p.itub - 0.01).toFixed(2)),
        preOfv: Number((p.itub + 0.01).toFixed(2)),
        totNeg: 38000,
        quaTot: 21000000,
        volTot: 21000000 * p.itub,
        isin: 'BRITUBACNPR1'
      }),
      construirLinhaCotahist245({
        dataPregao: p.dt,
        codBdi: '12',
        ticker: 'HGLG11',
        tpMerc: '010',
        nomeResumido: 'FII CSHG LOG',
        especificacao: 'CI',
        preAbe: Number((p.hglg - 0.50).toFixed(2)),
        preMax: Number((p.hglg + 0.40).toFixed(2)),
        preMin: Number((p.hglg - 0.60).toFixed(2)),
        preMed: Number((p.hglg - 0.10).toFixed(2)),
        preUlt: p.hglg,
        preOfc: Number((p.hglg - 0.05).toFixed(2)),
        preOfv: Number((p.hglg + 0.05).toFixed(2)),
        totNeg: 5900,
        quaTot: 44000,
        volTot: 44000 * p.hglg,
        isin: 'BRHGLGCTF004'
      }),
      construirLinhaCotahist245({
        dataPregao: p.dt,
        codBdi: '12',
        ticker: 'MXRF11',
        tpMerc: '010',
        nomeResumido: 'FII MAXI REN',
        especificacao: 'CI',
        preAbe: Number((p.mxrf - 0.03).toFixed(2)),
        preMax: Number((p.mxrf + 0.04).toFixed(2)),
        preMin: Number((p.mxrf - 0.05).toFixed(2)),
        preMed: p.mxrf,
        preUlt: p.mxrf,
        preOfc: Number((p.mxrf - 0.01).toFixed(2)),
        preOfv: Number((p.mxrf + 0.01).toFixed(2)),
        totNeg: 18200,
        quaTot: 1200000,
        volTot: 1200000 * p.mxrf,
        isin: 'BRMXRFCTF008'
      }),
      construirLinhaCotahist245({
        dataPregao: p.dt,
        codBdi: '12',
        ticker: 'SNAG11',
        tpMerc: '010',
        nomeResumido: 'FIAGRO SUNO',
        especificacao: 'CI',
        preAbe: Number((p.snag - 0.03).toFixed(2)),
        preMax: Number((p.snag + 0.04).toFixed(2)),
        preMin: Number((p.snag - 0.04).toFixed(2)),
        preMed: p.snag,
        preUlt: p.snag,
        preOfc: Number((p.snag - 0.01).toFixed(2)),
        preOfv: Number((p.snag + 0.01).toFixed(2)),
        totNeg: 4900,
        quaTot: 350000,
        volTot: 350000 * p.snag,
        isin: 'BRSNAGCTF000'
      })
    );
  }

  // CC03.3 — item médio 12: o pregão 2026-10-30 do anual é o mesmo do
  // diário (linhas reutilizadas, não recalculadas) — ver comentário em
  // `datas` acima. Fracionário (BBAS3F) e opção (BBASK290) ficam fora:
  // só entram os 5 tickers do lote padrão.
  const tickersPadrao = new Set(['BBAS3', 'ITUB4', 'HGLG11', 'MXRF11', 'SNAG11']);
  const linhasDiario1030 = gerarTextoCotahistDiarioReferencia()
    .split(/\r?\n/)
    .filter(
      (l) => l.startsWith('01') && l.slice(2, 10) === '20261030' && tickersPadrao.has(l.slice(12, 24).trim())
    );
  linhas01.push(...linhasDiario1030);

  const trailer = construirTrailerCotahist245(linhas01.length + 2, 'COTAHIST.A2026', '20261030');
  return [header, ...linhas01, trailer].join('\r\n') + '\r\n';
}

/**
 * Gera os arquivos CSV internos de dfp_cia_aberta_2025.zip (BBAS3 e ITUB4)
 */
export function gerarArquivosCvmDfp2025Referencia(): Array<{ nomeArquivo: string; conteudoTexto: string }> {
  const cabecalhoContabil =
    'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA';

  const bpaCon = [
    cabecalhoContabil,
    // BBAS3 v1 e v2 (testando seleção determinística da maior versão v2 e ORDEM_EXERC = ÚLTIMO)
    '00.000.000/0001-91;2025-12-31;1;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;ÚLTIMO;2025-12-31;1;Ativo Total;2280000000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;PENÚLTIMO;2024-12-31;1;Ativo Total;2150000000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;ÚLTIMO;2025-12-31;1;Ativo Total;2315400000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;ÚLTIMO;2025-12-31;1.01.01;Caixa e Equivalentes de Caixa;94200000.00;S',
    // ITUB4
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;ÚLTIMO;2025-12-31;1;Ativo Total;2845000000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Balanço Patrimonial Ativo (BPA_con);REAL;MIL;ÚLTIMO;2025-12-31;1.01.01;Caixa e Equivalentes de Caixa;112500000.00;S'
  ].join('\n');

  const bppCon = [
    cabecalhoContabil,
    '00.000.000/0001-91;2025-12-31;1;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Passivo (BPP_con);REAL;MIL;ÚLTIMO;2025-12-31;2.03;Patrimônio Líquido Consolidado;182000000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Balanço Patrimonial Passivo (BPP_con);REAL;MIL;ÚLTIMO;2025-12-31;2.03;Patrimônio Líquido Consolidado;186450000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Balanço Patrimonial Passivo (BPP_con);REAL;MIL;ÚLTIMO;2025-12-31;2.03;Patrimônio Líquido Consolidado;204800000.00;S'
  ].join('\n');

  const dreCon = [
    cabecalhoContabil,
    // BBAS3 v2
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.01;Receitas da Intermediação Financeira;264800000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.03;Resultado Bruto da Intermediação Financeira;98400000.00;S',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo Consolidado do Período;36120000.00;S',
    // Conta por ação 3.99.01.01 (NUNCA deve ser multiplicada por 1000 mesmo que ESCALA_MOEDA seja MIL ou UNIDADE)
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;UNIDADE;ÚLTIMO;2025-12-31;3.99.01.01;Lucro Básico por Ação - ON;6.3200;N',
    // ITUB4 v1
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.01;Receitas da Intermediação Financeira;312500000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.03;Resultado Bruto da Intermediação Financeira;124600000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo Consolidado do Período;41200000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;UNIDADE;ÚLTIMO;2025-12-31;3.99.01.01;Lucro Básico por Ação - ON;4.1000;N',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;UNIDADE;ÚLTIMO;2025-12-31;3.99.01.02;Lucro Básico por Ação - PN;4.1800;N'
  ].join('\n');

  const dreInd = [
    cabecalhoContabil,
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Individual - Demonstração do Resultado (DRE_ind);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo do Período;34800000.00;S',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Individual - Demonstração do Resultado (DRE_ind);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo do Período;39900000.00;S'
  ].join('\n');

  const dfcCon = [
    cabecalhoContabil,
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Fluxo de Caixa (DFC_MD_con);REAL;MIL;ÚLTIMO;2025-12-31;6.03.04;Dividendos e JCP Pagos aos Acionistas;15400000.00;N',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Fluxo de Caixa (DFC_MD_con);REAL;MIL;ÚLTIMO;2025-12-31;6.03.04;Dividendos e JCP Pagos aos Acionistas;22800000.00;N'
  ].join('\n');

  const compCapital = [
    'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURARIA;QT_ACAO_PREF_TESOURARIA;QT_ACAO_TOTAL_TESOURARIA',
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;5730834040;0;5730834040;15420100;0;15420100',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;4958290359;4845844989;9804135348;0;31240500;31240500'
  ].join('\n');

  return [
    { nomeArquivo: 'dfp_cia_aberta_BPA_con_2025.csv', conteudoTexto: bpaCon },
    { nomeArquivo: 'dfp_cia_aberta_BPP_con_2025.csv', conteudoTexto: bppCon },
    { nomeArquivo: 'dfp_cia_aberta_DRE_con_2025.csv', conteudoTexto: dreCon },
    { nomeArquivo: 'dfp_cia_aberta_DRE_ind_2025.csv', conteudoTexto: dreInd },
    { nomeArquivo: 'dfp_cia_aberta_DFC_MD_con_2025.csv', conteudoTexto: dfcCon },
    { nomeArquivo: 'dfp_cia_aberta_composicao_capital_2025.csv', conteudoTexto: compCapital }
  ];
}

/**
 * Gera os 3 arquivos CSV internos de inf_mensal_fii_2026.zip (HGLG11 e MXRF11)
 * Em ordens de linha propositalmente diferentes entre geral, complemento e ativo_passivo
 * para comprovar que a junção NUNCA usa a posição da linha!
 */
export function gerarArquivosCvmFii2026Referencia(): Array<{ nomeArquivo: string; conteudoTexto: string }> {
  const geral = [
    'CNPJ_Fundo_Classe;Codigo_ISIN;Nome_Fundo_Classe;Data_Referencia;Data_Entrega;Versao;Segmento_Atuacao;Publico_Alvo;Gestao;Nome_Administrador',
    '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA FUNDO DE INVESTIMENTO IMOBILIARIO - FII;2026-09-01;2026-10-10;1;Logística;Investidores em Geral;Ativa;PATRIA INVESTIMENTOS DTVM LTDA',
    '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA FUNDO DE INVESTIMENTO IMOBILIARIO - FII;2026-09-01;2026-10-14;2;Logística;Investidores em Geral;Ativa;PATRIA INVESTIMENTOS DTVM LTDA',
    '97.521.225/0001-25;BRMXRFCTF008;MAXI RENDA FUNDO DE INVESTIMENTO IMOBILIARIO - FII;2026-09-01;2026-10-15;1;Títulos e Valores Mobiliários;Investidores em Geral;Ativa;BTG PACTUAL SERVICOS FINANCEIROS S/A DTVM'
  ].join('\n');

  // Ordem propositalmente invertida (MXRF11 primeiro, HGLG11 depois) para validar junção por chave composta!
  const complemento = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Total_Numero_Cotistas;Dividend_Yield_Mes',
    '97.521.225/0001-25;2026-09-01;1;4189500000.00;434600000;9.6399;1185400;0.0094',
    '11.728.688/0001-47;2026-09-01;1;5390000000.00;33786500;159.5312;492100;0.0068',
    '11.728.688/0001-47;2026-09-01;2;5412890000.00;33786500;160.2075;493850;0.0069'
  ].join('\n');

  const ativoPassivo = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Investido;Direitos_Bens_Imoveis;Terrenos;Imoveis_Renda_Acabados;Imoveis_Renda_Construcao;Imoveis_Venda_Acabados;CRI;LCI;Cotas_FII;Acoes_Sociedades_Atividades_Imobiliarias;Valores_Receber_Alugueis;Contas_Receber_Creditos;Total_Passivo;Rendimentos_Distribuir;Taxa_Administracao_Pagar;Taxa_Performance_Pagar;Obrigacoes_Aquisicao_Imoveis;Adiantamento_Alugueis',
    '97.521.225/0001-25;2026-09-01;1;4245000000.00;0.00;0.00;0.00;0.00;0.00;3350000000.00;215000000.00;485000000.00;0.00;0.00;18500000.00;55500000.00;39114000.00;2950000.00;0.00;0.00;0.00',
    '11.728.688/0001-47;2026-09-01;1;5710000000.00;4820000000.00;145000000.00;4495000000.00;180000000.00;0.00;190000000.00;0.00;410000000.00;0.00;41500000.00;12000000.00;320000000.00;37165150.00;2650000.00;0.00;248000000.00;4200000.00',
    '11.728.688/0001-47;2026-09-01;2;5735000000.00;4845000000.00;145000000.00;4520000000.00;180000000.00;0.00;190000000.00;0.00;410000000.00;0.00;42800000.00;12000000.00;322110000.00;37165150.00;2650000.00;0.00;248000000.00;4200000.00'
  ].join('\n');

  return [
    { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: geral },
    { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudoTexto: complemento },
    { nomeArquivo: 'inf_mensal_fii_ativo_passivo_2026.csv', conteudoTexto: ativoPassivo }
  ];
}

/**
 * Gera os 2 arquivos CSV internos de inf_mensal_fiagro_202609.zip (SNAG11 + caso real de mesmo CNPJ com múltiplas classes)
 */
export function gerarArquivosCvmFiagro202609Referencia(): Array<{ nomeArquivo: string; conteudoTexto: string }> {
  const principal = [
    'CNPJ_Classe;Nome_Classe;Codigo_ISIN;Data_Referencia;Data_Entrega;Versao;Publico_Alvo;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Total_Numero_Cotistas;Dividend_Yield_Mes;Creditos_Agronegocio_CRA;Imoveis_Rurais;Participacoes_Societarias_Agro;Valores_Receber;Rendimentos_Distribuir;Total_Passivo',
    '28.152.777/0001-90;SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA;BRSNAGCTF000;2026-09-01;2026-10-13;1;Investidores em Geral;516240000.00;50000000;10.3248;108450;0.0102;452000000.00;38500000.00;0.00;4120000.00;5250000.00;6850000.00',
    // Caso real de FIAGRO onde o mesmo CNPJ_Classe aparece com dois Nome_Classe distintos
    '19.123.456/0001-77;FIAGRO MULTI CREDITO - CLASSE SENIOR;;2026-09-01;2026-10-14;1;Investidores Qualificados;120000000.00;120000;1000.0000;85;0.0110;115000000.00;0.00;0.00;1200000.00;1320000.00;1800000.00',
    '19.123.456/0001-77;FIAGRO MULTI CREDITO - CLASSE SUBORDINADA;;2026-09-01;2026-10-14;1;Investidores Profissionais;30000000.00;30000;1000.0000;12;0.0145;28500000.00;0.00;0.00;400000.00;435000.00;500000.00'
  ].join('\n');

  const subclasse = [
    'CNPJ_Classe;Data_Referencia;Versao;Nome_Classe;Nome_Subclasse;Codigo_ISIN;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Patrimonio_Liquido;Rentabilidade_Efetiva_Mensal',
    '28.152.777/0001-90;2026-09-01;1;SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA;SUBCLASSE UNICA SNAG11;BRSNAGCTF000;50000000;10.3248;516240000.00;0.0102',
    '19.123.456/0001-77;2026-09-01;1;FIAGRO MULTI CREDITO - CLASSE SENIOR;SUBCLASSE SENIOR A;;120000;1000.0000;120000000.00;0.0110',
    '19.123.456/0001-77;2026-09-01;1;FIAGRO MULTI CREDITO - CLASSE SUBORDINADA;SUBCLASSE SUBORDINADA;;30000;1000.0000;30000000.00;0.0145'
  ].join('\n');

  return [
    { nomeArquivo: 'inf_mensal_fiagro_202609.csv', conteudoTexto: principal },
    { nomeArquivo: 'inf_mensal_fiagro_subclasse_202609.csv', conteudoTexto: subclasse }
  ];
}

/**
 * Gera os 5 arquivos ZIP de referência completos (COTAHIST_D30102026.ZIP, COTAHIST_A2026.ZIP,
 * dfp_cia_aberta_2025.zip, inf_mensal_fii_2026.zip, inf_mensal_fiagro_202609.zip)
 * prontos para homologação offline.
 */
export function gerarPacotesZipHomologacaoCC03(): EntradaArquivoImportacaoPublica[] {
  const zipCotahistDiario = criarPacoteZipOffline([
    {
      nomeArquivo: 'COTAHIST_D30102026.TXT',
      conteudoTexto: gerarTextoCotahistDiarioReferencia()
    }
  ]);

  const zipCotahistAnual = criarPacoteZipOffline([
    {
      nomeArquivo: 'COTAHIST_A2026.TXT',
      conteudoTexto: gerarTextoCotahistAnualReferencia()
    }
  ]);

  const zipDfp2025 = criarPacoteZipOffline(gerarArquivosCvmDfp2025Referencia());
  const zipFii2026 = criarPacoteZipOffline(gerarArquivosCvmFii2026Referencia());
  const zipFiagro202609 = criarPacoteZipOffline(gerarArquivosCvmFiagro202609Referencia());

  return [
    { nomeArquivo: 'COTAHIST_D30102026.ZIP', conteudoBytes: zipCotahistDiario },
    { nomeArquivo: 'COTAHIST_A2026.ZIP', conteudoBytes: zipCotahistAnual },
    { nomeArquivo: 'dfp_cia_aberta_2025.zip', conteudoBytes: zipDfp2025 },
    { nomeArquivo: 'inf_mensal_fii_2026.zip', conteudoBytes: zipFii2026 },
    { nomeArquivo: 'inf_mensal_fiagro_202609.zip', conteudoBytes: zipFiagro202609 }
  ];
}
