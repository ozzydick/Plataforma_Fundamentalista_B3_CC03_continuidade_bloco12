/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Associações manuais de pendências de reconciliação (tela de associação manual).
 *
 * Regras (Seção 9 — nunca vincular por semelhança de nome):
 *  - A associação é sempre uma escolha EXPLÍCITA do usuário, um registro por
 *    vez, com confirmação na tela. Nada aqui vincula automaticamente.
 *  - Um registro pendente só pode ter UMA associação manual ativa. Criar outra
 *    para o mesmo registro exige confirmação explícita e SUBSTITUI a anterior
 *    (nunca há duas ativas para o mesmo registro).
 *  - O vínculo criado usa origem `ASSOCIACAO_MANUAL` (o critério de
 *    reconciliação correspondente é `ASSOCIACAO_MANUAL_USUARIO`) e carrega a
 *    data da escolha e o registro de origem, para auditoria.
 *  - Se o registro já possui associação manual, se o ativo de destino já
 *    possui associação manual de outro registro, ou se o ISIN/CNPJ do registro
 *    já aponta no catálogo para outro ticker, a criação exige confirmação
 *    explícita — nunca substitui em silêncio.
 *  - NÃO é conflito o ISIN/CNPJ do ativo de destino ser diferente do registro:
 *    se fossem iguais, o registro teria reconciliado sozinho e não estaria
 *    pendente. Avisar nesse caso seria um falso alarme em praticamente todo
 *    vínculo legítimo (descoberto pelos testes AM1/AM3).
 *
 * Funções puras (sem acesso a armazenamento): a persistência é feita pela
 * camada de storage (estado unificado, mesma chave/versionamento do resto
 * dos dados locais).
 */

import type { AtivoFundamentalista, ClasseAtivo } from '../types';
import type {
  ItemPreviaImportacaoBasePublica,
  VinculoIdentidadeAtivo
} from './importacaoBasesPublicas/types';
import { VINCULOS_IDENTIDADE_OFICIAIS } from './importacaoBasesPublicas/reconciliador';
import { normalizarCnpj, normalizarIsin } from './importacaoBasesPublicas/normalizador';

const CLASSES_VALIDAS: ClasseAtivo[] = ['AÇÃO', 'FII', 'FIAGRO'];

/**
 * Valida um vínculo manual carregado do armazenamento. Entradas inválidas
 * são descartadas na leitura (nunca quebram o carregamento do estado).
 */
export function validarVinculoManual(raw: unknown): {
  valido: boolean;
  vinculo?: VinculoIdentidadeAtivo;
  motivo?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valido: false, motivo: 'Associação manual inválida: não é um objeto.' };
  }
  const v = raw as Record<string, unknown>;
  const ticker = typeof v.ticker === 'string' ? v.ticker.toUpperCase().trim() : '';
  if (!ticker) {
    return { valido: false, motivo: 'Associação manual sem ticker de destino.' };
  }
  if (typeof v.classe !== 'string' || !(CLASSES_VALIDAS as string[]).includes(v.classe)) {
    return { valido: false, motivo: `Associação manual de "${ticker}" com classe inválida.` };
  }
  if (v.origemVinculo !== 'ASSOCIACAO_MANUAL') {
    return { valido: false, motivo: `Associação manual de "${ticker}" sem origem de associação manual.` };
  }
  if (v.isin !== undefined && v.isin !== null) {
    const isinNorm = normalizarIsin(v.isin);
    if (!isinNorm.valido || !isinNorm.isin) {
      return { valido: false, motivo: `Associação manual de "${ticker}" com ISIN inválido.` };
    }
  }
  if (v.cnpj !== undefined && v.cnpj !== null) {
    const cnpjNorm = normalizarCnpj(v.cnpj);
    if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) {
      return { valido: false, motivo: `Associação manual de "${ticker}" com CNPJ inválido.` };
    }
  }
  if (v.criadoEm !== undefined && v.criadoEm !== null) {
    if (typeof v.criadoEm !== 'string' || Number.isNaN(Date.parse(v.criadoEm))) {
      return { valido: false, motivo: `Associação manual de "${ticker}" com data de criação inválida.` };
    }
  }

  const vinculo: VinculoIdentidadeAtivo = {
    ticker,
    classe: v.classe as ClasseAtivo,
    origemVinculo: 'ASSOCIACAO_MANUAL'
  };
  if (typeof v.isin === 'string' && v.isin.trim() !== '') vinculo.isin = v.isin.trim().toUpperCase();
  if (typeof v.cnpj === 'string' && v.cnpj.trim() !== '') {
    const cnpjNorm = normalizarCnpj(v.cnpj);
    if (cnpjNorm.cnpjFormatado) vinculo.cnpj = cnpjNorm.cnpjFormatado;
  }
  if (typeof v.cdCvm === 'string' && v.cdCvm.trim() !== '') vinculo.cdCvm = v.cdCvm.trim();
  if (typeof v.especificacaoEsperada === 'string' && v.especificacaoEsperada.trim() !== '') {
    vinculo.especificacaoEsperada = v.especificacaoEsperada as VinculoIdentidadeAtivo['especificacaoEsperada'];
  }
  if (typeof v.nomeClasseFiagroEsperado === 'string' && v.nomeClasseFiagroEsperado.trim() !== '') {
    vinculo.nomeClasseFiagroEsperado = v.nomeClasseFiagroEsperado;
  }
  if (typeof v.criadoEm === 'string') vinculo.criadoEm = v.criadoEm;
  if (typeof v.idPendenciaOrigem === 'string') vinculo.idPendenciaOrigem = v.idPendenciaOrigem;
  if (typeof v.identificadorOrigemVinculado === 'string') {
    vinculo.identificadorOrigemVinculado = v.identificadorOrigemVinculado;
  }
  return { valido: true, vinculo };
}

export interface ResultadoCriacaoAssociacao {
  ok: boolean;
  /** Vínculo pronto para aplicar (só quando ok === true). */
  vinculo?: VinculoIdentidadeAtivo;
  /** A criação exige confirmação explícita do usuário antes de aplicar. */
  precisaConfirmacao: boolean;
  /** Avisos a exibir na confirmação (vazio quando não há conflito). */
  avisos: string[];
  /** Erro que impede a criação (ex.: ativo de destino inexistente). */
  erro?: string;
}

/**
 * Monta o vínculo manual para um item pendente e um ativo de destino da
 * biblioteca, detectando os casos que exigem confirmação explícita.
 *
 * Quando `confirmarSubstituicao` é false e há conflito, retorna
 * precisaConfirmacao=true SEM criar nada. Quando true, o vínculo é devolvido
 * pronto para aplicar (o chamador substitui a associação anterior, se houver).
 */
export function criarAssociacaoManual(args: {
  pendencia: ItemPreviaImportacaoBasePublica;
  tickerDestino: string;
  biblioteca: AtivoFundamentalista[];
  vinculosExistentes: VinculoIdentidadeAtivo[];
  confirmarSubstituicao?: boolean;
  dataReferencia?: string;
}): ResultadoCriacaoAssociacao {
  const { pendencia, biblioteca, vinculosExistentes } = args;
  const confirmarSubstituicao = args.confirmarSubstituicao ?? false;
  const tickerDestino = args.tickerDestino.toUpperCase().trim();
  if (!tickerDestino) {
    return { ok: false, precisaConfirmacao: false, avisos: [], erro: 'Escolha um ativo de destino na biblioteca.' };
  }
  const destino = biblioteca.find((a) => a.ticker.toUpperCase().trim() === tickerDestino);
  if (!destino) {
    return {
      ok: false,
      precisaConfirmacao: false,
      avisos: [],
      erro: `Ativo "${tickerDestino}" não encontrado na biblioteca. Escolha um ativo existente.`
    };
  }

  const vinculo: VinculoIdentidadeAtivo = {
    ticker: tickerDestino,
    classe: destino.classe,
    origemVinculo: 'ASSOCIACAO_MANUAL',
    criadoEm: args.dataReferencia ?? new Date().toISOString(),
    idPendenciaOrigem: pendencia.id,
    identificadorOrigemVinculado: pendencia.identificadorOrigem
  };
  if (pendencia.isin) vinculo.isin = pendencia.isin;
  if (pendencia.cnpj) vinculo.cnpj = pendencia.cnpj;
  // FIAGRO com múltiplas classes no mesmo CNPJ: o nome da classe do registro
  // é o que permite reconciliar sem ISIN (caso do CNPJ 19.123.456/0001-77).
  if (destino.classe === 'FIAGRO' && pendencia.nomeOrigem) {
    vinculo.nomeClasseFiagroEsperado = pendencia.nomeOrigem;
  }

  const avisos: string[] = [];

  // (a) O registro já possui associação manual ativa.
  const existenteMesmaPendencia = vinculosExistentes.find(
    (v) => v.idPendenciaOrigem === pendencia.id
  );
  if (existenteMesmaPendencia) {
    avisos.push(
      `Este registro já possui uma associação manual para ${existenteMesmaPendencia.ticker} (criada em ${formatarDataVinculo(existenteMesmaPendencia.criadoEm)}). Ao confirmar, a associação anterior será substituída.`
    );
  }

  // (c) O ativo de destino já possui associação manual de OUTRA pendência.
  const manualOutroRegistro = vinculosExistentes.find(
    (v) => v.ticker === tickerDestino && v.idPendenciaOrigem !== pendencia.id
  );
  if (manualOutroRegistro) {
    avisos.push(
      `O ativo ${tickerDestino} já possui uma associação manual para outro registro (${manualOutroRegistro.identificadorOrigemVinculado || manualOutroRegistro.idPendenciaOrigem || 'sem identificador'}).`
    );
  }

  // (d) O ISIN ou o CNPJ do registro já aponta, no catálogo, para outro ticker.
  if (pendencia.isin) {
    const isinNorm = normalizarIsin(pendencia.isin);
    if (isinNorm.valido && isinNorm.isin) {
      const outroPorIsin = VINCULOS_IDENTIDADE_OFICIAIS.find(
        (v) => v.isin === isinNorm.isin && v.ticker !== tickerDestino
      );
      if (outroPorIsin) {
        avisos.push(
          `O ISIN deste registro (${isinNorm.isin}) já está vinculado no catálogo a ${outroPorIsin.ticker}. Confirme somente se tiver certeza de que o destino correto é ${tickerDestino}.`
        );
      }
    }
  }
  if (pendencia.cnpj) {
    const cnpjNorm = normalizarCnpj(pendencia.cnpj);
    if (cnpjNorm.valido && cnpjNorm.cnpjFormatado) {
      const outroPorCnpj = VINCULOS_IDENTIDADE_OFICIAIS.find(
        (v) => v.cnpj === cnpjNorm.cnpjFormatado && v.ticker !== tickerDestino
      );
      if (outroPorCnpj) {
        avisos.push(
          `O CNPJ deste registro (${cnpjNorm.cnpjFormatado}) já está vinculado no catálogo a ${outroPorCnpj.ticker}. Confirme somente se tiver certeza de que o destino correto é ${tickerDestino}.`
        );
      }
    }
  }

  if (avisos.length > 0 && !confirmarSubstituicao) {
    return { ok: false, precisaConfirmacao: true, avisos, vinculo };
  }
  return { ok: true, precisaConfirmacao: avisos.length > 0, avisos, vinculo };
}

/**
 * Aplica um vínculo manual à lista: remove eventual associação anterior do
 * mesmo registro (nunca há duas ativas para o mesmo registro) e adiciona a nova.
 */
export function aplicarAssociacaoManual(
  vinculosExistentes: VinculoIdentidadeAtivo[],
  vinculo: VinculoIdentidadeAtivo
): VinculoIdentidadeAtivo[] {
  const restantes = vinculosExistentes.filter((v) => v.idPendenciaOrigem !== vinculo.idPendenciaOrigem);
  return [...restantes, vinculo];
}

/**
 * Desfaz a associação manual de um registro (pelo id da pendência de origem).
 * O registro volta a ficar pendente na próxima prévia.
 */
export function desfazerAssociacaoManual(
  vinculosExistentes: VinculoIdentidadeAtivo[],
  idPendenciaOrigem: string
): { vinculos: VinculoIdentidadeAtivo[]; removido: boolean } {
  const vinculos = vinculosExistentes.filter((v) => v.idPendenciaOrigem !== idPendenciaOrigem);
  return { vinculos, removido: vinculos.length !== vinculosExistentes.length };
}

/**
 * Resumo da tela de associação manual: quantas pendências restam nesta prévia,
 * quantas associações manuais estão ativas e quantas pendências já foram
 * resolvidas por associação manual (o registro saiu da lista de pendentes).
 */
export function calcularResumoAssociacoes(
  itensPendentes: ItemPreviaImportacaoBasePublica[],
  vinculosManuais: VinculoIdentidadeAtivo[]
): { pendentes: number; associacoesAtivas: number; resolvidas: number } {
  const idsPendentes = new Set(itensPendentes.map((p) => p.id));
  const resolvidas = vinculosManuais.filter(
    (v) => v.idPendenciaOrigem && !idsPendentes.has(v.idPendenciaOrigem)
  ).length;
  return {
    pendentes: itensPendentes.length,
    associacoesAtivas: vinculosManuais.length,
    resolvidas
  };
}

/** Data ISO -> texto curto em pt-BR (ou "data não informada"). */
export function formatarDataVinculo(criadoEm?: string): string {
  if (!criadoEm) return 'data não informada';
  const data = new Date(criadoEm);
  if (Number.isNaN(data.getTime())) return 'data não informada';
  return data.toLocaleDateString('pt-BR');
}
