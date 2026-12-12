/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RegistroCotahistB3, ResultadoParseB3Cotahist } from './types';
import { normalizarDataPublica, normalizarIsin } from './normalizador';
import {
  iterarLinhasTextoIncremental,
  processarStreamLinhasIncremental,
  obterUsoMemoriaAtualBytes
} from './zipExtractor';

/**
 * Identifica a especificação principal do papel B3 a partir do campo ESPECI (pos 40-49)
 */
export function classificarEspecificacaoB3(
  especiRaw: string
): 'ON' | 'PN' | 'PNA' | 'PNB' | 'UNT' | 'CI' | 'OUTRO' {
  const s = (especiRaw || '').trim().toUpperCase();
  if (!s) return 'OUTRO';
  const token = s.split(/\s+/)[0];
  if (token === 'ON') return 'ON';
  if (token === 'PN') return 'PN';
  if (token === 'PNA') return 'PNA';
  if (token === 'PNB') return 'PNB';
  if (token === 'UNT') return 'UNT';
  if (token === 'CI' || s.startsWith('CI')) return 'CI';
  return 'OUTRO';
}

/**
 * Converte campo inteiro posicional B3 com 2 casas decimais implícitas e FATCOT opcional
 */
function converterPrecoPosicionalB3(raw13Chars: string, fatCot: number): number | null {
  const limpo = raw13Chars.trim();
  if (!/^\d+$/.test(limpo)) return null;
  const centavos = Number(limpo);
  if (!Number.isFinite(centavos)) return null;
  const divisorFator = fatCot > 0 ? fatCot : 1;
  return Number((centavos / (100 * divisorFator)).toFixed(4));
}

function converterInteiroPosicionalB3(rawChars: string): number | null {
  const limpo = rawChars.trim();
  if (!/^\d+$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * Faz o parse de uma única linha de 245 caracteres do arquivo COTAHIST da B3 (TIPREG = "01")
 */
export function parseLinhaCotahist01(
  linha: string,
  numeroLinha: number
): { registro?: RegistroCotahistB3; erro?: string; ignoradoMotivo?: string } {
  const raw = linha.endsWith('\r') ? linha.slice(0, -1) : linha;
  if (raw.length < 245) {
    return {
      erro: `Linha ${numeroLinha}: tamanho posicional inválido (${raw.length} caracteres; esperado mínimo de 245 caracteres no layout COTAHIST B3).`
    };
  }

  const tipReg = raw.slice(0, 2);
  if (tipReg !== '01') {
    return { ignoradoMotivo: `TIPREG=${tipReg}` };
  }

  const dataPregaoRaw = raw.slice(2, 10);
  const dataNorm = normalizarDataPublica(dataPregaoRaw);
  if (!dataNorm.valida || !dataNorm.dataIso) {
    return {
      erro: `Linha ${numeroLinha}: DATA DO PREGÃO inválida ("${dataPregaoRaw.trim()}").`
    };
  }

  const codBdi = raw.slice(10, 12).trim();
  const ticker = raw.slice(12, 24).trim().toUpperCase();
  if (!ticker) {
    return {
      erro: `Linha ${numeroLinha}: CODNEG (ticker) vazio no registro tipo "01".`
    };
  }

  const tpMerc = raw.slice(24, 27).trim();
  const nomeResumido = raw.slice(27, 39).trim();
  const especificacao = raw.slice(39, 49).trim();
  const especificacaoTipo = classificarEspecificacaoB3(especificacao);
  const moeda = raw.slice(52, 56).trim();

  const fatCotParsed = converterInteiroPosicionalB3(raw.slice(210, 217));
  const fatCot = fatCotParsed && fatCotParsed > 0 ? fatCotParsed : 1;

  const preUltSlice = raw.slice(108, 121);
  const preUltCentavosInteiro = converterInteiroPosicionalB3(preUltSlice);

  const preAbe = converterPrecoPosicionalB3(raw.slice(56, 69), fatCot);
  const preMax = converterPrecoPosicionalB3(raw.slice(69, 82), fatCot);
  const preMin = converterPrecoPosicionalB3(raw.slice(82, 95), fatCot);
  const preMed = converterPrecoPosicionalB3(raw.slice(95, 108), fatCot);
  const preUlt = converterPrecoPosicionalB3(preUltSlice, fatCot);
  const preOfc = converterPrecoPosicionalB3(raw.slice(121, 134), fatCot);
  const preOfv = converterPrecoPosicionalB3(raw.slice(134, 147), fatCot);

  if (
    preAbe === null ||
    preMax === null ||
    preMin === null ||
    preMed === null ||
    preUlt === null ||
    preOfc === null ||
    preOfv === null ||
    preUlt <= 0
  ) {
    return {
      erro: `Linha ${numeroLinha} (${ticker}): campos de preço posicionais inválidos ou cotação de fechamento (PREULT) menor ou igual a zero.`
    };
  }

  // CORREÇÃO CC03.2 — item crítico 4 (sanidade de preços): abertura, média e
  // fechamento devem estar dentro do intervalo [mínima, máxima] do pregão.
  // PREOFC/PREOFV ficam fora da checagem porque podem ser zero (sem oferta).
  // Uma linha que viole essa invariante indica arquivo corrompido ou layout
  // deslocado — ela é rejeitada com erro explícito, nunca importada em silêncio.
  if (preAbe > 0 && preMax > 0 && preMin > 0 && preMed > 0 && preUlt > 0) {
    if (preMin > preMax) {
      return {
        erro: `Linha ${numeroLinha} (${ticker}): PREMIN (${preMin}) maior que PREMAX (${preMax}) — preços inconsistentes.`
      };
    }
    const precosNoIntervalo: Array<[string, number]> = [
      ['PREABE', preAbe],
      ['PREMED', preMed],
      ['PREULT', preUlt]
    ];
    for (const [rotulo, valor] of precosNoIntervalo) {
      if (valor < preMin || valor > preMax) {
        return {
          erro: `Linha ${numeroLinha} (${ticker}): ${rotulo} (${valor}) fora do intervalo [PREMIN ${preMin}, PREMAX ${preMax}] — preços inconsistentes.`
        };
      }
    }
  }

  const totNeg = converterInteiroPosicionalB3(raw.slice(147, 152)) ?? 0;
  const quaTot = converterInteiroPosicionalB3(raw.slice(152, 170)) ?? 0;
  const volTot = converterPrecoPosicionalB3(raw.slice(170, 188), 1) ?? 0;

  const isinRaw = raw.slice(230, 242).trim().toUpperCase();
  const isinNorm = normalizarIsin(isinRaw);

  const mercadoVistaPadrao =
    tpMerc === '010' && (codBdi === '02' || codBdi === '12' || codBdi === '14');

  return {
    registro: {
      linhaOriginalNumero: numeroLinha,
      tipoRegistro: '01',
      dataPregaoOriginal: dataPregaoRaw,
      dataPregaoIso: dataNorm.dataIso,
      codBdi,
      ticker,
      tpMerc,
      nomeResumido,
      especificacao,
      especificacaoTipo,
      moeda,
      preAbe,
      preMax,
      preMin,
      preMed,
      preUlt,
      preUltBrutoPosicional: preUltSlice.trim(),
      preUltCentavosInteiro: preUltCentavosInteiro ?? Math.round(preUlt * 100 * fatCot),
      preOfc,
      preOfv,
      totNeg,
      quaTot,
      volTot,
      fatCot,
      isin: isinNorm.isin || isinRaw,
      mercadoVistaPadrao
    }
  };
}

/**
 * Detecta se o arquivo COTAHIST é Diário ou Anual pelo nome do arquivo ou pelo header "00"
 */
export function detectarSubtipoCotahist(
  nomeArquivo: string,
  conteudoAmostra?: string
): 'B3_COTAHIST_DIARIO' | 'B3_COTAHIST_ANUAL' {
  const upper = (nomeArquivo || '').toUpperCase();
  if (upper.includes('COTAHIST_A') || upper.includes('ANUAL')) {
    return 'B3_COTAHIST_ANUAL';
  }
  if (upper.includes('COTAHIST_D') || upper.includes('DIARIO')) {
    return 'B3_COTAHIST_DIARIO';
  }
  if (conteudoAmostra) {
    const primeiraLinha = conteudoAmostra.slice(0, 250).toUpperCase();
    if (primeiraLinha.includes('COTAHIST.A')) {
      return 'B3_COTAHIST_ANUAL';
    }
  }
  return 'B3_COTAHIST_DIARIO';
}

/**
 * Acumulador incremental para leitura em streaming do COTAHIST B3 sem reter todos os registros na memória.
 */
export class AcumuladorCotahistB3Incremental {
  public tipoFonte: 'B3_COTAHIST_DIARIO' | 'B3_COTAHIST_ANUAL';
  public nomeArquivo: string;
  public headerNomeArquivo?: string;
  public headerEncontrado = false;
  public dataGeracaoHeader?: string;
  public trailerEncontrado = false;
  public trailerNomeArquivo?: string;
  public trailerDataGeracao?: string;
  public trailerTotalRegistros: number | null = null;
  public trailerConsistente = false;
  public totalLinhasLidas = 0;
  public totalRegistrosTipo01 = 0;
  public totalRegistrosMercadoVista = 0;
  public totalIgnoradosFracionarioOpcoes = 0;
  public totalDuplicidadesDescartadas = 0;
  public registros: RegistroCotahistB3[] = [];
  public ultimoRegistroPorTicker: Record<string, RegistroCotahistB3> = {};
  public registrosPregaoReferencia: Record<string, RegistroCotahistB3> = {};
  /**
   * CC03.3 — item médio 12: registros por data de pregão, para a
   * conferência diário↔anual generalizada (qualquer data comum, não só
   * 2026-10-30). Mantém a data de referência fixada + as 31 datas mais
   * recentes, para não acumular o arquivo anual inteiro em memória.
   */
  public registrosPregaoPorData: Record<string, Record<string, RegistroCotahistB3>> = {};
  public historicoPorTicker: Record<string, RegistroCotahistB3[]> = {};
  public datasEncontradas = new Set<string>();
  public erros: string[] = [];
  public avisos: string[] = [];
  /**
   * CC03.3 — item médio 14: contadores NÃO capados. A lista exibida é
   * limitada a 200 entradas, mas o total real é preservado aqui, para que
   * `registrosRejeitados` e os gates de qualidade não subestimem os erros.
   */
  public totalErros = 0;
  public totalAvisos = 0;

  /**
   * CC03.3 — item médio 14: registra um erro contando-o sempre; a lista
   * exibida é capada em 200 entradas, mas o total real fica em totalErros.
   */
  private registrarErro(mensagem: string): void {
    this.totalErros++;
    if (this.erros.length < 200) this.erros.push(mensagem);
  }

  /** CC03.3 — item médio 14: mesmo padrão de registrarErro, para avisos. */
  private registrarAviso(mensagem: string): void {
    this.totalAvisos++;
    if (this.avisos.length < 200) this.avisos.push(mensagem);
  }

  private ultimaChavePregao: string | null = null;
  private limiteMemoriaBytes: number;
  private numeroLinhaGlobal = 0;
  private ultimaVerificacaoMemoriaLinha = 0;
  private acumularTodosRegistros: boolean;
  private apenasTickers?: Set<string>;
  private incluirMercadosNaoVistaNaLista: boolean;
  private dataPregaoConferencia: string;

  constructor(
    nomeArquivo: string,
    opcoes?: {
      acumularTodosRegistros?: boolean;
      apenasTickers?: Set<string>;
      incluirMercadosNaoVistaNaLista?: boolean;
      dataPregaoConferencia?: string;
      limiteMemoriaBytes?: number;
    }
  ) {
    this.nomeArquivo = nomeArquivo;
    this.tipoFonte = detectarSubtipoCotahist(nomeArquivo);
    this.acumularTodosRegistros = opcoes?.acumularTodosRegistros ?? false;
    this.apenasTickers = opcoes?.apenasTickers;
    this.incluirMercadosNaoVistaNaLista = opcoes?.incluirMercadosNaoVistaNaLista ?? false;
    this.dataPregaoConferencia = opcoes?.dataPregaoConferencia || '2026-10-30';
    this.limiteMemoriaBytes = opcoes?.limiteMemoriaBytes ?? 256 * 1024 * 1024;
    if (!Number.isFinite(this.limiteMemoriaBytes) || this.limiteMemoriaBytes < 16 * 1024 * 1024) {
      throw new Error('Limite de memória inválido. Configure pelo menos 16 MiB.');
    }
  }

  processarLinha(linhaRaw: string): void {
    this.numeroLinhaGlobal++;
    // Amostrar memória a cada 4.096 linhas evita uma chamada de runtime por registro
    // em COTAHIST anual (milhões de linhas), sem perder a proteção operacional.
    if (this.numeroLinhaGlobal - this.ultimaVerificacaoMemoriaLinha >= 4096) {
      this.ultimaVerificacaoMemoriaLinha = this.numeroLinhaGlobal;
      const memoriaAtual = obterUsoMemoriaAtualBytes();
      if (memoriaAtual > 0 && memoriaAtual > this.limiteMemoriaBytes) {
        throw new Error(`Limite de memória de processamento excedido: ${memoriaAtual} bytes.`);
      }
    }
    const semCr = linhaRaw.endsWith('\r') ? linhaRaw.slice(0, -1) : linhaRaw;
    if (!semCr || semCr.trim() === '') return;

    this.totalLinhasLidas++;
    const tipReg = semCr.slice(0, 2);

    if (tipReg === '00') {
      // CORREÇÃO CC03.2 — item crítico 4: o header passa a ser validado (antes era
      // extraído e nunca conferido). Nome interno vazio, sem "COTAHIST" ou data de
      // geração inválida indicam arquivo corrompido ou de outro layout.
      if (this.headerEncontrado) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: segundo registro header ("00") encontrado — arquivo COTAHIST inválido.`);
        return;
      }
      this.headerEncontrado = true;
      this.headerNomeArquivo = semCr.slice(2, 15).trim();
      this.dataGeracaoHeader = semCr.slice(23, 31).trim();
      if (!this.headerNomeArquivo || !this.headerNomeArquivo.toUpperCase().includes('COTAHIST')) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: header ("00") com nome interno inválido ("${this.headerNomeArquivo || ''}") — esperado nome COTAHIST.`);
      }
      const dataHeaderNorm = normalizarDataPublica(this.dataGeracaoHeader);
      if (!dataHeaderNorm.valida) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: header ("00") com data de geração inválida ("${this.dataGeracaoHeader || ''}").`);
      }
      if (this.headerNomeArquivo.toUpperCase().includes('COTAHIST.A')) {
        this.tipoFonte = 'B3_COTAHIST_ANUAL';
      }
      return;
    }

    if (tipReg === '99') {
      // CORREÇÃO CC03.2 — item crítico 4: o trailer (registro "99") passa a ser
      // lido e validado (antes era descartado). O total de registros do trailer
      // é conferido em finalizar() contra as linhas efetivamente lidas: arquivo
      // truncado ou com contagem divergente é REJEITADO, nunca importado como
      // completo. Layout do trailer B3: 99 + nome (pos 2-15) + "BOVESPA " +
      // data de geração (pos 23-31) + total de registros (pos 31-42, 11 dígitos).
      if (this.trailerEncontrado) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: segundo registro trailer ("99") encontrado — arquivo COTAHIST inválido.`);
        return;
      }
      this.trailerEncontrado = true;
      if (semCr.length < 42) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: trailer ("99") truncado (${semCr.length} caracteres; esperado mínimo de 42).`);
        return;
      }
      this.trailerNomeArquivo = semCr.slice(2, 15).trim();
      this.trailerDataGeracao = semCr.slice(23, 31).trim();
      const totalStr = semCr.slice(31, 42).trim();
      if (!/^\d+$/.test(totalStr)) {
        this.registrarErro(`Linha ${this.numeroLinhaGlobal}: trailer ("99") com total de registros inválido ("${totalStr}").`);
        this.trailerTotalRegistros = null;
      } else {
        this.trailerTotalRegistros = Number(totalStr);
      }
      if (this.headerEncontrado) {
        if (this.trailerNomeArquivo !== this.headerNomeArquivo) {
          this.registrarErro(`Trailer ("99") com nome interno ("${this.trailerNomeArquivo}") divergente do header ("${this.headerNomeArquivo}").`);
        }
        if (this.trailerDataGeracao !== this.dataGeracaoHeader) {
          this.registrarErro(`Trailer ("99") com data de geração ("${this.trailerDataGeracao}") divergente do header ("${this.dataGeracaoHeader}").`);
        }
      }
      return;
    }

    if (tipReg !== '01') {
      this.registrarErro(`Linha ${this.numeroLinhaGlobal}: TIPREG desconhecido ("${tipReg}").`);
      return;
    }

    this.totalRegistrosTipo01++;

    if (this.apenasTickers && semCr.length >= 24) {
      const tickRapido = semCr.slice(12, 24).trim().toUpperCase();
      if (!this.apenasTickers.has(tickRapido)) {
        return;
      }
    }

    const resLinha = parseLinhaCotahist01(semCr, this.numeroLinhaGlobal);
    if (resLinha.erro) {
      this.registrarErro(resLinha.erro);
      return;
    }
    if (!resLinha.registro) return;

    const reg = resLinha.registro;

    if (!reg.mercadoVistaPadrao) {
      this.totalIgnoradosFracionarioOpcoes++;
      if (this.incluirMercadosNaoVistaNaLista) {
        this.registrarAviso(
          `Linha ${this.numeroLinhaGlobal} (${reg.ticker}): mercado não-vista (TPMERC=${reg.tpMerc}, CODBDI=${reg.codBdi}) isolado do mercado à vista padrão.`
        );
      }
      return;
    }

    const chaveUnica = `${reg.ticker}|${reg.dataPregaoIso}|${reg.tpMerc}|${reg.codBdi}`;
    
    // Deduplicação limitada a registros consecutivos; não é índice global.
    // A auditoria independente dos arquivos oficiais diário e anual de 2026 confirmou
    // unicidade global das chaves do mercado à vista padrão. Mantemos a checagem
    // consecutiva como proteção adicional sem criar um índice crescente em memória.
    if (chaveUnica === this.ultimaChavePregao) {
      this.totalDuplicidadesDescartadas++;
      this.registrarAviso(
          `Pregão duplicado descartado para ${reg.ticker} em ${reg.dataPregaoIso} (linha ${this.numeroLinhaGlobal}).`
        );
      return;
    }
    this.ultimaChavePregao = chaveUnica;

    this.totalRegistrosMercadoVista++;
    this.datasEncontradas.add(reg.dataPregaoIso);

    if (reg.dataPregaoIso === this.dataPregaoConferencia) {
      this.registrosPregaoReferencia[reg.ticker] = reg;
    }
    this.registrarPregaoPorData(reg);

    const anterior = this.ultimoRegistroPorTicker[reg.ticker];
    if (!anterior || reg.dataPregaoIso >= anterior.dataPregaoIso) {
      this.ultimoRegistroPorTicker[reg.ticker] = reg;
    }

    if (this.acumularTodosRegistros) {
      this.registros.push(reg);
      if (!this.historicoPorTicker[reg.ticker]) {
        this.historicoPorTicker[reg.ticker] = [];
      }
      this.historicoPorTicker[reg.ticker].push(reg);
    }
  }

  /**
   * CC03.3 — item médio 12: registra o pregão no mapa por data, mantendo
   * a data de referência fixada + as 31 datas mais recentes (limite 32).
   * Datas mais antigas que tudo que já está no mapa são descartadas, pois
   * a conferência diário↔anual só faz sentido para datas presentes nos
   * dois arquivos (o diário cobre datas recentes).
   */
  private registrarPregaoPorData(reg: RegistroCotahistB3): void {
    const data = reg.dataPregaoIso;
    if (this.registrosPregaoPorData[data]) {
      this.registrosPregaoPorData[data][reg.ticker] = reg;
      return;
    }
    const LIMITE_DATAS = 32;
    const datas = Object.keys(this.registrosPregaoPorData);
    if (datas.length >= LIMITE_DATAS) {
      const descartaveis = datas.filter((d) => d !== this.dataPregaoConferencia).sort();
      const maisAntiga = descartaveis[0];
      if (!maisAntiga || maisAntiga >= data) return;
      delete this.registrosPregaoPorData[maisAntiga];
    }
    this.registrosPregaoPorData[data] = { [reg.ticker]: reg };
  }

  finalizar(): ResultadoParseB3Cotahist {
    // CORREÇÃO CC03.2 — item crítico 4: validação de integridade do arquivo.
    // Trailer ausente ou com contagem divergente do número de linhas lidas indica
    // arquivo truncado/corrompido e REJEITA o parse (valido=false) com erro explícito.
    // O total do trailer inclui header + registros "01" + o próprio trailer.
    if (!this.headerEncontrado) {
      this.registrarErro('Header (registro "00") ausente: não foi possível confirmar a origem do arquivo COTAHIST.');
    }
    if (!this.trailerEncontrado) {
      this.registrarErro('Trailer (registro "99") ausente: não foi possível confirmar a integridade do arquivo COTAHIST; arquivo possivelmente truncado.');
      this.trailerConsistente = false;
    } else if (this.trailerTotalRegistros === null) {
      this.trailerConsistente = false;
    } else if (this.trailerTotalRegistros !== this.totalLinhasLidas) {
      this.registrarErro(`Trailer (registro "99") divergente: total informado ${this.trailerTotalRegistros} registro(s), mas ${this.totalLinhasLidas} linha(s) foram lidas; arquivo possivelmente truncado ou corrompido.`);
      this.trailerConsistente = false;
    } else {
      this.trailerConsistente = this.totalErros === 0;
    }

    if (this.acumularTodosRegistros) {
      for (const tick of Object.keys(this.historicoPorTicker)) {
        this.historicoPorTicker[tick].sort((a, b) =>
          a.dataPregaoIso.localeCompare(b.dataPregaoIso)
        );
      }
    }

    return {
      valido: this.totalRegistrosMercadoVista > 0 && this.totalErros === 0,
      tipoFonte: this.tipoFonte,
      nomeArquivo: this.nomeArquivo,
      headerNomeArquivo: this.headerNomeArquivo,
      headerEncontrado: this.headerEncontrado,
      dataGeracaoHeader: this.dataGeracaoHeader,
      trailerEncontrado: this.trailerEncontrado,
      trailerNomeArquivo: this.trailerNomeArquivo,
      trailerDataGeracao: this.trailerDataGeracao,
      trailerTotalRegistros: this.trailerTotalRegistros,
      trailerConsistente: this.trailerConsistente,
      totalLinhasLidas: this.totalLinhasLidas,
      totalRegistrosTipo01: this.totalRegistrosTipo01,
      totalRegistrosMercadoVista: this.totalRegistrosMercadoVista,
      totalIgnoradosFracionarioOpcoes: this.totalIgnoradosFracionarioOpcoes,
      totalDuplicidadesDescartadas: this.totalDuplicidadesDescartadas,
      datasEncontradas: Array.from(this.datasEncontradas).sort(),
      registros: this.registros,
      ultimoRegistroPorTicker: this.ultimoRegistroPorTicker,
      registrosPregaoReferencia: this.registrosPregaoReferencia,
      /** CC03.3 — item médio 12: mapa por data para a conferência generalizada. */
      registrosPregaoPorData: this.registrosPregaoPorData,
      historicoPorTicker: this.historicoPorTicker,
      erros: this.erros,
      avisos: this.avisos,
      /** CC03.3 — item médio 14: totais reais, sem o teto de 200 da lista. */
      totalErros: this.totalErros,
      totalAvisos: this.totalAvisos
    };
  }
}

/**
 * Processa um ReadableStream<Uint8Array> de COTAHIST B3 de forma 100% incremental (streaming real)
 * sem carregar o texto completo na memória e sem acumular todos os registros históricos.
 */
export async function parseCotahistB3StreamIncremental(
  stream: ReadableStream<Uint8Array>,
  nomeArquivo = 'COTAHIST_A2026.TXT',
  opcoes?: {
    tamanhoBatchLinhas?: number;
    limiteMemoriaBytes?: number;
    acumularTodosRegistros?: boolean;
    apenasTickers?: Set<string>;
    signal?: AbortSignal;
    onProgress?: (progresso: {
      bytesLidos: number;
      linhasProcessadas: number;
      blocosLidos: number;
      registrosCruzandoFronteira: number;
    }) => void;
  }
): Promise<{
  resultado: ResultadoParseB3Cotahist;
  metricasStream: Awaited<ReturnType<typeof processarStreamLinhasIncremental>>;
}> {
  const acumulador = new AcumuladorCotahistB3Incremental(nomeArquivo, {
    acumularTodosRegistros: opcoes?.acumularTodosRegistros ?? false,
    apenasTickers: opcoes?.apenasTickers,
    limiteMemoriaBytes: opcoes?.limiteMemoriaBytes
  });

  const metricasStream = await processarStreamLinhasIncremental({
    stream,
    tamanhoBatchLinhas: opcoes?.tamanhoBatchLinhas || 1000,
    limiteMemoriaBytes: opcoes?.limiteMemoriaBytes,
    signal: opcoes?.signal,
    async onBatchLinhas(batch, prog) {
      for (let i = 0; i < batch.length; i++) {
        acumulador.processarLinha(batch[i]);
      }
      if (opcoes?.onProgress) {
        opcoes.onProgress(prog);
      }
      // Cede controle ao event loop entre batches
      await new Promise((r) => setTimeout(r, 0));
    }
  });

  return {
    resultado: acumulador.finalizar(),
    metricasStream
  };
}

/**
 * Processa conteúdo de arquivo COTAHIST B3 usando varredura incremental indexOf('\n') (sem split('\n'))
 */
export function parseCotahistB3Texto(
  conteudo: string,
  nomeArquivo = 'COTAHIST.TXT',
  opcoes?: {
    apenasTickers?: Set<string>;
    incluirMercadosNaoVistaNaLista?: boolean;
    acumularTodosRegistros?: boolean;
  }
): ResultadoParseB3Cotahist {
  const acumulador = new AcumuladorCotahistB3Incremental(nomeArquivo, {
    acumularTodosRegistros: opcoes?.acumularTodosRegistros ?? true,
    apenasTickers: opcoes?.apenasTickers,
    incluirMercadosNaoVistaNaLista: opcoes?.incluirMercadosNaoVistaNaLista
  });

  iterarLinhasTextoIncremental(conteudo, (linha) => {
    acumulador.processarLinha(linha);
  });

  return acumulador.finalizar();
}

/**
 * Processa arquivo COTAHIST Anual ou Diário em blocos assíncronos usando varredura incremental indexOf('\n')
 * (sem criar array com split('\n')).
 */
export async function parseCotahistB3EmBlocos(
  conteudo: string,
  nomeArquivo = 'COTAHIST_A2026.TXT',
  opcoes?: {
    tamanhoBlocoLinhas?: number;
    apenasTickers?: Set<string>;
    acumularTodosRegistros?: boolean;
    onProgress?: (progresso: {
      linhasProcessadas: number;
      totalLinhas: number;
      percentual: number;
    }) => void;
  }
): Promise<ResultadoParseB3Cotahist> {
  const acumulador = new AcumuladorCotahistB3Incremental(nomeArquivo, {
    acumularTodosRegistros: opcoes?.acumularTodosRegistros ?? true,
    apenasTickers: opcoes?.apenasTickers
  });

  const tamanhoBloco = opcoes?.tamanhoBlocoLinhas || 2500;
  const len = conteudo.length;
  let cursor = 0;
  let linhasProcessadas = 0;

  while (cursor < len) {
    let processadasNoBloco = 0;
    while (cursor < len && processadasNoBloco < tamanhoBloco) {
      let idx = conteudo.indexOf('\n', cursor);
      if (idx === -1) idx = len;
      let linha = conteudo.slice(cursor, idx);
      if (linha.endsWith('\r')) {
        linha = linha.slice(0, -1);
      }
      acumulador.processarLinha(linha);
      linhasProcessadas++;
      processadasNoBloco++;
      cursor = idx + 1;
    }

    if (opcoes?.onProgress) {
      const percentual = len > 0 ? Math.min(100, Math.round((cursor / len) * 100)) : 100;
      opcoes.onProgress({
        linhasProcessadas,
        totalLinhas: linhasProcessadas,
        percentual
      });
    }

    if (cursor < len) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return acumulador.finalizar();
}
