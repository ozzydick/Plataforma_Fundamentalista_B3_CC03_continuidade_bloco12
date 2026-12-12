/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RegistroInformeMensalFiagroCvm,
  ResultadoParseCvmFiagro,
  SubclasseFiagroCvm,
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
import { validarColunasObrigatoriasCvm } from './cvmFiiParser';
import { iterarLinhasTextoIncremental } from './zipExtractor';

function obterColunaFiagro(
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

function criarAuditavelFiagro(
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
        ? `Extraído diretamente do Informe Mensal de FIAGRO CVM (${campo}).`
        : 'Campo ausente no Informe Mensal de FIAGRO CVM; preservado null (sem converter em zero).',
    registroValidacao:
      num !== null
        ? `VALIDADO_CVM_FIAGRO: ${campo} = ${num} (${unidadeNormalizada}).`
        : `VALIDADO_AUSENTE_NULL: ${campo} ausente preservado como null.`
  };
}

/**
 * Acumulador incremental para arquivos CSV do Informe Mensal de FIAGRO CVM (sem split('\n'))
 */
export class AcumuladorCvmFiagroIncremental {
  public erros: string[] = [];
  public avisos: string[] = [];
  public arquivosProcessados: string[] = [];
  public conflitosCnpjDetectados: string[] = [];
  public totalRegistrosPrincipal = 0;
  public totalRegistrosSubclasse = 0;
  public registrosConsolidados: Record<string, RegistroInformeMensalFiagroCvm> = {};
  private subclassesPendentes: Array<SubclasseFiagroCvm & { nomeClassePai?: string }> = [];

  iniciarArquivo(nomeArquivo: string): {
    reconhecido: boolean;
    processarLinha: (linha: string, numeroLinha: number) => void;
  } {
    const nomeUpper = nomeArquivo.toUpperCase();
    const ehSubclasse = nomeUpper.includes('FIAGRO_SUBCLASSE');
    const ehPrincipal = nomeUpper.includes('FIAGRO') && !ehSubclasse;

    if (!ehPrincipal && !ehSubclasse) {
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
            ['CNPJ_CLASSE', 'CNPJ_FUNDO_CLASSE', 'CNPJ_FUNDO'],
            ['DATA_REFERENCIA', 'DT_REFER'],
            // O arquivo real de subclasses da CVM não traz Versao
            // (CNPJ_Classe;Nome_Classe;Data_Referencia;Nome_Subclasse;
            // Numero_Cotas;Valor_Patrimonial_Cota) — exigir a coluna
            // rejeitava o arquivo inteiro (296/296 linhas ao vivo).
            ...(ehSubclasse ? [] : [['VERSAO']]),
            ...(ehSubclasse
              ? [
                  ['NOME_SUBCLASSE', 'DENOM_SUBCLASSE', 'SUBCLASSE', 'NOME_CLASSE'],
                  ['QUANTIDADE_COTAS_EMITIDAS', 'COTAS_EMITIDAS', 'NUMERO_COTAS'],
                  ['VALOR_PATRIMONIAL_COTAS', 'VALOR_PATRIMONIAL_COTA', 'VL_PATRIM_COTA', 'VPA']
                  // CC03.3 — item médio 8: Patrimonio_Liquido NÃO é
                  // obrigatório na subclasse — o registro continua válido
                  // sem ele (o parser preserva null).
                ]
              : [
                  ['NOME_CLASSE', 'NOME_FUNDO_CLASSE', 'NOME_FUNDO', 'DENOM_SOCIAL'],
                  ['PATRIMONIO_LIQUIDO', 'VL_PATRIM_LIQ'],
                  ['QUANTIDADE_COTAS_EMITIDAS', 'COTAS_EMITIDAS'],
                  ['VALOR_PATRIMONIAL_COTAS', 'VL_PATRIM_COTA', 'VPA'],
                  // CC03.3 — item médio 8: Total_Numero_Cotistas NÃO é
                  // obrigatório — é estatística informativa (ver FII).
                  ['DIVIDEND_YIELD_MES', 'DY_MES', 'RENTABILIDADE_DIVIDEND_YIELD_MES']
                ])
          ];
          const faltantes = validarColunasObrigatoriasCvm(idxMap, gruposObrigatorios);
          if (faltantes.length > 0) {
            this.erros.push(
              `Arquivo ${nomeArquivo}: colunas obrigatórias CVM FIAGRO ausentes (${faltantes.join(', ')}).`
            );
            arquivoInvalido = true;
          }
          return;
        }

        const cols = splitCsvLineSemicolon(l);
        const cnpjRaw = obterColunaFiagro(cols, idxMap, [
          'CNPJ_CLASSE',
          'CNPJ_FUNDO_CLASSE',
          'CNPJ_FUNDO'
        ]);
        const dataRefRaw = obterColunaFiagro(cols, idxMap, ['DATA_REFERENCIA', 'DT_REFER']);
        const versaoRaw = obterColunaFiagro(cols, idxMap, ['VERSAO']);

        const cnpjNorm = normalizarCnpj(cnpjRaw);
        if (!cnpjNorm.valido || !cnpjNorm.cnpjFormatado) {
          this.erros.push(
            `Arquivo ${nomeArquivo} (linha ${numeroLinha}): CNPJ_Classe inválido ("${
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
        const isinRaw = obterColunaFiagro(cols, idxMap, ['CODIGO_ISIN', 'ISIN']);
        const isinNorm = normalizarIsin(isinRaw);

        if (ehSubclasse) {
          this.totalRegistrosSubclasse++;
          const nomeSubRaw =
            obterColunaFiagro(cols, idxMap, [
              'NOME_SUBCLASSE',
              'DENOM_SUBCLASSE',
              'SUBCLASSE',
              'NOME_CLASSE'
            ]) || 'Subclasse Padrão';
          const nomeClassePai = obterColunaFiagro(cols, idxMap, [
            'NOME_CLASSE',
            'NOME_FUNDO_CLASSE'
          ]);

          this.subclassesPendentes.push({
            cnpjClasse: cnpjNorm.cnpjFormatado,
            dataReferencia: dataNorm.dataIso,
            versao,
            nomeSubclasse: nomeSubRaw.trim(),
            nomeClassePai: nomeClassePai?.trim(),
            codigoIsin: isinNorm.isin,
            quantidadeCotasEmitidas: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, ['QUANTIDADE_COTAS_EMITIDAS', 'COTAS_EMITIDAS', 'NUMERO_COTAS'])
            ),
            valorPatrimonialCotas: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, [
                'VALOR_PATRIMONIAL_COTAS',
                'VALOR_PATRIMONIAL_COTA',
                'VL_PATRIM_COTA',
                'VPA'
              ])
            ),
            patrimonioLiquidoSubclasse: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, ['PATRIMONIO_LIQUIDO', 'VL_PATRIM_LIQ'])
            ),
            rentabilidadeEfetivaMensal: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, [
                'RENTABILIDADE_EFETIVA_MENSAL',
                'DIVIDEND_YIELD_MES'
              ])
            )
          });
        } else {
          this.totalRegistrosPrincipal++;
          const nomeClasse = (
            obterColunaFiagro(cols, idxMap, [
              'NOME_CLASSE',
              'NOME_FUNDO_CLASSE',
              'NOME_FUNDO',
              'DENOM_SOCIAL'
            ]) || ''
          ).trim();

          const dataEntregaRaw = obterColunaFiagro(cols, idxMap, ['DATA_ENTREGA', 'DT_ENTREGA']);
          const dataEntregaNorm = normalizarDataPublica(dataEntregaRaw);
          const dataEntregaFinal = dataEntregaNorm.dataIso || (dataEntregaRaw?.trim() || null);
          const pubAlvoRaw = obterColunaFiagro(cols, idxMap, ['PUBLICO_ALVO']);

          const chaveIdentificacao = `${cnpjNorm.cnpjFormatado}|${nomeClasse.toUpperCase()}|${
            isinNorm.isin || 'SEM_ISIN'
          }|${dataNorm.dataIso}|v${versao}`;

          const fonteDesc = `CVM FIAGRO (${nomeArquivo} v${versao})`;
          const plRaw = obterColunaFiagro(cols, idxMap, ['PATRIMONIO_LIQUIDO', 'VL_PATRIM_LIQ']);
          const cotasRaw = obterColunaFiagro(cols, idxMap, [
            'QUANTIDADE_COTAS_EMITIDAS',
            'COTAS_EMITIDAS'
          ]);
          const vpaRaw = obterColunaFiagro(cols, idxMap, [
            'VALOR_PATRIMONIAL_COTAS',
            'VL_PATRIM_COTA',
            'VPA'
          ]);
          const cotistasRaw = obterColunaFiagro(cols, idxMap, [
            'TOTAL_NUMERO_COTISTAS',
            'NUMERO_COTISTAS',
            'NR_COTISTAS'
          ]);
          const dyMesRaw = obterColunaFiagro(cols, idxMap, [
            'DIVIDEND_YIELD_MES',
            'DY_MES',
            'RENTABILIDADE_DIVIDEND_YIELD_MES'
          ]);

          this.registrosConsolidados[chaveIdentificacao] = {
            chaveIdentificacao,
            cnpjClasse: cnpjNorm.cnpjFormatado,
            nomeClasse,
            codigoIsin: isinNorm.isin,
            dataReferencia: dataNorm.dataIso,
            dataEntrega: dataEntregaFinal,
            versao,
            publicoAlvo: pubAlvoRaw && pubAlvoRaw.trim() !== '' ? pubAlvoRaw.trim() : null,
            patrimonioLiquido: criarAuditavelFiagro(
              'patrimonioLiquido',
              plRaw,
              'R$',
              fonteDesc,
              dataNorm.dataIso,
              nomeArquivo,
              dataEntregaFinal
            ),
            quantidadeCotasEmitidas: criarAuditavelFiagro(
              'quantidadeCotasEmitidas',
              cotasRaw,
              'COTAS',
              fonteDesc,
              dataNorm.dataIso,
              nomeArquivo,
              dataEntregaFinal
            ),
            valorPatrimonialCotas: criarAuditavelFiagro(
              'valorPatrimonialCotas',
              vpaRaw,
              'R$/COTA',
              fonteDesc,
              dataNorm.dataIso,
              nomeArquivo,
              dataEntregaFinal
            ),
            numeroCotistas: parseNumeroPublico(cotistasRaw),
            dividendYieldMes: normalizarDividendYieldMensalCvm({
              valorOriginal: dyMesRaw ?? null,
              fonte: fonteDesc,
              arquivoOrigem: nomeArquivo,
              dataReferencia: dataNorm.dataIso,
              dataEntrega: dataEntregaFinal,
              // Arquivo real FIAGRO: Dividend_Yield_Mes vem em
              // PERCENTUAL (0,83 = 0,83% a.m.), diferente do FII, que
              // vem em fração (0,0069). Tratar como fração inflava ×100.
              formatoFonte: 'PERCENTUAL'
            }),
            creditosAgronegocioCra: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, [
                'CREDITOS_AGRONEGOCIO_CRA',
                'CRA',
                'CERTIFICADOS_RECEBIVEIS_AGRONEGOCIO',
                'DIREITOS_CREDITORIOS_AGRONEGOCIO'
              ])
            ),
            imoveisRurais: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, ['IMOVEIS_RURAIS', 'TERRAS_AGRICOLAS'])
            ),
            participacoesSocietariasAgro: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, [
                'PARTICIPACOES_SOCIETARIAS_AGRO',
                'ACOES_COTAS_SOCIEDADES_AGRO'
              ])
            ),
            valoresReceberAgro: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, ['VALORES_RECEBER', 'CONTAS_RECEBER'])
            ),
            rendimentosDistribuir: parseNumeroPublico(
              obterColunaFiagro(cols, idxMap, ['RENDIMENTOS_DISTRIBUIR'])
            ),
            totalPassivo: parseNumeroPublico(obterColunaFiagro(cols, idxMap, ['TOTAL_PASSIVO'])),
            subclasses: [],
            conflitoMesmoCnpjClassesDiferentes: false
          };
        }
      }
    };
  }

  finalizar(): ResultadoParseCvmFiagro {
    const porCnpjDataVersao: Record<string, RegistroInformeMensalFiagroCvm[]> = {};
    for (const reg of Object.values(this.registrosConsolidados)) {
      const k = `${reg.cnpjClasse}|${reg.dataReferencia}|v${reg.versao}`;
      if (!porCnpjDataVersao[k]) porCnpjDataVersao[k] = [];
      porCnpjDataVersao[k].push(reg);
    }

    for (const k of Object.keys(porCnpjDataVersao)) {
      const grupo = porCnpjDataVersao[k];
      if (grupo.length > 1) {
        const nomesClasses = grupo
          .map((g) => `"${g.nomeClasse}" (ISIN: ${g.codigoIsin || 'N/D'})`)
          .join(' vs ');
        const msgConflito = `CNPJ_Classe ${grupo[0].cnpjClasse} (${grupo[0].dataReferencia} v${grupo[0].versao}) possui ${grupo.length} classes distintas no arquivo: ${nomesClasses}. Nenhum registro foi descartado automaticamente; reconciliação exige ISIN ou Nome_Classe inequívoco.`;
        this.conflitosCnpjDetectados.push(msgConflito);
        this.avisos.push(msgConflito);
        for (const item of grupo) {
          item.conflitoMesmoCnpjClassesDiferentes = true;
          item.detalheConflitoCnpj = msgConflito;
        }
      }
    }

    for (const sub of this.subclassesPendentes) {
      const k = `${sub.cnpjClasse}|${sub.dataReferencia}|v${sub.versao}`;
      let candidatos = porCnpjDataVersao[k] || [];
      if (candidatos.length === 0) {
        // Subclasse real não traz Versao (assume 1); se o principal foi
        // reapresentado (v2+), une pela maior versão do mesmo CNPJ/data.
        const mesmaData = Object.entries(porCnpjDataVersao)
          .filter(([chave]) => chave.startsWith(`${sub.cnpjClasse}|${sub.dataReferencia}|v`))
          .sort(([a], [b]) => a.localeCompare(b));
        if (mesmaData.length > 0) candidatos = mesmaData[mesmaData.length - 1][1];
      }

      if (candidatos.length === 1) {
        const pai = candidatos[0];
        pai.subclasses.push(sub);
        if (!pai.codigoIsin && sub.codigoIsin) {
          pai.codigoIsin = sub.codigoIsin;
        }
        if (
          pai.valorPatrimonialCotas.valorNormalizado === null &&
          sub.valorPatrimonialCotas !== null
        ) {
          pai.valorPatrimonialCotas = criarAuditavelFiagro(
            'valorPatrimonialCotas',
            sub.valorPatrimonialCotas,
            'R$/COTA',
            `CVM FIAGRO Subclasse (${sub.nomeSubclasse} v${sub.versao})`,
            sub.dataReferencia
          );
        }
      } else if (candidatos.length > 1) {
        const matchExato = candidatos.filter(
          (c) =>
            (sub.codigoIsin && c.codigoIsin === sub.codigoIsin) ||
            (sub.nomeClassePai &&
              c.nomeClasse.toUpperCase() === sub.nomeClassePai.toUpperCase()) ||
            c.nomeClasse.toUpperCase() === sub.nomeSubclasse.toUpperCase()
        );
        if (matchExato.length === 1) {
          matchExato[0].subclasses.push(sub);
        } else {
          this.avisos.push(
            `Subclasse "${sub.nomeSubclasse}" (CNPJ ${sub.cnpjClasse}) não pôde ser unida automaticamente por ambiguidade entre múltiplas classes de mesmo CNPJ.`
          );
        }
      } else {
        this.avisos.push(
          `Subclasse "${sub.nomeSubclasse}" (CNPJ ${sub.cnpjClasse}, ${sub.dataReferencia} v${sub.versao}) sem registro principal correspondente.`
        );
      }
    }

    // Distribuição anualizada por cota (base do DPA/DY): o arquivo
    // FIAGRO é de um único mês, então DY do mês × VP/cota × 12, com a
    // anualização explícita na metodologia (não é soma de 12 meses).
    for (const reg of Object.values(this.registrosConsolidados)) {
      const dy = reg.dividendYieldMes.valorNormalizado;
      const vp = reg.valorPatrimonialCotas.valorNormalizado;
      const valorBruto =
        dy !== null && dy !== undefined && vp !== null && vp !== undefined && vp > 0
          ? (dy / 100) * vp * 12
          : null;
      // DY do mês ≤ 0 não é distribuição: DPA negativo gravado era
      // rejeitado na leitura e corrompia o estado inteiro (ver FII).
      const valor = valorBruto !== null && valorBruto > 0 ? valorBruto : null;
      reg.distribuicaoAnualizadaPorCota = {
        campo: 'distribuicaoAnualizadaPorCota',
        valorOriginal: valor,
        unidadeOriginal: 'UNIDADE',
        valorNormalizado: valor,
        unidadeNormalizada: 'R$/COTA',
        fonte: `CVM Informe Mensal FIAGRO (${reg.dataReferencia})`,
        arquivoOrigem: 'inf_mensal_fiagro',
        dataReferencia: reg.dataReferencia,
        dataEntrega: reg.dataEntrega,
        dataProcessamento: new Date().toISOString(),
        metodologia:
          'DY do mês × valor patrimonial da cota × 12 (anualização do mês do informe; o arquivo FIAGRO não traz o histórico de 12 meses).',
        registroValidacao:
          valor !== null
            ? `VALIDADO_DISTRIBUICAO_FIAGRO: ${valor.toFixed(4)} R$/cota anualizado.`
            : valorBruto !== null
              ? 'VALIDADO_AUSENTE_NULL: DY mensal não positivo no informe FIAGRO; sem distribuição derivável.'
              : 'VALIDADO_AUSENTE_NULL: sem DY mensal/VP no informe FIAGRO.'
      };
    }

    return {
      valido: Object.keys(this.registrosConsolidados).length > 0 && this.erros.length === 0,
      tipoFonte: 'CVM_FIAGRO',
      arquivosProcessados: this.arquivosProcessados,
      totalRegistrosPrincipal: this.totalRegistrosPrincipal,
      totalRegistrosSubclasse: this.totalRegistrosSubclasse,
      registrosConsolidados: this.registrosConsolidados,
      conflitosCnpjDetectados: this.conflitosCnpjDetectados,
      erros: this.erros,
      avisos: this.avisos
    };
  }
}

/**
 * Seção 8 — Faz o parse dos arquivos do Informe Mensal de FIAGRO da CVM usando acumulador incremental (sem split('\n'))
 */
export function parseCvmFiagroArquivos(
  arquivos: Array<{ nomeArquivo: string; conteudo: string }>
): ResultadoParseCvmFiagro {
  const acumulador = new AcumuladorCvmFiagroIncremental();
  for (const arq of arquivos) {
    const handler = acumulador.iniciarArquivo(arq.nomeArquivo);
    if (!handler.reconhecido) continue;
    iterarLinhasTextoIncremental(arq.conteudo, (linha, num) => {
      handler.processarLinha(linha, num);
    });
  }
  return acumulador.finalizar();
}
