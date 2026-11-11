import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const html = join(root, 'public/plataforma_b3_CC01.html');
const txt = join(root, 'public/plataforma_b3_CC01.txt');
const dist = join(root, 'dist');
const entry = join(dist, 'index.html');

if (!existsSync(html) || !existsSync(txt)) throw new Error('Arquivos HTML/TXT oficiais não encontrados.');
if (readFileSync(html).compare(readFileSync(txt)) !== 0) throw new Error('HTML e TXT divergentes.');
if (!existsSync(entry) || statSync(entry).size === 0) throw new Error('dist/index.html ausente ou vazio.');

const assetsDir = join(dist, 'assets');
if (!existsSync(assetsDir)) throw new Error('Diretório dist/assets ausente.');
const assets = readdirSync(assetsDir).filter((name) => statSync(join(assetsDir, name)).isFile());
if (!assets.some((name) => name.endsWith('.js'))) throw new Error('Bundle JavaScript não foi gerado.');
const js = assets.filter((name) => name.endsWith('.js'));
const bundles = js.map((name) => readFileSync(join(assetsDir, name), 'utf8'));
const workerAsset = js.find((name) => /importacaoBasesPublicas\.worker.*\.js$/i.test(name));
if (!workerAsset) {
  throw new Error('Bundle dedicado importacaoBasesPublicas.worker não foi emitido pelo Vite.');
}
const workerBundle = readFileSync(join(assetsDir, workerAsset), 'utf8');
for (const marker of ['PROCESSAR', 'RESULTADO', 'PROGRESSO']) {
  if (!workerBundle.includes(marker)) {
    throw new Error(`Protocolo do Worker incompleto no bundle dedicado: marcador ${marker} ausente.`);
  }
}
if (!bundles.some((content) => content.includes('new Worker') || content.includes('Worker('))) {
  throw new Error('Cliente não referencia a inicialização de Worker no bundle principal.');
}
console.log(`Build CC03 validado: ${assets.length} asset(s), ${js.length} bundle(s) JS; HTML/TXT idênticos; Worker dedicado ${workerAsset} e protocolo completo presentes.`);
