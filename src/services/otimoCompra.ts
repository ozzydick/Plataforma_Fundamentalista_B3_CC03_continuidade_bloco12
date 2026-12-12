/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Selo “Ótimo para compra pelos critérios”: varredura da biblioteca e
 * detecção de ativos que ENTRARAM na condição desde a última atualização.
 * Critérios exatos em painelFundamentalista.ts (CRITERIO_OTIMO_ACAO/FUNDO).
 * É diagnóstico dos critérios do sistema, não recomendação de compra/venda.
 */
import type { AtivoFundamentalista, FichaFinanceiraCompleta } from '../types';
import { ServiceCalculation } from './calculation';
import {
  montarPainelAcao,
  montarPainelFundo,
  type AgregadoMercado,
  type MargensValuation
} from './painelFundamentalista';

export interface AtivoOtimoCompra {
  ticker: string;
  classe: AtivoFundamentalista['classe'];
  /** Menor margem entre modelos (ação) ou desconto patrimonial (fundo), %. */
  margemOrdenacao: number;
  motivos: string[];
}

const num = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/**
 * Margens com as premissas padrão da tela de valuation: Bazin com yield
 * alvo de 6% e DCF 10%/5%/3%/5 anos, só quando FCL positivo e ações em
 * circulação constam da DFP. Sem isso, o DCF é inaplicável (não estimado).
 */
export function margensPadraoAcao(
  ativo: AtivoFundamentalista,
  ficha?: FichaFinanceiraCompleta | null
): MargensValuation {
  const d = ficha?.dadosAcao;
  const dcfAplicavel =
    num(d?.fluxoCaixaLivre) && d.fluxoCaixaLivre > 0 &&
    num(d?.quantidadeAcoesCirculacao) && d.quantidadeAcoesCirculacao > 0;
  const r = ServiceCalculation.avaliarValuation(
    ativo.cotacao, ativo.lpa, ativo.vpa, ativo.dpa, '6.0',
    dcfAplicavel
      ? {
          fluxoCaixaLivreBase: d!.fluxoCaixaLivre,
          taxaDesconto: 10,
          crescimentoFluxoCaixa: 5,
          crescimentoPerpetuidade: 3,
          anosProjecao: 5,
          dividaLiquida: num(d!.dividaLiquida) ? d!.dividaLiquida : '',
          quantidadeAcoes: d!.quantidadeAcoesCirculacao,
          cotacao: ativo.cotacao
        }
      : null
  );
  return {
    graham: r.classificacaoMargemGraham,
    bazin: r.classificacaoMargemBazin,
    dcf: r.dcf?.classificacaoMargem ?? 'inaplicavel',
    grahamPct: r.margemSegurancaGraham,
    bazinPct: r.margemSegurancaBazin,
    dcfPct: r.dcf?.margemSeguranca ?? null
  };
}

/** Pré-filtro barato: sem dado essencial, nem monta o painel completo. */
function temDadoEssencial(
  ativo: AtivoFundamentalista,
  ficha: FichaFinanceiraCompleta | undefined,
  mercado: AgregadoMercado | undefined
): boolean {
  if (!(ativo.cotacao > 0) || !mercado) return false;
  if (ativo.classe === 'AÇÃO') {
    const d = ficha?.dadosAcao;
    return num(ativo.lpa) && num(ativo.vpa) &&
      !!d && num(d.lucroLiquido) && num(d.patrimonioLiquido);
  }
  return num(ativo.vpa) && num(ativo.dpa);
}

export function avaliarOtimoCompra(params: {
  ativo: AtivoFundamentalista;
  biblioteca: AtivoFundamentalista[];
  fichas: Record<string, FichaFinanceiraCompleta>;
  mercado: Record<string, AgregadoMercado>;
}): AtivoOtimoCompra | null {
  const { ativo, biblioteca, fichas, mercado } = params;
  const ficha = fichas[ativo.ticker];
  if (!temDadoEssencial(ativo, ficha, mercado[ativo.ticker])) return null;
  // Pré-filtro do selo antes do painel completo: a varredura de 1.395
  // ativos fica leve porque a maioria cai aqui, sem montar blocos.
  let margens: MargensValuation | null = null;
  if (ativo.classe === 'AÇÃO') {
    margens = margensPadraoAcao(ativo, ficha);
    const aplicaveis = [margens.graham, margens.bazin, margens.dcf]
      .filter((c) => c !== 'inaplicavel');
    if (aplicaveis.length < 2 || aplicaveis.some((c) => c !== 'positiva')) return null;
  } else {
    const pvp = ativo.cotacao / (ativo.vpa as number);
    const dy = ((ativo.dpa as number) / ativo.cotacao) * 100;
    if (!(pvp < 1) || dy < 6 || dy > 20) return null;
  }
  const painel = ativo.classe === 'AÇÃO'
    ? montarPainelAcao({
        ativo, ficha, biblioteca,
        mercado: mercado[ativo.ticker] ?? null,
        margens,
        incluirComparativo: false
      })
    : montarPainelFundo({
        ativo, ficha, biblioteca, fichas,
        mercado: mercado[ativo.ticker] ?? null
      });
  const otimo = painel.situacao.otimoCompra;
  if (!otimo.elegivel || otimo.margemOrdenacao === null) return null;
  return {
    ticker: ativo.ticker,
    classe: ativo.classe,
    margemOrdenacao: otimo.margemOrdenacao,
    motivos: otimo.motivos
  };
}

/** Todos os ativos com o selo, maior margem primeiro. */
export function listarOtimosCompra(params: {
  biblioteca: AtivoFundamentalista[];
  fichas: Record<string, FichaFinanceiraCompleta>;
  mercado: Record<string, AgregadoMercado>;
}): AtivoOtimoCompra[] {
  const resultado: AtivoOtimoCompra[] = [];
  for (const ativo of params.biblioteca) {
    const avaliado = avaliarOtimoCompra({ ativo, ...params });
    if (avaliado) resultado.push(avaliado);
  }
  return resultado.sort(
    (a, b) => b.margemOrdenacao - a.margemOrdenacao || a.ticker.localeCompare(b.ticker)
  );
}

export interface MudancaOtimoCompra {
  /** Primeira medição: só registra a base, sem avisar (nada “entrou” ainda). */
  primeiraVez: boolean;
  entradas: string[];
  saidas: string[];
}

/**
 * Compara o conjunto atual com o persistido da última atualização.
 * Quem saiu é devolvido para menção discreta no aviso; o destaque é de
 * quem entrou.
 */
export function detectarMudancaOtimoCompra(
  anteriores: string[] | null,
  atuais: string[]
): MudancaOtimoCompra {
  if (anteriores === null) return { primeiraVez: true, entradas: [], saidas: [] };
  const antes = new Set(anteriores);
  const agora = new Set(atuais);
  return {
    primeiraVez: false,
    entradas: atuais.filter((t) => !antes.has(t)),
    saidas: anteriores.filter((t) => !agora.has(t))
  };
}
