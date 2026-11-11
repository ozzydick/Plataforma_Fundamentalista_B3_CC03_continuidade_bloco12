/**
 * Worker dedicado para importação de bases públicas B3/CVM.
 * Recebe Blob/Uint8Array por structured clone e mantém o parsing fora da thread da interface.
 */
import { processarBasesPublicasParaPrevia } from './validadorBases';

let controlador: AbortController | null = null;
let ultimoEnvioProgresso = 0;
let progressoPendente: unknown = null;

function enviarProgresso(progresso: unknown, forcar = false) {
  const agora = Date.now();
  progressoPendente = progresso;
  if (!forcar && agora - ultimoEnvioProgresso < 150) return;
  ultimoEnvioProgresso = agora;
  workerScope.postMessage({ tipo: 'PROGRESSO', progresso: progressoPendente });
  progressoPendente = null;
}

const workerScope = globalThis as unknown as { onmessage: ((event: MessageEvent) => void) | null; postMessage: (message: unknown) => void };

workerScope.onmessage = async (event: MessageEvent) => {
  const mensagem = event.data;
  if (mensagem?.tipo === 'CANCELAR') {
    controlador?.abort();
    return;
  }
  if (mensagem?.tipo !== 'PROCESSAR') return;

  controlador = new AbortController();
  try {
    const resultado = await processarBasesPublicasParaPrevia({
      ...mensagem.params,
      signal: controlador.signal,
      onProgress: (progresso) => enviarProgresso(progresso)
    });
    if (progressoPendente) enviarProgresso(progressoPendente, true);
    workerScope.postMessage({ tipo: 'RESULTADO', resultado });
  } catch (erro) {
    workerScope.postMessage({
      tipo: 'ERRO',
      erro: erro instanceof Error ? erro.message : String(erro)
    });
  } finally {
    controlador = null;
  }
};
