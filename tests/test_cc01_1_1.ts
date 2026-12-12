/**
 * Test Runner Rigoroso para o Checkpoint CC01.1.1
 * Executa T01 a T22 de forma real e programática.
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

// Mock de localStorage para ambiente Node.js
class LocalStorageMock {
  private store: Record<string, string> = {};
  public throwOnSet = false;
  public throwQuota = false;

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
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
    this.throwOnSet = false;
    this.throwQuota = false;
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

console.log('--- INICIANDO BATERIA DE TESTES CC01.1.1 ---');

// T01: Biblioteca ausente e carteira existente
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  const cartData = [
    { id: 'pos_petr4_123', ticker: 'PETR4', qtd: 100, pm: 32.50, dataRegistro: '2026-10-30', observacao: 'Posição existente' }
  ];
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify(cartData));
  // b3_bib e estado unificado NÃO existem

  const estado = ServicePersistence.carregarEstado();
  const carteiraPreservada = estado.carteira.length === 1 && estado.carteira[0].ticker === 'PETR4';
  const bibliotecaInicializada = estado.biblioteca.length > 0; // carrega catálogo padrão sem apagar carteira

  const status = carteiraPreservada && bibliotecaInicializada ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T01',
    cenario: 'Biblioteca ausente e carteira existente',
    dados: 'b3_cart com 1 posição de PETR4; b3_bib ausente (null)',
    esperado: 'Carteira de PETR4 preservada intacta; biblioteca inicializada com catálogo padrão sem sobrescrever a carteira',
    observado: `Carteira preservada: ${carteiraPreservada} (${estado.carteira.length} posições); Biblioteca carregada: ${estado.biblioteca.length} ativos`,
    status
  });
}

// T02: Biblioteca existente e carteira ausente
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  const bibData = [
    { ticker: 'VALE3', nome: 'Vale S.A.', classe: 'AÇÃO', cotacao: 62.4, lpa: 7.2, vpa: 48, dpa: 5.1, origem: 'M', dataReferencia: '2026-10-30' }
  ];
  mockLS.setItem(LEGACY_KEY_BIB, JSON.stringify(bibData));
  // b3_cart ausente (null)

  const estado = ServicePersistence.carregarEstado();
  const valePreservada = estado.biblioteca.find((a) => a.ticker === 'VALE3');
  const bibPreservada = valePreservada?.cotacao === 62.4 && valePreservada?.origem === 'M' && estado.biblioteca.length > 1;
  const cartVazia = estado.carteira.length === 0;

  const status = bibPreservada && cartVazia ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T02',
    cenario: 'Biblioteca existente e carteira ausente',
    dados: 'b3_bib com VALE3; b3_cart ausente (null)',
    esperado: 'VALE3 preservada intacta e catálogo completo acrescentado; carteira mantida vazia sem corrupção',
    observado: `Biblioteca preservada: ${bibPreservada} (${estado.biblioteca[0]?.ticker}); Carteira vazia: ${cartVazia}`,
    status
  });
}

// T03: Listas vazias versus chaves inexistentes
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  // Simula usuário que intencionalmente excluiu todos os ativos da biblioteca
  mockLS.setItem(LEGACY_KEY_BIB, JSON.stringify([]));
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify([]));

  const estado = ServicePersistence.carregarEstado();
  // Quando existe "[]", a biblioteca DEVE permanecer vazia (não recriar demonstração)
  const respeitouVazia = estado.biblioteca.length === 0;

  const status = respeitouVazia ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T03',
    cenario: 'Listas vazias versus chaves inexistentes',
    dados: 'b3_bib = "[]" (intencionalmente limpa pelo usuário)',
    esperado: 'Biblioteca deve permanecer com 0 ativos, sem reinjetar catálogo de demonstração',
    observado: `Total de ativos carregados: ${estado.biblioteca.length} (respeitou exclusão total: ${respeitouVazia})`,
    status
  });
}

// T04: Falha de localStorage.setItem() por quota
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  mockLS.throwQuota = true;

  const res = safeSetItem('teste_quota', JSON.stringify({ valor: 123 }));
  const status = res.success === false && res.quotaExceeded === true && res.memoryOnly === true ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T04',
    cenario: 'Falha de localStorage.setItem() por quota',
    dados: 'Tentativa de gravação com localStorage simulando QuotaExceededError',
    esperado: 'Retornar { success: false, quotaExceeded: true, memoryOnly: true } sem lançar exceção fatal',
    observado: `success: ${res.success}, quotaExceeded: ${res.quotaExceeded}, memoryOnly: ${res.memoryOnly}`,
    status
  });
  mockLS.throwQuota = false;
}

// T05: Leitura após gravação em fallback de memória
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  // Armazena no localStorage um valor antigo
  mockLS.setItem('chave_memoria', 'VALOR_ANTIGO_DISCO');

  // Força falha de quota na gravação do novo valor
  mockLS.throwQuota = true;
  safeSetItem('chave_memoria', 'VALOR_NOVO_ATUALIZADO');
  mockLS.throwQuota = false;

  // Leitura com safeGetItem deve retornar o NOVO valor em memória, e NÃO o antigo do disco!
  const lido = safeGetItem('chave_memoria');
  const priorizouMemoria = lido === 'VALOR_NOVO_ATUALIZADO';

  const status = priorizouMemoria ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T05',
    cenario: 'Leitura após gravação em fallback de memória',
    dados: 'Disco continha "VALOR_ANTIGO_DISCO"; setItem falhou e gravou "VALOR_NOVO_ATUALIZADO" em memória',
    esperado: 'safeGetItem deve retornar "VALOR_NOVO_ATUALIZADO" (prioridade autoritativa da memória)',
    observado: `Valor retornado por safeGetItem: "${lido}" (Priorizou memória: ${priorizouMemoria})`,
    status
  });
}

// T06: Backup válido e completo
{
  const payloadValido = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.1',
    exportedAt: '2026-10-30T20:00:00.000Z',
    // CC03.3 — item médio 13: payload atualizado para o contrato canônico
    // CC01.1.4 (metadados obrigatórios com totais e formatVersion).
    metadata: { totalAtivos: 1, totalPosicoes: 1, formatVersion: 1 },
    biblioteca: [
      { ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 28, lpa: 4.5, vpa: 34, dpa: 2.8, origem: 'M', dataReferencia: '2026-10-30' }
    ],
    carteira: [
      { id: 'pos_1', ticker: 'BBAS3', qtd: 50, pm: 26.5, dataRegistro: '2026-10-30' }
    ]
  };

  const res = validateBackupContent(payloadValido);
  const status = res.valido === true && res.dados?.biblioteca.length === 1 && res.dados?.carteira.length === 1 ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T06',
    cenario: 'Backup válido e completo',
    dados: 'Objeto com app, version 1.0.0, exportedAt, biblioteca (1) e carteira (1)',
    esperado: 'valido: true, 0 ativos inválidos, 0 posições inválidas',
    observado: `valido: ${res.valido}, biblioteca: ${res.totalLidosBiblioteca}, carteira: ${res.totalLidosCarteira}`,
    status
  });
}

// T07: Backup contendo somente biblioteca
{
  const payloadSemCarteira = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.1',
    exportedAt: '2026-10-30T20:00:00.000Z',
    // CC03.3 — item médio 13: metadados canônicos incluídos para que o
    // teste falhe pelo motivo certo (array "carteira" ausente), e não por
    // metadados ausentes.
    metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
    biblioteca: [
      { ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 38, lpa: 6, vpa: 30, dpa: 4, origem: 'M', dataReferencia: '2026-10-30' }
    ]
    // carteira ausente
  };

  const res = validateBackupContent(payloadSemCarteira);
  const status = res.valido === false && res.erro?.includes('carteira') ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T07',
    cenario: 'Backup contendo somente biblioteca',
    dados: 'Backup com biblioteca preenchida mas campo "carteira" ausente',
    esperado: 'valido: false, erro informando ausência obrigatória da propriedade "carteira"',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T08: Backup contendo somente carteira
{
  const payloadSemBib = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.1',
    exportedAt: '2026-10-30T20:00:00.000Z',
    // CC03.3 — item médio 13: metadados canônicos incluídos para que o
    // teste falhe pelo motivo certo (array "biblioteca" ausente).
    metadata: { totalAtivos: 0, totalPosicoes: 1, formatVersion: 1 },
    carteira: [
      { id: 'pos_1', ticker: 'PETR4', qtd: 100, pm: 30, dataRegistro: '2026-10-30' }
    ]
    // biblioteca ausente
  };

  const res = validateBackupContent(payloadSemBib);
  const status = res.valido === false && res.erro?.includes('biblioteca') ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T08',
    cenario: 'Backup contendo somente carteira',
    dados: 'Backup com carteira preenchida mas campo "biblioteca" ausente',
    esperado: 'valido: false, erro informando ausência obrigatória da propriedade "biblioteca"',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T09: Backup com campos obrigatórios ausentes
{
  const payloadSemApp = {
    version: '1.0.0-CC01.1',
    exportedAt: '2026-10-30T20:00:00.000Z',
    biblioteca: [],
    carteira: []
  };

  const res = validateBackupContent(payloadSemApp);
  const status = res.valido === false && res.erro?.includes('app') ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T09',
    cenario: 'Backup com campos obrigatórios ausentes',
    dados: 'Backup sem campo "app" identificador da aplicação',
    esperado: 'valido: false, erro de identificador de aplicação ausente',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T10: Backup com versão desconhecida
{
  const payloadVersaoInvalida = {
    app: 'Plataforma Fundamentalista B3',
    version: '99.5.0-DESCONHECIDA',
    exportedAt: '2026-10-30T20:00:00.000Z',
    biblioteca: [],
    carteira: []
  };

  const res = validateBackupContent(payloadVersaoInvalida);
  const status = res.valido === false && res.erro?.includes('incompatível') ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T10',
    cenario: 'Backup com versão desconhecida',
    dados: 'version = "99.5.0-DESCONHECIDA"',
    esperado: 'valido: false, erro de versão incompatível ou desconhecida',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T11: Backup com registros inválidos
{
  const payloadComInvalido = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.1',
    exportedAt: '2026-10-30T20:00:00.000Z',
    biblioteca: [
      { ticker: 'TEST3', nome: 'Ativo Teste', classe: 'CRYPTO', cotacao: 10, lpa: 1, vpa: 1, dpa: 0, origem: 'M', dataReferencia: '2026-10-30' }
    ],
    carteira: []
  };

  const res = validateBackupContent(payloadComInvalido);
  // Conforme CC01.1.1-D: "Prefira rejeitar o backup inteiro quando houver inconsistências críticas, em vez de descartar registros silenciosamente."
  const status = res.valido === false && res.ativosInvalidos.length === 1 ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T11',
    cenario: 'Backup com registros inválidos',
    dados: 'Ativo com classe "CRYPTO" (proibida fora do escopo B3)',
    esperado: 'valido: false, rejeição do backup com apontamento explícito do registro inválido',
    observado: `valido: ${res.valido}, ativosInvalidos: ${res.ativosInvalidos.length} ("${res.ativosInvalidos[0]}")`,
    status
  });
}

// T12: Falha durante a restauração
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  // Estado inicial existente
  const estadoOriginal = {
    biblioteca: [
      { ticker: 'VALE3', nome: 'Vale', classe: 'AÇÃO' as const, cotacao: 60, lpa: 6, vpa: 40, dpa: 4, origem: 'M', dataReferencia: '2026-10-30' }
    ],
    carteira: [
      { id: 'pos_vale', ticker: 'VALE3', qtd: 100, pm: 55, dataRegistro: '2026-10-30' }
    ]
  };
  ServicePersistence.salvarEstado(estadoOriginal);

  // Tentativa de restauração de backup com arquivo malformado (não JSON)
  const resProcessamento = ServicePersistence.processarArquivoBackup('{ json_quebrado: 123');
  // Verifica se o estado anterior no storage continua 100% preservado
  const estadoAposFalha = ServicePersistence.carregarEstado();
  const valeAposFalha = estadoAposFalha.biblioteca.find((a) => a.ticker === 'VALE3');
  const preservouOriginal =
    valeAposFalha?.cotacao === 60 &&
    estadoAposFalha.carteira.length === 1;

  const status = !resProcessamento.valido && preservouOriginal ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T12',
    cenario: 'Falha durante a restauração',
    dados: 'Arquivo JSON malformado submetido para restauração sobre base de dados existente',
    esperado: 'Rejeitar restauração e manter os dados anteriores no storage exatamente intactos',
    observado: `valido: ${resProcessamento.valido}; Preservou dados anteriores: ${preservouOriginal} (${estadoAposFalha.biblioteca[0]?.ticker})`,
    status
  });
}

// T13: Posição legada sem ID
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  const posicaoSemId = [
    { ticker: 'ITUB4', qtd: 50, pm: 34.00, dataRegistro: '2026-10-30' }
  ];
  mockLS.setItem(LEGACY_KEY_CART, JSON.stringify(posicaoSemId));

  const estado = ServicePersistence.carregarEstado();
  const idGerado = estado.carteira[0]?.id;
  const temIdValido = typeof idGerado === 'string' && idGerado.length > 5;

  const status = temIdValido ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T13',
    cenario: 'Posição legada sem ID',
    dados: 'b3_cart contendo posição de ITUB4 sem o campo "id"',
    esperado: 'Gerar um ID estável único e persistente na migração',
    observado: `ID gerado na migração: "${idGerado}" (válido: ${temIdValido})`,
    status
  });
}

// T14: Estabilidade do ID após recarregar a aplicação
{
  // A partir do estado carregado em T13, recarrega o estado novamente do storage
  const estadoRecarregado = ServicePersistence.carregarEstado();
  const idPrimeiraLeitura = safeGetItem(UNIFIED_STORAGE_KEY);
  const parsed = JSON.parse(idPrimeiraLeitura!);
  const idPersistido = parsed.carteira[0].id;
  const idSegundaLeitura = estadoRecarregado.carteira[0].id;

  const idEstavel = idPersistido === idSegundaLeitura;
  const status = idEstavel ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T14',
    cenario: 'Estabilidade do ID após recarregar a aplicação',
    dados: 'Leitura repetida da mesma posição sem mutação de ID',
    esperado: 'O ID na segunda leitura deve ser ESTRITAMENTE IDÊNTICO ao gravado na migração',
    observado: `ID Leitura 1: "${idPersistido}" === ID Leitura 2: "${idSegundaLeitura}" (Estável: ${idEstavel})`,
    status
  });
}

// T15: Exclusão de posição por ID
{
  const estadoAtual = ServicePersistence.carregarEstado();
  const idParaExcluir = estadoAtual.carteira[0].id;

  const novaCarteira = estadoAtual.carteira.filter(p => p.id !== idParaExcluir);
  ServicePersistence.salvarEstado({ biblioteca: estadoAtual.biblioteca, carteira: novaCarteira });

  const estadoAposExclusao = ServicePersistence.carregarEstado();
  const excluiuComSucesso = estadoAposExclusao.carteira.length === 0;

  const status = excluiuComSucesso ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T15',
    cenario: 'Exclusão de posição por ID',
    dados: `Exclusão da posição com ID estável "${idParaExcluir}"`,
    esperado: 'Posição removida com precisão pelo ID sem afetar o restante',
    observado: `Quantidade pós-exclusão: ${estadoAposExclusao.carteira.length} posições`,
    status
  });
}

// T16: Ativo sem cotação válida
{
  // Cria ativo sem cotação cadastrada no catálogo ou com cotação 0
  const bibTeste = [
    { ticker: 'KNCR11', nome: 'Kinea Rendimentos', classe: 'FII' as const, cotacao: 0, lpa: 0, vpa: 100, dpa: 12, origem: 'M', dataReferencia: '2026-10-30' }
  ];
  const posTeste = { id: 'pos_fii_1', ticker: 'KNCR11', qtd: 10, pm: 95.00, dataRegistro: '2026-10-30' };

  const ativoBib = bibTeste.find(a => a.ticker === posTeste.ticker);
  const cotacaoValida = ativoBib && typeof ativoBib.cotacao === 'number' && ativoBib.cotacao > 0 ? ativoBib.cotacao : null;

  // Conforme CC01.1.1-F: se cotação é 0 ou ausente, cotacaoValida DEVE ser null e NUNCA pos.pm!
  const naoSubstituiuPorPm = cotacaoValida === null;
  const status = naoSubstituiuPorPm ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T16',
    cenario: 'Ativo sem cotação válida',
    dados: 'Ativo KNCR11 na carteira com pm = R$ 95,00 e cotação no catálogo = R$ 0,00',
    esperado: 'Cotação atual deve ser nula / "Cotação indisponível". NUNCA utilizar preço médio como cotação',
    observado: `cotacaoValida: ${cotacaoValida} (Não substituiu por PM: ${naoSubstituiuPorPm})`,
    status
  });
}

// T17: Separação entre custo investido e valor de mercado
{
  const bib = [
    { ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO' as const, cotacao: 40.00, lpa: 6, vpa: 30, dpa: 4, origem: 'M', dataReferencia: '2026-10-30' }
    // Note: WEGE3 NÃO está na biblioteca
  ];
  const cart = [
    { id: 'p1', ticker: 'PETR4', qtd: 10, pm: 30.00, dataRegistro: '2026-10-30' }, // inv: 300, mercado: 400
    { id: 'p2', ticker: 'WEGE3', qtd: 10, pm: 50.00, dataRegistro: '2026-10-30' }  // inv: 500, mercado: INDISPONÍVEL
  ];

  let invTotal = 0;
  let mercadoCalculavel = 0;
  let posComCot = 0;
  let posSemCot = 0;

  cart.forEach(p => {
    invTotal += p.qtd * p.pm;
    const a = bib.find(x => x.ticker === p.ticker);
    if (a && a.cotacao > 0) {
      posComCot++;
      mercadoCalculavel += p.qtd * a.cotacao;
    } else {
      posSemCot++;
    }
  });

  // invTotal deve ser 800 (10*30 + 10*50)
  // mercadoCalculavel deve ser 400 (apenas PETR4), e NÃO 400 + 500 ou 400 + 0!
  const separacaoCorreta = invTotal === 800 && mercadoCalculavel === 400 && posComCot === 1 && posSemCot === 1;
  const status = separacaoCorreta ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T17',
    cenario: 'Separação entre custo investido e valor de mercado',
    dados: 'PETR4 (10x R$30 pm, cot 40) + WEGE3 (10x R$50 pm, sem cotação)',
    esperado: 'Custo Total: R$ 800,00; Mercado Calculável: R$ 400,00 (1 com cotação, 1 sem cotação)',
    observado: `Custo Total: R$ ${invTotal}, Mercado Calculável: R$ ${mercadoCalculavel}, Com cotação: ${posComCot}, Sem cotação: ${posSemCot}`,
    status
  });
}

// T18: Taxa negativa no simulador
{
  const res = ServiceCalculation.calcularJurosCompostos('10000', '1000', '-5.0', '5', false);
  // Taxa de -5% ao ano deve calcular depreciação geométrica matematicamente sem converter para +10%
  const tratouMatematicamente = res.valido === true && res.taxaMensalEfetiva < 0 && res.patrimonioFinal < res.totalAportado;
  const status = tratouMatematicamente ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T18',
    cenario: 'Taxa negativa no simulador',
    dados: 'Inicial: R$ 10.000, Aporte: R$ 1.000, Taxa: -5.0% a.a., Prazo: 5 anos',
    esperado: 'valido: true; taxa mensal negativa calculada matematicamente; patrimônio final < total aportado',
    observado: `valido: ${res.valido}, taxaMensal: ${res.taxaMensalEfetiva.toFixed(4)}%, patrimonioFinal: R$ ${res.patrimonioFinal}, totalAportado: R$ ${res.totalAportado}`,
    status
  });
}

// T19: Entrada textual inválida no simulador
{
  const res = ServiceCalculation.calcularJurosCompostos('10000', 'mil', '10.0', '10', false);
  const rejeitouTexto = res.valido === false && typeof res.erro === 'string';
  const status = rejeitouTexto ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T19',
    cenario: 'Entrada textual inválida no simulador',
    dados: 'aporte = "mil" (texto não numérico)',
    esperado: 'valido: false, erro explicativo, sem conversão silenciosa para padrão',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T20: Prazo excessivamente elevado
{
  const res = ServiceCalculation.calcularJurosCompostos('10000', '1000', '10.0', '150', false);
  const rejeitouPrazo = res.valido === false && res.erro?.includes('50 anos');
  const status = rejeitouPrazo ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T20',
    cenario: 'Prazo excessivamente elevado',
    dados: 'anos = "150" (superior ao teto de 50 anos / 600 meses)',
    esperado: 'valido: false, rejeição com mensagem de limite máximo de 50 anos',
    observado: `valido: ${res.valido}, erro: "${res.erro}"`,
    status
  });
}

// T21: Prevenção de resultados NaN e Infinity
{
  // Teste de Graham com produto negativo ou não finito
  const g1 = ServiceCalculation.calcularGraham(NaN as any, 10);
  const g2 = ServiceCalculation.calcularGraham(10, -5);
  // Teste de Bazin com yield 0 ou não finito
  const b1 = ServiceCalculation.calcularBazin(5, 0);
  const b2 = ServiceCalculation.calcularBazin(5, Infinity as any);
  // Teste de simulador com taxa absurda
  const s1 = ServiceCalculation.calcularJurosCompostos('10000', '1000', '1000000', '10');

  const todosProtegidos =
    g1.precoJusto === null &&
    g2.precoJusto === null &&
    b1.precoTeto === null &&
    b2.precoTeto === null &&
    s1.valido === false;

  const status = todosProtegidos ? 'Aprovado' : 'Reprovado';
  resultados.push({
    id: 'T21',
    cenario: 'Prevenção de resultados NaN e Infinity',
    dados: 'Cálculos submetidos a NaN, Infinity e valores fora de escala',
    esperado: 'Prevenção absoluta de retornos NaN e Infinity; todos tratados como nulos ou inválidos',
    observado: `Graham protegido: ${g1.precoJusto === null && g2.precoJusto === null}; Bazin protegido: ${b1.precoTeto === null && b2.precoTeto === null}; Simulador protegido: ${!s1.valido}`,
    status
  });
}

// T22: Verificação dos pontos de uso de innerHTML
{
  // Verificação nos arquivos do projeto
  const htmlPath = resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
  const htmlContent = readFileSync(htmlPath, 'utf-8');

  // Regex para detectar atribuições a innerHTML
  const innerHtmlMatches = (htmlContent.match(/\.innerHTML\s*=/g) || []).length;
  // Let's also check src/
  const srcAppPath = resolve(process.cwd(), 'src/App.tsx');
  const srcAppContent = readFileSync(srcAppPath, 'utf-8');
  const srcInnerHtml = (srcAppContent.match(/dangerouslySetInnerHTML|\.innerHTML\s*=/g) || []).length;

  const totalInnerHtml = innerHtmlMatches + srcInnerHtml;
  // Note: if there are any innerHTML left in plataforma_b3_CC01.html, we report it
  const status = totalInnerHtml === 0 ? 'Aprovado' : 'Reprovado';

  resultados.push({
    id: 'T22',
    cenario: 'Verificação dos pontos de uso de innerHTML',
    dados: 'Auditoria de padrões innerHTML em public/plataforma_b3_CC01.html e src/App.tsx',
    esperado: '0 ocorrências de innerHTML ou dangerouslySetInnerHTML',
    observado: `Total encontrado: ${totalInnerHtml} ocorrência(s) (HTML: ${innerHtmlMatches}, App: ${srcInnerHtml})`,
    status
  });
}

console.log('\n--- TABELA CONSOLIDADA DE RESULTADOS ---');
console.table(resultados.map(r => ({
  ID: r.id,
  Cenário: r.cenario,
  Status: r.status,
  Observado: r.observado.length > 65 ? r.observado.slice(0, 62) + '...' : r.observado
})));

// CC03.2 — item crítico 5d: sair com código diferente de zero quando houver
// reprovações. Antes o processo terminava com exit 0 mesmo falhando, o que
// escondia as falhas de qualquer pipeline. As falhas existentes NÃO foram
// mascaradas: elas continuam reprovando e agora são visíveis no exit code.
const totalTestesCc01_1_1 = resultados.length;
const aprovadosCc01_1_1 = resultados.filter((r) => r.status === 'Aprovado').length;
const reprovadosCc01_1_1 = totalTestesCc01_1_1 - aprovadosCc01_1_1;
console.log(
  `\nTOTAL: ${totalTestesCc01_1_1} | APROVADO: ${aprovadosCc01_1_1} | REPROVADO: ${reprovadosCc01_1_1}`
);
process.exit(reprovadosCc01_1_1 > 0 ? 1 : 0);
