/**
 * Suíte de testes — Ampliação da biblioteca: catálogo completo B3/CVM
 * (todas as ações e todos os FIIs listados, pregão de referência 11/12/2026).
 * Cobre:
 *  CAT1 — contagens por classe e unicidade de ticker/ISIN.
 *  CAT2 — identidade sem valores inventados (cotação ausente, LPA/VPA/DPA nulos).
 *  CAT3 — biblioteca nova nasce completa.
 *  CAT4 — biblioteca existente recebe faltantes sem sobrescrever dados do usuário.
 *  CAT5 — ativo excluído pelo usuário não ressuscita nas aberturas seguintes.
 *  CAT6 — reconciliação além dos 8 originais (COTAHIST por ISIN, DFP por CNPJ,
 *         informe FII por ISIN/CNPJ) e proibição de vínculo por nome mantida.
 *  CAT7 — tickers reais fora do padrão antigo (0FEA11, LTEL3B) são válidos.
 *  CAT8 — ficha de FII só com identidade nasce 'outros', sem presumir 'tijolo'.
 */
import { CATALOGO_B3_COMPLETO, CATALOGO_B3_VERSAO } from '../src/services/catalogoB3';
import {
  ServicePersistence,
  ativosCatalogoB3,
  mesclarCatalogoB3,
  UNIFIED_STORAGE_KEY
} from '../src/services/storage';
import {
  VINCULOS_IDENTIDADE_OFICIAIS,
  construirMapaVinculos,
  reconciliarRegistroB3,
  reconciliarCompanhiaDfpCvm,
  reconciliarFiiCvm,
  reconciliarFiagroCvm
} from '../src/services/importacaoBasesPublicas/reconciliador';
import { normalizeTicker, validateAtivo } from '../src/services/validation';
import { gerarFichaPadraoAtivo } from '../src/services/calculation';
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

class LocalStorageMock {
  store: Record<string, string> = {};
  getItem(key: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
  }
}
const mockLS = new LocalStorageMock();
(globalThis as any).window = { localStorage: mockLS };
(globalThis as any).localStorage = mockLS;

// CAT1 — contagens e unicidade (pregão 11/12/2026; ver CATALOGO_B3_FONTES.md)
{
  const porClasse = (c: string) => CATALOGO_B3_COMPLETO.filter((a) => a.classe === c).length;
  assert(porClasse('AÇÃO') === 693, 'CAT1.1', '693 ações/units listadas', String(porClasse('AÇÃO')));
  assert(porClasse('FII') === 645, 'CAT1.2', '645 FIIs listados (incl. classes/subclasses)', String(porClasse('FII')));
  assert(porClasse('FIAGRO') === 57, 'CAT1.3', '57 FIAGROs listados (incl. classes/subclasses)', String(porClasse('FIAGRO')));
  assert(CATALOGO_B3_COMPLETO.length === 1395, 'CAT1.4', 'total de 1.395 ativos');
  const tickers = new Set(CATALOGO_B3_COMPLETO.map((a) => a.ticker));
  const isins = new Set(CATALOGO_B3_COMPLETO.map((a) => a.isin));
  assert(tickers.size === CATALOGO_B3_COMPLETO.length, 'CAT1.5', 'ticker único em todo o catálogo');
  assert(isins.size === CATALOGO_B3_COMPLETO.length, 'CAT1.6', 'ISIN único em todo o catálogo');
  assert(
    CATALOGO_B3_COMPLETO.every((a) => a.isin.length === 12 && a.nome.trim() !== ''),
    'CAT1.7',
    'todo ativo tem ISIN de 12 caracteres e nome oficial'
  );
  const semCnpj = CATALOGO_B3_COMPLETO.filter((a) => !a.cnpj).length;
  assert(semCnpj === 362, 'CAT1.8', '362 sem CNPJ ligado (campo ausente, nunca estimado)', String(semCnpj));
}

// CAT2 — identidade sem valores inventados
{
  const ativos = ativosCatalogoB3();
  assert(
    ativos.every((a) => a.cotacao === 0 && a.lpa === null && a.vpa === null && a.dpa === null),
    'CAT2.1',
    'seed só com identidade: cotação ausente (0) e LPA/VPA/DPA nulos'
  );
  assert(
    ativos.every((a) => validateAtivo(a).valido),
    'CAT2.2',
    'todos os ativos do catálogo passam na validação da biblioteca'
  );
}

// CAT3 — biblioteca nova nasce completa
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  const estado = ServicePersistence.carregarEstado();
  assert(estado.biblioteca.length === 1395, 'CAT3.1', 'primeira execução semeia o catálogo completo', String(estado.biblioteca.length));
  assert(estado.catalogoB3?.versao === CATALOGO_B3_VERSAO, 'CAT3.2', 'versão do catálogo registrada');
  const deNovo = ServicePersistence.carregarEstado();
  assert(deNovo.biblioteca.length === 1395, 'CAT3.3', 'reabrir não duplica ativos');
}

// CAT4 — biblioteca existente: faltantes entram, dados do usuário vencem
{
  mockLS.clear();
  ServicePersistence.limparTodasChaves();
  const minha: AtivoFundamentalista[] = [
    {
      ticker: 'PETR4', nome: 'Petrobras (meu cadastro)', classe: 'AÇÃO',
      cotacao: 41.23, lpa: 6.5, vpa: 32.1, dpa: 4.4,
      origem: 'Importação COTAHIST', dataReferencia: '2026-12-11'
    },
    {
      ticker: 'XYZW11', nome: 'Fundo meu fora do catálogo', classe: 'FII',
      cotacao: 99.9, lpa: null, vpa: 100, dpa: 1,
      origem: 'Manual', dataReferencia: '2026-12-01'
    }
  ];
  mockLS.setItem(UNIFIED_STORAGE_KEY, JSON.stringify({
    app: 'Plataforma Fundamentalista B3', schemaVersion: 1,
    version: '1.0.0-CC02.1.3', updatedAt: new Date().toISOString(),
    biblioteca: minha, carteira: []
  }));
  const estado = ServicePersistence.carregarEstado();
  const petr4 = estado.biblioteca.find((a) => a.ticker === 'PETR4');
  assert(
    petr4?.cotacao === 41.23 && petr4?.nome === 'Petrobras (meu cadastro)',
    'CAT4.1',
    'ativo existente não é sobrescrito pela migração'
  );
  assert(
    estado.biblioteca.some((a) => a.ticker === 'XYZW11'),
    'CAT4.2',
    'ativo fora do catálogo é preservado'
  );
  assert(
    estado.biblioteca.length === 1395 + 1,
    'CAT4.3',
    'faltantes do catálogo foram acrescentados',
    String(estado.biblioteca.length)
  );
  const tickers = estado.biblioteca.map((a) => a.ticker);
  assert(new Set(tickers).size === tickers.length, 'CAT4.4', 'sem duplicar ticker na migração');
}

// CAT5 — exclusão não ressuscita
{
  const estado = ServicePersistence.carregarEstado();
  const semWege = estado.biblioteca.filter((a) => a.ticker !== 'WEGE3');
  ServicePersistence.registrarExclusaoCatalogoB3('WEGE3');
  ServicePersistence.salvarEstado({ biblioteca: semWege, carteira: estado.carteira });
  const reaberto = ServicePersistence.carregarEstado();
  assert(
    !reaberto.biblioteca.some((a) => a.ticker === 'WEGE3'),
    'CAT5.1',
    'WEGE3 excluído não volta ao reabrir'
  );
  // Mesmo simulando uma nova versão do catálogo, a exclusão é respeitada.
  const mescla = mesclarCatalogoB3(reaberto.biblioteca, reaberto.catalogoB3?.excluidos ?? []);
  assert(
    !mescla.biblioteca.some((a) => a.ticker === 'WEGE3'),
    'CAT5.2',
    'mescla de nova versão respeita a lista de excluídos'
  );
}

// CAT6 — reconciliação além dos 8 originais, sem vínculo por nome
{
  assert(VINCULOS_IDENTIDADE_OFICIAIS.length === 1395, 'CAT6.1', 'vínculos de identidade para todo o catálogo');
  const mapa = construirMapaVinculos(ativosCatalogoB3());

  const b3 = reconciliarRegistroB3(
    { ticker: 'WEGE3', isin: 'BRWEGEACNOR0', nomeResumido: 'WEG' } as any,
    mapa
  );
  assert(b3.reconciliado && b3.vinculo?.ticker === 'WEGE3', 'CAT6.2', 'COTAHIST reconcilia WEGE3 por ISIN');

  const dfp = reconciliarCompanhiaDfpCvm(
    { cnpjCia: '84.429.695/0001-11', denomCia: 'WEG S.A.' } as any,
    mapa
  );
  assert(
    dfp.reconciliado && dfp.vinculos.some((v) => v.ticker === 'WEGE3'),
    'CAT6.3',
    'DFP reconcilia WEG por CNPJ vinculado'
  );

  const fii = reconciliarFiiCvm(
    { codigoIsin: 'BRKNCRCTF000', cnpjFundoClasse: '16.706.958/0001-32', nomeFundoClasse: 'KINEA RENDIMENTOS' } as any,
    mapa
  );
  assert(fii.reconciliado && fii.vinculo?.ticker === 'KNCR11', 'CAT6.4', 'informe FII reconcilia KNCR11 por ISIN');

  const porNome = reconciliarRegistroB3(
    { ticker: 'ZZZZ3', isin: 'BRZZZZACNOR0', nomeResumido: 'WEG' } as any,
    mapa
  );
  assert(!porNome.reconciliado, 'CAT6.5', 'nome parecido nunca reconcilia (proibição mantida)');

  const hglg = VINCULOS_IDENTIDADE_OFICIAIS.find((v) => v.ticker === 'HGLG11');
  assert(hglg?.modalidadeFiiConfirmada === 'tijolo', 'CAT6.6', 'homologados CC03.1 prevalecem (HGLG11 tijolo)');
}

// CAT7 — tickers reais fora do padrão antigo
{
  assert(normalizeTicker('0FEA11') === '0FEA11', 'CAT7.1', 'ticker iniciado por dígito é aceito');
  assert(normalizeTicker('LTEL3B') === 'LTEL3B', 'CAT7.2', 'ticker com sufixo de classe é aceito');
  assert(normalizeTicker('PETR4') === 'PETR4', 'CAT7.3', 'ticker comum continua aceito');
  assert(normalizeTicker('PETR') === null, 'CAT7.4', 'ticker sem dígito continua rejeitado');
}

// CAT8 — ficha de FII só com identidade
{
  const kncr = ativosCatalogoB3().find((a) => a.ticker === 'KNCR11')!;
  const ficha = gerarFichaPadraoAtivo(kncr);
  assert(
    ficha.dadosFII?.modalidade === 'outros',
    'CAT8.1',
    "FII aguardando importação nasce 'outros', sem presumir 'tijolo'"
  );
}

// CAT9 — FIAGROs: auditoria, reclassificação, reconciliação e ficha
{
  const fiagros = CATALOGO_B3_COMPLETO.filter((a) => a.classe === 'FIAGRO');
  const fiis = new Set(CATALOGO_B3_COMPLETO.filter((a) => a.classe === 'FII').map((a) => a.ticker));
  assert(fiagros.every((a) => !fiis.has(a.ticker)), 'CAT9.1', 'nenhum FIAGRO classificado como FII');
  assert(
    ['SNAG11','KNCA11','VGIA11','AGBI15','HCRA13','HCRA20','HCRA21','AERR11','AERR15','AERR16']
      .every((t) => fiagros.some((a) => a.ticker === t)),
    'CAT9.2', 'classes/subclasses FIAGRO presentes (AGBI15, HCRA13/20/21, AERR11/15/16)'
  );
  assert(fiagros.filter((a) => !a.cnpj).length === 21, 'CAT9.3', '21 FIAGROs sem CNPJ da classe no informe (ausente, não estimado)');
  const comSetor = CATALOGO_B3_COMPLETO.filter((a) => a.classe === 'AÇÃO' && a.setor).length;
  assert(comSetor === 502, 'CAT9.4', '502 ações com segmento oficial B3', String(comSetor));

  // Reclassificação FII→FIAGRO preservando dados do usuário.
  const errada: AtivoFundamentalista[] = [{
    ticker: 'KNCA11', nome: 'Meu cadastro', classe: 'FII', cotacao: 101.5,
    lpa: null, vpa: 99, dpa: 1.2, origem: 'Manual', dataReferencia: '2026-12-01'
  }];
  const mescla = mesclarCatalogoB3(errada, []);
  const knca = mescla.biblioteca.find((a) => a.ticker === 'KNCA11')!;
  assert(
    knca.classe === 'FIAGRO' && knca.cotacao === 101.5 && knca.nome === 'Meu cadastro' &&
      mescla.reclassificados === 1,
    'CAT9.5', 'reclassificação FII→FIAGRO preserva cotação/nome/dados'
  );
  const mesclaExcl = mesclarCatalogoB3([], ['KNCA11']);
  assert(!mesclaExcl.biblioteca.some((a) => a.ticker === 'KNCA11'), 'CAT9.6', 'FIAGRO excluído não ressuscita');

  const mapa = construirMapaVinculos(ativosCatalogoB3());
  const kncaCat = fiagros.find((a) => a.ticker === 'KNCA11')!;
  const rec = reconciliarFiagroCvm(
    { codigoIsin: kncaCat.isin, cnpjClasse: kncaCat.cnpj || '00.000.000/0001-00', nomeClasse: 'X' } as any,
    mapa
  );
  assert(rec.reconciliado && rec.vinculo?.ticker === 'KNCA11', 'CAT9.7', 'informe FIAGRO reconcilia KNCA11 por ISIN (além do SNAG11)');
  const b3 = reconciliarRegistroB3({ ticker: 'KNCA11', isin: kncaCat.isin, nomeResumido: 'KINEA' } as any, mapa);
  assert(b3.reconciliado && b3.vinculo?.classe === 'FIAGRO', 'CAT9.8', 'COTAHIST reconhece FIAGRO além do SNAG11');

  const ficha = gerarFichaPadraoAtivo(ativosCatalogoB3().find((a) => a.ticker === 'KNCA11')!);
  assert(
    ficha.dadosFIAGRO?.tipoFiagro === 'Não classificado',
    'CAT9.9', "ficha FIAGRO nova nasce 'Não classificado', sem presumir CRA"
  );
}

console.log(`\nCatálogo B3: ${aprovados} aprovados, ${reprovados} reprovados`);
if (reprovados > 0) process.exit(1);
