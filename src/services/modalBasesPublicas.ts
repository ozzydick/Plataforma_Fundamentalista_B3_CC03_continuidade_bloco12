/**
 * Transições de estado do modal de prévia das bases públicas (B3 + CVM).
 *
 * Correção 12/12/2026: o fluxo automático "Atualizar fundamentos" parte da
 * Biblioteca, com o modal FECHADO, e chamava o mesmo processamento da
 * importação manual — que pressupõe o modal já aberto. A prévia era gerada
 * (965 ativos reconciliados) mas `isOpen` nunca virava `true`, então nada
 * aparecia na tela e nada era gravado. Estas funções puras concentram as
 * transições para o comportamento ser testável sem montar a UI:
 * iniciar/concluir o processamento SEMPRE abre o modal com a prévia.
 */
import type {
  PreviaImportacaoBasesPublicas,
  ProgressoImportacaoBasePublica,
  RelatorioHomologacaoCC03,
  VinculoIdentidadeAtivo
} from './importacaoBasesPublicas/types';
import type { EntradaArquivoImportacaoPublica } from './importacaoBasesPublicas/validadorBases';

export type AbaDetalheBasesPublicas =
  | 'reconciliados'
  | 'arquivos'
  | 'pendentes'
  | 'conflitos'
  | 'homologacao'
  | 'associacoes';

export interface EstadoModalBasesPublicas {
  isOpen: boolean;
  carregando: boolean;
  progresso: ProgressoImportacaoBasePublica | null;
  arquivosCarregados: EntradaArquivoImportacaoPublica[];
  vinculosManuais: VinculoIdentidadeAtivo[];
  previa: PreviaImportacaoBasesPublicas | null;
  relatorioHomologacao: RelatorioHomologacaoCC03 | null;
  abaDetalhe: AbaDetalheBasesPublicas;
}

export const ESTADO_INICIAL_MODAL_BASES: EstadoModalBasesPublicas = {
  isOpen: false,
  carregando: false,
  progresso: null,
  arquivosCarregados: [],
  vinculosManuais: [],
  previa: null,
  relatorioHomologacao: null,
  abaDetalhe: 'reconciliados'
};

/**
 * Início do processamento (manual ou automático): abre o modal já com o
 * estado de carregamento, mesmo quando chamado de fora dele (Biblioteca).
 * As associações manuais vigentes são semeadas no modal — sem isso, o fluxo
 * automático reconciliava ignorando os vínculos manuais persistidos.
 */
export function iniciarProcessamentoBases(
  prev: EstadoModalBasesPublicas,
  entradas: EntradaArquivoImportacaoPublica[],
  vinculosManuaisVigentes: VinculoIdentidadeAtivo[]
): EstadoModalBasesPublicas {
  return {
    ...prev,
    isOpen: true,
    carregando: true,
    progresso: null,
    arquivosCarregados: entradas,
    vinculosManuais: [...vinculosManuaisVigentes],
    previa: null,
    relatorioHomologacao: null
  };
}

/**
 * Fim do processamento com prévia pronta: modal ABERTO exibindo a prévia
 * para conferência e confirmação — nunca uma prévia invisível.
 */
export function concluirProcessamentoBases(
  prev: EstadoModalBasesPublicas,
  entradas: EntradaArquivoImportacaoPublica[],
  previa: PreviaImportacaoBasesPublicas,
  relatorio: RelatorioHomologacaoCC03 | null,
  abaInicial: AbaDetalheBasesPublicas
): EstadoModalBasesPublicas {
  return {
    ...prev,
    isOpen: true,
    carregando: false,
    progresso: null,
    arquivosCarregados: entradas,
    previa,
    relatorioHomologacao: relatorio,
    abaDetalhe: abaInicial
  };
}

/** Prévia cancelada/interrompida: modal aberto mostrando o estado, sem gravar. */
export function interromperProcessamentoBases(
  prev: EstadoModalBasesPublicas,
  previa: PreviaImportacaoBasesPublicas | null
): EstadoModalBasesPublicas {
  return {
    ...prev,
    isOpen: true,
    carregando: false,
    progresso: null,
    previa
  };
}

/** Falha no processamento: modal aberto com o erro via toast, dados intactos. */
export function falharProcessamentoBases(
  prev: EstadoModalBasesPublicas
): EstadoModalBasesPublicas {
  return { ...prev, isOpen: true, carregando: false, progresso: null };
}

/**
 * Rótulo de competências dos fundamentos automáticos: só pode ser afirmado
 * no cabeçalho DEPOIS da confirmação/gravação efetiva da prévia. Antes
 * disso é apenas uma competência pendente (baixada, não aplicada).
 */
export function rotuloCompetenciasAposConfirmacao(
  competenciasPendentes: string | null,
  gravacaoConfirmada: boolean
): string | null {
  if (!gravacaoConfirmada) return null;
  const rotulo = (competenciasPendentes || '').trim();
  return rotulo ? rotulo : null;
}
