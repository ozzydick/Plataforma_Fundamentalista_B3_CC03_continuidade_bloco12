import { pathToFileURL } from 'node:url';

const playwrightModule = process.env.CC03_PLAYWRIGHT_MODULE;
const { chromium } = playwrightModule
  ? await import(pathToFileURL(playwrightModule).href)
  : await import('playwright');

const baseUrl = process.env.CC03_WORKER_SMOKE_URL || 'http://127.0.0.1:4179/tests/worker-browser.html';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const pageErrors = [];
  const workerUrls = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('worker', (worker) => workerUrls.push(worker.url()));
  const response = await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30_000 });
  if (!response?.ok()) throw new Error(`Página smoke test indisponível: HTTP ${response?.status() ?? 'sem resposta'}`);
  await page.waitForFunction(
    () => document.documentElement.dataset.testStatus === 'pass' || document.documentElement.dataset.testStatus === 'fail',
    undefined,
    { timeout: 45_000 }
  );
  const result = await page.locator('#result').textContent();
  if (pageErrors.length) throw new Error(`Erro no navegador: ${pageErrors.join(' | ')}`);
  if (workerUrls.length === 0) throw new Error('Nenhum Web Worker real foi iniciado pelo bundle Vite.');
  if ((await page.locator('html').getAttribute('data-test-status')) !== 'pass') {
    throw new Error(`Worker smoke test falhou: ${result}`);
  }
  console.log(JSON.stringify({ workerUrls, resultado: JSON.parse(result || '{}') }, null, 2));
} finally {
  await browser.close();
}

