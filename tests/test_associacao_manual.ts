/**
 * Suíte de testes — Tela de associação manual de pendências.
 * Cobre:
 *  AM1 — criar vínculo manual para pendência B3 (origem ASSOCIACAO_MANUAL,
 *         com ISIN/CNPJ copiados, data e id da pendência registrados).
 *  AM2 — vínculo aplicado faz o registro reconciliar com critério
 *         ASSOCIACAO_MANUAL_USUARIO (B3 por ISIN).
 *  AM3 — FIAGRO com múltiplas classes no mesmo CNPJ: o vínculo carrega o nome
 *         da classe e reconcilia a classe certa sem ISIN.
 *  AM4 — pendência DFP (CNPJ) reconcilia por associação manual.
 *  AM5 — segunda associação para o mesmo registro exige confirmação e, quando
 *         confirmada, substitui a anterior (nunca há duas ativas).
 *  AM6 — vincular a ativo de catálogo com ISIN divergente exige confirmação.
 *  AM7 — destino inexistente na biblioteca é erro, sem criar nada.
 *  AM8 — desfazer devolve o registro à pendência.
 *  AM9 — validação de vínculo carregado rejeita lixo (sem ticker, origem
 *         errada, ISIN inválido).
 *  AM10 — persistência: salvarEstado/carregarEstado preservam os vínculos
 *          manuais (sobrevivem a recarregar os dados locais).
 *  AM11 — resumo de pendências (pendentes/ativas/resolvidas).
 *  AM12 — pendência FII (CNPJ) reconcilia por associação manual.
 */
import {
  criarAssociacaoManual,
  aplicarAssociacaoManual,
  desfazerAssociacaoManual,
  calcularResumoAssociacoes,
  validarVinculoManual
} from '../src/services/associacoesManuais';
import {
  construirMapaVinculos,
  reconciliarRegistroB3,
  reconciliarCompanhiaDfpCvm,
  reconciliarFiiCvm,
  reconciliarFiagroCvm
} from '../src/services/importacaoBasesPublicas/reconciliador';
import { CATALOGO_PADRAO_B3, ServicePersistence } from '../src/services/storage';
import type { ItemPreviaImportacaoBasePublica } from '../src/services/importacaoBasesPublicas/types';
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

const BIBLIOTECA: AtivoFundamentalista[] = [
  ...CATALOGO_PADRAO_B3,
  // O catálogo padrão do storage só traz as 5 ações; os fundos do catálogo
  // homologado entram aqui como fixture para os testes de FII/FIAGRO.
  {
    ticker: 'HGLG11', nome: 'CSHG Logística FII', classe: 'FII',
    cotacao: 100.0, lpa: 0, vpa: 100.0, dpa: 1.0,
    origem: 'Catálogo Inicial Demonstrativo B3', dataReferencia: '2026-10-30'
  },
  {
    ticker: 'MXRF11', nome: 'Maxi Renda FII', classe: 'FII',
    cotacao: 10.0, lpa: 0, vpa: 10.0, dpa: 0.1,
    origem: 'Catálogo Inicial Demonstrativo B3', dataReferencia: '2026-10-30'
  },
  {
    ticker: 'SNAG11', nome: 'Suno Agro FIAGRO-Imobiliário', classe: 'FIAGRO',
    cotacao: 10.0, lpa: 0, vpa: 10.0, dpa: 0.1,
    origem: 'Catálogo Inicial Demonstrativo B3', dataReferencia: '2026-10-30'
  }
];

function pendenciaB3(): ItemPreviaImportacaoBasePublica {
  return {
    id: 'pend_b3_ZZZZ3',
    ticker: 'ZZZZ3',
    identificadorOrigem: 'BRZZZZACNOR0',
    isin: 'BRZZZZACNOR0',
    cnpj: null,
    nomeOrigem: 'EMPRESA FICTICIA',
    classe: null,
    status: 'PENDENTE_CORRESPONDENCIA',
    criterioReconciliacao: 'SEM_CORRESPONDENCIA',
    fontesCombinadas: ['B3_COTAHIST_DIARIO'],
    dataReferenciaCotacao: '2026-10-30',
    dataReferenciaContabil: null,
    alertaDatasDiferentes: false,
    camposAusentesPreservadosNull: [],
    ressalvas: ['Ativo B3 ZZZZ3 sem vínculo na Biblioteca.'],
    motivosRejeicao: []
  };
}

// ===========================================================================
// AM1 — criar vínculo manual para pendência B3
// ===========================================================================
{
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    res.ok && res.vinculo?.origemVinculo === 'ASSOCIACAO_MANUAL' && res.vinculo?.ticker === 'PETR4',
    'AM1.1', 'Vínculo manual criado com origem ASSOCIACAO_MANUAL',
    `ticker=${res.vinculo?.ticker}`
  );
  assert(
    res.vinculo?.isin === 'BRZZZZACNOR0' &&
      res.vinculo?.idPendenciaOrigem === 'pend_b3_ZZZZ3' &&
      res.vinculo?.identificadorOrigemVinculado === 'BRZZZZACNOR0' &&
      typeof res.vinculo?.criadoEm === 'string',
    'AM1.2', 'Vínculo registra ISIN, id da pendência, identificador e data',
    `criadoEm=${res.vinculo?.criadoEm}`
  );
  assert(
    res.precisaConfirmacao === false && res.avisos.length === 0,
    'AM1.3', 'Sem conflito, não exige confirmação extra'
  );
}

// ===========================================================================
// AM2 — vínculo aplicado reconcilia o registro B3 por ISIN
// ===========================================================================
{
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const mapa = construirMapaVinculos(BIBLIOTECA, lista);
  const rec = reconciliarRegistroB3(
    { ticker: 'ZZZZ3', isin: 'BRZZZZACNOR0', nomeResumido: 'WEG' } as never,
    mapa
  );
  assert(
    rec.reconciliado === true &&
      rec.criterio === 'ASSOCIACAO_MANUAL_USUARIO' &&
      rec.vinculo?.ticker === 'PETR4',
    'AM2.1', 'Registro B3 reconcilia por associação manual (ISIN)',
    `critério=${rec.criterio} → ${rec.vinculo?.ticker}`
  );
  // Sem o vínculo, o mesmo registro fica pendente.
  const mapaSem = construirMapaVinculos(BIBLIOTECA, []);
  const recSem = reconciliarRegistroB3(
    { ticker: 'ZZZZ3', isin: 'BRZZZZACNOR0', nomeResumido: 'WEG' } as never,
    mapaSem
  );
  assert(
    recSem.reconciliado === false && recSem.criterio === 'SEM_CORRESPONDENCIA',
    'AM2.2', 'Sem o vínculo, o registro continua pendente'
  );
}

// ===========================================================================
// AM3 — FIAGRO com múltiplas classes no mesmo CNPJ
// ===========================================================================
{
  const pendencia: ItemPreviaImportacaoBasePublica = {
    id: 'pend_fiagro_19.123.456/0001-77_SENIOR',
    ticker: null,
    identificadorOrigem: '19.123.456/0001-77 (FIAGRO MULTI CREDITO - CLASSE SENIOR)',
    isin: null,
    cnpj: '19.123.456/0001-77',
    nomeOrigem: 'FIAGRO MULTI CREDITO - CLASSE SENIOR',
    classe: 'FIAGRO',
    status: 'PENDENTE_CORRESPONDENCIA',
    criterioReconciliacao: 'SEM_CORRESPONDENCIA',
    fontesCombinadas: ['CVM_FIAGRO'],
    dataReferenciaCotacao: null,
    dataReferenciaContabil: '2026-09-01',
    alertaDatasDiferentes: false,
    camposAusentesPreservadosNull: [],
    ressalvas: ['FIAGRO com CNPJ repetido e classe sem ISIN exato.'],
    motivosRejeicao: []
  };
  const res = criarAssociacaoManual({
    pendencia,
    tickerDestino: 'SNAG11',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    res.ok === true &&
      res.vinculo?.nomeClasseFiagroEsperado === 'FIAGRO MULTI CREDITO - CLASSE SENIOR',
    'AM3.1', 'Vínculo FIAGRO carrega o nome da classe do registro',
    `classe=${res.vinculo?.nomeClasseFiagroEsperado}`
  );
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const mapa = construirMapaVinculos(BIBLIOTECA, lista);
  const rec = reconciliarFiagroCvm(
    {
      cnpjClasse: '19.123.456/0001-77',
      nomeClasse: 'FIAGRO MULTI CREDITO - CLASSE SENIOR',
      codigoIsin: null,
      conflitoMesmoCnpjClassesDiferentes: true
    } as never,
    mapa
  );
  assert(
    rec.reconciliado === true &&
      rec.criterio === 'ASSOCIACAO_MANUAL_USUARIO' &&
      rec.vinculo?.ticker === 'SNAG11',
    'AM3.2', 'Classe SENIOR reconcilia por associação manual sem ISIN',
    `critério=${rec.criterio}`
  );
  // A classe SUBORDINADA, com o mesmo CNPJ, NÃO reconcilia com esse vínculo.
  const recSub = reconciliarFiagroCvm(
    {
      cnpjClasse: '19.123.456/0001-77',
      nomeClasse: 'FIAGRO MULTI CREDITO - CLASSE SUBORDINADA',
      codigoIsin: null,
      conflitoMesmoCnpjClassesDiferentes: true
    } as never,
    mapa
  );
  assert(
    recSub.reconciliado === false,
    'AM3.3', 'Classe SUBORDINADA não reconcilia com o vínculo da SENIOR'
  );
}

// ===========================================================================
// AM4 — pendência DFP (CNPJ) reconcilia por associação manual
// ===========================================================================
{
  const pendencia: ItemPreviaImportacaoBasePublica = {
    id: 'pend_dfp_12.345.678/0001-95',
    ticker: null,
    identificadorOrigem: '12.345.678/0001-95',
    isin: null,
    cnpj: '12.345.678/0001-95',
    nomeOrigem: 'EMPRESA FICTICIA S.A.',
    classe: 'AÇÃO',
    status: 'PENDENTE_CORRESPONDENCIA',
    criterioReconciliacao: 'SEM_CORRESPONDENCIA',
    fontesCombinadas: ['CVM_DFP'],
    dataReferenciaCotacao: null,
    dataReferenciaContabil: '2025-12-31',
    alertaDatasDiferentes: false,
    camposAusentesPreservadosNull: [],
    ressalvas: ['Companhia sem vínculo de CNPJ.'],
    motivosRejeicao: []
  };
  const res = criarAssociacaoManual({
    pendencia,
    tickerDestino: 'VALE3',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(res.ok === true, 'AM4.1', 'Vínculo manual criado para pendência DFP');
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const mapa = construirMapaVinculos(BIBLIOTECA, lista);
  const rec = reconciliarCompanhiaDfpCvm(
    { cnpjCia: '12.345.678/0001-95', denomCia: 'EMPRESA FICTICIA S.A.' } as never,
    mapa
  );
  assert(
    rec.reconciliado === true &&
      rec.criterio === 'ASSOCIACAO_MANUAL_USUARIO' &&
      rec.vinculos[0]?.ticker === 'VALE3',
    'AM4.2', 'Companhia DFP reconcilia por associação manual (CNPJ)',
    `critério=${rec.criterio}`
  );
}

// ===========================================================================
// AM5 — segunda associação para o mesmo registro exige confirmação e substitui
// ===========================================================================
{
  const primeira = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  const lista1 = aplicarAssociacaoManual([], primeira.vinculo!);
  const segunda = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'VALE3',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: lista1
  });
  assert(
    segunda.ok === false &&
      segunda.precisaConfirmacao === true &&
      segunda.avisos.length > 0,
    'AM5.1', 'Segunda associação para o mesmo registro exige confirmação',
    segunda.avisos[0] || ''
  );
  const segundaConfirmada = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'VALE3',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: lista1,
    confirmarSubstituicao: true
  });
  assert(segundaConfirmada.ok === true, 'AM5.2', 'Com confirmação, a substituição é permitida');
  const lista2 = aplicarAssociacaoManual(lista1, segundaConfirmada.vinculo!);
  assert(
    lista2.length === 1 && lista2[0].ticker === 'VALE3',
    'AM5.3', 'Nunca há duas associações ativas para o mesmo registro',
    `ativas=${lista2.length} → ${lista2[0].ticker}`
  );
}

// ===========================================================================
// AM6 — ISIN/CNPJ do registro já apontam no catálogo para outro ticker
// ===========================================================================
{
  // (d) ISIN: o ISIN BRPETRACNPR6 é do catálogo da PETR4; vincular o registro
  // a VALE3 exige confirmação explícita.
  const pendenciaIsin: ItemPreviaImportacaoBasePublica = {
    ...pendenciaB3(),
    id: 'pend_b3_PETR4_ISIN',
    ticker: 'PETR4',
    identificadorOrigem: 'BRPETRACNPR6',
    isin: 'BRPETRACNPR6',
    nomeOrigem: 'PETROBRAS'
  };
  const resIsin = criarAssociacaoManual({
    pendencia: pendenciaIsin,
    tickerDestino: 'VALE3',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    resIsin.ok === false &&
      resIsin.precisaConfirmacao === true &&
      resIsin.avisos.some((a) => a.includes('PETR4')),
    'AM6.1', 'ISIN do catálogo apontando para outro ticker exige confirmação',
    resIsin.avisos.join(' | ')
  );
  // (d) CNPJ: o CNPJ 33.000.167/0001-01 é do catálogo da PETR4.
  const pendenciaCnpj: ItemPreviaImportacaoBasePublica = {
    id: 'pend_dfp_33.000.167/0001-01',
    ticker: null,
    identificadorOrigem: '33.000.167/0001-01',
    isin: null,
    cnpj: '33.000.167/0001-01',
    nomeOrigem: 'PETROBRAS',
    classe: 'AÇÃO',
    status: 'PENDENTE_CORRESPONDENCIA',
    criterioReconciliacao: 'SEM_CORRESPONDENCIA',
    fontesCombinadas: ['CVM_DFP'],
    dataReferenciaCotacao: null,
    dataReferenciaContabil: '2025-12-31',
    alertaDatasDiferentes: false,
    camposAusentesPreservadosNull: [],
    ressalvas: ['Companhia sem vínculo de CNPJ.'],
    motivosRejeicao: []
  };
  const resCnpj = criarAssociacaoManual({
    pendencia: pendenciaCnpj,
    tickerDestino: 'VALE3',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    resCnpj.ok === false &&
      resCnpj.precisaConfirmacao === true &&
      resCnpj.avisos.some((a) => a.includes('PETR')),
    'AM6.2', 'CNPJ do catálogo apontando para outro ticker exige confirmação',
    resCnpj.avisos.join(' | ')
  );
  // E o caminho legítimo (ISIN divergente do destino) NÃO exige confirmação:
  // é o caso normal — o registro está pendente justamente porque o ISIN dele
  // não está no catálogo.
  const resNormal = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    resNormal.ok === true && resNormal.precisaConfirmacao === false,
    'AM6.3', 'ISIN divergente do destino (caso normal) não exige confirmação'
  );
}

// ===========================================================================
// AM7 — destino inexistente na biblioteca é erro
// ===========================================================================
{
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'XXXX9',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(
    res.ok === false && res.precisaConfirmacao === false && typeof res.erro === 'string',
    'AM7.1', 'Destino inexistente não cria vínculo',
    res.erro || ''
  );
}

// ===========================================================================
// AM8 — desfazer devolve o registro à pendência
// ===========================================================================
{
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const { vinculos: aposDesfazer, removido } = desfazerAssociacaoManual(lista, 'pend_b3_ZZZZ3');
  assert(removido === true && aposDesfazer.length === 0, 'AM8.1', 'Desfazer remove a associação');
  const mapa = construirMapaVinculos(BIBLIOTECA, aposDesfazer);
  const rec = reconciliarRegistroB3(
    { ticker: 'ZZZZ3', isin: 'BRZZZZACNOR0', nomeResumido: 'WEG' } as never,
    mapa
  );
  assert(rec.reconciliado === false, 'AM8.2', 'Após desfazer, o registro volta a ficar pendente');
  const nada = desfazerAssociacaoManual([], 'pend_b3_INEXISTENTE');
  assert(nada.removido === false, 'AM8.3', 'Desfazer associação inexistente não remove nada');
}

// ===========================================================================
// AM9 — validação de vínculo carregado rejeita lixo
// ===========================================================================
{
  assert(validarVinculoManual(null).valido === false, 'AM9.1', 'null é inválido');
  assert(
    validarVinculoManual({ ticker: '', classe: 'AÇÃO', origemVinculo: 'ASSOCIACAO_MANUAL' })
      .valido === false,
    'AM9.2', 'Sem ticker é inválido'
  );
  assert(
    validarVinculoManual({ ticker: 'PETR4', classe: 'AÇÃO', origemVinculo: 'CATALOGO_HOMOLOGADO' })
      .valido === false,
    'AM9.3', 'Origem diferente de ASSOCIACAO_MANUAL é inválida'
  );
  assert(
    validarVinculoManual({
      ticker: 'PETR4', classe: 'AÇÃO', origemVinculo: 'ASSOCIACAO_MANUAL', isin: 'ISIN!!'
    }).valido === false,
    'AM9.4', 'ISIN inválido é rejeitado'
  );
  const bom = validarVinculoManual({
    ticker: 'petr4', classe: 'AÇÃO', origemVinculo: 'ASSOCIACAO_MANUAL',
    isin: 'BRZZZZACNOR0', criadoEm: '2026-12-10T12:00:00.000Z',
    idPendenciaOrigem: 'pend_b3_ZZZZ3', identificadorOrigemVinculado: 'BRZZZZACNOR0'
  });
  assert(
    bom.valido === true && bom.vinculo?.ticker === 'PETR4',
    'AM9.5', 'Vínculo válido é aceito (ticker normalizado para maiúsculas)'
  );
}

// ===========================================================================
// AM10 — persistência: vínculos sobrevivem a recarregar os dados locais
// ===========================================================================
{
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  const gravacao = ServicePersistence.salvarEstado({
    biblioteca: [],
    carteira: [],
    vinculosManuais: [res.vinculo!]
  });
  assert(
    gravacao.memoryOnly === true,
    'AM10.1', 'Gravação sob Bun fica no fallback em memória (sem localStorage)',
    `success=${gravacao.success} memoryOnly=${gravacao.memoryOnly}`
  );
  const carregado = ServicePersistence.carregarEstado();
  const achado = (carregado.vinculosManuais ?? []).find(
    (v) => v.idPendenciaOrigem === 'pend_b3_ZZZZ3'
  );
  assert(
    achado?.ticker === 'PETR4' && achado?.origemVinculo === 'ASSOCIACAO_MANUAL',
    'AM10.2', 'Vínculo manual sobrevive a recarregar os dados locais',
    `ticker=${achado?.ticker}`
  );
  // Gravação parcial SEM informar vínculos NÃO os apaga.
  const gravacaoParcial = ServicePersistence.salvarEstado({ biblioteca: [], carteira: [] });
  assert(
    gravacaoParcial.memoryOnly === true,
    'AM10.3', 'Gravação parcial também fica no fallback em memória sob Bun'
  );
  const carregado2 = ServicePersistence.carregarEstado();
  assert(
    (carregado2.vinculosManuais ?? []).some((v) => v.idPendenciaOrigem === 'pend_b3_ZZZZ3'),
    'AM10.4', 'Gravação parcial preserva os vínculos manuais já gravados'
  );
  // Limpeza do estado de teste.
  ServicePersistence.salvarEstado({ biblioteca: [], carteira: [], vinculosManuais: [] });
}

// ===========================================================================
// AM11 — resumo de pendências
// ===========================================================================
{
  const resumo = calcularResumoAssociacoes([pendenciaB3()], []);
  assert(
    resumo.pendentes === 1 && resumo.associacoesAtivas === 0 && resumo.resolvidas === 0,
    'AM11.1', 'Resumo inicial: 1 pendente, 0 ativas, 0 resolvidas'
  );
  const res = criarAssociacaoManual({
    pendencia: pendenciaB3(),
    tickerDestino: 'PETR4',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const resumoDepois = calcularResumoAssociacoes([], lista);
  assert(
    resumoDepois.pendentes === 0 && resumoDepois.associacoesAtivas === 1 && resumoDepois.resolvidas === 1,
    'AM11.2', 'Após vincular e reprocessar: 0 pendentes, 1 ativa, 1 resolvida'
  );
}

// ===========================================================================
// AM12 — pendência FII (CNPJ) reconcilia por associação manual
// ===========================================================================
{
  const pendencia: ItemPreviaImportacaoBasePublica = {
    id: 'pend_fii_12.345.678/0001-95',
    ticker: null,
    identificadorOrigem: '12.345.678/0001-95',
    isin: null,
    cnpj: '12.345.678/0001-95',
    nomeOrigem: 'FUNDO FICTICIO FII',
    classe: 'FII',
    status: 'PENDENTE_CORRESPONDENCIA',
    criterioReconciliacao: 'SEM_CORRESPONDENCIA',
    fontesCombinadas: ['CVM_FII'],
    dataReferenciaCotacao: null,
    dataReferenciaContabil: '2026-09-01',
    alertaDatasDiferentes: false,
    camposAusentesPreservadosNull: [],
    ressalvas: ['FII sem correspondência por ISIN ou CNPJ.'],
    motivosRejeicao: []
  };
  const res = criarAssociacaoManual({
    pendencia,
    tickerDestino: 'HGLG11',
    biblioteca: BIBLIOTECA,
    vinculosExistentes: []
  });
  assert(res.ok === true, 'AM12.1', 'Vínculo manual criado para pendência FII');
  const lista = aplicarAssociacaoManual([], res.vinculo!);
  const mapa = construirMapaVinculos(BIBLIOTECA, lista);
  const rec = reconciliarFiiCvm(
    { cnpjFundoClasse: '12.345.678/0001-95', codigoIsin: null, nomeFundoClasse: 'FUNDO FICTICIO FII' } as never,
    mapa
  );
  assert(
    rec.reconciliado === true &&
      rec.criterio === 'ASSOCIACAO_MANUAL_USUARIO' &&
      rec.vinculo?.ticker === 'HGLG11',
    'AM12.2', 'FII reconcilia por associação manual (CNPJ)',
    `critério=${rec.criterio}`
  );
}

console.log('================================================================');
console.log(`TOTAL: ${aprovados + reprovados} | APROVADO: ${aprovados} | REPROVADO: ${reprovados}`);
console.log('================================================================');
if (reprovados > 0) process.exit(1);
