/**
 * Suite de testes CC03.3 — itens médios 8 a 14 da auditoria da Plataforma B3.
 * Cobre: validação de colunas obrigatórias FII/FIAGRO (8), contagens reais de
 * aceitos/rejeitados nos caminhos ZIP e plano (9), DY mensal sem heurística
 * de magnitude (10), BOM e detecção de encoding por amostra (11), conferência
 * diário↔anual generalizada e bloqueante (12) e erros B3 sem teto + validador
 * consultando b3Final.valido (14).
 */
import {
  ServiceImportacaoBasesPublicas,
  AcumuladorCvmFiiIncremental,
  AcumuladorCvmFiagroIncremental,
  AcumuladorCotahistB3Incremental,
  normalizarDividendYieldMensalCvm,
  decodificarBytesTextoPublico,
  iterarLinhasTextoIncremental,
  processarStreamLinhasIncremental,
  criarPacoteZipOffline,
  construirHeaderCotahist245,
  construirLinhaCotahist245,
  construirTrailerCotahist245
} from '../src/services/importacaoBasesPublicas';
import { CATALOGO_PADRAO_B3 } from '../src/services/storage';

let aprovados = 0;
let reprovados = 0;

function assert(cond: boolean, id: string, msg: string, detalhe = ''): void {
  if (cond) {
    aprovados++;
    console.log(`[APROVADO] ${id} — ${msg}${detalhe ? ` (${detalhe})` : ''}`);
  } else {
    reprovados++;
    console.log(`[REPROVADO] ${id} — ${msg}${detalhe ? ` (${detalhe})` : ''}`);
  }
}

const FII_GERAL_HEADER =
  'CNPJ_Fundo_Classe;Codigo_ISIN;Nome_Fundo_Classe;Data_Referencia;Data_Entrega;Versao;Segmento_Atuacao;Publico_Alvo;Gestao;Nome_Administrador';
const FII_GERAL_LINHA_HGLG =
  '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA FUNDO DE INVESTIMENTO IMOBILIARIO - FII;2026-09-01;2026-10-10;1;Logística;Investidores em Geral;Ativa;PATRIA INVESTIMENTOS DTVM LTDA';
const FII_GERAL_LINHA_MXRF =
  '97.521.225/0001-25;BRMXRFCTF008;MAXI RENDA FUNDO DE INVESTIMENTO IMOBILIARIO - FII;2026-09-01;2026-10-15;1;Títulos e Valores Mobiliários;Investidores em Geral;Ativa;BTG PACTUAL SERVICOS FINANCEIROS S/A DTVM';
const FII_COMPLEMENTO_HEADER =
  'CNPJ_Fundo_Classe;Data_Referencia;Versao;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Total_Numero_Cotistas;Dividend_Yield_Mes';
const FIAGRO_PRINCIPAL_HEADER =
  'CNPJ_Classe;Nome_Classe;Codigo_ISIN;Data_Referencia;Data_Entrega;Versao;Publico_Alvo;Patrimonio_Liquido;Quantidade_Cotas_Emitidas;Valor_Patrimonial_Cotas;Total_Numero_Cotistas;Dividend_Yield_Mes;Creditos_Agronegocio_CRA;Imoveis_Rurais;Participacoes_Societarias_Agro;Valores_Receber;Rendimentos_Distribuir;Total_Passivo';
const FIAGRO_PRINCIPAL_LINHA_SNAG =
  '28.152.777/0001-90;SUNO AGRO FIAGRO-IMOBILIARIO - CLASSE UNICA;BRSNAGCTF000;2026-09-01;2026-10-13;1;Investidores em Geral;516240000.00;50000000;10.3248;108450;0.0102;452000000.00;38500000.00;0.00;4120000.00;5250000.00;6850000.00';

function linhaB3(dataPregao: string, ticker: string, preUlt: number, isin: string): string {
  return construirLinhaCotahist245({
    dataPregao,
    codBdi: '02',
    ticker,
    tpMerc: '010',
    nomeResumido: ticker,
    especificacao: 'ON      NM',
    preAbe: preUlt,
    preMax: preUlt,
    preMin: preUlt,
    preMed: preUlt,
    preUlt,
    preOfc: preUlt,
    preOfv: preUlt,
    totNeg: 1000,
    quaTot: 100000,
    volTot: preUlt * 100000,
    fatCot: 1,
    isin
  });
}

function arquivoCotahist(nome: string, linhas: string[]): string {
  const total = linhas.length + 2;
  return [
    construirHeaderCotahist245('COTAHIST.2026', '20261030'),
    ...linhas,
    construirTrailerCotahist245(total, 'COTAHIST.2026', '20261030')
  ].join('\r\n');
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('INICIANDO BATERIA CC03.3 — ITENS MÉDIOS 8 A 14');
  console.log('================================================================\n');

  // -------------------------------------------------------------
  // Item 8 — FII/FIAGRO sem validação de colunas obrigatórias
  // -------------------------------------------------------------
  {
    const acum = new AcumuladorCvmFiiIncremental();
    const h = acum.iniciarArquivo('inf_mensal_fii_geral_2026.csv');
    const cabecalhoSemNome = FII_GERAL_HEADER.split(';')
      .filter((c) => c !== 'Nome_Fundo_Classe')
      .join(';');
    h.processarLinha(cabecalhoSemNome, 1);
    h.processarLinha(FII_GERAL_LINHA_HGLG, 2);
    const res = acum.finalizar();
    assert(
      acum.erros.some((e) => e.includes('colunas obrigatórias') && e.includes('NOME_FUNDO_CLASSE')),
      'M08a',
      'FII geral sem Nome_Fundo_Classe é rejeitado com erro explícito listando a coluna',
      acum.erros[0] || ''
    );
    assert(
      Object.keys(res.fundosConsolidados).length === 0,
      'M08a',
      'Nenhum fundo é consolidado do arquivo rejeitado por colunas ausentes'
    );
  }
  {
    const acum = new AcumuladorCvmFiiIncremental();
    const h = acum.iniciarArquivo('inf_mensal_fii_complemento_2026.csv');
    const cabecalhoSemDy = FII_COMPLEMENTO_HEADER.split(';')
      .filter((c) => c !== 'Dividend_Yield_Mes')
      .join(';');
    h.processarLinha(cabecalhoSemDy, 1);
    h.processarLinha('97.521.225/0001-25;2026-09-01;1;4189500000.00;434600000;9.6399;1185400', 2);
    const res = acum.finalizar();
    assert(
      acum.erros.some((e) => e.includes('colunas obrigatórias') && e.includes('DIVIDEND_YIELD_MES')),
      'M08b',
      'FII complemento sem Dividend_Yield_Mes é rejeitado com erro explícito'
    );
    assert(
      Object.keys(res.fundosConsolidados).length === 0,
      'M08b',
      'Nenhum fundo é consolidado do complemento rejeitado'
    );
  }
  {
    const acum = new AcumuladorCvmFiagroIncremental();
    const h = acum.iniciarArquivo('inf_mensal_fiagro_principal_202609.csv');
    const cabecalhoSemPl = FIAGRO_PRINCIPAL_HEADER.split(';')
      .filter((c) => c !== 'Patrimonio_Liquido')
      .join(';');
    h.processarLinha(cabecalhoSemPl, 1);
    h.processarLinha(FIAGRO_PRINCIPAL_LINHA_SNAG, 2);
    const res = acum.finalizar();
    assert(
      acum.erros.some((e) => e.includes('colunas obrigatórias') && e.includes('PATRIMONIO_LIQUIDO')),
      'M08c',
      'FIAGRO principal sem Patrimonio_Liquido é rejeitado com erro explícito'
    );
    assert(
      Object.keys(res.registrosConsolidados).length === 0,
      'M08c',
      'Nenhum registro é consolidado do arquivo FIAGRO rejeitado'
    );
  }
  {
    const acum = new AcumuladorCvmFiiIncremental();
    const h = acum.iniciarArquivo('inf_mensal_fii_geral_2026.csv');
    h.processarLinha(FII_GERAL_HEADER, 1);
    h.processarLinha(FII_GERAL_LINHA_HGLG, 2);
    h.processarLinha(FII_GERAL_LINHA_MXRF, 3);
    const res = acum.finalizar();
    assert(
      acum.erros.length === 0 && Object.keys(res.fundosConsolidados).length === 2,
      'M08d',
      'FII geral completo passa na validação e consolida os 2 fundos',
      `fundos=${Object.keys(res.fundosConsolidados).length}, erros=${acum.erros.length}`
    );
  }

  // -------------------------------------------------------------
  // Item 9 — Contagem de aceitos/rejeitados de verdade
  // -------------------------------------------------------------
  const fiiGeral2validas1invalida = [
    FII_GERAL_HEADER,
    FII_GERAL_LINHA_HGLG,
    FII_GERAL_LINHA_MXRF,
    // Data de referência inválida (mês 13): linha rejeitada
    '11.728.688/0001-47;BRHGLGCTF004;CSHG LOGISTICA - FII;2026-13-01;2026-10-10;1;Logística;Investidores em Geral;Ativa;PATRIA'
  ].join('\n');
  {
    // Caminho ZIP
    const zip = criarPacoteZipOffline([
      { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: fiiGeral2validas1invalida }
    ]);
    const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [{ nomeArquivo: 'inf_mensal_fii_2026.zip', conteudoBytes: zip }],
      bibliotecaAtual: CATALOGO_PADRAO_B3
    });
    const arq = previa.arquivosAnalisados[0];
    assert(
      arq?.registrosAceitos === 2 && arq?.registrosRejeitados === 1,
      'M09a',
      'Caminho ZIP: 2 linhas válidas aceitas e 1 inválida rejeitada (antes, todas eram aceitas)',
      `aceitos=${arq?.registrosAceitos}, rejeitados=${arq?.registrosRejeitados}`
    );
  }
  {
    // Caminho plano (errosPlano passa a ser populado)
    const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [
        { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: fiiGeral2validas1invalida }
      ],
      bibliotecaAtual: CATALOGO_PADRAO_B3
    });
    const arq = previa.arquivosAnalisados[0];
    assert(
      arq?.registrosAceitos === 2 && arq?.registrosRejeitados === 1,
      'M09b',
      'Caminho plano: 2 aceitas e 1 rejeitada (antes, rejeitados era sempre 0)',
      `aceitos=${arq?.registrosAceitos}, rejeitados=${arq?.registrosRejeitados}`
    );
    assert(
      arq?.erros.some((e) => e.includes('Data_Referencia')) === true,
      'M09b',
      'Caminho plano: o erro da linha rejeitada aparece na prévia'
    );
  }

  // -------------------------------------------------------------
  // Item 10 — DY mensal sem heurística de magnitude
  // -------------------------------------------------------------
  {
    const frac = normalizarDividendYieldMensalCvm({
      valorOriginal: 0.05,
      fonte: 'CVM FII',
      dataReferencia: '2026-09-01',
      formatoFonte: 'FRACAO_CVM'
    });
    assert(
      frac.valorNormalizado === 5,
      'M10a',
      'DY 0,05 como fração CVM = 5% a.m. (o caso que antes errava por 100×)',
      `valor=${frac.valorNormalizado}`
    );
    const perc = normalizarDividendYieldMensalCvm({
      valorOriginal: 5,
      fonte: 'Fonte percentual',
      dataReferencia: '2026-09-01',
      formatoFonte: 'PERCENTUAL'
    });
    assert(
      perc.valorNormalizado === 5,
      'M10b',
      'DY 5 como percentual = 5% a.m. (mesmo resultado correto que a fração 0,05)',
      `valor=${perc.valorNormalizado}`
    );
    const autoAmbig = normalizarDividendYieldMensalCvm({
      valorOriginal: 0.05,
      fonte: 'Fonte sem formato declarado',
      dataReferencia: '2026-09-01'
    });
    assert(
      autoAmbig.valorNormalizado === null && !!autoAmbig.alerta,
      'M10c',
      'AUTO com 0,05 e sem formato declarado NÃO adivinha: vira null com alerta',
      `valor=${autoAmbig.valorNormalizado}, alerta=${autoAmbig.alerta ? 'sim' : 'não'}`
    );
    const autoGrande = normalizarDividendYieldMensalCvm({
      valorOriginal: 5,
      fonte: 'Fonte sem formato declarado',
      dataReferencia: '2026-09-01'
    });
    assert(
      autoGrande.valorNormalizado === 5,
      'M10d',
      'AUTO com 5 (|x| >= 1) continua sendo 5% a.m. (fração mensal >= 1 seria >= 100% a.m.)',
      `valor=${autoGrande.valorNormalizado}`
    );
    const autoZero = normalizarDividendYieldMensalCvm({
      valorOriginal: 0,
      fonte: 'Fonte sem formato declarado',
      dataReferencia: '2026-09-01'
    });
    assert(
      autoZero.valorNormalizado === 0,
      'M10e',
      'AUTO com 0 continua sendo 0% (valor inequívoco)',
      `valor=${autoZero.valorNormalizado}`
    );
    // DY real das amostras continua correto no caminho FRACAO_CVM
    const realFii = normalizarDividendYieldMensalCvm({
      valorOriginal: 0.0094,
      fonte: 'CVM FII',
      dataReferencia: '2026-09-01',
      formatoFonte: 'FRACAO_CVM'
    });
    assert(
      realFii.valorNormalizado === 0.94,
      'M10f',
      'DY real da amostra FII (0,0094) = 0,94% a.m.',
      `valor=${realFii.valorNormalizado}`
    );
  }

  // -------------------------------------------------------------
  // Item 11 — BOM e detecção de encoding por amostra
  // -------------------------------------------------------------
  {
    const comBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('CNPJ_CIA;DT_REFER')]);
    const texto = decodificarBytesTextoPublico(comBom);
    assert(
      texto === 'CNPJ_CIA;DT_REFER',
      'M11a',
      'BOM UTF-8 no início do arquivo é removido antes do parse',
      `texto="${texto.slice(0, 12)}"`
    );
    // windows-1252: Ú = 0xDA sozinho é sequência UTF-8 inválida
    const latinBytes = new Uint8Array([
      ...new TextEncoder().encode('ORDEM_EXERC;'),
      0xda, // Ú em windows-1252
      ...new TextEncoder().encode('LTIMO')
    ]);
    const textoLatin = decodificarBytesTextoPublico(latinBytes);
    assert(
      textoLatin === 'ORDEM_EXERC;ÚLTIMO',
      'M11b',
      'Bytes windows-1252 decodificam acentos sem corrupção',
      `texto="${textoLatin}"`
    );
    let primeiraLinha = '';
    iterarLinhasTextoIncremental('\uFEFFCNPJ_CIA;DT_REFER\n11.111.111/0001-11;2026-09-01\n', (linha, n) => {
      if (n === 1) primeiraLinha = linha;
    });
    assert(
      primeiraLinha === 'CNPJ_CIA;DT_REFER',
      'M11c',
      'iterarLinhasTextoIncremental remove o BOM da primeira linha',
      `linha="${primeiraLinha}"`
    );
  }
  {
    // Stream: 4 KB de ASCII puro e só depois o acento windows-1252.
    // Com blocos de 1 KB, a detecção antiga (só o 1º chunk) errava para UTF-8
    // e corrompia "ÚLTIMO"; a detecção por amostra (64 KB) acerta.
    const prefixoAscii = 'A'.repeat(4000) + '\n';
    const linhaAcento = new Uint8Array([
      ...new TextEncoder().encode('ORDEM_EXERC;'),
      0xda,
      ...new TextEncoder().encode('LTIMO\n')
    ]);
    const bytes = new Uint8Array([
      ...new TextEncoder().encode(prefixoAscii),
      ...linhaAcento
    ]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Entrega em blocos de 1 KB: a detecção antiga decidia o encoding
        // só pelo 1º bloco (ASCII puro) e corrompia o resto.
        for (let i = 0; i < bytes.length; i += 1024) {
          controller.enqueue(bytes.slice(i, i + 1024));
        }
        controller.close();
      }
    });
    const linhas: string[] = [];
    const resStream = await processarStreamLinhasIncremental({
      stream,
      tamanhoBatchLinhas: 10,
      async onBatchLinhas(batch) {
        linhas.push(...batch);
      }
    });
    assert(
      resStream.codificacaoDetectada === 'WINDOWS-1252',
      'M11d',
      'Stream com acento windows-1252 após início ASCII é detectado corretamente',
      `codificacao=${resStream.codificacaoDetectada}`
    );
    assert(
      linhas.some((l) => l === 'ORDEM_EXERC;ÚLTIMO'),
      'M11d',
      'Linha com acento chega intacta ao parser (sem �)',
      `linhas=${linhas.length}`
    );
  }

  // -------------------------------------------------------------
  // Item 12 — Conferência diário↔anual generalizada e bloqueante
  // -------------------------------------------------------------
  const linhasDiario = [
    linhaB3('20261029', 'BBAS3', 28.1, 'BRBBASACNOR3'),
    linhaB3('20261029', 'ITUB4', 38.5, 'BRITUBACNPR4'),
    linhaB3('20261030', 'BBAS3', 28.45, 'BRBBASACNOR3'),
    linhaB3('20261030', 'ITUB4', 38.69, 'BRITUBACNPR4')
  ];
  const linhasAnualConsistente = [
    // O anual traz um pregão a mais (2026-10-28) para não ser idêntico ao
    // diário — arquivos com conteúdo idêntico são detectados como duplicados
    // por SHA-256 e o segundo é ignorado.
    linhaB3('20261028', 'BBAS3', 27.9, 'BRBBASACNOR3'),
    linhaB3('20261028', 'ITUB4', 38.2, 'BRITUBACNPR4'),
    ...linhasDiario
  ];
  const linhasAnualDivergente = [
    linhaB3('20261028', 'BBAS3', 27.9, 'BRBBASACNOR3'),
    linhaB3('20261028', 'ITUB4', 38.2, 'BRITUBACNPR4'),
    linhaB3('20261029', 'BBAS3', 28.1, 'BRBBASACNOR3'),
    // PREULT divergente no anual para ITUB4 em 2026-10-29 (38.70 vs 38.50)
    linhaB3('20261029', 'ITUB4', 38.7, 'BRITUBACNPR4'),
    linhaB3('20261030', 'BBAS3', 28.45, 'BRBBASACNOR3'),
    linhaB3('20261030', 'ITUB4', 38.69, 'BRITUBACNPR4')
  ];
  {
    const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [
        { nomeArquivo: 'COTAHIST_D30102026.TXT', conteudoTexto: arquivoCotahist('diario', linhasDiario) },
        { nomeArquivo: 'COTAHIST_A2026.TXT', conteudoTexto: arquivoCotahist('anual', linhasAnualConsistente) }
      ],
      bibliotecaAtual: CATALOGO_PADRAO_B3
    });
    const conf = previa.conferenciaCotahistDiarioVsAnual;
    assert(
      conf?.paridadeConfirmada === true &&
        conf?.divergenciasEncontradas.length === 0 &&
        conf?.tickersConferidos.length === 2,
      'M12a',
      'Arquivos consistentes: paridade confirmada para os 2 tickers nas 2 datas',
      `datas=${conf?.dataPregaoConferida}, tickers=${conf?.tickersConferidos.join(',')}`
    );
    assert(
      conf?.dataPregaoConferida.includes('2026-10-29') === true &&
        conf?.dataPregaoConferida.includes('2026-10-30') === true,
      'M12a',
      'A conferência cobre as 2 datas comuns (não só 2026-10-30)',
      `datas=${conf?.dataPregaoConferida}`
    );
    assert(
      previa.podeConfirmarImportacao === true,
      'M12a',
      'Arquivos consistentes: importação pode ser confirmada'
    );
  }
  {
    const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [
        { nomeArquivo: 'COTAHIST_D30102026.TXT', conteudoTexto: arquivoCotahist('diario', linhasDiario) },
        { nomeArquivo: 'COTAHIST_A2026.TXT', conteudoTexto: arquivoCotahist('anual', linhasAnualDivergente) }
      ],
      bibliotecaAtual: CATALOGO_PADRAO_B3
    });
    const conf = previa.conferenciaCotahistDiarioVsAnual;
    assert(
      conf?.paridadeConfirmada === false && conf?.divergenciasEncontradas.length === 1,
      'M12b',
      'Divergência de PREULT entre diário e anual é detectada',
      `divergencias=${conf?.divergenciasEncontradas.length}`
    );
    assert(
      conf?.divergenciasEncontradas[0]?.includes('ITUB4') === true &&
        conf?.divergenciasEncontradas[0]?.includes('2026-10-29') === true &&
        conf?.divergenciasEncontradas[0]?.includes('PREULT') === true,
      'M12b',
      'A divergência identifica ticker, data e campo (ITUB4, 2026-10-29, PREULT)'
    );
    assert(
      previa.podeConfirmarImportacao === false,
      'M12b',
      'Divergência BLOQUEIA a confirmação da importação (gate de qualidade)'
    );
    assert(
      previa.conflitosEDuplicidades.some((c) => c.includes('Divergência em ITUB4')),
      'M12b',
      'A divergência aparece explicitamente nos conflitos da prévia'
    );
  }

  // -------------------------------------------------------------
  // Item 14 — Erros B3 sem teto + validador consulta b3Final.valido
  // -------------------------------------------------------------
  {
    const acum = new AcumuladorCotahistB3Incremental('COTAHIST_A2026.TXT', {
      acumularTodosRegistros: false
    });
    acum.processarLinha(construirHeaderCotahist245('COTAHIST.2026', '20261030'));
    for (let i = 0; i < 250; i++) {
      acum.processarLinha('XX' + 'x'.repeat(243));
    }
    acum.processarLinha(construirTrailerCotahist245(252, 'COTAHIST.2026', '20261030'));
    const res = acum.finalizar();
    assert(
      res.totalErros === 250,
      'M14a',
      'Total REAL de erros é 250 (sem o teto de 200 da lista exibida)',
      `totalErros=${res.totalErros}`
    );
    assert(
      res.erros.length === 200,
      'M14a',
      'A lista exibida continua capada em 200 entradas',
      `erros.length=${res.erros.length}`
    );
    assert(
      res.valido === false,
      'M14a',
      'Arquivo com 250 erros é inválido'
    );
  }
  {
    // Arquivo B3 com trailer divergente (total 99, mas 3 linhas lidas)
    const conteudoInvalido = [
      construirHeaderCotahist245('COTAHIST.2026', '20261030'),
      linhaB3('20261030', 'BBAS3', 28.45, 'BRBBASACNOR3'),
      construirTrailerCotahist245(99, 'COTAHIST.2026', '20261030')
    ].join('\r\n');
    const previa = await ServiceImportacaoBasesPublicas.gerarPrevia({
      arquivos: [{ nomeArquivo: 'COTAHIST_D30102026.TXT', conteudoTexto: conteudoInvalido }],
      bibliotecaAtual: CATALOGO_PADRAO_B3
    });
    const arq = previa.arquivosAnalisados[0];
    assert(
      arq?.reconhecido === false,
      'M14b',
      'Arquivo B3 inválido (trailer divergente) fica marcado como não reconhecido',
      `reconhecido=${arq?.reconhecido}`
    );
    assert(
      previa.itensReconciliados.length === 0,
      'M14b',
      'Nenhum registro do arquivo inválido alimenta a prévia',
      `reconciliados=${previa.itensReconciliados.length}`
    );
    assert(
      arq?.erros.some((e) => e.includes('NÃO foram incorporados')) === true,
      'M14b',
      'A prévia explica que os registros do arquivo inválido não foram incorporados'
    );
    assert(
      previa.podeConfirmarImportacao === false,
      'M14b',
      'Arquivo B3 inválido sozinho não permite confirmar importação'
    );
  }

  console.log('\n================================================================');
  console.log(`TOTAL: ${aprovados + reprovados} | APROVADO: ${aprovados} | REPROVADO: ${reprovados}`);
  console.log('================================================================');
  if (reprovados > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Falha fatal na bateria CC03.3:', err);
  process.exit(1);
});
