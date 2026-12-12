import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { ServiceCalculation, ValuationResult } from '../src/services/calculation';
import { ServiceValidation } from '../src/services/validation';
import { ServicePersistence, UNIFIED_STORAGE_KEY, LEGACY_KEY_BIB } from '../src/services/storage';
import { AtivoFundamentalista, DadosFII, FichaFinanceiraCompleta } from '../src/types';

type TestStatus = 'APROVADO' | 'REPROVADO' | 'NÃO EXECUTADO' | 'BLOQUEADO';

interface TestResult {
  id: string;
  nome: string;
  status: TestStatus;
  evidencia: string;
}

const results: TestResult[] = [];

function runTest(id: string, nome: string, fn: () => string) {
  try {
    const evidencia = fn();
    results.push({ id, nome, status: 'APROVADO', evidencia });
  } catch (err: any) {
    results.push({
      id,
      nome,
      status: 'REPROVADO',
      evidencia: err?.message || String(err)
    });
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Falha na asserção: ${message}`);
  }
}

// Configurar localStorage global para testes de persistência / migração / backup no Node
const nodeStore: Record<string, string> = {};
const mockNodeLocalStorage = {
  getItem(k: string) { return Object.prototype.hasOwnProperty.call(nodeStore, k) ? nodeStore[k] : null; },
  setItem(k: string, v: string) { nodeStore[k] = String(v); },
  removeItem(k: string) { delete nodeStore[k]; },
  clear() { Object.keys(nodeStore).forEach(k => delete nodeStore[k]); }
};
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockNodeLocalStorage;
(globalThis as any).window.localStorage = mockNodeLocalStorage;

const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
const txtPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.txt');
const htmlContent = fs.readFileSync(htmlPath, 'utf-8');
const txtContent = fs.readFileSync(txtPath, 'utf-8');

function createHtmlSandbox() {
  const scriptMatches = [...htmlContent.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const mainScript = scriptMatches[scriptMatches.length - 1][1];

  const elements: Record<string, any> = {};
  const getEl = (id: string) => {
    if (!elements[id]) {
      elements[id] = {
        id,
        value: id === 'val-yield' ? '6.0' : '',
        innerText: '',
        innerHTML: '',
        textContent: '',
        className: '',
        disabled: false,
        style: {},
        children: [] as any[],
        replaceChildren() { this.children = []; },
        appendChild(child: any) { this.children.push(child); },
        classList: {
          classes: new Set<string>(),
          add(...cls: string[]) { cls.forEach(c => this.classes.add(c)); },
          remove(...cls: string[]) { cls.forEach(c => this.classes.delete(c)); },
          contains(c: string) { return this.classes.has(c); }
        },
        addEventListener() {}
      };
    }
    return elements[id];
  };

  const sandbox: any = {
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Date,
    JSON,
    RegExp,
    Error,
    parseFloat,
    parseInt,
    isNaN,
    isFinite,
    Infinity,
    NaN,
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    localStorage: {
      store: {} as Record<string, string>,
      getItem(k: string) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
      setItem(k: string, v: string) { this.store[k] = String(v); },
      removeItem(k: string) { delete this.store[k]; }
    },
    document: {
      getElementById: getEl,
      querySelectorAll: () => [],
      createElement: (tag: string) => ({
        tag,
        value: '',
        innerText: '',
        innerHTML: '',
        textContent: '',
        className: '',
        style: {},
        setAttribute() {},
        appendChild() {}
      }),
      body: { appendChild() {}, removeChild() {} },
      addEventListener() {}
    },
    addEventListener() {},
    window: {},
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    Blob: class {}
  };
  sandbox.window = sandbox;

  const instrumentedScript = `
    ${mainScript}
    this.__exports = {
      ServiceCalculation,
      ServiceValidation,
      ServicePersistence,
      UIController,
      catalogoPadraoB3
    };
  `;

  vm.createContext(sandbox);
  vm.runInContext(instrumentedScript, sandbox);
  return { exports: sandbox.__exports, elements, storage: sandbox.localStorage };
}

const { exports: htmlApp, elements: htmlElements } = createHtmlSandbox();

// ============================================================================
// EXECUÇÃO DOS 36 CENÁRIOS OBRIGATÓRIOS (T01 A T36)
// ============================================================================

// 1. Graham com LPA e VPA positivos
runTest('T01', 'Graham com LPA e VPA positivos', () => {
  const res = ServiceCalculation.calcularGraham(4.5, 34.0, 27.5);
  const esperado = Math.sqrt(22.5 * 4.5 * 34.0); // 58.6728216...
  assert(res.precoJusto !== null && Math.abs(res.precoJusto - esperado) < 1e-6, `Valor esperado ~58.67, obtido ${res.precoJusto}`);
  assert(res.estimativaGraham === res.precoJusto, 'estimativaGraham deve coincidir com precoJusto');
  assert(res.rotuloMetodologico === 'Estimativa pelo Graham Number', `Rótulo inesperado: ${res.rotuloMetodologico}`);
  assert(res.fatorExplicacao.includes('22,5') && res.fatorExplicacao.includes('P/L 15') && res.fatorExplicacao.includes('P/VP 1,5'), 'Deve explicar o fator 22,5 (P/L 15 × P/VP 1,5)');
  assert(res.margemSeguranca !== null && res.margemSeguranca > 0 && res.classificacaoMargem === 'positiva', 'Margem deve ser positiva');
  return `${res.rotuloMetodologico} = R$ ${res.precoJusto!.toFixed(2)} | Margem: ${res.descricaoMargem}`;
});

// 2. Graham com LPA zero
runTest('T02', 'Graham com LPA zero', () => {
  const res = ServiceCalculation.calcularGraham(0, 34.0, 27.5);
  assert(res.precoJusto === null && res.estimativaGraham === null, 'Graham não deve calcular com LPA = 0');
  assert(res.classificacaoMargem === 'inaplicavel', 'Margem deve ser inaplicável');
  assert(Boolean(res.motivo && res.motivo.includes('LPA igual a zero')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado com segurança: "${res.motivo}"`;
});

// 3. Graham com LPA negativo
runTest('T03', 'Graham com LPA negativo', () => {
  const res = ServiceCalculation.calcularGraham(-2.4, 34.0, 27.5);
  assert(res.precoJusto === null && res.estimativaGraham === null, 'Graham não deve calcular com LPA < 0');
  assert(Boolean(res.motivo && res.motivo.includes('LPA negativo')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado com segurança: "${res.motivo}"`;
});

// 4. Graham com VPA zero
runTest('T04', 'Graham com VPA zero', () => {
  const res = ServiceCalculation.calcularGraham(4.5, 0, 27.5);
  assert(res.precoJusto === null && res.estimativaGraham === null, 'Graham não deve calcular com VPA = 0');
  assert(Boolean(res.motivo && res.motivo.includes('VPA igual a zero')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado com segurança: "${res.motivo}"`;
});

// 5. Graham com VPA negativo
runTest('T05', 'Graham com VPA negativo', () => {
  const res = ServiceCalculation.calcularGraham(4.5, -12.0, 27.5);
  assert(res.precoJusto === null && res.estimativaGraham === null, 'Graham não deve calcular com VPA < 0');
  assert(Boolean(res.motivo && res.motivo.includes('VPA negativo')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado com segurança: "${res.motivo}"`;
});

// 6. Graham com valores extremos e resultado não finito
runTest('T06', 'Graham com valores extremos e resultado não finito', () => {
  const resOverflow = ServiceCalculation.calcularGraham(1e155, 1e155, 27.5);
  const resInf = ServiceCalculation.calcularGraham(Infinity, 34.0, 27.5);
  assert(resOverflow.precoJusto === null && Boolean(resOverflow.motivo?.includes('overflow')), `Overflow deve ser bloqueado: ${resOverflow.motivo}`);
  assert(resInf.precoJusto === null && Boolean(resInf.motivo?.includes('inválido ou não finito')), `Infinity deve ser bloqueado: ${resInf.motivo}`);
  return `Overflow (1e155×1e155 -> "${resOverflow.motivo}") e Infinity ("${resInf.motivo}") bloqueados.`;
});

// 7. Bazin com DPA positivo e yield válido
runTest('T07', 'Bazin com DPA positivo e yield válido', () => {
  const res = ServiceCalculation.calcularBazin(2.8, 6.0, 27.5);
  const esperado = 2.8 / 0.06; // 46.666666...
  assert(res.precoTeto !== null && Math.abs(res.precoTeto - esperado) < 1e-6, `Esperado ~46.67, obtido ${res.precoTeto}`);
  assert(res.yieldStatus === 'VALIDO' && res.dpaStatus === 'VALIDO', 'Status de DPA e Yield devem ser VALIDO');
  assert(res.premissaYield === 6.0 && res.premissaYieldTexto === 'Premissa de Yield Alvo: 6.00% a.a.', `Premissa incorreta: ${res.premissaYieldTexto}`);
  assert(res.margemSeguranca !== null && res.margemSeguranca > 0, 'Margem deve ser positiva');
  return `Preço Teto Bazin = R$ ${res.precoTeto!.toFixed(2)} | ${res.premissaYieldTexto} | Margem: ${res.descricaoMargem}`;
});

// 8. Bazin com yield vazio (sem fallback silencioso para 6%)
runTest('T08', 'Bazin com yield vazio', () => {
  const resVazio = ServiceCalculation.calcularBazin(2.8, '', 27.5);
  const resNull = ServiceCalculation.calcularBazin(2.8, null, 27.5);
  const resUndef = ServiceCalculation.calcularBazin(2.8, undefined, 27.5);
  assert(resVazio.precoTeto === null && resVazio.yieldStatus === 'VAZIO', 'Yield "" não pode usar fallback 6%');
  assert(resNull.precoTeto === null && resNull.yieldStatus === 'VAZIO', 'Yield null não pode usar fallback 6%');
  assert(resUndef.precoTeto === null && resUndef.yieldStatus === 'VAZIO', 'Yield undefined não pode usar fallback 6%');
  assert(Boolean(resVazio.motivo && resVazio.motivo.includes('campo vazio')), `Mensagem inesperada: ${resVazio.motivo}`);
  return `Sem fallback silencioso para 6% (yieldStatus=${resVazio.yieldStatus}): "${resVazio.motivo}"`;
});

// 9. Bazin com yield zero
runTest('T09', 'Bazin com yield zero', () => {
  const resNum = ServiceCalculation.calcularBazin(2.8, 0, 27.5);
  const resStr = ServiceCalculation.calcularBazin(2.8, '0', 27.5);
  assert(resNum.precoTeto === null && resNum.yieldStatus === 'ZERO', 'Yield 0 deve retornar yieldStatus=ZERO e precoTeto=null');
  assert(resStr.precoTeto === null && resStr.yieldStatus === 'ZERO', 'Yield "0" deve retornar yieldStatus=ZERO e precoTeto=null');
  assert(Boolean(resNum.motivo && resNum.motivo.includes('igual a zero')), `Mensagem inesperada: ${resNum.motivo}`);
  return `Yield zero diferenciado de vazio (yieldStatus=${resNum.yieldStatus}): "${resNum.motivo}"`;
});

// 10. Bazin com yield inválido
runTest('T10', 'Bazin com yield inválido', () => {
  const resNeg = ServiceCalculation.calcularBazin(2.8, -5, 27.5);
  const resTexto = ServiceCalculation.calcularBazin(2.8, 'abc', 27.5);
  assert(resNeg.precoTeto === null && resNeg.yieldStatus === 'INVALIDO', 'Yield negativo deve ser INVALIDO');
  assert(resTexto.precoTeto === null && resTexto.yieldStatus === 'INVALIDO', 'Yield textual inválido deve ser INVALIDO');
  assert(Boolean(resTexto.motivo && resTexto.motivo.includes('Yield alvo inválido')), `Mensagem inesperada: ${resTexto.motivo}`);
  return `Yield negativo e não numérico rejeitados (yieldStatus=${resTexto.yieldStatus}): "${resTexto.motivo}"`;
});

// 11. Bazin com DPA zero
runTest('T11', 'Bazin com DPA zero', () => {
  const res = ServiceCalculation.calcularBazin(0, 6.0, 27.5);
  assert(res.precoTeto === null && res.dpaStatus === 'ZERO', 'DPA=0 deve ser inaplicável no Bazin');
  assert(Boolean(res.motivo && res.motivo.includes('DPA = 0')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado (dpaStatus=${res.dpaStatus}): "${res.motivo}"`;
});

// 12. Bazin com DPA negativo
runTest('T12', 'Bazin com DPA negativo', () => {
  const res = ServiceCalculation.calcularBazin(-1.2, 6.0, 27.5);
  assert(res.precoTeto === null && res.dpaStatus === 'NEGATIVO', 'DPA < 0 deve ser inaplicável no Bazin');
  assert(Boolean(res.motivo && res.motivo.includes('DPA negativo')), `Motivo inesperado: ${res.motivo}`);
  return `Rejeitado (dpaStatus=${res.dpaStatus}): "${res.motivo}"`;
});

// 13. P/L com lucro positivo
runTest('T13', 'P/L com lucro positivo', () => {
  const ind = ServiceCalculation.calcularIndicadores(30.0, 5.0, 20.0, 2.0);
  assert(ind.pl === 6.0 && ind.plStatus === 'CALCULADO', `P/L esperado 6.0, obtido ${ind.pl}`);
  assert(ind.plTexto === '6.00x', `Texto esperado '6.00x', obtido '${ind.plTexto}'`);
  return `P/L calculado = ${ind.plTexto} (status: ${ind.plStatus})`;
});

// 14. P/L com prejuízo
runTest('T14', 'P/L com prejuízo', () => {
  const ind = ServiceCalculation.calcularIndicadores(30.0, -2.5, 20.0, 2.0);
  assert(ind.pl === null && ind.plStatus === 'PREJUIZO', 'Não deve exibir múltiplo P/L negativo');
  assert(ind.plTexto === 'N/M — prejuízo', `Texto obrigatório 'N/M — prejuízo', obtido '${ind.plTexto}'`);
  return `Exibição exata confirmada: "${ind.plTexto}"`;
});

// 15. P/L com lucro zero
runTest('T15', 'P/L com lucro zero', () => {
  const indZero = ServiceCalculation.calcularIndicadores(30.0, 0, 20.0, 2.0);
  const indAusente = ServiceCalculation.calcularIndicadores(30.0, '', 20.0, 2.0);
  assert(indZero.pl === null && indZero.plStatus === 'LUCRO_ZERO_OU_INDISPONIVEL', 'LPA=0 deve retornar pl=null');
  assert(indZero.plTexto === 'N/M — lucro zero ou dado indisponível', `Texto inesperado: ${indZero.plTexto}`);
  assert(indAusente.plTexto === 'N/M — lucro zero ou dado indisponível', `Texto inesperado p/ ausente: ${indAusente.plTexto}`);
  return `Exibição exata confirmada: "${indZero.plTexto}"`;
});

// 16. P/VP com patrimônio positivo
runTest('T16', 'P/VP com patrimônio positivo', () => {
  const ind = ServiceCalculation.calcularIndicadores(30.0, 5.0, 20.0, 2.0);
  assert(ind.pvp === 1.5 && ind.pvpStatus === 'CALCULADO', `P/VP esperado 1.5, obtido ${ind.pvp}`);
  assert(ind.pvpTexto === '1.50x', `Texto esperado '1.50x', obtido '${ind.pvpTexto}'`);
  return `P/VP calculado = ${ind.pvpTexto} (status: ${ind.pvpStatus})`;
});

// 17. P/VP com patrimônio negativo
runTest('T17', 'P/VP com patrimônio negativo', () => {
  const ind = ServiceCalculation.calcularIndicadores(30.0, 5.0, -8.0, 2.0);
  assert(ind.pvp === null && ind.pvpStatus === 'PATRIMONIO_NEGATIVO', 'Não deve exibir P/VP negativo');
  assert(ind.pvpTexto === 'N/M — patrimônio líquido negativo', `Texto obrigatório 'N/M — patrimônio líquido negativo', obtido '${ind.pvpTexto}'`);
  return `Exibição exata confirmada: "${ind.pvpTexto}"`;
});

// 18. P/VP com patrimônio zero
runTest('T18', 'P/VP com patrimônio zero', () => {
  const indZero = ServiceCalculation.calcularIndicadores(30.0, 5.0, 0, 2.0);
  const indAusente = ServiceCalculation.calcularIndicadores(30.0, 5.0, '', 2.0);
  assert(indZero.pvp === null && indZero.pvpStatus === 'PATRIMONIO_ZERO_OU_INDISPONIVEL', 'VPA=0 deve retornar pvp=null');
  assert(indZero.pvpTexto === 'N/M — patrimônio líquido zero ou dado indisponível', `Texto inesperado: ${indZero.pvpTexto}`);
  assert(indAusente.pvpTexto === 'N/M — patrimônio líquido zero ou dado indisponível', `Texto inesperado p/ ausente: ${indAusente.pvpTexto}`);
  return `Exibição exata confirmada: "${indZero.pvpTexto}"`;
});

// 19. DY com DPA positivo
runTest('T19', 'DY com DPA positivo', () => {
  const ind = ServiceCalculation.calcularIndicadores(40.0, 5.0, 20.0, 3.0);
  assert(ind.dy === 7.5 && ind.dyStatus === 'CALCULADO', `DY esperado 7.5%, obtido ${ind.dy}`);
  assert(ind.dyTexto === '7.50%', `Texto esperado '7.50%', obtido '${ind.dyTexto}'`);
  return `DY calculado = ${ind.dyTexto} (status: ${ind.dyStatus})`;
});

// 20. DY sem proventos (diferenciando de dado ausente)
runTest('T20', 'DY sem proventos', () => {
  const indZero = ServiceCalculation.calcularIndicadores(40.0, 5.0, 20.0, 0);
  const indAusente = ServiceCalculation.calcularIndicadores(40.0, 5.0, 20.0, '');
  assert(indZero.dy === null && indZero.dyStatus === 'SEM_PROVENTOS', 'DPA=0 deve ter status SEM_PROVENTOS');
  assert(indZero.dyTexto === 'Sem proventos (DPA ≤ 0)', `Texto esperado 'Sem proventos (DPA ≤ 0)', obtido '${indZero.dyTexto}'`);
  assert(indAusente.dy === null && indAusente.dyStatus === 'DADO_INDISPONIVEL', 'DPA vazio deve ter status DADO_INDISPONIVEL');
  assert(indAusente.dyTexto === 'Dados insuficientes — DPA ausente', `Texto esperado 'Dados insuficientes — DPA ausente', obtido '${indAusente.dyTexto}'`);
  return `Distinção confirmada: DPA=0 -> "${indZero.dyTexto}" | DPA vazio -> "${indAusente.dyTexto}"`;
});

// 21. Margem de segurança positiva, zero e negativa
runTest('T21', 'Margem de segurança positiva, zero e negativa', () => {
  const mPos = ServiceCalculation.calcularMargemSeguranca(100, 80); // +20%
  const mZero = ServiceCalculation.calcularMargemSeguranca(100, 100); // 0%
  const mNeg = ServiceCalculation.calcularMargemSeguranca(100, 125); // -25%
  assert(mPos.margem === 20 && mPos.classificacao === 'positiva' && mPos.descricao.includes('cotação abaixo da estimativa'), `Positiva incorreta: ${JSON.stringify(mPos)}`);
  assert(mZero.margem === 0 && mZero.classificacao === 'zero' && mZero.descricao.includes('cotação igual à estimativa'), `Zero incorreta: ${JSON.stringify(mZero)}`);
  assert(mNeg.margem === -25 && mNeg.classificacao === 'negativa' && mNeg.descricao.includes('cotação acima da estimativa'), `Negativa incorreta: ${JSON.stringify(mNeg)}`);
  return `Positiva: ${mPos.descricao} | Zero: ${mZero.descricao} | Negativa: ${mNeg.descricao}`;
});

// 22. Diagnóstico somente Graham
runTest('T22', 'Diagnóstico somente Graham', () => {
  const av = ServiceCalculation.avaliarValuation(27.5, 4.5, 34.0, 0, 6.0);
  assert(av.diagnostico.cenario === 'SOMENTE_GRAHAM', `Esperado SOMENTE_GRAHAM, obtido ${av.diagnostico.cenario}`);
  assert(av.graham !== null && av.bazin === null, 'Graham calculado e Bazin null');
  assert(av.diagnostico.mensagem.includes('Somente o modelo de Graham é aplicável'), `Mensagem inesperada: ${av.diagnostico.mensagem}`);
  return `Cenário: ${av.diagnostico.cenario} — "${av.diagnostico.mensagem.slice(0, 110)}..."`;
});

// 23. Diagnóstico somente Bazin
runTest('T23', 'Diagnóstico somente Bazin', () => {
  const av = ServiceCalculation.avaliarValuation(27.5, -1.8, 34.0, 2.8, 6.0);
  assert(av.diagnostico.cenario === 'SOMENTE_BAZIN', `Esperado SOMENTE_BAZIN, obtido ${av.diagnostico.cenario}`);
  assert(av.graham === null && av.bazin !== null, 'Graham null e Bazin calculado');
  assert(av.diagnostico.mensagem.includes('Somente o modelo de Bazin é aplicável'), `Mensagem inesperada: ${av.diagnostico.mensagem}`);
  return `Cenário: ${av.diagnostico.cenario} — "${av.diagnostico.mensagem.slice(0, 110)}..."`;
});

// 24. Diagnóstico com ambos aplicáveis
runTest('T24', 'Diagnóstico com ambos aplicáveis', () => {
  const av = ServiceCalculation.avaliarValuation(27.5, 4.5, 34.0, 2.8, 6.0);
  assert(av.diagnostico.cenario === 'AMBOS_APLICAVEIS', `Esperado AMBOS_APLICAVEIS, obtido ${av.diagnostico.cenario}`);
  assert(av.graham !== null && av.bazin !== null, 'Ambos devem estar calculados');
  assert(av.diagnostico.mensagem.includes('não há diagnóstico positivo automático'), 'Deve afirmar ausência de diagnóstico positivo automático');
  assert(av.diagnostico.mensagem.includes('não configuram recomendação de compra ou venda'), 'Deve afirmar que não configura recomendação de compra ou venda');
  return `Cenário: ${av.diagnostico.cenario} — Linguagem informativa e isenta de recomendação verificada.`;
});

// 25. Diagnóstico com nenhum aplicável
runTest('T25', 'Diagnóstico com nenhum aplicável', () => {
  const av = ServiceCalculation.avaliarValuation(27.5, -2.0, -5.0, 0, 6.0);
  assert(av.diagnostico.cenario === 'NENHUM_APLICAVEL', `Esperado NENHUM_APLICAVEL, obtido ${av.diagnostico.cenario}`);
  assert(av.graham === null && av.bazin === null, 'Ambos devem ser null');
  assert(av.diagnostico.mensagem.includes('Nenhum dos métodos pôde ser calculado'), `Mensagem inesperada: ${av.diagnostico.mensagem}`);
  return `Cenário: ${av.diagnostico.cenario} — "${av.diagnostico.mensagem.slice(0, 110)}..."`;
});

// 26. Rejeição de FIIs e FIAGROs na seleção do Valuation
runTest('T26', 'Rejeição de FIIs e FIAGROs na seleção do Valuation', () => {
  const bibliotecaMista: AtivoFundamentalista[] = [
    ...htmlApp.catalogoPadraoB3,
    { ticker: 'HGLG11', nome: 'CSHG Logística FII', classe: 'FII', cotacao: 160.5, lpa: 0, vpa: 155.0, dpa: 13.2, origem: 'B3', dataReferencia: '2026-10-30' },
    { ticker: 'KNCA11', nome: 'Kinea Crédito Agro FIAGRO', classe: 'FIAGRO', cotacao: 98.0, lpa: 0, vpa: 101.0, dpa: 12.5, origem: 'B3', dataReferencia: '2026-10-30' }
  ];

  const filtradosTS = ServiceCalculation.filtrarAtivosValuation(bibliotecaMista);
  const filtradosHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation(bibliotecaMista);

  assert(filtradosTS.length === htmlApp.catalogoPadraoB3.length, 'Filtro TS deve conter apenas as AÇÕES');
  assert(filtradosTS.every(a => a.classe === 'AÇÃO'), 'Nenhum FII ou FIAGRO pode passar no filtro TS');
  assert(filtradosHTML.every((a: AtivoFundamentalista) => a.classe === 'AÇÃO'), 'Nenhum FII ou FIAGRO pode passar no filtro HTML');

  const validacaoFII = ServiceCalculation.validarAtivoParaValuation(bibliotecaMista.find(a => a.classe === 'FII'));
  const validacaoFIAGRO = ServiceCalculation.validarAtivoParaValuation(bibliotecaMista.find(a => a.classe === 'FIAGRO'));
  const validacaoACAO = ServiceCalculation.validarAtivoParaValuation(bibliotecaMista.find(a => a.classe === 'AÇÃO'));

  assert(validacaoFII.permitido === false && Boolean(validacaoFII.motivo?.includes('FII')), 'FII deve ser rejeitado por validarAtivoParaValuation');
  assert(validacaoFIAGRO.permitido === false && Boolean(validacaoFIAGRO.motivo?.includes('FIAGRO')), 'FIAGRO deve ser rejeitado por validarAtivoParaValuation');
  assert(validacaoACAO.permitido === true, 'AÇÃO deve ser permitida por validarAtivoParaValuation');

  return `FII (HGLG11) e FIAGRO (KNCA11) bloqueados com sucesso; apenas ${filtradosTS.length} registros da classe AÇÃO listados no Valuation.`;
});

// 27. Preservação dos dados da Biblioteca
runTest('T27', 'Preservação dos dados da Biblioteca', () => {
  const bibliotecaOriginal: AtivoFundamentalista[] = [
    ...htmlApp.catalogoPadraoB3,
    { ticker: 'HGLG11', nome: 'CSHG Logística FII', classe: 'FII', cotacao: 160.5, lpa: 0, vpa: 155.0, dpa: 13.2, origem: 'B3', dataReferencia: '2026-10-30' },
    { ticker: 'KNCA11', nome: 'Kinea Crédito Agro FIAGRO', classe: 'FIAGRO', cotacao: 98.0, lpa: 0, vpa: 101.0, dpa: 12.5, origem: 'B3', dataReferencia: '2026-10-30' }
  ];
  const snapshotAntes = JSON.stringify(bibliotecaOriginal);

  const acoesValuation = ServiceCalculation.filtrarAtivosValuation(bibliotecaOriginal);
  const snapshotDepois = JSON.stringify(bibliotecaOriginal);

  assert(snapshotAntes === snapshotDepois, 'A Biblioteca original não pode sofrer mutação, exclusão ou conversão');
  assert(bibliotecaOriginal.length === 7 && acoesValuation.length === 5, 'Contagem total da biblioteca deve permanecer 7');

  return `Biblioteca preservada integralmente (${bibliotecaOriginal.length} registros intactos: 5 Ações, 1 FII, 1 FIAGRO).`;
});

// 28. Consistência dos resultados entre HTML e TypeScript (+ Paridade HTML/TXT)
runTest('T28', 'Consistência dos resultados entre HTML e TypeScript', () => {
  assert(htmlContent === txtContent, 'public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt devem ser rigorosamente idênticos byte a byte');

  const vetores: Array<[unknown, unknown, unknown, unknown, unknown]> = [
    [27.5, 4.5, 34.0, 2.8, 6.0],     // Ambos aplicáveis
    [27.5, 4.5, 34.0, 2.8, ''],      // Yield vazio
    [27.5, 4.5, 34.0, 2.8, 0],       // Yield zero
    [27.5, 4.5, 34.0, 2.8, 'abc'],   // Yield inválido
    [27.5, 0, 34.0, 2.8, 6.0],       // LPA zero
    [27.5, -3.2, 34.0, 2.8, 6.0],    // LPA negativo (prejuízo)
    [27.5, 4.5, 0, 2.8, 6.0],        // VPA zero
    [27.5, 4.5, -10.0, 2.8, 6.0],    // VPA negativo
    [27.5, 4.5, 34.0, 0, 6.0],       // DPA zero (sem proventos)
    [27.5, 4.5, 34.0, -1.0, 6.0],    // DPA negativo
    [27.5, 4.5, 34.0, '', 6.0],      // DPA ausente
    ['', '', '', '', 6.0],           // Todos vazios (DADOS_INCOMPLETOS)
    [0, 4.5, 34.0, 2.8, 6.0],        // Cotação zero (COTACAO_AUSENTE_OU_INVALIDA)
    [100.0, 4.444444444444445, 100.0, 6.0, 6.0] // Margem zero
  ];

  for (const [p, l, v, d, y] of vetores) {
    const resTS: ValuationResult = ServiceCalculation.avaliarValuation(p, l, v, d, y);
    const resHTML: ValuationResult = htmlApp.ServiceCalculation.avaliarValuation(p, l, v, d, y);
    // CC03.3 — item médio 15: o artefato HTML legado (CC01, congelado) não
    // implementa o DCF; a paridade aqui cobre Graham/Bazin/indicadores/
    // diagnóstico. O DCF é testado à parte (T45–T52).
    const { dcf: _dcfTS, ...resTSsemDcf } = resTS as ValuationResult & { dcf?: unknown };
    assert(
      JSON.stringify(resTSsemDcf) === JSON.stringify(resHTML),
      `Divergência detectada para vetor [${p}, ${l}, ${v}, ${d}, ${y}]:\nTS: ${JSON.stringify(resTSsemDcf)}\nHTML: ${JSON.stringify(resHTML)}`
    );
  }

  return `Paridade HTML === TXT confirmada (${htmlContent.length} bytes) e 100% de identidade JSON entre ServiceCalculation (TS) e ServiceCalculation (HTML) em todos os ${vetores.length} vetores de teste.`;
});

// ============================================================================
// TESTES ADICIONAIS OBRIGATÓRIOS — INTEGRIDADE DE DADOS (T29 A T36)
// ============================================================================

// T29 — Ativo sem data de referência: não atribuir data atual
runTest('T29', 'Ativo sem data de referência: não atribuir data atual', () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const rawSemData = {
    ticker: 'WEGE3',
    nome: 'WEG S.A.',
    classe: 'AÇÃO',
    cotacao: 52.0,
    lpa: 1.8,
    vpa: 9.5,
    dpa: 0.9,
    origem: 'Demonstrativo CVM'
  };

  const valTS = ServiceValidation.validateAtivo(rawSemData);
  const valHTML = htmlApp.ServiceValidation.validarAtivo(rawSemData);

  assert(valTS.valido && valTS.ativo !== undefined, 'Ativo válido sem dataReferencia deve ser aceito em TS');
  assert(valHTML.valido && valHTML.ativo !== undefined, 'Ativo válido sem dataReferencia deve ser aceito em HTML');
  assert(valTS.ativo!.dataReferencia === '', `TS não deve atribuir data atual (${hoje}); obtido: "${valTS.ativo!.dataReferencia}"`);
  assert(valHTML.ativo.dataReferencia === '', `HTML não deve atribuir data atual (${hoje}); obtido: "${valHTML.ativo.dataReferencia}"`);

  // Verificar leitura do armazenamento, migração legada e backup
  ServicePersistence.limparTodasChaves();
  mockNodeLocalStorage.setItem(LEGACY_KEY_BIB, JSON.stringify([rawSemData]));
  const estadoMigrado = ServicePersistence.carregarEstado();
  const wegeMigrado = estadoMigrado.biblioteca.find((a) => a.ticker === 'WEGE3');
  assert(wegeMigrado !== undefined && wegeMigrado.dataReferencia === '', 'Migração legada deve preservar ausência de dataReferencia (catálogo completo é acrescentado sem sobrescrever)');

  const backupPayload = {
    app: 'Plataforma Fundamentalista B3',
    version: '1.0.0-CC01.4',
    exportedAt: '2026-10-31T12:00:00.000Z',
    metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
    biblioteca: [rawSemData],
    carteira: []
  };
  const valBackupTS = ServiceValidation.validateBackupContent(backupPayload);
  assert(valBackupTS.valido && valBackupTS.dados?.biblioteca[0].dataReferencia === '', 'Importação de backup deve preservar ausência de dataReferencia');

  // Verificar interface do Valuation ("Não informada")
  htmlApp.UIController.atualizarOrigemValuationUI('BIBLIOTECA', valHTML.ativo.origem, valHTML.ativo.dataReferencia);
  const textoUI = htmlElements['val-origem-dados'].textContent;
  assert(textoUI === 'Origem: Demonstrativo CVM | Data de referência: Não informada', `Interface deve exibir "Não informada" para data ausente; obtido: "${textoUI}"`);

  return `Ausência de dataReferencia preservada ("") na validação, armazenamento, migração e backup; UI exibe "${textoUI}".`;
});

// T30 — Ativo sem origem: não atribuir "Manual B3" automaticamente
runTest('T30', 'Ativo sem origem: não atribuir "Manual B3" automaticamente', () => {
  const rawSemOrigem = {
    ticker: 'EGIE3',
    nome: 'Engie Brasil Energia S.A.',
    classe: 'AÇÃO',
    cotacao: 42.5,
    lpa: 3.9,
    vpa: 14.2,
    dpa: 2.7,
    dataReferencia: '2026-09-30'
  };

  const valTS = ServiceValidation.validateAtivo(rawSemOrigem);
  const valHTML = htmlApp.ServiceValidation.validarAtivo(rawSemOrigem);

  assert(valTS.valido && valTS.ativo !== undefined, 'Ativo sem origem deve ser válido em TS');
  assert(valHTML.valido && valHTML.ativo !== undefined, 'Ativo sem origem deve ser válido em HTML');
  assert(valTS.ativo!.origem === '', `TS não deve inventar "Manual B3"; obtido: "${valTS.ativo!.origem}"`);
  assert(valHTML.ativo.origem === '', `HTML não deve inventar "Manual B3"; obtido: "${valHTML.ativo.origem}"`);

  // Verificar leitura do armazenamento e backup
  ServicePersistence.limparTodasChaves();
  ServicePersistence.salvarEstado({ biblioteca: [valTS.ativo!], carteira: [] });
  const estadoLido = ServicePersistence.carregarEstado();
  assert(estadoLido.biblioteca[0].origem === '', `Leitura do armazenamento deve preservar origem vazia; obtido: "${estadoLido.biblioteca[0].origem}"`);

  // Verificar interface do Valuation ("Não informada")
  htmlApp.UIController.atualizarOrigemValuationUI('BIBLIOTECA', valHTML.ativo.origem, valHTML.ativo.dataReferencia);
  const textoUI = htmlElements['val-origem-dados'].textContent;
  assert(textoUI === 'Origem: Não informada | Data de referência: 2026-09-30', `Interface deve exibir "Não informada" para origem ausente; obtido: "${textoUI}"`);

  return `Ausência de origem preservada ("") sem atribuir "Manual B3"; UI exibe "${textoUI}".`;
});

// T31 — Ativo sem classe: rejeitar no filtro e na validação do Valuation
runTest('T31', 'Ativo sem classe: rejeitar no filtro e na validação do Valuation', () => {
  const ativoSemClasse: any = {
    ticker: 'ITSA4',
    nome: 'Itaúsa S.A.',
    cotacao: 10.5,
    lpa: 1.4,
    vpa: 8.2,
    dpa: 0.7
  };

  const filtroTS = ServiceCalculation.filtrarAtivosValuation([ativoSemClasse]);
  const filtroHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation([ativoSemClasse]);
  const valTS = ServiceCalculation.validarAtivoParaValuation(ativoSemClasse);
  const valHTML = htmlApp.ServiceCalculation.validarAtivoParaValuation(ativoSemClasse);

  assert(filtroTS.length === 0 && filtroHTML.length === 0, 'Ativo sem propriedade classe deve ser rejeitado no filtro do Valuation');
  assert(valTS.permitido === false && valHTML.permitido === false, 'Ativo sem propriedade classe deve ser rejeitado em validarAtivoParaValuation');
  assert(Boolean(valTS.motivo && valTS.motivo.includes('sem classe definida')), `Motivo inesperado: ${valTS.motivo}`);

  return `Ativo sem classe rejeitado no filtro (0 selecionados) e na validação ("${valTS.motivo}").`;
});

// T32 — Ativo com classe vazia: rejeitar no filtro e na validação
runTest('T32', 'Ativo com classe vazia: rejeitar no filtro e na validação', () => {
  const ativoClasseVazia: any = {
    ticker: 'CMIG4',
    nome: 'Cemig S.A.',
    classe: '',
    cotacao: 11.2,
    lpa: 2.0,
    vpa: 9.1,
    dpa: 1.1
  };
  const ativoClasseEspacos: any = { ...ativoClasseVazia, classe: '   ' };

  const filtroTS = ServiceCalculation.filtrarAtivosValuation([ativoClasseVazia, ativoClasseEspacos]);
  const filtroHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation([ativoClasseVazia, ativoClasseEspacos]);
  const valTS = ServiceCalculation.validarAtivoParaValuation(ativoClasseVazia);
  const valHTML = htmlApp.ServiceCalculation.validarAtivoParaValuation(ativoClasseVazia);
  const valEspTS = ServiceCalculation.validarAtivoParaValuation(ativoClasseEspacos);

  assert(filtroTS.length === 0 && filtroHTML.length === 0, 'Ativos com classe vazia ("", "   ") devem ser rejeitados no filtro');
  assert(valTS.permitido === false && valHTML.permitido === false && valEspTS.permitido === false, 'Ativo com classe vazia deve ser rejeitado na validação');

  return `Ativos com classe "" e "   " rejeitados no filtro e na validação ("${valTS.motivo}").`;
});

// T33 — Ativo com classe desconhecida: rejeitar no filtro e na validação
runTest('T33', 'Ativo com classe desconhecida: rejeitar no filtro e na validação', () => {
  const ativosDesconhecidos: any[] = [
    { ticker: 'BOVA11', nome: 'iShares Ibovespa', classe: 'ETF', cotacao: 125.0, lpa: 0, vpa: 120.0, dpa: 0 },
    { ticker: 'AAPL34', nome: 'Apple BDR', classe: 'BDR', cotacao: 55.0, lpa: 2.1, vpa: 10.0, dpa: 0.3 },
    { ticker: 'ABCD3', nome: 'Ativo Desconhecido', classe: 'DESCONHECIDA', cotacao: 20.0, lpa: 1.5, vpa: 12.0, dpa: 0.8 }
  ];

  const filtroTS = ServiceCalculation.filtrarAtivosValuation(ativosDesconhecidos);
  const filtroHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation(ativosDesconhecidos);

  assert(filtroTS.length === 0 && filtroHTML.length === 0, 'Nenhuma classe desconhecida pode passar no filtro do Valuation');

  for (const item of ativosDesconhecidos) {
    const vTS = ServiceCalculation.validarAtivoParaValuation(item);
    const vHTML = htmlApp.ServiceCalculation.validarAtivoParaValuation(item);
    assert(vTS.permitido === false && vHTML.permitido === false, `Classe ${item.classe} deve ser rejeitada`);
  }

  return `Classes desconhecidas (ETF, BDR, DESCONHECIDA) integralmente rejeitadas no filtro e na validação.`;
});

// T34 — Preservação dos registros sem classe na Biblioteca, sem exclusão ou conversão
runTest('T34', 'Preservação dos registros sem classe na Biblioteca, sem exclusão ou conversão', () => {
  const bibliotecaComRegistrosSemClasse: any[] = [
    { ticker: 'BBAS3', nome: 'Banco do Brasil S.A.', classe: 'AÇÃO', cotacao: 27.5, lpa: 4.5, vpa: 34.0, dpa: 2.8, origem: 'Catálogo Padrão B3', dataReferencia: '2026-10-30' },
    { ticker: 'ITSA4', nome: 'Itaúsa S.A.', cotacao: 10.5, lpa: 1.4, vpa: 8.2, dpa: 0.7 }, // sem classe
    { ticker: 'CMIG4', nome: 'Cemig S.A.', classe: '', cotacao: 11.2, lpa: 2.0, vpa: 9.1, dpa: 1.1 }, // classe vazia
    { ticker: 'BOVA11', nome: 'iShares Ibovespa', classe: 'ETF', cotacao: 125.0, lpa: 0, vpa: 120.0, dpa: 0 } // classe desconhecida
  ];
  const snapshotAntes = JSON.stringify(bibliotecaComRegistrosSemClasse);

  const elegiveisTS = ServiceCalculation.filtrarAtivosValuation(bibliotecaComRegistrosSemClasse);
  const elegiveisHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation(bibliotecaComRegistrosSemClasse);
  const snapshotDepois = JSON.stringify(bibliotecaComRegistrosSemClasse);

  assert(elegiveisTS.length === 1 && elegiveisTS[0].ticker === 'BBAS3', 'Apenas BBAS3 (AÇÃO) deve ser selecionado para o Valuation');
  assert(elegiveisHTML.length === 1 && elegiveisHTML[0].ticker === 'BBAS3', 'Apenas BBAS3 (AÇÃO) deve ser selecionado no HTML');
  assert(snapshotAntes === snapshotDepois, 'Os registros sem classe, vazios ou desconhecidos na Biblioteca não podem ser excluídos, alterados ou convertidos para AÇÃO');
  assert(bibliotecaComRegistrosSemClasse[1].classe === undefined, 'Registro sem classe deve permanecer com classe undefined');
  assert(bibliotecaComRegistrosSemClasse[2].classe === '', 'Registro com classe vazia deve permanecer com classe ""');

  return `Biblioteca preservada sem mutação ou conversão (${bibliotecaComRegistrosSemClasse.length} registros intactos; apenas 1 AÇÃO elegível ao Valuation).`;
});

// T35 — Preservação da origem e data existentes em ativos válidos
runTest('T35', 'Preservação da origem e data existentes em ativos válidos', () => {
  const ativoComOrigemEData = {
    ticker: 'VALE3',
    nome: 'Vale S.A.',
    classe: 'AÇÃO',
    cotacao: 62.4,
    lpa: 7.2,
    vpa: 48.0,
    dpa: 5.1,
    origem: ' Planilha Auditada 3T25 ',
    dataReferencia: ' 2025-11-15 '
  };

  const valTS = ServiceValidation.validateAtivo(ativoComOrigemEData);
  const valHTML = htmlApp.ServiceValidation.validarAtivo(ativoComOrigemEData);

  assert(valTS.valido && valTS.ativo !== undefined, 'Deve validar em TS');
  assert(valHTML.valido && valHTML.ativo !== undefined, 'Deve validar em HTML');
  assert(valTS.ativo!.origem === 'Planilha Auditada 3T25', `Origem existente deve ser preservada em TS: "${valTS.ativo!.origem}"`);
  assert(valTS.ativo!.dataReferencia === '2025-11-15', `Data existente deve ser preservada em TS: "${valTS.ativo!.dataReferencia}"`);
  assert(valHTML.ativo.origem === 'Planilha Auditada 3T25', `Origem existente deve ser preservada em HTML: "${valHTML.ativo.origem}"`);
  assert(valHTML.ativo.dataReferencia === '2025-11-15', `Data existente deve ser preservada em HTML: "${valHTML.ativo.dataReferencia}"`);

  // Verificar persistência e UI
  ServicePersistence.limparTodasChaves();
  ServicePersistence.salvarEstado({ biblioteca: [valTS.ativo!], carteira: [] });
  const estadoCarregado = ServicePersistence.carregarEstado();
  assert(estadoCarregado.biblioteca[0].origem === 'Planilha Auditada 3T25' && estadoCarregado.biblioteca[0].dataReferencia === '2025-11-15', 'Persistência deve preservar origem e data existentes');

  htmlApp.UIController.atualizarOrigemValuationUI('BIBLIOTECA', valHTML.ativo.origem, valHTML.ativo.dataReferencia);
  const textoUI = htmlElements['val-origem-dados'].textContent;
  assert(textoUI === 'Origem: Planilha Auditada 3T25 | Data de referência: 2025-11-15', `UI deve exibir origem e data existentes: "${textoUI}"`);

  return `Origem ("${valTS.ativo!.origem}") e data ("${valTS.ativo!.dataReferencia}") preservadas integralmente na validação, armazenamento e UI.`;
});

// T36 — Paridade das novas regras entre HTML e TypeScript
runTest('T36', 'Paridade das novas regras entre HTML e TypeScript', () => {
  assert(htmlContent === txtContent, 'public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt devem ser idênticos byte a byte');

  const amostrasValidacao = [
    { ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 38.2, lpa: 6.1, vpa: 31.0, dpa: 4.2 }, // sem origem e sem data
    { ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 27.5, lpa: 4.5, vpa: 34.0, dpa: 2.8, origem: 'B3 Oficial' }, // só origem
    { ticker: 'ITUB4', nome: 'Itaú Unibanco', classe: 'AÇÃO', cotacao: 34.1, lpa: 3.8, vpa: 21.0, dpa: 2.1, dataReferencia: '2026-10-15' }, // só data
    { ticker: 'WEGE3', nome: 'WEG S.A.', classe: 'AÇÃO', cotacao: 52.0, lpa: 1.8, vpa: 9.5, dpa: 0.9, origem: 'RI WEG', dataReferencia: '2026-10-20' } // ambos
  ];

  for (const amostra of amostrasValidacao) {
    const rTS = ServiceValidation.validateAtivo(amostra);
    const rHTML = htmlApp.ServiceValidation.validarAtivo(amostra);
    assert(JSON.stringify(rTS) === JSON.stringify(rHTML), `Divergência em validateAtivo para ${amostra.ticker}: TS=${JSON.stringify(rTS)} vs HTML=${JSON.stringify(rHTML)}`);
  }

  const amostrasElegibilidade = [
    { ticker: 'PETR4', classe: 'AÇÃO' },
    { ticker: 'HGLG11', classe: 'FII' },
    { ticker: 'KNCA11', classe: 'FIAGRO' },
    { ticker: 'ITSA4' },
    { ticker: 'CMIG4', classe: '' },
    { ticker: 'CMIG4', classe: '   ' },
    { ticker: 'BOVA11', classe: 'ETF' },
    null,
    undefined
  ];

  for (const item of amostrasElegibilidade) {
    const vTS = ServiceCalculation.validarAtivoParaValuation(item);
    const vHTML = htmlApp.ServiceCalculation.validarAtivoParaValuation(item);
    assert(JSON.stringify(vTS) === JSON.stringify(vHTML), `Divergência em validarAtivoParaValuation para ${JSON.stringify(item)}: TS=${JSON.stringify(vTS)} vs HTML=${JSON.stringify(vHTML)}`);
  }

  const fTS = ServiceCalculation.filtrarAtivosValuation(amostrasElegibilidade as any);
  const fHTML = htmlApp.ServiceCalculation.filtrarAtivosValuation(amostrasElegibilidade);
  assert(JSON.stringify(fTS) === JSON.stringify(fHTML), 'Divergência em filtrarAtivosValuation entre TS e HTML');

  return `100% de paridade verificada entre HTML, TXT (${htmlContent.length} bytes) e TypeScript nas regras de origem, data de referência e elegibilidade estrita de classe.`;
});

// T37 — Importação e atualização de ativos via CSV (incluindo derivação por DY, P/VP e P/L)
runTest('T37', 'Importação e atualização de ativos via CSV (incluindo DY, P/VP e LPA)', () => {
  const baseBib = [
    {
      ticker: 'BBAS3',
      nome: 'Banco do Brasil S.A.',
      classe: 'AÇÃO' as const,
      cotacao: 27.0,
      lpa: 4.0,
      vpa: 30.0,
      dpa: 2.0,
      origem: 'Catálogo Inicial',
      dataReferencia: '2025-01-15'
    }
  ];

  const csvConteudo = [
    'ticker;cotacao;dy;pvp;lpa;classe;origem;dataReferencia',
    'BBAS3;30,00;10,00%;0,75;6,25;AÇÃO;Catálogo Inicial;2025-01-15',
    'WEGE3;50,00;2,00%;5,00;2,50;AÇÃO;;'
  ].join('\n');

  const resTS = ServiceValidation.parseImportacaoAtivos(csvConteudo, baseBib);
  const resHTML = htmlApp.ServiceValidation.parseImportacaoAtivos(csvConteudo, baseBib);

  assert(resTS.podeConfirmarIntegral && resHTML.podeConfirmarIntegral, 'Importação CSV integralmente válida deve permitir confirmação');
  assert(resTS.atualizados === 1 && resTS.novos === 1 && resTS.rejeitados === 0, `Contadores inesperados: ${JSON.stringify(resTS)}`);

  const bbas = resTS.bibliotecaAtualizada.find((a) => a.ticker === 'BBAS3')!;
  assert(bbas.cotacao === 30, `Cotação de BBAS3 deve ser 30; obtido ${bbas.cotacao}`);
  assert(bbas.lpa === 6.25, `LPA de BBAS3 deve ser 6.25; obtido ${bbas.lpa}`);
  assert(bbas.vpa === 40, `VPA de BBAS3 derivado de Cotação(30)/PVP(0.75) deve ser 40; obtido ${bbas.vpa}`);
  assert(bbas.dpa === 3, `DPA de BBAS3 derivado de DY(10%)*Cotação(30) deve ser 3; obtido ${bbas.dpa}`);
  assert(bbas.origem === 'Catálogo Inicial' && bbas.dataReferencia === '2025-01-15', 'Origem e data existentes de BBAS3 devem ser preservadas');

  const wege = resTS.bibliotecaAtualizada.find((a) => a.ticker === 'WEGE3')!;
  assert(wege.cotacao === 50 && wege.vpa === 10 && wege.dpa === 1 && wege.lpa === 2.5, 'Novo ativo WEGE3 deve ter indicadores calculados corretamente');
  assert(wege.origem === '' && wege.dataReferencia === '', 'Novo ativo sem origem/data no CSV não deve ter origem/data inventadas');
  
  assert(resTS.atualizados === resHTML.atualizados && resTS.novos === resHTML.novos && resTS.rejeitados === resHTML.rejeitados, 'Paridade de contadores entre TS e HTML em parseImportacaoAtivos (CSV)');

  return `CSV processado com sucesso: 1 atualizado (BBAS3 VPA=${bbas.vpa}, DPA=${bbas.dpa}, LPA=${bbas.lpa}) e 1 novo (WEGE3).`;
});

// T38 — Importação e atualização de ativos via JSON com validação e rejeição de linhas inválidas
runTest('T38', 'Importação e atualização de ativos via JSON com paridade TS/HTML', () => {
  const baseBib = [
    {
      ticker: 'PETR4',
      nome: 'Petróleo Brasileiro S.A.',
      classe: 'AÇÃO' as const,
      cotacao: 36.0,
      lpa: 7.0,
      vpa: 32.0,
      dpa: 4.0,
      origem: '',
      dataReferencia: ''
    }
  ];

  const jsonConteudo = JSON.stringify({
    ativos: [
      { ticker: 'PETR4', cotacao: 40.0, dy: 12.5, pvp: 1.25, pl: 5.0, origem: 'Planilha JSON', dataReferencia: '2025-03-01' },
      { ticker: 'INVALIDO999', cotacao: 10.0, lpa: 1.0, vpa: 10.0, dpa: 0.5 }
    ]
  });

  const resTS = ServiceValidation.parseImportacaoAtivos(jsonConteudo, baseBib);
  const resHTML = htmlApp.ServiceValidation.parseImportacaoAtivos(jsonConteudo, baseBib);

  assert(resTS.podeConfirmarParcial && resHTML.podeConfirmarParcial, 'JSON com ao menos 1 ativo válido deve permitir confirmação parcial');
  assert(resTS.atualizados === 1 && resTS.rejeitados === 1, 'Deve contabilizar 1 atualizado e 1 rejeitado');
  const petr = resTS.bibliotecaAtualizada.find((a) => a.ticker === 'PETR4')!;
  assert(petr.cotacao === 40 && petr.dpa === 5 && petr.vpa === 32 && petr.lpa === 8, `Indicadores derivados de PETR4 incorretos: ${JSON.stringify(petr)}`);
  assert(petr.origem === 'Planilha JSON' && petr.dataReferencia === '2025-03-01', 'Origem e data informadas no JSON devem ser aplicadas');
  
  assert(resTS.atualizados === resHTML.atualizados && resTS.rejeitados === resHTML.rejeitados, 'Paridade de contadores entre TS e HTML em parseImportacaoAtivos (JSON)');

  return `JSON processado com sucesso: PETR4 atualizado (Cotação=40, LPA=8 via P/L, VPA=32 via P/VP, DPA=5 via DY) e 1 inválido rejeitado.`;
});

// ---------------------------------------------------------------------------
// Regressão CC03.2 — item crítico 1 (P/VP fabricado): VP ausente NUNCA pode ser
// substituído pela cotação. Antes da correção, um FII sem VP retornava P/VP
// 1.00x com situação CALCULADO, como se fosse negociado exatamente a valor
// patrimonial. O comportamento correto é P/VP nulo + DADO_INSUFICIENTE.
// ---------------------------------------------------------------------------

// T39 — FII tijolo sem objeto tijolo (VP ausente) não fabrica P/VP
runTest('T39', 'FII tijolo sem VP não fabrica P/VP 1.00x (regressão CC03.2-1)', () => {
  const dados: DadosFII = { modalidade: 'tijolo' };
  const inds = ServiceCalculation.calcularIndicadoresFII(dados, 100.0, '2026-10-31');
  const pvp = inds.find((i) => i.nome.startsWith('P/VP'));
  assert(pvp !== undefined, 'P/VP deve existir como indicador com status explícito');
  assert(pvp!.resultado === null && pvp!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE, obtido ${pvp!.resultado}/${pvp!.situacao}`);
  return `P/VP sem VP: resultado=null, situação=DADO_INSUFICIENTE (antes da correção: 1.00x CALCULADO)`;
});

// T40 — FII papel sem objeto papel (VP ausente) não fabrica P/VP
runTest('T40', 'FII papel sem VP não fabrica P/VP 1.00x (regressão CC03.2-1)', () => {
  const dados: DadosFII = { modalidade: 'papel' };
  const inds = ServiceCalculation.calcularIndicadoresFII(dados, 100.0, '2026-10-31');
  const pvp = inds.find((i) => i.nome.startsWith('P/VP'));
  assert(pvp !== undefined, 'P/VP deve existir como indicador com status explícito');
  assert(pvp!.resultado === null && pvp!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE, obtido ${pvp!.resultado}/${pvp!.situacao}`);
  return `P/VP sem VP: resultado=null, situação=DADO_INSUFICIENTE (antes da correção: 1.00x CALCULADO)`;
});

// T41 — FII híbrido e FOF sem VP em nenhum objeto não fabricam P/VP
runTest('T41', 'FII híbrido/FOF sem VP não fabrica P/VP 1.00x (regressão CC03.2-1)', () => {
  for (const modalidade of ['hibrido', 'fundo_de_fundos', 'outros'] as const) {
    const dados: DadosFII = { modalidade };
    const inds = ServiceCalculation.calcularIndicadoresFII(dados, 100.0, '2026-10-31');
    const pvp = inds.find((i) => i.nome.startsWith('P/VP'));
    assert(pvp !== undefined, `P/VP deve existir como indicador (${modalidade})`);
    assert(pvp!.resultado === null && pvp!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE (${modalidade}), obtido ${pvp!.resultado}/${pvp!.situacao}`);
  }
  return `P/VP sem VP nas 3 modalidades: resultado=null, situação=DADO_INSUFICIENTE`;
});

// T42 — FII com VP presente continua calculando P/VP normalmente
runTest('T42', 'FII com VP presente calcula P/VP normalmente (regressão CC03.2-1)', () => {
  const tijolo: DadosFII = { modalidade: 'tijolo', tijolo: { valorPatrimonialCota: 80.0, cotacao: 100.0 } };
  const indsTijolo = ServiceCalculation.calcularIndicadoresFII(tijolo, 100.0, '2026-10-31');
  const pvpTijolo = indsTijolo.find((i) => i.nome.startsWith('P/VP'));
  assert(pvpTijolo?.resultado === 1.25 && pvpTijolo?.situacao === 'CALCULADO', `Esperado P/VP 1.25 CALCULADO (tijolo), obtido ${pvpTijolo?.resultado}/${pvpTijolo?.situacao}`);

  const hibrido: DadosFII = { modalidade: 'hibrido', outros: { valorPatrimonialCota: 50.0, cotacao: 100.0 } };
  const indsHibrido = ServiceCalculation.calcularIndicadoresFII(hibrido, 100.0, '2026-10-31');
  const pvpHibrido = indsHibrido.find((i) => i.nome.startsWith('P/VP'));
  assert(pvpHibrido?.resultado === 2 && pvpHibrido?.situacao === 'CALCULADO', `Esperado P/VP 2.00 CALCULADO (híbrido), obtido ${pvpHibrido?.resultado}/${pvpHibrido?.situacao}`);
  return `P/VP com VP presente: tijolo 100/80 = 1.25x, híbrido 100/50 = 2.00x, ambos CALCULADO`;
});

// T43 — FII tijolo com VP explícito null (objeto presente, VP ausente) não fabrica P/VP
runTest('T43', 'FII tijolo com VP null explícito não fabrica P/VP (regressão CC03.2-1)', () => {
  const dados: DadosFII = { modalidade: 'tijolo', tijolo: { valorPatrimonialCota: null, cotacao: 100.0 } };
  const inds = ServiceCalculation.calcularIndicadoresFII(dados, 100.0, '2026-10-31');
  const pvp = inds.find((i) => i.nome.startsWith('P/VP'));
  assert(pvp !== undefined && pvp!.resultado === null && pvp!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE, obtido ${pvp?.resultado}/${pvp?.situacao}`);
  return `P/VP com VP null explícito: resultado=null, situação=DADO_INSUFICIENTE`;
});

// T44 — Ficha FII/FIAGRO sem dados não fabrica P/VP via fallback da ficha
runTest('T44', 'Ficha FII/FIAGRO sem dados não fabrica P/VP 1.00x (regressão CC03.2-1)', () => {
  const fichaFii: FichaFinanceiraCompleta = {
    id: 'ficha_TEST11', ticker: 'TEST11', nome: 'FII sem VP', classe: 'FII',
    cotacao: 100.0, cotacaoManual: true, dataReferencia: '2026-10-31', origem: 'TESTE',
    indicadores: {}, historicoCotacoes: []
  } as FichaFinanceiraCompleta;
  const indsFii = ServiceCalculation.calcularIndicadoresFicha(fichaFii);
  const pvpFii = indsFii.find((i) => i.nome.startsWith('P/VP'));
  assert(pvpFii !== undefined && pvpFii!.resultado === null && pvpFii!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE (FII), obtido ${pvpFii?.resultado}/${pvpFii?.situacao}`);

  const fichaFiagro: FichaFinanceiraCompleta = {
    id: 'ficha_FGAG11', ticker: 'FGAG11', nome: 'FIAGRO sem VPA', classe: 'FIAGRO',
    cotacao: 100.0, cotacaoManual: true, dataReferencia: '2026-10-31', origem: 'TESTE',
    indicadores: {}, historicoCotacoes: []
  } as FichaFinanceiraCompleta;
  const indsFiagro = ServiceCalculation.calcularIndicadoresFicha(fichaFiagro);
  const pvpFiagro = indsFiagro.find((i) => i.nome.startsWith('P/VP'));
  assert(pvpFiagro !== undefined && pvpFiagro!.resultado === null && pvpFiagro!.situacao === 'DADO_INSUFICIENTE', `Esperado P/VP nulo/DADO_INSUFICIENTE (FIAGRO), obtido ${pvpFiagro?.resultado}/${pvpFiagro?.situacao}`);
  return `P/VP via ficha sem dados: FII e FIAGRO com resultado=null, situação=DADO_INSUFICIENTE`;
});

// CC03.3 — item médio 15: DCF (Fluxo de Caixa Descontado) com premissas explícitas.
// Gabarito calculado à mão (conferido com cálculo independente em Node):
// FCL0=100, taxa=10%, crescimento=5%, perpetuidade=3%, n=5, dívida=200, 10 ações, cotação=120:
// FCLs 105 / 110,25 / 115,7625 / 121,550625 / 127,62815625
// PV fluxos ≈ 435,8121 · VT = 131,457001/0,07 ≈ 1877,9572 · PV VT ≈ 1166,0636
// EV ≈ 1601,8757 · Equity ≈ 1401,8757 · valor/ação ≈ 140,1876 · margem ≈ +14,4004%
function quaseIgual(a: number | null, b: number, tol = 0.01): boolean {
  return a !== null && Math.abs(a - b) <= tol;
}

runTest('T45', 'DCF gabarito completo com valor terminal de Gordon (CC03.3-15)', () => {
  const r = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: 100,
    taxaDesconto: 10,
    crescimentoFluxoCaixa: 5,
    crescimentoPerpetuidade: 3,
    anosProjecao: 5,
    dividaLiquida: 200,
    quantidadeAcoes: 10,
    cotacao: 120
  });
  assert(quaseIgual(r.valorPresenteFluxos, 435.8121), `PV fluxos esperado 435.8121, obtido ${r.valorPresenteFluxos}`);
  assert(quaseIgual(r.valorTerminal, 1877.9572), `VT esperado 1877.9572, obtido ${r.valorTerminal}`);
  assert(quaseIgual(r.valorPresenteValorTerminal, 1166.0636), `PV VT esperado 1166.0636, obtido ${r.valorPresenteValorTerminal}`);
  assert(quaseIgual(r.valorEmpresa, 1601.8757), `EV esperado 1601.8757, obtido ${r.valorEmpresa}`);
  assert(quaseIgual(r.valorEquity, 1401.8757), `Equity esperado 1401.8757, obtido ${r.valorEquity}`);
  assert(quaseIgual(r.valorPorAcao, 140.1876), `Valor/ação esperado 140.1876, obtido ${r.valorPorAcao}`);
  assert(quaseIgual(r.margemSeguranca, 14.4004), `Margem esperada 14.4004%, obtida ${r.margemSeguranca}`);
  assert(r.classificacaoMargem === 'positiva', `Classificação esperada positiva, obtida ${r.classificacaoMargem}`);
  assert(r.motivo === undefined, `Sem motivo de inaplicabilidade esperado, obtido ${r.motivo}`);
  return `DCF gabarito: PV fluxos ${r.valorPresenteFluxos?.toFixed(4)}, VT ${r.valorTerminal?.toFixed(4)}, EV ${r.valorEmpresa?.toFixed(4)}, valor/ação R$ ${r.valorPorAcao?.toFixed(4)}, margem ${r.margemSeguranca?.toFixed(4)}%`;
});

runTest('T46', 'DCF sem quantidade de ações calcula empresa/equity e explica o valor por ação (CC03.3-15)', () => {
  const r = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: 100,
    taxaDesconto: 10,
    crescimentoFluxoCaixa: 5,
    crescimentoPerpetuidade: 3,
    anosProjecao: 5,
    dividaLiquida: 200
  });
  assert(quaseIgual(r.valorEmpresa, 1601.8757), `EV esperado 1601.8757, obtido ${r.valorEmpresa}`);
  assert(quaseIgual(r.valorEquity, 1401.8757), `Equity esperado 1401.8757, obtido ${r.valorEquity}`);
  assert(r.valorPorAcao === null, `Valor/ação deve ser null sem quantidade de ações, obtido ${r.valorPorAcao}`);
  assert(!!r.motivo && r.motivo.toLowerCase().includes('ações'), `Motivo deve mencionar quantidade de ações, obtido ${r.motivo}`);
  return `DCF sem ações: EV ${r.valorEmpresa?.toFixed(2)}, equity ${r.valorEquity?.toFixed(2)}, valor/ação null com motivo explícito`;
});

runTest('T47', 'DCF sem FCL base é inaplicável com motivo explícito (CC03.3-15)', () => {
  const r = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: '',
    taxaDesconto: 10,
    crescimentoFluxoCaixa: 5,
    crescimentoPerpetuidade: 3,
    anosProjecao: 5
  });
  assert(r.valorPorAcao === null && r.valorEmpresa === null, 'DCF sem FCL não pode produzir valores');
  assert(!!r.motivo && r.motivo.includes('fluxo de caixa livre base'), `Motivo deve mencionar o FCL base, obtido ${r.motivo}`);
  return `DCF sem FCL: inaplicável — ${r.motivo}`;
});

runTest('T48', 'DCF com FCL zero ou negativo é inaplicável (CC03.3-15)', () => {
  const rZero = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: 0, taxaDesconto: 10, crescimentoFluxoCaixa: 5, crescimentoPerpetuidade: 3, anosProjecao: 5
  });
  const rNeg = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: -50, taxaDesconto: 10, crescimentoFluxoCaixa: 5, crescimentoPerpetuidade: 3, anosProjecao: 5
  });
  assert(rZero.valorEmpresa === null && !!rZero.motivo, 'FCL zero deve ser inaplicável');
  assert(rNeg.valorEmpresa === null && !!rNeg.motivo, 'FCL negativo deve ser inaplicável');
  return `DCF FCL zero/negativo: ambos inaplicáveis com motivo explícito`;
});

runTest('T49', 'DCF com perpetuidade maior ou igual à taxa é inaplicável — Gordon diverge (CC03.3-15)', () => {
  const r = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: 100, taxaDesconto: 10, crescimentoFluxoCaixa: 5, crescimentoPerpetuidade: 10, anosProjecao: 5
  });
  assert(r.valorEmpresa === null && !!r.motivo && r.motivo.toLowerCase().includes('perpetuidade'), `Motivo deve mencionar perpetuidade, obtido ${r.motivo}`);
  return `DCF perpetuidade 10% >= taxa 10%: inaplicável — ${r.motivo}`;
});

runTest('T50', 'DCF com crescimento maior ou igual à taxa é inaplicável (CC03.3-15)', () => {
  const r = ServiceCalculation.calcularDcf({
    fluxoCaixaLivreBase: 100, taxaDesconto: 10, crescimentoFluxoCaixa: 12, crescimentoPerpetuidade: 3, anosProjecao: 5
  });
  assert(r.valorEmpresa === null && !!r.motivo, 'Crescimento >= taxa deve ser inaplicável');
  return `DCF crescimento 12% >= taxa 10%: inaplicável — ${r.motivo}`;
});

runTest('T51', 'DCF com anos de projeção fora de 1–30 é inaplicável (CC03.3-15)', () => {
  for (const anos of [0, 31, 2.5]) {
    const r = ServiceCalculation.calcularDcf({
      fluxoCaixaLivreBase: 100, taxaDesconto: 10, crescimentoFluxoCaixa: 5, crescimentoPerpetuidade: 3, anosProjecao: anos
    });
    assert(r.valorEmpresa === null && !!r.motivo, `Anos=${anos} deve ser inaplicável`);
  }
  return `DCF anos 0, 31 e 2.5: todos inaplicáveis com motivo explícito`;
});

runTest('T52', 'avaliarValuation integra o DCF sem afetar Graham/Bazin (CC03.3-15)', () => {
  const comDcf = ServiceCalculation.avaliarValuation(120, 4.5, 34.0, 2.8, '6.0', {
    fluxoCaixaLivreBase: 100,
    taxaDesconto: 10,
    crescimentoFluxoCaixa: 5,
    crescimentoPerpetuidade: 3,
    anosProjecao: 5,
    dividaLiquida: 200,
    quantidadeAcoes: 10,
    cotacao: 120
  });
  assert(quaseIgual(comDcf.dcf?.valorPorAcao ?? null, 140.1876), `DCF integrado esperado 140.1876, obtido ${comDcf.dcf?.valorPorAcao}`);
  assert(comDcf.graham !== null && comDcf.bazin !== null, 'Graham e Bazin seguem calculados com o DCF presente');
  const semDcf = ServiceCalculation.avaliarValuation(120, 4.5, 34.0, 2.8, '6.0');
  assert(semDcf.dcf !== null && semDcf.dcf.valorPorAcao === null && !!semDcf.dcf.motivo, 'Sem premissas, o DCF fica inaplicável com motivo, sem quebrar o valuation');
  assert(semDcf.graham !== null && semDcf.bazin !== null, 'Graham e Bazin seguem calculados sem o DCF');
  return `Valuation com DCF: valor/ação R$ ${comDcf.dcf?.valorPorAcao?.toFixed(2)}; sem DCF: inaplicável com motivo, Graham/Bazin intactos`;
});

console.log('================================================================================');
console.log('RELATÓRIO DE EXECUÇÃO — SUITE DE TESTES VALUATION (52 CENÁRIOS OBRIGATÓRIOS)');
console.log('================================================================================');

const aprovados = results.filter(r => r.status === 'APROVADO');
const reprovados = results.filter(r => r.status === 'REPROVADO');
const naoExecutados = results.filter(r => r.status === 'NÃO EXECUTADO');
const bloqueados = results.filter(r => r.status === 'BLOQUEADO');

results.forEach(r => {
  console.log(`[${r.status}] ${r.id} - ${r.nome}`);
  console.log(`   Evidência: ${r.evidencia}`);
});

console.log('--------------------------------------------------------------------------------');
console.log(`TOTAL: ${results.length} | APROVADO: ${aprovados.length} | REPROVADO: ${reprovados.length} | NÃO EXECUTADO: ${naoExecutados.length} | BLOQUEADO: ${bloqueados.length}`);
console.log('================================================================================');

if (reprovados.length > 0 || naoExecutados.length > 0 || bloqueados.length > 0) {
  process.exit(1);
}
