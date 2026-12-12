/**
 * Fundamentos automáticos — URLs oficiais da CVM (dados abertos).
 * DFP anual mais recente completa, Informe Mensal FII do ano e Informe
 * Mensal FIAGRO do mês mais recente, recuando quando ainda não publicado.
 */
export function candidatosFundamentos(tipo, hoje = new Date()) {
  const ano = hoje.getUTCFullYear();
  const mes = hoje.getUTCMonth() + 1;
  if (tipo === 'dfp') {
    // DFP do ano X é entregue no início de X+1; até março o arquivo do ano
    // anterior ainda está incompleto, então o completo é o de dois anos atrás.
    const inicial = mes <= 3 ? ano - 2 : ano - 1;
    return [0, 1, 2].map((r) => ({
      competencia: `DFP ${inicial - r}`,
      nomeArquivo: `dfp_cia_aberta_${inicial - r}.zip`,
      url: `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${inicial - r}.zip`
    }));
  }
  if (tipo === 'fii') {
    return [0, 1].map((r) => ({
      competencia: `Informe FII ${ano - r}`,
      nomeArquivo: `inf_mensal_fii_${ano - r}.zip`,
      url: `https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${ano - r}.zip`
    }));
  }
  if (tipo === 'fiagro') {
    return [0, 1, 2, 3].map((r) => {
      const d = new Date(Date.UTC(ano, mes - 1 - r, 1));
      const comp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      return {
        competencia: `Informe FIAGRO ${comp.slice(4)}/${comp.slice(0, 4)}`,
        nomeArquivo: `inf_mensal_fiagro_${comp}.zip`,
        url: `https://dados.cvm.gov.br/dados/FIAGRO/DOC/INF_MENSAL/DADOS/inf_mensal_fiagro_${comp}.zip`
      };
    });
  }
  return [];
}

/** Tenta os candidatos em ordem; devolve a primeira resposta ZIP válida. */
export async function buscarFundamentoCvm(tipo, fetchFn, hoje = new Date()) {
  const candidatos = candidatosFundamentos(tipo, hoje);
  if (candidatos.length === 0) throw new Error(`Tipo de fundamento desconhecido: ${tipo}`);
  let ultimoErro = null;
  for (const c of candidatos) {
    let resposta;
    try {
      resposta = await fetchFn(c.url);
    } catch (e) {
      ultimoErro = e;
      continue;
    }
    if (!resposta || !resposta.ok || !resposta.body) {
      ultimoErro = new Error(`CVM respondeu ${resposta ? resposta.status : 'sem resposta'} para ${c.competencia}.`);
      continue;
    }
    // Confere a assinatura ZIP nos primeiros bytes antes de repassar.
    const leitor = resposta.body.getReader();
    const primeiro = await leitor.read();
    const bytes = primeiro.value || new Uint8Array();
    if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      ultimoErro = new Error(`Arquivo da CVM para ${c.competencia} não é um ZIP válido.`);
      try { await leitor.cancel(); } catch { /* ignora */ }
      continue;
    }
    return { ...c, leitor, primeiroChunk: bytes };
  }
  throw new Error(
    `Não foi possível obter ${tipo} da CVM. Último erro: ${ultimoErro ? ultimoErro.message : 'desconhecido'}`
  );
}
