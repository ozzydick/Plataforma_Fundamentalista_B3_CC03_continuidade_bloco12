/**
 * Regressão 12/12/2026 (2) — gate de qualidade bloqueava a confirmação
 * dos fundamentos ao vivo: inf_mensal_fii_2026.zip com "taxa de rejeição
 * 33,3% (13.595 de 40.785)" e inf_mensal_fiagro_202611.zip com "67,0%
 * (296 de 442)".
 *
 * Causa raiz (arquivos reais da CVM conferidos): não era registro
 * corrompido — era alias de coluna ausente rejeitando um componente
 * inteiro do ZIP:
 * - FII complemento real traz Percentual_Dividend_Yield_Mes; o parser só
 *   aceitava DIVIDEND_YIELD_MES/DY_MES/... → 13.595 linhas (o arquivo
 *   inteiro, 1/3 do ZIP) contadas como rejeitadas.
 * - FIAGRO subclasse real traz Numero_Cotas/Valor_Patrimonial_Cota e
 *   NÃO traz Versao; o parser exigia Versao + Quantidade_Cotas_Emitidas
 *   + Valor_Patrimonial_Cotas → 296/296 linhas rejeitadas.
 *
 * Correção: aliases reais + Versao opcional na subclasse (junção
 * tolerante à versão do principal) + semântica do gate: componente
 * interno rejeitado por colunas é IGNORADO com motivo, fora da taxa de
 * rejeição; rejeitado do gate é só linha inválida de verdade. Arquivo
 * errado/corrompido continua bloqueando (nada reconciliado).
 */
import {
  criarPacoteZipOffline,
  processarBasesPublicasParaPrevia,
  avaliarGatesQualidadeImportacao
} from '../src/services/importacaoBasesPublicas';

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}

const CNPJ_HGLG = '11.728.688/0001-47';
const biblioteca: any[] = [
  { ticker: 'HGLG11', nome: 'PATRIA LOG', classe: 'FII', cotacao: 140, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' },
  { ticker: 'SNAG11', nome: 'SUNO AGRO', classe: 'FIAGRO', cotacao: 9.45, lpa: null, vpa: null, dpa: null, origem: 'teste', dataReferencia: '2026-12-11' }
];

// Fixtures com os cabeçalhos REAIS da CVM, informe anual multimês.
function zipFiiReal() {
  const meses = ['2026-09-01', '2026-10-01', '2026-11-01'];
  const geral = [
    'Tipo_Fundo_Classe;CNPJ_Fundo_Classe;Data_Referencia;Versao;Data_Entrega;Nome_Fundo_Classe;Codigo_ISIN;Quantidade_Cotas_Emitidas;Segmento_Atuacao',
    ...meses.map((m) => `FII;${CNPJ_HGLG};${m};1;2026-11-15;PATRIA LOG;BRHGLGCTF004;1000000;Logística`)
  ].join('\n');
  const complemento = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Numero_Cotistas;Valor_Ativo;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Percentual_Dividend_Yield_Mes',
    ...meses.map((m, i) => `${CNPJ_HGLG};${m};1;50000;170000000;165000000;1000000;${163 + i};0.008`)
  ].join('\n');
  const ativoPassivo = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Investido;Total_Passivo',
    ...meses.map((m) => `${CNPJ_HGLG};${m};1;160000000;5000000`)
  ].join('\n');
  return criarPacoteZipOffline([
    { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: geral },
    { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudoTexto: complemento },
    { nomeArquivo: 'inf_mensal_fii_ativo_passivo_2026.csv', conteudoTexto: ativoPassivo }
  ]);
}

function zipFiagroReal() {
  const principal = [
    'CNPJ_Classe;Nome_Classe;Data_Referencia;Data_Entrega;Versao;Codigo_ISIN;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Dividend_Yield_Mes;Numero_Cotistas',
    '28.152.777/0001-90;SUNO AGRO - FIAGRO;2026-11-01;2026-11-20;2;BRSNAGCTF000;100000000;10000000;10.0;0.01;20000'
  ].join('\n');
  // Cabeçalho real da subclasse: sem Versao, Numero_Cotas, singular.
  const subclasse = [
    'CNPJ_Classe;Nome_Classe;Data_Referencia;Nome_Subclasse;Numero_Cotas;Valor_Patrimonial_Cota',
    '28.152.777/0001-90;SUNO AGRO - FIAGRO;2026-11-01;Subclasse 1 (ou classe única);10000000;10.0'
  ].join('\n');
  return criarPacoteZipOffline([
    { nomeArquivo: 'inf_mensal_fiagro_202611.csv', conteudoTexto: principal },
    { nomeArquivo: 'inf_mensal_fiagro_subclasse_202611.csv', conteudoTexto: subclasse }
  ]);
}

async function main() {
  const previa = await processarBasesPublicasParaPrevia({
    arquivos: [
      { nomeArquivo: 'inf_mensal_fii_2026.zip', conteudoBytes: zipFiiReal() },
      { nomeArquivo: 'inf_mensal_fiagro_202611.zip', conteudoBytes: zipFiagroReal() }
    ] as any,
    bibliotecaAtual: biblioteca as any
  });
  const fii = previa.arquivosAnalisados.find((a) => a.nomeArquivo.includes('fii'));
  const fiagro = previa.arquivosAnalisados.find((a) => a.nomeArquivo.includes('fiagro'));
  assert(!!fii && fii.registrosRejeitados === 0 && (fii.registrosAceitos ?? 0) === 9,
    'GR1', `FII formato real: 9/9 aceitos, 0 rejeitados (antes: complemento inteiro rejeitado) [aceitos=${fii?.registrosAceitos} rejeitados=${fii?.registrosRejeitados}]`);
  assert(!!fiagro && fiagro.registrosRejeitados === 0 && (fiagro.registrosAceitos ?? 0) === 2,
    'GR2', `FIAGRO formato real: principal+subclasse aceitos, 0 rejeitados [aceitos=${fiagro?.registrosAceitos} rejeitados=${fiagro?.registrosRejeitados}]`);
  assert(previa.podeConfirmarImportacao === true,
    'GR3', 'prévia confirmável: gate não bloqueia arquivos oficiais válidos');
  const hglg = previa.itensReconciliados.find((i) => i.ticker === 'HGLG11');
  assert(!!hglg && Math.abs((hglg.ativoAtualizadoProposto?.vpa ?? 0) - 165) < 0.01,
    'GR4', `HGLG11 reconciliado com VPA da competência mais recente (165) [vpa=${hglg?.ativoAtualizadoProposto?.vpa}]`);
  const snag = previa.itensReconciliados.find((i) => i.ticker === 'SNAG11');
  assert(!!snag && Math.abs((snag.ativoAtualizadoProposto?.vpa ?? 0) - 10) < 0.01,
    'GR5', `SNAG11 reconciliado (subclasse unida mesmo com principal v2) [vpa=${snag?.ativoAtualizadoProposto?.vpa}]`);

  // Semântica: componente fora do formato é ignorado, não bloqueia o resto.
  const zipComponenteRuim = criarPacoteZipOffline([
    { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: [
      'Tipo_Fundo_Classe;CNPJ_Fundo_Classe;Data_Referencia;Versao;Nome_Fundo_Classe;Codigo_ISIN',
      `FII;${CNPJ_HGLG};2026-11-01;1;PATRIA LOG;BRHGLGCTF004`
    ].join('\n') },
    { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudoTexto: [
      'COLUNA_X;COLUNA_Y',
      ...Array.from({ length: 50 }, () => '1;2')
    ].join('\n') }
  ]);
  const previa2 = await processarBasesPublicasParaPrevia({
    arquivos: [{ nomeArquivo: 'inf_mensal_fii_2026.zip', conteudoBytes: zipComponenteRuim }] as any,
    bibliotecaAtual: biblioteca as any
  });
  const arq2 = previa2.arquivosAnalisados[0];
  assert((arq2.registrosIgnorados ?? 0) === 50 && arq2.registrosRejeitados === 0,
    'GR6', `componente sem colunas obrigatórias = 50 ignorados, 0 rejeitados do gate [ignorados=${arq2.registrosIgnorados}]`);
  assert(previa2.podeConfirmarImportacao === true && previa2.itensReconciliados.length > 0,
    'GR7', 'componente ignorado não bloqueia a confirmação do que reconciliou');

  // Proteção real mantida: arquivo errado não confirma nada.
  const previa3 = await processarBasesPublicasParaPrevia({
    arquivos: [{ nomeArquivo: 'planilha.csv', conteudoTexto: 'a;b;c\n1;2;3' }] as any,
    bibliotecaAtual: biblioteca as any
  });
  assert(previa3.podeConfirmarImportacao === false,
    'GR8', 'arquivo errado/desconhecido continua bloqueado (nada reconciliado)');

  // Gate puro: ignorados fora da base; rejeição real acima de 10% bloqueia.
  const g1 = avaliarGatesQualidadeImportacao({
    arquivos: [{ nomeArquivo: 'x.zip', reconhecido: true, registrosAceitos: 100, registrosRejeitados: 0, registrosIgnorados: 10000 }],
    totalRegistrosLidos: 100, itensReconciliados: 5, itensRejeitados: 0, dfpProcessado: false, dfpContasCasadas: 0
  });
  assert(g1.aprovado === true && g1.taxaRejeicao === 0, 'GR9', 'ignorados não entram na taxa de rejeição');
  const g2 = avaliarGatesQualidadeImportacao({
    arquivos: [{ nomeArquivo: 'x.zip', reconhecido: true, registrosAceitos: 50, registrosRejeitados: 50 }],
    totalRegistrosLidos: 100, itensReconciliados: 5, itensRejeitados: 0, dfpProcessado: false, dfpContasCasadas: 0
  });
  assert(g2.aprovado === false, 'GR10', 'rejeição real de 50% continua bloqueando');

  console.log(`\nGate de rejeição: ${ok}/${ok + falhas}`);
  if (falhas > 0) process.exit(1);
}
main();
