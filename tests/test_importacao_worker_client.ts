import { processarPreviaEmWorker } from '../src/services/importacaoBasesPublicas/index';

let passed = 0;
let failed = 0;
function assert(ok: boolean, id: string, message: string) {
  if (ok) {
    passed++;
    console.log(`PASS ${id}: ${message}`);
  } else {
    failed++;
    console.error(`FAIL ${id}: ${message}`);
  }
}

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  static behavior: 'result' | 'malformed' | 'silent' | 'progress-result' = 'result';
  static ultimaInstancia: FakeWorker | null = null;
  constructor() { FakeWorker.ultimaInstancia = this; }
  postMessage() {
    if (FakeWorker.behavior === 'silent') return;
    queueMicrotask(() => {
      if (FakeWorker.behavior === 'malformed') {
        this.onmessage?.({ data: null } as MessageEvent);
      } else if (FakeWorker.behavior === 'progress-result') {
        this.onmessage?.({ data: { tipo: 'PROGRESSO', progresso: { percentualGeral: 10 } } } as MessageEvent);
        this.onmessage?.({ data: { tipo: 'RESULTADO', resultado: { podeConfirmarImportacao: false } } } as MessageEvent);
      } else {
        this.onmessage?.({ data: { tipo: 'RESULTADO', resultado: { podeConfirmarImportacao: false } } } as MessageEvent);
      }
    });
  }
  terminate() { this.terminated = true; }
}

async function run() {
  const originalWorker = globalThis.Worker;
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: FakeWorker });
  try {
    FakeWorker.behavior = 'result';
    const resultado = await processarPreviaEmWorker({ arquivos: [], bibliotecaAtual: [] } as any, 2_000);
    assert(
      resultado.podeConfirmarImportacao === false && FakeWorker.ultimaInstancia?.terminated === true,
      'W01',
      'recebe resultado válido e encerra o Worker liberando seus recursos'
    );

    FakeWorker.behavior = 'malformed';
    let mensagemInvalidaRejeitada = false;
    try {
      await processarPreviaEmWorker({ arquivos: [], bibliotecaAtual: [] } as any, 2_000);
    } catch (erro) {
      mensagemInvalidaRejeitada = String(erro).includes('mensagem inválida');
    }
    assert(mensagemInvalidaRejeitada, 'W02', 'rejeita protocolo inválido em vez de permanecer aguardando');

    FakeWorker.behavior = 'silent';
    const controller = new AbortController();
    const pendente = processarPreviaEmWorker({ arquivos: [], bibliotecaAtual: [], signal: controller.signal } as any, 2_000);
    controller.abort();
    let cancelamentoRejeitado = false;
    try { await pendente; } catch (erro) { cancelamentoRejeitado = String(erro).includes('cancelada'); }
    assert(
      cancelamentoRejeitado && FakeWorker.ultimaInstancia?.terminated === true,
      'W03',
      'cancelamento encerra a promessa e termina imediatamente o Worker'
    );

    FakeWorker.behavior = 'progress-result';
    let resultadoComCallbackFalho = false;
    try {
      const resultadoCallback = await processarPreviaEmWorker(
        { arquivos: [], bibliotecaAtual: [], onProgress: () => { throw new Error('falha visual simulada'); } } as any,
        2_000
      );
      resultadoComCallbackFalho = resultadoCallback.podeConfirmarImportacao === false;
    } catch { resultadoComCallbackFalho = false; }
    assert(
      resultadoComCallbackFalho,
      'W05',
      'falha no callback visual de progresso não interrompe o processamento nem impede o resultado final'
    );

    FakeWorker.behavior = 'silent';
    let timeoutRejeitado = false;
    try {
      await processarPreviaEmWorker({ arquivos: [], bibliotecaAtual: [] } as any, 1_000);
    } catch (erro) { timeoutRejeitado = String(erro).includes('tempo limite'); }
    assert(
      timeoutRejeitado && FakeWorker.ultimaInstancia?.terminated === true,
      'W04',
      'timeout rejeita a operação e termina o Worker para evitar processamento preso'
    );
  } finally {
    Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: originalWorker });
  }
  console.log(`Worker client: ${passed} aprovado(s), ${failed} reprovado(s).`);
  if (failed > 0) process.exitCode = 1;
}

run().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
