/**
 * Suite de Testes e Homologação CC01.1.4
 * Plataforma Fundamentalista B3
 * 
 * Cobre rigorosamente os testes T01 a T14 exigidos pelo CHECKPOINT CC01.1.4:
 * T01: Restauração de backup válido
 * T02: Falha na gravação durante restauração (trigger rollback)
 * T03: Divergência na releitura pós-gravação (trigger rollback)
 * T04: Rollback de estado anterior corrompido
 * T05: Falha no rollback (sinaliza RECOVERY_REQUIRED)
 * T06: Migração legada válida
 * T07: Migração com quota excedida
 * T08: Migração com divergência de dados
 * T09: Preservação das chaves legadas em caso de falha
 * T10: Rejeição de backup com versão conflitante
 * T11: Rejeição de data inválida
 * T12: Rejeição de metadados divergentes
 * T13: Rejeição de arrays ausentes
 * T14: Backup válido com arrays vazios
 */

class MockLocalStorage {
  private store: Record<string, string> = {};
  public setItemCalls = 0;
  public removeItemCalls = 0;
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
    this.setItemCalls++;
    if (this.shouldThrowOnSet || (this.throwCondition && this.throwCondition())) {
      const err = new Error('QuotaExceededError: DOM Exception 22');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    this.removeItemCalls++;
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
    this.setItemCalls = 0;
    this.removeItemCalls = 0;
    this.shouldThrowOnSet = false;
    this.throwCondition = null;
    this.shouldCorruptOnRead = false;
    this.corruptKey = null;
    this.corruptValue = null;
    this.corruptCount = 0;
    this.maxCorruptions = 1;
    this.readIndex = 0;
    this.targetReadIndex = 2;
  }

  getRawStore(): Record<string, string> {
    return { ...this.store };
  }
}

const mockStorage = new MockLocalStorage();
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockStorage;
(globalThis as any).window.localStorage = mockStorage;

import {
  ServiceValidation,
  compararEstadosIntegrais
} from '../src/services/validation';
import { ServicePersistence, UNIFIED_STORAGE_KEY, LEGACY_KEY_BIB, LEGACY_KEY_CART } from '../src/services/storage';

interface TestResult {
  id: string;
  nome: string;
  status: 'APROVADO' | 'REPROVADO' | 'NÃO EXECUTADO' | 'BLOQUEADO';
  detalhe?: string;
}

const resultados: TestResult[] = [];

function registrarResultado(id: string, nome: string, passou: boolean, detalhe?: string) {
  const status: TestResult['status'] = passou ? 'APROVADO' : 'REPROVADO';
  resultados.push({ id, nome, status, detalhe });
  console.log(`[${status}] ${id} — ${nome} ${detalhe ? `(${detalhe})` : ''}`);
}

function wrapBackupPayloadCanonical(biblioteca: any[], carteira: any[], override: Record<string, any> = {}) {
  return {
    app: "Plataforma Fundamentalista B3",
    version: "1.0.0-CC01.4",
    exportedAt: new Date().toISOString(),
    metadata: {
      totalAtivos: biblioteca.length,
      totalPosicoes: carteira.length,
      formatVersion: 1
    },
    biblioteca,
    carteira,
    ...override
  };
}

async function runTestSuite() {
  console.log('================================================================');
  console.log('INICIANDO BATERIA DE HOMOLOGAÇÃO CC01.1.4 — PLATAFORMA B3');
  console.log('================================================================\n');

  // Reset inicial
  ServicePersistence.limparTodasChaves();
  mockStorage.clear();

  // -------------------------------------------------------------
  // T01: Restauração de backup válido
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    const payloadValido = wrapBackupPayloadCanonical(
      [
        { ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.40, lpa: 1.45, vpa: 8.90, dpa: 0.85, origem: "Backup", dataReferencia: "2026-10-31" },
        { ticker: "HGLG11", nome: "CSHG Logística", classe: "FII", cotacao: 165.20, lpa: 0, vpa: 158.0, dpa: 13.20, origem: "Backup", dataReferencia: "2026-10-31" }
      ],
      [
        { id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 48.50, dataRegistro: "2026-10-30" }
      ]
    );

    const resT01 = ServicePersistence.executarRestauracaoSegura(payloadValido);
    const estadoAposT01 = ServicePersistence.carregarEstado();
    const confereIntegral = compararEstadosIntegrais({
      biblioteca: payloadValido.biblioteca as any,
      carteira: payloadValido.carteira as any
    }, estadoAposT01);

    registrarResultado('T01', 'Restauração de backup válido',
      Boolean(resT01.sucesso && !resT01.rollbackExecutado && confereIntegral.confere),
      `Estado restaurado idêntico campo a campo`
    );
  } catch (err: any) {
    registrarResultado('T01', 'Restauração de backup válido', false, err.message);
  }

  // -------------------------------------------------------------
  // T02: Falha na gravação durante restauração (trigger rollback)
  // -------------------------------------------------------------
  try {
    const estadoAnterior = ServicePersistence.carregarEstado();
    let setCallsT02 = 0;
    mockStorage.throwCondition = () => {
      setCallsT02++;
      return setCallsT02 === 1; // Falha no restore, mas o rollback sucede
    };

    const payloadT02 = wrapBackupPayloadCanonical(
      [{ ticker: "VALE3", nome: "Vale S.A.", classe: "AÇÃO", cotacao: 60.0, lpa: 5.0, vpa: 40.0, dpa: 3.0, origem: "Backup", dataReferencia: "2026-10-31" }],
      []
    );

    const resT02 = ServicePersistence.executarRestauracaoSegura(payloadT02);
    mockStorage.throwCondition = null;

    registrarResultado('T02', 'Falha na gravação durante restauração',
      Boolean(!resT02.sucesso && resT02.rollbackExecutado && resT02.rollbackFalhou === false),
      `Falha capturada e rollback executado sem erros`
    );
  } catch (err: any) {
    mockStorage.throwCondition = null;
    registrarResultado('T02', 'Falha na gravação durante restauração', false, err.message);
  }

  // -------------------------------------------------------------
  // T03: Divergência na releitura
  // -------------------------------------------------------------
  try {
    const estadoAnterior = ServicePersistence.carregarEstado();
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2; // Corrompe a leitura de conferência pós-gravação
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.4",
      biblioteca: estadoAnterior.biblioteca,
      carteira: [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 999, pm: 48.50, dataRegistro: "2026-10-30" }]
    });

    const resT03 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayloadCanonical(
      estadoAnterior.biblioteca,
      [{ id: "pos_wege_1", ticker: "WEGE3", qtd: 100, pm: 48.50, dataRegistro: "2026-10-30" }]
    ));

    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T03', 'Divergência na releitura',
      Boolean(!resT03.sucesso && resT03.rollbackExecutado && resT03.rollbackFalhou === false && resT03.divergencias && resT03.divergencias.length > 0),
      `Divergência detectada e rollback executado`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T03', 'Divergência na releitura', false, err.message);
  }

  // -------------------------------------------------------------
  // T04: Rollback de estado anterior corrompido
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    // Injeta estado inicial corrompido (JSON inválido) no localStorage
    const rawCorrompidoOriginal = '{"app": "Plataforma Fundamentalista B3", "corrupted_bytes": true, "invalid_json":...';
    mockStorage.setItem(UNIFIED_STORAGE_KEY, rawCorrompidoOriginal);

    // Tenta restaurar backup com falha na 1ª tentativa de gravação
    let setCallsT04 = 0;
    mockStorage.throwCondition = () => {
      setCallsT04++;
      return setCallsT04 === 1; // Falha no restore, mas o rollback sucede restaurando rawCorrompidoOriginal
    };

    const resT04 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayloadCanonical(
      [{ ticker: "PETR4", nome: "Petrobras", classe: "AÇÃO", cotacao: 38.0, lpa: 6.0, vpa: 30.0, dpa: 4.0, origem: "Backup", dataReferencia: "2026-10-31" }],
      []
    ));
    mockStorage.throwCondition = null;

    // Verifica se o valor bruto no localStorage voltou a ser exatamente rawCorrompidoOriginal
    const valorAposRollback = mockStorage.getItem(UNIFIED_STORAGE_KEY);

    registrarResultado('T04', 'Rollback de estado anterior corrompido',
      Boolean(!resT04.sucesso && resT04.rollbackExecutado && valorAposRollback === rawCorrompidoOriginal),
      `Estado bruto corrompido restaurado exatamente como estava`
    );
  } catch (err: any) {
    mockStorage.throwCondition = null;
    registrarResultado('T04', 'Rollback de estado anterior corrompido', false, err.message);
  }

  // -------------------------------------------------------------
  // T05: Falha no rollback
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(UNIFIED_STORAGE_KEY, '{"app":"Plataforma Fundamentalista B3","test":1}');

    // Induz falha incondicional em todas as gravações (inclusive no rollback)
    mockStorage.shouldThrowOnSet = true;

    const resT05 = ServicePersistence.executarRestauracaoSegura(wrapBackupPayloadCanonical(
      [{ ticker: "BBAS3", nome: "Banco do Brasil", classe: "AÇÃO", cotacao: 28.0, lpa: 4.5, vpa: 34.0, dpa: 2.8, origem: "Backup", dataReferencia: "2026-10-31" }],
      []
    ));

    mockStorage.shouldThrowOnSet = false;

    registrarResultado('T05', 'Falha no rollback',
      Boolean(!resT05.sucesso && resT05.rollbackFalhou === true && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Sinalização de RECOVERY_REQUIRED e rollbackFalhou=true confirmada`
    );
  } catch (err: any) {
    mockStorage.shouldThrowOnSet = false;
    registrarResultado('T05', 'Falha no rollback', false, err.message);
  }

  // -------------------------------------------------------------
  // T06: Migração legada válida
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const legBib = JSON.stringify([
      { ticker: "BBAS3", nome: "Banco do Brasil S.A.", classe: "AÇÃO", cotacao: 27.50, lpa: 4.50, vpa: 34.00, dpa: 2.80, origem: "Manual", dataReferencia: "2026-10-30" }
    ]);
    const legCart = JSON.stringify([
      { id: "pos_bbas_1", ticker: "BBAS3", qtd: 200, pm: 25.00, dataRegistro: "2026-10-30" }
    ]);

    mockStorage.setItem(LEGACY_KEY_BIB, legBib);
    mockStorage.setItem(LEGACY_KEY_CART, legCart);

    const estMigrado = ServicePersistence.carregarEstado();

    const legBibApos = mockStorage.getItem(LEGACY_KEY_BIB);
    const legCartApos = mockStorage.getItem(LEGACY_KEY_CART);
    const unifiedApos = mockStorage.getItem(UNIFIED_STORAGE_KEY);

    registrarResultado('T06', 'Migração legada válida',
      Boolean(estMigrado.statusIntegridade === 'HEALTHY' &&
              unifiedApos !== null &&
              legBibApos === null &&
              legCartApos === null &&
              estMigrado.biblioteca.length === 1 &&
              estMigrado.carteira.length === 1),
      `Migração unificada com sucesso e chaves legadas removidas`
    );
  } catch (err: any) {
    registrarResultado('T06', 'Migração legada válida', false, err.message);
  }

  // -------------------------------------------------------------
  // T07: Migração com quota excedida
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const legBib = JSON.stringify([
      { ticker: "VALE3", nome: "Vale S.A.", classe: "AÇÃO", cotacao: 62.40, lpa: 7.20, vpa: 48.00, dpa: 5.10, origem: "Manual", dataReferencia: "2026-10-30" }
    ]);
    mockStorage.setItem(LEGACY_KEY_BIB, legBib);

    // Induz erro de quota ao salvar o estado unificado durante migração
    mockStorage.shouldThrowOnSet = true;
    const estT07 = ServicePersistence.carregarEstado();
    mockStorage.shouldThrowOnSet = false;

    const legBibApos = mockStorage.getItem(LEGACY_KEY_BIB);

    registrarResultado('T07', 'Migração com quota excedida',
      Boolean(estT07.statusIntegridade === 'MEMORY_ONLY' && legBibApos !== null),
      `Transicionado para MEMORY_ONLY e chaves legadas preservadas`
    );
  } catch (err: any) {
    mockStorage.shouldThrowOnSet = false;
    registrarResultado('T07', 'Migração com quota excedida', false, err.message);
  }

  // -------------------------------------------------------------
  // T08: Migração com divergência de dados
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const legBib = JSON.stringify([
      { ticker: "ITUB4", nome: "Itaú Unibanco", classe: "AÇÃO", cotacao: 34.0, lpa: 3.8, vpa: 21.0, dpa: 2.1, origem: "Manual", dataReferencia: "2026-10-30" }
    ]);
    mockStorage.setItem(LEGACY_KEY_BIB, legBib);

    // Induz divergência na releitura do estado unificado gravado
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 2; // Corrompe a leitura de verificação pós-gravação da migração
    mockStorage.corruptValue = JSON.stringify({
      app: "Plataforma Fundamentalista B3",
      schemaVersion: 1,
      biblioteca: [{ ticker: "ITUB4", nome: "Itaú DIVERGENTE", classe: "AÇÃO", cotacao: 34.0, lpa: 3.8, vpa: 21.0, dpa: 2.1, origem: "Manual", dataReferencia: "2026-10-30" }],
      carteira: []
    });

    const estT08 = ServicePersistence.carregarEstado();
    mockStorage.shouldCorruptOnRead = false;

    const legBibApos = mockStorage.getItem(LEGACY_KEY_BIB);

    registrarResultado('T08', 'Migração com divergência de dados',
      Boolean(estT08.statusIntegridade === 'RECOVERY_REQUIRED' && legBibApos !== null),
      `RECOVERY_REQUIRED ativado e chaves legadas preservadas`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T08', 'Migração com divergência de dados', false, err.message);
  }

  // -------------------------------------------------------------
  // T09: Preservação das chaves legadas em caso de falha
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    // Injeta registro legado inválido (LPA alfanumérico "inválido")
    const legBibCorrompida = JSON.stringify([
      { ticker: "PETR4", nome: "Petrobras", classe: "AÇÃO", cotacao: 38.0, lpa: "inválido_123", vpa: 30.0, dpa: 4.0, origem: "Manual", dataReferencia: "2026-10-30" }
    ]);
    mockStorage.setItem(LEGACY_KEY_BIB, legBibCorrompida);

    const estT09 = ServicePersistence.carregarEstado();
    const legBibApos = mockStorage.getItem(LEGACY_KEY_BIB);

    registrarResultado('T09', 'Preservação das chaves legadas em caso de falha',
      Boolean(estT09.statusIntegridade === 'RECOVERY_REQUIRED' && legBibApos === legBibCorrompida),
      `Chaves legadas preservadas 100% intactas para auditoria`
    );
  } catch (err: any) {
    registrarResultado('T09', 'Preservação das chaves legadas em caso de falha', false, err.message);
  }

  // -------------------------------------------------------------
  // T10: Rejeição de backup com versão conflitante
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    // Payload com conflito: possui "schemaVersion" além ou em vez de "version"
    const payloadConflito = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.4",
      schemaVersion: 1, // Conflito com contrato canônico que exige exclusivamente "version"
      exportedAt: new Date().toISOString(),
      metadata: { totalAtivos: 0, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [],
      carteira: []
    };

    const valT10 = ServiceValidation.validateBackupContent(payloadConflito);

    registrarResultado('T10', 'Rejeição de backup com versão conflitante',
      Boolean(!valT10.valido && valT10.erro?.includes('version')),
      `Backup com schemaVersion rejeitado pelo contrato canônico`
    );
  } catch (err: any) {
    registrarResultado('T10', 'Rejeição de backup com versão conflitante', false, err.message);
  }

  // -------------------------------------------------------------
  // T11: Rejeição de data inválida
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    // Payload com data impossível no calendário (31 de fevereiro)
    const payloadDataInvalida = wrapBackupPayloadCanonical([], [], {
      exportedAt: "2026-02-31T12:00:00.000Z"
    });

    const valT11 = ServiceValidation.validateBackupContent(payloadDataInvalida);

    registrarResultado('T11', 'Rejeição de data inválida',
      Boolean(!valT11.valido && valT11.erro?.includes('Data de exportação')),
      `Data impossível 31/02 rejeitada pela validação estrita`
    );
  } catch (err: any) {
    registrarResultado('T11', 'Rejeição de data inválida', false, err.message);
  }

  // -------------------------------------------------------------
  // T12: Rejeição de metadados divergentes
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    // Payload declarando totalAtivos: 10, mas enviando array com 1 item
    const payloadMetaDiverg = wrapBackupPayloadCanonical(
      [{ ticker: "WEGE3", nome: "WEG S.A.", classe: "AÇÃO", cotacao: 52.40, lpa: 1.45, vpa: 8.90, dpa: 0.85, origem: "Backup", dataReferencia: "2026-10-31" }],
      [],
      { metadata: { totalAtivos: 10, totalPosicoes: 0, formatVersion: 1 } }
    );

    const valT12 = ServiceValidation.validateBackupContent(payloadMetaDiverg);

    registrarResultado('T12', 'Rejeição de metadados divergentes',
      Boolean(!valT12.valido && valT12.erro?.includes('metadados')),
      `Metadados divergentes (10 vs 1) rejeitados integralmente`
    );
  } catch (err: any) {
    registrarResultado('T12', 'Rejeição de metadados divergentes', false, err.message);
  }

  // -------------------------------------------------------------
  // T13: Rejeição de arrays ausentes
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const payloadSemArrays = {
      app: "Plataforma Fundamentalista B3",
      version: "1.0.0-CC01.4",
      exportedAt: new Date().toISOString(),
      metadata: { totalAtivos: 0, totalPosicoes: 0, formatVersion: 1 }
      // biblioteca e carteira ausentes
    };

    const valT13 = ServiceValidation.validateBackupContent(payloadSemArrays);

    registrarResultado('T13', 'Rejeição de arrays ausentes',
      Boolean(!valT13.valido && valT13.erro?.includes('canônicos')),
      `Arrays ausentes rejeitados pelo contrato de backup`
    );
  } catch (err: any) {
    registrarResultado('T13', 'Rejeição de arrays ausentes', false, err.message);
  }

  // -------------------------------------------------------------
  // T14: Backup válido com arrays vazios
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const payloadVazio = wrapBackupPayloadCanonical([], []);
    const valT14 = ServiceValidation.validateBackupContent(payloadVazio);
    const resT14 = ServicePersistence.executarRestauracaoSegura(payloadVazio);

    registrarResultado('T14', 'Backup válido com arrays vazios',
      Boolean(valT14.valido && resT14.sucesso && resT14.estado?.biblioteca.length === 0 && resT14.estado?.carteira.length === 0),
      `Backup vazio homologado e restaurado com catálogo zerado legítimo`
    );
  } catch (err: any) {
    registrarResultado('T14', 'Backup válido com arrays vazios', false, err.message);
  }

  // -------------------------------------------------------------
  // T15: Confirmação direta via localStorage sem mascaramento por safeGet / memória
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    // 1. Prepara snapshot bruto
    const snapshotOriginal = ServicePersistence.capturarSnapshotBruto();

    // 2. Simula situação onde a camada de memória possui o valor esperado, mas a leitura direta do localStorage diverge
    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 1; // Releitura direta do disco retorna valor corrompido/divergente
    mockStorage.corruptValue = '{"corrupted_disk_bytes":true}';

    const resT15 = ServicePersistence.restaurarSnapshotBruto(snapshotOriginal);
    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T15', 'Nenhuma falha de disco é mascarada pela camada de memória',
      Boolean(!resT15.confere && !resT15.persistenciaConfirmada && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Releitura direta do localStorage detectou a divergência em disco ignorando o cache de memória`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T15', 'Nenhuma falha de disco é mascarada pela camada de memória', false, err.message);
  }

  // -------------------------------------------------------------
  // T16: MEMORY_ONLY sem qualquer tentativa de escrita ou remoção física
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotMem = {
      keys: [UNIFIED_STORAGE_KEY, LEGACY_KEY_BIB, LEGACY_KEY_CART],
      values: { [UNIFIED_STORAGE_KEY]: '{"test":1}', [LEGACY_KEY_BIB]: null, [LEGACY_KEY_CART]: null },
      readErrors: {},
      captureComplete: true,
      memoryValues: { [UNIFIED_STORAGE_KEY]: '{"test":1}' },
      modified: [UNIFIED_STORAGE_KEY],
      integrityStatus: 'MEMORY_ONLY' as const,
      blockReason: undefined,
      memoryOnly: true
    };

    mockStorage.setItemCalls = 0;
    mockStorage.removeItemCalls = 0;

    const resT16 = ServicePersistence.restaurarSnapshotBruto(snapshotMem);

    registrarResultado('T16', 'MEMORY_ONLY sem escrita ou remoção física',
      Boolean(resT16.confere && !resT16.persistenciaConfirmada && mockStorage.setItemCalls === 0 && mockStorage.removeItemCalls === 0),
      `Zero chamadas a setItem/removeItem no localStorage (setItemCalls: ${mockStorage.setItemCalls}, removeItemCalls: ${mockStorage.removeItemCalls})`
    );
  } catch (err: any) {
    registrarResultado('T16', 'MEMORY_ONLY sem escrita ou remoção física', false, err.message);
  }

  // -------------------------------------------------------------
  // T17: MEMORY_ONLY com falha de restauração da memória
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotMemInvalido = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: '{"test":1}' },
      readErrors: {},
      captureComplete: true,
      memoryValues: { [UNIFIED_STORAGE_KEY]: '{"test":1}', 'CHAVE_DESCONHECIDA_NAO_CAPTURADA': '{"esperado":100}' },
      modified: ['CHAVE_DESCONHECIDA_NAO_CAPTURADA'], // induz falha de verificação de memória
      integrityStatus: 'MEMORY_ONLY' as const,
      blockReason: undefined,
      memoryOnly: true
    };

    const resT17 = ServicePersistence.restaurarSnapshotBruto(snapshotMemInvalido);

    registrarResultado('T17', 'MEMORY_ONLY com falha de restauração da memória',
      Boolean(!resT17.confere && !resT17.persistenciaConfirmada && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Divergência na camada de memória rejeitou o rollback e ativou RECOVERY_REQUIRED`
    );
  } catch (err: any) {
    registrarResultado('T17', 'MEMORY_ONLY com falha de restauração da memória', false, err.message);
  }

  // -------------------------------------------------------------
  // T18: MEMORY_ONLY com memória restaurada e persistência explicitamente não confirmada
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotMemValido = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: '{"mem":true}' },
      readErrors: {},
      captureComplete: true,
      memoryValues: { [UNIFIED_STORAGE_KEY]: '{"mem":true}' },
      modified: [UNIFIED_STORAGE_KEY],
      integrityStatus: 'MEMORY_ONLY' as const,
      blockReason: 'Sessão mantida em memória',
      memoryOnly: true
    };

    const resT18 = ServicePersistence.restaurarSnapshotBruto(snapshotMemValido);

    registrarResultado('T18', 'MEMORY_ONLY com memória restaurada e persistência não confirmada',
      Boolean(resT18.confere === true && resT18.persistenciaConfirmada === false && ServicePersistence.getStatusIntegridade() === 'MEMORY_ONLY'),
      `confere: true, persistenciaConfirmada: false e status MEMORY_ONLY preservado`
    );
  } catch (err: any) {
    registrarResultado('T18', 'MEMORY_ONLY com memória restaurada e persistência não confirmada', false, err.message);
  }

  // -------------------------------------------------------------
  // T19: Modo permanente com falha de escrita física
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotPerm = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: '{"perm":true}' },
      readErrors: {},
      captureComplete: true,
      memoryValues: {},
      modified: [],
      integrityStatus: 'HEALTHY' as const,
      blockReason: undefined,
      memoryOnly: false
    };

    mockStorage.shouldThrowOnSet = true;
    const resT19 = ServicePersistence.restaurarSnapshotBruto(snapshotPerm);
    mockStorage.shouldThrowOnSet = false;

    registrarResultado('T19', 'Modo permanente com falha de escrita física',
      Boolean(!resT19.confere && !resT19.persistenciaConfirmada && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Falha na escrita física no disco ativou RECOVERY_REQUIRED`
    );
  } catch (err: any) {
    mockStorage.shouldThrowOnSet = false;
    registrarResultado('T19', 'Modo permanente com falha de escrita física', false, err.message);
  }

  // -------------------------------------------------------------
  // T20: Modo permanente com divergência na releitura física
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotPerm = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: '{"expected":1}' },
      readErrors: {},
      captureComplete: true,
      memoryValues: {},
      modified: [],
      integrityStatus: 'HEALTHY' as const,
      blockReason: undefined,
      memoryOnly: false
    };

    mockStorage.shouldCorruptOnRead = true;
    mockStorage.corruptKey = UNIFIED_STORAGE_KEY;
    mockStorage.readIndex = 0;
    mockStorage.targetReadIndex = 1;
    mockStorage.corruptValue = '{"corrupted":99}';

    const resT20 = ServicePersistence.restaurarSnapshotBruto(snapshotPerm);
    mockStorage.shouldCorruptOnRead = false;

    registrarResultado('T20', 'Modo permanente com divergência na releitura física',
      Boolean(!resT20.confere && !resT20.persistenciaConfirmada && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Divergência física na releitura direta ativou RECOVERY_REQUIRED`
    );
  } catch (err: any) {
    mockStorage.shouldCorruptOnRead = false;
    registrarResultado('T20', 'Modo permanente com divergência na releitura física', false, err.message);
  }

  // -------------------------------------------------------------
  // T21: Modo permanente com divergência na memória
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();

    const snapshotDivergMem = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: '{"valid":true}' },
      readErrors: {},
      captureComplete: true,
      memoryValues: { [UNIFIED_STORAGE_KEY]: '{"esperado_em_memoria":1}', 'CHAVE_DIVERGENTE_MEMORIA': '{"esperado":55}' },
      modified: ['CHAVE_DIVERGENTE_MEMORIA'],
      integrityStatus: 'HEALTHY' as const,
      blockReason: undefined,
      memoryOnly: false
    };

    const resT21 = ServicePersistence.restaurarSnapshotBruto(snapshotDivergMem);

    registrarResultado('T21', 'Modo permanente com divergência na memória',
      Boolean(!resT21.confere && !resT21.persistenciaConfirmada && ServicePersistence.getStatusIntegridade() === 'RECOVERY_REQUIRED'),
      `Divergência na camada de memória no modo permanente ativou RECOVERY_REQUIRED`
    );
  } catch (err: any) {
    registrarResultado('T21', 'Modo permanente com divergência na memória', false, err.message);
  }

  // -------------------------------------------------------------
  // T22: Captura incompleta sem qualquer modificação do armazenamento
  // -------------------------------------------------------------
  try {
    ServicePersistence.limparTodasChaves();
    mockStorage.clear();
    mockStorage.setItem(UNIFIED_STORAGE_KEY, '{"dado_original":true}');

    const snapshotIncompleto = {
      keys: [UNIFIED_STORAGE_KEY],
      values: { [UNIFIED_STORAGE_KEY]: undefined },
      readErrors: { [UNIFIED_STORAGE_KEY]: 'Exceção de leitura simulada' },
      captureComplete: false,
      memoryValues: {},
      modified: [],
      integrityStatus: 'HEALTHY' as const,
      blockReason: undefined,
      memoryOnly: false
    };

    const resT22 = ServicePersistence.restaurarSnapshotBruto(snapshotIncompleto);
    const dadoNoDiscoApos = mockStorage.getItem(UNIFIED_STORAGE_KEY);

    registrarResultado('T22', 'Captura incompleta sem qualquer modificação do armazenamento',
      Boolean(!resT22.confere && !resT22.persistenciaConfirmada && dadoNoDiscoApos === '{"dado_original":true}'),
      `Restauração abortada imediatamente sem alterar o armazenamento físico`
    );
  } catch (err: any) {
    registrarResultado('T22', 'Captura incompleta sem qualquer modificação do armazenamento', false, err.message);
  }

  console.log('\n================================================================');
  const total = resultados.length;
  const aprovados = resultados.filter(r => r.status === 'APROVADO').length;
  const reprovados = resultados.filter(r => r.status === 'REPROVADO').length;
  const taxa = ((aprovados / total) * 100).toFixed(1);

  console.log(`RESUMO DA HOMOLOGAÇÃO CC01.1.4:`);
  console.log(`Total de testes executados: ${total}`);
  console.log(`Testes Aprovados: ${aprovados}`);
  console.log(`Testes Reprovados: ${reprovados}`);
  console.log(`Taxa de Homologação: ${taxa}%`);
  console.log('================================================================');

  if (reprovados > 0) {
    process.exit(1);
  }
}

runTestSuite();
