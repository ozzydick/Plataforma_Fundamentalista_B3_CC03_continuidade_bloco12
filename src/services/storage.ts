import {
  AtivoFundamentalista,
  PosicaoCarteira,
  BackupPayload,
  BackupValidationResult,
  UnifiedPlatformState,
  StorageOperationResult,
  IntegrityStatus,
  AppState,
  FichaFinanceiraCompleta,
  FichaHistoricoItem,
  LoteImportacao,
  AssetImportValidationResult,
  IndicadorFinanceiro
} from '../types';
import {
  validateAtivo,
  validatePosicao,
  validateBackupContent,
  validateFichaFinanceira,
  VERSOES_HOMOLOGADAS,
  compararEstadosIntegrais,
  gerarIdentificadorEstavel
} from './validation';
import { gerarFichaPadraoAtivo, calcularIndicadoresFicha } from './calculation';
import { validarVinculoManual } from './associacoesManuais';
import {
  CATALOGO_B3_COMPLETO,
  CATALOGO_B3_VERSAO,
  CATALOGO_B3_DATA_COLETA
} from './catalogoB3';
import type { VinculoIdentidadeAtivo } from './importacaoBasesPublicas/types';

export const UNIFIED_STORAGE_KEY = 'b3_platform_state_v1';
export const LEGACY_KEY_BIB = 'b3_bib';
export const LEGACY_KEY_CART = 'b3_cart';
export const LEGACY_KEY_CAMADA_BIB = 'b3_camada_bib';
export const LEGACY_KEY_CAMADA_CART = 'b3_camada_cart';
export type { AppState };

export const CATALOGO_PADRAO_B3: AtivoFundamentalista[] = [
  {
    ticker: "BBAS3",
    nome: "Banco do Brasil S.A.",
    classe: "AÇÃO",
    cotacao: 27.50,
    lpa: 4.50,
    vpa: 34.00,
    dpa: 2.80,
    origem: "Catálogo Inicial Demonstrativo B3",
    dataReferencia: "2026-10-30"
  },
  {
    ticker: "PETR4",
    nome: "Petróleo Brasileiro S.A. - Petrobras",
    classe: "AÇÃO",
    cotacao: 38.20,
    lpa: 6.10,
    vpa: 31.00,
    dpa: 4.20,
    origem: "Catálogo Inicial Demonstrativo B3",
    dataReferencia: "2026-10-30"
  },
  {
    ticker: "VALE3",
    nome: "Vale S.A.",
    classe: "AÇÃO",
    cotacao: 62.40,
    lpa: 7.20,
    vpa: 48.00,
    dpa: 5.10,
    origem: "Catálogo Inicial Demonstrativo B3",
    dataReferencia: "2026-10-30"
  },
  {
    ticker: "ITUB4",
    nome: "Itaú Unibanco Holding S.A.",
    classe: "AÇÃO",
    cotacao: 34.10,
    lpa: 3.80,
    vpa: 21.00,
    dpa: 2.10,
    origem: "Catálogo Inicial Demonstrativo B3",
    dataReferencia: "2026-10-30"
  },
  {
    ticker: "B3SA3",
    nome: "B3 S.A. - Brasil, Bolsa, Balcão",
    classe: "AÇÃO",
    cotacao: 11.50,
    lpa: 0.95,
    vpa: 4.20,
    dpa: 0.65,
    origem: "Catálogo Inicial Demonstrativo B3",
    dataReferencia: "2026-10-30"
  }
];

/** Origem dos ativos que nascem só com identidade do catálogo B3/CVM. */
export const ORIGEM_CATALOGO_B3 =
  'Catálogo B3/CVM — identidade oficial (aguardando importação das bases)';

/**
 * Ativos do catálogo completo (ações, FIIs e FIAGROs listados) apenas
 * com identidade: cotação 0 = ausente (nunca preço real)
 * e LPA/VPA/DPA nulos. Valores só entram por importação das bases oficiais
 * ou edição manual — nenhum número é inventado no seed.
 */
export function ativosCatalogoB3(): AtivoFundamentalista[] {
  return CATALOGO_B3_COMPLETO.map((i) => ({
    ticker: i.ticker,
    nome: i.nome,
    classe: i.classe,
    cotacao: 0,
    lpa: null,
    vpa: null,
    dpa: null,
    origem: ORIGEM_CATALOGO_B3,
    dataReferencia: CATALOGO_B3_DATA_COLETA
  }));
}

export interface EstadoCatalogoB3 {
  versao: string;
  excluidos: string[];
}

export function validarEstadoCatalogoB3(raw: unknown): EstadoCatalogoB3 | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { versao?: unknown; excluidos?: unknown };
  if (typeof r.versao !== 'string' || !Array.isArray(r.excluidos)) return undefined;
  return {
    versao: r.versao,
    excluidos: r.excluidos.filter((t): t is string => typeof t === 'string')
      .map((t) => t.toUpperCase().trim())
  };
}

/**
 * Acrescenta à biblioteca os ativos do catálogo que faltam, sem apagar,
 * duplicar ou sobrescrever nenhum ativo existente (dados/importações do
 * usuário vencem sempre) e sem ressuscitar tickers excluídos pelo usuário.
 * Se o catálogo oficial comprovar que um ticker existente é FIAGRO e ele
 * estiver cadastrado em outra classe (ex.: FII), só a classe é corrigida —
 * cotação, nome, LPA/VPA/DPA e demais dados são preservados.
 */
export function mesclarCatalogoB3(
  biblioteca: AtivoFundamentalista[],
  excluidos: string[] = []
): { biblioteca: AtivoFundamentalista[]; adicionados: number; reclassificados: number } {
  const catalogo = ativosCatalogoB3();
  const classeCatalogo = new Map(catalogo.map((a) => [a.ticker, a.classe]));
  let reclassificados = 0;
  const corrigida = biblioteca.map((a) => {
    const oficial = classeCatalogo.get(a.ticker.toUpperCase().trim());
    if (oficial === 'FIAGRO' && a.classe !== 'FIAGRO') {
      reclassificados++;
      return { ...a, classe: 'FIAGRO' as const };
    }
    return a;
  });
  const existentes = new Set(corrigida.map((a) => a.ticker.toUpperCase().trim()));
  const excl = new Set(excluidos.map((t) => t.toUpperCase().trim()));
  const faltantes = catalogo.filter(
    (a) => !existentes.has(a.ticker) && !excl.has(a.ticker)
  );
  return {
    biblioteca: [...corrigida, ...faltantes],
    adicionados: faltantes.length,
    reclassificados
  };
}

// Fallback funcional em memória
const memoryStorage: Record<string, string> = {};

// Conjunto de chaves modificadas em memória cuja versão mais recente está em memória
// (Garante que safeGetItem nunca retorne valor antigo do localStorage após falha de gravação)
const memoryModifiedKeys = new Set<string>();

// Indicador de sessão em memória
let sessionIsMemoryOnly = false;

// Sentinela de exclusão em memória (impede ressuscitar valores do localStorage se removeItem falhar)
const MEMORY_DELETED_TOMBSTONE = '__B3_DELETED_TOMBSTONE__';

export function isLocalStorageAvailable(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const testKey = '__b3_storage_test__';
    window.localStorage.setItem(testKey, testKey);
    window.localStorage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Leitura segura com prioridade de memória (CC01.1.2):
 * Se a chave foi gravada, modificada ou removida em memória nesta sessão,
 * o valor em memória TEM PRIORIDADE ABSOLUTA sobre qualquer valor antigo no localStorage.
 */
export function safeGetItem(key: string): string | null {
  // 1. Se a chave foi modificada ou removida em memória nesta sessão, retorne o valor da memória
  if (memoryModifiedKeys.has(key)) {
    const memVal = memoryStorage[key];
    if (memVal === MEMORY_DELETED_TOMBSTONE || memVal === undefined) {
      return null;
    }
    return memVal;
  }

  // 2. Se localStorage estiver acessível, tenta ler do disco
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
      return null;
    } catch {
      const fallbackMem = memoryStorage[key];
      return fallbackMem === MEMORY_DELETED_TOMBSTONE ? null : (fallbackMem ?? null);
    }
  }

  // 3. Fallback de memória padrão
  const mem = memoryStorage[key];
  return mem === MEMORY_DELETED_TOMBSTONE ? null : (mem ?? null);
}

/**
 * Gravação segura com tratamento estrito de quota e fallback (CC01.1.2):
 * - Nunca apaga dados antigos como tentativa automática de liberar espaço.
 * - Registra em memória como valor autoritativo se a gravação local falhar.
 * - Informa se os dados estão mantidos apenas em memória.
 */
export function safeSetItem(key: string, value: string): StorageOperationResult {
  memoryStorage[key] = value;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
      // Sucesso na persistência permanente: chave sincronizada
      memoryModifiedKeys.delete(key);
      return { success: true, memoryOnly: false };
    } catch (e: any) {
      // Falha de quota ou acesso: memória assume a prioridade autoritativa
      memoryModifiedKeys.add(key);
      sessionIsMemoryOnly = true;

      const isQuota = e?.name === 'QuotaExceededError' || e?.code === 22 || e?.code === 1014 || (e?.message && /quota/i.test(e.message));
      if (isQuota) {
        console.warn(`[Persistência B3] Limite de armazenamento local atingido para chave: ${key}`);
        return {
          success: false,
          quotaExceeded: true,
          memoryOnly: true,
          error: 'Limite de armazenamento local (quota) atingido. Dados mantidos apenas em memória.'
        };
      }
      return {
        success: false,
        quotaExceeded: false,
        memoryOnly: true,
        error: 'Falha ao acessar armazenamento local. Dados mantidos apenas em memória.'
      };
    }
  }

  // LocalStorage indisponível desde o início
  memoryModifiedKeys.add(key);
  sessionIsMemoryOnly = true;
  return {
    success: false,
    quotaExceeded: false,
    memoryOnly: true,
    error: 'Armazenamento local indisponível no navegador. Dados mantidos apenas em memória.'
  };
}

/**
 * Remoção segura com tombstone em memória (CC01.1.2):
 * Se removeItem() no localStorage falhar (ex: bloqueio de quota/permissão),
 * a chave permanece como tombstone em memória com prioridade absoluta,
 * garantindo que leituras futuras NUNCA ressuscitem o valor antigo do disco.
 */
export function safeRemoveItem(key: string): boolean {
  memoryStorage[key] = MEMORY_DELETED_TOMBSTONE;
  memoryModifiedKeys.add(key);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
      // Sucesso definitivo no disco: limpa o tombstone com segurança
      delete memoryStorage[key];
      memoryModifiedKeys.delete(key);
      return true;
    } catch {
      sessionIsMemoryOnly = true;
      // Mantém o tombstone em memória e em memoryModifiedKeys para safeGetItem retornar null
      return false;
    }
  }
  return true;
}

/**
 * Recuperação de incompatibilidade conhecida (12/12/2026): o pacote de
 * cobertura gravou DPA negativo em FIIs com DY mensal negativo no informe
 * (ex.: XPML11, APXR11). validateAtivo rejeita DPA negativo e um único
 * ativo inválido marcava o estado inteiro como CORRUPTED, zerando a
 * biblioteca na tela. Isso não é corrupção dos dados do usuário: é campo
 * derivado inválido, saneável para ausência (null) sem tocar em nenhum
 * outro dado. Qualquer outra invalidade continua sendo corrupção.
 * Retorna o registro saneado, ou null se não for esse caso.
 */
export function sanearAtivoRecuperavel(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.dpa === 'number' && Number.isFinite(r.dpa) && r.dpa < 0) {
    return { ...r, dpa: null };
  }
  return null;
}

let currentIntegrityStatus: IntegrityStatus = 'HEALTHY';
let currentBlockReason: string | undefined = undefined;

export const ServicePersistence = {
  safeGet: safeGetItem,
  safeSet: safeSetItem,
  safeRemove: safeRemoveItem,

  getStatusIntegridade(): IntegrityStatus {
    return currentIntegrityStatus;
  },

  getMotivoBloqueio(): string | undefined {
    return currentBlockReason;
  },

  permiteGravacao(): boolean {
    return currentIntegrityStatus === 'HEALTHY' || currentIntegrityStatus === 'MEMORY_ONLY';
  },

  definirStatusIntegridade(status: IntegrityStatus, motivo?: string): void {
    currentIntegrityStatus = status;
    currentBlockReason = motivo;
  },

  isMemoryOnlyActive(): boolean {
    return sessionIsMemoryOnly || !isLocalStorageAvailable();
  },

  /**
   * Fase A da Migração Legada: Pré-validação rigorosa de todos os registros (CC01.1.3 - Correção 03)
   * Bloqueia qualquer migração se houver 1 registro inválido ou inconsistência nos dados legados.
   */
  preValidarMigracaoLegada(
    rawBibStr: string | null,
    rawCartStr: string | null
  ): {
    podeMigrar: boolean;
    erros: string[];
    bibliotecaValida: AtivoFundamentalista[];
    carteiraValida: PosicaoCarteira[];
  } {
    const erros: string[] = [];
    const bibliotecaValida: AtivoFundamentalista[] = [];
    const carteiraValida: PosicaoCarteira[] = [];
    const tickersVistos = new Set<string>();
    const idsVistos = new Set<string>();

    // 1. Pré-validação da Carteira
    if (rawCartStr !== null) {
      try {
        const arr = JSON.parse(rawCartStr);
        if (!Array.isArray(arr)) {
          erros.push('Carteira legada não é um array válido.');
        } else {
          for (let i = 0; i < arr.length; i++) {
            const item = arr[i];
            const res = validatePosicao(item, idsVistos);
            if (!res.valido || !res.posicao) {
              erros.push(`Posição ${i + 1} inválida na carteira legada: ${res.motivo || 'dados corrompidos'}`);
            } else {
              idsVistos.add(res.posicao.id);
              carteiraValida.push(res.posicao);
            }
          }
        }
      } catch {
        erros.push('Sintaxe JSON malformada na carteira legada.');
      }
    }

    // 2. Pré-validação da Biblioteca
    if (rawBibStr !== null) {
      try {
        const arr = JSON.parse(rawBibStr);
        if (!Array.isArray(arr)) {
          erros.push('Biblioteca legada não é um array válido.');
        } else {
          for (let i = 0; i < arr.length; i++) {
            const item = arr[i];
            let res = validateAtivo(item);
            if (!res.valido) {
              const saneado = sanearAtivoRecuperavel(item);
              if (saneado) res = validateAtivo(saneado);
            }
            if (!res.valido || !res.ativo) {
              erros.push(`Ativo ${i + 1} inválido na biblioteca legada: ${res.motivo || 'dados corrompidos'}`);
            } else if (tickersVistos.has(res.ativo.ticker)) {
              erros.push(`Ticker duplicado "${res.ativo.ticker}" na biblioteca legada.`);
            } else {
              tickersVistos.add(res.ativo.ticker);
              bibliotecaValida.push(res.ativo);
            }
          }
        }
      } catch {
        erros.push('Sintaxe JSON malformada na biblioteca legada.');
      }
    }

    return {
      podeMigrar: erros.length === 0,
      erros,
      bibliotecaValida,
      carteiraValida
    };
  },

  /**
   * CC01.1.3:
   * Leitura antes de gravação com identificação estrita de estados de integridade:
   * HEALTHY | MEMORY_ONLY | CORRUPTED | UNSUPPORTED_VERSION | RECOVERY_REQUIRED
   * Bloqueia migrações automáticas e inicialização de catálogo sobre dados corrompidos.
   */
  carregarEstado(): AppState {
    const storageAvailable = isLocalStorageAvailable();

    const rawUnifiedStr = safeGetItem(UNIFIED_STORAGE_KEY);
    const rawBibLegacyStr = safeGetItem(LEGACY_KEY_BIB) ?? safeGetItem(LEGACY_KEY_CAMADA_BIB);
    const rawCartLegacyStr = safeGetItem(LEGACY_KEY_CART) ?? safeGetItem(LEGACY_KEY_CAMADA_CART);

    let biblioteca: AtivoFundamentalista[] = [];
    let carteira: PosicaoCarteira[] = [];

    // CENÁRIO A: ESTADO UNIFICADO JÁ EXISTE (Fonte Primária)
    if (rawUnifiedStr !== null) {
      try {
        const unified = JSON.parse(rawUnifiedStr);
        const versaoReconhecida =
          VERSOES_HOMOLOGADAS.includes(unified?.schemaVersion) ||
          VERSOES_HOMOLOGADAS.includes(unified?.version);

        if (!versaoReconhecida) {
          currentIntegrityStatus = 'UNSUPPORTED_VERSION';
          currentBlockReason = `Versão do estado unificado não homologada: "${unified?.schemaVersion || unified?.version}". Gravações comuns bloqueadas.`;
          return {
            biblioteca: [],
            carteira: [],
            storageAvailable,
            isMemoryOnly: sessionIsMemoryOnly,
            quotaWarning: false,
            statusIntegridade: 'UNSUPPORTED_VERSION',
            motivoBloqueio: currentBlockReason,
            corrupcaoEstadoUnificado: true
          };
        }

        if (
          !unified ||
          typeof unified !== 'object' ||
          unified.app !== 'Plataforma Fundamentalista B3' ||
          !Array.isArray(unified.biblioteca) ||
          !Array.isArray(unified.carteira)
        ) {
          currentIntegrityStatus = 'CORRUPTED';
          currentBlockReason = 'Estrutura fundamental do estado unificado inválida. Gravações comuns bloqueadas.';
          return {
            biblioteca: [],
            carteira: [],
            storageAvailable,
            isMemoryOnly: sessionIsMemoryOnly,
            quotaWarning: false,
            statusIntegridade: 'CORRUPTED',
            motivoBloqueio: currentBlockReason,
            corrupcaoEstadoUnificado: true
          };
        }

        // Validação integral de todos os ativos
        let inconsistencia = false;
        let precisaSalvarSaneamento = false;
        const mapBib = new Map<string, AtivoFundamentalista>();
        for (const item of unified.biblioteca) {
          let res = validateAtivo(item);
          if (!res.valido) {
            // Incompatibilidade conhecida e saneável (DPA negativo
            // gravado pelo pacote de cobertura) migra para ausência em
            // vez de bloquear o estado inteiro como corrupção.
            const saneado = sanearAtivoRecuperavel(item);
            if (saneado) {
              const resSaneado = validateAtivo(saneado);
              if (resSaneado.valido) {
                res = resSaneado;
                precisaSalvarSaneamento = true;
              }
            }
          }
          if (res.valido && res.ativo && !mapBib.has(res.ativo.ticker)) {
            mapBib.set(res.ativo.ticker, res.ativo);
          } else {
            inconsistencia = true;
            break;
          }
        }

        // Validação integral de todas as posições
        const idsVistos = new Set<string>();
        const cartTemp: PosicaoCarteira[] = [];
        let precisaSalvarIds = false;
        if (!inconsistencia) {
          for (const item of unified.carteira) {
            const res = validatePosicao(item, idsVistos);
            if (res.valido && res.posicao) {
              if (res.gerouNovoId) precisaSalvarIds = true;
              idsVistos.add(res.posicao.id);
              cartTemp.push(res.posicao);
            } else {
              inconsistencia = true;
              break;
            }
          }
        }

        if (inconsistencia) {
          currentIntegrityStatus = 'CORRUPTED';
          currentBlockReason = 'Registros corrompidos ou duplicados detectados no estado unificado. Gravações bloqueadas.';
          return {
            biblioteca: [],
            carteira: [],
            storageAvailable,
            isMemoryOnly: sessionIsMemoryOnly,
            quotaWarning: false,
            statusIntegridade: 'CORRUPTED',
            motivoBloqueio: currentBlockReason,
            corrupcaoEstadoUnificado: true
          };
        }

        biblioteca = Array.from(mapBib.values());
        carteira = cartTemp;

        // Fichas Financeiras e Histórico (CC02)
        const fichasFinanceiras: Record<string, FichaFinanceiraCompleta> = {};
        const sourceFichas = unified.fichasFinanceiras || unified.fichas;
        if (sourceFichas && typeof sourceFichas === 'object') {
          for (const [k, v] of Object.entries(sourceFichas)) {
            const valF = validateFichaFinanceira(v);
            if (valF.valido && valF.ficha) {
              fichasFinanceiras[k.toUpperCase()] = valF.ficha;
            }
          }
        }

        // Para cada ativo da biblioteca, garantir que possua uma ficha completa cadastrada
        for (const atv of biblioteca) {
          const tick = atv.ticker.toUpperCase();
          if (!fichasFinanceiras[tick]) {
            fichasFinanceiras[tick] = gerarFichaPadraoAtivo(atv);
          }
        }

        const historicoFichas: FichaHistoricoItem[] = [];
        if (Array.isArray(unified.historicoFichas)) {
          for (const h of unified.historicoFichas) {
            if (h && typeof h === 'object' && h.ticker && (h.dados || h.snapshot)) {
              // Forma compacta persistida não traz `dados` (duplicava o
              // snapshot); reconstrói a partir do snapshot na leitura.
              if (!h.dados && h.snapshot) {
                const snap = h.snapshot;
                h.dados =
                  snap.dadosAcao ||
                  (snap.dadosFII
                    ? snap.dadosFII.tijolo || snap.dadosFII.papel || snap.dadosFII.outros
                    : null) ||
                  snap.dadosFIAGRO ||
                  snap.dados ||
                  {};
              }
              historicoFichas.push(h);
            }
          }
        }

        const lotesImportacao: LoteImportacao[] = [];
        if (Array.isArray(unified.lotesImportacao)) {
          for (const l of unified.lotesImportacao) {
            if (l && typeof l === 'object' && l.id) {
              lotesImportacao.push(l);
            }
          }
        }

        // Associações manuais de pendências: entradas inválidas são descartadas
        // na leitura (nunca quebram o carregamento do estado).
        const vinculosManuais: VinculoIdentidadeAtivo[] = [];
        if (Array.isArray(unified.vinculosManuais)) {
          for (const v of unified.vinculosManuais) {
            const res = validarVinculoManual(v);
            if (res.valido && res.vinculo) vinculosManuais.push(res.vinculo);
          }
        }

        // Catálogo completo B3: biblioteca existente recebe os ativos que
        // faltam (sem sobrescrever dados do usuário nem ressuscitar
        // exclusões registradas). Só grava quando algo foi acrescentado.
        const catalogoAnterior = validarEstadoCatalogoB3(unified.catalogoB3);
        let catalogoB3: EstadoCatalogoB3 =
          catalogoAnterior ?? { versao: '', excluidos: [] };
        let adicionadosCatalogo = 0;
        if (biblioteca.length === 0 && !catalogoAnterior) {
          // Biblioteca vazia gravada sem registro do catálogo = usuário
          // excluiu tudo intencionalmente (versão antiga). Respeita a
          // exclusão total em vez de reinjetar o catálogo.
          catalogoB3 = {
            versao: CATALOGO_B3_VERSAO,
            excluidos: CATALOGO_B3_COMPLETO.map((i) => i.ticker)
          };
          adicionadosCatalogo = -1; // força gravar o registro da exclusão
        } else if (catalogoB3.versao !== CATALOGO_B3_VERSAO) {
          const mescla = mesclarCatalogoB3(biblioteca, catalogoB3.excluidos);
          biblioteca = mescla.biblioteca;
          adicionadosCatalogo = mescla.adicionados;
          for (const atv of biblioteca) {
            const tick = atv.ticker.toUpperCase();
            if (!fichasFinanceiras[tick]) {
              fichasFinanceiras[tick] = gerarFichaPadraoAtivo(atv);
            }
          }
          catalogoB3 = { versao: CATALOGO_B3_VERSAO, excluidos: catalogoB3.excluidos };
        }

        currentIntegrityStatus = sessionIsMemoryOnly ? 'MEMORY_ONLY' : 'HEALTHY';
        currentBlockReason = undefined;

        if (precisaSalvarIds || adicionadosCatalogo !== 0 || precisaSalvarSaneamento) {
          this.salvarEstado({ biblioteca, carteira, fichasFinanceiras, historicoFichas, lotesImportacao, vinculosManuais, catalogoB3 });
        }

        return {
          biblioteca,
          carteira,
          fichasFinanceiras,
          historicoFichas,
          lotesImportacao,
          vinculosManuais,
          catalogoB3,
          storageAvailable,
          isMemoryOnly: sessionIsMemoryOnly,
          quotaWarning: false,
          statusIntegridade: currentIntegrityStatus,
          corrupcaoEstadoUnificado: false
        };
      } catch {
        currentIntegrityStatus = 'CORRUPTED';
        currentBlockReason = 'Sintaxe JSON malformada ou truncada no estado unificado. Gravações bloqueadas.';
        return {
          biblioteca: [],
          carteira: [],
          storageAvailable,
          isMemoryOnly: sessionIsMemoryOnly,
          quotaWarning: false,
          statusIntegridade: 'CORRUPTED',
          motivoBloqueio: currentBlockReason,
          corrupcaoEstadoUnificado: true
        };
      }
    }

    // CENÁRIO B: ESTADO UNIFICADO AUSENTE — INSPEÇÃO DAS CHAVES LEGADAS
    const existeChaveBib = rawBibLegacyStr !== null;
    const existeChaveCart = rawCartLegacyStr !== null;

    if (existeChaveBib || existeChaveCart) {
      // Fase A: Pré-validação rigorosa (não descarta nada silenciosamente)
      const preVal = this.preValidarMigracaoLegada(rawBibLegacyStr, rawCartLegacyStr);

      if (!preVal.podeMigrar) {
        // Bloqueia migração automática, preserva dados originais
        currentIntegrityStatus = 'RECOVERY_REQUIRED';
        currentBlockReason = `Inconsistências críticas nos dados legados: ${preVal.erros.join('; ')}. Gravação bloqueada.`;
        return {
          biblioteca: [],
          carteira: [],
          storageAvailable,
          isMemoryOnly: sessionIsMemoryOnly,
          quotaWarning: false,
          statusIntegridade: 'RECOVERY_REQUIRED',
          motivoBloqueio: currentBlockReason,
          corrupcaoBiblioteca: !preVal.podeMigrar,
          corrupcaoCarteira: !preVal.podeMigrar
        };
      }

      // Fase B: Migração autorizada - gravar, reler e comparar antes de remover chaves legadas
      carteira = preVal.carteiraValida;
      let catalogoB3Legado: EstadoCatalogoB3 = { versao: CATALOGO_B3_VERSAO, excluidos: [] };
      if (existeChaveBib && preVal.bibliotecaValida.length === 0) {
        // "[]" legado = exclusão total intencional: não reinjeta o catálogo.
        biblioteca = [];
        catalogoB3Legado = {
          versao: CATALOGO_B3_VERSAO,
          excluidos: CATALOGO_B3_COMPLETO.map((i) => i.ticker)
        };
      } else if (existeChaveBib) {
        // Biblioteca legada do usuário + faltantes do catálogo completo,
        // sem sobrescrever nenhum registro migrado.
        biblioteca = mesclarCatalogoB3(preVal.bibliotecaValida).biblioteca;
      } else {
        biblioteca = ativosCatalogoB3();
      }

      // Inicializar fichas padrão para os ativos migrados
      const fichasFinanceiras: Record<string, FichaFinanceiraCompleta> = {};
      for (const atv of biblioteca) {
        fichasFinanceiras[atv.ticker.toUpperCase()] = gerarFichaPadraoAtivo(atv);
      }
      const historicoFichas: FichaHistoricoItem[] = [];

      currentIntegrityStatus = sessionIsMemoryOnly ? 'MEMORY_ONLY' : 'HEALTHY';
      currentBlockReason = undefined;

      // 1. Gravar estado unificado. vinculosManuais é passado explicitamente
      // (vazio: o estado unificado está ausente, então não há associações a
      // preservar) para que salvarEstado não faça a leitura de preservação —
      // essa leitura deslocaria a releitura de verificação abaixo e quebraria
      // a detecção de divergência (CC01.1.4 T08). Ver também o mesmo cuidado
      // em executarRestauracaoSegura.
      const resGravacao = this.salvarEstado({ biblioteca, carteira, fichasFinanceiras, historicoFichas, vinculosManuais: [], catalogoB3: catalogoB3Legado });
      if (!resGravacao.success || resGravacao.memoryOnly) {
        currentIntegrityStatus = 'MEMORY_ONLY';
        currentBlockReason = 'Migração validada, mas a gravação permanente falhou. As chaves legadas foram preservadas.';
        return {
          biblioteca,
          carteira,
          fichasFinanceiras,
          historicoFichas,
          catalogoB3: catalogoB3Legado,
          storageAvailable,
          isMemoryOnly: true,
          quotaWarning: true,
          statusIntegridade: currentIntegrityStatus,
          motivoBloqueio: currentBlockReason
        };
      }

      // 2. Relê-lo do armazenamento e comparar integralmente
      let estadoPersistido: any = null;
      try {
        const rawPersistido = safeGetItem(UNIFIED_STORAGE_KEY);
        if (rawPersistido !== null) estadoPersistido = JSON.parse(rawPersistido);
      } catch {}

      const compMigracao = estadoPersistido &&
        estadoPersistido.app === 'Plataforma Fundamentalista B3' &&
        (estadoPersistido.schemaVersion === 1 || estadoPersistido.version === '1.0.0-CC01.4' || estadoPersistido.version === '1.0.0-CC02.0' || estadoPersistido.version === '1.0.0-CC02.1')
          ? compararEstadosIntegrais(
              { biblioteca, carteira },
              { biblioteca: estadoPersistido.biblioteca, carteira: estadoPersistido.carteira }
            )
          : { confere: false, divergencias: ['Estado unificado ausente ou com cabeçalho inválido'] };

      if (!compMigracao.confere) {
        currentIntegrityStatus = 'RECOVERY_REQUIRED';
        currentBlockReason = `Migração não confirmada na releitura; chaves legadas preservadas. ${compMigracao.divergencias.join('; ')}`;
        return {
          biblioteca: [],
          carteira: [],
          storageAvailable,
          isMemoryOnly: sessionIsMemoryOnly,
          quotaWarning: false,
          statusIntegridade: currentIntegrityStatus,
          motivoBloqueio: currentBlockReason
        };
      }

      // 3. Só remove as chaves antigas depois de TODAS as etapas anteriores aprovadas
      safeRemoveItem(LEGACY_KEY_BIB);
      safeRemoveItem(LEGACY_KEY_CAMADA_BIB);
      safeRemoveItem(LEGACY_KEY_CART);
      safeRemoveItem(LEGACY_KEY_CAMADA_CART);

      currentIntegrityStatus = 'HEALTHY';
      currentBlockReason = undefined;

      return {
        biblioteca,
        carteira,
        fichasFinanceiras,
        historicoFichas,
        catalogoB3: catalogoB3Legado,
        storageAvailable,
        isMemoryOnly: sessionIsMemoryOnly,
        quotaWarning: false,
        statusIntegridade: currentIntegrityStatus
      };
    }

    // CENÁRIO C: PRIMEIRA EXECUÇÃO GENUÍNA (NENHUM DADO ANTERIOR EXISTENTE)
    // Biblioteca nova nasce com o catálogo completo só com identidade.
    biblioteca = ativosCatalogoB3();
    carteira = [];
    const fichasFinanceiras: Record<string, FichaFinanceiraCompleta> = {};
    for (const atv of biblioteca) {
      fichasFinanceiras[atv.ticker.toUpperCase()] = gerarFichaPadraoAtivo(atv);
    }
    const historicoFichas: FichaHistoricoItem[] = [];
    currentIntegrityStatus = sessionIsMemoryOnly ? 'MEMORY_ONLY' : 'HEALTHY';
    currentBlockReason = undefined;
    // Primeira execução: não há associações a preservar; passar [] evita a
    // leitura de preservação (mesmo motivo da migração acima).
    this.salvarEstado({ biblioteca, carteira, fichasFinanceiras, historicoFichas, vinculosManuais: [], catalogoB3: { versao: CATALOGO_B3_VERSAO, excluidos: [] } });

    return {
      biblioteca,
      carteira,
      fichasFinanceiras,
      historicoFichas,
      catalogoB3: { versao: CATALOGO_B3_VERSAO, excluidos: [] },
      storageAvailable,
      isMemoryOnly: sessionIsMemoryOnly,
      quotaWarning: false,
      statusIntegridade: currentIntegrityStatus
    };
  },

  /**
   * Gravação em chave única versionada com bloqueio de integridade (CC01.1.3 - Correção 02)
   */
  salvarEstado(
    estado: {
      biblioteca: AtivoFundamentalista[];
      carteira: PosicaoCarteira[];
      fichasFinanceiras?: Record<string, FichaFinanceiraCompleta>;
      historicoFichas?: FichaHistoricoItem[];
      lotesImportacao?: LoteImportacao[];
      vinculosManuais?: VinculoIdentidadeAtivo[];
      catalogoB3?: EstadoCatalogoB3;
    },
    forcarRecuperacao = false
  ): StorageOperationResult {
    if (!forcarRecuperacao && !this.permiteGravacao()) {
      return {
        success: false,
        bloqueadoPorIntegridade: true,
        statusIntegridade: currentIntegrityStatus,
        error: `Gravação bloqueada: O armazenamento encontra-se no estado "${currentIntegrityStatus}". Mutações comuns foram bloqueadas para proteger os dados. Recupere o estado via restauração de backup válido.`
      };
    }

    try {
      // Associações manuais: quando o chamador não as informa, preserva as já
      // gravadas — nenhuma gravação parcial (biblioteca, carteira, lote de
      // importação, restauração) pode apagá-las em silêncio.
      let vinculosManuais = estado.vinculosManuais;
      if (vinculosManuais === undefined) {
        try {
          const rawAtual = safeGetItem(UNIFIED_STORAGE_KEY);
          if (rawAtual !== null) {
            const atual = JSON.parse(rawAtual);
            if (Array.isArray(atual?.vinculosManuais)) {
              vinculosManuais = atual.vinculosManuais.filter(
                (v: unknown) => validarVinculoManual(v).valido
              );
            }
          }
        } catch {
          vinculosManuais = undefined;
        }
      }

      // Catálogo B3 (versão semeada + exclusões): mesma regra de preservação
      // das associações manuais — gravação parcial nunca apaga o registro,
      // senão ativos excluídos pelo usuário ressuscitariam na próxima abertura.
      let catalogoB3 = estado.catalogoB3;
      if (catalogoB3 === undefined) {
        try {
          const rawAtual = safeGetItem(UNIFIED_STORAGE_KEY);
          if (rawAtual !== null) {
            catalogoB3 = validarEstadoCatalogoB3(JSON.parse(rawAtual)?.catalogoB3);
          }
        } catch {
          catalogoB3 = undefined;
        }
      }

      // Compactação da forma persistida (12/12/2026): `indicadores` é dado
      // DERIVADO (recalculável por calcularIndicadoresFicha) e verboso
      // (fórmula/mensagem por indicador). Persisti-lo em 1.395 fichas e em
      // cada snapshot do histórico fazia o estado pós-confirmação de
      // fundamentos (965 fichas + 1.930 snapshots) passar de 7,5 MB de JSON
      // e estourar a quota do localStorage: a gravação falhava, o rollback
      // restaurava tudo e o botão Confirmar parecia não fazer nada.
      // A forma em memória não muda; só o que vai para o disco é compacto.
      const fichasCompactas = estado.fichasFinanceiras
        ? Object.fromEntries(
            Object.entries(estado.fichasFinanceiras).map(([tick, ficha]) => {
              if (!ficha || typeof ficha !== 'object' || !('indicadores' in ficha)) {
                return [tick, ficha];
              }
              const { indicadores: _derivado, ...semIndicadores } = ficha;
              return [tick, semIndicadores];
            })
          )
        : estado.fichasFinanceiras;
      const historicoCompacto = estado.historicoFichas?.map((item) => {
        if (!item || typeof item !== 'object') return item;
        // `dados` é subconjunto de `snapshot` (dadosAcao/dadosFII/dadosFIAGRO):
        // persistir os dois duplicava cada snapshot. Na leitura, `dados` é
        // reconstruído a partir do snapshot (ver carregarEstado).
        const { dados: _duplicado, ...semDados } = item as typeof item & { dados?: unknown };
        const snap = item.snapshot;
        if (!snap || typeof snap !== 'object' || !('indicadores' in snap)) return semDados;
        const { indicadores: _derivado, ...snapshotSemIndicadores } = snap;
        return { ...semDados, snapshot: snapshotSemIndicadores };
      });

      const unified: UnifiedPlatformState = {
        app: 'Plataforma Fundamentalista B3',
        schemaVersion: 1,
        version: '1.0.0-CC02.1.3',
        updatedAt: new Date().toISOString(),
        biblioteca: estado.biblioteca,
        carteira: estado.carteira,
        fichasFinanceiras: fichasCompactas as typeof estado.fichasFinanceiras,
        historicoFichas: historicoCompacto as typeof estado.historicoFichas,
        lotesImportacao: estado.lotesImportacao,
        vinculosManuais,
        catalogoB3
      };

      const unifiedJson = JSON.stringify(unified);
      const resUnified = safeSetItem(UNIFIED_STORAGE_KEY, unifiedJson);
      if (resUnified.memoryOnly) {
        currentIntegrityStatus = 'MEMORY_ONLY';
      }

      try {
        const bibJson = JSON.stringify(estado.biblioteca);
        const cartJson = JSON.stringify(estado.carteira);
        safeSetItem(LEGACY_KEY_BIB, bibJson);
        safeSetItem(LEGACY_KEY_CART, cartJson);
        // As chaves "camada" eram cópias idênticas das legadas (só leitura de
        // reserva quando a legada falta): gravá-las duplicava ~260 KB e
        // consumia quota à toa. Remove as cópias antigas para liberar espaço.
        safeRemoveItem(LEGACY_KEY_CAMADA_BIB);
        safeRemoveItem(LEGACY_KEY_CAMADA_CART);
      } catch (errSync) {
        console.warn('[Persistência B3] Aviso ao sincronizar chaves legadas:', errSync);
      }

      return resUnified;
    } catch {
      return {
        success: false,
        memoryOnly: true,
        error: 'Erro interno ao serializar estado.'
      };
    }
  },

  /**
   * Captura snapshot bruto de todas as chaves (preserva inclusive conteúdo inválido/corrompido)
   */
  capturarSnapshotBruto(): {
    keys: string[];
    values: Record<string, string | null | undefined>;
    readErrors: Record<string, string>;
    captureComplete: boolean;
    memoryValues: Record<string, string>;
    modified: string[];
    integrityStatus: IntegrityStatus;
    blockReason?: string;
    memoryOnly: boolean;
  } {
    const keys = [UNIFIED_STORAGE_KEY, LEGACY_KEY_BIB, LEGACY_KEY_CAMADA_BIB, LEGACY_KEY_CART, LEGACY_KEY_CAMADA_CART];
    const values: Record<string, string | null | undefined> = {};
    const memoryValues: Record<string, string> = {};
    const readErrors: Record<string, string> = {};
    let captureComplete = true;
    const modified: string[] = [];

    for (const key of keys) {
      try {
        const val = localStorage.getItem(key);
        values[key] = val; // null para chave legitimamente inexistente
      } catch (e: any) {
        captureComplete = false;
        readErrors[key] = e?.message || 'Erro de leitura em localStorage';
        values[key] = undefined; // Distingue erro de leitura de null
      }

      if (Object.prototype.hasOwnProperty.call(memoryStorage, key)) {
        memoryValues[key] = memoryStorage[key];
      }
      if (memoryModifiedKeys.has(key)) {
        modified.push(key);
      }
    }

    return {
      keys,
      values,
      readErrors,
      captureComplete,
      memoryValues,
      modified,
      integrityStatus: currentIntegrityStatus,
      blockReason: currentBlockReason,
      memoryOnly: sessionIsMemoryOnly
    };
  },

  /**
   * Restaura snapshot bruto de todas as chaves
   */
  restaurarSnapshotBruto(snapshot: {
    keys: string[];
    values: Record<string, string | null | undefined>;
    readErrors?: Record<string, string>;
    captureComplete?: boolean;
    memoryValues: Record<string, string>;
    modified: string[];
    integrityStatus: IntegrityStatus;
    blockReason?: string;
    memoryOnly: boolean;
  }): { confere: boolean; persistenciaConfirmada: boolean } {
    if (!snapshot || !snapshot.captureComplete) {
      currentIntegrityStatus = 'RECOVERY_REQUIRED';
      currentBlockReason = 'Não é possível executar rollback: a captura inicial do snapshot bruto falhou em uma ou mais chaves.';
      return { confere: false, persistenciaConfirmada: false };
    }

    // 1. MODO MEMORY_ONLY: Nenhuma tentativa de escrita ou remoção no localStorage
    if (snapshot.memoryOnly) {
      memoryModifiedKeys.clear();
      for (const key of snapshot.keys) {
        if (Object.prototype.hasOwnProperty.call(snapshot.memoryValues, key)) {
          memoryStorage[key] = snapshot.memoryValues[key];
        } else {
          delete memoryStorage[key];
        }
      }
      for (const modKey of snapshot.modified) {
        memoryModifiedKeys.add(modKey);
      }

      let memoriaConfere = memoryModifiedKeys.size === snapshot.modified.length;
      if (memoriaConfere) {
        for (const modKey of snapshot.modified) {
          if (!memoryModifiedKeys.has(modKey)) {
            memoriaConfere = false;
            break;
          }
          const expectedVal = Object.prototype.hasOwnProperty.call(snapshot.memoryValues, modKey)
            ? snapshot.memoryValues[modKey]
            : undefined;
          const actualVal = memoryStorage[modKey];
          if (expectedVal !== actualVal) {
            memoriaConfere = false;
            break;
          }
        }
      }

      if (memoriaConfere) {
        currentIntegrityStatus = snapshot.integrityStatus;
        currentBlockReason = snapshot.blockReason;
        sessionIsMemoryOnly = true;
        return { confere: true, persistenciaConfirmada: false };
      } else {
        currentIntegrityStatus = 'RECOVERY_REQUIRED';
        currentBlockReason = 'Falha ao restaurar a camada de memória em modo MEMORY_ONLY.';
        return { confere: false, persistenciaConfirmada: false };
      }
    }

    // 2. MODO PERMANENTE: Restauração física direta no localStorage
    let discoOk = true;

    for (const key of snapshot.keys) {
      try {
        const originalVal = snapshot.values[key];
        if (originalVal === null) {
          localStorage.removeItem(key);
        } else if (typeof originalVal === 'string') {
          localStorage.setItem(key, originalVal);
        } else {
          discoOk = false;
        }
      } catch {
        discoOk = false;
      }
    }

    // Releitura DIRETA do localStorage (sem utilizar safeGet) para comprovação efetiva do disco
    let discoConfere = discoOk;
    if (discoConfere) {
      for (const key of snapshot.keys) {
        try {
          const valorEfetivoDisco = localStorage.getItem(key);
          const valorEsperadoDisco = snapshot.values[key];
          if (valorEfetivoDisco !== valorEsperadoDisco) {
            discoConfere = false;
            break;
          }
        } catch {
          discoConfere = false;
          break;
        }
      }
    }

    // Restauração separada da camada de memória exatamente ao estado original do snapshot
    memoryModifiedKeys.clear();
    for (const key of snapshot.keys) {
      if (Object.prototype.hasOwnProperty.call(snapshot.memoryValues, key)) {
        memoryStorage[key] = snapshot.memoryValues[key];
      } else {
        delete memoryStorage[key];
      }
    }
    for (const modKey of snapshot.modified) {
      memoryModifiedKeys.add(modKey);
    }

    // Verificação separada do estado de memória
    let memoriaConfere = memoryModifiedKeys.size === snapshot.modified.length;
    if (memoriaConfere) {
      for (const modKey of snapshot.modified) {
        if (!memoryModifiedKeys.has(modKey)) {
          memoriaConfere = false;
          break;
        }
        const expectedVal = Object.prototype.hasOwnProperty.call(snapshot.memoryValues, modKey)
          ? snapshot.memoryValues[modKey]
          : undefined;
        const actualVal = memoryStorage[modKey];
        if (expectedVal !== actualVal) {
          memoriaConfere = false;
          break;
        }
      }
    }

    if (discoConfere && memoriaConfere) {
      currentIntegrityStatus = snapshot.integrityStatus;
      currentBlockReason = snapshot.blockReason;
      sessionIsMemoryOnly = false;
      return { confere: true, persistenciaConfirmada: true };
    }

    currentIntegrityStatus = 'RECOVERY_REQUIRED';
    currentBlockReason = 'Não foi possível confirmar a restauração integral do snapshot bruto anterior na releitura direta do localStorage ou na camada de memória.';
    return { confere: false, persistenciaConfirmada: false };
  },

  /**
   * Transação Segura de Restauração com snapshot bruto e rollback verificável (CC01.1.4)
   */
  executarRestauracaoSegura(backupPayload: any): {
    sucesso: boolean;
    rollbackExecutado: boolean;
    rollbackFalhou?: boolean;
    erro?: string;
    divergencias?: string[];
    isMemoryOnly: boolean;
    estado?: { biblioteca: AtivoFundamentalista[]; carteira: PosicaoCarteira[] };
  } {
    // 1. Validar integralmente o backup
    const val = validateBackupContent(backupPayload);
    if (!val.valido || !val.dados) {
      return {
        sucesso: false,
        rollbackExecutado: false,
        erro: val.erro || 'Backup inválido ou rejeitado pela validação estrita.',
        isMemoryOnly: sessionIsMemoryOnly
      };
    }

    // CC03.3 — item médio 13: registra se a sessão JÁ estava em modo
    // memória (MEMORY_ONLY) antes da restauração. Só nesse caso a
    // gravação apenas em memória conta como sucesso (é o propósito do
    // modo: o disco já não funciona e os dados vivem na sessão). Se a
    // sessão estava saudável e a gravação falha no meio da restauração,
    // o comportamento seguro é abortar e reverter (rollback) — aceitar
    // "em memória" ali deixaria o disco com o estado antigo e a memória
    // com o novo, sem o usuário saber.
    const modoMemoriaAoIniciar = currentIntegrityStatus === 'MEMORY_ONLY';

    // 2. Normalizar os dados conforme o contrato oficial
    const backupNormalizado = val.dados;

    // 3. CAPTURA INTEGRAL DO SNAPSHOT BRUTO ANTES DE QUALQUER ESCRITA OU REMOÇÃO
    const snapshotBrutoAnterior = this.capturarSnapshotBruto();

    // Se a captura do snapshot não for integralmente confirmada, abortar a restauração imediatamente sem modificar nenhuma chave.
    if (!snapshotBrutoAnterior.captureComplete) {
      return {
        sucesso: false,
        rollbackExecutado: false,
        rollbackFalhou: false,
        erro: `Restauração abortada sem modificar o armazenamento: a captura do snapshot bruto falhou em uma ou mais chaves (${Object.keys(snapshotBrutoAnterior.readErrors).join(', ')}).`,
        isMemoryOnly: sessionIsMemoryOnly
      };
    }

    // Associações manuais: o backup JSON não as contém; a restauração mantém
    // as atuais. Elas são extraídas do snapshot JÁ capturado (sem leitura
    // extra): uma leitura adicional aqui deslocaria a contagem de leituras
    // da conferência pós-gravação e quebraria a detecção de divergência
    // (regressão detectada pelos testes CC01.1.3 T02–T06 e CC01.1.4 T03).
    // A prioridade memória/disco espelha safeGetItem: se a chave foi
    // modificada em memória nesta sessão, vale o valor em memória.
    let vinculosManuaisAtuais: VinculoIdentidadeAtivo[] = [];
    try {
      const bruto = snapshotBrutoAnterior.modified.includes(UNIFIED_STORAGE_KEY)
        ? snapshotBrutoAnterior.memoryValues[UNIFIED_STORAGE_KEY]
        : snapshotBrutoAnterior.values[UNIFIED_STORAGE_KEY];
      if (typeof bruto === 'string') {
        const parsed = JSON.parse(bruto);
        if (Array.isArray(parsed?.vinculosManuais)) {
          vinculosManuaisAtuais = parsed.vinculosManuais.filter(
            (v: unknown) => validarVinculoManual(v).valido
          );
        }
      }
    } catch {
      vinculosManuaisAtuais = [];
    }

    // Catálogo B3: idem — extraído do snapshot já capturado. Sem registro
    // anterior, grava a versão atual como semeada para a restauração não
    // disparar a migração do catálogo no meio da conferência pós-gravação
    // (o backup restaurado é a biblioteca que o usuário escolheu).
    let catalogoB3Atual: EstadoCatalogoB3 = { versao: CATALOGO_B3_VERSAO, excluidos: [] };
    try {
      const bruto = snapshotBrutoAnterior.modified.includes(UNIFIED_STORAGE_KEY)
        ? snapshotBrutoAnterior.memoryValues[UNIFIED_STORAGE_KEY]
        : snapshotBrutoAnterior.values[UNIFIED_STORAGE_KEY];
      if (typeof bruto === 'string') {
        catalogoB3Atual =
          validarEstadoCatalogoB3(JSON.parse(bruto)?.catalogoB3) ?? catalogoB3Atual;
      }
    } catch {
      // mantém o padrão acima
    }

    let sucesso = false;
    let rollbackExecutado = false;
    let rollbackFalhou = false;
    let divergenciasEncontradas: string[] = [];

    try {
      let fichasObj: Record<string, FichaFinanceiraCompleta> | undefined = undefined;
      if (Array.isArray(backupNormalizado.fichas)) {
        fichasObj = {};
        for (const f of backupNormalizado.fichas) {
          fichasObj[f.ticker.toUpperCase()] = f;
        }
      } else if (backupNormalizado.fichas && typeof backupNormalizado.fichas === 'object') {
        fichasObj = backupNormalizado.fichas as Record<string, FichaFinanceiraCompleta>;
      }

      // 4. Executar a gravação com liberação de recuperação autorizada.
      // vinculosManuais é passado explicitamente (extraído do snapshot) para
      // que salvarEstado não faça a leitura de preservação — ver acima.
      const resSalvar = this.salvarEstado({
        biblioteca: backupNormalizado.biblioteca,
        carteira: backupNormalizado.carteira,
        fichasFinanceiras: fichasObj,
        historicoFichas: backupNormalizado.historicoFichas,
        vinculosManuais: vinculosManuaisAtuais,
        catalogoB3: catalogoB3Atual
      }, true);

      // 5. Verificar o resultado efetivo da persistência
      // CC03.3 — item médio 13: gravação apenas em memória (memoryOnly)
      // conta como sucesso SOMENTE se a sessão já estava em modo memória
      // ao iniciar a restauração (ver modoMemoriaAoIniciar acima). Caso
      // contrário, a falha de escrita aborta a restauração e dispara o
      // rollback, para não deixar disco e memória divergentes.
      if (!resSalvar.success && !(resSalvar.memoryOnly && modoMemoriaAoIniciar)) {
        throw new Error(resSalvar.error || 'Falha de escrita no armazenamento permanente.');
      }

      // 6. Ler novamente os dados gravados para conferência imediata
      const estadoGravado = this.carregarEstado();

      // 7 & 8. Normalizar e comparar integralmente TODOS os campos esperados e gravados
      const comp = compararEstadosIntegrais(backupNormalizado, estadoGravado);
      if (!comp.confere) {
        divergenciasEncontradas = comp.divergencias;
        throw new Error(`Divergência pós-gravação detectada: ${comp.divergencias.join('; ')}`);
      }

      // 9. Revalidar integridade e restabelecer estado saudável
      currentIntegrityStatus = resSalvar.memoryOnly ? 'MEMORY_ONLY' : 'HEALTHY';
      currentBlockReason = undefined;
      sucesso = true;

      // 10. Sucesso confirmado
      return {
        sucesso: true,
        rollbackExecutado: false,
        isMemoryOnly: !!(resSalvar.memoryOnly || sessionIsMemoryOnly),
        estado: estadoGravado
      };
    } catch (err: any) {
      sucesso = false;
      // ROLLBACK BRUTO: Restaurar snapshot anterior bruto exatamente como estava
      try {
        const resRollback = this.restaurarSnapshotBruto(snapshotBrutoAnterior);
        rollbackExecutado = !!resRollback.confere;
        rollbackFalhou = !resRollback.confere;
      } catch {
        rollbackFalhou = true;
        currentIntegrityStatus = 'RECOVERY_REQUIRED';
        currentBlockReason = 'Exceção grave durante a execução do rollback.';
      }

      return {
        sucesso: false,
        rollbackExecutado,
        rollbackFalhou,
        divergencias: divergenciasEncontradas,
        erro: err?.message || 'Falha durante a restauração do backup.',
        isMemoryOnly: sessionIsMemoryOnly
      };
    }
  },

  /**
   * Registra a exclusão de um ativo do catálogo para ele não ressuscitar na
   * próxima abertura/migração. Atualiza só o campo catalogoB3 do estado
   * gravado, preservando todo o resto como está.
   */
  registrarExclusaoCatalogoB3(ticker: string): void {
    try {
      const raw = safeGetItem(UNIFIED_STORAGE_KEY);
      if (raw === null) return;
      const atual = JSON.parse(raw);
      const anterior = validarEstadoCatalogoB3(atual?.catalogoB3);
      const excluidos = new Set(anterior?.excluidos ?? []);
      excluidos.add(ticker.toUpperCase().trim());
      atual.catalogoB3 = { versao: CATALOGO_B3_VERSAO, excluidos: [...excluidos] };
      safeSetItem(UNIFIED_STORAGE_KEY, JSON.stringify(atual));
    } catch {
      // Sem registro, a exclusão vale para a sessão; a migração só volta a
      // acrescentar o ativo se uma nova versão do catálogo for publicada.
    }
  },

  obterFicha(ticker: string): FichaFinanceiraCompleta | null {
    const estado = this.carregarEstado();
    const tick = ticker.toUpperCase().trim();
    if (estado.fichasFinanceiras && estado.fichasFinanceiras[tick]) {
      return estado.fichasFinanceiras[tick];
    }
    const ativo = estado.biblioteca.find(a => a.ticker.toUpperCase() === tick);
    if (ativo) {
      return gerarFichaPadraoAtivo(ativo);
    }
    return null;
  },

  salvarFicha(ficha: FichaFinanceiraCompleta): StorageOperationResult {
    const estado = this.carregarEstado();
    if (!this.permiteGravacao()) {
      return {
        success: false,
        bloqueadoPorIntegridade: true,
        statusIntegridade: currentIntegrityStatus,
        error: `Gravação bloqueada: O armazenamento encontra-se no estado "${currentIntegrityStatus}".`
      };
    }

    const valFicha = validateFichaFinanceira(ficha);
    if (!valFicha.valido || !valFicha.ficha) {
      return {
        success: false,
        error: `Ficha financeira inválida: ${valFicha.motivo}`
      };
    }

    const fichaValidada = valFicha.ficha;
    const tick = fichaValidada.ticker.toUpperCase().trim();

    const fichas = { ...(estado.fichasFinanceiras || {}) };
    fichas[tick] = fichaValidada;

    const bibliotecaAtualizada = estado.biblioteca.map(a => {
      if (a.ticker.toUpperCase() === tick) {
        let cotacao = a.cotacao;
        let vpa = a.vpa;
        let lpa = a.lpa;
        let dpa = a.dpa;

        if (fichaValidada.classe === 'AÇÃO' && fichaValidada.dadosAcao) {
          const d = fichaValidada.dadosAcao;
          if (typeof d.cotacao === 'number' && !isNaN(d.cotacao)) cotacao = d.cotacao;
          if (typeof d.vpa === 'number' && !isNaN(d.vpa)) vpa = d.vpa;
          if (typeof d.lpa === 'number' && !isNaN(d.lpa)) lpa = d.lpa;
          if (typeof d.dpa === 'number' && !isNaN(d.dpa)) dpa = d.dpa;
        } else if (fichaValidada.classe === 'FII' && fichaValidada.dadosFII) {
          const dFii = fichaValidada.dadosFII.tijolo || fichaValidada.dadosFII.papel || fichaValidada.dadosFII.outros;
          if (dFii) {
            if (typeof dFii.cotacao === 'number' && !isNaN(dFii.cotacao)) cotacao = dFii.cotacao;
            if (typeof (dFii as any).valorPatrimonialCota === 'number' && !isNaN((dFii as any).valorPatrimonialCota)) vpa = (dFii as any).valorPatrimonialCota;
          }
        } else if (fichaValidada.classe === 'FIAGRO' && fichaValidada.dadosFIAGRO) {
          const dAgro = fichaValidada.dadosFIAGRO;
          if (typeof dAgro.cotacao === 'number' && !isNaN(dAgro.cotacao)) cotacao = dAgro.cotacao;
          if (typeof dAgro.vpa === 'number' && !isNaN(dAgro.vpa)) vpa = dAgro.vpa;
        } else {
          const d = (fichaValidada as any).dados;
          if (d) {
            if (typeof d.cotacao === 'number' && !isNaN(d.cotacao)) cotacao = d.cotacao;
            if (typeof d.vpa === 'number' && !isNaN(d.vpa)) vpa = d.vpa;
            if (typeof d.lpa === 'number' && !isNaN(d.lpa)) lpa = d.lpa;
            if (typeof d.dpa === 'number' && !isNaN(d.dpa)) dpa = d.dpa;
          }
        }

        return {
          ...a,
          cotacao,
          vpa,
          lpa,
          dpa,
          origem: fichaValidada.origem,
          dataReferencia: fichaValidada.dataReferencia
        };
      }
      return a;
    });

    const historico = [...(estado.historicoFichas || [])];
    if (fichaValidada.dataReferencia && fichaValidada.dataReferencia.trim() !== '') {
      const idxExistente = historico.findIndex(h => h.ticker.toUpperCase() === tick && h.dataReferencia === fichaValidada.dataReferencia);
      const dadosPayload = fichaValidada.dadosAcao ||
                           (fichaValidada.dadosFII ? (fichaValidada.dadosFII.tijolo || fichaValidada.dadosFII.papel || fichaValidada.dadosFII.outros) : null) ||
                           fichaValidada.dadosFIAGRO ||
                           (fichaValidada as any).dados ||
                           {};
      const novoItem: FichaHistoricoItem = {
        id: idxExistente >= 0 ? historico[idxExistente].id : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `hist-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`),
        ticker: tick,
        classe: fichaValidada.classe,
        dataReferencia: fichaValidada.dataReferencia,
        dataRegistro: new Date().toISOString(),
        dataAtualizacao: new Date().toISOString(),
        origem: fichaValidada.origem,
        dados: JSON.parse(JSON.stringify(dadosPayload)),
        snapshot: JSON.parse(JSON.stringify(fichaValidada))
      };
      if (idxExistente >= 0) {
        historico[idxExistente] = novoItem;
      } else {
        historico.push(novoItem);
      }
    }

    return this.salvarEstado({
      biblioteca: bibliotecaAtualizada,
      carteira: estado.carteira,
      fichasFinanceiras: fichas,
      historicoFichas: historico
    });
  },

  obterHistoricoFicha(ticker: string): FichaHistoricoItem[] {
    const estado = this.carregarEstado();
    const tick = ticker.toUpperCase().trim();
    if (!estado.historicoFichas) return [];
    return estado.historicoFichas.filter(h => h.ticker.toUpperCase() === tick);
  },

  limparTodasChaves(): void {
    safeRemoveItem(UNIFIED_STORAGE_KEY);
    safeRemoveItem(LEGACY_KEY_BIB);
    safeRemoveItem(LEGACY_KEY_CAMADA_BIB);
    safeRemoveItem(LEGACY_KEY_CART);
    safeRemoveItem(LEGACY_KEY_CAMADA_CART);
    Object.keys(memoryStorage).forEach((k) => delete memoryStorage[k]);
    memoryModifiedKeys.clear();
    sessionIsMemoryOnly = false;
    currentIntegrityStatus = 'HEALTHY';
    currentBlockReason = undefined;
  },

  saoSnapshotsEquivalentes(s1?: FichaFinanceiraCompleta | null, s2?: FichaFinanceiraCompleta | null): boolean {
    if (!s1 || !s2) return false;
    if ((s1.ticker || '').toUpperCase().trim() !== (s2.ticker || '').toUpperCase().trim()) return false;
    if (s1.classe !== s2.classe) return false;
    if (Number(s1.cotacao) !== Number(s2.cotacao)) return false;
    if ((s1.dataReferencia || '') !== (s2.dataReferencia || '')) return false;
    if ((s1.origem || '') !== (s2.origem || '')) return false;

    const normObj = (o: any): string => {
      if (!o || typeof o !== 'object') return 'null';
      const keys = Object.keys(o)
        .filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== '')
        .sort();
      return JSON.stringify(
        keys.map((k) => [k, typeof o[k] === 'object' ? normObj(o[k]) : o[k]])
      );
    };

    if (normObj(s1.dadosAcao) !== normObj(s2.dadosAcao)) return false;
    if (normObj(s1.dadosFII) !== normObj(s2.dadosFII)) return false;
    if (normObj(s1.dadosFIAGRO) !== normObj(s2.dadosFIAGRO)) return false;
    if (normObj((s1 as any).dados) !== normObj((s2 as any).dados)) return false;
    return true;
  },

  registrarSnapshotHistorico(
    historicoFichas: FichaHistoricoItem[],
    ficha: FichaFinanceiraCompleta,
    camposAlterados?: string[]
  ): boolean {
    if (!Array.isArray(historicoFichas) || !ficha || !ficha.ticker) {
      throw new Error('Estrutura de histórico ou ficha inválida para preservação.');
    }
    const tick = ficha.ticker.toUpperCase().trim();
    const copiaFicha: FichaFinanceiraCompleta = JSON.parse(JSON.stringify(ficha));
    if (!copiaFicha.indicadores) {
      copiaFicha.indicadores = calcularIndicadoresFicha(copiaFicha) as unknown as Record<string, IndicadorFinanceiro>;
    }

    const jaExisteEquivalente = historicoFichas.some(
      (h) => h && h.ticker && h.ticker.toUpperCase().trim() === tick && this.saoSnapshotsEquivalentes(h.snapshot, copiaFicha)
    );
    if (jaExisteEquivalente) {
      return true;
    }

    const dadosPayload =
      copiaFicha.dadosAcao ||
      (copiaFicha.dadosFII
        ? copiaFicha.dadosFII.tijolo || copiaFicha.dadosFII.papel || copiaFicha.dadosFII.outros
        : null) ||
      copiaFicha.dadosFIAGRO ||
      (copiaFicha as any).dados ||
      {};

    const itemHist: FichaHistoricoItem = {
      id:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `hist-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      ticker: tick,
      classe: copiaFicha.classe,
      dataReferencia: copiaFicha.dataReferencia ?? '',
      dataRegistro: new Date().toISOString(),
      dataAtualizacao: new Date().toISOString(),
      origem: copiaFicha.origem ?? '',
      camposAlterados: camposAlterados ? [...camposAlterados] : undefined,
      dados: JSON.parse(JSON.stringify(dadosPayload)),
      snapshot: JSON.parse(JSON.stringify(copiaFicha))
    };

    historicoFichas.push(itemHist);
    return true;
  },

  executarImportacaoLote(
    resultadoImportacao: AssetImportValidationResult,
    opcoes?: { permitirParcial?: boolean; simularFalhaHistorico?: boolean; simularFalhaGravacao?: boolean; [key: string]: any }
  ): StorageOperationResult & {
    totalGravados?: number;
    totalRejeitados?: number;
    loteId?: string;
    rollbackExecutado?: boolean;
    rollbackFalhou?: boolean;
  } {
    if (!this.permiteGravacao()) {
      return {
        success: false,
        bloqueadoPorIntegridade: true,
        statusIntegridade: currentIntegrityStatus,
        error: `Gravação bloqueada: O armazenamento encontra-se no estado "${currentIntegrityStatus}".`
      };
    }

    if (
      resultadoImportacao.temConflitoDY ||
      resultadoImportacao.temAlertaDataAusente ||
      resultadoImportacao.temAlertaOrigemAusente
    ) {
      return {
        success: false,
        error: 'Importação bloqueada: existem pendências de procedência (data de referência ou origem) ou ambiguidade de DY não resolvidas.'
      };
    }

    const temRejeitadosOuConflito =
      resultadoImportacao.rejeitados > 0 ||
      (resultadoImportacao.conflitos !== undefined && resultadoImportacao.conflitos > 0) ||
      (resultadoImportacao.duplicidades && resultadoImportacao.duplicidades.some((d) => d.conflito));

    if (temRejeitadosOuConflito && !opcoes?.permitirParcial) {
      return {
        success: false,
        error: 'Importação bloqueada: existem registros rejeitados ou conflitantes. A confirmação integral foi impedida. Confirme explicitamente para realizar importação parcial dos itens aprovados.'
      };
    }

    const itensAprovados = resultadoImportacao.itensProcessados.filter(
      (it) => it.situacao === 'NOVO' || it.situacao === 'ATUALIZADO'
    );

    if (itensAprovados.length === 0) {
      return {
        success: false,
        error: 'Nenhum registro aprovado para gravação.'
      };
    }

    // 1. Capturar snapshot bruto pré-mutação
    const snapshot = this.capturarSnapshotBruto();
    if (!snapshot.captureComplete) {
      return {
        success: false,
        error: 'Captura prévia do snapshot falhou. A importação foi interrompida para proteger o armazenamento.'
      };
    }

    const estadoAtual = this.carregarEstado();

    // 2. Montar biblioteca e fichas atualizadas preservando histórico prévio antes da substituição
    const mapaBib = new Map<string, AtivoFundamentalista>();
    for (const a of estadoAtual.biblioteca) {
      mapaBib.set(a.ticker.toUpperCase(), { ...a });
    }

    const mapaFichas = { ...(estadoAtual.fichasFinanceiras || {}) };
    const historicoFichas = [...(estadoAtual.historicoFichas || [])];
    const tickersGravados: string[] = [];

    try {
      for (const item of itensAprovados) {
        const tick = item.ticker.toUpperCase().trim();
        tickersGravados.push(tick);

        // Regra 1 & 2 (CC02.1.3): Verificar se já existe ficha anterior para o ticker antes de substituir
        const ativoAnterior = estadoAtual.biblioteca.find((a) => a.ticker.toUpperCase().trim() === tick);
        const fichaAnteriorBruta =
          (estadoAtual.fichasFinanceiras && estadoAtual.fichasFinanceiras[tick]) ||
          (ativoAnterior ? gerarFichaPadraoAtivo(ativoAnterior) : null);

        if (fichaAnteriorBruta) {
          if (opcoes?.simularFalhaHistorico || (this as any).__simularFalhaHistorico) {
            throw new Error('Falha ao capturar ou preservar a ficha anterior no histórico.');
          }
          const fichaAnteriorImutavel: FichaFinanceiraCompleta = JSON.parse(JSON.stringify(fichaAnteriorBruta));
          const okAnterior = this.registrarSnapshotHistorico(
            historicoFichas,
            fichaAnteriorImutavel,
            ['Preservação de Ficha Anterior']
          );
          if (!okAnterior) {
            throw new Error(`Falha ao preservar snapshot histórico anterior para ${tick}.`);
          }
        }

        // Atualiza ativo na biblioteca
        const ativoVal = resultadoImportacao.bibliotecaAtualizada.find(
          (a) => a.ticker.toUpperCase() === tick
        );
        if (ativoVal) {
          mapaBib.set(tick, { ...ativoVal });
        }

        // Atualiza ficha financeira (mantendo origem financeira estritamente separada da origem do lote)
        let fichaItem: FichaFinanceiraCompleta | undefined =
          item.fichaAtualizada || (resultadoImportacao.fichasAtualizadas && resultadoImportacao.fichasAtualizadas[tick]);
        if (!fichaItem) {
          fichaItem = this.obterFicha(tick) || (ativoVal ? (gerarFichaPadraoAtivo(ativoVal) ?? undefined) : undefined);
        }

        if (fichaItem) {
          const fichaRecalculada: FichaFinanceiraCompleta = JSON.parse(JSON.stringify(fichaItem));
          if (ativoVal) {
            fichaRecalculada.origem = ativoVal.origem;
            fichaRecalculada.dataReferencia = ativoVal.dataReferencia;
          }
          const inds = calcularIndicadoresFicha(fichaRecalculada);
          fichaRecalculada.indicadores = inds as unknown as Record<string, IndicadorFinanceiro>;
          mapaFichas[tick] = fichaRecalculada;

          // Registra novo snapshot no histórico quando possui dataReferencia (sem sobrescrever snapshots anteriores diferentes)
          if (fichaRecalculada.dataReferencia && fichaRecalculada.dataReferencia.trim() !== '') {
            const okNovo = this.registrarSnapshotHistorico(
              historicoFichas,
              fichaRecalculada,
              item.camposAtualizados
            );
            if (!okNovo) {
              throw new Error(`Falha ao registrar novo snapshot histórico para ${tick}.`);
            }
          }
        }
      }
    } catch (errHist: any) {
      const resRollback = this.restaurarSnapshotBruto(snapshot);
      return {
        success: false,
        rollbackExecutado: true,
        rollbackFalhou: !resRollback.confere,
        error: `Importação abortada por falha na preservação do histórico: ${errHist?.message || String(errHist)}`
      };
    }

    // 3. Montar registro do lote (procedência do lote separada da procedência financeira da ficha)
    const loteId = `lote_${Date.now()}`;
    const loteRecord: LoteImportacao = {
      id: loteId,
      dataRegistro: new Date().toISOString(),
      origem: resultadoImportacao.loteInfo?.origem || 'Importação de Arquivo',
      dataReferencia: resultadoImportacao.loteInfo?.dataReferencia || '',
      formato: resultadoImportacao.formatoDetectado === 'CSV' ? 'CSV' : 'JSON',
      totalLidos: resultadoImportacao.totalLidos,
      totalNovos: itensAprovados.filter((i) => i.situacao === 'NOVO').length,
      totalAtualizados: itensAprovados.filter((i) => i.situacao === 'ATUALIZADO').length,
      totalRejeitados: resultadoImportacao.rejeitados + (resultadoImportacao.conflitos || 0),
      tickers: tickersGravados,
      detalhes: resultadoImportacao.errosLinhas
    };

    const lotesImportacao = [...(estadoAtual.lotesImportacao || []), loteRecord];

    // 4. Salvar estado atomicamente (preservando carteira)
    const novoEstado = {
      biblioteca: Array.from(mapaBib.values()),
      carteira: estadoAtual.carteira, // Preserva carteira rigorosamente inalterada
      fichasFinanceiras: mapaFichas,
      historicoFichas,
      lotesImportacao
    };

    // Trava de integridade pré-gravação (12/12/2026): a confirmação
    // gravou ativos que a própria leitura rejeita (DPA negativo de FII)
    // e reportou sucesso com a biblioteca zerada/corrompida. Nenhum lote
    // grava estado que carregarEstado julgaria corrompido: valida a
    // biblioteca inteira antes, com o mesmo validateAtivo da leitura.
    const tickersValidados = new Set<string>();
    for (const ativo of novoEstado.biblioteca) {
      const resVal = validateAtivo(ativo);
      if (!resVal.valido || !resVal.ativo || tickersValidados.has(resVal.ativo.ticker)) {
        return {
          success: false,
          rollbackExecutado: false,
          error: `Importação não gravada: o ativo ${ativo?.ticker ?? '?'} ficaria inválido no armazenamento (${resVal.motivo || 'ticker duplicado'}). Seus dados anteriores estão intactos.`
        };
      }
      tickersValidados.add(resVal.ativo.ticker);
    }

    const resSalvar =
      opcoes?.simularFalhaGravacao || (this as any).__simularFalhaGravacao
        ? { success: false, error: 'Falha simulada na gravação atômica.' }
        : this.salvarEstado(novoEstado);

    if (!resSalvar.success) {
      // Falha na gravação -> rollback atômico
      const resRollback = this.restaurarSnapshotBruto(snapshot);
      return {
        success: false,
        rollbackExecutado: true,
        rollbackFalhou: !resRollback.confere,
        error: `Falha na gravação atômica da importação: ${resSalvar.error}. Rollback executado.`
      };
    }

    return {
      success: true,
      totalGravados: itensAprovados.length,
      totalRejeitados: resultadoImportacao.rejeitados + (resultadoImportacao.conflitos || 0),
      loteId,
      rollbackExecutado: false
    };
  },

  gerarBackupPayload(
    biblioteca: AtivoFundamentalista[],
    carteira: PosicaoCarteira[],
    fichasFinanceiras?: Record<string, FichaFinanceiraCompleta>,
    historicoFichas?: FichaHistoricoItem[],
    lotesImportacao?: LoteImportacao[]
  ): BackupPayload {
    return {
      app: 'Plataforma Fundamentalista B3',
      version: '1.0.0-CC02.1.3',
      exportedAt: new Date().toISOString(),
      metadata: {
        totalAtivos: biblioteca.length,
        totalPosicoes: carteira.length,
        formatVersion: 1
      },
      biblioteca,
      carteira,
      fichas: fichasFinanceiras,
      historicoFichas: historicoFichas,
      lotesImportacao: lotesImportacao
    };
  },

  processarArquivoBackup(conteudoTexto: string): BackupValidationResult {
    if (conteudoTexto.length > 5 * 1024 * 1024) {
      return {
        valido: false,
        erro: 'Arquivo excede o limite máximo permitido de 5 MB.',
        totalLidosBiblioteca: 0,
        totalLidosCarteira: 0,
        ativosInvalidos: ['Tamanho de arquivo superior a 5 MB'],
        posicoesInvalidas: []
      };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(conteudoTexto);
    } catch {
      return {
        valido: false,
        erro: 'Arquivo JSON malformado ou corrompido.',
        totalLidosBiblioteca: 0,
        totalLidosCarteira: 0,
        ativosInvalidos: ['Erro de sintaxe JSON ao processar o arquivo'],
        posicoesInvalidas: []
      };
    }

    return validateBackupContent(parsed);
  }
};

export const executarImportacaoLote = ServicePersistence.executarImportacaoLote.bind(ServicePersistence);
export const gerarBackupPayload = ServicePersistence.gerarBackupPayload.bind(ServicePersistence);

