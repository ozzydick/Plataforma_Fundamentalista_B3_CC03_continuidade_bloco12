/**
 * Painel fundamentalista + situação do ativo + fundamentos/mercado.
 * Fixtures locais, sem rede.
 */
import {
  montarPainelAcao,
  montarPainelFundo,
  mediana,
  type AgregadoMercado
} from '../src/services/painelFundamentalista';
import type { AtivoFundamentalista, FichaFinanceiraCompleta } from '../src/types';
// @ts-ignore — módulos serverless JS puros
import { candidatosFundamentos, buscarFundamentoCvm } from '../api/_fundamentos.js';
// @ts-ignore
import { acumularCotahist, calcularAgregados } from '../api/_mercado.js';

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}

const mercadoBom: AgregadoMercado = {
  ultimoPregao: '2026-12-11', pregoesNegociados252: 250, totalPregoes252: 252,
  volumeMedio30: 5000000, volumeMedio90: 4000000,
  volatilidade30: 20, volatilidade90: 22, volatilidade252: 25,
  drawdown252: -12, retornosExtremos: 0
};

function acao(ticker: string, cotacao: number, lpa: number, vpa: number, dpa: number): AtivoFundamentalista {
  return { ticker, nome: ticker, classe: 'AÇÃO', cotacao, cotacaoData: '2026-12-11', lpa, vpa, dpa, origem: 'DFP', dataReferencia: '2025-12-31' };
}
function fichaBoa(ticker: string): FichaFinanceiraCompleta {
  return {
    ticker, nome: ticker, classe: 'AÇÃO', cotacao: 20, dataReferencia: '2025-12-31', origem: 'DFP CVM',
    dadosAcao: {
      cotacao: 20, lpa: 2, vpa: 15, dpa: 1,
      lucroLiquido: 200, receitaLiquida: 1000, lucroBruto: 400, ebit: 300,
      ativoTotal: 2000, patrimonioLiquido: 1000, caixaEquivalentes: 300,
      dividaBruta: 500, dividaCurtoPrazo: 100, dividaLongoPrazo: 400, dividaLiquida: 200,
      ativoCirculante: 800, passivoCirculante: 400,
      receitaLiquidaAnterior: 900, lucroLiquidoAnterior: 180,
      fluxoCaixaOperacional: 250, capex: -80, fluxoCaixaLivre: 170,
      quantidadeAcoesCirculacao: 100, fonteQuantidadeAcoes: 'DFP composição de capital'
    }
  };
}

// Mediana
assert(mediana([3, 1, 2]) === 2 && mediana([1, 2, 3, 4]) === 2.5 && mediana([]) === null,
  'PF1', 'mediana ímpar/par/vazia');

// Ação favorável (setor Energia Elétrica: pares reais do catálogo p/ mediana)
{
  const pares = ['CMIG4', 'CPFE3', 'EGIE3', 'TAEE11', 'ENGI11']
    .map((t, i) => acao(t, 20 + i, 2, 15, 1));
  const ativo = acao('EQTL3', 20, 2, 15, 1);
  const painel = montarPainelAcao({
    ativo, ficha: fichaBoa('EQTL3'), biblioteca: [ativo, ...pares],
    mercado: mercadoBom, margens: { graham: 'positiva', bazin: 'positiva', dcf: 'inaplicavel' }
  });
  assert(painel.setor === 'Energia Elétrica', 'PF2.1', `setor oficial B3 (${painel.setor})`);
  assert(painel.situacao.classificacao === 'Favorável', 'PF2.2',
    `situação Favorável (${painel.situacao.classificacao}; favoráveis=${painel.situacao.favoraveis.length}, atenção=${painel.situacao.atencao.join('|')})`);
  const comp = painel.comparativo.find((c) => c.multiplo === 'P/L')!;
  assert(comp.n >= 5 && comp.mediana !== null, 'PF2.3', `comparativo setorial com n=${comp.n} e mediana`);
  const roe = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'ROE')!;
  assert(roe.valor === 20, 'PF2.4', `ROE = lucro/PL = 20% (${roe.valor})`);
  const payout = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'Payout')!;
  assert(payout.valor === 50, 'PF2.5', `payout = DPA/LPA = 50% (${payout.valor})`);
  const dlpl = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'Dívida líquida / PL')!;
  assert(dlpl.valor === 0.2, 'PF2.6', `DL/PL = 0,2x (${dlpl.valor})`);
  const evEbit = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'EV/EBIT')!;
  assert(evEbit.valor !== null && Math.abs(evEbit.valor - 7.33) < 0.01, 'PF2.7',
    `EV/EBIT derivável com ações em circulação (${evEbit.valor}); EV/EBITDA não fabricado`);
}

// Alerta grave impede Favorável mesmo com valuation barato
{
  const ativo = acao('EQTL3', 5, 2, 15, 1);
  const ficha = fichaBoa('EQTL3');
  ficha.dadosAcao!.patrimonioLiquido = -100;
  const painel = montarPainelAcao({
    ativo, ficha, biblioteca: [ativo], mercado: mercadoBom,
    margens: { graham: 'positiva', bazin: 'positiva', dcf: 'positiva' }
  });
  assert(painel.situacao.classificacao !== 'Favorável', 'PF3',
    `PL negativo impede Favorável (${painel.situacao.classificacao})`);
}

// Ausência essencial => Análise incompleta
{
  const ativo = acao('EQTL3', 20, 2, 15, 1);
  const painel = montarPainelAcao({ ativo, ficha: null, biblioteca: [ativo], mercado: null });
  assert(painel.situacao.classificacao === 'Análise incompleta' && painel.situacao.faltando.length >= 2,
    'PF4', `sem DFP/mercado => incompleta, faltando: ${painel.situacao.faltando.join('; ')}`);
  const roe = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'ROE')!;
  assert(roe.valor === null && roe.situacao === 'ausente', 'PF4.1', 'ROE ausente, nunca zero disfarçado');
}

// Banco: métricas industriais não comparáveis
{
  const ativo = acao('BBAS3', 27, 4.5, 34, 2.8);
  const painel = montarPainelAcao({ ativo, ficha: fichaBoa('BBAS3'), biblioteca: [ativo], mercado: mercadoBom });
  assert(painel.financeiro && painel.setor === 'Bancos', 'PF5.1', 'BBAS3 reconhecido como banco pelo setor B3');
  const margem = painel.blocos.flatMap((b) => b.itens).find((i) => i.nome === 'Margens')!;
  assert(margem.situacao === 'na', 'PF5.2', 'margem industrial rotulada não comparável para banco');
}

// FII favorável e incompleto
{
  const fii: AtivoFundamentalista = {
    ticker: 'HGLG11', nome: 'HGLG', classe: 'FII', cotacao: 150, cotacaoData: '2026-12-11',
    lpa: null, vpa: 160, dpa: 13, origem: 'Informe CVM', dataReferencia: '2026-11-30'
  };
  const painel = montarPainelFundo({ ativo: fii, biblioteca: [fii], mercado: mercadoBom });
  assert(painel.situacao.classificacao === 'Favorável', 'PF6.1', `FII favorável (${painel.situacao.classificacao})`);
  const incompleto = montarPainelFundo({
    ativo: { ...fii, vpa: null, dpa: null }, biblioteca: [fii], mercado: null
  });
  assert(incompleto.situacao.classificacao === 'Análise incompleta', 'PF6.2', 'FII sem informe => incompleta');
}

// Fundamentos: candidatos e recuo de competência
{
  const dfp = candidatosFundamentos('dfp', new Date(Date.UTC(2026, 11, 12)));
  assert(dfp[0].competencia === 'DFP 2025', 'PF7.1', `DFP em dez/2026 é 2025 (${dfp[0].competencia})`);
  const fiagro = candidatosFundamentos('fiagro', new Date(Date.UTC(2026, 11, 12)));
  assert(fiagro[0].nomeArquivo === 'inf_mensal_fiagro_202612.zip' &&
    fiagro[1].nomeArquivo === 'inf_mensal_fiagro_202611.zip',
    'PF7.2', 'FIAGRO recua mês não publicado');
}
{
  const zip = new Uint8Array([0x50, 0x4b, 3, 4]);
  const fetchFn = async (url: string) => {
    if (url.includes('202612')) return { ok: false, status: 404, body: null };
    return {
      ok: true, status: 200,
      body: new ReadableStream({ start(c: any) { c.enqueue(zip); c.close(); } })
    };
  };
  const achado = await buscarFundamentoCvm('fiagro', fetchFn, new Date(Date.UTC(2026, 11, 12)));
  assert(achado.nomeArquivo === 'inf_mensal_fiagro_202611.zip', 'PF7.3',
    `competência recuada exibida (${achado.competencia})`);
  let falhou = false;
  try {
    await buscarFundamentoCvm('dfp', async () => ({ ok: false, status: 500, body: null }),
      new Date(Date.UTC(2026, 11, 12)));
  } catch { falhou = true; }
  assert(falhou, 'PF7.4', 'CVM fora do ar => erro explícito, nada parcial');
}

// Mercado: agregados de fixture COTAHIST posicional
{
  const linha = (data: string, ticker: string, fechCent: number, volCent: number) => {
    const buf = new Array(245).fill(' ');
    const put = (pos: number, txt: string) => { for (let i = 0; i < txt.length; i++) buf[pos + i] = txt[i]; };
    put(0, '01'); put(2, data); put(10, '02'); put(12, ticker.padEnd(12)); put(24, '010');
    put(108, String(fechCent).padStart(13, '0'));
    put(170, String(volCent).padStart(18, '0'));
    put(210, '0000001');
    return buf.join('');
  };
  const series: Record<string, any[]> = {};
  const datas = new Set<string>();
  const linhas: string[] = [];
  for (let i = 0; i < 40; i++) {
    const data = `2026${String(10 + Math.floor(i / 28)).padStart(2, '0')}${String((i % 28) + 1).padStart(2, '0')}`;
    linhas.push(linha(data, 'TEST3', 1000 + i * 10, 100000000));
  }
  acumularCotahist(linhas.join('\n'), series, datas);
  const agg: any = calcularAgregados(series, [...datas].sort());
  assert(agg.TEST3.volumeMedio30 === 1000000, 'PF8.1', `volume médio financeiro (${agg.TEST3.volumeMedio30})`);
  assert(agg.TEST3.volatilidade30 !== null && agg.TEST3.drawdown252 === 0, 'PF8.2',
    'volatilidade calculada e drawdown zero em série crescente');
}

console.log(`\nPainel fundamentalista: ${ok} aprovados, ${falhas} reprovados`);
if (falhas > 0) process.exit(1);
