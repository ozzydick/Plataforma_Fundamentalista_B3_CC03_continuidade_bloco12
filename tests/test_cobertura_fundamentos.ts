/**
 * Regressão 12/12/2026 (3) — cobertura incompleta após confirmar
 * fundamentos: PETR4 sem VPA/DPA/FCL, BBAS3 e VALE3 sem nem LPA,
 * filtro "Ótimo para compra" em 0 por campo essencial sistematicamente
 * vazio. Fixtures nos formatos REAIS da CVM (DFP 2025, informe FII
 * 2026, informe FIAGRO 11/2026), valores dos casos reais.
 *
 * Causas corrigidas:
 * - composição de capital real usa QT_ACAO_*_TESOURO (parser lia
 *   TESOURARIA) → tesouraria null → ações em circulação nunca derivadas;
 * - VPA/DPA nunca derivados (DFP não tem conta unitária de VPA);
 * - LPA: classe pela descrição (Vale ON é a subconta .02), conta-pai
 *   zerada (BB 3.99 = 2,40 com 3.99.01 = 0), fallback lucro/ações;
 * - CAPEX: "Aquisições de ativos imobilizados e intangíveis" (Petrobras)
 *   e "Compra de ativo imobilizado" (BB) não casavam;
 * - proventos: só DFC 6.03 pagos a acionistas (recebidos 6.02 e não
 *   controladores fora), "Pagamento de dividendos" incluído;
 * - quantidades em milhares (Vale) escaladas com conferência lucro/LPA;
 * - lucro/PL atribuídos aos controladores (não o total com NCI);
 * - FII: DPA = soma DY mensal × VP/cota dos meses do informe anual;
 * - FIAGRO: Dividend_Yield_Mes é percentual (0,83 = 0,83% a.m.), não
 *   fração; DPA anualizado do mês.
 */
import {
  criarPacoteZipOffline,
  processarBasesPublicasParaPrevia
} from '../src/services/importacaoBasesPublicas';

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}
const perto = (v: number | null | undefined, esperado: number, tol = 0.02) =>
  v !== null && v !== undefined && Math.abs(v - esperado) <= tol;

const cab =
  'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA';
const linha = (cnpj: string, denom: string, grupo: string, conta: string, desc: string, valor: number) =>
  `${cnpj};2025-12-31;1;${denom};000000;DF Consolidado - ${grupo};REAL;MIL;ÚLTIMO;2025-12-31;${conta};${desc};${valor};S`;

const PETR = '33.000.167/0001-01';
const BBAS = '00.000.000/0001-91';
const VALE = '33.592.510/0001-54';

function zipDfpReal() {
  const dre = [
    cab,
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Resultado (DRE_con)', '3.01', 'Receita de Venda de Bens e/ou Serviços', 497549000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Resultado (DRE_con)', '3.11', 'Lucro/Prejuízo Consolidado do Período', 110605000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Resultado (DRE_con)', '3.11.01', 'Lucro/Prejuízo do Período Atribuído aos Sócios da Empresa Controladora', 110129000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Resultado (DRE_con)', '3.99.01.01', 'ON', 8.54),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Resultado (DRE_con)', '3.99.01.02', 'PN', 8.54),
    // BB: LPA geral na 3.99, básica zerada, sem subcontas por classe.
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Resultado (DRE_con)', '3.11', 'Lucro ou Prejuízo Líquido Consolidado do Período', 16781938),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Resultado (DRE_con)', '3.11.01', 'Lucro/Prejuízo do Período Atribuído aos Sócios da Empresa Controladora', 13698124),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Resultado (DRE_con)', '3.99', 'Lucro por Ação (R$/Ação)', 2.4),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Resultado (DRE_con)', '3.99.01', 'Lucro Básico por Ação', 0),
    // Vale: PNA zerada na .01, ON na .02.
    linha(VALE, 'VALE S.A.', 'Demonstração do Resultado (DRE_con)', '3.11', 'Lucro/Prejuízo Consolidado do Período', 11811000),
    linha(VALE, 'VALE S.A.', 'Demonstração do Resultado (DRE_con)', '3.11.01', 'Lucro/Prejuízo do Período Atribuído aos Sócios da Empresa Controladora', 13814000),
    linha(VALE, 'VALE S.A.', 'Demonstração do Resultado (DRE_con)', '3.99.01.01', 'PNA', 0),
    linha(VALE, 'VALE S.A.', 'Demonstração do Resultado (DRE_con)', '3.99.01.02', 'ON', 3.24)
  ].join('\n');
  const bpp = [
    cab,
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Balanço Patrimonial Passivo (BPP_con)', '2.03', 'Patrimônio Líquido Consolidado', 417587000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Balanço Patrimonial Passivo (BPP_con)', '2.03.09', 'Participação dos Acionistas Não Controladores', 1801000),
    // BB layout bancário: PL em 2.07, atribuído em 2.07.01.
    linha(BBAS, 'BCO BRASIL S.A.', 'Balanço Patrimonial Passivo (BPP_con)', '2.07', 'Patrimônio Líquido Consolidado', 193567416),
    linha(BBAS, 'BCO BRASIL S.A.', 'Balanço Patrimonial Passivo (BPP_con)', '2.07.01', 'Patrimônio Líquido Atribuído ao Controlador', 189207675),
    linha(BBAS, 'BCO BRASIL S.A.', 'Balanço Patrimonial Passivo (BPP_con)', '2.07.02', 'Participação dos Acionistas Não Controladores', 4359741),
    linha(VALE, 'VALE S.A.', 'Balanço Patrimonial Passivo (BPP_con)', '2.03', 'Patrimônio Líquido Consolidado', 188926000),
    linha(VALE, 'VALE S.A.', 'Balanço Patrimonial Passivo (BPP_con)', '2.03.09', 'Participação dos Acionistas Não Controladores', 4627000)
  ].join('\n');
  const dfc = [
    cab,
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.01', 'Caixa Líquido Atividades Operacionais', 200333000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.02.01', 'Aquisições de ativos imobilizados e intangíveis', -108714000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.02.05', 'Dividendos recebidos', 706000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.03.05', 'Dividendos pagos a acionistas da Petrobras', -45205000),
    linha(PETR, 'PETROLEO BRASILEIRO S.A. PETROBRAS', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.03.06', 'Dividendos pagos a acionistas não controladores', -233000),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.01', 'Caixa Líquido das Atividades Operacionais', 159254089),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.02.05', 'Compra de ativo imobilizado', -4024772),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.03.04', 'Dividendos ou juros sobre o capital próprio pagos aos acionistas controladores', -6680889),
    linha(BBAS, 'BCO BRASIL S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.03.05', 'Dividendos ou juros sobre o capital próprio pagos aos acionistas não controladores', -123456),
    linha(VALE, 'VALE S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.01', 'Caixa Líquido Atividades Operacionais', 48765000),
    linha(VALE, 'VALE S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.02.05', 'Adições ao Imobilizado', -33390000),
    linha(VALE, 'VALE S.A.', 'Demonstração do Fluxo de Caixa (DFC_MI_con)', '6.03.04', 'Dividendos/JCP Pagos a Acionistas', -19971000)
  ].join('\n');
  // Colunas reais de tesouraria: TESOURO. Vale em milhares de ações.
  const compCap = [
    'CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURO;QT_ACAO_PREF_TESOURO;QT_ACAO_TOTAL_TESOURO',
    `${PETR};2025-12-31;1;PETROBRAS;7442231382;5446501379;12888732761;0;0;0`,
    `${BBAS};2025-12-31;1;BCO BRASIL;5730834040;0;5730834040;22370399;0;22370399`,
    `${VALE};2025-12-31;1;VALE;4539007;0;4539007;270228;0;270228`
  ].join('\n');
  return criarPacoteZipOffline([
    { nomeArquivo: 'dfp_cia_aberta_DRE_con_2025.csv', conteudoTexto: dre },
    { nomeArquivo: 'dfp_cia_aberta_BPP_con_2025.csv', conteudoTexto: bpp },
    { nomeArquivo: 'dfp_cia_aberta_DFC_MI_con_2025.csv', conteudoTexto: dfc },
    { nomeArquivo: 'dfp_cia_aberta_composicao_capital_2025.csv', conteudoTexto: compCap }
  ]);
}

const biblioteca: any[] = [
  { ticker: 'PETR4', nome: 'PETROBRAS', classe: 'AÇÃO', cotacao: 39.79, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' },
  { ticker: 'BBAS3', nome: 'BCO BRASIL', classe: 'AÇÃO', cotacao: 15.3, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' },
  { ticker: 'VALE3', nome: 'VALE', classe: 'AÇÃO', cotacao: 57.99, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' },
  { ticker: 'HGLG11', nome: 'PATRIA LOG', classe: 'FII', cotacao: 139.75, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' },
  { ticker: 'SNAG11', nome: 'SUNO AGRO', classe: 'FIAGRO', cotacao: 9.45, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' }
];

function zipFiiReal() {
  const meses = ['2026-08-01', '2026-09-01', '2026-10-01'];
  const geral = [
    'Tipo_Fundo_Classe;CNPJ_Fundo_Classe;Data_Referencia;Versao;Data_Entrega;Nome_Fundo_Classe;Codigo_ISIN;Quantidade_Cotas_Emitidas;Segmento_Atuacao',
    ...meses.map((m) => `FII;11.728.688/0001-47;${m};1;2026-11-15;PATRIA LOG;BRHGLGCTF004;1000000;Logística`)
  ].join('\n');
  const complemento = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Numero_Cotistas;Valor_Ativo;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Percentual_Dividend_Yield_Mes',
    ...meses.map((m) => `11.728.688/0001-47;${m};1;50000;170000000;165000000;1000000;165;0.006943`)
  ].join('\n');
  return criarPacoteZipOffline([
    { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: geral },
    { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudoTexto: complemento }
  ]);
}

function zipFiagroReal() {
  const principal = [
    'CNPJ_Classe;Nome_Classe;Data_Referencia;Data_Entrega;Versao;Codigo_ISIN;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Dividend_Yield_Mes;Numero_Cotistas',
    '28.152.777/0001-90;SUNO AGRO - FIAGRO;2026-11-01;2026-11-20;1;BRSNAGCTF000;96800000;10000000;9.68;0.83;20000'
  ].join('\n');
  return criarPacoteZipOffline([
    { nomeArquivo: 'inf_mensal_fiagro_202611.csv', conteudoTexto: principal }
  ]);
}

async function main() {
  const previa = await processarBasesPublicasParaPrevia({
    arquivos: [
      { nomeArquivo: 'dfp_cia_aberta_2025.zip', conteudoBytes: zipDfpReal() },
      { nomeArquivo: 'inf_mensal_fii_2026.zip', conteudoBytes: zipFiiReal() },
      { nomeArquivo: 'inf_mensal_fiagro_202611.zip', conteudoBytes: zipFiagroReal() }
    ] as any,
    bibliotecaAtual: biblioteca as any
  });
  const item = (t: string) => previa.itensReconciliados.find((i) => i.ticker === t);
  const petr = item('PETR4')?.ativoAtualizadoProposto;
  const bbas = item('BBAS3')?.ativoAtualizadoProposto;
  const vale = item('VALE3')?.ativoAtualizadoProposto;
  const fichaPetr = item('PETR4')?.fichaAtualizadaProposta?.dadosAcao;
  const fichaBbas = item('BBAS3')?.fichaAtualizadaProposta?.dadosAcao;
  const fichaVale = item('VALE3')?.fichaAtualizadaProposta?.dadosAcao;

  assert(perto(petr?.lpa, 8.54) && perto(petr?.vpa, 32.26) && perto(petr?.dpa, 3.51),
    'COB1', `PETR4 LPA/VPA/DPA derivados [${petr?.lpa}/${petr?.vpa?.toFixed(2)}/${petr?.dpa?.toFixed(2)}]`);
  assert(fichaPetr?.quantidadeAcoesCirculacao === 12888732761 && perto(fichaPetr?.fluxoCaixaLivre, 91619000000, 1),
    'COB2', `PETR4 ações em circulação e FCL (CAPEX "ativos imobilizados") [${fichaPetr?.quantidadeAcoesCirculacao}/${fichaPetr?.fluxoCaixaLivre}]`);
  assert(fichaPetr?.proventosPagosExercicio === 45205000000,
    'COB3', `PETR4 proventos só pagos a acionistas (recebidos e NCI fora) [${fichaPetr?.proventosPagosExercicio}]`);
  assert(perto(bbas?.lpa, 2.4) && perto(bbas?.vpa, 33.15) && perto(bbas?.dpa, 1.17),
    'COB4', `BBAS3 LPA da 3.99 + VPA/DPA (tesouraria TESOURO) [${bbas?.lpa}/${bbas?.vpa?.toFixed(2)}/${bbas?.dpa?.toFixed(2)}]`);
  assert(fichaBbas?.quantidadeAcoesCirculacao === 5708463641 && perto(fichaBbas?.capex, -4024772000, 1),
    'COB5', `BBAS3 circulação com tesouraria e CAPEX "Compra de ativo imobilizado" [${fichaBbas?.quantidadeAcoesCirculacao}/${fichaBbas?.capex}]`);
  assert(perto(vale?.lpa, 3.24) && perto(vale?.vpa, 43.17) && perto(vale?.dpa, 4.68),
    'COB6', `VALE3 LPA ON da subconta .02 + VPA/DPA sem erro de 1.000× [${vale?.lpa}/${vale?.vpa?.toFixed(2)}/${vale?.dpa?.toFixed(2)}]`);
  assert(fichaVale?.quantidadeAcoesCirculacao === 4268779000,
    'COB7', `VALE3 quantidades em milhares escaladas [${fichaVale?.quantidadeAcoesCirculacao}]`);

  const hglg = item('HGLG11')?.ativoAtualizadoProposto;
  assert(perto(hglg?.vpa, 165) && perto(hglg?.dpa, 3 * 0.6943 * 165 / 100, 0.01),
    'COB8', `HGLG11 DPA = soma DY mensal × VP/cota (3 meses) [vpa=${hglg?.vpa} dpa=${hglg?.dpa?.toFixed(3)}]`);
  const snag = item('SNAG11')?.ativoAtualizadoProposto;
  assert(perto(snag?.vpa, 9.68) && perto(snag?.dpa, 0.83 * 9.68 * 12 / 100, 0.01),
    'COB9', `SNAG11 DY percentual (0,83% a.m.) e DPA anualizado [vpa=${snag?.vpa} dpa=${snag?.dpa?.toFixed(3)}]`);

  console.log(`\n${ok} aprovados, ${falhas} reprovados`);
  if (falhas > 0) process.exit(1);
}

main();
