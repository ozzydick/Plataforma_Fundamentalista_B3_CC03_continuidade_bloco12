/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cotação automática: aplica a resposta de /api/cotacoes (COTAHIST diário
 * oficial da B3, fechamento do último pregão) à biblioteca.
 *
 * Regras: casa por ticker cadastrado e confere o ISIN do catálogo quando
 * ele existe (nunca por nome); ativo sem negociação no pregão mantém a
 * última cotação conhecida com a própria data; preço inválido ou ISIN
 * divergente não é aplicado e é contado como conflito.
 */
import type { AtivoFundamentalista } from '../types';
import { CATALOGO_B3_COMPLETO } from './catalogoB3';

export interface RespostaCotacoes {
  pregao: string;
  fonte?: string;
  total?: number;
  cotacoes: Record<string, { preco: number; isin?: string }>;
}

export interface ResultadoAplicarCotacoes {
  biblioteca: AtivoFundamentalista[];
  pregao: string;
  atualizados: number;
  semNegociacao: number;
  conflitos: number;
}

const ISIN_POR_TICKER = new Map(CATALOGO_B3_COMPLETO.map((i) => [i.ticker, i.isin]));

export function aplicarCotacoes(
  biblioteca: AtivoFundamentalista[],
  resposta: RespostaCotacoes
): ResultadoAplicarCotacoes {
  if (
    !resposta ||
    typeof resposta.pregao !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(resposta.pregao) ||
    !resposta.cotacoes ||
    typeof resposta.cotacoes !== 'object'
  ) {
    throw new Error('Resposta de cotações inválida; nada foi alterado.');
  }
  let atualizados = 0;
  let semNegociacao = 0;
  let conflitos = 0;
  const nova = biblioteca.map((ativo) => {
    const cot = resposta.cotacoes[ativo.ticker.toUpperCase().trim()];
    if (!cot) {
      semNegociacao++;
      return ativo;
    }
    const isinCatalogo = ISIN_POR_TICKER.get(ativo.ticker.toUpperCase().trim());
    if (
      typeof cot.preco !== 'number' ||
      !Number.isFinite(cot.preco) ||
      cot.preco <= 0 ||
      (isinCatalogo && cot.isin && cot.isin !== isinCatalogo)
    ) {
      conflitos++;
      return ativo;
    }
    atualizados++;
    return { ...ativo, cotacao: cot.preco, cotacaoData: resposta.pregao };
  });
  return { biblioteca: nova, pregao: resposta.pregao, atualizados, semNegociacao, conflitos };
}

/** Data da cotação mais recente presente na biblioteca (para exibição). */
export function ultimaDataCotacao(biblioteca: AtivoFundamentalista[]): string | null {
  let maior: string | null = null;
  for (const a of biblioteca) {
    if (a.cotacaoData && (!maior || a.cotacaoData > maior)) maior = a.cotacaoData;
  }
  return maior;
}

export function formatarDataBr(iso: string): string {
  const [a, m, d] = iso.split('-');
  return d && m && a ? `${d}/${m}/${a}` : iso;
}
