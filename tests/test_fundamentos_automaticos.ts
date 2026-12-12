/**
 * Regressão 12/12/2026 — "Atualizar fundamentos" processava 965 ativos
 * reconciliados mas a prévia nunca aparecia e nada era gravado.
 *
 * Causa raiz: o fluxo automático parte da Biblioteca (modal fechado) e
 * chamava o processamento da importação manual, que pressupunha o modal já
 * aberto; `isOpen` nunca virava true. Além disso, o cabeçalho afirmava as
 * competências antes de qualquer gravação e as associações manuais
 * persistidas eram ignoradas (modal nunca semeado).
 *
 * Este teste reproduz o fluxo automático de ponta a ponta com fixtures:
 * modal fechado → iniciar (abre) → gerarPrevia → concluir (prévia visível)
 * → competências ainda não afirmadas → confirmar → grava e só então o
 * rótulo de competências pode ser exibido.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  ServiceImportacaoBasesPublicas,
  gerarPacotesZipHomologacaoCC03,
  gerarRelatorioHomologacaoCC03,
  type VinculoIdentidadeAtivo
} from '../src/services/importacaoBasesPublicas';
import { ServicePersistence } from '../src/services/storage';
import {
  ESTADO_INICIAL_MODAL_BASES,
  iniciarProcessamentoBases,
  concluirProcessamentoBases,
  interromperProcessamentoBases,
  falharProcessamentoBases,
  rotuloCompetenciasAposConfirmacao
} from '../src/services/modalBasesPublicas';

if (typeof (globalThis as any).window === 'undefined') {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach((k) => delete store[k]); }
  };
  (globalThis as any).window = {
    localStorage: (globalThis as any).localStorage,
    addEventListener: () => {}
  };
}

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}

async function main() {
  // --- Transições puras do modal ---
  const vinculoManual: VinculoIdentidadeAtivo = {
    ticker: 'BBAS3',
    classe: 'AÇÃO',
    cnpj: '00.000.000/0001-91',
    origemVinculo: 'ASSOCIACAO_MANUAL'
  };
  const entradas = gerarPacotesZipHomologacaoCC03().filter((e) =>
    /dfp_cia_aberta|inf_mensal_fii|inf_mensal_fiagro/.test(e.nomeArquivo)
  );
  assert(entradas.length === 3, 'FA1', 'fixture automática tem DFP + informe FII + informe FIAGRO (3 arquivos, como ao vivo)');

  // Estado de partida idêntico ao clique na Biblioteca: modal fechado.
  let modal = { ...ESTADO_INICIAL_MODAL_BASES };
  assert(modal.isOpen === false && modal.previa === null, 'FA2', 'partida: modal fechado, sem prévia');

  modal = iniciarProcessamentoBases(modal, entradas, [vinculoManual]);
  assert(
    modal.isOpen === true && modal.carregando === true && modal.arquivosCarregados.length === 3,
    'FA3',
    'iniciar o fluxo automático ABRE o modal em carregamento (bug: ficava fechado)'
  );
  assert(
    modal.vinculosManuais.length === 1 && modal.vinculosManuais[0].ticker === 'BBAS3',
    'FA4',
    'associações manuais vigentes são semeadas no modal (bug: eram ignoradas)'
  );

  // --- Pipeline real de prévia (mesmo da importação manual) ---
  ServicePersistence.limparTodasChaves();
  const estadoAntes = ServicePersistence.carregarEstado();
  const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
    arquivos: entradas,
    bibliotecaAtual: estadoAntes.biblioteca,
    fichasAtuais: estadoAntes.fichasFinanceiras,
    vinculosManuais: modal.vinculosManuais,
    modoHomologacao: true
  });
  const relatorio = gerarRelatorioHomologacaoCC03(previa, estadoAntes.biblioteca, estadoAntes.biblioteca);
  modal = concluirProcessamentoBases(modal, entradas, previa, relatorio, 'reconciliados');
  assert(
    modal.isOpen === true && modal.carregando === false && modal.previa === previa &&
      previa.itensReconciliados.length > 0 && previa.podeConfirmarImportacao,
    'FA5',
    `prévia concluída VISÍVEL no modal aberto (${previa.itensReconciliados.length} reconciliados, confirmável)`
  );
  assert(
    JSON.stringify(ServicePersistence.carregarEstado().biblioteca) ===
      JSON.stringify(estadoAntes.biblioteca),
    'FA6',
    'antes de confirmar, a Biblioteca permanece inalterada'
  );

  // --- Honestidade do rótulo de competências ---
  const competenciasPendentes = 'DFP 2025 · Informe FII 2026 · Informe FIAGRO 11/2026';
  assert(
    rotuloCompetenciasAposConfirmacao(competenciasPendentes, false) === null,
    'FA7',
    'sem confirmação/gravação, o cabeçalho NÃO afirma as competências'
  );

  // --- Confirmação grava de verdade ---
  const res = ServiceImportacaoBasesPublicas.confirmarImportacaoPrevia(previa, {
    permitirParcial: true
  });
  const estadoDepois = ServicePersistence.carregarEstado();
  const bbas = estadoDepois.biblioteca.find((a) => a.ticker === 'BBAS3');
  const hglg = estadoDepois.biblioteca.find((a) => a.ticker === 'HGLG11');
  const fichaBbas = estadoDepois.fichasFinanceiras?.['BBAS3'];
  assert(
    res.success === true && (res.totalGravados || 0) > 0 &&
      !!bbas && bbas.lpa !== null &&
      !!hglg && hglg.vpa !== null &&
      !!fichaBbas?.dadosAcao?.patrimonioLiquido,
    'FA8',
    `confirmar grava fundamentos (BBAS3 LPA=${bbas?.lpa}, HGLG11 VPA=${hglg?.vpa}, ficha BBAS3 com PL)`
  );
  assert(
    rotuloCompetenciasAposConfirmacao(competenciasPendentes, res.success) === competenciasPendentes,
    'FA9',
    'após a gravação efetiva, o rótulo de competências pode ser exibido'
  );

  // --- Interrupção/falha também não escondem o modal ---
  const interrompido = interromperProcessamentoBases({ ...ESTADO_INICIAL_MODAL_BASES }, null);
  const falho = falharProcessamentoBases({ ...ESTADO_INICIAL_MODAL_BASES });
  assert(
    interrompido.isOpen && !interrompido.carregando && falho.isOpen && !falho.carregando,
    'FA10',
    'cancelamento e falha mantêm o modal aberto com o estado, sem gravar nada'
  );

  // --- Fiação no App: o handler automático usa as transições e não afirma
  // competências antes da confirmação ---
  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  const trechoAuto = app.slice(
    app.indexOf('const handleAtualizarFundamentos'),
    app.indexOf('const solicitarRemocaoAtivoBiblioteca')
  );
  assert(
    trechoAuto.includes('competenciasFundamentosPendentesRef.current = rotulo') &&
      !trechoAuto.includes('setUltimaFundamentos') &&
      !trechoAuto.includes('b3_fundamentos_confirmados'),
    'FA11',
    'handler automático guarda competências como pendentes, sem exibir/gravar o rótulo'
  );
  const trechoFluxo = app.slice(
    app.indexOf('const executarFluxoStreamingBasesPublicas'),
    app.indexOf('const handleSelecionarArquivosBasesPublicas')
  );
  assert(
    trechoFluxo.includes('iniciarProcessamentoBases') &&
      trechoFluxo.includes('concluirProcessamentoBases') &&
      trechoFluxo.includes('vinculosOverride ?? vinculosManuais'),
    'FA12',
    'fluxo de processamento abre o modal e usa as associações manuais vigentes'
  );
  const trechoConfirmar = app.slice(
    app.indexOf('const handleConfirmarImportacaoBasesPublicas'),
    app.indexOf('const handleBaixarModeloCSVAtivos')
  );
  assert(
    trechoConfirmar.includes('rotuloCompetenciasAposConfirmacao') &&
      trechoConfirmar.indexOf('confirmarImportacaoPrevia') <
        trechoConfirmar.indexOf('setUltimaFundamentos'),
    'FA13',
    'rótulo de competências só é aplicado depois da confirmação da prévia'
  );

  console.log(`\nFundamentos automáticos: ${ok}/${ok + falhas} aprovados.`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
