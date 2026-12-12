/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AtivoFundamentalista,
  ClasseAtivo,
  PosicaoCarteira,
  BackupPayload,
  BackupValidationResult,
  SimuladorValidationResult,
  AssetImportItemInfo,
  AssetImportValidationResult,
  ModalidadeFII,
  TipoFIAGRO,
  FichaFinanceiraCompleta,
  FichaHistoricoItem,
  DuplicidadeArquivoInfo,
  CampoDerivadoInfo,
  CampoComparacao,
  OpcoesImportacao
} from '../types';

/**
 * Sanitiza strings para evitar injeção ou caracteres nulos de controle
 */
export function sanitizeString(val: unknown, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
}

/**
 * Validação e normalização estrita de classe de ativo
 * Aceita EXCLUSIVAMENTE: 'AÇÃO', 'FII' e 'FIAGRO'.
 * Rejeita qualquer outra classe (como ETF, CRYPTO, BDR, etc.)
 */
export function validateClasse(classe: unknown): ClasseAtivo | null {
  if (typeof classe !== 'string') return null;
  const limpo = classe.toUpperCase().trim();
  if (limpo === 'AÇÃO' || limpo === 'ACAO') return 'AÇÃO';
  if (limpo === 'FII') return 'FII';
  if (limpo === 'FIAGRO') return 'FIAGRO';
  return null;
}

/**
 * Validação estrita de modalidade de FII (CC02 - Seção 3.3)
 * Aceita: 'tijolo', 'papel', 'hibrido', 'fundo_de_fundos', 'outros'.
 */
export function validateModalidadeFII(mod: unknown): ModalidadeFII | null {
  if (typeof mod !== 'string') return null;
  const limpo = mod
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (limpo === 'tijolo' || limpo === 'imoveis' || limpo === 'imovel') return 'tijolo';
  if (limpo === 'papel' || limpo === 'cri' || limpo === 'recebiveis') return 'papel';
  if (limpo === 'hibrido' || limpo === 'misto') return 'hibrido';
  if (limpo === 'fundo_de_fundos' || limpo === 'fundodefundos' || limpo === 'fof' || limpo === 'fofs') return 'fundo_de_fundos';
  if (limpo === 'outros' || limpo === 'outro') return 'outros';
  return null;
}

/**
 * Validação estrita de tipo de FIAGRO (CC02 - Seção 3.4)
 * Aceita: 'CRA', 'Terras', 'Participações', 'Misto', 'Não classificado'.
 */
export function validateTipoFIAGRO(tipo: unknown): TipoFIAGRO | null {
  if (typeof tipo !== 'string') return null;
  const limpo = tipo
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (limpo === 'cra' || limpo === 'credito' || limpo === 'fiagro-cra') return 'CRA';
  if (limpo === 'terras' || limpo === 'imoveis' || limpo === 'imoveis rurais' || limpo === 'fiagro-fii') return 'Terras';
  if (limpo === 'participacoes' || limpo === 'equity' || limpo === 'fip-agro' || limpo === 'fiagro-fip') return 'Participações';
  if (limpo === 'misto' || limpo === 'hibrido') return 'Misto';
  if (limpo === 'nao classificado' || limpo === 'nao-classificado') return 'Não classificado';
  return null;
}

/**
 * Valida formato do ticker da B3 (ex: PETR4, BBAS3, KNCR11, VGIA11)
 * Padrão: 4 letras seguidas de 1 a 2 dígitos numéricos
 */
export function normalizeTicker(ticker: unknown): string | null {
  if (typeof ticker !== 'string') return null;
  const limpo = ticker.toUpperCase().trim();
  // Padrão B3: 4 caracteres alfanuméricos + 1 a 2 dígitos, com letra final
  // opcional. Cobre os formatos reais do cadastro de instrumentos, incl.
  // tickers iniciados por dígito (0FEA11, 2WAV3) e com sufixo de classe
  // (LTEL3B, FKEN11B), além dos comuns (PETR4, BBAS3, KNCR11, B3SA3).
  const regexTicker = /^[A-Z0-9]{4}[0-9]{1,2}[A-Z]?$/;
  if (!regexTicker.test(limpo)) return null;
  return limpo;
}

/**
 * REGRA ÚNICA DE FORMATO NUMÉRICO — pt-BR (CC03.2, item crítico 2)
 *
 * Existe UMA única interpretação de texto numérico em toda a plataforma:
 *   - vírgula (,) = separador DECIMAL
 *   - ponto (.) = separador de MILHAR
 *
 * Formatos ACEITOS:
 *   "1.234,56" -> 1234.56 | "1234,56" -> 1234.56 | "1,234" -> 1.234
 *   "1.234.567,89" -> 1234567.89 | "1.234.567" -> 1234567 | "1234" -> 1234
 *   "25.50", "1.5", "6.3200" e "0.0094" -> 25.5, 1.5, 6.32 e 0.0094 (ponto decimal com
 *   1, 2 ou 4+ dígitos NÃO é ambíguo: grupos de milhar pt-BR têm sempre 3 dígitos)
 *
 * Formatos REJEITADOS (retorna null — nunca interpretar silenciosamente):
 *   "1.234" e "12.345": ponto seguido de exatamente 3 dígitos, sem vírgula — pode ser
 *   1,234 (decimal) ou 1.234 (milhar pt-BR). Interpretar erra o valor por 1000×.
 *   "1,234.56": formato internacional (vírgula de milhar + ponto decimal) — fora da regra.
 *   "1.234.56": agrupamento de milhar inválido (último grupo com 2 dígitos).
 *
 * Quando um valor é rejeitado, o chamador deve tratá-lo como dado inválido/ausente
 * (nunca como zero) e, quando houver interface com o usuário, informar o formato
 * esperado: "Use o formato brasileiro: 1.234,56".
 *
 * Retorna a representação canônica com ponto decimal (ex.: "1234.56") ou null.
 */
export function normalizarTextoNumericoPtBr(texto: string): string | null {
  const limpo = texto.trim();
  if (limpo === '') return null;

  const contagemVirgulas = (limpo.match(/,/g) || []).length;
  const contagemPontos = (limpo.match(/\./g) || []).length;

  // Ambos os separadores: só o padrão pt-BR (milhar com ponto + decimal com vírgula).
  if (contagemVirgulas > 0 && contagemPontos > 0) {
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(limpo)) {
      return limpo.replace(/\./g, '').replace(',', '.');
    }
    return null;
  }

  // Só vírgula: uma única vírgula decimal.
  if (contagemVirgulas > 0) {
    if (contagemVirgulas === 1 && /^-?\d+,\d+$/.test(limpo)) {
      return limpo.replace(',', '.');
    }
    return null;
  }

  // Só ponto:
  if (contagemPontos > 0) {
    // Vários pontos: só agrupamento de milhar pt-BR válido (grupos de 3 dígitos).
    if (contagemPontos > 1) {
      if (/^-?\d{1,3}(\.\d{3})+$/.test(limpo)) {
        return limpo.replace(/\./g, '');
      }
      return null;
    }
    // Um único ponto com exatamente 3 dígitos ("1.234", "12.345") é AMBÍGUO:
    // pode ser decimal (1,234) ou milhar pt-BR (1234). Rejeitar, nunca adivinhar.
    // Qualquer outra quantidade de dígitos (1, 2 ou 4+, ex.: "25.50", "6.3200",
    // "0.0094") NÃO pode ser milhar pt-BR — grupos de milhar têm sempre 3 dígitos
    // — então é decimal sem ambiguidade.
    if (/^-?\d+\.\d{3}$/.test(limpo)) {
      return null;
    }
    if (/^-?\d+\.\d+$/.test(limpo)) {
      return limpo;
    }
    return null;
  }

  // Só dígitos.
  if (/^-?\d+$/.test(limpo)) return limpo;
  return null;
}

/**
 * Parsing numérico estrito (rejeita NaN, Infinity, '25abc', strings parcialmente numéricas)
 * Aplica a REGRA ÚNICA pt-BR (ver normalizarTextoNumericoPtBr): "1.234" e "12.345" são
 * ambíguos e retornam null — o chamador deve informar o formato esperado ao usuário.
 */
export function parseStrictNumber(val: unknown, permitirNegativo = false): number | null {
  if (val === null || val === undefined) return null;

  if (typeof val === 'number') {
    if (isNaN(val) || !isFinite(val)) return null;
    if (!permitirNegativo && val < 0) return null;
    return val;
  }

  if (typeof val === 'string') {
    const normalizado = normalizarTextoNumericoPtBr(val);
    if (normalizado === null) return null;

    const num = Number(normalizado);
    if (isNaN(num) || !isFinite(num)) return null;
    if (!permitirNegativo && num < 0) return null;
    return num;
  }

  return null;
}

/**
 * Parsing estrito de quantidade como INTEIRO POSITIVO E SEGURO
 * Rejeita decimais como 10.5, negativos, zero, letras e NaN
 */
export function parseStrictInteger(val: unknown): number | null {
  if (val === null || val === undefined) return null;

  if (typeof val === 'number') {
    if (!Number.isSafeInteger(val) || val <= 0) return null;
    return val;
  }

  if (typeof val === 'string') {
    const limpo = val.trim();
    if (!/^\d+$/.test(limpo)) return null;
    const num = Number(limpo);
    if (!Number.isSafeInteger(num) || num <= 0) return null;
    return num;
  }

  return null;
}

/**
 * Validação rigorosa de um ativo fundamentalista
 */
export function validateAtivo(raw: any): { valido: boolean; ativo?: AtivoFundamentalista; motivo?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valido: false, motivo: 'Registro não é um objeto JSON válido.' };
  }

  const ticker = normalizeTicker(raw.ticker);
  if (!ticker) {
    return { valido: false, motivo: `Ticker inválido ou ausente: "${raw.ticker}". Padrão esperado: 4 letras e 1-2 números (ex: PETR4, BBAS3, KNCR11).` };
  }

  const classe = validateClasse(raw.classe);
  if (!classe) {
    return { valido: false, motivo: `Classe inválida para ${ticker}: "${raw.classe}". Classes permitidas: AÇÃO, FII e FIAGRO.` };
  }

  const nome = sanitizeString(raw.nome);
  if (!nome) {
    return { valido: false, motivo: `Nome do ativo ${ticker} não pode ser vazio.` };
  }

  const cotacao = parseStrictNumber(raw.cotacao, false);
  if (cotacao === null) {
    return { valido: false, motivo: `Cotação do ativo ${ticker} inválida ou não numérica: "${raw.cotacao}".` };
  }

  let lpa: number | null = null;
  if (raw.lpa !== undefined && raw.lpa !== null && String(raw.lpa).trim() !== '' && String(raw.lpa).trim() !== '—' && String(raw.lpa).trim() !== '-') {
    const parsedLpa = parseStrictNumber(raw.lpa, true);
    if (parsedLpa === null) {
      return { valido: false, motivo: `LPA do ativo ${ticker} inválido: "${raw.lpa}".` };
    }
    lpa = parsedLpa;
  }

  let vpa: number | null = null;
  if (raw.vpa !== undefined && raw.vpa !== null && String(raw.vpa).trim() !== '' && String(raw.vpa).trim() !== '—' && String(raw.vpa).trim() !== '-') {
    const parsedVpa = parseStrictNumber(raw.vpa, true);
    if (parsedVpa === null) {
      return { valido: false, motivo: `VPA do ativo ${ticker} inválido: "${raw.vpa}".` };
    }
    vpa = parsedVpa;
  }

  let dpa: number | null = null;
  if (raw.dpa !== undefined && raw.dpa !== null && String(raw.dpa).trim() !== '' && String(raw.dpa).trim() !== '—' && String(raw.dpa).trim() !== '-') {
    const parsedDpa = parseStrictNumber(raw.dpa, false);
    if (parsedDpa === null) {
      return { valido: false, motivo: `DPA (proventos) do ativo ${ticker} inválido ou negativo: "${raw.dpa}".` };
    }
    dpa = parsedDpa;
  }

  const origem = sanitizeString(raw.origem, '');
  const dataReferencia = sanitizeString(raw.dataReferencia, '');
  const cotacaoData =
    typeof raw.cotacaoData === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.cotacaoData.trim())
      ? raw.cotacaoData.trim()
      : undefined;

  return {
    valido: true,
    ativo: {
      ticker,
      nome,
      classe,
      cotacao,
      ...(cotacaoData ? { cotacaoData } : {}),
      lpa,
      vpa,
      dpa,
      origem,
      dataReferencia
    }
  };
}

/**
 * Validação rigorosa de Ficha Financeira por Classe (CC02 - Seção 3)
 */
export function validateFichaFinanceira(raw: any): {
  valido: boolean;
  ficha?: FichaFinanceiraCompleta;
  motivo?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valido: false, motivo: 'Ficha financeira não é um objeto JSON válido.' };
  }

  const ticker = normalizeTicker(raw.ticker);
  if (!ticker) {
    return { valido: false, motivo: `Ticker da ficha inválido ou ausente: "${raw.ticker}".` };
  }

  const classe = validateClasse(raw.classe);
  if (!classe) {
    return { valido: false, motivo: `Classe inválida para a ficha de ${ticker}: "${raw.classe}".` };
  }

  const nome = sanitizeString(raw.nome, ticker);
  const cotacao = parseStrictNumber(raw.cotacao, false);
  if (cotacao === null) {
    return { valido: false, motivo: `Cotação da ficha de ${ticker} inválida ou ausente: "${raw.cotacao}".` };
  }

  const cotacaoManual = Boolean(raw.cotacaoManual);
  const dataReferencia = sanitizeString(raw.dataReferencia, '');
  const origem = sanitizeString(raw.origem, '');
  const observacoes = sanitizeString(raw.observacoes, '');
  const dataAtualizacao = sanitizeString(raw.dataAtualizacao, new Date().toISOString());

  const ficha: FichaFinanceiraCompleta = {
    id: sanitizeString(raw.id, `ficha_${ticker}`),
    ticker,
    nome,
    classe,
    cotacao,
    cotacaoManual,
    dataReferencia,
    origem,
    observacoes,
    dataAtualizacao
  };

  if (classe === 'AÇÃO') {
    const rawAcao = raw.dadosAcao || {};
    const lpa = parseStrictNumber(rawAcao.lpa ?? raw.lpa, true);
    const vpa = parseStrictNumber(rawAcao.vpa ?? raw.vpa, true);
    const dpa = parseStrictNumber(rawAcao.dpa ?? raw.dpa, true);

    ficha.dadosAcao = {
      cotacao,
      lpa,
      vpa,
      dpa,
      lucroLiquido: parseStrictNumber(rawAcao.lucroLiquido, true),
      receitaLiquida: parseStrictNumber(rawAcao.receitaLiquida, true),
      ebitda: parseStrictNumber(rawAcao.ebitda, true),
      patrimonioLiquido: parseStrictNumber(rawAcao.patrimonioLiquido, true),
      dividaLiquida: parseStrictNumber(rawAcao.dividaLiquida, true)
    };
  } else if (classe === 'FII') {
    const rawFII = raw.dadosFII || {};
    const rawMod = rawFII.modalidade || raw.modalidade || 'tijolo';
    const modalidade = validateModalidadeFII(rawMod);
    if (!modalidade) {
      return { valido: false, motivo: `Modalidade de FII inválida para ${ticker}: "${rawMod}". Aceitas: tijolo, papel, hibrido, fundo_de_fundos, outros.` };
    }

    const vpa = parseStrictNumber(rawFII.valorPatrimonialCota ?? rawFII.tijolo?.valorPatrimonialCota ?? rawFII.papel?.valorPatrimonialCota ?? raw.vpa, true);

    ficha.dadosFII = {
      modalidade,
      tijolo: modalidade === 'tijolo' ? {
        valorPatrimonialCota: vpa,
        cotacao,
        receitaImobiliaria: parseStrictNumber(rawFII.tijolo?.receitaImobiliaria ?? rawFII.receitaImobiliaria, true),
        resultadoDistribuivel: parseStrictNumber(rawFII.tijolo?.resultadoDistribuivel ?? rawFII.resultadoDistribuivel, true),
        vacanciaFisica: parseStrictNumber(rawFII.tijolo?.vacanciaFisica ?? rawFII.vacanciaFisica, false),
        vacanciaFinanceira: parseStrictNumber(rawFII.tijolo?.vacanciaFinanceira ?? rawFII.vacanciaFinanceira, false),
        noi: parseStrictNumber(rawFII.tijolo?.noi ?? rawFII.noi, true),
        capRate: parseStrictNumber(rawFII.tijolo?.capRate ?? rawFII.capRate, false),
        qtdImoveis: parseStrictInteger(rawFII.tijolo?.qtdImoveis ?? rawFII.qtdImoveis),
        areaBrutaLocavel: parseStrictNumber(rawFII.tijolo?.areaBrutaLocavel ?? rawFII.areaBrutaLocavel, false),
        concentracaoMaiorImovel: parseStrictNumber(rawFII.tijolo?.concentracaoMaiorImovel ?? rawFII.concentracaoMaiorImovel, false),
        concentracaoMaiorLocatario: parseStrictNumber(rawFII.tijolo?.concentracaoMaiorLocatario ?? rawFII.concentracaoMaiorLocatario, false),
        prazoMedioContratos: parseStrictNumber(rawFII.tijolo?.prazoMedioContratos ?? rawFII.prazoMedioContratos, false),
        percentualContratosTipicos: parseStrictNumber(rawFII.tijolo?.percentualContratosTipicos ?? rawFII.percentualContratosTipicos, false),
        percentualContratosAtipicos: parseStrictNumber(rawFII.tijolo?.percentualContratosAtipicos ?? rawFII.percentualContratosAtipicos, false)
      } : undefined,
      papel: modalidade === 'papel' ? {
        valorPatrimonialCota: vpa,
        cotacao,
        resultadoDistribuivel: parseStrictNumber(rawFII.papel?.resultadoDistribuivel ?? rawFII.resultadoDistribuivel, true),
        saldoCRI: parseStrictNumber(rawFII.papel?.saldoCRI ?? rawFII.saldoCRI, false),
        percentualCDI: parseStrictNumber(rawFII.papel?.percentualCDI ?? rawFII.percentualCDI, false),
        percentualIPCA: parseStrictNumber(rawFII.papel?.percentualIPCA ?? rawFII.percentualIPCA, false),
        outrosIndexadores: sanitizeString(rawFII.papel?.outrosIndexadores ?? rawFII.outrosIndexadores, ''),
        taxaMediaCarteira: sanitizeString(rawFII.papel?.taxaMediaCarteira ?? rawFII.taxaMediaCarteira, ''),
        spreadMedio: parseStrictNumber(rawFII.papel?.spreadMedio ?? rawFII.spreadMedio, true),
        ltv: parseStrictNumber(rawFII.papel?.ltv ?? rawFII.ltv, false),
        inadimplencia: parseStrictNumber(rawFII.papel?.inadimplencia ?? rawFII.inadimplencia, false),
        atrasos: sanitizeString(rawFII.papel?.atrasos ?? rawFII.atrasos, ''),
        concentracaoMaiorDevedor: parseStrictNumber(rawFII.papel?.concentracaoMaiorDevedor ?? rawFII.concentracaoMaiorDevedor, false),
        subordinacao: sanitizeString(rawFII.papel?.subordinacao ?? rawFII.subordinacao, ''),
        garantias: sanitizeString(rawFII.papel?.garantias ?? rawFII.garantias, ''),
        reservasAcumuladas: parseStrictNumber(rawFII.papel?.reservasAcumuladas ?? rawFII.reservasAcumuladas, true)
      } : undefined,
      outros: (modalidade !== 'tijolo' && modalidade !== 'papel') ? {
        valorPatrimonialCota: vpa,
        cotacao,
        resultadoDistribuivel: parseStrictNumber(rawFII.outros?.resultadoDistribuivel ?? rawFII.resultadoDistribuivel, true),
        participacaoAtivos: sanitizeString(rawFII.outros?.participacaoAtivos ?? rawFII.participacaoAtivos, ''),
        descricao: sanitizeString(rawFII.outros?.descricao ?? rawFII.descricao, '')
      } : undefined
    };
  } else if (classe === 'FIAGRO') {
    const rawFIAGRO = raw.dadosFIAGRO || {};
    const rawTipo = rawFIAGRO.tipoFiagro || raw.tipoFiagro || 'Não classificado';
    const tipoFiagro = validateTipoFIAGRO(rawTipo);
    if (!tipoFiagro) {
      return { valido: false, motivo: `Tipo de FIAGRO inválido para ${ticker}: "${rawTipo}". Aceitos: CRA, Terras, Participações, Misto, Não classificado.` };
    }

    const vpa = parseStrictNumber(rawFIAGRO.vpa ?? raw.vpa, true);

    ficha.dadosFIAGRO = {
      tipoFiagro,
      patrimonioLiquido: parseStrictNumber(rawFIAGRO.patrimonioLiquido, true),
      vpa,
      cotacao,
      resultadoDistribuivel: parseStrictNumber(rawFIAGRO.resultadoDistribuivel, true),
      distribuicaoPorCota: parseStrictNumber(rawFIAGRO.distribuicaoPorCota ?? raw.dpa, false),
      reservasAcumuladas: parseStrictNumber(rawFIAGRO.reservasAcumuladas, true),
      exposicaoCreditoAgro: parseStrictNumber(rawFIAGRO.exposicaoCreditoAgro, false),
      exposicaoCRAs: parseStrictNumber(rawFIAGRO.exposicaoCRAs, false),
      cadeiaProdutiva: sanitizeString(rawFIAGRO.cadeiaProdutiva, ''),
      concentracaoMaiorDevedor: parseStrictNumber(rawFIAGRO.concentracaoMaiorDevedor, false),
      inadimplencia: parseStrictNumber(rawFIAGRO.inadimplencia, false),
      operacoesEmAtraso: sanitizeString(rawFIAGRO.operacoesEmAtraso, ''),
      renegociacoes: sanitizeString(rawFIAGRO.renegociacoes, ''),
      garantias: sanitizeString(rawFIAGRO.garantias, ''),
      ltv: parseStrictNumber(rawFIAGRO.ltv, false),
      indexadores: sanitizeString(rawFIAGRO.indexadores, ''),
      taxasSpreads: sanitizeString(rawFIAGRO.taxasSpreads, ''),
      prazoMedio: sanitizeString(rawFIAGRO.prazoMedio, ''),
      riscoClimaticoCommodities: sanitizeString(rawFIAGRO.riscoClimaticoCommodities, '')
    };
  }

  return { valido: true, ficha };
}

let monotonicIdCounter = 0;

export interface GeneratedIdInfo {
  id: string;
  garantiaCriptografica: boolean;
  metodo: 'crypto.randomUUID' | 'crypto.getRandomValues' | 'sequencial_entropia_controlada';
}

/**
 * Geração de identificadores estáveis e seguros (CC01.1.3 - Correção 04)
 * Prioridade 1: crypto.randomUUID()
 * Prioridade 2: crypto.getRandomValues() (UUID v4 canônico RFC 4122)
 * Prioridade 3: Estratégia sequencial controlada com timestamp de alta resolução,
 *               contador monotônico e verificação estrita de colisões contra idsExistentes.
 *               NUNCA utiliza Math.random() como garantia de unicidade.
 */
export function gerarIdentificadorEstavel(
  prefix = 'pos',
  idsExistentes: Set<string> = new Set()
): GeneratedIdInfo {
  // 1. Prioridade 1: crypto.randomUUID()
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      const uuid = crypto.randomUUID();
      if (!idsExistentes.has(uuid)) {
        return { id: uuid, garantiaCriptografica: true, metodo: 'crypto.randomUUID' };
      }
    } catch {}
  }

  // 2. Prioridade 2: crypto.getRandomValues() (UUID v4 canônico RFC 4122)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    try {
      const bytes = new Uint8Array(16);
      for (let attempt = 0; attempt < 50; attempt++) {
        crypto.getRandomValues(bytes);
        // Ajustar bits para UUID v4
        bytes[6] = (bytes[6] & 0x0f) | 0x40; // Versão 4
        bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variante RFC 4122
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
        if (!idsExistentes.has(uuid)) {
          return { id: uuid, garantiaCriptografica: true, metodo: 'crypto.getRandomValues' };
        }
      }
    } catch {}
  }

  // 3. Prioridade 3: Fallback controlado sem API criptográfica
  // Rejeita qualquer colisão e informa limitação do ambiente
  for (let attempt = 0; attempt < 1000; attempt++) {
    monotonicIdCounter = (monotonicIdCounter + 1) % 1000000;
    const ts = Date.now().toString(36);
    const counterStr = monotonicIdCounter.toString(36).padStart(4, '0');
    const perf = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? Math.floor(performance.now() * 1000).toString(36)
      : '0';
    const candidato = `${prefix}_${ts}_${perf}_${counterStr}`;
    if (!idsExistentes.has(candidato)) {
      return { id: candidato, garantiaCriptografica: false, metodo: 'sequencial_entropia_controlada' };
    }
  }

  throw new Error('Falha crítica: Incapaz de gerar identificador único sem colisão no ambiente atual.');
}

/**
 * Validação rigorosa de posição na carteira com suporte a ID estável e persistente
 */
export function validatePosicao(
  raw: any,
  idsVistos?: Set<string>
): { valido: boolean; posicao?: PosicaoCarteira; motivo?: string; gerouNovoId?: boolean } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valido: false, motivo: 'Posição não é um objeto JSON válido.' };
  }

  const ticker = normalizeTicker(raw.ticker);
  if (!ticker) {
    return { valido: false, motivo: `Ticker de posição inválido: "${raw.ticker}".` };
  }

  const qtd = parseStrictInteger(raw.qtd);
  if (qtd === null) {
    return { valido: false, motivo: `Quantidade para ${ticker} deve ser um número inteiro positivo (> 0). Valor recebido: "${raw.qtd}".` };
  }

  const pm = parseStrictNumber(raw.pm, false);
  if (pm === null || pm <= 0) {
    return { valido: false, motivo: `Preço médio para ${ticker} deve ser um valor numérico positivo (> R$ 0,00). Valor recebido: "${raw.pm}".` };
  }

  let id = sanitizeString(raw.id);
  let gerouNovoId = false;

  if (!id) {
    const infoId = gerarIdentificadorEstavel(`pos_${ticker}`, idsVistos || new Set());
    id = infoId.id;
    gerouNovoId = true;
  } else if (idsVistos && idsVistos.has(id)) {
    return { valido: false, gerouNovoId: false, motivo: `Identificador duplicado detectado na posição: ${id}` };
  }

  const dataRegistro = sanitizeString(raw.dataRegistro, new Date().toISOString().slice(0, 10));
  const observacao = sanitizeString(raw.observacao, '');

  return {
    valido: true,
    gerouNovoId,
    posicao: {
      id,
      ticker,
      qtd,
      pm,
      dataRegistro,
      observacao
    }
  };
}

/**
 * Validação rigorosa de parâmetros do simulador de juros compostos
 */
export function validarParametrosSimulador(
  inicialRaw: unknown,
  aporteRaw: unknown,
  taxaRaw: unknown,
  anosRaw: unknown
): SimuladorValidationResult {
  const erros: SimuladorValidationResult['erros'] = {};

  const inicial = parseStrictNumber(inicialRaw, false);
  if (inicial === null) {
    erros.inicial = 'Patrimônio inicial inválido. Deve ser um número maior ou igual a zero.';
  } else if (inicial > 100_000_000_000) {
    erros.inicial = 'Patrimônio inicial excede o limite máximo permitido (R$ 100 bilhões).';
  }

  const aporte = parseStrictNumber(aporteRaw, false);
  if (aporte === null) {
    erros.aporte = 'Aporte mensal inválido. Deve ser um número maior ou igual a zero.';
  } else if (aporte > 10_000_000_000) {
    erros.aporte = 'Aporte mensal excede o limite máximo permitido (R$ 10 bilhões).';
  }

  const taxa = parseStrictNumber(taxaRaw, true);
  if (taxa === null) {
    erros.taxa = 'Taxa de rentabilidade anual inválida. Deve ser um número (ex: 10.0 ou 10,0).';
  } else if (taxa < -50 || taxa > 500) {
    erros.taxa = 'A taxa anual deve estar entre -50% e +500% ao ano.';
  }

  const anos = parseStrictInteger(anosRaw);
  if (anos === null) {
    erros.anos = 'Prazo em anos inválido. Deve ser um número inteiro positivo maior que zero.';
  } else if (anos > 50) {
    erros.anos = 'O prazo máximo permitido é de 50 anos (600 meses) para prevenir distorções e overflow numérico.';
  }

  const valido = Object.keys(erros).length === 0;
  return { valido, erros };
}

/**
 * Whitelist oficial de versões homologadas para backup e estado (CC01.1.3 - Correção 06)
 */
export const VERSOES_HOMOLOGADAS = [
  '1.0.0-CC03.1.1 — CORREÇÃO E HOMOLOGAÇÃO DO IMPORTADOR DE BASES PÚBLICAS B3 + CVM',
  '1.0.0-CC03.1.1 CANDIDATA',
  '1.0.0-CC03.1.1',
  '1.0.0-CC03.1 — IMPORTADOR DE BASES PÚBLICAS B3 + CVM',
  '1.0.0-CC03.1 CANDIDATA',
  '1.0.0-CC03.1',
  '1.0.0-CC02.1.3 CANDIDATA',
  '1.0.0-CC02.1.3',
  '1.0.0-CC02.1.2 CANDIDATA',
  '1.0.0-CC02.1.2',
  '1.0.0-CC02.1.1 CANDIDATA',
  '1.0.0-CC02.1.1',
  '1.0.0-CC02.1 CANDIDATA',
  '1.0.0-CC02.1',
  '1.0.0-CC02.0 CANDIDATA',
  '1.0.0-CC02.0',
  '1.0.0-CC02',
  '1.0.0-CC01.4',
  '1.0.0-CC01.3',
  '1.0.0-CC01.2',
  '1.0.0-CC01.1',
  '1.0.0-CC01',
  '1.0.0',
  '1.0',
  1
];

/**
 * Funções de Normalização e Comparação Integral Determinística (CC01.1.3 - Correção 01)
 */
export function normalizarAtivo(a: AtivoFundamentalista) {
  return {
    ticker: String(a.ticker).trim().toUpperCase(),
    nome: String(a.nome).trim(),
    classe: a.classe,
    cotacao: Number(a.cotacao),
    lpa: a.lpa === null || a.lpa === undefined ? null : Number(a.lpa),
    vpa: a.vpa === null || a.vpa === undefined ? null : Number(a.vpa),
    dpa: a.dpa === null || a.dpa === undefined ? null : Number(a.dpa),
    origem: String(a.origem || '').trim(),
    dataReferencia: String(a.dataReferencia || '').trim()
  };
}

export function normalizarPosicao(p: PosicaoCarteira) {
  return {
    id: String(p.id).trim(),
    ticker: String(p.ticker).trim().toUpperCase(),
    qtd: Number(p.qtd),
    pm: Number(p.pm),
    dataRegistro: String(p.dataRegistro || '').trim(),
    observacao: String(p.observacao || '').trim()
  };
}

function numOuNullIgual(v1: number | null, v2: number | null): boolean {
  if (v1 === null && v2 === null) return true;
  if (v1 === null || v2 === null) return false;
  return Math.abs(v1 - v2) < 1e-9;
}

export function compararAtivosIntegrais(a1: AtivoFundamentalista, a2: AtivoFundamentalista): boolean {
  const n1 = normalizarAtivo(a1);
  const n2 = normalizarAtivo(a2);
  return (
    n1.ticker === n2.ticker &&
    n1.nome === n2.nome &&
    n1.classe === n2.classe &&
    Math.abs(n1.cotacao - n2.cotacao) < 1e-9 &&
    numOuNullIgual(n1.lpa, n2.lpa) &&
    numOuNullIgual(n1.vpa, n2.vpa) &&
    numOuNullIgual(n1.dpa, n2.dpa) &&
    n1.origem === n2.origem &&
    n1.dataReferencia === n2.dataReferencia
  );
}

export function compararPosicoesIntegrais(p1: PosicaoCarteira, p2: PosicaoCarteira): boolean {
  const n1 = normalizarPosicao(p1);
  const n2 = normalizarPosicao(p2);
  return (
    n1.id === n2.id &&
    n1.ticker === n2.ticker &&
    n1.qtd === n2.qtd &&
    Math.abs(n1.pm - n2.pm) < 1e-9 &&
    n1.dataRegistro === n2.dataRegistro &&
    n1.observacao === n2.observacao
  );
}

export function compararEstadosIntegrais(
  esperado: { biblioteca: AtivoFundamentalista[]; carteira: PosicaoCarteira[] },
  gravado: { biblioteca: AtivoFundamentalista[]; carteira: PosicaoCarteira[] }
): { confere: boolean; divergencias: string[] } {
  const divergencias: string[] = [];

  if (esperado.biblioteca.length !== gravado.biblioteca.length) {
    divergencias.push(`Quantidade de ativos divergente: esperado ${esperado.biblioteca.length}, gravado ${gravado.biblioteca.length}`);
  }
  if (esperado.carteira.length !== gravado.carteira.length) {
    divergencias.push(`Quantidade de posições divergente: esperado ${esperado.carteira.length}, gravado ${gravado.carteira.length}`);
  }

  const mapBibGravada = new Map(gravado.biblioteca.map((b) => [b.ticker, b]));
  for (const expBib of esperado.biblioteca) {
    const gravBib = mapBibGravada.get(expBib.ticker);
    if (!gravBib) {
      divergencias.push(`Ativo ${expBib.ticker} ausente nos dados gravados.`);
    } else if (!compararAtivosIntegrais(expBib, gravBib)) {
      if (Math.abs(expBib.cotacao - gravBib.cotacao) >= 1e-9) {
        divergencias.push(`Divergência de cotação em ${expBib.ticker}: esperado ${expBib.cotacao}, gravado ${gravBib.cotacao}`);
      }
      if (!numOuNullIgual(expBib.lpa, gravBib.lpa)) {
        divergencias.push(`Divergência de LPA em ${expBib.ticker}: esperado ${expBib.lpa}, gravado ${gravBib.lpa}`);
      }
      if (!numOuNullIgual(expBib.vpa, gravBib.vpa)) {
        divergencias.push(`Divergência de VPA em ${expBib.ticker}: esperado ${expBib.vpa}, gravado ${gravBib.vpa}`);
      }
      if (!numOuNullIgual(expBib.dpa, gravBib.dpa)) {
        divergencias.push(`Divergência de DPA em ${expBib.ticker}: esperado ${expBib.dpa}, gravado ${gravBib.dpa}`);
      }
      if (expBib.nome !== gravBib.nome) {
        divergencias.push(`Divergência de nome em ${expBib.ticker}: esperado "${expBib.nome}", gravado "${gravBib.nome}"`);
      }
      if (expBib.classe !== gravBib.classe) {
        divergencias.push(`Divergência de classe em ${expBib.ticker}: esperado ${expBib.classe}, gravado ${gravBib.classe}`);
      }
      if ((expBib.origem || '') !== (gravBib.origem || '')) {
        divergencias.push(`Divergência de origem em ${expBib.ticker}: esperado "${expBib.origem || ''}", gravado "${gravBib.origem || ''}"`);
      }
      if (expBib.nome !== gravBib.nome) {
        divergencias.push(`Divergência de nome em ${expBib.ticker}: esperado "${expBib.nome}", gravado "${gravBib.nome}"`);
      }
      if (expBib.classe !== gravBib.classe) {
        divergencias.push(`Divergência de classe em ${expBib.ticker}: esperado ${expBib.classe}, gravado ${gravBib.classe}`);
      }
      if ((expBib.origem || '') !== (gravBib.origem || '')) {
        divergencias.push(`Divergência de origem em ${expBib.ticker}: esperado "${expBib.origem || ''}", gravado "${gravBib.origem || ''}"`);
      }
      if ((expBib.dataReferencia || '') !== (gravBib.dataReferencia || '')) {
        divergencias.push(`Divergência de dataReferencia em ${expBib.ticker}: esperado "${expBib.dataReferencia || ''}", gravado "${gravBib.dataReferencia || ''}"`);
      }
    }
  }

  const mapCartGravada = new Map(gravado.carteira.map((c) => [c.id, c]));
  for (const expCart of esperado.carteira) {
    const gravCart = mapCartGravada.get(expCart.id);
    if (!gravCart) {
      divergencias.push(`Posição ID ${expCart.id} (${expCart.ticker}) ausente nos dados gravados.`);
    } else if (!compararPosicoesIntegrais(expCart, gravCart)) {
      if (expCart.qtd !== gravCart.qtd) {
        divergencias.push(`Divergência de quantidade em ${expCart.ticker} (ID ${expCart.id}): esperado ${expCart.qtd}, gravado ${gravCart.qtd}`);
      }
      if (Math.abs(expCart.pm - gravCart.pm) >= 1e-9) {
        divergencias.push(`Divergência de preço médio em ${expCart.ticker} (ID ${expCart.id}): esperado ${expCart.pm}, gravado ${gravCart.pm}`);
      }
      if (expCart.ticker !== gravCart.ticker) {
        divergencias.push(`Divergência de ticker na posição ID ${expCart.id}: esperado ${expCart.ticker}, gravado ${gravCart.ticker}`);
      }
      if (expCart.dataRegistro !== gravCart.dataRegistro) {
        divergencias.push(`Divergência de dataRegistro na posição ${expCart.ticker}`);
      }
    }
  }

  return {
    confere: divergencias.length === 0,
    divergencias
  };
}

/**
 * Validação estrita de conteúdo de arquivo de backup JSON (CC01.1.4 - Contrato Canônico)
 */
export function validateBackupContent(raw: any): BackupValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valido: false,
      erro: 'Arquivo JSON inválido. O conteúdo deve ser um objeto JSON formatado.',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: ['O arquivo de backup não contém um objeto JSON válido.'],
      posicoesInvalidas: []
    };
  }

  // 1. Identificador exato da aplicação
  const app = sanitizeString(raw.app);
  if (app !== 'Plataforma Fundamentalista B3') {
    return {
      valido: false,
      erro: 'Identificador de aplicação inválido ou ausente ("app"). O arquivo de backup deve pertencer exclusivamente à "Plataforma Fundamentalista B3".',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: [`Campo "app" inválido: "${raw.app}"`],
      posicoesInvalidas: []
    };
  }

  // 2. Contrato canônico de versão (CC01.1.4): aceita exclusivamente "version", rejeita se "schemaVersion" estiver presente.
  if (raw.schemaVersion !== undefined || raw.version === undefined || typeof raw.version !== 'string' || !VERSOES_HOMOLOGADAS.includes(raw.version)) {
    return {
      valido: false,
      // CC03.3 — item médio 13: a mensagem agora diz explicitamente que a
      // versão é desconhecida ou não homologada (antes, só "incompatível").
      erro: 'Cabeçalho incompatível: versão desconhecida ou não homologada. Informe exclusivamente "version" com uma versão homologada; "schemaVersion" não é aceito no backup.',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: ['Contrato de versão ausente, duplicado ou incompatível'],
      posicoesInvalidas: []
    };
  }
  const rawVersion = raw.version;

  // 3. Data de exportação ISO 8601 estrita e data real no calendário: YYYY-MM-DDTHH:mm:ss.sssZ
  const rawExportedAt = raw.exportedAt;
  const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  let dataValida = false;
  if (typeof rawExportedAt === 'string' && isoRegex.test(rawExportedAt)) {
    const timestamp = Date.parse(rawExportedAt);
    if (!isNaN(timestamp)) {
      const parsedDate = new Date(timestamp);
      if (!isNaN(parsedDate.getTime()) && parsedDate.toISOString() === rawExportedAt) {
        dataValida = true;
      }
    }
  }

  if (!dataValida) {
    return {
      valido: false,
      // CC03.3 — item médio 13: a mensagem agora cita o padrão ISO 8601
      // pelo nome, para o usuário saber qual formato usar.
      erro: 'Data de exportação ausente ou inválida. Formato obrigatório: ISO 8601 (YYYY-MM-DDTHH:mm:ss.sssZ).',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: [`Data de exportação inválida: "${rawExportedAt}"`],
      posicoesInvalidas: []
    };
  }

  // 4. Metadados canônicos obrigatórios
  if (!raw.metadata || typeof raw.metadata !== 'object' || Array.isArray(raw.metadata) ||
      !Number.isSafeInteger(raw.metadata.totalAtivos) ||
      !Number.isSafeInteger(raw.metadata.totalPosicoes) ||
      raw.metadata.formatVersion !== 1) {
    return {
      valido: false,
      erro: 'Metadados obrigatórios ausentes ou inválidos no backup.',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: ['Contrato de metadados inválido'],
      posicoesInvalidas: []
    };
  }

  // 5. Arrays canônicos obrigatórios
  if (!Array.isArray(raw.biblioteca) || !Array.isArray(raw.carteira)) {
    return {
      valido: false,
      erro: 'O backup deve conter exclusivamente os arrays canônicos "biblioteca" e "carteira".',
      totalLidosBiblioteca: 0,
      totalLidosCarteira: 0,
      ativosInvalidos: ['Arrays canônicos ausentes ou inválidos'],
      posicoesInvalidas: []
    };
  }

  const rawBiblioteca = raw.biblioteca;
  const rawCarteira = raw.carteira;

  if (raw.metadata.totalAtivos !== rawBiblioteca.length || raw.metadata.totalPosicoes !== rawCarteira.length) {
    return {
      valido: false,
      erro: 'Os totais declarados nos metadados não correspondem aos arrays do backup.',
      totalLidosBiblioteca: rawBiblioteca.length,
      totalLidosCarteira: rawCarteira.length,
      ativosInvalidos: [`Metadados declaram totalAtivos=${raw.metadata.totalAtivos}, mas array contém ${rawBiblioteca.length}`],
      posicoesInvalidas: [`Metadados declaram totalPosicoes=${raw.metadata.totalPosicoes}, mas array contém ${rawCarteira.length}`]
    };
  }

  // 6. Validação dos itens da biblioteca
  const bibliotecaValida: AtivoFundamentalista[] = [];
  const ativosInvalidos: string[] = [];
  const tickersVistos = new Set<string>();

  for (let i = 0; i < rawBiblioteca.length; i++) {
    const item = rawBiblioteca[i];
    const res = validateAtivo(item);
    if (res.valido && res.ativo) {
      if (tickersVistos.has(res.ativo.ticker)) {
        ativosInvalidos.push(`Item ${i + 1}: Ativo com ticker duplicado no backup: ${res.ativo.ticker}.`);
      } else {
        tickersVistos.add(res.ativo.ticker);
        bibliotecaValida.push(res.ativo);
      }
    } else {
      ativosInvalidos.push(`Item ${i + 1} da biblioteca: ${res.motivo || 'Registro corrompido'}`);
    }
  }

  // 7. Validação dos itens da carteira
  const carteiraValida: PosicaoCarteira[] = [];
  const posicoesInvalidas: string[] = [];
  const idsVistos = new Set<string>();

  for (let i = 0; i < rawCarteira.length; i++) {
    const item = rawCarteira[i];
    const res = validatePosicao(item, idsVistos);
    if (res.valido && res.posicao) {
      idsVistos.add(res.posicao.id);
      carteiraValida.push(res.posicao);
    } else {
      posicoesInvalidas.push(`Item ${i + 1} da carteira: ${res.motivo || 'Registro corrompido'}`);
    }
  }

  // Tolerância ZERO: Rejeitar backup inteiro se houver qualquer inconsistência
  if (ativosInvalidos.length > 0 || posicoesInvalidas.length > 0) {
    return {
      valido: false,
      erro: `O arquivo de backup contém inconsistências críticas (${ativosInvalidos.length} ativos inválidos, ${posicoesInvalidas.length} posições inválidas) e foi rejeitado para proteger seus dados.`,
      totalLidosBiblioteca: rawBiblioteca.length,
      totalLidosCarteira: rawCarteira.length,
      ativosInvalidos,
      posicoesInvalidas
    };
  }

  // 8. Validação opcional de fichas financeiras (CC02)
  let fichasValidas: any = undefined;
  if (Array.isArray(raw.fichas)) {
    const arr: FichaFinanceiraCompleta[] = [];
    for (let i = 0; i < raw.fichas.length; i++) {
      const resFicha = validateFichaFinanceira(raw.fichas[i]);
      if (resFicha.valido && resFicha.ficha) {
        arr.push(resFicha.ficha);
      }
    }
    if (arr.length > 0) fichasValidas = arr;
  } else if (raw.fichas && typeof raw.fichas === 'object') {
    const obj: Record<string, FichaFinanceiraCompleta> = {};
    for (const [k, v] of Object.entries(raw.fichas)) {
      const resFicha = validateFichaFinanceira(v);
      if (resFicha.valido && resFicha.ficha) {
        obj[k] = resFicha.ficha;
      }
    }
    if (Object.keys(obj).length > 0) fichasValidas = obj;
  }

  const historicoValido: FichaHistoricoItem[] = [];
  if (Array.isArray(raw.historicoFichas)) {
    for (let i = 0; i < raw.historicoFichas.length; i++) {
      const item = raw.historicoFichas[i];
      if (item && typeof item === 'object') {
        historicoValido.push(item);
      }
    }
  }

  const appSanitizado = sanitizeString(raw.app, 'Plataforma Fundamentalista B3');
  const versionSanitizada = sanitizeString(String(rawVersion), '1.0.0-CC02.0');
  const exportedAtSanitizado = sanitizeString(rawExportedAt, new Date().toISOString());

  return {
    valido: true,
    totalLidosBiblioteca: rawBiblioteca.length,
    totalLidosCarteira: rawCarteira.length,
    ativosInvalidos: [],
    posicoesInvalidas: [],
    dados: {
      app: appSanitizado,
      version: versionSanitizada,
      exportedAt: exportedAtSanitizado,
      metadata: {
        totalAtivos: bibliotecaValida.length,
        totalPosicoes: carteiraValida.length,
        formatVersion: 1
      },
      biblioteca: bibliotecaValida,
      carteira: carteiraValida,
      fichas: fichasValidas,
      historicoFichas: historicoValido.length > 0 ? historicoValido : undefined
    }
  };
}

/**
 * Remove símbolos de moeda (R$), percentual (%) e espaços extras antes do parsing numérico.
 * Aplica a REGRA ÚNICA pt-BR (ver normalizarTextoNumericoPtBr): "1.234" e "12.345" são
 * ambíguos e retornam null; o formato internacional "1,234.56" também é rejeitado.
 */
export function limparValorNumericoImportacao(val: unknown, permitirNegativo = false): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    if (isNaN(val) || !isFinite(val)) return null;
    if (!permitirNegativo && val < 0) return null;
    return val;
  }
  if (typeof val === 'string') {
    let limpo = val
      .replace(/R\$/gi, '')
      .replace(/%/g, '')
      .replace(/\s+/g, '')
      .replace(/\u00A0/g, '')
      .trim();

    if (
      limpo === '' ||
      limpo === '-' ||
      limpo === '—' ||
      limpo.toLowerCase() === 'null' ||
      limpo.toLowerCase() === 'nan' ||
      limpo.toLowerCase() === 'infinity' ||
      limpo.toLowerCase() === '-infinity' ||
      limpo.toLowerCase() === 'undefined'
    ) {
      return null;
    }

    // REGRA ÚNICA pt-BR (CC03.2, item crítico 2): valores ambíguos como "1.234"
    // são rejeitados (null) em vez de interpretados silenciosamente.
    const normalizado = normalizarTextoNumericoPtBr(limpo);
    if (normalizado === null) return null;

    const num = Number(normalizado);
    if (isNaN(num) || !isFinite(num)) return null;
    if (!permitirNegativo && num < 0) return null;
    return num;
  }
  return null;
}

export type TipoPresencaCampo = 'AUSENTE' | 'VAZIO' | 'ZERO_EXPLICITO' | 'VALOR' | 'INVALIDO';

export function analisarPresencaCampo(
  val: unknown,
  permitirNegativo = false
): {
  tipo: TipoPresencaCampo;
  valor: number | null;
  raw: unknown;
} {
  if (val === undefined) {
    return { tipo: 'AUSENTE', valor: null, raw: val };
  }
  if (val === null) {
    return { tipo: 'VAZIO', valor: null, raw: val };
  }
  if (typeof val === 'number') {
    if (isNaN(val) || !isFinite(val)) return { tipo: 'INVALIDO', valor: null, raw: val };
    if (!permitirNegativo && val < 0) return { tipo: 'INVALIDO', valor: null, raw: val };
    if (val === 0) return { tipo: 'ZERO_EXPLICITO', valor: 0, raw: val };
    return { tipo: 'VALOR', valor: val, raw: val };
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (s === '' || s === '-' || s === '—' || s.toLowerCase() === 'n/a' || s.toLowerCase() === 'na' || s.toLowerCase() === 'null') {
      return { tipo: 'VAZIO', valor: null, raw: val };
    }
    const num = limparValorNumericoImportacao(val, permitirNegativo);
    if (num === null) {
      return { tipo: 'INVALIDO', valor: null, raw: val };
    }
    if (num === 0) {
      return { tipo: 'ZERO_EXPLICITO', valor: 0, raw: val };
    }
    return { tipo: 'VALOR', valor: num, raw: val };
  }
  return { tipo: 'INVALIDO', valor: null, raw: val };
}

/**
 * Valida formato e consistência de data de referência para importação (DD/MM/AAAA, AAAA-MM-DD, MM/AAAA, AAAA-MM ou nTAAAA)
 */
export function validarDataReferenciaImportacao(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (s === '') return false;

  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const d = Number(brMatch[1]);
    const m = Number(brMatch[2]);
    const y = Number(brMatch[3]);
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  if (/^(0[1-9]|1[0-2])\/(19\d{2}|20\d{2}|2100)$/.test(s)) return true;
  if (/^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(s)) return true;
  if (/^[1-4]T(\d{2}|19\d{2}|20\d{2}|2100)$/i.test(s)) return true;

  return false;
}

/**
 * Normaliza o nome de uma coluna/chave de CSV ou JSON para o campo canônico
 */
export function mapearChaveImportacao(chaveBruta: string): string | null {
  if (typeof chaveBruta !== 'string') return null;
  const norm = chaveBruta
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '');

  if (['ticker', 'ativo', 'papel', 'codigo', 'cod', 'sigla', 'symbol'].includes(norm)) return 'ticker';
  if (['nome', 'empresa', 'razaosocial', 'razao', 'descricao', 'companhia', 'fundo'].includes(norm)) return 'nome';
  if (['classe', 'tipoativo', 'categoria', 'segmentoativo'].includes(norm)) return 'classe';
  if (['cotacao', 'preco', 'valor', 'precoatual', 'cotacaoatual', 'fechamento', 'ultimacotacao', 'price'].includes(norm)) return 'cotacao';
  if (['lpa', 'eps', 'lucroporacao', 'lucroacao'].includes(norm)) return 'lpa';
  if (['vpa', 'bvps', 'valorpatrimonial', 'vpacota', 'vpaporacao', 'vpaacao', 'valorpatrimonialcota'].includes(norm)) return 'vpa';
  if (['dpa', 'dps', 'dividendo', 'dividendos', 'provento', 'proventos', 'dpa12m', 'dividendoporacao'].includes(norm)) return 'dpa';
  if (['dy', 'dividendyield', 'yield', 'dy12m', 'dyanual'].includes(norm)) return 'dy';
  if (['pvp', 'precovpa', 'psobrevp'].includes(norm)) return 'pvp';
  if (['pl', 'pe', 'precolucro', 'psobrel'].includes(norm)) return 'pl';
  if (['origem', 'fonte', 'procedencia'].includes(norm)) return 'origem';
  if (['datareferencia', 'dataref', 'data', 'referencia', 'dataatualizacao', 'periodo'].includes(norm)) return 'dataReferencia';

  // AÇÕES
  if (['lucroliquido', 'lucroliq', 'lucro', 'netincome'].includes(norm)) return 'lucroLiquido';
  if (['receitaliquida', 'receitaliq', 'receita', 'netrevenue'].includes(norm)) return 'receitaLiquida';
  if (['ebitda', 'lajida'].includes(norm)) return 'ebitda';
  if (['patrimonioliquido', 'patrimonio', 'plcontabil', 'equity'].includes(norm)) return 'patrimonioLiquido';
  if (['dividaliquida', 'divida', 'netdebt'].includes(norm)) return 'dividaLiquida';
  if (['roe', 'retornosobrepatrimonio'].includes(norm)) return 'roe';
  if (['margemliquida', 'margem'].includes(norm)) return 'margemLiquida';
  if (['dividaliquidaebitda', 'dlebitda'].includes(norm)) return 'dividaLiquidaEbitda';

  // FII / FIAGRO
  if (['modalidade', 'modalidadefii', 'segmentofii'].includes(norm)) return 'modalidade';
  if (['tipofiagro', 'segmentofiagro'].includes(norm)) return 'tipoFiagro';

  // FII Tijolo
  if (['vacanciafisica', 'vacfisica', 'vacancia'].includes(norm)) return 'vacanciaFisica';
  if (['vacanciafinanceira', 'vacfinanceira'].includes(norm)) return 'vacanciaFinanceira';
  if (['noi', 'receitaoperacionalliquida'].includes(norm)) return 'noi';
  if (['caprate', 'caprateoperacional', 'taxacap'].includes(norm)) return 'capRate';
  if (['qtdimoveis', 'numeroimoveis', 'imoveis', 'totalimoveis'].includes(norm)) return 'qtdImoveis';
  if (['areabrutalocavel', 'abl', 'arealocavel'].includes(norm)) return 'areaBrutaLocavel';
  if (['concentracaomaiorimovel', 'maiorimovel'].includes(norm)) return 'concentracaoMaiorImovel';
  if (['concentracaomaiorlocatario', 'maiorlocatario'].includes(norm)) return 'concentracaoMaiorLocatario';
  if (['prazomediocontratos', 'prazocontratos', 'duracaocontratos', 'waf'].includes(norm)) return 'prazoMedioContratos';
  if (['percentualcontratostipicos', 'contratostipicos', 'tipicos'].includes(norm)) return 'percentualContratosTipicos';
  if (['percentualcontratosatipicos', 'contratosatipicos', 'atipicos'].includes(norm)) return 'percentualContratosAtipicos';

  // FII Papel / Crédito
  if (['saldocri', 'saldodevedorcris', 'saldocris', 'carteiracri'].includes(norm)) return 'saldoDevedorCRIs';
  if (['percentualcdi', 'indexadorcdi', 'cdi', 'expcdi'].includes(norm)) return 'percentualCDI';
  if (['percentualipca', 'indexadoripca', 'ipca', 'expipca'].includes(norm)) return 'percentualIPCA';
  if (['percentualoutrosindexadores', 'outrosindexadoresperc'].includes(norm)) return 'percentualOutrosIndexadores';
  if (['outrosindexadores'].includes(norm)) return 'outrosIndexadores';
  if (['taxamediacarteira', 'taxamedia', 'taxamediaponderada'].includes(norm)) return 'taxaMediaCarteira';
  if (['spreadmedio', 'spread'].includes(norm)) return 'spreadMedio';
  if (['ltv', 'ltvmedio'].includes(norm)) return 'ltv';
  if (['inadimplencia', 'taxainadimplencia'].includes(norm)) return 'inadimplencia';
  if (['operacoesematraso', 'atrasos'].includes(norm)) return 'operacoesEmAtraso';
  if (['concentracaomaiordevedor', 'maiordevedor'].includes(norm)) return 'concentracaoMaiorDevedor';
  if (['subordinacao'].includes(norm)) return 'subordinacao';
  if (['garantias', 'garantiasprincipais'].includes(norm)) return 'garantias';
  if (['reservasacumuladas', 'reservas', 'reservadelucros'].includes(norm)) return 'reservasAcumuladas';

  // FIAGRO
  if (['exposicaocreditoagro', 'creditoagro'].includes(norm)) return 'exposicaoCreditoAgro';
  if (['exposicaocras', 'exposicaocra', 'cras'].includes(norm)) return 'exposicaoCRAs';
  if (['cadeiaprodutiva', 'cadeia'].includes(norm)) return 'cadeiaProdutiva';
  if (['renegociacoes', 'renegociacao'].includes(norm)) return 'renegociacoes';
  if (['riscoclimaticocommodities', 'riscoclimatico', 'riscocommodities'].includes(norm)) return 'riscoClimaticoCommodities';
  if (['resultadodistribuivel'].includes(norm)) return 'resultadoDistribuivel';
  if (['distribuicaoporcota', 'distribuicaocota', 'rendimentocota'].includes(norm)) return 'distribuicaoPorCota';

  return null;
}

/**
 * Parser de texto CSV completo conforme RFC 4180 (suporta quebra de linha entre aspas, aspas escapadas e delimitadores múltiplos)
 */
export function parseCSVCompleto(texto: string, delimitador?: string): { delimitador: string; linhas: string[][]; erroAspas?: boolean; mensagemErro?: string } {
  const clean = texto.replace(/^\uFEFF/, '');

  let firstLine = '';
  let inQ = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === '"') {
      inQ = !inQ;
    } else if ((c === '\n' || c === '\r') && !inQ) {
      firstLine = clean.slice(0, i);
      break;
    }
  }
  if (!firstLine) firstLine = clean;

  let delim = delimitador;
  if (!delim) {
    const qtdPV = (firstLine.match(/;/g) || []).length;
    const qtdTab = (firstLine.match(/\t/g) || []).length;
    const qtdVirgula = (firstLine.match(/,/g) || []).length;
    if (qtdTab > qtdPV && qtdTab > qtdVirgula) delim = '\t';
    else if (qtdPV >= qtdVirgula) delim = ';';
    else delim = ',';
  }

  const linhas: string[][] = [];
  let linhaAtual: string[] = [];
  let campoAtual = '';
  let emAspas = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (ch === '"') {
      if (emAspas && clean[i + 1] === '"') {
        campoAtual += '"';
        i++;
      } else {
        emAspas = !emAspas;
      }
    } else if (ch === delim && !emAspas) {
      linhaAtual.push(campoAtual.trim());
      campoAtual = '';
    } else if ((ch === '\r' || ch === '\n') && !emAspas) {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i++;
      }
      linhaAtual.push(campoAtual.trim());
      campoAtual = '';
      if (linhaAtual.some((c) => c.length > 0)) {
        linhas.push(linhaAtual);
      }
      linhaAtual = [];
    } else {
      campoAtual += ch;
    }
  }

  if (emAspas) {
    return {
      delimitador: delim,
      linhas: [],
      erroAspas: true,
      mensagemErro: 'Erro de sintaxe CSV: aspas não fechadas no arquivo.'
    };
  }

  if (campoAtual.length > 0 || linhaAtual.length > 0) {
    linhaAtual.push(campoAtual.trim());
    if (linhaAtual.some((c) => c.length > 0)) {
      linhas.push(linhaAtual);
    }
  }

  return { delimitador: delim, linhas };
}

/**
 * Faz o parsing seguro de uma linha CSV individual respeitando aspas duplas
 */
export function parseLinhaCSV(linha: string, delimitador: string): string[] {
  const resultado: string[] = [];
  let atual = '';
  let emAspas = false;

  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (ch === '"') {
      if (emAspas && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else {
        emAspas = !emAspas;
      }
    } else if (ch === delimitador && !emAspas) {
      resultado.push(atual.trim());
      atual = '';
    } else {
      atual += ch;
    }
  }
  resultado.push(atual.trim());
  return resultado;
}

/**
 * Parser e validador completo de importação de ativos e fichas financeiras (CC02.1)
 */
export function parseImportacaoAtivos(
  conteudoBruto: string,
  bibliotecaAtual: AtivoFundamentalista[],
  fichasAtuais?: Record<string, FichaFinanceiraCompleta>,
  opcoesLote?: OpcoesImportacao
): AssetImportValidationResult {
  const texto = typeof conteudoBruto === 'string' ? conteudoBruto.replace(/^\uFEFF/, '').trim() : '';
  if (!texto) {
    return {
      valido: false,
      erro: 'O conteúdo para importação está vazio.',
      formatoDetectado: 'DESCONHECIDO',
      totalLidos: 0,
      atualizados: 0,
      novos: 0,
      semAlteracao: 0,
      rejeitados: 0,
      conflitos: 0,
      podeConfirmarIntegral: false,
      podeConfirmarParcial: false,
      errosLinhas: [],
      avisos: [],
      itensProcessados: [],
      bibliotecaAtualizada: [...bibliotecaAtual]
    };
  }

  if (texto.length > 5 * 1024 * 1024) {
    return {
      valido: false,
      erro: 'O arquivo excede o limite máximo permitido de 5 MB.',
      formatoDetectado: 'DESCONHECIDO',
      totalLidos: 0,
      atualizados: 0,
      novos: 0,
      semAlteracao: 0,
      rejeitados: 0,
      conflitos: 0,
      podeConfirmarIntegral: false,
      podeConfirmarParcial: false,
      errosLinhas: ['Tamanho de arquivo superior a 5 MB'],
      avisos: [],
      itensProcessados: [],
      bibliotecaAtualizada: [...bibliotecaAtual]
    };
  }

  let formatoDetectado: 'JSON' | 'CSV' | 'DESCONHECIDO' = 'DESCONHECIDO';
  let registrosBrutos: Array<Record<string, unknown>> = [];
  const avisos: string[] = [];

  // 1. Tenta detectar se é JSON
  if (texto.startsWith('[') || texto.startsWith('{')) {
    formatoDetectado = 'JSON';
    try {
      const parsed = JSON.parse(texto);
      if (Array.isArray(parsed)) {
        registrosBrutos = parsed;
      } else if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.ativos)) {
          registrosBrutos = parsed.ativos;
        } else if (Array.isArray(parsed.biblioteca)) {
          registrosBrutos = parsed.biblioteca;
        } else if (Array.isArray(parsed.dados)) {
          registrosBrutos = parsed.dados;
        } else if (parsed.fichas) {
          if (Array.isArray(parsed.fichas)) {
            registrosBrutos = parsed.fichas;
          } else if (typeof parsed.fichas === 'object') {
            registrosBrutos = Object.values(parsed.fichas);
          }
        } else if (parsed.ticker !== undefined || parsed.ativo !== undefined || parsed.papel !== undefined) {
          registrosBrutos = [parsed];
        } else {
          return {
            valido: false,
            erro: 'O JSON informado não contém uma lista de ativos válida (esperado um array [...] ou objeto com chave "ativos", "biblioteca" ou "fichas").',
            formatoDetectado: 'JSON',
            totalLidos: 0,
            atualizados: 0,
            novos: 0,
            semAlteracao: 0,
            rejeitados: 0,
            conflitos: 0,
            podeConfirmarIntegral: false,
            podeConfirmarParcial: false,
            errosLinhas: [],
            avisos: [],
            itensProcessados: [],
            bibliotecaAtualizada: [...bibliotecaAtual]
          };
        }

        if (Array.isArray(parsed.carteira) && parsed.carteira.length > 0) {
          avisos.push('Arquivo de backup detectado. Apenas os ativos e fichas financeiras serão processados; a carteira de investimentos permanecerá inalterada.');
        }
      }
    } catch {
      return {
        valido: false,
        erro: 'Erro de sintaxe no arquivo JSON. Verifique chaves, vírgulas e aspas.',
        formatoDetectado: 'JSON',
        totalLidos: 0,
        atualizados: 0,
        novos: 0,
        semAlteracao: 0,
        rejeitados: 0,
        conflitos: 0,
        podeConfirmarIntegral: false,
        podeConfirmarParcial: false,
        errosLinhas: [],
        avisos: [],
        itensProcessados: [],
        bibliotecaAtualizada: [...bibliotecaAtual]
      };
    }
  } else {
    // 2. Formato CSV
    formatoDetectado = 'CSV';
    const csvParsed = parseCSVCompleto(texto);

    if (csvParsed.erroAspas) {
      return {
        valido: false,
        erro: csvParsed.mensagemErro || 'Erro de sintaxe CSV: aspas não fechadas no arquivo.',
        formatoDetectado: 'CSV',
        totalLidos: 0,
        atualizados: 0,
        novos: 0,
        semAlteracao: 0,
        rejeitados: 0,
        conflitos: 0,
        podeConfirmarIntegral: false,
        podeConfirmarParcial: false,
        errosLinhas: [csvParsed.mensagemErro || 'Erro de sintaxe CSV: aspas não fechadas no arquivo.'],
        avisos: [],
        itensProcessados: [],
        bibliotecaAtualizada: [...bibliotecaAtual]
      };
    }

    const linhas = csvParsed.linhas;

    if (linhas.length < 2) {
      return {
        valido: false,
        erro: 'O arquivo CSV deve conter pelo menos a linha de cabeçalho e uma linha de dados.',
        formatoDetectado: 'CSV',
        totalLidos: 0,
        atualizados: 0,
        novos: 0,
        semAlteracao: 0,
        rejeitados: 0,
        conflitos: 0,
        podeConfirmarIntegral: false,
        podeConfirmarParcial: false,
        errosLinhas: [],
        avisos: [],
        itensProcessados: [],
        bibliotecaAtualizada: [...bibliotecaAtual]
      };
    }

    const cabecalho = linhas[0];
    const colunasMapeadas = cabecalho.map((col) => mapearChaveImportacao(col));

    if (!colunasMapeadas.includes('ticker')) {
      return {
        valido: false,
        erro: 'Cabeçalho CSV inválido: não foi encontrada a coluna "ticker" (ou "ativo" / "papel" / "codigo").',
        formatoDetectado: 'CSV',
        totalLidos: 0,
        atualizados: 0,
        novos: 0,
        semAlteracao: 0,
        rejeitados: 0,
        conflitos: 0,
        podeConfirmarIntegral: false,
        podeConfirmarParcial: false,
        errosLinhas: [],
        avisos: [],
        itensProcessados: [],
        bibliotecaAtualizada: [...bibliotecaAtual]
      };
    }

    // Verificar se há colunas duplicadas que mapeiam para o mesmo campo canônico
    const mapaIndicesColunas: Record<string, number[]> = {};
    colunasMapeadas.forEach((canon, idx) => {
      if (canon) {
        if (!mapaIndicesColunas[canon]) mapaIndicesColunas[canon] = [];
        mapaIndicesColunas[canon].push(idx);
      }
    });

    for (let i = 1; i < linhas.length; i++) {
      const valores = linhas[i];
      const obj: Record<string, unknown> = {};

      if (valores.length !== cabecalho.length) {
        if (valores.length < cabecalho.length) {
          obj['__erro_estrutura_linha'] = `Linha ${i + 1}: Linha incompleta com ${valores.length} colunas (${cabecalho.length} esperadas no cabeçalho).`;
        } else {
          obj['__erro_estrutura_linha'] = `Linha ${i + 1}: Linha excedente com ${valores.length} colunas (${cabecalho.length} esperadas no cabeçalho).`;
        }
      }

      for (const [canon, indices] of Object.entries(mapaIndicesColunas)) {
        if (indices.length === 1) {
          const idx = indices[0];
          if (idx < valores.length) {
            obj[canon] = valores[idx];
          }
        } else {
          // Mais de uma coluna mapeia para o mesmo campo (ex: 'Preço' e 'Cotação')
          const valoresPresentes = indices
            .filter((idx) => idx < valores.length && valores[idx].trim() !== '')
            .map((idx) => ({ col: cabecalho[idx], val: valores[idx].trim() }));

          if (valoresPresentes.length > 1) {
            const primeiro = valoresPresentes[0].val;
            const divergente = valoresPresentes.find((v) => v.val !== primeiro);
            if (divergente) {
              obj[`__conflito_coluna_${canon}`] = `Colunas conflitantes "${valoresPresentes[0].col}" (${valoresPresentes[0].val}) e "${divergente.col}" (${divergente.val})`;
            } else {
              obj[canon] = primeiro;
            }
          } else if (valoresPresentes.length === 1) {
            obj[canon] = valoresPresentes[0].val;
          }
        }
      }

      registrosBrutos.push(obj);
    }
  }

  if (registrosBrutos.length === 0) {
    return {
      valido: false,
      erro: 'Nenhum registro de ativo foi encontrado no arquivo.',
      formatoDetectado,
      totalLidos: 0,
      atualizados: 0,
      novos: 0,
      semAlteracao: 0,
      rejeitados: 0,
      conflitos: 0,
      podeConfirmarIntegral: false,
      podeConfirmarParcial: false,
      errosLinhas: [],
      avisos,
      itensProcessados: [],
      bibliotecaAtualizada: [...bibliotecaAtual]
    };
  }

  // 3. Detecção prévia de duplicidades de ticker no mesmo arquivo (CC02.1 - Seção 2.4)
  const mapaOcorrenciasTicker = new Map<string, Array<{ index: number; refLinha: string; dados: Record<string, unknown> }>>();
  for (let i = 0; i < registrosBrutos.length; i++) {
    const raw = registrosBrutos[i];
    const refLinha = formatoDetectado === 'CSV' ? `Linha ${i + 2}` : `Item ${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;

    const rawTicker = raw.ticker || raw.ativo || raw.papel || raw.codigo || raw.sigla;
    const tickNorm = normalizeTicker(rawTicker);
    if (!tickNorm) continue;

    if (!mapaOcorrenciasTicker.has(tickNorm)) {
      mapaOcorrenciasTicker.set(tickNorm, []);
    }
    mapaOcorrenciasTicker.get(tickNorm)!.push({ index: i, refLinha, dados: raw });
  }

  const duplicidadesDetectadas: DuplicidadeArquivoInfo[] = [];
  const tickersComConflitoDuplicado = new Set<string>();

  for (const [tick, ocs] of mapaOcorrenciasTicker.entries()) {
    if (ocs.length > 1) {
      let temConflito = false;
      let detalheConflito = '';

      for (let j = 1; j < ocs.length; j++) {
        const oc1 = ocs[0];
        const oc2 = ocs[j];
        for (const k of Object.keys({ ...oc1.dados, ...oc2.dados })) {
          const canon = mapearChaveImportacao(k) || k;
          if (canon.startsWith('__')) continue;
          const v1 = oc1.dados[canon] ?? oc1.dados[k];
          const v2 = oc2.dados[canon] ?? oc2.dados[k];
          if (v1 !== undefined && v2 !== undefined && String(v1).trim() !== String(v2).trim()) {
            temConflito = true;
            detalheConflito += `Campo "${canon}" difere (${oc1.refLinha}: "${v1}" vs ${oc2.refLinha}: "${v2}"). `;
          }
        }
      }

      duplicidadesDetectadas.push({
        ticker: tick,
        linhas: ocs.map((o) => o.index + 1),
        referencias: ocs.map((o) => o.refLinha),
        conflito: temConflito,
        detalhe: temConflito
          ? `Valores conflitantes para ${tick}: ${detalheConflito}`
          : `Ativo ${tick} duplicado no arquivo com valores idênticos (${ocs.map((o) => o.refLinha).join(', ')}).`
      });

      if (temConflito) {
        tickersComConflitoDuplicado.add(tick);
      }
    }
  }

  // 4. Mapas de trabalho
  const mapaBiblioteca = new Map<string, AtivoFundamentalista>();
  for (const a of bibliotecaAtual) {
    mapaBiblioteca.set(a.ticker, { ...a });
  }

  const mapaFichas: Record<string, FichaFinanceiraCompleta> = {};
  if (fichasAtuais) {
    for (const [k, f] of Object.entries(fichasAtuais)) {
      mapaFichas[k.toUpperCase()] = JSON.parse(JSON.stringify(f));
    }
  }

  const errosLinhas: string[] = [];
  const itensProcessados: AssetImportItemInfo[] = [];
  let atualizados = 0;
  let novos = 0;
  let rejeitados = 0;
  let conflitos = 0;
  let semAlteracao = 0;
  let temConflitoDY = false;
  let temAlertaDataAusente = false;
  let temAlertaOrigemAusente = false;

  // Rastreamento para não processar a mesma chave duplicada válida duas vezes
  const tickersProcessadosComSucesso = new Set<string>();

  for (let i = 0; i < registrosBrutos.length; i++) {
    const rawItem = registrosBrutos[i];
    const refLinha = formatoDetectado === 'CSV' ? `Linha ${i + 2}` : `Item ${i + 1}`;

    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      rejeitados++;
      errosLinhas.push(`${refLinha}: Registro não é um objeto válido.`);
      continue;
    }

    // Normaliza chaves
    const normObj: Record<string, unknown> = {};

    // Se houver subobjetos aninhados (dadosAcao, dadosFII, dadosFIAGRO, dados), mescla suas propriedades primeiro
    const subObjs = [rawItem.dadosAcao, rawItem.dadosFII, rawItem.dadosFIAGRO, rawItem.dados];
    for (const sub of subObjs) {
      if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
        for (const [sk, sv] of Object.entries(sub)) {
          const scanon = mapearChaveImportacao(sk);
          if (scanon) {
            normObj[scanon] = sv;
          } else {
            normObj[sk] = sv;
          }
        }
      }
    }

    for (const [k, v] of Object.entries(rawItem)) {
      const canon = mapearChaveImportacao(k);
      if (canon) {
        normObj[canon] = v;
      } else if (
        k.startsWith('dados') ||
        k === 'dadosAcao' ||
        k === 'dadosFII' ||
        k === 'dadosFIAGRO' ||
        k === 'dataReferenciaIncompativel' ||
        k === 'dataCotacao' ||
        k === 'dataMultiplo'
      ) {
        normObj[k] = v;
      } else if (k.startsWith('__conflito_coluna_') || k.startsWith('__erro_estrutura_linha')) {
        normObj[k] = v;
      }
    }

    if (normObj.__erro_estrutura_linha) {
      rejeitados++;
      errosLinhas.push(String(normObj.__erro_estrutura_linha));
      continue;
    }

    // Verificar se houve conflito entre colunas de mesmo nome
    const conflitosColunas = Object.keys(normObj).filter((k) => k.startsWith('__conflito_coluna_'));
    if (conflitosColunas.length > 0) {
      conflitos++;
      const det = conflitosColunas.map((k) => String(normObj[k])).join('; ');
      errosLinhas.push(`${refLinha}: ${det}`);
    }

    const ticker = normalizeTicker(normObj.ticker);
    if (!ticker) {
      rejeitados++;
      errosLinhas.push(`${refLinha}: Ticker inválido ou ausente ("${normObj.ticker ?? ''}").`);
      continue;
    }

    // Se o ticker possui duplicidade com valores conflitantes no arquivo
    if (tickersComConflitoDuplicado.has(ticker)) {
      conflitos++;
      const dupInfo = duplicidadesDetectadas.find((d) => d.ticker === ticker);
      errosLinhas.push(`${refLinha} (${ticker}): Duplicidade conflitante bloqueada no arquivo. ${dupInfo?.detalhe ?? ''}`);
      itensProcessados.push({
        ticker,
        nome: String(normObj.nome || ticker),
        classe: 'AÇÃO',
        situacao: 'CONFLITO',
        acao: 'CONFLITO',
        cotacao: 0,
        lpa: 0,
        vpa: 0,
        dpa: 0,
        dyCalculado: null,
        pvpCalculado: null,
        plCalculado: null,
        camposAtualizados: [],
        camposConflito: ['Duplicidade no arquivo'],
        motivoRejeicao: dupInfo?.detalhe ?? 'Valores conflitantes no mesmo arquivo'
      });
      continue;
    }

    // Se já processamos essa chave sem conflito no arquivo, pula duplicata
    if (tickersProcessadosComSucesso.has(ticker)) {
      continue;
    }

    const existente = mapaBiblioteca.get(ticker);
    const camposAtualizados: string[] = [];
    const camposRecebidos: string[] = [];
    const camposDerivados: CampoDerivadoInfo[] = [];
    const camposIgnorados: string[] = [];
    const camposConflito: string[] = [];
    const comparacao: CampoComparacao[] = [];

    // 4.1 Validação de CLASSE (CC02.1 - Seção 2.1)
    let classeFinal: ClasseAtivo;
    const presencaClasse = normObj.classe !== undefined && String(normObj.classe).trim() !== '';

    if (!existente) {
      // ATIVO NOVO: Classe é OBRIGATÓRIA (nunca presumir 'AÇÃO')
      if (!presencaClasse) {
        rejeitados++;
        const motivo = `Ativo novo "${ticker}" sem classe informada. É obrigatório informar a classe (AÇÃO, FII ou FIAGRO).`;
        errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
        itensProcessados.push({
          ticker,
          nome: String(normObj.nome || ticker),
          classe: 'AÇÃO',
          situacao: 'REJEITADO',
          acao: 'REJEITADO',
          cotacao: 0,
          lpa: 0,
          vpa: 0,
          dpa: 0,
          dyCalculado: null,
          pvpCalculado: null,
          plCalculado: null,
          camposAtualizados: [],
          motivoRejeicao: motivo
        });
        continue;
      }

      const clValida = validateClasse(normObj.classe);
      if (!clValida) {
        rejeitados++;
        const motivo = `Classe inválida "${normObj.classe}" para ativo novo ${ticker}. Classes aceitas: AÇÃO, FII, FIAGRO.`;
        errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
        itensProcessados.push({
          ticker,
          nome: String(normObj.nome || ticker),
          classe: 'AÇÃO',
          situacao: 'REJEITADO',
          acao: 'REJEITADO',
          cotacao: 0,
          lpa: 0,
          vpa: 0,
          dpa: 0,
          dyCalculado: null,
          pvpCalculado: null,
          plCalculado: null,
          camposAtualizados: [],
          motivoRejeicao: motivo
        });
        continue;
      }
      classeFinal = clValida;
      camposAtualizados.push('Classe');
      camposRecebidos.push('Classe');
    } else {
      // ATIVO EXISTENTE: Preservar classe cadastrada se não enviada
      classeFinal = existente.classe;
      if (presencaClasse) {
        const clValida = validateClasse(normObj.classe);
        if (!clValida) {
          rejeitados++;
          const motivo = `Classe informada "${normObj.classe}" para ${ticker} é inválida.`;
          errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
          itensProcessados.push({
            ticker,
            nome: existente.nome,
            classe: existente.classe,
            situacao: 'REJEITADO',
            acao: 'REJEITADO',
            cotacao: existente.cotacao,
            lpa: existente.lpa,
            vpa: existente.vpa,
            dpa: existente.dpa,
            dyCalculado: null,
            pvpCalculado: null,
            plCalculado: null,
            camposAtualizados: [],
            motivoRejeicao: motivo
          });
          continue;
        }

        // Conflito de classe entre arquivo e cadastro existente
        if (clValida !== existente.classe) {
          conflitos++;
          const motivo = `Conflito de classe para ${ticker}: arquivo informa "${clValida}", mas ativo já cadastrado como "${existente.classe}". Resolução explícita necessária.`;
          errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
          camposConflito.push('Classe');
          comparacao.push({
            campo: 'Classe',
            valorAtual: existente.classe,
            valorImportado: clValida,
            acao: 'CONFLITO',
            motivo
          });
          itensProcessados.push({
            ticker,
            nome: existente.nome,
            classe: existente.classe,
            situacao: 'CONFLITO',
            acao: 'CONFLITO',
            cotacao: existente.cotacao,
            lpa: existente.lpa,
            vpa: existente.vpa,
            dpa: existente.dpa,
            dyCalculado: null,
            pvpCalculado: null,
            plCalculado: null,
            camposAtualizados: [],
            camposConflito: ['Classe'],
            comparacao,
            motivoRejeicao: motivo
          });
          continue;
        }
      }
    }

    // 4.2 Nome
    let nomeFinal = existente ? existente.nome : ticker;
    if (normObj.nome !== undefined && String(normObj.nome).trim() !== '') {
      const nSanitizado = sanitizeString(String(normObj.nome));
      if (nSanitizado) {
        nomeFinal = nSanitizado;
        camposRecebidos.push('Nome');
        if (!existente || existente.nome !== nomeFinal) camposAtualizados.push('Nome');
      }
    }

    // 4.3 Cotação
    let cotacaoFinal = existente ? existente.cotacao : 0;
    const pCotacao = analisarPresencaCampo(normObj.cotacao, false);

    if (pCotacao.tipo === 'VALOR') {
      cotacaoFinal = pCotacao.valor!;
      camposRecebidos.push('Cotação');
      camposAtualizados.push('Cotação');
      comparacao.push({
        campo: 'Cotação',
        valorAtual: existente ? existente.cotacao : '—',
        valorImportado: cotacaoFinal,
        acao: 'ATUALIZAR'
      });
    } else if (pCotacao.tipo === 'ZERO_EXPLICITO') {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): Cotação não pode ser zero (deve ser estritamente positiva).`);
      continue;
    } else if (pCotacao.tipo === 'INVALIDO') {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): Cotação inválida ("${normObj.cotacao}").`);
      continue;
    } else {
      // AUSENTE ou VAZIO
      if (!existente) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Cotação é obrigatória para o cadastro de novo ativo.`);
        continue;
      }
      comparacao.push({
        campo: 'Cotação',
        valorAtual: existente.cotacao,
        valorImportado: 'Ausente',
        acao: 'PRESERVAR'
      });
    }

    // 4.4 Data de Referência e Incompatibilidade (CC02.1 - Seção 2.3 & 2.5)
    const dataPadraoBruta = opcoesLote?.dataReferenciaPadrao !== undefined ? String(opcoesLote.dataReferenciaPadrao).trim() : '';
    const dataPadraoValida = dataPadraoBruta !== '' && validarDataReferenciaImportacao(dataPadraoBruta) ? sanitizeString(dataPadraoBruta) : '';
    const dataPadraoInvalida = dataPadraoBruta !== '' && !validarDataReferenciaImportacao(dataPadraoBruta);
    const origemPadraoLimpa = opcoesLote?.origemPadrao !== undefined ? sanitizeString(String(opcoesLote.origemPadrao).trim()) : '';

    let dataRefFinal = existente ? existente.dataReferencia : '';
    const dataRefRawStr = normObj.dataReferencia !== undefined ? String(normObj.dataReferencia).trim() : '';
    const dataRefEnviada = dataRefRawStr !== '';

    if (dataRefEnviada) {
      if (!validarDataReferenciaImportacao(dataRefRawStr)) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Data de referência inválida ("${normObj.dataReferencia}").`);
        continue;
      }
      dataRefFinal = sanitizeString(dataRefRawStr);
      camposRecebidos.push('Data Ref.');
      camposAtualizados.push('Data Ref.');
    } else if (dataPadraoValida) {
      dataRefFinal = dataPadraoValida;
      camposAtualizados.push('Data Ref. (Lote)');
    }

    // Verifica compatibilidade de datas de referência para derivações
    const dataIncompativel = Boolean(
      (normObj as any).dataReferenciaIncompativel ||
      ((normObj as any).dataCotacao && (normObj as any).dataMultiplo && (normObj as any).dataCotacao !== (normObj as any).dataMultiplo)
    );

    // 4.5 LPA (Direto ou Derivado de P/L)
    let lpaFinal: number | null = existente ? existente.lpa : null;
    const pLPA = analisarPresencaCampo(normObj.lpa, true);

    if (pLPA.tipo === 'VALOR' || pLPA.tipo === 'ZERO_EXPLICITO') {
      lpaFinal = pLPA.valor!;
      camposRecebidos.push('LPA');
      camposAtualizados.push('LPA');
      comparacao.push({
        campo: 'LPA',
        valorAtual: existente && existente.lpa !== null ? existente.lpa : '—',
        valorImportado: lpaFinal,
        acao: 'ATUALIZAR'
      });
    } else if (pLPA.tipo === 'INVALIDO') {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): LPA inválido ("${normObj.lpa}").`);
      continue;
    } else if (normObj.pl !== undefined) {
      // Derivação de LPA via P/L
      if (dataIncompativel) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Datas de referência incompatíveis entre cotação e múltiplos. Derivação de LPA bloqueada.`);
        continue;
      }

      const pPL = analisarPresencaCampo(normObj.pl, true);
      if (pPL.tipo !== 'VALOR' || pPL.valor! <= 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): P/L inválido, zero ou negativo ("${normObj.pl}") bloqueia a derivação convencional de LPA.`);
        continue;
      }
      if (cotacaoFinal <= 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Cotação > 0 é necessária para derivar LPA a partir do P/L.`);
        continue;
      }

      lpaFinal = Number((cotacaoFinal / pPL.valor!).toFixed(4));
      camposDerivados.push({
        campo: 'LPA',
        formula: 'Cotação / P/L',
        premissa: `Cotação=${cotacaoFinal}, P/L=${pPL.valor}`,
        valor: lpaFinal
      });
      camposAtualizados.push('LPA (via P/L)');
      comparacao.push({
        campo: 'LPA',
        valorAtual: existente && existente.lpa !== null ? existente.lpa : '—',
        valorImportado: `${lpaFinal} (derivado P/L=${pPL.valor})`,
        acao: 'ATUALIZAR'
      });
    } else {
      comparacao.push({
        campo: 'LPA',
        valorAtual: existente && existente.lpa !== null ? existente.lpa : '—',
        valorImportado: 'Ausente',
        acao: 'PRESERVAR'
      });
    }

    // 4.6 VPA (Direto ou Derivado de P/VP)
    let vpaFinal: number | null = existente ? existente.vpa : null;
    const pVPA = analisarPresencaCampo(normObj.vpa, true);

    if (pVPA.tipo === 'VALOR') {
      vpaFinal = pVPA.valor!;
      camposRecebidos.push('VPA');
      camposAtualizados.push('VPA');
      comparacao.push({
        campo: 'VPA',
        valorAtual: existente && existente.vpa !== null ? existente.vpa : '—',
        valorImportado: vpaFinal,
        acao: 'ATUALIZAR'
      });
    } else if (pVPA.tipo === 'ZERO_EXPLICITO') {
      vpaFinal = 0;
      camposRecebidos.push('VPA');
      camposAtualizados.push('VPA');
      comparacao.push({
        campo: 'VPA',
        valorAtual: existente && existente.vpa !== null ? existente.vpa : '—',
        valorImportado: 0,
        acao: 'ATUALIZAR'
      });
    } else if (pVPA.tipo === 'INVALIDO') {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): VPA inválido ("${normObj.vpa}").`);
      continue;
    } else if (normObj.pvp !== undefined) {
      // Derivação de VPA via P/VP
      if (dataIncompativel) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Datas de referência incompatíveis entre cotação e múltiplos. Derivação de VPA bloqueada.`);
        continue;
      }

      const pPVP = analisarPresencaCampo(normObj.pvp, true);
      if (pPVP.tipo !== 'VALOR' || pPVP.valor! <= 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): P/VP inválido, zero ou negativo ("${normObj.pvp}") bloqueia a derivação de VPA.`);
        continue;
      }
      if (cotacaoFinal <= 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Cotação > 0 é necessária para derivar VPA a partir do P/VP.`);
        continue;
      }

      vpaFinal = Number((cotacaoFinal / pPVP.valor!).toFixed(4));
      camposDerivados.push({
        campo: 'VPA',
        formula: 'Cotação / (P/VP)',
        premissa: `Cotação=${cotacaoFinal}, P/VP=${pPVP.valor}`,
        valor: vpaFinal
      });
      camposAtualizados.push('VPA (via P/VP)');
      comparacao.push({
        campo: 'VPA',
        valorAtual: existente && existente.vpa !== null ? existente.vpa : '—',
        valorImportado: `${vpaFinal} (derivado P/VP=${pPVP.valor})`,
        acao: 'ATUALIZAR'
      });
    } else {
      comparacao.push({
        campo: 'VPA',
        valorAtual: existente && existente.vpa !== null ? existente.vpa : '—',
        valorImportado: 'Ausente',
        acao: 'PRESERVAR'
      });
    }

    // 4.7 DPA (Direto ou Derivado de DY)
    let dpaFinal: number | null = existente ? existente.dpa : null;
    const pDPA = analisarPresencaCampo(normObj.dpa, false);

    let temConflitoItemDY = false;

    if (pDPA.tipo === 'VALOR' || pDPA.tipo === 'ZERO_EXPLICITO') {
      dpaFinal = pDPA.valor!;
      camposRecebidos.push('DPA');
      camposAtualizados.push('DPA');
      comparacao.push({
        campo: 'DPA',
        valorAtual: existente && existente.dpa !== null ? existente.dpa : '—',
        valorImportado: dpaFinal,
        acao: 'ATUALIZAR'
      });
    } else if (pDPA.tipo === 'INVALIDO') {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): DPA inválido ou negativo ("${normObj.dpa}").`);
      continue;
    } else if (normObj.dy !== undefined) {
      // Derivação de DPA via DY
      const pDY = analisarPresencaCampo(normObj.dy, false);
      if (pDY.tipo === 'INVALIDO' || (pDY.tipo === 'VALOR' && pDY.valor! < 0)) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): DY inválido ou negativo ("${normObj.dy}").`);
        continue;
      }

      const rawDYStr = String(normObj.dy).trim();
      const temSimboloPercentual = rawDYStr.includes('%');
      let taxaDYPerc = pDY.valor ?? 0;

      if (!temSimboloPercentual && taxaDYPerc > 0 && taxaDYPerc < 1) {
        if (opcoesLote?.unidadeDY === 'PERCENTUAL') {
          taxaDYPerc = taxaDYPerc;
        } else if (opcoesLote?.unidadeDY === 'DECIMAL') {
          taxaDYPerc = taxaDYPerc * 100;
        } else {
          temConflitoItemDY = true;
          temConflitoDY = true;
          avisos.push(`${refLinha} (${ticker}): Ambiguidade identificada no DY "${rawDYStr}" sem %. A derivação de DPA foi bloqueada até a confirmação da unidade.`);
        }
      }

      if (temConflitoItemDY) {
        dpaFinal = existente ? existente.dpa : null;
        comparacao.push({
          campo: 'DPA',
          valorAtual: existente && existente.dpa !== null ? existente.dpa : '—',
          valorImportado: `Bloqueado (DY ambíguo: "${rawDYStr}")`,
          acao: 'CONFLITO',
          motivo: 'Ambiguidade de unidade no DY sem escolha explícita.'
        });
      } else {
        dpaFinal = Number(((taxaDYPerc / 100) * cotacaoFinal).toFixed(4));
        camposDerivados.push({
          campo: 'DPA',
          formula: 'Cotação × (DY / 100)',
          premissa: `Cotação=${cotacaoFinal}, DY=${taxaDYPerc}%`,
          valor: dpaFinal
        });
        camposAtualizados.push('DPA (via DY)');
        comparacao.push({
          campo: 'DPA',
          valorAtual: existente && existente.dpa !== null ? existente.dpa : '—',
          valorImportado: `${dpaFinal} (derivado DY=${taxaDYPerc}%)`,
          acao: 'ATUALIZAR'
        });
      }
    } else {
      comparacao.push({
        campo: 'DPA',
        valorAtual: existente && existente.dpa !== null ? existente.dpa : '—',
        valorImportado: 'Ausente',
        acao: 'PRESERVAR'
      });
    }

    // 4.8 Origem e Data de Referência
    let origemFinal = existente ? existente.origem : '';
    const origemRawStr = normObj.origem !== undefined ? sanitizeString(String(normObj.origem).trim()) : '';
    const origemEnviada = origemRawStr !== '';
    let itemTemAlertaOrigem = false;

    if (origemEnviada) {
      origemFinal = origemRawStr;
      camposRecebidos.push('Origem');
      camposAtualizados.push('Origem');
    } else if (origemPadraoLimpa) {
      origemFinal = origemPadraoLimpa;
      camposAtualizados.push('Origem (Lote)');
    }

    // Alerta de data de referência e origem ausentes na atualização financeira
    let itemTemAlertaData = false;
    const houveAtualizacaoFinanceira = camposAtualizados.some((c) => ['Cotação', 'LPA', 'VPA', 'DPA'].includes(c) || c.includes('via') || c.includes('Cotação'));

    if (existente && houveAtualizacaoFinanceira && !dataRefEnviada && !dataPadraoValida) {
      if (opcoesLote?.confirmarDataAusente && !dataPadraoInvalida) {
        dataRefFinal = ''; // Redefine para "" quando confirmado sem data
      } else {
        dataRefFinal = existente.dataReferencia; // Preserva data anterior apenas na prévia bloqueada
        itemTemAlertaData = true;
        temAlertaDataAusente = true;
        if (dataPadraoInvalida) {
          avisos.push(`${refLinha} (${ticker}): Data de referência padrão inválida ("${dataPadraoBruta}").`);
        } else {
          avisos.push(`${refLinha} (${ticker}): Cotação ou indicadores atualizados sem data de referência informada.`);
        }
      }
    }

    if (existente && houveAtualizacaoFinanceira && !origemEnviada && !origemPadraoLimpa) {
      if (opcoesLote?.confirmarOrigemAusente) {
        origemFinal = ''; // Redefine para "" quando confirmado sem origem
      } else {
        origemFinal = existente.origem; // Preserva origem anterior apenas na prévia bloqueada
        itemTemAlertaOrigem = true;
        temAlertaOrigemAusente = true;
        avisos.push(`${refLinha} (${ticker}): Cotação ou indicadores atualizados sem origem informada.`);
      }
    }

    // 4.9 Validação de Modalidade FII e Tipo FIAGRO (CC02.1.1 - Seção 4)
    let modalidadeFII: ModalidadeFII | undefined = undefined;
    let tipoFIAGRO: TipoFIAGRO | undefined = undefined;

    if (classeFinal === 'FII') {
      const rawMod = normObj.modalidade;
      const modValida = rawMod ? validateModalidadeFII(rawMod) : null;

      if (!existente) {
        if (!modValida) {
          rejeitados++;
          const motivo = `FII novo "${ticker}" sem modalidade válida informada ("${rawMod ?? ''}"). Modalidade é obrigatória para novo cadastro. Aceitas: tijolo, papel, hibrido, fundo_de_fundos, outros.`;
          errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
          itensProcessados.push({
            ticker,
            nome: String(normObj.nome || ticker),
            classe: 'FII',
            situacao: 'REJEITADO',
            acao: 'REJEITADO',
            cotacao: cotacaoFinal,
            lpa: lpaFinal,
            vpa: vpaFinal,
            dpa: dpaFinal,
            dyCalculado: null,
            pvpCalculado: null,
            plCalculado: null,
            camposAtualizados: [],
            motivoRejeicao: motivo
          });
          continue;
        }
        modalidadeFII = modValida;
      } else {
        if (rawMod !== undefined && String(rawMod).trim() !== '') {
          if (!modValida) {
            rejeitados++;
            const motivo = `Modalidade FII inválida "${rawMod}" para ${ticker}. Aceitas: tijolo, papel, hibrido, fundo_de_fundos, outros.`;
            errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
            itensProcessados.push({
              ticker,
              nome: existente.nome,
              classe: 'FII',
              situacao: 'REJEITADO',
              acao: 'REJEITADO',
              cotacao: existente.cotacao,
              lpa: existente.lpa,
              vpa: existente.vpa,
              dpa: existente.dpa,
              dyCalculado: null,
              pvpCalculado: null,
              plCalculado: null,
              camposAtualizados: [],
              motivoRejeicao: motivo
            });
            continue;
          }
          modalidadeFII = modValida;
        } else {
          const modExistente = mapaFichas[ticker]?.dadosFII?.modalidade;
          if (modExistente && validateModalidadeFII(modExistente)) {
            modalidadeFII = modExistente;
          } else {
            rejeitados++;
            const motivo = `Ativo FII ${ticker} não possui modalidade válida cadastrada e nenhuma modalidade foi informada. Classificação necessária.`;
            errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
            itensProcessados.push({
              ticker,
              nome: existente.nome,
              classe: 'FII',
              situacao: 'REJEITADO',
              acao: 'REJEITADO',
              cotacao: existente.cotacao,
              lpa: existente.lpa,
              vpa: existente.vpa,
              dpa: existente.dpa,
              dyCalculado: null,
              pvpCalculado: null,
              plCalculado: null,
              camposAtualizados: [],
              motivoRejeicao: motivo
            });
            continue;
          }
        }
      }

      // Segregação por modalidade FII
      const indicadoresPapelEnviados = ['saldoDevedorCRIs', 'percentualCDI', 'percentualIPCA', 'spreadMedio', 'taxaMediaCarteira', 'inadimplencia'].filter(
        (k) => normObj[k] !== undefined && normObj[k] !== ''
      );
      const indicadoresTijoloEnviados = ['vacanciaFisica', 'vacanciaFinanceira', 'capRate', 'noi', 'areaBrutaLocavel', 'qtdImoveis'].filter(
        (k) => normObj[k] !== undefined && normObj[k] !== ''
      );

      if (modalidadeFII === 'tijolo' && indicadoresPapelEnviados.length > 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Indicador "${indicadoresPapelEnviados.join(', ')}" incompatível com FII de Tijolo.`);
        continue;
      }
      if (modalidadeFII === 'papel' && indicadoresTijoloEnviados.length > 0) {
        rejeitados++;
        errosLinhas.push(`${refLinha} (${ticker}): Indicador "${indicadoresTijoloEnviados.join(', ')}" incompatível com FII de Papel.`);
        continue;
      }
    } else if (classeFinal === 'FIAGRO') {
      const rawTipo = normObj.tipoFiagro;
      const tipoValido = rawTipo ? validateTipoFIAGRO(rawTipo) : null;

      if (!existente) {
        if (!tipoValido) {
          rejeitados++;
          const motivo = `FIAGRO novo "${ticker}" sem tipo válido informado ("${rawTipo ?? ''}"). Tipo é obrigatório para novo cadastro. Aceitos: CRA, Terras, Participações, Misto, Não classificado.`;
          errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
          itensProcessados.push({
            ticker,
            nome: String(normObj.nome || ticker),
            classe: 'FIAGRO',
            situacao: 'REJEITADO',
            acao: 'REJEITADO',
            cotacao: cotacaoFinal,
            lpa: lpaFinal,
            vpa: vpaFinal,
            dpa: dpaFinal,
            dyCalculado: null,
            pvpCalculado: null,
            plCalculado: null,
            camposAtualizados: [],
            motivoRejeicao: motivo
          });
          continue;
        }
        tipoFIAGRO = tipoValido;
      } else {
        if (rawTipo !== undefined && String(rawTipo).trim() !== '') {
          if (!tipoValido) {
            rejeitados++;
            const motivo = `Tipo FIAGRO inválido "${rawTipo}" para ${ticker}. Aceitos: CRA, Terras, Participações, Misto, Não classificado.`;
            errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
            itensProcessados.push({
              ticker,
              nome: existente.nome,
              classe: 'FIAGRO',
              situacao: 'REJEITADO',
              acao: 'REJEITADO',
              cotacao: existente.cotacao,
              lpa: existente.lpa,
              vpa: existente.vpa,
              dpa: existente.dpa,
              dyCalculado: null,
              pvpCalculado: null,
              plCalculado: null,
              camposAtualizados: [],
              motivoRejeicao: motivo
            });
            continue;
          }
          tipoFIAGRO = tipoValido;
        } else {
          const tipoExistente = mapaFichas[ticker]?.dadosFIAGRO?.tipoFiagro;
          if (tipoExistente && validateTipoFIAGRO(tipoExistente)) {
            tipoFIAGRO = tipoExistente;
          } else {
            rejeitados++;
            const motivo = `Ativo FIAGRO ${ticker} não possui tipo válido cadastrado e nenhum tipo foi informado. Resolução necessária.`;
            errosLinhas.push(`${refLinha} (${ticker}): ${motivo}`);
            itensProcessados.push({
              ticker,
              nome: existente.nome,
              classe: 'FIAGRO',
              situacao: 'REJEITADO',
              acao: 'REJEITADO',
              cotacao: existente.cotacao,
              lpa: existente.lpa,
              vpa: existente.vpa,
              dpa: existente.dpa,
              dyCalculado: null,
              pvpCalculado: null,
              plCalculado: null,
              camposAtualizados: [],
              motivoRejeicao: motivo
            });
            continue;
          }
        }
      }
    }

    // 4.10 Validação Canônica do Ativo na Biblioteca
    const valAtivo = validateAtivo({
      ticker,
      nome: nomeFinal,
      classe: classeFinal,
      cotacao: cotacaoFinal,
      lpa: lpaFinal,
      vpa: vpaFinal,
      dpa: dpaFinal,
      origem: origemFinal,
      dataReferencia: dataRefFinal
    });

    if (!valAtivo.valido || !valAtivo.ativo) {
      rejeitados++;
      errosLinhas.push(`${refLinha} (${ticker}): ${valAtivo.motivo || 'Falha na validação dos dados do ativo.'}`);
      continue;
    }

    const ativoFinal = valAtivo.ativo;
    mapaBiblioteca.set(ticker, ativoFinal);

    // 4.11 Montagem e Atualização da Ficha Financeira Especializada (CC02.1.1 - Seção 6)
    let fichaBase: FichaFinanceiraCompleta = mapaFichas[ticker]
      ? JSON.parse(JSON.stringify(mapaFichas[ticker]))
      : {
          id: `ficha_${ticker}`,
          ticker,
          nome: ativoFinal.nome,
          classe: ativoFinal.classe,
          cotacao: ativoFinal.cotacao,
          origem: ativoFinal.origem,
          dataReferencia: ativoFinal.dataReferencia,
          dataAtualizacao: new Date().toISOString()
        };

    fichaBase.cotacao = ativoFinal.cotacao;
    fichaBase.origem = ativoFinal.origem;
    fichaBase.dataReferencia = ativoFinal.dataReferencia;
    fichaBase.dataAtualizacao = new Date().toISOString();

    if (classeFinal === 'AÇÃO') {
      const dAcao = fichaBase.dadosAcao || {
        cotacao: ativoFinal.cotacao,
        lpa: ativoFinal.lpa,
        vpa: ativoFinal.vpa,
        dpa: ativoFinal.dpa
      };
      dAcao.cotacao = ativoFinal.cotacao;
      dAcao.lpa = ativoFinal.lpa;
      dAcao.vpa = ativoFinal.vpa;
      dAcao.dpa = ativoFinal.dpa;

      const pLucroLiq = analisarPresencaCampo(normObj.lucroLiquido, true);
      if (pLucroLiq.tipo === 'VALOR' || pLucroLiq.tipo === 'ZERO_EXPLICITO') dAcao.lucroLiquido = pLucroLiq.valor;

      const pRecLiq = analisarPresencaCampo(normObj.receitaLiquida, true);
      if (pRecLiq.tipo === 'VALOR' || pRecLiq.tipo === 'ZERO_EXPLICITO') dAcao.receitaLiquida = pRecLiq.valor;

      const pEbitda = analisarPresencaCampo(normObj.ebitda, true);
      if (pEbitda.tipo === 'VALOR' || pEbitda.tipo === 'ZERO_EXPLICITO') dAcao.ebitda = pEbitda.valor;

      const pPatLiq = analisarPresencaCampo(normObj.patrimonioLiquido, true);
      if (pPatLiq.tipo === 'VALOR' || pPatLiq.tipo === 'ZERO_EXPLICITO') dAcao.patrimonioLiquido = pPatLiq.valor;

      const pDivLiq = analisarPresencaCampo(normObj.dividaLiquida, true);
      if (pDivLiq.tipo === 'VALOR' || pDivLiq.tipo === 'ZERO_EXPLICITO') dAcao.dividaLiquida = pDivLiq.valor;

      const pRoe = analisarPresencaCampo(normObj.roe, true);
      if (pRoe.tipo === 'VALOR' || pRoe.tipo === 'ZERO_EXPLICITO') dAcao.roe = pRoe.valor;

      const pMargem = analisarPresencaCampo(normObj.margemLiquida, true);
      if (pMargem.tipo === 'VALOR' || pMargem.tipo === 'ZERO_EXPLICITO') dAcao.margemLiquida = pMargem.valor;

      const pDlEbitda = analisarPresencaCampo(normObj.dividaLiquidaEbitda, true);
      if (pDlEbitda.tipo === 'VALOR' || pDlEbitda.tipo === 'ZERO_EXPLICITO') dAcao.dividaLiquidaEbitda = pDlEbitda.valor;

      fichaBase.dadosAcao = dAcao;
    } else if (classeFinal === 'FII' && modalidadeFII) {
      fichaBase.dadosFII = fichaBase.dadosFII || { modalidade: modalidadeFII };
      fichaBase.dadosFII.modalidade = modalidadeFII;

      if (modalidadeFII === 'tijolo') {
        const dTij = fichaBase.dadosFII.tijolo || {
          valorPatrimonialCota: ativoFinal.vpa ?? 0,
          cotacao: ativoFinal.cotacao
        };
        if (ativoFinal.vpa !== null) dTij.valorPatrimonialCota = ativoFinal.vpa;
        dTij.cotacao = ativoFinal.cotacao;

        const pVacFis = analisarPresencaCampo(normObj.vacanciaFisica, false);
        if (pVacFis.tipo === 'VALOR' || pVacFis.tipo === 'ZERO_EXPLICITO') dTij.vacanciaFisica = pVacFis.valor;

        const pVacFin = analisarPresencaCampo(normObj.vacanciaFinanceira, false);
        if (pVacFin.tipo === 'VALOR' || pVacFin.tipo === 'ZERO_EXPLICITO') dTij.vacanciaFinanceira = pVacFin.valor;

        const pCapRate = analisarPresencaCampo(normObj.capRate, false);
        if (pCapRate.tipo === 'VALOR' || pCapRate.tipo === 'ZERO_EXPLICITO') dTij.capRate = pCapRate.valor;

        const pNoi = analisarPresencaCampo(normObj.noi, true);
        if (pNoi.tipo === 'VALOR' || pNoi.tipo === 'ZERO_EXPLICITO') dTij.noi = pNoi.valor;

        const pAbl = analisarPresencaCampo(normObj.areaBrutaLocavel, false);
        if (pAbl.tipo === 'VALOR' || pAbl.tipo === 'ZERO_EXPLICITO') dTij.areaBrutaLocavel = pAbl.valor;

        const pQtdImov = parseStrictInteger(normObj.qtdImoveis);
        if (pQtdImov !== null) dTij.qtdImoveis = pQtdImov;

        const pConcImov = analisarPresencaCampo(normObj.concentracaoMaiorImovel, false);
        if (pConcImov.tipo === 'VALOR' || pConcImov.tipo === 'ZERO_EXPLICITO') dTij.concentracaoMaiorImovel = pConcImov.valor;

        const pConcLoc = analisarPresencaCampo(normObj.concentracaoMaiorLocatario, false);
        if (pConcLoc.tipo === 'VALOR' || pConcLoc.tipo === 'ZERO_EXPLICITO') dTij.concentracaoMaiorLocatario = pConcLoc.valor;

        const pPrazoCont = analisarPresencaCampo(normObj.prazoMedioContratos, false);
        if (pPrazoCont.tipo === 'VALOR' || pPrazoCont.tipo === 'ZERO_EXPLICITO') dTij.prazoMedioContratos = pPrazoCont.valor;

        const pTipicos = analisarPresencaCampo(normObj.percentualContratosTipicos, false);
        if (pTipicos.tipo === 'VALOR' || pTipicos.tipo === 'ZERO_EXPLICITO') dTij.percentualContratosTipicos = pTipicos.valor;

        const pAtipicos = analisarPresencaCampo(normObj.percentualContratosAtipicos, false);
        if (pAtipicos.tipo === 'VALOR' || pAtipicos.tipo === 'ZERO_EXPLICITO') dTij.percentualContratosAtipicos = pAtipicos.valor;

        fichaBase.dadosFII.tijolo = dTij;
      } else if (modalidadeFII === 'papel') {
        const dPap = fichaBase.dadosFII.papel || {
          valorPatrimonialCota: ativoFinal.vpa ?? 0,
          cotacao: ativoFinal.cotacao
        };
        if (ativoFinal.vpa !== null) dPap.valorPatrimonialCota = ativoFinal.vpa;
        dPap.cotacao = ativoFinal.cotacao;

        const pSaldo = analisarPresencaCampo(normObj.saldoDevedorCRIs, false);
        if (pSaldo.tipo === 'VALOR' || pSaldo.tipo === 'ZERO_EXPLICITO') dPap.saldoDevedorCRIs = pSaldo.valor;

        const pCdi = analisarPresencaCampo(normObj.percentualCDI, false);
        if (pCdi.tipo === 'VALOR' || pCdi.tipo === 'ZERO_EXPLICITO') dPap.percentualCDI = pCdi.valor;

        const pIpca = analisarPresencaCampo(normObj.percentualIPCA, false);
        if (pIpca.tipo === 'VALOR' || pIpca.tipo === 'ZERO_EXPLICITO') dPap.percentualIPCA = pIpca.valor;

        const pOutrosIdxP = analisarPresencaCampo(normObj.percentualOutrosIndexadores, false);
        if (pOutrosIdxP.tipo === 'VALOR' || pOutrosIdxP.tipo === 'ZERO_EXPLICITO') dPap.percentualOutrosIndexadores = pOutrosIdxP.valor;

        const pSpread = analisarPresencaCampo(normObj.spreadMedio, true);
        if (pSpread.tipo === 'VALOR' || pSpread.tipo === 'ZERO_EXPLICITO') dPap.spreadMedio = pSpread.valor;

        const pLtv = analisarPresencaCampo(normObj.ltv, false);
        if (pLtv.tipo === 'VALOR' || pLtv.tipo === 'ZERO_EXPLICITO') dPap.ltv = pLtv.valor;

        const pInad = analisarPresencaCampo(normObj.inadimplencia, false);
        if (pInad.tipo === 'VALOR' || pInad.tipo === 'ZERO_EXPLICITO') dPap.inadimplencia = pInad.valor;

        const pConcDev = analisarPresencaCampo(normObj.concentracaoMaiorDevedor, false);
        if (pConcDev.tipo === 'VALOR' || pConcDev.tipo === 'ZERO_EXPLICITO') dPap.concentracaoMaiorDevedor = pConcDev.valor;

        const pResAcum = analisarPresencaCampo(normObj.reservasAcumuladas, true);
        if (pResAcum.tipo === 'VALOR' || pResAcum.tipo === 'ZERO_EXPLICITO') dPap.reservasAcumuladas = pResAcum.valor;

        if (normObj.taxaMediaCarteira) dPap.taxaMediaCarteira = sanitizeString(String(normObj.taxaMediaCarteira));
        if (normObj.outrosIndexadores) dPap.outrosIndexadores = sanitizeString(String(normObj.outrosIndexadores));
        if (normObj.operacoesEmAtraso || normObj.atrasos) dPap.operacoesEmAtraso = sanitizeString(String(normObj.operacoesEmAtraso || normObj.atrasos));
        if (normObj.subordinacao) dPap.subordinacao = sanitizeString(String(normObj.subordinacao));
        if (normObj.garantias) dPap.garantias = sanitizeString(String(normObj.garantias));

        fichaBase.dadosFII.papel = dPap;
      }
    } else if (classeFinal === 'FIAGRO' && tipoFIAGRO) {
      const dAgro = fichaBase.dadosFIAGRO || {
        tipoFiagro: tipoFIAGRO,
        vpa: ativoFinal.vpa ?? 0,
        cotacao: ativoFinal.cotacao
      };
      dAgro.tipoFiagro = tipoFIAGRO;
      if (ativoFinal.vpa !== null) dAgro.vpa = ativoFinal.vpa;
      dAgro.cotacao = ativoFinal.cotacao;

      const pPatLiqAgro = analisarPresencaCampo(normObj.patrimonioLiquido, true);
      if (pPatLiqAgro.tipo === 'VALOR' || pPatLiqAgro.tipo === 'ZERO_EXPLICITO') dAgro.patrimonioLiquido = pPatLiqAgro.valor;

      const pResDistAgro = analisarPresencaCampo(normObj.resultadoDistribuivel, true);
      if (pResDistAgro.tipo === 'VALOR' || pResDistAgro.tipo === 'ZERO_EXPLICITO') dAgro.resultadoDistribuivel = pResDistAgro.valor;

      const pDistCotaAgro = analisarPresencaCampo(normObj.distribuicaoPorCota, false);
      if (pDistCotaAgro.tipo === 'VALOR' || pDistCotaAgro.tipo === 'ZERO_EXPLICITO') dAgro.distribuicaoPorCota = pDistCotaAgro.valor;

      const pResAcumAgro = analisarPresencaCampo(normObj.reservasAcumuladas, true);
      if (pResAcumAgro.tipo === 'VALOR' || pResAcumAgro.tipo === 'ZERO_EXPLICITO') dAgro.reservasAcumuladas = pResAcumAgro.valor;

      const pExpCRA = analisarPresencaCampo(normObj.exposicaoCRAs, false);
      if (pExpCRA.tipo === 'VALOR' || pExpCRA.tipo === 'ZERO_EXPLICITO') dAgro.exposicaoCRAs = pExpCRA.valor;

      const pExpCred = analisarPresencaCampo(normObj.exposicaoCreditoAgro, false);
      if (pExpCred.tipo === 'VALOR' || pExpCred.tipo === 'ZERO_EXPLICITO') dAgro.exposicaoCreditoAgro = pExpCred.valor;

      const pConcDevAgro = analisarPresencaCampo(normObj.concentracaoMaiorDevedor, false);
      if (pConcDevAgro.tipo === 'VALOR' || pConcDevAgro.tipo === 'ZERO_EXPLICITO') dAgro.concentracaoMaiorDevedor = pConcDevAgro.valor;

      const pInadAgro = analisarPresencaCampo(normObj.inadimplencia, false);
      if (pInadAgro.tipo === 'VALOR' || pInadAgro.tipo === 'ZERO_EXPLICITO') dAgro.inadimplencia = pInadAgro.valor;

      const pLtvAgro = analisarPresencaCampo(normObj.ltv, false);
      if (pLtvAgro.tipo === 'VALOR' || pLtvAgro.tipo === 'ZERO_EXPLICITO') dAgro.ltv = pLtvAgro.valor;

      if (normObj.cadeiaProdutiva) dAgro.cadeiaProdutiva = sanitizeString(String(normObj.cadeiaProdutiva));
      if (normObj.operacoesEmAtraso || normObj.atrasos) dAgro.operacoesEmAtraso = sanitizeString(String(normObj.operacoesEmAtraso || normObj.atrasos));
      if (normObj.renegociacoes) dAgro.renegociacoes = sanitizeString(String(normObj.renegociacoes));
      if (normObj.garantias) dAgro.garantias = sanitizeString(String(normObj.garantias));
      if (normObj.indexadores) dAgro.indexadores = sanitizeString(String(normObj.indexadores));
      if (normObj.taxasSpreads) dAgro.taxasSpreads = sanitizeString(String(normObj.taxasSpreads));
      if (normObj.prazoMedio) dAgro.prazoMedio = sanitizeString(String(normObj.prazoMedio));
      if (normObj.riscoClimaticoCommodities) dAgro.riscoClimaticoCommodities = sanitizeString(String(normObj.riscoClimaticoCommodities));

      fichaBase.dadosFIAGRO = dAgro;
    }

    mapaFichas[ticker] = fichaBase;
    tickersProcessadosComSucesso.add(ticker);

    const acao: 'ATUALIZADO' | 'NOVO' = existente ? 'ATUALIZADO' : 'NOVO';
    if (acao === 'ATUALIZADO') {
      atualizados++;
    } else {
      novos++;
    }

    const dyCalculado = ativoFinal.cotacao > 0 && ativoFinal.dpa !== null && ativoFinal.dpa >= 0 ? (ativoFinal.dpa / ativoFinal.cotacao) * 100 : null;
    const pvpCalculado = ativoFinal.cotacao > 0 && ativoFinal.vpa !== null && ativoFinal.vpa > 0 ? ativoFinal.cotacao / ativoFinal.vpa : null;
    const plCalculado = ativoFinal.cotacao > 0 && ativoFinal.lpa !== null && ativoFinal.lpa !== 0 ? ativoFinal.cotacao / ativoFinal.lpa : null;

    itensProcessados.push({
      ticker: ativoFinal.ticker,
      nome: ativoFinal.nome,
      classe: ativoFinal.classe,
      modalidadeOuTipo: classeFinal === 'FII' ? modalidadeFII : classeFinal === 'FIAGRO' ? fichaBase.dadosFIAGRO?.tipoFiagro : undefined,
      situacao: acao,
      acao,
      cotacao: ativoFinal.cotacao,
      lpa: ativoFinal.lpa,
      vpa: ativoFinal.vpa,
      dpa: ativoFinal.dpa,
      dyCalculado,
      pvpCalculado,
      plCalculado,
      camposRecebidos,
      camposAtualizados: camposAtualizados.length > 0 ? camposAtualizados : ['Sem alteração'],
      camposDerivados,
      camposIgnorados,
      camposConflito,
      origem: ativoFinal.origem,
      dataReferencia: ativoFinal.dataReferencia,
      comparacao,
      fichaAtualizada: fichaBase,
      dadosRecebidos: normObj,
      conflitoUnidadeDY: temConflitoItemDY,
      dataReferenciaAusenteAlerta: itemTemAlertaData,
      origemAusenteAlerta: itemTemAlertaOrigem
    });
  }

  const totalAprovados = atualizados + novos;
  const podeConfirmarIntegral = rejeitados === 0 && conflitos === 0 && duplicidadesDetectadas.filter((d) => d.conflito).length === 0 && totalAprovados > 0 && !temConflitoDY && !temAlertaDataAusente && !temAlertaOrigemAusente;
  const podeConfirmarParcial = totalAprovados > 0 && !temAlertaDataAusente && !temAlertaOrigemAusente;

  if (totalAprovados === 0) {
    return {
      valido: false,
      erro: errosLinhas.length > 0
        ? `Nenhum ativo pôde ser importado (${rejeitados} registro(s) rejeitado(s), ${conflitos} conflito(s)). Verifique os erros detalhados.`
        : 'Nenhum ativo válido encontrado para importação.',
      formatoDetectado,
      totalLidos: registrosBrutos.length,
      atualizados: 0,
      novos: 0,
      semAlteracao,
      rejeitados,
      conflitos,
      duplicidades: duplicidadesDetectadas,
      podeConfirmarIntegral: false,
      podeConfirmarParcial: false,
      errosLinhas,
      avisos,
      itensProcessados,
      bibliotecaAtualizada: [...bibliotecaAtual],
      fichasAtualizadas: mapaFichas
    };
  }

  const totalValidos = atualizados + novos + semAlteracao;
  const temConflitoOuErro = rejeitados > 0 || conflitos > 0 || duplicidadesDetectadas.some((d) => d.conflito) || temConflitoDY || temAlertaDataAusente || temAlertaOrigemAusente;

  return {
    valido: totalValidos > 0 && !temConflitoOuErro,
    formatoDetectado,
    totalLidos: registrosBrutos.length,
    atualizados,
    novos,
    semAlteracao,
    rejeitados,
    conflitos,
    duplicidades: duplicidadesDetectadas,
    podeConfirmarIntegral: totalValidos > 0 && !temConflitoOuErro && !temAlertaDataAusente && !temAlertaOrigemAusente,
    podeConfirmarParcial: totalValidos > 0 && !temAlertaDataAusente && !temAlertaOrigemAusente,
    errosLinhas,
    avisos,
    itensProcessados,
    bibliotecaAtualizada: Array.from(mapaBiblioteca.values()),
    fichasAtualizadas: mapaFichas,
    loteInfo: {
      loteId: `lote_${Date.now()}`,
      timestamp: new Date().toISOString(),
      origem: opcoesLote?.origemPadrao || 'Importação de Arquivo',
      dataReferencia: opcoesLote?.dataReferenciaPadrao || '',
      formato: formatoDetectado
    },
    temConflitoDY,
    temAlertaDataAusente,
    temAlertaOrigemAusente
  };
}

export const ServiceValidation = {
  sanitizeString,
  validateClasse,
  validateModalidadeFII,
  validateTipoFIAGRO,
  validateFichaFinanceira,
  validarFichaFinanceira: validateFichaFinanceira,
  normalizeTicker,
  parseStrictNumber,
  parseStrictInteger,
  limparValorNumericoImportacao,
  analisarPresencaCampo,
  validarDataReferenciaImportacao,
  mapearChaveImportacao,
  parseLinhaCSV,
  parseCSVCompleto,
  parseImportacaoAtivos,
  gerarIdentificadorEstavel,
  validateAtivo,
  validarAtivo: validateAtivo,
  validatePosicao,
  validarPosicao: validatePosicao,
  normalizarAtivo,
  normalizarPosicao,
  compararAtivosIntegrais,
  compararPosicoesIntegrais,
  compararEstadosIntegrais,
  validateBackupContent,
  validarParametrosSimulador,
  VERSOES_HOMOLOGADAS
};


