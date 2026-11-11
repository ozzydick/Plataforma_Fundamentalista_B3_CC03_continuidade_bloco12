import {
  processarPreviaEmWorker,
  construirHeaderCotahist245,
  construirLinhaCotahist245,
  construirTrailerCotahist245
} from '../src/services/importacaoBasesPublicas';

const output = document.querySelector<HTMLPreElement>('#result');

async function executar() {
  if (!output) throw new Error('Elemento de resultado não encontrado.');
  const inicio = performance.now();
  const progresso: unknown[] = [];
  const header = construirHeaderCotahist245('COTAHIST.2026', '20261030');
  const registro = construirLinhaCotahist245({
    dataPregao: '20261030',
    codBdi: '02',
    ticker: 'BBAS3',
    tpMerc: '010',
    nomeResumido: 'BRASIL',
    especificacao: 'ON      NM',
    preAbe: 16.30,
    preMax: 16.60,
    preMin: 16.20,
    preMed: 16.45,
    preUlt: 16.47,
    preOfc: 16.46,
    preOfv: 16.48,
    totNeg: 1200,
    quaTot: 85000,
    volTot: 1399950,
    fatCot: 1,
    isin: 'BRBBASACNOR3'
  });
  const trailer = construirTrailerCotahist245(3, 'COTAHIST.2026', '20261030');
  const conteudo = [header, registro, trailer].join('\r\n');
  const previa = await processarPreviaEmWorker(
    {
      arquivos: [{ nomeArquivo: 'COTAHIST_D30102026.TXT', conteudoTexto: conteudo }],
      bibliotecaAtual: [],
      modoHomologacao: false,
      limiteMemoriaBytes: 16 * 1024 * 1024,
      onProgress: (info) => progresso.push(info)
    },
    30_000
  );

  if (!previa || typeof previa.idPrevia !== 'string') {
    throw new Error('O Worker não retornou uma prévia válida.');
  }
  if (!Array.isArray(previa.arquivosAnalisados) || previa.arquivosAnalisados.length !== 1) {
    throw new Error('A prévia não preservou o arquivo de entrada.');
  }
  if (previa.cancelado) throw new Error('A prévia smoke test não deveria estar cancelada.');
  const arquivoB3 = previa.arquivosAnalisados[0];
  if (!arquivoB3?.reconhecido || arquivoB3.tipoFonte !== 'B3_COTAHIST_DIARIO') {
    throw new Error('O Worker não reconheceu o arquivo COTAHIST de teste.');
  }
  if (arquivoB3.quantidadeRegistros !== 1 || (arquivoB3.erros?.length ?? 0) > 0) {
    throw new Error(`O Worker não processou o registro COTAHIST esperado: ${JSON.stringify(arquivoB3)}`);
  }
  if (previa.totalRegistrosLidos < 1) {
    throw new Error('O Worker não contabilizou nenhum registro lido.');
  }

  const resultado = {
    status: 'PASS',
    workerExecutado: typeof Worker !== 'undefined',
    idPrevia: previa.idPrevia,
    arquivosAnalisados: previa.arquivosAnalisados.length,
    registrosLidos: previa.totalRegistrosLidos,
    fonteReconhecida: arquivoB3.tipoFonte,
    registrosB3Aceitos: arquivoB3.registrosAceitos,
    errosB3: arquivoB3.erros?.length ?? 0,
    eventosProgresso: progresso.length,
    duracaoMs: Math.round(performance.now() - inicio)
  };
  output.textContent = JSON.stringify(resultado, null, 2);
  document.documentElement.dataset.testStatus = 'pass';
}

executar().catch((erro) => {
  if (output) output.textContent = JSON.stringify({ status: 'FAIL', erro: erro instanceof Error ? erro.message : String(erro) }, null, 2);
  document.documentElement.dataset.testStatus = 'fail';
  throw erro;
});
