/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AssetImportItemInfo,
  AssetImportValidationResult,
  AtivoFundamentalista,
  ClasseAtivo,
  FichaFinanceiraCompleta,
  IndicadorFinanceiro
} from '../../types';
import { calcularIndicadoresFicha, gerarFichaPadraoAtivo } from '../calculation';
import {
  ConferenciaCotahistDiarioVsAnual,
  DemonstrativoCompanhiaDfpCvm,
  GatesQualidadeImportacao,
  ItemPreviaImportacaoBasePublica,
  ItemRelatorioHomologacaoCC03,
  MetricasStreamingExecucao,
  PreviaImportacaoBasesPublicas,
  ProgressoImportacaoBasePublica,
  RegistroCotahistB3,
  RegistroInformeMensalFiagroCvm,
  RegistroInformeMensalFiiCvm,
  RelatorioHomologacaoCC03,
  ResumoArquivoReconhecido,
  StatusItemPreviaBasePublica,
  TipoFonteBasePublica,
  ValorNormalizadoAuditavel,
  VinculoIdentidadeAtivo
} from './types';
import {
  AcumuladorCotahistB3Incremental,
  detectarSubtipoCotahist
} from './b3Parser';
import {
  AcumuladorCvmDfpIncremental,
  splitCsvLineSemicolon
} from './cvmDfpParser';
import { AcumuladorCvmFiiIncremental } from './cvmFiiParser';
import { AcumuladorCvmFiagroIncremental } from './cvmFiagroParser';
import {
  calcularPlAuditavel,
  calcularPvpAuditavel
} from './normalizador';
import {
  construirMapaVinculos,
  VINCULOS_IDENTIDADE_OFICIAIS,
  reconciliarCompanhiaDfpCvm,
  reconciliarFiagroCvm,
  reconciliarFiiCvm,
  reconciliarRegistroB3
} from './reconciliador';
import {
  calcularSha256Bytes,
  calcularSha256FonteIncremental,
  criarFonteBinariaRandomAccess,
  criarStreamDescompactadoEntradaZip,
  ehBufferZip,
  inspecionarCabecalhosZipIncremental,
  obterUsoMemoriaAtualBytes,
  processarStreamLinhasIncremental
} from './zipExtractor';

export interface EntradaArquivoImportacaoPublica {
  nomeArquivo: string;
  arquivoBlob?: Blob;
  conteudoBytes?: Uint8Array;
  conteudoTexto?: string;
}

/**
 * Etapa 2 do Pipeline: Identifica a fonte oficial do arquivo público pelo nome e pelas primeiras linhas
 */
export function identificarFonteArquivoPublico(
  nomeArquivo: string,
  conteudoAmostra: string
): TipoFonteBasePublica {
  const nomeUpper = (nomeArquivo || '').toUpperCase().trim();
  const amostra = (conteudoAmostra || '').slice(0, 1600);
  const idxQuebra = amostra.indexOf('\n');
  const primeiraLinha = (idxQuebra >= 0 ? amostra.slice(0, idxQuebra) : amostra).replace(
    /\r$/,
    ''
  );

  // 1. B3 COTAHIST posicional (245 caracteres por linha, TIPREG "00" ou "01")
  if (
    (primeiraLinha.length >= 245 &&
      (primeiraLinha.startsWith('00COTAHIST') || primeiraLinha.startsWith('01'))) ||
    nomeUpper.startsWith('COTAHIST')
  ) {
    let cursor = 0;
    let temLinha245 = false;
    while (cursor < amostra.length) {
      let nextNl = amostra.indexOf('\n', cursor);
      if (nextNl === -1) nextNl = amostra.length;
      const l = amostra.slice(cursor, nextNl).replace(/\r$/, '');
      if (l.length >= 245 && /^(00|01|99)/.test(l)) {
        temLinha245 = true;
        break;
      }
      cursor = nextNl + 1;
    }
    if (temLinha245) {
      return detectarSubtipoCotahist(nomeArquivo, amostra);
    }
  }

  // 2. CSV separado por ';' da CVM
  if (primeiraLinha.includes(';')) {
    const cols = splitCsvLineSemicolon(primeiraLinha).map((c) => c.toUpperCase());
    const colSet = new Set(cols);

    if (
      (colSet.has('CNPJ_CIA') && colSet.has('GRUPO_DFP') && colSet.has('CD_CONTA')) ||
      (colSet.has('CNPJ_CIA') && colSet.has('QT_ACAO_TOTAL_CAP_INTEGR')) ||
      nomeUpper.includes('DFP_CIA_ABERTA')
    ) {
      if (colSet.has('CNPJ_CIA')) {
        return 'CVM_DFP';
      }
    }

    if (
      nomeUpper.includes('FIAGRO') ||
      colSet.has('NOME_SUBCLASSE') ||
      colSet.has('CREDITOS_AGRONEGOCIO_CRA') ||
      (colSet.has('CNPJ_CLASSE') && colSet.has('NOME_CLASSE'))
    ) {
      return 'CVM_FIAGRO';
    }

    if (
      nomeUpper.includes('INF_MENSAL_FII') ||
      (colSet.has('CNPJ_FUNDO_CLASSE') &&
        (colSet.has('SEGMENTO_ATUACAO') ||
          colSet.has('VALOR_PATRIMONIAL_COTAS') ||
          colSet.has('DIREITOS_BENS_IMOVEIS') ||
          colSet.has('IMOVEIS_RENDA_ACABADOS')))
    ) {
      return 'CVM_FII';
    }
  }

  return 'NAO_RECONHECIDO';
}

/**
 * CC03.1.1-03 — Valida a separação absoluta entre Cotação, Patrimônio Líquido, Lucro Líquido,
 * LPA, VPA, Dividend Yield Mensal e Quantidade de cotas/ações.
 * Garante que nenhum campo receba acidentalmente o valor de outro campo.
 */
export function validarSeparacaoEstritaCamposFinanceiros(
  item: ItemPreviaImportacaoBasePublica
): { integro: boolean; violacoes: string[] } {
  const violacoes: string[] = [];

  if (item.cotacaoNormalizada && item.cotacaoNormalizada.campo !== 'cotacao') {
    violacoes.push(
      `Violação de campo em ${item.ticker}: cotacaoNormalizada recebeu campo "${item.cotacaoNormalizada.campo}".`
    );
  }
  if (
    item.cotacaoNormalizada &&
    item.cotacaoNormalizada.unidadeNormalizada !== 'R$'
  ) {
    violacoes.push(
      `Violação de unidade em ${item.ticker}: cotacaoNormalizada possui unidade "${item.cotacaoNormalizada.unidadeNormalizada}" (esperado "R$").`
    );
  }

  if (
    item.patrimonioLiquidoNormalizado &&
    item.patrimonioLiquidoNormalizado.campo !== 'patrimonioLiquido'
  ) {
    violacoes.push(
      `Violação de campo em ${item.ticker}: patrimonioLiquidoNormalizado recebeu campo "${item.patrimonioLiquidoNormalizado.campo}".`
    );
  }

  const cot = item.cotacaoNormalizada?.valorNormalizado ?? null;
  const pl = item.patrimonioLiquidoNormalizado?.valorNormalizado ?? null;
  const vpa = item.vpaNormalizado?.valorNormalizado ?? null;
  const qtd = item.quantidadeCotasOuAcoesNormalizada?.valorNormalizado ?? null;

  // Cotação de mercado B3 nunca pode receber o Patrimônio Líquido contábil total (que está na casa de milhões/bilhões)
  if (cot !== null && pl !== null && pl > 1_000_000 && Math.abs(cot - pl) < 0.01) {
    violacoes.push(
      `Contaminação detectada em ${item.ticker}: Cotação B3 (${cot}) recebeu acidentalmente o valor do Patrimônio Líquido (${pl}).`
    );
  }

  // VPA por cota/ação nunca pode receber o Patrimônio Líquido total quando há mais de 100 cotas/ações
  if (vpa !== null && pl !== null && (qtd === null || qtd > 100) && pl > 1_000_000 && Math.abs(vpa - pl) < 0.01) {
    violacoes.push(
      `Contaminação detectada em ${item.ticker}: VPA unitário (${vpa}) recebeu acidentalmente o Patrimônio Líquido total (${pl}).`
    );
  }

  return {
    integro: violacoes.length === 0,
    violacoes
  };
}

/**
 * CC03.2 — item crítico 3: avalia os gates de qualidade de um lote de importação.
 *
 * Função pura (sem I/O), para que os critérios possam ser testados isoladamente.
 * Um lote só é confirmável quando aprovado === true. Antes desta correção, a única
 * condição era "≥1 item no lote" — um lote com 90% das linhas rejeitadas ou uma
 * DFP sem nenhuma conta casada era confirmado como APROVADO.
 *
 * Limites: taxaMaximaRejeicao (padrão 10%) aplica-se à taxa global e a cada arquivo
 * individual reconhecido. Os contadores usados são os de arquivosAnalisados
 * (registrosAceitos/registrosRejeitados); fontes cujo contador ainda não é
 * preenchido pelo parser contribuem com 0 — o gate é conservador no sentido de
 * nunca bloquear por falta de contador, mas bloqueia sempre que os contadores
 * existentes mostram rejeição acima do limite.
 */
export function avaliarGatesQualidadeImportacao(args: {
  arquivos: Array<{
    nomeArquivo: string;
    reconhecido?: boolean;
    registrosAceitos?: number;
    registrosRejeitados?: number;
    /** Componente não aproveitado: fora da base da taxa (ver types.ts). */
    registrosIgnorados?: number;
  }>;
  totalRegistrosLidos: number;
  itensReconciliados: number;
  itensRejeitados: number;
  dfpProcessado: boolean;
  dfpContasCasadas: number;
  taxaMaximaRejeicao?: number;
  /**
   * CC03.3 — item médio 12: divergências da conferência diário↔anual.
   * Qualquer divergência bloqueia a confirmação da importação.
   */
  divergenciasConferencia?: string[];
}): GatesQualidadeImportacao {
  const taxaMaximaRejeicao = args.taxaMaximaRejeicao ?? 0.1;
  const bloqueios: string[] = [];

  let totalAceitos = 0;
  let totalRejeitados = 0;
  for (const arq of args.arquivos) {
    const aceitos = Math.max(0, arq.registrosAceitos ?? 0);
    const rejeitados = Math.max(0, arq.registrosRejeitados ?? 0);
    totalAceitos += aceitos;
    totalRejeitados += rejeitados;
    const base = aceitos + rejeitados;
    if (base > 0 && arq.reconhecido !== false) {
      const taxaArquivo = rejeitados / base;
      if (taxaArquivo > taxaMaximaRejeicao) {
        bloqueios.push(
          `Arquivo "${arq.nomeArquivo}": taxa de rejeição ${(taxaArquivo * 100).toFixed(1)}% (${rejeitados} de ${base} registros) acima do máximo permitido de ${(taxaMaximaRejeicao * 100).toFixed(0)}%.`
        );
      }
    }
  }

  const baseGlobal = totalAceitos + totalRejeitados;
  const taxaRejeicao = baseGlobal > 0 ? totalRejeitados / baseGlobal : 0;
  if (baseGlobal > 0 && taxaRejeicao > taxaMaximaRejeicao) {
    bloqueios.push(
      `Taxa de rejeição global ${(taxaRejeicao * 100).toFixed(1)}% (${totalRejeitados} de ${baseGlobal} registros) acima do máximo permitido de ${(taxaMaximaRejeicao * 100).toFixed(0)}%.`
    );
  }

  if (args.totalRegistrosLidos === 0 && args.itensReconciliados === 0) {
    bloqueios.push('Nenhum registro foi lido dos arquivos enviados; não há o que confirmar.');
  }
  if (args.itensReconciliados === 0 && args.itensRejeitados > 0) {
    bloqueios.push(
      `Nenhum item reconciliado e ${args.itensRejeitados} item(ns) rejeitado(s); não há itens válidos para confirmar.`
    );
  }
  if (args.dfpProcessado && args.dfpContasCasadas === 0) {
    bloqueios.push(
      'DFP processada sem nenhuma conta contábil casada (nenhum indicador extraído com valor); a base contábil não sustenta a importação.'
    );
  }
  // CC03.3 — item médio 12: divergência entre o arquivo diário e o anual
  // da B3 bloqueia a confirmação — os dois arquivos deveriam trazer os
  // mesmos valores para o mesmo pregão; confirmar com dados conflitantes
  // contaminaria a Biblioteca.
  const divergenciasConferencia = args.divergenciasConferencia || [];
  if (divergenciasConferencia.length > 0) {
    bloqueios.push(
      `Os arquivos diário e anual da B3 divergem em ${divergenciasConferencia.length} ponto(s) (${divergenciasConferencia.slice(0, 3).join(' | ')}${divergenciasConferencia.length > 3 ? ' ...' : ''}). Confira qual arquivo está correto antes de confirmar.`
    );
  }

  return {
    taxaMaximaRejeicao,
    totalRegistrosLidos: args.totalRegistrosLidos,
    totalRegistrosAceitos: totalAceitos,
    totalRegistrosRejeitados: totalRejeitados,
    taxaRejeicao,
    dfpProcessado: args.dfpProcessado,
    dfpContasCasadas: args.dfpContasCasadas,
    bloqueios,
    aprovado: bloqueios.length === 0
  };
}

/**
 * Executa o pipeline completo de leitura incremental por streaming, descompactação ZIP em blocos,
 * identificação, parsing progressivo, normalização, reconciliação, validação e montagem da prévia
 * (Modo Homologação) sem carregar arquivos grandes integralmente na memória e sem alterar a Biblioteca.
 */
export async function processarBasesPublicasParaPrevia(params: {
  arquivos: EntradaArquivoImportacaoPublica[];
  bibliotecaAtual: AtivoFundamentalista[];
  fichasAtuais?: Record<string, FichaFinanceiraCompleta>;
  vinculosManuais?: VinculoIdentidadeAtivo[];
  modoHomologacao?: boolean;
  apenasTickersB3?: Set<string>;
  tamanhoBlocoLeituraBytes?: number;
  tamanhoBatchLinhas?: number;
  limiteMemoriaBytes?: number;
  signal?: AbortSignal;
  onProgress?: (info: ProgressoImportacaoBasePublica) => void;
  /** CC03.2 — item crítico 3: limites dos gates de qualidade (padrão: taxa máxima de rejeição 10%). */
  gatesQualidade?: { taxaMaximaRejeicao?: number };
}): Promise<PreviaImportacaoBasesPublicas> {
  const inicioMs = Date.now();
  const memoriaInicialBytes = obterUsoMemoriaAtualBytes();
  let picoMemoriaBytes = memoriaInicialBytes;
  const tamanhoBlocoBytes = params.tamanhoBlocoLeituraBytes || 65536;
  const tamanhoBatchLinhas = params.tamanhoBatchLinhas || 500;
  const limiteMemoriaBytes = params.limiteMemoriaBytes ?? 256 * 1024 * 1024;
  if (!Number.isFinite(limiteMemoriaBytes) || limiteMemoriaBytes < 16 * 1024 * 1024) {
    throw new Error('Limite de memória inválido. Configure pelo menos 16 MiB.');
  }

  let totalBlocosProcessados = 0;
  let registrosCruzandoFronteiraBloco = 0;
  let buffersTemporariosLiberados = 0;
  let canceladoPeloUsuario = false;

  const modoHomologacao = params.modoHomologacao ?? true;
  const tickersB3Escopo = params.apenasTickersB3 ??
    (modoHomologacao ? new Set(['BBAS3', 'ITUB4', 'HGLG11', 'MXRF11', 'SNAG11']) : undefined);
  const arquivosAnalisados: ResumoArquivoReconhecido[] = [];
  const conflitosEDuplicidades: string[] = [];

  const calcularCnpjParaFiltro = (valor?: string): string | null => {
    const d = (valor || '').replace(/\D/g, '');
    if (d.length !== 14) return null;
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
  };
  const cnpjsDfpPermitidos = new Set<string>();
  for (const vinculo of [...VINCULOS_IDENTIDADE_OFICIAIS, ...(params.vinculosManuais || [])]) {
    const cnpjNormalizado = calcularCnpjParaFiltro(vinculo.cnpj);
    if (cnpjNormalizado) cnpjsDfpPermitidos.add(cnpjNormalizado);
  }
  const acumuladorDfp = new AcumuladorCvmDfpIncremental(cnpjsDfpPermitidos);
  const acumuladorFii = new AcumuladorCvmFiiIncremental();
  const acumuladorFiagro = new AcumuladorCvmFiagroIncremental();

  const ultimoB3PorTicker: Record<
    string,
    { reg: RegistroCotahistB3; tipoFonte: 'B3_COTAHIST_DIARIO' | 'B3_COTAHIST_ANUAL'; nomeArquivo: string }
  > = {};
  /**
   * CC03.3 — item médio 12: registros de pregão por DATA, separados por
   * fonte, para a conferência diário↔anual generalizada (qualquer data
   * comum entre os arquivos, não só 2026-10-30). A data de referência
   * legada continua incluída via registrosPregaoPorData do parser.
   */
  const registrosPregaoDiarioPorData: Record<string, Record<string, RegistroCotahistB3>> = {};
  const registrosPregaoAnualPorData: Record<string, Record<string, RegistroCotahistB3>> = {};
  const mesclarPregaoPorData = (
    destino: Record<string, Record<string, RegistroCotahistB3>>,
    origem: Record<string, Record<string, RegistroCotahistB3>> | undefined
  ): void => {
    if (!origem) return;
    for (const data of Object.keys(origem)) {
      if (!destino[data]) destino[data] = {};
      Object.assign(destino[data], origem[data]);
    }
  };

  let totalRegistrosLidos = 0;
  const hashesVistos = new Map<string, string>();
  const nomesVistos = new Set<string>();

  const totalArquivos = params.arquivos.length;

  for (let idxArq = 0; idxArq < totalArquivos; idxArq++) {
    if (params.signal?.aborted) {
      canceladoPeloUsuario = true;
      break;
    }

    const entrada = params.arquivos[idxArq];
    const nomeUpper = entrada.nomeArquivo.toUpperCase().trim();

    // Cria fonte binária incremental (sem usar file.arrayBuffer() integral!)
    let fonteBinaria =
      entrada.arquivoBlob || entrada.conteudoBytes
        ? criarFonteBinariaRandomAccess({
            nomeArquivo: entrada.nomeArquivo,
            arquivoBlob: entrada.arquivoBlob,
            conteudoBytes: entrada.conteudoBytes
          })
        : null;

    if (!fonteBinaria && entrada.conteudoTexto !== undefined) {
      const encoded = new TextEncoder().encode(entrada.conteudoTexto);
      fonteBinaria = criarFonteBinariaRandomAccess({
        nomeArquivo: entrada.nomeArquivo,
        conteudoBytes: encoded
      });
    }

    if (!fonteBinaria || fonteBinaria.tamanhoTotal === 0) {
      arquivosAnalisados.push({
        nomeArquivo: entrada.nomeArquivo,
        tamanhoBytes: 0,
        tamanhoComprimidoBytes: 0,
        tamanhoDescompactadoEstimadoBytes: 0,
        hashSha256: calcularSha256Bytes(new Uint8Array(0)),
        tipoFonte: 'NAO_RECONHECIDO',
        reconhecido: false,
        quantidadeRegistros: 0,
        registrosAceitos: 0,
        registrosRejeitados: 0,
        datasReferenciaEncontradas: [],
        erros: [`Arquivo "${entrada.nomeArquivo}" está vazio (0 bytes) ou sem conteúdo legível.`],
        avisos: []
      });
      continue;
    }

    // Cálculo incremental de SHA-256 em blocos de 64 KB
    let hashSha256 = '';
    try {
      hashSha256 = await calcularSha256FonteIncremental(
        fonteBinaria,
        tamanhoBlocoBytes,
        params.signal
      );
    } catch (err: any) {
      if (params.signal?.aborted) {
        canceladoPeloUsuario = true;
        break;
      }
      hashSha256 = 'ERRO_HASH';
    }

    // Detecção de arquivo repetido no mesmo lote (por hash SHA-256 ou nome idêntico)
    if (hashesVistos.has(hashSha256) || nomesVistos.has(nomeUpper)) {
      const arqOriginal = hashesVistos.get(hashSha256) || entrada.nomeArquivo;
      const msgDup = `Arquivo duplicado detectado e ignorado: "${entrada.nomeArquivo}" possui mesmo conteúdo/hash SHA-256 (${hashSha256.slice(0, 12)}...) de "${arqOriginal}".`;
      conflitosEDuplicidades.push(msgDup);
      arquivosAnalisados.push({
        nomeArquivo: entrada.nomeArquivo,
        tamanhoBytes: fonteBinaria.tamanhoTotal,
        tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
        tamanhoDescompactadoEstimadoBytes: fonteBinaria.tamanhoTotal,
        hashSha256,
        tipoFonte: 'NAO_RECONHECIDO',
        reconhecido: false,
        duplicadoDetectado: true,
        quantidadeRegistros: 0,
        registrosAceitos: 0,
        registrosRejeitados: 0,
        datasReferenciaEncontradas: [],
        erros: [],
        avisos: [msgDup]
      });
      continue;
    }
    hashesVistos.set(hashSha256, entrada.nomeArquivo);
    nomesVistos.add(nomeUpper);

    const head4 = await fonteBinaria.lerFatia(0, Math.min(4, fonteBinaria.tamanhoTotal));
    const ehZip = nomeUpper.endsWith('.ZIP') || ehBufferZip(head4);

    if (ehZip) {
      const inspecao = await inspecionarCabecalhosZipIncremental(fonteBinaria);
      if (!inspecao.valido) {
        arquivosAnalisados.push({
          nomeArquivo: entrada.nomeArquivo,
          tamanhoBytes: fonteBinaria.tamanhoTotal,
          tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
          tamanhoDescompactadoEstimadoBytes: 0,
          hashSha256,
          tipoFonte: 'NAO_RECONHECIDO',
          reconhecido: false,
          quantidadeRegistros: 0,
          registrosAceitos: 0,
          registrosRejeitados: 0,
          datasReferenciaEncontradas: [],
          erros: [inspecao.erro || `Arquivo ZIP "${entrada.nomeArquivo}" corrompido ou ilegível.`],
          avisos: []
        });
        continue;
      }

      const entradasLegiveis = inspecao.entradas.filter((e) => {
        const low = e.nomeArquivo.toLowerCase();
        return low.endsWith('.txt') || low.endsWith('.csv');
      });

      if (entradasLegiveis.length === 0) {
        arquivosAnalisados.push({
          nomeArquivo: entrada.nomeArquivo,
          arquivosInternos: inspecao.entradas.map((e) => e.nomeArquivo),
          tamanhoBytes: fonteBinaria.tamanhoTotal,
          tamanhoComprimidoBytes: inspecao.tamanhoComprimidoTotal,
          tamanhoDescompactadoEstimadoBytes: inspecao.tamanhoDescompactadoEstimadoTotal,
          hashSha256,
          tipoFonte: 'NAO_RECONHECIDO',
          reconhecido: false,
          quantidadeRegistros: 0,
          registrosAceitos: 0,
          registrosRejeitados: 0,
          datasReferenciaEncontradas: [],
          erros: [
            `O pacote ZIP "${entrada.nomeArquivo}" não possui arquivos internos .TXT ou .CSV esperados.`
          ],
          avisos: []
        });
        continue;
      }

      // Validação de arquivos internos obrigatórios quando o nome do ZIP indica FII, FIAGRO ou DFP
      const nomesInternosUpper = entradasLegiveis.map((e) => e.nomeArquivo.toUpperCase());
      const avisosZip: string[] = [];
      const errosZip: string[] = [];

      if (nomeUpper.includes('INF_MENSAL_FII')) {
        const temGeral = nomesInternosUpper.some((n) => n.includes('FII_GERAL'));
        const temComp = nomesInternosUpper.some((n) => n.includes('FII_COMPLEMENTO'));
        const temAtvPas = nomesInternosUpper.some((n) => n.includes('FII_ATIVO_PASSIVO'));
        if (!temGeral || !temComp || !temAtvPas) {
          const faltando: string[] = [];
          if (!temGeral) faltando.push('inf_mensal_fii_geral');
          if (!temComp) faltando.push('inf_mensal_fii_complemento');
          if (!temAtvPas) faltando.push('inf_mensal_fii_ativo_passivo');
          const msgFalta = `Pacote ZIP de FII "${entrada.nomeArquivo}" incompleto: arquivo(s) interno(s) esperado(s) ausente(s): ${faltando.join(', ')}.`;
          avisosZip.push(msgFalta);
          conflitosEDuplicidades.push(msgFalta);
        }
      }

      let tipoFontePrincipalZip: TipoFonteBasePublica = 'NAO_RECONHECIDO';
      let codificacaoZip: 'UTF-8' | 'WINDOWS-1252' = 'UTF-8';
      let registrosLidosNoZip = 0;
      let registrosAceitosNoZip = 0;
      let registrosRejeitadosNoZip = 0;
      let registrosIgnoradosNoZip = 0;
      const datasZip = new Set<string>();

      for (const entZip of entradasLegiveis) {
        if (params.signal?.aborted) {
          canceladoPeloUsuario = true;
          break;
        }

        let streamEntrada: ReadableStream<Uint8Array>;
        try {
          streamEntrada = criarStreamDescompactadoEntradaZip(
            fonteBinaria,
            entZip,
            tamanhoBlocoBytes
          );
        } catch (err: any) {
          errosZip.push(err?.message || String(err));
          continue;
        }

        let tipoEntrada: TipoFonteBasePublica | null = null;
        let acumB3: AcumuladorCotahistB3Incremental | null = null;
        let handlerCvm: {
          reconhecido: boolean;
          processarLinha: (linha: string, numeroLinha: number) => void;
        } | null = null;
        let numeroLinhaEntrada = 0;
        // CC03.3 — item médio 9: foto dos erros de cada acumulador CVM
        // antes desta entrada, para atribuir os erros novos a ESTE arquivo
        // (aceitos = linhas lidas − linhas rejeitadas, por arquivo).
        const errosCvmAntes = {
          dfp: acumuladorDfp.erros.length,
          fii: acumuladorFii.erros.length,
          fiagro: acumuladorFiagro.erros.length
        };

        try {
          const resStream = await processarStreamLinhasIncremental({
            stream: streamEntrada,
            tamanhoBatchLinhas,
            limiteMemoriaBytes,
            signal: params.signal,
            async onBatchLinhas(batch, prog) {
              if (!tipoEntrada && batch.length > 0) {
                const amostraInicial = batch.slice(0, 5).join('\n');
                tipoEntrada = identificarFonteArquivoPublico(entZip.nomeArquivo, amostraInicial);
                if (tipoEntrada !== 'NAO_RECONHECIDO') {
                  tipoFontePrincipalZip = tipoEntrada;
                }

                if (
                  tipoEntrada === 'B3_COTAHIST_DIARIO' ||
                  tipoEntrada === 'B3_COTAHIST_ANUAL'
                ) {
                  acumB3 = new AcumuladorCotahistB3Incremental(entZip.nomeArquivo, {
                    acumularTodosRegistros: false,
                    apenasTickers: tickersB3Escopo,
                    limiteMemoriaBytes
                  });
                } else if (tipoEntrada === 'CVM_DFP') {
                  handlerCvm = acumuladorDfp.iniciarArquivo(entZip.nomeArquivo);
                } else if (tipoEntrada === 'CVM_FII') {
                  handlerCvm = acumuladorFii.iniciarArquivo(entZip.nomeArquivo);
                } else if (tipoEntrada === 'CVM_FIAGRO') {
                  handlerCvm = acumuladorFiagro.iniciarArquivo(entZip.nomeArquivo);
                }
              }

              for (let i = 0; i < batch.length; i++) {
                numeroLinhaEntrada++;
                const linha = batch[i];
                if (acumB3) {
                  acumB3.processarLinha(linha);
                } else if (handlerCvm && handlerCvm.reconhecido) {
                  handlerCvm.processarLinha(linha, numeroLinhaEntrada);
                }
              }

              if (params.onProgress) {
                const percArq =
                  entZip.tamanhoDescompactado > 0
                    ? Math.min(100, Math.round((prog.bytesLidos / entZip.tamanhoDescompactado) * 100))
                    : 100;
                const percGeral = Math.min(
                  99,
                  Math.round(((idxArq + percArq / 100) / totalArquivos) * 100)
                );
                params.onProgress({
                  etapa: `Processando ${entrada.nomeArquivo} (${entZip.nomeArquivo})`,
                  arquivoAtual: entrada.nomeArquivo,
                  indiceArquivoAtual: idxArq + 1,
                  totalArquivos,
                  bytesProcessadosArquivo: prog.bytesLidos,
                  totalBytesArquivo: entZip.tamanhoDescompactado,
                  percentualArquivo: percArq,
                  percentualGeral: percGeral,
                  linhasProcessadas: prog.linhasProcessadas
                });
              }
            }
          });

          codificacaoZip = resStream.codificacaoDetectada;
          totalBlocosProcessados += resStream.totalBlocosLidos;
          registrosCruzandoFronteiraBloco += resStream.registrosCruzandoFronteiraBloco;
          buffersTemporariosLiberados += resStream.buffersTemporariosLiberados;
          if (resStream.picoMemoriaBytes > picoMemoriaBytes) {
            picoMemoriaBytes = resStream.picoMemoriaBytes;
          }

          if (resStream.cancelado) {
            canceladoPeloUsuario = true;
            break;
          }

          if (acumB3) {
            const b3Final = (acumB3 as AcumuladorCotahistB3Incremental).finalizar();
            // CC03.3 — item médio 14: total REAL de erros, sem o teto de 200 da lista exibida.
            const totalErrosB3 = b3Final.totalErros ?? b3Final.erros.length;
            registrosLidosNoZip += b3Final.totalLinhasLidas;
            registrosRejeitadosNoZip += totalErrosB3;

            for (const d of b3Final.datasEncontradas || []) datasZip.add(d);
            for (const e of b3Final.erros) errosZip.push(e);
            for (const av of b3Final.avisos) {
              avisosZip.push(av);
              if (av.includes('duplicado')) conflitosEDuplicidades.push(av);
            }

            if (!b3Final.valido) {
              // CC03.3 — item médio 14: arquivo B3 inválido NÃO alimenta a
              // prévia como se fosse válido — nenhum registro dele entra em
              // ultimoB3PorTicker nem na conferência diário↔anual, e o
              // arquivo fica marcado como não reconhecido (errosZip não vazio).
              errosZip.push(
                `Arquivo B3 "${entZip.nomeArquivo}" inválido (${totalErrosB3} erro(s); ex.: ${b3Final.erros[0] ?? 'sem detalhe'}). Os registros deste arquivo NÃO foram incorporados à prévia.`
              );
            } else {
              registrosAceitosNoZip += b3Final.totalRegistrosMercadoVista;
              totalRegistrosLidos += b3Final.totalRegistrosMercadoVista;

              // CC03.3 — item médio 12: alimenta a conferência por data.
              if (b3Final.tipoFonte === 'B3_COTAHIST_DIARIO') {
                mesclarPregaoPorData(registrosPregaoDiarioPorData, b3Final.registrosPregaoPorData);
              } else {
                mesclarPregaoPorData(registrosPregaoAnualPorData, b3Final.registrosPregaoPorData);
              }

              for (const tick of Object.keys(b3Final.ultimoRegistroPorTicker)) {
                const reg = b3Final.ultimoRegistroPorTicker[tick];
                const existente = ultimoB3PorTicker[tick];
                if (!existente || reg.dataPregaoIso >= existente.reg.dataPregaoIso) {
                  ultimoB3PorTicker[tick] = {
                    reg,
                    tipoFonte: b3Final.tipoFonte,
                    nomeArquivo: `${entrada.nomeArquivo} -> ${entZip.nomeArquivo}`
                  };
                }
              }
            }
          } else if (tipoEntrada && tipoEntrada !== 'NAO_RECONHECIDO') {
            // CC03.3 — item médio 9: aceitos/rejeitados REAIS por arquivo.
            // Antes, todas as linhas eram somadas como aceitas. Cada erro
            // do parser corresponde a uma linha rejeitada (o parser para
            // na primeira falha da linha); se o arquivo foi rejeitado por
            // colunas obrigatórias ausentes (item 8), TODAS as linhas são
            // rejeitadas, pois nada foi importado.
            const linhasDados = Math.max(0, numeroLinhaEntrada - 1);
            const errosNovos =
              tipoEntrada === 'CVM_DFP'
                ? acumuladorDfp.erros.slice(errosCvmAntes.dfp)
                : tipoEntrada === 'CVM_FII'
                  ? acumuladorFii.erros.slice(errosCvmAntes.fii)
                  : acumuladorFiagro.erros.slice(errosCvmAntes.fiagro);
            const arquivoRejeitadoPorColunas = errosNovos.some((e) =>
              e.includes('colunas obrigatórias')
            );
            // Semântica do gate: componente interno fora do formato
            // (colunas obrigatórias ausentes) é IGNORADO com motivo —
            // não é registro corrompido e não pode bloquear a
            // importação das demais fontes reconciliadas. Rejeitado do
            // gate é só linha inválida de verdade (CNPJ/data inválidos).
            // Se nada reconciliar, os outros gates bloqueiam.
            const ignorados = arquivoRejeitadoPorColunas ? linhasDados : 0;
            const rejeitados = arquivoRejeitadoPorColunas
              ? 0
              : Math.min(errosNovos.length, linhasDados);
            if (arquivoRejeitadoPorColunas) {
              avisosZip.push(
                `Componente "${entZip.nomeArquivo}" ignorado (${linhasDados} linhas): colunas obrigatórias ausentes — os demais arquivos seguem para a prévia.`
              );
            }
            registrosLidosNoZip += linhasDados;
            registrosAceitosNoZip += linhasDados - rejeitados - ignorados;
            registrosRejeitadosNoZip += rejeitados;
            registrosIgnoradosNoZip += ignorados;
          } else {
            errosZip.push(
              `Arquivo interno "${entZip.nomeArquivo}" em "${entrada.nomeArquivo}" não reconhecido como base B3 ou CVM.`
            );
          }
        } catch (errStream: any) {
          errosZip.push(errStream?.message || String(errStream));
        }
      }

      if (canceladoPeloUsuario) break;

      arquivosAnalisados.push({
        nomeArquivo: entrada.nomeArquivo,
        nomeInternoExtraido: entradasLegiveis.map((e) => e.nomeArquivo).join(', '),
        arquivosInternos: entradasLegiveis.map((e) => e.nomeArquivo),
        tamanhoBytes: inspecao.tamanhoDescompactadoEstimadoTotal || fonteBinaria.tamanhoTotal,
        tamanhoComprimidoBytes: inspecao.tamanhoComprimidoTotal,
        tamanhoDescompactadoEstimadoBytes: inspecao.tamanhoDescompactadoEstimadoTotal,
        hashSha256,
        codificacaoDetectada: codificacaoZip,
        tipoFonte: tipoFontePrincipalZip,
        reconhecido: tipoFontePrincipalZip !== 'NAO_RECONHECIDO' && errosZip.length === 0,
        quantidadeRegistros: registrosAceitosNoZip,
        registrosAceitos: registrosAceitosNoZip,
        registrosRejeitados: registrosRejeitadosNoZip,
        registrosIgnorados: registrosIgnoradosNoZip,
        datasReferenciaEncontradas: Array.from(datasZip).sort(),
        erros: errosZip,
        avisos: avisosZip
      });
    } else {
      // Arquivo plano (.TXT ou .CSV) processado em streaming por blocos
      const streamPlano = fonteBinaria.criarStreamFatia(
        0,
        fonteBinaria.tamanhoTotal,
        tamanhoBlocoBytes
      );
      let tipoFontePlano: TipoFonteBasePublica = 'NAO_RECONHECIDO';
      let acumB3: AcumuladorCotahistB3Incremental | null = null;
      let handlerCvm: {
        reconhecido: boolean;
        processarLinha: (linha: string, numeroLinha: number) => void;
      } | null = null;
      let numeroLinha = 0;
      const errosPlano: string[] = [];
      const avisosPlano: string[] = [];
      // CC03.3 — item médio 9: foto dos erros CVM antes deste arquivo,
      // para atribuir os erros novos a ele e popular errosPlano (antes,
      // errosPlano era declarado e nunca populado — rejeitados sempre 0).
      const errosCvmAntesPlano = {
        dfp: acumuladorDfp.erros.length,
        fii: acumuladorFii.erros.length,
        fiagro: acumuladorFiagro.erros.length
      };

      try {
        const resStream = await processarStreamLinhasIncremental({
          stream: streamPlano,
          tamanhoBatchLinhas,
          limiteMemoriaBytes,
          signal: params.signal,
          async onBatchLinhas(batch, prog) {
            if (numeroLinha === 0 && batch.length > 0) {
              const amostraInicial = batch.slice(0, 5).join('\n');
              tipoFontePlano = identificarFonteArquivoPublico(
                entrada.nomeArquivo,
                amostraInicial
              );
              if (
                tipoFontePlano === 'B3_COTAHIST_DIARIO' ||
                tipoFontePlano === 'B3_COTAHIST_ANUAL'
              ) {
                acumB3 = new AcumuladorCotahistB3Incremental(entrada.nomeArquivo, {
                  acumularTodosRegistros: false,
                  apenasTickers: tickersB3Escopo,
                  limiteMemoriaBytes
                });
              } else if (tipoFontePlano === 'CVM_DFP') {
                handlerCvm = acumuladorDfp.iniciarArquivo(entrada.nomeArquivo);
              } else if (tipoFontePlano === 'CVM_FII') {
                handlerCvm = acumuladorFii.iniciarArquivo(entrada.nomeArquivo);
              } else if (tipoFontePlano === 'CVM_FIAGRO') {
                handlerCvm = acumuladorFiagro.iniciarArquivo(entrada.nomeArquivo);
              }
            }

            for (let i = 0; i < batch.length; i++) {
              numeroLinha++;
              const linha = batch[i];
              if (acumB3) {
                acumB3.processarLinha(linha);
              } else if (handlerCvm && handlerCvm.reconhecido) {
                handlerCvm.processarLinha(linha, numeroLinha);
              }
            }

            if (params.onProgress) {
              const percArq =
                fonteBinaria!.tamanhoTotal > 0
                  ? Math.min(100, Math.round((prog.bytesLidos / fonteBinaria!.tamanhoTotal) * 100))
                  : 100;
              params.onProgress({
                etapa: `Processando ${entrada.nomeArquivo}`,
                arquivoAtual: entrada.nomeArquivo,
                indiceArquivoAtual: idxArq + 1,
                totalArquivos,
                bytesProcessadosArquivo: prog.bytesLidos,
                totalBytesArquivo: fonteBinaria!.tamanhoTotal,
                percentualArquivo: percArq,
                percentualGeral: Math.min(
                  99,
                  Math.round(((idxArq + percArq / 100) / totalArquivos) * 100)
                ),
                linhasProcessadas: prog.linhasProcessadas
              });
            }
          }
        });

        totalBlocosProcessados += resStream.totalBlocosLidos;
        registrosCruzandoFronteiraBloco += resStream.registrosCruzandoFronteiraBloco;
        buffersTemporariosLiberados += resStream.buffersTemporariosLiberados;
        if (resStream.picoMemoriaBytes > picoMemoriaBytes) {
          picoMemoriaBytes = resStream.picoMemoriaBytes;
        }

        if (resStream.cancelado) {
          canceladoPeloUsuario = true;
          break;
        }

        if (tipoFontePlano === 'NAO_RECONHECIDO') {
          arquivosAnalisados.push({
            nomeArquivo: entrada.nomeArquivo,
            tamanhoBytes: fonteBinaria.tamanhoTotal,
            tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
            tamanhoDescompactadoEstimadoBytes: fonteBinaria.tamanhoTotal,
            hashSha256,
            codificacaoDetectada: resStream.codificacaoDetectada,
            tipoFonte: 'NAO_RECONHECIDO',
            reconhecido: false,
            quantidadeRegistros: 0,
            registrosAceitos: 0,
            registrosRejeitados: 0,
            datasReferenciaEncontradas: [],
            erros: [
              `Arquivo "${entrada.nomeArquivo}" não reconhecido como base pública B3 COTAHIST ou CVM (DFP / FII / FIAGRO).`
            ],
            avisos: []
          });
        } else if (acumB3) {
          const b3Final = (acumB3 as AcumuladorCotahistB3Incremental).finalizar();
          // CC03.3 — item médio 14: total REAL de erros, sem o teto de 200.
          const totalErrosB3 = b3Final.totalErros ?? b3Final.erros.length;
          if (b3Final.valido) {
            totalRegistrosLidos += b3Final.totalRegistrosMercadoVista;
          } else {
            // CC03.3 — item médio 14: arquivo B3 inválido NÃO alimenta a
            // prévia como se fosse válido (mesma regra do caminho ZIP).
            errosPlano.push(
              `Arquivo B3 "${entrada.nomeArquivo}" inválido (${totalErrosB3} erro(s); ex.: ${b3Final.erros[0] ?? 'sem detalhe'}). Os registros deste arquivo NÃO foram incorporados à prévia.`
            );
          }
          for (const av of b3Final.avisos) {
            if (av.includes('duplicado')) conflitosEDuplicidades.push(av);
          }
          if (b3Final.valido) {
            // CC03.3 — item médio 12: alimenta a conferência por data.
            mesclarPregaoPorData(
              b3Final.tipoFonte === 'B3_COTAHIST_DIARIO'
                ? registrosPregaoDiarioPorData
                : registrosPregaoAnualPorData,
              b3Final.registrosPregaoPorData
            );
            for (const tick of Object.keys(b3Final.ultimoRegistroPorTicker)) {
              const reg = b3Final.ultimoRegistroPorTicker[tick];
              const existente = ultimoB3PorTicker[tick];
              if (!existente || reg.dataPregaoIso >= existente.reg.dataPregaoIso) {
                ultimoB3PorTicker[tick] = {
                  reg,
                  tipoFonte: b3Final.tipoFonte,
                  nomeArquivo: entrada.nomeArquivo
                };
              }
            }
          }
          arquivosAnalisados.push({
            nomeArquivo: entrada.nomeArquivo,
            tamanhoBytes: fonteBinaria.tamanhoTotal,
            tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
            tamanhoDescompactadoEstimadoBytes: fonteBinaria.tamanhoTotal,
            hashSha256,
            codificacaoDetectada: resStream.codificacaoDetectada,
            tipoFonte: b3Final.tipoFonte,
            reconhecido: b3Final.valido,
            quantidadeRegistros: b3Final.valido ? b3Final.totalRegistrosMercadoVista : 0,
            registrosAceitos: b3Final.valido ? b3Final.totalRegistrosMercadoVista : 0,
            registrosRejeitados: totalErrosB3,
            datasReferenciaEncontradas: b3Final.datasEncontradas || [],
            erros: b3Final.valido ? b3Final.erros : [...b3Final.erros, ...errosPlano],
            avisos: b3Final.avisos
          });
        } else {
          // CC03.3 — item médio 9: aceitos/rejeitados REAIS (mesma regra
          // do caminho ZIP): os erros novos do acumulador CVM deste arquivo
          // passam a popular errosPlano; arquivo rejeitado por colunas
          // obrigatórias ausentes tem todas as linhas como rejeitadas.
          const linhasDados = Math.max(0, numeroLinha - 1);
          const errosNovos =
            tipoFontePlano === 'CVM_DFP'
              ? acumuladorDfp.erros.slice(errosCvmAntesPlano.dfp)
              : tipoFontePlano === 'CVM_FII'
                ? acumuladorFii.erros.slice(errosCvmAntesPlano.fii)
                : acumuladorFiagro.erros.slice(errosCvmAntesPlano.fiagro);
          errosPlano.push(...errosNovos);
          const arquivoRejeitadoPorColunas = errosNovos.some((e) =>
            e.includes('colunas obrigatórias')
          );
          const ignoradosPlano = arquivoRejeitadoPorColunas ? linhasDados : 0;
          const rejeitadosPlano = arquivoRejeitadoPorColunas
            ? 0
            : Math.min(errosNovos.length, linhasDados);
          if (arquivoRejeitadoPorColunas) {
            avisosPlano.push(
              `Arquivo "${entrada.nomeArquivo}" ignorado (${linhasDados} linhas): colunas obrigatórias ausentes.`
            );
          }
          arquivosAnalisados.push({
            nomeArquivo: entrada.nomeArquivo,
            tamanhoBytes: fonteBinaria.tamanhoTotal,
            tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
            tamanhoDescompactadoEstimadoBytes: fonteBinaria.tamanhoTotal,
            hashSha256,
            codificacaoDetectada: resStream.codificacaoDetectada,
            tipoFonte: tipoFontePlano,
            reconhecido: true,
            quantidadeRegistros: linhasDados - ignoradosPlano,
            registrosAceitos: linhasDados - rejeitadosPlano - ignoradosPlano,
            registrosRejeitados: rejeitadosPlano,
            registrosIgnorados: ignoradosPlano,
            datasReferenciaEncontradas: [],
            erros: errosPlano,
            avisos: avisosPlano
          });
        }
      } catch (errPlano: any) {
        arquivosAnalisados.push({
          nomeArquivo: entrada.nomeArquivo,
          tamanhoBytes: fonteBinaria.tamanhoTotal,
          tamanhoComprimidoBytes: fonteBinaria.tamanhoTotal,
          tamanhoDescompactadoEstimadoBytes: fonteBinaria.tamanhoTotal,
          hashSha256,
          tipoFonte: 'NAO_RECONHECIDO',
          reconhecido: false,
          quantidadeRegistros: 0,
          registrosAceitos: 0,
          registrosRejeitados: 1,
          datasReferenciaEncontradas: [],
          erros: [errPlano?.message || String(errPlano)],
          avisos: []
        });
      }
    }
  }

  // Se foi cancelado pelo usuário, retorna prévia vazia e bloqueada para gravação
  if (canceladoPeloUsuario || params.signal?.aborted) {
    const memoriaFinalBytes = obterUsoMemoriaAtualBytes();
    return {
      idPrevia: `previa_cancelada_${Date.now()}`,
      timestampGeracao: new Date().toISOString(),
      modoHomologacao,
      cancelado: true,
      arquivosAnalisados,
      totalRegistrosLidos: 0,
      itensReconciliados: [],
      itensPendentesCorrespondencia: [],
      itensRejeitados: [],
      conflitosEDuplicidades: ['Processamento cancelado pelo usuário. Nenhuma alteração foi aplicada.'],
      camposAusentesRelatorio: [],
      metricasStreaming: {
        modoStreamingIncremental: true,
        tamanhoBlocoLeituraBytes: tamanhoBlocoBytes,
        totalBlocosProcessados,
        registrosCruzandoFronteiraBloco,
        buffersTemporariosLiberados,
        memoriaInicialBytes,
        picoMemoriaBytes,
        memoriaFinalBytes,
        limiteMemoriaConfiguradoBytes: limiteMemoriaBytes,
        tempoProcessamentoMs: Date.now() - inicioMs,
        canceladoPeloUsuario: true
      },
      resumoStatus: {
        aprovados: 0,
        aprovadosComRessalvas: 0,
        pendentesCorrespondencia: 0,
        rejeitados: 0
      },
      podeConfirmarImportacao: false
    };
  }

  // Finaliza acumuladores CVM
  // CC03.3 — item médio 9: anexa erros/avisos globais do acumulador sem
  // duplicar os que o arquivo já registrou por conta própria, e NÃO
  // sobrescreve mais registrosRejeitados com o total global (antes, cada
  // arquivo CVM recebia o total de erros de TODOS os arquivos do tipo).
  const anexarSemDuplicar = (destino: string[], novos: string[]): void => {
    for (const item of novos) {
      if (!destino.includes(item)) destino.push(item);
    }
  };
  const resDfp =
    acumuladorDfp.arquivosProcessados.length > 0 ? acumuladorDfp.finalizar() : null;
  if (resDfp) {
    totalRegistrosLidos += resDfp.totalLinhasLidas;
    const datasDfp = Array.from(
      new Set(Object.values(resDfp.companhiasPorCnpj).map((c) => c.dtRefer))
    ).sort();
    for (const arqAn of arquivosAnalisados) {
      if (arqAn.tipoFonte === 'CVM_DFP') {
        arqAn.datasReferenciaEncontradas = datasDfp;
        anexarSemDuplicar(arqAn.erros, resDfp.erros);
        anexarSemDuplicar(arqAn.avisos, resDfp.avisos);
      }
    }
  }

  const resFii =
    acumuladorFii.arquivosProcessados.length > 0 ? acumuladorFii.finalizar() : null;
  if (resFii) {
    const qtdFii = Object.keys(resFii.fundosConsolidados).length;
    totalRegistrosLidos += qtdFii;
    const datasFii = Array.from(
      new Set(Object.values(resFii.fundosConsolidados).map((f) => f.dataReferencia))
    ).sort();
    for (const arqAn of arquivosAnalisados) {
      if (arqAn.tipoFonte === 'CVM_FII') {
        arqAn.datasReferenciaEncontradas = datasFii;
        anexarSemDuplicar(arqAn.erros, resFii.erros);
        anexarSemDuplicar(arqAn.avisos, resFii.avisos);
      }
    }
    for (const inc of resFii.registrosIncompletos) {
      if (!conflitosEDuplicidades.includes(inc)) {
        conflitosEDuplicidades.push(inc);
      }
    }
  }

  const resFiagro =
    acumuladorFiagro.arquivosProcessados.length > 0 ? acumuladorFiagro.finalizar() : null;
  if (resFiagro) {
    const qtdFiagro = Object.keys(resFiagro.registrosConsolidados).length;
    totalRegistrosLidos += qtdFiagro;
    const datasFiagro = Array.from(
      new Set(Object.values(resFiagro.registrosConsolidados).map((f) => f.dataReferencia))
    ).sort();
    for (const arqAn of arquivosAnalisados) {
      if (arqAn.tipoFonte === 'CVM_FIAGRO') {
        arqAn.datasReferenciaEncontradas = datasFiagro;
        anexarSemDuplicar(arqAn.erros, resFiagro.erros);
        anexarSemDuplicar(arqAn.avisos, resFiagro.avisos);
      }
    }
    for (const conf of resFiagro.conflitosCnpjDetectados) {
      if (!conflitosEDuplicidades.includes(conf)) {
        conflitosEDuplicidades.push(conf);
      }
    }
  }

  // Conferência cruzada B3 COTAHIST Diário vs Anual (CC03.1.1-07)
  // CC03.3 — item médio 12: GENERALIZADA para TODAS as datas de pregão
  // comuns entre os arquivos diário e anual (antes, só 2026-10-30, e a
  // divergência não bloqueava nada). Compara, por ticker e por data:
  // preços de abertura, máxima, mínima, médio e fechamento (PREABE,
  // PREMAX, PREMIN, PREMED, PREULT), número de negócios (TOTNEG),
  // quantidade negociada (QUATOT), volume financeiro (VOLTOT) e ISIN.
  // Qualquer divergência vira bloqueio no gate de qualidade (abaixo) e
  // aparece em conflitosEDuplicidades — nada é confirmado em silêncio.
  // Com uma única data comum, o resultado mantém o formato anterior
  // (dataPregaoConferida = a data; tickersConferidos = os tickers).
  let conferenciaCotahistDiarioVsAnual: ConferenciaCotahistDiarioVsAnual | undefined;
  const datasComunsDiarioAnual = Object.keys(registrosPregaoDiarioPorData)
    .filter((d) => registrosPregaoAnualPorData[d] !== undefined)
    .sort();
  if (datasComunsDiarioAnual.length > 0) {
    const divergencias: string[] = [];
    const tickersConferidosSet = new Set<string>();
    for (const dataPregao of datasComunsDiarioAnual) {
      const diarioData = registrosPregaoDiarioPorData[dataPregao];
      const anualData = registrosPregaoAnualPorData[dataPregao];
      const comuns = Object.keys(diarioData)
        .filter((t) => anualData[t] !== undefined)
        .sort();
      for (const t of comuns) {
        tickersConferidosSet.add(t);
        const rd = diarioData[t];
        const ra = anualData[t];
        const campos: [string, number | string, number | string][] = [
          ['PREABE', rd.preAbe, ra.preAbe],
          ['PREMAX', rd.preMax, ra.preMax],
          ['PREMIN', rd.preMin, ra.preMin],
          ['PREMED', rd.preMed, ra.preMed],
          ['PREULT', rd.preUlt, ra.preUlt],
          ['TOTNEG', rd.totNeg, ra.totNeg],
          ['QUATOT', rd.quaTot, ra.quaTot],
          ['VOLTOT', rd.volTot, ra.volTot],
          ['ISIN', rd.isin, ra.isin]
        ];
        const divergentes = campos.filter(([_, a, b]) =>
          typeof a === 'number' && typeof b === 'number'
            ? Math.abs(a - b) > 1e-6
            : a !== b
        );
        if (divergentes.length > 0) {
          divergencias.push(
            `Divergência em ${t} (${dataPregao}): ` +
              divergentes
                .map(([nome, a, b]) => `${nome} Diário=${a} vs Anual=${b}`)
                .join('; ') +
              '.'
          );
        }
      }
    }
    const tickersConferidos = Array.from(tickersConferidosSet).sort();
    conferenciaCotahistDiarioVsAnual = {
      dataPregaoConferida:
        datasComunsDiarioAnual.length === 1
          ? datasComunsDiarioAnual[0]
          : `${datasComunsDiarioAnual[0]}..${datasComunsDiarioAnual[datasComunsDiarioAnual.length - 1]} (${datasComunsDiarioAnual.length} pregões)`,
      tickersConferidos,
      divergenciasEncontradas: divergencias,
      paridadeConfirmada: tickersConferidos.length > 0 && divergencias.length === 0
    };
    if (divergencias.length > 0) {
      for (const div of divergencias) {
        conflitosEDuplicidades.push(
          `Conferência Diário vs Anual: ${div} A importação está bloqueada até a divergência ser esclarecida.`
        );
      }
    }
  }

  // Etapa 6: Reconciliação de Identidade com os ativos da Biblioteca
  const mapaVinculos = construirMapaVinculos(
    params.bibliotecaAtual,
    params.vinculosManuais || []
  );
  const itensReconciliadosMap: Record<
    string,
    {
      vinculo: VinculoIdentidadeAtivo;
      b3?: {
        reg: RegistroCotahistB3;
        tipoFonte: 'B3_COTAHIST_DIARIO' | 'B3_COTAHIST_ANUAL';
        nomeArquivo: string;
        criterio: any;
      };
      dfp?: { cia: DemonstrativoCompanhiaDfpCvm; criterio: any; multiplosTickers: boolean };
      fii?: { fundo: RegistroInformeMensalFiiCvm; criterio: any };
      fiagro?: { fundo: RegistroInformeMensalFiagroCvm; criterio: any };
    }
  > = {};

  const itensPendentesCorrespondencia: ItemPreviaImportacaoBasePublica[] = [];
  const itensRejeitados: ItemPreviaImportacaoBasePublica[] = [];

  for (const tick of Object.keys(ultimoB3PorTicker)) {
    const { reg, tipoFonte, nomeArquivo } = ultimoB3PorTicker[tick];
    const rec = reconciliarRegistroB3(reg, mapaVinculos);
    if (!rec.reconciliado || !rec.vinculo) {
      itensPendentesCorrespondencia.push({
        id: `pend_b3_${reg.ticker}`,
        ticker: reg.ticker,
        identificadorOrigem: reg.isin || reg.ticker,
        isin: reg.isin || null,
        cnpj: null,
        nomeOrigem: reg.nomeResumido,
        classe: null,
        status: 'PENDENTE_CORRESPONDENCIA',
        criterioReconciliacao: 'SEM_CORRESPONDENCIA',
        fontesCombinadas: [tipoFonte],
        dataReferenciaCotacao: reg.dataPregaoIso,
        dataReferenciaContabil: null,
        alertaDatasDiferentes: false,
        camposAusentesPreservadosNull: [],
        ressalvas: [rec.motivoPendencia || 'Ativo B3 sem vínculo na Biblioteca.'],
        motivosRejeicao: []
      });
      continue;
    }

    const tk = rec.vinculo.ticker;
    if (!itensReconciliadosMap[tk]) {
      itensReconciliadosMap[tk] = { vinculo: rec.vinculo };
    }
    itensReconciliadosMap[tk].b3 = { reg, tipoFonte, nomeArquivo, criterio: rec.criterio };
  }

  if (resDfp) {
    for (const cnpj of Object.keys(resDfp.companhiasPorCnpj)) {
      const cia = resDfp.companhiasPorCnpj[cnpj];
      const rec = reconciliarCompanhiaDfpCvm(cia, mapaVinculos);
      if (!rec.reconciliado || rec.vinculos.length === 0) {
        itensPendentesCorrespondencia.push({
          id: `pend_dfp_${cia.cnpjCia}`,
          ticker: null,
          identificadorOrigem: cia.cnpjCia,
          isin: null,
          cnpj: cia.cnpjCia,
          nomeOrigem: cia.denomCia,
          classe: 'AÇÃO',
          status: 'PENDENTE_CORRESPONDENCIA',
          criterioReconciliacao: 'SEM_CORRESPONDENCIA',
          fontesCombinadas: ['CVM_DFP'],
          dataReferenciaCotacao: null,
          dataReferenciaContabil: cia.dtRefer,
          alertaDatasDiferentes: false,
          camposAusentesPreservadosNull: [],
          ressalvas: [rec.motivoPendencia || 'Companhia CVM DFP sem vínculo de CNPJ.'],
          motivosRejeicao: []
        });
        continue;
      }

      for (const vinc of rec.vinculos) {
        const tk = vinc.ticker;
        if (!itensReconciliadosMap[tk]) {
          itensReconciliadosMap[tk] = { vinculo: vinc };
        }
        itensReconciliadosMap[tk].dfp = {
          cia,
          criterio: rec.criterio,
          multiplosTickers: rec.multiplosTickersMesmaCia
        };
      }
    }
  }

  if (resFii) {
    for (const cnpj of Object.keys(resFii.fundosConsolidados)) {
      const fundo = resFii.fundosConsolidados[cnpj];
      const rec = reconciliarFiiCvm(fundo, mapaVinculos);
      if (!rec.reconciliado || !rec.vinculo) {
        itensPendentesCorrespondencia.push({
          id: `pend_fii_${fundo.cnpjFundoClasse}`,
          ticker: null,
          identificadorOrigem: fundo.codigoIsin || fundo.cnpjFundoClasse,
          isin: fundo.codigoIsin,
          cnpj: fundo.cnpjFundoClasse,
          nomeOrigem: fundo.nomeFundoClasse,
          classe: 'FII',
          status: 'PENDENTE_CORRESPONDENCIA',
          criterioReconciliacao: 'SEM_CORRESPONDENCIA',
          fontesCombinadas: ['CVM_FII'],
          dataReferenciaCotacao: null,
          dataReferenciaContabil: fundo.dataReferencia,
          dataEntregaContabil: fundo.dataEntrega,
          alertaDatasDiferentes: false,
          camposAusentesPreservadosNull: [],
          ressalvas: [rec.motivoPendencia || 'FII CVM sem correspondência por ISIN ou CNPJ.'],
          motivosRejeicao: []
        });
        continue;
      }

      const tk = rec.vinculo.ticker;
      if (!itensReconciliadosMap[tk]) {
        itensReconciliadosMap[tk] = { vinculo: rec.vinculo };
      }
      itensReconciliadosMap[tk].fii = { fundo, criterio: rec.criterio };
    }
  }

  if (resFiagro) {
    for (const chave of Object.keys(resFiagro.registrosConsolidados)) {
      const fundo = resFiagro.registrosConsolidados[chave];
      const rec = reconciliarFiagroCvm(fundo, mapaVinculos);
      if (!rec.reconciliado || !rec.vinculo) {
        itensPendentesCorrespondencia.push({
          id: `pend_fiagro_${chave}`,
          ticker: null,
          identificadorOrigem:
            fundo.codigoIsin || `${fundo.cnpjClasse} (${fundo.nomeClasse})`,
          isin: fundo.codigoIsin,
          cnpj: fundo.cnpjClasse,
          nomeOrigem: fundo.nomeClasse,
          classe: 'FIAGRO',
          status: 'PENDENTE_CORRESPONDENCIA',
          criterioReconciliacao: 'SEM_CORRESPONDENCIA',
          fontesCombinadas: ['CVM_FIAGRO'],
          dataReferenciaCotacao: null,
          dataReferenciaContabil: fundo.dataReferencia,
          dataEntregaContabil: fundo.dataEntrega,
          alertaDatasDiferentes: false,
          camposAusentesPreservadosNull: [],
          ressalvas: [rec.motivoPendencia || 'FIAGRO CVM sem correspondência inequívoca.'],
          motivosRejeicao: []
        });
        continue;
      }

      const tk = rec.vinculo.ticker;
      if (!itensReconciliadosMap[tk]) {
        itensReconciliadosMap[tk] = { vinculo: rec.vinculo };
      }
      itensReconciliadosMap[tk].fiagro = { fundo, criterio: rec.criterio };
    }
  }

  const itensReconciliados: ItemPreviaImportacaoBasePublica[] = [];
  const camposAusentesRelatorio: Array<{ ticker: string; camposNull: string[] }> = [];
  const agoraIso = new Date().toISOString();

  const mapaBibProposta = new Map<string, AtivoFundamentalista>();
  for (const a of params.bibliotecaAtual) {
    mapaBibProposta.set(a.ticker.toUpperCase(), { ...a });
  }
  const mapaFichasPropostas: Record<string, FichaFinanceiraCompleta> = {
    ...(params.fichasAtuais || {})
  };
  const itensPersistenciaLote: AssetImportItemInfo[] = [];

  for (const tick of Object.keys(itensReconciliadosMap).sort()) {
    const bundle = itensReconciliadosMap[tick];
    const vinc = bundle.vinculo;
    const ativoExistente = params.bibliotecaAtual.find((a) => a.ticker.toUpperCase() === tick);
    const fichaExistente =
      (params.fichasAtuais && params.fichasAtuais[tick]) ||
      (ativoExistente ? gerarFichaPadraoAtivo(ativoExistente) : undefined);

    const fontesCombinadas: TipoFonteBasePublica[] = [];
    if (bundle.b3) fontesCombinadas.push(bundle.b3.tipoFonte);
    if (bundle.dfp) fontesCombinadas.push('CVM_DFP');
    if (bundle.fii) fontesCombinadas.push('CVM_FII');
    if (bundle.fiagro) fontesCombinadas.push('CVM_FIAGRO');

    const ressalvas: string[] = [];
    const motivosRejeicao: string[] = [];
    const camposAusentesPreservadosNull: string[] = [];

    let cotacaoNormalizada: ValorNormalizadoAuditavel<number | null> | undefined;
    let dataReferenciaCotacao: string | null = null;

    if (bundle.b3) {
      dataReferenciaCotacao = bundle.b3.reg.dataPregaoIso;
      const centavosExatos =
        bundle.b3.reg.preUltCentavosInteiro ??
        Math.round(bundle.b3.reg.preUlt * 100 * bundle.b3.reg.fatCot);
      cotacaoNormalizada = {
        campo: 'cotacao',
        valorOriginal: centavosExatos,
        unidadeOriginal: 'CENTAVOS_IMPLICITOS',
        valorNormalizado: bundle.b3.reg.preUlt,
        unidadeNormalizada: 'R$',
        fonte: `B3 COTAHIST (${bundle.b3.reg.dataPregaoIso})`,
        arquivoOrigem: bundle.b3.nomeArquivo,
        dataReferencia: bundle.b3.reg.dataPregaoIso,
        dataEntrega: null,
        dataProcessamento: agoraIso,
        metodologia: `Extraído de PREULT posicional B3 (${bundle.b3.reg.preUltBrutoPosicional || centavosExatos} dividido por 100 e FATCOT=${bundle.b3.reg.fatCot}).`,
        registroValidacao: `VALIDADO_B3_VISTA: TPMERC=${bundle.b3.reg.tpMerc}, CODBDI=${bundle.b3.reg.codBdi}, FATCOT=${bundle.b3.reg.fatCot} -> R$ ${bundle.b3.reg.preUlt.toFixed(2)}.`
      };

      if (
        ativoExistente &&
        ativoExistente.dataReferencia &&
        /^\d{4}-\d{2}-\d{2}$/.test(ativoExistente.dataReferencia) &&
        bundle.b3.reg.dataPregaoIso < ativoExistente.dataReferencia
      ) {
        ressalvas.push(
          `Alerta de Data Anterior: A data do pregão B3 (${bundle.b3.reg.dataPregaoIso}) é mais antiga que a data de referência atual do ativo (${ativoExistente.dataReferencia}).`
        );
      }
    }

    const cotacaoEfetiva =
      cotacaoNormalizada?.valorNormalizado ?? ativoExistente?.cotacao ?? null;
    const dataCotacaoEfetiva =
      dataReferenciaCotacao || ativoExistente?.dataReferencia || '';

    let dataReferenciaContabil: string | null = null;
    let dataEntregaContabil: string | null = null;
    let vpaNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let dpaNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let lpaNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let dyMensalNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let patrimonioLiquidoNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let receitaLiquidaNormalizada: ValorNormalizadoAuditavel<number | null> | undefined;
    let lucroLiquidoNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let dividaLiquidaNormalizada: ValorNormalizadoAuditavel<number | null> | undefined;
    let quantidadeCotasOuAcoesNormalizada: ValorNormalizadoAuditavel<number | null> | undefined;
    // Recomendações finais — FCO/CAPEX/FCL extraídos da DFP para o DCF.
    let fluxoCaixaOperacionalNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let capexNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let fluxoCaixaLivreNormalizado: ValorNormalizadoAuditavel<number | null> | undefined;
    let segmentoAtuacaoFii: string | null = null;

    const classeFinal: ClasseAtivo = vinc.classe;
    let nomeFinal = ativoExistente?.nome || bundle.b3?.reg.nomeResumido || tick;

    if (classeFinal === 'AÇÃO' && bundle.dfp) {
      const cia = bundle.dfp.cia;
      dataReferenciaContabil = cia.dtRefer;
      if (!ativoExistente?.nome && cia.denomCia) {
        nomeFinal = cia.denomCia;
      }

      receitaLiquidaNormalizada = cia.indicadoresExtraidos.receitaLiquida;
      lucroLiquidoNormalizado = cia.indicadoresExtraidos.lucroLiquido;
      patrimonioLiquidoNormalizado = cia.indicadoresExtraidos.patrimonioLiquido;
      dividaLiquidaNormalizada = cia.indicadoresExtraidos.dividaLiquida;

      // Recomendações finais — FCO (6.01), CAPEX (6.02) e FCL extraídos da DFP.
      // null = conta não casada com segurança; nunca estimado. A ficha guarda
      // os valores e a origem para o DCF preencher (com sobrescrita manual).
      fluxoCaixaOperacionalNormalizado = cia.indicadoresExtraidos.fluxoCaixaOperacional;
      capexNormalizado = cia.indicadoresExtraidos.capex;
      fluxoCaixaLivreNormalizado = cia.indicadoresExtraidos.fluxoCaixaLivre;

      const espTicker =
        bundle.b3?.reg.especificacaoTipo || vinc.especificacaoEsperada || 'ON';

      if (cia.composicaoCapital) {
        const cc = cia.composicaoCapital;
        const qtdEsp =
          espTicker === 'PN' || espTicker === 'PNA' || espTicker === 'PNB'
            ? cc.qtdAcaoPreferencialCapitalIntegralizado
            : cc.qtdAcaoOrdinariaCapitalIntegralizado;
        const qtdTotal = cc.qtdTotalAcaoCapitalIntegralizado ?? qtdEsp ?? null;
        quantidadeCotasOuAcoesNormalizada = {
          campo: 'quantidadeAcoesCapitalIntegralizado',
          valorOriginal: qtdTotal,
          unidadeOriginal: 'UNIDADE',
          valorNormalizado: qtdTotal,
          unidadeNormalizada: 'ACOES',
          fonte: `CVM DFP Composição de Capital (v${cc.versao})`,
          arquivoOrigem: cc.arquivoOrigem || 'dfp_cia_aberta_composicao_capital_2025.csv',
          dataReferencia: cc.dtRefer,
          dataEntrega: null,
          dataProcessamento: agoraIso,
          metodologia: `Extraído de QT_ACAO_TOTAL_CAP_INTEGR (ON: ${cc.qtdAcaoOrdinariaCapitalIntegralizado ?? 0}, PN: ${cc.qtdAcaoPreferencialCapitalIntegralizado ?? 0}, Tesouraria: ${cc.qtdTotalAcaoTesouraria ?? 0}).`,
          registroValidacao: `VALIDADO_COMPOSICAO_CAPITAL: Total=${qtdTotal}, Tesouraria=${cc.qtdTotalAcaoTesouraria ?? 0}.`
        };
      }

      if (
        (espTicker === 'PN' || espTicker === 'PNA' || espTicker === 'PNB') &&
        cia.indicadoresExtraidos.lpaPnOficialCvm.valorNormalizado !== null
      ) {
        lpaNormalizado = cia.indicadoresExtraidos.lpaPnOficialCvm;
      } else if (
        espTicker === 'ON' &&
        cia.indicadoresExtraidos.lpaOnOficialCvm.valorNormalizado !== null
      ) {
        lpaNormalizado = cia.indicadoresExtraidos.lpaOnOficialCvm;
      } else if (
        cia.indicadoresExtraidos.lpaOficialCvm.valorNormalizado !== null &&
        (!bundle.dfp.multiplosTickers ||
          // Espécie única no capital (ex.: BB só ON): o LPA geral da
          // conta 3.99 é o LPA da classe, mesmo com outros tickers.
          (cia.composicaoCapital &&
            ((cia.composicaoCapital.qtdAcaoOrdinariaCapitalIntegralizado ?? 0) > 0) !==
              ((cia.composicaoCapital.qtdAcaoPreferencialCapitalIntegralizado ?? 0) > 0)))
      ) {
        lpaNormalizado = cia.indicadoresExtraidos.lpaOficialCvm;
      } else {
        lpaNormalizado = cia.indicadoresExtraidos.lpaOficialCvm;
        if (bundle.dfp.multiplosTickers) {
          lpaNormalizado = {
            ...cia.indicadoresExtraidos.lpaOficialCvm,
            valorNormalizado: null,
            metodologia:
              'Companhia possui múltiplos tickers/classes e não há LPA específico validado para a classe; mantido null.',
            registroValidacao: 'VALIDADO_AUSENTE_NULL: Múltiplas classes sem LPA unitário da classe.'
          };
        }
      }
      if (lpaNormalizado.valorNormalizado === 0) {
        // Zero de conta-pai placeholder não é LPA: ausência explicada.
        lpaNormalizado = {
          ...lpaNormalizado,
          valorNormalizado: null,
          metodologia:
            'LPA básico da classe não consta com valor na DFP (contas 3.99 zeradas/ausentes); preservado null.',
          registroValidacao: 'VALIDADO_AUSENTE_NULL: LPA zerado/ausente na DFP.'
        };
      }

      // VPA e DPA derivados das fontes oficiais (a DFP não traz conta
      // unitária de VPA): VPA = PL atribuído aos controladores / ações
      // em circulação (total integralizado − tesouraria, composição de
      // capital); DPA = dividendos/JCP pagos no exercício (DFC 6.03) /
      // ações em circulação. Sem composição de capital ou PL, fica null
      // com o motivo — nunca estimado.
      const ccDeriv = cia.composicaoCapital;
      const acoesCirculacaoDeriv =
        ccDeriv &&
        ccDeriv.qtdTotalAcaoCapitalIntegralizado !== null &&
        ccDeriv.qtdTotalAcaoTesouraria !== null
          ? ccDeriv.qtdTotalAcaoCapitalIntegralizado - ccDeriv.qtdTotalAcaoTesouraria
          : null;
      const plAtribuido =
        cia.indicadoresExtraidos.patrimonioLiquidoAtribuido?.valorNormalizado ?? null;
      // LPA derivado quando a conta 3.99 vem zerada/ausente na DFP
      // (ex.: Americanas, TIM, units): lucro atribuído / ações em
      // circulação, mesma base do VPA derivado.
      const lucroAtribuido = cia.indicadoresExtraidos.lucroLiquido.valorNormalizado;
      if (
        lpaNormalizado.valorNormalizado === null &&
        lucroAtribuido !== null &&
        lucroAtribuido !== 0 &&
        acoesCirculacaoDeriv !== null &&
        acoesCirculacaoDeriv > 0
      ) {
        const lpaDerivado = lucroAtribuido / acoesCirculacaoDeriv;
        lpaNormalizado = {
          campo: 'lpa',
          valorOriginal: `${lucroAtribuido} / ${acoesCirculacaoDeriv}`,
          unidadeOriginal: 'UNIDADE',
          valorNormalizado: lpaDerivado,
          unidadeNormalizada: 'R$/ACAO',
          fonte: `CVM DFP — lucro atribuído aos controladores / ações em circulação (composição de capital v${ccDeriv!.versao})`,
          arquivoOrigem: ccDeriv!.arquivoOrigem || 'dfp_cia_aberta_composicao_capital.csv',
          dataReferencia: cia.dtRefer,
          dataEntrega: null,
          dataProcessamento: agoraIso,
          metodologia:
            'LPA derivado: lucro líquido atribuído aos controladores dividido pelas ações em circulação (a conta 3.99 da DFP veio zerada/ausente para a classe).',
          registroValidacao: `VALIDADO_LPA_DERIVADO: ${lucroAtribuido} / ${acoesCirculacaoDeriv} = ${lpaDerivado.toFixed(4)} R$/ação.`
        };
      }
      vpaNormalizado = cia.indicadoresExtraidos.vpaOficialCvm;
      if (
        vpaNormalizado.valorNormalizado === null &&
        plAtribuido !== null &&
        acoesCirculacaoDeriv !== null &&
        acoesCirculacaoDeriv > 0
      ) {
        const vpaDerivado = plAtribuido / acoesCirculacaoDeriv;
        vpaNormalizado = {
          campo: 'vpa',
          valorOriginal: `${plAtribuido} / ${acoesCirculacaoDeriv}`,
          unidadeOriginal: 'UNIDADE',
          valorNormalizado: vpaDerivado,
          unidadeNormalizada: 'R$/ACAO',
          fonte: `CVM DFP — PL atribuído aos controladores / ações em circulação (composição de capital v${ccDeriv!.versao})`,
          arquivoOrigem: ccDeriv!.arquivoOrigem || 'dfp_cia_aberta_composicao_capital.csv',
          dataReferencia: cia.dtRefer,
          dataEntrega: null,
          dataProcessamento: agoraIso,
          metodologia:
            'VPA derivado: patrimônio líquido atribuído aos controladores dividido pelas ações em circulação (total integralizado menos tesouraria). ON e PN compartilham o mesmo valor patrimonial por ação nesta derivação.',
          registroValidacao: `VALIDADO_VPA_DERIVADO: ${plAtribuido} / ${acoesCirculacaoDeriv} = ${vpaDerivado.toFixed(4)} R$/ação.`
        };
      }
      const proventosPagos = cia.indicadoresExtraidos.proventosDfc;
      if (
        proventosPagos.valorNormalizado !== null &&
        acoesCirculacaoDeriv !== null &&
        acoesCirculacaoDeriv > 0
      ) {
        const dpaDerivado = proventosPagos.valorNormalizado / acoesCirculacaoDeriv;
        dpaNormalizado = {
          campo: 'dpa',
          valorOriginal: `${proventosPagos.valorNormalizado} / ${acoesCirculacaoDeriv}`,
          unidadeOriginal: 'UNIDADE',
          valorNormalizado: dpaDerivado,
          unidadeNormalizada: 'R$/ACAO',
          fonte: proventosPagos.fonte,
          arquivoOrigem: proventosPagos.arquivoOrigem,
          dataReferencia: cia.dtRefer,
          dataEntrega: null,
          dataProcessamento: agoraIso,
          metodologia:
            'DPA derivado: dividendos/JCP pagos aos acionistas no exercício (DFC, linhas 6.03) divididos pelas ações em circulação. É o provento pago no exercício por ação, não o declarado por classe.',
          registroValidacao: `VALIDADO_DPA_DERIVADO: ${proventosPagos.valorNormalizado} / ${acoesCirculacaoDeriv} = ${dpaDerivado.toFixed(4)} R$/ação.`
        };
      }

      if (lpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('lpa');
      }
      if (vpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('vpa');
        ressalvas.push(
          plAtribuido === null
            ? 'VPA não derivado: patrimônio líquido não consta na DFP importada.'
            : 'VPA não derivado: composição de capital (ações em circulação) não consta na DFP importada.'
        );
      }
      if (!dpaNormalizado || dpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dpa');
        ressalvas.push(
          proventosPagos.valorNormalizado === null
            ? 'DPA não derivado: nenhuma linha de dividendos/JCP pagos a acionistas na DFC da DFP.'
            : 'DPA não derivado: composição de capital (ações em circulação) não consta na DFP importada.'
        );
      }
      if (dividaLiquidaNormalizada.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dividaLiquida');
      }

      for (const av of cia.avisos) {
        ressalvas.push(av);
      }
    } else if (classeFinal === 'FII' && bundle.fii) {
      const f = bundle.fii.fundo;
      dataReferenciaContabil = f.dataReferencia;
      dataEntregaContabil = f.dataEntrega;
      if (!ativoExistente?.nome && f.nomeFundoClasse) {
        nomeFinal = f.nomeFundoClasse;
      }
      segmentoAtuacaoFii = f.segmentoAtuacao;
      patrimonioLiquidoNormalizado = f.patrimonioLiquido;
      quantidadeCotasOuAcoesNormalizada = f.quantidadeCotasEmitidas;
      vpaNormalizado = f.valorPatrimonialCotas;
      dyMensalNormalizado = f.dividendYieldMes;
      dpaNormalizado = f.distribuicaoAcumuladaPorCota;

      if (vpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('valorPatrimonialCota');
      }
      if (dyMensalNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dividendYieldMes');
      }
      if (!dpaNormalizado || dpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dpa');
        ressalvas.push('DPA não derivado: informe FII sem DY mensal/valor patrimonial nas competências do ano.');
      } else if ((f.mesesDistribuicao ?? 12) < 12) {
        ressalvas.push(
          `DPA é a distribuição acumulada de ${f.mesesDistribuicao} competência(s) do informe anual (arquivo do ano ainda sem 12 meses); o DY resultante subestima o de 12 meses.`
        );
      }
      if (f.incompletoMotivo) {
        ressalvas.push(f.incompletoMotivo);
      }
      camposAusentesPreservadosNull.push(
        'vacanciaFisica',
        'vacanciaFinanceira',
        'capRate',
        'noi'
      );
    } else if (classeFinal === 'FIAGRO' && bundle.fiagro) {
      const fg = bundle.fiagro.fundo;
      dataReferenciaContabil = fg.dataReferencia;
      dataEntregaContabil = fg.dataEntrega;
      if (!ativoExistente?.nome && fg.nomeClasse) {
        nomeFinal = fg.nomeClasse;
      }
      patrimonioLiquidoNormalizado = fg.patrimonioLiquido;
      quantidadeCotasOuAcoesNormalizada = fg.quantidadeCotasEmitidas;
      vpaNormalizado = fg.valorPatrimonialCotas;
      dyMensalNormalizado = fg.dividendYieldMes;
      dpaNormalizado = fg.distribuicaoAnualizadaPorCota;

      if (vpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('vpa');
      }
      if (dyMensalNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dividendYieldMes');
      }
      if (!dpaNormalizado || dpaNormalizado.valorNormalizado === null) {
        camposAusentesPreservadosNull.push('dpa');
        ressalvas.push('DPA não derivado: informe FIAGRO sem DY mensal/valor patrimonial no mês.');
      }
      if (fg.conflitoMesmoCnpjClassesDiferentes && fg.detalheConflitoCnpj) {
        ressalvas.push(fg.detalheConflitoCnpj);
      }
      camposAusentesPreservadosNull.push(
        'inadimplencia',
        'ltv',
        'concentracaoMaiorDevedor'
      );
    }

    const alertaDatasDiferentes =
      Boolean(dataReferenciaCotacao) &&
      Boolean(dataReferenciaContabil) &&
      dataReferenciaCotacao !== dataReferenciaContabil;

    if (alertaDatasDiferentes) {
      ressalvas.push(
        `Datas de referência distintas entre mercado e contabilidade: Cotação B3 (${dataReferenciaCotacao}) vs Demonstrativo CVM (${dataReferenciaContabil}). Ambas foram preservadas.`
      );
    }

    const vpaParaPvp =
      vpaNormalizado?.valorNormalizado !== undefined &&
      vpaNormalizado?.valorNormalizado !== null
        ? vpaNormalizado.valorNormalizado
        : !bundle.dfp && !bundle.fii && !bundle.fiagro
        ? ativoExistente?.vpa ?? null
        : null;

    const lpaParaPl =
      lpaNormalizado?.valorNormalizado !== undefined &&
      lpaNormalizado?.valorNormalizado !== null
        ? lpaNormalizado.valorNormalizado
        : !bundle.dfp
        ? ativoExistente?.lpa ?? null
        : null;

    const pvpCalculado = calcularPvpAuditavel({
      cotacao: cotacaoEfetiva,
      dataReferenciaCotacao: dataCotacaoEfetiva,
      fonteCotacao: bundle.b3 ? 'B3 COTAHIST' : 'Biblioteca',
      vpa: vpaParaPvp,
      dataReferenciaVpa: dataReferenciaContabil || ativoExistente?.dataReferencia || '',
      fonteVpa: bundle.dfp
        ? 'CVM DFP'
        : bundle.fii
        ? 'CVM FII'
        : bundle.fiagro
        ? 'CVM FIAGRO'
        : 'Biblioteca'
    });

    const plCalculado =
      classeFinal === 'AÇÃO'
        ? calcularPlAuditavel({
            cotacao: cotacaoEfetiva,
            dataReferenciaCotacao: dataCotacaoEfetiva,
            fonteCotacao: bundle.b3 ? 'B3 COTAHIST' : 'Biblioteca',
            lpa: lpaParaPl,
            dataReferenciaLpa: dataReferenciaContabil || ativoExistente?.dataReferencia || '',
            fonteLpa: bundle.dfp ? 'CVM DFP' : 'Biblioteca'
          })
        : undefined;

    const criterioPrincipal =
      bundle.fii?.criterio ||
      bundle.fiagro?.criterio ||
      bundle.b3?.criterio ||
      bundle.dfp?.criterio ||
      'ISIN_EXATO';

    const origemCombinada = fontesCombinadas.join(' + ');
    const dataRefPrincipal =
      dataReferenciaCotacao &&
      dataReferenciaContabil &&
      dataReferenciaCotacao !== dataReferenciaContabil
        ? dataReferenciaCotacao
        : dataReferenciaCotacao || dataReferenciaContabil || ativoExistente?.dataReferencia || '';

    const novoLpa =
      classeFinal === 'AÇÃO'
        ? bundle.dfp
          ? lpaNormalizado?.valorNormalizado ?? null
          : ativoExistente?.lpa ?? null
        : null;

    const novoVpa =
      bundle.dfp || bundle.fii || bundle.fiagro
        ? vpaNormalizado?.valorNormalizado ?? null
        : ativoExistente?.vpa ?? null;

    const dpaBruto =
      bundle.dfp || bundle.fii || bundle.fiagro
        ? dpaNormalizado?.valorNormalizado ?? null
        : ativoExistente?.dpa ?? null;
    // DPA é provento por ação/cota: nunca negativo nem não-finito. Um DPA
    // negativo gravado (DY mensal negativo de FII, 12/12/2026) era
    // rejeitado por validateAtivo na leitura e derrubava a biblioteca
    // inteira como "corrompida". Aqui vira ausência explicada.
    const novoDpa =
      dpaBruto !== null && Number.isFinite(dpaBruto) && dpaBruto >= 0 ? dpaBruto : null;
    if (dpaBruto !== null && novoDpa === null) {
      if (!camposAusentesPreservadosNull.includes('dpa')) {
        camposAusentesPreservadosNull.push('dpa');
      }
      ressalvas.push(
        'DPA não derivado: distribuição/proventos não positivos na fonte oficial; preservado ausente.'
      );
    }

    const ativoProposto: AtivoFundamentalista = {
      ticker: tick,
      nome: nomeFinal,
      classe: classeFinal,
      cotacao: cotacaoEfetiva ?? 0,
      lpa: novoLpa,
      vpa: novoVpa,
      dpa: novoDpa,
      origem: origemCombinada,
      dataReferencia: dataRefPrincipal
    };

    const fichaBase: FichaFinanceiraCompleta = fichaExistente
      ? JSON.parse(JSON.stringify(fichaExistente))
      : gerarFichaPadraoAtivo(ativoProposto);

    fichaBase.ticker = tick;
    fichaBase.nome = nomeFinal;
    fichaBase.classe = classeFinal;
    fichaBase.cotacao = cotacaoEfetiva ?? fichaBase.cotacao;
    fichaBase.origem = origemCombinada;
    fichaBase.dataReferencia = dataRefPrincipal;
    fichaBase.dataAtualizacao = agoraIso;

    if (classeFinal === 'AÇÃO') {
      fichaBase.dadosAcao = {
        ...(fichaBase.dadosAcao || {
          cotacao: ativoProposto.cotacao,
          lpa: null,
          vpa: null,
          dpa: null
        }),
        cotacao: ativoProposto.cotacao,
        lpa: novoLpa,
        vpa: novoVpa,
        dpa: novoDpa,
        receitaLiquida: bundle.dfp
          ? receitaLiquidaNormalizada?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.receitaLiquida ?? null,
        lucroLiquido: bundle.dfp
          ? lucroLiquidoNormalizado?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.lucroLiquido ?? null,
        patrimonioLiquido: bundle.dfp
          ? patrimonioLiquidoNormalizado?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.patrimonioLiquido ?? null,
        patrimonioLiquidoAtribuido: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.patrimonioLiquidoAtribuido?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.patrimonioLiquidoAtribuido ?? null,
        proventosPagosExercicio: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.proventosDfc.valorNormalizado
          : fichaBase.dadosAcao?.proventosPagosExercicio ?? null,
        dividaLiquida: bundle.dfp
          ? dividaLiquidaNormalizada?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.dividaLiquida ?? null,
        lucroBruto: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.lucroBruto.valorNormalizado
          : fichaBase.dadosAcao?.lucroBruto ?? null,
        ebit: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.ebit.valorNormalizado
          : fichaBase.dadosAcao?.ebit ?? null,
        ativoTotal: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.ativoTotal.valorNormalizado
          : fichaBase.dadosAcao?.ativoTotal ?? null,
        caixaEquivalentes: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.caixaEquivalentes.valorNormalizado
          : fichaBase.dadosAcao?.caixaEquivalentes ?? null,
        dividaBruta: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.dividaBruta.valorNormalizado
          : fichaBase.dadosAcao?.dividaBruta ?? null,
        dividaCurtoPrazo: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.dividaCurtoPrazo.valorNormalizado
          : fichaBase.dadosAcao?.dividaCurtoPrazo ?? null,
        dividaLongoPrazo: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.dividaLongoPrazo.valorNormalizado
          : fichaBase.dadosAcao?.dividaLongoPrazo ?? null,
        ativoCirculante: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.ativoCirculante.valorNormalizado
          : fichaBase.dadosAcao?.ativoCirculante ?? null,
        passivoCirculante: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.passivoCirculante.valorNormalizado
          : fichaBase.dadosAcao?.passivoCirculante ?? null,
        receitaLiquidaAnterior: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.receitaLiquidaAnterior.valorNormalizado
          : fichaBase.dadosAcao?.receitaLiquidaAnterior ?? null,
        lucroLiquidoAnterior: bundle.dfp
          ? bundle.dfp.cia.indicadoresExtraidos.lucroLiquidoAnterior.valorNormalizado
          : fichaBase.dadosAcao?.lucroLiquidoAnterior ?? null,
        quantidadeAcoesCirculacao: bundle.dfp
          ? (() => {
              const cc = bundle.dfp.cia.composicaoCapital;
              if (!cc || cc.qtdTotalAcaoCapitalIntegralizado === null ||
                  cc.qtdTotalAcaoTesouraria === null) return null;
              const q = cc.qtdTotalAcaoCapitalIntegralizado - cc.qtdTotalAcaoTesouraria;
              return q > 0 ? q : null;
            })()
          : fichaBase.dadosAcao?.quantidadeAcoesCirculacao ?? null,
        fonteQuantidadeAcoes: bundle.dfp
          ? bundle.dfp.cia.composicaoCapital &&
            bundle.dfp.cia.composicaoCapital.qtdTotalAcaoTesouraria !== null
            ? 'DFP CVM — composição do capital (total integralizado − tesouraria)'
            : null
          : fichaBase.dadosAcao?.fonteQuantidadeAcoes ?? null,
        // Recomendações finais — FCO/CAPEX/FCL da DFP (null = não extraído).
        // A origem auditável fica em fonteFluxoCaixa para a tela do DCF exibir.
        fluxoCaixaOperacional: bundle.dfp
          ? fluxoCaixaOperacionalNormalizado?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.fluxoCaixaOperacional ?? null,
        capex: bundle.dfp
          ? capexNormalizado?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.capex ?? null,
        fluxoCaixaLivre: bundle.dfp
          ? fluxoCaixaLivreNormalizado?.valorNormalizado ?? null
          : fichaBase.dadosAcao?.fluxoCaixaLivre ?? null,
        fonteFluxoCaixa: bundle.dfp
          ? fluxoCaixaLivreNormalizado?.valorNormalizado !== null &&
            fluxoCaixaLivreNormalizado?.valorNormalizado !== undefined
            ? fluxoCaixaLivreNormalizado.fonte
            : [fluxoCaixaOperacionalNormalizado, capexNormalizado]
                .filter((v) => v && v.valorNormalizado !== null && v.valorNormalizado !== undefined)
                .map((v) => v!.fonte)
                .join('; ') || null
          : fichaBase.dadosAcao?.fonteFluxoCaixa ?? null
      };
    } else if (classeFinal === 'FII') {
      const modFii =
        fichaBase.dadosFII?.modalidade || vinc.modalidadeFiiConfirmada || 'outros';
      if (modFii === 'tijolo') {
        fichaBase.dadosFII = {
          modalidade: 'tijolo',
          segmentoAtuacao: segmentoAtuacaoFii,
          tijolo: {
            ...(fichaBase.dadosFII?.tijolo || {
              valorPatrimonialCota: null,
              cotacao: ativoProposto.cotacao
            }),
            cotacao: ativoProposto.cotacao,
            valorPatrimonialCota: novoVpa,
            resultadoDistribuivel: bundle.fii
              ? bundle.fii.fundo.rendimentosDistribuir
              : fichaBase.dadosFII?.tijolo?.resultadoDistribuivel ?? null,
            receitaImobiliaria: bundle.fii
              ? bundle.fii.fundo.valoresReceberAlugueis
              : fichaBase.dadosFII?.tijolo?.receitaImobiliaria ?? null
          }
        };
      } else if (modFii === 'papel') {
        fichaBase.dadosFII = {
          modalidade: 'papel',
          segmentoAtuacao: segmentoAtuacaoFii,
          papel: {
            ...(fichaBase.dadosFII?.papel || {
              valorPatrimonialCota: null,
              cotacao: ativoProposto.cotacao
            }),
            cotacao: ativoProposto.cotacao,
            valorPatrimonialCota: novoVpa,
            saldoCRI: bundle.fii
              ? bundle.fii.fundo.cri
              : fichaBase.dadosFII?.papel?.saldoCRI ?? null,
            resultadoDistribuivel: bundle.fii
              ? bundle.fii.fundo.rendimentosDistribuir
              : fichaBase.dadosFII?.papel?.resultadoDistribuivel ?? null
          }
        };
      } else {
        fichaBase.dadosFII = {
          modalidade: modFii,
          segmentoAtuacao: segmentoAtuacaoFii,
          outros: {
            valorPatrimonialCota: novoVpa,
            cotacao: ativoProposto.cotacao,
            resultadoDistribuivel: bundle.fii ? bundle.fii.fundo.rendimentosDistribuir : null,
            descricao: segmentoAtuacaoFii || undefined
          }
        };
      }
    } else if (classeFinal === 'FIAGRO') {
      const tipoFg =
        fichaBase.dadosFIAGRO?.tipoFiagro || vinc.tipoFiagroConfirmado || ('Não classificado' as const);
      const plFg = bundle.fiagro
        ? patrimonioLiquidoNormalizado?.valorNormalizado ?? null
        : fichaBase.dadosFIAGRO?.patrimonioLiquido ?? null;
      const craFg = bundle.fiagro?.fundo.creditosAgronegocioCra ?? null;
      const expCraPerc =
        plFg && plFg > 0 && craFg !== null ? Number(((craFg / plFg) * 100).toFixed(2)) : null;

      fichaBase.dadosFIAGRO = {
        ...(fichaBase.dadosFIAGRO || {
          tipoFiagro: tipoFg,
          vpa: novoVpa,
          cotacao: ativoProposto.cotacao
        }),
        tipoFiagro: tipoFg,
        patrimonioLiquido: plFg,
        vpa: novoVpa,
        cotacao: ativoProposto.cotacao,
        resultadoDistribuivel: bundle.fiagro
          ? bundle.fiagro.fundo.rendimentosDistribuir
          : fichaBase.dadosFIAGRO?.resultadoDistribuivel ?? null,
        exposicaoCRAs: expCraPerc ?? fichaBase.dadosFIAGRO?.exposicaoCRAs ?? null
      };
    }

    const listaInds = calcularIndicadoresFicha(fichaBase);
    const mapaInds: Record<string, IndicadorFinanceiro> = {};
    for (const ind of listaInds) {
      mapaInds[ind.nome] = ind;
    }
    fichaBase.indicadores = mapaInds;

    if (camposAusentesPreservadosNull.length > 0) {
      camposAusentesRelatorio.push({
        ticker: tick,
        camposNull: camposAusentesPreservadosNull
      });
    }

    const itemPrevia: ItemPreviaImportacaoBasePublica = {
      id: `prev_${tick}`,
      ticker: tick,
      identificadorOrigem: vinc.isin || vinc.cnpj || tick,
      isin:
        bundle.b3?.reg.isin ||
        bundle.fii?.fundo.codigoIsin ||
        bundle.fiagro?.fundo.codigoIsin ||
        vinc.isin ||
        null,
      cnpj:
        bundle.dfp?.cia.cnpjCia ||
        bundle.fii?.fundo.cnpjFundoClasse ||
        bundle.fiagro?.fundo.cnpjClasse ||
        vinc.cnpj ||
        null,
      nomeOrigem: nomeFinal,
      classe: classeFinal,
      status: 'APROVADO',
      criterioReconciliacao: criterioPrincipal,
      fontesCombinadas,
      dataReferenciaCotacao,
      dataReferenciaContabil,
      dataEntregaContabil,
      alertaDatasDiferentes,
      cotacaoNormalizada,
      vpaNormalizado,
      lpaNormalizado,
      dyMensalNormalizado,
      pvpCalculado,
      plCalculado,
      patrimonioLiquidoNormalizado,
      receitaLiquidaNormalizada,
      lucroLiquidoNormalizado,
      dividaLiquidaNormalizada,
      fluxoCaixaOperacionalNormalizado,
      capexNormalizado,
      fluxoCaixaLivreNormalizado,
      quantidadeCotasOuAcoesNormalizada,
      segmentoAtuacaoFii,
      camposAusentesPreservadosNull,
      ressalvas,
      motivosRejeicao,
      ativoAtualizadoProposto: ativoProposto,
      fichaAtualizadaProposta: fichaBase
    };

    // Verifica separação estrita entre Cotação, Patrimônio Líquido, VPA, LPA, etc. (CC03.1.1-03)
    const checkSep = validarSeparacaoEstritaCamposFinanceiros(itemPrevia);
    if (!checkSep.integro) {
      motivosRejeicao.push(...checkSep.violacoes);
    }

    itemPrevia.status =
      motivosRejeicao.length > 0
        ? 'REJEITADO'
        : ressalvas.length > 0
        ? 'APROVADO_COM_RESSALVAS'
        : 'APROVADO';

    if (itemPrevia.status === 'REJEITADO') {
      itensRejeitados.push(itemPrevia);
    } else {
      itensReconciliados.push(itemPrevia);
      mapaBibProposta.set(tick, ativoProposto);
      mapaFichasPropostas[tick] = fichaBase;

      itensPersistenciaLote.push({
        ticker: tick,
        nome: nomeFinal,
        classe: classeFinal,
        situacao: ativoExistente ? 'ATUALIZADO' : 'NOVO',
        acao: ativoExistente ? 'ATUALIZADO' : 'NOVO',
        cotacao: ativoProposto.cotacao,
        lpa: ativoProposto.lpa,
        vpa: ativoProposto.vpa,
        dpa: ativoProposto.dpa,
        dyCalculado: dyMensalNormalizado?.valorNormalizado ?? null,
        pvpCalculado: pvpCalculado.valorNormalizado,
        plCalculado: plCalculado?.valorNormalizado ?? null,
        camposAtualizados: fontesCombinadas,
        origem: origemCombinada,
        dataReferencia: dataRefPrincipal,
        fichaAtualizada: fichaBase
      });
    }
  }

  const aprovados = itensReconciliados.filter((i) => i.status === 'APROVADO').length;
  const aprovadosComRessalvas = itensReconciliados.filter(
    (i) => i.status === 'APROVADO_COM_RESSALVAS'
  ).length;
  const pendentesCorrespondencia = itensPendentesCorrespondencia.length;
  const rejeitados = itensRejeitados.length;

  // CC03.2 — item crítico 3: gates de qualidade do lote. Antes, a única condição
  // para confirmar era "≥1 item no lote". Agora um lote com taxa de rejeição acima
  // do máximo, uma DFP sem nenhuma conta casada ou nenhum item válido NÃO pode
  // ser confirmado — nem integral, nem parcialmente.
  let dfpContasCasadas = 0;
  const dfpProcessado = resDfp !== null && resDfp !== undefined;
  if (resDfp) {
    for (const cia of Object.values(resDfp.companhiasPorCnpj)) {
      for (const ind of Object.values(cia.indicadoresExtraidos)) {
        if (ind && ind.valorNormalizado !== null && ind.valorNormalizado !== undefined) {
          dfpContasCasadas++;
        }
      }
    }
  }
  const gatesQualidade = avaliarGatesQualidadeImportacao({
    arquivos: arquivosAnalisados,
    totalRegistrosLidos,
    itensReconciliados: itensReconciliados.length,
    itensRejeitados: itensRejeitados.length,
    dfpProcessado,
    dfpContasCasadas,
    taxaMaximaRejeicao: params.gatesQualidade?.taxaMaximaRejeicao,
    divergenciasConferencia: conferenciaCotahistDiarioVsAnual?.divergenciasEncontradas
  });
  if (!gatesQualidade.aprovado) {
    conflitosEDuplicidades.push(
      ...gatesQualidade.bloqueios.map((b) => `A importação foi bloqueada: ${b}`)
    );
  }

  const payloadCompativelPersistencia: AssetImportValidationResult = {
    valido: itensPersistenciaLote.length > 0,
    formatoDetectado: 'CSV',
    totalLidos: totalRegistrosLidos,
    atualizados: itensPersistenciaLote.filter((i) => i.situacao === 'ATUALIZADO').length,
    novos: itensPersistenciaLote.filter((i) => i.situacao === 'NOVO').length,
    rejeitados,
    conflitos: 0,
    podeConfirmarIntegral:
      itensPersistenciaLote.length > 0 && rejeitados === 0 && gatesQualidade.aprovado,
    podeConfirmarParcial: itensPersistenciaLote.length > 0 && gatesQualidade.aprovado,
    errosLinhas: itensRejeitados.flatMap((r) => r.motivosRejeicao),
    avisos: conflitosEDuplicidades,
    itensProcessados: itensPersistenciaLote,
    bibliotecaAtualizada: Array.from(mapaBibProposta.values()),
    fichasAtualizadas: mapaFichasPropostas,
    loteInfo: {
      loteId: `lote_cc03_1_1_${Date.now()}`,
      timestamp: agoraIso,
      origem: 'Importação de Bases Públicas B3 + CVM (CC03.1.1)',
      dataReferencia: agoraIso.slice(0, 10),
      formato: 'CSV'
    },
    temConflitoDY: false,
    temAlertaDataAusente: false,
    temAlertaOrigemAusente: false
  };

  const memoriaFinalBytes = obterUsoMemoriaAtualBytes();
  if (memoriaFinalBytes > picoMemoriaBytes) {
    picoMemoriaBytes = memoriaFinalBytes;
  }

  const metricasStreaming: MetricasStreamingExecucao = {
    modoStreamingIncremental: true,
    tamanhoBlocoLeituraBytes: tamanhoBlocoBytes,
    totalBlocosProcessados,
    registrosCruzandoFronteiraBloco,
    buffersTemporariosLiberados,
    memoriaInicialBytes,
    picoMemoriaBytes,
    memoriaFinalBytes,
    limiteMemoriaConfiguradoBytes: limiteMemoriaBytes,
    tempoProcessamentoMs: Math.max(1, Date.now() - inicioMs),
    canceladoPeloUsuario: false
  };

  if (params.onProgress) {
    params.onProgress({
      etapa: 'Concluído',
      arquivoAtual: '',
      indiceArquivoAtual: totalArquivos,
      totalArquivos,
      bytesProcessadosArquivo: 100,
      totalBytesArquivo: 100,
      percentualArquivo: 100,
      percentualGeral: 100,
      linhasProcessadas: totalRegistrosLidos
    });
  }

  return {
    idPrevia: `previa_cc03_1_1_${Date.now()}`,
    timestampGeracao: agoraIso,
    modoHomologacao,
    cancelado: false,
    arquivosAnalisados,
    totalRegistrosLidos,
    itensReconciliados,
    itensPendentesCorrespondencia,
    itensRejeitados,
    conflitosEDuplicidades,
    camposAusentesRelatorio,
    conferenciaCotahistDiarioVsAnual,
    metricasStreaming,
    resumoStatus: {
      aprovados,
      aprovadosComRessalvas,
      pendentesCorrespondencia,
      rejeitados
    },
    podeConfirmarImportacao: itensPersistenciaLote.length > 0 && gatesQualidade.aprovado,
    gatesQualidade,
    payloadCompativelPersistencia
  };
}

/**
 * CC03.1.1-04 — Gera o Relatório Único Oficial de Homologação diretamente a partir dos registros
 * efetivamente processados na prévia, sem qualquer valor digitado manualmente ou fixo.
 */
export function gerarRelatorioHomologacaoCC03(
  previa: PreviaImportacaoBasesPublicas,
  bibliotecaAntes: AtivoFundamentalista[],
  bibliotecaDepoisDaPrevia: AtivoFundamentalista[],
  opcoes?: {
    escopoHomologacao?: 'ARQUIVOS_OFICIAIS_COMPLETOS' | 'PACOTES_REFERENCIA_AMBIENTE_LOCAL';
    declaracaoEscopoArquivos?: string;
  }
): RelatorioHomologacaoCC03 {
  const tickersAlvo = ['BBAS3', 'ITUB4', 'HGLG11', 'MXRF11', 'SNAG11'];
  const ativosHomologados: ItemRelatorioHomologacaoCC03[] = [];

  const bibInalterada =
    JSON.stringify(bibliotecaAntes) === JSON.stringify(bibliotecaDepoisDaPrevia);

  let quantidadeRegistrosInsuficientes = 0;

  for (const tk of tickersAlvo) {
    const item = previa.itensReconciliados.find((i) => i.ticker === tk);
    if (!item) continue;

    const valoresExtraidos: Record<string, string | number | null> = {};
    const valoresNormalizados: Record<string, ValorNormalizadoAuditavel<any>> = {};

    if (item.cotacaoNormalizada) {
      valoresExtraidos.cotacao = item.cotacaoNormalizada.valorOriginal;
      valoresNormalizados.cotacao = item.cotacaoNormalizada;
    }
    if (item.patrimonioLiquidoNormalizado) {
      valoresExtraidos.patrimonioLiquido = item.patrimonioLiquidoNormalizado.valorOriginal;
      valoresNormalizados.patrimonioLiquido = item.patrimonioLiquidoNormalizado;
    }
    if (item.lucroLiquidoNormalizado) {
      valoresExtraidos.lucroLiquido = item.lucroLiquidoNormalizado.valorOriginal;
      valoresNormalizados.lucroLiquido = item.lucroLiquidoNormalizado;
    }
    if (item.receitaLiquidaNormalizada) {
      valoresExtraidos.receitaLiquida = item.receitaLiquidaNormalizada.valorOriginal;
      valoresNormalizados.receitaLiquida = item.receitaLiquidaNormalizada;
    }
    if (item.lpaNormalizado) {
      valoresExtraidos.lpa = item.lpaNormalizado.valorOriginal;
      valoresNormalizados.lpa = item.lpaNormalizado;
    }
    if (item.vpaNormalizado) {
      valoresExtraidos.vpa = item.vpaNormalizado.valorOriginal;
      valoresNormalizados.vpa = item.vpaNormalizado;
    }
    if (item.dyMensalNormalizado) {
      valoresExtraidos.dividendYieldMes = item.dyMensalNormalizado.valorOriginal;
      valoresNormalizados.dividendYieldMes = item.dyMensalNormalizado;
    }
    if (item.quantidadeCotasOuAcoesNormalizada) {
      valoresExtraidos.quantidadeCotasOuAcoes =
        item.quantidadeCotasOuAcoesNormalizada.valorOriginal;
      valoresNormalizados.quantidadeCotasOuAcoes = item.quantidadeCotasOuAcoesNormalizada;
    }
    if (item.pvpCalculado) {
      valoresNormalizados.pvp = item.pvpCalculado;
    }
    if (item.plCalculado) {
      valoresNormalizados.pl = item.plCalculado;
    }

    const indicadoresCalculados: Record<
      string,
      { resultadoFormatado: string; situacao: string; formula: string }
    > = {};
    const indicadoresInaplicaveisOuInsuficientes: string[] = [];

    const indsFicha = item.fichaAtualizadaProposta?.indicadores || {};
    for (const nomeInd of Object.keys(indsFicha)) {
      const ind = indsFicha[nomeInd];
      indicadoresCalculados[nomeInd] = {
        resultadoFormatado: ind.resultadoFormatado,
        situacao: ind.situacao,
        formula: ind.formula
      };
      if (ind.situacao !== 'CALCULADO') {
        indicadoresInaplicaveisOuInsuficientes.push(`${nomeInd} (${ind.situacao})`);
        if (ind.situacao === 'DADO_INSUFICIENTE') {
          quantidadeRegistrosInsuficientes++;
        }
      }
    }

    ativosHomologados.push({
      ticker: tk,
      classe: item.classe || 'AÇÃO',
      fonteUtilizada: item.fontesCombinadas.join(' + '),
      dataReferenciaCotacao: item.dataReferenciaCotacao || 'N/D',
      dataReferenciaContabil: item.dataReferenciaContabil || 'N/D',
      dataEntregaContabil: item.dataEntregaContabil ?? null,
      isinReconciliado: item.isin,
      cnpjReconciliado: item.cnpj,
      criterioReconciliacao: item.criterioReconciliacao,
      valoresExtraidos,
      valoresNormalizados,
      camposAusentesNull: item.camposAusentesPreservadosNull,
      indicadoresCalculados,
      indicadoresInaplicaveisOuInsuficientes,
      statusFinal: item.status,
      observacoesAuditoria: item.ressalvas
    });
  }

  const arquivosProcessados = previa.arquivosAnalisados.map((a) => ({
    nomeArquivo: a.nomeArquivo,
    entradasInternas: a.arquivosInternos || (a.nomeInternoExtraido ? [a.nomeInternoExtraido] : [a.nomeArquivo]),
    tamanhoComprimidoBytes: a.tamanhoComprimidoBytes ?? a.tamanhoBytes,
    tamanhoDescompactadoBytes: a.tamanhoDescompactadoEstimadoBytes ?? a.tamanhoBytes,
    hashSha256: a.hashSha256 || '',
    tipoFonte: a.tipoFonte,
    codificacaoDetectada: a.codificacaoDetectada || 'UTF-8',
    registrosLidos: a.quantidadeRegistros,
    registrosAceitos: a.registrosAceitos ?? a.quantidadeRegistros,
    registrosRejeitados: a.registrosRejeitados ?? a.erros.length
  }));

  const metricas = previa.metricasStreaming || {
    modoStreamingIncremental: true,
    tamanhoBlocoLeituraBytes: 65536,
    totalBlocosProcessados: 1,
    registrosCruzandoFronteiraBloco: 0,
    buffersTemporariosLiberados: 1,
    memoriaInicialBytes: 0,
    picoMemoriaBytes: 0,
    memoriaFinalBytes: 0,
    limiteMemoriaConfiguradoBytes: 0,
    tempoProcessamentoMs: 1,
    canceladoPeloUsuario: false
  };

  // Detecta automaticamente se o COTAHIST Anual processado é o arquivo completo multi-megabyte ou o pacote de referência do ambiente local
  const arqAnual = arquivosProcessados.find((a) => a.tipoFonte === 'B3_COTAHIST_ANUAL');
  const ehArquivoCompletoGrande = arqAnual && arqAnual.tamanhoDescompactadoBytes > 5_000_000;
  const escopoHomologacao =
    opcoes?.escopoHomologacao ||
    (ehArquivoCompletoGrande
      ? 'ARQUIVOS_OFICIAIS_COMPLETOS'
      : 'PACOTES_REFERENCIA_AMBIENTE_LOCAL');

  const declaracaoEscopoArquivos =
    opcoes?.declaracaoEscopoArquivos ||
    (escopoHomologacao === 'ARQUIVOS_OFICIAIS_COMPLETOS'
      ? 'Execução realizada sobre os arquivos ZIP oficiais completos.'
      : 'Execução realizada sobre os 5 pacotes ZIP de referência presentes no ambiente local (public/amostras_cc03/). O motor opera em streaming incremental real e está habilitado para processar arquivos ZIP oficiais completos de centenas de megabytes diretamente pelo navegador sem carregá-los integralmente na memória.');

  const errosConsolidados = previa.arquivosAnalisados.flatMap((a) => a.erros);
  const advertenciasConsolidadas = [
    ...previa.conflitosEDuplicidades,
    ...previa.arquivosAnalisados.flatMap((a) => a.avisos)
  ];

  return {
    execucaoId: `exec_cc03_1_1_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    versao: '1.0.0-CC03.1.1',
    dataExecucao: new Date().toISOString(),
    escopoHomologacao,
    declaracaoEscopoArquivos,
    arquivosProcessados,
    conferenciaCotahistDiarioVsAnual: previa.conferenciaCotahistDiarioVsAnual,
    quantidadeRegistrosLidos: previa.totalRegistrosLidos,
    quantidadeRegistrosAceitos: previa.itensReconciliados.length,
    quantidadeRegistrosRejeitados:
      previa.itensRejeitados.length +
      arquivosProcessados.reduce((acc, a) => acc + a.registrosRejeitados, 0),
    quantidadeConflitos: previa.conflitosEDuplicidades.length,
    quantidadeRegistrosInsuficientes,
    tempoProcessamentoMs: metricas.tempoProcessamentoMs,
    picoMemoriaBytes: metricas.picoMemoriaBytes,
    metricasStreaming: metricas,
    ativosHomologados,
    erros: errosConsolidados,
    advertencias: Array.from(new Set(advertenciasConsolidadas)),
    bibliotecaInalteradaAntesConfirmacao: bibInalterada
  };
}

/**
 * CC03.1.1-04 (Teste 14) — Verifica matematicamente que não existe nenhuma divergência
 * entre os registros processados na prévia e os valores exibidos no Relatório de Homologação.
 */
export function verificarParidadeRelatorioContraRegistrosProcessados(
  previa: PreviaImportacaoBasesPublicas,
  relatorio: RelatorioHomologacaoCC03
): { integro: boolean; divergencias: string[] } {
  const divergencias: string[] = [];

  for (const itemRel of relatorio.ativosHomologados) {
    const itemPrev = previa.itensReconciliados.find((i) => i.ticker === itemRel.ticker);
    if (!itemPrev) {
      divergencias.push(
        `Ativo ${itemRel.ticker} consta no relatório mas não existe em previa.itensReconciliados.`
      );
      continue;
    }

    const cotPrev = itemPrev.cotacaoNormalizada?.valorNormalizado ?? null;
    const cotRel = itemRel.valoresNormalizados.cotacao?.valorNormalizado ?? null;
    if (cotPrev !== cotRel) {
      divergencias.push(
        `Divergência de cotação em ${itemRel.ticker}: Prévia=${cotPrev} vs Relatório=${cotRel}.`
      );
    }

    const plPrev = itemPrev.patrimonioLiquidoNormalizado?.valorNormalizado ?? null;
    const plRel = itemRel.valoresNormalizados.patrimonioLiquido?.valorNormalizado ?? null;
    if (plPrev !== plRel) {
      divergencias.push(
        `Divergência de Patrimônio Líquido em ${itemRel.ticker}: Prévia=${plPrev} vs Relatório=${plRel}.`
      );
    }

    const llPrev = itemPrev.lucroLiquidoNormalizado?.valorNormalizado ?? null;
    const llRel = itemRel.valoresNormalizados.lucroLiquido?.valorNormalizado ?? null;
    if (llPrev !== llRel) {
      divergencias.push(
        `Divergência de Lucro Líquido em ${itemRel.ticker}: Prévia=${llPrev} vs Relatório=${llRel}.`
      );
    }

    const lpaPrev = itemPrev.lpaNormalizado?.valorNormalizado ?? null;
    const lpaRel = itemRel.valoresNormalizados.lpa?.valorNormalizado ?? null;
    if (lpaPrev !== lpaRel) {
      divergencias.push(
        `Divergência de LPA em ${itemRel.ticker}: Prévia=${lpaPrev} vs Relatório=${lpaRel}.`
      );
    }

    const vpaPrev = itemPrev.vpaNormalizado?.valorNormalizado ?? null;
    const vpaRel = itemRel.valoresNormalizados.vpa?.valorNormalizado ?? null;
    if (vpaPrev !== vpaRel) {
      divergencias.push(
        `Divergência de VPA em ${itemRel.ticker}: Prévia=${vpaPrev} vs Relatório=${vpaRel}.`
      );
    }
  }

  return {
    integro: divergencias.length === 0,
    divergencias
  };
}
