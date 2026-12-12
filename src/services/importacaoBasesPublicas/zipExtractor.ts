/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ArquivoExtraidoZip {
  nomeArquivo: string;
  tamanhoComprimido: number;
  tamanhoDescompactado: number;
  codificacaoDetectada: 'UTF-8' | 'WINDOWS-1252';
  conteudoTexto: string;
}

export interface MetadadosEntradaZip {
  nomeArquivo: string;
  metodoCompressao: number; // 0 = STORED, 8 = DEFLATE
  tamanhoComprimido: number;
  tamanhoDescompactado: number;
  crc32Esperado: number;
  offsetHeaderLocal: number;
  offsetDadosComprimidos: number;
}

export interface FonteBinariaRandomAccess {
  nomeArquivo: string;
  tamanhoTotal: number;
  lerFatia(inicio: number, fim: number): Promise<Uint8Array>;
  criarStreamFatia(inicio: number, fim: number, tamanhoBlocoBytes?: number): ReadableStream<Uint8Array>;
}

/**
 * Mede o uso de memória atual do ambiente (Node.js process.memoryUsage ou performance.memory no navegador)
 */
export function obterUsoMemoriaAtualBytes(): number {
  try {
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      return process.memoryUsage().heapUsed;
    }
    const perfAny = typeof performance !== 'undefined' ? (performance as any) : null;
    if (perfAny && perfAny.memory && typeof perfAny.memory.usedJSHeapSize === 'number') {
      return perfAny.memory.usedJSHeapSize;
    }
  } catch {
    // fallback silencioso
  }
  return 0;
}

/**
 * Verifica se uma sequência de bytes é UTF-8 estritamente válida.
 * Permite ignorar até 3 bytes finais incompletos de sequência multi-byte na fronteira de um bloco.
 */
export function verificarSequenciaUtf8Valida(
  bytes: Uint8Array,
  ignorarSequenciaIncompletaNoFinal = true
): boolean {
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const b0 = bytes[i];
    if (b0 <= 0x7f) {
      i++;
      continue;
    }
    let extra = 0;
    if ((b0 & 0xe0) === 0xc0) {
      if (b0 < 0xc2) return false; // overlong
      extra = 1;
    } else if ((b0 & 0xf0) === 0xe0) {
      extra = 2;
    } else if ((b0 & 0xf8) === 0xf0) {
      if (b0 > 0xf4) return false;
      extra = 3;
    } else {
      return false;
    }

    if (i + extra >= len) {
      return ignorarSequenciaIncompletaNoFinal;
    }

    for (let j = 1; j <= extra; j++) {
      const bx = bytes[i + j];
      if ((bx & 0xc0) !== 0x80) return false;
    }
    i += extra + 1;
  }
  return true;
}

/**
 * Decodifica bytes de arquivos públicos da B3 / CVM:
 * Tenta UTF-8 estrito primeiro; se encontrar sequência inválida (comum em arquivos ISO-8859-1 / Windows-1252 da CVM e B3),
 * faz fallback automático para windows-1252 / iso-8859-1 preservando acentuação ("ÚLTIMO", "ORDINÁRIA", "AÇÕES", etc.).
 * CC03.3 — item médio 11: remove BOM inicial (U+FEFF em UTF-8, ou "ï»¿"
 * quando o BOM foi decodificado como windows-1252) para que o cabeçalho
 * do CSV seja reconhecido pelos parsers.
 */
export function decodificarBytesTextoPublico(bytes: Uint8Array): string {
  let texto: string;
  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    texto = utf8Decoder.decode(bytes);
  } catch {
    try {
      const winDecoder = new TextDecoder('windows-1252');
      texto = winDecoder.decode(bytes);
    } catch {
      const latin1Decoder = new TextDecoder('iso-8859-1');
      texto = latin1Decoder.decode(bytes);
    }
  }
  return removerBomInicialTexto(texto);
}

/**
 * CC03.3 — item médio 11: remove o BOM (Byte Order Mark) do início de um
 * texto já decodificado. Cobre U+FEFF (UTF-8/UTF-16) e a sequência "ï»¿"
 * (bytes EF BB BF lidos como windows-1252).
 */
export function removerBomInicialTexto(texto: string): string {
  if (texto.charCodeAt(0) === 0xfeff) return texto.slice(1);
  if (texto.startsWith('ï»¿')) return texto.slice(3);
  return texto;
}

/**
 * Implementação incremental de SHA-256 (FIPS 180-4) 100% offline em blocos de 64 bytes.
 * Permite calcular o hash SHA-256 de arquivos grandes em streaming sem carregar o arquivo inteiro na memória.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

export class CalculadorSha256Incremental {
  private h0 = 0x6a09e667;
  private h1 = 0xbb67ae85;
  private h2 = 0x3c6ef372;
  private h3 = 0xa54ff53a;
  private h4 = 0x510e527f;
  private h5 = 0x9b05688c;
  private h6 = 0x1f83d9ab;
  private h7 = 0x5be0cd19;
  private buffer = new Uint8Array(64);
  private bufferLength = 0;
  private bytesProcessados = 0;
  private w = new Uint32Array(64);

  update(chunk: Uint8Array): void {
    let offset = 0;
    const len = chunk.length;
    this.bytesProcessados += len;

    if (this.bufferLength > 0) {
      const falta = 64 - this.bufferLength;
      if (len < falta) {
        this.buffer.set(chunk, this.bufferLength);
        this.bufferLength += len;
        return;
      }
      this.buffer.set(chunk.subarray(0, falta), this.bufferLength);
      this.processarBloco64(this.buffer, 0);
      this.bufferLength = 0;
      offset = falta;
    }

    while (offset + 64 <= len) {
      this.processarBloco64(chunk, offset);
      offset += 64;
    }

    if (offset < len) {
      this.bufferLength = len - offset;
      this.buffer.set(chunk.subarray(offset, len), 0);
    }
  }

  private processarBloco64(bloco: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] =
        ((bloco[j] << 24) |
          (bloco[j + 1] << 16) |
          (bloco[j + 2] << 8) |
          bloco[j + 3]) >>>
        0;
    }

    for (let i = 16; i < 64; i++) {
      const v15 = w[i - 15];
      const s0 = (((v15 >>> 7) | (v15 << 25)) ^ ((v15 >>> 18) | (v15 << 14)) ^ (v15 >>> 3)) >>> 0;
      const v2 = w[i - 2];
      const s1 = (((v2 >>> 17) | (v2 << 15)) ^ ((v2 >>> 19) | (v2 << 13)) ^ (v2 >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = this.h0;
    let b = this.h1;
    let c = this.h2;
    let d = this.h3;
    let e = this.h4;
    let f = this.h5;
    let g = this.h6;
    let h = this.h7;

    for (let i = 0; i < 64; i++) {
      const S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.h0 = (this.h0 + a) >>> 0;
    this.h1 = (this.h1 + b) >>> 0;
    this.h2 = (this.h2 + c) >>> 0;
    this.h3 = (this.h3 + d) >>> 0;
    this.h4 = (this.h4 + e) >>> 0;
    this.h5 = (this.h5 + f) >>> 0;
    this.h6 = (this.h6 + g) >>> 0;
    this.h7 = (this.h7 + h) >>> 0;
  }

  digestHex(): string {
    const bitLenHi = Math.floor((this.bytesProcessados * 8) / 0x100000000);
    const bitLenLo = (this.bytesProcessados * 8) >>> 0;

    this.buffer[this.bufferLength++] = 0x80;
    if (this.bufferLength > 56) {
      while (this.bufferLength < 64) {
        this.buffer[this.bufferLength++] = 0;
      }
      this.processarBloco64(this.buffer, 0);
      this.bufferLength = 0;
    }

    while (this.bufferLength < 56) {
      this.buffer[this.bufferLength++] = 0;
    }

    const dv = new DataView(this.buffer.buffer, this.buffer.byteOffset, 64);
    dv.setUint32(56, bitLenHi, false);
    dv.setUint32(60, bitLenLo, false);
    this.processarBloco64(this.buffer, 0);

    const toHex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
    return (
      toHex(this.h0) +
      toHex(this.h1) +
      toHex(this.h2) +
      toHex(this.h3) +
      toHex(this.h4) +
      toHex(this.h5) +
      toHex(this.h6) +
      toHex(this.h7)
    );
  }
}

export function calcularSha256Bytes(bytes: Uint8Array, tamanhoBloco = 65536): string {
  const hasher = new CalculadorSha256Incremental();
  for (let offset = 0; offset < bytes.length; offset += tamanhoBloco) {
    hasher.update(bytes.subarray(offset, Math.min(offset + tamanhoBloco, bytes.length)));
  }
  return hasher.digestHex();
}

export async function calcularSha256FonteIncremental(
  fonte: FonteBinariaRandomAccess,
  tamanhoBloco = 65536,
  signal?: AbortSignal
): Promise<string> {
  // WebCrypto executa SHA-256 nativamente e evita dezenas de milhões de operações JS
  // para ZIPs grandes. Limite de 96 MiB mantém a cópia temporária previsível; acima disso,
  // preserva o caminho incremental sem materializar o arquivo inteiro.
  const cryptoNativo = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
  const LIMITE_WEBCRYPTO_BYTES = 96 * 1024 * 1024;
  if (cryptoNativo && fonte.tamanhoTotal > 0 && fonte.tamanhoTotal <= LIMITE_WEBCRYPTO_BYTES) {
    if (signal?.aborted) throw new Error('Operação cancelada pelo usuário durante o cálculo do hash SHA-256.');
    const bytes = await fonte.lerFatia(0, fonte.tamanhoTotal);
    if (signal?.aborted) throw new Error('Operação cancelada pelo usuário durante o cálculo do hash SHA-256.');
    // CORREÇÃO CC03.2 — item crítico 5a: `bytes` é Uint8Array<ArrayBufferLike> e o
    // tipo BufferSource do WebCrypto exige ArrayBuffer (não SharedArrayBuffer).
    // A cópia garante um ArrayBuffer próprio e mantém o hash idêntico.
    const bytesParaHash: Uint8Array<ArrayBuffer> = new Uint8Array(bytes);
    const digest = await cryptoNativo.digest('SHA-256', bytesParaHash);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const hasher = new CalculadorSha256Incremental();
  const stream = fonte.criarStreamFatia(0, fonte.tamanhoTotal, tamanhoBloco);
  const reader = stream.getReader();
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        throw new Error('Operação cancelada pelo usuário durante o cálculo do hash SHA-256.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        hasher.update(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return hasher.digestHex();
}

/**
 * Cria uma FonteBinariaRandomAccess sobre um Blob/File nativo (usando slice() sem jamais carregar
 * o arquivo inteiro via file.arrayBuffer()) ou sobre um Uint8Array em memória.
 */
export function criarFonteBinariaRandomAccess(params: {
  nomeArquivo: string;
  arquivoBlob?: Blob;
  conteudoBytes?: Uint8Array;
}): FonteBinariaRandomAccess {
  if (params.arquivoBlob) {
    const blob = params.arquivoBlob;
    return {
      nomeArquivo: params.nomeArquivo,
      tamanhoTotal: blob.size,
      async lerFatia(inicio: number, fim: number): Promise<Uint8Array> {
        const s = Math.max(0, Math.min(inicio, blob.size));
        const e = Math.max(s, Math.min(fim, blob.size));
        const fatiaBlob = blob.slice(s, e);
        if (typeof fatiaBlob.stream === 'function') {
          const reader = fatiaBlob.stream().getReader();
          const partes: Uint8Array[] = [];
          let total = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                partes.push(value);
                total += value.byteLength;
              }
            }
          } finally {
            reader.releaseLock();
          }
          if (partes.length === 1) return partes[0];
          const out = new Uint8Array(total);
          let pos = 0;
          for (const p of partes) {
            out.set(p, pos);
            pos += p.byteLength;
          }
          return out;
        }
        const ab = await fatiaBlob.arrayBuffer();
        return new Uint8Array(ab);
      },
      criarStreamFatia(
        inicio: number,
        fim: number,
        tamanhoBlocoBytes = 65536
      ): ReadableStream<Uint8Array> {
        const s = Math.max(0, Math.min(inicio, blob.size));
        const e = Math.max(s, Math.min(fim, blob.size));
        let cursor = s;
        return new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (cursor >= e) {
              controller.close();
              return;
            }
            const nextEnd = Math.min(cursor + tamanhoBlocoBytes, e);
            const sliceBlob = blob.slice(cursor, nextEnd);
            cursor = nextEnd;
            if (typeof sliceBlob.stream === 'function') {
              const r = sliceBlob.stream().getReader();
              try {
                while (true) {
                  const { done, value } = await r.read();
                  if (done) break;
                  if (value && value.byteLength > 0) {
                    controller.enqueue(value);
                  }
                }
              } finally {
                r.releaseLock();
              }
            } else {
              const ab = await sliceBlob.arrayBuffer();
              controller.enqueue(new Uint8Array(ab));
            }
            if (cursor >= e) {
              controller.close();
            }
          }
        });
      }
    };
  }

  const bytes = params.conteudoBytes || new Uint8Array(0);
  return {
    nomeArquivo: params.nomeArquivo,
    tamanhoTotal: bytes.byteLength,
    async lerFatia(inicio: number, fim: number): Promise<Uint8Array> {
      const s = Math.max(0, Math.min(inicio, bytes.byteLength));
      const e = Math.max(s, Math.min(fim, bytes.byteLength));
      return bytes.subarray(s, e);
    },
    criarStreamFatia(
      inicio: number,
      fim: number,
      tamanhoBlocoBytes = 65536
    ): ReadableStream<Uint8Array> {
      const s = Math.max(0, Math.min(inicio, bytes.byteLength));
      const e = Math.max(s, Math.min(fim, bytes.byteLength));
      let cursor = s;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (cursor >= e) {
            controller.close();
            return;
          }
          const nextEnd = Math.min(cursor + tamanhoBlocoBytes, e);
          const chunk = bytes.subarray(cursor, nextEnd);
          cursor = nextEnd;
          controller.enqueue(chunk);
          if (cursor >= e) {
            controller.close();
          }
        }
      });
    }
  };
}

/**
 * Calcula CRC-32 IEEE 802.3 incrementalmente ou de uma só vez
 */
export class CalculadorCrc32Incremental {
  private crc = 0xffffffff;

  update(bytes: Uint8Array): void {
    let c = this.crc;
    for (let i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (let j = 0; j < 8; j++) {
        c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
    }
    this.crc = c;
  }

  digest(): number {
    return (this.crc ^ 0xffffffff) >>> 0;
  }
}

function calcularCrc32(bytes: Uint8Array): number {
  const c = new CalculadorCrc32Incremental();
  c.update(bytes);
  return c.digest();
}

/**
 * Verifica se um buffer começa com a assinatura PK\x03\x04 de arquivo ZIP
 */
export function ehBufferZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Inspeciona os cabeçalhos de um arquivo ZIP de forma incremental (lendo apenas os últimos <= 64 KB
 * do Central Directory e os 30 bytes de cada Local File Header) sem carregar o arquivo inteiro na memória!
 */
export async function inspecionarCabecalhosZipIncremental(
  fonte: FonteBinariaRandomAccess
): Promise<{
  valido: boolean;
  entradas: MetadadosEntradaZip[];
  tamanhoComprimidoTotal: number;
  tamanhoDescompactadoEstimadoTotal: number;
  erro?: string;
}> {
  if (fonte.tamanhoTotal < 22) {
    return {
      valido: false,
      entradas: [],
      tamanhoComprimidoTotal: fonte.tamanhoTotal,
      tamanhoDescompactadoEstimadoTotal: 0,
      erro: 'Arquivo binário inválido ou truncado: tamanho inferior ao mínimo de um arquivo ZIP (22 bytes).'
    };
  }

  const head4 = await fonte.lerFatia(0, 4);
  if (!ehBufferZip(head4)) {
    return {
      valido: false,
      entradas: [],
      tamanhoComprimidoTotal: fonte.tamanhoTotal,
      tamanhoDescompactadoEstimadoTotal: 0,
      erro: 'Arquivo binário inválido ou corrompido: assinatura ZIP (PK\\x03\\x04) não encontrada.'
    };
  }

  const entradas: MetadadosEntradaZip[] = [];

  try {
    // Lê apenas a cauda do arquivo (máximo 65.557 bytes) para localizar o End of Central Directory (0x06054b50)
    const tailStart = Math.max(0, fonte.tamanhoTotal - 65557);
    const tailBytes = await fonte.lerFatia(tailStart, fonte.tamanhoTotal);
    const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);

    let eocdRelOffset = -1;
    for (let i = tailBytes.byteLength - 22; i >= 0; i--) {
      if (tailView.getUint32(i, true) === 0x06054b50) {
        eocdRelOffset = i;
        break;
      }
    }

    if (eocdRelOffset < 0) {
      return {
        valido: false,
        entradas: [],
        tamanhoComprimidoTotal: fonte.tamanhoTotal,
        tamanhoDescompactadoEstimadoTotal: 0,
        erro: 'Estrutura ZIP corrompida ou truncada: End of Central Directory (EOCD) não localizado.'
      };
    }

    const totalEntries = tailView.getUint16(eocdRelOffset + 10, true);
    const cdSize = tailView.getUint32(eocdRelOffset + 12, true);
    const cdOffset = tailView.getUint32(eocdRelOffset + 16, true);

    if (cdOffset + cdSize > fonte.tamanhoTotal) {
      return {
        valido: false,
        entradas: [],
        tamanhoComprimidoTotal: fonte.tamanhoTotal,
        tamanhoDescompactadoEstimadoTotal: 0,
        erro: 'Central Directory do arquivo ZIP aponta para fora dos limites do arquivo (ZIP truncado).'
      };
    }

    const cdBytes = await fonte.lerFatia(cdOffset, cdOffset + cdSize);
    const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);
    let ptr = 0;

    for (let idx = 0; idx < totalEntries; idx++) {
      if (ptr + 46 > cdBytes.byteLength || cdView.getUint32(ptr, true) !== 0x02014b50) {
        return {
          valido: false,
          entradas: [],
          tamanhoComprimidoTotal: fonte.tamanhoTotal,
          tamanhoDescompactadoEstimadoTotal: 0,
          erro: 'Cabeçalho do Central Directory ZIP corrompido ou truncado.'
        };
      }

      const compressionMethod = cdView.getUint16(ptr + 10, true);
      const crc32Esperado = cdView.getUint32(ptr + 16, true);
      const compSize = cdView.getUint32(ptr + 20, true);
      const uncompSize = cdView.getUint32(ptr + 24, true);
      const nameLen = cdView.getUint16(ptr + 28, true);
      const extraLen = cdView.getUint16(ptr + 30, true);
      const commentLen = cdView.getUint16(ptr + 32, true);
      const localHeaderOffset = cdView.getUint32(ptr + 42, true);

      if (ptr + 46 + nameLen > cdBytes.byteLength) {
        return {
          valido: false,
          entradas: [],
          tamanhoComprimidoTotal: fonte.tamanhoTotal,
          tamanhoDescompactadoEstimadoTotal: 0,
          erro: 'Nome de entrada no Central Directory ZIP truncado.'
        };
      }

      const nameBytes = cdBytes.subarray(ptr + 46, ptr + 46 + nameLen);
      const fileName = decodificarBytesTextoPublico(nameBytes);
      ptr += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/')) continue;

      if (localHeaderOffset + 30 > fonte.tamanhoTotal) {
        return {
          valido: false,
          entradas: [],
          tamanhoComprimidoTotal: fonte.tamanhoTotal,
          tamanhoDescompactadoEstimadoTotal: 0,
          erro: `Local File Header de "${fileName}" aponta para fora do arquivo ZIP.`
        };
      }

      const lfhBytes = await fonte.lerFatia(localHeaderOffset, localHeaderOffset + 30);
      const lfhView = new DataView(lfhBytes.buffer, lfhBytes.byteOffset, lfhBytes.byteLength);
      if (lfhView.getUint32(0, true) !== 0x04034b50) {
        return {
          valido: false,
          entradas: [],
          tamanhoComprimidoTotal: fonte.tamanhoTotal,
          tamanhoDescompactadoEstimadoTotal: 0,
          erro: `Assinatura do Local File Header inválida para a entrada "${fileName}".`
        };
      }

      const localNameLen = lfhView.getUint16(26, true);
      const localExtraLen = lfhView.getUint16(28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compSize;

      if (dataEnd > fonte.tamanhoTotal) {
        return {
          valido: false,
          entradas: [],
          tamanhoComprimidoTotal: fonte.tamanhoTotal,
          tamanhoDescompactadoEstimadoTotal: 0,
          erro: `Payload comprimido da entrada "${fileName}" truncado (${dataEnd} > ${fonte.tamanhoTotal}).`
        };
      }

      const cleanName = fileName.split('/').pop() || fileName;
      entradas.push({
        nomeArquivo: cleanName,
        metodoCompressao: compressionMethod,
        tamanhoComprimido: compSize,
        tamanhoDescompactado: uncompSize,
        crc32Esperado,
        offsetHeaderLocal: localHeaderOffset,
        offsetDadosComprimidos: dataStart
      });
    }

    const tamanhoDescompactadoEstimadoTotal = entradas.reduce(
      (acc, e) => acc + e.tamanhoDescompactado,
      0
    );

    // Proteção contra ZIP bombs e metadados que anunciam expansões impraticáveis.
    // Os limites são superiores aos cinco arquivos oficiais auditados (maior: COTAHIST anual, ~831 MB).
    const LIMITE_ENTRADA_DESCOMPACTADA = 1024 * 1024 * 1024; // 1 GiB por entrada
    const LIMITE_TOTAL_DESCOMPACTADO = 2 * 1024 * 1024 * 1024; // 2 GiB por ZIP
    const LIMITE_RAZAO_EXPANSAO = 1000;
    const entradaExcessiva = entradas.find((e) =>
      e.tamanhoDescompactado > LIMITE_ENTRADA_DESCOMPACTADA
    );
    if (entradaExcessiva) {
      return {
        valido: false,
        entradas: [],
        tamanhoComprimidoTotal: fonte.tamanhoTotal,
        tamanhoDescompactadoEstimadoTotal,
        erro: `Entrada ZIP excede o limite de 1 GiB: "${entradaExcessiva.nomeArquivo}".`
      };
    }
    if (tamanhoDescompactadoEstimadoTotal > LIMITE_TOTAL_DESCOMPACTADO) {
      return {
        valido: false,
        entradas: [],
        tamanhoComprimidoTotal: fonte.tamanhoTotal,
        tamanhoDescompactadoEstimadoTotal,
        erro: 'ZIP excede o limite total de 2 GiB descompactados.'
      };
    }
    const entradaComRazaoExcessiva = entradas.find((e) =>
      e.tamanhoDescompactado > 1024 * 1024 &&
      e.tamanhoDescompactado / Math.max(e.tamanhoComprimido, 1) > LIMITE_RAZAO_EXPANSAO
    );
    if (entradaComRazaoExcessiva) {
      return {
        valido: false,
        entradas: [],
        tamanhoComprimidoTotal: fonte.tamanhoTotal,
        tamanhoDescompactadoEstimadoTotal,
        erro: `Razão de expansão ZIP suspeita na entrada "${entradaComRazaoExcessiva.nomeArquivo}".`
      };
    }

    return {
      valido: true,
      entradas,
      tamanhoComprimidoTotal: fonte.tamanhoTotal,
      tamanhoDescompactadoEstimadoTotal
    };
  } catch (err: any) {
    return {
      valido: false,
      entradas: [],
      tamanhoComprimidoTotal: fonte.tamanhoTotal,
      tamanhoDescompactadoEstimadoTotal: 0,
      erro: `Falha ao inspecionar cabeçalhos do arquivo ZIP: ${err?.message || String(err)}`
    };
  }
}

/**
 * Cria um ReadableStream<Uint8Array> que descompacta incrementalmente uma entrada do ZIP
 * em blocos limitados (sem materializar o arquivo descompactado inteiro na memória) e valida o CRC-32 ao final.
 */
export function criarStreamDescompactadoEntradaZip(
  fonte: FonteBinariaRandomAccess,
  entrada: MetadadosEntradaZip,
  tamanhoBlocoBytes = 65536
): ReadableStream<Uint8Array> {
  if (entrada.metodoCompressao !== 0 && entrada.metodoCompressao !== 8) {
    throw new Error(
      `Método de compressão ZIP (${entrada.metodoCompressao}) não suportado na entrada "${entrada.nomeArquivo}".`
    );
  }

  const rawCompressedStream = fonte.criarStreamFatia(
    entrada.offsetDadosComprimidos,
    entrada.offsetDadosComprimidos + entrada.tamanhoComprimido,
    tamanhoBlocoBytes
  );

  let baseUncompressedStream: ReadableStream<Uint8Array>;
  if (entrada.metodoCompressao === 0) {
    baseUncompressedStream = rawCompressedStream;
  } else {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream nativo indisponível para descompactar entrada DEFLATE.');
    }
    const ds = new DecompressionStream('deflate-raw');
    baseUncompressedStream = rawCompressedStream.pipeThrough(
      ds as unknown as TransformStream<Uint8Array, Uint8Array>
    );
  }

  const crcCalc = new CalculadorCrc32Incremental();
  let bytesDescompactadosLidos = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  return new ReadableStream<Uint8Array>({
    start() {
      reader = baseUncompressedStream.getReader();
    },
    async pull(controller) {
      if (!reader) {
        controller.close();
        return;
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          if (bytesDescompactadosLidos !== entrada.tamanhoDescompactado) {
            controller.error(
              new Error(
                `Tamanho descompactado divergente em "${entrada.nomeArquivo}": esperado ${entrada.tamanhoDescompactado} bytes, lido ${bytesDescompactadosLidos} bytes.`
              )
            );
            return;
          }
          const crcFinal = crcCalc.digest();
          if (entrada.tamanhoDescompactado > 0 && crcFinal !== entrada.crc32Esperado) {
            controller.error(
              new Error(
                `Falha de integridade CRC-32 na descompactação de "${entrada.nomeArquivo}": esperado 0x${entrada.crc32Esperado.toString(16)}, obtido 0x${crcFinal.toString(16)}.`
              )
            );
            return;
          }
          reader.releaseLock();
          reader = null;
          controller.close();
          return;
        }

        if (value && value.byteLength > 0) {
          crcCalc.update(value);
          bytesDescompactadosLidos += value.byteLength;
          controller.enqueue(value);
        }
      } catch (err: any) {
        if (reader) {
          try {
            reader.releaseLock();
          } catch {
            // ignore
          }
          reader = null;
        }
        controller.error(
          new Error(
            `Erro durante a descompactação incremental de "${entrada.nomeArquivo}": ${
              err?.message || String(err)
            }`
          )
        );
      }
    },
    async cancel(reason) {
      if (reader) {
        try {
          await reader.cancel(reason);
        } catch {
          // ignore
        }
        reader = null;
      }
    }
  });
}

/**
 * Processa um ReadableStream<Uint8Array> linha a linha em blocos limitados (streaming real),
 * sem nunca concatenar o arquivo inteiro em string e sem usar split('\n') sobre o conteúdo completo.
 * Trata corretamente:
 * - Linhas que atravessam a fronteira entre dois blocos de bytes (fragmentoPendente).
 * - Caracteres UTF-8 multi-byte divididos na fronteira de chunk (TextDecoder com { stream: true }).
 * - Codificações UTF-8 e Windows-1252 / ISO-8859-1.
 * - Controle de limite de memória e cancelamento seguro via AbortSignal.
 */
export async function processarStreamLinhasIncremental(params: {
  stream: ReadableStream<Uint8Array>;
  tamanhoBatchLinhas?: number;
  limiteMemoriaBytes?: number;
  limiteLinhaBytes?: number;
  signal?: AbortSignal;
  onBatchLinhas: (
    linhas: string[],
    progresso: {
      bytesLidos: number;
      linhasProcessadas: number;
      blocosLidos: number;
      registrosCruzandoFronteira: number;
    }
  ) => Promise<void> | void;
}): Promise<{
  codificacaoDetectada: 'UTF-8' | 'WINDOWS-1252';
  /** CC03.3 — item médio 11: avisos de codificação (ex.: U+FFFD detectado). */
  avisosCodificacao: string[];
  totalBytesLidos: number;
  totalLinhasLidas: number;
  totalBlocosLidos: number;
  registrosCruzandoFronteiraBloco: number;
  buffersTemporariosLiberados: number;
  picoMemoriaBytes: number;
  cancelado: boolean;
}> {
  const tamanhoBatch = params.tamanhoBatchLinhas ?? 500;
  const limiteMemoria = params.limiteMemoriaBytes ?? 256 * 1024 * 1024;
  const limiteLinhaBytes = params.limiteLinhaBytes ?? 1024 * 1024;
  if (!Number.isInteger(tamanhoBatch) || tamanhoBatch < 1 || tamanhoBatch > 10000) {
    throw new Error('Tamanho de lote inválido. Configure entre 1 e 10.000 linhas.');
  }
  if (!Number.isFinite(limiteMemoria) || limiteMemoria < 16 * 1024 * 1024) {
    throw new Error('Limite de memória inválido. Configure pelo menos 16 MiB.');
  }
  if (!Number.isInteger(limiteLinhaBytes) || limiteLinhaBytes < 1024 || limiteLinhaBytes > limiteMemoria / 2) {
    throw new Error('Limite de linha inválido ou incompatível com o limite de memória.');
  }
  const reader = params.stream.getReader();

  let codificacaoDetectada: 'UTF-8' | 'WINDOWS-1252' | null = null;
  let decoder: TextDecoder | null = null;

  let fragmentoPendente = '';
  let batchLinhas: string[] = [];
  let bytesBatchEstimados = 0;
  let totalBytesLidos = 0;
  let totalLinhasLidas = 0;
  let totalBlocosLidos = 0;
  let registrosCruzandoFronteiraBloco = 0;
  let buffersTemporariosLiberados = 0;
  let picoMemoriaBytes = obterUsoMemoriaAtualBytes();
  const memInicial = picoMemoriaBytes;

  const atualizarMemoriaEVerificarLimite = (bytesAtivosExtras: number) => {
    const atual = obterUsoMemoriaAtualBytes();
    const estimado = Math.max(atual, memInicial + bytesAtivosExtras);
    if (estimado > picoMemoriaBytes) {
      picoMemoriaBytes = estimado;
    }
    const totalAtivoEstimado = bytesAtivosExtras + bytesBatchEstimados;
    if (totalAtivoEstimado > limiteMemoria) {
      throw new Error(
        `Orçamento de buffers excedido: ${totalAtivoEstimado} bytes estimados ultrapassaram ${limiteMemoria} bytes. Reduza o bloco ou o lote.`
      );
    }
  };

  try {
    // CC03.3 — item médio 11: detecção de codificação por AMOSTRA (até
    // 64 KB) em vez de só o primeiro chunk. Arquivos que começam em ASCII
    // puro e trazem acentos windows-1252 mais adiante eram decodificados
    // como UTF-8 e corrompidos silenciosamente ("ÚLTIMO" → "�LTIMO",
    // descartando linhas DFP). A amostra é validada como UTF-8 estrito;
    // se inválida, usa windows-1252. Limitação residual documentada: se
    // o primeiro byte não-ASCII surgir depois dos primeiros 64 KB, a
    // detecção ainda pode errar — nesse caso o aviso de U+FFFD abaixo
    // torna a falha visível em vez de silenciosa.
    const TAMANHO_AMOSTRA_CODIFICACAO = 65536;
    const filaAmostra: Uint8Array[] = [];
    let amostraTamanho = 0;
    let amostraEsgotouStream = false;
    while (amostraTamanho < TAMANHO_AMOSTRA_CODIFICACAO) {
      if (params.signal?.aborted) {
        await reader.cancel('Cancelado pelo usuário');
        return {
          codificacaoDetectada: 'UTF-8',
          avisosCodificacao: [],
          totalBytesLidos,
          totalLinhasLidas,
          totalBlocosLidos,
          registrosCruzandoFronteiraBloco,
          buffersTemporariosLiberados,
          picoMemoriaBytes,
          cancelado: true
        };
      }
      const leituraAmostra = await reader.read();
      if (leituraAmostra.done) {
        amostraEsgotouStream = true;
        break;
      }
      if (!leituraAmostra.value || leituraAmostra.value.byteLength === 0) continue;
      filaAmostra.push(leituraAmostra.value);
      amostraTamanho += leituraAmostra.value.byteLength;
    }
    {
      const amostraTotal = new Uint8Array(amostraTamanho);
      let deslocamento = 0;
      for (const parte of filaAmostra) {
        amostraTotal.set(parte, deslocamento);
        deslocamento += parte.byteLength;
      }
      const ehUtf8Amostra = verificarSequenciaUtf8Valida(
        amostraTotal,
        !amostraEsgotouStream
      );
      codificacaoDetectada = ehUtf8Amostra ? 'UTF-8' : 'WINDOWS-1252';
      decoder = new TextDecoder(ehUtf8Amostra ? 'utf-8' : 'windows-1252');
    }
    let ehPrimeiraLinha = true;
    const avisosCodificacao: string[] = [];

    while (true) {
      if (params.signal?.aborted) {
        await reader.cancel('Cancelado pelo usuário');
        batchLinhas.length = 0;
        fragmentoPendente = '';
        buffersTemporariosLiberados++;
        return {
          codificacaoDetectada: codificacaoDetectada || 'UTF-8',
          avisosCodificacao,
          totalBytesLidos,
          totalLinhasLidas,
          totalBlocosLidos,
          registrosCruzandoFronteiraBloco,
          buffersTemporariosLiberados,
          picoMemoriaBytes,
          cancelado: true
        };
      }

      let value: Uint8Array | undefined;
      if (filaAmostra.length > 0) {
        value = filaAmostra.shift();
      } else {
        if (amostraEsgotouStream) break;
        const leitura = await reader.read();
        if (leitura.done) break;
        value = leitura.value;
      }
      if (!value || value.byteLength === 0) continue;

      totalBlocosLidos++;
      totalBytesLidos += value.byteLength;

      atualizarMemoriaEVerificarLimite(value.byteLength + fragmentoPendente.length * 2);

      let textoChunk = decoder.decode(value, { stream: true });
      let cursor = 0;
      let idxQuebra = textoChunk.indexOf('\n', cursor);

      if (idxQuebra !== -1 && fragmentoPendente.length > 0) {
        registrosCruzandoFronteiraBloco++;
      }

      while (idxQuebra !== -1) {
        const pedaco = textoChunk.slice(cursor, idxQuebra);
        const linhaCompleta =
          fragmentoPendente.length > 0 ? fragmentoPendente + pedaco : pedaco;
        fragmentoPendente = '';

        let linhaLimpa = linhaCompleta.endsWith('\r')
          ? linhaCompleta.slice(0, -1)
          : linhaCompleta;

        // CC03.3 — item médio 11: remove o BOM da primeira linha e
        // sinaliza caracteres de substituição (U+FFFD), que indicam
        // decodificação com encoding errado, em vez de corromper em silêncio.
        if (ehPrimeiraLinha) {
          ehPrimeiraLinha = false;
          linhaLimpa = removerBomInicialTexto(linhaLimpa);
        }
        if (linhaLimpa.includes('\uFFFD') && avisosCodificacao.length === 0) {
          avisosCodificacao.push(
            'Caractere de substituição (U+FFFD) detectado no conteúdo: possível erro de codificação (arquivo pode não ser UTF-8 nem windows-1252); verifique acentos nas linhas afetadas.'
          );
        }

        totalLinhasLidas++;
        const bytesLinhaEstimados = linhaLimpa.length * 2;
        if (bytesLinhaEstimados > limiteLinhaBytes) {
          throw new Error(`Linha excede o limite configurado de ${limiteLinhaBytes} bytes estimados.`);
        }
        batchLinhas.push(linhaLimpa);
        bytesBatchEstimados += bytesLinhaEstimados;
        atualizarMemoriaEVerificarLimite(value.byteLength + textoChunk.length * 2 + fragmentoPendente.length * 2);

        if (batchLinhas.length >= tamanhoBatch) {
          await params.onBatchLinhas(batchLinhas, {
            bytesLidos: totalBytesLidos,
            linhasProcessadas: totalLinhasLidas,
            blocosLidos: totalBlocosLidos,
            registrosCruzandoFronteira: registrosCruzandoFronteiraBloco
          });
          batchLinhas = [];
          bytesBatchEstimados = 0;
          buffersTemporariosLiberados++;
        }

        cursor = idxQuebra + 1;
        idxQuebra = textoChunk.indexOf('\n', cursor);
      }

      if (cursor < textoChunk.length) {
        fragmentoPendente += textoChunk.slice(cursor);
        if (fragmentoPendente.length * 2 > limiteLinhaBytes) {
          throw new Error(`Linha sem delimitador excede o limite configurado de ${limiteLinhaBytes} bytes estimados.`);
        }
      }

      // Libera referência ao texto do chunk processado
      textoChunk = '';
      buffersTemporariosLiberados++;
    }

    // Flush final do TextDecoder
    if (decoder) {
      const restoDecoder = decoder.decode();
      if (restoDecoder) {
        fragmentoPendente += restoDecoder;
      }
    }

    if (fragmentoPendente.length > 0) {
      let ultimaLinha = fragmentoPendente.endsWith('\r')
        ? fragmentoPendente.slice(0, -1)
        : fragmentoPendente;
      // CC03.3 — item médio 11: BOM também pode estar na última linha
      // quando o arquivo tem uma única linha (sem quebra no final).
      if (ehPrimeiraLinha) {
        ehPrimeiraLinha = false;
        ultimaLinha = removerBomInicialTexto(ultimaLinha);
      }
      if (ultimaLinha.includes('\uFFFD') && avisosCodificacao.length === 0) {
        avisosCodificacao.push(
          'Caractere de substituição (U+FFFD) detectado no conteúdo: possível erro de codificação (arquivo pode não ser UTF-8 nem windows-1252); verifique acentos nas linhas afetadas.'
        );
      }
      if (ultimaLinha.length > 0) {
        totalLinhasLidas++;
        if (ultimaLinha.length * 2 > limiteLinhaBytes) {
          throw new Error(`Última linha excede o limite configurado de ${limiteLinhaBytes} bytes estimados.`);
        }
        batchLinhas.push(ultimaLinha);
        bytesBatchEstimados += ultimaLinha.length * 2;
      }
      fragmentoPendente = '';
    }

    if (batchLinhas.length > 0) {
      await params.onBatchLinhas(batchLinhas, {
        bytesLidos: totalBytesLidos,
        linhasProcessadas: totalLinhasLidas,
        blocosLidos: totalBlocosLidos,
        registrosCruzandoFronteira: registrosCruzandoFronteiraBloco
      });
      batchLinhas = [];
      bytesBatchEstimados = 0;
      buffersTemporariosLiberados++;
    }

    return {
      codificacaoDetectada: codificacaoDetectada || 'UTF-8',
      avisosCodificacao,
      totalBytesLidos,
      totalLinhasLidas,
      totalBlocosLidos,
      registrosCruzandoFronteiraBloco,
      buffersTemporariosLiberados,
      picoMemoriaBytes,
      cancelado: false
    };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

/**
 * Itera sobre as linhas de uma string de forma incremental usando indexOf('\n')
 * sem nunca criar um array com todas as linhas via split('\n')!
 */
export function iterarLinhasTextoIncremental(
  conteudo: string,
  onLinha: (linhaSemCr: string, numeroLinha1Based: number) => void
): number {
  // CC03.3 — item médio 11: remove o BOM inicial para que o cabeçalho do
  // CSV seja reconhecido pelos parsers (ex.: "\uFEFFCNPJ_CIA" virava uma
  // coluna desconhecida e o arquivo era rejeitado ou lido como nulo).
  const conteudoSemBom = removerBomInicialTexto(conteudo);
  let cursor = 0;
  let numLinha = 0;
  const len = conteudoSemBom.length;

  while (cursor < len) {
    let idx = conteudoSemBom.indexOf('\n', cursor);
    if (idx === -1) idx = len;
    let linha = conteudoSemBom.slice(cursor, idx);
    if (linha.endsWith('\r')) {
      linha = linha.slice(0, -1);
    }
    numLinha++;
    onLinha(linha, numLinha);
    cursor = idx + 1;
  }
  return numLinha;
}

/**
 * Extrai todos os arquivos .txt e .csv de um arquivo .ZIP 100% offline usando o motor incremental.
 */
export async function extrairArquivosDeZipOffline(
  zipBytes: Uint8Array,
  limiteMaterializacaoBytes = 32 * 1024 * 1024
): Promise<{ valido: boolean; arquivos: ArquivoExtraidoZip[]; erro?: string }> {
  if (!Number.isSafeInteger(limiteMaterializacaoBytes) || limiteMaterializacaoBytes < 1) {
    return { valido: false, arquivos: [], erro: 'Limite de materialização inválido.' };
  }

  const fonte = criarFonteBinariaRandomAccess({
    nomeArquivo: 'pacote.zip',
    conteudoBytes: zipBytes
  });

  const inspecao = await inspecionarCabecalhosZipIncremental(fonte);
  if (!inspecao.valido) {
    return {
      valido: false,
      arquivos: [],
      erro: inspecao.erro
    };
  }

  const arquivos: ArquivoExtraidoZip[] = [];
  let totalMaterializacaoEstimado = 0;
  try {
    for (const ent of inspecao.entradas) {
      const lower = ent.nomeArquivo.toLowerCase();
      if (!lower.endsWith('.txt') && !lower.endsWith('.csv')) continue;

      // Esta API retorna strings completas e, portanto, não é apropriada para bases históricas grandes.
      // O fluxo oficial de importação usa criarStreamDescompactadoEntradaZip + processarStreamLinhasIncremental.
      totalMaterializacaoEstimado += ent.tamanhoDescompactado;
      if (totalMaterializacaoEstimado > limiteMaterializacaoBytes) {
        throw new Error(
          `Extração integral bloqueada: os arquivos selecionados exigem ${totalMaterializacaoEstimado} bytes, acima do limite de ${limiteMaterializacaoBytes}. Use o validador incremental para ZIPs grandes.`
        );
      }

      const stream = criarStreamDescompactadoEntradaZip(fonte, ent);
      const linhasAcumuladas: string[] = [];
      const resStream = await processarStreamLinhasIncremental({
        stream,
        onBatchLinhas(batch) {
          for (let i = 0; i < batch.length; i++) {
            linhasAcumuladas.push(batch[i]);
          }
        }
      });

      arquivos.push({
        nomeArquivo: ent.nomeArquivo,
        tamanhoComprimido: ent.tamanhoComprimido,
        tamanhoDescompactado: ent.tamanhoDescompactado,
        codificacaoDetectada: resStream.codificacaoDetectada,
        conteudoTexto: linhasAcumuladas.join('\n')
      });
    }

    if (arquivos.length === 0) {
      return {
        valido: false,
        arquivos: [],
        erro: 'O arquivo ZIP não contém nenhum arquivo .CSV ou .TXT válido.'
      };
    }

    return { valido: true, arquivos };
  } catch (err: any) {
    return {
      valido: false,
      arquivos: [],
      erro: err?.message || String(err)
    };
  }
}

/**
 * Cria um buffer binário .ZIP padrão (STORED / método 0) a partir de uma lista de arquivos em memória.
 */
export function criarPacoteZipOffline(
  entradas: Array<{ nomeArquivo: string; conteudoTexto?: string; conteudoBytes?: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let currentOffset = 0;

  for (const ent of entradas) {
    const nameBytes = encoder.encode(ent.nomeArquivo);
    const dataBytes =
      ent.conteudoBytes !== undefined
        ? ent.conteudoBytes
        : encoder.encode(ent.conteudoTexto || '');
    const crc = calcularCrc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5541, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5541, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, currentOffset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    currentOffset += localHeader.length + dataBytes.length;
  }

  const cdSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entradas.length, true);
  ev.setUint16(10, entradas.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, currentOffset, true);
  ev.setUint16(20, 0, true);

  const totalLen = currentOffset + cdSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Cria um pacote ZIP comprimido via DEFLATE (método 8) usando CompressionStream('deflate-raw') nativo
 * para testar descompactação incremental de streams DEFLATE e simulação de corrupção no fluxo comprimido.
 */
export async function criarPacoteZipDeflateOffline(
  entradas: Array<{ nomeArquivo: string; conteudoBytes: Uint8Array }>
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let currentOffset = 0;

  for (const ent of entradas) {
    const nameBytes = encoder.encode(ent.nomeArquivo);
    const rawBytes = ent.conteudoBytes;
    const crc = calcularCrc32(rawBytes);

    let compBytes = rawBytes;
    let method = 0;
    if (typeof CompressionStream !== 'undefined') {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(new Uint8Array(rawBytes));
      writer.close();
      const resp = new Response(cs.readable);
      compBytes = new Uint8Array(await resp.arrayBuffer());
      method = 8;
    }

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5541, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5541, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, currentOffset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, compBytes);
    centralParts.push(centralHeader);
    currentOffset += localHeader.length + compBytes.length;
  }

  const cdSize = centralParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entradas.length, true);
  ev.setUint16(10, entradas.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, currentOffset, true);
  ev.setUint16(20, 0, true);

  const totalLen = currentOffset + cdSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}
