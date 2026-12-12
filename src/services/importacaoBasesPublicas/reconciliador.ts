/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AtivoFundamentalista } from '../../types';
import {
  CriterioReconciliacao,
  DemonstrativoCompanhiaDfpCvm,
  RegistroCotahistB3,
  RegistroInformeMensalFiagroCvm,
  RegistroInformeMensalFiiCvm,
  VinculoIdentidadeAtivo
} from './types';
import { normalizarCnpj, normalizarIsin } from './normalizador';
import { CATALOGO_B3_COMPLETO } from '../catalogoB3';

/**
 * Vínculos homologados manualmente na CC03.1 (BBAS3, ITUB4, HGLG11, MXRF11,
 * SNAG11, PETR4, VALE3, B3SA3), com modalidade/tipo confirmados. Eles têm
 * precedência sobre o catálogo gerado abaixo.
 */
const VINCULOS_HOMOLOGADOS_CC03: VinculoIdentidadeAtivo[] = [
  {
    ticker: 'BBAS3',
    classe: 'AÇÃO',
    isin: 'BRBBASACNOR3',
    cnpj: '00.000.000/0001-91',
    cdCvm: '001023',
    especificacaoEsperada: 'ON',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'ITUB4',
    classe: 'AÇÃO',
    isin: 'BRITUBACNPR1',
    cnpj: '60.872.504/0001-23',
    cdCvm: '019348',
    especificacaoEsperada: 'PN',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'PETR4',
    classe: 'AÇÃO',
    isin: 'BRPETRACNPR6',
    cnpj: '33.000.167/0001-01',
    cdCvm: '009512',
    especificacaoEsperada: 'PN',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'VALE3',
    classe: 'AÇÃO',
    isin: 'BRVALEACNOR0',
    cnpj: '33.592.510/0001-54',
    cdCvm: '004170',
    especificacaoEsperada: 'ON',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'B3SA3',
    classe: 'AÇÃO',
    isin: 'BRB3SAACNOR6',
    cnpj: '09.346.601/0001-25',
    cdCvm: '021610',
    especificacaoEsperada: 'ON',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'HGLG11',
    classe: 'FII',
    isin: 'BRHGLGCTF004',
    cnpj: '11.728.688/0001-47',
    especificacaoEsperada: 'CI',
    modalidadeFiiConfirmada: 'tijolo',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'MXRF11',
    classe: 'FII',
    isin: 'BRMXRFCTF008',
    cnpj: '97.521.225/0001-25',
    especificacaoEsperada: 'CI',
    modalidadeFiiConfirmada: 'papel',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  },
  {
    ticker: 'SNAG11',
    classe: 'FIAGRO',
    isin: 'BRSNAGCTF000',
    cnpj: '28.152.777/0001-90',
    especificacaoEsperada: 'CI',
    nomeClasseFiagroEsperado: 'SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA',
    tipoFiagroConfirmado: 'CRA',
    origemVinculo: 'CATALOGO_HOMOLOGADO'
  }
];

const ESPECIFICACOES_VINCULO = new Set(['ON', 'PN', 'PNA', 'PNB', 'UNT', 'CI']);

/**
 * Cadastro oficial de vínculos inequívocos de TODOS os ativos do catálogo
 * completo B3/CVM (ações + FIIs listados + SNAG11): ticker, classe, ISIN e,
 * quando a ligação oficial é inequívoca, CNPJ/código CVM (ver
 * CATALOGO_B3_FONTES.md). É o que permite COTAHIST/DFP/informe reconhecerem
 * qualquer ativo listado sem pendência por falta de cadastro — mantida a
 * proibição de vínculo por nome. Os 8 homologados da CC03.1 prevalecem.
 */
export const VINCULOS_IDENTIDADE_OFICIAIS: VinculoIdentidadeAtivo[] = (() => {
  const porTicker = new Map<string, VinculoIdentidadeAtivo>();
  for (const i of CATALOGO_B3_COMPLETO) {
    porTicker.set(i.ticker, {
      ticker: i.ticker,
      classe: i.classe,
      isin: i.isin,
      ...(i.cnpj ? { cnpj: i.cnpj } : {}),
      ...(i.cdCvm ? { cdCvm: i.cdCvm } : {}),
      ...(ESPECIFICACOES_VINCULO.has(i.especificacao)
        ? { especificacaoEsperada: i.especificacao as VinculoIdentidadeAtivo['especificacaoEsperada'] }
        : {}),
      origemVinculo: 'CATALOGO_HOMOLOGADO'
    });
  }
  for (const v of VINCULOS_HOMOLOGADOS_CC03) {
    porTicker.set(v.ticker, v);
  }
  return [...porTicker.values()];
})();

/**
 * Monta mapa consolidado de vínculos combinando vínculos oficiais e associações manuais explícitas do usuário
 */
export function construirMapaVinculos(
  bibliotecaAtual: AtivoFundamentalista[],
  vinculosCustomizados: VinculoIdentidadeAtivo[] = []
): {
  porTicker: Record<string, VinculoIdentidadeAtivo>;
  porIsin: Record<string, VinculoIdentidadeAtivo>;
  porCnpj: Record<string, VinculoIdentidadeAtivo[]>;
} {
  const porTicker: Record<string, VinculoIdentidadeAtivo> = {};
  const porIsin: Record<string, VinculoIdentidadeAtivo> = {};
  const porCnpj: Record<string, VinculoIdentidadeAtivo[]> = {};

  const registrar = (v: VinculoIdentidadeAtivo) => {
    const tick = v.ticker.toUpperCase().trim();
    porTicker[tick] = { ...v, ticker: tick };

    if (v.isin) {
      const isinNorm = normalizarIsin(v.isin);
      if (isinNorm.valido && isinNorm.isin) {
        porIsin[isinNorm.isin] = porTicker[tick];
      }
    }

    if (v.cnpj) {
      const cnpjNorm = normalizarCnpj(v.cnpj);
      if (cnpjNorm.valido && cnpjNorm.cnpjFormatado) {
        if (!porCnpj[cnpjNorm.cnpjFormatado]) {
          porCnpj[cnpjNorm.cnpjFormatado] = [];
        }
        const lista = porCnpj[cnpjNorm.cnpjFormatado];
        const idx = lista.findIndex((item) => item.ticker === tick);
        if (idx >= 0) {
          lista[idx] = porTicker[tick];
        } else {
          lista.push(porTicker[tick]);
        }
      }
    }
  };

  for (const v of VINCULOS_IDENTIDADE_OFICIAIS) {
    registrar(v);
  }

  for (const a of bibliotecaAtual) {
    const tick = a.ticker.toUpperCase().trim();
    if (!porTicker[tick]) {
      registrar({
        ticker: tick,
        classe: a.classe,
        origemVinculo: 'FICHA_EXISTENTE'
      });
    }
  }

  for (const vc of vinculosCustomizados) {
    registrar(vc);
  }

  return { porTicker, porIsin, porCnpj };
}

/**
 * Reconcilia um registro B3 COTAHIST com a Biblioteca/Vínculos seguindo a prioridade estrita:
 * 1. Codigo_ISIN exato e validado
 * 2. Ticker B3 exato já cadastrado
 * 3. Associação manual confirmada pelo usuário
 * NUNCA reconcilia por semelhança de nome (NOMRES)!
 */
export function reconciliarRegistroB3(
  reg: RegistroCotahistB3,
  mapaVinculos: ReturnType<typeof construirMapaVinculos>
): {
  reconciliado: boolean;
  vinculo?: VinculoIdentidadeAtivo;
  criterio: CriterioReconciliacao;
  motivoPendencia?: string;
} {
  const isinNorm = normalizarIsin(reg.isin);
  if (isinNorm.valido && isinNorm.isin && mapaVinculos.porIsin[isinNorm.isin]) {
    const vinc = mapaVinculos.porIsin[isinNorm.isin];
    return {
      reconciliado: true,
      vinculo: vinc,
      criterio:
        vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
          ? 'ASSOCIACAO_MANUAL_USUARIO'
          : 'ISIN_EXATO'
    };
  }

  const tick = reg.ticker.toUpperCase().trim();
  if (mapaVinculos.porTicker[tick]) {
    const vinc = mapaVinculos.porTicker[tick];
    // Se o vínculo já possuía um ISIN diferente cadastrado, sinaliza conflito de ISIN!
    if (vinc.isin && isinNorm.isin && vinc.isin !== isinNorm.isin) {
      return {
        reconciliado: false,
        criterio: 'SEM_CORRESPONDENCIA',
        motivoPendencia: `Conflito de ISIN para ${tick}: ISIN do arquivo B3 (${isinNorm.isin}) diverge do ISIN vinculado (${vinc.isin}).`
      };
    }
    return {
      reconciliado: true,
      vinculo: vinc,
      criterio:
        vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
          ? 'ASSOCIACAO_MANUAL_USUARIO'
          : 'TICKER_DIRETO_B3'
    };
  }

  return {
    reconciliado: false,
    criterio: 'SEM_CORRESPONDENCIA',
    motivoPendencia: `Ativo B3 ${tick} (ISIN: ${reg.isin || 'N/D'}) não possui correspondência por ISIN ou vínculo prévio na Biblioteca. Correspondência por nome ("${reg.nomeResumido}") é proibida.`
  };
}

/**
 * Reconcilia uma companhia do CVM DFP (que possui CNPJ_CIA e CD_CVM, mas não possui ISIN nem Ticker diretamente no CSV da DFP)
 * Regra crítica Seção 9:
 * - Usa exclusivamente CNPJ validado com vínculo inequívoco cadastrado ou associação manual.
 * - NUNCA reconcilia por semelhança de DENOM_CIA!
 * - Se a mesma companhia possuir múltiplos tickers (ex: ON e PN) vinculados ao mesmo CNPJ,
 *   retorna todos os vínculos elegíveis exigindo verificação da classe da ação (ON vs PN) para LPA/VPA.
 */
export function reconciliarCompanhiaDfpCvm(
  cia: DemonstrativoCompanhiaDfpCvm,
  mapaVinculos: ReturnType<typeof construirMapaVinculos>
): {
  reconciliado: boolean;
  vinculos: VinculoIdentidadeAtivo[];
  criterio: CriterioReconciliacao;
  multiplosTickersMesmaCia: boolean;
  motivoPendencia?: string;
} {
  const cnpjNorm = normalizarCnpj(cia.cnpjCia);
  if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) {
    return {
      reconciliado: false,
      vinculos: [],
      criterio: 'SEM_CORRESPONDENCIA',
      multiplosTickersMesmaCia: false,
      motivoPendencia: `CNPJ inválido (${cia.cnpjCia}) para "${cia.denomCia}".`
    };
  }

  const listaVinculos = mapaVinculos.porCnpj[cnpjNorm.cnpjFormatado] || [];
  if (listaVinculos.length === 0) {
    return {
      reconciliado: false,
      vinculos: [],
      criterio: 'SEM_CORRESPONDENCIA',
      multiplosTickersMesmaCia: false,
      motivoPendencia: `Companhia "${cia.denomCia}" (CNPJ ${cnpjNorm.cnpjFormatado}) sem vínculo inequívoco cadastrado na Biblioteca. Reconciliação automática por nome é proibida.`
    };
  }

  const ehManual = listaVinculos.some((v) => v.origemVinculo === 'ASSOCIACAO_MANUAL');
  return {
    reconciliado: true,
    vinculos: listaVinculos,
    criterio: ehManual ? 'ASSOCIACAO_MANUAL_USUARIO' : 'CNPJ_VINCULO_VALIDADO',
    multiplosTickersMesmaCia: listaVinculos.length > 1
  };
}

/**
 * Reconcilia um FII do Informe Mensal CVM seguindo a prioridade estrita:
 * 1. Codigo_ISIN exato e validado
 * 2. CNPJ validado com vínculo inequívoco cadastrado
 * 3. Associação manual do usuário
 * NUNCA reconcilia por semelhança de Nome_Fundo_Classe!
 */
export function reconciliarFiiCvm(
  fii: RegistroInformeMensalFiiCvm,
  mapaVinculos: ReturnType<typeof construirMapaVinculos>
): {
  reconciliado: boolean;
  vinculo?: VinculoIdentidadeAtivo;
  criterio: CriterioReconciliacao;
  motivoPendencia?: string;
} {
  // Prioridade 1: Codigo_ISIN exato e validado
  const isinNorm = normalizarIsin(fii.codigoIsin);
  if (isinNorm.valido && isinNorm.isin && mapaVinculos.porIsin[isinNorm.isin]) {
    const vinc = mapaVinculos.porIsin[isinNorm.isin];
    // Verifica se o CNPJ também informado não contradiz o vínculo do ISIN
    const cnpjNorm = normalizarCnpj(fii.cnpjFundoClasse);
    if (vinc.cnpj && cnpjNorm.cnpjFormatado && vinc.cnpj !== cnpjNorm.cnpjFormatado) {
      return {
        reconciliado: false,
        criterio: 'SEM_CORRESPONDENCIA',
        motivoPendencia: `Conflito de identidade em FII: ISIN ${isinNorm.isin} aponta para ${vinc.ticker} (CNPJ ${vinc.cnpj}), mas o arquivo informa CNPJ ${cnpjNorm.cnpjFormatado}.`
      };
    }
    return {
      reconciliado: true,
      vinculo: vinc,
      criterio:
        vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
          ? 'ASSOCIACAO_MANUAL_USUARIO'
          : 'ISIN_EXATO'
    };
  }

  // Prioridade 2: CNPJ validado com vínculo inequívoco único
  const cnpjNorm = normalizarCnpj(fii.cnpjFundoClasse);
  if (cnpjNorm.valido && cnpjNorm.cnpjFormatado) {
    const candidatos = mapaVinculos.porCnpj[cnpjNorm.cnpjFormatado] || [];
    if (candidatos.length === 1) {
      const vinc = candidatos[0];
      return {
        reconciliado: true,
        vinculo: vinc,
        criterio:
          vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
            ? 'ASSOCIACAO_MANUAL_USUARIO'
            : 'CNPJ_VINCULO_VALIDADO'
      };
    }
    if (candidatos.length > 1) {
      return {
        reconciliado: false,
        criterio: 'SEM_CORRESPONDENCIA',
        motivoPendencia: `CNPJ ${cnpjNorm.cnpjFormatado} vinculado a múltiplos tickers (${candidatos.map((c) => c.ticker).join(', ')}) e sem ISIN inequívoco no registro.`
      };
    }
  }

  return {
    reconciliado: false,
    criterio: 'SEM_CORRESPONDENCIA',
    motivoPendencia: `FII "${fii.nomeFundoClasse}" (CNPJ: ${fii.cnpjFundoClasse}, ISIN: ${fii.codigoIsin || 'N/D'}) sem correspondência por ISIN ou CNPJ vinculado. Associação por nome é proibida.`
  };
}

/**
 * Reconcilia um FIAGRO do Informe Mensal CVM seguindo a prioridade estrita:
 * 1. Codigo_ISIN exato e validado
 * 2. CNPJ_Classe + Nome_Classe inequívocos (bloqueia reconciliação cega apenas por CNPJ se houver conflito de múltiplas classes para o mesmo CNPJ)
 * 3. Associação manual do usuário
 * NUNCA reconcilia apenas por semelhança de nome!
 */
export function reconciliarFiagroCvm(
  fiagro: RegistroInformeMensalFiagroCvm,
  mapaVinculos: ReturnType<typeof construirMapaVinculos>
): {
  reconciliado: boolean;
  vinculo?: VinculoIdentidadeAtivo;
  criterio: CriterioReconciliacao;
  motivoPendencia?: string;
} {
  // Prioridade 1: Codigo_ISIN exato e validado
  const isinNorm = normalizarIsin(fiagro.codigoIsin);
  if (isinNorm.valido && isinNorm.isin && mapaVinculos.porIsin[isinNorm.isin]) {
    const vinc = mapaVinculos.porIsin[isinNorm.isin];
    const cnpjNorm = normalizarCnpj(fiagro.cnpjClasse);
    if (vinc.cnpj && cnpjNorm.cnpjFormatado && vinc.cnpj !== cnpjNorm.cnpjFormatado) {
      return {
        reconciliado: false,
        criterio: 'SEM_CORRESPONDENCIA',
        motivoPendencia: `Conflito de identidade em FIAGRO: ISIN ${isinNorm.isin} aponta para ${vinc.ticker} (CNPJ ${vinc.cnpj}), mas o arquivo informa CNPJ ${cnpjNorm.cnpjFormatado}.`
      };
    }
    return {
      reconciliado: true,
      vinculo: vinc,
      criterio:
        vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
          ? 'ASSOCIACAO_MANUAL_USUARIO'
          : 'ISIN_EXATO'
    };
  }

  // Prioridade 2: CNPJ validado com vínculo inequívoco
  const cnpjNorm = normalizarCnpj(fiagro.cnpjClasse);
  if (cnpjNorm.valido && cnpjNorm.cnpjFormatado) {
    const candidatos = mapaVinculos.porCnpj[cnpjNorm.cnpjFormatado] || [];
    if (candidatos.length === 1) {
      const vinc = candidatos[0];

      // Se o arquivo de FIAGRO tinha múltiplas classes com o mesmo CNPJ e este registro não tem ISIN,
      // exige que o Nome_Classe coincida exatamente com o nomeClasseFiagroEsperado do vínculo
      if (fiagro.conflitoMesmoCnpjClassesDiferentes) {
        if (
          vinc.nomeClasseFiagroEsperado &&
          fiagro.nomeClasse.toUpperCase().trim() === vinc.nomeClasseFiagroEsperado.toUpperCase().trim()
        ) {
          return {
            reconciliado: true,
            vinculo: vinc,
            criterio:
              vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
                ? 'ASSOCIACAO_MANUAL_USUARIO'
                : 'CNPJ_VINCULO_VALIDADO'
          };
        }
        return {
          reconciliado: false,
          criterio: 'SEM_CORRESPONDENCIA',
          motivoPendencia: `FIAGRO com CNPJ repetido (${fiagro.cnpjClasse}) e classe "${fiagro.nomeClasse}" sem ISIN exato ou correspondência inequívoca de classe para ${vinc.ticker}.`
        };
      }

      return {
        reconciliado: true,
        vinculo: vinc,
        criterio:
          vinc.origemVinculo === 'ASSOCIACAO_MANUAL'
            ? 'ASSOCIACAO_MANUAL_USUARIO'
            : 'CNPJ_VINCULO_VALIDADO'
      };
    }
  }

  return {
    reconciliado: false,
    criterio: 'SEM_CORRESPONDENCIA',
    motivoPendencia: `FIAGRO "${fiagro.nomeClasse}" (CNPJ: ${fiagro.cnpjClasse}, ISIN: ${fiagro.codigoIsin || 'N/D'}) sem correspondência inequívoca por ISIN ou CNPJ+Classe.`
  };
}
