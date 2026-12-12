/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ComposicaoCapitalDfpCvm,
  DemonstrativoCompanhiaDfpCvm,
  LinhaContaDfpCvm,
  ResultadoParseCvmDfp,
  ValorNormalizadoAuditavel
} from './types';
import {
  normalizarCnpj,
  normalizarDataPublica,
  normalizarValorMonetarioCvm,
  parseNumeroPublico
} from './normalizador';
import { iterarLinhasTextoIncremental } from './zipExtractor';

/**
 * Divide linha CSV separada por ';' respeitando aspas duplas
 */
export function splitCsvLineSemicolon(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  const clean = line.endsWith('\r') ? line.slice(0, -1) : line;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Determina se uma conta da DRE/BPP representa um valor unitário por ação (LPA, VPA, dividendo por ação)
 * que NÃO pode ser multiplicado por 1.000 mesmo quando ESCALA_MOEDA === 'MIL'
 */
export function detectarContaValorPorAcao(
  cdConta: string,
  dsConta: string,
  escalaMoeda: string
): boolean {
  const codigo = (cdConta || '').trim();
  const desc = (dsConta || '').toLowerCase().trim();
  const escala = (escalaMoeda || '').toUpperCase().trim();

  if (codigo.startsWith('3.99')) return true;
  if (
    desc.includes('por ação') ||
    desc.includes('por acao') ||
    desc.includes('lucro básico por') ||
    desc.includes('lucro diluído por') ||
    desc.includes('lucro liquido por acao') ||
    desc.includes('lucro líquido por ação') ||
    desc.includes('valor patrimonial por ação') ||
    desc.includes('valor patrimonial por acao')
  ) {
    return true;
  }
  if (escala === 'UNIDADE' && codigo.startsWith('3.99')) {
    return true;
  }
  return false;
}

/**
 * Identifica se o arquivo ou GRUPO_DFP pertence a demonstração CONSOLIDADA ou INDIVIDUAL
 */
export function classificarTipoDemonstracaoDfp(
  nomeArquivo: string,
  grupoDfp: string
): 'CONSOLIDADO' | 'INDIVIDUAL' {
  const arq = (nomeArquivo || '').toLowerCase();
  const grp = (grupoDfp || '').toLowerCase();
  if (arq.includes('_con') || grp.includes('consolidado')) {
    return 'CONSOLIDADO';
  }
  return 'INDIVIDUAL';
}

function criarValorAuditavelAusente(
  campo: string,
  unidadeNormalizada: 'R$' | 'R$/ACAO',
  fonte: string,
  dataReferencia: string,
  motivo = 'Conta contábil não localizada ou não aplicável no demonstrativo CVM DFP; preservado null.'
): ValorNormalizadoAuditavel<number | null> {
  return {
    campo,
    valorOriginal: null,
    unidadeOriginal: 'DESCONHECIDA',
    valorNormalizado: null,
    unidadeNormalizada,
    fonte,
    arquivoOrigem: fonte,
    dataReferencia,
    dataEntrega: null,
    dataProcessamento: new Date().toISOString(),
    metodologia: motivo,
    registroValidacao: 'VALIDADO_AUSENTE_NULL: Conta não localizada; preservado null.'
  };
}

/**
 * Localiza uma conta validando conjuntamente CD_CONTA, DS_CONTA e o contexto do demonstrativo (BPA, BPP, DRE, DFC)
 */
function localizarContaValidada(
  contas: LinhaContaDfpCvm[],
  regras: Array<{
    contextoGrupo: 'BPA' | 'BPP' | 'DRE' | 'DFC' | 'DMPL';
    codigosExatos?: string[];
    prefixosCodigo?: string[];
    palavrasChaveDescricao: string[];
    excluirPalavrasDescricao?: string[];
    exigeValorPorAcao?: boolean;
  }>
): LinhaContaDfpCvm | null {
  for (const regra of regras) {
    for (const c of contas) {
      const grpUpper = (c.grupoDfp || '').toUpperCase();
      const contextoOk =
        (regra.contextoGrupo === 'BPA' && (grpUpper.includes('BPA') || grpUpper.includes('ATIVO'))) ||
        (regra.contextoGrupo === 'BPP' && (grpUpper.includes('BPP') || grpUpper.includes('PASSIVO'))) ||
        (regra.contextoGrupo === 'DRE' && (grpUpper.includes('DRE') || grpUpper.includes('RESULTADO'))) ||
        (regra.contextoGrupo === 'DFC' && (grpUpper.includes('DFC') || grpUpper.includes('FLUXO DE CAIXA'))) ||
        (regra.contextoGrupo === 'DMPL' && (grpUpper.includes('DMPL') || grpUpper.includes('MUTAÇÕES')));

      if (!contextoOk) continue;

      if (regra.exigeValorPorAcao !== undefined && c.ehValorPorAcao !== regra.exigeValorPorAcao) {
        continue;
      }

      const codigo = c.cdConta.trim();
      const codigoOk =
        (regra.codigosExatos && regra.codigosExatos.includes(codigo)) ||
        (regra.prefixosCodigo && regra.prefixosCodigo.some((pref) => codigo.startsWith(pref)));

      if (!codigoOk) continue;

      const descLower = c.dsConta
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      if (regra.excluirPalavrasDescricao) {
        const temExcluida = regra.excluirPalavrasDescricao.some((ex) => {
          const exNorm = ex.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          return descLower.includes(exNorm);
        });
        if (temExcluida) continue;
      }

      const descOk = regra.palavrasChaveDescricao.some((kw) => {
        const kwNorm = kw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return descLower.includes(kwNorm);
      });

      if (descOk && c.vlContaOriginal !== null) {
        return c;
      }
    }
  }
  return null;
}

/**
 * Extrai FCO (conta 6.01) e CAPEX (subconta de 6.02) da DFC da DFP para o DCF.
 * Recomendações finais — reutiliza `localizarContaValidada` e a normalização
 * monetária CVM; não cria fórmula nova (FCL = FCO + CAPEX, com o CAPEX saindo
 * da DFC como valor negativo, i.e. saída de caixa de investimento).
 *
 * Regras de segurança (nunca estimar):
 * - FCO: conta exata 6.01 "Caixa Líquido Atividades Operacionais". Ausente => null.
 * - CAPEX: subconta de 6.02 (código 6.02.xx) cuja descrição indique aquisição
 *   de imobilizado. Exige casamento ÚNICO e inequívoco: 0 candidatas => null
 *   ("conta não encontrada"); 2+ candidatas => null ("casamento ambíguo",
 *   com as candidatas listadas no motivo). Linhas de alienação/venda/baixa
 *   ou de intangível puro NÃO são casadas. A conta total 6.02 (investimento
 *   líquido) nunca é usada como CAPEX — ela agrega alienações e aplicações.
 * - FCL: só quando FCO e CAPEX foram extraídos; caso contrário null.
 * Cada valor carrega a conta DFP de origem em `fonte`, para exibição na tela.
 */
export function extrairFluxoCaixaDfp(
  contasConsolidado: LinhaContaDfpCvm[],
  contasIndividual: LinhaContaDfpCvm[],
  dtRefer: string,
  versao: number
): {
  fluxoCaixaOperacional: ValorNormalizadoAuditavel<number | null>;
  capex: ValorNormalizadoAuditavel<number | null>;
  fluxoCaixaLivre: ValorNormalizadoAuditavel<number | null>;
} {
  const temConsolidado = contasConsolidado.length > 0;
  const contasBase = (temConsolidado ? contasConsolidado : contasIndividual).filter(
    (c) => c.ordemExerc !== 'PENÚLTIMO'
  );
  const tipoPreferencial = temConsolidado ? 'CONSOLIDADO' : 'INDIVIDUAL';
  const fonteLabel = `CVM DFP (${tipoPreferencial} v${versao})`;

  const converter = (
    campo: string,
    conta: LinhaContaDfpCvm | null,
    motivoAusente?: string
  ): ValorNormalizadoAuditavel<number | null> => {
    if (!conta || conta.vlContaOriginal === null) {
      return criarValorAuditavelAusente(campo, 'R$', fonteLabel, dtRefer, motivoAusente);
    }
    return normalizarValorMonetarioCvm({
      campo,
      valorOriginal: conta.vlContaOriginal,
      escalaMoeda: conta.escalaMoeda,
      ehValorPorAcao: false,
      fonte: `${fonteLabel} [${conta.cdConta} - ${conta.dsConta}]`,
      arquivoOrigem: conta.arquivoOrigem || fonteLabel,
      dataReferencia: conta.dtFimExerc || dtRefer
    });
  };

  // --- FCO: conta 6.01 exata ---
  const contaFco = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'DFC',
      codigosExatos: ['6.01'],
      palavrasChaveDescricao: [
        'caixa liquido atividades operacionais',
        'caixa liquido das atividades operacionais',
        'fluxo de caixa das atividades operacionais',
        'caixa gerado pelas operacoes'
      ]
    }
  ]);
  const fluxoCaixaOperacional = converter(
    'fluxoCaixaOperacional',
    contaFco,
    'Conta 6.01 (Caixa Líquido Atividades Operacionais) não localizada na DFC da DFP; preservado null — o DCF mantém a entrada manual do fluxo de caixa.'
  );

  // --- CAPEX: subconta de 6.02 de aquisição de imobilizado, casamento único ---
  const norm = (s: string) =>
    (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Descrições reais variam: "Aquisições de ativos imobilizados e
  // intangíveis" (Petrobras), "Compra de ativo imobilizado" (BB),
  // "Adições ao Imobilizado" (Vale). O casamento é verbo de aquisição +
  // imobilizado, sem as palavras que indicam outra natureza.
  const verbosAquisicao = ['aquisic', 'compra', 'adic', 'investimento em imobilizado', 'investimentos em imobilizado'];
  const palavrasExcluidas = [
    'alienacao',
    'venda',
    'baixa',
    'recebimento',
    'resgate',
    'dividendos',
    'juros',
    'emprestimo',
    'financiamento',
    'aplicacao financeira',
    'participacao',
    'subsidiaria',
    'coligada',
    'investimentos em coligadas'
  ];
  const candidatosCapex: LinhaContaDfpCvm[] = [];
  for (const c of contasBase) {
    const grpUpper = (c.grupoDfp || '').toUpperCase();
    if (!(grpUpper.includes('DFC') || grpUpper.includes('FLUXO DE CAIXA'))) continue;
    const codigo = c.cdConta.trim();
    // Subconta de 6.02 (6.02.xx); a conta total 6.02 nunca é CAPEX.
    if (!codigo.startsWith('6.02.') || codigo === '6.02') continue;
    if (c.vlContaOriginal === null) continue;
    const desc = norm(c.dsConta);
    if (palavrasExcluidas.some((ex) => desc.includes(ex))) continue;
    const descSecaImobilizado = [
      'imobilizado',
      'ativo imobilizado',
      'no imobilizado',
      'imobilizado e intangivel',
      'ativo imobilizado e intangivel'
    ].includes(desc);
    if (desc.includes('imobilizad') && (verbosAquisicao.some((v) => desc.includes(v)) || descSecaImobilizado)) {
      candidatosCapex.push(c);
    }
  }

  let capex: ValorNormalizadoAuditavel<number | null>;
  let contaCapex: LinhaContaDfpCvm | null = null;
  if (candidatosCapex.length === 1) {
    contaCapex = candidatosCapex[0];
    capex = converter('capex', contaCapex);
    // Algumas companhias apresentam a saída como valor positivo na DFC;
    // CAPEX é saída de caixa, então o sinal é normalizado para negativo
    // (com registro), para o FCL = FCO + CAPEX não somar investimento.
    const sinalInvertido =
      capex.valorNormalizado !== null && capex.valorNormalizado > 0;
    if (sinalInvertido) {
      capex = { ...capex, valorNormalizado: -(capex.valorNormalizado as number) };
    }
    capex = {
      ...capex,
      metodologia:
        'CAPEX extraído da subconta de investimento da DFC (aquisição de imobilizado). ' +
        'Na DFC, saídas de caixa de investimento são negativas; o FCL soma FCO + CAPEX.' +
        (sinalInvertido
          ? ' A companhia apresentou a saída como valor positivo; o sinal foi normalizado para negativo.'
          : '')
    };
  } else if (candidatosCapex.length === 0) {
    capex = criarValorAuditavelAusente(
      'capex',
      'R$',
      fonteLabel,
      dtRefer,
      'Nenhuma subconta de 6.02 com descrição de aquisição de imobilizado foi localizada na DFC da DFP; preservado null — o DCF mantém a entrada manual (CAPEX não estimado).'
    );
  } else {
    const lista = candidatosCapex.map((c) => `[${c.cdConta} - ${c.dsConta}]`).join('; ');
    capex = criarValorAuditavelAusente(
      'capex',
      'R$',
      fonteLabel,
      dtRefer,
      `Casamento de CAPEX ambíguo: ${candidatosCapex.length} subcontas de 6.02 casam com aquisição de imobilizado (${lista}). Sem casamento único, o CAPEX não foi estimado; preservado null — o DCF mantém a entrada manual.`
    );
  }

  // --- FCL = FCO + CAPEX (CAPEX negativo na DFC), só quando ambos existem ---
  let fluxoCaixaLivre: ValorNormalizadoAuditavel<number | null>;
  if (
    fluxoCaixaOperacional.valorNormalizado !== null &&
    fluxoCaixaOperacional.valorNormalizado !== undefined &&
    capex.valorNormalizado !== null &&
    capex.valorNormalizado !== undefined &&
    contaCapex !== null &&
    contaFco !== null
  ) {
    const fcl = fluxoCaixaOperacional.valorNormalizado + capex.valorNormalizado;
    fluxoCaixaLivre = {
      campo: 'fluxoCaixaLivre',
      valorOriginal: `${fluxoCaixaOperacional.valorNormalizado} + (${capex.valorNormalizado})`,
      unidadeOriginal: contaFco.escalaMoeda,
      valorNormalizado: fcl,
      unidadeNormalizada: 'R$',
      fonte: `${fonteLabel} [6.01 - ${contaFco.dsConta}] + [${contaCapex.cdConta} - ${contaCapex.dsConta}]`,
      arquivoOrigem: contaFco.arquivoOrigem || fonteLabel,
      dataReferencia: dtRefer,
      dataEntrega: null,
      dataProcessamento: new Date().toISOString(),
      metodologia:
        'Fluxo de Caixa Livre = FCO (6.01) + CAPEX (subconta de 6.02, negativa na DFC). Só calculado quando ambos foram extraídos com casamento validado.',
      registroValidacao: `VALIDADO_FCL_DFP: ${fcl} R$ (FCO ${fluxoCaixaOperacional.valorNormalizado} + CAPEX ${capex.valorNormalizado}).`
    };
  } else {
    const faltando =
      fluxoCaixaOperacional.valorNormalizado === null ? 'FCO (6.01)' : 'CAPEX (6.02)';
    fluxoCaixaLivre = criarValorAuditavelAusente(
      'fluxoCaixaLivre',
      'R$',
      fonteLabel,
      dtRefer,
      `Fluxo de Caixa Livre não derivado: ${faltando} não extraído da DFP; preservado null — o DCF mantém a entrada manual.`
    );
  }

  return { fluxoCaixaOperacional, capex, fluxoCaixaLivre };
}

/**
 * Extrai indicadores fundamentalistas auditáveis de uma companhia a partir das contas DFP selecionadas
 */
function extrairIndicadoresCompanhiaDfp(
  contasConsolidado: LinhaContaDfpCvm[],
  contasIndividual: LinhaContaDfpCvm[],
  dtRefer: string,
  versao: number
): {
  tipoPreferencial: 'CONSOLIDADO' | 'INDIVIDUAL';
  indicadores: DemonstrativoCompanhiaDfpCvm['indicadoresExtraidos'];
  avisos: string[];
} {
  const temConsolidado = contasConsolidado.length > 0;
  const todasContas = temConsolidado ? contasConsolidado : contasIndividual;
  const contasBase = todasContas.filter((c) => c.ordemExerc !== 'PENÚLTIMO');
  const contasAnteriores = todasContas.filter((c) => c.ordemExerc === 'PENÚLTIMO');
  const tipoPreferencial: 'CONSOLIDADO' | 'INDIVIDUAL' = temConsolidado ? 'CONSOLIDADO' : 'INDIVIDUAL';
  const fonteLabel = `CVM DFP (${tipoPreferencial} v${versao})`;
  const avisos: string[] = [];

  if (!temConsolidado && contasIndividual.length > 0) {
    avisos.push('Demonstração Consolidada ausente; utilizando Demonstração Individual explícita.');
  }

  const converterConta = (
    campo: string,
    conta: LinhaContaDfpCvm | null,
    ehPorAcao = false
  ): ValorNormalizadoAuditavel<number | null> => {
    if (!conta || conta.vlContaOriginal === null) {
      return criarValorAuditavelAusente(
        campo,
        ehPorAcao ? 'R$/ACAO' : 'R$',
        fonteLabel,
        dtRefer
      );
    }
    return normalizarValorMonetarioCvm({
      campo,
      valorOriginal: conta.vlContaOriginal,
      escalaMoeda: conta.escalaMoeda,
      ehValorPorAcao: ehPorAcao || conta.ehValorPorAcao,
      fonte: `${fonteLabel} [${conta.cdConta} - ${conta.dsConta}]`,
      arquivoOrigem: conta.arquivoOrigem || fonteLabel,
      dataReferencia: conta.dtFimExerc || dtRefer
    });
  };

  const contaReceita = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'DRE',
      codigosExatos: ['3.01'],
      palavrasChaveDescricao: [
        'receita de venda',
        'receitas da intermediacao financeira',
        'receitas de intermediacao financeira',
        'receita liquida',
        'receitas operacionais'
      ]
    }
  ]);

  const contaLucroBruto = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'DRE',
      codigosExatos: ['3.03'],
      palavrasChaveDescricao: ['resultado bruto', 'lucro bruto']
    }
  ]);

  const contaEbit = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'DRE',
      codigosExatos: ['3.05'],
      palavrasChaveDescricao: [
        'resultado antes do resultado financeiro',
        'resultado operacional',
        'outras receitas e despesas operacionais'
      ]
    }
  ]);

  // Preferir o lucro atribuído aos controladores (3.11.01): é a base do
  // LPA/ROE do acionista. A conta total (3.11) inclui não controladores
  // e entra quando a atribuída não existe ou é zero-placeholder (109
  // companhias no arquivo real trazem 3.11.01 = 0 com lucro na 3.11).
  const localizarLucro = (contas: LinhaContaDfpCvm[]) => {
    const atribuido = localizarContaValidada(contas, [
      {
        contextoGrupo: 'DRE',
        codigosExatos: ['3.11.01'],
        palavrasChaveDescricao: ['atribuido'],
        exigeValorPorAcao: false
      }
    ]);
    if (atribuido && atribuido.vlContaOriginal !== 0) return atribuido;
    const total = localizarContaValidada(contas, [
      {
        contextoGrupo: 'DRE',
        codigosExatos: ['3.11', '3.09', '3.13'],
        palavrasChaveDescricao: [
          'lucro/prejuizo consolidado do periodo',
          'lucro ou prejuizo liquido consolidado',
          'lucro ou prejuizo liquido do periodo',
          'lucro/prejuizo liquido do periodo',
          'lucro/prejuizo do periodo',
          'lucro liquido do periodo'
        ],
        exigeValorPorAcao: false
      }
    ]);
    return total ?? atribuido;
  };
  const contaLucroLiquido = localizarLucro(contasBase);

  const contaAtivoTotal = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPA',
      codigosExatos: ['1'],
      palavrasChaveDescricao: ['ativo total']
    }
  ]);

  const contaPatrimonioLiquido = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      codigosExatos: ['2.03', '2.07', '2.08'],
      palavrasChaveDescricao: ['patrimonio liquido']
    }
  ]);

  const contaCaixa = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPA',
      codigosExatos: ['1.01.01', '1.01'],
      palavrasChaveDescricao: ['caixa e equivalentes de caixa', 'disponibilidades']
    },
    {
      // Layout bancário: 1.01 é "Caixa e Equivalentes de Caixa" e
      // 1.01.01 é só "Caixa" (BB). Sem a conta 1.01 casada acima, a
      // subconta de caixa entra; nunca o ativo circulante industrial.
      contextoGrupo: 'BPA',
      codigosExatos: ['1.01.01'],
      palavrasChaveDescricao: ['caixa']
    }
  ]);

  // PL atribuído aos controladores: conta direta (bancos, 2.07.01) ou
  // PL total menos participação de não controladores (2.03.09).
  const contaPlAtribuidoDireta = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      codigosExatos: ['2.07.01', '2.08.01'],
      palavrasChaveDescricao: ['atribuido ao controlador', 'atribuido aos controladores']
    }
  ]);
  const contaNaoControladores = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      codigosExatos: ['2.03.09', '2.07.02', '2.08.02'],
      palavrasChaveDescricao: ['nao controladores']
    }
  ]);

  const contaDivCurto = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      codigosExatos: ['2.01.04'],
      palavrasChaveDescricao: ['emprestimos e financiamentos']
    }
  ]);
  const contaDivLongo = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      codigosExatos: ['2.02.01'],
      palavrasChaveDescricao: ['emprestimos e financiamentos']
    }
  ]);

  const receitaLiquida = converterConta('receitaLiquida', contaReceita);
  const lucroBruto = converterConta('lucroBruto', contaLucroBruto);
  const ebit = converterConta('ebit', contaEbit);
  const lucroLiquido = converterConta('lucroLiquido', contaLucroLiquido);
  const ativoTotal = converterConta('ativoTotal', contaAtivoTotal);
  const patrimonioLiquido = converterConta('patrimonioLiquido', contaPatrimonioLiquido);
  let patrimonioLiquidoAtribuido: ValorNormalizadoAuditavel<number | null>;
  if (contaPlAtribuidoDireta) {
    patrimonioLiquidoAtribuido = converterConta(
      'patrimonioLiquidoAtribuido',
      contaPlAtribuidoDireta
    );
  } else if (
    patrimonioLiquido.valorNormalizado !== null &&
    contaNaoControladores
  ) {
    const nci = converterConta('naoControladores', contaNaoControladores).valorNormalizado ?? 0;
    patrimonioLiquidoAtribuido = {
      ...patrimonioLiquido,
      campo: 'patrimonioLiquidoAtribuido',
      valorOriginal: `${patrimonioLiquido.valorNormalizado} - ${nci}`,
      valorNormalizado: patrimonioLiquido.valorNormalizado - nci,
      fonte: `${fonteLabel} [PL total − ${contaNaoControladores.cdConta} ${contaNaoControladores.dsConta}]`,
      metodologia:
        'Patrimônio líquido atribuído aos controladores = PL consolidado menos a participação dos acionistas não controladores. É a base do VPA.',
      registroValidacao: `VALIDADO_PL_ATRIBUIDO: ${patrimonioLiquido.valorNormalizado} - ${nci} = ${patrimonioLiquido.valorNormalizado - nci} R$.`
    };
  } else {
    // Sem não controladores identificados (ex.: demonstração individual),
    // o PL total é o atribuído.
    patrimonioLiquidoAtribuido = {
      ...patrimonioLiquido,
      campo: 'patrimonioLiquidoAtribuido',
      metodologia:
        patrimonioLiquido.valorNormalizado !== null
          ? 'Sem participação de não controladores identificada no BPP; PL total usado como atribuído aos controladores (base do VPA).'
          : patrimonioLiquido.metodologia
    };
  }
  const caixaEquivalentes = converterConta('caixaEquivalentes', contaCaixa);

  let dividaBruta: ValorNormalizadoAuditavel<number | null>;
  let dividaLiquida: ValorNormalizadoAuditavel<number | null>;

  if (contaDivCurto || contaDivLongo) {
    const vCurto = contaDivCurto ? converterConta('dividaCurtoPrazo', contaDivCurto).valorNormalizado ?? 0 : 0;
    const vLongo = contaDivLongo ? converterConta('dividaLongoPrazo', contaDivLongo).valorNormalizado ?? 0 : 0;
    const somaDiv = vCurto + vLongo;
    const escalaRef = (contaDivCurto || contaDivLongo)!.escalaMoeda;
    const arqRef = (contaDivCurto || contaDivLongo)!.arquivoOrigem || fonteLabel;
    dividaBruta = {
      campo: 'dividaBruta',
      valorOriginal: `${contaDivCurto?.vlContaOriginal ?? 0} + ${contaDivLongo?.vlContaOriginal ?? 0}`,
      unidadeOriginal: escalaRef,
      valorNormalizado: somaDiv,
      unidadeNormalizada: 'R$',
      fonte: `${fonteLabel} [2.01.04 + 2.02.01]`,
      arquivoOrigem: arqRef,
      dataReferencia: dtRefer,
      dataEntrega: null,
      dataProcessamento: new Date().toISOString(),
      metodologia: 'Soma de Empréstimos e Financiamentos Circulante (2.01.04) e Não Circulante (2.02.01).',
      registroValidacao: `VALIDADO_DIVIDA_BRUTA: ${somaDiv} R$.`
    };

    if (caixaEquivalentes.valorNormalizado !== null) {
      dividaLiquida = {
        campo: 'dividaLiquida',
        valorOriginal: `${somaDiv} - ${caixaEquivalentes.valorNormalizado}`,
        unidadeOriginal: escalaRef,
        valorNormalizado: somaDiv - caixaEquivalentes.valorNormalizado,
        unidadeNormalizada: 'R$',
        fonte: `${fonteLabel} [Dívida Bruta - Caixa 1.01.01]`,
        arquivoOrigem: arqRef,
        dataReferencia: dtRefer,
        dataEntrega: null,
        dataProcessamento: new Date().toISOString(),
        metodologia: 'Dívida Bruta menos Caixa e Equivalentes de Caixa.',
        registroValidacao: `VALIDADO_DIVIDA_LIQUIDA: ${somaDiv - caixaEquivalentes.valorNormalizado} R$.`
      };
    } else {
      dividaLiquida = criarValorAuditavelAusente('dividaLiquida', 'R$', fonteLabel, dtRefer);
    }
  } else {
    dividaBruta = criarValorAuditavelAusente(
      'dividaBruta',
      'R$',
      fonteLabel,
      dtRefer,
      'Contas padrão de Empréstimos e Financiamentos não aplicáveis (ex: instituição financeira bancária) ou ausentes; preservado null.'
    );
    dividaLiquida = criarValorAuditavelAusente(
      'dividaLiquida',
      'R$',
      fonteLabel,
      dtRefer,
      'Dívida líquida industrial não aplicável ou ausente; preservado null.'
    );
  }

  // LPA básico por classe: o sufixo da conta NÃO é fixo — na Vale,
  // 3.99.01.01 é PNA (0) e 3.99.01.02 é ON (3,24). A classe vem da
  // descrição da subconta de 3.99.01. Contas-pai 3.99/3.99.01 com valor
  // zero são placeholders quando há subcontas; no BB, sem subcontas, o
  // LPA está na conta 3.99 (2,40) e a 3.99.01 é zero.
  const normDesc = (s: string) =>
    (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const subcontasLpa = contasBase.filter(
    (c) =>
      c.cdConta.trim().startsWith('3.99.01.') &&
      c.ehValorPorAcao &&
      c.vlContaOriginal !== null &&
      (c.grupoDfp || '').toUpperCase().match(/DRE|RESULTADO/)
  );
  const ehClasse = (desc: string, classes: string[], termos: string[]) => {
    const d = normDesc(desc);
    return (
      classes.some(
        (cl) =>
          d === cl ||
          d.startsWith(`${cl} `) ||
          d.startsWith(`${cl}-`) ||
          d.startsWith(`${cl} -`) ||
          d.endsWith(`- ${cl}`) ||
          d.endsWith(` ${cl}`)
      ) ||
      termos.some((t) => d.includes(t))
    );
  };
  const contaLpaOn =
    subcontasLpa.find((c) => ehClasse(c.dsConta, ['on'], ['ordinaria'])) ?? null;
  const contaLpaPn =
    subcontasLpa.find((c) => ehClasse(c.dsConta, ['pn', 'pna', 'pnb'], ['preferencial'])) ?? null;
  const contaLpaGeral =
    contasBase.find(
      (c) =>
        ['3.99.01', '3.99'].includes(c.cdConta.trim()) &&
        c.ehValorPorAcao &&
        c.vlContaOriginal !== null &&
        c.vlContaOriginal !== 0 &&
        normDesc(c.dsConta).includes('lucro') &&
        normDesc(c.dsConta).includes('por acao')
    ) ?? null;

  const lpaOnOficialCvm = converterConta('lpaOnOficialCvm', contaLpaOn, true);
  const lpaPnOficialCvm = converterConta('lpaPnOficialCvm', contaLpaPn, true);
  const lpaOficialCvm = contaLpaGeral
    ? converterConta('lpaOficialCvm', contaLpaGeral, true)
    : contaLpaOn && !contaLpaPn
    ? lpaOnOficialCvm
    : contaLpaPn && !contaLpaOn
    ? lpaPnOficialCvm
    : criarValorAuditavelAusente(
        'lpaOficialCvm',
        'R$/ACAO',
        fonteLabel,
        dtRefer,
        'Múltiplas classes (ON/PN) ou conta geral 3.99.01 não unificada; usar LPA específico da classe do ticker (ON ou PN).'
      );

  const contaVpaOficial = localizarContaValidada(contasBase, [
    {
      contextoGrupo: 'BPP',
      prefixosCodigo: ['2.99'],
      palavrasChaveDescricao: ['valor patrimonial por acao'],
      exigeValorPorAcao: true
    },
    {
      contextoGrupo: 'DRE',
      prefixosCodigo: ['3.99.99'],
      palavrasChaveDescricao: ['valor patrimonial por acao'],
      exigeValorPorAcao: true
    }
  ]);
  const vpaOficialCvm = converterConta('vpaOficialCvm', contaVpaOficial, true);

  // Proventos PAGOS aos acionistas no exercício: só linhas de
  // financiamento (6.03.xx) de dividendos/JCP/proventos pagos, excluindo
  // não controladores e recebidos (6.02). Linhas separadas de dividendos
  // e de JCP são somadas — são o mesmo fluxo para o acionista. O valor
  // sai como total pago (positivo); o DPA deriva dividindo pelas ações
  // em circulação na reconciliação.
  const linhasProventos = contasBase.filter((c) => {
    const grpUpper = (c.grupoDfp || '').toUpperCase();
    if (!(grpUpper.includes('DFC') || grpUpper.includes('FLUXO DE CAIXA'))) return false;
    if (!c.cdConta.trim().startsWith('6.03.')) return false;
    if (c.vlContaOriginal === null) return false;
    const desc = normDesc(c.dsConta);
    if (desc.includes('nao controlador') || desc.includes('recebid')) return false;
    const ehProvento =
      desc.includes('dividendo') ||
      desc.includes('juros sobre o capital') ||
      desc.includes('juros sobre capital') ||
      desc.includes('provento');
    // "Pagamento de dividendos", "Distribuição de dividendos" e a linha
    // seca "Dividendos" em 6.03 são o mesmo fluxo pago ao acionista.
    const ehPago =
      desc.includes('pag') ||
      desc.includes('distribu') ||
      desc === 'dividendos' ||
      desc === 'juros sobre o capital proprio' ||
      desc === 'juros sobre capital proprio';
    return ehProvento && ehPago;
  });
  let proventosDfc: ValorNormalizadoAuditavel<number | null>;
  if (linhasProventos.length > 0) {
    const total = linhasProventos.reduce(
      (soma, c) => soma + Math.abs(converterConta('proventosDfc', c, false).valorNormalizado ?? 0),
      0
    );
    proventosDfc = {
      campo: 'proventosDfc',
      valorOriginal: linhasProventos.map((c) => c.vlContaOriginal).join(' + '),
      unidadeOriginal: linhasProventos[0].escalaMoeda,
      valorNormalizado: total,
      unidadeNormalizada: 'R$',
      fonte: `${fonteLabel} [${linhasProventos.map((c) => `${c.cdConta} - ${c.dsConta}`).join('; ')}]`,
      arquivoOrigem: linhasProventos[0].arquivoOrigem || fonteLabel,
      dataReferencia: dtRefer,
      dataEntrega: null,
      dataProcessamento: new Date().toISOString(),
      metodologia:
        'Dividendos/JCP pagos aos acionistas no exercício, somados das linhas de financiamento da DFC (6.03), excluídos não controladores e recebidos. Base do DPA (total pago / ações em circulação).',
      registroValidacao: `VALIDADO_PROVENTOS_DFC: ${total} R$ em ${linhasProventos.length} linha(s) da DFC.`
    };
  } else {
    proventosDfc = criarValorAuditavelAusente(
      'proventosDfc',
      'R$',
      fonteLabel,
      dtRefer,
      'Nenhuma linha de dividendos/JCP pagos a acionistas (6.03) na DFC da DFP; DPA preservado null.'
    );
  }

  const contaAtivoCirculante = localizarContaValidada(contasBase, [
    { contextoGrupo: 'BPA', codigosExatos: ['1.01'], palavrasChaveDescricao: ['ativo circulante'] }
  ]);
  const contaPassivoCirculante = localizarContaValidada(contasBase, [
    { contextoGrupo: 'BPP', codigosExatos: ['2.01'], palavrasChaveDescricao: ['passivo circulante'] }
  ]);
  const contaReceitaAnterior = localizarContaValidada(contasAnteriores, [
    { contextoGrupo: 'DRE', codigosExatos: ['3.01'], palavrasChaveDescricao: [
      'receita de venda', 'receitas da intermediacao financeira', 'receitas de intermediacao financeira',
      'receita liquida', 'receitas operacionais'] }
  ]);
  const contaLucroAnterior = localizarLucro(contasAnteriores);

  // Recomendações finais — FCO/CAPEX/FCL para o DCF (contas 6.01 e 6.02).
  const fluxoCaixa = extrairFluxoCaixaDfp(contasConsolidado, contasIndividual, dtRefer, versao);

  return {
    tipoPreferencial,
    indicadores: {
      receitaLiquida,
      lucroBruto,
      ebit,
      lucroLiquido,
      ativoTotal,
      patrimonioLiquido,
      patrimonioLiquidoAtribuido,
      caixaEquivalentes,
      dividaBruta,
      dividaLiquida,
      lpaOficialCvm,
      lpaOnOficialCvm,
      lpaPnOficialCvm,
      vpaOficialCvm,
      proventosDfc,
      fluxoCaixaOperacional: fluxoCaixa.fluxoCaixaOperacional,
      capex: fluxoCaixa.capex,
      fluxoCaixaLivre: fluxoCaixa.fluxoCaixaLivre,
      dividaCurtoPrazo: converterConta('dividaCurtoPrazo', contaDivCurto),
      dividaLongoPrazo: converterConta('dividaLongoPrazo', contaDivLongo),
      ativoCirculante: converterConta('ativoCirculante', contaAtivoCirculante),
      passivoCirculante: converterConta('passivoCirculante', contaPassivoCirculante),
      receitaLiquidaAnterior: converterConta('receitaLiquidaAnterior', contaReceitaAnterior),
      lucroLiquidoAnterior: converterConta('lucroLiquidoAnterior', contaLucroAnterior)
    },
    avisos
  };
}

interface BucketVersaoCia {
  cnpjCia: string;
  denomCia: string;
  cdCvm: string;
  dtRefer: string;
  versao: number;
  contasCon: LinhaContaDfpCvm[];
  contasInd: LinhaContaDfpCvm[];
  composicaoCapital?: ComposicaoCapitalDfpCvm;
}

/**
 * Acumulador incremental para leitura em streaming de arquivos CSV CVM DFP (sem split('\n'))
 */
export class AcumuladorCvmDfpIncremental {
  private cnpjsPermitidos: Set<string> | null;

  constructor(cnpjsPermitidos?: Set<string>) {
    this.cnpjsPermitidos = cnpjsPermitidos && cnpjsPermitidos.size > 0 ? cnpjsPermitidos : null;
  }

  public erros: string[] = [];
  public avisos: string[] = [];
  public arquivosProcessados: string[] = [];
  public totalLinhasLidas = 0;
  public anoReferenciaDetectado = '2025';
  private ciasPorCnpj: Record<string, Record<number, BucketVersaoCia>> = {};

  iniciarArquivo(nomeArquivo: string): {
    reconhecido: boolean;
    processarLinha: (linha: string, numeroLinha: number) => void;
  } {
    const nomeUpper = nomeArquivo.toUpperCase();
    const EhCompCapital = nomeUpper.includes('COMPOSICAO_CAPITAL');
    // Catálogo e pareceres do ZIP CVM compartilham o prefixo DFP_CIA_ABERTA,
    // mas não são demonstrativos e devem ser ignorados sem rejeição de schema.
    const EhDemonstrativoContabil =
      nomeUpper.includes('BPA_') ||
      nomeUpper.includes('BPP_') ||
      nomeUpper.includes('DRE_') ||
      nomeUpper.includes('DFC_') ||
      nomeUpper.includes('DMPL_') ||
      nomeUpper.includes('DRA_') ||
      nomeUpper.includes('DVA_');

    if (!EhCompCapital && !EhDemonstrativoContabil) {
      return { reconhecido: false, processarLinha: () => {} };
    }

    this.arquivosProcessados.push(nomeArquivo);
    let idxMap: Record<string, number> | null = null;
    let arquivoInvalido = false;

    return {
      reconhecido: true,
      processarLinha: (linhaRaw: string, numeroLinha: number) => {
        if (arquivoInvalido) return;
        const l = linhaRaw.trim();
        if (!l) return;

        if (!idxMap) {
          const cabecalho = splitCsvLineSemicolon(l).map((h) => h.toUpperCase().trim());
          idxMap = {};
          cabecalho.forEach((col, idx) => {
            idxMap![col] = idx;
          });

          if (!EhCompCapital) {
            const colunasObrigatorias = [
              'CNPJ_CIA',
              'DT_REFER',
              'VERSAO',
              'DENOM_CIA',
              'CD_CVM',
              'GRUPO_DFP',
              'MOEDA',
              'ESCALA_MOEDA',
              'ORDEM_EXERC',
              'DT_FIM_EXERC',
              'CD_CONTA',
              'DS_CONTA',
              'VL_CONTA'
            ];
            const faltantes = colunasObrigatorias.filter((c) => idxMap![c] === undefined);
            if (faltantes.length > 0) {
              this.erros.push(
                `Arquivo ${nomeArquivo}: colunas obrigatórias CVM DFP ausentes (${faltantes.join(', ')}).`
              );
              arquivoInvalido = true;
            }
          }
          return;
        }

        this.totalLinhasLidas++;
        const cols = splitCsvLineSemicolon(l);

        if (EhCompCapital) {
          const cnpjNorm = normalizarCnpj(cols[idxMap['CNPJ_CIA']]);
          if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) return;
          if (this.cnpjsPermitidos && !this.cnpjsPermitidos.has(cnpjNorm.cnpjFormatado)) return;

          const dtNorm = normalizarDataPublica(cols[idxMap['DT_REFER']]);
          const dtRefer = dtNorm.dataIso || cols[idxMap['DT_REFER']] || '';
          if (dtRefer.length >= 4) this.anoReferenciaDetectado = dtRefer.slice(0, 4);

          const versao = parseNumeroPublico(cols[idxMap['VERSAO']]) ?? 1;
          const denomCia = cols[idxMap['DENOM_CIA']] || '';

          if (!this.ciasPorCnpj[cnpjNorm.cnpjFormatado]) {
            this.ciasPorCnpj[cnpjNorm.cnpjFormatado] = {};
          }
          if (!this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao]) {
            this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao] = {
              cnpjCia: cnpjNorm.cnpjFormatado,
              denomCia,
              cdCvm: '',
              dtRefer,
              versao,
              contasCon: [],
              contasInd: []
            };
          }

          this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao].composicaoCapital = {
            cnpjCia: cnpjNorm.cnpjFormatado,
            dtRefer,
            versao,
            denomCia,
            arquivoOrigem: nomeArquivo,
            qtdAcaoOrdinariaCapitalIntegralizado: parseNumeroPublico(
              cols[idxMap['QT_ACAO_ORDIN_CAP_INTEGR']]
            ),
            qtdAcaoPreferencialCapitalIntegralizado: parseNumeroPublico(
              cols[idxMap['QT_ACAO_PREF_CAP_INTEGR']]
            ),
            qtdTotalAcaoCapitalIntegralizado: parseNumeroPublico(
              cols[idxMap['QT_ACAO_TOTAL_CAP_INTEGR']]
            ),
            // Colunas reais da CVM: QT_ACAO_*_TESOURO (sem o sufixo
            // "TESOURARIA" que o parser esperava — por isso a tesouraria
            // vinha null e as ações em circulação nunca eram derivadas).
            qtdAcaoOrdinariaTesouraria: parseNumeroPublico(
              cols[idxMap['QT_ACAO_ORDIN_TESOURO'] ?? idxMap['QT_ACAO_ORDIN_TESOURARIA']]
            ),
            qtdAcaoPreferencialTesouraria: parseNumeroPublico(
              cols[idxMap['QT_ACAO_PREF_TESOURO'] ?? idxMap['QT_ACAO_PREF_TESOURARIA']]
            ),
            qtdTotalAcaoTesouraria: parseNumeroPublico(
              cols[idxMap['QT_ACAO_TOTAL_TESOURO'] ?? idxMap['QT_ACAO_TOTAL_TESOURARIA']]
            )
          };
          return;
        }

        const cnpjRaw = cols[idxMap['CNPJ_CIA']];
        const cnpjNorm = normalizarCnpj(cnpjRaw);
        if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) {
          this.erros.push(
            `Arquivo ${nomeArquivo} (linha ${numeroLinha}): CNPJ_CIA inválido ("${cnpjRaw}").`
          );
          return;
        }
        // Homologação/importação direcionada: não acumula demonstrações de companhias fora do escopo.
        if (this.cnpjsPermitidos && !this.cnpjsPermitidos.has(cnpjNorm.cnpjFormatado)) return;

        const ordemExercRaw = (cols[idxMap['ORDEM_EXERC']] || '').toUpperCase().trim();
        const ehUltimo = ordemExercRaw === 'ÚLTIMO' || ordemExercRaw === 'ULTIMO';
        const ehPenultimo = ordemExercRaw === 'PENÚLTIMO' || ordemExercRaw === 'PENULTIMO';
        // PENÚLTIMO só é guardado para crescimento receita/lucro (DRE).
        if (!ehUltimo && !(ehPenultimo && (cols[idxMap['CD_CONTA']] || '').startsWith('3.'))) {
          return;
        }

        const dtRefNorm = normalizarDataPublica(cols[idxMap['DT_REFER']]);
        const dtFimNorm = normalizarDataPublica(cols[idxMap['DT_FIM_EXERC']]);
        if (!dtRefNorm.valida || !dtRefNorm.dataIso) {
          this.erros.push(
            `Arquivo ${nomeArquivo} (linha ${numeroLinha}): DT_REFER inválida ("${cols[idxMap['DT_REFER']]}").`
          );
          return;
        }

        const dtRefer = dtRefNorm.dataIso;
        const dtFimExerc = dtFimNorm.dataIso || dtRefer;
        this.anoReferenciaDetectado = dtRefer.slice(0, 4);

        const versao = Math.trunc(parseNumeroPublico(cols[idxMap['VERSAO']]) ?? 1);
        const denomCia = cols[idxMap['DENOM_CIA']] || '';
        const cdCvm = cols[idxMap['CD_CVM']] || '';
        const grupoDfp = cols[idxMap['GRUPO_DFP']] || nomeArquivo;
        const moeda = cols[idxMap['MOEDA']] || 'REAL';
        const escalaRaw = (cols[idxMap['ESCALA_MOEDA']] || 'UNIDADE').toUpperCase().trim();
        const escalaMoeda: 'MIL' | 'UNIDADE' = escalaRaw.includes('MIL') ? 'MIL' : 'UNIDADE';
        const cdConta = cols[idxMap['CD_CONTA']] || '';
        const dsConta = cols[idxMap['DS_CONTA']] || '';
        const vlContaBrutoTexto = cols[idxMap['VL_CONTA']];
        const vlContaOriginal = parseNumeroPublico(vlContaBrutoTexto);
        const ehValorPorAcao = detectarContaValorPorAcao(cdConta, dsConta, escalaRaw);
        const tipoDemonstracao = classificarTipoDemonstracaoDfp(nomeArquivo, grupoDfp);

        const vlContaReais =
          vlContaOriginal === null
            ? null
            : ehValorPorAcao
            ? vlContaOriginal
            : escalaMoeda === 'MIL'
            ? vlContaOriginal * 1000
            : vlContaOriginal;

        const linhaConta: LinhaContaDfpCvm = {
          cnpjCia: cnpjNorm.cnpjFormatado,
          dtRefer,
          versao,
          denomCia,
          cdCvm,
          grupoDfp,
          arquivoOrigem: nomeArquivo,
          tipoDemonstracao,
          moeda,
          escalaMoeda,
          ordemExerc: ehPenultimo ? 'PENÚLTIMO' : 'ÚLTIMO',
          dtIniExerc: idxMap['DT_INI_EXERC'] !== undefined ? cols[idxMap['DT_INI_EXERC']] : undefined,
          dtFimExerc,
          cdConta,
          dsConta,
          vlContaOriginal,
          vlContaBrutoTexto,
          vlContaReais,
          stContaFixa: idxMap['ST_CONTA_FIXA'] !== undefined ? cols[idxMap['ST_CONTA_FIXA']] : undefined,
          ehValorPorAcao
        };

        if (!this.ciasPorCnpj[cnpjNorm.cnpjFormatado]) {
          this.ciasPorCnpj[cnpjNorm.cnpjFormatado] = {};
        }
        if (!this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao]) {
          this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao] = {
            cnpjCia: cnpjNorm.cnpjFormatado,
            denomCia,
            cdCvm,
            dtRefer,
            versao,
            contasCon: [],
            contasInd: []
          };
        }

        const bucket = this.ciasPorCnpj[cnpjNorm.cnpjFormatado][versao];
        if (!bucket.cdCvm && cdCvm) bucket.cdCvm = cdCvm;
        if (!bucket.denomCia && denomCia) bucket.denomCia = denomCia;

        if (tipoDemonstracao === 'CONSOLIDADO') {
          bucket.contasCon.push(linhaConta);
        } else {
          bucket.contasInd.push(linhaConta);
        }
      }
    };
  }

  finalizar(): ResultadoParseCvmDfp {
    const companhiasPorCnpj: Record<string, DemonstrativoCompanhiaDfpCvm> = {};

    for (const cnpj of Object.keys(this.ciasPorCnpj)) {
      const mapaVersoes = this.ciasPorCnpj[cnpj];
      const versoesOrdenadas = Object.keys(mapaVersoes)
        .map(Number)
        .sort((a, b) => a - b);

      if (versoesOrdenadas.length === 0) continue;

      const maiorVersao = versoesOrdenadas[versoesOrdenadas.length - 1];
      const bucketEscolhido = mapaVersoes[maiorVersao];

      let compCap = bucketEscolhido.composicaoCapital;
      if (!compCap) {
        for (let vIdx = versoesOrdenadas.length - 1; vIdx >= 0; vIdx--) {
          const cand = mapaVersoes[versoesOrdenadas[vIdx]].composicaoCapital;
          if (cand) {
            compCap = cand;
            break;
          }
        }
      }

      const extraidos = extrairIndicadoresCompanhiaDfp(
        bucketEscolhido.contasCon,
        bucketEscolhido.contasInd,
        bucketEscolhido.dtRefer,
        maiorVersao
      );

      if (versoesOrdenadas.length > 1) {
        extraidos.avisos.push(
          `Múltiplas versões encontradas (${versoesOrdenadas.join(', ')}); selecionada deterministicamente a maior versão (VERSAO = ${maiorVersao}).`
        );
      }

      if (compCap) {
        // Algumas companhias reportam as quantidades em milhares de
        // ações (Vale: 4.539.007 em vez de 4,539 bilhões). A conferência
        // é lucro atribuído / LPA ≈ ações em circulação: se a razão for
        // ~1.000× (ou 1.000.000×), as quantidades são escaladas e o
        // ajuste fica registrado. Fora dessas faixas, nada é alterado.
        const ind = extraidos.indicadores;
        const lpaRef =
          [ind.lpaOnOficialCvm, ind.lpaPnOficialCvm, ind.lpaOficialCvm]
            .map((v) => v.valorNormalizado)
            .find((v) => v !== null && v !== undefined && Math.abs(v) >= 0.01) ?? null;
        const lucroRef = ind.lucroLiquido.valorNormalizado;
        const circulacaoReportada =
          compCap.qtdTotalAcaoCapitalIntegralizado !== null &&
          compCap.qtdTotalAcaoTesouraria !== null
            ? compCap.qtdTotalAcaoCapitalIntegralizado - compCap.qtdTotalAcaoTesouraria
            : null;
        if (
          lpaRef !== null &&
          lucroRef !== null &&
          lucroRef !== 0 &&
          circulacaoReportada !== null &&
          circulacaoReportada > 0 &&
          Math.sign(lucroRef) === Math.sign(lpaRef)
        ) {
          const razao = Math.abs(lucroRef / lpaRef) / circulacaoReportada;
          const fator = [1000, 1000000].find((f) => razao >= f * 0.5 && razao <= f * 2);
          if (fator) {
            const escalar = (v: number | null) => (v === null ? null : v * fator);
            compCap = {
              ...compCap,
              qtdAcaoOrdinariaCapitalIntegralizado: escalar(compCap.qtdAcaoOrdinariaCapitalIntegralizado),
              qtdAcaoPreferencialCapitalIntegralizado: escalar(compCap.qtdAcaoPreferencialCapitalIntegralizado),
              qtdTotalAcaoCapitalIntegralizado: escalar(compCap.qtdTotalAcaoCapitalIntegralizado),
              qtdAcaoOrdinariaTesouraria: escalar(compCap.qtdAcaoOrdinariaTesouraria),
              qtdAcaoPreferencialTesouraria: escalar(compCap.qtdAcaoPreferencialTesouraria),
              qtdTotalAcaoTesouraria: escalar(compCap.qtdTotalAcaoTesouraria),
              fatorEscalaQuantidade: fator
            };
            extraidos.avisos.push(
              `Composição de capital reportada em ${fator === 1000 ? 'milhares' : 'milhões'} de ações; quantidades escaladas ×${fator} após conferência lucro atribuído/LPA.`
            );
          }
        }
      }

      companhiasPorCnpj[cnpj] = {
        cnpjCia: cnpj,
        denomCia: bucketEscolhido.denomCia,
        cdCvm: bucketEscolhido.cdCvm,
        dtRefer: bucketEscolhido.dtRefer,
        versaoSelecionada: maiorVersao,
        versoesEncontradas: versoesOrdenadas,
        periodicidade: 'ANUAL',
        exercicioSocial: bucketEscolhido.dtRefer.slice(0, 4),
        tipoDemonstracaoPreferencial: extraidos.tipoPreferencial,
        temConsolidado: bucketEscolhido.contasCon.length > 0,
        temIndividual: bucketEscolhido.contasInd.length > 0,
        composicaoCapital: compCap,
        contasConsolidado: bucketEscolhido.contasCon,
        contasIndividual: bucketEscolhido.contasInd,
        indicadoresExtraidos: extraidos.indicadores,
        avisos: extraidos.avisos
      };
    }

    return {
      valido: Object.keys(companhiasPorCnpj).length > 0 && this.erros.length === 0,
      tipoFonte: 'CVM_DFP',
      periodicidade: 'ANUAL',
      anoReferencia: this.anoReferenciaDetectado,
      arquivosProcessados: this.arquivosProcessados,
      totalLinhasLidas: this.totalLinhasLidas,
      companhiasPorCnpj,
      erros: this.erros,
      avisos: this.avisos
    };
  }
}

/**
 * Faz o parse de um conjunto de arquivos CSV da CVM DFP usando o acumulador incremental (sem split('\n'))
 */
export function parseCvmDfpArquivos(
  arquivos: Array<{ nomeArquivo: string; conteudo: string }>
): ResultadoParseCvmDfp {
  const acumulador = new AcumuladorCvmDfpIncremental();
  for (const arq of arquivos) {
    const handler = acumulador.iniciarArquivo(arq.nomeArquivo);
    if (!handler.reconhecido) continue;
    iterarLinhasTextoIncremental(arq.conteudo, (linha, num) => {
      handler.processarLinha(linha, num);
    });
  }
  return acumulador.finalizar();
}
