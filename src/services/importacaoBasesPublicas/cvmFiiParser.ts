/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RegistroInformeMensalFiiCvm,
  ResultadoParseCvmFii,
  ValorNormalizadoAuditavel
} from './types';
import {
  normalizarCnpj,
  normalizarDataPublica,
  normalizarDividendYieldMensalCvm,
  normalizarIsin,
  parseNumeroPublico
} from './normalizador';
import { splitCsvLineSemicolon } from './cvmDfpParser';
import { iterarLinhasTextoIncremental } from './zipExtractor';

/**
 * CC03.3 — item médio 8: valida as colunas obrigatórias de um arquivo CVM
 * (mesmo padrão do DFP em cvmDfpParser.ts). Cada grupo aceita qualquer um
 * dos aliases listados; se nenhum alias do grupo estiver presente, a coluna
 * é considerada ausente. Retorna os nomes canônicos dos grupos ausentes.
 */
export function validarColunasObrigatoriasCvm(
  idxMap: Record<string, number>,
  gruposObrigatorios: string[][]
): string[] {
  const ausentes: string[] = [];
  for (const grupo of gruposObrigatorios) {
    const presente = grupo.some((alias) => idxMap[alias.toUpperCase()] !== undefined);
    if (!presente) ausentes.push(grupo[0]);
  }
  return ausentes;
}

function obterColunaFlex(
  cols: string[],
  idxMap: Record<string, number>,
  nomesPossiveis: string[]
): string | undefined {
  for (const nome of nomesPossiveis) {
    const k = nome.toUpperCase();
    if (idxMap[k] !== undefined && cols[idxMap[k]] !== undefined) {
      return cols[idxMap[k]];
    }
  }
  return undefined;
}

function criarAuditavelSimples(
  campo: string,
  valorOriginal: string | number | null | undefined,
  unidadeNormalizada: 'R$' | 'R$/COTA' | 'COTAS',
  fonte: string,
  dataReferencia: string,
  arquivoOrigem?: string,
  dataEntrega?: string | null
): ValorNormalizadoAuditavel<number | null> {
  const num = parseNumeroPublico(valorOriginal);
  return {
    campo,
    valorOriginal: valorOriginal ?? null,
    unidadeOriginal: 'UNIDADE',
    valorNormalizado: num,
    unidadeNormalizada,
    fonte,
    arquivoOrigem: arquivoOrigem || fonte,
    dataReferencia,
    dataEntrega: dataEntrega ?? null,
    dataProcessamento: new Date().toISOString(),
    metodologia:
      num !== null
        ? `Extraído diretamente do Informe Mensal de FII CVM (${campo}).`
        : 'Campo ausente no Informe Mensal CVM; preservado null (sem converter em zero).',
    registroValidacao:
      num !== null
        ? `VALIDADO_CVM_FII: ${campo} = ${num} (${unidadeNormalizada}).`
        : `VALIDADO_AUSENTE_NULL: ${campo} ausente preservado como null.`
  };
}

/**
 * Acumulador incremental para os 3 arquivos do Informe Mensal de FII CVM (sem split('\n'))
 */
export class AcumuladorCvmFiiIncremental {
  public erros: string[] = [];
  public avisos: string[] = [];
  public arquivosProcessados: string[] = [];
  public registrosIncompletos: string[] = [];
  public totalRegistrosGeral = 0;
  public totalRegistrosComplemento = 0;
  public totalRegistrosAtivoPassivo = 0;
  public todosRegistrosPorChave: Record<string, RegistroInformeMensalFiiCvm> = {};

  private garantirRegistroChave(
    cnpjFormatado: string,
    dataReferencia: string,
    versao: number
  ): RegistroInformeMensalFiiCvm {
    const chaveComposta = `${cnpjFormatado}|${dataReferencia}|v${versao}`;
    if (!this.todosRegistrosPorChave[chaveComposta]) {
      const fontePadrao = `CVM FII (v${versao})`;
      this.todosRegistrosPorChave[chaveComposta] = {
        chaveComposta,
        cnpjFundoClasse: cnpjFormatado,
        codigoIsin: null,
        nomeFundoClasse: '',
        dataReferencia,
        dataEntrega: null,
        versao,
        segmentoAtuacao: null,
        publicoAlvo: null,
        gestao: null,
        administrador: null,
        patrimonioLiquido: criarAuditavelSimples(
          'patrimonioLiquido',
          null,
          'R$',
          fontePadrao,
          dataReferencia
        ),
        quantidadeCotasEmitidas: criarAuditavelSimples(
          'quantidadeCotasEmitidas',
          null,
          'COTAS',
          fontePadrao,
          dataReferencia
        ),
        valorPatrimonialCotas: criarAuditavelSimples(
          'valorPatrimonialCotas',
          null,
          'R$/COTA',
          fontePadrao,
          dataReferencia
        ),
        totalNumeroCotistas: null,
        dividendYieldMes: normalizarDividendYieldMensalCvm({
          valorOriginal: null,
          fonte: fontePadrao,
          dataReferencia,
          // CC03.3 — item médio 10: o Informe Mensal da CVM publica o DY
          // como fração; o formato é declarado explicitamente, sem AUTO.
          formatoFonte: 'FRACAO_CVM'
        }),
        totalInvestido: null,
        direitosBensImoveis: null,
        terrenos: null,
        imoveisRendaAcabados: null,
        imoveisRendaConstrucao: null,
        imoveisVendaAcabados: null,
        cri: null,
        lci: null,
        cotasFii: null,
        acoesSociedadesImobiliarias: null,
        valoresReceberAlugueis: null,
        contasReceberCreditos: null,
        totalPassivo: null,
        rendimentosDistribuir: null,
        taxaAdministracaoPagar: null,
        taxaPerformancePagar: null,
        obrigaAquisicaoImoveis: null,
        adiantamentoAlugueis: null,
        presenteEmGeral: false,
        presenteEmComplemento: false,
        presenteEmAtivoPassivo: false,
        versoesAnterioresPreservadas: []
      };
    }
    return this.todosRegistrosPorChave[chaveComposta];
  }

  iniciarArquivo(nomeArquivo: string): {
    reconhecido: boolean;
    processarLinha: (linha: string, numeroLinha: number) => void;
  } {
    const nomeUpper = nomeArquivo.toUpperCase();
    const ehGeral = nomeUpper.includes('FII_GERAL');
    const ehComplemento = nomeUpper.includes('FII_COMPLEMENTO');
    const ehAtivoPassivo = nomeUpper.includes('FII_ATIVO_PASSIVO');

    if (!ehGeral && !ehComplemento && !ehAtivoPassivo) {
      return { reconhecido: false, processarLinha: () => {} };
    }

    this.arquivosProcessados.push(nomeArquivo);
    let idxMap: Record<string, number> | null = null;
    // CC03.3 — item médio 8: arquivo com coluna obrigatória ausente é
    // rejeitado com erro explícito (mesmo padrão do DFP) e as linhas
    // seguintes são ignoradas, em vez de importar tudo como null.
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
          const gruposObrigatorios: string[][] = [
            ['CNPJ_FUNDO_CLASSE', 'CNPJ_FUNDO', 'CNPJ_CLASSE'],
            ['DATA_REFERENCIA', 'DT_REFER'],
            ['VERSAO'],
            ...(ehGeral
              ? [['NOME_FUNDO_CLASSE', 'NOME_FUNDO', 'DENOM_SOCIAL']]
              : ehComplemento
                ? [
                    ['PATRIMONIO_LIQUIDO', 'VL_PATRIM_LIQ'],
                    ['QUANTIDADE_COTAS_EMITIDAS', 'COTAS_EMITIDAS', 'QTD_COTAS_EMITIDAS'],
                    ['VALOR_PATRIMONIAL_COTAS', 'VL_PATRIM_COTA', 'VPA'],
                    // CC03.3 — item médio 8: Total_Numero_Cotistas NÃO é
                    // obrigatório — é estatística informativa; o registro
                    // continua válido sem ele (o parser preserva null).
                    ['DIVIDEND_YIELD_MES', 'PERCENTUAL_DIVIDEND_YIELD_MES', 'DY_MES', 'RENTABILIDADE_DIVIDEND_YIELD_MES']
                  ]
                : [
                    ['TOTAL_INVESTIDO', 'TOTAL_ATIVO'],
                    ['TOTAL_PASSIVO']
                  ])
          ];
          const faltantes = validarColunasObrigatoriasCvm(idxMap, gruposObrigatorios);
          if (faltantes.length > 0) {
            this.erros.push(
              `Arquivo ${nomeArquivo}: colunas obrigatórias CVM FII ausentes (${faltantes.join(', ')}).`
            );
            arquivoInvalido = true;
          }
          return;
        }

        const cols = splitCsvLineSemicolon(l);
        const cnpjRaw = obterColunaFlex(cols, idxMap, [
          'CNPJ_FUNDO_CLASSE',
          'CNPJ_FUNDO',
          'CNPJ_CLASSE'
        ]);
        const dataRefRaw = obterColunaFlex(cols, idxMap, ['DATA_REFERENCIA', 'DT_REFER']);
        const versaoRaw = obterColunaFlex(cols, idxMap, ['VERSAO']);

        const cnpjNorm = normalizarCnpj(cnpjRaw);
        if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) {
          this.erros.push(
            `Arquivo ${nomeArquivo} (linha ${numeroLinha}): CNPJ_Fundo_Classe inválido ("${
              cnpjRaw ?? ''
            }").`
          );
          return;
        }

        const dataNorm = normalizarDataPublica(dataRefRaw);
        if (!dataNorm.valida || !dataNorm.dataIso) {
          this.erros.push(
            `Arquivo ${nomeArquivo} (linha ${numeroLinha}): Data_Referencia inválida ("${
              dataRefRaw ?? ''
            }").`
          );
          return;
        }

        const versao = Math.trunc(parseNumeroPublico(versaoRaw) ?? 1);
        const reg = this.garantirRegistroChave(cnpjNorm.cnpjFormatado, dataNorm.dataIso, versao);
        const fonteDesc = `CVM FII (${nomeArquivo} v${versao})`;

        if (ehGeral) {
          this.totalRegistrosGeral++;
          reg.presenteEmGeral = true;

          const isinRaw = obterColunaFlex(cols, idxMap, ['CODIGO_ISIN', 'ISIN']);
          const isinNorm = normalizarIsin(isinRaw);
          reg.codigoIsin = isinNorm.isin;

          const nomeRaw = obterColunaFlex(cols, idxMap, [
            'NOME_FUNDO_CLASSE',
            'NOME_FUNDO',
            'DENOM_SOCIAL'
          ]);
          if (nomeRaw && nomeRaw.trim()) {
            reg.nomeFundoClasse = nomeRaw.trim();
          }

          const dataEntregaRaw = obterColunaFlex(cols, idxMap, ['DATA_ENTREGA', 'DT_ENTREGA']);
          const dataEntregaNorm = normalizarDataPublica(dataEntregaRaw);
          reg.dataEntrega = dataEntregaNorm.dataIso || (dataEntregaRaw?.trim() || null);

          // Propaga dataEntrega caso o complemento tenha sido lido antes do geral
          if (reg.dataEntrega) {
            reg.patrimonioLiquido.dataEntrega = reg.dataEntrega;
            reg.quantidadeCotasEmitidas.dataEntrega = reg.dataEntrega;
            reg.valorPatrimonialCotas.dataEntrega = reg.dataEntrega;
            reg.dividendYieldMes.dataEntrega = reg.dataEntrega;
          }

          const segRaw = obterColunaFlex(cols, idxMap, ['SEGMENTO_ATUACAO', 'SEGMENTO']);
          reg.segmentoAtuacao = segRaw && segRaw.trim() !== '' ? segRaw.trim() : null;

          const pubRaw = obterColunaFlex(cols, idxMap, ['PUBLICO_ALVO']);
          reg.publicoAlvo = pubRaw && pubRaw.trim() !== '' ? pubRaw.trim() : null;

          const gestaoRaw = obterColunaFlex(cols, idxMap, ['GESTAO', 'TIPO_GESTAO']);
          reg.gestao = gestaoRaw && gestaoRaw.trim() !== '' ? gestaoRaw.trim() : null;

          const admRaw = obterColunaFlex(cols, idxMap, ['NOME_ADMINISTRADOR', 'ADMINISTRADOR']);
          reg.administrador = admRaw && admRaw.trim() !== '' ? admRaw.trim() : null;
        } else if (ehComplemento) {
          this.totalRegistrosComplemento++;
          reg.presenteEmComplemento = true;

          const plRaw = obterColunaFlex(cols, idxMap, ['PATRIMONIO_LIQUIDO', 'VL_PATRIM_LIQ']);
          const cotasRaw = obterColunaFlex(cols, idxMap, [
            'QUANTIDADE_COTAS_EMITIDAS',
            'COTAS_EMITIDAS',
            'QTD_COTAS_EMITIDAS'
          ]);
          const vpaRaw = obterColunaFlex(cols, idxMap, [
            'VALOR_PATRIMONIAL_COTAS',
            'VL_PATRIM_COTA',
            'VPA'
          ]);
          const cotistasRaw = obterColunaFlex(cols, idxMap, [
            'TOTAL_NUMERO_COTISTAS',
            'TOTAL_COTISTAS',
            'NR_COTISTAS'
          ]);
          const dyMesRaw = obterColunaFlex(cols, idxMap, [
            'DIVIDEND_YIELD_MES',
            'PERCENTUAL_DIVIDEND_YIELD_MES',
            'DY_MES',
            'RENTABILIDADE_DIVIDEND_YIELD_MES'
          ]);

          reg.patrimonioLiquido = criarAuditavelSimples(
            'patrimonioLiquido',
            plRaw,
            'R$',
            fonteDesc,
            reg.dataReferencia,
            nomeArquivo,
            reg.dataEntrega
          );
          reg.quantidadeCotasEmitidas = criarAuditavelSimples(
            'quantidadeCotasEmitidas',
            cotasRaw,
            'COTAS',
            fonteDesc,
            reg.dataReferencia,
            nomeArquivo,
            reg.dataEntrega
          );
          reg.valorPatrimonialCotas = criarAuditavelSimples(
            'valorPatrimonialCotas',
            vpaRaw,
            'R$/COTA',
            fonteDesc,
            reg.dataReferencia,
            nomeArquivo,
            reg.dataEntrega
          );
          reg.totalNumeroCotistas = parseNumeroPublico(cotistasRaw);
          reg.dividendYieldMes = normalizarDividendYieldMensalCvm({
            valorOriginal: dyMesRaw ?? null,
            fonte: fonteDesc,
            arquivoOrigem: nomeArquivo,
            dataReferencia: reg.dataReferencia,
            dataEntrega: reg.dataEntrega,
            // CC03.3 — item médio 10: DY do Informe Mensal CVM é fração.
            formatoFonte: 'FRACAO_CVM'
          });
        } else if (ehAtivoPassivo) {
          this.totalRegistrosAtivoPassivo++;
          reg.presenteEmAtivoPassivo = true;

          reg.totalInvestido = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['TOTAL_INVESTIDO', 'TOTAL_ATIVO'])
          );
          reg.direitosBensImoveis = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['DIREITOS_BENS_IMOVEIS', 'DIREITOS_REAIS_BENS_IMOVEIS'])
          );
          reg.terrenos = parseNumeroPublico(obterColunaFlex(cols, idxMap, ['TERRENOS']));
          reg.imoveisRendaAcabados = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['IMOVEIS_RENDA_ACABADOS'])
          );
          reg.imoveisRendaConstrucao = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['IMOVEIS_RENDA_CONSTRUCAO'])
          );
          reg.imoveisVendaAcabados = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['IMOVEIS_VENDA_ACABADOS'])
          );
          reg.cri = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, [
              'CRI',
              'CERTIFICADOS_RECEBIVEIS_IMOBILIARIOS',
              'CERTIFICADO_RECEBIVEIS_IMOBILIARIOS'
            ])
          );
          reg.lci = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['LCI', 'LETRAS_CREDITO_IMOBILIARIO'])
          );
          reg.cotasFii = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['COTAS_FII', 'COTAS_FUNDOS_INVESTIMENTO_IMOBILIARIO'])
          );
          reg.acoesSociedadesImobiliarias = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, [
              'ACOES_SOCIEDADES_ATIVIDADES_IMOBILIARIAS',
              'ACOES_SOCIEDADES_IMOBILIARIAS'
            ])
          );
          reg.valoresReceberAlugueis = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['VALORES_RECEBER_ALUGUEIS', 'ALUGUEIS_RECEBER'])
          );
          reg.contasReceberCreditos = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['CONTAS_RECEBER_CREDITOS', 'OUTROS_VALORES_RECEBER'])
          );
          reg.totalPassivo = parseNumeroPublico(obterColunaFlex(cols, idxMap, ['TOTAL_PASSIVO']));
          reg.rendimentosDistribuir = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['RENDIMENTOS_DISTRIBUIR'])
          );
          reg.taxaAdministracaoPagar = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['TAXA_ADMINISTRACAO_PAGAR'])
          );
          reg.taxaPerformancePagar = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['TAXA_PERFORMANCE_PAGAR'])
          );
          reg.obrigaAquisicaoImoveis = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['OBRIGACOES_AQUISICAO_IMOVEIS'])
          );
          reg.adiantamentoAlugueis = parseNumeroPublico(
            obterColunaFlex(cols, idxMap, ['ADIANTAMENTO_ALUGUEIS'])
          );
        }
      }
    };
  }

  finalizar(): ResultadoParseCvmFii {
    const temArqGeral = this.arquivosProcessados.some((a) => a.toUpperCase().includes('FII_GERAL'));
    const temArqComp = this.arquivosProcessados.some((a) =>
      a.toUpperCase().includes('FII_COMPLEMENTO')
    );
    const temArqAtvPas = this.arquivosProcessados.some((a) =>
      a.toUpperCase().includes('FII_ATIVO_PASSIVO')
    );

    const porCnpjData: Record<string, RegistroInformeMensalFiiCvm[]> = {};

    for (const chave of Object.keys(this.todosRegistrosPorChave)) {
      const r = this.todosRegistrosPorChave[chave];
      const partesAusentes: string[] = [];
      if (temArqGeral && !r.presenteEmGeral) partesAusentes.push('geral');
      if (temArqComp && !r.presenteEmComplemento) partesAusentes.push('complemento');
      if (temArqAtvPas && !r.presenteEmAtivoPassivo) partesAusentes.push('ativo_passivo');

      if (partesAusentes.length > 0) {
        r.incompletoMotivo = `Registro FII (${r.cnpjFundoClasse} em ${r.dataReferencia} v${
          r.versao
        }) ausente em: ${partesAusentes.join(', ')}.`;
        this.registrosIncompletos.push(r.incompletoMotivo);
        this.avisos.push(r.incompletoMotivo);
      }

      const grpKey = `${r.cnpjFundoClasse}|${r.dataReferencia}`;
      if (!porCnpjData[grpKey]) {
        porCnpjData[grpKey] = [];
      }
      porCnpjData[grpKey].push(r);
    }

    const fundosConsolidados: Record<string, RegistroInformeMensalFiiCvm> = {};

    for (const grpKey of Object.keys(porCnpjData)) {
      const listaVersoes = porCnpjData[grpKey].sort((a, b) => a.versao - b.versao);
      const maisRecenteVersao = listaVersoes[listaVersoes.length - 1];
      maisRecenteVersao.versoesAnterioresPreservadas = listaVersoes
        .slice(0, -1)
        .map((x) => x.versao);

      if (maisRecenteVersao.versoesAnterioresPreservadas.length > 0) {
        this.avisos.push(
          `FII ${maisRecenteVersao.cnpjFundoClasse} (${
            maisRecenteVersao.dataReferencia
          }): selecionada versão ${
            maisRecenteVersao.versao
          }; versões anteriores preservadas (${maisRecenteVersao.versoesAnterioresPreservadas.join(
            ', '
          )}).`
        );
      }

      const cnpj = maisRecenteVersao.cnpjFundoClasse;
      const existente = fundosConsolidados[cnpj];
      if (
        !existente ||
        maisRecenteVersao.dataReferencia > existente.dataReferencia ||
        (maisRecenteVersao.dataReferencia === existente.dataReferencia &&
          maisRecenteVersao.versao >= existente.versao)
      ) {
        fundosConsolidados[cnpj] = maisRecenteVersao;
      }
    }

    // Distribuição acumulada por cota (base do DPA/DY do fundo): soma,
    // nas até 12 competências mais recentes do informe anual, de
    // DY mensal (%) × valor patrimonial da cota do mês. O informe do
    // ano corrente pode ter menos de 12 competências — mesesDistribuicao
    // registra quantas entraram, sem anualizar nem inventar mês.
    const mesesPorCnpj: Record<string, RegistroInformeMensalFiiCvm[]> = {};
    for (const r of Object.values(this.todosRegistrosPorChave)) {
      (mesesPorCnpj[r.cnpjFundoClasse] ??= []).push(r);
    }
    for (const [cnpj, consolidado] of Object.entries(fundosConsolidados)) {
      const porData = new Map<string, RegistroInformeMensalFiiCvm>();
      for (const r of mesesPorCnpj[cnpj] || []) {
        const atual = porData.get(r.dataReferencia);
        if (!atual || r.versao >= atual.versao) porData.set(r.dataReferencia, r);
      }
      const meses = [...porData.values()]
        .filter((r) => r.dataReferencia <= consolidado.dataReferencia)
        .sort((a, b) => a.dataReferencia.localeCompare(b.dataReferencia))
        .slice(-12);
      let soma = 0;
      let usados = 0;
      for (const r of meses) {
        const dy = r.dividendYieldMes.valorNormalizado;
        const vp = r.valorPatrimonialCotas.valorNormalizado;
        if (dy !== null && dy !== undefined && vp !== null && vp !== undefined && vp > 0) {
          soma += (dy / 100) * vp;
          usados++;
        }
      }
      consolidado.mesesDistribuicao = usados;
      // DY mensal pode vir negativo no informe (ex.: XPML11, APXR11 em
      // 2026): distribuição acumulada ≤ 0 não é provento — é ausência de
      // distribuição derivável. DPA negativo gravado na biblioteca era
      // rejeitado na leitura (validateAtivo) e marcava TODO o estado como
      // corrompido (12/12/2026: biblioteca zerou após confirmar).
      const distribuicao = usados > 0 && soma > 0 ? soma : null;
      consolidado.distribuicaoAcumuladaPorCota = {
        campo: 'distribuicaoAcumuladaPorCota',
        valorOriginal: usados > 0 ? soma : null,
        unidadeOriginal: 'UNIDADE',
        valorNormalizado: distribuicao,
        unidadeNormalizada: 'R$/COTA',
        fonte: `CVM Informe Mensal FII (${usados} competência(s) até ${consolidado.dataReferencia})`,
        arquivoOrigem: 'inf_mensal_fii_complemento',
        dataReferencia: consolidado.dataReferencia,
        dataEntrega: consolidado.dataEntrega,
        dataProcessamento: new Date().toISOString(),
        metodologia:
          `Soma de DY mensal × valor patrimonial da cota em ${usados} competência(s) do informe anual` +
          (usados < 12 ? ' (menos de 12 meses no arquivo; DY resultante subestima o de 12 meses).' : '.'),
        registroValidacao:
          distribuicao !== null
            ? `VALIDADO_DISTRIBUICAO_FII: ${soma.toFixed(4)} R$/cota em ${usados} mês(es).`
            : usados > 0
              ? `VALIDADO_AUSENTE_NULL: DY acumulado não positivo (${soma.toFixed(4)} R$/cota em ${usados} mês(es)); sem distribuição derivável no informe.`
              : 'VALIDADO_AUSENTE_NULL: sem DY mensal/VP nas competências do informe.'
      };
    }

    return {
      valido: Object.keys(fundosConsolidados).length > 0 && this.erros.length === 0,
      tipoFonte: 'CVM_FII',
      arquivosProcessados: this.arquivosProcessados,
      totalRegistrosGeral: this.totalRegistrosGeral,
      totalRegistrosComplemento: this.totalRegistrosComplemento,
      totalRegistrosAtivoPassivo: this.totalRegistrosAtivoPassivo,
      fundosConsolidados,
      todosRegistrosPorChave: this.todosRegistrosPorChave,
      registrosIncompletos: this.registrosIncompletos,
      erros: this.erros,
      avisos: this.avisos
    };
  }
}

/**
 * Seção 7 — Faz o parse dos 3 arquivos do Informe Mensal de FII da CVM usando acumulador incremental (sem split('\n'))
 */
export function parseCvmFiiArquivos(
  arquivos: Array<{ nomeArquivo: string; conteudo: string }>
): ResultadoParseCvmFii {
  const acumulador = new AcumuladorCvmFiiIncremental();
  for (const arq of arquivos) {
    const handler = acumulador.iniciarArquivo(arq.nomeArquivo);
    if (!handler.reconhecido) continue;
    iterarLinhasTextoIncremental(arq.conteudo, (linha, num) => {
      handler.processarLinha(linha, num);
    });
  }
  return acumulador.finalizar();
}
