/**
 * Selo “Ótimo para compra pelos critérios” + filtro + aviso de entradas.
 * Fixtures locais, sem rede.
 */
import {
  listarOtimosCompra,
  avaliarOtimoCompra,
  detectarMudancaOtimoCompra,
  margensPadraoAcao
} from '../src/services/otimoCompra';
import { montarPainelAcao, type AgregadoMercado } from '../src/services/painelFundamentalista';
import type { AtivoFundamentalista, FichaFinanceiraCompleta } from '../src/types';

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

// Ação barata e boa: Graham √(22,5·2·15)=25,98 > 20; Bazin 1/0,06=16,67 < 20
// => margem Bazin negativa bloqueia o selo mesmo Favorável.
{
  const ativo = acao('EQTL3', 20, 2, 15, 1);
  const margens = margensPadraoAcao(ativo, fichaBoa('EQTL3'));
  assert(margens.graham === 'positiva' && margens.bazin === 'negativa',
    'OC1.1', `margens padrão Graham positiva/Bazin negativa (${margens.grahamPct?.toFixed(1)}%/${margens.bazinPct?.toFixed(1)}%)`);
  const painel = montarPainelAcao({
    ativo, ficha: fichaBoa('EQTL3'), biblioteca: [ativo], mercado: mercadoBom, margens
  });
  assert(painel.situacao.classificacao === 'Favorável' && !painel.situacao.otimoCompra.elegivel,
    'OC1.2', `Favorável sem margem em todos os modelos não ganha selo (${painel.situacao.otimoCompra.motivos.join(' ')})`);
}

// Mesma ação a R$ 14: Graham, Bazin e DCF acima do preço => selo.
{
  const ativo = acao('EQTL3', 14, 2, 15, 1);
  const margens = margensPadraoAcao(ativo, fichaBoa('EQTL3'));
  const painel = montarPainelAcao({
    ativo, ficha: fichaBoa('EQTL3'), biblioteca: [ativo], mercado: mercadoBom, margens
  });
  assert(painel.situacao.otimoCompra.elegivel,
    'OC2.1', `selo com margem positiva em todos os aplicáveis (${painel.situacao.otimoCompra.motivos.join(' ')})`);
  assert(painel.situacao.otimoCompra.margemOrdenacao !== null &&
    Math.abs(painel.situacao.otimoCompra.margemOrdenacao - Math.min(
      margens.grahamPct!, margens.bazinPct!, margens.dcfPct!)) < 0.001,
    'OC2.2', 'ordenação pela menor margem entre modelos');
}

// Alerta grave bloqueia mesmo barata.
{
  const ativo = acao('EQTL3', 10, 2, 15, 1);
  const ficha = fichaBoa('EQTL3');
  ficha.dadosAcao!.patrimonioLiquido = -100;
  const painel = montarPainelAcao({
    ativo, ficha, biblioteca: [ativo], mercado: mercadoBom,
    margens: margensPadraoAcao(ativo, ficha)
  });
  assert(!painel.situacao.otimoCompra.elegivel && painel.situacao.graves >= 1,
    'OC3', 'PL negativo (alerta grave) bloqueia o selo');
}

// Incompleta bloqueia.
{
  const ativo = acao('EQTL3', 10, 2, 15, 1);
  const painel = montarPainelAcao({
    ativo, ficha: null, biblioteca: [ativo], mercado: null,
    margens: margensPadraoAcao(ativo, null)
  });
  assert(painel.situacao.classificacao === 'Análise incompleta' &&
    !painel.situacao.otimoCompra.elegivel,
    'OC4', 'análise incompleta bloqueia o selo');
}

// Só 1 modelo aplicável (sem DPA e sem FCL) não ganha selo.
{
  const ativo = acao('EQTL3', 14, 2, 15, 0);
  const ficha = fichaBoa('EQTL3');
  ficha.dadosAcao!.fluxoCaixaLivre = null;
  const painel = montarPainelAcao({
    ativo, ficha, biblioteca: [ativo], mercado: mercadoBom,
    margens: margensPadraoAcao(ativo, ficha)
  });
  assert(!painel.situacao.otimoCompra.elegivel &&
    painel.situacao.otimoCompra.motivos.some((m) => m.includes('pelo menos 2')),
    'OC5', 'mínimo de 2 modelos aplicáveis para o selo');
}

// FII: desconto + DY + liquidez => selo; acima da mediana dos pares bloqueia.
{
  const fii: AtivoFundamentalista = {
    ticker: 'HGLG11', nome: 'HGLG', classe: 'FII', cotacao: 140, cotacaoData: '2026-12-11',
    lpa: null, vpa: 160, dpa: 13, origem: 'Informe CVM', dataReferencia: '2026-11-30'
  };
  const pares: AtivoFundamentalista[] = ['KNRI11', 'XPML11', 'VISC11', 'BRCO11', 'BTLG11']
    .map((t) => ({ ...fii, ticker: t, nome: t, cotacao: 150, vpa: 160, dpa: 12 }));
  const fichas: Record<string, FichaFinanceiraCompleta> = {};
  for (const a of [fii, ...pares]) {
    fichas[a.ticker] = {
      ticker: a.ticker, nome: a.nome, classe: 'FII', cotacao: a.cotacao,
      dataReferencia: '2026-11-30', origem: 'Informe CVM',
      dadosFII: { modalidade: 'tijolo', segmentoAtuacao: 'Logística' } as any
    };
  }
  const mercado: Record<string, AgregadoMercado> = { HGLG11: mercadoBom };
  const avaliado = avaliarOtimoCompra({
    ativo: fii, biblioteca: [fii, ...pares], fichas, mercado
  });
  assert(avaliado !== null && Math.abs(avaliado.margemOrdenacao - 12.5) < 0.001,
    'OC6.1', `FII com desconto de 12,5% ganha selo (${avaliado?.motivos.join(' ')})`);
  // Pares muito mais baratos: mediana P/VP 0,70 < 0,875 do ativo => bloqueia.
  const paresBaratos = pares.map((p) => ({ ...p, cotacao: 112 }));
  const bloqueado = avaliarOtimoCompra({
    ativo: fii, biblioteca: [fii, ...paresBaratos], fichas, mercado
  });
  assert(bloqueado === null, 'OC6.2', 'P/VP acima da mediana dos pares bloqueia o selo do FII');
}

// FIAGRO: mesmo critério de fundo.
{
  const fiagro: AtivoFundamentalista = {
    ticker: 'SNAG11', nome: 'SNAG', classe: 'FIAGRO', cotacao: 9, cotacaoData: '2026-12-11',
    lpa: null, vpa: 10, dpa: 1, origem: 'Informe CVM', dataReferencia: '2026-11-30'
  };
  const avaliado = avaliarOtimoCompra({
    ativo: fiagro, biblioteca: [fiagro], fichas: {},
    mercado: { SNAG11: mercadoBom }
  });
  assert(avaliado !== null, 'OC7', 'FIAGRO com desconto e DY 11,1% ganha selo');
}

// Filtro/contador/ordenação da biblioteca.
{
  const barata = acao('EQTL3', 14, 2, 15, 1);
  const maisBarata = acao('CMIG4', 10, 2, 15, 1);
  const cara = acao('WEGE3', 60, 2, 15, 1);
  const semDado = acao('PETR4', 39, 8, 34, 4);
  const biblioteca = [barata, cara, maisBarata, semDado];
  const fichas = {
    EQTL3: fichaBoa('EQTL3'), CMIG4: fichaBoa('CMIG4'), WEGE3: fichaBoa('WEGE3')
  };
  const mercado = { EQTL3: mercadoBom, CMIG4: mercadoBom, WEGE3: mercadoBom, PETR4: mercadoBom };
  const lista = listarOtimosCompra({ biblioteca, fichas, mercado });
  assert(lista.length === 2 && lista[0].ticker === 'CMIG4' && lista[1].ticker === 'EQTL3',
    'OC8', `filtro conta 2 e ordena por maior margem (${lista.map((o) => o.ticker).join(',')})`);
}

// Detecção de entradas/saídas e primeira medição sem aviso.
{
  const primeira = detectarMudancaOtimoCompra(null, ['EQTL3']);
  assert(primeira.primeiraVez && primeira.entradas.length === 0,
    'OC9.1', 'primeira medição só registra a base, sem aviso');
  const mudanca = detectarMudancaOtimoCompra(['EQTL3', 'WEGE3'], ['EQTL3', 'CMIG4']);
  assert(mudanca.entradas.join() === 'CMIG4' && mudanca.saidas.join() === 'WEGE3',
    'OC9.2', 'entradas e saídas detectadas');
  const igual = detectarMudancaOtimoCompra(['EQTL3'], ['EQTL3']);
  assert(igual.entradas.length === 0 && igual.saidas.length === 0,
    'OC9.3', 'sem mudança, sem aviso repetido');
}

console.log(`\nÓtimo para compra: ${ok} aprovados, ${falhas} reprovados`);
if (falhas > 0) process.exit(1);
