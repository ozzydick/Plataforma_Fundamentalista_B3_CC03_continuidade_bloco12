/**
 * GET /api/mercado — agregados de liquidez/volatilidade/drawdown do
 * COTAHIST mensal oficial da B3 (últimos 13 meses), cache CDN de 12h.
 * Só agregados por ticker; nenhuma série gigante vai ao navegador.
 */
import { buscarAgregadosMercado } from './_mercado.js';

export const config = { maxDuration: 60 };

let cache = null;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ erro: 'Método não permitido.' });
    return;
  }
  try {
    if (!cache || Date.now() > cache.expiraEm) {
      const corpo = await buscarAgregadosMercado((url) =>
        fetch(url, {
          headers: { 'User-Agent': 'PlataformaFundamentalistaB3/1.0' },
          signal: AbortSignal.timeout(45000)
        })
      );
      cache = { expiraEm: Date.now() + 12 * 60 * 60 * 1000, corpo };
    }
    res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=86400');
    res.status(200).json(cache.corpo);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({
      erro:
        'Não foi possível buscar o histórico de negociação na B3 agora. ' +
        'Os demais dados foram mantidos; tente de novo mais tarde.',
      detalhe: e && e.message ? e.message : String(e)
    });
  }
}
