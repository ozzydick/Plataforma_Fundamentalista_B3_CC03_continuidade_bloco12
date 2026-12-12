/**
 * Regressão CC03.2 — item crítico 2 (ambiguidade de separador, erro de 1000×)
 *
 * REGRA ÚNICA pt-BR: ponto = milhar, vírgula = decimal.
 * Valores ambíguos ("1.234", "12.345") e formato internacional ("1,234.56")
 * DEVEM ser rejeitados (null) — nunca interpretados silenciosamente.
 *
 * Cobre as três funções que compartilham a regra:
 *   - parseStrictNumber (services/validation)
 *   - limparValorNumericoImportacao (services/validation)
 *   - parseNumeroPublico (services/importacaoBasesPublicas/normalizador)
 *
 * Execução: bun run tests/test_numeros_ptbr_cc032.ts
 */
import { parseStrictNumber, limparValorNumericoImportacao, normalizarTextoNumericoPtBr } from '../src/services/validation';
import { parseNumeroPublico } from '../src/services/importacaoBasesPublicas/normalizador';

let passed = 0;
let failed = 0;

function check(id: string, condicao: boolean, detalhe: string) {
  if (condicao) {
    passed++;
    console.log(`PASS ${id}: ${detalhe}`);
  } else {
    failed++;
    console.error(`FAIL ${id}: ${detalhe}`);
  }
}

function eq(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 1e-9;
}

// --- Formatos válidos pt-BR (os três parsers devem concordar) ---
const validos: Array<[string, number]> = [
  ['1.234,56', 1234.56],
  ['1234,56', 1234.56],
  ['1,234', 1.234],
  ['1.234.567,89', 1234567.89],
  ['1.234.567', 1234567],
  ['1234', 1234],
  ['0,5', 0.5],
  ['-12,5', -12.5]
];
for (const [texto, esperado] of validos) {
  check(
    `V-${texto}`,
    eq(parseStrictNumber(texto, true), esperado) &&
      eq(limparValorNumericoImportacao(texto, true), esperado) &&
      eq(parseNumeroPublico(texto), esperado),
    `"${texto}" -> ${esperado} nos três parsers`
  );
}

// --- Decimal legado com 1 ou 2 dígitos após o ponto (sem ambiguidade) ---
check(
  'V-25.50',
  eq(parseStrictNumber('25.50'), 25.5) && eq(parseNumeroPublico('25.50'), 25.5),
  '"25.50" -> 25.5 (ponto com 2 dígitos não pode ser milhar pt-BR)'
);
check(
  'V-1.5',
  eq(parseStrictNumber('1.5'), 1.5) && eq(parseNumeroPublico('1.5'), 1.5),
  '"1.5" -> 1.5'
);

// --- AMBÍGUOS: ponto com exatamente 3 dígitos, sem vírgula -> null em todos ---
for (const texto of ['1.234', '12.345', '123.456', '-1.234']) {
  check(
    `A-${texto}`,
    parseStrictNumber(texto, true) === null &&
      limparValorNumericoImportacao(texto, true) === null &&
      parseNumeroPublico(texto) === null,
    `"${texto}" é ambíguo (milhar ou decimal?) e deve ser rejeitado (null)`
  );
}

// --- Formato internacional e agrupamentos inválidos -> null ---
for (const texto of ['1,234.56', '1.234.56', '1,234,567.89', '1..234,56', '12,34,56']) {
  check(
    `I-${texto}`,
    parseStrictNumber(texto, true) === null &&
      limparValorNumericoImportacao(texto, true) === null &&
      parseNumeroPublico(texto) === null,
    `"${texto}" fora da regra única pt-BR e deve ser rejeitado (null)`
  );
}

// --- Entradas inválidas clássicas continuam rejeitadas ---
for (const texto of ['25abc', '', '   ', 'abc', '1.2.3,4', '--12,5', 'NaN']) {
  check(
    `X-${texto || '(vazio)'}`,
    parseStrictNumber(texto, true) === null && parseNumeroPublico(texto) === null,
    `"${texto}" deve ser rejeitado (null)`
  );
}

// --- Helper expõe a forma canônica ---
check(
  'H-canonico',
  normalizarTextoNumericoPtBr('1.234,56') === '1234.56' &&
    normalizarTextoNumericoPtBr('1.234') === null &&
    normalizarTextoNumericoPtBr('1,234') === '1.234',
  'normalizarTextoNumericoPtBr: "1.234,56"->"1234.56", "1.234"->null, "1,234"->"1.234"'
);

console.log('--------------------------------------------------------------------------------');
console.log(`Números pt-BR CC03.2: TOTAL ${passed + failed} | APROVADO: ${passed} | REPROVADO: ${failed}`);
if (failed > 0) {
  process.exit(1);
}
