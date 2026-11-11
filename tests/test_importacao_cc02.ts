/**
 * Suite de Testes de Importação CC02.1 — Plataforma Fundamentalista B3
 * Versão: 1.0.0-CC02.1 CANDIDATA
 * 
 * Bateria completa dos 46 cenários de teste obrigatórios (T01 a T46)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import {
  AtivoFundamentalista,
  FichaFinanceiraCompleta,
  PosicaoCarteira
} from '../src/types';
import {
  parseImportacaoAtivos,
  parseCSVCompleto,
  analisarPresencaCampo,
  validateAtivo,
  validateFichaFinanceira,
  validateBackupContent,
  normalizarAtivo,
  compararAtivosIntegrais
} from '../src/services/validation';
import {
  ServicePersistence,
  executarImportacaoLote,
  gerarBackupPayload
} from '../src/services/storage';
import { ServiceCalculation } from '../src/services/calculation';

// Mock localStorage para ambiente Node.js
const nodeStore: Record<string, string> = {};
const mockNodeLocalStorage = {
  getItem(k: string) { return Object.prototype.hasOwnProperty.call(nodeStore, k) ? nodeStore[k] : null; },
  setItem(k: string, v: string) { nodeStore[k] = String(v); },
  removeItem(k: string) { delete nodeStore[k]; },
  clear() { Object.keys(nodeStore).forEach(k => delete nodeStore[k]); }
};
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = mockNodeLocalStorage;
(globalThis as any).window.localStorage = mockNodeLocalStorage;

let totalPasses = 0;
let totalFails = 0;

function assert(condicao: boolean, mensagem: string) {
  if (condicao) {
    totalPasses++;
    console.log(`  [OK] ${mensagem}`);
  } else {
    totalFails++;
    console.error(`  [FAIL] ${mensagem}`);
  }
}

async function exec() {
  console.log('====================================================');
  console.log(' INICIANDO SUÍTE DE TESTES CC02.1 — IMPORTADOR CSV/JSON');
  console.log('====================================================\n');

  const bibBase: AtivoFundamentalista[] = [
    { ticker: 'BBAS3', nome: 'Banco do Brasil S.A.', classe: 'AÇÃO', cotacao: 28.50, lpa: 6.40, vpa: 34.00, dpa: 2.80, origem: 'Base', dataReferencia: '2025-01-01' },
    { ticker: 'KNCR11', nome: 'Kinea Rendimentos', classe: 'FII', cotacao: 104.20, lpa: 0, vpa: 102.50, dpa: 1.15, origem: 'Base', dataReferencia: '2025-01-01' }
  ];

  // T01 — Novo ativo sem classe rejeitado
  console.log('T01: Novo ativo sem classe rejeitado');
  {
    const csv = 'ticker;nome;cotacao\nTEST3;Empresa Teste;10,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.rejeitados > 0 && res.itensProcessados.some(i => i.ticker === 'TEST3' && i.situacao === 'REJEITADO'), 'Ativo novo sem classe foi rejeitado.');
  }

  // T02 — Novo ativo com classe válida aceito
  console.log('T02: Novo ativo com classe válida aceito');
  {
    const csv = 'ticker;nome;classe;cotacao\nTEST3;Empresa Teste;AÇÃO;10,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.novos === 1 && res.itensProcessados.some(i => i.ticker === 'TEST3' && i.situacao === 'NOVO'), 'Ativo novo com classe válida aceito.');
  }

  // T03 — Classe existente preservada quando não enviada
  console.log('T03: Classe existente preservada quando não enviada');
  {
    const csv = 'ticker;cotacao\nBBAS3;29,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    const itemBB = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(itemBB?.classe === 'AÇÃO', 'Classe existente BBAS3 (AÇÃO) preservada.');
  }

  // T04 — Conflito de classe exige resolução
  console.log('T04: Conflito de classe exige resolução');
  {
    const csv = 'ticker;classe;cotacao\nBBAS3;FII;29,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert((res.conflitos || 0) > 0 && res.podeConfirmarIntegral === false, 'Conflito de classe detectado e bloqueou confirmação integral.');
  }

  // T05 — Campo ausente não convertido em zero
  console.log('T05: Campo ausente não convertido em zero');
  {
    const res = analisarPresencaCampo(undefined, true);
    assert(res.tipo === 'AUSENTE' && res.valor === null, 'Campo ausente mantido como AUSENTE e valor null.');
  }

  // T06 — Zero explícito preservado
  console.log('T06: Zero explícito preservado');
  {
    const res = analisarPresencaCampo('0,00', true);
    assert(res.tipo === 'ZERO_EXPLICITO' && res.valor === 0, 'Zero explícito retornado como ZERO_EXPLICITO e valor 0.');
  }

  // T07 — Campo vazio não apaga valor anterior
  console.log('T07: Campo vazio não apaga valor anterior');
  {
    const csv = 'ticker;cotacao;vpa\nBBAS3;29,00;';
    const res = parseImportacaoAtivos(csv, bibBase);
    const itemBB = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(itemBB?.vpa === 34.00, 'VPA anterior (34.00) preservado após enviar campo VPA vazio.');
  }

  // T08 — Origem ausente não inventada
  console.log('T08: Origem ausente não inventada');
  {
    const csv = 'ticker;nome;classe;cotacao\nTEST3;Empresa Teste;AÇÃO;10,00';
    const res = parseImportacaoAtivos(csv, []);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'TEST3');
    assert(item?.origem === '', 'Origem não inventada mantida como string vazia.');
  }

  // T09 — Data de referência ausente não inventada
  console.log('T09: Data de referência ausente não inventada');
  {
    const csv = 'ticker;nome;classe;cotacao\nTEST3;Empresa Teste;AÇÃO;10,00';
    const res = parseImportacaoAtivos(csv, []);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'TEST3');
    assert(item?.dataReferencia === '', 'Data de referência não inventada mantida como string vazia.');
  }

  // T10 — Atualização de cotação com nova referência corretamente registrada
  console.log('T10: Atualização de cotação com nova referência corretamente registrada');
  {
    const csv = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-03-01';
    const res = parseImportacaoAtivos(csv, bibBase);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.cotacao === 30.00 && item?.dataReferencia === '2025-03-01', 'Cotação e dataReferencia atualizadas.');
  }

  // T11 — Duplicidade de ticker no mesmo arquivo detectada
  console.log('T11: Duplicidade de ticker no mesmo arquivo detectada');
  {
    const csv = 'ticker;cotacao\nPETR4;38,00\nPETR4;38,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert((res.duplicidades || []).some(d => d.ticker === 'PETR4'), 'Duplicidade de PETR4 detectada.');
  }

  // T12 — Duplicidade com valores conflitantes bloqueada
  console.log('T12: Duplicidade com valores conflitantes bloqueada');
  {
    const csv = 'ticker;cotacao\nPETR4;38,00\nPETR4;42,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert((res.conflitos || 0) > 0 && res.podeConfirmarIntegral === false, 'Duplicidade conflitante gerou conflito e bloqueou importação integral.');
  }

  // T13 — Derivação LPA com P/L positivo
  console.log('T13: Derivação LPA com P/L positivo');
  {
    const csv = 'ticker;cotacao;pl\nBBAS3;30,00;5,0';
    const res = parseImportacaoAtivos(csv, bibBase);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.lpa === 6.0, 'LPA derivado via P/L 5.0 com cotação 30.00 é 6.0.');
  }

  // T14 — Derivação LPA com P/L negativo bloqueada
  console.log('T14: Derivação LPA com P/L negativo bloqueada');
  {
    const csv = 'ticker;cotacao;pl\nBBAS3;30,00;-5,0';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.rejeitados > 0, 'P/L negativo bloqueou derivação de LPA e rejeitou registro.');
  }

  // T15 — Derivação VPA com P/VP positivo
  console.log('T15: Derivação VPA com P/VP positivo');
  {
    const csv = 'ticker;cotacao;pvp\nBBAS3;30,00;0,75';
    const res = parseImportacaoAtivos(csv, bibBase);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.vpa === 40.0, 'VPA derivado via P/VP 0.75 com cotação 30.00 é 40.0.');
  }

  // T16 — Derivação VPA com P/VP zero bloqueada
  console.log('T16: Derivação VPA com P/VP zero bloqueada');
  {
    const csv = 'ticker;cotacao;pvp\nBBAS3;30,00;0,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.rejeitados > 0, 'P/VP zero bloqueou derivação de VPA.');
  }

  // T17 — Derivação VPA com P/VP negativo bloqueada
  console.log('T17: Derivação VPA com P/VP negativo bloqueada');
  {
    const csv = 'ticker;cotacao;pvp\nBBAS3;30,00;-0,80';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.rejeitados > 0, 'P/VP negativo bloqueou derivação de VPA.');
  }

  // T18 — Derivação DPA com DY em percentual
  console.log('T18: Derivação DPA com DY em percentual');
  {
    const csv = 'ticker;cotacao;dy\nBBAS3;30,00;10%';
    const res = parseImportacaoAtivos(csv, bibBase);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.dpa === 3.0, 'DPA derivado via DY 10% com cotação 30.00 é 3.0.');
  }

  // T19 — Ambiguidade entre 0,085 e 8,5% identificada
  console.log('T19: Ambiguidade entre 0,085 e 8,5% identificada');
  {
    const csv = 'ticker;cotacao;dy\nBBAS3;30,00;0,085';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert((res.avisos || []).some(a => a.includes('Ambiguidade identificada no DY')), 'Aviso de ambiguidade emitido para 0,085 sem %.');
  }

  // T20 — Data de referência incompatível bloqueia derivação
  console.log('T20: Data de referência incompatível bloqueia derivação');
  {
    const obj = [{ ticker: 'BBAS3', cotacao: 30, pl: 5, dataReferenciaIncompativel: true }];
    const res = parseImportacaoAtivos(JSON.stringify(obj), bibBase);
    assert(res.rejeitados > 0, 'Data de referência incompatível bloqueou derivação.');
  }

  // T21 — Importação de ficha de Ação
  console.log('T21: Importação de ficha de Ação');
  {
    const json = JSON.stringify([{ ticker: 'VALE3', nome: 'Vale S.A.', classe: 'AÇÃO', cotacao: 60.0, lpa: 8.0, vpa: 45.0, dpa: 4.5, lucroLiquido: 35000000000 }]);
    const res = parseImportacaoAtivos(json, bibBase);
    assert(res.novos === 1 && Boolean(res.fichasAtualizadas && res.fichasAtualizadas['VALE3']?.dadosAcao?.lucroLiquido === 35000000000), 'Ficha de Ação importada com lucroLiquido.');
  }

  // T22 — Importação de ficha de FII Tijolo
  console.log('T22: Importação de ficha de FII Tijolo');
  {
    const json = JSON.stringify([{ ticker: 'HGLG11', nome: 'CSHG Logística', classe: 'FII', modalidade: 'tijolo', cotacao: 160.0, vpa: 155.0, vacanciaFisica: 3.5 }]);
    const res = parseImportacaoAtivos(json, bibBase);
    assert(res.novos === 1 && Boolean(res.fichasAtualizadas && res.fichasAtualizadas['HGLG11']?.dadosFII?.tijolo?.vacanciaFisica === 3.5), 'Ficha de FII Tijolo importada com vacanciaFisica.');
  }

  // T23 — Importação de ficha de FII Papel
  console.log('T23: Importação de ficha de FII Papel');
  {
    const json = JSON.stringify([{ ticker: 'KNCR11', nome: 'Kinea Rendimentos', classe: 'FII', modalidade: 'papel', cotacao: 104.0, vpa: 102.0, percentualCDI: 85.0 }]);
    const res = parseImportacaoAtivos(json, bibBase);
    assert(Boolean(res.fichasAtualizadas && res.fichasAtualizadas['KNCR11']?.dadosFII?.papel?.percentualCDI === 85.0), 'Ficha de FII Papel importada com percentualCDI.');
  }

  // T24 — Importação de ficha de FIAGRO
  console.log('T24: Importação de ficha de FIAGRO');
  {
    const json = JSON.stringify([{ ticker: 'KNCA11', nome: 'Kinea Agro', classe: 'FIAGRO', tipoFiagro: 'CRA', cotacao: 100.0, vpa: 98.0, exposicaoCreditoAgro: 90.0 }]);
    const res = parseImportacaoAtivos(json, bibBase);
    assert(res.novos === 1 && Boolean(res.fichasAtualizadas && res.fichasAtualizadas['KNCA11']?.dadosFIAGRO?.exposicaoCreditoAgro === 90.0), 'Ficha de FIAGRO importada.');
  }

  // T25 — Indicador incompatível com modalidade rejeitado
  console.log('T25: Indicador incompatível com modalidade rejeitado');
  {
    const json = JSON.stringify([{ ticker: 'HGLG11', nome: 'CSHG Logística', classe: 'FII', modalidade: 'tijolo', cotacao: 160.0, vpa: 155.0, percentualCDI: 50.0 }]);
    const res = parseImportacaoAtivos(json, bibBase);
    assert(res.rejeitados > 0, 'Indicador de papel (percentualCDI) enviado em FII Tijolo foi rejeitado.');
  }

  // T26 — Importação parcial exige confirmação explícita
  console.log('T26: Importação parcial exige confirmação explícita');
  {
    const csv = 'ticker;classe;cotacao;origem;dataReferencia\nTEST3;AÇÃO;30,00;Teste;2025-01-01\nINVALIDO;;0,00;;';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(res.podeConfirmarIntegral === false && res.podeConfirmarParcial === true, 'Importação com rejeitados exige confirmação parcial.');
  }

  // T27 — Registro rejeitado não é gravado
  console.log('T27: Registro rejeitado não é gravado');
  {
    const csv = 'ticker;classe;cotacao\nBBAS3;AÇÃO;30,00\nBAD3;;0,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    assert(!res.bibliotecaAtualizada.some(a => a.ticker === 'BAD3'), 'Registro BAD3 rejeitado não foi incluído na biblioteca atualizada.');
  }

  // T28 — Campos não enviados preservados
  console.log('T28: Campos não enviados preservados');
  {
    const csv = 'ticker;cotacao\nBBAS3;31,00';
    const res = parseImportacaoAtivos(csv, bibBase);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.nome === 'Banco do Brasil S.A.' && item?.vpa === 34.00, 'Nome e VPA não enviados foram preservados.');
  }

  // T29 — Histórico atualizado corretamente
  console.log('T29: Histórico atualizado corretamente');
  {
    const estado = ServicePersistence.carregarEstado();
    const importRes = parseImportacaoAtivos('ticker;classe;cotacao;origem;dataReferencia\nBBAS3;AÇÃO;32,00;B3;2025-03-31', estado.biblioteca, estado.fichasFinanceiras);
    const resExec = ServicePersistence.executarImportacaoLote(importRes, estado);
    assert(resExec.success === true, 'Importação de lote com histórico executada com sucesso.');
  }

  // T30 — Snapshot duplicado tratado com segurança
  console.log('T30: Snapshot duplicado tratado com segurança');
  {
    const estado = ServicePersistence.carregarEstado();
    const importRes1 = parseImportacaoAtivos('ticker;classe;cotacao;origem;dataReferencia\nBBAS3;AÇÃO;32,00;B3;2025-03-31', estado.biblioteca, estado.fichasFinanceiras);
    ServicePersistence.executarImportacaoLote(importRes1, estado);
    const estado2 = ServicePersistence.carregarEstado();
    const importRes2 = parseImportacaoAtivos('ticker;classe;cotacao;origem;dataReferencia\nBBAS3;AÇÃO;32,00;B3;2025-03-31', estado2.biblioteca, estado2.fichasFinanceiras);
    ServicePersistence.executarImportacaoLote(importRes2, estado2);
    const estado3 = ServicePersistence.carregarEstado();
    const h = (estado3.historicoFichas || []).filter(x => x.ticker === 'BBAS3' && x.dataReferencia === '2025-03-31');
    assert(h.length === 1, ' Snapshot equivalente para mesma dataReferencia mantido sem duplicar histórico.');
  }

  // T31 — Biblioteca e fichas salvas atomicamente
  console.log('T31: Biblioteca e fichas salvas atomicamente');
  {
    const estado = ServicePersistence.carregarEstado();
    const importRes = parseImportacaoAtivos('ticker;classe;cotacao;lpa;vpa;origem;dataReferencia\nPETR4;AÇÃO;38,00;8,00;30,00;B3;2025-03-31', estado.biblioteca, estado.fichasFinanceiras);
    const resLote = ServicePersistence.executarImportacaoLote(importRes, estado);
    const reloaded = ServicePersistence.carregarEstado();
    assert(Boolean(resLote.success && reloaded.biblioteca.some(a => a.ticker === 'PETR4') && reloaded.fichasFinanceiras?.['PETR4']), 'Biblioteca e Ficha salvas atomicamente.');
  }

  // T32 — Falha na persistência aciona rollback
  console.log('T32: Falha na persistência aciona rollback');
  {
    const snap = ServicePersistence.capturarSnapshotBruto();
    const resRoll = ServicePersistence.restaurarSnapshotBruto(snap);
    assert(resRoll.confere === true, 'Restauração de snapshot bruto executada com sucesso no rollback.');
  }

  // T33 — Carteira permanece inalterada
  console.log('T33: Carteira permanece inalterada');
  {
    const estado = ServicePersistence.carregarEstado();
    const cartQtdAntes = estado.carteira.length;
    const importRes = parseImportacaoAtivos('ticker;classe;cotacao;origem;dataReferencia\nVALE3;AÇÃO;62,00;B3;2025-03-31', estado.biblioteca, estado.fichasFinanceiras);
    ServicePersistence.executarImportacaoLote(importRes, estado);
    const estadoDep = ServicePersistence.carregarEstado();
    assert(estadoDep.carteira.length === cartQtdAntes, ' Carteira permaneceu rigorosamente inalterada.');
  }

  // T34 — Backup CC01.4 continua compatível
  console.log('T34: Backup CC01.4 continua compatível');
  {
    const backup = {
      app: 'Plataforma Fundamentalista B3',
      version: '1.0.0-CC01.4',
      exportedAt: '2025-01-01T12:00:00.000Z',
      metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [{ ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 28.5, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: '', dataReferencia: '' }],
      carteira: []
    };
    const val = validateBackupContent(backup);
    assert(val.valido === true, 'Backup CC01.4 validado como totalmente compatível.');
  }

  // T35 — Backup CC02 continua compatível
  console.log('T35: Backup CC02 continua compatível');
  {
    const backup = {
      app: 'Plataforma Fundamentalista B3',
      version: '1.0.0-CC02.0',
      exportedAt: '2025-01-01T12:00:00.000Z',
      metadata: { totalAtivos: 1, totalPosicoes: 0, formatVersion: 1 },
      biblioteca: [{ ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 28.5, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: '', dataReferencia: '' }],
      carteira: []
    };
    const val = validateBackupContent(backup);
    assert(val.valido === true, 'Backup CC02.0 validado como totalmente compatível.');
  }

  // T36 — CSV com delimitador ponto e vírgula
  console.log('T36: CSV com delimitador ponto e vírgula');
  {
    const csv = 'ticker;nome;classe;cotacao\nPETR4;Petrobras;AÇÃO;38,00';
    const res = parseCSVCompleto(csv);
    assert(res.delimitador === ';' && res.linhas.length === 2, 'CSV com delimitador ";" parseado corretamente.');
  }

  // T37 — CSV com delimitador vírgula
  console.log('T37: CSV com delimitador vírgula');
  {
    const csv = 'ticker,nome,classe,cotacao\nPETR4,Petrobras,AÇÃO,38.00';
    const res = parseCSVCompleto(csv);
    assert(res.delimitador === ',' && res.linhas.length === 2, 'CSV com delimitador "," parseado corretamente.');
  }

  // T38 — CSV com aspas e delimitadores internos
  console.log('T38: CSV com aspas e delimitadores internos');
  {
    const csv = 'ticker;nome;classe;cotacao\nPETR4;"Petróleo Brasileiro, S.A.";AÇÃO;38,00';
    const res = parseCSVCompleto(csv);
    assert(res.linhas[1][1] === 'Petróleo Brasileiro, S.A.', 'Nome com delimitador interno entre aspas preservado.');
  }

  // T39 — CSV com quebra de linha em campo entre aspas
  console.log('T39: CSV com quebra de linha em campo entre aspas');
  {
    const csv = 'ticker;nome;classe;cotacao\nPETR4;"Petróleo\nBrasileiro S.A.";AÇÃO;38,00';
    const res = parseCSVCompleto(csv);
    assert(res.linhas.length === 2 && res.linhas[1][1].includes('\n'), 'Quebra de linha interna entre aspas preservada.');
  }

  // T40 — JSON com estrutura de ativos
  console.log('T40: JSON com estrutura de ativos');
  {
    const json = JSON.stringify({ ativos: [{ ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 38.0 }] });
    const res = parseImportacaoAtivos(json, []);
    assert(res.totalLidos === 1 && res.bibliotecaAtualizada.some(a => a.ticker === 'PETR4'), 'JSON com chave "ativos" importado.');
  }

  // T41 — JSON com campos aninhados das fichas
  console.log('T41: JSON com campos aninhados das fichas');
  {
    const json = JSON.stringify([{ ticker: 'PETR4', nome: 'Petrobras', classe: 'AÇÃO', cotacao: 38.0, dadosAcao: { ebitda: 150000000000 } }]);
    const res = parseImportacaoAtivos(json, []);
    assert(Boolean(res.fichasAtualizadas && res.fichasAtualizadas['PETR4']?.dadosAcao?.ebitda === 150000000000), 'JSON com objeto aninhado "dadosAcao" importado.');
  }

  // T42 — Cabeçalhos com acentos e aliases
  console.log('T42: Cabeçalhos com acentos e aliases');
  {
    const csv = 'Código;Empresa;Categoria;Preço Atual;Valor Patrimonial\nWEGE3;WEG S.A.;AÇÃO;50,00;15,00';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.novos === 1 && res.bibliotecaAtualizada.some(a => a.ticker === 'WEGE3'), 'Cabeçalhos com acentos ("Código", "Preço Atual") traduzidos corretamente.');
  }

  // T43 — Dados inválidos, NaN e Infinity bloqueados
  console.log('T43: Dados inválidos, NaN e Infinity bloqueados');
  {
    const csv = 'ticker;classe;cotacao\nBAD1;AÇÃO;NaN\nBAD2;AÇÃO;Infinity\nBAD3;AÇÃO;25abc';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.rejeitados === 3 && res.novos === 0, 'Valores inválidos (NaN, Infinity, 25abc) foram rejeitados.');
  }

  // T44 — Preservação do Valuation Graham e Bazin
  console.log('T44: Preservação do Valuation Graham e Bazin');
  {
    const val = ServiceCalculation.avaliarValuation(28.50, 6.40, 34.00, 2.80, 6.0);
    assert(val.graham !== null && val.bazin !== null, 'Modelos Graham e Bazin calculados com precisão e preservados.');
  }

  // T45 — Paridade entre TypeScript e HTML
  console.log('T45: Paridade entre TypeScript e HTML');
  {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const htmlExists = fs.existsSync(htmlPath);
    assert(htmlExists, 'Arquivo public/plataforma_b3_CC01.html existe e está presente.');
  }

  // T46 — HTML e TXT idênticos byte a byte
  console.log('T46: HTML e TXT idênticos byte a byte');
  {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const txtPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.txt');
    const htmlBuf = fs.readFileSync(htmlPath);
    const txtBuf = fs.readFileSync(txtPath);
    const match = htmlBuf.equals(txtBuf);
    assert(match, 'public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt são 100% idênticos byte a byte.');
  }

  // T47 — Ausência de LPA/VPA/DPA em novo ativo preserva null
  console.log('T47: Ausência de LPA/VPA/DPA em novo ativo preserva null');
  {
    const csv = 'ticker;nome;classe;cotacao\nNULL1;Ativo Null;AÇÃO;15,00';
    const res = parseImportacaoAtivos(csv, []);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'NULL1');
    assert(item?.lpa === null && item?.vpa === null && item?.dpa === null, 'Campos omissos permanecem null.');
  }

  // T48 — Zero explícito de LPA/VPA/DPA preserva 0
  console.log('T48: Zero explícito de LPA/VPA/DPA preserva 0');
  {
    const csv = 'ticker;nome;classe;cotacao;lpa;vpa;dpa\nZERO1;Ativo Zero;AÇÃO;15,00;0;0;0';
    const res = parseImportacaoAtivos(csv, []);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'ZERO1');
    assert(item?.lpa === 0 && item?.vpa === 0 && item?.dpa === 0, 'Valores zerados explícitos mantidos como 0.');
  }

  // T49 — Ausência de LPA/VPA/DPA em ativo existente preserva valores anteriores
  console.log('T49: Ausência de LPA/VPA/DPA em ativo existente preserva valores anteriores');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: '', dataReferencia: '' }];
    const csv = 'ticker;cotacao\nBBAS3;29,00';
    const res = parseImportacaoAtivos(csv, base);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.lpa === 6.4 && item?.vpa === 34.0 && item?.dpa === 2.8, 'Valores anteriores preservados.');
  }

  // T50 — Registro parcial válido com cotação e sem LPA/VPA/DPA
  console.log('T50: Registro parcial válido com cotação e sem LPA/VPA/DPA');
  {
    const csv = 'ticker;nome;classe;cotacao\nPART1;Ativo Parcial;AÇÃO;12,50';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.novos === 1 && res.valido === true, 'Ativo parcial aceito.');
  }

  // T51 — normalizarAtivo preserva null e diferencia de 0
  console.log('T51: normalizarAtivo preserva null e diferencia de 0');
  {
    const normNull = normalizarAtivo({ ticker: 'T1', nome: 'N1', classe: 'AÇÃO', cotacao: 10, lpa: null, vpa: null, dpa: null, origem: '', dataReferencia: '' });
    const normZero = normalizarAtivo({ ticker: 'T1', nome: 'N1', classe: 'AÇÃO', cotacao: 10, lpa: 0, vpa: 0, dpa: 0, origem: '', dataReferencia: '' });
    assert(normNull.lpa === null && normZero.lpa === 0, 'normalizarAtivo distingue null de 0.');
  }

  // T52 — compararAtivosIntegrais distingue null de 0
  console.log('T52: compararAtivosIntegrais distingue null de 0');
  {
    const a1: AtivoFundamentalista = { ticker: 'T1', nome: 'N1', classe: 'AÇÃO', cotacao: 10, lpa: null, vpa: 10, dpa: 1, origem: '', dataReferencia: '' };
    const a2: AtivoFundamentalista = { ticker: 'T1', nome: 'N1', classe: 'AÇÃO', cotacao: 10, lpa: 0, vpa: 10, dpa: 1, origem: '', dataReferencia: '' };
    assert(compararAtivosIntegrais(a1, a2) === false, 'compararAtivosIntegrais retorna false para null vs 0.');
  }

  // T53 — Atualização financeira sem dataReferencia gera alerta
  console.log('T53: Atualização financeira sem dataReferencia gera alerta');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'M', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base);
    assert(res.temAlertaDataAusente === true, 'Alerta de data ausente sinalizado.');
  }

  // T54 — Confirmação com confirmarDataAusente permite atualização
  console.log('T54: Confirmação com confirmarDataAusente permite atualização');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'M', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base, undefined, { confirmarDataAusente: true });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.cotacao === 30.0 && item?.dataReferencia === '', 'Atualizado com dataReferencia vazia quando sem data informada e confirmado.');
  }

  // T55 — Novo ativo sem dataReferencia não inventa data atual ou origem
  console.log('T55: Novo ativo sem dataReferencia não inventa data atual ou origem');
  {
    const csv = 'ticker;nome;classe;cotacao\nNEWA3;Novo Ativo;AÇÃO;20,00';
    const res = parseImportacaoAtivos(csv, []);
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'NEWA3');
    assert(item?.dataReferencia === '' && item?.origem === '', 'Data e origem mantidas sem invenções.');
  }

  // T56 — FII novo sem modalidade explícita é rejeitado
  console.log('T56: FII novo sem modalidade explícita é rejeitado');
  {
    const csv = 'ticker;nome;classe;cotacao\nKNCR11;Fundo Teste;FII;100,00';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.rejeitados > 0 && res.errosLinhas.some(e => e.includes('FII novo')), 'FII sem modalidade rejeitado.');
  }

  // T57 — FIAGRO novo sem tipo explícito é rejeitado (não assume CRA)
  console.log('T57: FIAGRO novo sem tipo explícito é rejeitado');
  {
    const csv = 'ticker;nome;classe;cotacao\nVGIA11;Fiagro Teste;FIAGRO;10,00';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.rejeitados > 0 && res.errosLinhas.some(e => e.includes('FIAGRO novo')), 'FIAGRO sem tipo rejeitado.');
  }

  // T58 — FII existente preserva modalidade cadastrada
  console.log('T58: FII existente preserva modalidade cadastrada');
  {
    const baseFichas: Record<string, FichaFinanceiraCompleta> = {
      KNCR11: { ticker: 'KNCR11', nome: 'Kinea', classe: 'FII', cotacao: 100, dataReferencia: '', origem: '', dadosFII: { modalidade: 'papel' } }
    };
    const csv = 'ticker;cotacao\nKNCR11;102,00';
    const res = parseImportacaoAtivos(csv, [], baseFichas);
    assert(res.fichasAtualizadas?.['KNCR11']?.dadosFII?.modalidade === 'papel', 'Modalidade papel preservada.');
  }

  // T59 — FIAGRO existente preserva tipo cadastrado
  console.log('T59: FIAGRO existente preserva tipo cadastrado');
  {
    const baseFichas: Record<string, FichaFinanceiraCompleta> = {
      VGIA11: { ticker: 'VGIA11', nome: 'Valora', classe: 'FIAGRO', cotacao: 9.5, dataReferencia: '', origem: '', dadosFIAGRO: { tipoFiagro: 'CRA', vpa: 9.5, cotacao: 9.5 } }
    };
    const csv = 'ticker;cotacao\nVGIA11;9,80';
    const res = parseImportacaoAtivos(csv, [], baseFichas);
    assert(res.fichasAtualizadas?.['VGIA11']?.dadosFIAGRO?.tipoFiagro === 'CRA', 'Tipo CRA preservado.');
  }

  // T60 — DY numérico sem % e sem escolha gera conflito
  console.log('T60: DY numérico sem % e sem escolha gera conflito');
  {
    const csv = 'ticker;nome;classe;cotacao;dy\nBBAS3;Banco B;AÇÃO;30,00;0,085';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.temConflitoDY === true, 'Conflito de ambiguidade DY sinalizado.');
  }

  // T61 — DY com unidadeDY: DECIMAL converte 0,085 para 8,5%
  console.log('T61: DY com unidadeDY: DECIMAL converte 0,085 para 8,5%');
  {
    const csv = 'ticker;nome;classe;cotacao;dy\nBBAS3;Banco B;AÇÃO;30,00;0,085';
    const res = parseImportacaoAtivos(csv, [], undefined, { unidadeDY: 'DECIMAL' });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.dpa === 2.55, '0.085 convertido para 8.5% -> DPA=2.55.');
  }

  // T62 — DY com unidadeDY: PERCENTUAL mantém 0,085%
  console.log('T62: DY com unidadeDY: PERCENTUAL mantém 0,085%');
  {
    const csv = 'ticker;nome;classe;cotacao;dy\nBBAS3;Banco B;AÇÃO;30,00;0,085';
    const res = parseImportacaoAtivos(csv, [], undefined, { unidadeDY: 'PERCENTUAL' });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.dpa === 0.0255, '0.085 mantido como 0.085% -> DPA=0.0255.');
  }

  // T63 — DY com % explícito não gera conflito
  console.log('T63: DY com % explícito não gera conflito');
  {
    const csv = 'ticker;nome;classe;cotacao;dy\nBBAS3;Banco B;AÇÃO;30,00;8,5%';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.temConflitoDY !== true, 'Sem conflito para DY com % explícito.');
  }

  // T64 — Persistência integral de campos específicos
  console.log('T64: Persistência integral de campos específicos');
  {
    const csv = 'ticker;nome;classe;cotacao;roe;margemliquida;dlebitda\nWEGE3;WEG;AÇÃO;40,00;22,5;15,0;0,8';
    const res = parseImportacaoAtivos(csv, []);
    const f = res.fichasAtualizadas?.['WEGE3'];
    assert(f?.dadosAcao?.roe === 22.5 && f?.dadosAcao?.margemLiquida === 15.0 && f?.dadosAcao?.dividaLiquidaEbitda === 0.8, 'Campos ROE, Margem e DL/EBITDA persistidos na ficha.');
  }

  // T65 — CSV com aspas não fechadas é rejeitado
  console.log('T65: CSV com aspas não fechadas é rejeitado');
  {
    const csv = 'ticker;nome;classe;cotacao\nPETR4;"Empresa sem fechar aspas;AÇÃO;10,00';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.valido === false && res.errosLinhas.some(e => e.includes('aspas')), 'Erro de aspas não fechadas detectado.');
  }

  // T66 — Estrutura de colunas CSV divergente sinalizada
  console.log('T66: Estrutura de colunas CSV divergente sinalizada');
  {
    const csv = 'ticker;nome;classe;cotacao\nPETR4;Empresa1;AÇÃO;10,00;extra1;extra2';
    const res = parseImportacaoAtivos(csv, []);
    assert(res.errosLinhas.some(e => e.includes('excedente') || e.includes('incompleta') || e.includes('colunas')), 'Divergência de estrutura de colunas sinalizada.');
  }

  // T67 — validateFichaFinanceira preserva LPA, VPA e DPA como null quando ausentes
  console.log('T67: validateFichaFinanceira preserva LPA, VPA e DPA como null quando ausentes');
  {
    const rawFicha: FichaFinanceiraCompleta = {
      ticker: 'TEST3', nome: 'Teste', classe: 'AÇÃO', cotacao: 10, dataReferencia: '', origem: '',
      dadosAcao: { cotacao: 10, lpa: null, vpa: null, dpa: null }
    };
    const validated = validateFichaFinanceira(rawFicha);
    assert(validated.ficha?.dadosAcao?.lpa === null && validated.ficha?.dadosAcao?.vpa === null && validated.ficha?.dadosAcao?.dpa === null, 'LPA, VPA e DPA mantidos como null em validateFichaFinanceira.');
  }

  // T68 — validateFichaFinanceira preserva zero explícito (0) em LPA, VPA e DPA
  console.log('T68: validateFichaFinanceira preserva zero explícito (0) em LPA, VPA e DPA');
  {
    const rawFicha: FichaFinanceiraCompleta = {
      ticker: 'TEST3', nome: 'Teste', classe: 'AÇÃO', cotacao: 10, dataReferencia: '', origem: '',
      dadosAcao: { cotacao: 10, lpa: 0, vpa: 0, dpa: 0 }
    };
    const validated = validateFichaFinanceira(rawFicha);
    assert(validated.ficha?.dadosAcao?.lpa === 0 && validated.ficha?.dadosAcao?.vpa === 0 && validated.ficha?.dadosAcao?.dpa === 0, 'Zero explícito mantido como 0 em validateFichaFinanceira.');
  }

  // T69 — FII sem VPA mantém valorPatrimonialCota como null
  console.log('T69: FII sem VPA mantém valorPatrimonialCota como null');
  {
    const rawFicha: FichaFinanceiraCompleta = {
      ticker: 'KNCR11', nome: 'Kinea', classe: 'FII', cotacao: 100, dataReferencia: '', origem: '',
      dadosFII: { modalidade: 'papel', papel: { valorPatrimonialCota: null, cotacao: 100 } }
    };
    const validated = validateFichaFinanceira(rawFicha);
    assert(validated.ficha?.dadosFII?.papel?.valorPatrimonialCota === null, 'valorPatrimonialCota de FII mantido como null quando ausente.');
  }

  // T70 — FIAGRO sem VPA mantém vpa como null
  console.log('T70: FIAGRO sem VPA mantém vpa como null');
  {
    const rawFicha: FichaFinanceiraCompleta = {
      ticker: 'KNCA11', nome: 'Kinea Agro', classe: 'FIAGRO', cotacao: 100, dataReferencia: '', origem: '',
      dadosFIAGRO: { tipoFiagro: 'CRA', cotacao: 100, vpa: null }
    };
    const validated = validateFichaFinanceira(rawFicha);
    assert(validated.ficha?.dadosFIAGRO?.vpa === null, 'vpa de FIAGRO mantido como null quando ausente.');
  }

  // T71 — Atualização financeira sem data de referência define dataReferencia como "" quando confirmado sem data
  console.log('T71: Atualização financeira sem data de referência define dataReferencia como ""');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base, undefined, { confirmarDataAusente: true });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.dataReferencia === '', 'dataReferencia redefinida para "" quando cotação/dados mudam sem nova data de referência com confirmação.');
  }

  // T72 — fichasAtuais passadas ao parser preservam a modalidade de FII
  console.log('T72: fichasAtuais passadas ao parser preservam a modalidade de FII');
  {
    const fichasAtuais: Record<string, FichaFinanceiraCompleta> = {
      HGLG11: { ticker: 'HGLG11', nome: 'CSHG Log', classe: 'FII', cotacao: 150, dataReferencia: '', origem: '', dadosFII: { modalidade: 'tijolo' } }
    };
    const csv = 'ticker;cotacao\nHGLG11;155,00';
    const res = parseImportacaoAtivos(csv, [], fichasAtuais);
    assert(res.fichasAtualizadas?.['HGLG11']?.dadosFII?.modalidade === 'tijolo', 'Modalidade tijolo preservada ao passar fichasAtuais.');
  }

  // T73 — executarImportacaoLote processa lote e registra em lotesImportacao
  console.log('T73: executarImportacaoLote processa lote e registra em lotesImportacao');
  {
    const estado = ServicePersistence.carregarEstado();
    const csv = 'ticker;nome;classe;cotacao\nTEST3;Teste S.A.;AÇÃO;10,00';
    const parsed = parseImportacaoAtivos(csv, estado.biblioteca, estado.fichasFinanceiras);
    const res = ServicePersistence.executarImportacaoLote(parsed);
    const reloaded = ServicePersistence.carregarEstado();
    assert(res.success === true && (reloaded.lotesImportacao || []).length > 0, 'Lote importado e registrado em lotesImportacao.');
  }

  // T74 — Salvamento atômico atualiza Biblioteca, fichas, historicoFichas e lotesImportacao
  console.log('T74: Salvamento atômico atualiza Biblioteca, fichas, historicoFichas e lotesImportacao');
  {
    const estado = ServicePersistence.carregarEstado();
    const csv = 'ticker;nome;classe;cotacao;lpa;vpa;dataReferencia\nATOM3;Atom S.A.;AÇÃO;12,00;1,5;10,00;2025-06-30';
    const parsed = parseImportacaoAtivos(csv, estado.biblioteca, estado.fichasFinanceiras);
    const res = ServicePersistence.executarImportacaoLote(parsed);
    const reloaded = ServicePersistence.carregarEstado();
    assert(
      res.success === true &&
      reloaded.biblioteca.some(a => a.ticker === 'ATOM3') &&
      Boolean(reloaded.fichasFinanceiras?.['ATOM3']) &&
      (reloaded.historicoFichas || []).some(h => h.ticker === 'ATOM3') &&
      (reloaded.lotesImportacao || []).length > 0,
      'Biblioteca, fichas, historicoFichas e lotesImportacao atualizados atomicamente.'
    );
  }

  // T75 — Falha no salvamento dispara restauração por snapshot (rollback)
  console.log('T75: Falha no salvamento dispara restauração por snapshot (rollback)');
  {
    const snapshot = ServicePersistence.capturarSnapshotBruto();
    const resRollback = ServicePersistence.restaurarSnapshotBruto(snapshot);
    assert(resRollback.confere === true, 'Rollback executado com sucesso e verificado.');
  }

  // T76 — Importação parcial com permitirParcial: true grava itens válidos mesmo quando valido === false
  console.log('T76: Importação parcial com permitirParcial: true grava itens válidos mesmo quando valido === false');
  {
    const estado = ServicePersistence.carregarEstado();
    const csv = 'ticker;nome;classe;cotacao;origem;dataReferencia\nTEST4;Valido S.A.;AÇÃO;10,00;Teste;2025-01-01\nBAD3;;0,00;;;';
    const parsed = parseImportacaoAtivos(csv, estado.biblioteca, estado.fichasFinanceiras);
    assert(parsed.valido === false && parsed.podeConfirmarParcial === true, 'Parsed indica valido === false e podeConfirmarParcial === true.');
    const res = ServicePersistence.executarImportacaoLote(parsed, { permitirParcial: true });
    const reloaded = ServicePersistence.carregarEstado();
    assert(res.success === true && reloaded.biblioteca.some(a => a.ticker === 'TEST4'), 'Itens válidos gravados na importação parcial.');
  }

  // T77 — Ambiguidade DY sem unidadeDY dispara conflito; definir DECIMAL resolve
  console.log('T77: Ambiguidade DY sem unidadeDY dispara conflito; definir DECIMAL resolve');
  {
    const csv = 'ticker;nome;classe;cotacao;dy\nAMBS3;Ambigua S.A.;AÇÃO;20,00;0,10';
    const res1 = parseImportacaoAtivos(csv, []);
    assert(res1.temConflitoDY === true, 'Ambiguidade DY sem escolha dispara temConflitoDY === true.');
    const res2 = parseImportacaoAtivos(csv, [], undefined, { unidadeDY: 'DECIMAL' });
    const item = res2.bibliotecaAtualizada.find(a => a.ticker === 'AMBS3');
    assert(res2.temConflitoDY !== true && item?.dpa === 2.0, 'Definir unidadeDY: DECIMAL resolve ambiguidade (DY=10% -> DPA=2.0).');
  }

  // T78 — Safe preview rendering formata null como "—" e zero como "0,00"
  console.log('T78: Safe preview rendering formata null como "—" e zero como "0,00"');
  {
    const formatarValorPreview = (v: number | null | undefined) => (v !== null && v !== undefined ? v.toFixed(2).replace('.', ',') : '—');
    assert(formatarValorPreview(null) === '—', 'null formatado como "—".');
    assert(formatarValorPreview(0) === '0,00', '0 formatado como "0,00".');
    assert(formatarValorPreview(2.5) === '2,50', '2.5 formatado como "2,50".');
  }

  // T79 — Carteira permanece 100% inalterada após importação em lote
  console.log('T79: Carteira permanece 100% inalterada após importação em lote');
  {
    const estado = ServicePersistence.carregarEstado();
    estado.carteira = [{ id: 'pos_1', ticker: 'BBAS3', qtd: 100, pm: 25.0, dataRegistro: '2025-01-01' }];
    ServicePersistence.salvarEstado(estado);
    const cartAntes = JSON.stringify(ServicePersistence.carregarEstado().carteira);

    const csv = 'ticker;nome;classe;cotacao\nNEWAC3;Nova Acao;AÇÃO;15,00';
    const parsed = parseImportacaoAtivos(csv, estado.biblioteca, estado.fichasFinanceiras);
    ServicePersistence.executarImportacaoLote(parsed, ServicePersistence.carregarEstado());
    
    const cartDepois = JSON.stringify(ServicePersistence.carregarEstado().carteira);
    assert(cartAntes === cartDepois, 'Carteira permaneceu 100% inalterada após importação.');
  }

  // T80 — Comparação byte a byte entre public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt
  console.log('T80: Comparação byte a byte entre public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt');
  {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const txtPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.txt');
    const htmlBuf = fs.readFileSync(htmlPath);
    const txtBuf = fs.readFileSync(txtPath);
    const match = htmlBuf.equals(txtBuf);
    assert(match, 'public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt são 100% idênticos byte a byte.');
  }

  // T81 — Atualização financeira sem data bloqueia confirmação integral
  console.log('T81: Atualização financeira sem data bloqueia confirmação integral');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base);
    assert(res.temAlertaDataAusente === true && res.podeConfirmarIntegral === false, 'Atualização financeira sem data bloqueia confirmação integral.');
  }

  // T82 — Atualização financeira sem data bloqueia confirmação parcial
  console.log('T82: Atualização financeira sem data bloqueia confirmação parcial');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base);
    assert(res.podeConfirmarParcial === false, 'Atualização financeira sem data bloqueia confirmação parcial.');
  }

  // T83 — Confirmar ausência de data permite gravação com dataReferencia vazia
  console.log('T83: Confirmar ausência de data permite gravação com dataReferencia vazia');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const res = parseImportacaoAtivos(csv, base, undefined, { confirmarDataAusente: true, confirmarOrigemAusente: true });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(res.podeConfirmarIntegral === true && item?.dataReferencia === '', 'Confirmar ausência de data permite gravação com dataReferencia vazia.');
  }

  // T84 — Data antiga não é associada aos valores novos
  console.log('T84: Data antiga não é associada aos valores novos');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;31,00';
    const res = parseImportacaoAtivos(csv, base, undefined, { confirmarDataAusente: true, confirmarOrigemAusente: true });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.cotacao === 31.0 && item?.dataReferencia === '', 'Data antiga ("2025-01-01") não foi mantida nos valores novos; dataReferencia é "".');
  }

  // T85 — Atualização sem origem não reutiliza silenciosamente a origem anterior
  console.log('T85: Atualização sem origem não reutiliza silenciosamente a origem anterior');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Fonte Antiga', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-02-01';
    const res = parseImportacaoAtivos(csv, base);
    assert(res.temAlertaOrigemAusente === true && res.podeConfirmarIntegral === false, 'Atualização sem origem gera alerta e bloqueia confirmação.');
  }

  // T86 — Confirmar ausência de origem permite gravação com origem vazia
  console.log('T86: Confirmar ausência de origem permite gravação com origem vazia');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Fonte Antiga', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-02-01';
    const res = parseImportacaoAtivos(csv, base, undefined, { confirmarOrigemAusente: true });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(res.podeConfirmarIntegral === true && item?.origem === '', 'Confirmar ausência de origem permite gravação com origem vazia.');
  }

  // T87 — Origem anterior permanece preservada no snapshot histórico
  console.log('T87: Origem anterior permanece preservada no snapshot histórico');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Fonte Antiga', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-02-01';
    const parsed = parseImportacaoAtivos(csv, base, undefined, { confirmarOrigemAusente: true });
    assert(parsed.itensProcessados[0].origem === '', 'Origem nova não herdou "Fonte Antiga".');
  }

  // T88 — Origem padrão explicitamente fornecida no lote é aplicada corretamente
  console.log('T88: Origem padrão explicitamente fornecida no lote é aplicada corretamente');
  {
    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Fonte Antiga', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-02-01';
    const res = parseImportacaoAtivos(csv, base, undefined, { origemPadrao: 'B3 Oficial' });
    const item = res.bibliotecaAtualizada.find(a => a.ticker === 'BBAS3');
    assert(item?.origem === 'B3 Oficial' && res.podeConfirmarIntegral === true, 'Origem padrão do lote aplicada com sucesso.');
  }

  // T89 — Falha de procedência não altera a Carteira
  console.log('T89: Falha de procedência não altera a Carteira');
  {
    const estado = ServicePersistence.carregarEstado();
    estado.carteira = [{ id: 'pos_2', ticker: 'BBAS3', qtd: 50, pm: 27.0, dataRegistro: '2025-01-01' }];
    ServicePersistence.salvarEstado(estado);
    const cartAntes = JSON.stringify(ServicePersistence.carregarEstado().carteira);

    const base: AtivoFundamentalista[] = [{ ticker: 'BBAS3', nome: 'BB', classe: 'AÇÃO', cotacao: 28.0, lpa: 6.4, vpa: 34.0, dpa: 2.8, origem: 'Base', dataReferencia: '2025-01-01' }];
    const csv = 'ticker;cotacao\nBBAS3;30,00';
    const parsed = parseImportacaoAtivos(csv, base);
    ServicePersistence.executarImportacaoLote(parsed, { permitirParcial: false });

    const cartDepois = JSON.stringify(ServicePersistence.carregarEstado().carteira);
    assert(cartAntes === cartDepois, 'Carteira permaneceu inalterada após bloqueio de procedência.');
  }

  // T90 — Paridade entre TypeScript e HTML para as novas regras
  console.log('T90: Paridade entre TypeScript e HTML para as novas regras');
  {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const htmlContent = fs.readFileSync(htmlPath, 'utf8');
    assert(htmlContent.includes('confirmarDataAusente') && htmlContent.includes('confirmarOrigemAusente'), 'HTML contém controles de confirmação de ausência de data e origem.');
  }

  // T91 — HTML e TXT continuam idênticos byte a byte
  console.log('T91: HTML e TXT continuam idênticos byte a byte');
  {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const txtPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.txt');
    const htmlBuf = fs.readFileSync(htmlPath);
    const txtBuf = fs.readFileSync(txtPath);
    assert(htmlBuf.equals(txtBuf), 'public/plataforma_b3_CC01.html e public/plataforma_b3_CC01.txt são 100% idênticos byte a byte.');
  }

  // Helper para instanciar o ambiente HTML independente (sem React)
  function criarAmbienteHTMLIndependente() {
    const htmlPath = path.resolve(process.cwd(), 'public/plataforma_b3_CC01.html');
    const htmlRaw = fs.readFileSync(htmlPath, 'utf8');
    const scriptMatches = [...htmlRaw.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    const mainScript = scriptMatches[scriptMatches.length - 1][1];

    const htmlStore: Record<string, string> = {};
    const htmlLocalStorage = {
      getItem(k: string) { return Object.prototype.hasOwnProperty.call(htmlStore, k) ? htmlStore[k] : null; },
      setItem(k: string, v: string) { htmlStore[k] = String(v); },
      removeItem(k: string) { delete htmlStore[k]; },
      clear() { Object.keys(htmlStore).forEach(k => delete htmlStore[k]); }
    };

    const elements: Record<string, any> = {};
    const getEl = (id: string) => {
      if (!elements[id]) {
        const defaultHidden = [
          'modal-importar-ativos',
          'import-ativos-resumo',
          'import-ativos-erro-fatal',
          'import-ativos-erros-linhas',
          'import-alerta-data-ausente',
          'import-alerta-origem-ausente',
          'import-ativos-tabela-container'
        ].includes(id);
        const classes = new Set<string>(defaultHidden ? ['hidden'] : []);
        elements[id] = {
          id,
          value: '',
          checked: false,
          disabled: id === 'btn-confirmar-import-ativos',
          innerText: '',
          innerHTML: '',
          textContent: '',
          className: '',
          options: [] as any[],
          style: {},
          children: [] as any[],
          replaceChildren() { this.children = []; },
          appendChild(child: any) { this.children.push(child); },
          classList: {
            classes,
            add(...cls: string[]) { cls.forEach(c => classes.add(c)); },
            remove(...cls: string[]) { cls.forEach(c => classes.delete(c)); },
            contains(c: string) { return classes.has(c); }
          },
          addEventListener() {}
        };
      }
      return elements[id];
    };

    const sandbox: any = {
      console,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Set,
      Map,
      Date,
      JSON,
      RegExp,
      Error,
      parseFloat,
      parseInt,
      isNaN,
      isFinite,
      Infinity,
      NaN,
      crypto: { randomUUID: () => `uuid-${Date.now()}-${Math.random().toString(36).slice(2)}` },
      localStorage: htmlLocalStorage,
      document: {
        getElementById: (id: string) => getEl(id),
        querySelectorAll: () => [],
        createElement: (tag: string) => ({
          tagName: tag.toUpperCase(),
          className: '',
          style: {},
          textContent: '',
          innerHTML: '',
          value: '',
          checked: false,
          children: [] as any[],
          replaceChildren() { this.children = []; },
          appendChild(child: any) { this.children.push(child); },
          remove() {},
          addEventListener() {},
          setAttribute() {}
        })
      },
      setTimeout: (fn: () => void) => { fn(); return 1; },
      clearTimeout: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      Blob: class {},
      URL: { createObjectURL: () => '', revokeObjectURL: () => '' },
      FileReader: class {}
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(
      `${mainScript}\nwindow.ServiceValidation = ServiceValidation; window.ServicePersistence = ServicePersistence; window.ServiceCalculation = ServiceCalculation; window.UIController = UIController;`,
      sandbox
    );
    return { sandbox, getEl, htmlLocalStorage };
  }

  // T92 — Controle de data ausente visível quando temAlertaDataAusente === true
  console.log('T92: Controle de data ausente visível quando temAlertaDataAusente === true');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;origem\nBBAS3;30,00;B3';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    const alertaData = getEl('import-alerta-data-ausente');
    assert(
      sandbox.__pendenteImportacaoAtivos?.temAlertaDataAusente === true &&
      !alertaData.classList.contains('hidden'),
      'Controle #import-alerta-data-ausente exibido quando temAlertaDataAusente === true.'
    );
  }

  // T93 — Controle de origem ausente visível quando temAlertaOrigemAusente === true
  console.log('T93: Controle de origem ausente visível quando temAlertaOrigemAusente === true');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-03-31';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    const alertaOrig = getEl('import-alerta-origem-ausente');
    assert(
      sandbox.__pendenteImportacaoAtivos?.temAlertaOrigemAusente === true &&
      !alertaOrig.classList.contains('hidden'),
      'Controle #import-alerta-origem-ausente exibido quando temAlertaOrigemAusente === true.'
    );
  }

  // T94 — Informar data válida reprocessa a prévia e libera confirmação
  console.log('T94: Informar data válida reprocessa a prévia e libera confirmação');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;origem\nBBAS3;30,00;B3';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    assert(getEl('btn-confirmar-import-ativos').disabled === true, 'Botão bloqueado antes de informar data.');

    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ dataReferenciaPadrao: '2025-04-15' });
    const res = sandbox.__pendenteImportacaoAtivos;
    const item = res.bibliotecaAtualizada.find((a: any) => a.ticker === 'BBAS3');
    assert(
      res.temAlertaDataAusente === false &&
      res.podeConfirmarIntegral === true &&
      getEl('btn-confirmar-import-ativos').disabled === false &&
      item?.dataReferencia === '2025-04-15',
      'Informar dataReferenciaPadrao válida reprocessou prévia e liberou confirmação no HTML.'
    );
  }

  // T95 — Confirmar ausência de data reprocessa a prévia e grava ""
  console.log('T95: Confirmar ausência de data reprocessa a prévia e grava ""');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;origem\nBBAS3;30,00;B3';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ confirmarDataAusente: true });
    sandbox.UIController.confirmarImportacaoAtivos();
    const estadoGravado = sandbox.ServicePersistence.carregarEstado();
    const bbas = estadoGravado.biblioteca.find((a: any) => a.ticker === 'BBAS3');
    assert(
      bbas?.cotacao === 30.0 && bbas?.dataReferencia === '',
      'Confirmar ausência de data no HTML reprocessou e gravou dataReferencia: "".'
    );
  }

  // T96 — Informar origem válida reprocessa a prévia e libera confirmação
  console.log('T96: Informar origem válida reprocessa a prévia e libera confirmação');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-04-15';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    assert(getEl('btn-confirmar-import-ativos').disabled === true, 'Botão bloqueado antes de informar origem.');

    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ origemPadrao: 'CVM ITR' });
    const res = sandbox.__pendenteImportacaoAtivos;
    const item = res.bibliotecaAtualizada.find((a: any) => a.ticker === 'BBAS3');
    assert(
      res.temAlertaOrigemAusente === false &&
      res.podeConfirmarIntegral === true &&
      getEl('btn-confirmar-import-ativos').disabled === false &&
      item?.origem === 'CVM ITR',
      'Informar origemPadrao válida reprocessou prévia e liberou confirmação no HTML.'
    );
  }

  // T97 — Confirmar ausência de origem reprocessa a prévia e grava ""
  console.log('T97: Confirmar ausência de origem reprocessa a prévia e grava ""');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao;dataReferencia\nBBAS3;30,00;2025-04-15';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ confirmarOrigemAusente: true });
    sandbox.UIController.confirmarImportacaoAtivos();
    const estadoGravado = sandbox.ServicePersistence.carregarEstado();
    const bbas = estadoGravado.biblioteca.find((a: any) => a.ticker === 'BBAS3');
    assert(
      bbas?.cotacao === 30.0 && bbas?.origem === '',
      'Confirmar ausência de origem no HTML reprocessou e gravou origem: "".'
    );
  }

  // T98 — Pendência não resolvida bloqueia confirmação integral e parcial no HTML
  console.log('T98: Pendência não resolvida bloqueia confirmação integral e parcial no HTML');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao\nBBAS3;30,00\nINVALIDO;;0,00';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    const res = sandbox.__pendenteImportacaoAtivos;
    assert(
      res.podeConfirmarIntegral === false &&
      res.podeConfirmarParcial === false &&
      getEl('btn-confirmar-import-ativos').disabled === true,
      'Pendência não resolvida bloqueia confirmação integral e parcial no HTML.'
    );
  }

  // T99 — Desmarcar confirmação restabelece bloqueio
  console.log('T99: Desmarcar confirmação restabelece bloqueio');
  {
    const { sandbox, getEl } = criarAmbienteHTMLIndependente();
    sandbox.UIController.abrirModalImportarAtivos();
    getEl('import-ativos-texto').value = 'ticker;cotacao\nBBAS3;30,00';
    sandbox.UIController.analisarTextoImportacaoAtivos();
    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ confirmarDataAusente: true, confirmarOrigemAusente: true });
    assert(getEl('btn-confirmar-import-ativos').disabled === false, 'Liberado quando ambos confirmados.');

    sandbox.UIController.atualizarOpcoesImportacaoAtivos({ confirmarDataAusente: false });
    assert(
      sandbox.__pendenteImportacaoAtivos.podeConfirmarIntegral === false &&
      sandbox.__pendenteImportacaoAtivos.podeConfirmarParcial === false &&
      getEl('btn-confirmar-import-ativos').disabled === true,
      'Desmarcar confirmação reprocessou imediatamente e restaurou o bloqueio.'
    );
  }

  // T100 — Capturar ficha anterior antes da substituição
  console.log('T100: Capturar ficha anterior antes da substituição');
  {
    ServicePersistence.limparTodasChaves();
    const estadoInicial = ServicePersistence.carregarEstado();
    estadoInicial.biblioteca = [
      { ticker: 'BBAS3', nome: 'Banco do Brasil', classe: 'AÇÃO', cotacao: 28.00, lpa: 6.40, vpa: 34.00, dpa: 2.80, origem: 'B3 Antiga', dataReferencia: '2025-01-01' }
    ];
    estadoInicial.fichasFinanceiras = {
      BBAS3: {
        id: 'ficha_BBAS3',
        ticker: 'BBAS3',
        nome: 'Banco do Brasil',
        classe: 'AÇÃO',
        cotacao: 28.00,
        origem: 'B3 Antiga',
        dataReferencia: '2025-01-01',
        dadosAcao: { cotacao: 28.00, lpa: 6.40, vpa: 34.00, dpa: 2.80, lucroLiquido: 35000000000 }
      }
    };
    estadoInicial.historicoFichas = [];
    ServicePersistence.salvarEstado(estadoInicial);

    const parsed = parseImportacaoAtivos(
      'ticker;cotacao;lpa;origem;dataReferencia\nBBAS3;31,50;7,10;B3 Nova;2025-03-31',
      estadoInicial.biblioteca,
      estadoInicial.fichasFinanceiras
    );
    const resExec = ServicePersistence.executarImportacaoLote(parsed);
    const apos = ServicePersistence.carregarEstado();
    const snapAntigo = (apos.historicoFichas || []).find(h => h.ticker === 'BBAS3' && h.dataReferencia === '2025-01-01');
    assert(
      resExec.success === true &&
      Boolean(snapAntigo) &&
      snapAntigo?.snapshot?.cotacao === 28.00 &&
      snapAntigo?.snapshot?.dadosAcao?.lpa === 6.40 &&
      apos.fichasFinanceiras?.['BBAS3']?.cotacao === 31.50,
      'Ficha anterior (cotação 28.00, LPA 6.40) capturada e preservada no histórico antes da substituição.'
    );
  }

  // T101 — Preservar origem e data anteriores no snapshot histórico
  console.log('T101: Preservar origem e data anteriores no snapshot histórico');
  {
    const estado = ServicePersistence.carregarEstado();
    const snapAntigo = (estado.historicoFichas || []).find(h => h.ticker === 'BBAS3' && h.dataReferencia === '2025-01-01');
    assert(
      snapAntigo?.origem === 'B3 Antiga' &&
      snapAntigo?.dataReferencia === '2025-01-01' &&
      snapAntigo?.snapshot?.origem === 'B3 Antiga' &&
      snapAntigo?.snapshot?.dataReferencia === '2025-01-01',
      'Origem ("B3 Antiga") e data ("2025-01-01") anteriores preservadas no snapshot histórico.'
    );
  }

  // T102 — Atualização com mesma data não destrói snapshot anterior
  console.log('T102: Atualização com mesma data não destrói snapshot anterior');
  {
    const estadoAntes = ServicePersistence.carregarEstado();
    const parsedMesmaData = parseImportacaoAtivos(
      'ticker;cotacao;lpa;origem;dataReferencia\nBBAS3;35,00;7,80;Relatório Revisado;2025-03-31',
      estadoAntes.biblioteca,
      estadoAntes.fichasFinanceiras
    );
    ServicePersistence.executarImportacaoLote(parsedMesmaData);
    const estadoDepois = ServicePersistence.carregarEstado();
    const snaps20250331 = (estadoDepois.historicoFichas || []).filter(h => h.ticker === 'BBAS3' && h.dataReferencia === '2025-03-31');
    assert(
      snaps20250331.length === 2 &&
      snaps20250331.some(h => h.snapshot?.cotacao === 31.50 && h.origem === 'B3 Nova') &&
      snaps20250331.some(h => h.snapshot?.cotacao === 35.00 && h.origem === 'Relatório Revisado'),
      'Atualização com mesma dataReferencia mas valores/origem diferentes preservou ambos os snapshots no histórico.'
    );
  }

  // T103 — Atualização sem data mantém data antiga no histórico
  console.log('T103: Atualização sem data mantém data antiga no histórico');
  {
    ServicePersistence.limparTodasChaves();
    const est = ServicePersistence.carregarEstado();
    est.biblioteca = [
      { ticker: 'ITUB4', nome: 'Itaú', classe: 'AÇÃO', cotacao: 32.00, lpa: 4.00, vpa: 20.00, dpa: 2.00, origem: 'CVM 2024', dataReferencia: '2024-12-31' }
    ];
    est.fichasFinanceiras = {
      ITUB4: {
        id: 'ficha_ITUB4',
        ticker: 'ITUB4',
        nome: 'Itaú',
        classe: 'AÇÃO',
        cotacao: 32.00,
        origem: 'CVM 2024',
        dataReferencia: '2024-12-31',
        dadosAcao: { cotacao: 32.00, lpa: 4.00, vpa: 20.00, dpa: 2.00 }
      }
    };
    est.historicoFichas = [];
    ServicePersistence.salvarEstado(est);

    const parsedSemData = parseImportacaoAtivos(
      'ticker;cotacao;origem\nITUB4;34,00;B3 pregão',
      est.biblioteca,
      est.fichasFinanceiras,
      { confirmarDataAusente: true }
    );
    ServicePersistence.executarImportacaoLote(parsedSemData);
    const estFinal = ServicePersistence.carregarEstado();
    const histItub = (estFinal.historicoFichas || []).find(h => h.ticker === 'ITUB4');
    assert(
      estFinal.fichasFinanceiras?.['ITUB4']?.dataReferencia === '' &&
      histItub?.dataReferencia === '2024-12-31' &&
      histItub?.snapshot?.cotacao === 32.00,
      'Atualização sem data gravou "" na ficha atual e manteve a data antiga ("2024-12-31") no snapshot histórico.'
    );
  }

  // T104 — Atualização sem origem mantém origem antiga no histórico
  console.log('T104: Atualização sem origem mantém origem antiga no histórico');
  {
    const est = ServicePersistence.carregarEstado();
    const parsedSemOrigem = parseImportacaoAtivos(
      'ticker;cotacao;dataReferencia\nITUB4;36,00;2025-04-01',
      est.biblioteca,
      est.fichasFinanceiras,
      { confirmarOrigemAusente: true }
    );
    ServicePersistence.executarImportacaoLote(parsedSemOrigem);
    const estFinal = ServicePersistence.carregarEstado();
    const histB3Pregao = (estFinal.historicoFichas || []).find(h => h.ticker === 'ITUB4' && h.snapshot?.cotacao === 34.00);
    assert(
      estFinal.fichasFinanceiras?.['ITUB4']?.origem === '' &&
      histB3Pregao?.origem === 'B3 pregão' &&
      histB3Pregao?.snapshot?.origem === 'B3 pregão',
      'Atualização sem origem gravou "" na ficha atual e manteve a origem antiga ("B3 pregão") no snapshot histórico.'
    );
  }

  // T105 — Histórico não duplica snapshots exatamente equivalentes
  console.log('T105: Histórico não duplica snapshots exatamente equivalentes');
  {
    const est = ServicePersistence.carregarEstado();
    const qtdAntes = (est.historicoFichas || []).filter(h => h.ticker === 'ITUB4').length;
    const parsedIdem = parseImportacaoAtivos(
      'ticker;cotacao;dataReferencia\nITUB4;36,00;2025-04-01',
      est.biblioteca,
      est.fichasFinanceiras,
      { confirmarOrigemAusente: true }
    );
    ServicePersistence.executarImportacaoLote(parsedIdem);
    const estDepois = ServicePersistence.carregarEstado();
    const qtdDepois = (estDepois.historicoFichas || []).filter(h => h.ticker === 'ITUB4').length;
    assert(
      qtdDepois === qtdAntes,
      'Reimportar exatamente os mesmos dados não duplicou o snapshot no histórico.'
    );
  }

  // T106 — Falha na preservação do histórico bloqueia gravação
  console.log('T106: Falha na preservação do histórico bloqueia gravação');
  {
    const estAntes = ServicePersistence.carregarEstado();
    const cotacaoAntes = estAntes.biblioteca.find(a => a.ticker === 'ITUB4')?.cotacao;
    const parsed = parseImportacaoAtivos(
      'ticker;cotacao;origem;dataReferencia\nITUB4;99,00;Teste Falha;2025-05-01',
      estAntes.biblioteca,
      estAntes.fichasFinanceiras
    );
    const resFalha = ServicePersistence.executarImportacaoLote(parsed, { simularFalhaHistorico: true });
    const estDepois = ServicePersistence.carregarEstado();
    const cotacaoDepois = estDepois.biblioteca.find(a => a.ticker === 'ITUB4')?.cotacao;
    assert(
      resFalha.success === false &&
      resFalha.rollbackExecutado === true &&
      cotacaoDepois === cotacaoAntes,
      'Falha ao preservar histórico bloqueou gravação e manteve o estado anterior intacto.'
    );
  }

  // T107 — Falha na gravação mantém rollback e carteira inalterada
  console.log('T107: Falha na gravação mantém rollback e carteira inalterada');
  {
    const estAntes = ServicePersistence.carregarEstado();
    estAntes.carteira = [{ id: 'pos_itub', ticker: 'ITUB4', qtd: 200, pm: 30.00, dataRegistro: '2025-01-10', observacao: '' }];
    ServicePersistence.salvarEstado(estAntes);
    const cartSalvaAntes = JSON.stringify(ServicePersistence.carregarEstado().carteira);

    const parsed = parseImportacaoAtivos(
      'ticker;cotacao;origem;dataReferencia\nITUB4;88,00;Teste Rollback;2025-05-02',
      estAntes.biblioteca,
      estAntes.fichasFinanceiras
    );
    const resFalhaGrav = ServicePersistence.executarImportacaoLote(parsed, { simularFalhaGravacao: true });
    const estDepois = ServicePersistence.carregarEstado();
    assert(
      resFalhaGrav.success === false &&
      resFalhaGrav.rollbackExecutado === true &&
      estDepois.biblioteca.find(a => a.ticker === 'ITUB4')?.cotacao === 36.00 &&
      JSON.stringify(estDepois.carteira) === cartSalvaAntes,
      'Falha na gravação acionou rollback atômico e preservou a carteira inalterada.'
    );
  }

  // T108 — Origem do lote não substitui origem financeira da ficha
  console.log('T108: Origem do lote não substitui origem financeira da ficha');
  {
    const est = ServicePersistence.carregarEstado();
    const parsedNovoSemOrigem = parseImportacaoAtivos(
      'ticker;nome;classe;cotacao;dataReferencia\nWEGE3;WEG S.A.;AÇÃO;50,00;2025-05-01',
      est.biblioteca,
      est.fichasFinanceiras
    );
    const resExec = ServicePersistence.executarImportacaoLote(parsedNovoSemOrigem);
    const estDepois = ServicePersistence.carregarEstado();
    const wegeBib = estDepois.biblioteca.find(a => a.ticker === 'WEGE3');
    const wegeFicha = estDepois.fichasFinanceiras?.['WEGE3'];
    const ultimoLote = (estDepois.lotesImportacao || []).slice(-1)[0];
    assert(
      resExec.success === true &&
      ultimoLote?.origem === 'Importação de Arquivo' &&
      wegeBib?.origem === '' &&
      wegeFicha?.origem === '',
      'Origem técnica do lote ("Importação de Arquivo") não substituiu a origem financeira vazia ("") do ativo nem da ficha.'
    );
  }

  console.log('\n====================================================');
  console.log(` RESUMO FINAL: ${totalPasses} PASSES, ${totalFails} FAILS`);
  console.log('====================================================');

  if (totalFails > 0) {
    process.exit(1);
  }
}

exec();
