/**
 * Regressão 12/12/2026 — botão "Confirmar e Atualizar Fichas Reconciliadas"
 * parecia morto: prévia sadia (965 reconciliados), clique sem nenhum sinal
 * visível, modal aberto, nada gravado.
 *
 * Causa raiz (reproduzida ao vivo e aqui): o estado serializado pós-confirmação
 * passava de 7,5 MB de JSON — `indicadores` derivados e verbosos persistidos
 * em 1.395 fichas e em cada snapshot do histórico, `dados` duplicando o
 * snapshot e chaves legadas "camada" duplicando a biblioteca. A gravação
 * estourava a quota do localStorage, o rollback restaurava tudo e o toast de
 * erro nascia atrás do modal (mesmo z-50, antes no DOM).
 *
 * Correção: forma persistida compacta (sem indicadores derivados, sem dados
 * duplicado, sem chaves camada) + erro visível dentro do modal e toast acima
 * dele + estado "Gravando fichas…" no clique.
 */
import * as fs from 'fs';
import * as path from 'path';

// localStorage com quota realista de navegador (Chrome/Edge ~10 MB em
// UTF-16 ≈ 5 milhões de caracteres somando todas as chaves da origem).
const QUOTA = 5_000_000;
const store: Record<string, string> = {};
const uso = () => Object.entries(store).reduce((s, [k, v]) => s + k.length + v.length, 0);
(globalThis as any).localStorage = {
  getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k: string, v: string) => {
    const novo = uso() - (store[k] ? k.length + store[k].length : 0) + k.length + String(v).length;
    if (novo > QUOTA) {
      const e: any = new Error('quota');
      e.name = 'QuotaExceededError';
      e.code = 22;
      throw e;
    }
    store[k] = String(v);
  },
  removeItem: (k: string) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach((k) => delete store[k]); }
};
(globalThis as any).window = { localStorage: (globalThis as any).localStorage, addEventListener: () => {} };

import { ServicePersistence, UNIFIED_STORAGE_KEY } from '../src/services/storage';
import { gerarFichaPadraoAtivo, calcularIndicadoresFicha } from '../src/services/calculation';

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}

function fichaImportada(a: any) {
  const f: any = gerarFichaPadraoAtivo(a);
  f.origem = 'DFP CVM 2025';
  f.dataReferencia = '2025-12-31';
  f.cotacao = 39.79;
  if (a.classe === 'AÇÃO') {
    f.dadosAcao = {
      cotacao: 39.79, lpa: 5.123456, vpa: 34.723456, dpa: 4.123456,
      lucroLiquido: 12345678901.23, receitaLiquida: 98765432109.87, ebitda: 23456789012.34,
      patrimonioLiquido: 456789012345.67, dividaLiquida: 123456789012.34,
      receitaAnterior: 87654321098.76, lucroAnterior: 10987654321.09,
      ativoTotal: 987654321098.76, ativoCirculante: 123456789012.34,
      passivoCirculante: 98765432109.87, caixaEquivalentes: 45678901234.56,
      dividaCurtoPrazo: 12345678901.23, dividaLongoPrazo: 98765432109.87,
      fluxoCaixaOperacional: 34567890123.45, capex: 12345678901.23,
      fluxoCaixaLivre: 22222222222.22, quantidadeAcoesCirculacao: 12345678901
    };
  } else if (a.classe === 'FII') {
    f.dadosFII = { modalidade: 'outros', outros: {
      valorPatrimonialCota: 165.023456, cotacao: 39.79, resultadoDistribuivel: 1234567.89,
      participacaoAtivos: '', descricao: 'Informe mensal CVM', patrimonioLiquido: 1234567890.12,
      cotasEmitidas: 12345678, rendimentoMensalCota: 0.85, dividendYieldMes: 0.0085, segmento: 'Logística'
    } };
  } else {
    f.dadosFIAGRO = { ...f.dadosFIAGRO, patrimonioLiquido: 987654321.09, vpa: 98.765432,
      cotacao: 39.79, resultadoDistribuivel: 1234567.89, distribuicaoPorCota: 0.92 };
  }
  f.indicadores = calcularIndicadoresFicha(f);
  return f;
}

function montarPayload(biblioteca: any[], n: number) {
  const reconciliados = biblioteca.slice(0, n);
  return {
    valido: true, formatoDetectado: 'JSON', totalLidos: n, atualizados: n, novos: 0,
    rejeitados: 0, conflitos: 0, duplicidades: [], errosLinhas: [],
    itensProcessados: reconciliados.map((a: any) => ({
      ticker: a.ticker, nome: a.nome, classe: a.classe, situacao: 'ATUALIZADO', acao: 'ATUALIZADO',
      cotacao: 39.79, lpa: 5.12, vpa: 34.72, dpa: 4.12, dyCalculado: 10, pvpCalculado: 1.1,
      plCalculado: 7, camposAtualizados: ['lpa', 'vpa'], fichaAtualizada: fichaImportada(a)
    })),
    bibliotecaAtualizada: reconciliados.map((a: any) => ({
      ...a, lpa: 5.12, vpa: 34.72, dpa: 4.12, origem: 'DFP CVM 2025', dataReferencia: '2025-12-31'
    })),
    fichasAtualizadas: Object.fromEntries(reconciliados.map((a: any) => [a.ticker, fichaImportada(a)])),
    loteInfo: { loteId: 'l1', timestamp: new Date().toISOString(), origem: 'CVM', dataReferencia: '2025-12-31', formato: 'JSON' }
  } as any;
}

// --- Escala real: catálogo 1.395 + cotações + confirmar 965 fichas ---
const estado = ServicePersistence.carregarEstado();
assert(estado.biblioteca.length === 1395, 'CQ1', `biblioteca completa semeada (${estado.biblioteca.length})`);
for (const a of estado.biblioteca) { a.cotacao = 39.79; a.origem = 'COTAHIST B3'; a.dataReferencia = '2026-12-11'; }
const resCot = ServicePersistence.salvarEstado({
  biblioteca: estado.biblioteca, carteira: [], fichasFinanceiras: estado.fichasFinanceiras,
  historicoFichas: [], lotesImportacao: []
});
assert(resCot.success === true, 'CQ2', `cotações gravam dentro da quota (uso ${uso()} chars)`);

const res = ServicePersistence.executarImportacaoLote(montarPayload(estado.biblioteca, 965), { permitirParcial: false });
assert(
  res.success === true && res.totalGravados === 965,
  'CQ3',
  `confirmar 965 fichas GRAVA dentro da quota de 5M chars (uso ${uso()}; antes estourava com >7,5 MB)`
);
const depois = ServicePersistence.carregarEstado();
const primeiro = depois.biblioteca[0];
assert(
  primeiro.lpa === 5.12 && (depois.historicoFichas?.length || 0) === 1930,
  'CQ4',
  `leitura de volta íntegra: ${primeiro.ticker} LPA=${primeiro.lpa}, histórico=${depois.historicoFichas?.length} snapshots`
);
const hist0 = depois.historicoFichas?.[0] as any;
assert(
  !!hist0?.dados && typeof hist0.dados === 'object',
  'CQ5',
  'histórico relido reconstrói `dados` a partir do snapshot (forma compacta não perde o campo)'
);
const bruto = store[UNIFIED_STORAGE_KEY] || '';
assert(
  !bruto.includes('"indicadores"') && !('b3_camada_bib' in store),
  'CQ6',
  'forma persistida sem indicadores derivados e sem chave legada duplicada'
);

// --- Quota estourada de verdade: erro explícito e dados anteriores intactos ---
store['enchimento'] = 'x'.repeat(Math.max(0, QUOTA - uso() - 1000));
const bibAntes = JSON.stringify(ServicePersistence.carregarEstado().biblioteca);
const resQuota = ServicePersistence.executarImportacaoLote(montarPayload(estado.biblioteca, 965), { permitirParcial: false });
const bibDepois = JSON.stringify(ServicePersistence.carregarEstado().biblioteca);
assert(
  resQuota.success === false && /quota|armazenamento/i.test(resQuota.error || '') && bibAntes === bibDepois,
  'CQ7',
  `quota estourada retorna erro explícito e biblioteca anterior intacta (${(resQuota.error || '').slice(0, 80)}…)`
);
delete store['enchimento'];

// --- Feedback visível no App (nunca atrás do modal / nunca silêncio) ---
const app = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
assert(app.includes('z-[100]'), 'CQ8', 'toast acima dos modais (z-[100] > z-50)');
assert(
  app.includes('erroConfirmacaoImportacao') && app.includes('Não foi possível confirmar — nada foi gravado'),
  'CQ9',
  'banner de erro dentro do modal de importação'
);
assert(
  app.includes('Gravando fichas…') && app.includes('falharVisivel'),
  'CQ10',
  'clique dá sinal imediato (Gravando…) e todo caminho de falha é visível'
);

console.log(`\n${ok} aprovados, ${falhas} reprovados`);
if (falhas > 0) process.exit(1);
