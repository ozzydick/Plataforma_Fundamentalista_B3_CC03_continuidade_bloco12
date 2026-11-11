# Plataforma Fundamentalista B3

Aplicação web para análise fundamentalista de ações, FIIs e FIAGROs da B3, com interface acessível pelo navegador.

## Requisitos de desenvolvimento

- Node.js 22 ou compatível com as versões travadas no lockfile.
- Bun (o projeto versiona `bun.lock`).

## Executar localmente

```bash
bun install --frozen-lockfile
bun run dev
```

Abra o endereço local informado pelo Vite no navegador.

## Validar a CC03

```bash
bun run check:lockfile
bun run test:cc03
bun run lint
bun run build
node scripts/verificar-build-cc03.mjs
```

O teste real do Worker gerado pelo Vite usa Playwright e Chromium:

```bash
bun run build:worker-smoke
bun run test:worker:browser
```

O teste de navegador requer Chromium instalado e a página de preview do Vite disponível em `http://127.0.0.1:4179/tests/worker-browser.html`. O workflow `.github/workflows/cc03-validation.yml` automatiza essa sequência no GitHub Actions.

## Acesso e distribuição

O build gera uma aplicação web estática em `dist/`, que pode ser publicada em hospedagem estática compatível. O acesso de uso é pelo navegador; o uso cotidiano não exige Google AI Studio nem terminal.

## Observações

- O arquivo `public/plataforma_b3_CC01.html` é mantido em paridade byte a byte com `public/plataforma_b3_CC01.txt`.
- A aplicação React/Vite tem seu ponto de entrada em `index.html` e `src/main.tsx`.
- Não configure chaves privadas no código publicado. Use variáveis de ambiente no ambiente de build/servidor conforme a integração utilizada.
