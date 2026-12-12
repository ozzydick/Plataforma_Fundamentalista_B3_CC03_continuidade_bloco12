/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export * from './types';
export * from './normalizador';
export * from './b3Parser';
export * from './cvmDfpParser';
export * from './cvmFiiParser';
export * from './cvmFiagroParser';
export * from './reconciliador';
export * from './zipExtractor';
export * from './validadorBases';
export * from './amostrasHomologacao';

import { AtivoFundamentalista, FichaFinanceiraCompleta } from '../../types';
import { ServicePersistence } from '../storage';
import { gerarPacotesZipHomologacaoCC03 } from './amostrasHomologacao';
import {
  PreviaImportacaoBasesPublicas,
  ProgressoImportacaoBasePublica,
  RelatorioHomologacaoCC03,
  VinculoIdentidadeAtivo
} from './types';
import {
  EntradaArquivoImportacaoPublica,
  gerarRelatorioHomologacaoCC03,
  processarBasesPublicasParaPrevia
} from './validadorBases';

/**
 * Executa importações no Worker. Possui timeout defensivo, validação do protocolo,
 * limpeza determinística dos handlers e isolamento de falhas no callback visual.
 */
export async function processarPreviaEmWorker(
  params: Parameters<typeof processarBasesPublicasParaPrevia>[0],
  timeoutMs = 15 * 60 * 1000
): Promise<PreviaImportacaoBasesPublicas> {
  if (params.signal?.aborted) throw new Error('Importação cancelada antes do início.');
  if (typeof Worker === 'undefined') return processarBasesPublicasParaPrevia(params);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1_000) {
    throw new Error('Timeout do Worker inválido.');
  }

  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./importacaoBasesPublicas.worker.ts', import.meta.url), { type: 'module' });
    } catch (erro) {
      reject(erro instanceof Error ? erro : new Error(String(erro)));
      return;
    }

    let finalizado = false;
    let recebeuMensagemDoWorker = false;
    let timerCancelamento: ReturnType<typeof setTimeout> | null = null;
    const limpar = () => {
      if (finalizado) return;
      finalizado = true;
      clearTimeout(timer);
      if (timerCancelamento !== null) clearTimeout(timerCancelamento);
      params.signal?.removeEventListener('abort', aoAbortar);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const falhar = (erro: Error) => {
      limpar();
      reject(erro);
    };
    // Contrato de cancelamento (CC03.2, item crítico 5b): a promessa RESOLVE com a
    // prévia cancelada ({ cancelado: true, podeConfirmarImportacao: false }) quando
    // o Worker consegue informar o cancelamento, e só REJEITA quando o Worker não
    // responde. Antes, o abort rejeitava imediatamente ("Importação cancelada pelo
    // usuário."), o que abortava a suíte CC03 no T39 — embora o próprio Worker já
    // produzisse a prévia cancelada. A rejeição imediata é mantida apenas quando o
    // Worker nunca se comunicou (ex.: Worker silencioso, coberto pelo teste W03),
    // pois nesse caso não existe prévia cancelada a devolver. Sem resposta ao
    // CANCELAR em 30 s, desiste-se e rejeita-se com a mensagem de cancelamento.
    const aoAbortar = () => {
      if (finalizado) return;
      if (!recebeuMensagemDoWorker) {
        falhar(new Error('Importação cancelada pelo usuário.'));
        return;
      }
      try {
        worker.postMessage({ tipo: 'CANCELAR' });
      } catch {
        falhar(new Error('Importação cancelada pelo usuário.'));
        return;
      }
      timerCancelamento = setTimeout(() => {
        falhar(new Error('Importação cancelada pelo usuário.'));
      }, 30_000);
    };
    const timer = setTimeout(
      () => falhar(new Error(`Importação excedeu o tempo limite de ${Math.round(timeoutMs / 60_000)} minuto(s).`)),
      timeoutMs
    );

    params.signal?.addEventListener('abort', aoAbortar, { once: true });
    worker.onmessage = (event: MessageEvent) => {
      if (finalizado) return;
      recebeuMensagemDoWorker = true;
      const mensagem = event.data;
      if (!mensagem || typeof mensagem !== 'object' || typeof mensagem.tipo !== 'string') {
        falhar(new Error('O Worker retornou uma mensagem inválida.'));
        return;
      }
      if (mensagem.tipo === 'PROGRESSO') {
        try {
          params.onProgress?.(mensagem.progresso);
        } catch {
          // Falhas de renderização/telemetria não devem interromper a importação.
        }
      } else if (mensagem.tipo === 'RESULTADO' && mensagem.resultado) {
        limpar();
        resolve(mensagem.resultado as PreviaImportacaoBasesPublicas);
      } else if (mensagem.tipo === 'ERRO') {
        falhar(new Error(typeof mensagem.erro === 'string' ? mensagem.erro : 'Falha no Worker de importação.'));
      } else {
        falhar(new Error(`Tipo de mensagem desconhecido do Worker: ${mensagem.tipo}`));
      }
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      falhar(new Error(event.message || 'Falha inesperada no Worker de importação.'));
    };
    worker.onmessageerror = () => falhar(new Error('Não foi possível desserializar a resposta do Worker de importação.'));

    const { signal, onProgress, ...dados } = params;
    try {
      worker.postMessage({ tipo: 'PROCESSAR', params: dados });
    } catch (erro) {
      falhar(erro instanceof Error ? erro : new Error(String(erro)));
    }
  });
}

export const ServiceImportacaoBasesPublicas = {
  /**
    * Processa uma lista de arquivos (.zip, .csv, .txt) de forma incremental (streaming real)
    * sem alterar a Biblioteca nem as Fichas Financeiras antes da confirmação explícita.
    */
  async gerarPrevia(params: {
    arquivos: EntradaArquivoImportacaoPublica[];
    bibliotecaAtual: AtivoFundamentalista[];
    fichasAtuais?: Record<string, FichaFinanceiraCompleta>;
    vinculosManuais?: VinculoIdentidadeAtivo[];
    modoHomologacao?: boolean;
    tamanhoBlocoLeituraBytes?: number;
    tamanhoBatchLinhas?: number;
    limiteMemoriaBytes?: number;
    signal?: AbortSignal;
    onProgress?: (info: ProgressoImportacaoBasePublica) => void;
  }): Promise<PreviaImportacaoBasesPublicas> {
    return processarPreviaEmWorker(params);
  },

  /**
    * Executa a Homologação Obrigatória com os 5 ativos reais (BBAS3, ITUB4, HGLG11, MXRF11, SNAG11)
    * usando os arquivos enviados pelo usuário ou os 5 pacotes ZIP de referência (COTAHIST_D30102026.ZIP,
    * COTAHIST_A2026.ZIP, dfp_cia_aberta_2025.zip, inf_mensal_fii_2026.zip, inf_mensal_fiagro_202609.zip)
    * sem modificar a Biblioteca ativa antes da confirmação explícita.
    */
  async executarHomologacaoCincoAtivosReais(
    bibliotecaAtual: AtivoFundamentalista[],
    fichasAtuais?: Record<string, FichaFinanceiraCompleta>,
    opcoes?: {
      arquivosCustomizados?: EntradaArquivoImportacaoPublica[];
      vinculosManuais?: VinculoIdentidadeAtivo[];
      limiteMemoriaBytes?: number;
      tamanhoBlocoLeituraBytes?: number;
      tamanhoBatchLinhas?: number;
      signal?: AbortSignal;
      onProgress?: (info: ProgressoImportacaoBasePublica) => void;
    }
  ): Promise<{
    previa: PreviaImportacaoBasesPublicas;
    relatorio: RelatorioHomologacaoCC03;
  }> {
    const cloneAntes = JSON.parse(JSON.stringify(bibliotecaAtual));
    const pacotesZip =
      opcoes?.arquivosCustomizados && opcoes.arquivosCustomizados.length > 0
        ? opcoes.arquivosCustomizados
        : gerarPacotesZipHomologacaoCC03();
    const previa = await processarPreviaEmWorker({
      arquivos: pacotesZip,
      bibliotecaAtual,
      fichasAtuais,
      vinculosManuais: opcoes?.vinculosManuais,
      modoHomologacao: true,
      limiteMemoriaBytes: opcoes?.limiteMemoriaBytes ?? 256 * 1024 * 1024,
      tamanhoBlocoLeituraBytes: opcoes?.tamanhoBlocoLeituraBytes,
      tamanhoBatchLinhas: opcoes?.tamanhoBatchLinhas,
      signal: opcoes?.signal,
      onProgress: opcoes?.onProgress
    });
    const relatorio = gerarRelatorioHomologacaoCC03(previa, cloneAntes, bibliotecaAtual);
    return { previa, relatorio };
  },

  /**
    * Confirma e persiste atomicamente os itens aprovados da prévia utilizando a camada
    * transacional da CC02.1.3 (snapshot bruto prévio, preservação de histórico e rollback em caso de falha).
    */
  confirmarImportacaoPrevia(
    previa: PreviaImportacaoBasesPublicas,
    opcoes?: {
      permitirParcial?: boolean;
      simularFalhaHistorico?: boolean;
      simularFalhaGravacao?: boolean;
    }
  ) {
    if (previa.cancelado) {
      return {
        success: false,
        error: 'Operação cancelada pelo usuário; confirmação bloqueada.'
      };
    }
    if (!previa.payloadCompativelPersistencia || !previa.podeConfirmarImportacao) {
      return {
        success: false,
        error: 'A prévia atual não possui registros reconciliados válidos para gravação.'
      };
    }

    return ServicePersistence.executarImportacaoLote(previa.payloadCompativelPersistencia, {
      permitirParcial: opcoes?.permitirParcial ?? false,
      simularFalhaHistorico: opcoes?.simularFalhaHistorico,
      simularFalhaGravacao: opcoes?.simularFalhaGravacao
    });
  }
};
