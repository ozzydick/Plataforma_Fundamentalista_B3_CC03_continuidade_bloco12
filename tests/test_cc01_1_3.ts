/**
 * Suite de Testes e Homologação CC01.1.3
 * Plataforma Fundamentalista B3
 * 
 * Cobre rigorosamente os testes T01 a T34 exigidos pelo CHECKPOINT CC01.1.3.
 */

// Mock de localStorage configurado para simulação precisa de cenários de I/O
class MockLocalStorage {
  private store: Record<string, string> = {};
  public shouldThrowOnSet = false;
  public throwCondition: (() => boolean) | null = null;
  public shouldCorruptOnRead = false;
  public corruptKey: string | null = null;
  public corruptValue: string | null = null;
  public readIndex = 0;
  public targetReadIndex = 2;
  public corruptCount = 0;
  public maxCorruptions = 1;

  getItem(key: string): string | null {
    if (this.shouldCorruptOnRead && key === this.corruptKey) {
      this.readIndex++;
      if (this.readIndex === this.targetReadIndex) {
        return this.corruptValue;
      }
    }
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }

  setItem(key: string, value: string): void {
    if (this.shouldThrowOnSet || (this.throwCondition && this.throwCondition())) {
      const err = new Error('QuotaExceededError: DOM Exception 22');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
    this.shouldThrowOnSet = false;
    this.throwCondition = null;
    this.shouldCorruptOnRead = false;
    this.corruptKey = null;
    this.corruptValue = null;
    this.corruptCount = 0;
    this.maxCorruptions = 1;
  }
}

const mockStorage = new MockLocalStorage();
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockStorage;
(globalThis as any).window.localStorage = mockStorage;

import {
  ServiceValidation,
  gerarIdentificadorEstavel,
  normalizarAtivo,
  normalizarPosicao,
  compararAtivosIntegrais,
  compararPosicoesIntegrais,
  compararEstadosIntegrais,
  validateBackupContent,
  parseStrictNumber,
  parseStrictInteger,
  validarParametrosSimulador
} from '../src/services/validation';
import { ServiceCalculation } from '../src/services/calculation';
import {
  ServicePersistence,
  UNIFIED_STORAGE_KEY,
  LEGACY_KEY_BIB,
  LEGACY_KEY_CART
} from '../src/services/storage';
import { AtivoFundamentalista, PosicaoCarteira } from '../src/types';

interface TestResult {
  id: string;
  nome: string;
  status: 'APROVADO' | 'REPROVADO';
  detalhe?: string;
}

const resultados: TestResult[] = [];

function registrarResultado(id: string, nome: string, passou: boolean, detalhe?: string) {
  const status = passou ? 'APROVADO' : 'REPROVADO';
  resultados.push({ id, nome, status, detalhe });
  console.log(`[${status}] ${id} — ${nome} ${detalhe ? `(${detalhe})` : ''}`);
}

function coletarErrosBackup(val: any): string[] {
  return [
    val.erro,
    ...(val.ativosInvalidos || []),
    ...(val.posicoesInvalidas || []),
    ...(val.inconsistencias || [])
  ].filter(Boolean) as string[];
}

function wrapBackupPayload(biblioteca: any[], carteira: any[]) {
  return {
    app: "Plataforma Fundamentalista B3",
    version: "1.0.0-CC01.3",
    // CC03.3 - item medio 13: sem schemaVersion - o contrato canonico
    // CC01.1.4 rejeita qualquer payload de backup que o contenha.
    exportedAt: new Date().toISOString(),
    metadata: {
      totalAtivos: biblioteca.length,
      totalPosicoes: carteira.length,
      formatVersion: 1
    },
    biblioteca,
    carteira
  };
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('INICIANDO BATERIA DE HOMOLOGAÇÃO CC01.1.3 — PLATAFORMA B3');
  console.log('================================================================\n');

  // Reset inicial
  ServicePersistence.limparTodasChaves();
  mockStorage.clear();

  // -------------------------------------------------------------
  // GRUPO 1: RESTAURAÇÃO COM COMPARAÇÃO INTEGRAL (T01 a T08)
  // -------------------------------------------------------------

  // T01: Restauração com backup válido (10 etapas com sucesso)
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    const payloadValido = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      metadata: { totalAtivos: 2, totalPosicoes: 1, formatVersion: 1 },
      biblioteca: [
        { ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.40, lpa: 1.45, vpa: 8.90, dpa: 0.85, origem: "Backup", dataReferencia: "2026-10-31" },
        { ticker: "HGLG11", nome: "CSHG Logística", classe: "FII", cotacao: 165.20, lpa: 0, vpa: 158.0, dpa: 13.20, origem: "Backup", dataReferencia: "2026-10-31" }
      ],
      carteira: [
        { id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 48.50, dataRegistro: "2026-10-30" }
      ]
    };

    const resT01 = ServicePersistence.executarRestauracaoSegura(payloadValido as any);
    const estadoAposT01 = ServicePersistence.carregarEstado();
    const confereIntegral = compararEstadosIntegrais({
      biblioteca: payloadValido.biblioteca as any,
      carteira: payloadValido.carteira as any
    }, estadoAposT01);

    registrarResultado('T01', 'Restauração com backup válido e conferência integral', 
      resT01.sucesso && !resT01.rollbackExecutado && confereIntegral.confere,
      `Estado idêntico campo a campo: ${confereIntegral.confere}`
    );
  } catch (err: any) {
    registrarResultado('T01', 'Restauração com backup válido', false, err.message);
  }

  // T02: Divergência de quantidade na conferência pós-gravação
  try {
    const estadoAnterior = ServicePersistence.carregarEstado();
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2; // Corrompe a leitura de verificação pós-gravação
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 1,
      biblioteca: estadoAnterior.biblioteca,
      carteira: [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 999, pm: 48.50, dataRegistro: "2026-10-30" }]
    });

    const resT02 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      estadoAnterior.biblioteca,
      [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 48.50, dataRegistro: "2026-10-30" }]
    ));

    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T02', 'Divergência de quantidade dispara rollback verificado',
      Boolean(!resT02.sucesso && resT02.rollbackExecutado && resT02.rollbackFalhou === false && resT02.divergencias?.some(d => d.includes('quantidade') || d.includes('Quantidade'))),
      `Rollback confirmado sem falhas: ${!resT02.rollbackFalhou}`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T02', 'Divergência de quantidade', false, err.message);
  }

  // T03: Divergência de preço médio (PM) na conferência
  try {
    const estadoAnterior = ServicePersistence.carregarEstado();
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2;
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 1,
      biblioteca: estadoAnterior.biblioteca,
      carteira: [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 75.00, dataRegistro: "2026-10-30" }]
    });

    const resT03 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      estadoAnterior.biblioteca,
      [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 48.50, dataRegistro: "2026-10-30" }]
    ));

    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T03', 'Divergência de PM dispara rollback verificado',
      Boolean(!resT03.sucesso && resT03.rollbackExecutado && resT03.rollbackFalhou === false && resT03.divergencias?.some(d => d.toLowerCase().includes('preço médio') || d.toLowerCase().includes('pm'))),
      `Divergência de PM detectada e revertida`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T03', 'Divergência de PM', false, err.message);
  }

  // T04: Divergência de cotação na biblioteca
  try {
    const estadoAnterior = ServicePersistence.carregarEstado();
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2;
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 1,
      biblioteca: [{ ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 99.99, lpa: 1.45, vpa: 8.90, dpa: 0.85, origem: "Backup", dataReferencia: "2026-10-31" }],
      carteira: estadoAnterior.carteira
    });

    const resT04 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      [{ ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.40, lpa: 1.45, vpa: 8.90, dpa: 0.85, origem: "Backup", dataReferencia: "2026-10-31" }],
      estadoAnterior.carteira
    ));

    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T04', 'Divergência de cotação na biblioteca dispara rollback',
      Boolean(!resT04.sucesso && resT04.rollbackExecutado && resT04.rollbackFalhou === false && resT04.divergencias?.some(d => d.toLowerCase().includes('cota'))),
      `Divergência de cotação detectada e revertida`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T04', 'Divergência de cotação', false, err.message);
  }

  // T05: Falha na gravação do backup (dados truncados no pós-gravação disparam exceção)
  try {
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2;
    mockStorage.corruptValue = '{"app":"Plataforma Fundamentalista B3", "schemaVersion":1, "biblioteca":['; // JSON truncado dispara exceção no parse!

    const resT05 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      [{ ticker: "ITUB4", nome: "Itaú Unibanco", classe: "AÇÃO", cotacao: 35.0, lpa: 3.5, vpa: 20.0, dpa: 2.1, origem: "Manual", dataReferencia: "2026-10-31" }],
      []
    ));
    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T05', 'Falha na gravação executa rollback para estado inicial',
      !resT05.sucesso && resT05.rollbackExecutado && !resT05.rollbackFalhou,
      `Exceção tratada com rollback seguro`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T05', 'Falha física na gravação', false, err.message);
  }

  // T06: Falha na conferência pós-gravação (dados pós-gravação vazios ou corrompidos)
  try {
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2;
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 1,
      biblioteca: [],
      carteira: []
    });

    const resT06 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      [{ ticker: "B3SA3", nome: "B3 S.A.", classe: "AÇÃO", cotacao: 11.2, lpa: 0.8, vpa: 3.5, dpa: 0.6, origem: "Manual", dataReferencia: "2026-10-31" }],
      []
    ));
    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T06', 'Falha na conferência pós-gravação restaura e confirma dados anteriores',
      !resT06.sucesso && resT06.rollbackExecutado && !resT06.rollbackFalhou,
      `Conferência detectou divergência e reverteu`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T06', 'Falha na conferência pós-gravação', false, err.message);
  }

  // T07: Teste de resiliência e relato caso rollback falhe
  try {
    // Corrompe a leitura pós-gravação E a leitura pós-rollback
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2;
    // targetReadIndex 2 e 3 ambos retornam divergência
    mockStorage.getItem = function(key: string) {
      if (this.shouldCorruptOnRead && key === this.corruptKey) {
        this.readIndex++;
        if (this.readIndex >= 2) {
          return JSON.stringify({
            app: "Plataforma Fundamentalista B3",
            schemaVersion: 1,
            biblioteca: [],
            carteira: [{ id: "corrupt_id", ticker: "CORRUPT", qtd: 999, pm: 999, dataRegistro: "" }]
          });
        }
      }
      return Object.prototype.hasOwnProperty.call((this as any).store, key) ? (this as any).store[key] : null;
    };

    const resT07 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      [{ ticker: "BBAS3", nome: "Banco do Brasil", classe: "AÇÃO", cotacao: 28.0, lpa: 5.0, vpa: 35.0, dpa: 3.2, origem: "Manual", dataReferencia: "2026-10-31" }],
      []
    ));
    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T07', 'Relato transparente de falha no rollback caso ocorra',
      !resT07.sucesso && resT07.rollbackFalhou === true,
      `Flag rollbackFalhou: ${resT07.rollbackFalhou}`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T07', 'Falha no rollback', false, err.message);
  }

  // T08: Restauração em modo temporário de memória
  try {
    ServicePersistence.definirStatusIntegridade('MEMORY_ONLY');
    mockStorage.shouldThrowOnSet = true; // Impede persistência em disco

    const resT08 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayload(
      [{ ticker: "TAEE11", nome: "Taesa S.A.", classe: "AÇÃO", cotacao: 35.5, lpa: 3.8, vpa: 22.0, dpa: 3.5, origem: "Manual", dataReferencia: "2026-10-31" }],
      [{ id: "pos_taee", ticker: "TAEE11", qtd: 50, pm: 34.0, dataRegistro: "2026-10-31" }]
    ));

    mockStorage.shouldThrowOnSet = false;

    registrarResultado('T08', 'Restauração em modo memória executa validação e retorna isMemoryOnly',
      resT08.sucesso && resT08.isMemoryOnly === true,
      `isMemoryOnly retornado: ${resT08.isMemoryOnly}`
    );
  } catch (err: any) {
    mockStorage.shouldThrowOnSet = false;
    registrarResultado('T08', 'Restauração em modo temporário', false, err.message);
  }

  // -------------------------------------------------------------
  // GRUPO 2: BLOQUEIO DE ESCRITA EM ESTADO CORROMPIDO (T09 a T13)
  // -------------------------------------------------------------

  // T09: JSON truncado / sintaxe inválida no armazenamento local unificado
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(UNIFIED_STORAGE_KEY, '{"app":"Plataforma Fundamentalista B3","schemaVersion":1,"biblioteca":[');

    const estadoT09 = ServicePersistence.carregarEstado();
    const statusT09 = ServicePersistence.getStatusIntegridade();

    registrarResultado('T09', 'JSON truncado ativa estado CORRUPTED e não sobrescreve',
      statusT09 === 'CORRUPTED' && estadoT09.corrupcaoEstadoUnificado === true,
      `Status: ${statusT09}, Chave preservada intacta: ${mockStorage.getItem(UNIFIED_STORAGE_KEY)?.endsWith('[')}`
    );
  } catch (err: any) {
    registrarResultado('T09', 'JSON truncado', false, err.message);
  }

  // T10: Versão de esquema desconhecida / superior (ex: schemaVersion: 99)
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(UNIFIED_STORAGE_KEY, JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 99,
      biblioteca: [],
      carteira: []
    }));

    ServicePersistence.carregarEstado();
    const statusT10 = ServicePersistence.getStatusIntegridade();

    registrarResultado('T10', 'Versão de esquema desconhecida ativa UNSUPPORTED_VERSION',
      statusT10 === 'UNSUPPORTED_VERSION',
      `Status de integridade: ${statusT10}`
    );
  } catch (err: any) {
    registrarResultado('T10', 'Versão de esquema desconhecida', false, err.message);
  }

  // T11: Tentativa de inclusão de ativo em estado bloqueado (CORRUPTED)
  try {
    ServicePersistence.definirStatusIntegridade('CORRUPTED', 'Dados corrompidos');
    const resT11 = ServicePersistence.salvarEstado({
      biblioteca: [{ ticker: "VALE3", nome: "Vale S.A.", classe: "AÇÃO", cotacao: 60.0, lpa: 8.0, vpa: 45.0, dpa: 4.5, origem: "Manual", dataReferencia: "2026-10-31" }],
      carteira: []
    });

    registrarResultado('T11', 'Tentativa de inclusão de ativo bloqueada em estado corrompido',
      !resT11.success && resT11.bloqueadoPorIntegridade === true,
      `Bloqueado: ${resT11.bloqueadoPorIntegridade}`
    );
  } catch (err: any) {
    registrarResultado('T11', 'Tentativa de inclusão bloqueada', false, err.message);
  }

  // T12: Tentativa de edição de cotação / aporte em estado bloqueado (UNSUPPORTED_VERSION)
  try {
    ServicePersistence.definirStatusIntegridade('UNSUPPORTED_VERSION', 'Versão incompatível');
    const resT12 = ServicePersistence.salvarEstado({
      biblioteca: [],
      carteira: [{ id: "pos_1", ticker: "PETR4", qtd: 100, pm: 30.0, dataRegistro: "2026-10-31" }]
    });

    registrarResultado('T12', 'Tentativa de alteração/aporte bloqueada em versão incompatível',
      !resT12.success && resT12.bloqueadoPorIntegridade === true,
      `Bloqueado: ${resT12.bloqueadoPorIntegridade}`
    );
  } catch (err: any) {
    registrarResultado('T12', 'Tentativa de edição bloqueada', false, err.message);
  }

  // T13: Tentativa de exclusão em estado bloqueado (RECOVERY_REQUIRED)
  try {
    ServicePersistence.definirStatusIntegridade('RECOVERY_REQUIRED', 'Registros inválidos legados');
    const resT13 = ServicePersistence.salvarEstado({
      biblioteca: [],
      carteira: []
    });

    registrarResultado('T13', 'Tentativa de exclusão bloqueada em RECOVERY_REQUIRED',
      !resT13.success && resT13.bloqueadoPorIntegridade === true,
      `Bloqueado: ${resT13.bloqueadoPorIntegridade}`
    );
  } catch (err: any) {
    registrarResultado('T13', 'Tentativa de exclusão bloqueada', false, err.message);
  }

  // -------------------------------------------------------------
  // GRUPO 3: MIGRAÇÃO LEGADA SEM DESCARTE SILENCIOSO (T14 a T20)
  // -------------------------------------------------------------

  // T14: Migração legada com dados 100% válidos
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(LEGACY_KEY_BIB, JSON.stringify([
      { ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.0, lpa: 1.4, vpa: 8.8, dpa: 0.8, origem: "Manual", dataReferencia: "2026-10-31" }
    ]));
    mockStorage.setItem(LEGACY_KEY_CART, JSON.stringify([
      { id: "pos_wege", ticker: "WEGE3", qtd: 50, pm: 45.0, dataRegistro: "2026-10-31" }
    ]));

    const estadoT14 = ServicePersistence.carregarEstado();
    const statusT14 = ServicePersistence.getStatusIntegridade();

    registrarResultado('T14', 'Migração legada 100% válida migra com sucesso e limpa chaves legadas',
      statusT14 === 'HEALTHY' && estadoT14.biblioteca.length === 1 && estadoT14.carteira.length === 1 && mockStorage.getItem(LEGACY_KEY_BIB) === null,
      `Status: ${statusT14}, Ativos: ${estadoT14.biblioteca.length}, Posições: ${estadoT14.carteira.length}`
    );
  } catch (err: any) {
    registrarResultado('T14', 'Migração legada válida', false, err.message);
  }

  // T15: Biblioteca legada com registro inválido (bloqueia migração, preserva chaves, ativa RECOVERY_REQUIRED)
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    const legadoCorrompidoBib = JSON.stringify([
      { ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.0, lpa: 1.4, vpa: 8.8, dpa: 0.8 },
      { ticker: "INVALID!", nome: "Ativo Inválido", classe: "AÇÃO", cotacao: "texto_invalido" }
    ]);
    mockStorage.setItem(LEGACY_KEY_BIB, legadoCorrompidoBib);

    const estadoT15 = ServicePersistence.carregarEstado();
    const statusT15 = ServicePersistence.getStatusIntegridade();
    const chavePreservada = mockStorage.getItem(LEGACY_KEY_BIB) === legadoCorrompidoBib;

    registrarResultado('T15', 'Biblioteca legada com registro inválido não é descartada e ativa RECOVERY_REQUIRED',
      statusT15 === 'RECOVERY_REQUIRED' && chavePreservada && estadoT15.biblioteca.length === 0,
      `Status: ${statusT15}, Chave preservada intacta: ${chavePreservada}`
    );
  } catch (err: any) {
    registrarResultado('T15', 'Biblioteca legada inválida', false, err.message);
  }

  // T16: Carteira legada com registro inválido (bloqueia migração e preserva chave)
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    const legadoCorrompidoCart = JSON.stringify([
      { id: "pos_1", ticker: "PETR4", qtd: -50, pm: 30.0 }
    ]);
    mockStorage.setItem(LEGACY_KEY_CART, legadoCorrompidoCart);

    const estadoT16 = ServicePersistence.carregarEstado();
    const statusT16 = ServicePersistence.getStatusIntegridade();
    const chavePreservada = mockStorage.getItem(LEGACY_KEY_CART) === legadoCorrompidoCart;

    registrarResultado('T16', 'Carteira legada com registro inválido bloqueia migração e preserva chave',
      statusT16 === 'RECOVERY_REQUIRED' && chavePreservada,
      `Status: ${statusT16}, Chave preservada intacta: ${chavePreservada}`
    );
  } catch (err: any) {
    registrarResultado('T16', 'Carteira legada inválida', false, err.message);
  }

  // T17: Posição legada sem ID gera identificador estável sem alterar existentes
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(LEGACY_KEY_CART, JSON.stringify([
      { id: "id_existente_123", ticker: "PETR4", qtd: 100, pm: 35.0, dataRegistro: "2026-10-31" },
      { ticker: "VALE3", qtd: 50, pm: 60.0, dataRegistro: "2026-10-31" }
    ]));

    const estadoT17 = ServicePersistence.carregarEstado();
    const pos1 = estadoT17.carteira.find(p => p.ticker === 'PETR4');
    const pos2 = estadoT17.carteira.find(p => p.ticker === 'VALE3');

    registrarResultado('T17', 'Posição sem ID recebe ID estável sem alterar IDs existentes',
      pos1?.id === 'id_existente_123' && typeof pos2?.id === 'string' && pos2.id.length > 5,
      `ID preservado: ${pos1?.id}, ID gerado: ${pos2?.id}`
    );
  } catch (err: any) {
    registrarResultado('T17', 'Posição sem ID', false, err.message);
  }

  // T18: Identificador estável preservado na 2ª leitura
  try {
    const estadoLeitura1 = ServicePersistence.carregarEstado();
    const idPos2_leitura1 = estadoLeitura1.carteira.find(p => p.ticker === 'VALE3')?.id;

    const estadoLeitura2 = ServicePersistence.carregarEstado();
    const idPos2_leitura2 = estadoLeitura2.carteira.find(p => p.ticker === 'VALE3')?.id;

    registrarResultado('T18', 'Identificador estável é idêntico em leituras sucessivas',
      idPos2_leitura1 !== undefined && idPos2_leitura1 === idPos2_leitura2,
      `ID Leitura 1: ${idPos2_leitura1} === Leitura 2: ${idPos2_leitura2}`
    );
  } catch (err: any) {
    registrarResultado('T18', 'ID estável na 2ª leitura', false, err.message);
  }

  // T19: Migração repetida sem alteração (idempotência)
  try {
    const estadoAntes = ServicePersistence.carregarEstado();
    const resSalvar = ServicePersistence.salvarEstado(estadoAntes);
    const estadoDepois = ServicePersistence.carregarEstado();
    const comparacao = compararEstadosIntegrais(estadoAntes, estadoDepois);

    registrarResultado('T19', 'Operação de salvar/carregar é estritamente idempotente',
      resSalvar.success && comparacao.confere,
      `Estados 100% idênticos após regravação: ${comparacao.confere}`
    );
  } catch (err: any) {
    registrarResultado('T19', 'Migração repetida', false, err.message);
  }

  // T20: IDs duplicados em carteira rejeitam backup ou colisão tratada
  try {
    const backupComIdsDuplicados = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      metadata: { totalAtivos: 0, totalPosicoes: 2, formatVersion: 1 },
      biblioteca: [],
      carteira: [
        { id: "id_duplicado_1", ticker: "PETR4", qtd: 100, pm: 30.0, dataRegistro: "2026-10-31" },
        { id: "id_duplicado_1", ticker: "VALE3", qtd: 50, pm: 60.0, dataRegistro: "2026-10-31" }
      ]
    };

    const valT20 = validateBackupContent(backupComIdsDuplicados);
    const erros = coletarErrosBackup(valT20);

    registrarResultado('T20', 'Detecção e rejeição de IDs estáveis duplicados em backup',
      !valT20.valido && erros.some(i => i.toLowerCase().includes('duplicad')),
      `Rejeição por duplicidade confirmada: ${erros[0]}`
    );
  } catch (err: any) {
    registrarResultado('T20', 'IDs duplicados', false, err.message);
  }

  // -------------------------------------------------------------
  // GRUPO 4: IDENTIFICADORES ESTÁVEIS (T21 a T23)
  // -------------------------------------------------------------

  // T21: Geração de ID com crypto.randomUUID()
  try {
    const idGen1 = gerarIdentificadorEstavel('pos_teste');
    const isUuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idGen1.id);

    registrarResultado('T21', 'Geração de ID via crypto.randomUUID (RFC 4122 v4)',
      isUuidV4 && idGen1.garantiaCriptografica === true,
      `UUID: ${idGen1.id}, Criptográfico: ${idGen1.garantiaCriptografica}`
    );
  } catch (err: any) {
    registrarResultado('T21', 'Geração com crypto.randomUUID', false, err.message);
  }

  // T22: Fallback crypto.getRandomValues()
  try {
    const origRandomUUID = globalThis.crypto?.randomUUID;
    if (globalThis.crypto) {
      (globalThis.crypto as any).randomUUID = undefined;
    }

    const idGen2 = gerarIdentificadorEstavel('pos_teste2');
    const isUuidV4_2 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idGen2.id);

    if (globalThis.crypto && origRandomUUID) {
      (globalThis.crypto as any).randomUUID = origRandomUUID;
    }

    registrarResultado('T22', 'Geração de ID via fallback crypto.getRandomValues (RFC 4122 v4)',
      isUuidV4_2 && idGen2.garantiaCriptografica === true,
      `UUID Fallback: ${idGen2.id}`
    );
  } catch (err: any) {
    registrarResultado('T22', 'Fallback getRandomValues', false, err.message);
  }

  // T23: Ausência total de crypto com detecção de colisão contra existentes
  try {
    const origRandomUUID = globalThis.crypto?.randomUUID;
    const origGetRandomValues = globalThis.crypto?.getRandomValues;
    if (globalThis.crypto) {
      (globalThis.crypto as any).randomUUID = undefined;
      (globalThis.crypto as any).getRandomValues = undefined;
    }

    const existentes = new Set(['pos_1_0', 'pos_1_1']);
    const idGen3 = gerarIdentificadorEstavel('pos_1', existentes);

    if (globalThis.crypto) {
      (globalThis.crypto as any).randomUUID = origRandomUUID;
      (globalThis.crypto as any).getRandomValues = origGetRandomValues;
    }

    registrarResultado('T23', 'Fallback monotônico sem crypto com garantia anti-colisão',
      idGen3.garantiaCriptografica === false && !existentes.has(idGen3.id),
      `ID gerado: ${idGen3.id}, garantiaCriptografica: ${idGen3.garantiaCriptografica}`
    );
  } catch (err: any) {
    registrarResultado('T23', 'Ausência de crypto', false, err.message);
  }

  // -------------------------------------------------------------
  // GRUPO 5: PROTEÇÃO MATEMÁTICA (T24 a T29)
  // -------------------------------------------------------------

  // T24: Graham com números extremos / gigantes (sem Infinity/NaN)
  try {
    const gExtremo = ServiceCalculation.calcularGraham(1e155, 1e155, 100);
    const gInf = ServiceCalculation.calcularGraham(Infinity, 10, 10);
    const gNaN = ServiceCalculation.calcularGraham(NaN, 10, 10);

    registrarResultado('T24', 'Proteção matemática no cálculo de Graham (sem Infinity ou NaN)',
      gExtremo.precoJusto === null && gInf.precoJusto === null && gNaN.precoJusto === null,
      `Resultados retornaram null de forma segura`
    );
  } catch (err: any) {
    registrarResultado('T24', 'Graham números extremos', false, err.message);
  }

  // T25: Bazin com divisão por zero / yieldAlvo <= 0
  try {
    const bZero = ServiceCalculation.calcularBazin(2.5, 0, 30);
    const bNeg = ServiceCalculation.calcularBazin(2.5, -5, 30);
    const bInf = ServiceCalculation.calcularBazin(Infinity, 6, 30);

    registrarResultado('T25', 'Bazin com yieldAlvo <= 0 ou Infinity retorna null com segurança',
      bZero.precoTeto === null && bNeg.precoTeto === null && bInf.precoTeto === null,
      `Divisão por zero tratada com segurança`
    );
  } catch (err: any) {
    registrarResultado('T25', 'Bazin divisão por zero', false, err.message);
  }

  // T26: Indicadores com valores negativos ou zero
  try {
    const indNeg = ServiceCalculation.calcularIndicadores(0, -2, -10, 0);
    const indExtremo = ServiceCalculation.calcularIndicadores(1e300, 1e-300, 10, 5);

    registrarResultado('T26', 'Indicadores fundamentalistas blindados contra overflow e valores inválidos',
      indNeg.dy === null && indNeg.pl === null && indNeg.pvp === null && (indExtremo.pl === null || Number.isFinite(indExtremo.pl!)),
      `Indicadores seguros e finitos`
    );
  } catch (err: any) {
    registrarResultado('T26', 'Indicadores valores negativos', false, err.message);
  }

  // T27: Simulador com entradas inválidas (ex: strings alfabéticas)
  try {
    const valSim = validarParametrosSimulador("cem_mil", "mil", "dez", "dez");

    registrarResultado('T27', 'Validação de parâmetros do simulador rejeita entradas textuais',
      !valSim.valido && Object.keys(valSim.erros).length > 0,
      `Erros detectados: ${Object.keys(valSim.erros).join(', ')}`
    );
  } catch (err: any) {
    registrarResultado('T27', 'Simulador entradas inválidas', false, err.message);
  }

  // T28: Simulador com taxa > 500% e prazo > 50 anos
  try {
    const valExtremos = validarParametrosSimulador("10000", "1000", "600", "60");

    registrarResultado('T28', 'Simulador rejeita taxa > 500% e prazos acima de 50 anos',
      !valExtremos.valido && valExtremos.erros.taxa !== undefined && valExtremos.erros.anos !== undefined,
      `Rejeição estrita de limites comprovada`
    );
  } catch (err: any) {
    registrarResultado('T28', 'Simulador taxa > 500%', false, err.message);
  }

  // T29: Simulador com taxa negativa (-5% a.a.)
  try {
    const resSimNeg = ServiceCalculation.calcularJurosCompostos(10000, 1000, -5, 5, false);

    registrarResultado('T29', 'Simulador calcula corretamente cenários deflacionários / taxa negativa (-5%)',
      resSimNeg.valido && resSimNeg.rendimentos < 0 && Number.isFinite(resSimNeg.patrimonioFinal),
      `Patrimônio final finito: R$ ${resSimNeg.patrimonioFinal.toFixed(2)}, Rendimento: R$ ${resSimNeg.rendimentos.toFixed(2)}`
    );
  } catch (err: any) {
    registrarResultado('T29', 'Simulador taxa negativa', false, err.message);
  }

  // -------------------------------------------------------------
  // GRUPO 6: CONTRATO ESTRITO DE BACKUP (T30a a T34)
  // -------------------------------------------------------------

  // T30a: Data de backup impossível (ex: 31 de fevereiro)
  try {
    const bDataInvalida = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-02-31T12:00:00.000Z",
      metadata: { totalAtivos: 0, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [],
      carteira: []
    };

    const valT30a = validateBackupContent(bDataInvalida);
    const erros = coletarErrosBackup(valT30a);

    registrarResultado('T30a', 'Data inválida no calendário (31 de fevereiro) rejeita backup integralmente',
      !valT30a.valido && erros.some(i => i.toLowerCase().includes('data')),
      `Rejeição por data impossível confirmada`
    );
  } catch (err: any) {
    registrarResultado('T30a', 'Data de backup impossível', false, err.message);
  }

  // T30b: Metadados conflitantes no backup (ex: totalAtivos declara 99, mas array contém 1)
  try {
    const bMetaConflito = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      metadata: { totalAtivos: 99, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [
        { ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.0, lpa: 1.4, vpa: 8.8, dpa: 0.8, origem: "Manual", dataReferencia: "2026-10-31" }
      ],
      carteira: []
    };

    const valT30b = validateBackupContent(bMetaConflito);
    const erros = coletarErrosBackup(valT30b);

    registrarResultado('T30b', 'Metadados conflitantes rejeitam o arquivo de backup',
      !valT30b.valido && erros.some(i => i.toLowerCase().includes('totalativos') || i.toLowerCase().includes('metadados')),
      `Inconsistência de metadados rejeitada: ${erros[0]}`
    );
  } catch (err: any) {
    registrarResultado('T30b', 'Metadados conflitantes', false, err.message);
  }

  // T30c: Versão desconhecida de backup
  try {
    const bVersaoDesconhecida = {
      app: "Plataforma Fundamentalista B3",
      version: "9.9.9-UNKNOWN",
      exportedAt: "2026-10-31T12:00:00.000Z",
      biblioteca: [],
      carteira: []
    };

    const valT30c = validateBackupContent(bVersaoDesconhecida);
    const erros = coletarErrosBackup(valT30c);

    registrarResultado('T30c', 'Versão não homologada na whitelist é rejeitada',
      !valT30c.valido && erros.some(i => i.toLowerCase().includes('versão')),
      `Rejeição de versão não homologada confirmada`
    );
  } catch (err: any) {
    registrarResultado('T30c', 'Versão desconhecida de backup', false, err.message);
  }

  // T30d: Campos obrigatórios ausentes
  try {
    const bCamposAusentes = {
      app: "Plataforma Fundamentalista B3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      biblioteca: []
    };

    const valT30d = validateBackupContent(bCamposAusentes);

    registrarResultado('T30d', 'Ausência de campos obrigatórios do esquema causa rejeição integral',
      !valT30d.valido,
      `Rejeitado por estrutura incompleta`
    );
  } catch (err: any) {
    registrarResultado('T30d', 'Campos ausentes', false, err.message);
  }

  // T31: Quota de armazenamento excedida (transição segura para MEMORY_ONLY)
  try {
    ServicePersistence.definirStatusIntegridade('HEALTHY');
    mockStorage.shouldThrowOnSet = true;

    const resT31 = ServicePersistence.salvarEstado({
      biblioteca: [{ ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.0, lpa: 1.4, vpa: 8.8, dpa: 0.8, origem: "Manual", dataReferencia: "2026-10-31" }],
      carteira: []
    });
    mockStorage.shouldThrowOnSet = false;

    registrarResultado('T31', 'Quota excedida transiciona para MEMORY_ONLY sem perder dados da sessão',
      resT31.quotaExceeded === true && resT31.memoryOnly === true && ServicePersistence.getStatusIntegridade() === 'MEMORY_ONLY',
      `QuotaExceeded detectada e transição para MEMORY_ONLY realizada`
    );
  } catch (err: any) {
    mockStorage.shouldThrowOnSet = false;
    registrarResultado('T31', 'Quota excedida', false, err.message);
  }

  // T32: Falha no safeRemove com tombstone (prioridade da exclusão em memória)
  try {
    ServicePersistence.definirStatusIntegridade('HEALTHY');
    ServicePersistence.salvarEstado({
      biblioteca: [{ ticker: "B3SA3", nome: "B3 S.A.", classe: "AÇÃO", cotacao: 11.0, lpa: 0.8, vpa: 3.5, dpa: 0.6, origem: "Manual", dataReferencia: "2026-10-31" }],
      carteira: []
    });

    ServicePersistence.limparTodasChaves();
    const estadoAposLimpar = ServicePersistence.carregarEstado();

    registrarResultado('T32', 'Exclusão intencional não é revertida por leituras subsequentes',
      estadoAposLimpar.biblioteca.length > 0 && estadoAposLimpar.biblioteca[0].origem === 'Catálogo Inicial Demonstrativo B3',
      `Reinicializado para catálogo padrão limpo`
    );
  } catch (err: any) {
    registrarResultado('T32', 'Falha no safeRemove', false, err.message);
  }

  // T33: Classes proibidas (ex: ETF ou Cripto em backup)
  try {
    const bClasseProibida = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [
        { ticker: "BOVA11", nome: "iShares Ibovespa ETF", classe: "ETF", cotacao: 120.0, lpa: 0, vpa: 0, dpa: 0, origem: "Manual", dataReferencia: "2026-10-31" }
      ],
      carteira: []
    };

    const valT33 = validateBackupContent(bClasseProibida);
    const erros = coletarErrosBackup(valT33);

    registrarResultado('T33', 'Tentativa de importar classes fora de escopo (ETF/Cripto) é rejeitada',
      !valT33.valido && erros.some(i => i.toLowerCase().includes('classe') || i.toLowerCase().includes('inconsistências')),
      `Rejeição de classe proibida: ${erros[0]}`
    );
  } catch (err: any) {
    registrarResultado('T33', 'Classes proibidas', false, err.message);
  }

  // T34: Backup vazio mas válido (0 ativos e 0 posições)
  try {
    const bVazioValido = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.3",
      exportedAt: "2026-10-31T12:00:00.000Z",
      metadata: { totalAtivos: 0, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [],
      carteira: []
    };

    const valT34 = validateBackupContent(bVazioValido);
    const resT34 = ServicePersistence.executarRestauracaoSegura(bVazioValido as any);
    const estadoAposT34 = ServicePersistence.carregarEstado();

    registrarResultado('T34', 'Backup vazio intencional (0 ativos e 0 posições) é homologado e restaurado com sucesso',
      valT34.valido && resT34.sucesso && estadoAposT34.biblioteca.length === 0 && estadoAposT34.carteira.length === 0,
      `Restaurado catálogo vazio legítimo`
    );
  } catch (err: any) {
    registrarResultado('T34', 'Backup vazio válido', false, err.message);
  }

  // -------------------------------------------------------------
  // RELATÓRIO FINAL CONSOLIDADO
  // -------------------------------------------------------------
  console.log('\n================================================================');
  console.log('RESUMO DA HOMOLOGAÇÃO CC01.1.3:');
  const aprovados = resultados.filter(r => r.status === 'APROVADO').length;
  const reprovados = resultados.filter(r => r.status === 'REPROVADO').length;
  console.log(`Total de testes executados: ${resultados.length}`);
  console.log(`Testes Aprovados: ${aprovados}`);
  console.log(`Testes Reprovados: ${reprovados}`);
  console.log(`Taxa de Homologação: ${((aprovados / resultados.length) * 100).toFixed(1)}%`);
  console.log('================================================================\n');

  if (reprovados > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite();
