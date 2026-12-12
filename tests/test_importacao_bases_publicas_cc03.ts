/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Suíte Oficial de Testes Automatizados — CC03.1
 * Importador de Bases Públicas B3 (COTAHIST Diário e Anual) + CVM (DFP, FII, FIAGRO)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  ServiceImportacaoBasesPublicas,
  construirLinhaCotahist245,
  construirHeaderCotahist245,
  construirTrailerCotahist245,
  parseCotahistB3Texto,
  parseCotahistB3EmBlocos,
  parseCotahistB3StreamIncremental,
  parseCvmDfpArquivos,
  AcumuladorCvmDfpIncremental,
  parseCvmFiiArquivos,
  parseCvmFiagroArquivos,
  construirMapaVinculos,
  reconciliarRegistroB3,
  reconciliarCompanhiaDfpCvm,
  reconciliarFiiCvm,
  reconciliarFiagroCvm,
  identificarFonteArquivoPublico,
  gerarPacotesZipHomologacaoCC03,
  criarPacoteZipOffline,
  criarPacoteZipDeflateOffline,
  criarFonteBinariaRandomAccess,
  calcularSha256FonteIncremental,
  inspecionarCabecalhosZipIncremental,
  processarStreamLinhasIncremental,
  extrairArquivosDeZipOffline,
  validarSeparacaoEstritaCamposFinanceiros,
  verificarParidadeRelatorioContraRegistrosProcessados,
  avaliarGatesQualidadeImportacao,
  processarBasesPublicasParaPrevia
} from '../src/services/importacaoBasesPublicas';
import { ServicePersistence, CATALOGO_PADRAO_B3 } from '../src/services/storage';
import { ServiceCalculation } from '../src/services/calculation';
import { VERSOES_HOMOLOGADAS } from '../src/services/validation';

// Mock de ambiente DOM básico para ServicePersistence caso executado em Node puro
if (typeof globalThis.window === 'undefined') {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      Object.keys(store).forEach((k) => delete store[k]);
    }
  };
  (globalThis as any).window = {
    localStorage: (globalThis as any).localStorage,
    addEventListener: () => {}
  };
}

let passed = 0;
let failed = 0;

function assert(condition: boolean, testId: string, description: string) {
  if (condition) {
    passed++;
    console.log(`✅ [PASS] ${testId}: ${description}`);
  } else {
    failed++;
    console.error(`❌ [FAIL] ${testId}: ${description}`);
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('INICIANDO SUÍTE DE TESTES CC03.1 — BASES PÚBLICAS B3 + CVM');
  console.log('======================================================================\n');

  // Garantir geração dos 5 pacotes ZIP físicos de referência em public/amostras_cc03/
  const dirAmostras = path.resolve(process.cwd(), 'public/amostras_cc03');
  if (!fs.existsSync(dirAmostras)) {
    fs.mkdirSync(dirAmostras, { recursive: true });
  }
  const pacotesReferencia = gerarPacotesZipHomologacaoCC03();
  for (const pkg of pacotesReferencia) {
    if (pkg.conteudoBytes) {
      fs.writeFileSync(path.join(dirAmostras, pkg.nomeArquivo), Buffer.from(pkg.conteudoBytes));
    }
  }

  // =========================================================================
  // 1. PARSER B3 — COTAHIST (T01 a T07)
  // =========================================================================
  const header = construirHeaderCotahist245('COTAHIST.2026', '20261030');
  const linhaBbasVista = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '02',
    ticker: 'BBAS3',
    tpMerc: '010',
    nomeResumido: 'BRASIL',
    especificacao: 'ON      NM',
    preAbe: 28.10,
    preMax: 28.65,
    preMin: 27.95,
    preMed: 28.38,
    preUlt: 28.45,
    preOfc: 28.44,
    preOfv: 28.46,
    totNeg: 34210,
    quaTot: 18500000,
    volTot: 525030000.00,
    fatCot: 1,
    isin: 'BRBBASACNOR3'
  });
  const linhaFator100 = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '02',
    ticker: 'LOTE3',
    tpMerc: '010',
    nomeResumido: 'LOTECIA',
    especificacao: 'ON',
    preAbe: 12.50,
    preMax: 13.00,
    preMin: 12.00,
    preMed: 12.60,
    preUlt: 12.80,
    preOfc: 12.75,
    preOfv: 12.85,
    totNeg: 500,
    quaTot: 100000,
    volTot: 12800.00,
    fatCot: 100, // Fator de cotação = 100
    isin: 'BRLOTEACNOR1'
  });
  const linhaFracionario = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '96',
    ticker: 'BBAS3F',
    tpMerc: '020',
    nomeResumido: 'BRASIL',
    especificacao: 'ON      NM',
    preAbe: 28.20,
    preMax: 28.70,
    preMin: 28.00,
    preMed: 28.45,
    preUlt: 28.55,
    preOfc: 28.50,
    preOfv: 28.60,
    totNeg: 1200,
    quaTot: 15000,
    volTot: 428250.00,
    fatCot: 1,
    isin: 'BRBBASACNOR3'
  });
  const trailer = construirTrailerCotahist245(6, 'COTAHIST.2026', '20261030');

  // Inclui linha duplicada de BBAS3 no mesmo pregão para testar T06
  const txtCotahistTeste = [
    header,
    linhaBbasVista,
    linhaBbasVista, // Duplicada!
    linhaFator100,
    linhaFracionario,
    trailer
  ].join('\r\n');

  const resB3 = parseCotahistB3Texto(txtCotahistTeste, 'COTAHIST_D30102026.TXT');

  assert(
    resB3.valido && resB3.totalRegistrosTipo01 === 4 && resB3.registros.length === 2,
    'T01',
    'Leitura exata do registro "01" de 245 caracteres do COTAHIST B3'
  );

  assert(
    resB3.headerNomeArquivo === 'COTAHIST.2026' && resB3.totalLinhasLidas === 6,
    'T02',
    'Descarte de registros "00" (header) e "99" (trailer) sem incluí-los como ativos'
  );

  assert(
    resB3.ultimoRegistroPorTicker['BBAS3']?.preUlt === 28.45 &&
      resB3.ultimoRegistroPorTicker['BBAS3']?.volTot === 525030000.00,
    'T03',
    'Conversão exata de preços e volumes com 2 casas decimais implícitas (/ 100)'
  );

  assert(
    resB3.ultimoRegistroPorTicker['LOTE3']?.fatCot === 100 &&
      resB3.ultimoRegistroPorTicker['LOTE3']?.preUlt === 12.80,
    'T04',
    'Aplicação correta do FATCOT (fator de cotação) sobre os preços posicionais'
  );

  assert(
    resB3.totalIgnoradosFracionarioOpcoes === 1 && !resB3.ultimoRegistroPorTicker['BBAS3F'],
    'T05',
    'Separação estrita entre mercado à vista (TPMERC 010) e fracionário (TPMERC 020 / CODBDI 96)'
  );

  assert(
    resB3.totalDuplicidadesDescartadas === 1 && resB3.historicoPorTicker['BBAS3'].length === 1,
    'T06',
    'Proteção contra pregões duplicados para o mesmo ticker e data'
  );

  // Teste de série anual em blocos (T07)
  const linhaAntiga = construirLinhaCotahist245({
    dataPregao: '20260331',
    codBdi: '02',
    ticker: 'BBAS3',
    tpMerc: '010',
    nomeResumido: 'BRASIL',
    especificacao: 'ON      NM',
    preAbe: 26.50,
    preMax: 27.10,
    preMin: 26.40,
    preMed: 26.80,
    preUlt: 26.90,
    preOfc: 26.89,
    preOfv: 26.91,
    totNeg: 25000,
    quaTot: 12000000,
    volTot: 322800000.00,
    fatCot: 1,
    isin: 'BRBBASACNOR3'
  });
  const resAnual = await parseCotahistB3EmBlocos(
    [header, linhaAntiga, linhaBbasVista, trailer].join('\r\n'),
    'COTAHIST_A2026.TXT',
    { tamanhoBlocoLinhas: 2 }
  );
  assert(
    resAnual.tipoFonte === 'B3_COTAHIST_ANUAL' &&
      resAnual.ultimoRegistroPorTicker['BBAS3']?.dataPregaoIso === '2026-10-30' &&
      resAnual.ultimoRegistroPorTicker['BBAS3']?.preUlt === 28.45 &&
      resAnual.historicoPorTicker['BBAS3']?.length === 2,
    'T07',
    'Seleção da última data válida no COTAHIST Anual processado em blocos'
  );

  // =========================================================================
  // 2. PARSER CVM — DFP (T08 a T14)
  // =========================================================================
  const cabDfp =
    'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA';
  const dreConTeste = [
    cabDfp,
    // Versão 1 (deve ser preterida pela Versão 2)
    '00.000.000/0001-91;2025-12-31;1;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo Consolidado do Período;35000000.00;S',
    // Versão 2 PENÚLTIMO (deve ser ignorado)
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;PENÚLTIMO;2024-12-31;3.11;Lucro/Prejuízo Consolidado do Período;32000000.00;S',
    // Versão 2 ÚLTIMO em MIL
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo Consolidado do Período;36120000.00;S',
    // Conta por ação 3.99.01.01 mesmo com ESCALA_MOEDA = MIL no arquivo (para provar T09 que não multiplica por 1000!)
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.99.01.01;Lucro Básico por Ação - ON;6.3200;N',
    // Companhia com ON + PN (ITUB4) sem LPA unificado 3.99.01
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;019348;DF Consolidado - Demonstração do Resultado (DRE_con);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo Consolidado do Período;41200000.00;S'
  ].join('\n');

  const dreIndTeste = [
    cabDfp,
    '00.000.000/0001-91;2025-12-31;2;BANCO DO BRASIL S.A.;001023;DF Individual - Demonstração do Resultado (DRE_ind);REAL;MIL;ÚLTIMO;2025-12-31;3.11;Lucro/Prejuízo do Período;34800000.00;S'
  ].join('\n');

  const compCapTeste = [
    'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURARIA;QT_ACAO_PREF_TESOURARIA;QT_ACAO_TOTAL_TESOURARIA',
    '60.872.504/0001-23;2025-12-31;1;ITAU UNIBANCO HOLDING S.A.;4958290359;4845844989;9804135348;0;31240500;31240500'
  ].join('\n');

  const resDfp = parseCvmDfpArquivos([
    { nomeArquivo: 'dfp_cia_aberta_DRE_con_2025.csv', conteudo: dreConTeste },
    { nomeArquivo: 'dfp_cia_aberta_DRE_ind_2025.csv', conteudo: dreIndTeste },
    { nomeArquivo: 'dfp_cia_aberta_composicao_capital_2025.csv', conteudo: compCapTeste }
  ]);

  const ciaBbas = resDfp.companhiasPorCnpj['00.000.000/0001-91'];
  const ciaItub = resDfp.companhiasPorCnpj['60.872.504/0001-23'];

  assert(
    ciaBbas?.indicadoresExtraidos.lucroLiquido.valorNormalizado === 36120000000 &&
      ciaBbas?.indicadoresExtraidos.lucroLiquido.unidadeOriginal === 'MIL',
    'T08',
    'Conversão exata de ESCALA_MOEDA = MIL para Reais (× 1.000) em contas monetárias'
  );

  assert(
    ciaBbas?.indicadoresExtraidos.lpaOnOficialCvm.valorNormalizado === 6.32,
    'T09',
    'Manutenção de valores por ação (3.99*) sem multiplicação por 1.000 mesmo em tabela MIL'
  );

  assert(
    ciaBbas?.contasConsolidado.every(
      (c) => c.ordemExerc === 'ÚLTIMO' || (c.ordemExerc === 'PENÚLTIMO' && c.cdConta.startsWith('3.'))
    ),
    'T10',
    'ÚLTIMO é a base; PENÚLTIMO só da DRE (crescimento receita/lucro do painel)'
  );

  assert(
    ciaBbas?.versaoSelecionada === 2 &&
      ciaBbas?.versoesEncontradas.includes(1) &&
      ciaBbas?.versoesEncontradas.includes(2),
    'T11',
    'Escolha determinística da maior VERSAO (VERSAO = 2 sobre VERSAO = 1)'
  );

  assert(
    ciaBbas?.tipoDemonstracaoPreferencial === 'CONSOLIDADO' &&
      ciaBbas?.temConsolidado &&
      ciaBbas?.temIndividual &&
      ciaBbas?.indicadoresExtraidos.lucroLiquido.valorNormalizado === 36120000000,
    'T12',
    'Separação estrita entre Consolidado (referência principal) e Individual'
  );

  assert(
    ciaBbas?.indicadoresExtraidos.dividaLiquida.valorNormalizado === null &&
      ciaBbas?.indicadoresExtraidos.receitaLiquida.valorNormalizado === null,
    'T13',
    'Preservação de null quando conta contábil não existir no demonstrativo (sem converter em zero)'
  );

  assert(
    ciaItub?.indicadoresExtraidos.lpaOficialCvm.valorNormalizado === null &&
      ciaItub?.indicadoresExtraidos.vpaOficialCvm.valorNormalizado === null,
    'T14',
    'Proibição de fabricar LPA ou VPA dividindo lucro/PL por total de ações quando há ON/PN e tesouraria'
  );

  // =========================================================================
  // 3. PARSER CVM — FII (T15 a T19)
  // =========================================================================
  const fiiGeral = [
    'CNPJ_Fundo_Classe;Codigo_ISIN;Nome_Fundo_Classe;Data_Referencia;Data_Entrega;Versao;Segmento_Atuacao',
    '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA FII;2026-09-01;2026-10-10;1;Logística',
    '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA FII;2026-09-01;2026-10-14;2;Logística',
    '97.521.225/0001-25;BRMXRFCTF008;MAXI RENDA FII;2026-09-01;2026-10-15;1;Títulos e Valores Mobiliários',
    // Registro órfão presente apenas em geral e ausente em complemento/ativo_passivo (T16)
    '12.345.678/0001-95;BRORFACTF001;FUNDO INCOMPLETO FII;2026-09-01;2026-10-15;1;Outros'
  ].join('\n');

  const fiiComp = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Total_Numero_Cotistas;Dividend_Yield_Mes',
    // Ordem trocada propositalmente
    '97.521.225/0001-25;2026-09-01;1;4189500000.00;434600000;;1185400;0.0094',
    '11.728.688/0001-47;2026-09-01;1;5390000000.00;33786500;159.5312;492100;0.0068',
    '11.728.688/0001-47;2026-09-01;2;5412890000.00;33786500;160.2075;493850;0.0069'
  ].join('\n');

  const fiiAtvPas = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Investido;CRI;Total_Passivo;Rendimentos_Distribuir',
    '97.521.225/0001-25;2026-09-01;1;4245000000.00;3350000000.00;55500000.00;39114000.00',
    '11.728.688/0001-47;2026-09-01;1;5710000000.00;190000000.00;320000000.00;37165150.00',
    '11.728.688/0001-47;2026-09-01;2;5735000000.00;190000000.00;322110000.00;37165150.00'
  ].join('\n');

  const resFii = parseCvmFiiArquivos([
    { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudo: fiiGeral },
    { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudo: fiiComp },
    { nomeArquivo: 'inf_mensal_fii_ativo_passivo_2026.csv', conteudo: fiiAtvPas }
  ]);

  const hglg = resFii.fundosConsolidados['11.728.688/0001-47'];
  const mxrf = resFii.fundosConsolidados['97.521.225/0001-25'];

  assert(
    hglg?.codigoIsin === 'BRHGLGCTF004' &&
      hglg?.valorPatrimonialCotas.valorNormalizado === 160.2075 &&
      hglg?.totalInvestido === 5735000000 &&
      mxrf?.cri === 3350000000,
    'T15',
    'Junção exata entre geral, complemento e ativo_passivo por chave composta (CNPJ + Data_Referencia + Versao)'
  );

  assert(
    resFii.registrosIncompletos.length === 1 &&
      resFii.registrosIncompletos[0].includes('12.345.678/0001-95'),
    'T16',
    'Detecção de registro FII presente em geral mas ausente em complemento e ativo_passivo'
  );

  assert(
    mxrf?.valorPatrimonialCotas.valorNormalizado === null &&
      mxrf?.terrenos === null,
    'T17',
    'Preservação de null para campos ausentes no Informe Mensal de FII (sem converter em zero)'
  );

  assert(
    hglg?.versao === 2 &&
      hglg?.versoesAnterioresPreservadas.includes(1) &&
      hglg?.dataReferencia === '2026-09-01' &&
      hglg?.dataEntrega === '2026-10-14',
    'T18',
    'Seleção da maior Versao preservando versões anteriores e mantendo Data_Referencia separada de Data_Entrega'
  );

  assert(
    mxrf?.dividendYieldMes.valorNormalizado === 0.94 &&
      mxrf?.dividendYieldMes.unidadeOriginal === 'FRACAO',
    'T19',
    'Não anualização automática do Dividend_Yield_Mes (0.0094 -> 0,94% a.m., nunca multiplicado por 12)'
  );

  // =========================================================================
  // 4. PARSER CVM — FIAGRO (T20 a T22)
  // =========================================================================
  const fiagroPrinc = [
    'CNPJ_Classe;Nome_Classe;Codigo_ISIN;Data_Referencia;Data_Entrega;Versao;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Dividend_Yield_Mes',
    '28.152.777/0001-90;SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA;BRSNAGCTF000;2026-09-01;2026-10-13;1;516240000.00;50000000;10.3248;0.0102',
    '19.123.456/0001-77;FIAGRO MULTI CREDITO - CLASSE SENIOR;;2026-09-01;2026-10-14;1;120000000.00;120000;1000.0000;0.0110',
    '19.123.456/0001-77;FIAGRO MULTI CREDITO - CLASSE SUBORDINADA;;2026-09-01;2026-10-14;1;30000000.00;30000;1000.0000;0.0145'
  ].join('\n');

  const fiagroSub = [
    'CNPJ_Classe;Data_Referencia;Versao;Nome_Classe;Nome_Subclasse;Codigo_ISIN;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas',
    '28.152.777/0001-90;2026-09-01;1;SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA;SUBCLASSE UNICA SNAG11;BRSNAGCTF000;50000000;10.3248',
    '19.123.456/0001-77;2026-09-01;1;;SUBCLASSE AMBIGUA SEM CLASSE PAI;;50000;1000.0000'
  ].join('\n');

  const resFiagro = parseCvmFiagroArquivos([
    { nomeArquivo: 'inf_mensal_fiagro_202609.csv', conteudo: fiagroPrinc },
    { nomeArquivo: 'inf_mensal_fiagro_subclasse_202609.csv', conteudo: fiagroSub }
  ]);

  assert(
    Object.keys(resFiagro.registrosConsolidados).length === 3 &&
      resFiagro.conflitosCnpjDetectados.length === 1,
    'T20',
    'Tratamento de CNPJ_Classe repetido com Nome_Classe diferente sem descarte automático'
  );

  const snagReg = Object.values(resFiagro.registrosConsolidados).find(
    (r) => r.codigoIsin === 'BRSNAGCTF000'
  );
  assert(
    snagReg !== undefined &&
      snagReg.subclasses.length === 1 &&
      resFiagro.avisos.some((a) => a.includes('SUBCLASSE AMBIGUA SEM CLASSE PAI')),
    'T21',
    'Junção segura com subclasse apenas quando a correspondência for inequívoca'
  );

  assert(
    snagReg?.creditosAgronegocioCra === null && snagReg?.imoveisRurais === null,
    'T22',
    'Preservação de null para campos de ativo/lastro não informados no FIAGRO'
  );

  // =========================================================================
  // 5. RECONCILIAÇÃO DE IDENTIDADE (T23 a T26)
  // =========================================================================
  const mapaVinc = construirMapaVinculos(CATALOGO_PADRAO_B3);

  const recIsin = reconciliarFiiCvm(hglg, mapaVinc);
  assert(
    recIsin.reconciliado &&
      recIsin.vinculo?.ticker === 'HGLG11' &&
      recIsin.criterio === 'ISIN_EXATO',
    'T23',
    'Correspondência exata e prioritária por Codigo_ISIN validado'
  );

  const recCnpj = reconciliarCompanhiaDfpCvm(ciaBbas, mapaVinc);
  assert(
    recCnpj.reconciliado &&
      recCnpj.vinculos.some((v) => v.ticker === 'BBAS3') &&
      recCnpj.criterio === 'CNPJ_VINCULO_VALIDADO',
    'T24',
    'Correspondência por CNPJ validado quando há vínculo inequívoco cadastrado'
  );

  // Tentativa de reconciliar empresa com nome parecido ("BANCO DO BRASIL S.A.") mas CNPJ desconhecido -> DEVE BLOQUEAR!
  const ciaNomeParecido = {
    ...ciaBbas,
    cnpjCia: '11.222.333/0001-81',
    denomCia: 'BANCO DO BRASIL S.A.'
  };
  const recNomeBloqueado = reconciliarCompanhiaDfpCvm(ciaNomeParecido, mapaVinc);
  assert(
    !recNomeBloqueado.reconciliado && recNomeBloqueado.criterio === 'SEM_CORRESPONDENCIA',
    'T25',
    'Bloqueio estrito de correspondência automática por semelhança ou igualdade de nome sem CNPJ/ISIN vinculado'
  );

  // Conflito entre ISIN de HGLG11 e CNPJ diferente -> DEVE BLOQUEAR!
  const fiiConflitoIsinCnpj = {
    ...hglg,
    codigoIsin: 'BRHGLGCTF004',
    cnpjFundoClasse: '97.521.225/0001-25' // CNPJ do MXRF11 com ISIN do HGLG11
  };
  const recConflito = reconciliarFiiCvm(fiiConflitoIsinCnpj, mapaVinc);
  assert(
    !recConflito.reconciliado &&
      Boolean(recConflito.motivoPendencia?.includes('Conflito de identidade')),
    'T26',
    'Bloqueio de conflito de identidade quando ISIN e CNPJ apontam para ativos diferentes'
  );

  // =========================================================================
  // 6. SEGURANÇA, PRÉVIA E HOMOLOGAÇÃO DOS 5 ATIVOS REAIS (T27 a T30)
  // =========================================================================
  ServicePersistence.limparTodasChaves();
  const estadoInicial = ServicePersistence.carregarEstado();

  // T27: Arquivo ZIP corrompido
  const previaZipCorrompido = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: [
      {
        nomeArquivo: 'COTAHIST_CORROMPIDO.ZIP',
        conteudoBytes: new Uint8Array([0x00, 0x01, 0x02, 0x03, 0xff])
      }
    ],
    bibliotecaAtual: estadoInicial.biblioteca
  });
  assert(
    !previaZipCorrompido.podeConfirmarImportacao &&
      previaZipCorrompido.arquivosAnalisados[0]?.reconhecido === false &&
      previaZipCorrompido.arquivosAnalisados[0]?.erros.length > 0,
    'T27',
    'Rejeição segura de arquivo ZIP corrompido sem travar a aplicação'
  );

  // T28: Arquivo desconhecido
  const fonteDesc = identificarFonteArquivoPublico(
    'relatorio_aleatorio.csv',
    'coluna_a;coluna_b\n1;2'
  );
  assert(
    fonteDesc === 'NAO_RECONHECIDO',
    'T28',
    'Classificação segura de arquivo desconhecido como NAO_RECONHECIDO'
  );

  // T29: Homologação dos 5 ativos reais sem alterar a Biblioteca antes da confirmação
  const { previa, relatorio } =
    await ServiceImportacaoBasesPublicas.executarHomologacaoCincoAtivosReais(
      estadoInicial.biblioteca,
      estadoInicial.fichasFinanceiras
    );
  const estadoAposPrevia = ServicePersistence.carregarEstado();

  assert(
    relatorio.bibliotecaInalteradaAntesConfirmacao === true &&
      JSON.stringify(estadoInicial.biblioteca) === JSON.stringify(estadoAposPrevia.biblioteca) &&
      relatorio.ativosHomologados.length === 5,
    'T29',
    'Modo Homologação gera prévia dos 5 ativos reais (BBAS3, ITUB4, HGLG11, MXRF11, SNAG11) mantendo a Biblioteca 100% inalterada'
  );

  // T30: Confirmação explícita com preservação de histórico anterior, rollback em falha simulada e integridade do Valuation
  const resFalhaSimulada = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previa, {
    simularFalhaGravacao: true
  });
  const estadoAposRollback = ServicePersistence.carregarEstado();

  const resConfirmacaoReal = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previa, {
    permitirParcial: true
  });
  const estadoFinal = ServicePersistence.carregarEstado();
  const histBbas = ServicePersistence.obterHistoricoFicha('BBAS3');
  const valGrahamBbas = ServiceCalculation.calcularGraham(6.32, 34.0, 28.45);

  assert(
    !resFalhaSimulada.success &&
      resFalhaSimulada.rollbackExecutado === true &&
      JSON.stringify(estadoAposRollback.biblioteca) === JSON.stringify(estadoInicial.biblioteca) &&
      resConfirmacaoReal.success === true &&
      estadoFinal.biblioteca.some((a) => a.ticker === 'HGLG11' && a.cotacao === 149.50) &&
      estadoFinal.biblioteca.some((a) => a.ticker === 'MXRF11' && a.cotacao === 8.88) &&
      estadoFinal.biblioteca.some((a) => a.ticker === 'SNAG11' && a.cotacao === 9.58) &&
      histBbas.length >= 1 &&
      valGrahamBbas.precoJusto !== null,
    'T30',
    'Confirmação atômica grava os 5 ativos reais, preserva snapshot anterior no histórico, executa rollback em falha e mantém Valuation intacto'
  );

  // =========================================================================
  // SUÍTE ADICIONAL OBRIGATÓRIA — 1.0.0-CC03.1.1 (T31 a T48)
  // =========================================================================

  // T31: Leitura incremental de ZIP grande (DEFLATE + Blob.slice) sem carregar tudo em memória
  const linhasGrandePorte: string[] = [construirHeaderCotahist245('COTAHIST.2026', '20261030')];
  for (let i = 1; i <= 2500; i++) {
    const ano = 2016 + Math.floor((i - 1) / 250); // 2016..2025
    const mes = String((Math.floor((i - 1) / 25) % 10) + 1).padStart(2, '0'); // 01..10
    const dia = String(((i - 1) % 25) + 1).padStart(2, '0'); // 01..25
    linhasGrandePorte.push(
      construirLinhaCotahist245({
        dataPregao: `${ano}${mes}${dia}`,
        codBdi: '02',
        ticker: i % 2 === 0 ? 'BBAS3' : 'ITUB4',
        tpMerc: '010',
        nomeResumido: i % 2 === 0 ? 'BRASIL' : 'ITAUUNIBANCO',
        especificacao: i % 2 === 0 ? 'ON      NM' : 'PN  ED  N1',
        preAbe: 28.0 + (i % 40) / 100,
        preMax: 28.9,
        preMin: 27.5,
        preMed: 28.2,
        preUlt: i === 2500 ? 28.45 : 28.0 + (i % 50) / 100,
        preOfc: 28.4,
        preOfv: 28.5,
        totNeg: 1000,
        quaTot: 50000,
        volTot: 1400000.0,
        fatCot: 1,
        isin: i % 2 === 0 ? 'BRBBASACNOR3' : 'BRITUBACNPR1'
      })
    );
  }
  linhasGrandePorte.push(
    construirLinhaCotahist245({
      dataPregao: '20261030',
      codBdi: '02',
      ticker: 'BBAS3',
      tpMerc: '010',
      nomeResumido: 'BRASIL',
      especificacao: 'ON      NM',
      preAbe: 28.1,
      preMax: 28.6,
      preMin: 27.95,
      preMed: 28.32,
      preUlt: 28.45,
      preOfc: 28.4,
      preOfv: 28.5,
      totNeg: 45210,
      quaTot: 18500000,
      volTot: 526325000.0,
      fatCot: 1,
      isin: 'BRBBASACNOR3'
    })
  );
  linhasGrandePorte.push(
    construirTrailerCotahist245(linhasGrandePorte.length + 1, 'COTAHIST.2026', '20261030')
  );

  const zipDeflateBytes = await criarPacoteZipDeflateOffline([
    {
      nomeArquivo: 'COTAHIST_A2026.TXT',
      conteudoBytes: new TextEncoder().encode(linhasGrandePorte.join('\r\n'))
    }
  ]);
  const blobZipGrande = new Blob([zipDeflateBytes as unknown as BlobPart], {
    type: 'application/zip'
  });
  const previaGrande = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: [{ nomeArquivo: 'COTAHIST_A2026.ZIP', arquivoBlob: blobZipGrande }],
    bibliotecaAtual: estadoInicial.biblioteca,
    tamanhoBlocoLeituraBytes: 16384,
    tamanhoBatchLinhas: 250
  });
  assert(
    previaGrande.metricasStreaming?.modoStreamingIncremental === true &&
      (previaGrande.metricasStreaming?.totalBlocosProcessados ?? 0) >= 1 &&
      (previaGrande.metricasStreaming?.buffersTemporariosLiberados ?? 0) >= 1 &&
      previaGrande.arquivosAnalisados[0]?.quantidadeRegistros === 2501 &&
      previaGrande.itensReconciliados.some(
        (i) => i.ticker === 'BBAS3' && i.cotacaoNormalizada?.valorNormalizado === 28.45
      ),
    'T31',
    'Leitura incremental de ZIP DEFLATE grande via Blob.slice sem carregar arquivo inteiro em memória e sem split global'
  );

  // T32: Limite de memória respeitado e bloqueio controlado quando limite é excedido
  let erroLimiteMemoriaInvalido = '';
  try {
    await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [{ nomeArquivo: 'COTAHIST_A2026.ZIP', arquivoBlob: blobZipGrande }],
      bibliotecaAtual: estadoInicial.biblioteca,
      limiteMemoriaBytes: 128
    });
  } catch (err: any) {
    erroLimiteMemoriaInvalido = err?.message || String(err);
  }
  assert(
    previaGrande.metricasStreaming?.modoStreamingIncremental === true &&
      erroLimiteMemoriaInvalido.includes('Limite de memória inválido'),
    'T32',
    'Configuração de limite abaixo do mínimo suportado é rejeitada explicitamente antes do processamento'
  );

  // T33: Registro dividido exatamente na fronteira entre dois blocos de leitura (fragmentoPendente)
  const csvFronteira = [
    'CNPJ_FUNDO_CLASSE;DT_COMPTC;VERSAO;DT_ENTREGA;NOME_FUNDO_CLASSE;SEGMENTO_ATUACAO;PUBLICO_ALVO;CODIGO_ISIN;QTD_COTAS_EMITIDAS',
    '11.728.688/0001-47;2026-09-01;2;2026-10-15;CSHG LOGISTICA FII;Tijolo - Galpões Logísticos;Investidores em Geral;BRHGLGCTF004;33787575',
    '97.521.225/0001-25;2026-09-01;1;2026-10-14;MAXI RENDA FII;Títulos e Valores Mobiliários;Investidores em Geral;BRMXRFCTF008;437352198'
  ].join('\r\n');
  const bytesFronteira = new TextEncoder().encode(csvFronteira);
  // Stream que entrega blocos minúsculos de 19 bytes (cortando todas as linhas e CRLF no meio)
  let offsetFronteira = 0;
  const streamFragmentado = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offsetFronteira >= bytesFronteira.byteLength) {
        controller.close();
        return;
      }
      const fim = Math.min(offsetFronteira + 19, bytesFronteira.byteLength);
      controller.enqueue(bytesFronteira.subarray(offsetFronteira, fim));
      offsetFronteira = fim;
    }
  });
  const linhasReconstruidas: string[] = [];
  const resFronteira = await processarStreamLinhasIncremental({
    stream: streamFragmentado,
    tamanhoBatchLinhas: 1,
    onBatchLinhas: (linhas) => {
      linhasReconstruidas.push(...linhas);
    }
  });
  assert(
    linhasReconstruidas.length === 3 &&
      resFronteira.registrosCruzandoFronteiraBloco > 0 &&
      linhasReconstruidas[1].includes('BRHGLGCTF004;33787575') &&
      linhasReconstruidas[2].includes('BRMXRFCTF008;437352198'),
    'T33',
    'Registros divididos entre múltiplos blocos pequenos de 19 bytes são reconstruídos integralmente sem perda nem truncamento'
  );

  // T34: CSV em UTF-8 processado incrementalmente
  const utf8Stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(csvFronteira));
      controller.close();
    }
  });
  const linhasUtf8: string[] = [];
  const resUtf8 = await processarStreamLinhasIncremental({
    stream: utf8Stream,
    onBatchLinhas: (linhas) => {
      linhasUtf8.push(...linhas);
    }
  });
  assert(
    resUtf8.codificacaoDetectada === 'UTF-8' &&
      linhasUtf8.length === 3 &&
      linhasUtf8[1].includes('Galpões Logísticos'),
    'T34',
    'CSV em UTF-8 detectado e decodificado corretamente em streaming'
  );

  // T35: CSV em Windows-1252 / Latin-1 com caracteres acentuados (Ç, Ã, É, Ó, Ú)
  const latin1Line = new Uint8Array([
    0x41, 0xc7, 0xc3, 0x4f, 0x3b, 0x43, 0x52, 0xc9, 0x44, 0x49, 0x54, 0x4f, 0x20, 0x49, 0x4d, 0x4f,
    0x42, 0x49, 0x4c, 0x49, 0xc1, 0x52, 0x49, 0x4f, 0x3b, 0xda, 0x4c, 0x54, 0x49, 0x4d, 0x4f, 0x0a
  ]);
  const win1252Stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(latin1Line);
      controller.close();
    }
  });
  const linhasWin1252: string[] = [];
  const resWin1252 = await processarStreamLinhasIncremental({
    stream: win1252Stream,
    onBatchLinhas: (linhas) => {
      linhasWin1252.push(...linhas);
    }
  });
  assert(
    resWin1252.codificacaoDetectada === 'WINDOWS-1252' &&
      linhasWin1252[0] === 'AÇÃO;CRÉDITO IMOBILIÁRIO;ÚLTIMO',
    'T35',
    'CSV em Windows-1252 / Latin-1 detectado automaticamente e acentuação preservada'
  );

  // T36: ZIP corrompido (assinatura inválida e EOCD truncado)
  const zipEocdTruncado = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0xff]);
  const inspZipTruncado = await inspecionarCabecalhosZipIncremental(
    criarFonteBinariaRandomAccess({ nomeArquivo: 'truncado.zip', conteudoBytes: zipEocdTruncado })
  );
  assert(
    inspZipTruncado.valido === false && Boolean(inspZipTruncado.erro),
    'T36',
    'ZIP corrompido ou com EOCD truncado é rejeitado na inspeção incremental de cabeçalhos sem travar'
  );

  // T37: Arquivo interno esperado ausente no ZIP
  const zipSemArquivoEsperadoBytes = criarPacoteZipOffline([
    { nomeArquivo: 'leia_me_instrucoes.txt', conteudoTexto: 'Sem CSVs contábeis neste pacote' }
  ]);
  const previaSemInterno = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: [
      { nomeArquivo: 'dfp_cia_aberta_2025.zip', conteudoBytes: zipSemArquivoEsperadoBytes }
    ],
    bibliotecaAtual: estadoInicial.biblioteca
  });
  assert(
    previaSemInterno.arquivosAnalisados[0]?.reconhecido === false &&
      previaSemInterno.itensReconciliados.length === 0,
    'T37',
    'ZIP com arquivo interno esperado ausente é sinalizado como não reconhecido sem corromper o estado'
  );

  // T38: Múltiplos arquivos dentro do mesmo ZIP (BPP + DRE no DFP e Geral + Complemento no FII)
  const arqDfpAnalisado = previa.arquivosAnalisados.find((a) =>
    a.nomeArquivo.includes('dfp_cia_aberta_2025.zip')
  );
  const arqFiiAnalisado = previa.arquivosAnalisados.find((a) =>
    a.nomeArquivo.includes('inf_mensal_fii_2026.zip')
  );
  assert(
    Boolean(
      arqDfpAnalisado &&
        arqDfpAnalisado.nomeInternoExtraido?.includes('dfp_cia_aberta_BPP_con_2025.csv') &&
        arqDfpAnalisado.nomeInternoExtraido?.includes('dfp_cia_aberta_DRE_con_2025.csv') &&
        arqFiiAnalisado &&
        arqFiiAnalisado.nomeInternoExtraido?.includes('inf_mensal_fii_geral_2026.csv') &&
        arqFiiAnalisado.nomeInternoExtraido?.includes('inf_mensal_fii_complemento_2026.csv')
    ),
    'T38',
    'Múltiplos arquivos internos dentro do mesmo ZIP (DFP BPP+DRE e FII Geral+Complemento) são extraídos e consolidados em streaming'
  );

  // T39: Cancelamento no meio da leitura (AbortController)
  const abortCtrl = new AbortController();
  const previaCancelada = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: pacotesReferencia,
    bibliotecaAtual: estadoInicial.biblioteca,
    signal: abortCtrl.signal,
    onProgress: (prog) => {
      if (prog.indiceArquivoAtual >= 1) {
        abortCtrl.abort();
      }
    }
  });
  const resConfirmarCancelada =
    ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previaCancelada);
  assert(
    previaCancelada.cancelado === true &&
      previaCancelada.podeConfirmarImportacao === false &&
      resConfirmarCancelada.success === false,
    'T39',
    'Cancelamento no meio da leitura interrompe imediatamente o streaming e bloqueia confirmação'
  );

  // T40: Falha de descompactação / CRC-32 divergente em entrada ZIP
  const zipValidoBytes = criarPacoteZipOffline([
    {
      nomeArquivo: 'COTAHIST_D30102026.TXT',
      conteudoTexto: [
        construirHeaderCotahist245('COTAHIST.2026', '20261030'),
        construirLinhaCotahist245({
          dataPregao: '20261030',
          codBdi: '02',
          ticker: 'BBAS3',
          tpMerc: '010',
          nomeResumido: 'BRASIL',
          especificacao: 'ON      NM',
          preAbe: 28.1,
          preMax: 28.6,
          preMin: 27.95,
          preMed: 28.32,
          preUlt: 28.45,
          preOfc: 28.4,
          preOfv: 28.5,
          totNeg: 45210,
          quaTot: 18500000,
          volTot: 526325000.0,
          fatCot: 1,
          isin: 'BRBBASACNOR3'
        }),
        construirTrailerCotahist245(3, 'COTAHIST.2026', '20261030')
      ].join('\r\n')
    }
  ]);
  // Adulterar 1 byte de dados dentro do payload do ZIP para provocar falha de CRC-32 na leitura streaming
  const zipCrcAdulterado = new Uint8Array(zipValidoBytes);
  zipCrcAdulterado[65] ^= 0xff;
  const previaCrcInvalido = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: [{ nomeArquivo: 'COTAHIST_D30102026.ZIP', conteudoBytes: zipCrcAdulterado }],
    bibliotecaAtual: estadoInicial.biblioteca
  });
  assert(
    previaCrcInvalido.arquivosAnalisados[0]?.erros.some((e) => e.includes('CRC-32')) === true,
    'T40',
    'Falha de descompactação / adulteração de payload detectada por verificação incremental de CRC-32'
  );

  // T41: Falha de persistência do histórico com rollback integral garantido
  const estadoAntesT41 = ServicePersistence.carregarEstado();
  const resFalhaHistT41 = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previa, {
    simularFalhaHistorico: true
  });
  const estadoDepoisT41 = ServicePersistence.carregarEstado();
  assert(
    resFalhaHistT41.success === false &&
      resFalhaHistT41.rollbackExecutado === true &&
      JSON.stringify(estadoAntesT41.biblioteca) === JSON.stringify(estadoDepoisT41.biblioteca),
    'T41',
    'Falha simulada ao gravar histórico aciona rollback atômico integral preservando o estado anterior'
  );

  // T42: Detecção de arquivo duplicado por SHA-256 e reprocessamento idempotente
  const previaComDuplicata = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: [pacotesReferencia[0], pacotesReferencia[0]],
    bibliotecaAtual: estadoInicial.biblioteca
  });
  assert(
    previaComDuplicata.arquivosAnalisados.length === 2 &&
      previaComDuplicata.arquivosAnalisados[1].duplicadoDetectado === true &&
      previaComDuplicata.conflitosEDuplicidades.some((c) =>
        c.includes('Arquivo duplicado detectado')
      ),
    'T42',
    'Reprocessamento de arquivo idêntico no mesmo lote detecta duplicidade por SHA-256 sem duplicar ativos reconciliados'
  );

  // T43: Hash SHA-256 incremental consistente com crypto.createHash('sha256') do Node
  let todosHashesConferem = true;
  for (const pac of pacotesReferencia) {
    if (!pac.conteudoBytes) continue;
    const esperadoNode = crypto.createHash('sha256').update(pac.conteudoBytes).digest('hex');
    const calculadoStream = await calcularSha256FonteIncremental(
      criarFonteBinariaRandomAccess({
        nomeArquivo: pac.nomeArquivo,
        conteudoBytes: pac.conteudoBytes
      }),
      8192
    );
    const noRelatorio = relatorio.arquivosProcessados.find(
      (a) => a.nomeArquivo === pac.nomeArquivo
    )?.hashSha256;
    if (esperadoNode !== calculadoStream || esperadoNode !== noRelatorio) {
      todosHashesConferem = false;
    }
  }
  assert(
    todosHashesConferem && relatorio.arquivosProcessados.length === 5,
    'T43',
    'Hash SHA-256 incremental dos 5 arquivos oficiais é 100% idêntico ao SHA-256 criptográfico padrão'
  );

  // T44: Paridade 100% entre RelatorioHomologacaoCC03 e registros processados na prévia
  const paridadeRelatorio = verificarParidadeRelatorioContraRegistrosProcessados(
    previa,
    relatorio
  );
  assert(
    paridadeRelatorio.integro === true &&
      paridadeRelatorio.divergencias.length === 0 &&
      relatorio.versao === '1.0.0-CC03.1.1' &&
      Boolean(relatorio.execucaoId),
    'T44',
    'Paridade 100% verificada entre o Relatório Oficial de Homologação e os objetos processados na prévia'
  );

  // T45: Separação estrita entre cotação (preço unitário B3) e patrimônio líquido (total contábil CVM)
  const validacoesSeparacao = previa.itensReconciliados.map((item) =>
    validarSeparacaoEstritaCamposFinanceiros(item)
  );
  const bbasRec = previa.itensReconciliados.find((i) => i.ticker === 'BBAS3');
  const itubRec = previa.itensReconciliados.find((i) => i.ticker === 'ITUB4');
  assert(
    validacoesSeparacao.every((v) => v.integro === true) &&
      bbasRec?.cotacaoNormalizada?.valorNormalizado === 16.47 &&
      bbasRec?.patrimonioLiquidoNormalizado?.valorNormalizado === 186450000000 &&
      bbasRec?.lucroLiquidoNormalizado?.valorNormalizado === 36120000000 &&
      itubRec?.cotacaoNormalizada?.valorNormalizado === 38.69 &&
      itubRec?.patrimonioLiquidoNormalizado?.valorNormalizado === 204800000000 &&
      itubRec?.lucroLiquidoNormalizado?.valorNormalizado === 41200000000,
    'T45',
    'Separação estrita entre cotacao (R$/ação), patrimonioLiquido (R$ total), lucroLiquido (R$ total), LPA e VPA com rastreabilidade completa'
  );

  // T46: Preservação rigorosa das datas originais por fonte (dataReferenciaCotacao, dataReferenciaContabil, dataEntrega)
  const hglgRec = previa.itensReconciliados.find((i) => i.ticker === 'HGLG11');
  const mxrfRec = previa.itensReconciliados.find((i) => i.ticker === 'MXRF11');
  const snagRec = previa.itensReconciliados.find((i) => i.ticker === 'SNAG11');
  assert(
    bbasRec?.dataReferenciaCotacao === '2026-10-30' &&
      bbasRec?.dataReferenciaContabil === '2025-12-31' &&
      hglgRec?.dataReferenciaCotacao === '2026-10-30' &&
      hglgRec?.dataReferenciaContabil === '2026-09-01' &&
      hglgRec?.vpaNormalizado?.dataEntrega === '2026-10-14' &&
      mxrfRec?.vpaNormalizado?.dataEntrega === '2026-10-15' &&
      snagRec?.dataReferenciaCotacao === '2026-10-30' &&
      snagRec?.dataReferenciaContabil === '2026-09-01' &&
      snagRec?.vpaNormalizado?.dataEntrega === '2026-10-13',
    'T46',
    'Preservação rigorosa das datas originais por fonte (Pregão B3, Competência CVM e Data de Entrega CVM)'
  );

  // T47: Conferência cruzada COTAHIST Diário vs Anual para 30/10/2026 e ausência de erro de ponto flutuante em centavos
  const itubRel = relatorio.ativosHomologados.find((a) => a.ticker === 'ITUB4');
  assert(
    relatorio.conferenciaCotahistDiarioVsAnual?.paridadeConfirmada === true &&
      relatorio.conferenciaCotahistDiarioVsAnual?.divergenciasEncontradas.length === 0 &&
      relatorio.conferenciaCotahistDiarioVsAnual?.tickersConferidos.length === 5 &&
      itubRel?.valoresNormalizados.cotacao?.valorOriginal === 3869 &&
      String(itubRel?.valoresNormalizados.cotacao?.valorOriginal) === '3869',
    'T47',
    'Conferência cruzada COTAHIST Diário vs Anual (30/10/2026) 100% idêntica para os 5 ativos e valorOriginal inteiro exato (3869 sem erro de ponto flutuante)'
  );

  // T49: Linha sem delimitador não pode crescer indefinidamente em memória.
  let erroLinhaGrande = '';
  try {
    const streamLinhaGrande = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('X'.repeat(2048)));
        controller.close();
      }
    });
    await processarStreamLinhasIncremental({
      stream: streamLinhaGrande,
      limiteLinhaBytes: 1024,
      onBatchLinhas: () => {}
    });
  } catch (err: any) {
    erroLinhaGrande = err?.message || String(err);
  }
  assert(
    erroLinhaGrande.includes('excede o limite configurado'),
    'T49',
    'Linha sem quebra é interrompida ao ultrapassar o orçamento máximo por linha'
  );

  // T50: Configuração inválida de lote é rejeitada antes da leitura.
  let erroBatchInvalido = '';
  try {
    const streamBatchInvalido = new ReadableStream<Uint8Array>({
      start(controller) { controller.close(); }
    });
    await processarStreamLinhasIncremental({
      stream: streamBatchInvalido,
      tamanhoBatchLinhas: 0,
      onBatchLinhas: () => {}
    });
  } catch (err: any) {
    erroBatchInvalido = err?.message || String(err);
  }
  assert(
    erroBatchInvalido.includes('Tamanho de lote inválido'),
    'T50',
    'Tamanho de lote zero é rejeitado explicitamente'
  );

  // T51: Lote válido mantém processamento incremental e entrega todas as linhas.
  const streamLoteValido = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('linha-1\nlinha-2\nlinha-3\n'));
      controller.close();
    }
  });
  const linhasLoteValido: string[] = [];
  await processarStreamLinhasIncremental({
    stream: streamLoteValido,
    tamanhoBatchLinhas: 2,
    onBatchLinhas: (linhas) => { linhasLoteValido.push(...linhas); }
  });
  assert(
    linhasLoteValido.join('|') === 'linha-1|linha-2|linha-3',
    'T51',
    'Processamento por lotes preserva a sequência e o conteúdo das linhas'
  );

  // T52: API de extração integral rejeita materialização acima do orçamento explícito.
  const zipMaterializacao = criarPacoteZipOffline([
    { nomeArquivo: 'BASE.csv', conteudoTexto: 'A;B\n' + 'X'.repeat(2048) }
  ]);
  const resultadoMaterializacao = await extrairArquivosDeZipOffline(zipMaterializacao, 1024);
  assert(
    resultadoMaterializacao.valido === false &&
      (resultadoMaterializacao.erro || '').includes('Extração integral bloqueada'),
    'T52',
    'Extração que retorna strings completas bloqueia conteúdo acima do orçamento configurado'
  );

  // T56: arquivos auxiliares oficiais CVM (catálogo e parecer) não são tratados como demonstrativos.
  const acumuladorDfpT56 = new AcumuladorCvmDfpIncremental();
  const metadataDfpT56 = acumuladorDfpT56.iniciarArquivo('dfp_cia_aberta_2025.csv');
  const parecerDfpT56 = acumuladorDfpT56.iniciarArquivo('dfp_cia_aberta_parecer_2025.csv');
  const demonstrativoDfpT56 = acumuladorDfpT56.iniciarArquivo('dfp_cia_aberta_DRE_con_2025.csv');
  assert(
    !metadataDfpT56.reconhecido && !parecerDfpT56.reconhecido && demonstrativoDfpT56.reconhecido,
    'T56',
    'Catálogo e parecer CVM são ignorados como auxiliares; demonstrativos contábeis válidos permanecem reconhecidos'
  );

  // -------------------------------------------------------------------------
  // Regressão CC03.2 — item crítico 4 (trailer do COTAHIST + sanidade de preços)
  // Antes: o registro "99" era descartado sem leitura e o header nunca era
  // validado — um arquivo truncado importava como completo. Agora o trailer é
  // conferido contra as linhas lidas e preços inconsistentes rejeitam a linha.
  // -------------------------------------------------------------------------

  // T57: arquivo completo com trailer correto é válido e consistente.
  assert(
    resB3.valido === true &&
      resB3.trailerEncontrado === true &&
      resB3.trailerTotalRegistros === 6 &&
      resB3.trailerTotalRegistros === resB3.totalLinhasLidas &&
      resB3.trailerConsistente === true,
    'T57',
    'Trailer (registro "99") lido e validado: total 6 confere com as linhas lidas e arquivo é válido'
  );

  // T58: arquivo truncado (trailer informa 6, mas só 5 linhas existem) é rejeitado.
  const txtTruncadoT58 = [header, linhaBbasVista, linhaFator100, linhaFracionario, trailer].join('\r\n');
  const resTruncadoT58 = parseCotahistB3Texto(txtTruncadoT58, 'COTAHIST_D30102026.TXT');
  assert(
    resTruncadoT58.valido === false &&
      resTruncadoT58.trailerEncontrado === true &&
      resTruncadoT58.trailerTotalRegistros === 6 &&
      resTruncadoT58.totalLinhasLidas === 5 &&
      resTruncadoT58.erros.some((e) => e.includes('Trailer') && e.includes('divergente')),
    'T58',
    'Arquivo truncado é REJEITADO: trailer informa 6 registros, mas só 5 linhas foram lidas'
  );

  // T59: arquivo sem trailer é rejeitado (integridade não confirmável).
  const txtSemTrailerT59 = [header, linhaBbasVista, linhaFator100].join('\r\n');
  const resSemTrailerT59 = parseCotahistB3Texto(txtSemTrailerT59, 'COTAHIST_D30102026.TXT');
  assert(
    resSemTrailerT59.valido === false &&
      resSemTrailerT59.trailerEncontrado === false &&
      resSemTrailerT59.erros.some((e) => e.includes('Trailer') && e.includes('ausente')),
    'T59',
    'Arquivo sem trailer (registro "99") é REJEITADO com erro explícito de integridade'
  );

  // T60: linha com preços inconsistentes (PREMIN > PREMAX e PREULT fora do intervalo) é rejeitada.
  const linhaMinMaiorMaxT60 = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '02',
    ticker: 'ERRO1',
    tpMerc: '010',
    nomeResumido: 'ERRO',
    especificacao: 'ON',
    preAbe: 28.10,
    preMax: 28.00,
    preMin: 29.00,
    preMed: 28.38,
    preUlt: 28.45,
    preOfc: 28.44,
    preOfv: 28.46,
    totNeg: 100,
    quaTot: 1000,
    volTot: 28450.0,
    fatCot: 1,
    isin: 'BRERROACNOR1'
  });
  const linhaUltForaIntervaloT60 = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '02',
    ticker: 'ERRO2',
    tpMerc: '010',
    nomeResumido: 'ERRO',
    especificacao: 'ON',
    preAbe: 28.10,
    preMax: 28.65,
    preMin: 27.95,
    preMed: 28.38,
    preUlt: 29.50,
    preOfc: 28.44,
    preOfv: 28.46,
    totNeg: 100,
    quaTot: 1000,
    volTot: 29500.0,
    fatCot: 1,
    isin: 'BRERROACNOR2'
  });
  const txtPrecosInvalidosT60 = [
    header,
    linhaBbasVista,
    linhaMinMaiorMaxT60,
    linhaUltForaIntervaloT60,
    construirTrailerCotahist245(5, 'COTAHIST.2026', '20261030')
  ].join('\r\n');
  const resPrecosInvalidosT60 = parseCotahistB3Texto(txtPrecosInvalidosT60, 'COTAHIST_D30102026.TXT');
  assert(
    resPrecosInvalidosT60.valido === false &&
      resPrecosInvalidosT60.registros.length === 1 &&
      resPrecosInvalidosT60.registros[0].ticker === 'BBAS3' &&
      resPrecosInvalidosT60.erros.some((e) => e.includes('ERRO1') && e.includes('PREMIN')) &&
      resPrecosInvalidosT60.erros.some((e) => e.includes('ERRO2') && e.includes('PREULT')),
    'T60',
    'Linhas com PREMIN > PREMAX e PREULT fora de [PREMIN, PREMAX] são rejeitadas com erro explícito; só a linha válida entra'
  );

  // -------------------------------------------------------------------------
  // Regressão CC03.2 — item crítico 3 (gates de qualidade na importação)
  // Antes: a única condição para confirmar era "≥1 item no lote" — um lote com
  // 90% das linhas rejeitadas ou uma DFP sem nenhuma conta casada era confirmado
  // como APROVADO. Agora os gates bloqueiam a confirmação com motivo explícito.
  // -------------------------------------------------------------------------

  // T61: lote bom (taxa de rejeição 2%, DFP com contas casadas) é aprovado.
  const gatesBomT61 = avaliarGatesQualidadeImportacao({
    arquivos: [
      { nomeArquivo: 'COTAHIST_D30102026.ZIP', reconhecido: true, registrosAceitos: 98, registrosRejeitados: 2 }
    ],
    totalRegistrosLidos: 100,
    itensReconciliados: 5,
    itensRejeitados: 0,
    dfpProcessado: true,
    dfpContasCasadas: 28
  });
  assert(
    gatesBomT61.aprovado === true && gatesBomT61.bloqueios.length === 0 && gatesBomT61.taxaRejeicao === 0.02,
    'T61',
    'Lote bom passa nos gates: taxa de rejeição 2% (limite 10%) e DFP com 28 contas casadas'
  );

  // T62: lote com 90% de rejeição é bloqueado.
  const gatesRuimT62 = avaliarGatesQualidadeImportacao({
    arquivos: [
      { nomeArquivo: 'COTAHIST_D30102026.ZIP', reconhecido: true, registrosAceitos: 10, registrosRejeitados: 90 }
    ],
    totalRegistrosLidos: 100,
    itensReconciliados: 1,
    itensRejeitados: 9,
    dfpProcessado: false,
    dfpContasCasadas: 0
  });
  assert(
    gatesRuimT62.aprovado === false &&
      gatesRuimT62.taxaRejeicao === 0.9 &&
      gatesRuimT62.bloqueios.some((b) => b.includes('90.0%')),
    'T62',
    'Lote com 90% de rejeição é BLOQUEADO pelos gates (limite 10%)'
  );

  // T63: DFP sem nenhuma conta casada é bloqueada, mesmo com rejeição baixa.
  const gatesDfpVaziaT63 = avaliarGatesQualidadeImportacao({
    arquivos: [
      { nomeArquivo: 'dfp_cia_aberta_2025.zip', reconhecido: true, registrosAceitos: 50, registrosRejeitados: 0 }
    ],
    totalRegistrosLidos: 50,
    itensReconciliados: 1,
    itensRejeitados: 0,
    dfpProcessado: true,
    dfpContasCasadas: 0
  });
  assert(
    gatesDfpVaziaT63.aprovado === false &&
      gatesDfpVaziaT63.bloqueios.some((b) => b.includes('DFP') && b.includes('nenhuma conta')),
    'T63',
    'DFP sem nenhuma conta contábil casada é BLOQUEADA pelos gates, mesmo sem rejeições'
  );

  // T64: integração — ZIP B3 com 1 linha válida e 9 inválidas não pode ser confirmado.
  const linhasRuinsT64 = Array.from({ length: 9 }, (_, i) => `XXLINHA_INVALIDA_${i}`);
  const zipRuimT64 = criarPacoteZipOffline([
    {
      nomeArquivo: 'COTAHIST_D30102026.TXT',
      conteudoTexto: [
        header,
        linhaBbasVista,
        ...linhasRuinsT64,
        construirTrailerCotahist245(12, 'COTAHIST.2026', '20261030')
      ].join('\r\n')
    }
  ]);
  const previaRuimT64 = await processarBasesPublicasParaPrevia({
    arquivos: [{ nomeArquivo: 'COTAHIST_D30102026.ZIP', conteudoBytes: zipRuimT64 }],
    bibliotecaAtual: estadoInicial.biblioteca,
    modoHomologacao: false
  });
  assert(
    previaRuimT64.podeConfirmarImportacao === false &&
      previaRuimT64.gatesQualidade?.aprovado === false &&
      (previaRuimT64.gatesQualidade?.taxaRejeicao ?? 0) > 0.1 &&
      (previaRuimT64.gatesQualidade?.bloqueios.length ?? 0) > 0,
    'T64',
    'Integração: lote B3 com 90% de linhas rejeitadas tem confirmação BLOQUEADA pelos gates (podeConfirmarImportacao=false)'
  );

  // T53: Importação parcial exige autorização explícita (não pode ser aceita por padrão).
  const previaParcialT53 = JSON.parse(JSON.stringify(previa));
  if (previaParcialT53.payloadCompativelPersistencia) {
    previaParcialT53.payloadCompativelPersistencia.rejeitados = Math.max(
      1,
      previaParcialT53.payloadCompativelPersistencia.rejeitados || 0
    );
  }
  const estadoAntesT53 = ServicePersistence.carregarEstado();
  const resParcialSemConsentimento =
    ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previaParcialT53);
  const estadoDepoisT53 = ServicePersistence.carregarEstado();
  assert(
    resParcialSemConsentimento.success === false &&
      String(resParcialSemConsentimento.error || '').toLowerCase().includes('confirme explicitamente') &&
      JSON.stringify(estadoAntesT53) === JSON.stringify(estadoDepoisT53),
    'T53',
    'Importação com rejeitados é bloqueada por padrão e não altera nenhum dado sem consentimento explícito'
  );

  // T54: Rollback verifica biblioteca, fichas, histórico, lotes e carteira, não apenas a biblioteca.
  const estadoCompletoAntesT54 = ServicePersistence.carregarEstado();
  const resRollbackCompletoT54 = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previa, {
    permitirParcial: true,
    simularFalhaGravacao: true
  });
  const estadoCompletoDepoisT54 = ServicePersistence.carregarEstado();
  assert(
    resRollbackCompletoT54.success === false &&
      resRollbackCompletoT54.rollbackExecutado === true &&
      resRollbackCompletoT54.rollbackFalhou === false &&
      JSON.stringify(estadoCompletoAntesT54) === JSON.stringify(estadoCompletoDepoisT54),
    'T54',
    'Falha de gravação restaura integralmente biblioteca, carteira, fichas, histórico e lotes de importação'
  );

  // T55: Retomada segura é um novo processamento determinístico dos arquivos retidos, nunca continuação de estado parcial.
  const previaRetomadaT55 = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: pacotesReferencia,
    bibliotecaAtual: estadoCompletoAntesT54.biblioteca,
    fichasAtuais: estadoCompletoAntesT54.fichasFinanceiras
  });
  assert(
    previaRetomadaT55.cancelado !== true &&
      previaRetomadaT55.arquivosAnalisados.length === pacotesReferencia.length &&
      previaRetomadaT55.podeConfirmarImportacao === previa.podeConfirmarImportacao &&
      JSON.stringify(ServicePersistence.carregarEstado()) === JSON.stringify(estadoCompletoAntesT54),
    'T55',
    'Retomada reprocessa os arquivos originais do início, produz prévia válida e mantém persistência intacta até nova confirmação'
  );

  // T48: Regressão de versões homologadas e identidade byte a byte entre plataforma_b3_CC01.html e plataforma_b3_CC01.txt
  const htmlBytes = fs.readFileSync(
    path.resolve(process.cwd(), 'public', 'plataforma_b3_CC01.html')
  );
  const txtBytes = fs.readFileSync(
    path.resolve(process.cwd(), 'public', 'plataforma_b3_CC01.txt')
  );
  assert(
    VERSOES_HOMOLOGADAS.includes('1.0.0-CC03.1.1') &&
      VERSOES_HOMOLOGADAS.includes(
        '1.0.0-CC03.1.1 — CORREÇÃO E HOMOLOGAÇÃO DO IMPORTADOR DE BASES PÚBLICAS B3 + CVM'
      ) &&
      htmlBytes.byteLength === txtBytes.byteLength &&
      Buffer.compare(htmlBytes, txtBytes) === 0,
    'T48',
    'Versão 1.0.0-CC03.1.1 registrada em VERSOES_HOMOLOGADAS e identidade byte a byte comprovada entre plataforma_b3_CC01.html e plataforma_b3_CC01.txt'
  );

  // Salvar relatório oficial único de homologação em disco para auditoria
  const jsonOficial = JSON.stringify(relatorio, null, 2);
  fs.writeFileSync(path.join(dirAmostras, 'relatorio_homologacao_cc03_1.json'), jsonOficial, 'utf-8');
  fs.writeFileSync(
    path.join(dirAmostras, 'relatorio_homologacao_cc03_1_1.json'),
    jsonOficial,
    'utf-8'
  );

  console.log('\n======================================================================');
  console.log(
    `RESULTADO FINAL 1.0.0-CC03.1.1: ${passed} PASSARAM | ${failed} FALHARAM (Total: ${passed + failed})`
  );
  console.log('======================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Erro fatal na execução dos testes CC03.1.1:', err);
  process.exit(1);
});
