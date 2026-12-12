/**
 * Cotação automática — leitura do COTAHIST diário oficial da B3.
 *
 * Sem dependências (custo zero na Vercel): o ZIP é aberto com zlib do Node
 * e o layout posicional de 245 caracteres é o mesmo validado pelo parser
 * existente (src/services/importacaoBasesPublicas/b3Parser.ts): header
 * tipo 00, trailer tipo 99 com contagem, PREULT em centavos com FATCOT,
 * ISIN nas posições 231-242. Só entra mercado à vista lote padrão
 * (TPMERC 010) dos CODBDI de ações/FIIs/FIAGRO (02, 05, 06, 07, 08, 09,
 * 11, 12, 14) — opções, fracionário, direitos e BDRs ficam fora.
 */
import { inflateRawSync } from 'node:zlib';

const CODBDI_VISTA = new Set(['02', '05', '06', '07', '08', '09', '11', '12', '14']);

/** Extrai o primeiro arquivo de um ZIP (métodos stored/deflate). */
export function extrairPrimeiroArquivoZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Arquivo recebido não é um ZIP válido.');
  }
  // Localiza o End of Central Directory (assinatura 0x06054b50) pelo fim.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP sem diretório central (arquivo truncado?).');
  const total = buffer.readUInt16LE(eocd + 10);
  let pos = buffer.readUInt32LE(eocd + 16);
  for (let n = 0; n < total; n++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('Diretório do ZIP corrompido.');
    const metodo = buffer.readUInt16LE(pos + 10);
    const tamanhoComprimido = buffer.readUInt32LE(pos + 20);
    const nomeLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const comentarioLen = buffer.readUInt16LE(pos + 32);
    const offsetLocal = buffer.readUInt32LE(pos + 42);
    const nome = buffer.toString('latin1', pos + 46, pos + 46 + nomeLen);
    if (!nome.endsWith('/')) {
      if (buffer.readUInt32LE(offsetLocal) !== 0x04034b50) {
        throw new Error('Cabeçalho local do ZIP corrompido.');
      }
      const nomeLocalLen = buffer.readUInt16LE(offsetLocal + 26);
      const extraLocalLen = buffer.readUInt16LE(offsetLocal + 28);
      const inicio = offsetLocal + 30 + nomeLocalLen + extraLocalLen;
      const dados = buffer.subarray(inicio, inicio + tamanhoComprimido);
      if (metodo === 0) return { nome, conteudo: Buffer.from(dados) };
      if (metodo === 8) return { nome, conteudo: inflateRawSync(dados) };
      throw new Error(`Método de compressão ZIP não suportado: ${metodo}.`);
    }
    pos += 46 + nomeLen + extraLen + comentarioLen;
  }
  throw new Error('ZIP sem arquivo dentro.');
}

function inteiroPosicional(trecho) {
  const limpo = trecho.trim();
  if (!/^\d+$/.test(limpo)) return null;
  return Number(limpo);
}

/**
 * Valida e lê o texto do COTAHIST diário.
 * Retorna { pregao: 'AAAA-MM-DD', cotacoes: { TICKER: { preco, isin } } }.
 * Lança erro explícito se header/trailer/contagem/preços não conferirem —
 * nada é aplicado pela metade.
 */
export function lerCotahistDiario(texto, pregaoEsperado) {
  const linhas = texto.split(/\r?\n/).filter((l) => l.length > 0);
  if (linhas.length < 3) throw new Error('COTAHIST vazio ou truncado.');
  const header = linhas[0];
  const trailer = linhas[linhas.length - 1];
  if (!header.startsWith('00COTAHIST')) throw new Error('Header do COTAHIST inválido.');
  if (!trailer.startsWith('99COTAHIST')) throw new Error('Trailer do COTAHIST inválido.');
  // Total do trailer (posições 31-42) = registros tipo 01, sem header/trailer.
  const totalTrailer = inteiroPosicional(trailer.slice(31, 42));
  if (totalTrailer === null || totalTrailer !== linhas.length - 2) {
    throw new Error(
      `Contagem do trailer (${totalTrailer}) difere dos registros do arquivo (${linhas.length - 2}).`
    );
  }

  const cotacoes = {};
  let pregao = null;
  for (let i = 1; i < linhas.length - 1; i++) {
    const l = linhas[i];
    if (l.length !== 245 || !l.startsWith('01')) {
      throw new Error(`Linha ${i + 1} fora do layout COTAHIST (245 caracteres, tipo 01).`);
    }
    const dataRaw = l.slice(2, 10);
    const dataIso = `${dataRaw.slice(0, 4)}-${dataRaw.slice(4, 6)}-${dataRaw.slice(6, 8)}`;
    if (pregao === null) pregao = dataIso;
    if (dataIso !== pregao) throw new Error('COTAHIST com mais de uma data de pregão.');
    if (pregaoEsperado && dataIso !== pregaoEsperado) {
      throw new Error(`Pregão do arquivo (${dataIso}) difere do esperado (${pregaoEsperado}).`);
    }
    const codBdi = l.slice(10, 12).trim();
    const tpMerc = l.slice(24, 27).trim();
    if (tpMerc !== '010' || !CODBDI_VISTA.has(codBdi)) continue;
    const ticker = l.slice(12, 24).trim().toUpperCase();
    const fatCot = inteiroPosicional(l.slice(210, 217)) || 1;
    const preUltCentavos = inteiroPosicional(l.slice(108, 121));
    const preMaxCentavos = inteiroPosicional(l.slice(69, 82));
    const preMinCentavos = inteiroPosicional(l.slice(82, 95));
    if (!ticker || preUltCentavos === null || preUltCentavos <= 0) continue;
    // Sanidade (mesma regra do parser existente): fechamento dentro de
    // [mínima, máxima] quando ambas existem.
    if (
      preMaxCentavos !== null && preMinCentavos !== null &&
      preMaxCentavos > 0 && preMinCentavos > 0 &&
      (preUltCentavos < preMinCentavos || preUltCentavos > preMaxCentavos)
    ) {
      throw new Error(`Preços inconsistentes para ${ticker} no COTAHIST.`);
    }
    const isin = l.slice(230, 242).trim().toUpperCase();
    cotacoes[ticker] = {
      preco: preUltCentavos / 100 / fatCot,
      ...(isin.length === 12 ? { isin } : {})
    };
  }
  if (!pregao || Object.keys(cotacoes).length === 0) {
    throw new Error('COTAHIST sem cotações à vista aproveitáveis.');
  }
  return { pregao, cotacoes };
}

export function urlCotahistDiario(data) {
  const dd = String(data.getUTCDate()).padStart(2, '0');
  const mm = String(data.getUTCMonth() + 1).padStart(2, '0');
  const aaaa = data.getUTCFullYear();
  return `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D${dd}${mm}${aaaa}.ZIP`;
}

function iso(data) {
  return data.toISOString().slice(0, 10);
}

/**
 * Busca o COTAHIST diário mais recente publicado, recuando dia a dia
 * (fim de semana, feriado ou arquivo ainda não publicado) até o limite.
 * fetchFn é injetável para testes sem rede.
 */
export async function buscarCotahistRecente(fetchFn, hoje = new Date(), maxRecuoDias = 10) {
  let ultimoErro = null;
  for (let recuo = 0; recuo <= maxRecuoDias; recuo++) {
    const data = new Date(Date.UTC(
      hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() - recuo
    ));
    if (data.getUTCDay() === 0 || data.getUTCDay() === 6) continue; // sem pregão
    const url = urlCotahistDiario(data);
    let resposta;
    try {
      resposta = await fetchFn(url);
    } catch (e) {
      ultimoErro = e;
      continue;
    }
    if (!resposta || !resposta.ok) {
      ultimoErro = new Error(`B3 respondeu ${resposta ? resposta.status : 'sem resposta'} para ${iso(data)}.`);
      continue;
    }
    try {
      const buffer = Buffer.from(await resposta.arrayBuffer());
      const { conteudo } = extrairPrimeiroArquivoZip(buffer);
      const resultado = lerCotahistDiario(conteudo.toString('latin1'), iso(data));
      return { ...resultado, fonte: url, total: Object.keys(resultado.cotacoes).length };
    } catch (e) {
      // Arquivo inválido/incompleto daquele dia: recua, mas guarda o erro
      // para reportar se nenhum pregão válido for encontrado.
      ultimoErro = e;
    }
  }
  throw new Error(
    `Não foi possível obter o COTAHIST diário da B3 (últimos ${maxRecuoDias + 1} dias). ` +
    `Último erro: ${ultimoErro ? ultimoErro.message : 'desconhecido'}`
  );
}
