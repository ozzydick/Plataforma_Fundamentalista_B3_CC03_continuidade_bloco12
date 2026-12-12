/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ValorNormalizadoAuditavel } from './types';
import { normalizarTextoNumericoPtBr } from '../validation';

/**
 * Normaliza e valida CNPJ (remove pontuação e valida 14 dígitos e dígitos verificadores oficiais)
 */
export function normalizarCnpj(raw: unknown): {
  cnpjLimpo: string | null;
  cnpjFormatado: string | null;
  valido: boolean;
} {
  if (raw === null || raw === undefined) {
    return { cnpjLimpo: null, cnpjFormatado: null, valido: false };
  }
  const str = String(raw).trim();
  if (!str) {
    return { cnpjLimpo: null, cnpjFormatado: null, valido: false };
  }
  const digits = str.replace(/\D/g, '');
  if (digits.length !== 14) {
    return { cnpjLimpo: digits || null, cnpjFormatado: null, valido: false };
  }
  if (/^(\d)\1{13}$/.test(digits)) {
    return { cnpjLimpo: digits, cnpjFormatado: null, valido: false };
  }

  const calcDv = (base: string, pesos: number[]): number => {
    let soma = 0;
    for (let i = 0; i < pesos.length; i++) {
      soma += Number(base[i]) * pesos[i];
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv1 = calcDv(digits.slice(0, 12), pesos1);
  const dv2 = calcDv(digits.slice(0, 12) + String(dv1), pesos2);

  const valido = Number(digits[12]) === dv1 && Number(digits[13]) === dv2;
  const formatado = `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;

  return {
    cnpjLimpo: digits,
    cnpjFormatado: formatado,
    valido
  };
}

/**
 * Normaliza e valida código ISIN B3 (12 caracteres alfanuméricos, ex: BRBBASACNOR3)
 */
export function normalizarIsin(raw: unknown): { isin: string | null; valido: boolean } {
  if (raw === null || raw === undefined) {
    return { isin: null, valido: false };
  }
  const limpo = String(raw).trim().toUpperCase();
  if (!limpo || limpo === 'NULL' || limpo === 'N/D' || limpo === '-') {
    return { isin: null, valido: false };
  }
  const valido = /^[A-Z]{2}[A-Z0-9]{9}[A-Z0-9]$/.test(limpo);
  return {
    isin: valido ? limpo : limpo,
    valido
  };
}

/**
 * Converte data YYYYMMDD, DD/MM/YYYY ou YYYY-MM-DD para ISO YYYY-MM-DD validando calendário real
 */
export function normalizarDataPublica(raw: unknown): { dataIso: string | null; valida: boolean } {
  if (raw === null || raw === undefined) {
    return { dataIso: null, valida: false };
  }
  const s = String(raw).trim();
  if (!s) {
    return { dataIso: null, valida: false };
  }

  let ano = 0;
  let mes = 0;
  let dia = 0;

  if (/^\d{8}$/.test(s)) {
    ano = Number(s.slice(0, 4));
    mes = Number(s.slice(4, 6));
    dia = Number(s.slice(6, 8));
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    ano = Number(s.slice(0, 4));
    mes = Number(s.slice(5, 7));
    dia = Number(s.slice(8, 10));
  } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    dia = Number(s.slice(0, 2));
    mes = Number(s.slice(3, 5));
    ano = Number(s.slice(6, 10));
  } else if (/^\d{4}-\d{2}$/.test(s)) {
    ano = Number(s.slice(0, 4));
    mes = Number(s.slice(5, 7));
    dia = 1;
  } else {
    return { dataIso: null, valida: false };
  }

  if (ano < 1990 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) {
    return { dataIso: null, valida: false };
  }

  const dt = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    dt.getUTCFullYear() !== ano ||
    dt.getUTCMonth() !== mes - 1 ||
    dt.getUTCDate() !== dia
  ) {
    return { dataIso: null, valida: false };
  }

  const iso = `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return { dataIso: iso, valida: true };
}

/**
 * Faz o parse de número oriundo de CSV público (formato pt-BR, preserva null se vazio)
 * Aplica a REGRA ÚNICA pt-BR (ver normalizarTextoNumericoPtBr em services/validation):
 * ponto = milhar, vírgula = decimal. Valores ambíguos como "1.234" (milhar ou decimal?)
 * são REJEITADOS (null) em vez de interpretados silenciosamente com erro de 1000×.
 * Nunca converte ausência em 0!
 */
export function parseNumeroPublico(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const s = String(raw).trim();
  if (s === '' || s.toUpperCase() === 'NULL' || s.toUpperCase() === 'N/D' || s === '-') {
    return null;
  }

  const normalizado = normalizarTextoNumericoPtBr(s);
  if (normalizado === null) return null;

  const num = Number(normalizado);
  return Number.isFinite(num) ? num : null;
}

/**
 * Seção 10 & CC03.1.1-03 — Normaliza valor monetário de demonstração financeira respeitando ESCALA_MOEDA
 * Regra crítica: NUNCA multiplicar valores por ação (ehValorPorAcao === true) por 1.000
 */
export function normalizarValorMonetarioCvm(params: {
  campo: string;
  valorOriginal: number | string | null;
  escalaMoeda: 'MIL' | 'UNIDADE' | string;
  ehValorPorAcao: boolean;
  fonte: string;
  arquivoOrigem?: string;
  dataReferencia: string;
  dataEntrega?: string | null;
}): ValorNormalizadoAuditavel<number | null> {
  const numOrig = parseNumeroPublico(params.valorOriginal);
  const escalaUpper = String(params.escalaMoeda || 'UNIDADE').toUpperCase().trim();
  const ehMil = escalaUpper.includes('MIL');
  const agora = new Date().toISOString();

  if (numOrig === null) {
    return {
      campo: params.campo,
      valorOriginal: params.valorOriginal,
      unidadeOriginal: ehMil && !params.ehValorPorAcao ? 'MIL' : 'UNIDADE',
      valorNormalizado: null,
      unidadeNormalizada: params.ehValorPorAcao ? 'R$/ACAO' : 'R$',
      fonte: params.fonte,
      arquivoOrigem: params.arquivoOrigem || params.fonte,
      dataReferencia: params.dataReferencia,
      dataEntrega: params.dataEntrega ?? null,
      dataProcessamento: agora,
      metodologia: 'Ausência preservada como null (sem conversão para zero).',
      registroValidacao: 'VALIDADO_AUSENTE_NULL: Conta ou valor não informado; preservado null.'
    };
  }

  if (params.ehValorPorAcao) {
    return {
      campo: params.campo,
      valorOriginal: numOrig,
      unidadeOriginal: 'UNIDADE',
      valorNormalizado: numOrig,
      unidadeNormalizada: 'R$/ACAO',
      fonte: params.fonte,
      arquivoOrigem: params.arquivoOrigem || params.fonte,
      dataReferencia: params.dataReferencia,
      dataEntrega: params.dataEntrega ?? null,
      dataProcessamento: agora,
      metodologia: 'Valor por ação mantido em R$/ação (protegido contra multiplicação por ESCALA_MOEDA).',
      registroValidacao: 'VALIDADO_POR_ACAO: Conta 3.99*/unitária preservada sem multiplicação por 1.000.'
    };
  }

  const multiplicador = ehMil ? 1000 : 1;
  const valorReais = numOrig * multiplicador;

  return {
    campo: params.campo,
    valorOriginal: numOrig,
    unidadeOriginal: ehMil ? 'MIL' : 'UNIDADE',
    valorNormalizado: valorReais,
    unidadeNormalizada: 'R$',
    fonte: params.fonte,
    arquivoOrigem: params.arquivoOrigem || params.fonte,
    dataReferencia: params.dataReferencia,
    dataEntrega: params.dataEntrega ?? null,
    dataProcessamento: agora,
    metodologia: ehMil
      ? 'Convertido de R$ Mil para R$ (Valor Original × 1.000 conforme ESCALA_MOEDA = MIL).'
      : 'Mantido em R$ (ESCALA_MOEDA = UNIDADE).',
    registroValidacao: ehMil
      ? `VALIDADO_ESCALA_MIL: ${numOrig} × 1.000 = ${valorReais} R$.`
      : `VALIDADO_ESCALA_UNIDADE: ${valorReais} R$.`
  };
}

/**
 * Seção 10 & CC03.1.1-03 — Normaliza Dividend Yield Mensal de FII/FIAGRO (sem anualizar nem multiplicar por 12!)
 */
export function normalizarDividendYieldMensalCvm(params: {
  valorOriginal: number | string | null;
  fonte: string;
  arquivoOrigem?: string;
  dataReferencia: string;
  dataEntrega?: string | null;
  formatoFonte?: 'FRACAO_CVM' | 'PERCENTUAL' | 'AUTO';
}): ValorNormalizadoAuditavel<number | null> {
  const numOrig = parseNumeroPublico(params.valorOriginal);
  const agora = new Date().toISOString();

  if (numOrig === null) {
    return {
      campo: 'dividendYieldMes',
      valorOriginal: params.valorOriginal,
      unidadeOriginal: 'DESCONHECIDA',
      valorNormalizado: null,
      unidadeNormalizada: '%',
      fonte: params.fonte,
      arquivoOrigem: params.arquivoOrigem || params.fonte,
      dataReferencia: params.dataReferencia,
      dataEntrega: params.dataEntrega ?? null,
      dataProcessamento: agora,
      metodologia: 'Dividend Yield Mensal ausente preservado como null. Não anualizado.',
      registroValidacao: 'VALIDADO_AUSENTE_NULL: DY mensal ausente preservado como null.'
    };
  }

  const modo = params.formatoFonte || 'AUTO';
  let ehFracao = false;
  let ambiguo = false;
  if (modo === 'FRACAO_CVM') {
    // Regra explícita e documentada: o Informe Mensal da CVM publica o
    // Dividend Yield mensal como FRAÇÃO (ex.: 0,0094 = 0,94% a.m., conforme
    // amostras oficiais inf_mensal_fii_2026 / inf_mensal_fiagro_202609).
    ehFracao = true;
  } else if (modo === 'PERCENTUAL') {
    ehFracao = false;
  } else {
    // AUTO não adivinha a unidade pela magnitude (a heurística anterior
    // 0 < |x| < 0,05 lia 0,05 — isto é, 5% como fração — como 0,05%,
    // um erro de 100×). Valores |x| >= 1 só podem ser percentuais
    // (fração mensal >= 1 seria >= 100% a.m.); valores em (0, 1) são
    // ambíguos e são REJEITADOS (null) com alerta, nunca convertidos
    // silenciosamente. Zero é inequívoco (0% = fração 0).
    if (numOrig === 0) {
      ehFracao = false;
    } else if (Math.abs(numOrig) >= 1) {
      ehFracao = false;
    } else {
      ambiguo = true;
    }
  }

  if (ambiguo) {
    return {
      campo: 'dividendYieldMes',
      valorOriginal: numOrig,
      unidadeOriginal: 'DESCONHECIDA',
      valorNormalizado: null,
      unidadeNormalizada: '%',
      fonte: params.fonte,
      arquivoOrigem: params.arquivoOrigem || params.fonte,
      dataReferencia: params.dataReferencia,
      dataEntrega: params.dataEntrega ?? null,
      dataProcessamento: agora,
      metodologia:
        'Dividend Yield Mensal com unidade AMBÍGUA (valor entre 0 e 1 sem formato declarado): preservado como null em vez de adivinhar a unidade pela magnitude. Informe o formato da fonte (fração CVM ou percentual).',
      registroValidacao:
        'VALIDADO_DY_AMBIGUO: unidade do DY mensal não pôde ser determinada; valor preservado como null.',
      alerta:
        'DY mensal ambíguo: o valor está entre 0 e 1 e a fonte não declarou se é fração ou percentual. Confira o formato da fonte e informe-o explicitamente.'
    };
  }

  const valorPercentualMes = ehFracao ? Number((numOrig * 100).toFixed(4)) : Number(numOrig.toFixed(4));

  return {
    campo: 'dividendYieldMes',
    valorOriginal: numOrig,
    unidadeOriginal: ehFracao ? 'FRACAO' : 'PERCENTUAL',
    valorNormalizado: valorPercentualMes,
    unidadeNormalizada: '%',
    fonte: params.fonte,
    arquivoOrigem: params.arquivoOrigem || params.fonte,
    dataReferencia: params.dataReferencia,
    dataEntrega: params.dataEntrega ?? null,
    dataProcessamento: agora,
    metodologia: ehFracao
      ? 'Dividend Yield Mensal convertido de fração para percentual (× 100). Mantido estritamente como DY Mensal (nunca multiplicado por 12).'
      : 'Dividend Yield Mensal mantido em percentual (% a.m.). Nunca multiplicado por 12.',
    registroValidacao: ehFracao
      ? `VALIDADO_DY_MENSAL_FRACAO: ${numOrig} × 100 = ${valorPercentualMes}% a.m. (sem anualização).`
      : `VALIDADO_DY_MENSAL_PERCENTUAL: ${valorPercentualMes}% a.m. (sem anualização).`
  };
}

/**
 * Seção 10 — Calcula P/VP auditável preservando ambas as datas (cotação e VPA) e alertando se divergirem
 */
export function calcularPvpAuditavel(params: {
  cotacao: number | null;
  dataReferenciaCotacao: string;
  fonteCotacao: string;
  vpa: number | null;
  dataReferenciaVpa: string;
  fonteVpa: string;
  arquivoOrigem?: string;
}): ValorNormalizadoAuditavel<number | null> {
  const agora = new Date().toISOString();
  const datasDiferentes =
    Boolean(params.dataReferenciaCotacao) &&
    Boolean(params.dataReferenciaVpa) &&
    params.dataReferenciaCotacao !== params.dataReferenciaVpa;

  const dataRefCombinada =
    params.dataReferenciaCotacao && params.dataReferenciaVpa
      ? `Cotação: ${params.dataReferenciaCotacao} | VPA: ${params.dataReferenciaVpa}`
      : params.dataReferenciaCotacao || params.dataReferenciaVpa || '';

  if (
    params.cotacao === null ||
    params.cotacao <= 0 ||
    params.vpa === null ||
    params.vpa <= 0
  ) {
    return {
      campo: 'pvp',
      valorOriginal: null,
      unidadeOriginal: 'DESCONHECIDA',
      valorNormalizado: null,
      unidadeNormalizada: 'MULTIPLO_X',
      fonte: `${params.fonteCotacao} + ${params.fonteVpa}`,
      arquivoOrigem: params.arquivoOrigem || `${params.fonteCotacao} + ${params.fonteVpa}`,
      dataReferencia: dataRefCombinada,
      dataProcessamento: agora,
      metodologia: 'DADO_INSUFICIENTE: P/VP exige Cotação > 0 e VPA > 0.',
      registroValidacao: 'DADO_INSUFICIENTE: VPA ou Cotação ausente/não positivo.'
    };
  }

  const pvp = Number((params.cotacao / params.vpa).toFixed(4));

  return {
    campo: 'pvp',
    valorOriginal: `${params.cotacao} / ${params.vpa}`,
    unidadeOriginal: 'UNIDADE',
    valorNormalizado: pvp,
    unidadeNormalizada: 'MULTIPLO_X',
    fonte: `${params.fonteCotacao} + ${params.fonteVpa}`,
    arquivoOrigem: params.arquivoOrigem || `${params.fonteCotacao} + ${params.fonteVpa}`,
    dataReferencia: dataRefCombinada,
    dataProcessamento: agora,
    metodologia: 'P/VP = Cotação / VPA',
    registroValidacao: `VALIDADO_PVP: ${params.cotacao} / ${params.vpa} = ${pvp}x.`,
    alerta: datasDiferentes
      ? `Atenção: A data de referência da Cotação (${params.dataReferenciaCotacao}) é diferente da data de referência do VPA (${params.dataReferenciaVpa}).`
      : undefined
  };
}

/**
 * Seção 10 — Calcula P/L auditável somente quando houver LPA válido (respeitando sinal negativo, sem fabricar LPA)
 */
export function calcularPlAuditavel(params: {
  cotacao: number | null;
  dataReferenciaCotacao: string;
  fonteCotacao: string;
  lpa: number | null;
  dataReferenciaLpa: string;
  fonteLpa: string;
  arquivoOrigem?: string;
}): ValorNormalizadoAuditavel<number | null> {
  const agora = new Date().toISOString();
  const datasDiferentes =
    Boolean(params.dataReferenciaCotacao) &&
    Boolean(params.dataReferenciaLpa) &&
    params.dataReferenciaCotacao !== params.dataReferenciaLpa;

  const dataRefCombinada =
    params.dataReferenciaCotacao && params.dataReferenciaLpa
      ? `Cotação: ${params.dataReferenciaCotacao} | LPA: ${params.dataReferenciaLpa}`
      : params.dataReferenciaCotacao || params.dataReferenciaLpa || '';

  if (
    params.cotacao === null ||
    params.cotacao <= 0 ||
    params.lpa === null ||
    params.lpa === 0
  ) {
    return {
      campo: 'pl',
      valorOriginal: null,
      unidadeOriginal: 'DESCONHECIDA',
      valorNormalizado: null,
      unidadeNormalizada: 'MULTIPLO_X',
      fonte: `${params.fonteCotacao} + ${params.fonteLpa}`,
      arquivoOrigem: params.arquivoOrigem || `${params.fonteCotacao} + ${params.fonteLpa}`,
      dataReferencia: dataRefCombinada,
      dataProcessamento: agora,
      metodologia: 'DADO_INSUFICIENTE: P/L exige Cotação > 0 e LPA oficial diferente de zero (LPA nunca é fabricado).',
      registroValidacao: 'DADO_INSUFICIENTE: LPA ausente ou zero.'
    };
  }

  const pl = Number((params.cotacao / params.lpa).toFixed(4));

  return {
    campo: 'pl',
    valorOriginal: `${params.cotacao} / ${params.lpa}`,
    unidadeOriginal: 'UNIDADE',
    valorNormalizado: pl,
    unidadeNormalizada: 'MULTIPLO_X',
    fonte: `${params.fonteCotacao} + ${params.fonteLpa}`,
    arquivoOrigem: params.arquivoOrigem || `${params.fonteCotacao} + ${params.fonteLpa}`,
    dataReferencia: dataRefCombinada,
    dataProcessamento: agora,
    metodologia: 'P/L = Cotação / LPA (respeitando o sinal algébrico do LPA)',
    registroValidacao: `VALIDADO_PL: ${params.cotacao} / ${params.lpa} = ${pl}x.`,
    alerta: datasDiferentes
      ? `Atenção: A data de referência da Cotação (${params.dataReferenciaCotacao}) é diferente da data de referência do LPA (${params.dataReferenciaLpa}).`
      : undefined
  };
}
