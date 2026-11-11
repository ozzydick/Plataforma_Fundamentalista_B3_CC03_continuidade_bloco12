/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  AtivoFundamentalista,
  PosicaoCarteira,
  ClasseAtivo,
  ToastMessage,
  ConfirmModalState,
  BackupPayload,
  BackupValidationResult,
  CarteiraMetricas,
  IntegrityStatus,
  AssetImportValidationResult,
  OpcoesImportacao
} from './types';
import {
  CATALOGO_PADRAO_B3,
  ServicePersistence,
  AppState
} from './services/storage';
import {
  ServiceCalculation,
  ValuationResult
} from './services/calculation';
import {
  normalizeTicker,
  sanitizeString,
  validateClasse,
  parseStrictNumber,
  parseStrictInteger,
  validateAtivo,
  validatePosicao,
  validarParametrosSimulador,
  gerarIdentificadorEstavel,
  parseImportacaoAtivos
} from './services/validation';
import {
  ServiceImportacaoBasesPublicas,
  PreviaImportacaoBasesPublicas,
  RelatorioHomologacaoCC03,
  EntradaArquivoImportacaoPublica,
  VinculoIdentidadeAtivo,
  ProgressoImportacaoBasePublica,
  gerarRelatorioHomologacaoCC03
} from './services/importacaoBasesPublicas';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

export default function App() {
  // Estado de navegação
  const [abaAtiva, setAbaAtiva] = useState<
    'valuation' | 'fiis' | 'fiagros' | 'biblioteca' | 'carteira' | 'simulador'
  >('valuation');

  // Estado dos dados
  const [biblioteca, setBiblioteca] = useState<AtivoFundamentalista[]>([]);
  const [carteira, setCarteira] = useState<PosicaoCarteira[]>([]);
  const [isStorageSafe, setIsStorageSafe] = useState(true);
  const [isMemoryOnly, setIsMemoryOnly] = useState(false);
  const [integrityStatus, setIntegrityStatus] = useState<IntegrityStatus>('HEALTHY');
  const [blockReason, setBlockReason] = useState<string | undefined>(undefined);

  // Notificações (Toasts)
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Modal de confirmação genérico
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    titulo: '',
    mensagem: '',
    onConfirm: () => {}
  });

  // Modal de inclusão na carteira a partir do Valuation (Correção da regra de não adicionar 100 cotas automaticamente)
  const [modalCompraValuation, setModalCompraValuation] = useState<{
    isOpen: boolean;
    ticker: string;
    precoSugerido: number;
    qtd: number;
    pm: number;
    observacao: string;
  }>({
    isOpen: false,
    ticker: '',
    precoSugerido: 0,
    qtd: 1,
    pm: 0,
    observacao: ''
  });

  // Modal de prévia de restauração de backup
  const [modalBackupPreview, setModalBackupPreview] = useState<{
    isOpen: boolean;
    payload: BackupPayload | null;
    resultado: BackupValidationResult | null;
    erro?: string;
  }>({
    isOpen: false,
    payload: null,
    resultado: null
  });

  // Modal de cadastro manual de novo ativo na biblioteca
  const [modalNovoAtivo, setModalNovoAtivo] = useState({
    isOpen: false,
    ticker: '',
    nome: '',
    classe: 'AÇÃO' as ClasseAtivo,
    cotacao: '',
    lpa: '',
    vpa: '',
    dpa: '',
    origem: 'Cadastro Manual'
  });

  // Modal de importação e atualização em lote de ativos via JSON ou CSV
  const [modalImportarAtivos, setModalImportarAtivos] = useState<{
    isOpen: boolean;
    nomeArquivo: string;
    conteudoTexto: string;
    resultado: AssetImportValidationResult | null;
  }>({
    isOpen: false,
    nomeArquivo: '',
    conteudoTexto: '',
    resultado: null
  });

  // Modal de importação de Bases Públicas B3 + CVM (CC03.1.1)
  const [modalBasesPublicas, setModalBasesPublicas] = useState<{
    isOpen: boolean;
    carregando: boolean;
    progresso: ProgressoImportacaoBasePublica | null;
    arquivosCarregados: EntradaArquivoImportacaoPublica[];
    vinculosManuais: VinculoIdentidadeAtivo[];
    previa: PreviaImportacaoBasesPublicas | null;
    relatorioHomologacao: RelatorioHomologacaoCC03 | null;
    abaDetalhe: 'reconciliados' | 'arquivos' | 'pendentes' | 'conflitos' | 'homologacao';
  }>({
    isOpen: false,
    carregando: false,
    progresso: null,
    arquivosCarregados: [],
    vinculosManuais: [],
    previa: null,
    relatorioHomologacao: null,
    abaDetalhe: 'reconciliados'
  });
  const abortControllerBasesRef = useRef<AbortController | null>(null);

  // --- VALUATION FORM STATE ---
  const [valSelectedTicker, setValSelectedTicker] = useState<string>('');
  const [valTicker, setValTicker] = useState<string>('');
  const [valPreco, setValPreco] = useState<string>('');
  const [valLpa, setValLpa] = useState<string>('');
  const [valVpa, setValVpa] = useState<string>('');
  const [valDpa, setValDpa] = useState<string>('');
  const [valYieldAlvo, setValYieldAlvo] = useState<string>('6.0');
  const [valFonteDados, setValFonteDados] = useState<{
    modo: 'BIBLIOTECA' | 'MANUAL';
    origem: string;
    dataReferencia?: string;
  }>({
    modo: 'MANUAL',
    origem: 'Dados informados pelo usuário'
  });
  const [valResult, setValResult] = useState<ValuationResult>(() =>
    ServiceCalculation.avaliarValuation('', '', '', '', '6.0')
  );

  // --- BIBLIOTECA STATE ---
  const [buscaBiblioteca, setBuscaBiblioteca] = useState<string>('');
  const [filtroClasseBiblioteca, setFiltroClasseBiblioteca] = useState<string>('TODOS');

  // --- CARTEIRA FORM STATE ---
  const [cartTickerInput, setCartTickerInput] = useState<string>('');
  const [cartQtdInput, setCartQtdInput] = useState<string>('');
  const [cartPmInput, setCartPmInput] = useState<string>('');

  // --- FII STATE ---
  const [fiiModalidade, setFiiModalidade] = useState<'tijolo' | 'papel'>('tijolo');

  // --- SIMULADOR STATE ---
  const [simInicial, setSimInicial] = useState<string>('10000');
  const [simAporte, setSimAporte] = useState<string>('1000');
  const [simTaxa, setSimTaxa] = useState<string>('10.0');
  const [simAnos, setSimAnos] = useState<string>('10');
  const [simAporteNoInicio, setSimAporteNoInicio] = useState<boolean>(false);
  const [simInflacao, setSimInflacao] = useState<string>('4.5');
  const [simErroMsg, setSimErroMsg] = useState<string>('');
  const [simErrosDetalhes, setSimErrosDetalhes] = useState<{ [k: string]: string }>({});
  const [simResumo, setSimResumo] = useState<{
    patrimonioFinal: number;
    totalAportado: number;
    rendimentos: number;
    taxaMensalEfetiva: number;
  }>({
    patrimonioFinal: 0,
    totalAportado: 0,
    rendimentos: 0,
    taxaMensalEfetiva: 0
  });

  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<Chart | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Toast Helper
  const addToast = (texto: string, tipo: 'sucesso' | 'erro' | 'aviso' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev, { id, tipo, texto }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Inicialização Segura (Checkpoint CC01.1.3)
  useEffect(() => {
    try {
      const estadoCarregado: AppState = ServicePersistence.carregarEstado();
      setBiblioteca(estadoCarregado.biblioteca);
      setCarteira(estadoCarregado.carteira);
      setIsStorageSafe(estadoCarregado.storageAvailable);
      setIsMemoryOnly(estadoCarregado.isMemoryOnly || estadoCarregado.statusIntegridade === 'MEMORY_ONLY');
      setIntegrityStatus(estadoCarregado.statusIntegridade || ServicePersistence.getStatusIntegridade());
      setBlockReason(ServicePersistence.getMotivoBloqueio());

      const status = estadoCarregado.statusIntegridade || ServicePersistence.getStatusIntegridade();
      if (status === 'CORRUPTED' || status === 'UNSUPPORTED_VERSION' || status === 'RECOVERY_REQUIRED') {
        addToast(
          `Bloqueio de Segurança: Armazenamento no estado "${status}". Gravações normais bloqueadas para proteção dos dados. Restaure um backup JSON íntegro.`,
          'erro'
        );
      } else if (estadoCarregado.isMemoryOnly || !estadoCarregado.storageAvailable) {
        addToast(
          'Aviso: O armazenamento local está restrito ou indisponível. Os dados serão mantidos apenas em memória durante a sessão.',
          'aviso'
        );
      }

      // Pré-seleciona primeira AÇÃO no valuation de forma segura se existir
      const acoesElegiveis = ServiceCalculation.filtrarAtivosValuation(estadoCarregado.biblioteca);
      if (acoesElegiveis.length > 0) {
        carregarAtivoNoValuation(acoesElegiveis[0], estadoCarregado.biblioteca);
      }
    } catch (e) {
      console.error('Erro na inicialização segura:', e);
      addToast('Aviso: Falha ao ler armazenamento. Inicializando em memória de forma protegida.', 'erro');
    }
  }, []);

  // Recalcular valuation em tempo real quando inputs mudam sem fallback silencioso
  useEffect(() => {
    const resultado = ServiceCalculation.avaliarValuation(
      valPreco,
      valLpa,
      valVpa,
      valDpa,
      valYieldAlvo
    );
    setValResult(resultado);
  }, [valPreco, valLpa, valVpa, valDpa, valYieldAlvo]);

  // Carregar ativo no valuation (restrito exclusivamente à classe AÇÃO)
  const carregarAtivoNoValuation = (ativo?: AtivoFundamentalista, _lista = biblioteca) => {
    if (!ativo) {
      setValSelectedTicker('');
      setValTicker('');
      setValPreco('');
      setValLpa('');
      setValVpa('');
      setValDpa('');
      setValFonteDados({
        modo: 'MANUAL',
        origem: 'Dados informados pelo usuário'
      });
      return;
    }

    const elegibilidade = ServiceCalculation.validarAtivoParaValuation(ativo);
    if (!elegibilidade.permitido) {
      addToast(
        elegibilidade.motivo || 'Apenas ativos da classe AÇÃO podem ser analisados no módulo Valuation.',
        'aviso'
      );
      return;
    }

    const origemExibida =
      typeof ativo.origem === 'string' && ativo.origem.trim() !== ''
        ? ativo.origem.trim()
        : 'Não informada';
    const dataExibida =
      typeof ativo.dataReferencia === 'string' && ativo.dataReferencia.trim() !== ''
        ? ativo.dataReferencia.trim()
        : 'Não informada';

    setValSelectedTicker(ativo.ticker);
    setValTicker(ativo.ticker);
    setValPreco(String(ativo.cotacao));
    setValLpa(String(ativo.lpa));
    setValVpa(String(ativo.vpa));
    setValDpa(String(ativo.dpa));
    setValFonteDados({
      modo: 'BIBLIOTECA',
      origem: origemExibida,
      dataReferencia: dataExibida
    });
  };

  const handleSelectAcaoChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const ticker = e.target.value;
    if (!ticker) {
      carregarAtivoNoValuation(undefined);
      return;
    }
    const achado = biblioteca.find((a) => a.ticker === ticker);
    if (achado) {
      carregarAtivoNoValuation(achado);
    }
  };

  const marcarEdicaoManualValuation = () => {
    setValSelectedTicker('');
    setValFonteDados({
      modo: 'MANUAL',
      origem: 'Dados informados pelo usuário'
    });
  };

  // Abrir modal de inclusão controlada a partir do Valuation
  // Correção #6: Inclusão automática de 100 unidades eliminada
  const abrirModalCompraValuation = () => {
    const tick = normalizeTicker(valTicker || valSelectedTicker);
    const preco = parseStrictNumber(valPreco, false) ?? 0;
    if (!tick) {
      addToast('Defina um ticker válido antes de adicionar à carteira.', 'erro');
      return;
    }
    if (preco <= 0) {
      addToast('Informe o preço de aquisição do ativo.', 'aviso');
    }
    setModalCompraValuation({
      isOpen: true,
      ticker: tick,
      precoSugerido: preco,
      qtd: 10,
      pm: preco > 0 ? preco : 10,
      observacao: 'Aporte registrado via Valuation'
    });
  };

  const confirmarCompraValuation = () => {
    if (!ServicePersistence.permiteGravacao()) {
      addToast(`Gravação bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}". Apenas restauração de backup permitida.`, 'erro');
      return;
    }

    const { ticker, observacao } = modalCompraValuation;
    const qtd = parseStrictInteger(modalCompraValuation.qtd);
    const pm = parseStrictNumber(modalCompraValuation.pm, false);

    if (!ticker || qtd === null || pm === null || pm <= 0) {
      addToast('Quantidade (inteiro positivo) e preço (> 0) devem ser informados corretamente.', 'erro');
      return;
    }

    const novaCarteira = [...carteira];
    const indexExistente = novaCarteira.findIndex((p) => p.ticker === ticker);

    if (indexExistente >= 0) {
      const pos = novaCarteira[indexExistente];
      const custoTotal = pos.qtd * pos.pm + qtd * pm;
      const qtdTotal = pos.qtd + qtd;
      novaCarteira[indexExistente] = {
        ...pos,
        qtd: qtdTotal,
        pm: custoTotal / qtdTotal,
        observacao: observacao || pos.observacao
      };
    } else {
      const idsExistentes = new Set(novaCarteira.map((p) => p.id));
      const idGen = gerarIdentificadorEstavel('pos_' + ticker, idsExistentes);
      novaCarteira.push({
        id: idGen.id,
        ticker,
        qtd,
        pm,
        dataRegistro: new Date().toISOString().slice(0, 10),
        observacao
      });
    }

    const res = ServicePersistence.salvarEstado({ biblioteca, carteira: novaCarteira });
    if (!res.success) {
      addToast(res.error || 'Falha ao salvar aporte na carteira.', 'erro');
      return;
    }
    setCarteira(novaCarteira);
    setModalCompraValuation((prev) => ({ ...prev, isOpen: false }));

    if (res.memoryOnly) {
      setIsMemoryOnly(true);
      if (res.quotaExceeded) {
        addToast('Limite de armazenamento atingido. Operação mantida apenas em memória!', 'aviso');
      } else {
        addToast('Armazenamento local inacessível. Operação mantida apenas em memória.', 'aviso');
      }
    } else {
      addToast(`Compra registrada: ${qtd} cotas de ${ticker} a R$ ${pm.toFixed(2)}.`, 'sucesso');
    }
  };

  // Cadastro de posição direta na carteira com validações estritas (CC01.1.1)
  const handleAdicionarPosicaoCarteira = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ServicePersistence.permiteGravacao()) {
      addToast(`Gravação bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}". Apenas restauração de backup permitida.`, 'erro');
      return;
    }

    const ticker = normalizeTicker(cartTickerInput);
    const qtd = parseStrictInteger(cartQtdInput);
    const pm = parseStrictNumber(cartPmInput, false);

    if (!ticker) {
      addToast('Ticker inválido. Padrão B3: 4 letras seguidas de 1 a 2 dígitos (ex: PETR4, BBAS3, KNCR11).', 'erro');
      return;
    }
    if (qtd === null) {
      addToast('Quantidade inválida. Deve ser um número inteiro estritamente positivo (> 0). Valores decimais (ex: 10.5) não são permitidos.', 'erro');
      return;
    }
    if (pm === null || pm <= 0) {
      addToast('Preço médio inválido. Deve ser um valor positivo numérico (ex: 38.20 ou 38,20). Entradas como "25abc" não são aceitas.', 'erro');
      return;
    }

    const novaCarteira = [...carteira];
    const idx = novaCarteira.findIndex((p) => p.ticker === ticker);

    if (idx >= 0) {
      const pos = novaCarteira[idx];
      const custo = pos.qtd * pos.pm + qtd * pm;
      const totalQtd = pos.qtd + qtd;
      novaCarteira[idx] = {
        ...pos,
        qtd: totalQtd,
        pm: custo / totalQtd
      };
    } else {
      const idsExistentes = new Set(novaCarteira.map((p) => p.id));
      const idGen = gerarIdentificadorEstavel('pos_' + ticker, idsExistentes);
      novaCarteira.push({
        id: idGen.id,
        ticker,
        qtd,
        pm,
        dataRegistro: new Date().toISOString().slice(0, 10)
      });
    }

    const res = ServicePersistence.salvarEstado({ biblioteca, carteira: novaCarteira });
    if (!res.success) {
      addToast(res.error || 'Falha ao salvar posição na carteira.', 'erro');
      return;
    }
    setCarteira(novaCarteira);
    setCartTickerInput('');
    setCartQtdInput('');
    setCartPmInput('');

    const naoCatalogado = !biblioteca.some((a) => a.ticker === ticker);
    if (res.memoryOnly) {
      setIsMemoryOnly(true);
      addToast(`Posição em ${ticker} mantida apenas em memória (falha ao gravar em disco).`, 'aviso');
    } else {
      addToast(
        `Posição em ${ticker} registrada com sucesso!${naoCatalogado ? ' (Ativo não cadastrado no catálogo)' : ''}`,
        'sucesso'
      );
    }
  };


  // Correção #9: Confirmação antes de excluir posições
  const solicitarRemocaoPosicao = (pos: PosicaoCarteira) => {
    if (!ServicePersistence.permiteGravacao()) {
      addToast(`Exclusão bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}".`, 'erro');
      return;
    }

    setConfirmModal({
      isOpen: true,
      titulo: 'Confirmar Exclusão de Posição',
      mensagem: `Deseja realmente remover toda a posição de ${pos.ticker} da sua carteira?`,
      detalhes: [
        `Quantidade: ${pos.qtd} cotas`,
        `Preço Médio: R$ ${pos.pm.toFixed(2)}`,
        `Total Investido: R$ ${(pos.qtd * pos.pm).toFixed(2)}`
      ],
      textoBotaoConfirmar: 'Sim, Remover Posição',
      onConfirm: () => {
        const nova = carteira.filter((p) => p.id !== pos.id);
        ServicePersistence.salvarEstado({ biblioteca, carteira: nova });
        setCarteira(nova);
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        addToast(`Posição de ${pos.ticker} removida com segurança.`, 'sucesso');
      }
    });
  };

  // Confirmação antes de excluir ativo da biblioteca
  const solicitarRemocaoAtivoBiblioteca = (ativo: AtivoFundamentalista) => {
    if (!ServicePersistence.permiteGravacao()) {
      addToast(`Exclusão bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}".`, 'erro');
      return;
    }

    const naCarteira = carteira.some((p) => p.ticker === ativo.ticker);
    setConfirmModal({
      isOpen: true,
      titulo: 'Confirmar Remoção do Catálogo',
      mensagem: `Deseja excluir o ativo ${ativo.ticker} (${ativo.nome}) da sua biblioteca?`,
      detalhes: naCarteira
        ? ['Atenção: Este ativo possui posição registrada na sua carteira de investimentos!']
        : undefined,
      textoBotaoConfirmar: 'Excluir do Catálogo',
      onConfirm: () => {
        const nova = biblioteca.filter((a) => a.ticker !== ativo.ticker);
        ServicePersistence.salvarEstado({ biblioteca: nova, carteira });
        setBiblioteca(nova);
        if (valSelectedTicker === ativo.ticker) {
          carregarAtivoNoValuation(undefined);
        }
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        addToast(`Ativo ${ativo.ticker} excluído da biblioteca.`, 'sucesso');
      }
    });
  };

  // Adicionar novo ativo na biblioteca com validações estritas (CC01.1)
  const handleSalvarNovoAtivo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ServicePersistence.permiteGravacao()) {
      addToast(`Gravação bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}". Apenas restauração de backup permitida.`, 'erro');
      return;
    }

    const ticker = normalizeTicker(modalNovoAtivo.ticker);
    if (!ticker) {
      addToast('Ticker inválido. Padrão B3: 4 letras seguidas de 1 a 2 dígitos (ex: WEGE3, PETR4).', 'erro');
      return;
    }

    const classe = validateClasse(modalNovoAtivo.classe);
    if (!classe) {
      addToast('Classe de ativo inválida. Aceitas exclusivamente: AÇÃO, FII e FIAGRO.', 'erro');
      return;
    }

    const nome = sanitizeString(modalNovoAtivo.nome);
    if (!nome) {
      addToast('Nome / Razão Social do ativo é obrigatório.', 'erro');
      return;
    }

    if (biblioteca.some((a) => a.ticker === ticker)) {
      addToast(`O ativo ${ticker} já está cadastrado no catálogo.`, 'aviso');
      return;
    }

    const cotacao = parseStrictNumber(modalNovoAtivo.cotacao, false);
    if (cotacao === null) {
      addToast('Cotação inválida. Informe um valor numérico (ex: 38.20 ou 38,20). Entradas como "25abc" são rejeitadas.', 'erro');
      return;
    }

    const lpa = parseStrictNumber(modalNovoAtivo.lpa, true);
    if (lpa === null) {
      addToast('LPA inválido. Informe um valor numérico válido.', 'erro');
      return;
    }

    const vpa = parseStrictNumber(modalNovoAtivo.vpa, true);
    if (vpa === null) {
      addToast('VPA inválido. Informe um valor numérico válido.', 'erro');
      return;
    }

    const dpa = parseStrictNumber(modalNovoAtivo.dpa, false);
    if (dpa === null) {
      addToast('DPA (proventos) inválido. Deve ser maior ou igual a zero.', 'erro');
      return;
    }

    const novo: AtivoFundamentalista = {
      ticker,
      nome,
      classe,
      cotacao,
      lpa,
      vpa,
      dpa,
      origem: 'Cadastro Manual Pessoal',
      dataReferencia: new Date().toISOString().slice(0, 10)
    };

    const novaBib = [...biblioteca, novo];
    const res = ServicePersistence.salvarEstado({ biblioteca: novaBib, carteira });
    if (!res.success) {
      addToast(res.error || 'Falha ao salvar ativo.', 'erro');
      return;
    }
    setBiblioteca(novaBib);
    setModalNovoAtivo({
      isOpen: false,
      ticker: '',
      nome: '',
      classe: 'AÇÃO',
      cotacao: '',
      lpa: '',
      vpa: '',
      dpa: '',
      origem: 'Cadastro Manual'
    });
    if (res.memoryOnly) {
      setIsMemoryOnly(true);
      addToast(`Ativo ${ticker} adicionado apenas em memória (falha ao persistir em disco).`, 'aviso');
    } else {
      addToast(`Ativo ${ticker} adicionado à biblioteca com sucesso!`, 'sucesso');
    }
  };

  // Importação / Atualização de Ativos via JSON ou CSV
  const [opcoesImportacao, setOpcoesImportacao] = useState<OpcoesImportacao>({
    origemPadrao: '',
    dataReferenciaPadrao: '',
    unidadeDY: undefined,
    confirmarDataAusente: false,
    confirmarOrigemAusente: false
  });

  const handleAtualizarOpcoesImportacao = (novasOpcoes: Partial<OpcoesImportacao>) => {
    const atualizadas = { ...opcoesImportacao, ...novasOpcoes };
    setOpcoesImportacao(atualizadas);
    if (modalImportarAtivos.conteudoTexto) {
      const fichasAtuais = ServicePersistence.carregarEstado().fichasFinanceiras || {};
      const resultado = parseImportacaoAtivos(
        modalImportarAtivos.conteudoTexto,
        biblioteca,
        fichasAtuais,
        atualizadas
      );
      setModalImportarAtivos((prev) => ({ ...prev, resultado }));
    }
  };

  const handleAbrirModalImportarAtivos = () => {
    setOpcoesImportacao({
      origemPadrao: '',
      dataReferenciaPadrao: '',
      unidadeDY: undefined,
      confirmarDataAusente: false,
      confirmarOrigemAusente: false
    });
    setModalImportarAtivos({
      isOpen: true,
      nomeArquivo: '',
      conteudoTexto: '',
      resultado: null
    });
  };

  const handleSelecionarArquivoImportacaoAtivos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const nomeLower = file.name.toLowerCase();
    if (!nomeLower.endsWith('.json') && !nomeLower.endsWith('.csv') && !nomeLower.endsWith('.txt')) {
      addToast('Selecione um arquivo .csv ou .json válido para atualizar os ativos.', 'erro');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const texto = typeof ev.target?.result === 'string' ? ev.target.result : '';
      const fichasAtuais = ServicePersistence.carregarEstado().fichasFinanceiras || {};
      const resultado = parseImportacaoAtivos(texto, biblioteca, fichasAtuais, opcoesImportacao);
      setModalImportarAtivos({
        isOpen: true,
        nomeArquivo: file.name,
        conteudoTexto: texto,
        resultado
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAnalisarTextoImportacaoAtivos = (texto: string) => {
    const fichasAtuais = ServicePersistence.carregarEstado().fichasFinanceiras || {};
    const resultado = texto.trim() ? parseImportacaoAtivos(texto, biblioteca, fichasAtuais, opcoesImportacao) : null;
    setModalImportarAtivos((prev) => ({
      ...prev,
      conteudoTexto: texto,
      resultado
    }));
  };

  const handleConfirmarImportacaoAtivos = (permitirParcial = false) => {
    if (!modalImportarAtivos.resultado) return;

    if (!ServicePersistence.permiteGravacao()) {
      addToast(
        `Gravação bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}". Restaure um backup íntegro primeiro.`,
        'erro'
      );
      return;
    }

    const resLote = ServicePersistence.executarImportacaoLote(modalImportarAtivos.resultado, {
      permitirParcial: permitirParcial || modalImportarAtivos.resultado.podeConfirmarParcial
    });

    if (!resLote.success) {
      addToast(resLote.error || 'Falha ao salvar atualização de ativos.', 'erro');
      return;
    }

    const estadoAtualizado = ServicePersistence.carregarEstado();
    setBiblioteca(estadoAtualizado.biblioteca);

    if (valSelectedTicker) {
      const ativoAtualizado = estadoAtualizado.biblioteca.find((a) => a.ticker === valSelectedTicker);
      if (ativoAtualizado && ativoAtualizado.classe === 'AÇÃO') {
        carregarAtivoNoValuation(ativoAtualizado, estadoAtualizado.biblioteca);
      }
    }

    setModalImportarAtivos({
      isOpen: false,
      nomeArquivo: '',
      conteudoTexto: '',
      resultado: null
    });

    if (resLote.memoryOnly) {
      setIsMemoryOnly(true);
      addToast(
        `Importação realizada em memória (${resLote.totalGravados || 0} itens gravados).`,
        'aviso'
      );
    } else {
      addToast(
        `Catálogo e fichas atualizados com sucesso! (${resLote.totalGravados || 0} item(ns) gravado(s)).`,
        'sucesso'
      );
    }
  };

  // --- HANDLERS IMPORTAÇÃO DE BASES PÚBLICAS B3 + CVM (CC03.1.1) ---
  const handleAbrirModalBasesPublicas = () => {
    if (abortControllerBasesRef.current) {
      abortControllerBasesRef.current.abort();
      abortControllerBasesRef.current = null;
    }
    setModalBasesPublicas({
      isOpen: true,
      carregando: false,
      progresso: null,
      arquivosCarregados: [],
      vinculosManuais: [],
      previa: null,
      relatorioHomologacao: null,
      abaDetalhe: 'reconciliados'
    });
  };

  const handleCancelarProcessamentoBasesPublicas = () => {
    if (abortControllerBasesRef.current) {
      abortControllerBasesRef.current.abort();
      abortControllerBasesRef.current = null;
    }
    setModalBasesPublicas((prev) => ({
      ...prev,
      carregando: false,
      progresso: null,
      previa: null,
      relatorioHomologacao: null
    }));
    addToast(
      'Processamento das bases públicas cancelado pelo usuário. Biblioteca permanece inalterada.',
      'aviso'
    );
  };

  const executarFluxoStreamingBasesPublicas = async (
    entradas: EntradaArquivoImportacaoPublica[],
    abaInicial: 'reconciliados' | 'homologacao' = 'reconciliados'
  ) => {
    if (abortControllerBasesRef.current) {
      abortControllerBasesRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerBasesRef.current = controller;

    setModalBasesPublicas((prev) => ({
      ...prev,
      carregando: true,
      progresso: null,
      arquivosCarregados: entradas,
      previa: null,
      relatorioHomologacao: null
    }));

    try {
      const estadoAtual = ServicePersistence.carregarEstado();
      const cloneAntes = JSON.parse(JSON.stringify(estadoAtual.biblioteca));
      const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
        arquivos: entradas,
        bibliotecaAtual: estadoAtual.biblioteca,
        fichasAtuais: estadoAtual.fichasFinanceiras,
        vinculosManuais: modalBasesPublicas.vinculosManuais,
        modoHomologacao: true,
        limiteMemoriaBytes: 256 * 1024 * 1024,
        signal: controller.signal,
        onProgress: (info) => {
          if (abortControllerBasesRef.current !== controller) return;
          setModalBasesPublicas((prev) => ({
            ...prev,
            progresso: info
          }));
        }
      });

      if (abortControllerBasesRef.current !== controller) return;
      if (previa.cancelado || controller.signal.aborted) {
        setModalBasesPublicas((prev) => ({
          ...prev,
          carregando: false,
          progresso: null,
          previa
        }));
        return;
      }

      const relatorio = gerarRelatorioHomologacaoCC03(
        previa,
        cloneAntes,
        estadoAtual.biblioteca
      );

      setModalBasesPublicas((prev) => ({
        ...prev,
        carregando: false,
        progresso: null,
        arquivosCarregados: entradas,
        previa,
        relatorioHomologacao: relatorio,
        abaDetalhe: abaInicial
      }));
      addToast(
        `Bases públicas processadas via streaming incremental (${previa.arquivosAnalisados.length} arquivo(s), ${previa.itensReconciliados.length} ativo(s) reconciliado(s)) sem alterar a Biblioteca!`,
        'sucesso'
      );
    } catch (err: any) {
      if (abortControllerBasesRef.current !== controller) return;
      setModalBasesPublicas((prev) => ({ ...prev, carregando: false, progresso: null }));
      addToast(
        `Falha ao processar arquivos de bases públicas: ${err?.message || String(err)}`,
        'erro'
      );
    } finally {
      if (abortControllerBasesRef.current === controller) abortControllerBasesRef.current = null;
    }
  };

  const handleSelecionarArquivosBasesPublicas = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    // Streaming real CC03.1.1-01: passa o File/Blob diretamente sem file.arrayBuffer()
    const entradas: EntradaArquivoImportacaoPublica[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      entradas.push({
        nomeArquivo: f.name,
        arquivoBlob: f
      });
    }
    e.target.value = '';
    await executarFluxoStreamingBasesPublicas(entradas, 'reconciliados');
  };

  const handleReprocessarBasesPublicas = async () => {
    if (modalBasesPublicas.arquivosCarregados.length > 0) {
      await executarFluxoStreamingBasesPublicas(
        modalBasesPublicas.arquivosCarregados,
        modalBasesPublicas.abaDetalhe === 'homologacao' ? 'homologacao' : 'reconciliados'
      );
    } else {
      await handleExecutarHomologacaoCC03();
    }
  };

  const handleExecutarHomologacaoCC03 = async () => {
    if (abortControllerBasesRef.current) {
      abortControllerBasesRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerBasesRef.current = controller;

    setModalBasesPublicas((prev) => ({
      ...prev,
      carregando: true,
      progresso: null,
      previa: null,
      relatorioHomologacao: null
    }));
    try {
      const estadoAtual = ServicePersistence.carregarEstado();
      const { previa, relatorio } =
        await ServiceImportacaoBasesPublicas.executarHomologacaoCincoAtivosReais(
          estadoAtual.biblioteca,
          estadoAtual.fichasFinanceiras,
          {
            limiteMemoriaBytes: 256 * 1024 * 1024,
            signal: controller.signal,
            onProgress: (info) => {
              if (abortControllerBasesRef.current !== controller) return;
              setModalBasesPublicas((prev) => ({
                ...prev,
                progresso: info
              }));
            }
          }
        );

      if (abortControllerBasesRef.current !== controller) return;
      setModalBasesPublicas((prev) => ({
        ...prev,
        carregando: false,
        progresso: null,
        previa,
        relatorioHomologacao: relatorio,
        abaDetalhe: 'homologacao'
      }));
      addToast(
        'Homologação 1.0.0-CC03.1.1 concluída com sucesso para os 5 ativos reais (BBAS3, ITUB4, HGLG11, MXRF11, SNAG11) sem alterar a Biblioteca!',
        'sucesso'
      );
    } catch (err: any) {
      if (abortControllerBasesRef.current !== controller) return;
      setModalBasesPublicas((prev) => ({ ...prev, carregando: false, progresso: null }));
      addToast(
        `Erro ao executar homologação CC03.1.1: ${err?.message || String(err)}`,
        'erro'
      );
    } finally {
      if (abortControllerBasesRef.current === controller) abortControllerBasesRef.current = null;
    }
  };

  const handleBaixarRelatorioHomologacaoJSON = () => {
    if (!modalBasesPublicas.relatorioHomologacao) return;
    const blob = new Blob(
      [JSON.stringify(modalBasesPublicas.relatorioHomologacao, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio_homologacao_cc03_1_1_${modalBasesPublicas.relatorioHomologacao.execucaoId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast('Relatório Oficial de Homologação 1.0.0-CC03.1.1 exportado em JSON!', 'sucesso');
  };

  const handleConfirmarImportacaoBasesPublicas = () => {
    if (!modalBasesPublicas.previa) return;
    if (!ServicePersistence.permiteGravacao()) {
      addToast(
        `Gravação bloqueada: Armazenamento no estado "${ServicePersistence.getStatusIntegridade()}".`,
        'erro'
      );
      return;
    }

    const payload = modalBasesPublicas.previa.payloadCompativelPersistencia;
    if (!payload) {
      addToast('Prévia sem payload persistível. Gere uma nova prévia antes de confirmar.', 'erro');
      return;
    }

    const possuiPendenciasParciais =
      payload.rejeitados > 0 ||
      (payload.conflitos || 0) > 0 ||
      (payload.duplicidades || []).some((item) => item.conflito);

    let permitirParcial = false;
    if (possuiPendenciasParciais) {
      const resumo = [
        `Aprovados: ${payload.atualizados + payload.novos}`,
        `Rejeitados: ${payload.rejeitados}`,
        `Conflitos: ${payload.conflitos || 0}`
      ].join('\n');
      const confirmado = window.confirm(
        `A importação contém registros rejeitados ou conflitantes.\n\n${resumo}\n\nSomente os registros aprovados serão gravados. Os rejeitados e conflitantes serão ignorados. Deseja confirmar a importação PARCIAL?`
      );
      if (!confirmado) return;
      permitirParcial = true;
    }

    const res = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(
      modalBasesPublicas.previa,
      { permitirParcial }
    );

    if (!res.success) {
      addToast(res.error || 'Falha ao confirmar importação das bases públicas.', 'erro');
      return;
    }

    const estadoAtualizado = ServicePersistence.carregarEstado();
    setBiblioteca(estadoAtualizado.biblioteca);

    if (valSelectedTicker) {
      const ativoAtualizado = estadoAtualizado.biblioteca.find(
        (a) => a.ticker === valSelectedTicker
      );
      if (ativoAtualizado && ativoAtualizado.classe === 'AÇÃO') {
        carregarAtivoNoValuation(ativoAtualizado, estadoAtualizado.biblioteca);
      }
    }

    setModalBasesPublicas({
      isOpen: false,
      carregando: false,
      progresso: null,
      arquivosCarregados: [],
      vinculosManuais: [],
      previa: null,
      relatorioHomologacao: null,
      abaDetalhe: 'reconciliados'
    });

    addToast(
      `Importação B3 + CVM confirmada e gravada com sucesso! (${res.totalGravados || 0} ativo(s) atualizado(s)/incluído(s), histórico preservado).`,
      'sucesso'
    );
  };

  const handleBaixarModeloCSVAtivos = () => {
    const csvModelo = [
      'ticker;nome;classe;cotacao;dy;pvp;lpa;vpa;dpa;origem;dataReferencia',
      'BBAS3;Banco do Brasil S.A.;AÇÃO;28,50;9,20;0,85;6,40;;;Planilha CSV;2025-03-01',
      'PETR4;Petróleo Brasileiro S.A.;AÇÃO;38,20;12,50;1,10;8,15;;;Planilha CSV;2025-03-01',
      'WEGE3;WEG S.A.;AÇÃO;52,40;;;1,85;7,20;0,95;Planilha CSV;2025-03-01',
      'KNCR11;Kinea Rendimentos Imobiliários;FII;104,20;11,80;1,01;0;;;Planilha CSV;2025-03-01'
    ].join('\n');
    const blob = new Blob([csvModelo], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_atualizacao_ativos_b3.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleBaixarModeloJSONAtivos = () => {
    const jsonModelo = [
      {
        ticker: 'BBAS3',
        cotacao: 28.5,
        dy: 9.2,
        pvp: 0.85,
        lpa: 6.4,
        origem: 'Importação JSON',
        dataReferencia: '2025-03-01'
      },
      {
        ticker: 'PETR4',
        cotacao: 38.2,
        lpa: 8.15,
        vpa: 34.72,
        dpa: 4.77,
        origem: 'Importação JSON',
        dataReferencia: '2025-03-01'
      }
    ];
    const blob = new Blob([JSON.stringify(jsonModelo, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo_atualizacao_ativos_b3.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Backup Export
  const handleExportarBackup = () => {
    try {
      const payload = ServicePersistence.gerarBackupPayload(biblioteca, carteira);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_b3_plataforma_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      addToast('Backup exportado com sucesso!', 'sucesso');
    } catch (e) {
      console.error('Falha ao exportar backup:', e);
      addToast('Erro ao gerar arquivo de backup.', 'erro');
    }
  };

  // Backup Import com prévia e confirmação transacional (Correção CC01.1.1)
  const handleSelecionarArquivoBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.json')) {
      addToast('O arquivo selecionado deve possuir extensão .json.', 'erro');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const conteudo = event.target?.result;
      if (typeof conteudo !== 'string') {
        addToast('Falha na leitura do arquivo de backup.', 'erro');
        return;
      }

      const res = ServicePersistence.processarArquivoBackup(conteudo);
      if (!res.valido || !res.dados) {
        setModalBackupPreview({
          isOpen: true,
          payload: null,
          resultado: res,
          erro: res.erro || 'Arquivo corrompido ou formato incompatível.'
        });
      } else {
        setModalBackupPreview({
          isOpen: true,
          payload: res.dados,
          resultado: res,
          erro: undefined
        });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const confirmarRestauracaoBackup = () => {
    if (!modalBackupPreview.payload) return;
    const backup = modalBackupPreview.payload;

    const res = ServicePersistence.executarRestauracaoSegura(backup);
    const estadoGravado = ServicePersistence.carregarEstado();
    setIntegrityStatus(ServicePersistence.getStatusIntegridade());
    setBlockReason(ServicePersistence.getMotivoBloqueio());

    if (res.sucesso) {
      setBiblioteca(estadoGravado.biblioteca);
      setCarteira(estadoGravado.carteira);
      setModalBackupPreview({ isOpen: false, payload: null, resultado: null });

      const acoesRestauradas = ServiceCalculation.filtrarAtivosValuation(estadoGravado.biblioteca);
      if (acoesRestauradas.length > 0) {
        carregarAtivoNoValuation(acoesRestauradas[0], estadoGravado.biblioteca);
      } else {
        carregarAtivoNoValuation(undefined);
      }

      if (res.isMemoryOnly) {
        setIsMemoryOnly(true);
        addToast('Backup restaurado e verificado em modo temporário de memória.', 'aviso');
      } else {
        setIsMemoryOnly(false);
        addToast(
          `Backup restaurado e verificado com sucesso em disco permanente! (${estadoGravado.biblioteca.length} ativos, ${estadoGravado.carteira.length} posições)`,
          'sucesso'
        );
      }
    } else {
      let msg = res.erro || 'Falha na restauração do backup.';
      if (res.rollbackExecutado) {
        msg += !res.rollbackFalhou ? ' Rollback executado: estado anterior preservado.' : ' ATENÇÃO: Falha na validação do rollback!';
      }
      addToast(msg, 'erro');
    }
  };


  // Baixar HTML autônomo offline CC01
  const handleBaixarHTMLCC01 = () => {
    const a = document.createElement('a');
    a.href = '/plataforma_b3_CC01.html';
    a.download = 'plataforma_b3_CC01.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    addToast('Download do arquivo plataforma_b3_CC01.html iniciado!', 'sucesso');
  };

  // Baixar como arquivo .TXT (para envio sem bloqueio de antivírus ou anexo de e-mail)
  const handleBaixarTXTCC01 = () => {
    const a = document.createElement('a');
    a.href = '/plataforma_b3_CC01.txt';
    a.download = 'plataforma_b3_CC01.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    addToast('Download do arquivo plataforma_b3_CC01.txt iniciado!', 'sucesso');
  };

  // Modal para ver e copiar código fonte
  const [modalVerCodigo, setModalVerCodigo] = useState<{
    isOpen: boolean;
    codigo: string;
    carregando: boolean;
  }>({
    isOpen: false,
    codigo: '',
    carregando: false
  });

  // Copiar código integral para o clipboard com suporte a iframes
  const handleCopiarCodigoCC01 = async () => {
    try {
      const response = await fetch('/plataforma_b3_CC01.html');
      const texto = await response.text();

      // Tentativa 1: API moderna do Clipboard
      let copiado = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(texto);
          copiado = true;
        } catch {
          copiado = false;
        }
      }

      // Tentativa 2: Fallback com textarea (essencial para ambientes iframe de preview)
      if (!copiado) {
        const textArea = document.createElement('textarea');
        textArea.value = texto;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
          copiado = document.execCommand('copy');
        } catch {
          copiado = false;
        }
        document.body.removeChild(textArea);
      }

      if (copiado) {
        addToast('Código HTML integral (74 KB) copiado para a Área de Transferência com sucesso!', 'sucesso');
      } else {
        // Se as permissões do navegador bloquearem ambos, abre o modal de visualização e cópia direta
        setModalVerCodigo({
          isOpen: true,
          codigo: texto,
          carregando: false
        });
        addToast('Janela com o código completo aberta para cópia!', 'info');
      }
    } catch (e) {
      console.error('Erro ao buscar código:', e);
      addToast('Não foi possível ler o arquivo. Utilize o botão Baixar .HTML.', 'erro');
    }
  };

  const handleAbrirVisualizadorCodigo = async () => {
    setModalVerCodigo({ isOpen: true, codigo: '', carregando: true });
    try {
      const response = await fetch('/plataforma_b3_CC01.html');
      const texto = await response.text();
      setModalVerCodigo({ isOpen: true, codigo: texto, carregando: false });
    } catch {
      setModalVerCodigo({ isOpen: false, codigo: '', carregando: false });
      addToast('Erro ao carregar o código fonte.', 'erro');
    }
  };

  // Renderização do Gráfico do Simulador com Validação Estrita (CC01.1.1-G)
  useEffect(() => {
    if (abaAtiva !== 'simulador') return;

    const validacao = validarParametrosSimulador(simInicial, simAporte, simTaxa, simAnos);
    if (!validacao.valido) {
      setSimErrosDetalhes(validacao.erros);
      const primeiroErro = Object.values(validacao.erros)[0] || 'Parâmetros de simulação inválidos.';
      setSimErroMsg(primeiroErro);
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
      return;
    }

    setSimErrosDetalhes({});
    setSimErroMsg('');

    const res = ServiceCalculation.calcularJurosCompostos(
      simInicial,
      simAporte,
      simTaxa,
      simAnos,
      simAporteNoInicio
    );

    if (!res.valido) {
      setSimErroMsg(res.erro || 'Falha no cálculo do simulador.');
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
        chartInstanceRef.current = null;
      }
      return;
    }

    setSimResumo({
      patrimonioFinal: res.patrimonioFinal,
      totalAportado: res.totalAportado,
      rendimentos: res.rendimentos,
      taxaMensalEfetiva: res.taxaMensalEfetiva
    });

    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
    }

    if (!chartCanvasRef.current) return;
    const ctx = chartCanvasRef.current.getContext('2d');
    if (!ctx) return;

    chartInstanceRef.current = new Chart(ctx, {
      type: 'line',
      data: {
        labels: res.labels,
        datasets: [
          {
            label: 'Patrimônio Total Acumulado (R$)',
            data: res.dadosPatrimonio,
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.15)',
            borderWidth: 2.5,
            fill: true,
            tension: 0.3
          },
          {
            label: 'Total Real Aportado (R$)',
            data: res.dadosInvestido,
            borderColor: '#10b981',
            borderDash: [5, 5],
            borderWidth: 1.8,
            backgroundColor: 'transparent',
            tension: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'top',
            labels: { color: '#cbd5e1', font: { size: 11, weight: 600 } }
          },
          tooltip: {
            callbacks: {
              label: (item) => `${item.dataset.label}: R$ ${Number(item.raw).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            }
          }
        },
        scales: {
          x: {
            ticks: { color: '#94a3b8', font: { size: 10 } },
            grid: { color: 'rgba(255, 255, 255, 0.05)' }
          },
          y: {
            ticks: {
              color: '#94a3b8',
              font: { size: 10 },
              callback: (val) => `R$ ${(Number(val) / 1000).toFixed(0)}k`
            },
            grid: { color: 'rgba(255, 255, 255, 0.05)' }
          }
        }
      }
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.destroy();
      }
    };
  }, [abaAtiva, simInicial, simAporte, simTaxa, simAnos, simAporteNoInicio]);

  // Cálculos Consolidados da Carteira (CC01.1.1-F: Cotação ausente vs Preço Médio)
  const metricasCarteira: CarteiraMetricas = React.useMemo(() => {
    let invTotal = 0;
    let custoComCotacao = 0;
    let mercadoCalculavel = 0;
    let posicoesComCotacao = 0;
    let posicoesSemCotacao = 0;
    let proventosReaisAnuais = 0;
    let ativosComProventosCadastrados = 0;

    carteira.forEach((pos) => {
      const inv = pos.qtd * pos.pm;
      invTotal += inv;

      const ativoBib = biblioteca.find((a) => a.ticker === pos.ticker);
      const cotacaoValida = ativoBib && typeof ativoBib.cotacao === 'number' && ativoBib.cotacao > 0 ? ativoBib.cotacao : null;

      if (cotacaoValida !== null) {
        posicoesComCotacao++;
        custoComCotacao += inv;
        mercadoCalculavel += pos.qtd * cotacaoValida;
      } else {
        posicoesSemCotacao++;
      }

      if (ativoBib && typeof ativoBib.dpa === 'number' && ativoBib.dpa > 0) {
        proventosReaisAnuais += pos.qtd * ativoBib.dpa;
        ativosComProventosCadastrados++;
      }
    });

    const rentabilidadeCalculavelPerc =
      custoComCotacao > 0 && posicoesComCotacao > 0
        ? ((mercadoCalculavel - custoComCotacao) / custoComCotacao) * 100
        : null;

    const resultadoFinanceiroCalculavel =
      posicoesComCotacao > 0 ? mercadoCalculavel - custoComCotacao : null;

    return {
      invTotal,
      mercadoCalculavel,
      posicoesComCotacao,
      posicoesSemCotacao,
      rentabilidadeCalculavelPerc,
      resultadoFinanceiroCalculavel,
      proventosReaisAnuais,
      ativosComProventosCadastrados,
      totalPosicoes: carteira.length
    };
  }, [carteira, biblioteca]);


  // Biblioteca filtrada e com contador exato (Correção #1)
  const bibliotecaFiltrada = React.useMemo(() => {
    const termo = buscaBiblioteca.trim().toLowerCase();
    return biblioteca.filter((ativo) => {
      const matchBusca =
        !termo ||
        ativo.ticker.toLowerCase().includes(termo) ||
        ativo.nome.toLowerCase().includes(termo);
      const matchClasse =
        filtroClasseBiblioteca === 'TODOS' || ativo.classe === filtroClasseBiblioteca;
      return matchBusca && matchClasse;
    });
  }, [biblioteca, buscaBiblioteca, filtroClasseBiblioteca]);

  return (
    <div className="min-h-screen flex flex-col font-sans antialiased bg-[#0b0e17] text-[#f8fafc]">
      {/* TOAST NOTIFICATIONS */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto p-3.5 rounded-xl border text-xs font-semibold shadow-xl flex items-center justify-between gap-3 transition-all transform translate-y-0 ${
              t.tipo === 'sucesso'
                ? 'bg-emerald-950/90 border-emerald-500 text-emerald-300'
                : t.tipo === 'erro'
                ? 'bg-rose-950/90 border-rose-500 text-rose-300'
                : t.tipo === 'aviso'
                ? 'bg-amber-950/90 border-amber-500 text-amber-300'
                : 'bg-slate-900/90 border-slate-700 text-slate-200'
            }`}
          >
            <span>{t.texto}</span>
            <button
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="text-slate-400 hover:text-white font-bold ml-2"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      {/* HEADER PRINCIPAL */}
      <header className="card-bg border-b border-slate-800 sticky top-0 z-40 shadow-lg backdrop-blur-md bg-[#121824]/95">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-col sm:flex-row justify-between items-center gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600/20 p-2.5 rounded-xl border border-blue-500 text-blue-400 font-black text-lg tracking-wider">
              B3
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">
                  Plataforma Fundamentalista B3
                </h1>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-950 border border-blue-500 text-blue-400">
                  1.0.0-CC03.1.1 — CORREÇÃO E HOMOLOGAÇÃO DO IMPORTADOR DE BASES PÚBLICAS B3 + CVM
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Análise Pessoal & Gestão Patrimonial | Persistência Segura & Offline
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              onClick={handleBaixarHTMLCC01}
              title="Baixar cópia individual plataforma_b3_CC01.html para uso 100% offline direto em disco"
              className="bg-emerald-900/50 hover:bg-emerald-800/80 text-emerald-300 text-xs px-3 py-2 rounded-lg border border-emerald-600/50 transition font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <span>💾</span>
              <span>Baixar .HTML</span>
            </button>
            <button
              onClick={handleBaixarTXTCC01}
              title="Baixar como arquivo de texto .txt (ideal para transferir sem bloqueios de e-mail ou mensagens)"
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 py-2 rounded-lg border border-slate-700 transition font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <span>📄</span>
              <span>Baixar .TXT</span>
            </button>
            <button
              onClick={handleCopiarCodigoCC01}
              title="Copiar todo o código HTML direto para sua área de transferência sem cortes de tela"
              className="bg-blue-900/50 hover:bg-blue-800/80 text-blue-300 text-xs px-3 py-2 rounded-lg border border-blue-600/50 transition font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <span>📋</span>
              <span>Copiar Código</span>
            </button>
            <button
              onClick={handleExportarBackup}
              className="bg-slate-800 hover:bg-slate-700 text-xs px-3 py-2 rounded-lg border border-slate-700 transition font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <span>📥</span>
              <span>Backup JSON</span>
            </button>
            <label className="bg-slate-800 hover:bg-slate-700 text-xs px-3 py-2 rounded-lg border border-slate-700 transition cursor-pointer font-medium text-slate-200 flex items-center gap-1.5">
              <span>📤</span>
              <span>Restaurar</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleSelecionarArquivoBackup}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* NAVEGAÇÃO ENTRE ABAS */}
        <nav className="max-w-7xl mx-auto px-4 flex gap-2 overflow-x-auto pb-2 scrollbar-none">
          {[
            { id: 'valuation', label: 'Valuation de Ações' },
            { id: 'fiis', label: 'Análise de FIIs' },
            { id: 'fiagros', label: 'Análise de FIAGROs' },
            { id: 'biblioteca', label: 'Biblioteca de Ativos' },
            { id: 'carteira', label: 'Gestão de Carteira' },
            { id: 'simulador', label: 'Simulador de Aportes' }
          ].map((tab) => {
            const isActive = abaAtiva === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setAbaAtiva(tab.id as any)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-900/30 font-bold'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* BANNER DE AVISO DE SESSÃO EM MEMÓRIA (CC01.1.2) */}
      {isMemoryOnly && (
        <div id="banner-modo-memoria" className="bg-amber-950/90 border-b border-amber-500/60 text-amber-200 text-xs px-4 py-2.5 text-center font-semibold flex items-center justify-center gap-2">
          <span>⚠️</span>
          <span>
            Modo temporário: alterações não estão sendo salvas permanentemente neste dispositivo. Exporte um backup para evitar perda de dados.
          </span>
        </div>
      )}

      {/* BANNER DE BLOQUEIO DE SEGURANÇA E RECUPERAÇÃO NECESSÁRIA (CC01.1.3) */}
      {['CORRUPTED', 'UNSUPPORTED_VERSION', 'RECOVERY_REQUIRED'].includes(integrityStatus) && (
        <div id="banner-recuperacao-necessaria" className="bg-rose-950/95 border-b border-rose-500/80 text-rose-200 text-xs px-4 py-3 font-semibold shadow-lg">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xl">🛑</span>
              <div>
                <strong className="block text-rose-100 font-bold uppercase tracking-wider">
                  {integrityStatus === 'CORRUPTED' && 'Corrupção Detectada no Armazenamento Local — Gravação Bloqueada'}
                  {integrityStatus === 'UNSUPPORTED_VERSION' && 'Versão de Esquema Incompatível — Gravação Bloqueada'}
                  {integrityStatus === 'RECOVERY_REQUIRED' && 'Inconsistências Críticas Detectadas — Recuperação Necessária'}
                </strong>
                <span className="text-rose-200 text-[11px] font-normal" id="banner-recuperacao-desc">
                  {integrityStatus === 'CORRUPTED' && 'Para proteger seus dados contra perda permanente, todas as gravações e alterações foram bloqueadas. Restaure um backup JSON íntegro para restabelecer o funcionamento.'}
                  {integrityStatus === 'UNSUPPORTED_VERSION' && 'A versão dos dados armazenados não é suportada por esta versão da aplicação. Restaure um backup JSON compatível.'}
                  {integrityStatus === 'RECOVERY_REQUIRED' && (blockReason || 'Registros inválidos encontrados. Gravação bloqueada para evitar danos permanentes. Restaure um backup JSON válido.')}
                </span>
              </div>
            </div>
            <label className="bg-rose-800 hover:bg-rose-700 text-white text-xs px-3.5 py-2 rounded-xl border border-rose-500 transition font-bold cursor-pointer whitespace-nowrap shadow-md">
              Restaurar Backup Válido
              <input
                type="file"
                accept=".json"
                onChange={handleSelecionarArquivoBackup}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL */}
      <main className="max-w-7xl mx-auto px-4 py-6 flex-grow w-full">

        {/* BANNER DE EXPORTAÇÃO E CÓPIA DO CÓDIGO CC01 */}
        <div className="card-bg p-4 rounded-2xl mb-6 border border-blue-500/30 bg-blue-950/20 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-600/20 border border-blue-500 text-blue-400 text-lg">
              📦
            </div>
            <div>
              <h2 className="text-xs font-bold text-white uppercase tracking-wider">
                Código Completo do Checkpoint CC01 (74 KB Íntegro)
              </h2>
              <p className="text-[11px] text-slate-400">
                Baixe o arquivo autônomo offline ou copie todo o código-fonte diretamente para sua área de transferência:
              </p>
            </div>
          </div>
          <div className="flex items-center flex-wrap gap-2 w-full md:w-auto justify-end">
            <button
              onClick={handleCopiarCodigoCC01}
              className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer shadow-md shadow-blue-900/40 flex items-center gap-1.5"
            >
              <span>📋</span>
              <span>Copiar Código Completo</span>
            </button>
            <button
              onClick={handleAbrirVisualizadorCodigo}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium px-3 py-2 rounded-xl border border-slate-700 transition cursor-pointer flex items-center gap-1.5"
            >
              <span>🔍</span>
              <span>Ver Código Fonte</span>
            </button>
            <button
              onClick={handleBaixarHTMLCC01}
              className="bg-emerald-800/60 hover:bg-emerald-700 text-emerald-300 text-xs font-medium px-3 py-2 rounded-xl border border-emerald-600/50 transition cursor-pointer flex items-center gap-1.5"
            >
              <span>💾</span>
              <span>Baixar .HTML</span>
            </button>
            <button
              onClick={handleBaixarTXTCC01}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium px-3 py-2 rounded-xl border border-slate-700 transition cursor-pointer flex items-center gap-1.5"
            >
              <span>📄</span>
              <span>Baixar .TXT</span>
            </button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* ABA: VALUATION DE AÇÕES */}
        {/* ============================================================== */}
        {abaAtiva === 'valuation' && (
          <section className="space-y-6">
            <div className="card-bg p-4 rounded-2xl flex flex-col md:flex-row gap-4 items-center justify-between border border-slate-800">
              <div className="w-full md:w-1/2">
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Selecionar Ação da Biblioteca (somente classe AÇÃO)
                </label>
                <select
                  value={valSelectedTicker}
                  onChange={handleSelectAcaoChange}
                  className="w-full input-custom rounded-xl px-3 py-2.5 text-sm"
                >
                  <option value="">-- Selecionar AÇÃO (ou preencher manualmente) --</option>
                  {ServiceCalculation.filtrarAtivosValuation(biblioteca).map((a) => (
                    <option key={a.ticker} value={a.ticker}>
                      {a.ticker} - {a.nome} ({a.classe})
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-xs text-slate-400 w-full md:w-1/2 flex flex-col items-start md:items-end gap-1">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  <span>Modelos Graham &amp; Bazin exclusivos para Ações (FIIs e FIAGROs em abas próprias)</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[11px] text-slate-300 bg-[#0b0e17] px-2.5 py-1 rounded-lg border border-slate-800">
                    {valFonteDados.modo === 'BIBLIOTECA' ? (
                      <span>
                        <strong>Origem:</strong> {valFonteDados.origem} |{' '}
                        <strong>Data de referência:</strong> {valFonteDados.dataReferencia}
                      </span>
                    ) : (
                      <span>
                        <strong>Origem:</strong> {valFonteDados.origem} (preenchimento manual)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleAbrirModalImportarAtivos}
                    className="bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1"
                  >
                    <span>📂</span>
                    <span>Importar JSON / CSV</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Formulário de Parâmetros */}
              <div className="card-bg p-5 rounded-2xl space-y-4 border border-slate-800">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                    Parâmetros Fundamentalistas
                  </h2>
                  <button
                    type="button"
                    onClick={() => carregarAtivoNoValuation(undefined)}
                    className="text-xs text-slate-400 hover:text-slate-200 transition"
                  >
                    Limpar Campos
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">Ticker</label>
                    <input
                      type="text"
                      value={valTicker}
                      onChange={(e) => {
                        setValTicker(e.target.value.toUpperCase());
                        marcarEdicaoManualValuation();
                      }}
                      placeholder="Ex: PETR4"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">
                      Preço Atual (R$)
                    </label>
                    <input
                      type="text"
                      value={valPreco}
                      onChange={(e) => {
                        setValPreco(e.target.value);
                        marcarEdicaoManualValuation();
                      }}
                      placeholder="0.00"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">
                      LPA (Lucro por Ação)
                    </label>
                    <input
                      type="text"
                      value={valLpa}
                      onChange={(e) => {
                        setValLpa(e.target.value);
                        marcarEdicaoManualValuation();
                      }}
                      placeholder="0.00"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">
                      VPA (Valor Patrimonial)
                    </label>
                    <input
                      type="text"
                      value={valVpa}
                      onChange={(e) => {
                        setValVpa(e.target.value);
                        marcarEdicaoManualValuation();
                      }}
                      placeholder="0.00"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">
                      Proventos 12M (DPA)
                    </label>
                    <input
                      type="text"
                      value={valDpa}
                      onChange={(e) => {
                        setValDpa(e.target.value);
                        marcarEdicaoManualValuation();
                      }}
                      placeholder="0.00"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1 font-medium">
                      Yield Alvo Bazin (%) — Premissa Editável
                    </label>
                    <input
                      type="text"
                      value={valYieldAlvo}
                      onChange={(e) => setValYieldAlvo(e.target.value)}
                      placeholder="Informe o yield alvo (ex: 6.0)"
                      className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={abrirModalCompraValuation}
                  className="w-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2.5 rounded-xl transition cursor-pointer shadow-lg shadow-blue-900/30"
                >
                  Adicionar à Carteira com Quantidade &amp; Preço Real
                </button>
              </div>

              {/* Resultados do Valuation */}
              <div className="card-bg p-5 rounded-2xl space-y-4 border border-slate-800 flex flex-col justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider border-b border-slate-800 pb-2 mb-4">
                    Resultados do Modelo Fundamentalista
                  </h2>

                  {/* Diagnóstico Fundamentalista */}
                  <div
                    className={`p-3 rounded-xl text-xs font-medium mb-4 border transition leading-relaxed ${
                      valResult.diagnostico.tipo === 'info'
                        ? 'bg-blue-950/30 border-blue-500/60 text-blue-200'
                        : valResult.diagnostico.tipo === 'aviso'
                        ? 'bg-amber-950/40 border-amber-500 text-amber-300'
                        : valResult.diagnostico.tipo === 'erro'
                        ? 'bg-rose-950/40 border-rose-500 text-rose-300'
                        : 'bg-slate-800/60 border-slate-700 text-slate-300'
                    }`}
                  >
                    {valResult.diagnostico.mensagem}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                    {/* Graham */}
                    <div className="bg-[#0b0e17] p-3.5 rounded-xl border border-slate-800 space-y-1">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">
                        {valResult.rotuloGraham}
                      </span>
                      <div className="flex items-baseline justify-between">
                        <span className="text-base font-bold text-white">
                          {valResult.graham !== null
                            ? `R$ ${valResult.graham.toFixed(2)}`
                            : 'Inaplicável'}
                        </span>
                      </div>
                      {valResult.margemSegurancaGraham !== null && (
                        <span
                          className={`text-[11px] font-semibold block ${
                            valResult.classificacaoMargemGraham === 'positiva'
                              ? 'text-emerald-400'
                              : valResult.classificacaoMargemGraham === 'zero'
                              ? 'text-blue-400'
                              : 'text-rose-400'
                          }`}
                        >
                          Margem: {valResult.descricaoMargemGraham}
                        </span>
                      )}
                      {valResult.grahamInaplicavelMotivo && (
                        <p className="text-[10px] text-amber-400">
                          {valResult.grahamInaplicavelMotivo}
                        </p>
                      )}
                      <p className="text-[10px] text-slate-500 pt-1">
                        {valResult.fatorGrahamExplicacao}
                      </p>
                    </div>

                    {/* Bazin */}
                    <div className="bg-[#0b0e17] p-3.5 rounded-xl border border-slate-800 space-y-1">
                      <span className="text-[10px] text-slate-400 block uppercase font-semibold">
                        Preço Teto (Modelo Bazin)
                      </span>
                      <div className="flex items-baseline justify-between">
                        <span className="text-base font-bold text-white">
                          {valResult.bazin !== null
                            ? `R$ ${valResult.bazin.toFixed(2)}`
                            : 'Inaplicável'}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        {valResult.premissaYieldBazinTexto}
                      </span>
                      {valResult.margemSegurancaBazin !== null && (
                        <span
                          className={`text-[11px] font-semibold block ${
                            valResult.classificacaoMargemBazin === 'positiva'
                              ? 'text-emerald-400'
                              : valResult.classificacaoMargemBazin === 'zero'
                              ? 'text-blue-400'
                              : 'text-rose-400'
                          }`}
                        >
                          Margem: {valResult.descricaoMargemBazin}
                        </span>
                      )}
                      {valResult.bazinInaplicavelMotivo && (
                        <p className="text-[10px] text-amber-400">
                          {valResult.bazinInaplicavelMotivo}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Múltiplos */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">
                        Dividend Yield (12M)
                      </span>
                      <span className="font-bold text-white text-xs block mt-1">
                        {valResult.dyTexto}
                      </span>
                    </div>
                    <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">
                        P/L
                      </span>
                      <span className="font-bold text-white text-xs block mt-1">
                        {valResult.plTexto}
                      </span>
                    </div>
                    <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 text-center">
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">
                        P/VP
                      </span>
                      <span className="font-bold text-white text-xs block mt-1">
                        {valResult.pvpTexto}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-[10px] text-slate-400 pt-3 border-t border-slate-800/80 space-y-1 leading-relaxed">
                  <p>
                    • <strong>Graham Number</strong> = √(22,5 × LPA × VPA): Estimativa quantitativa
                    onde 22,5 equivale ao produto dos múltiplos de referência P/L 15 e P/VP 1,5. Não
                    representa preço justo universal e não substitui análise de qualidade,
                    endividamento, governança e geração de caixa.
                  </p>
                  <p>
                    • <strong>Modelo Bazin</strong> = DPA (12M) / Yield Alvo decimal: Depende da
                    regularidade e sustentabilidade dos proventos. Dividendos extraordinários não
                    devem ser interpretados como recorrentes.
                  </p>
                  <p>
                    • <strong>Margem de Segurança (%)</strong> = ((Valor Estimado - Cotação Atual) /
                    Valor Estimado) × 100. Distinta do potencial de valorização sobre a cotação.
                  </p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================== */}
        {/* ABA: ANÁLISE DE FIIS */}
        {/* ============================================================== */}
        {abaAtiva === 'fiis' && (
          <section className="space-y-6">
            <div className="card-bg p-6 rounded-2xl max-w-3xl mx-auto space-y-5 border border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white">
                  Módulo Especializado: Análise de Fundos Imobiliários (FIIs)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Metodologias segregadas para avaliação de ativos reais vs ativos de crédito.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFiiModalidade('tijolo')}
                  className={`p-3.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    fiiModalidade === 'tijolo'
                      ? 'border-blue-500 bg-blue-600 text-white shadow-md'
                      : 'border-slate-800 bg-[#0b0e17] text-slate-400 hover:text-white'
                  }`}
                >
                  🏢 FII de Tijolo (Imóveis Físicos)
                </button>
                <button
                  type="button"
                  onClick={() => setFiiModalidade('papel')}
                  className={`p-3.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    fiiModalidade === 'papel'
                      ? 'border-blue-500 bg-blue-600 text-white shadow-md'
                      : 'border-slate-800 bg-[#0b0e17] text-slate-400 hover:text-white'
                  }`}
                >
                  📄 FII de Papel (CRIs & Recebíveis)
                </button>
              </div>

              <div className="bg-[#0b0e17] p-5 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-3">
                {fiiModalidade === 'tijolo' ? (
                  <>
                    <h3 className="font-bold text-emerald-400 text-sm">
                      Pilares para FIIs de Tijolo (Galpões, Shoppings, Lajes):
                    </h3>
                    <ul className="space-y-2 list-disc list-inside text-slate-300">
                      <li>
                        <strong>Vacância Física e Financeira</strong>: Acompanhe a taxa de ocupação e
                        o tempo médio de reposição de inquilinos.
                      </li>
                      <li>
                        <strong>Cap Rate Operacional</strong>: Relação entre o NOI (Receita
                        Operacional Líquida) e o valor justo dos ativos patrimoniais.
                      </li>
                      <li>
                        <strong>Concentração e Perfil Contratual</strong>: Contratos atípicos
                        (longo prazo com multa pesada) vs típicos, e diversificação geográfica.
                      </li>
                      <li>
                        <strong>P/VP Sensível ao Laudo</strong>: Cuidado com reavaliações contábeis
                        desfasadas de imóveis físicos.
                      </li>
                    </ul>
                  </>
                ) : (
                  <>
                    <h3 className="font-bold text-blue-400 text-sm">
                      Pilares para FIIs de Papel (Certificados de Recebíveis Imobiliários):
                    </h3>
                    <ul className="space-y-2 list-disc list-inside text-slate-300">
                      <li>
                        <strong>Indexadores e Spread</strong>: Composição percentual entre IPCA+ e
                        CDI+, com a taxa média da carteira.
                      </li>
                      <li>
                        <strong>LTV (Loan-to-Value) & Subordinação</strong>: Margem das garantias
                        reais alienadas em caso de estresse do devedor.
                      </li>
                      <li>
                        <strong>Reserva de Lucros e Amortizações</strong>: Diferenciação entre
                        correção monetária distribuída e rendimento real.
                      </li>
                      <li>
                        <strong>Pulverização de Risco</strong>: Concentração máxima por grupo
                        econômico ou emissor devedor.
                      </li>
                    </ul>
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ============================================================== */}
        {/* ABA: ANÁLISE DE FIAGROS */}
        {/* ============================================================== */}
        {abaAtiva === 'fiagros' && (
          <section className="space-y-6">
            <div className="card-bg p-6 rounded-2xl max-w-3xl mx-auto space-y-5 border border-slate-800">
              <div>
                <h2 className="text-base font-bold text-white">
                  Módulo Especializado: Análise de FIAGROs
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Avaliação fundamentalista focada na cadeia agroindustrial e risco de crédito de
                  produtores.
                </p>
              </div>

              <div className="bg-[#0b0e17] p-5 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-3">
                <h3 className="font-bold text-amber-400 text-sm">
                  Metodologia Específica para FIAGROs (Não replicar FII diretamente):
                </h3>
                <ul className="space-y-2 list-disc list-inside text-slate-300">
                  <li>
                    <strong>Estrutura de Direitos Creditórios (CRAs)</strong>: Avaliar se o lastro é
                    comercial, de insumos, cooperativas ou produtores pessoa física.
                  </li>
                  <li>
                    <strong>Exposição a Commodities e Clima</strong>: Risco de safra, seca ou
                    queda de preços internacionais sobre a capacidade de pagamento do devedor.
                  </li>
                  <li>
                    <strong>Garantias Rurais (Alienação Fiduciária de Terras e Penhor Agrícola)</strong>
                    : Liquidez jurídica das garantias em processos de recuperação judicial do agronegócio.
                  </li>
                  <li>
                    <strong>Renegociações e Rolagens</strong>: Monitoramento de pedidos de prorrogação
                    de vencimentos de dívidas no relatório gerencial.
                  </li>
                </ul>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================== */}
        {/* ABA: BIBLIOTECA DE ATIVOS */}
        {/* ============================================================== */}
        {abaAtiva === 'biblioteca' && (
          <section className="space-y-6">
            <div className="card-bg p-4 rounded-2xl flex flex-col md:flex-row justify-between items-center gap-4 border border-slate-800">
              <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
                <input
                  type="text"
                  value={buscaBiblioteca}
                  onChange={(e) => setBuscaBiblioteca(e.target.value)}
                  placeholder="Pesquisar por Ticker ou Nome..."
                  className="w-full sm:w-72 input-custom rounded-xl px-3 py-2 text-sm"
                />
                <select
                  value={filtroClasseBiblioteca}
                  onChange={(e) => setFiltroClasseBiblioteca(e.target.value)}
                  className="w-full sm:w-40 input-custom rounded-xl px-3 py-2 text-sm"
                >
                  <option value="TODOS">Todas as Classes</option>
                  <option value="AÇÃO">Ações B3</option>
                  <option value="FII">FIIs</option>
                  <option value="FIAGRO">FIAGROs</option>
                </select>
              </div>

              {/* Correção #1: Contador real e dinâmico, sem texto falso de 168 ativos */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-slate-400 font-medium">
                  Total Cadastrado:{' '}
                  <strong className="text-white">{biblioteca.length}</strong> | Exibindo:{' '}
                  <strong className="text-blue-400">{bibliotecaFiltrada.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleAbrirModalBasesPublicas}
                  className="bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-indigo-950/50"
                >
                  <span>🏛️</span>
                  <span>Importar Bases B3 / CVM</span>
                </button>
                <button
                  type="button"
                  onClick={handleAbrirModalImportarAtivos}
                  className="bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <span>📂</span>
                  <span>Importar JSON / CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalNovoAtivo((prev) => ({ ...prev, isOpen: true }))}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <span>+</span>
                  <span>Novo Ativo</span>
                </button>
              </div>
            </div>

            <div className="card-bg rounded-2xl overflow-hidden border border-slate-800 shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0b0e17] text-slate-400 uppercase font-semibold border-b border-slate-800">
                    <tr>
                      <th className="p-3.5">Ticker</th>
                      <th className="p-3.5">Nome / Razão Social</th>
                      <th className="p-3.5">Classe</th>
                      <th className="p-3.5">Cotação</th>
                      <th className="p-3.5">LPA</th>
                      <th className="p-3.5">VPA</th>
                      <th className="p-3.5">DPA (12M)</th>
                      <th className="p-3.5">DY (12M)</th>
                      <th className="p-3.5">P/VP</th>
                      <th className="p-3.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {bibliotecaFiltrada.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-6 text-center text-slate-500">
                          Nenhum ativo encontrado com os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      bibliotecaFiltrada.map((ativo) => {
                        const dyCalc = ativo.cotacao > 0 && ativo.dpa !== null ? (ativo.dpa / ativo.cotacao) * 100 : null;
                        const pvpCalc = ativo.cotacao > 0 && ativo.vpa !== null && ativo.vpa > 0 ? ativo.cotacao / ativo.vpa : null;
                        return (
                          <tr key={ativo.ticker} className="hover:bg-slate-800/60 transition">
                            <td className="p-3.5 font-bold text-white tracking-wide">
                              {ativo.ticker}
                            </td>
                            <td className="p-3.5 text-slate-300 font-medium">{ativo.nome}</td>
                            <td className="p-3.5">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                                {ativo.classe}
                              </span>
                            </td>
                            <td className="p-3.5 text-slate-200">
                              R$ {ativo.cotacao.toFixed(2)}
                            </td>
                            <td className="p-3.5 text-slate-300">
                              {ativo.lpa !== null && ativo.lpa !== 0 ? `R$ ${ativo.lpa.toFixed(2)}` : '—'}
                            </td>
                            <td className="p-3.5 text-slate-300">
                              {ativo.vpa !== null && ativo.vpa !== 0 ? `R$ ${ativo.vpa.toFixed(2)}` : '—'}
                            </td>
                            <td className="p-3.5 text-slate-300">
                              {ativo.dpa !== null && ativo.dpa > 0 ? `R$ ${ativo.dpa.toFixed(2)}` : '—'}
                            </td>
                            <td className="p-3.5 text-emerald-400 font-semibold">
                              {dyCalc !== null && dyCalc > 0 ? `${dyCalc.toFixed(2)}%` : '—'}
                            </td>
                            <td className="p-3.5 text-blue-300 font-semibold">
                              {pvpCalc !== null ? `${pvpCalc.toFixed(2)}x` : '—'}
                            </td>
                            <td className="p-3.5 text-right space-x-2">
                              <button
                                type="button"
                                onClick={() => {
                                  carregarAtivoNoValuation(ativo);
                                  setAbaAtiva('valuation');
                                }}
                                className="text-blue-400 hover:text-blue-300 font-semibold cursor-pointer underline"
                              >
                                Analisar
                              </button>
                              <button
                                type="button"
                                onClick={() => solicitarRemocaoAtivoBiblioteca(ativo)}
                                className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                              >
                                Excluir
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================== */}
        {/* ABA: GESTÃO DE CARTEIRA */}
        {/* ============================================================== */}
        {abaAtiva === 'carteira' && (
          <section className="space-y-6">
            {/* Cards de Resumo da Carteira (CC01.1.1-F) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="card-bg p-4 rounded-2xl border border-slate-800">
                <span className="text-xs text-slate-400 block font-medium">Custo Total Investido</span>
                <span className="text-xl font-bold text-white mt-1 block">
                  R${' '}
                  {metricasCarteira.invTotal.toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}
                </span>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Custo ponderado total de todas as {metricasCarteira.totalPosicoes} aquisições
                </span>
              </div>

              <div className="card-bg p-4 rounded-2xl border border-slate-800">
                <span className="text-xs text-slate-400 block font-medium">Valor de Mercado Calculável</span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-bold text-emerald-400">
                    R${' '}
                    {metricasCarteira.mercadoCalculavel.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2
                    })}
                  </span>
                  {metricasCarteira.rentabilidadeCalculavelPerc !== null ? (
                    <span
                      className={`text-xs font-bold ${
                        metricasCarteira.rentabilidadeCalculavelPerc >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {metricasCarteira.rentabilidadeCalculavelPerc >= 0 ? '+' : ''}
                      {metricasCarteira.rentabilidadeCalculavelPerc.toFixed(2)}%
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 font-semibold">—</span>
                  )}
                </div>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  {metricasCarteira.posicoesSemCotacao === 0
                    ? `Cotação a mercado baseada no catálogo (100% das posições)`
                    : `*Calculado sobre ${metricasCarteira.posicoesComCotacao} de ${metricasCarteira.totalPosicoes} posições. (${metricasCarteira.posicoesSemCotacao} com cotação indisponível)`}
                </span>
              </div>

              {/* Proventos reais anuais cadastrados */}
              <div className="card-bg p-4 rounded-2xl border border-slate-800">
                <span className="text-xs text-slate-400 block font-medium">
                  Renda Passiva Anual (Proventos Reais)
                </span>
                <span className="text-xl font-bold text-blue-400 mt-1 block">
                  R${' '}
                  {metricasCarteira.proventosReaisAnuais.toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}
                </span>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  {metricasCarteira.ativosComProventosCadastrados > 0
                    ? `Calculado sobre ${metricasCarteira.ativosComProventosCadastrados} ativo(s) com DPA cadastrado`
                    : 'Aguardando proventos reais cadastrados nos ativos'}
                </span>
              </div>
            </div>

            {/* Alerta de Posições sem Cotação de Mercado (CC01.1.1-F) */}
            {metricasCarteira.posicoesSemCotacao > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-600/40 text-xs text-amber-200 flex items-start gap-2.5">
                <span className="text-base leading-none">ℹ️</span>
                <div>
                  <strong className="text-amber-400 block mb-0.5">Nota de Integridade Patrimonial:</strong>
                  <span>
                    Existem {metricasCarteira.posicoesSemCotacao} posição(ões) na sua carteira sem cotação de mercado válida no catálogo.
                    O preço médio de compra <strong>NÃO</strong> é utilizado como substituto de cotação atual. Essas posições têm seu custo investido contabilizado normalmente, mas não distorcem o valor de mercado nem a rentabilidade calculável.
                  </span>
                </div>
              </div>
            )}

            {/* Formulário de Registro de Compra */}
            <div className="card-bg p-5 rounded-2xl space-y-4 border border-slate-800">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                Registrar Nova Compra na Carteira
              </h2>
              <form
                onSubmit={handleAdicionarPosicaoCarteira}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">Ticker</label>
                  <input
                    type="text"
                    value={cartTickerInput}
                    onChange={(e) => setCartTickerInput(e.target.value.toUpperCase())}
                    placeholder="Ex: BBAS3"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm uppercase font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">Quantidade</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={cartQtdInput}
                    onChange={(e) => setCartQtdInput(e.target.value)}
                    placeholder="Qtd (ex: 50)"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-medium">
                    Preço Médio / Compra (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={cartPmInput}
                    onChange={(e) => setCartPmInput(e.target.value)}
                    placeholder="R$ 0,00"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <button
                    type="submit"
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 rounded-xl transition cursor-pointer"
                  >
                    Registrar Compra
                  </button>
                </div>
              </form>
            </div>

            {/* Tabela de Posições */}
            <div className="card-bg rounded-2xl overflow-hidden border border-slate-800 shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0b0e17] text-slate-400 uppercase font-semibold border-b border-slate-800">
                    <tr>
                      <th className="p-3.5">Ativo</th>
                      <th className="p-3.5">Qtd</th>
                      <th className="p-3.5">Preço Médio</th>
                      <th className="p-3.5">Cotação Atual</th>
                      <th className="p-3.5">Total Investido</th>
                      <th className="p-3.5">Valor a Mercado</th>
                      <th className="p-3.5">Resultado</th>
                      <th className="p-3.5">Rentabilidade</th>
                      <th className="p-3.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {carteira.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-8 text-center text-slate-500">
                          Nenhuma posição registrada na carteira ainda. Registre compras acima ou
                          utilize o módulo Valuation.
                        </td>
                      </tr>
                    ) : (
                      carteira.map((pos) => {
                        const ativo = biblioteca.find((a) => a.ticker === pos.ticker);
                        const cotacaoValida =
                          ativo && typeof ativo.cotacao === 'number' && ativo.cotacao > 0
                            ? ativo.cotacao
                            : null;

                        const inv = pos.qtd * pos.pm;
                        const atual = cotacaoValida !== null ? pos.qtd * cotacaoValida : null;
                        const resultado = atual !== null ? atual - inv : null;
                        const rent = (atual !== null && inv > 0) ? ((atual - inv) / inv) * 100 : null;

                        return (
                          <tr key={pos.id} className="hover:bg-slate-800/60 transition">
                            <td className="p-3.5 font-bold text-white tracking-wide">
                              <div className="flex items-center gap-2">
                                <span>{pos.ticker}</span>
                                {!ativo && (
                                  <span
                                    className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-600/50 text-amber-400 font-semibold"
                                    title="Ativo não cadastrado no catálogo da biblioteca"
                                  >
                                    Não catalogado
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3.5 text-slate-300 font-semibold">{pos.qtd}</td>
                            <td className="p-3.5 text-slate-300">R$ {pos.pm.toFixed(2)}</td>
                            <td className="p-3.5 text-slate-300">
                              {cotacaoValida !== null ? (
                                `R$ ${cotacaoValida.toFixed(2)}`
                              ) : (
                                <span className="text-amber-400 italic font-medium">Cotação indisponível</span>
                              )}
                            </td>
                            <td className="p-3.5 text-slate-300">
                              R${' '}
                              {inv.toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2
                              })}
                            </td>
                            <td className="p-3.5 font-bold text-white">
                              {atual !== null ? (
                                `R$ ${atual.toLocaleString('pt-BR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2
                                })}`
                              ) : (
                                <span className="text-slate-500 font-normal">—</span>
                              )}
                            </td>
                            <td className="p-3.5 font-semibold">
                              {resultado !== null ? (
                                <span className={resultado >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                  {resultado >= 0 ? '+' : ''}R$ {resultado.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-slate-500 font-normal">—</span>
                              )}
                            </td>
                            <td className="p-3.5 font-bold">
                              {rent !== null ? (
                                <span className={rent >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                  {rent >= 0 ? '+' : ''}
                                  {rent.toFixed(2)}%
                                </span>
                              ) : (
                                <span className="text-slate-500 font-normal">—</span>
                              )}
                            </td>
                            <td className="p-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => solicitarRemocaoPosicao(pos)}
                                className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                              >
                                Remover
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}


        {/* ============================================================== */}
        {/* ABA: SIMULADOR DE APORTES */}
        {/* ============================================================== */}
        {abaAtiva === 'simulador' && (
          <section className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Parâmetros */}
              <div className="card-bg p-5 rounded-2xl space-y-4 border border-slate-800">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider border-b border-slate-800 pb-2">
                  Parâmetros de Simulação
                </h2>

                {simErroMsg && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500 text-xs text-rose-300 font-semibold">
                    {simErroMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">
                    Patrimônio Inicial (R$)
                  </label>
                  <input
                    type="text"
                    value={simInicial}
                    onChange={(e) => setSimInicial(e.target.value)}
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    placeholder="Ex: 10000"
                  />
                  {simErrosDetalhes.inicial && (
                    <span className="text-[10px] text-rose-400 mt-1 block">{simErrosDetalhes.inicial}</span>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">
                    Aporte Mensal (R$)
                  </label>
                  <input
                    type="text"
                    value={simAporte}
                    onChange={(e) => setSimAporte(e.target.value)}
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    placeholder="Ex: 1000"
                  />
                  {simErrosDetalhes.aporte && (
                    <span className="text-[10px] text-rose-400 mt-1 block">{simErrosDetalhes.aporte}</span>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">
                    Taxa Anual de Retorno Nominal (%)
                  </label>
                  <input
                    type="text"
                    value={simTaxa}
                    onChange={(e) => setSimTaxa(e.target.value)}
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    placeholder="Ex: 10.0"
                  />
                  {simErrosDetalhes.taxa ? (
                    <span className="text-[10px] text-rose-400 mt-1 block">{simErrosDetalhes.taxa}</span>
                  ) : (
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Taxa mensal efetiva: {simResumo.taxaMensalEfetiva.toFixed(3)}% a.m. (suporta taxas de -50% a +500%)
                    </span>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1 font-medium">
                    Prazo em Anos (Máx. 50 anos)
                  </label>
                  <input
                    type="text"
                    value={simAnos}
                    onChange={(e) => setSimAnos(e.target.value)}
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                    placeholder="Ex: 10"
                  />
                  {simErrosDetalhes.anos && (
                    <span className="text-[10px] text-rose-400 mt-1 block">{simErrosDetalhes.anos}</span>
                  )}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="chk-inicio"
                    checked={simAporteNoInicio}
                    onChange={(e) => setSimAporteNoInicio(e.target.checked)}
                    className="rounded bg-slate-900 border-slate-700 text-blue-600 focus:ring-0"
                  />
                  <label htmlFor="chk-inicio" className="text-xs text-slate-300 font-medium cursor-pointer">
                    Aportes no início de cada mês
                  </label>
                </div>


                <div className="pt-2 border-t border-slate-800 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Total Aportado:</span>
                    <strong className="text-slate-200">
                      R${' '}
                      {simResumo.totalAportado.toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Juros / Rendimentos:</span>
                    <strong className="text-emerald-400">
                      R${' '}
                      {simResumo.rendimentos.toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-300 pt-1 border-t border-slate-800 font-bold">
                    <span>Patrimônio Final:</span>
                    <span className="text-blue-400 text-sm">
                      R${' '}
                      {simResumo.patrimonioFinal.toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Gráfico */}
              <div className="lg:col-span-2 card-bg p-5 rounded-2xl flex flex-col justify-between border border-slate-800">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-4">
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                    Curva de Crescimento Composto
                  </h2>
                  <span className="text-[10px] text-slate-400 font-medium">
                    (1 + i_anual)^(1/12) - 1
                  </span>
                </div>
                <div className="relative h-72 w-full">
                  <canvas ref={chartCanvasRef}></canvas>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* FOOTER */}
      <footer className="card-bg border-t border-slate-800 py-3 px-4 text-center text-xs text-slate-500">
        Plataforma Fundamentalista B3 — Checkpoint CC01: Arquitetura Estável, Persistência Resiliente & Cálculos Validados.
      </footer>

      {/* MODAL: REGISTRAR COMPRA VALUATION */}
      {modalCompraValuation.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-md w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">
              Adicionar {modalCompraValuation.ticker} à Carteira
            </h3>
            <p className="text-xs text-slate-400">
              Defina a quantidade de cotas e o preço de execução real desta transação.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1 font-medium">
                  Quantidade de Ações / Cotas
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={modalCompraValuation.qtd}
                  onChange={(e) =>
                    setModalCompraValuation((prev) => ({
                      ...prev,
                      qtd: parseInt(e.target.value, 10) || 0
                    }))
                  }
                  className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1 font-medium">
                  Preço de Compra Unitário (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={modalCompraValuation.pm}
                  onChange={(e) =>
                    setModalCompraValuation((prev) => ({
                      ...prev,
                      pm: parseFloat(e.target.value) || 0
                    }))
                  }
                  className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1 font-medium">
                  Observação do Aporte (Opcional)
                </label>
                <input
                  type="text"
                  value={modalCompraValuation.observacao}
                  onChange={(e) =>
                    setModalCompraValuation((prev) => ({
                      ...prev,
                      observacao: e.target.value
                    }))
                  }
                  placeholder="Ex: Compra com base no Preço Justo Graham"
                  className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 text-xs text-slate-300 flex justify-between">
                <span>Total da Operação:</span>
                <strong className="text-emerald-400">
                  R${' '}
                  {(modalCompraValuation.qtd * modalCompraValuation.pm).toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}
                </strong>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModalCompraValuation((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmarCompraValuation}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition cursor-pointer shadow-lg shadow-blue-900/30"
              >
                Confirmar Registro
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO ATIVO NA BIBLIOTECA */}
      {modalNovoAtivo.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-lg w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">Cadastrar Novo Ativo no Catálogo</h3>
            <p className="text-xs text-slate-400">
              Insira os dados cadastrais e fundamentalistas. Não use valores fictícios.
            </p>

            <form onSubmit={handleSalvarNovoAtivo} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">Ticker *</label>
                  <input
                    type="text"
                    required
                    value={modalNovoAtivo.ticker}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({
                        ...prev,
                        ticker: e.target.value.toUpperCase()
                      }))
                    }
                    placeholder="Ex: WEGE3"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm uppercase font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">Classe</label>
                  <select
                    value={modalNovoAtivo.classe}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({
                        ...prev,
                        classe: e.target.value as ClasseAtivo
                      }))
                    }
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  >
                    <option value="AÇÃO">Ação B3</option>
                    <option value="FII">Fundo Imobiliário (FII)</option>
                    <option value="FIAGRO">FIAGRO</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1 font-medium">
                  Nome / Razão Social
                </label>
                <input
                  type="text"
                  value={modalNovoAtivo.nome}
                  onChange={(e) =>
                    setModalNovoAtivo((prev) => ({ ...prev, nome: e.target.value }))
                  }
                  placeholder="Ex: WEG S.A."
                  className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">
                    Cotação Referência (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={modalNovoAtivo.cotacao}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({ ...prev, cotacao: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">
                    LPA (Lucro por Ação)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={modalNovoAtivo.lpa}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({ ...prev, lpa: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">
                    VPA (Valor Patrimonial)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={modalNovoAtivo.vpa}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({ ...prev, vpa: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1 font-medium">
                    DPA (Proventos 12M)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={modalNovoAtivo.dpa}
                    onChange={(e) =>
                      setModalNovoAtivo((prev) => ({ ...prev, dpa: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full input-custom rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalNovoAtivo((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition cursor-pointer shadow-lg shadow-blue-900/30"
                >
                  Salvar Ativo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: IMPORTAR / ATUALIZAR ATIVOS VIA JSON OU CSV */}
      {modalImportarAtivos.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-4xl w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <span>📂 Importar / Atualizar Ativos via JSON ou CSV</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Atualize Cotação, LPA, VPA, DPA ou múltiplos (DY, P/VP, P/L) de ativos existentes ou cadastre novos ativos em lote.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setModalImportarAtivos({
                    isOpen: false,
                    nomeArquivo: '',
                    conteudoTexto: '',
                    resultado: null
                  })
                }
                className="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-1">
              {/* Seleção de arquivo e download de modelos */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0b0e17] p-3.5 rounded-xl border border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-md shadow-blue-900/30">
                    <span>📄 Selecionar Arquivo (.CSV ou .JSON)</span>
                    <input
                      type="file"
                      accept=".csv,.json,.txt,text/csv,application/json"
                      onChange={handleSelecionarArquivoImportacaoAtivos}
                      className="hidden"
                    />
                  </label>
                  {modalImportarAtivos.nomeArquivo && (
                    <span className="text-xs text-emerald-400 font-semibold px-2">
                      Arquivo: {modalImportarAtivos.nomeArquivo}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBaixarModeloCSVAtivos}
                    className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-slate-700 transition cursor-pointer"
                  >
                    ⬇️ Modelo CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleBaixarModeloJSONAtivos}
                    className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-slate-700 transition cursor-pointer"
                  >
                    ⬇️ Modelo JSON
                  </button>
                </div>
              </div>

              {/* Instruções de colunas suportadas */}
              <div className="bg-[#0b0e17]/70 p-3 rounded-xl border border-slate-800/80 text-[11px] text-slate-400 leading-relaxed">
                <strong className="text-slate-200">Campos aceitos (CSV separado por ; ou , / JSON):</strong>{' '}
                <code className="text-blue-300">ticker</code> (obrigatório),{' '}
                <code className="text-blue-300">cotacao</code> (ou <code className="text-slate-300">preco</code>),{' '}
                <code className="text-blue-300">lpa</code>, <code className="text-blue-300">vpa</code>,{' '}
                <code className="text-blue-300">dpa</code>, <code className="text-emerald-300">dy</code> (calcula DPA = DY% × Cotação se DPA não for informado),{' '}
                <code className="text-emerald-300">pvp</code> (calcula VPA = Cotação / P/VP se VPA não for informado),{' '}
                <code className="text-emerald-300">pl</code> (calcula LPA = Cotação / P/L se LPA não for informado),{' '}
                <code className="text-slate-300">nome</code>, <code className="text-slate-300">classe</code>,{' '}
                <code className="text-slate-300">origem</code>, <code className="text-slate-300">dataReferencia</code>.
              </div>

              {/* Área de texto para colar diretamente CSV ou JSON */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Ou cole abaixo o conteúdo CSV / JSON para análise imediata:
                </label>
                <textarea
                  rows={4}
                  value={modalImportarAtivos.conteudoTexto}
                  onChange={(e) => handleAnalisarTextoImportacaoAtivos(e.target.value)}
                  placeholder={'Exemplo CSV:\nticker;cotacao;dy;pvp;lpa\nBBAS3;28,50;9,20;0,85;6,40\nPETR4;38,20;12,50;1,10;8,15'}
                  className="w-full input-custom rounded-xl p-2.5 font-mono text-xs text-slate-200 bg-[#0b0e17] border border-slate-800"
                />
              </div>

              {/* Prévia do Resultado */}
              {modalImportarAtivos.resultado && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div className="bg-[#0b0e17] p-2.5 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[10px]">Formato</span>
                      <strong className="text-white">{modalImportarAtivos.resultado.formatoDetectado}</strong>
                    </div>
                    <div className="bg-[#0b0e17] p-2.5 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[10px]">Registros Lidos</span>
                      <strong className="text-white">{modalImportarAtivos.resultado.totalLidos}</strong>
                    </div>
                    <div className="bg-[#0b0e17] p-2.5 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[10px]">Atualizados</span>
                      <strong className="text-blue-400">{modalImportarAtivos.resultado.atualizados}</strong>
                    </div>
                    <div className="bg-[#0b0e17] p-2.5 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[10px]">Novos Ativos</span>
                      <strong className="text-emerald-400">{modalImportarAtivos.resultado.novos}</strong>
                    </div>
                    <div className="bg-[#0b0e17] p-2.5 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[10px]">Rejeitados</span>
                      <strong className={modalImportarAtivos.resultado.rejeitados > 0 ? 'text-rose-400' : 'text-slate-400'}>
                        {modalImportarAtivos.resultado.rejeitados}
                      </strong>
                    </div>
                  </div>

                  {modalImportarAtivos.resultado.erro && (
                    <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500 text-xs text-rose-200 font-semibold">
                      {modalImportarAtivos.resultado.erro}
                    </div>
                  )}

                  {modalImportarAtivos.resultado.errosLinhas.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/50 text-[11px] text-amber-200 space-y-1 max-h-28 overflow-y-auto">
                      <p className="font-bold">Avisos / Registros ignorados por inconsistência:</p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {modalImportarAtivos.resultado.errosLinhas.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {modalImportarAtivos.resultado.itensProcessados.length > 0 && (
                    <div className="border border-slate-800 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#0b0e17] text-slate-400 uppercase font-semibold border-b border-slate-800 sticky top-0">
                          <tr>
                            <th className="p-2.5">Ticker</th>
                            <th className="p-2.5">Ação</th>
                            <th className="p-2.5">Cotação</th>
                            <th className="p-2.5">LPA</th>
                            <th className="p-2.5">VPA</th>
                            <th className="p-2.5">DPA</th>
                            <th className="p-2.5">DY</th>
                            <th className="p-2.5">P/VP</th>
                            <th className="p-2.5">Campos Alterados</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {modalImportarAtivos.resultado.itensProcessados.map((item) => (
                            <tr key={item.ticker} className="hover:bg-slate-800/40">
                              <td className="p-2.5 font-bold text-white">{item.ticker}</td>
                              <td className="p-2.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    item.acao === 'ATUALIZADO'
                                      ? 'bg-blue-950 text-blue-300 border border-blue-700'
                                      : 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                                  }`}
                                >
                                  {item.acao}
                                </span>
                              </td>
                              <td className="p-2.5 text-slate-200">R$ {item.cotacao.toFixed(2)}</td>
                              <td className="p-2.5 text-slate-300">{item.lpa !== null ? `R$ ${item.lpa.toFixed(2)}` : '—'}</td>
                              <td className="p-2.5 text-slate-300">{item.vpa !== null ? `R$ ${item.vpa.toFixed(2)}` : '—'}</td>
                              <td className="p-2.5 text-slate-300">{item.dpa !== null ? `R$ ${item.dpa.toFixed(2)}` : '—'}</td>
                              <td className="p-2.5 text-emerald-400 font-semibold">
                                {item.dyCalculado !== null ? `${item.dyCalculado.toFixed(2)}%` : '—'}
                              </td>
                              <td className="p-2.5 text-blue-300 font-semibold">
                                {item.pvpCalculado !== null ? `${item.pvpCalculado.toFixed(2)}x` : '—'}
                              </td>
                              <td className="p-2.5 text-slate-400">{item.camposAtualizados.join(', ')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

                  {/* Resolução de DY Ambíguo */}
                  {modalImportarAtivos.resultado?.temConflitoDY && (
                    <div className="p-3.5 rounded-xl bg-amber-950/70 border border-amber-500/80 space-y-2 text-xs text-amber-200">
                      <div className="font-bold flex items-center gap-1.5 text-amber-100">
                        <span>⚠️</span>
                        <span>Ambiguidade de unidade identificada no Dividend Yield (valores como "0,085" sem %)</span>
                      </div>
                      <p className="text-[11px] text-amber-300">
                        Escolha como interpretar os valores de DY sem símbolo de percentual:
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleAtualizarOpcoesImportacao({ unidadeDY: 'PERCENTUAL' })}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                            opcoesImportacao.unidadeDY === 'PERCENTUAL'
                              ? 'bg-amber-500 text-black border-amber-400 font-bold'
                              : 'bg-amber-900/60 hover:bg-amber-800 text-amber-100 border-amber-600'
                          }`}
                        >
                          Considerar como % (ex: 0,085%)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAtualizarOpcoesImportacao({ unidadeDY: 'DECIMAL' })}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                            opcoesImportacao.unidadeDY === 'DECIMAL'
                              ? 'bg-amber-500 text-black border-amber-400 font-bold'
                              : 'bg-amber-900/60 hover:bg-amber-800 text-amber-100 border-amber-600'
                          }`}
                        >
                          Converter de decimal para % (ex: 0,085 = 8,50%)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Resolução de Data de Referência Ausente */}
                  {modalImportarAtivos.resultado?.temAlertaDataAusente && (
                    <div className="p-3.5 rounded-xl bg-blue-950/70 border border-blue-500/80 space-y-2 text-xs text-blue-200">
                      <div className="font-bold flex items-center gap-1.5 text-blue-100">
                        <span>📅</span>
                        <span>Cotação ou indicadores atualizados sem data de referência informada</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center pt-1">
                        <input
                          type="text"
                          placeholder="Informar data do lote (ex: 2025-03-31)"
                          value={opcoesImportacao.dataReferenciaPadrao || ''}
                          onChange={(e) => handleAtualizarOpcoesImportacao({ dataReferenciaPadrao: e.target.value })}
                          className="bg-slate-900 border border-blue-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-400 w-full sm:w-64"
                        />
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={!!opcoesImportacao.confirmarDataAusente}
                            onChange={(e) => handleAtualizarOpcoesImportacao({ confirmarDataAusente: e.target.checked })}
                            className="rounded bg-slate-900 border-slate-700 text-blue-500 focus:ring-0"
                          />
                          <span>Confirmar sem data de referência ("Não informada")</span>
                        </label>
                      </div>
                    </div>
                  )}

                  {(modalImportarAtivos.resultado?.temAlertaOrigemAusente || opcoesImportacao.confirmarOrigemAusente) && (
                    <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3 text-xs text-amber-200 space-y-2">
                      <div className="flex items-center gap-2 font-semibold text-amber-300">
                        <span>⚠️</span>
                        <span>Cotação ou indicadores atualizados sem origem informada</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center pt-1">
                        <input
                          type="text"
                          placeholder="Informar origem do lote (ex: B3 / RI)"
                          value={opcoesImportacao.origemPadrao || ''}
                          onChange={(e) => handleAtualizarOpcoesImportacao({ origemPadrao: e.target.value })}
                          className="bg-slate-900 border border-amber-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 w-full sm:w-64"
                        />
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={!!opcoesImportacao.confirmarOrigemAusente}
                            onChange={(e) => handleAtualizarOpcoesImportacao({ confirmarOrigemAusente: e.target.checked })}
                            className="rounded bg-slate-900 border-slate-700 text-amber-500 focus:ring-0"
                          />
                          <span>Confirmar sem origem ("Não informada")</span>
                        </label>
                      </div>
                    </div>
                  )}


            <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() =>
                  setModalImportarAtivos({
                    isOpen: false,
                    nomeArquivo: '',
                    conteudoTexto: '',
                    resultado: null
                  })
                }
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
              >
                Cancelar
              </button>

              {modalImportarAtivos.resultado?.podeConfirmarIntegral && (
                <button
                  type="button"
                  onClick={() => handleConfirmarImportacaoAtivos(false)}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30 transition cursor-pointer"
                >
                  Confirmar Importação Integral ({modalImportarAtivos.resultado.atualizados + modalImportarAtivos.resultado.novos} itens)
                </button>
              )}

              {modalImportarAtivos.resultado?.podeConfirmarParcial && !modalImportarAtivos.resultado?.podeConfirmarIntegral && (
                <button
                  type="button"
                  onClick={() => handleConfirmarImportacaoAtivos(true)}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-900/30 transition cursor-pointer"
                >
                  Confirmar Importação Parcial ({modalImportarAtivos.resultado.atualizados + modalImportarAtivos.resultado.novos} de {modalImportarAtivos.resultado.totalLidos} itens)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRÉVIA E CONFIRMAÇÃO DE RESTAURAÇÃO DE BACKUP */}
      {modalBackupPreview.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-md w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">Restauração de Backup</h3>

            {modalBackupPreview.erro ? (
              <div className="p-4 rounded-xl bg-rose-950/60 border border-rose-500 text-xs text-rose-300 space-y-2">
                <p className="font-bold">Backup Rejeitado:</p>
                <p>{modalBackupPreview.erro}</p>
                {modalBackupPreview.resultado && modalBackupPreview.resultado.ativosInvalidos.length > 0 && (
                  <div className="mt-2 text-[11px] text-rose-200">
                    <p className="font-semibold">Problemas detectados:</p>
                    <ul className="list-disc list-inside space-y-1 mt-1 max-h-32 overflow-y-auto">
                      {modalBackupPreview.resultado.ativosInvalidos.slice(0, 5).map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-[10px] text-slate-400 mt-2">
                  Os dados atuais foram preservados integralmente sem qualquer alteração.
                </p>
              </div>
            ) : modalBackupPreview.payload ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  O arquivo de backup foi inspecionado com sucesso. Verifique os dados validados antes de confirmar a restauração:
                </p>
                <div className="bg-[#0b0e17] p-4 rounded-xl border border-slate-800 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Versão:</span>
                    <strong className="text-white font-mono">{modalBackupPreview.payload.version}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Data de Exportação:</span>
                    <strong className="text-white">
                      {new Date(modalBackupPreview.payload.exportedAt).toLocaleString('pt-BR')}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Ativos Válidos:</span>
                    <strong className="text-blue-400">
                      {modalBackupPreview.payload.biblioteca.length} / {modalBackupPreview.resultado?.totalLidosBiblioteca ?? modalBackupPreview.payload.biblioteca.length}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Posições Válidas:</span>
                    <strong className="text-emerald-400">
                      {modalBackupPreview.payload.carteira.length} / {modalBackupPreview.resultado?.totalLidosCarteira ?? modalBackupPreview.payload.carteira.length}
                    </strong>
                  </div>
                </div>

                {/* Aviso explícito de registros rejeitados se houver */}
                {modalBackupPreview.resultado &&
                  (modalBackupPreview.resultado.ativosInvalidos.length > 0 ||
                    modalBackupPreview.resultado.posicoesInvalidas.length > 0) && (
                    <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-600/50 text-[11px] text-amber-300 space-y-1">
                      <p className="font-bold">Aviso: Registros descartados por inconsistência:</p>
                      <ul className="list-disc list-inside max-h-24 overflow-y-auto space-y-0.5">
                        {modalBackupPreview.resultado.ativosInvalidos.map((msg, i) => (
                          <li key={`a_${i}`}>{msg}</li>
                        ))}
                        {modalBackupPreview.resultado.posicoesInvalidas.map((msg, i) => (
                          <li key={`p_${i}`}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                <p className="text-[11px] text-amber-400 font-medium">
                  Atenção: A restauração substituirá os registros locais pelos dados deste backup.
                </p>
              </div>
            ) : null}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModalBackupPreview({ isOpen: false, payload: null, resultado: null })}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
              >
                {modalBackupPreview.erro ? 'Fechar' : 'Cancelar'}
              </button>
              {!modalBackupPreview.erro && modalBackupPreview.payload && (
                <button
                  type="button"
                  id="modal-restore-btn-exec"
                  onClick={confirmarRestauracaoBackup}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer shadow-lg shadow-rose-900/30"
                >
                  Confirmar e Substituir
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: VISUALIZAR E COPIAR CÓDIGO FONTE INTEGRAL */}
      {modalVerCodigo.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-4xl w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <span>Código Fonte Íntegro — Checkpoint CC01</span>
                  <span className="text-[10px] bg-blue-950 border border-blue-500 text-blue-400 px-2 py-0.5 rounded-full font-bold">
                    74 KB | ~1.480 Linhas
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Clique em "Copiar Tudo" ou selecione todo o texto abaixo com Ctrl+A para colar em qualquer editor.
                </p>
              </div>
              <button
                onClick={() => setModalVerCodigo({ isOpen: false, codigo: '', carregando: false })}
                className="text-slate-400 hover:text-white text-lg font-bold p-1"
              >
                ✕
              </button>
            </div>

            {modalVerCodigo.carregando ? (
              <div className="p-12 text-center text-sm text-slate-400 animate-pulse">
                Carregando arquivo integral...
              </div>
            ) : (
              <textarea
                readOnly
                value={modalVerCodigo.codigo}
                onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                className="w-full h-96 input-custom rounded-xl p-3 font-mono text-[11px] text-slate-300 resize-none bg-[#0b0e17] border border-slate-800 focus:border-blue-500"
              />
            )}

            <div className="flex justify-between items-center pt-2 border-t border-slate-800">
              <span className="text-xs text-slate-500">
                Arquivo: <strong className="text-slate-400">plataforma_b3_CC01.html</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalVerCodigo({ isOpen: false, codigo: '', carregando: false })}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleBaixarHTMLCC01}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white transition cursor-pointer flex items-center gap-1.5"
                >
                  <span>💾</span>
                  <span>Baixar Arquivo</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(modalVerCodigo.codigo);
                      addToast('Código integral copiado para a Área de Transferência!', 'sucesso');
                    } catch {
                      // Fallback
                      const el = document.querySelector('textarea');
                      if (el) {
                        el.select();
                        document.execCommand('copy');
                        addToast('Código selecionado e copiado!', 'sucesso');
                      }
                    }
                  }}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition cursor-pointer shadow-lg shadow-blue-900/30 flex items-center gap-1.5"
                >
                  <span>📋</span>
                  <span>Copiar Tudo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAÇÃO GENÉRICA (EXCLUSÕES) */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-md w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">{confirmModal.titulo}</h3>
            <p className="text-xs text-slate-300">{confirmModal.mensagem}</p>

            {confirmModal.detalhes && confirmModal.detalhes.length > 0 && (
              <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 space-y-1 text-xs text-slate-400">
                {confirmModal.detalhes.map((d, i) => (
                  <p key={i}>{d}</p>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition cursor-pointer shadow-lg shadow-rose-900/30"
              >
                {confirmModal.textoBotaoConfirmar || 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: IMPORTADOR DE BASES PÚBLICAS B3 + CVM (CC03.1) */}
      {modalBasesPublicas.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="card-bg max-w-6xl w-full p-6 rounded-2xl border border-slate-700 shadow-2xl space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-white">
                    🏛️ Importador de Bases Públicas Oficiais (B3 COTAHIST + CVM DFP / FII / FIAGRO)
                  </h3>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-950 border border-indigo-500 text-indigo-300">
                    Modo Homologação Offline-First
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Processe pacotes .ZIP, .CSV ou .TXT da B3 e da CVM com reconciliação por ISIN/CNPJ, normalização de escala monetária e prévia segura antes de atualizar a Biblioteca.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalBasesPublicas((prev) => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-1 flex-1">
              {/* Barra de Ações: Upload de Arquivos (.zip, .csv, .txt) + Homologação Amostra 5 Ativos Reais */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0b0e17] p-4 rounded-xl border border-slate-800">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 shadow-md shadow-blue-900/30">
                    <span>📦 Selecionar Arquivos B3 / CVM (.ZIP, .CSV, .TXT)</span>
                    <input
                      type="file"
                      multiple
                      accept=".zip,.csv,.txt"
                      onChange={handleSelecionarArquivosBasesPublicas}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleExecutarHomologacaoCC03}
                    disabled={modalBasesPublicas.carregando}
                    className="bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 border border-indigo-500/50"
                  >
                    <span>🧪 Executar Homologação Real (BBAS3, ITUB4, HGLG11, MXRF11, SNAG11)</span>
                  </button>
                  {modalBasesPublicas.arquivosCarregados.length > 0 && !modalBasesPublicas.carregando && (
                    <button
                      type="button"
                      onClick={handleReprocessarBasesPublicas}
                      className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-3.5 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-1.5 border border-slate-600"
                    >
                      <span>↻ Retomar / Reprocessar</span>
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  Suporta: <code className="text-blue-300">COTAHIST_D*.ZIP</code>,{' '}
                  <code className="text-blue-300">COTAHIST_A*.ZIP</code>,{' '}
                  <code className="text-emerald-300">dfp_cia_aberta_*.zip</code>,{' '}
                  <code className="text-amber-300">inf_mensal_fii_*.zip</code>,{' '}
                  <code className="text-purple-300">inf_mensal_fiagro_*.zip</code>
                  <span className="block mt-1 text-slate-500">Em caso de cancelamento, os arquivos selecionados ficam disponíveis para reiniciar a leitura do início. Nenhum resultado parcial é persistido.</span>
                </div>
              </div>

              {modalBasesPublicas.carregando && (
                <div className="p-5 bg-blue-950/30 rounded-xl border border-blue-800/60 space-y-3">
                  <div className="flex items-center justify-between text-xs text-blue-200 font-semibold">
                    <span>
                      {modalBasesPublicas.progresso
                        ? `[${modalBasesPublicas.progresso.indiceArquivoAtual}/${modalBasesPublicas.progresso.totalArquivos}] ${modalBasesPublicas.progresso.arquivoAtual} — ${modalBasesPublicas.progresso.linhasProcessadas.toLocaleString('pt-BR')} linhas (${modalBasesPublicas.progresso.percentualGeral.toFixed(0)}%)`
                        : 'Processando e reconciliando bases públicas B3 + CVM via streaming incremental...'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelarProcessamentoBasesPublicas}
                      className="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      ✕ Cancelar Leitura
                    </button>
                  </div>
                  <div className="w-full bg-slate-900 rounded-full h-2 overflow-hidden border border-slate-800">
                    <div
                      className="bg-blue-500 h-full transition-all duration-150"
                      style={{
                        width: `${modalBasesPublicas.progresso?.percentualGeral ?? 25}%`
                      }}
                    />
                  </div>
                </div>
              )}

              {modalBasesPublicas.previa && !modalBasesPublicas.carregando && (
                <div className="space-y-4">
                  {/* Cards de Resumo de Status */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800">
                      <span className="text-slate-400 block text-[11px]">Arquivos Analisados</span>
                      <strong className="text-white text-base">
                        {modalBasesPublicas.previa.arquivosAnalisados.length}
                      </strong>
                    </div>
                    <div className="bg-emerald-950/30 p-3 rounded-xl border border-emerald-700/50">
                      <span className="text-emerald-300 block text-[11px]">Aprovados</span>
                      <strong className="text-emerald-400 text-base">
                        {modalBasesPublicas.previa.resumoStatus.aprovados}
                      </strong>
                    </div>
                    <div className="bg-amber-950/30 p-3 rounded-xl border border-amber-700/50">
                      <span className="text-amber-300 block text-[11px]">Aprovados c/ Ressalvas</span>
                      <strong className="text-amber-400 text-base">
                        {modalBasesPublicas.previa.resumoStatus.aprovadosComRessalvas}
                      </strong>
                    </div>
                    <div className="bg-slate-900 p-3 rounded-xl border border-slate-700">
                      <span className="text-slate-300 block text-[11px]">Pendentes de Vínculo</span>
                      <strong className="text-blue-400 text-base">
                        {modalBasesPublicas.previa.resumoStatus.pendentesCorrespondencia}
                      </strong>
                    </div>
                    <div className="bg-rose-950/30 p-3 rounded-xl border border-rose-700/50">
                      <span className="text-rose-300 block text-[11px]">Rejeitados</span>
                      <strong className="text-rose-400 text-base">
                        {modalBasesPublicas.previa.resumoStatus.rejeitados}
                      </strong>
                    </div>
                  </div>

                  {/* Sub-abas da Prévia */}
                  <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-2">
                    {[
                      {
                        id: 'reconciliados',
                        label: `Ativos Reconciliados (${modalBasesPublicas.previa.itensReconciliados.length})`
                      },
                      {
                        id: 'arquivos',
                        label: `Arquivos & Fontes (${modalBasesPublicas.previa.arquivosAnalisados.length})`
                      },
                      {
                        id: 'pendentes',
                        label: `Pendentes de Correspondência (${modalBasesPublicas.previa.itensPendentesCorrespondencia.length})`
                      },
                      {
                        id: 'conflitos',
                        label: `Conflitos, Duplicidades & Campos Null (${
                          modalBasesPublicas.previa.conflitosEDuplicidades.length +
                          modalBasesPublicas.previa.camposAusentesRelatorio.length
                        })`
                      },
                      ...(modalBasesPublicas.relatorioHomologacao
                        ? [
                            {
                              id: 'homologacao',
                              label: `Relatório de Homologação (${modalBasesPublicas.relatorioHomologacao.ativosHomologados.length} Ativos)`
                            }
                          ]
                        : [])
                    ].map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() =>
                          setModalBasesPublicas((prev) => ({
                            ...prev,
                            abaDetalhe: sub.id as any
                          }))
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                          modalBasesPublicas.abaDetalhe === sub.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>

                  {/* SUB-ABA: ATIVOS RECONCILIADOS */}
                  {modalBasesPublicas.abaDetalhe === 'reconciliados' && (
                    <div className="border border-slate-800 rounded-xl overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#0b0e17] text-slate-400 uppercase border-b border-slate-800">
                          <tr>
                            <th className="p-2.5">Ticker</th>
                            <th className="p-2.5">Classe</th>
                            <th className="p-2.5">ISIN / CNPJ</th>
                            <th className="p-2.5">Critério</th>
                            <th className="p-2.5">Cotação B3</th>
                            <th className="p-2.5">VPA (CVM)</th>
                            <th className="p-2.5">LPA (CVM)</th>
                            <th className="p-2.5">DY Mensal</th>
                            <th className="p-2.5">P/VP</th>
                            <th className="p-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {modalBasesPublicas.previa.itensReconciliados.map((item) => (
                            <tr key={item.id} className="hover:bg-slate-800/40">
                              <td className="p-2.5 font-bold text-white">
                                <div>{item.ticker}</div>
                                <div className="text-[10px] text-slate-400 font-normal">
                                  {item.nomeOrigem}
                                </div>
                              </td>
                              <td className="p-2.5">{item.classe}</td>
                              <td className="p-2.5 text-[11px] text-slate-300">
                                <div>ISIN: {item.isin || 'N/D'}</div>
                                <div>CNPJ: {item.cnpj || 'N/D'}</div>
                              </td>
                              <td className="p-2.5 text-[11px] text-blue-300 font-semibold">
                                {item.criterioReconciliacao}
                              </td>
                              <td className="p-2.5">
                                {item.cotacaoNormalizada?.valorNormalizado !== null &&
                                item.cotacaoNormalizada?.valorNormalizado !== undefined ? (
                                  <div>
                                    <strong className="text-white">
                                      R$ {item.cotacaoNormalizada.valorNormalizado.toFixed(2)}
                                    </strong>
                                    <span className="block text-[10px] text-slate-400">
                                      {item.dataReferenciaCotacao}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-500">Preservada</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {item.vpaNormalizado?.valorNormalizado !== null &&
                                item.vpaNormalizado?.valorNormalizado !== undefined ? (
                                  <div>
                                    <strong className="text-emerald-300">
                                      R$ {item.vpaNormalizado.valorNormalizado.toFixed(4)}
                                    </strong>
                                    <span className="block text-[10px] text-slate-400">
                                      {item.dataReferenciaContabil}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-amber-400 text-[11px]">null (Ausente)</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {item.lpaNormalizado?.valorNormalizado !== null &&
                                item.lpaNormalizado?.valorNormalizado !== undefined ? (
                                  <div>
                                    <strong className="text-emerald-300">
                                      R$ {item.lpaNormalizado.valorNormalizado.toFixed(4)}
                                    </strong>
                                    <span className="block text-[10px] text-slate-400">
                                      {item.dataReferenciaContabil}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-500 text-[11px]">null</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {item.dyMensalNormalizado?.valorNormalizado !== null &&
                                item.dyMensalNormalizado?.valorNormalizado !== undefined ? (
                                  <span className="text-emerald-400 font-semibold">
                                    {item.dyMensalNormalizado.valorNormalizado.toFixed(2)}% a.m.
                                  </span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {item.pvpCalculado?.valorNormalizado !== null &&
                                item.pvpCalculado?.valorNormalizado !== undefined ? (
                                  <span className="text-blue-300 font-bold">
                                    {item.pvpCalculado.valorNormalizado.toFixed(2)}x
                                  </span>
                                ) : (
                                  <span className="text-slate-500">DADO_INSUFICIENTE</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    item.status === 'APROVADO'
                                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                                      : 'bg-amber-950 text-amber-300 border border-amber-600'
                                  }`}
                                >
                                  {item.status === 'APROVADO'
                                    ? 'Aprovado'
                                    : 'Aprovado com ressalvas'}
                                </span>
                                {item.ressalvas.length > 0 && (
                                  <ul className="mt-1 text-[10px] text-amber-300/90 list-disc list-inside">
                                    {item.ressalvas.slice(0, 2).map((r, idx) => (
                                      <li key={idx}>{r}</li>
                                    ))}
                                  </ul>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* SUB-ABA: ARQUIVOS ANALISADOS */}
                  {modalBasesPublicas.abaDetalhe === 'arquivos' && (
                    <div className="space-y-2 text-xs">
                      {modalBasesPublicas.previa.arquivosAnalisados.map((arq, idx) => (
                        <div
                          key={idx}
                          className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 flex flex-col sm:flex-row justify-between gap-2"
                        >
                          <div className="space-y-1">
                            <div>
                              <strong className="text-white">{arq.nomeArquivo}</strong>
                              {arq.nomeInternoExtraido && (
                                <span className="text-slate-400 ml-2">
                                  (extraído: {arq.nomeInternoExtraido})
                                </span>
                              )}
                              {arq.duplicadoDetectado && (
                                <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-600">
                                  Duplicado Detectado
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Fonte identificada:{' '}
                              <strong className="text-indigo-300">{arq.tipoFonte}</strong> |
                              Registros válidos: <strong>{arq.quantidadeRegistros}</strong> | Datas:{' '}
                              {arq.datasReferenciaEncontradas.join(', ') || 'N/D'}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              Compactado: {arq.tamanhoComprimidoBytes ?? arq.tamanhoBytes} B |
                              Descompactado est.: {arq.tamanhoDescompactadoEstimadoBytes ?? arq.tamanhoBytes} B |
                              Codificação: {arq.codificacaoDetectada || 'UTF-8'} | SHA-256:{' '}
                              {arq.hashSha256 ? `${arq.hashSha256.slice(0, 16)}...` : 'N/D'}
                            </div>
                          </div>
                          <div>
                            <span
                              className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                                arq.reconhecido && arq.erros.length === 0
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                                  : 'bg-rose-950 text-rose-300 border border-rose-600'
                              }`}
                            >
                              {arq.reconhecido ? 'Reconhecido' : 'Não Reconhecido'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* SUB-ABA: PENDENTES DE CORRESPONDÊNCIA */}
                  {modalBasesPublicas.abaDetalhe === 'pendentes' && (
                    <div className="space-y-2 text-xs">
                      {modalBasesPublicas.previa.itensPendentesCorrespondencia.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 bg-[#0b0e17] rounded-xl border border-slate-800">
                          Nenhum registro pendente de correspondência.
                        </div>
                      ) : (
                        modalBasesPublicas.previa.itensPendentesCorrespondencia.map((p) => (
                          <div
                            key={p.id}
                            className="bg-[#0b0e17] p-3 rounded-xl border border-slate-800 flex justify-between items-center"
                          >
                            <div>
                              <strong className="text-amber-300">{p.nomeOrigem}</strong>
                              <div className="text-[11px] text-slate-400">
                                Identificador: {p.identificadorOrigem} | CNPJ: {p.cnpj || 'N/D'} |
                                ISIN: {p.isin || 'N/D'}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {p.ressalvas.join(' ')}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-600">
                              Pendente de correspondência
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* SUB-ABA: CONFLITOS, DUPLICIDADES & CAMPOS NULL */}
                  {modalBasesPublicas.abaDetalhe === 'conflitos' && (
                    <div className="space-y-3 text-xs">
                      <div className="bg-[#0b0e17] p-3.5 rounded-xl border border-slate-800">
                        <h4 className="font-bold text-amber-400 mb-2">
                          Conflitos e Duplicidades Detectados ({modalBasesPublicas.previa.conflitosEDuplicidades.length})
                        </h4>
                        {modalBasesPublicas.previa.conflitosEDuplicidades.length === 0 ? (
                          <p className="text-slate-400">Nenhum conflito ou duplicidade detectado.</p>
                        ) : (
                          <ul className="list-disc list-inside space-y-1 text-amber-200">
                            {modalBasesPublicas.previa.conflitosEDuplicidades.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="bg-[#0b0e17] p-3.5 rounded-xl border border-slate-800">
                        <h4 className="font-bold text-blue-400 mb-2">
                          Campos Ausentes Preservados como null (Sem Conversão para Zero)
                        </h4>
                        <div className="space-y-1.5">
                          {modalBasesPublicas.previa.camposAusentesRelatorio.map((rel, i) => (
                            <div key={i} className="text-slate-300">
                              <strong className="text-white">{rel.ticker}:</strong>{' '}
                              <code className="text-amber-300">{rel.camposNull.join(', ')}</code>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* SUB-ABA: RELATÓRIO DE HOMOLOGAÇÃO DOS 5 ATIVOS REAIS */}
                  {modalBasesPublicas.abaDetalhe === 'homologacao' &&
                    modalBasesPublicas.relatorioHomologacao && (
                      <div className="space-y-3 text-xs">
                        <div className="bg-indigo-950/30 p-3.5 rounded-xl border border-indigo-500/40 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <strong className="text-indigo-200 block">
                              Relatório Oficial Único de Homologação ({modalBasesPublicas.relatorioHomologacao.versao})
                            </strong>
                            <span className="text-[11px] text-slate-300 block">
                              Execução ID:{' '}
                              <code className="text-indigo-300">
                                {modalBasesPublicas.relatorioHomologacao.execucaoId}
                              </code>{' '}
                              | Data/Hora Real:{' '}
                              <code className="text-indigo-300">
                                {modalBasesPublicas.relatorioHomologacao.dataExecucao}
                              </code>
                            </span>
                            <span className="text-[11px] text-slate-300 block">
                              Biblioteca preservada inalterada durante a prévia:{' '}
                              <strong className="text-emerald-400">
                                {modalBasesPublicas.relatorioHomologacao
                                  .bibliotecaInalteradaAntesConfirmacao
                                  ? 'SIM (100% Íntegra)'
                                  : 'NÃO'}
                              </strong>{' '}
                              | Paridade Diário vs Anual (30/10/2026):{' '}
                              <strong className="text-emerald-400">
                                {modalBasesPublicas.relatorioHomologacao
                                  .conferenciaCotahistDiarioVsAnual?.paridadeConfirmada
                                  ? '100% IDÊNTICO'
                                  : 'DIVERGENTE'}
                              </strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleBaixarRelatorioHomologacaoJSON}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer"
                          >
                            ⬇️ Exportar Relatório JSON Oficial
                          </button>
                        </div>

                        {modalBasesPublicas.relatorioHomologacao.ativosHomologados.map((at) => (
                          <div
                            key={at.ticker}
                            className="bg-[#0b0e17] p-4 rounded-xl border border-slate-800 space-y-2"
                          >
                            <div className="flex flex-wrap justify-between items-center border-b border-slate-800 pb-2">
                              <div>
                                <span className="text-sm font-bold text-white">{at.ticker}</span>
                                <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-blue-300">
                                  {at.classe}
                                </span>
                                <span className="ml-2 text-[11px] text-slate-400">
                                  Fontes: {at.fonteUtilizada} | Critério: {at.criterioReconciliacao}
                                </span>
                              </div>
                              <span className="text-[11px] text-emerald-400 font-bold">
                                Data Cotação: {at.dataReferenciaCotacao} | Data Contábil:{' '}
                                {at.dataReferenciaContabil}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                              <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                                <strong className="text-slate-200 block mb-1">
                                  Valores Extraídos e Normalizados:
                                </strong>
                                {Object.entries(at.valoresNormalizados).map(([k, v]) => (
                                  <div key={k} className="text-slate-300">
                                    <span className="text-slate-400">{k}:</span>{' '}
                                    <strong>
                                      {v.valorNormalizado !== null
                                        ? `${v.valorNormalizado} (${v.unidadeNormalizada})`
                                        : 'null'}
                                    </strong>{' '}
                                    <span className="text-[10px] text-slate-500">
                                      [orig: {String(v.valorOriginal ?? 'null')}]
                                    </span>
                                  </div>
                                ))}
                              </div>

                              <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                                <strong className="text-slate-200 block mb-1">
                                  Indicadores Calculados na Ficha:
                                </strong>
                                {Object.entries(at.indicadoresCalculados).map(([nomeInd, info]) => (
                                  <div key={nomeInd} className="text-slate-300">
                                    <span className="text-slate-400">{nomeInd}:</span>{' '}
                                    <strong
                                      className={
                                        info.situacao === 'CALCULADO'
                                          ? 'text-emerald-300'
                                          : 'text-amber-300'
                                      }
                                    >
                                      {info.resultadoFormatado} ({info.situacao})
                                    </strong>
                                  </div>
                                ))}
                              </div>

                              <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                                <strong className="text-slate-200 block mb-1">
                                  Campos Ausentes (null) e Ressalvas:
                                </strong>
                                <div className="text-amber-300 mb-1">
                                  Campos null: {at.camposAusentesNull.join(', ') || 'Nenhum'}
                                </div>
                                {at.observacoesAuditoria.map((obs, idx) => (
                                  <div key={idx} className="text-slate-400 text-[10px]">
                                    • {obs}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              )}
            </div>

            {modalBasesPublicas.previa?.payloadCompativelPersistencia && (
              modalBasesPublicas.previa.payloadCompativelPersistencia.rejeitados > 0 ||
              (modalBasesPublicas.previa.payloadCompativelPersistencia.conflitos || 0) > 0 ||
              (modalBasesPublicas.previa.payloadCompativelPersistencia.duplicidades || []).some((item) => item.conflito)
            ) && (
              <div className="p-3 rounded-xl border border-amber-600/60 bg-amber-950/30 text-xs text-amber-200" role="alert">
                <strong className="block mb-1">Confirmação parcial necessária</strong>
                Existem registros rejeitados ou conflitantes. A gravação integral está bloqueada; ao confirmar, somente os registros aprovados serão persistidos. Uma confirmação adicional será solicitada.
              </div>
            )}

            <div className="flex justify-between items-center pt-3 border-t border-slate-800">
              <span className="text-[11px] text-slate-400">
                A Biblioteca e as Fichas Financeiras permanecem intocadas até que você clique em Confirmar Importação.
              </span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setModalBasesPublicas((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!modalBasesPublicas.previa?.podeConfirmarImportacao}
                  onClick={handleConfirmarImportacaoBasesPublicas}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition cursor-pointer shadow-lg shadow-emerald-900/30"
                >
                  {modalBasesPublicas.previa?.payloadCompativelPersistencia && (
                    modalBasesPublicas.previa.payloadCompativelPersistencia.rejeitados > 0 ||
                    (modalBasesPublicas.previa.payloadCompativelPersistencia.conflitos || 0) > 0 ||
                    (modalBasesPublicas.previa.payloadCompativelPersistencia.duplicidades || []).some((item) => item.conflito)
                  ) ? 'Confirmar Importação Parcial' : 'Confirmar e Atualizar Fichas Reconciliadas'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
