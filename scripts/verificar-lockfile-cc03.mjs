import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lockText = readFileSync('bun.lock', 'utf8').replace(/,\s*([}\]])/g, '$1');
const lock = JSON.parse(lockText);
const workspace = lock.workspaces?.[''];
if (!workspace) throw new Error('Workspace raiz ausente no bun.lock.');

const groups = ['dependencies', 'devDependencies'];
const errors = [];
for (const group of groups) {
  const declared = pkg[group] ?? {};
  const locked = workspace[group] ?? {};
  for (const [name, range] of Object.entries(declared)) {
    if (!(name in locked)) errors.push(`${group}: ${name} não consta no bun.lock`);
    else if (locked[name] !== range) errors.push(`${group}: ${name} diverge (package.json=${range}; bun.lock=${locked[name]})`);
  }
  for (const name of Object.keys(locked)) {
    if (!(name in declared)) errors.push(`${group}: ${name} consta no bun.lock, mas não no package.json`);
  }
}
if (errors.length) {
  console.error('Falha de consistência package.json/bun.lock:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Lockfile consistente: ${Object.keys(workspace.dependencies ?? {}).length} dependências e ${Object.keys(workspace.devDependencies ?? {}).length} dependências de desenvolvimento.`);
