/**
 * Declarações globais específicas do Worker CC03.
 *
 * IMPORTANTE (CC03.2, item crítico 5a): este arquivo NÃO pode declarar `process`.
 * Uma declaração anterior (`declare const process: { memoryUsage?: ... }`) sombreava
 * o tipo `process` do Node (@types/node, já incluído no tsconfig) em TODO o projeto
 * e quebrava o `tsc --noEmit` com 32 erros (`process.cwd()`, `process.exit()`,
 * `process.env` etc. passavam a não existir). O `process` do Node é o dono do tipo;
 * o uso em `zipExtractor.ts` (`typeof process !== 'undefined'` + `process.memoryUsage()`)
 * é protegido em runtime e tipado por @types/node.
 */
interface ImportMeta {
  url: string;
}
