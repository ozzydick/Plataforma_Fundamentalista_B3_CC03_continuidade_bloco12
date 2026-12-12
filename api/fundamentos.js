/**
 * GET /api/fundamentos?tipo=dfp|fii|fiagro — proxy de streaming para os
 * arquivos oficiais da CVM (dados abertos), sem configuração extra.
 * O navegador recebe o ZIP e o processa pelo mesmo pipeline de importação
 * manual (prévia, reconciliação por ISIN/CNPJ, associações manuais).
 * Cache CDN de 12h: fundamentos mudam no máximo uma vez por dia.
 */
import { buscarFundamentoCvm } from './_fundamentos.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ erro: 'Método não permitido.' });
    return;
  }
  const tipo = (req.query && req.query.tipo) || '';
  try {
    const achado = await buscarFundamentoCvm(tipo, (url) =>
      fetch(url, {
        headers: { 'User-Agent': 'PlataformaFundamentalistaB3/1.0' },
        signal: AbortSignal.timeout(50000)
      })
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${achado.nomeArquivo}"`);
    res.setHeader('X-Competencia', achado.competencia);
    res.setHeader('X-Fonte', achado.url);
    res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=86400');
    res.write(Buffer.from(achado.primeiroChunk));
    for (;;) {
      const { done, value } = await achado.leitor.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (e) {
    if (!res.headersSent) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({
        erro:
          'Não foi possível buscar os fundamentos na CVM agora. ' +
          'Seus dados atuais foram mantidos; tente de novo mais tarde ou use a importação manual.',
        detalhe: e && e.message ? e.message : String(e)
      });
    } else {
      res.destroy(e);
    }
  }
}
