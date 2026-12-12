/**
 * GET /api/cotacoes — função serverless da Vercel (custo zero, sem chave).
 *
 * Busca o COTAHIST diário mais recente direto da B3 (fechamento do último
 * pregão, não tempo real) e devolve as cotações à vista para o botão
 * "Atualizar cotações" da Biblioteca. Cache em memória da instância por
 * 1 hora + Cache-Control da CDN: cliques repetidos não baixam o arquivo de
 * novo, e a data do pregão retornada é sempre a verdade exibida na tela.
 */
import { buscarCotahistRecente } from './_cotahist.js';

let cache = null; // { expiraEm, corpo }

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ erro: 'Método não permitido.' });
    return;
  }
  try {
    if (!cache || Date.now() > cache.expiraEm) {
      const resultado = await buscarCotahistRecente((url) =>
        fetch(url, {
          headers: { 'User-Agent': 'PlataformaFundamentalistaB3/1.0' },
          signal: AbortSignal.timeout(8000)
        })
      );
      cache = {
        expiraEm: Date.now() + 60 * 60 * 1000,
        corpo: {
          pregao: resultado.pregao,
          fonte: resultado.fonte,
          total: resultado.total,
          cotacoes: resultado.cotacoes
        }
      };
    }
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json(cache.corpo);
  } catch (e) {
    // Falha de rede/B3/arquivo inválido: erro claro, nenhum dado parcial.
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({
      erro:
        'Não foi possível buscar as cotações na B3 agora. ' +
        'Seus dados atuais foram mantidos; tente de novo mais tarde ou use a importação manual.',
      detalhe: e && e.message ? e.message : String(e)
    });
  }
}
