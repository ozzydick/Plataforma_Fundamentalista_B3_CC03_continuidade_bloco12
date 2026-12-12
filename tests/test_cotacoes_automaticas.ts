/**
 * Suíte — Cotação automática (COTAHIST diário B3 via /api/cotacoes).
 * Sem rede: fixtures construídas no próprio teste.
 *  COT1 — leitura válida (header/trailer/contagem, PREULT/FATCOT, ISIN).
 *  COT2 — recuo de fim de semana até o último pregão publicado.
 *  COT3 — arquivo inválido e falha de rede geram erro, sem dado parcial.
 *  COT4 — aplicação: atualiza quem negociou, mantém quem não negociou,
 *         conflito de ISIN não altera, contagens exatas.
 */
// @ts-ignore - módulo JS da função serverless, sem tipos
import { lerCotahistDiario, buscarCotahistRecente, extrairPrimeiroArquivoZip } from '../api/_cotahist.js';
import { aplicarCotacoes, ultimaDataCotacao } from '../src/services/cotacoesAutomaticas';
import { deflateRawSync } from 'node:zlib';
import type { AtivoFundamentalista } from '../src/types';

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

function linhaCotahist(opts: {
  data: string; bdi: string; ticker: string; tpMerc?: string;
  preUltCentavos: number; isin: string; fatCot?: number;
}): string {
  const chars = new Array(245).fill(' ');
  const por = (inicio: number, texto: string) => {
    for (let i = 0; i < texto.length; i++) chars[inicio + i] = texto[i];
  };
  const num = (inicio: number, largura: number, valor: number) =>
    por(inicio, String(valor).padStart(largura, '0'));
  por(0, '01');
  por(2, opts.data);
  por(10, opts.bdi);
  por(12, opts.ticker.padEnd(12, ' '));
  por(24, opts.tpMerc ?? '010');
  num(56, 13, opts.preUltCentavos); // PREABE
  num(69, 13, opts.preUltCentavos); // PREMAX
  num(82, 13, opts.preUltCentavos); // PREMIN
  num(95, 13, opts.preUltCentavos); // PREMED
  num(108, 13, opts.preUltCentavos); // PREULT
  num(210, 7, opts.fatCot ?? 1);
  por(230, opts.isin);
  return chars.join('');
}

function arquivoCotahist(data: string): string {
  const linhas = [
    '00COTAHIST.2026BOVESPA 20261211'.padEnd(245, ' '),
    linhaCotahist({ data, bdi: '02', ticker: 'PETR4', preUltCentavos: 3820, isin: 'BRPETRACNPR6' }),
    linhaCotahist({ data, bdi: '12', ticker: 'HGLG11', preUltCentavos: 16150, isin: 'BRHGLGCTF004' }),
    // fracionário e opção devem ficar fora
    linhaCotahist({ data, bdi: '96', ticker: 'PETR4F', tpMerc: '020', preUltCentavos: 3820, isin: 'BRPETRACNPR6' }),
    linhaCotahist({ data, bdi: '78', ticker: 'PETRA123', tpMerc: '070', preUltCentavos: 100, isin: 'BRPETR3A1234' })
  ];
  const trailer = ('99COTAHIST.2026BOVESPA 20261211' +
    String(linhas.length - 1).padStart(11, '0')).padEnd(245, ' ');
  return [...linhas, trailer].join('\n') + '\n';
}

// ZIP mínimo (deflate) para fixture, sem dependência externa.
function crc32(buf: Buffer): number {
  let tabela = (crc32 as any)._t;
  if (!tabela) {
    tabela = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tabela[n] = c >>> 0;
    }
    (crc32 as any)._t = tabela;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = tabela[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipFixture(nome: string, conteudo: string): Buffer {
  const dados = Buffer.from(conteudo, 'latin1');
  const comprimido = deflateRawSync(dados);
  const nomeBuf = Buffer.from(nome, 'latin1');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc32(dados), 14);
  local.writeUInt32LE(comprimido.length, 18);
  local.writeUInt32LE(dados.length, 22);
  local.writeUInt16LE(nomeBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc32(dados), 16);
  central.writeUInt32LE(comprimido.length, 20);
  central.writeUInt32LE(dados.length, 24);
  central.writeUInt16LE(nomeBuf.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nomeBuf.length, 12);
  eocd.writeUInt32LE(local.length + nomeBuf.length + comprimido.length, 16);
  return Buffer.concat([local, nomeBuf, comprimido, central, nomeBuf, eocd]);
}

function respostaOk(buffer: Buffer) {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () =>
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  };
}

// COT1 — leitura válida
{
  const r: any = lerCotahistDiario(arquivoCotahist('20261211'), '2026-12-11');
  assert(r.pregao === '2026-12-11', 'COT1.1', 'data do pregão lida do arquivo');
  assert(r.cotacoes['PETR4']?.preco === 38.2, 'COT1.2', 'PREULT em centavos convertido', String(r.cotacoes['PETR4']?.preco));
  assert(r.cotacoes['HGLG11']?.isin === 'BRHGLGCTF004', 'COT1.3', 'ISIN lido nas posições oficiais');
  assert(!r.cotacoes['PETR4F'] && !r.cotacoes['PETRA123'], 'COT1.4', 'fracionário e opção fora');
  const zip = zipFixture('COTAHIST_D11122026.TXT', arquivoCotahist('20261211'));
  const extraido = extrairPrimeiroArquivoZip(zip);
  assert(extraido.conteudo.toString('latin1').startsWith('00COTAHIST'), 'COT1.5', 'ZIP aberto sem dependência');
}

// COT2 — recuo de fim de semana (domingo 13/12/2026 → pregão de sexta 11/12)
{
  const zip = zipFixture('COTAHIST_D11122026.TXT', arquivoCotahist('20261211'));
  const fetchFn = async (url: string) =>
    url.includes('11122026') ? respostaOk(zip) : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
  const r: any = await buscarCotahistRecente(fetchFn as any, new Date(Date.UTC(2026, 11, 13)));
  assert(r.pregao === '2026-12-11', 'COT2.1', 'recua até o último pregão publicado', r.pregao);
  assert(r.total === 2, 'COT2.2', 'contagem exata de cotações à vista', String(r.total));
}

// COT3 — inválido / rede fora: erro explícito, sem parcial
{
  let erroInvalido = false;
  try {
    lerCotahistDiario('lixo\nsem layout\n', '2026-12-11');
  } catch {
    erroInvalido = true;
  }
  assert(erroInvalido, 'COT3.1', 'arquivo inválido é rejeitado');

  let erroRede = false;
  try {
    await buscarCotahistRecente((async () => { throw new Error('ECONNRESET'); }) as any,
      new Date(Date.UTC(2026, 11, 13)), 2);
  } catch (e: any) {
    erroRede = /Não foi possível obter/.test(e.message);
  }
  assert(erroRede, 'COT3.2', 'falha de rede vira erro claro após o recuo');
}

// COT4 — aplicação na biblioteca
{
  const biblioteca: AtivoFundamentalista[] = [
    { ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 0, lpa: null, vpa: null, dpa: null, origem: 'Catálogo', dataReferencia: '2026-12-12' },
    { ticker: 'VALE3', nome: 'Vale', classe: 'AÇÃO', cotacao: 62.4, cotacaoData: '2026-12-10', lpa: 7.2, vpa: 48, dpa: 5.1, origem: 'Manual', dataReferencia: '2026-10-30' },
    { ticker: 'HGLG11', nome: 'Patria Log', classe: 'FII', cotacao: 0, lpa: null, vpa: null, dpa: null, origem: 'Catálogo', dataReferencia: '2026-12-12' }
  ];
  const r = aplicarCotacoes(biblioteca, {
    pregao: '2026-12-11',
    cotacoes: {
      PETR4: { preco: 38.2, isin: 'BRPETRACNPR6' },
      HGLG11: { preco: 161.5, isin: 'BRXXXXCTF000' } // ISIN divergente do catálogo
    }
  });
  const petr = r.biblioteca.find((a) => a.ticker === 'PETR4')!;
  const vale = r.biblioteca.find((a) => a.ticker === 'VALE3')!;
  const hglg = r.biblioteca.find((a) => a.ticker === 'HGLG11')!;
  assert(petr.cotacao === 38.2 && petr.cotacaoData === '2026-12-11', 'COT4.1', 'quem negociou é atualizado com a data do pregão');
  assert(vale.cotacao === 62.4 && vale.cotacaoData === '2026-12-10', 'COT4.2', 'sem negociação mantém última cotação e a própria data');
  assert(hglg.cotacao === 0, 'COT4.3', 'ISIN divergente não é aplicado');
  assert(r.atualizados === 1 && r.semNegociacao === 1 && r.conflitos === 1,
    'COT4.4', 'contagens exatas (atualizados/sem negociação/conflitos)',
    `${r.atualizados}/${r.semNegociacao}/${r.conflitos}`);
  assert(ultimaDataCotacao(r.biblioteca) === '2026-12-11', 'COT4.5', 'última atualização visível é a do pregão aplicado');
}

console.log(`\nCotações automáticas: ${aprovados} aprovados, ${reprovados} reprovados`);
if (reprovados > 0) process.exit(1);
