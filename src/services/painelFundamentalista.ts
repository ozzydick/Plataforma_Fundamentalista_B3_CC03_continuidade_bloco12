/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Painel fundamentalista completo + situação do ativo.
 * Só dado oficial B3/CVM já importado (ficha DFP/informe) e agregados do
 * COTAHIST; indicador sem dado aparece ausente com o motivo, nunca
 * estimado. A classificação é diagnóstico transparente dos critérios
 * abaixo — não é recomendação de compra/venda.
 */
import type { AtivoFundamentalista, FichaFinanceiraCompleta } from '../types';
import { CATALOGO_B3_COMPLETO } from './catalogoB3';

export interface AgregadoMercado {
  ultimoPregao: string;
  pregoesNegociados252: number;
  totalPregoes252: number;
  volumeMedio30: number | null;
  volumeMedio90: number | null;
  volatilidade30: number | null;
  volatilidade90: number | null;
  volatilidade252: number | null;
  drawdown252: number;
  retornosExtremos: number;
}

export type SituacaoItem = 'ok' | 'atencao' | 'alerta' | 'ausente' | 'na';

export interface ItemPainel {
  nome: string;
  valor: number | null;
  formatado: string;
  formula: string;
  leitura: string;
  situacao: SituacaoItem;
}

export interface BlocoPainel {
  titulo: string;
  itens: ItemPainel[];
}

export interface ComparativoSetorial {
  multiplo: string;
  valor: number | null;
  mediana: number | null;
  n: number;
  excluidos: number;
  leitura: string;
}

export type ClassificacaoSituacao =
  | 'Favorável'
  | 'Neutra'
  | 'Cautela'
  | 'Desfavorável'
  | 'Análise incompleta';

export interface OtimoCompra {
  elegivel: boolean;
  motivos: string[];
  /** Menor margem entre os modelos aplicáveis (ação) ou desconto
   * patrimonial (fundo), em %. Usada só para ordenar a lista. */
  margemOrdenacao: number | null;
  criterio: string;
}

export interface PainelFundamentalista {
  setor: string | null;
  financeiro: boolean;
  blocos: BlocoPainel[];
  comparativo: ComparativoSetorial[];
  comparativoRotulo: string;
  situacao: {
    classificacao: ClassificacaoSituacao;
    favoraveis: string[];
    atencao: string[];
    faltando: string[];
    /** Alertas graves que impedem Favorável/selo. */
    graves: number;
    otimoCompra: OtimoCompra;
    regras: string;
  };
}

const SETOR_POR_TICKER = new Map(
  CATALOGO_B3_COMPLETO.filter((i) => i.setor).map((i) => [i.ticker, i.setor as string])
);
const SETORES_FINANCEIROS = [
  'Bancos', 'Seguradoras', 'Resseguradoras', 'Intermediarios Financeiros',
  'Serviços Financeiros Diversos', 'Gestão de Recursos e Investimentos'
];

export function setorDoAtivo(ticker: string): string | null {
  return SETOR_POR_TICKER.get(ticker.toUpperCase().trim()) ?? null;
}
export function ehSetorFinanceiro(setor: string | null): boolean {
  return !!setor && SETORES_FINANCEIROS.some((s) => setor.includes(s));
}

const num = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);
export const fmtPct = (v: number | null) =>
  v === null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
export const fmtX = (v: number | null) =>
  v === null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x`;
export const fmtMoeda = (v: number | null) => {
  if (v === null) return '—';
  const abs = Math.abs(v);
  if (abs >= 1e9) return `R$ ${(v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} bi`;
  if (abs >= 1e6) return `R$ ${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1e3) return `R$ ${(v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return `R$ ${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
};

function item(
  nome: string, valor: number | null, formatado: string, formula: string,
  leitura: string, situacao: SituacaoItem
): ItemPainel {
  return { nome, valor, formatado, formula, leitura, situacao };
}
const ausente = (nome: string, formula: string, motivo: string) =>
  item(nome, null, 'Sem dado', formula, motivo, 'ausente');
const naoAplicavel = (nome: string, formula: string, motivo: string) =>
  item(nome, null, 'Não comparável', formula, motivo, 'na');

export function mediana(valores: number[]): number | null {
  if (valores.length === 0) return null;
  const o = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(o.length / 2);
  return o.length % 2 ? o[meio] : (o[meio - 1] + o[meio]) / 2;
}

function multiplos(a: AtivoFundamentalista) {
  return {
    pl: a.cotacao > 0 && num(a.lpa) && a.lpa > 0 ? a.cotacao / a.lpa : null,
    pvp: a.cotacao > 0 && num(a.vpa) && a.vpa > 0 ? a.cotacao / a.vpa : null,
    dy: a.cotacao > 0 && num(a.dpa) && a.dpa >= 0 ? (a.dpa / a.cotacao) * 100 : null
  };
}

function comparativo(
  ativo: AtivoFundamentalista,
  pares: AtivoFundamentalista[],
  incluirPl: boolean
): ComparativoSetorial[] {
  const meu = multiplos(ativo);
  const defs: Array<[string, 'pl' | 'pvp' | 'dy', (v: number) => string]> = [
    ...(incluirPl ? [['P/L', 'pl', fmtX] as [string, 'pl', (v: number) => string]] : []),
    ['P/VP', 'pvp', fmtX],
    ['DY', 'dy', fmtPct]
  ];
  return defs.map(([nome, chave, fmt]) => {
    const validos: number[] = [];
    let excluidos = 0;
    for (const p of pares) {
      const v = multiplos(p)[chave];
      // DY acima de 30% é outlier provável (provento extraordinário/erro) e
      // P/L/P/VP inválidos já vêm nulos: fora da mediana, contados.
      if (v === null || (chave === 'dy' && v > 30)) excluidos++;
      else validos.push(v);
    }
    const med = validos.length >= 5 ? mediana(validos) : null;
    const valor = meu[chave];
    let leitura: string;
    if (med === null) {
      leitura = `Pares insuficientes com dado válido (n=${validos.length}; mínimo 5) — sem mediana fabricada.`;
    } else if (valor === null) {
      leitura = `Ativo sem ${nome} válido; mediana dos pares (n=${validos.length}) é ${fmt(med)}.`;
    } else {
      const rel = valor < med ? 'abaixo' : valor > med ? 'acima' : 'igual à';
      leitura = `${fmt(valor)} está ${rel} mediana de ${fmt(med)} (n=${validos.length} pares).`;
    }
    return { multiplo: nome, valor, mediana: med, n: validos.length, excluidos, leitura };
  });
}

function blocoMercado(mercado: AgregadoMercado | null): BlocoPainel {
  if (!mercado) {
    return {
      titulo: 'Mercado e risco (COTAHIST B3)',
      itens: [ausente('Liquidez e volatilidade', 'Agregados do COTAHIST mensal',
        'Histórico de negociação ainda não carregado — use “Atualizar fundamentos”/mercado na Biblioteca.')]
    };
  }
  const presenca = mercado.totalPregoes252 > 0
    ? (mercado.pregoesNegociados252 / mercado.totalPregoes252) * 100 : null;
  const itens: ItemPainel[] = [
    item('Volume financeiro médio (90 pregões)', mercado.volumeMedio90, fmtMoeda(mercado.volumeMedio90),
      'Média do VOLTOT do COTAHIST nos últimos 90 pregões negociados',
      mercado.volumeMedio90 !== null && mercado.volumeMedio90 < 50000
        ? 'Liquidez de negociação muito baixa: sair da posição pode ser difícil.'
        : 'Liquidez de negociação do papel.',
      mercado.volumeMedio90 !== null && mercado.volumeMedio90 < 50000 ? 'alerta'
        : mercado.volumeMedio90 !== null && mercado.volumeMedio90 < 500000 ? 'atencao' : 'ok'),
    item('Presença em pregões (252)', presenca, fmtPct(presenca),
      `${mercado.pregoesNegociados252} de ${mercado.totalPregoes252} pregões com negociação`,
      presenca !== null && presenca < 50 ? 'Negocia em menos da metade dos pregões.' : 'Frequência de negociação.',
      presenca !== null && presenca < 20 ? 'alerta' : presenca !== null && presenca < 50 ? 'atencao' : 'ok'),
    item('Volatilidade 30 / 90 / 252', mercado.volatilidade90,
      `${fmtPct(mercado.volatilidade30)} / ${fmtPct(mercado.volatilidade90)} / ${fmtPct(mercado.volatilidade252)}`,
      'Desvio-padrão dos retornos diários de fechamento × √252 (anualizada)',
      'Preços não ajustados por proventos/splits; janelas sem pregões suficientes ficam sem dado.' +
        (mercado.retornosExtremos > 0
          ? ` ${mercado.retornosExtremos} retorno(s) diário(s) acima de 50% no período (split/grupamento provável) distorce(m) a volatilidade.`
          : ''),
      mercado.volatilidade90 !== null && mercado.volatilidade90 > 60 ? 'alerta'
        : mercado.volatilidade90 !== null && mercado.volatilidade90 > 40 ? 'atencao' : 'ok'),
    item('Maior queda em 252 pregões (drawdown)', mercado.drawdown252, fmtPct(mercado.drawdown252),
      'Menor (fechamento / pico anterior − 1) em 252 pregões',
      'Pior queda do pico ao vale no último ano de pregões.',
      mercado.drawdown252 < -40 ? 'alerta' : mercado.drawdown252 < -25 ? 'atencao' : 'ok')
  ];
  return { titulo: 'Mercado e risco (COTAHIST B3)', itens };
}

export interface MargensValuation {
  graham: 'positiva' | 'negativa' | 'zero' | 'inaplicavel';
  bazin: 'positiva' | 'negativa' | 'zero' | 'inaplicavel';
  dcf: 'positiva' | 'negativa' | 'zero' | 'inaplicavel';
  /** Margem de segurança em %: (valor estimado − cotação) / valor estimado. */
  grahamPct?: number | null;
  bazinPct?: number | null;
  dcfPct?: number | null;
}

export const CRITERIO_OTIMO_ACAO =
  'Selo “Ótimo para compra pelos critérios” (ação): situação Favorável, análise completa, ' +
  'nenhum alerta grave e margem de segurança positiva em TODOS os modelos aplicáveis ' +
  '(mínimo de 2 entre Graham, Bazin com yield alvo de 6% e DCF com premissas padrão ' +
  '10%/5%/3%/5 anos quando FCL e ações em circulação constam da DFP). ' +
  'Diagnóstico dos critérios do sistema, não recomendação de compra/venda.';
export const CRITERIO_OTIMO_FUNDO =
  'Selo “Ótimo para compra pelos critérios” (FII/FIAGRO): situação Favorável, análise ' +
  'completa, nenhum alerta grave, P/VP abaixo de 1 (desconto patrimonial), DY entre 6% e ' +
  '20% e, quando há mediana de pares (n≥5), P/VP até a mediana e DY a partir da mediana. ' +
  'Diagnóstico dos critérios do sistema, não recomendação de compra/venda.';

function otimoAcao(
  classificacao: ClassificacaoSituacao, faltando: string[], graves: number,
  margens?: MargensValuation | null
): OtimoCompra {
  const modelos: Array<[string, string, number | null | undefined]> = margens
    ? [
        ['Graham', margens.graham, margens.grahamPct],
        ['Bazin', margens.bazin, margens.bazinPct],
        ['DCF', margens.dcf, margens.dcfPct]
      ]
    : [];
  const aplicaveis = modelos.filter(([, c]) => c !== 'inaplicavel');
  const motivos: string[] = [];
  if (classificacao !== 'Favorável') motivos.push(`Situação é ${classificacao}, não Favorável.`);
  if (faltando.length > 0) motivos.push(`Análise incompleta: falta ${faltando.join('; ')}.`);
  if (graves > 0) motivos.push(`${graves} alerta(s) grave(s) ativo(s).`);
  if (aplicaveis.length < 2) {
    motivos.push(`Só ${aplicaveis.length} modelo(s) de valuation aplicável(is); o selo exige pelo menos 2.`);
  }
  for (const [nome, classe, pct] of aplicaveis) {
    if (classe !== 'positiva' || !num(pct) || pct <= 0) {
      motivos.push(`Margem do ${nome} não é positiva (${num(pct) ? fmtPct(pct) : classe}).`);
    }
  }
  const elegivel = motivos.length === 0;
  return {
    elegivel,
    motivos: elegivel
      ? aplicaveis.map(([nome, , pct]) => `Margem de segurança ${nome}: ${fmtPct(pct ?? null)}.`)
      : motivos,
    margemOrdenacao: elegivel
      ? Math.min(...aplicaveis.map(([, , pct]) => pct as number))
      : null,
    criterio: CRITERIO_OTIMO_ACAO
  };
}

function otimoFundo(
  classificacao: ClassificacaoSituacao, faltando: string[], graves: number,
  pvp: number | null, dy: number | null, comp: ComparativoSetorial[]
): OtimoCompra {
  const motivos: string[] = [];
  if (classificacao !== 'Favorável') motivos.push(`Situação é ${classificacao}, não Favorável.`);
  if (faltando.length > 0) motivos.push(`Análise incompleta: falta ${faltando.join('; ')}.`);
  if (graves > 0) motivos.push(`${graves} alerta(s) grave(s) ativo(s).`);
  if (pvp === null || pvp >= 1) motivos.push(`P/VP ${pvp === null ? 'sem dado' : fmtX(pvp)}: sem desconto patrimonial.`);
  if (dy === null || dy < 6 || dy > 20) motivos.push(`DY ${dy === null ? 'sem dado' : fmtPct(dy)} fora da faixa de 6% a 20%.`);
  const medPvp = comp.find((c) => c.multiplo === 'P/VP');
  const medDy = comp.find((c) => c.multiplo === 'DY');
  if (medPvp?.mediana != null && pvp !== null && pvp > medPvp.mediana) {
    motivos.push(`P/VP ${fmtX(pvp)} acima da mediana dos pares ${fmtX(medPvp.mediana)} (n=${medPvp.n}).`);
  }
  if (medDy?.mediana != null && dy !== null && dy < medDy.mediana) {
    motivos.push(`DY ${fmtPct(dy)} abaixo da mediana dos pares ${fmtPct(medDy.mediana)} (n=${medDy.n}).`);
  }
  const elegivel = motivos.length === 0;
  return {
    elegivel,
    motivos: elegivel
      ? [
          `Desconto patrimonial de ${fmtPct((1 - (pvp as number)) * 100)} (P/VP ${fmtX(pvp)}).`,
          `DY de ${fmtPct(dy)}` +
            (medDy?.mediana != null ? `, a partir da mediana dos pares ${fmtPct(medDy.mediana)} (n=${medDy.n}).` : '.')
        ]
      : motivos,
    margemOrdenacao: elegivel ? (1 - (pvp as number)) * 100 : null,
    criterio: CRITERIO_OTIMO_FUNDO
  };
}

export function montarPainelAcao(params: {
  ativo: AtivoFundamentalista;
  ficha?: FichaFinanceiraCompleta | null;
  biblioteca: AtivoFundamentalista[];
  mercado?: AgregadoMercado | null;
  margens?: MargensValuation | null;
  /** Varredura da biblioteca inteira pode pular o comparativo (não entra
   * na classificação nem no selo da ação) para ficar leve. */
  incluirComparativo?: boolean;
}): PainelFundamentalista {
  const { ativo, biblioteca } = params;
  const d = params.ficha?.dadosAcao;
  const mercado = params.mercado ?? null;
  const setor = setorDoAtivo(ativo.ticker);
  const financeiro = ehSetorFinanceiro(setor);
  const m = multiplos(ativo);
  const faltando: string[] = [];
  const favoraveis: string[] = [];
  const atencao: string[] = [];
  let graves = 0;
  let positivos = 0;

  if (!(ativo.cotacao > 0)) faltando.push('cotação (Atualizar cotações)');
  if (!num(ativo.lpa) || !num(ativo.vpa)) faltando.push('LPA/VPA (Atualizar fundamentos — DFP)');
  if (!d || !num(d.lucroLiquido) || !num(d.patrimonioLiquido)) {
    faltando.push('lucro e patrimônio da DFP (Atualizar fundamentos)');
  }
  if (!mercado) faltando.push('liquidez/volatilidade do COTAHIST');

  // --- Valuation / preço ---
  const qtd = d?.quantidadeAcoesCirculacao ?? null;
  const valorMercado = ativo.cotacao > 0 && num(qtd) ? ativo.cotacao * qtd : null;
  const ev = valorMercado !== null && num(d?.dividaLiquida) ? valorMercado + d.dividaLiquida : null;
  const evEbit = ev !== null && num(d?.ebit) && d.ebit > 0 ? ev / d.ebit : null;
  const pReceita = valorMercado !== null && num(d?.receitaLiquida) && d.receitaLiquida > 0
    ? valorMercado / d.receitaLiquida : null;
  const valuation: BlocoPainel = {
    titulo: 'Valuation e preço',
    itens: [
      item('P/L', m.pl, fmtX(m.pl), 'Cotação / LPA',
        m.pl === null ? 'Sem LPA positivo válido.' : 'Anos de lucro para pagar o preço, no ritmo atual.',
        m.pl === null ? 'ausente' : 'ok'),
      item('P/VP', m.pvp, fmtX(m.pvp), 'Cotação / VPA',
        m.pvp === null ? 'Sem VPA positivo válido.' : m.pvp < 1 ? 'Negocia abaixo do valor patrimonial por ação.' : 'Prêmio sobre o valor patrimonial.',
        m.pvp === null ? 'ausente' : 'ok'),
      item('Dividend Yield', m.dy, fmtPct(m.dy), 'DPA 12M / cotação',
        m.dy === null ? 'Sem DPA válido.' : m.dy > 15 ? 'DY muito alto: pode ser provento extraordinário ou preço em queda (armadilha).' : 'Renda dos últimos 12 meses sobre o preço.',
        m.dy === null ? 'ausente' : m.dy > 15 ? 'atencao' : 'ok'),
      evEbit !== null
        ? item('EV/EBIT', evEbit, fmtX(evEbit),
            '(Valor de mercado + dívida líquida) / EBIT (DFP 3.05)',
            'EV/EBITDA não é exibido: a depreciação não vem estruturada na DFP, então o EBITDA não é derivável sem ambiguidade.', 'ok')
        : ausente('EV/EBITDA', '(Valor de mercado + dívida líquida) / EBITDA',
            'Não derivável sem ambiguidade: exige ações em circulação, dívida líquida e EBITDA (depreciação não estruturada na DFP).'),
      pReceita !== null
        ? item('P/Receita', pReceita, fmtX(pReceita), 'Valor de mercado / receita líquida (DFP 3.01)',
            `Valor de mercado ${fmtMoeda(valorMercado)} (${d?.fonteQuantidadeAcoes ?? 'ações em circulação da DFP'}).`, 'ok')
        : ausente('P/Receita', 'Valor de mercado / receita líquida',
            'Exige ações em circulação da composição de capital da DFP e receita válida.')
    ]
  };
  if (params.margens) {
    const abaixo = [params.margens.graham, params.margens.bazin, params.margens.dcf]
      .filter((c) => c === 'positiva').length;
    const aplicaveis = [params.margens.graham, params.margens.bazin, params.margens.dcf]
      .filter((c) => c !== 'inaplicavel').length;
    if (aplicaveis > 0 && abaixo > 0) {
      favoraveis.push(`Cotação abaixo do valor estimado em ${abaixo} de ${aplicaveis} modelo(s) (Graham/Bazin/DCF).`);
      positivos++;
    } else if (aplicaveis > 0) {
      atencao.push(`Cotação acima do valor estimado nos ${aplicaveis} modelo(s) aplicável(is).`);
    }
  }

  // --- Rentabilidade / qualidade ---
  const roe = num(d?.lucroLiquido) && num(d?.patrimonioLiquido) && d.patrimonioLiquido > 0
    ? (d.lucroLiquido / d.patrimonioLiquido) * 100 : null;
  const roa = num(d?.lucroLiquido) && num(d?.ativoTotal) && d.ativoTotal > 0
    ? (d.lucroLiquido / d.ativoTotal) * 100 : null;
  const margem = (valor: number | null | undefined) =>
    num(valor) && num(d?.receitaLiquida) && d.receitaLiquida > 0
      ? (valor / d.receitaLiquida) * 100 : null;
  const margemBruta = margem(d?.lucroBruto);
  const margemOperacional = margem(d?.ebit);
  const margemLiquida = margem(d?.lucroLiquido);
  const giro = num(d?.receitaLiquida) && num(d?.ativoTotal) && d.ativoTotal > 0
    ? d.receitaLiquida / d.ativoTotal : null;
  const rentabilidade: BlocoPainel = {
    titulo: financeiro ? 'Rentabilidade (financeira — conjunto adaptado)' : 'Rentabilidade e qualidade',
    itens: [
      roe !== null
        ? item('ROE', roe, fmtPct(roe), 'Lucro líquido / patrimônio líquido (DFP)',
            roe >= 15 ? 'Retorno sobre o capital próprio forte.' : roe < 0 ? 'Prejuízo no exercício.' : 'Retorno sobre o capital próprio.',
            roe < 0 ? 'alerta' : roe >= 10 ? 'ok' : 'atencao')
        : ausente('ROE', 'Lucro líquido / patrimônio líquido', 'Importe a DFP (Atualizar fundamentos). PL nulo/negativo também impede o cálculo.'),
      roa !== null
        ? item('ROA', roa, fmtPct(roa), 'Lucro líquido / ativo total (DFP 1)', 'Retorno sobre todos os ativos.', roa < 0 ? 'alerta' : 'ok')
        : ausente('ROA', 'Lucro líquido / ativo total', 'Importe a DFP.'),
      ausente('ROIC', 'NOPAT / capital investido',
        'Não derivável sem ambiguidade da DFP estruturada (alíquota efetiva e capital investido exigem premissas); ROE/ROA cobrem a leitura sem chute.'),
      financeiro
        ? naoAplicavel('Margens', 'Lucro / receita', 'Banco/seguradora: receita de intermediação não é comparável à margem industrial. Inadimplência/Basileia não vêm estruturadas na DFP aberta.')
        : item('Margem bruta / operacional / líquida', margemLiquida,
            `${fmtPct(margemBruta)} / ${fmtPct(margemOperacional)} / ${fmtPct(margemLiquida)}`,
            'Lucro bruto (3.03), EBIT (3.05) e lucro líquido sobre a receita (3.01)',
            margemLiquida === null ? 'Importe a DFP.' : 'Quanto de cada real de receita sobra em cada nível.',
            margemLiquida === null ? 'ausente' : margemLiquida < 0 ? 'alerta' : 'ok'),
      financeiro
        ? naoAplicavel('Giro do ativo', 'Receita / ativo total', 'Não comparável para instituição financeira.')
        : giro !== null
          ? item('Giro do ativo', giro, fmtX(giro), 'Receita líquida / ativo total', 'Receita gerada por real de ativo.', 'ok')
          : ausente('Giro do ativo', 'Receita / ativo total', 'Importe a DFP.')
    ]
  };
  if (roe !== null && roe >= 10) { favoraveis.push(`ROE de ${fmtPct(roe)}.`); positivos++; }
  if (roe !== null && roe < 0) { atencao.push(`Prejuízo: ROE de ${fmtPct(roe)}.`); }
  if (!financeiro && margemLiquida !== null && margemLiquida >= 10) {
    favoraveis.push(`Margem líquida de ${fmtPct(margemLiquida)}.`); positivos++;
  }

  // --- Crescimento ---
  const cresc = (atual: number | null | undefined, anterior: number | null | undefined) =>
    num(atual) && num(anterior) && anterior !== 0
      ? ((atual - anterior) / Math.abs(anterior)) * 100 : null;
  const crescReceita = cresc(d?.receitaLiquida, d?.receitaLiquidaAnterior);
  const crescLucro = cresc(d?.lucroLiquido, d?.lucroLiquidoAnterior);
  const crescimento: BlocoPainel = {
    titulo: 'Crescimento e consistência (DFP: exercício × anterior)',
    itens: [
      crescReceita !== null
        ? item('Receita: variação anual', crescReceita, fmtPct(crescReceita),
            'Receita do exercício / receita do exercício anterior (PENÚLTIMO) − 1',
            Math.abs(crescReceita) > 50 ? 'Variação fora da curva: conferir evento não recorrente/aquisição.' : 'Crescimento da receita no ano.',
            crescReceita < 0 ? 'atencao' : 'ok')
        : ausente('Receita: variação anual', 'Exercício × PENÚLTIMO da DFP', 'Importe a DFP para comparar os dois exercícios.'),
      crescLucro !== null
        ? item('Lucro: variação anual', crescLucro, fmtPct(crescLucro),
            'Lucro do exercício / lucro do exercício anterior − 1',
            Math.abs(crescLucro) > 100 ? 'Variação fora da curva: base pequena ou item não recorrente provável.' : 'Crescimento do lucro no ano.',
            crescLucro < 0 ? 'atencao' : 'ok')
        : ausente('Lucro: variação anual', 'Exercício × PENÚLTIMO da DFP', 'Importe a DFP.')
    ]
  };
  if (crescReceita !== null && crescReceita > 0) { favoraveis.push(`Receita cresceu ${fmtPct(crescReceita)} no ano.`); positivos++; }
  if (crescReceita !== null && crescReceita < -10) atencao.push(`Receita caiu ${fmtPct(Math.abs(crescReceita))} no ano.`);

  // --- Caixa ---
  const conversao = num(d?.fluxoCaixaOperacional) && num(d?.lucroLiquido) && d.lucroLiquido > 0
    ? d.fluxoCaixaOperacional / d.lucroLiquido : null;
  const intensidadeCapex = num(d?.capex) && num(d?.receitaLiquida) && d.receitaLiquida > 0
    ? (Math.abs(d.capex) / d.receitaLiquida) * 100 : null;
  const caixa: BlocoPainel = {
    titulo: 'Caixa (DFC da DFP)',
    itens: [
      item('Fluxo de caixa operacional (FCO)', d?.fluxoCaixaOperacional ?? null,
        fmtMoeda(d?.fluxoCaixaOperacional ?? null), 'Conta 6.01 da DFC',
        num(d?.fluxoCaixaOperacional) ? (d.fluxoCaixaOperacional < 0 ? 'Operação consumiu caixa no exercício.' : 'Caixa gerado pela operação.') : 'Importe a DFP.',
        !num(d?.fluxoCaixaOperacional) ? 'ausente' : d.fluxoCaixaOperacional < 0 ? 'alerta' : 'ok'),
      item('Fluxo de caixa livre (FCL)', d?.fluxoCaixaLivre ?? null, fmtMoeda(d?.fluxoCaixaLivre ?? null),
        'FCO + CAPEX (subconta de 6.02, negativa na DFC)',
        num(d?.fluxoCaixaLivre) ? 'Caixa que sobra após o investimento em imobilizado.' : 'CAPEX ambíguo/ausente não é estimado; FCL fica sem dado.',
        !num(d?.fluxoCaixaLivre) ? 'ausente' : d.fluxoCaixaLivre < 0 ? 'atencao' : 'ok'),
      conversao !== null
        ? item('Conversão lucro → caixa', conversao, fmtX(conversao), 'FCO / lucro líquido',
            conversao >= 1 ? 'Lucro vira caixa integralmente.' : 'Parte do lucro não virou caixa operacional.',
            conversao < 0.5 ? 'atencao' : 'ok')
        : ausente('Conversão lucro → caixa', 'FCO / lucro líquido', 'Exige FCO e lucro positivo da DFP.'),
      item('CAPEX', d?.capex ?? null, fmtMoeda(d?.capex ?? null),
        'Subconta de 6.02 — aquisição de imobilizado (casamento único)',
        num(d?.capex) ? 'Investimento em imobilizado no exercício.' : 'Sem casamento único na DFC; não estimado.',
        num(d?.capex) ? 'ok' : 'ausente'),
      intensidadeCapex !== null
        ? item('Intensidade de CAPEX', intensidadeCapex, fmtPct(intensidadeCapex), '|CAPEX| / receita líquida',
            'Fatia da receita reinvestida em imobilizado.', 'ok')
        : ausente('Intensidade de CAPEX', '|CAPEX| / receita', 'Exige CAPEX extraído e receita válida.')
    ]
  };
  if (num(d?.fluxoCaixaLivre) && d.fluxoCaixaLivre > 0) { favoraveis.push(`FCL positivo de ${fmtMoeda(d.fluxoCaixaLivre)}.`); positivos++; }
  if (num(d?.lucroLiquido) && d.lucroLiquido < 0 && num(d?.fluxoCaixaOperacional) && d.fluxoCaixaOperacional < 0) {
    atencao.push(`Prejuízo (${fmtMoeda(d.lucroLiquido)}) com FCO negativo (${fmtMoeda(d.fluxoCaixaOperacional)}).`);
    graves++;
  }

  // --- Solidez / balanço ---
  const dlPl = num(d?.dividaLiquida) && num(d?.patrimonioLiquido) && d.patrimonioLiquido > 0
    ? d.dividaLiquida / d.patrimonioLiquido : null;
  const liquidezCorrente = num(d?.ativoCirculante) && num(d?.passivoCirculante) && d.passivoCirculante > 0
    ? d.ativoCirculante / d.passivoCirculante : null;
  const capitalGiro = num(d?.ativoCirculante) && num(d?.passivoCirculante)
    ? d.ativoCirculante - d.passivoCirculante : null;
  const solidez: BlocoPainel = {
    titulo: 'Solidez e balanço patrimonial (DFP)',
    itens: [
      item('Caixa e equivalentes', d?.caixaEquivalentes ?? null, fmtMoeda(d?.caixaEquivalentes ?? null),
        'Conta 1.01.01 do BPA', num(d?.caixaEquivalentes) ? 'Reserva de liquidez imediata.' : 'Importe a DFP.',
        num(d?.caixaEquivalentes) ? 'ok' : 'ausente'),
      financeiro
        ? naoAplicavel('Dívida CP/LP e dívida líquida', 'Empréstimos 2.01.04 + 2.02.01 − caixa',
            'Banco/seguradora: captação é matéria-prima, não dívida industrial. Endividamento não comparável.')
        : item('Dívida bruta (CP + LP)', d?.dividaBruta ?? null, fmtMoeda(d?.dividaBruta ?? null),
            `CP ${fmtMoeda(d?.dividaCurtoPrazo ?? null)} (2.01.04) + LP ${fmtMoeda(d?.dividaLongoPrazo ?? null)} (2.02.01)`,
            num(d?.dividaBruta) ? 'Empréstimos e financiamentos totais.' : 'Contas padrão ausentes/não aplicáveis; preservado sem dado.',
            num(d?.dividaBruta) ? 'ok' : 'ausente'),
      financeiro
        ? naoAplicavel('Dívida líquida / PL', 'Dívida líquida / patrimônio líquido', 'Não comparável para instituição financeira.')
        : dlPl !== null
          ? item('Dívida líquida / PL', dlPl, fmtX(dlPl),
              '(Dívida bruta − caixa) / patrimônio líquido',
              dlPl < 0 ? 'Caixa líquido: caixa supera a dívida bruta.' : dlPl > 2 ? 'Endividamento alto frente ao capital próprio (limiar de alerta: 2x).' : 'Alavancagem frente ao capital próprio.',
              dlPl > 3 ? 'alerta' : dlPl > 2 ? 'atencao' : 'ok')
          : ausente('Dívida líquida / PL', 'Dívida líquida / PL', 'Exige dívida líquida e PL positivo da DFP.'),
      financeiro
        ? naoAplicavel('Liquidez corrente', 'Ativo circulante / passivo circulante', 'Balanço bancário não segue o padrão circulante industrial.')
        : liquidezCorrente !== null
          ? item('Liquidez corrente', liquidezCorrente, fmtX(liquidezCorrente),
              'Ativo circulante (1.01) / passivo circulante (2.01)',
              liquidezCorrente < 1 ? 'Ativo de curto prazo não cobre o passivo de curto prazo.' : 'Cobertura de curto prazo.',
              liquidezCorrente < 1 ? 'atencao' : 'ok')
          : ausente('Liquidez corrente', 'AC / PC', 'Importe a DFP.'),
      item('Patrimônio líquido', d?.patrimonioLiquido ?? null, fmtMoeda(d?.patrimonioLiquido ?? null),
        'Conta 2.03 do BPP',
        num(d?.patrimonioLiquido) && d.patrimonioLiquido < 0 ? 'PL NEGATIVO: passivos superam os ativos.' : 'Capital próprio contábil.',
        !num(d?.patrimonioLiquido) ? 'ausente' : d.patrimonioLiquido < 0 ? 'alerta' : 'ok'),
      financeiro
        ? naoAplicavel('Capital de giro', 'AC − PC', 'Não comparável para instituição financeira.')
        : item('Capital de giro', capitalGiro, fmtMoeda(capitalGiro), 'Ativo circulante − passivo circulante',
            capitalGiro === null ? 'Importe a DFP.' : 'Folga (ou falta) de curto prazo.',
            capitalGiro === null ? 'ausente' : capitalGiro < 0 ? 'atencao' : 'ok'),
      ausente('Cobertura de juros', 'EBIT / despesa de juros',
        'Despesa de juros não vem estruturada de forma inequívoca na DFP aberta; não estimada.')
    ]
  };
  if (num(d?.patrimonioLiquido) && d.patrimonioLiquido < 0) {
    atencao.push(`Patrimônio líquido negativo (${fmtMoeda(d.patrimonioLiquido)}).`); graves++;
  }
  if (!financeiro && dlPl !== null && dlPl <= 1) { favoraveis.push(`Dívida líquida/PL de ${fmtX(dlPl)}.`); positivos++; }
  if (!financeiro && dlPl !== null && dlPl > 2) {
    atencao.push(`Dívida líquida/PL de ${fmtX(dlPl)} (acima do limiar de 2x).`);
    if (dlPl > 3) graves++;
  }

  // --- Renda ---
  const payout = num(ativo.dpa) && num(ativo.lpa) && ativo.lpa > 0
    ? (ativo.dpa / ativo.lpa) * 100 : null;
  const renda: BlocoPainel = {
    titulo: 'Renda e dividendos',
    itens: [
      item('DY', m.dy, fmtPct(m.dy), 'DPA 12M / cotação',
        m.dy === null ? 'Sem DPA válido.' : m.dy > 15 ? 'DY outlier: conferir provento extraordinário.' : 'Renda sobre o preço.',
        m.dy === null ? 'ausente' : m.dy > 15 ? 'atencao' : 'ok'),
      payout !== null
        ? item('Payout', payout, fmtPct(payout), 'DPA / LPA',
            payout > 100 ? 'Distribuiu mais que o lucro do período: insustentável se repetir.' : 'Fatia do lucro distribuída.',
            payout > 100 ? 'alerta' : 'ok')
        : ausente('Payout', 'DPA / LPA', 'Exige DPA e LPA positivo.')
    ]
  };
  if (payout !== null && payout >= 0 && payout <= 80) { favoraveis.push(`Payout de ${fmtPct(payout)}.`); positivos++; }
  if (payout !== null && payout > 100) atencao.push(`Payout de ${fmtPct(payout)} (acima de 100%).`);

  // --- Mercado ---
  const blocoM = blocoMercado(mercado);
  if (mercado) {
    const presenca = mercado.totalPregoes252 > 0
      ? (mercado.pregoesNegociados252 / mercado.totalPregoes252) * 100 : 0;
    if (num(mercado.volumeMedio90) && mercado.volumeMedio90 >= 1000000 && presenca >= 80) {
      favoraveis.push(`Liquidez boa: ${fmtMoeda(mercado.volumeMedio90)}/dia e presença de ${fmtPct(presenca)}.`); positivos++;
    }
    if (presenca < 20 || (num(mercado.volumeMedio90) && mercado.volumeMedio90 < 50000)) {
      atencao.push(`Iliquidez: presença de ${fmtPct(presenca)} e volume médio de ${fmtMoeda(mercado.volumeMedio90)}/dia.`);
      graves++;
    }
    if (num(mercado.volatilidade90) && mercado.volatilidade90 > 60) {
      atencao.push(`Volatilidade extrema de ${fmtPct(mercado.volatilidade90)} a.a. (90 pregões).`);
    }
  }

  const pares = setor && params.incluirComparativo !== false
    ? biblioteca.filter((a) => a.classe === 'AÇÃO' && a.ticker !== ativo.ticker && setorDoAtivo(a.ticker) === setor)
    : [];
  const comp = params.incluirComparativo === false ? [] : comparativo(ativo, pares, true);

  let classificacao: ClassificacaoSituacao;
  if (faltando.length > 0) classificacao = 'Análise incompleta';
  else if (graves >= 2 || (positivos <= 1 && atencao.length >= 3)) classificacao = 'Desfavorável';
  else if (graves >= 1 || atencao.length >= 2) classificacao = 'Cautela';
  else if (positivos >= 4 && atencao.length <= 1) classificacao = 'Favorável';
  else classificacao = 'Neutra';

  return {
    setor,
    financeiro,
    blocos: [valuation, rentabilidade, crescimento, caixa, solidez, renda, blocoM],
    comparativo: comp,
    comparativoRotulo: setor
      ? `Comparativo setorial — ${setor} (segmento oficial B3)`
      : 'Comparativo setorial indisponível: ativo sem segmento oficial B3 classificado.',
    situacao: {
      classificacao,
      favoraveis,
      atencao,
      faltando,
      graves,
      otimoCompra: otimoAcao(classificacao, faltando, graves, params.margens),
      regras:
        'Regras: dado essencial ausente ⇒ Análise incompleta. Alerta grave (PL negativo, ' +
        'prejuízo com FCO negativo, dívida líquida/PL > 3x, iliquidez extrema) impede Favorável. ' +
        'Favorável exige ≥4 pontos fortes (valuation, ROE ≥10%, margem ≥10%, crescimento, FCL>0, ' +
        'DL/PL ≤1x, payout ≤80%, liquidez) e no máximo 1 atenção. Diagnóstico dos critérios do ' +
        'sistema, não recomendação de compra/venda.'
    }
  };
}

export function montarPainelFundo(params: {
  ativo: AtivoFundamentalista;
  ficha?: FichaFinanceiraCompleta | null;
  biblioteca: AtivoFundamentalista[];
  fichas?: Record<string, FichaFinanceiraCompleta>;
  mercado?: AgregadoMercado | null;
}): PainelFundamentalista {
  const { ativo, biblioteca } = params;
  const mercado = params.mercado ?? null;
  const m = multiplos(ativo);
  const faltando: string[] = [];
  const favoraveis: string[] = [];
  const atencao: string[] = [];
  let graves = 0;
  let positivos = 0;
  if (!(ativo.cotacao > 0)) faltando.push('cotação (Atualizar cotações)');
  if (!num(ativo.vpa)) faltando.push('valor patrimonial por cota (Atualizar fundamentos — informe CVM)');
  if (!num(ativo.dpa)) faltando.push('rendimentos/DPA (informe CVM)');
  if (!mercado) faltando.push('liquidez/volatilidade do COTAHIST');

  const segmento = params.ficha?.dadosFII?.segmentoAtuacao ?? null;
  const plFundo = params.ficha?.dadosFIAGRO?.patrimonioLiquido ?? null;
  const tipoFiagro = params.ficha?.dadosFIAGRO?.tipoFiagro ?? null;
  const bloco: BlocoPainel = {
    titulo: ativo.classe === 'FII' ? 'Fundo imobiliário (informe CVM)' : 'FIAGRO (informe CVM)',
    itens: [
      item('P/VP', m.pvp, fmtX(m.pvp), 'Cotação / valor patrimonial por cota',
        m.pvp === null ? 'Sem VP por cota válido.' : m.pvp < 1 ? 'Negocia com desconto sobre o patrimônio.' : 'Prêmio sobre o patrimônio.',
        m.pvp === null ? 'ausente' : 'ok'),
      item('DY', m.dy, fmtPct(m.dy), 'Distribuição 12M / cotação',
        m.dy === null ? 'Sem distribuição válida.' : m.dy > 20 ? 'DY outlier: conferir rendimento extraordinário.' : 'Renda sobre o preço.',
        m.dy === null ? 'ausente' : m.dy > 20 ? 'atencao' : 'ok'),
      item('Valor patrimonial por cota', ativo.vpa, ativo.vpa === null ? 'Sem dado' : `R$ ${ativo.vpa.toFixed(2)}`,
        'Informe Mensal CVM', num(ativo.vpa) ? 'Patrimônio por cota do último informe.' : 'Importe o informe (Atualizar fundamentos).',
        num(ativo.vpa) ? 'ok' : 'ausente'),
      ...(ativo.classe === 'FIAGRO'
        ? [item('Patrimônio líquido do fundo', plFundo, fmtMoeda(plFundo), 'Informe Mensal FIAGRO CVM',
            num(plFundo) ? `Tipo: ${tipoFiagro ?? 'Não classificado'} (sem confirmação, não presumido).` : 'Importe o informe FIAGRO.',
            num(plFundo) ? 'ok' : 'ausente')]
        : [item('Segmento de atuação', null, segmento ?? 'Sem dado', 'Informe Mensal FII CVM',
            segmento ? 'Segmento oficial declarado no informe.' : 'Importe o informe FII.',
            segmento ? 'ok' : 'ausente')]),
      ausente('Vacância / garantias / inquilinos', '—',
        'Não estruturados no informe mensal aberto da CVM; não viram número inventado.')
    ]
  };
  if (m.pvp !== null && m.pvp <= 1) { favoraveis.push(`P/VP de ${fmtX(m.pvp)} (desconto patrimonial).`); positivos++; }
  if (m.dy !== null && m.dy >= 6 && m.dy <= 20) { favoraveis.push(`DY de ${fmtPct(m.dy)}.`); positivos++; }
  if (m.dy !== null && m.dy > 20) atencao.push(`DY outlier de ${fmtPct(m.dy)}.`);
  if (mercado) {
    const presenca = mercado.totalPregoes252 > 0
      ? (mercado.pregoesNegociados252 / mercado.totalPregoes252) * 100 : 0;
    if (num(mercado.volumeMedio90) && mercado.volumeMedio90 >= 500000 && presenca >= 80) {
      favoraveis.push(`Liquidez boa: ${fmtMoeda(mercado.volumeMedio90)}/dia, presença ${fmtPct(presenca)}.`); positivos++;
    }
    if (presenca < 20 || (num(mercado.volumeMedio90) && mercado.volumeMedio90 < 50000)) {
      atencao.push(`Iliquidez: presença ${fmtPct(presenca)}, volume ${fmtMoeda(mercado.volumeMedio90)}/dia.`); graves++;
    }
    if (mercado.drawdown252 > -20) { favoraveis.push(`Maior queda em 252 pregões de ${fmtPct(mercado.drawdown252)}.`); positivos++; }
    if (mercado.drawdown252 < -40) atencao.push(`Drawdown de ${fmtPct(mercado.drawdown252)} em 252 pregões.`);
  }
  const pares = biblioteca.filter((a) => {
    if (a.ticker === ativo.ticker || a.classe !== ativo.classe) return false;
    if (ativo.classe === 'FII' && segmento) {
      return params.fichas?.[a.ticker]?.dadosFII?.segmentoAtuacao === segmento;
    }
    return true;
  });
  let classificacao: ClassificacaoSituacao;
  if (faltando.length > 0) classificacao = 'Análise incompleta';
  else if (graves >= 1 && positivos <= 1) classificacao = 'Desfavorável';
  else if (graves >= 1 || atencao.length >= 2) classificacao = 'Cautela';
  else if (positivos >= 3 && atencao.length === 0) classificacao = 'Favorável';
  else classificacao = 'Neutra';
  const compFundo = comparativo(ativo, pares, false);
  return {
    setor: segmento,
    financeiro: false,
    blocos: [bloco, blocoMercado(mercado)],
    comparativo: compFundo,
    comparativoRotulo: ativo.classe === 'FII' && segmento
      ? `Comparativo com pares do segmento ${segmento} (informe CVM)`
      : `Comparativo com os demais ${ativo.classe}s da biblioteca`,
    situacao: {
      classificacao,
      favoraveis,
      atencao,
      faltando,
      graves,
      otimoCompra: otimoFundo(classificacao, faltando, graves, m.pvp, m.dy, compFundo),
      regras:
        'Regras: dado essencial ausente ⇒ Análise incompleta; iliquidez extrema impede Favorável. ' +
        'Favorável exige desconto patrimonial, DY consistente, liquidez e drawdown contido. ' +
        'Diagnóstico dos critérios do sistema, não recomendação de compra/venda.'
    }
  };
}
