/**
 * Agregados de mercado do COTAHIST oficial da B3 (arquivos mensais):
 * liquidez (volume financeiro médio e presença em pregões), volatilidade
 * anualizada dos retornos de fechamento (30/90/252 pregões) e maior queda
 * (drawdown) em 252 pregões. Preços NÃO ajustados por proventos/splits —
 * retornos extremos são contados e rotulados na tela.
 */
import { extrairPrimeiroArquivoZip } from './_cotahist.js';

const CODBDI_VISTA = new Set(['02', '05', '06', '07', '08', '09', '11', '12', '14']);

export function urlCotahistMensal(ano, mes) {
  return `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_M${String(mes).padStart(2, '0')}${ano}.ZIP`;
}

/** Acumula séries {ticker: [{data, fechamento, volumeFinanceiro}]} e datas. */
export function acumularCotahist(texto, series, datas) {
  const linhas = texto.split(/\r?\n/);
  for (const l of linhas) {
    if (l.length !== 245 || !l.startsWith('01')) continue;
    const data = `${l.slice(2, 6)}-${l.slice(6, 8)}-${l.slice(8, 10)}`;
    datas.add(data);
    if (l.slice(24, 27).trim() !== '010' || !CODBDI_VISTA.has(l.slice(10, 12).trim())) continue;
    const ticker = l.slice(12, 24).trim().toUpperCase();
    const fatCot = Number(l.slice(210, 217)) || 1;
    const fechamento = Number(l.slice(108, 121)) / 100 / fatCot;
    const volumeFinanceiro = Number(l.slice(170, 188)) / 100;
    if (!ticker || !(fechamento > 0)) continue;
    if (!series[ticker]) series[ticker] = [];
    series[ticker].push({ data, fechamento, volumeFinanceiro });
  }
}

function desvioPadrao(valores) {
  if (valores.length < 2) return null;
  const media = valores.reduce((s, v) => s + v, 0) / valores.length;
  const variancia =
    valores.reduce((s, v) => s + (v - media) * (v - media), 0) / (valores.length - 1);
  return Math.sqrt(variancia);
}

function volatilidadeAnualizada(fechamentos, janela, minimoRetornos) {
  const trecho = fechamentos.slice(-(janela + 1));
  const retornos = [];
  for (let i = 1; i < trecho.length; i++) {
    if (trecho[i - 1] > 0) retornos.push(trecho[i] / trecho[i - 1] - 1);
  }
  if (retornos.length < minimoRetornos) return null;
  const dp = desvioPadrao(retornos);
  return dp === null ? null : Number((dp * Math.sqrt(252) * 100).toFixed(2));
}

export function calcularAgregados(series, datasOrdenadas) {
  const ultimas252 = new Set(datasOrdenadas.slice(-252));
  const totalPregoes252 = ultimas252.size;
  const saida = {};
  for (const [ticker, pontosBrutos] of Object.entries(series)) {
    const pontos = [...pontosBrutos].sort((a, b) => (a.data < b.data ? -1 : 1));
    const fechamentos = pontos.map((p) => p.fechamento);
    const mediaVolume = (janela) => {
      const trecho = pontos.slice(-janela);
      if (trecho.length === 0) return null;
      return Math.round(trecho.reduce((s, p) => s + p.volumeFinanceiro, 0) / trecho.length);
    };
    let pico = -Infinity;
    let drawdown = 0;
    for (const f of fechamentos.slice(-252)) {
      if (f > pico) pico = f;
      if (pico > 0) drawdown = Math.min(drawdown, f / pico - 1);
    }
    let retornosExtremos = 0;
    for (let i = 1; i < fechamentos.length; i++) {
      if (fechamentos[i - 1] > 0 && Math.abs(fechamentos[i] / fechamentos[i - 1] - 1) > 0.5) {
        retornosExtremos++;
      }
    }
    saida[ticker] = {
      ultimoPregao: pontos[pontos.length - 1].data,
      pregoesNegociados252: pontos.filter((p) => ultimas252.has(p.data)).length,
      totalPregoes252,
      volumeMedio30: mediaVolume(30),
      volumeMedio90: mediaVolume(90),
      volatilidade30: volatilidadeAnualizada(fechamentos, 30, 20),
      volatilidade90: volatilidadeAnualizada(fechamentos, 90, 60),
      volatilidade252: volatilidadeAnualizada(fechamentos, 252, 180),
      drawdown252: Number((drawdown * 100).toFixed(2)),
      retornosExtremos
    };
  }
  return saida;
}

/** Baixa os últimos 13 meses do COTAHIST mensal e agrega. fetchFn injetável. */
export async function buscarAgregadosMercado(fetchFn, hoje = new Date()) {
  const series = {};
  const datas = new Set();
  const meses = [];
  for (let r = 12; r >= 0; r--) {
    const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - r, 1));
    meses.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
  }
  let obtidos = 0;
  let ultimoErro = null;
  // Concorrência limitada (4) para não estourar tempo/memória da função.
  for (let i = 0; i < meses.length; i += 4) {
    const lote = meses.slice(i, i + 4);
    const resultados = await Promise.allSettled(
      lote.map(async ([ano, mes]) => {
        const resp = await fetchFn(urlCotahistMensal(ano, mes));
        if (!resp || !resp.ok) throw new Error(`B3 respondeu ${resp ? resp.status : 'sem resposta'} para ${mes}/${ano}.`);
        const buffer = Buffer.from(await resp.arrayBuffer());
        return extrairPrimeiroArquivoZip(buffer).conteudo.toString('latin1');
      })
    );
    for (const r of resultados) {
      if (r.status === 'fulfilled') {
        acumularCotahist(r.value, series, datas);
        obtidos++;
      } else {
        ultimoErro = r.reason;
      }
    }
  }
  if (obtidos < 6 || datas.size === 0) {
    throw new Error(
      `COTAHIST mensal insuficiente (${obtidos} meses). Último erro: ${ultimoErro ? ultimoErro.message : 'desconhecido'}`
    );
  }
  const datasOrdenadas = [...datas].sort();
  return {
    ate: datasOrdenadas[datasOrdenadas.length - 1],
    mesesObtidos: obtidos,
    fonte: 'B3 COTAHIST mensal (preços de fechamento não ajustados)',
    ativos: calcularAgregados(series, datasOrdenadas)
  };
}
