/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ClasseAtivo = 'AÇÃO' | 'FII' | 'FIAGRO';

export type ModalidadeFII = 'tijolo' | 'papel' | 'hibrido' | 'fundo_de_fundos' | 'outros';

export type TipoFIAGRO = 'CRA' | 'Terras' | 'Participações' | 'Misto' | 'Não classificado';

export type SituacaoCalculo =
  | 'CALCULADO'
  | 'DADO_INSUFICIENTE'
  | 'NAO_APLICAVEL'
  | 'DADO_INVALIDO';

export interface IndicadorFinanceiro {
  nome: string;
  resultado: number | string | null;
  resultadoFormatado: string;
  unidade: string;
  formula: string;
  dadosUtilizados: string;
  dataReferencia: string;
  situacao: SituacaoCalculo;
  mensagem?: string;
}

export interface DadosAcao {
  cotacao: number;
  lpa: number | null;
  vpa: number | null;
  dpa: number | null;
  lucroLiquido?: number | null;
  receitaLiquida?: number | null;
  ebitda?: number | null;
  patrimonioLiquido?: number | null;
  /** PL atribuído aos controladores (base do VPA derivado). */
  patrimonioLiquidoAtribuido?: number | null;
  /** Dividendos/JCP pagos no exercício (DFC 6.03), base do DPA. */
  proventosPagosExercicio?: number | null;
  dividaLiquida?: number | null;
  roe?: number | null;
  margemLiquida?: number | null;
  dividaLiquidaEbitda?: number | null;
  // Recomendações finais — extração DFC/DFP para o DCF (contas 6.01 e 6.02).
  // Preenchidos apenas quando a DFP importada casa as contas com segurança;
  // null = não extraído (a entrada manual do DCF continua valendo).
  fluxoCaixaOperacional?: number | null;
  capex?: number | null;
  fluxoCaixaLivre?: number | null;
  /** Origem auditável, ex.: "DFP 2025 [6.01 - ...]; [6.02.01 - ...]". */
  fonteFluxoCaixa?: string | null;
  // Painel fundamentalista — contas DFP adicionais (null = não extraído).
  lucroBruto?: number | null;
  ebit?: number | null;
  ativoTotal?: number | null;
  caixaEquivalentes?: number | null;
  dividaBruta?: number | null;
  dividaCurtoPrazo?: number | null;
  dividaLongoPrazo?: number | null;
  ativoCirculante?: number | null;
  passivoCirculante?: number | null;
  receitaLiquidaAnterior?: number | null;
  lucroLiquidoAnterior?: number | null;
  quantidadeAcoesCirculacao?: number | null;
  fonteQuantidadeAcoes?: string | null;
}

export interface DadosFIITijolo {
  valorPatrimonialCota: number | null;
  cotacao: number;
  receitaImobiliaria?: number | null;
  resultadoDistribuivel?: number | null;
  vacanciaFisica?: number | null;
  vacanciaFinanceira?: number | null;
  noi?: number | null;
  capRate?: number | null;
  qtdImoveis?: number | null;
  areaBrutaLocavel?: number | null;
  concentracaoMaiorImovel?: number | null;
  concentracaoMaiorLocatario?: number | null;
  prazoMedioContratos?: number | null;
  percentualContratosTipicos?: number | null;
  percentualContratosAtipicos?: number | null;
}

export interface DadosFIIPapel {
  valorPatrimonialCota: number | null;
  cotacao: number;
  resultadoDistribuivel?: number | null;
  distribuicaoPorCota?: number | null;
  saldoCRI?: number | null;
  saldoDevedorCRIs?: number | null;
  percentualCDI?: number | null;
  percentualIPCA?: number | null;
  percentualOutrosIndexadores?: number | null;
  outrosIndexadores?: string;
  taxaMediaCarteira?: string;
  taxaMediaPonderada?: number | string | null;
  spreadMedio?: number | null;
  ltv?: number | null;
  ltvMedio?: number | null;
  inadimplencia?: number | null;
  atrasos?: string;
  operacoesEmAtraso?: string;
  concentracaoMaiorDevedor?: number | null;
  subordinacao?: string;
  garantias?: string;
  garantiasPrincipais?: string;
  reservasAcumuladas?: number | null;
}

export interface DadosFIIOutros {
  valorPatrimonialCota: number | null;
  cotacao: number;
  resultadoDistribuivel?: number | null;
  participacaoAtivos?: string;
  descricao?: string;
}

export interface DadosFII {
  modalidade: ModalidadeFII;
  /** Segmento de atuação oficial do Informe Mensal CVM. */
  segmentoAtuacao?: string | null;
  tijolo?: DadosFIITijolo;
  papel?: DadosFIIPapel;
  outros?: DadosFIIOutros;
}

export interface DadosFIAGRO {
  tipoFiagro: TipoFIAGRO;
  patrimonioLiquido?: number | null;
  vpa: number | null;
  cotacao: number;
  resultadoDistribuivel?: number | null;
  distribuicaoPorCota?: number | null;
  reservasAcumuladas?: number | null;
  exposicaoCreditoAgro?: number | null;
  exposicaoCRAs?: number | null;
  cadeiaProdutiva?: string;
  concentracaoMaiorDevedor?: number | null;
  inadimplencia?: number | null;
  operacoesEmAtraso?: string;
  renegociacoes?: string;
  garantias?: string;
  ltv?: number | null;
  indexadores?: string;
  taxasSpreads?: string;
  prazoMedio?: string;
  riscoClimaticoCommodities?: string;
}

export interface FichaFinanceiraCompleta {
  id?: string;
  ticker: string;
  nome: string;
  classe: ClasseAtivo;
  cotacao: number;
  cotacaoManual?: boolean;
  dataReferencia: string;
  origem: string;
  observacoes?: string;
  dataAtualizacao?: string;
  dadosAcao?: DadosAcao;
  dadosFII?: DadosFII;
  dadosFIAGRO?: DadosFIAGRO;
  indicadores?: Record<string, IndicadorFinanceiro>;
}

export interface FichaHistoricoItem {
  id: string;
  ticker: string;
  classe?: ClasseAtivo;
  dataReferencia: string;
  origem: string;
  dataAtualizacao?: string;
  dataRegistro?: string;
  camposAlterados?: string[];
  dados?: any;
  snapshot?: FichaFinanceiraCompleta;
}

export interface AtivoFundamentalista {
  ticker: string;
  nome: string;
  classe: ClasseAtivo;
  cotacao: number;
  /** Data do pregão da cotação (AAAA-MM-DD), quando conhecida. */
  cotacaoData?: string;
  lpa: number | null;
  vpa: number | null;
  dpa: number | null;
  origem: string;
  dataReferencia: string;
}

export interface PosicaoCarteira {
  id: string;
  ticker: string;
  qtd: number;
  pm: number;
  dataRegistro: string;
  observacao?: string;
}

export interface BackupPayload {
  app: string;
  version: string;
  exportedAt: string;
  metadata?: {
    totalAtivos: number;
    totalPosicoes: number;
    formatVersion: number;
  };
  biblioteca: AtivoFundamentalista[];
  carteira: PosicaoCarteira[];
  fichas?: FichaFinanceiraCompleta[] | Record<string, FichaFinanceiraCompleta>;
  historicoFichas?: FichaHistoricoItem[];
  lotesImportacao?: LoteImportacao[];
}

export interface UnifiedPlatformState {
  app: 'Plataforma Fundamentalista B3';
  schemaVersion: 1;
  version?: string;
  updatedAt: string;
  biblioteca: AtivoFundamentalista[];
  carteira: PosicaoCarteira[];
  fichasFinanceiras?: Record<string, FichaFinanceiraCompleta>;
  historicoFichas?: FichaHistoricoItem[];
  lotesImportacao?: LoteImportacao[];
  /** Associações manuais de pendências (origem ASSOCIACAO_MANUAL). */
  vinculosManuais?: import('../services/importacaoBasesPublicas/types').VinculoIdentidadeAtivo[];
  /** Catálogo completo B3 já semeado nesta biblioteca + exclusões do usuário. */
  catalogoB3?: { versao: string; excluidos: string[] };
}

export type IntegrityStatus =
  | 'HEALTHY'
  | 'MEMORY_ONLY'
  | 'CORRUPTED'
  | 'UNSUPPORTED_VERSION'
  | 'RECOVERY_REQUIRED';

export interface StorageOperationResult {
  success: boolean;
  quotaExceeded?: boolean;
  memoryOnly?: boolean;
  bloqueadoPorIntegridade?: boolean;
  statusIntegridade?: IntegrityStatus;
  error?: string;
}

export interface AppState {
  biblioteca: AtivoFundamentalista[];
  carteira: PosicaoCarteira[];
  fichasFinanceiras?: Record<string, FichaFinanceiraCompleta>;
  historicoFichas?: FichaHistoricoItem[];
  lotesImportacao?: LoteImportacao[];
  /** Associações manuais de pendências (origem ASSOCIACAO_MANUAL). */
  vinculosManuais?: import('../services/importacaoBasesPublicas/types').VinculoIdentidadeAtivo[];
  catalogoB3?: { versao: string; excluidos: string[] };
  storageAvailable: boolean;
  isMemoryOnly: boolean;
  quotaWarning: boolean;
  statusIntegridade: IntegrityStatus;
  motivoBloqueio?: string;
  corrupcaoBiblioteca?: boolean;
  corrupcaoCarteira?: boolean;
  corrupcaoEstadoUnificado?: boolean;
}

export interface BackupValidationResult {
  valido: boolean;
  erro?: string;
  dados?: BackupPayload;
  totalLidosBiblioteca: number;
  totalLidosCarteira: number;
  ativosInvalidos: string[];
  posicoesInvalidas: string[];
}

export interface SimuladorValidationResult {
  valido: boolean;
  erros: {
    inicial?: string;
    aporte?: string;
    taxa?: string;
    anos?: string;
    geral?: string;
  };
}

export interface SimuladorResult {
  valido: boolean;
  erro?: string;
  labels: string[];
  dadosPatrimonio: number[];
  dadosInvestido: number[];
  patrimonioFinal: number;
  totalAportado: number;
  rendimentos: number;
  taxaMensalEfetiva: number;
}

export interface CarteiraMetricas {
  invTotal: number;
  mercadoCalculavel: number;
  posicoesComCotacao: number;
  posicoesSemCotacao: number;
  rentabilidadeCalculavelPerc: number | null;
  resultadoFinanceiroCalculavel: number | null;
  proventosReaisAnuais: number;
  ativosComProventosCadastrados: number;
  totalPosicoes: number;
}

export interface ToastMessage {
  id: string;
  tipo: 'sucesso' | 'erro' | 'aviso' | 'info';
  texto: string;
}

export interface ConfirmModalState {
  isOpen: boolean;
  titulo: string;
  mensagem: string;
  detalhes?: string[];
  textoBotaoConfirmar?: string;
  onConfirm: () => void;
}

export interface LoteImportacao {
  id: string;
  dataRegistro: string;
  origem: string;
  dataReferencia: string;
  formato: 'CSV' | 'JSON';
  totalLidos: number;
  totalNovos: number;
  totalAtualizados: number;
  totalRejeitados: number;
  tickers: string[];
  detalhes?: string[];
}

export interface CampoComparacao {
  campo: string;
  valorAtual: any;
  valorImportado: any;
  acao: 'ATUALIZAR' | 'PRESERVAR' | 'IGNORAR' | 'CONFLITO';
  motivo?: string;
}

export interface CampoDerivadoInfo {
  campo: string;
  formula: string;
  premissa: string;
  valor: any;
}

export interface OpcoesImportacao {
  origemPadrao?: string;
  dataReferenciaPadrao?: string;
  unidadeDY?: 'PERCENTUAL' | 'DECIMAL';
  confirmarDataAusente?: boolean;
  confirmarOrigemAusente?: boolean;
}

export interface AssetImportItemInfo {
  ticker: string;
  nome: string;
  classe: ClasseAtivo;
  modalidadeOuTipo?: string;
  situacao: 'NOVO' | 'ATUALIZADO' | 'SEM_ALTERACAO' | 'REJEITADO' | 'CONFLITO';
  acao: 'ATUALIZADO' | 'NOVO' | 'REJEITADO' | 'CONFLITO' | 'SEM_ALTERACAO';
  cotacao: number;
  lpa: number | null;
  vpa: number | null;
  dpa: number | null;
  dyCalculado: number | null;
  pvpCalculado: number | null;
  plCalculado: number | null;
  camposRecebidos?: string[];
  camposAtualizados: string[];
  camposDerivados?: CampoDerivadoInfo[];
  camposIgnorados?: string[];
  camposConflito?: string[];
  origem?: string;
  dataReferencia?: string;
  motivoRejeicao?: string;
  comparacao?: CampoComparacao[];
  fichaAtualizada?: FichaFinanceiraCompleta;
  dadosRecebidos?: Record<string, unknown>;
  conflitoUnidadeDY?: boolean;
  dataReferenciaAusenteAlerta?: boolean;
  origemAusenteAlerta?: boolean;
}

export interface DuplicidadeArquivoInfo {
  ticker: string;
  linhas: number[];
  referencias: string[];
  conflito: boolean;
  detalhe: string;
}

export interface AssetImportValidationResult {
  valido: boolean;
  erro?: string;
  formatoDetectado: 'JSON' | 'CSV' | 'DESCONHECIDO';
  totalLidos: number;
  atualizados: number;
  novos: number;
  semAlteracao?: number;
  rejeitados: number;
  conflitos?: number;
  duplicidades?: DuplicidadeArquivoInfo[];
  podeConfirmarIntegral?: boolean;
  podeConfirmarParcial?: boolean;
  errosLinhas: string[];
  avisos?: string[];
  itensProcessados: AssetImportItemInfo[];
  bibliotecaAtualizada: AtivoFundamentalista[];
  fichasAtualizadas?: Record<string, FichaFinanceiraCompleta>;
  loteInfo?: {
    loteId: string;
    timestamp: string;
    origem: string;
    dataReferencia: string;
    formato: string;
  };
  temConflitoDY?: boolean;
  temAlertaDataAusente?: boolean;
  temAlertaOrigemAusente?: boolean;
}


