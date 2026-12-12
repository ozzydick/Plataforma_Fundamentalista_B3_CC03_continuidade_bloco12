/**
 * Suíte de testes — Recomendações finais (aprovadas por Rodrigo).
 * Cobre:
 *  R1 — Calculadoras de FII e FIAGRO nas abas correspondentes, reutilizando
 *       calcularIndicadoresFicha / gerarFichaPadraoAtivo (nenhuma fórmula nova).
 *       Sem VP/VPA, o P/VP é DADO_INSUFICIENTE com resultado null — nunca fabricado.
 *  R2 — Extração automática de FCO (6.01) e CAPEX (6.02) da DFP para o DCF,
 *       com gabarito, caso ambíguo e validação contra as 2 empresas reais das
 *       amostras do projeto (Banco do Brasil e Itaú Unibanco).
 *  R3 — Higiene: formato do spread negativo e retorno real do simulador
 *       (Fisher), sem tocar em calcularJurosCompostos.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ServiceCalculation } from '../src/services/calculation';
import {
  parseCvmDfpArquivos,
  extrairFluxoCaixaDfp
} from '../src/services/importacaoBasesPublicas/cvmDfpParser';
import { extrairArquivosDeZipOffline } from '../src/services/importacaoBasesPublicas/zipExtractor';
import type { LinhaContaDfpCvm } from '../src/services/importacaoBasesPublicas/types';
import type { AtivoFundamentalista } from '../src/types';

let aprovados = 0;
let reprovados = 0;

function assert(cond: boolean, id: string, msg: string, detalhe = ''): void {
  if (cond) {
    aprovados++;
    console.log(`[APROVADO] ${id} — ${msg}${detalhe ? ` (${detalhe})` : ''}`);
  } else {
    reprovados++;
    console.log(`[REPROVADO] ${id} — ${msg}${detalhe ? ` (${detalhe})` : ''}`);
  }
}

function ind(lista: ReturnType<typeof ServiceCalculation.calcularIndicadoresFicha>, nome: string) {
  return lista.find((i) => i.nome === nome);
}

// ===========================================================================
// R1 — FII de tijolo com dados completos calcula P/VP
// ===========================================================================
{
  const ativo: AtivoFundamentalista = {
    ticker: 'HGLG11', nome: 'CSHG LOGISTICA FII', classe: 'FII',
    cotacao: 149.5, lpa: null, vpa: 160.2075, dpa: 1.03,
    origem: 'CVM Informe Mensal 2026-09', dataReferencia: '2026-09-01'
  };
  const lista = ServiceCalculation.calcularIndicadoresFicha(
    ServiceCalculation.gerarFichaPadraoAtivo(ativo)
  );
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'CALCULADO' && pvp?.resultado === 0.93 && pvp?.resultadoFormatado === '0.93x',
    'R1.1', 'FII de tijolo com dados completos calcula P/VP',
    `P/VP=${pvp?.resultadoFormatado} (149.50 / 160.2075)`
  );
  const vac = ind(lista, 'Vacância Física');
  assert(
    vac?.situacao === 'DADO_INSUFICIENTE' && vac?.resultado === null,
    'R1.2', 'FII sem vacância informada mostra insuficiência, sem inventar número',
    `Vacância Física: ${vac?.resultadoFormatado}`
  );
}

// ===========================================================================
// R1 — FII sem VP: P/VP insuficiente, nunca fabricado (ex.: 1.00x)
// ===========================================================================
{
  const ativo: AtivoFundamentalista = {
    ticker: 'TEST11', nome: 'FII SEM VP', classe: 'FII',
    cotacao: 100, lpa: null, vpa: null, dpa: null,
    origem: 'Manual', dataReferencia: ''
  };
  const lista = ServiceCalculation.calcularIndicadoresFicha(
    ServiceCalculation.gerarFichaPadraoAtivo(ativo)
  );
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'DADO_INSUFICIENTE' && pvp?.resultado === null && pvp?.resultadoFormatado === 'N/D',
    'R1.3', 'FII sem VP: P/VP insuficiente, sem fabricar número',
    `P/VP=${pvp?.resultadoFormatado}, resultado=${pvp?.resultado}`
  );
}

// ===========================================================================
// R1 — FII de papel: DY calcula; spread negativo formata sem "+-"
// ===========================================================================
{
  const papel = {
    modalidade: 'papel' as const,
    papel: {
      valorPatrimonialCota: 9.64, cotacao: 8.88, distribuicaoPorCota: 0.1,
      spreadMedio: -1.5, ltvMedio: 55, inadimplencia: 0.4,
      percentualCDI: 60, percentualIPCA: 40
    }
  };
  const lista = ServiceCalculation.calcularIndicadoresFII(papel, 8.88, '2026-09-01');
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'CALCULADO' && pvp?.resultado === 0.92,
    'R1.4', 'FII de papel com dados completos calcula P/VP',
    `P/VP=${pvp?.resultadoFormatado} (8.88 / 9.64)`
  );
  const dy = ind(lista, 'Dividend Yield');
  assert(
    dy?.situacao === 'CALCULADO' && dy?.resultado === 1.13,
    'R1.5', 'FII de papel calcula Dividend Yield',
    `DY=${dy?.resultadoFormatado} (0.10 / 8.88)`
  );
  const spread = ind(lista, 'Spread Médio de Crédito');
  assert(
    spread?.situacao === 'CALCULADO' && spread?.resultadoFormatado === '-1.50%' &&
      !spread?.resultadoFormatado.includes('+-'),
    'R3.1', 'Spread negativo formata "-1.50%", sem "+-"',
    `Spread=${spread?.resultadoFormatado}`
  );
  const spreadPos = ServiceCalculation.calcularIndicadoresFIIPapel(
    { valorPatrimonialCota: 10, cotacao: 10, spreadMedio: 2 },
    10, ''
  ).find((i) => i.nome === 'Spread Médio de Crédito');
  assert(
    spreadPos?.resultadoFormatado === '+2.00%',
    'R3.2', 'Spread positivo mantém o "+" explícito',
    `Spread=${spreadPos?.resultadoFormatado}`
  );
}

// ===========================================================================
// R1 — FII de papel sem VP: P/VP insuficiente
// ===========================================================================
{
  const lista = ServiceCalculation.calcularIndicadoresFIIPapel(
    { valorPatrimonialCota: null, cotacao: 8.88, distribuicaoPorCota: 0.1 },
    8.88, ''
  );
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'DADO_INSUFICIENTE' && pvp?.resultado === null,
    'R1.6', 'FII de papel sem VP: P/VP insuficiente, sem fabricar número',
    `P/VP=${pvp?.resultadoFormatado}`
  );
}

// ===========================================================================
// R1 — FIAGRO com dados completos calcula P/VP e DY
// ===========================================================================
{
  const ativo: AtivoFundamentalista = {
    ticker: 'SNAG11', nome: 'SUNO AGRO FIAGRO-IMOBILIARIO', classe: 'FIAGRO',
    cotacao: 9.58, lpa: null, vpa: 10.3248, dpa: 0.1,
    origem: 'CVM Informe Mensal 2026-09', dataReferencia: '2026-09-01'
  };
  const lista = ServiceCalculation.calcularIndicadoresFicha(
    ServiceCalculation.gerarFichaPadraoAtivo(ativo)
  );
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'CALCULADO' && pvp?.resultado === 0.93,
    'R1.7', 'FIAGRO com dados completos calcula P/VP',
    `P/VP=${pvp?.resultadoFormatado} (9.58 / 10.3248)`
  );
  const dy = ind(lista, 'Dividend Yield');
  assert(
    dy?.situacao === 'CALCULADO' && dy?.resultado === 1.04,
    'R1.8', 'FIAGRO calcula Dividend Yield',
    `DY=${dy?.resultadoFormatado} (0.10 / 9.58)`
  );
}

// ===========================================================================
// R1 — FIAGRO sem VPA: P/VP insuficiente, nunca fabricado
// ===========================================================================
{
  const lista = ServiceCalculation.calcularIndicadoresFIAGRO(
    { tipoFiagro: 'CRA', vpa: null, cotacao: 9.58 },
    9.58, ''
  );
  const pvp = ind(lista, 'P/VP');
  assert(
    pvp?.situacao === 'DADO_INSUFICIENTE' && pvp?.resultado === null,
    'R1.9', 'FIAGRO sem VPA: P/VP insuficiente, sem fabricar número',
    `P/VP=${pvp?.resultadoFormatado}`
  );
}

// ===========================================================================
// R2 — Extração DFC: gabarito sintético (escala MIL, consolidado)
// ===========================================================================
function linhaDfc(cdConta: string, dsConta: string, vlConta: number, escala: 'MIL' | 'UNIDADE' = 'MIL'): LinhaContaDfpCvm {
  return {
    cnpjCia: '12.345.678/0001-95',
    dtRefer: '2025-12-31',
    versao: 1,
    denomCia: 'EMPRESA FICTICIA S.A.',
    cdCvm: '999999',
    grupoDfp: 'DFC_MD_con',
    arquivoOrigem: 'dfp_cia_aberta_DFC_MD_con_2025.csv',
    tipoDemonstracao: 'CONSOLIDADO',
    moeda: 'REAL',
    escalaMoeda: escala,
    ordemExerc: 'ÚLTIMO',
    dtFimExerc: '2025-12-31',
    cdConta,
    dsConta,
    vlContaOriginal: vlConta,
    vlContaBrutoTexto: String(vlConta),
    vlContaReais: escala === 'MIL' ? vlConta * 1000 : vlConta,
    ehValorPorAcao: false
  };
}

{
  const contas = [
    linhaDfc('6.01', 'Caixa Líquido Atividades Operacionais', 5000000),
    linhaDfc('6.02', 'Caixa Líquido Atividades de Investimento', -1500000),
    linhaDfc('6.02.01', 'Aquisição de Imobilizado', -1200000),
    linhaDfc('6.02.02', 'Alienação de Imobilizado', 300000),
    linhaDfc('6.03.04', 'Dividendos e JCP Pagos aos Acionistas', -800000)
  ];
  const r = extrairFluxoCaixaDfp(contas, [], '2025-12-31', 1);
  assert(
    r.fluxoCaixaOperacional.valorNormalizado === 5000000000,
    'R2.1', 'FCO extraído da conta 6.01 com escala MIL (×1000)',
    `FCO=${r.fluxoCaixaOperacional.valorNormalizado}`
  );
  assert(
    r.capex.valorNormalizado === -1200000000 &&
      r.capex.fonte.includes('6.02.01 - Aquisição de Imobilizado'),
    'R2.2', 'CAPEX extraído da subconta 6.02.01, com a conta de origem registrada',
    `CAPEX=${r.capex.valorNormalizado}`
  );
  assert(
    r.fluxoCaixaLivre.valorNormalizado === 3800000000 &&
      r.fluxoCaixaLivre.fonte.includes('6.01') && r.fluxoCaixaLivre.fonte.includes('6.02.01'),
    'R2.3', 'FCL = FCO + CAPEX (3.800.000.000), com as duas contas de origem',
    `FCL=${r.fluxoCaixaLivre.valorNormalizado}`
  );
}

// ===========================================================================
// R2 — CAPEX ambíguo: duas subcontas de aquisição => nada estimado
// ===========================================================================
{
  const contas = [
    linhaDfc('6.01', 'Caixa Líquido Atividades Operacionais', 5000000),
    linhaDfc('6.02.01', 'Aquisição de Imobilizado', -800000),
    linhaDfc('6.02.02', 'Aquisição de Ativo Imobilizado', -400000)
  ];
  const r = extrairFluxoCaixaDfp(contas, [], '2025-12-31', 1);
  assert(
    r.capex.valorNormalizado === null && r.capex.metodologia.includes('ambíguo'),
    'R2.4', 'CAPEX ambíguo (2 candidatas) não é estimado',
    r.capex.metodologia.slice(0, 80)
  );
  assert(
    r.fluxoCaixaLivre.valorNormalizado === null,
    'R2.5', 'FCL não derivado quando o CAPEX é ambíguo',
    `FCL=${r.fluxoCaixaLivre.valorNormalizado}`
  );
}

// ===========================================================================
// R2 — Sem DFC / sem 6.01: nada extraído, nada estimado
// ===========================================================================
{
  const r = extrairFluxoCaixaDfp([], [], '2025-12-31', 1);
  assert(
    r.fluxoCaixaOperacional.valorNormalizado === null &&
      r.capex.valorNormalizado === null &&
      r.fluxoCaixaLivre.valorNormalizado === null,
    'R2.6', 'Sem contas DFC, FCO/CAPEX/FCL ficam null (entrada manual mantida)',
    'todos null'
  );
  const soTotal = [
    linhaDfc('6.02', 'Caixa Líquido Atividades de Investimento', -1500000)
  ];
  const r2b = extrairFluxoCaixaDfp(soTotal, [], '2025-12-31', 1);
  assert(
    r2b.capex.valorNormalizado === null,
    'R2.7', 'A conta total 6.02 nunca é usada como CAPEX',
    `CAPEX=${r2b.capex.valorNormalizado}`
  );
}

// ===========================================================================
// R2 — Extração end-to-end pelo parser + validação contra as 2 empresas
//       reais das amostras do projeto (BB e Itaú: DFC da amostra só tem
//       6.03.04, então FCO/CAPEX/FCL ficam null — e os proventos seguem
//       conferindo com os arquivos-fonte: BB 15,4 bi; Itaú 22,8 bi)
// ===========================================================================
{
  // Lê o ZIP oficial de amostra do projeto (public/amostras_cc03) com o
  // extrator offline do próprio sistema — sem depender de /tmp.
  const zipPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../public/amostras_cc03/dfp_cia_aberta_2025.zip'
  );
  const zipBytes = new Uint8Array(fs.readFileSync(zipPath));
  const extracao = await extrairArquivosDeZipOffline(zipBytes);
  assert(extracao.valido, 'R2.8', 'ZIP de amostra DFP 2025 extraído com o extrator do sistema');
  const arquivos = extracao.arquivos.map((a) => ({
    nomeArquivo: a.nomeArquivo,
    conteudo: a.conteudoTexto
  }));
  const res = parseCvmDfpArquivos(arquivos);
  const bb = res.companhiasPorCnpj['00.000.000/0001-91'];
  const itau = res.companhiasPorCnpj['60.872.504/0001-23'];
  assert(!!bb && !!itau, 'R2.9', 'Amostra real parseada: BB e Itaú presentes');
  if (bb && itau) {
    assert(
      bb.indicadoresExtraidos.fluxoCaixaOperacional.valorNormalizado === null &&
        bb.indicadoresExtraidos.capex.valorNormalizado === null &&
        bb.indicadoresExtraidos.fluxoCaixaLivre.valorNormalizado === null,
      'R2.10', 'BB: sem 6.01/6.02 na amostra, nada é estimado',
      'FCO/CAPEX/FCL null'
    );
    assert(
      itau.indicadoresExtraidos.fluxoCaixaOperacional.valorNormalizado === null &&
        itau.indicadoresExtraidos.capex.valorNormalizado === null &&
        itau.indicadoresExtraidos.fluxoCaixaLivre.valorNormalizado === null,
      'R2.11', 'Itaú: sem 6.01/6.02 na amostra, nada é estimado',
      'FCO/CAPEX/FCL null'
    );
    assert(
      bb.indicadoresExtraidos.proventosDfc.valorNormalizado === 15400000000,
      'R2.12', 'BB: proventos DFC conferem com o arquivo-fonte (15.400.000 MIL)',
      `proventos=${bb.indicadoresExtraidos.proventosDfc.valorNormalizado}`
    );
    assert(
      itau.indicadoresExtraidos.proventosDfc.valorNormalizado === 22800000000,
      'R2.13', 'Itaú: proventos DFC conferem com o arquivo-fonte (22.800.000 MIL)',
      `proventos=${itau.indicadoresExtraidos.proventosDfc.valorNormalizado}`
    );
  }
}

// ===========================================================================
// R2 — Extração end-to-end via CSV (parser completo, DFC sintética)
// ===========================================================================
{
  const header = 'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA';
  const linha = (cd: string, ds: string, vl: string) =>
    `12.345.678/0001-95;2025-12-31;1;EMPRESA FICTICIA S.A.;999999;DF Consolidado - Demonstração do Fluxo de Caixa (DFC_MD_con);REAL;MIL;ÚLTIMO;2025-12-31;${cd};${ds};${vl};N`;
  const csv = [
    header,
    linha('6.01', 'Caixa Líquido Atividades Operacionais', '2000000'),
    linha('6.02.01', 'Aquisição de Imobilizado', '-500000')
  ].join('\n');
  const res = parseCvmDfpArquivos([
    { nomeArquivo: 'dfp_cia_aberta_DFC_MD_con_2025.csv', conteudo: csv }
  ]);
  const cia = res.companhiasPorCnpj['12.345.678/0001-95'];
  assert(
    cia?.indicadoresExtraidos.fluxoCaixaLivre.valorNormalizado === 1500000000,
    'R2.14', 'Parser completo extrai FCL da DFC via CSV (2.000.000 − 500.000 MIL)',
    `FCL=${cia?.indicadoresExtraidos.fluxoCaixaLivre.valorNormalizado}`
  );
}

// ===========================================================================
// R3 — Retorno real do simulador (Fisher), sem tocar nos juros compostos
// ===========================================================================
{
  const r = ServiceCalculation.calcularRetornoRealAnual('10.0', '4.5', 10000, '10');
  assert(
    r.valido && r.taxaRealAnual === 5.26,
    'R3.3', 'Retorno real: 10% nominal com 4,5% de inflação = 5,26% a.a.',
    `real=${r.taxaRealAnual}%`
  );
  assert(
    r.patrimonioFinalReal === 6439.28,
    'R3.4', 'Patrimônio final em valores de hoje: 10.000 / 1,045^10',
    `real=R$ ${r.patrimonioFinalReal}`
  );
  const zero = ServiceCalculation.calcularRetornoRealAnual('10.0', '0', 10000, '10');
  assert(
    zero.valido && zero.taxaRealAnual === 10 && zero.patrimonioFinalReal === 10000,
    'R3.5', 'Inflação zero: retorno real = nominal; patrimônio inalterado',
    `real=${zero.taxaRealAnual}%`
  );
  const invalida = ServiceCalculation.calcularRetornoRealAnual('10.0', '-1', 10000, '10');
  assert(
    !invalida.valido && invalida.taxaRealAnual === null && invalida.patrimonioFinalReal === null,
    'R3.6', 'Inflação inválida não fabrica retorno real (null)',
    invalida.motivo || ''
  );
  const nominalIntacto = ServiceCalculation.calcularJurosCompostos('10000', '1000', '10.0', '10', false);
  assert(
    nominalIntacto.valido && nominalIntacto.patrimonioFinal > 0,
    'R3.7', 'Juros compostos nominais seguem intactos',
    `patrimônio final=R$ ${nominalIntacto.patrimonioFinal}`
  );
}

console.log('================================================================');
console.log(`TOTAL: ${aprovados + reprovados} | APROVADO: ${aprovados} | REPROVADO: ${reprovados}`);
console.log('================================================================');
if (reprovados > 0) process.exit(1);
