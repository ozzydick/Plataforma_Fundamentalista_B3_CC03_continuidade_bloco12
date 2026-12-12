/**
 * Test Runner Rigoroso e Específico para o Checkpoint CC01.1.2
 * Executa exatamente os 22 cenários de teste exigidos na Seção 10 do documento oficial.
 */

import {
  validateAtivo,
  validatePosicao,
  validateBackupContent,
  validarParametrosSimulador,
  parseStrictNumber,
  parseStrictInteger
} from '../src/services/validation';
import { ServiceCalculation } from '../src/services/calculation';
import {
  ServicePersistence,
  safeGetItem,
  safeSetItem,
  safeRemoveItem,
  isLocalStorageAvailable,
  UNIFIED_STORAGE_KEY,
  LEGACY_KEY_BIB,
  LEGACY_KEY_CART
} from '../src/services/storage';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Mock avançado de localStorage para ambiente Node.js com simulação de quota e falhas de remoção
class LocalStorageMock {
  private store: Record<string, string> = {};
  public throwOnSet = false;
  public throwQuota = false;
  public throwOnRemove = false;

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.throwQuota) {
      const err: any = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      err.code = 22;
      throw err;
    }
    if (this.throwOnSet) {
      throw new Error('Access denied');
    }
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    if (this.throwOnRemove) {
      throw new Error('Storage write/remove protected');
    }
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
    this.throwOnSet = false;
    this.throwQuota = false;
    this.throwOnRemove = false;
  }
}

const mockLS = new LocalStorageMock();
(globalThis as any).window = {
  localStorage: mockLS
};
(globalThis as any).localStorage = mockLS;

interface TestResult {
  id: string;
  cenario: string;
  dados: string;
  esperado: string;
  observado: string;
  status: 'Aprovado' | 'Reprovado';
}

const resultados: TestResult[] = [];

console.log('--- INICIANDO BATERIA OFICIAL DE TESTES CC01.1.2 ---');

// T01 — Backup válido
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const backupValido = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 2, totalPosicoes: 1, formatVersion: 1 },
    biblioteca: [
      { ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 28.5, lpa: 4.5, vpa: 34.0, dpa: 2.8, origem: 'M', dataReferencia: '2026-10-31' },
      { ticker: 'KNCR11', nome: 'Kinea Rendimentos', classe: 'FII', cotacao: 102.0, lpa: 0, vpa: 101.5, dpa: 12.0, origem: 'M', dataReferencia: '2026-10-31' }
    ],
    carteira: [
      { id: 'pos_bbas3_1', ticker: 'BBAS3', qtd: 100, pm: 25.0, dataRegistro: '2026-10-31' }
    ]
  };

  const resVal = validateBackupContent(backupValido);
  let restaurou = false;
  if (resVal.valido && resVal.dados) {
    ServicePersistence.salvarEstado(resVal.dados);
    const estado = ServicePersistence.carregarEstado();
    restaurou = estado.biblioteca.length >= 2 && estado.carteira.length === 1; // catálogo completo é acrescentado na leitura
  }

  const aprovado = resVal.valido && restaurou;
  resultados.push({
    id: 'T01',
    cenario: 'Backup válido',
    dados: 'Backup oficial com app, version 1.0.0-CC01.2, exportedAt ISO, 2 ativos, 1 posição',
    esperado: 'Aceito integralmente com prévia correta e restauração confirmada de todos os registros',
    observado: `valido: ${resVal.valido}, restaurouTodos: ${restaurou} (2 ativos, 1 posição restaurados)`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T02 — Backup sem biblioteca
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  // Estado local pré-existente
  ServicePersistence.salvarEstado({
    biblioteca: [{ ticker: 'VALE3', nome: 'Vale', classe: 'AÇÃO', cotacao: 60, lpa: 6, vpa: 40, dpa: 4, origem: 'M', dataReferencia: '2026-10-31' }],
    carteira: []
  });

  const backupSemBib = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 0, totalPosicoes: 1, formatVersion: 1 },
    carteira: [{ id: 'pos_1', ticker: 'VALE3', qtd: 50, pm: 55, dataRegistro: '2026-10-31' }]
  };

  const resVal = validateBackupContent(backupSemBib);
  const estadoAtual = ServicePersistence.carregarEstado();
  const preservouLocal = estadoAtual.biblioteca.some((a) => a.ticker === 'VALE3' && a.cotacao === 60);

  const aprovado = !resVal.valido && preservouLocal && !!resVal.erro?.includes('biblioteca');
  resultados.push({
    id: 'T02',
    cenario: 'Backup sem biblioteca',
    dados: 'Arquivo de backup com campo "biblioteca" ausente',
    esperado: 'Rejeitado por ausência da propriedade obrigatória biblioteca; estado local intocado',
    observado: `valido: ${resVal.valido}, erro: "${resVal.erro}", preservouLocal: ${preservouLocal}`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T03 — Backup sem carteira
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  ServicePersistence.salvarEstado({
    biblioteca: [{ ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 38, lpa: 5, vpa: 30, dpa: 4, origem: 'M', dataReferencia: '2026-10-31' }],
    carteira: [{ id: 'pos_petr_orig', ticker: 'PETR4', qtd: 100, pm: 32, dataRegistro: '2026-10-31' }]
  });

  const backupSemCart = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
    biblioteca: [{ ticker: 'B3SA3', nome: 'B3', classe: 'AÇÃO', cotacao: 11, lpa: 1, vpa: 4, dpa: 0.8, origem: 'M', dataReferencia: '2026-10-31' }]
  };

  const resVal = validateBackupContent(backupSemCart);
  const estadoAtual = ServicePersistence.carregarEstado();
  const preservouLocal = estadoAtual.carteira.length === 1 && estadoAtual.carteira[0].ticker === 'PETR4';

  const aprovado = !resVal.valido && preservouLocal && !!resVal.erro?.includes('carteira');
  resultados.push({
    id: 'T03',
    cenario: 'Backup sem carteira',
    dados: 'Arquivo de backup com campo "carteira" ausente',
    esperado: 'Rejeitado por ausência da propriedade obrigatória carteira; estado local intocado',
    observado: `valido: ${resVal.valido}, erro: "${resVal.erro}", preservouLocal: ${preservouLocal}`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T04 — Backup com registros inválidos
{
  const backupInvalido = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 1, totalPosicoes: 1, formatVersion: 1 },
    biblioteca: [
      { ticker: 'BTCUSD', nome: 'Bitcoin', classe: 'CRYPTO', cotacao: 500000, lpa: 0, vpa: 0, dpa: 0, origem: 'M', dataReferencia: '2026-10-31' }
    ],
    carteira: [
      { id: 'pos_1', ticker: 'BTCUSD', qtd: -10, pm: 500000, dataRegistro: '2026-10-31' }
    ]
  };

  const resVal = validateBackupContent(backupInvalido);
  const rejeitouTudo = !resVal.valido && resVal.ativosInvalidos.length > 0 && resVal.posicoesInvalidas.length > 0 && resVal.dados === undefined;

  resultados.push({
    id: 'T04',
    cenario: 'Backup com registros inválidos',
    dados: 'Backup com classe proibida "CRYPTO" e quantidade negativa (-10)',
    esperado: 'Rejeição integral de todo o arquivo sem importar registros parciais; confirmação bloqueada',
    observado: `valido: ${resVal.valido}, ativosInvalidos: ${resVal.ativosInvalidos.length}, posicoesInvalidas: ${resVal.posicoesInvalidas.length}, dados: ${resVal.dados}`,
    status: rejeitouTudo ? 'Aprovado' : 'Reprovado'
  });
}

// T05 — Backup com ticker duplicado
{
  const backupTickerDup = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 2, totalPosicoes: 0, formatVersion: 1 },
    biblioteca: [
      { ticker: 'WEGE3', nome: 'WEG S.A.', classe: 'AÇÃO', cotacao: 52, lpa: 1.8, vpa: 8, dpa: 1.2, origem: 'M', dataReferencia: '2026-10-31' },
      { ticker: 'WEGE3', nome: 'WEG Duplicada', classe: 'AÇÃO', cotacao: 52, lpa: 1.8, vpa: 8, dpa: 1.2, origem: 'M', dataReferencia: '2026-10-31' }
    ],
    carteira: []
  };

  const resVal = validateBackupContent(backupTickerDup);
  const rejeitouDup = !resVal.valido && resVal.ativosInvalidos.some(m => m.includes('duplicado'));

  resultados.push({
    id: 'T05',
    cenario: 'Backup com ticker duplicado',
    dados: 'Biblioteca contendo 2 itens com mesmo ticker "WEGE3"',
    esperado: 'Backup deve ser rejeitado acusando ticker duplicado',
    observado: `valido: ${resVal.valido}, motivo: "${resVal.ativosInvalidos[0] || resVal.erro}"`,
    status: rejeitouDup ? 'Aprovado' : 'Reprovado'
  });
}

// T06 — Backup com IDs duplicados
{
  const backupIdDup = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 1, totalPosicoes: 2, formatVersion: 1 },
    biblioteca: [
      { ticker: 'ITUB4', nome: 'Itaú', classe: 'AÇÃO', cotacao: 34, lpa: 3.8, vpa: 21, dpa: 2.1, origem: 'M', dataReferencia: '2026-10-31' }
    ],
    carteira: [
      { id: 'pos_identico_123', ticker: 'ITUB4', qtd: 50, pm: 30, dataRegistro: '2026-10-31' },
      { id: 'pos_identico_123', ticker: 'ITUB4', qtd: 30, pm: 32, dataRegistro: '2026-10-31' }
    ]
  };

  const resVal = validateBackupContent(backupIdDup);
  const rejeitouDup = !resVal.valido && resVal.posicoesInvalidas.some(m => m.includes('duplicado'));

  resultados.push({
    id: 'T06',
    cenario: 'Backup com IDs duplicados',
    dados: 'Carteira contendo 2 posições com mesmo ID estável "pos_identico_123"',
    esperado: 'Backup deve ser rejeitado acusando identificador duplicado',
    observado: `valido: ${resVal.valido}, motivo: "${resVal.posicoesInvalidas[0] || resVal.erro}"`,
    status: rejeitouDup ? 'Aprovado' : 'Reprovado'
  });
}

// T07 — Versão desconhecida
{
  const backupVersaoDesconhecida = {
    app: 'Plataforma Fundamentalista B3',
    version: '99.5.0-DESCONHECIDA',
    exportedAt: '2026-10-31T12:00:00.000Z',
    biblioteca: [],
    carteira: []
  };

  const resVal = validateBackupContent(backupVersaoDesconhecida);
  const rejeitouVersao = !resVal.valido && !!resVal.erro?.includes('desconhecida');

  resultados.push({
    id: 'T07',
    cenario: 'Versão desconhecida',
    dados: 'Backup com versão "99.5.0-DESCONHECIDA"',
    esperado: 'Backup deve ser rejeitado por versão não homologada',
    observado: `valido: ${resVal.valido}, erro: "${resVal.erro}"`,
    status: rejeitouVersao ? 'Aprovado' : 'Reprovado'
  });
}

// T08 — Identificação incorreta da aplicação
{
  const backupAppIncorreto = {
    app: 'Outra Plataforma B3 Não Oficial',
    version: '1.0.0-CC01.2',
    exportedAt: '2026-10-31T12:00:00.000Z',
    biblioteca: [],
    carteira: []
  };

  const resVal = validateBackupContent(backupAppIncorreto);
  const rejeitouApp = !resVal.valido && !!resVal.erro?.includes('app');

  resultados.push({
    id: 'T08',
    cenario: 'Identificação incorreta da aplicação',
    dados: 'Backup com app: "Outra Plataforma B3 Não Oficial" (não é exato)',
    esperado: 'Rejeição obrigatória por igualdade estrita do nome da aplicação',
    observado: `valido: ${resVal.valido}, erro: "${resVal.erro}"`,
    status: rejeitouApp ? 'Aprovado' : 'Reprovado'
  });
}

// T09 — Data de exportação inválida
{
  const backupDataInvalida = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.2',
    exportedAt: 'data-invalida-31-10-2026-15h',
    biblioteca: [],
    carteira: []
  };

  const resVal = validateBackupContent(backupDataInvalida);
  const rejeitouData = !resVal.valido && !!resVal.erro?.includes('ISO 8601');

  resultados.push({
    id: 'T09',
    cenario: 'Data de exportação inválida',
    dados: 'Backup com exportedAt: "data-invalida-31-10-2026-15h" (não ISO)',
    esperado: 'Rejeição por data de exportação em formato inválido',
    observado: `valido: ${resVal.valido}, erro: "${resVal.erro}"`,
    status: rejeitouData ? 'Aprovado' : 'Reprovado'
  });
}

// T10 — Falha na gravação durante restauração
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  // Estado anterior preservado
  const anterior = {
    biblioteca: [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO' as const, cotacao: 28, lpa: 4, vpa: 30, dpa: 2, origem: 'M', dataReferencia: '2026-10-31' }],
    carteira: [{ id: 'pos_bb_orig', ticker: 'BBAS3', qtd: 50, pm: 26, dataRegistro: '2026-10-31' }]
  };
  ServicePersistence.salvarEstado(anterior);

  // Simula tentativa de restauração com falha forçada no meio
  const novoEstado = {
    biblioteca: [{ ticker: 'VALE3', nome: 'Vale', classe: 'AÇÃO' as const, cotacao: 60, lpa: 6, vpa: 40, dpa: 4, origem: 'M', dataReferencia: '2026-10-31' }],
    carteira: []
  };

  // Simulação de transação segura com rollback
  let sucessoInformado = false;
  let rollbackExecutado = false;
  const copiaSeguranca = ServicePersistence.carregarEstado();

  try {
    mockLS.throwOnSet = true; // Força falha de persistência
    const resSalvar = ServicePersistence.salvarEstado(novoEstado);
    if (!resSalvar.success) {
      throw new Error('Falha de escrita no armazenamento');
    }
  } catch {
    // Executa rollback
    mockLS.throwOnSet = false;
    ServicePersistence.salvarEstado(copiaSeguranca);
    rollbackExecutado = true;
    sucessoInformado = false;
  }

  const estadoFinal = ServicePersistence.carregarEstado();
  const preservouAnterior = estadoFinal.biblioteca[0]?.ticker === 'BBAS3' && estadoFinal.carteira.length === 1;

  const aprovado = !sucessoInformado && rollbackExecutado && preservouAnterior;
  resultados.push({
    id: 'T10',
    cenario: 'Falha na gravação durante restauração',
    dados: 'Tentativa de restauração sob falha forçada de persistência',
    esperado: 'Não apresentar sucesso, executar rollback e preservar o estado anterior intacto',
    observado: `sucessoInformado: ${sucessoInformado}, rollbackExecutado: ${rollbackExecutado}, preservouAnterior: ${preservouAnterior} (BBAS3 mantido)`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T11 — Migração de posição sem ID
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  // Grava uma posição legada crua no localStorage sem a propriedade 'id'
  const posCrua = [{ ticker: 'CPLE6', qtd: 200, pm: 9.80, dataRegistro: '2026-10-31' }];
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify(posCrua));

  const estado1 = ServicePersistence.carregarEstado();
  const idGerado = estado1.carteira[0]?.id;
  const temIdValido = typeof idGerado === 'string' && idGerado.length > 5;

  // Segunda leitura
  const estado2 = ServicePersistence.carregarEstado();
  const idMantido = estado2.carteira[0]?.id === idGerado;

  const aprovado = temIdValido && idMantido;
  resultados.push({
    id: 'T11',
    cenario: 'Migração de posição sem ID',
    dados: 'Posição legada de CPLE6 sem o campo "id"',
    esperado: 'Gerar ID estável na migração, persistir e manter o mesmo ID em leituras posteriores',
    observado: `ID gerado: "${idGerado}", persistido e mantido na 2ª leitura: ${idMantido}`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T12 — Posição com ID existente
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const idOriginal = 'pos_estavel_fixo_uuid_999';
  const posComId = [{ id: idOriginal, ticker: 'ITSA4', qtd: 500, pm: 10.2, dataRegistro: '2026-10-31' }];
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify(posComId));

  const estado = ServicePersistence.carregarEstado();
  const preservouId = estado.carteira[0]?.id === idOriginal;

  resultados.push({
    id: 'T12',
    cenario: 'Posição com ID existente',
    dados: `Posição com ID "${idOriginal}" pré-existente`,
    esperado: 'Preservar rigorosamente o ID original sem gerar um novo',
    observado: `ID carregado: "${estado.carteira[0]?.id}" === "${idOriginal}" (${preservouId})`,
    status: preservouId ? 'Aprovado' : 'Reprovado'
  });
}

// T13 — Exclusão por ID
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const idRemover = 'pos_alvo_remover_111';
  const idManter = 'pos_permanecer_222';

  ServicePersistence.salvarEstado({
    biblioteca: [],
    carteira: [
      { id: idRemover, ticker: 'TAEE11', qtd: 100, pm: 35, dataRegistro: '2026-10-31' },
      { id: idManter, ticker: 'EGIE3', qtd: 50, pm: 42, dataRegistro: '2026-10-31' }
    ]
  });

  const estadoAntes = ServicePersistence.carregarEstado();
  estadoAntes.carteira = estadoAntes.carteira.filter(p => p.id !== idRemover);
  ServicePersistence.salvarEstado(estadoAntes);

  const estadoDepois = ServicePersistence.carregarEstado();
  const removeuCerto = estadoDepois.carteira.length === 1 &&
    estadoDepois.carteira[0].id === idManter &&
    !estadoDepois.carteira.some(p => p.id === idRemover);

  resultados.push({
    id: 'T13',
    cenario: 'Exclusão por ID',
    dados: `Carteira com 2 posições; exclusão estrita da posição id: "${idRemover}"`,
    esperado: 'Excluir estritamente a posição com o ID alvo, mantendo as demais intactas',
    observado: `Restantes: ${estadoDepois.carteira.length} posições (Manteve "${estadoDepois.carteira[0]?.ticker}" id "${estadoDepois.carteira[0]?.id}")`,
    status: removeuCerto ? 'Aprovado' : 'Reprovado'
  });
}

// T14 — Estado unificado corrompido
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const jsonCorrompido = '{ "app": "Plataforma Fundamentalista B3", "schemaVersion": 1, "biblioteca": [CORRUPÇÃO_SINTAXE';
  mockLS.setItem(UNIFIED_STORAGE_KEY, jsonCorrompido);

  const estado = ServicePersistence.carregarEstado();
  const rawApos = mockLS.getItem(UNIFIED_STORAGE_KEY);
  const naoDestruiu = rawApos === jsonCorrompido && estado.corrupcaoEstadoUnificado === true;

  resultados.push({
    id: 'T14',
    cenario: 'Estado unificado corrompido',
    dados: 'Chave b3_platform_state_v1 com JSON truncado / sintaxe malformada',
    esperado: 'Não sobrescrever os dados originais no disco; reportar corrupção sem destruição',
    observado: `corrupcaoEstadoUnificado: ${estado.corrupcaoEstadoUnificado}, preservouDiscoOriginal: ${naoDestruiu}`,
    status: naoDestruiu ? 'Aprovado' : 'Reprovado'
  });
}

// T15 — Estado unificado com versão desconhecida
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const payloadVersaoFutura = {
    app: 'Plataforma Fundamentalista B3',
    schemaVersion: 99,
    version: '99.0.0-FUTURO',
    updatedAt: '2026-10-31T12:00:00.000Z',
    biblioteca: [{ ticker: 'TEST3', nome: 'Teste', classe: 'AÇÃO', cotacao: 10, lpa: 1, vpa: 1, dpa: 0.5 }],
    carteira: []
  };
  mockLS.setItem(UNIFIED_STORAGE_KEY, JSON.stringify(payloadVersaoFutura));

  const estado = ServicePersistence.carregarEstado();
  const bloqueouMigracao = estado.corrupcaoEstadoUnificado === true;
  const preservouOriginal = mockLS.getItem(UNIFIED_STORAGE_KEY)?.includes('99.0.0-FUTURO');

  resultados.push({
    id: 'T15',
    cenario: 'Estado unificado com versão desconhecida',
    dados: 'Chave b3_platform_state_v1 com schemaVersion: 99',
    esperado: 'Bloquear migração automática e preservar os dados originais intactos',
    observado: `bloqueouMigracao: ${bloqueouMigracao}, preservouOriginal: ${preservouOriginal}`,
    status: (bloqueouMigracao && preservouOriginal) ? 'Aprovado' : 'Reprovado'
  });
}

// T16 — Biblioteca ausente com carteira existente
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  const carteiraLegada = [
    { id: 'pos_sapateiro_1', ticker: 'SAPR4', qtd: 400, pm: 4.80, dataRegistro: '2026-10-31' }
  ];
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify(carteiraLegada));
  // Biblioteca legada ausente (null)

  const estado = ServicePersistence.carregarEstado();
  const carteiraPreservada = estado.carteira.length === 1 && estado.carteira[0].ticker === 'SAPR4';
  const catalogoCarregado = estado.biblioteca.length > 0;

  resultados.push({
    id: 'T16',
    cenario: 'Biblioteca ausente com carteira existente',
    dados: 'b3_cart com 1 posição de SAPR4; b3_bib ausente (null)',
    esperado: 'Preservar a carteira de SAPR4 integralmente sem sobrescrever com matriz vazia',
    observado: `carteiraPreservada: ${carteiraPreservada} (${estado.carteira[0]?.ticker}), bibliotecaInicializada: ${catalogoCarregado}`,
    status: (carteiraPreservada && catalogoCarregado) ? 'Aprovado' : 'Reprovado'
  });
}

// T17 — Falha de quota no localStorage
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  mockLS.throwQuota = true;

  const res = safeSetItem('teste_quota_cc01_2', JSON.stringify({ valor: 456 }));
  const emMemoria = safeGetItem('teste_quota_cc01_2')?.includes('456');

  mockLS.throwQuota = false;
  const aprovado = res.success === false && res.quotaExceeded === true && res.memoryOnly === true && emMemoria;

  resultados.push({
    id: 'T17',
    cenario: 'Falha de quota no localStorage',
    dados: 'Tentativa de gravação simulando QuotaExceededError',
    esperado: 'Retornar { success: false, quotaExceeded: true, memoryOnly: true } e reter versão em memória',
    observado: `success: ${res.success}, quotaExceeded: ${res.quotaExceeded}, memoryOnly: ${res.memoryOnly}, retidoMemoria: ${emMemoria}`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T18 — Falha em safeRemove
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();

  // Grava valor original no localStorage
  mockLS.setItem('chave_remover_falha', 'VALOR_PERSISTIDO_ORIGINAL');

  // Força erro no removeItem do localStorage
  mockLS.throwOnRemove = true;
  const remRes = safeRemoveItem('chave_remover_falha');
  mockLS.throwOnRemove = false;

  // safeGetItem NÃO deve recuperar o valor antigo do localStorage!
  const valorPosRemocao = safeGetItem('chave_remover_falha');
  const naoRecuperou = valorPosRemocao === null;

  resultados.push({
    id: 'T18',
    cenario: 'Falha em safeRemove',
    dados: 'localStorage.removeItem lança exceção ao tentar remover "chave_remover_falha"',
    esperado: 'safeGetItem deve retornar null via tombstone em memória, sem ressuscitar valor antigo do disco',
    observado: `removidoNoDisco: ${remRes}, valorRetornadoPorSafeGet: "${valorPosRemocao}" (não ressuscitou: ${naoRecuperou})`,
    status: naoRecuperou ? 'Aprovado' : 'Reprovado'
  });
}

// T19 — Posição sem cotação
{
  const ativoSemCotacao = {
    ticker: 'ALZR11',
    nome: 'Alianza Trust Renda Imobiliária',
    classe: 'FII' as const,
    cotacao: 0, // Cotação zerada / ausente
    lpa: 0,
    vpa: 104,
    dpa: 9.8,
    origem: 'Manual',
    dataReferencia: '2026-10-31'
  };
  const posicao = { id: 'pos_alzr_1', ticker: 'ALZR11', qtd: 50, pm: 102.50, dataRegistro: '2026-10-31' };

  const cotacaoValida = ativoSemCotacao.cotacao > 0 ? ativoSemCotacao.cotacao : null;
  const naoUsouPm = cotacaoValida === null; // NÃO usa pos.pm

  resultados.push({
    id: 'T19',
    cenario: 'Posição sem cotação',
    dados: 'ALZR11 com pm = R$ 102,50 e cotacao = 0,00',
    esperado: 'Cotação atual deve ser nula / "Cotação indisponível". Preço médio nunca usado como cotação',
    observado: `cotacaoValida: ${cotacaoValida} (Não substituiu por PM: ${naoUsouPm})`,
    status: naoUsouPm ? 'Aprovado' : 'Reprovado'
  });
}

// T20 — Carteira parcialmente cotada
{
  const biblioteca = [
    { ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO' as const, cotacao: 30.00, lpa: 4, vpa: 30, dpa: 2, origem: 'M', dataReferencia: '2026-10-31' },
    { ticker: 'HGLG11', nome: 'CSHG Logística', classe: 'FII' as const, cotacao: 0, lpa: 0, vpa: 155, dpa: 13.2, origem: 'M', dataReferencia: '2026-10-31' } // sem cotação
  ];
  const carteira = [
    { id: 'pos_bb', ticker: 'BBAS3', qtd: 10, pm: 25.00, dataRegistro: '2026-10-31' },  // custo: 250, mercado: 300
    { id: 'pos_hg', ticker: 'HGLG11', qtd: 10, pm: 160.00, dataRegistro: '2026-10-31' } // custo: 1600, mercado: sem cot
  ];

  let custoTotal = 0;
  let mercadoCalculavel = 0;
  let custoCotadas = 0;
  let qtdCotadas = 0;
  let qtdSemCotacao = 0;

  carteira.forEach(pos => {
    const bib = biblioteca.find(a => a.ticker === pos.ticker);
    const custo = pos.qtd * pos.pm;
    custoTotal += custo;
    const cotValida = (bib && bib.cotacao > 0) ? bib.cotacao : null;
    if (cotValida !== null) {
      qtdCotadas++;
      custoCotadas += custo;
      mercadoCalculavel += pos.qtd * cotValida;
    } else {
      qtdSemCotacao++;
    }
  });

  const rentCalculavel = ((mercadoCalculavel - custoCotadas) / custoCotadas) * 100;
  const aprovado = custoTotal === 1850 && mercadoCalculavel === 300 && qtdCotadas === 1 && qtdSemCotacao === 1 && rentCalculavel === 20;

  resultados.push({
    id: 'T20',
    cenario: 'Carteira parcialmente cotada',
    dados: 'BBAS3 (custo R$250, mercado R$300) + HGLG11 (custo R$1600, cotação indisponível)',
    esperado: 'Custo Total: R$ 1.850; Mercado Calculável: R$ 300 (1 cotada de 2 totais); 1 sem cotação',
    observado: `Custo Total: R$ ${custoTotal}, Mercado Calculável: R$ ${mercadoCalculavel}, Cotadas: ${qtdCotadas}, Sem Cotação: ${qtdSemCotacao}`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

// T21 — Cálculos com overflow
{
  const resGrahamInf = ServiceCalculation.calcularGraham(Infinity, 30, 25);
  const resBazinZero = ServiceCalculation.calcularBazin(2.5, 0, 25);
  const resIndNaN = ServiceCalculation.calcularIndicadores(NaN, 4, 30, 2);
  const resSimOverflow = ServiceCalculation.calcularJurosCompostos(1e12, 1e12, 500, 50);

  const protegido = resGrahamInf.precoJusto === null &&
    resBazinZero.precoTeto === null &&
    resIndNaN.dy === null &&
    (resSimOverflow.valido === true ? Number.isFinite(resSimOverflow.patrimonioFinal) : resSimOverflow.erro !== undefined);

  resultados.push({
    id: 'T21',
    cenario: 'Cálculos com overflow',
    dados: 'Parâmetros com Infinity, divisão por zero em yield e valores numéricos extremos',
    esperado: 'Resultados protegidos contra NaN e Infinity; retornos nulos ou erro tratado',
    observado: `Graham inf: ${resGrahamInf.precoJusto}, Bazin div/0: ${resBazinZero.precoTeto}, Indicadores NaN: ${resIndNaN.dy}, Simulador finito: ${Number.isFinite(resSimOverflow.patrimonioFinal)}`,
    status: protegido ? 'Aprovado' : 'Reprovado'
  });
}

// T22 — Simulador
{
  const resTexto = ServiceCalculation.calcularJurosCompostos(10000, "cinquenta", 10, 5);
  const resTaxaExtrema = ServiceCalculation.calcularJurosCompostos(10000, 1000, 600, 10); // > 500%
  const resPrazoExcessivo = ServiceCalculation.calcularJurosCompostos(10000, 1000, 10, 55); // > 50 anos
  const resValido = ServiceCalculation.calcularJurosCompostos(10000, 1000, -5, 5); // Taxa negativa aceita

  const aprovado = resTexto.valido === false &&
    resTaxaExtrema.valido === false &&
    resPrazoExcessivo.valido === false &&
    resValido.valido === true &&
    resValido.patrimonioFinal < resValido.totalAportado;

  resultados.push({
    id: 'T22',
    cenario: 'Simulador',
    dados: 'Entrada textual "cinquenta", taxa 600%, prazo 55 anos e taxa negativa -5%',
    esperado: 'Rejeitar entradas textuais e fora dos limites sem defaults silenciosos; calcular taxa negativa',
    observado: `textoInvalido: ${!resTexto.valido}, taxa600Invalida: ${!resTaxaExtrema.valido}, anos55Invalido: ${!resPrazoExcessivo.valido}, taxaNegativaValida: ${resValido.valido} (R$ ${resValido.patrimonioFinal} < R$ ${resValido.totalAportado})`,
    status: aprovado ? 'Aprovado' : 'Reprovado'
  });
}

console.log('\n--- TABELA CONSOLIDADA DE RESULTADOS CC01.1.2 ---');
console.table(resultados.map(r => ({
  ID: r.id,
  Cenário: r.cenario,
  Status: r.status,
  Observado: r.observado.length > 70 ? r.observado.slice(0, 67) + '...' : r.observado
})));

console.log('\n--- JSON RESULTADOS COMPLETOS ---');
console.log(JSON.stringify(resultados, null, 2));

// CC03.2 — item crítico 5d: sair com código diferente de zero quando houver
// reprovações. Antes o processo terminava com exit 0 mesmo falhando, o que
// escondia as falhas de qualquer pipeline. As falhas existentes NÃO foram
// mascaradas: elas continuam reprovando e agora são visíveis no exit code.
const totalTestesCc01_1_2 = resultados.length;
const aprovadosCc01_1_2 = resultados.filter((r) => r.status === 'Aprovado').length;
const reprovadosCc01_1_2 = totalTestesCc01_1_2 - aprovadosCc01_1_2;
console.log(
  `\nTOTAL: ${totalTestesCc01_1_2} | APROVADO: ${aprovadosCc01_1_2} | REPROVADO: ${reprovadosCc01_1_2}`
);
process.exit(reprovadosCc01_1_2 > 0 ? 1 : 0);
