/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AtivoFundamentalista,
  ClasseAtivo,
  FichaFinanceiraCompleta,
  AssetImportValidationResult
} from '../../types';

export type TipoFonteBasePublica =
  | 'B3_COTAHIST_DIARIO'
  | 'B3_COTAHIST_ANUAL'
  | 'CVM_DFP'
  | 'CVM_FII'
  | 'CVM_FIAGRO'
  | 'NAO_RECONHECIDO';

export type StatusItemPreviaBasePublica =
  | 'APROVADO'
  | 'APROVADO_COM_RESSALVAS'
  | 'PENDENTE_CORRESPONDENCIA'
  | 'CONFLITO_DE_IDENTIDADE'
  | 'ARQUIVO_INCOMPLETO'
  | 'DADOS_INSUFICIENTES'
  | 'REJEITADO';

export type CriterioReconciliacao =
  | 'ISIN_EXATO'
  | 'CNPJ_VINCULO_VALIDADO'
  | 'TICKER_DIRETO_B3'
  | 'ASSOCIACAO_MANUAL_USUARIO'
  | 'SEM_CORRESPONDENCIA';

export type PeriodicidadeDemonstrativo = 'ANUAL' | 'TRIMESTRAL' | 'MENSAL' | 'DIARIO';

/**
 * Seção 10 & CC03.1.1-03 — Estrutura auditável obrigatória para cada valor normalizado
 */
export interface ValorNormalizadoAuditavel<T = number | null> {
  campo: string;
  valorOriginal: number | string | null;
  unidadeOriginal:
    | 'UNIDADE'
    | 'MIL'
    | 'PERCENTUAL'
    | 'FRACAO'
    | 'CENTAVOS_IMPLICITOS'
    | 'TEXTO'
    | 'DESCONHECIDA';
  valorNormalizado: T;
  unidadeNormalizada:
    | 'R$'
    | 'R$/ACAO'
    | 'R$/COTA'
    | '%'
    | 'MULTIPLO_X'
    | 'UNIDADES'
    | 'COTAS'
    | 'ACOES'
    | 'TEXTO';
  fonte: string;
  arquivoOrigem?: string;
  dataReferencia: string;
  dataEntrega?: string | null;
  dataProcessamento: string;
  metodologia: string;
  registroValidacao?: string;
  alerta?: string;
}

/**
 * Métricas de streaming incremental e uso de memória (CC03.1.1-01)
 */
export interface MetricasStreamingExecucao {
  modoStreamingIncremental: boolean;
  tamanhoBlocoLeituraBytes: number;
  totalBlocosProcessados: number;
  registrosCruzandoFronteiraBloco: number;
  buffersTemporariosLiberados: number;
  memoriaInicialBytes: number;
  picoMemoriaBytes: number;
  memoriaFinalBytes: number;
  limiteMemoriaConfiguradoBytes: number;
  tempoProcessamentoMs: number;
  canceladoPeloUsuario: boolean;
}

export interface ProgressoImportacaoBasePublica {
  etapa: string;
  arquivoAtual: string;
  indiceArquivoAtual: number;
  totalArquivos: number;
  bytesProcessadosArquivo: number;
  totalBytesArquivo: number;
  percentualArquivo: number;
  percentualGeral: number;
  linhasProcessadas: number;
}

/**
 * Seção 5 — Registro extraído de arquivo posicional COTAHIST da B3 (245 caracteres, TIPREG = "01")
 */
export interface RegistroCotahistB3 {
  linhaOriginalNumero: number;
  tipoRegistro: '01';
  dataPregaoOriginal: string; // YYYYMMDD (pos 03-10)
  dataPregaoIso: string;      // YYYY-MM-DD
  codBdi: string;             // pos 11-12 ("02" lote padrão, "12" FII, "96" fracionário, etc.)
  ticker: string;             // pos 13-24
  tpMerc: string;             // pos 25-27 ("010" vista, "020" fracionário, "070"/"080" opções)
  nomeResumido: string;       // pos 28-39
  especificacao: string;      // pos 40-49 (ON, PN, PNA, PNB, UNT, CI, etc.)
  especificacaoTipo: 'ON' | 'PN' | 'PNA' | 'PNB' | 'UNT' | 'CI' | 'OUTRO';
  moeda: string;              // pos 53-56
  preAbe: number;             // pos 57-69 (2 casas decimais implícitas, ajustado por fatCot)
  preMax: number;             // pos 70-82
  preMin: number;             // pos 83-95
  preMed: number;             // pos 96-108
  preUlt: number;             // pos 109-121 (cotação de fechamento)
  preUltBrutoPosicional?: string; // string original de 13 dígitos pos 109-121 (ex: "00000003580")
  preUltCentavosInteiro?: number; // inteiro exato em centavos*fatCot (ex: 3580)
  preOfc: number;             // pos 122-134 (melhor oferta de compra)
  preOfv: number;             // pos 135-147 (melhor oferta de venda)
  totNeg: number;             // pos 148-152
  quaTot: number;             // pos 153-170
  volTot: number;             // pos 171-188 (2 casas decimais implícitas)
  fatCot: number;             // pos 211-217 (fator de cotação: 1, 100, 1000...)
  isin: string;               // pos 231-242
  mercadoVistaPadrao: boolean;
}

export interface ResultadoParseB3Cotahist {
  valido: boolean;
  tipoFonte: 'B3_COTAHIST_DIARIO' | 'B3_COTAHIST_ANUAL';
  nomeArquivo: string;
  headerNomeArquivo?: string;
  headerEncontrado?: boolean;
  dataGeracaoHeader?: string;
  /** CC03.2 — item crítico 4: trailer (registro "99") lido e validado. */
  trailerEncontrado?: boolean;
  trailerNomeArquivo?: string;
  trailerDataGeracao?: string;
  trailerTotalRegistros?: number | null;
  /** true somente quando trailer presente, contagem igual às linhas lidas e sem erros. */
  trailerConsistente?: boolean;
  totalLinhasLidas: number;
  totalRegistrosTipo01: number;
  totalRegistrosMercadoVista: number;
  totalIgnoradosFracionarioOpcoes: number;
  totalDuplicidadesDescartadas: number;
  datasEncontradas?: string[];
  registros: RegistroCotahistB3[];
  ultimoRegistroPorTicker: Record<string, RegistroCotahistB3>;
  registrosPregaoReferencia?: Record<string, RegistroCotahistB3>;
  /** CC03.3 — item médio 12: registros por data de pregão (data de referência + 31 mais recentes). */
  registrosPregaoPorData?: Record<string, Record<string, RegistroCotahistB3>>;
  historicoPorTicker: Record<string, RegistroCotahistB3[]>;
  erros: string[];
  avisos: string[];
  /** CC03.3 — item médio 14: totais reais de erros/avisos, sem o teto de 200 da lista exibida. */
  totalErros?: number;
  totalAvisos?: number;
}

/**
 * Seção 6 — Registro individual de conta contábil CVM DFP
 */
export interface LinhaContaDfpCvm {
  cnpjCia: string;
  dtRefer: string;        // YYYY-MM-DD
  versao: number;
  denomCia: string;
  cdCvm: string;
  grupoDfp: string;       // BPA_con, BPA_ind, BPP_con, BPP_ind, DRE_con, DRE_ind, DFC_MD_con, DMPL_con
  arquivoOrigem?: string;
  tipoDemonstracao: 'CONSOLIDADO' | 'INDIVIDUAL';
  moeda: string;
  escalaMoeda: 'MIL' | 'UNIDADE';
  ordemExerc: string;     // 'ÚLTIMO' | 'PENÚLTIMO'
  dtIniExerc?: string;
  dtFimExerc: string;
  cdConta: string;
  dsConta: string;
  vlContaOriginal: number | null;
  vlContaBrutoTexto?: string;
  vlContaReais: number | null; // Ajustado pela ESCALA_MOEDA (exceto valores por ação)
  stContaFixa?: string;
  ehValorPorAcao: boolean;
}

export interface ComposicaoCapitalDfpCvm {
  cnpjCia: string;
  dtRefer: string;
  versao: number;
  denomCia: string;
  arquivoOrigem?: string;
  qtdAcaoOrdinariaCapitalIntegralizado: number | null;
  qtdAcaoPreferencialCapitalIntegralizado: number | null;
  qtdTotalAcaoCapitalIntegralizado: number | null;
  qtdAcaoOrdinariaTesouraria: number | null;
  qtdAcaoPreferencialTesouraria: number | null;
  qtdTotalAcaoTesouraria: number | null;
  /** Fator aplicado quando a companhia reporta quantidades em milhares
   * (conferido contra lucro atribuído / LPA); 1 ou ausente = como reportado. */
  fatorEscalaQuantidade?: number;
}

export interface DemonstrativoCompanhiaDfpCvm {
  cnpjCia: string;
  denomCia: string;
  cdCvm: string;
  dtRefer: string;
  versaoSelecionada: number;
  versoesEncontradas: number[];
  periodicidade: PeriodicidadeDemonstrativo; // DFP 2025 -> 'ANUAL'
  exercicioSocial: string;
  tipoDemonstracaoPreferencial: 'CONSOLIDADO' | 'INDIVIDUAL';
  temConsolidado: boolean;
  temIndividual: boolean;
  composicaoCapital?: ComposicaoCapitalDfpCvm;
  contasConsolidado: LinhaContaDfpCvm[];
  contasIndividual: LinhaContaDfpCvm[];
  indicadoresExtraidos: {
    receitaLiquida: ValorNormalizadoAuditavel<number | null>;
    lucroBruto: ValorNormalizadoAuditavel<number | null>;
    ebit: ValorNormalizadoAuditavel<number | null>;
    lucroLiquido: ValorNormalizadoAuditavel<number | null>;
    ativoTotal: ValorNormalizadoAuditavel<number | null>;
    patrimonioLiquido: ValorNormalizadoAuditavel<number | null>;
    /** PL atribuído aos controladores (PL total − não controladores), base do VPA. */
    patrimonioLiquidoAtribuido: ValorNormalizadoAuditavel<number | null>;
    caixaEquivalentes: ValorNormalizadoAuditavel<number | null>;
    dividaBruta: ValorNormalizadoAuditavel<number | null>;
    dividaLiquida: ValorNormalizadoAuditavel<number | null>;
    lpaOficialCvm: ValorNormalizadoAuditavel<number | null>;
    lpaOnOficialCvm: ValorNormalizadoAuditavel<number | null>;
    lpaPnOficialCvm: ValorNormalizadoAuditavel<number | null>;
    vpaOficialCvm: ValorNormalizadoAuditavel<number | null>;
    proventosDfc: ValorNormalizadoAuditavel<number | null>;
    /**
     * Recomendações finais — extração DFC/DFP para o DCF (contas 6.01 e 6.02).
     * fluxoCaixaOperacional: conta 6.01 "Caixa Líquido Atividades Operacionais".
     * capex: subconta de 6.02 de aquisição de imobilizado, SOMENTE quando o
     * casamento é único e inequívoco; ambíguo ou ausente => null (nunca estimado).
     * fluxoCaixaLivre: FCO + CAPEX (CAPEX sai da DFC como valor negativo), só
     * quando ambos foram extraídos; caso contrário null.
     */
    fluxoCaixaOperacional: ValorNormalizadoAuditavel<number | null>;
    capex: ValorNormalizadoAuditavel<number | null>;
    fluxoCaixaLivre: ValorNormalizadoAuditavel<number | null>;
    dividaCurtoPrazo: ValorNormalizadoAuditavel<number | null>;
    dividaLongoPrazo: ValorNormalizadoAuditavel<number | null>;
    ativoCirculante: ValorNormalizadoAuditavel<number | null>;
    passivoCirculante: ValorNormalizadoAuditavel<number | null>;
    receitaLiquidaAnterior: ValorNormalizadoAuditavel<number | null>;
    lucroLiquidoAnterior: ValorNormalizadoAuditavel<number | null>;
  };
  avisos: string[];
}

export interface ResultadoParseCvmDfp {
  valido: boolean;
  tipoFonte: 'CVM_DFP';
  periodicidade: 'ANUAL';
  anoReferencia: string;
  arquivosProcessados: string[];
  totalLinhasLidas: number;
  companhiasPorCnpj: Record<string, DemonstrativoCompanhiaDfpCvm>;
  erros: string[];
  avisos: string[];
}

/**
 * Seção 7 — Registro reconciliado de FII (junção estrita Geral + Complemento + Ativo_Passivo)
 */
export interface RegistroInformeMensalFiiCvm {
  chaveComposta: string; // CNPJ_Fundo_Classe + Data_Referencia + Versao
  cnpjFundoClasse: string;
  codigoIsin: string | null;
  nomeFundoClasse: string;
  dataReferencia: string; // YYYY-MM-DD (separada de Data_Entrega)
  dataEntrega: string | null;
  versao: number;
  segmentoAtuacao: string | null; // Não confundir com modalidade (tijolo/papel)
  publicoAlvo: string | null;
  gestao: string | null;
  administrador: string | null;
  // Complemento
  patrimonioLiquido: ValorNormalizadoAuditavel<number | null>;
  quantidadeCotasEmitidas: ValorNormalizadoAuditavel<number | null>;
  valorPatrimonialCotas: ValorNormalizadoAuditavel<number | null>;
  totalNumeroCotistas: number | null;
  dividendYieldMes: ValorNormalizadoAuditavel<number | null>;
  /** Distribuição acumulada por cota: soma de DY mensal × VP/cota nas
   * competências do informe anual (até 12 meses; mesesDistribuicao diz quantos). */
  distribuicaoAcumuladaPorCota?: ValorNormalizadoAuditavel<number | null>;
  mesesDistribuicao?: number;
  // Ativo/Passivo
  totalInvestido: number | null;
  direitosBensImoveis: number | null;
  terrenos: number | null;
  imoveisRendaAcabados: number | null;
  imoveisRendaConstrucao: number | null;
  imoveisVendaAcabados: number | null;
  cri: number | null;
  lci: number | null;
  cotasFii: number | null;
  acoesSociedadesImobiliarias: number | null;
  valoresReceberAlugueis: number | null;
  contasReceberCreditos: number | null;
  totalPassivo: number | null;
  rendimentosDistribuir: number | null;
  taxaAdministracaoPagar: number | null;
  taxaPerformancePagar: number | null;
  obrigaAquisicaoImoveis: number | null;
  adiantamentoAlugueis: number | null;
  // Controle de junção
  presenteEmGeral: boolean;
  presenteEmComplemento: boolean;
  presenteEmAtivoPassivo: boolean;
  incompletoMotivo?: string;
  versoesAnterioresPreservadas: number[];
}

export interface ResultadoParseCvmFii {
  valido: boolean;
  tipoFonte: 'CVM_FII';
  arquivosProcessados: string[];
  totalRegistrosGeral: number;
  totalRegistrosComplemento: number;
  totalRegistrosAtivoPassivo: number;
  fundosConsolidados: Record<string, RegistroInformeMensalFiiCvm>;
  todosRegistrosPorChave: Record<string, RegistroInformeMensalFiiCvm>;
  registrosIncompletos: string[];
  erros: string[];
  avisos: string[];
}

/**
 * Seção 8 — Registro reconciliado de FIAGRO (principal + subclasse)
 */
export interface SubclasseFiagroCvm {
  cnpjClasse: string;
  dataReferencia: string;
  versao: number;
  nomeSubclasse: string;
  codigoIsin: string | null;
  quantidadeCotasEmitidas: number | null;
  valorPatrimonialCotas: number | null;
  patrimonioLiquidoSubclasse: number | null;
  rentabilidadeEfetivaMensal: number | null;
}

export interface RegistroInformeMensalFiagroCvm {
  chaveIdentificacao: string; // CNPJ_Classe + Nome_Classe + Codigo_ISIN + Data_Referencia + Versao
  cnpjClasse: string;
  nomeClasse: string;
  codigoIsin: string | null;
  dataReferencia: string;
  dataEntrega: string | null;
  versao: number;
  publicoAlvo: string | null;
  patrimonioLiquido: ValorNormalizadoAuditavel<number | null>;
  quantidadeCotasEmitidas: ValorNormalizadoAuditavel<number | null>;
  valorPatrimonialCotas: ValorNormalizadoAuditavel<number | null>;
  numeroCotistas: number | null;
  dividendYieldMes: ValorNormalizadoAuditavel<number | null>;
  /** Distribuição anualizada por cota (DY do mês × VP/cota × 12); o
   * arquivo FIAGRO é de um único mês, sem histórico para somar 12M. */
  distribuicaoAnualizadaPorCota?: ValorNormalizadoAuditavel<number | null>;
  creditosAgronegocioCra: number | null;
  imoveisRurais: number | null;
  participacoesSocietariasAgro: number | null;
  valoresReceberAgro: number | null;
  rendimentosDistribuir: number | null;
  totalPassivo: number | null;
  subclasses: SubclasseFiagroCvm[];
  conflitoMesmoCnpjClassesDiferentes: boolean;
  detalheConflitoCnpj?: string;
}

export interface ResultadoParseCvmFiagro {
  valido: boolean;
  tipoFonte: 'CVM_FIAGRO';
  arquivosProcessados: string[];
  totalRegistrosPrincipal: number;
  totalRegistrosSubclasse: number;
  registrosConsolidados: Record<string, RegistroInformeMensalFiagroCvm>;
  conflitosCnpjDetectados: string[];
  erros: string[];
  avisos: string[];
}

/**
 * Seção 9 — Vínculo auditável de reconciliação de identidade (ISIN / CNPJ / Ticker)
 */
export interface VinculoIdentidadeAtivo {
  ticker: string;
  classe: ClasseAtivo;
  isin?: string;
  cnpj?: string;
  cdCvm?: string;
  especificacaoEsperada?: 'ON' | 'PN' | 'PNA' | 'PNB' | 'UNT' | 'CI';
  nomeClasseFiagroEsperado?: string;
  modalidadeFiiConfirmada?: 'tijolo' | 'papel' | 'hibrido' | 'fundo_de_fundos' | 'outros';
  tipoFiagroConfirmado?: 'CRA' | 'Terras' | 'Participações' | 'Misto';
  origemVinculo: 'CATALOGO_HOMOLOGADO' | 'FICHA_EXISTENTE' | 'ASSOCIACAO_MANUAL';
  /**
   * Associação manual (tela de associação de pendências): registro de auditoria
   * da escolha explícita do usuário. `criadoEm` é a data ISO da criação;
   * `idPendenciaOrigem` é o id do item pendente resolvido (`pend_b3_…`,
   * `pend_dfp_…`, `pend_fii_…`, `pend_fiagro_…`) e `identificadorOrigemVinculado`
   * é o identificador do registro (ISIN, CNPJ ou ticker) que foi vinculado.
   * Campos opcionais: vínculos de catálogo e de ficha não os possuem.
   */
  criadoEm?: string;
  idPendenciaOrigem?: string;
  identificadorOrigemVinculado?: string;
}

export interface ItemPreviaImportacaoBasePublica {
  id: string;
  ticker: string | null;
  identificadorOrigem: string; // ISIN, CNPJ ou Ticker B3
  isin: string | null;
  cnpj: string | null;
  nomeOrigem: string;
  classe: ClasseAtivo | null;
  status: StatusItemPreviaBasePublica;
  criterioReconciliacao: CriterioReconciliacao;
  fontesCombinadas: TipoFonteBasePublica[];
  dataReferenciaCotacao: string | null;
  dataReferenciaContabil: string | null;
  dataEntregaContabil?: string | null;
  alertaDatasDiferentes: boolean;
  cotacaoNormalizada?: ValorNormalizadoAuditavel<number | null>;
  vpaNormalizado?: ValorNormalizadoAuditavel<number | null>;
  lpaNormalizado?: ValorNormalizadoAuditavel<number | null>;
  dyMensalNormalizado?: ValorNormalizadoAuditavel<number | null>;
  dy12mNormalizado?: ValorNormalizadoAuditavel<number | null>;
  pvpCalculado?: ValorNormalizadoAuditavel<number | null>;
  plCalculado?: ValorNormalizadoAuditavel<number | null>;
  patrimonioLiquidoNormalizado?: ValorNormalizadoAuditavel<number | null>;
  receitaLiquidaNormalizada?: ValorNormalizadoAuditavel<number | null>;
  lucroLiquidoNormalizado?: ValorNormalizadoAuditavel<number | null>;
  dividaLiquidaNormalizada?: ValorNormalizadoAuditavel<number | null>;
  /** Recomendações finais — FCO/CAPEX/FCL extraídos da DFP (contas 6.01/6.02); null = não extraído. */
  fluxoCaixaOperacionalNormalizado?: ValorNormalizadoAuditavel<number | null>;
  capexNormalizado?: ValorNormalizadoAuditavel<number | null>;
  fluxoCaixaLivreNormalizado?: ValorNormalizadoAuditavel<number | null>;
  quantidadeCotasOuAcoesNormalizada?: ValorNormalizadoAuditavel<number | null>;
  segmentoAtuacaoFii?: string | null;
  camposAusentesPreservadosNull: string[];
  ressalvas: string[];
  motivosRejeicao: string[];
  ativoAtualizadoProposto?: AtivoFundamentalista;
  fichaAtualizadaProposta?: FichaFinanceiraCompleta;
}

export interface ResumoArquivoReconhecido {
  nomeArquivo: string;
  nomeInternoExtraido?: string;
  arquivosInternos?: string[];
  tamanhoBytes: number;
  tamanhoComprimidoBytes?: number;
  tamanhoDescompactadoEstimadoBytes?: number;
  hashSha256?: string;
  codificacaoDetectada?: 'UTF-8' | 'WINDOWS-1252';
  tipoFonte: TipoFonteBasePublica;
  reconhecido: boolean;
  duplicadoDetectado?: boolean;
  quantidadeRegistros: number;
  registrosAceitos?: number;
  registrosRejeitados?: number;
  /**
   * Linhas de componente interno não aproveitado (ex.: arquivo do ZIP
   * rejeitado por colunas obrigatórias ausentes). NÃO entram na taxa de
   * rejeição do gate — não são registro corrompido, são componente fora
   * do formato esperado, sinalizado em erros/avisos. O gate continua
   * bloqueando quando nada é reconciliado.
   */
  registrosIgnorados?: number;
  datasReferenciaEncontradas: string[];
  erros: string[];
  avisos: string[];
}

export interface ConferenciaCotahistDiarioVsAnual {
  dataPregaoConferida: string;
  tickersConferidos: string[];
  divergenciasEncontradas: string[];
  paridadeConfirmada: boolean;
}

export interface PreviaImportacaoBasesPublicas {
  idPrevia: string;
  timestampGeracao: string;
  modoHomologacao: boolean;
  cancelado?: boolean;
  arquivosAnalisados: ResumoArquivoReconhecido[];
  totalRegistrosLidos: number;
  itensReconciliados: ItemPreviaImportacaoBasePublica[];
  itensPendentesCorrespondencia: ItemPreviaImportacaoBasePublica[];
  itensRejeitados: ItemPreviaImportacaoBasePublica[];
  conflitosEDuplicidades: string[];
  camposAusentesRelatorio: { ticker: string; camposNull: string[] }[];
  conferenciaCotahistDiarioVsAnual?: ConferenciaCotahistDiarioVsAnual;
  metricasStreaming?: MetricasStreamingExecucao;
  resumoStatus: {
    aprovados: number;
    aprovadosComRessalvas: number;
    pendentesCorrespondencia: number;
    rejeitados: number;
  };
  podeConfirmarImportacao: boolean;
  payloadCompativelPersistencia?: AssetImportValidationResult;
  /**
   * CC03.2 — item crítico 3: resultado dos gates de qualidade do lote.
   * Quando gatesQualidade.aprovado === false, podeConfirmarImportacao é false
   * e a confirmação é bloqueada, com os motivos em gatesQualidade.bloqueios.
   */
  gatesQualidade?: GatesQualidadeImportacao;
}

/**
 * CC03.2 — item crítico 3: gates de qualidade da importação de bases públicas.
 *
 * Critérios (todos configuráveis via taxaMaximaRejeicao; padrão 10%):
 *  - taxa de rejeição global (linhas rejeitadas / linhas aceitas+rejeitadas) acima do
 *    máximo bloqueia o lote — um lote com 90% de rejeição NÃO pode ser confirmado;
 *  - DFP processada sem nenhuma conta contábil casada (nenhum indicador extraído
 *    com valor) bloqueia o lote;
 *  - lote sem nenhum registro lido ou sem nenhum item reconciliado (havendo
 *    rejeitados) bloqueia o lote;
 *  - arquivo individual com taxa de rejeição acima do máximo também bloqueia.
 *
 * Critérios dos status por item (não confundir com o gate do lote):
 *  - APROVADO: sem ressalvas e sem motivos de rejeição;
 *  - APROVADO_COM_RESSALVAS: há ressalvas (avisos não-bloqueantes, ex.: versão
 *    múltipla de DFP, demonstração individual em vez de consolidada), mas os
 *    gates do lote passaram;
 *  - REJEITADO: há motivos de rejeição (ex.: contaminação de campo) ou o gate
 *    do lote bloqueou a confirmação.
 */
export interface GatesQualidadeImportacao {
  /** Taxa máxima de rejeição permitida (0.10 = 10%). */
  taxaMaximaRejeicao: number;
  totalRegistrosLidos: number;
  totalRegistrosAceitos: number;
  totalRegistrosRejeitados: number;
  /** Rejeitados / (aceitos + rejeitados); 0 quando não há registros classificados. */
  taxaRejeicao: number;
  /** true quando ao menos um arquivo DFP foi processado. */
  dfpProcessado: boolean;
  /** Contas contábeis DFP casadas com valor extraído (0 = DFP vazia de conteúdo). */
  dfpContasCasadas: number;
  /** Motivos de bloqueio (vazio quando aprovado). */
  bloqueios: string[];
  aprovado: boolean;
}

/**
 * Seção 14 & CC03.1.1-04 — Item do Relatório Oficial Único de Homologação
 */
export interface ItemRelatorioHomologacaoCC03 {
  ticker: string;
  classe: ClasseAtivo;
  fonteUtilizada: string;
  dataReferenciaCotacao: string;
  dataReferenciaContabil: string;
  dataEntregaContabil?: string | null;
  isinReconciliado: string | null;
  cnpjReconciliado: string | null;
  criterioReconciliacao: CriterioReconciliacao;
  valoresExtraidos: Record<string, string | number | null>;
  valoresNormalizados: Record<string, ValorNormalizadoAuditavel<any>>;
  camposAusentesNull: string[];
  indicadoresCalculados: Record<string, { resultadoFormatado: string; situacao: string; formula: string }>;
  indicadoresInaplicaveisOuInsuficientes: string[];
  statusFinal: StatusItemPreviaBasePublica;
  observacoesAuditoria: string[];
}

export interface RelatorioHomologacaoCC03 {
  execucaoId: string;
  versao: '1.0.0-CC03.1.1' | '1.0.0-CC03.1';
  dataExecucao: string;
  escopoHomologacao: 'ARQUIVOS_OFICIAIS_COMPLETOS' | 'PACOTES_REFERENCIA_AMBIENTE_LOCAL';
  declaracaoEscopoArquivos: string;
  arquivosProcessados: Array<{
    nomeArquivo: string;
    entradasInternas: string[];
    tamanhoComprimidoBytes: number;
    tamanhoDescompactadoBytes: number;
    hashSha256: string;
    tipoFonte: TipoFonteBasePublica;
    codificacaoDetectada: string;
    registrosLidos: number;
    registrosAceitos: number;
    registrosRejeitados: number;
  }>;
  conferenciaCotahistDiarioVsAnual?: ConferenciaCotahistDiarioVsAnual;
  quantidadeRegistrosLidos: number;
  quantidadeRegistrosAceitos: number;
  quantidadeRegistrosRejeitados: number;
  quantidadeConflitos: number;
  quantidadeRegistrosInsuficientes: number;
  tempoProcessamentoMs: number;
  picoMemoriaBytes: number;
  metricasStreaming: MetricasStreamingExecucao;
  ativosHomologados: ItemRelatorioHomologacaoCC03[];
  erros: string[];
  advertencias: string[];
  bibliotecaInalteradaAntesConfirmacao: boolean;
}
