/**
 * Regressão 12/12/2026 (4) — após o deploy do pacote de cobertura,
 * Atualizar fundamentos → Confirmar reportava sucesso (965 gravados),
 * mas a Biblioteca zerava na hora e, ao recarregar, surgia o banner
 * "CORRUPÇÃO DETECTADA NO ARMAZENAMENTO LOCAL — GRAVAÇÃO BLOQUEADA".
 *
 * Causa raiz (reproduzida com o informe FII real 2026): 12 FIIs
 * reconciliados (XPML11, APXR11, ASRF11, ...) têm DY mensal negativo no
 * informe; a distribuição acumulada derivada ficou negativa e foi
 * gravada como DPA negativo na biblioteca. validateAtivo rejeita DPA
 * negativo e um único ativo inválido marcava o estado inteiro como
 * CORRUPTED na leitura — biblioteca vazia na tela, gravação bloqueada.
 *
 * Correção em camadas:
 * - parsers FII/FIAGRO: distribuição ≤ 0 vira ausência (null), nunca DPA
 *   negativo;
 * - validadorBases: DPA negativo/não-finito vira ausência com ressalva;
 * - executarImportacaoLote valida a biblioteca inteira com o mesmo
 *   validateAtivo da leitura ANTES de gravar — nunca mais "sucesso"
 *   gravando estado que a leitura julgaria corrompido;
 * - carregarEstado recupera o estado já gravado com DPA negativo
 *   (saneia para null e regrava), preservando biblioteca, cotações,
 *   fundamentos, carteira, associações manuais e exclusões — sem exigir
 *   backup. Corrupção real (classe inválida, JSON truncado) continua
 *   detectada e bloqueada.
 */
const store: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k: string, v: string) => { store[k] = String(v); },
  removeItem: (k: string) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach((k) => delete store[k]); }
};
(globalThis as any).window = { localStorage: (globalThis as any).localStorage, addEventListener: () => {} };

import {
  ServicePersistence,
  UNIFIED_STORAGE_KEY,
  LEGACY_KEY_BIB,
  sanearAtivoRecuperavel
} from '../src/services/storage';
import { criarPacoteZipOffline, processarBasesPublicasParaPrevia } from '../src/services/importacaoBasesPublicas';

let ok = 0;
let falhas = 0;
function assert(cond: boolean, id: string, msg: string) {
  if (cond) { ok++; console.log(`[APROVADO] ${id} — ${msg}`); }
  else { falhas++; console.log(`[REPROVADO] ${id} — ${msg}`); }
}

async function main() {
  // --- Estado de Rodrigo: biblioteca completa + fundamentos + carteira +
  // associação manual + exclusão registrada, e DPA negativo gravado pelo
  // pacote de cobertura em alguns FIIs.
  const estado = ServicePersistence.carregarEstado();
  assert(estado.biblioteca.length === 1395, 'RD1', `biblioteca semeada (${estado.biblioteca.length})`);
  for (const a of estado.biblioteca) {
    a.cotacao = 39.79;
    a.origem = 'CVM_FII';
    a.dataReferencia = '2026-11-01';
    if (a.ticker === 'PETR4') { a.lpa = 8.54; a.vpa = 32.26; a.dpa = 3.51; }
    if (a.ticker === 'XPML11') { a.vpa = 104.56; a.dpa = -0.495951611735999; }
    if (a.ticker === 'APXR11') { a.vpa = 77.43; a.dpa = -1.527133431536; }
  }
  const carteira = [{
    id: 'pos1', ticker: 'PETR4', qtd: 100, pm: 30.5,
    dataRegistro: '2026-12-01', observacao: ''
  }] as any;
  const vinculos = [{
    ticker: 'HGLG11', classe: 'FII', cnpj: '33.000.167/0001-01',
    origemVinculo: 'ASSOCIACAO_MANUAL',
    idPendenciaOrigem: 'pend_fii_33000167000101',
    identificadorOrigemVinculado: '33.000.167/0001-01',
    criadoEm: '2026-12-12T00:00:00.000Z'
  }] as any;
  const catalogoB3 = { versao: estado.catalogoB3?.versao || '', excluidos: ['XXXX11'] };
  // Grava direto no formato persistido (como o pacote de cobertura fez,
  // sem passar pela trava nova) nas chaves unificada e legada.
  const unified = {
    app: 'Plataforma Fundamentalista B3', schemaVersion: 1, version: '1.0.0-CC02.1.3',
    updatedAt: new Date().toISOString(),
    biblioteca: estado.biblioteca, carteira,
    fichasFinanceiras: estado.fichasFinanceiras, historicoFichas: [],
    lotesImportacao: [], vinculosManuais: vinculos, catalogoB3
  };
  store[UNIFIED_STORAGE_KEY] = JSON.stringify(unified);
  store[LEGACY_KEY_BIB] = JSON.stringify(estado.biblioteca);

  const recuperado = ServicePersistence.carregarEstado();
  assert(
    recuperado.biblioteca.length === 1395 && recuperado.statusIntegridade === 'HEALTHY',
    'RD2',
    `estado com DPA negativo RECUPERA sem backup: ${recuperado.biblioteca.length} ativos, ${recuperado.statusIntegridade}`
  );
  const xpml = recuperado.biblioteca.find((a) => a.ticker === 'XPML11');
  const petr = recuperado.biblioteca.find((a) => a.ticker === 'PETR4');
  assert(
    xpml?.dpa === null && xpml?.vpa === 104.56 && petr?.dpa === 3.51 && petr?.cotacao === 39.79,
    'RD3',
    `DPA negativo vira ausência, resto intacto (XPML11 dpa=${xpml?.dpa} vpa=${xpml?.vpa}; PETR4 dpa=${petr?.dpa})`
  );
  assert(
    recuperado.carteira.length === 1 &&
    recuperado.vinculosManuais?.length === 1 &&
    recuperado.catalogoB3?.excluidos.includes('XXXX11') === true,
    'RD4',
    'carteira e exclusões do catálogo preservadas na recuperação'
  );
  // Regravado saneado: reler o disco não encontra mais DPA negativo.
  const gravado = JSON.parse(store[UNIFIED_STORAGE_KEY]);
  assert(
    !gravado.biblioteca.some((a: any) => typeof a.dpa === 'number' && a.dpa < 0),
    'RD5',
    'estado regravado saneado no localStorage (sem DPA negativo)'
  );
  const recarregado = ServicePersistence.carregarEstado();
  assert(
    recarregado.biblioteca.length === 1395 && recarregado.statusIntegridade === 'HEALTHY',
    'RD6',
    'recarregar após recuperação: biblioteca íntegra, sem banner'
  );

  // --- Corrupção real continua detectada.
  const corrompido = JSON.parse(store[UNIFIED_STORAGE_KEY]);
  corrompido.biblioteca[0] = { ...corrompido.biblioteca[0], classe: 'ETF' };
  store[UNIFIED_STORAGE_KEY] = JSON.stringify(corrompido);
  const leituraCorrompida = ServicePersistence.carregarEstado();
  assert(
    leituraCorrompida.statusIntegridade === 'CORRUPTED' && leituraCorrompida.biblioteca.length === 0,
    'RD7',
    'classe inválida continua CORRUPTED (saneamento é só do DPA negativo conhecido)'
  );
  store[UNIFIED_STORAGE_KEY] = '{"app":"Plataforma Fundamentalista B3","biblioteca":[';
  const leituraTruncada = ServicePersistence.carregarEstado();
  assert(leituraTruncada.statusIntegridade === 'CORRUPTED', 'RD8', 'JSON truncado continua CORRUPTED');
  assert(
    sanearAtivoRecuperavel({ ticker: 'XPML11', dpa: -1 })?.dpa === null &&
    sanearAtivoRecuperavel({ ticker: 'XPML11', dpa: 1 }) === null &&
    sanearAtivoRecuperavel(null) === null,
    'RD9',
    'saneador só atua no DPA negativo finito'
  );

  // --- Ponta a ponta: informe FII com DY mensal negativo (formato real)
  // → prévia → confirmar → recarregar íntegro.
  ServicePersistence.limparTodasChaves();
  const base = ServicePersistence.carregarEstado();
  const meses = ['2026-09-01', '2026-10-01', '2026-11-01'];
  const geral = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Nome_Fundo_Classe;Codigo_ISIN;Segmento_Atuacao',
    ...meses.map((m) => `28.757.546/0001-00;${m};1;XP MALLS FDO INV IMOB FII RESP LIM;BRXPMLCTF000;Shoppings`)
  ].join('\n');
  const complemento = [
    'CNPJ_Fundo_Classe;Data_Referencia;Versao;Total_Numero_Cotistas;Valor_Ativo;Patrimonio_Liquido;Cotas_Emitidas;Valor_Patrimonial_Cotas;Percentual_Dividend_Yield_Mes',
    ...meses.map((m) => `28.757.546/0001-00;${m};1;100000;1000000000;1045630100;10000000;104.56301;-0.0016`)
  ].join('\n');
  const previa = await processarBasesPublicasParaPrevia({
    arquivos: [{
      nomeArquivo: 'inf_mensal_fii_2026.zip',
      conteudoBytes: criarPacoteZipOffline([
        { nomeArquivo: 'inf_mensal_fii_geral_2026.csv', conteudoTexto: geral },
        { nomeArquivo: 'inf_mensal_fii_complemento_2026.csv', conteudoTexto: complemento }
      ])
    }] as any,
    bibliotecaAtual: base.biblioteca as any,
    fichasAtuais: base.fichasFinanceiras as any
  });
  const itemXpml = previa.itensReconciliados.find((i) => i.ticker === 'XPML11');
  assert(
    !!itemXpml && itemXpml.ativoAtualizadoProposto?.dpa === null,
    'RD10',
    `DY mensal negativo não vira DPA negativo na prévia (dpa=${itemXpml?.ativoAtualizadoProposto?.dpa})`
  );
  const resConfirmar = ServicePersistence.executarImportacaoLote(
    previa.payloadCompativelPersistencia as any,
    { permitirParcial: true }
  );
  const depois = ServicePersistence.carregarEstado();
  assert(
    resConfirmar.success === true &&
    depois.biblioteca.length === 1395 &&
    depois.statusIntegridade === 'HEALTHY',
    'RD11',
    `confirmar → recarregar íntegro (${depois.biblioteca.length} ativos, ${depois.statusIntegridade})`
  );

  // --- Trava pré-gravação: lote com ativo inválido não grava nem
  // reporta sucesso, e o estado anterior fica intacto.
  const payloadInvalido: any = JSON.parse(JSON.stringify(previa.payloadCompativelPersistencia));
  payloadInvalido.bibliotecaAtualizada = payloadInvalido.bibliotecaAtualizada.map((a: any) =>
    a.ticker === 'XPML11' ? { ...a, dpa: -0.5 } : a
  );
  const resInvalido = ServicePersistence.executarImportacaoLote(payloadInvalido, { permitirParcial: true });
  const intacto = ServicePersistence.carregarEstado();
  assert(
    resInvalido.success === false &&
    intacto.biblioteca.length === 1395 &&
    intacto.statusIntegridade === 'HEALTHY',
    'RD12',
    `lote inválido barrado antes de gravar, estado intacto (${resInvalido.error?.slice(0, 60)}...)`
  );

  console.log(`\n${ok} aprovados, ${falhas} reprovados`);
  if (falhas > 0) process.exit(1);
}

main();
