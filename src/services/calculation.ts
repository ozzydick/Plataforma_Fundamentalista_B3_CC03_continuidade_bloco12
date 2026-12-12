/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  SimuladorResult,
  IndicadorFinanceiro,
  DadosAcao,
  DadosFII,
  DadosFIITijolo,
  DadosFIIPapel,
  DadosFIIOutros,
  DadosFIAGRO,
  FichaFinanceiraCompleta,
  AtivoFundamentalista
} from '../types';
import { parseStrictNumber, parseStrictInteger, validarParametrosSimulador, sanitizeString } from './validation';

export type DiagnosticoCenario =
  | 'AMBOS_APLICAVEIS'
  | 'SOMENTE_GRAHAM'
  | 'SOMENTE_BAZIN'
  | 'NENHUM_APLICAVEL'
  | 'COTACAO_AUSENTE_OU_INVALIDA'
  | 'DADOS_INCOMPLETOS';

export interface MargemSegurancaResult {
  margem: number | null;
  classificacao: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricao: string;
}

export interface GrahamCalculationResult {
  precoJusto: number | null;
  estimativaGraham: number | null;
  margem: number | null;
  margemSeguranca: number | null;
  classificacaoMargem: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricaoMargem: string;
  motivo?: string;
  rotuloMetodologico: string;
  fatorExplicacao: string;
  limitacoesMetodologicas: string;
}

export interface BazinCalculationResult {
  precoTeto: number | null;
  margem: number | null;
  margemSeguranca: number | null;
  classificacaoMargem: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricaoMargem: string;
  yieldStatus: 'VALIDO' | 'VAZIO' | 'ZERO' | 'INVALIDO';
  dpaStatus: 'VALIDO' | 'VAZIO' | 'ZERO' | 'NEGATIVO' | 'INVALIDO';
  premissaYield: number | null;
  premissaYieldTexto: string;
  motivo?: string;
  limitacoesMetodologicas: string;
}

export interface DcfPremissas {
  /** Fluxo de caixa livre (FCL) do último exercício, em R$ (total da companhia). Informado pelo usuário a partir da DFC. */
  fluxoCaixaLivreBase: unknown;
  /** Taxa de desconto em % a.a. (ex.: 10 = 10% a.a.). */
  taxaDesconto: unknown;
  /** Crescimento anual do FCL durante a projeção, em % a.a. (ex.: 5 = 5% a.a.). */
  crescimentoFluxoCaixa: unknown;
  /** Crescimento na perpetuidade, em % a.a. (ex.: 3 = 3% a.a.). Deve ser menor que a taxa de desconto. */
  crescimentoPerpetuidade: unknown;
  /** Anos de projeção explícita (1 a 30). */
  anosProjecao: unknown;
  /** Dívida líquida em R$ (total da companhia). Vazio = R$ 0,00 (explicitado no resultado). */
  dividaLiquida?: unknown;
  /** Quantidade total de ações em circulação. Vazio = valor por ação não calculado. */
  quantidadeAcoes?: unknown;
  /** Cotação atual em R$ (opcional; só para a margem de segurança). */
  cotacao?: unknown;
}

export interface DcfCalculationResult {
  valorPorAcao: number | null;
  valorPresenteFluxos: number | null;
  valorTerminal: number | null;
  valorPresenteValorTerminal: number | null;
  valorEmpresa: number | null;
  valorEquity: number | null;
  margemSeguranca: number | null;
  classificacaoMargem: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricaoMargem: string;
  motivo?: string;
  premissasTexto: string;
  limitacoesMetodologicas: string;
}

export interface IndicadoresCalculationResult {
  dy: number | null;
  pl: number | null;
  pvp: number | null;
  dyTexto: string;
  plTexto: string;
  pvpTexto: string;
  dyStatus: 'CALCULADO' | 'SEM_PROVENTOS' | 'DADO_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
  plStatus: 'CALCULADO' | 'PREJUIZO' | 'LUCRO_ZERO_OU_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
  pvpStatus: 'CALCULADO' | 'PATRIMONIO_NEGATIVO' | 'PATRIMONIO_ZERO_OU_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
}

export interface ValuationResult {
  graham: number | null;
  grahamInaplicavelMotivo?: string;
  margemSegurancaGraham: number | null;
  classificacaoMargemGraham: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricaoMargemGraham: string;
  rotuloGraham: string;
  fatorGrahamExplicacao: string;
  limitacoesGraham: string;
  bazin: number | null;
  bazinInaplicavelMotivo?: string;
  margemSegurancaBazin: number | null;
  classificacaoMargemBazin: 'positiva' | 'zero' | 'negativa' | 'inaplicavel';
  descricaoMargemBazin: string;
  yieldStatusBazin: 'VALIDO' | 'VAZIO' | 'ZERO' | 'INVALIDO';
  premissaYieldBazin: number | null;
  premissaYieldBazinTexto: string;
  limitacoesBazin: string;
  dy: number | null;
  pl: number | null;
  pvp: number | null;
  dyTexto: string;
  plTexto: string;
  pvpTexto: string;
  dyStatus: 'CALCULADO' | 'SEM_PROVENTOS' | 'DADO_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
  plStatus: 'CALCULADO' | 'PREJUIZO' | 'LUCRO_ZERO_OU_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
  pvpStatus: 'CALCULADO' | 'PATRIMONIO_NEGATIVO' | 'PATRIMONIO_ZERO_OU_INDISPONIVEL' | 'COTACAO_INDISPONIVEL';
  /** CC03.3 — item médio 15: resultado do DCF (null quando as premissas não foram informadas). */
  dcf: DcfCalculationResult | null;
  diagnostico: {
    cenario: DiagnosticoCenario;
    tipo: 'sucesso' | 'aviso' | 'erro' | 'neutro' | 'info';
    mensagem: string;
    limitacoes: string;
  };
}

const GRAHAM_ROTULO = 'Estimativa pelo Graham Number';
const GRAHAM_FATOR_INFO = 'O fator 22,5 representa o produto dos múltiplos de referência P/L 15 e P/VP 1,5 (15 × 1,5 = 22,5).';
const GRAHAM_LIMITACOES = 'A metodologia possui limitações e não substitui análise de qualidade empresarial, endividamento, governança e geração de caixa.';
const BAZIN_LIMITACOES = 'O método depende da regularidade e sustentabilidade dos proventos nos últimos 12 meses. Dividendos extraordinários não devem ser interpretados como recorrentes.';
const DCF_LIMITACOES = 'O DCF depende integralmente das premissas informadas (fluxo de caixa base, taxa de desconto e crescimentos): pequenas mudanças nas premissas alteram muito o resultado. O fluxo de caixa livre base é informado pelo usuário a partir da DFC — a plataforma ainda não extrai FCO e CAPEX automaticamente da DFP. O modelo não avalia sozinho qualidade empresarial, endividamento, governança ou riscos setoriais.';
const DIAGNOSTICO_LIMITACOES = 'Os modelos quantitativos de Graham e Bazin têm caráter informativo, não configuram recomendação de compra ou venda e não avaliam sozinhos qualidade empresarial, fluxo de caixa, endividamento, governança, riscos setoriais ou sustentabilidade dos lucros e proventos.';

export const ServiceCalculation = {
  /**
   * Analisa uma entrada numérica diferenciando explicitamente:
   * VAZIO | INVALIDO | ZERO | NEGATIVO | POSITIVO
   */
  analisarEntradaNumerica(raw: unknown): {
    status: 'VAZIO' | 'INVALIDO' | 'ZERO' | 'NEGATIVO' | 'POSITIVO';
    valor: number | null;
  } {
    if (raw === null || raw === undefined) {
      return { status: 'VAZIO', valor: null };
    }
    if (typeof raw === 'string') {
      const limpo = raw.trim();
      if (limpo === '') {
        return { status: 'VAZIO', valor: null };
      }
      const parsed = parseStrictNumber(limpo, true);
      if (parsed === null || !Number.isFinite(parsed)) {
        return { status: 'INVALIDO', valor: null };
      }
      if (parsed === 0) return { status: 'ZERO', valor: 0 };
      if (parsed < 0) return { status: 'NEGATIVO', valor: parsed };
      return { status: 'POSITIVO', valor: parsed };
    }
    if (typeof raw === 'number') {
      if (Number.isNaN(raw) || !Number.isFinite(raw)) {
        return { status: 'INVALIDO', valor: null };
      }
      if (raw === 0) return { status: 'ZERO', valor: 0 };
      if (raw < 0) return { status: 'NEGATIVO', valor: raw };
      return { status: 'POSITIVO', valor: raw };
    }
    return { status: 'INVALIDO', valor: null };
  },

  /**
   * Restrição estrita de classe para o módulo Valuation (Seção 2):
   * Retorna exclusivamente registros cuja classe seja estritamente 'AÇÃO', sem modificar a Biblioteca.
   */
  filtrarAtivosValuation<T extends { classe?: unknown }>(biblioteca: T[]): T[] {
    if (!Array.isArray(biblioteca)) return [];
    return biblioteca.filter((a) => Boolean(a && typeof a === 'object' && a.classe === 'AÇÃO'));
  },

  validarAtivoParaValuation(ativo: unknown): { permitido: boolean; motivo?: string } {
    if (!ativo || typeof ativo !== 'object' || Array.isArray(ativo)) {
      return { permitido: false, motivo: 'Ativo inválido ou ausente.' };
    }
    const rawClasse = (ativo as any).classe;
    if (rawClasse === undefined || rawClasse === null || (typeof rawClasse === 'string' && rawClasse.trim() === '')) {
      return {
        permitido: false,
        motivo: 'Ativo sem classe definida (classe ausente ou vazia) não é elegível ao módulo Valuation de Ações (Graham e Bazin).'
      };
    }
    if (rawClasse !== 'AÇÃO') {
      return {
        permitido: false,
        motivo: `Ativo da classe "${String(rawClasse)}" não é elegível ao módulo Valuation de Ações (Graham e Bazin). Utilize a aba especializada correspondente.`
      };
    }
    return { permitido: true };
  },

  /**
   * Margem de Segurança padronizada (Seção 7):
   * Margem de Segurança (%) = ((Valor Estimado - Cotação Atual) / Valor Estimado) × 100
   */
  calcularMargemSeguranca(valorEstimadoRaw: unknown, cotacaoAtualRaw: unknown): MargemSegurancaResult {
    const est = this.analisarEntradaNumerica(valorEstimadoRaw);
    const cot = this.analisarEntradaNumerica(cotacaoAtualRaw);

    if (est.status !== 'POSITIVO' || est.valor === null || cot.status !== 'POSITIVO' || cot.valor === null) {
      return {
        margem: null,
        classificacao: 'inaplicavel',
        descricao: 'Cotação ou estimativa indisponível para cálculo de margem'
      };
    }

    const msRaw = ((est.valor - cot.valor) / est.valor) * 100;
    if (!Number.isFinite(msRaw)) {
      return {
        margem: null,
        classificacao: 'inaplicavel',
        descricao: 'Resultado numérico não finito'
      };
    }

    const margem = Math.abs(msRaw) < 1e-9 ? 0 : msRaw;
    if (margem > 0) {
      return {
        margem,
        classificacao: 'positiva',
        descricao: `+${margem.toFixed(2)}% (cotação abaixo da estimativa)`
      };
    }
    if (margem === 0) {
      return {
        margem: 0,
        classificacao: 'zero',
        descricao: '0.00% (cotação igual à estimativa)'
      };
    }
    return {
      margem,
      classificacao: 'negativa',
      descricao: `${margem.toFixed(2)}% (cotação acima da estimativa)`
    };
  },

  /**
   * Modelo de Benjamin Graham (Seção 4):
   * Graham Number = √(22,5 × LPA × VPA)
   * Regra estrita: LPA e VPA devem ser finitos e estritamente positivos (> 0).
   */
  calcularGraham(lpaRaw: unknown, vpaRaw: unknown, cotacaoRaw?: unknown): GrahamCalculationResult {
    const baseInaplicavel = (motivo: string): GrahamCalculationResult => ({
      precoJusto: null,
      estimativaGraham: null,
      margem: null,
      margemSeguranca: null,
      classificacaoMargem: 'inaplicavel',
      descricaoMargem: '',
      motivo,
      rotuloMetodologico: GRAHAM_ROTULO,
      fatorExplicacao: GRAHAM_FATOR_INFO,
      limitacoesMetodologicas: GRAHAM_LIMITACOES
    });

    const lpaInfo = this.analisarEntradaNumerica(lpaRaw);
    const vpaInfo = this.analisarEntradaNumerica(vpaRaw);

    if (lpaInfo.status === 'VAZIO' || vpaInfo.status === 'VAZIO') {
      return baseInaplicavel('Inaplicável: LPA e VPA devem ser informados para o cálculo do Graham Number.');
    }
    if (lpaInfo.status === 'INVALIDO' || vpaInfo.status === 'INVALIDO') {
      return baseInaplicavel('Inaplicável: LPA ou VPA contém valor inválido ou não finito.');
    }
    if (lpaInfo.status === 'ZERO') {
      return baseInaplicavel('Inaplicável: LPA igual a zero (lucro zero inviabiliza a estimativa pelo Graham Number).');
    }
    if (lpaInfo.status === 'NEGATIVO') {
      return baseInaplicavel('Inaplicável: LPA negativo (prejuízo contábil inviabiliza a estimativa pelo Graham Number).');
    }
    if (vpaInfo.status === 'ZERO') {
      return baseInaplicavel('Inaplicável: VPA igual a zero (patrimônio líquido zero inviabiliza a estimativa pelo Graham Number).');
    }
    if (vpaInfo.status === 'NEGATIVO') {
      return baseInaplicavel('Inaplicável: VPA negativo (patrimônio líquido negativo inviabiliza a estimativa pelo Graham Number).');
    }

    const lpa = lpaInfo.valor!;
    const vpa = vpaInfo.valor!;
    const produto = 22.5 * lpa * vpa;
    if (!Number.isFinite(produto) || produto <= 0) {
      return baseInaplicavel('Inaplicável: Valores extremos resultaram em produto não finito (overflow numérico).');
    }

    const precoJusto = Math.sqrt(produto);
    if (!Number.isFinite(precoJusto) || precoJusto <= 0) {
      return baseInaplicavel('Inaplicável: Resultado da raiz quadrada não finito.');
    }

    const ms = this.calcularMargemSeguranca(precoJusto, cotacaoRaw);

    return {
      precoJusto,
      estimativaGraham: precoJusto,
      margem: ms.margem,
      margemSeguranca: ms.margem,
      classificacaoMargem: ms.classificacao,
      descricaoMargem: ms.descricao,
      rotuloMetodologico: GRAHAM_ROTULO,
      fatorExplicacao: GRAHAM_FATOR_INFO,
      limitacoesMetodologicas: GRAHAM_LIMITACOES
    };
  },

  /**
   * Modelo de Décio Bazin (Seções 3 e 5):
   * Preço Teto = DPA (12M) / (Yield Alvo / 100)
   * Sem fallback silencioso para 6%. Diferencia vazio, zero e inválido.
   */
  calcularBazin(dpaRaw: unknown, yieldAlvoRaw: unknown, cotacaoRaw?: unknown): BazinCalculationResult {
    const dpaInfo = this.analisarEntradaNumerica(dpaRaw);
    const yieldInfo = this.analisarEntradaNumerica(yieldAlvoRaw);

    const mapDpaStatus = (st: typeof dpaInfo.status): BazinCalculationResult['dpaStatus'] => {
      if (st === 'POSITIVO') return 'VALIDO';
      return st;
    };

    const baseInaplicavel = (
      motivo: string,
      yieldStatus: BazinCalculationResult['yieldStatus'],
      premissaYield: number | null,
      premissaYieldTexto: string
    ): BazinCalculationResult => ({
      precoTeto: null,
      margem: null,
      margemSeguranca: null,
      classificacaoMargem: 'inaplicavel',
      descricaoMargem: '',
      yieldStatus,
      dpaStatus: mapDpaStatus(dpaInfo.status),
      premissaYield,
      premissaYieldTexto,
      motivo,
      limitacoesMetodologicas: BAZIN_LIMITACOES
    });

    // Validação prioritária e sem fallback silencioso do Yield Alvo
    if (yieldInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: Yield alvo não informado (campo vazio). Informe uma taxa positiva (> 0%).',
        'VAZIO',
        null,
        'Yield alvo não informado (vazio)'
      );
    }
    if (yieldInfo.status === 'INVALIDO' || yieldInfo.status === 'NEGATIVO') {
      return baseInaplicavel(
        'Inaplicável: Yield alvo inválido. Informe um valor numérico finito e estritamente positivo (> 0%).',
        'INVALIDO',
        null,
        'Yield alvo inválido'
      );
    }
    if (yieldInfo.status === 'ZERO') {
      return baseInaplicavel(
        'Inaplicável: Yield alvo igual a zero (0%). O método de Bazin exige taxa estritamente positiva (> 0%).',
        'ZERO',
        0,
        'Yield alvo igual a 0% (inválido)'
      );
    }

    const yieldVal = yieldInfo.valor!;
    const premissaTexto = `Premissa de Yield Alvo: ${yieldVal.toFixed(2)}% a.a.`;

    // Validação do DPA (proventos dos últimos 12 meses)
    if (dpaInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: DPA dos últimos 12 meses ausente ou não informado.',
        'VALIDO',
        yieldVal,
        premissaTexto
      );
    }
    if (dpaInfo.status === 'INVALIDO') {
      return baseInaplicavel(
        'Inaplicável: DPA contém valor inválido ou não finito.',
        'VALIDO',
        yieldVal,
        premissaTexto
      );
    }
    if (dpaInfo.status === 'ZERO') {
      return baseInaplicavel(
        'Inaplicável: Ativo sem proventos nos últimos 12 meses (DPA = 0).',
        'VALIDO',
        yieldVal,
        premissaTexto
      );
    }
    if (dpaInfo.status === 'NEGATIVO') {
      return baseInaplicavel(
        'Inaplicável: DPA negativo inválido (os proventos de 12M devem ser positivos).',
        'VALIDO',
        yieldVal,
        premissaTexto
      );
    }

    const dpaVal = dpaInfo.valor!;
    const yieldDecimal = yieldVal / 100;
    if (!Number.isFinite(yieldDecimal) || yieldDecimal <= 0) {
      return baseInaplicavel(
        'Inaplicável: Taxa decimal do Yield Alvo inválida.',
        'INVALIDO',
         null,
        'Yield alvo inválido'
      );
    }

    const precoTeto = dpaVal / yieldDecimal;
    if (!Number.isFinite(precoTeto) || precoTeto <= 0) {
      return baseInaplicavel(
        'Inaplicável: Resultado do Preço Teto não finito (overflow numérico).',
        'VALIDO',
        yieldVal,
        premissaTexto
      );
    }

    const ms = this.calcularMargemSeguranca(precoTeto, cotacaoRaw);

    return {
      precoTeto,
      margem: ms.margem,
      margemSeguranca: ms.margem,
      classificacaoMargem: ms.classificacao,
      descricaoMargem: ms.descricao,
      yieldStatus: 'VALIDO',
      dpaStatus: 'VALIDO',
      premissaYield: yieldVal,
      premissaYieldTexto: premissaTexto,
      limitacoesMetodologicas: BAZIN_LIMITACOES
    };
  },

  /**
   * Múltiplos e indicadores (Seção 6):
   * - P/L: positivo quando preço > 0 e LPA > 0; "N/M — prejuízo" quando LPA < 0; "N/M — lucro zero ou dado indisponível" quando LPA = 0 ou ausente.
   * - P/VP: positivo quando preço > 0 e VPA > 0; "N/M — patrimônio líquido negativo" quando VPA < 0; "N/M — patrimônio líquido zero ou dado indisponível" quando VPA = 0 ou ausente.
   * - DY: somente com preço > 0 e DPA > 0; diferencia ausência de proventos de dados insuficientes.
   */
  calcularIndicadores(precoRaw: unknown, lpaRaw: unknown, vpaRaw: unknown, dpaRaw: unknown): IndicadoresCalculationResult {
    const pInfo = this.analisarEntradaNumerica(precoRaw);
    const lInfo = this.analisarEntradaNumerica(lpaRaw);
    const vInfo = this.analisarEntradaNumerica(vpaRaw);
    const dInfo = this.analisarEntradaNumerica(dpaRaw);

    const precoPositivo = pInfo.status === 'POSITIVO' && pInfo.valor !== null ? pInfo.valor : null;

    // 1. P/L
    let pl: number | null = null;
    let plTexto = 'N/M — lucro zero ou dado indisponível';
    let plStatus: IndicadoresCalculationResult['plStatus'] = 'LUCRO_ZERO_OU_INDISPONIVEL';

    if (lInfo.status === 'NEGATIVO') {
      pl = null;
      plTexto = 'N/M — prejuízo';
      plStatus = 'PREJUIZO';
    } else if (lInfo.status === 'ZERO' || lInfo.status === 'VAZIO' || lInfo.status === 'INVALIDO') {
      pl = null;
      plTexto = 'N/M — lucro zero ou dado indisponível';
      plStatus = 'LUCRO_ZERO_OU_INDISPONIVEL';
    } else if (lInfo.status === 'POSITIVO' && lInfo.valor !== null) {
      if (precoPositivo !== null) {
        const rawPl = precoPositivo / lInfo.valor;
        if (Number.isFinite(rawPl) && rawPl > 0 && rawPl < 1e9) {
          pl = rawPl;
          plTexto = `${rawPl.toFixed(2)}x`;
          plStatus = 'CALCULADO';
        } else {
          pl = null;
          plTexto = 'N/M — lucro zero ou dado indisponível';
          plStatus = 'LUCRO_ZERO_OU_INDISPONIVEL';
        }
      } else {
        pl = null;
        plTexto = 'N/M — cotação indisponível';
        plStatus = 'COTACAO_INDISPONIVEL';
      }
    }

    // 2. P/VP
    let pvp: number | null = null;
    let pvpTexto = 'N/M — patrimônio líquido zero ou dado indisponível';
    let pvpStatus: IndicadoresCalculationResult['pvpStatus'] = 'PATRIMONIO_ZERO_OU_INDISPONIVEL';

    if (vInfo.status === 'NEGATIVO') {
      pvp = null;
      pvpTexto = 'N/M — patrimônio líquido negativo';
      pvpStatus = 'PATRIMONIO_NEGATIVO';
    } else if (vInfo.status === 'ZERO' || vInfo.status === 'VAZIO' || vInfo.status === 'INVALIDO') {
      pvp = null;
      pvpTexto = 'N/M — patrimônio líquido zero ou dado indisponível';
      pvpStatus = 'PATRIMONIO_ZERO_OU_INDISPONIVEL';
    } else if (vInfo.status === 'POSITIVO' && vInfo.valor !== null) {
      if (precoPositivo !== null) {
        const rawPvp = precoPositivo / vInfo.valor;
        if (Number.isFinite(rawPvp) && rawPvp > 0 && rawPvp < 1e9) {
          pvp = rawPvp;
          pvpTexto = `${rawPvp.toFixed(2)}x`;
          pvpStatus = 'CALCULADO';
        } else {
          pvp = null;
          pvpTexto = 'N/M — patrimônio líquido zero ou dado indisponível';
          pvpStatus = 'PATRIMONIO_ZERO_OU_INDISPONIVEL';
        }
      } else {
        pvp = null;
        pvpTexto = 'N/M — cotação indisponível';
        pvpStatus = 'COTACAO_INDISPONIVEL';
      }
    }

    // 3. Dividend Yield (DY)
    let dy: number | null = null;
    let dyTexto = 'Dados insuficientes — DPA ausente';
    let dyStatus: IndicadoresCalculationResult['dyStatus'] = 'DADO_INDISPONIVEL';

    if (dInfo.status === 'VAZIO' || dInfo.status === 'INVALIDO') {
      dy = null;
      dyTexto = 'Dados insuficientes — DPA ausente';
      dyStatus = 'DADO_INDISPONIVEL';
    } else if (dInfo.status === 'ZERO' || dInfo.status === 'NEGATIVO') {
      dy = null;
      dyTexto = 'Sem proventos (DPA ≤ 0)';
      dyStatus = 'SEM_PROVENTOS';
    } else if (dInfo.status === 'POSITIVO' && dInfo.valor !== null) {
      if (precoPositivo !== null) {
        const rawDy = (dInfo.valor / precoPositivo) * 100;
        if (Number.isFinite(rawDy) && rawDy > 0 && rawDy < 1e9) {
          dy = rawDy;
          dyTexto = `${rawDy.toFixed(2)}%`;
          dyStatus = 'CALCULADO';
        } else {
          dy = null;
          dyTexto = 'Dados insuficientes';
          dyStatus = 'DADO_INDISPONIVEL';
        }
      } else {
        dy = null;
        dyTexto = 'Dados insuficientes — cotação ausente';
        dyStatus = 'COTACAO_INDISPONIVEL';
      }
    }

    return {
      dy,
      pl,
      pvp,
      dyTexto,
      plTexto,
      pvpTexto,
      dyStatus,
      plStatus,
      pvpStatus
    };
  },

  /**
   * Fluxo de Caixa Descontado — DCF (CC03.3, item médio 15):
   * Valor da empresa = soma dos fluxos de caixa livre projetados
   * descontados + valor presente do valor terminal de Gordon.
   * - FCL_t = FCL_base × (1 + g)^t, para t = 1..n
   * - Valor terminal (Gordon) = FCL_{n+1} / (r − g_perp), com
   *   FCL_{n+1} = FCL_n × (1 + g_perp)
   * - Valor do equity = valor da empresa − dívida líquida
   * - Valor por ação = valor do equity / quantidade de ações
   * TODAS as premissas são explícitas e editáveis pelo usuário; não há
   * nenhum default escondido. O FCL base é informado pelo usuário (a
   * partir da DFC) porque o extrator DFP atual não extrai FCO (conta
   * 6.01) nem CAPEX (casamento de contas 6.02 varia entre empresas) —
   * extrair sem validar seria fingir precisão. Sem FCL base positivo,
   * sem taxa válida ou sem crescimento na perpetuidade menor que a taxa
   * de desconto, o modelo é inaplicável com motivo explícito.
   */
  calcularDcf(premissas: DcfPremissas | null | undefined): DcfCalculationResult {
    const baseInaplicavel = (motivo: string, premissasTexto: string): DcfCalculationResult => ({
      valorPorAcao: null,
      valorPresenteFluxos: null,
      valorTerminal: null,
      valorPresenteValorTerminal: null,
      valorEmpresa: null,
      valorEquity: null,
      margemSeguranca: null,
      classificacaoMargem: 'inaplicavel',
      descricaoMargem: '',
      motivo,
      premissasTexto,
      limitacoesMetodologicas: DCF_LIMITACOES
    });

    if (!premissas || typeof premissas !== 'object') {
      return baseInaplicavel(
        'Inaplicável: premissas do DCF não informadas. Informe o fluxo de caixa livre base, a taxa de desconto, os crescimentos e os anos de projeção.',
        'Premissas do DCF não informadas.'
      );
    }

    const fclInfo = this.analisarEntradaNumerica(premissas.fluxoCaixaLivreBase);
    const taxaInfo = this.analisarEntradaNumerica(premissas.taxaDesconto);
    const crescInfo = this.analisarEntradaNumerica(premissas.crescimentoFluxoCaixa);
    const perpInfo = this.analisarEntradaNumerica(premissas.crescimentoPerpetuidade);
    const anosInfo = this.analisarEntradaNumerica(premissas.anosProjecao);
    const dividaInfo = this.analisarEntradaNumerica(premissas.dividaLiquida);
    const acoesInfo = this.analisarEntradaNumerica(premissas.quantidadeAcoes);

    if (fclInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: fluxo de caixa livre base não informado. Informe o FCL do último exercício (em R$, total da companhia), obtido na DFC.',
        'FCL base não informado.'
      );
    }
    if (fclInfo.status === 'INVALIDO' || fclInfo.status === 'ZERO' || fclInfo.status === 'NEGATIVO') {
      return baseInaplicavel(
        'Inaplicável: fluxo de caixa livre base deve ser um valor positivo em R$ (FCL ≤ 0 inviabiliza o DCF).',
        'FCL base inválido.'
      );
    }
    if (taxaInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: taxa de desconto não informada. Informe a taxa em % a.a. (ex.: 10 = 10% a.a.).',
        'Taxa de desconto não informada.'
      );
    }
    if (taxaInfo.status !== 'POSITIVO') {
      return baseInaplicavel(
        'Inaplicável: taxa de desconto deve ser um valor entre 0% e 100% a.a.',
        'Taxa de desconto inválida.'
      );
    }
    const taxa = taxaInfo.valor! / 100;
    if (!(taxa > 0) || taxa >= 1) {
      return baseInaplicavel(
        'Inaplicável: taxa de desconto deve ser maior que 0% e menor que 100% a.a.',
        'Taxa de desconto inválida.'
      );
    }
    if (crescInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: crescimento do fluxo de caixa não informado. Informe o crescimento anual em % a.a. (ex.: 5 = 5% a.a.).',
        'Crescimento do FCL não informado.'
      );
    }
    if (crescInfo.status === 'INVALIDO' || crescInfo.valor === null || crescInfo.valor <= -100 || crescInfo.valor >= 100) {
      return baseInaplicavel(
        'Inaplicável: crescimento do fluxo de caixa deve estar entre -100% e 100% a.a.',
        'Crescimento do FCL inválido.'
      );
    }
    const crescimento = crescInfo.valor / 100;
    if (crescimento >= taxa) {
      return baseInaplicavel(
        'Inaplicável: o crescimento do fluxo de caixa deve ser menor que a taxa de desconto (caso contrário o valor presente diverge).',
        'Crescimento do FCL maior ou igual à taxa de desconto.'
      );
    }
    if (perpInfo.status === 'VAZIO') {
      return baseInaplicavel(
        'Inaplicável: crescimento na perpetuidade não informado. Informe o crescimento em % a.a. (ex.: 3 = 3% a.a.).',
        'Crescimento na perpetuidade não informado.'
      );
    }
    if (perpInfo.status === 'INVALIDO' || perpInfo.valor === null || perpInfo.valor <= -100 || perpInfo.valor >= 100) {
      return baseInaplicavel(
        'Inaplicável: crescimento na perpetuidade deve estar entre -100% e 100% a.a.',
        'Crescimento na perpetuidade inválido.'
      );
    }
    const perpetuidade = perpInfo.valor / 100;
    if (perpetuidade >= taxa) {
      return baseInaplicavel(
        'Inaplicável: o crescimento na perpetuidade deve ser menor que a taxa de desconto (caso contrário o valor terminal de Gordon diverge).',
        'Crescimento na perpetuidade maior ou igual à taxa de desconto.'
      );
    }
    if (anosInfo.status !== 'POSITIVO' || anosInfo.valor === null || !Number.isInteger(anosInfo.valor) || anosInfo.valor < 1 || anosInfo.valor > 30) {
      return baseInaplicavel(
        'Inaplicável: anos de projeção devem ser um número inteiro entre 1 e 30.',
        'Anos de projeção inválidos.'
      );
    }
    const anos = anosInfo.valor;
    if (dividaInfo.status === 'INVALIDO') {
      return baseInaplicavel(
        'Inaplicável: dívida líquida inválida. Informe um valor em R$ (pode ser negativa quando há caixa líquido) ou deixe em branco.',
        'Dívida líquida inválida.'
      );
    }
    // Dívida líquida vazia = R$ 0,00 — default VISÍVEL, explicitado no
    // texto de premissas do resultado (nunca escondido).
    const dividaLiquida = dividaInfo.valor ?? 0;
    const dividaInformada = dividaInfo.status !== 'VAZIO';

    const fclBase = fclInfo.valor!;
    let valorPresenteFluxos = 0;
    let fclAnoN = fclBase;
    for (let t = 1; t <= anos; t++) {
      const fclAno = fclBase * Math.pow(1 + crescimento, t);
      fclAnoN = fclAno;
      valorPresenteFluxos += fclAno / Math.pow(1 + taxa, t);
    }
    const fclAnoNmais1 = fclAnoN * (1 + perpetuidade);
    const valorTerminal = fclAnoNmais1 / (taxa - perpetuidade);
    const valorPresenteValorTerminal = valorTerminal / Math.pow(1 + taxa, anos);
    const valorEmpresa = valorPresenteFluxos + valorPresenteValorTerminal;
    const valorEquity = valorEmpresa - dividaLiquida;

    if (
      ![valorPresenteFluxos, valorTerminal, valorPresenteValorTerminal, valorEmpresa, valorEquity].every(
        (v) => Number.isFinite(v)
      )
    ) {
      return baseInaplicavel(
        'Inaplicável: resultado do DCF não finito (overflow numérico). Revise as premissas.',
        'Resultado não finito.'
      );
    }

    const premissasTexto =
      `FCL base R$ ${fclBase.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ` +
      `taxa ${taxaInfo.valor!.toFixed(2)}% a.a. · crescimento ${crescInfo.valor!.toFixed(2)}% a.a. por ${anos} ano(s) · ` +
      `perpetuidade ${perpInfo.valor!.toFixed(2)}% a.a. · dívida líquida R$ ${dividaLiquida.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` +
      (dividaInformada ? '' : ' (não informada, considerada R$ 0,00)') +
      `.`;

    if (acoesInfo.status === 'VAZIO') {
      return {
        valorPorAcao: null,
        valorPresenteFluxos,
        valorTerminal,
        valorPresenteValorTerminal,
        valorEmpresa,
        valorEquity,
        margemSeguranca: null,
        classificacaoMargem: 'inaplicavel',
        descricaoMargem: '',
        motivo:
          'Valor por ação não calculado: informe a quantidade total de ações em circulação. O valor da empresa e o valor do equity acima já estão calculados.',
        premissasTexto,
        limitacoesMetodologicas: DCF_LIMITACOES
      };
    }
    if (acoesInfo.status !== 'POSITIVO' || acoesInfo.valor === null || acoesInfo.valor <= 0) {
      return baseInaplicavel(
        'Inaplicável: quantidade de ações deve ser um número positivo.',
        premissasTexto
      );
    }
    const valorPorAcao = valorEquity / acoesInfo.valor;
    if (!Number.isFinite(valorPorAcao)) {
      return baseInaplicavel(
        'Inaplicável: valor por ação não finito (overflow numérico). Revise as premissas.',
        premissasTexto
      );
    }

    const ms = this.calcularMargemSeguranca(valorPorAcao, premissas.cotacao);
    return {
      valorPorAcao,
      valorPresenteFluxos,
      valorTerminal,
      valorPresenteValorTerminal,
      valorEmpresa,
      valorEquity,
      margemSeguranca: ms.margem,
      classificacaoMargem: ms.classificacao,
      descricaoMargem: ms.descricao,
      premissasTexto,
      limitacoesMetodologicas: DCF_LIMITACOES
    };
  },

  /**
   * Diagnóstico fundamentalista independente e informativo (Seção 8):
   * Avalia cada modelo separadamente sem recomendações de compra/venda e sem diagnóstico positivo automático.
   */
  avaliarValuation(
    precoRaw: unknown,
    lpaRaw: unknown,
    vpaRaw: unknown,
    dpaRaw: unknown,
    yieldAlvoRaw?: unknown,
    /** CC03.3 — item médio 15: premissas do DCF (opcional; sem elas, dcf é null). */
    dcfPremissasRaw?: DcfPremissas | null
  ): ValuationResult {
    const pInfo = this.analisarEntradaNumerica(precoRaw);
    const lInfo = this.analisarEntradaNumerica(lpaRaw);
    const vInfo = this.analisarEntradaNumerica(vpaRaw);
    const dInfo = this.analisarEntradaNumerica(dpaRaw);

    const resGraham = this.calcularGraham(lpaRaw, vpaRaw, precoRaw);
    const resBazin = this.calcularBazin(dpaRaw, yieldAlvoRaw, precoRaw);
    const ind = this.calcularIndicadores(precoRaw, lpaRaw, vpaRaw, dpaRaw);
    const resDcf = this.calcularDcf(dcfPremissasRaw);

    let cenario: DiagnosticoCenario = 'NENHUM_APLICAVEL';
    let diagTipo: ValuationResult['diagnostico']['tipo'] = 'neutro';
    let diagMensagem = '';

    const todosVazios =
      pInfo.status === 'VAZIO' &&
      lInfo.status === 'VAZIO' &&
      vInfo.status === 'VAZIO' &&
      dInfo.status === 'VAZIO';

    if (todosVazios) {
      cenario = 'DADOS_INCOMPLETOS';
      diagTipo = 'neutro';
      diagMensagem = `Dados incompletos: selecione uma AÇÃO da Biblioteca ou preencha os parâmetros fundamentalistas para processar a avaliação. ${DIAGNOSTICO_LIMITACOES}`;
    } else if (pInfo.status !== 'POSITIVO' || pInfo.valor === null) {
      cenario = 'COTACAO_AUSENTE_OU_INVALIDA';
      diagTipo = 'aviso';
      const partesModelos: string[] = [];
      if (resGraham.precoJusto !== null) {
        partesModelos.push(`Estimativa Graham Number calculada em R$ ${resGraham.precoJusto.toFixed(2)}`);
      } else {
        partesModelos.push(`Graham inaplicável (${resGraham.motivo})`);
      }
      if (resBazin.precoTeto !== null) {
        partesModelos.push(`Preço Teto Bazin calculado em R$ ${resBazin.precoTeto.toFixed(2)} (${resBazin.premissaYieldTexto})`);
      } else {
        partesModelos.push(`Bazin inaplicável (${resBazin.motivo})`);
      }
      diagMensagem = `Cotação atual ausente ou inválida: informe um preço positivo (> R$ 0,00) para apurar margens de segurança e múltiplos. Modelos: ${partesModelos.join(' | ')}. ${DIAGNOSTICO_LIMITACOES}`;
    } else if (resGraham.precoJusto !== null && resBazin.precoTeto !== null) {
      cenario = 'AMBOS_APLICAVEIS';
      diagTipo = 'info';
      diagMensagem =
        `Ambos os métodos aplicáveis para a cotação de R$ ${pInfo.valor.toFixed(2)}: ` +
        `[Graham Number] Estimativa de R$ ${resGraham.precoJusto.toFixed(2)} — Margem: ${resGraham.descricaoMargem}. ` +
        `[Modelo Bazin] Preço Teto de R$ ${resBazin.precoTeto.toFixed(2)} (${resBazin.premissaYieldTexto}) — Margem: ${resBazin.descricaoMargem}. ` +
        `Nota: mesmo quando a cotação encontra-se abaixo de uma ou de ambas as estimativas, não há diagnóstico positivo automático. ${DIAGNOSTICO_LIMITACOES}`;
    } else if (resGraham.precoJusto !== null && resBazin.precoTeto === null) {
      cenario = 'SOMENTE_GRAHAM';
      diagTipo = 'info';
      diagMensagem =
        `Somente o modelo de Graham é aplicável para a cotação de R$ ${pInfo.valor.toFixed(2)}: ` +
        `[Graham Number] Estimativa de R$ ${resGraham.precoJusto.toFixed(2)} — Margem: ${resGraham.descricaoMargem}. ` +
        `[Modelo Bazin] Não calculado (${resBazin.motivo}). ${DIAGNOSTICO_LIMITACOES}`;
    } else if (resGraham.precoJusto === null && resBazin.precoTeto !== null) {
      cenario = 'SOMENTE_BAZIN';
      diagTipo = 'info';
      diagMensagem =
        `Somente o modelo de Bazin é aplicável para a cotação de R$ ${pInfo.valor.toFixed(2)}: ` +
        `[Modelo Bazin] Preço Teto de R$ ${resBazin.precoTeto.toFixed(2)} (${resBazin.premissaYieldTexto}) — Margem: ${resBazin.descricaoMargem}. ` +
        `[Graham Number] Não calculado (${resGraham.motivo}). ${DIAGNOSTICO_LIMITACOES}`;
    } else {
      cenario = 'NENHUM_APLICAVEL';
      diagTipo = 'aviso';
      diagMensagem =
        `Nenhum dos métodos pôde ser calculado para a cotação de R$ ${pInfo.valor.toFixed(2)}: ` +
        `[Graham Number] ${resGraham.motivo} ` +
        `[Modelo Bazin] ${resBazin.motivo} ${DIAGNOSTICO_LIMITACOES}`;
    }

    return {
      graham: resGraham.precoJusto,
      grahamInaplicavelMotivo: resGraham.motivo,
      margemSegurancaGraham: resGraham.margemSeguranca,
      classificacaoMargemGraham: resGraham.classificacaoMargem,
      descricaoMargemGraham: resGraham.descricaoMargem,
      rotuloGraham: resGraham.rotuloMetodologico,
      fatorGrahamExplicacao: resGraham.fatorExplicacao,
      limitacoesGraham: resGraham.limitacoesMetodologicas,
      bazin: resBazin.precoTeto,
      bazinInaplicavelMotivo: resBazin.motivo,
      margemSegurancaBazin: resBazin.margemSeguranca,
      classificacaoMargemBazin: resBazin.classificacaoMargem,
      descricaoMargemBazin: resBazin.descricaoMargem,
      yieldStatusBazin: resBazin.yieldStatus,
      premissaYieldBazin: resBazin.premissaYield,
      premissaYieldBazinTexto: resBazin.premissaYieldTexto,
      limitacoesBazin: resBazin.limitacoesMetodologicas,
      dy: ind.dy,
      pl: ind.pl,
      pvp: ind.pvp,
      dyTexto: ind.dyTexto,
      plTexto: ind.plTexto,
      pvpTexto: ind.pvpTexto,
      dyStatus: ind.dyStatus,
      plStatus: ind.plStatus,
      pvpStatus: ind.pvpStatus,
      dcf: resDcf,
      diagnostico: {
        cenario,
        tipo: diagTipo,
        mensagem: diagMensagem,
        limitacoes: DIAGNOSTICO_LIMITACOES
      }
    };
  },

  /**
   * Cálculo de Juros Compostos com convenção explícita de aportes mensais
   * CC01.1.1-G:
   * - Não substitui entradas inválidas por parâmetros padrão silenciosos.
   * - Taxa negativa tratada matematicamente (depreciação de capital).
   * - Limites máximos estritos: prazo <= 50 anos (600 meses).
   * - Prevenção absoluta de NaN e Infinity via Number.isFinite().
   */
  calcularJurosCompostos(
    inicialRaw: unknown,
    aporteRaw: unknown,
    taxaAnualRaw: unknown,
    anosRaw: unknown,
    aporteNoInicio = false
  ): SimuladorResult {
    const validacao = validarParametrosSimulador(inicialRaw, aporteRaw, taxaAnualRaw, anosRaw);
    if (!validacao.valido) {
      const primeiroErro = Object.values(validacao.erros)[0] || 'Parâmetros inválidos para o simulador.';
      return {
        valido: false,
        erro: primeiroErro,
        labels: [],
        dadosPatrimonio: [],
        dadosInvestido: [],
        patrimonioFinal: 0,
        totalAportado: 0,
        rendimentos: 0,
        taxaMensalEfetiva: 0
      };
    }

    const inicial = parseStrictNumber(inicialRaw, false)!;
    const aporte = parseStrictNumber(aporteRaw, false)!;
    const taxaAnual = parseStrictNumber(taxaAnualRaw, true)!;
    const anos = parseStrictInteger(anosRaw)!;

    const taxaDecimal = taxaAnual / 100;
    // Se taxaAnual = -10%, 1 + taxaDecimal = 0.90 > 0
    if (1 + taxaDecimal <= 0) {
      return {
        valido: false,
        erro: 'Taxa anual excessivamente negativa (perda superior a 100% inviabiliza projeção geométrica).',
        labels: [],
        dadosPatrimonio: [],
        dadosInvestido: [],
        patrimonioFinal: 0,
        totalAportado: 0,
        rendimentos: 0,
        taxaMensalEfetiva: 0
      };
    }

    const taxaMensal = Math.pow(1 + taxaDecimal, 1 / 12) - 1;
    if (!Number.isFinite(taxaMensal)) {
      return {
        valido: false,
        erro: 'Taxa mensal efetiva não finita.',
        labels: [],
        dadosPatrimonio: [],
        dadosInvestido: [],
        patrimonioFinal: 0,
        totalAportado: 0,
        rendimentos: 0,
        taxaMensalEfetiva: 0
      };
    }

    const meses = anos * 12;

    const labels: string[] = [];
    const dadosPatrimonio: number[] = [];
    const dadosInvestido: number[] = [];

    let patrimonio = inicial;
    let totalAportado = inicial;

    labels.push('Início');
    dadosPatrimonio.push(Math.round(patrimonio * 100) / 100);
    dadosInvestido.push(Math.round(totalAportado * 100) / 100);

    for (let m = 1; m <= meses; m++) {
      if (aporteNoInicio) {
        patrimonio += aporte;
        totalAportado += aporte;
        patrimonio *= (1 + taxaMensal);
      } else {
        patrimonio *= (1 + taxaMensal);
        patrimonio += aporte;
        totalAportado += aporte;
      }

      if (!Number.isFinite(patrimonio) || !Number.isFinite(totalAportado)) {
        return {
          valido: false,
          erro: 'Cálculo excedeu os limites numéricos computáveis (overflow). Reduza o prazo ou os valores.',
          labels: [],
          dadosPatrimonio: [],
          dadosInvestido: [],
          patrimonioFinal: 0,
          totalAportado: 0,
          rendimentos: 0,
          taxaMensalEfetiva: 0
        };
      }

      if (m % 12 === 0 || m === meses) {
        const anoAtual = m / 12;
        labels.push(`Ano ${anoAtual % 1 === 0 ? anoAtual : anoAtual.toFixed(1)}`);
        dadosPatrimonio.push(Math.round(patrimonio * 100) / 100);
        dadosInvestido.push(Math.round(totalAportado * 100) / 100);
      }
    }

    const rendimentos = patrimonio - totalAportado;

    return {
      valido: true,
      labels,
      dadosPatrimonio,
      dadosInvestido,
      patrimonioFinal: Math.round(patrimonio * 100) / 100,
      totalAportado: Math.round(totalAportado * 100) / 100,
      rendimentos: Math.round(rendimentos * 100) / 100,
      taxaMensalEfetiva: taxaMensal * 100
    };
  },

  /**
   * Retorno real anual (Fisher) e patrimônio final em valores de hoje.
   * Recomendações finais — dá uso ao campo de inflação do simulador sem tocar
   * em `calcularJurosCompostos`: o simulador continua nominal; o retorno real
   * é apenas uma leitura descontada da inflação, exibida ao lado do resultado.
   * Fórmula: taxaReal = ((1 + nominal) / (1 + inflação) − 1) × 100.
   * Retorna null quando a inflação é inválida (não numérica, < 0% ou ≥ 100%
   * ao ano) — nesse caso a interface não exibe o bloco real, sem inventar número.
   */
  calcularRetornoRealAnual(
    taxaNominalAnualRaw: unknown,
    inflacaoAnualRaw: unknown,
    patrimonioFinalNominal?: number,
    anosRaw?: unknown
  ): { valido: boolean; taxaRealAnual: number | null; patrimonioFinalReal: number | null; motivo?: string } {
    const nominal = parseStrictNumber(taxaNominalAnualRaw, true);
    const inflacao = parseStrictNumber(inflacaoAnualRaw, true);
    if (nominal === null || nominal === undefined) {
      return { valido: false, taxaRealAnual: null, patrimonioFinalReal: null, motivo: 'Taxa nominal inválida.' };
    }
    if (inflacao === null || inflacao === undefined || inflacao < 0 || inflacao >= 100) {
      return { valido: false, taxaRealAnual: null, patrimonioFinalReal: null, motivo: 'Inflação esperada inválida (use de 0% a menos de 100% ao ano).' };
    }
    const taxaRealAnual = ((1 + nominal / 100) / (1 + inflacao / 100) - 1) * 100;
    if (!Number.isFinite(taxaRealAnual)) {
      return { valido: false, taxaRealAnual: null, patrimonioFinalReal: null, motivo: 'Retorno real não finito.' };
    }
    let patrimonioFinalReal: number | null = null;
    if (patrimonioFinalNominal !== undefined && patrimonioFinalNominal !== null && anosRaw !== undefined) {
      const anos = parseStrictInteger(anosRaw);
      if (anos !== null && anos !== undefined && anos >= 0) {
        patrimonioFinalReal = Math.round((patrimonioFinalNominal / Math.pow(1 + inflacao / 100, anos)) * 100) / 100;
      }
    }
    return { valido: true, taxaRealAnual: Math.round(taxaRealAnual * 100) / 100, patrimonioFinalReal };
  },

  /**
   * =========================================================================
   * CHECKPOINT CC02: CÁLCULOS ESTRUTURADOS DE INDICADORES POR CLASSE (Seção 4)
   * =========================================================================
   */

  /**
   * Ficha de AÇÕES: ROE, Margem Líquida, P/L, P/VP, Dividend Yield, Dívida Líquida / EBITDA
   */
  calcularIndicadoresAcao(dados: DadosAcao, cotacao: number, dataReferencia = ''): IndicadorFinanceiro[] {
    const indicadores: IndicadorFinanceiro[] = [];
    const dataRefFormatada = dataReferencia && dataReferencia.trim() !== '' ? dataReferencia : 'Não informada';

    // 1. ROE (%)
    if (dados.lucroLiquido !== null && dados.lucroLiquido !== undefined &&
        dados.patrimonioLiquido !== null && dados.patrimonioLiquido !== undefined) {
      if (dados.patrimonioLiquido <= 0) {
        indicadores.push({
          nome: 'ROE',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(Lucro Líquido / Patrimônio Líquido) × 100',
          dadosUtilizados: `Lucro Líquido: R$ ${dados.lucroLiquido.toFixed(2)}, PL: R$ ${dados.patrimonioLiquido.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'Patrimônio Líquido nulo ou negativo invalida o cálculo do ROE contábil.'
        });
      } else {
        const roe = (dados.lucroLiquido / dados.patrimonioLiquido) * 100;
        indicadores.push({
          nome: 'ROE',
          resultado: Number(roe.toFixed(2)),
          resultadoFormatado: `${roe.toFixed(2)}%`,
          unidade: '%',
          formula: '(Lucro Líquido / Patrimônio Líquido) × 100',
          dadosUtilizados: `Lucro Líquido: R$ ${dados.lucroLiquido.toFixed(2)}, PL: R$ ${dados.patrimonioLiquido.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'ROE',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: '(Lucro Líquido / Patrimônio Líquido) × 100',
        dadosUtilizados: 'Dados contábeis não informados',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE',
        mensagem: 'Requer Lucro Líquido e Patrimônio Líquido informados.'
      });
    }

    // 2. Margem Líquida (%)
    if (dados.lucroLiquido !== null && dados.lucroLiquido !== undefined &&
        dados.receitaLiquida !== null && dados.receitaLiquida !== undefined) {
      if (dados.receitaLiquida <= 0) {
        indicadores.push({
          nome: 'Margem Líquida',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(Lucro Líquido / Receita Líquida) × 100',
          dadosUtilizados: `Lucro Líquido: R$ ${dados.lucroLiquido.toFixed(2)}, Receita: R$ ${dados.receitaLiquida.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'Receita Líquida menor ou igual a zero impede o cálculo de margem percentual.'
        });
      } else {
        const margem = (dados.lucroLiquido / dados.receitaLiquida) * 100;
        indicadores.push({
          nome: 'Margem Líquida',
          resultado: Number(margem.toFixed(2)),
          resultadoFormatado: `${margem.toFixed(2)}%`,
          unidade: '%',
          formula: '(Lucro Líquido / Receita Líquida) × 100',
          dadosUtilizados: `Lucro Líquido: R$ ${dados.lucroLiquido.toFixed(2)}, Receita: R$ ${dados.receitaLiquida.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Margem Líquida',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: '(Lucro Líquido / Receita Líquida) × 100',
        dadosUtilizados: 'Dados não informados',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE',
        mensagem: 'Requer Lucro Líquido e Receita Líquida informados.'
      });
    }

    // 3. P/L
    if (cotacao > 0 && dados.lpa !== 0 && dados.lpa !== null && dados.lpa !== undefined) {
      if (dados.lpa < 0) {
        indicadores.push({
          nome: 'P/L',
          resultado: null,
          resultadoFormatado: 'Prejuízo',
          unidade: 'x',
          formula: 'Cotação / LPA',
          dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, LPA: R$ ${dados.lpa.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'LPA negativo (empresa em prejuízo contábil no período).'
        });
      } else {
        const pl = cotacao / dados.lpa;
        indicadores.push({
          nome: 'P/L',
          resultado: Number(pl.toFixed(2)),
          resultadoFormatado: `${pl.toFixed(2)}x`,
          unidade: 'x',
          formula: 'Cotação / LPA',
          dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, LPA: R$ ${dados.lpa.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else if (dados.lpa === 0) {
      indicadores.push({
        nome: 'P/L',
        resultado: null,
        resultadoFormatado: 'Indefinido',
        unidade: 'x',
        formula: 'Cotação / LPA',
        dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, LPA: R$ 0,00`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INVALIDO',
        mensagem: 'LPA zero: divisão por zero não permitida.'
      });
    } else {
      indicadores.push({
        nome: 'P/L',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / LPA',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 4. P/VP
    if (cotacao > 0 && dados.vpa !== null && dados.vpa !== undefined) {
      if (dados.vpa <= 0) {
        indicadores.push({
          nome: 'P/VP',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: 'x',
          formula: 'Cotação / VPA',
          dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VPA: R$ ${dados.vpa.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'VPA nulo ou negativo invalida o múltiplo P/VP.'
        });
      } else {
        const pvp = cotacao / dados.vpa;
        indicadores.push({
          nome: 'P/VP',
          resultado: Number(pvp.toFixed(2)),
          resultadoFormatado: `${pvp.toFixed(2)}x`,
          unidade: 'x',
          formula: 'Cotação / VPA',
          dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VPA: R$ ${dados.vpa.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / VPA',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 5. Dividend Yield
    if (cotacao > 0 && dados.dpa !== null && dados.dpa !== undefined && dados.dpa >= 0) {
      const dy = (dados.dpa / cotacao) * 100;
      indicadores.push({
        nome: 'Dividend Yield',
        resultado: Number(dy.toFixed(2)),
        resultadoFormatado: `${dy.toFixed(2)}%`,
        unidade: '%',
        formula: '(DPA 12M / Cotação) × 100',
        dadosUtilizados: `DPA: R$ ${dados.dpa.toFixed(2)}, Cotação: R$ ${cotacao.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else {
      indicadores.push({
        nome: 'Dividend Yield',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: '(DPA 12M / Cotação) × 100',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 6. Dívida Líquida / EBITDA
    if (dados.dividaLiquida !== null && dados.dividaLiquida !== undefined &&
        dados.ebitda !== null && dados.ebitda !== undefined) {
      if (dados.ebitda <= 0) {
        indicadores.push({
          nome: 'Dívida Líquida / EBITDA',
          resultado: null,
          resultadoFormatado: 'EBITDA ≤ 0',
          unidade: 'x',
          formula: 'Dívida Líquida / EBITDA',
          dadosUtilizados: `DL: R$ ${dados.dividaLiquida.toFixed(2)}, EBITDA: R$ ${dados.ebitda.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'EBITDA nulo ou negativo invalida a razão de alavancagem operacional.'
        });
      } else {
        const dlEbitda = dados.dividaLiquida / dados.ebitda;
        indicadores.push({
          nome: 'Dívida Líquida / EBITDA',
          resultado: Number(dlEbitda.toFixed(2)),
          resultadoFormatado: `${dlEbitda.toFixed(2)}x`,
          unidade: 'x',
          formula: 'Dívida Líquida / EBITDA',
          dadosUtilizados: `DL: R$ ${dados.dividaLiquida.toFixed(2)}, EBITDA: R$ ${dados.ebitda.toFixed(2)}`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Dívida Líquida / EBITDA',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Dívida Líquida / EBITDA',
        dadosUtilizados: 'Dados não informados',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    return indicadores;
  },

  /**
   * Ficha de FIIs de TIJOLO: P/VP, Vacância Física, Vacância Financeira, Cap Rate, ABL
   */
  calcularIndicadoresFIITijolo(tijolo: DadosFIITijolo, cotacao: number, dataReferencia = ''): IndicadorFinanceiro[] {
    const indicadores: IndicadorFinanceiro[] = [];
    const dataRefFormatada = dataReferencia && dataReferencia.trim() !== '' ? dataReferencia : 'Não informada';

    // 1. P/VP
    if (cotacao > 0 && tijolo.valorPatrimonialCota !== null && tijolo.valorPatrimonialCota > 0) {
      const pvp = cotacao / tijolo.valorPatrimonialCota;
      indicadores.push({
        nome: 'P/VP',
        resultado: Number(pvp.toFixed(2)),
        resultadoFormatado: `${pvp.toFixed(2)}x`,
        unidade: 'x',
        formula: 'Cotação / Valor Patrimonial da Cota',
        dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VP/Cota: R$ ${tijolo.valorPatrimonialCota.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else if (tijolo.valorPatrimonialCota !== null && tijolo.valorPatrimonialCota <= 0) {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'Dado Inválido',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: `VP/Cota: R$ ${tijolo.valorPatrimonialCota}`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INVALIDO',
        mensagem: 'Valor patrimonial por cota menor ou igual a zero.'
      });
    } else {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 2. Vacância Física (%)
    if (tijolo.vacanciaFisica !== null && tijolo.vacanciaFisica !== undefined) {
      if (tijolo.vacanciaFisica < 0 || tijolo.vacanciaFisica > 100) {
        indicadores.push({
          nome: 'Vacância Física',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: 'Área Desocupada / Área Bruta Locável Total',
          dadosUtilizados: `Valor informado: ${tijolo.vacanciaFisica}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'A taxa de vacância física deve estar compreendida entre 0% e 100%.'
        });
      } else {
        indicadores.push({
          nome: 'Vacância Física',
          resultado: Number(tijolo.vacanciaFisica.toFixed(2)),
          resultadoFormatado: `${tijolo.vacanciaFisica.toFixed(2)}%`,
          unidade: '%',
          formula: 'Taxa percentual de área não locada',
          dadosUtilizados: `Informado no laudo/relatório: ${tijolo.vacanciaFisica.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Vacância Física',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Taxa percentual de área não locada',
        dadosUtilizados: 'Não informada',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 3. Vacância Financeira (%)
    if (tijolo.vacanciaFinanceira !== null && tijolo.vacanciaFinanceira !== undefined) {
      if (tijolo.vacanciaFinanceira < 0 || tijolo.vacanciaFinanceira > 100) {
        indicadores.push({
          nome: 'Vacância Financeira',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: 'Fluxo de Aluguel Não Recebido / Potencial Locativo Total',
          dadosUtilizados: `Valor informado: ${tijolo.vacanciaFinanceira}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'A vacância financeira deve estar entre 0% e 100%.'
        });
      } else {
        indicadores.push({
          nome: 'Vacância Financeira',
          resultado: Number(tijolo.vacanciaFinanceira.toFixed(2)),
          resultadoFormatado: `${tijolo.vacanciaFinanceira.toFixed(2)}%`,
          unidade: '%',
          formula: 'Fluxo de aluguel não auferido vs potencial locativo',
          dadosUtilizados: `Informado no relatório: ${tijolo.vacanciaFinanceira.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Vacância Financeira',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Fluxo de aluguel não auferido vs potencial locativo',
        dadosUtilizados: 'Não informada',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 4. Cap Rate Operacional (%)
    if (tijolo.capRate !== null && tijolo.capRate !== undefined) {
      if (tijolo.capRate < 0) {
        indicadores.push({
          nome: 'Cap Rate Operacional',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(NOI / Valor Patrimonial dos Ativos) × 100',
          dadosUtilizados: `Informado: ${tijolo.capRate}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO'
        });
      } else {
        indicadores.push({
          nome: 'Cap Rate Operacional',
          resultado: Number(tijolo.capRate.toFixed(2)),
          resultadoFormatado: `${tijolo.capRate.toFixed(2)}%`,
          unidade: '%',
          formula: '(NOI / Valor dos Imóveis) × 100',
          dadosUtilizados: `Informado no relatório: ${tijolo.capRate.toFixed(2)}%`,
          dataReferencia,
          situacao: 'CALCULADO'
        });
      }
    } else if (tijolo.noi !== null && tijolo.noi !== undefined && tijolo.noi > 0 &&
               tijolo.receitaImobiliaria !== null && tijolo.receitaImobiliaria !== undefined && tijolo.receitaImobiliaria > 0) {
      indicadores.push({
        nome: 'Cap Rate Operacional',
        resultado: null,
        resultadoFormatado: 'Dado Insuficiente',
        unidade: '%',
        formula: '(NOI Anualizado / Valor Justo dos Imóveis) × 100',
        dadosUtilizados: `NOI: R$ ${tijolo.noi.toFixed(2)}, Requer valor contábil dos imóveis`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE',
        mensagem: 'Requer valor patrimonial dos imóveis ou avaliação de laudo para computar o Cap Rate.'
      });
    } else {
      indicadores.push({
        nome: 'Cap Rate Operacional',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: '(NOI Anualizado / Valor dos Imóveis) × 100',
        dadosUtilizados: 'Dados não informados',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 5. Indicadores Incompatíveis com Tijolo (Segregação estrita - Não aplicáveis)
    indicadores.push({
      nome: 'Spread Médio de Crédito',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia exclusiva para Fundos de Papel',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'FIIs de Tijolo investem em ativos imobiliários físicos, sem spread de dívida de crédito.'
    });

    indicadores.push({
      nome: 'LTV Médio (Loan-to-Value)',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia exclusiva para títulos de dívida',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'FIIs de Tijolo detêm o imóvel em si, não dívida de crédito com LTV.'
    });

    indicadores.push({
      nome: 'Taxa de Inadimplência',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia para títulos de crédito (CRIs)',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'Inadimplência de locatários é capturada pela Vacância Financeira em FIIs de Tijolo.'
    });

    return indicadores;
  },

  /**
   * Ficha de FIIs de PAPEL: P/VP, LTV Médio, Inadimplência, Saldo CRI, Indexadores
   */
  calcularIndicadoresFIIPapel(papel: DadosFIIPapel, cotacao: number, dataReferencia = ''): IndicadorFinanceiro[] {
    const indicadores: IndicadorFinanceiro[] = [];
    const dataRefFormatada = dataReferencia && dataReferencia.trim() !== '' ? dataReferencia : 'Não informada';

    // 1. P/VP
    if (cotacao > 0 && papel.valorPatrimonialCota !== null && papel.valorPatrimonialCota > 0) {
      const pvp = cotacao / papel.valorPatrimonialCota;
      indicadores.push({
        nome: 'P/VP',
        resultado: Number(pvp.toFixed(2)),
        resultadoFormatado: `${pvp.toFixed(2)}x`,
        unidade: 'x',
        formula: 'Cotação / Valor Patrimonial da Cota',
        dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VP/Cota: R$ ${papel.valorPatrimonialCota.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else if (papel.valorPatrimonialCota !== null && papel.valorPatrimonialCota <= 0) {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'Dado Inválido',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: `VP/Cota: R$ ${papel.valorPatrimonialCota}`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INVALIDO'
      });
    } else {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 2. Dividend Yield
    if (cotacao > 0 && papel.distribuicaoPorCota !== null && papel.distribuicaoPorCota !== undefined && papel.distribuicaoPorCota > 0) {
      const dy = (papel.distribuicaoPorCota / cotacao) * 100;
      indicadores.push({
        nome: 'Dividend Yield',
        resultado: Number(dy.toFixed(2)),
        resultadoFormatado: `${dy.toFixed(2)}%`,
        unidade: '%',
        formula: '(Distribuição Anualizada / Cotação) × 100',
        dadosUtilizados: `Distribuição: R$ ${papel.distribuicaoPorCota.toFixed(2)}, Cotação: R$ ${cotacao.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 3. Spread Médio de Crédito (%)
    // Correção (recomendações finais): o formato anterior prefixava '+' sempre,
    // produzindo "+-1.50%" para spread negativo. O sinal agora acompanha o valor.
    if (papel.spreadMedio !== null && papel.spreadMedio !== undefined) {
      const spreadFormatado = `${papel.spreadMedio >= 0 ? '+' : ''}${papel.spreadMedio.toFixed(2)}%`;
      indicadores.push({
        nome: 'Spread Médio de Crédito',
        resultado: Number(papel.spreadMedio.toFixed(2)),
        resultadoFormatado: spreadFormatado,
        unidade: '%',
        formula: 'Taxa média ponderada acima do benchmark (CDI ou IPCA)',
        dadosUtilizados: `Spread informado: ${spreadFormatado}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else {
      indicadores.push({
        nome: 'Spread Médio de Crédito',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Taxa média acima do benchmark',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 4. LTV Médio (%)
    const ltvValor = papel.ltvMedio ?? (papel as any).ltv;
    if (ltvValor !== null && ltvValor !== undefined) {
      if (ltvValor < 0 || ltvValor > 200) {
        indicadores.push({
          nome: 'LTV Médio (Loan-to-Value)',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(Valor da Dívida / Valor das Garantias) × 100',
          dadosUtilizados: `Valor informado: ${ltvValor}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO',
          mensagem: 'LTV médio fora dos limites matematicamente válidos (0% a 200%).'
        });
      } else {
        indicadores.push({
          nome: 'LTV Médio (Loan-to-Value)',
          resultado: Number(ltvValor.toFixed(2)),
          resultadoFormatado: `${ltvValor.toFixed(2)}%`,
          unidade: '%',
          formula: 'Média ponderada do saldo devedor sobre as garantias reais',
          dadosUtilizados: `Informado no relatório de gestão: ${ltvValor.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'LTV Médio (Loan-to-Value)',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Média ponderada do saldo devedor sobre garantias',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 5. Taxa de Inadimplência (%)
    if (papel.inadimplencia !== null && papel.inadimplencia !== undefined) {
      if (papel.inadimplencia < 0) {
        indicadores.push({
          nome: 'Taxa de Inadimplência',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(Parcelas Inadimplidas / Saldo da Carteira) × 100',
          dadosUtilizados: `Informado: ${papel.inadimplencia}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO'
        });
      } else {
        indicadores.push({
          nome: 'Taxa de Inadimplência',
          resultado: Number(papel.inadimplencia.toFixed(2)),
          resultadoFormatado: `${papel.inadimplencia.toFixed(2)}%`,
          unidade: '%',
          formula: 'Percentual de créditos em atraso sobre o patrimônio alocado',
          dadosUtilizados: `Informado no relatório: ${papel.inadimplencia.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Taxa de Inadimplência',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Percentual de inadimplência da carteira',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 6. Exposição Indexadores (CDI e IPCA)
    if (papel.percentualCDI !== null && papel.percentualCDI !== undefined) {
      indicadores.push({
        nome: 'Exposição CDI',
        resultado: Number(papel.percentualCDI.toFixed(2)),
        resultadoFormatado: `${papel.percentualCDI.toFixed(2)}%`,
        unidade: '%',
        formula: 'Percentual da carteira atrelado ao CDI',
        dadosUtilizados: `Informado: ${papel.percentualCDI.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    if (papel.percentualIPCA !== null && papel.percentualIPCA !== undefined) {
      indicadores.push({
        nome: 'Exposição IPCA',
        resultado: Number(papel.percentualIPCA.toFixed(2)),
        resultadoFormatado: `${papel.percentualIPCA.toFixed(2)}%`,
        unidade: '%',
        formula: 'Percentual da carteira atrelado ao IPCA',
        dadosUtilizados: `Informado: ${papel.percentualIPCA.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 7. Concentração Maior Devedor (%)
    if (papel.concentracaoMaiorDevedor !== null && papel.concentracaoMaiorDevedor !== undefined) {
      indicadores.push({
        nome: 'Concentração Maior Devedor',
        resultado: Number(papel.concentracaoMaiorDevedor.toFixed(2)),
        resultadoFormatado: `${papel.concentracaoMaiorDevedor.toFixed(2)}%`,
        unidade: '%',
        formula: 'Percentual do patrimônio alocado no maior devedor/grupo',
        dadosUtilizados: `Informado: ${papel.concentracaoMaiorDevedor.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 8. Indicadores de Tijolo em FII de Papel (Segregação estrita - Não aplicáveis)
    indicadores.push({
      nome: 'Vacância Física',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia exclusiva para Fundos de Tijolo',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'FIIs de Papel não possuem imóveis físicos locáveis; geram receita via créditos (CRIs).'
    });

    indicadores.push({
      nome: 'Vacância Financeira',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia exclusiva para Fundos de Tijolo',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'Não aplicável a carteiras de recebíveis imobiliários.'
    });

    indicadores.push({
      nome: 'Cap Rate Operacional',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: '%',
      formula: 'Metodologia exclusiva para Fundos de Tijolo',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'Cap Rate afere retorno operacional de imóveis, não títulos de dívida.'
    });

    return indicadores;
  },

  /**
   * Ficha de FIIs: Roteador por modalidade
   */
  calcularIndicadoresFII(dadosFII: DadosFII, cotacao: number, dataReferencia = ''): IndicadorFinanceiro[] {
    // CORREÇÃO CC03.2 — item crítico 1 (P/VP fabricado): VP ausente NUNCA pode ser
    // substituído pela cotação. Um FII sem valor patrimonial por cota deve resultar em
    // P/VP nulo com status DADO_INSUFICIENTE (o que as funções tijolo/papel já fazem
    // quando recebem valorPatrimonialCota: null), e não em P/VP 1.00x CALCULADO.
    if (dadosFII.modalidade === 'tijolo') {
      const tijolo = dadosFII.tijolo ?? { valorPatrimonialCota: null, cotacao };
      return this.calcularIndicadoresFIITijolo(tijolo, cotacao, dataReferencia);
    }
    if (dadosFII.modalidade === 'papel') {
      const papel = dadosFII.papel ?? { valorPatrimonialCota: null, cotacao };
      return this.calcularIndicadoresFIIPapel(papel, cotacao, dataReferencia);
    }

    // Modalidades Híbrido, FOF, Outros
    const vpa = dadosFII.outros?.valorPatrimonialCota ?? dadosFII.tijolo?.valorPatrimonialCota ?? dadosFII.papel?.valorPatrimonialCota ?? null;
    const indicadores: IndicadorFinanceiro[] = [];
    const dataRefFormatada = dataReferencia && dataReferencia.trim() !== '' ? dataReferencia : 'Não informada';
    if (cotacao > 0 && vpa !== null && vpa > 0) {
      const pvp = cotacao / vpa;
      indicadores.push({
        nome: 'P/VP (Preço / Valor Patrimonial)',
        resultado: Number(pvp.toFixed(2)),
        resultadoFormatado: `${pvp.toFixed(2)}x`,
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VP/Cota: R$ ${vpa.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else if (vpa !== null && vpa <= 0) {
      indicadores.push({
        nome: 'P/VP (Preço / Valor Patrimonial)',
        resultado: null,
        resultadoFormatado: 'Dado Inválido',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: `VP/Cota: R$ ${vpa}`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INVALIDO',
        mensagem: 'Valor patrimonial por cota menor ou igual a zero.'
      });
    } else {
      indicadores.push({
        nome: 'P/VP (Preço / Valor Patrimonial)',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / VP Cota',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }
    return indicadores;
  },

  /**
   * Ficha de FIAGROs: P/VP, Yield, LTV, Inadimplência, Exposição CRAs
   */
  calcularIndicadoresFIAGRO(dados: DadosFIAGRO, cotacao: number, dataReferencia = ''): IndicadorFinanceiro[] {
    const indicadores: IndicadorFinanceiro[] = [];
    const dataRefFormatada = dataReferencia && dataReferencia.trim() !== '' ? dataReferencia : 'Não informada';

    // 1. P/VP
    if (cotacao > 0 && dados.vpa !== null && dados.vpa > 0) {
      const pvp = cotacao / dados.vpa;
      indicadores.push({
        nome: 'P/VP',
        resultado: Number(pvp.toFixed(2)),
        resultadoFormatado: `${pvp.toFixed(2)}x`,
        unidade: 'x',
        formula: 'Cotação / VPA por Cota',
        dadosUtilizados: `Cotação: R$ ${cotacao.toFixed(2)}, VPA/Cota: R$ ${dados.vpa.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else if (dados.vpa !== null && dados.vpa <= 0) {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'Dado Inválido',
        unidade: 'x',
        formula: 'Cotação / VPA por Cota',
        dadosUtilizados: `VPA: R$ ${dados.vpa}`,
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INVALIDO',
        mensagem: 'VPA por cota menor ou igual a zero.'
      });
    } else {
      indicadores.push({
        nome: 'P/VP',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: 'x',
        formula: 'Cotação / VPA por Cota',
        dadosUtilizados: 'Dados insuficientes',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 2. Distribuição por Cota / Yield Anualizado
    if (cotacao > 0 && dados.distribuicaoPorCota !== null && dados.distribuicaoPorCota !== undefined && dados.distribuicaoPorCota > 0) {
      const yieldAnual = (dados.distribuicaoPorCota / cotacao) * 100;
      indicadores.push({
        nome: 'Dividend Yield',
        resultado: Number(yieldAnual.toFixed(2)),
        resultadoFormatado: `${yieldAnual.toFixed(2)}%`,
        unidade: '%',
        formula: '(Distribuição Anualizada / Cotação) × 100',
        dadosUtilizados: `Distribuição: R$ ${dados.distribuicaoPorCota.toFixed(2)}, Cotação: R$ ${cotacao.toFixed(2)}`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    } else {
      indicadores.push({
        nome: 'Dividend Yield',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: '(Distribuição / Cotação) × 100',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 3. LTV Médio do FIAGRO (%)
    if (dados.ltv !== null && dados.ltv !== undefined) {
      if (dados.ltv < 0 || dados.ltv > 200) {
        indicadores.push({
          nome: 'LTV Médio',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: '(Saldo Devedor / Valor das Terras e Safras Alienadas) × 100',
          dadosUtilizados: `Informado: ${dados.ltv}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO'
        });
      } else {
        indicadores.push({
          nome: 'LTV Médio',
          resultado: Number(dados.ltv.toFixed(2)),
          resultadoFormatado: `${dados.ltv.toFixed(2)}%`,
          unidade: '%',
          formula: 'Média de exposição ao crédito agro sobre o valor de garantias rurais',
          dadosUtilizados: `Informado no relatório: ${dados.ltv.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'LTV Médio',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Média de exposição sobre garantias rurais',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 4. Taxa de Inadimplência
    if (dados.inadimplencia !== null && dados.inadimplencia !== undefined) {
      if (dados.inadimplencia < 0) {
        indicadores.push({
          nome: 'Taxa de Inadimplência',
          resultado: null,
          resultadoFormatado: 'Dado Inválido',
          unidade: '%',
          formula: 'Créditos em atraso / Carteira Total',
          dadosUtilizados: `Informado: ${dados.inadimplencia}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'DADO_INVALIDO'
        });
      } else {
        indicadores.push({
          nome: 'Taxa de Inadimplência',
          resultado: Number(dados.inadimplencia.toFixed(2)),
          resultadoFormatado: `${dados.inadimplencia.toFixed(2)}%`,
          unidade: '%',
          formula: 'Percentual de inadimplência sobre créditos agroindustriais',
          dadosUtilizados: `Informado: ${dados.inadimplencia.toFixed(2)}%`,
          dataReferencia: dataRefFormatada,
          situacao: 'CALCULADO'
        });
      }
    } else {
      indicadores.push({
        nome: 'Taxa de Inadimplência',
        resultado: null,
        resultadoFormatado: 'N/D',
        unidade: '%',
        formula: 'Percentual de inadimplência',
        dadosUtilizados: 'Não informado',
        dataReferencia: dataRefFormatada,
        situacao: 'DADO_INSUFICIENTE'
      });
    }

    // 5. Exposição Crédito Agro (%)
    if (dados.exposicaoCreditoAgro !== null && dados.exposicaoCreditoAgro !== undefined) {
      indicadores.push({
        nome: 'Exposição Crédito Agro',
        resultado: Number(dados.exposicaoCreditoAgro.toFixed(2)),
        resultadoFormatado: `${dados.exposicaoCreditoAgro.toFixed(2)}%`,
        unidade: '%',
        formula: 'Percentual alocado diretamente na cadeia agroindustrial',
        dadosUtilizados: `Informado: ${dados.exposicaoCreditoAgro.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 6. Exposição Direta em CRAs (%)
    if (dados.exposicaoCRAs !== null && dados.exposicaoCRAs !== undefined) {
      indicadores.push({
        nome: 'Exposição Direta em CRAs',
        resultado: Number(dados.exposicaoCRAs.toFixed(2)),
        resultadoFormatado: `${dados.exposicaoCRAs.toFixed(2)}%`,
        unidade: '%',
        formula: 'Parcela alocada em Certificados de Recebíveis do Agronegócio',
        dadosUtilizados: `Informado: ${dados.exposicaoCRAs.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 7. Concentração Maior Devedor / Arrendatário (%)
    if (dados.concentracaoMaiorDevedor !== null && dados.concentracaoMaiorDevedor !== undefined) {
      indicadores.push({
        nome: 'Concentração Maior Devedor / Arrendatário',
        resultado: Number(dados.concentracaoMaiorDevedor.toFixed(2)),
        resultadoFormatado: `${dados.concentracaoMaiorDevedor.toFixed(2)}%`,
        unidade: '%',
        formula: 'Exposição no maior devedor da cadeia ou principal arrendatário',
        dadosUtilizados: `Informado: ${dados.concentracaoMaiorDevedor.toFixed(2)}%`,
        dataReferencia: dataRefFormatada,
        situacao: 'CALCULADO'
      });
    }

    // 8. Incompatíveis (Graham & Bazin não se aplicam a FIAGROs)
    indicadores.push({
      nome: 'Preço Justo Graham Number',
      resultado: null,
      resultadoFormatado: 'Não Aplicável',
      unidade: 'R$',
      formula: 'Metodologia exclusiva para Ações B3',
      dadosUtilizados: 'N/A',
      dataReferencia: dataRefFormatada,
      situacao: 'NAO_APLICAVEL',
      mensagem: 'Fórmula de Graham pressupõe lucro e patrimônio contábil industrial/comercial, não créditos de FIAGRO.'
    });

    return indicadores;
  },

  /**
   * Roteador mestre de cálculo de indicadores de uma Ficha Financeira Completa
   */
  calcularIndicadoresFicha(ficha: FichaFinanceiraCompleta): IndicadorFinanceiro[] {
    if (ficha.classe === 'AÇÃO') {
      const dados = ficha.dadosAcao || {
        cotacao: ficha.cotacao,
        lpa: 0,
        vpa: 0,
        dpa: 0
      };
      return this.calcularIndicadoresAcao(dados, ficha.cotacao, ficha.dataReferencia);
    }

    if (ficha.classe === 'FII') {
      // CORREÇÃO CC03.2 — item crítico 1 (P/VP fabricado): ficha sem dadosFII não
      // pode presumir VP = cotação. VP ausente => null => DADO_INSUFICIENTE.
      const dados = ficha.dadosFII || {
        modalidade: 'tijolo',
        tijolo: { valorPatrimonialCota: null, cotacao: ficha.cotacao }
      };
      return this.calcularIndicadoresFII(dados, ficha.cotacao, ficha.dataReferencia);
    }

    if (ficha.classe === 'FIAGRO') {
      // CORREÇÃO CC03.2 — item crítico 1 (P/VP fabricado): ficha sem dadosFIAGRO
      // não pode presumir VPA = cotação. VPA ausente => null => DADO_INSUFICIENTE.
      const dados = ficha.dadosFIAGRO || {
        tipoFiagro: 'Não classificado',
        vpa: null,
        cotacao: ficha.cotacao
      };
      return this.calcularIndicadoresFIAGRO(dados, ficha.cotacao, ficha.dataReferencia);
    }

    return [];
  },

  /**
   * Constrói uma FichaFinanceiraCompleta a partir de um AtivoFundamentalista da biblioteca
   */
  gerarFichaPadraoAtivo(ativo: AtivoFundamentalista): FichaFinanceiraCompleta {
    const ficha: FichaFinanceiraCompleta = {
      id: `ficha_${ativo.ticker}`,
      ticker: ativo.ticker,
      nome: ativo.nome,
      classe: ativo.classe,
      cotacao: ativo.cotacao,
      cotacaoManual: true,
      dataReferencia: ativo.dataReferencia || '',
      origem: ativo.origem || '',
      observacoes: '',
      dataAtualizacao: new Date().toISOString()
    };

    if (ativo.classe === 'AÇÃO') {
      ficha.dadosAcao = {
        cotacao: ativo.cotacao,
        lpa: ativo.lpa,
        vpa: ativo.vpa,
        dpa: ativo.dpa,
        lucroLiquido: null,
        receitaLiquida: null,
        ebitda: null,
        patrimonioLiquido: null,
        dividaLiquida: null
      };
    } else if (ativo.classe === 'FII' && ativo.cotacao === 0 && ativo.vpa === null) {
      // Ativo só com identidade (catálogo B3/CVM): modalidade desconhecida.
      // Nasce como 'outros' aguardando importação — nunca presume 'tijolo'.
      ficha.dadosFII = {
        modalidade: 'outros',
        outros: {
          valorPatrimonialCota: null,
          cotacao: 0,
          resultadoDistribuivel: null,
          participacaoAtivos: '',
          descricao: 'Aguardando importação das bases B3/CVM.'
        }
      };
    } else if (ativo.classe === 'FII') {
      ficha.dadosFII = {
        modalidade: 'tijolo',
        tijolo: {
          valorPatrimonialCota: ativo.vpa,
          cotacao: ativo.cotacao,
          receitaImobiliaria: null,
          resultadoDistribuivel: null,
          vacanciaFisica: null,
          vacanciaFinanceira: null,
          noi: null,
          capRate: null,
          qtdImoveis: null,
          areaBrutaLocavel: null,
          concentracaoMaiorImovel: null,
          concentracaoMaiorLocatario: null,
          prazoMedioContratos: null,
          percentualContratosTipicos: null,
          percentualContratosAtipicos: null
        }
      };
    } else if (ativo.classe === 'FIAGRO') {
      ficha.dadosFIAGRO = {
        tipoFiagro: 'Não classificado',
        patrimonioLiquido: null,
        vpa: ativo.vpa,
        cotacao: ativo.cotacao,
        resultadoDistribuivel: null,
        distribuicaoPorCota: ativo.dpa,
        reservasAcumuladas: null,
        exposicaoCreditoAgro: null,
        exposicaoCRAs: null,
        cadeiaProdutiva: '',
        concentracaoMaiorDevedor: null,
        inadimplencia: null,
        operacoesEmAtraso: '',
        renegociacoes: '',
        garantias: '',
        ltv: null,
        indexadores: '',
        taxasSpreads: '',
        prazoMedio: '',
        riscoClimaticoCommodities: ''
      };
    }

    const indList = this.calcularIndicadoresFicha(ficha);
    const indMap: Record<string, IndicadorFinanceiro> = {};
    for (const ind of indList) {
      indMap[ind.nome] = ind;
    }
    ficha.indicadores = indMap;

    return ficha;
  }
};

export const gerarFichaPadraoAtivo = ServiceCalculation.gerarFichaPadraoAtivo.bind(ServiceCalculation);
export const calcularIndicadoresFicha = ServiceCalculation.calcularIndicadoresFicha.bind(ServiceCalculation);
export const calcularIndicadoresAcao = ServiceCalculation.calcularIndicadoresAcao.bind(ServiceCalculation);
export const calcularIndicadoresFIITijolo = ServiceCalculation.calcularIndicadoresFIITijolo.bind(ServiceCalculation);
export const calcularIndicadoresFIIPapel = ServiceCalculation.calcularIndicadoresFIIPapel.bind(ServiceCalculation);
export const calcularIndicadoresFII = ServiceCalculation.calcularIndicadoresFII.bind(ServiceCalculation);
export const calcularIndicadoresFIAGRO = ServiceCalculation.calcularIndicadoresFIAGRO.bind(ServiceCalculation);
export const calcularRetornoRealAnual = ServiceCalculation.calcularRetornoRealAnual.bind(ServiceCalculation);
