#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

printf '\n== CC03 | Recuperação e validação do ambiente ==\n'
printf 'Projeto: %s\n' "$ROOT"

if ! command -v bun >/dev/null 2>&1; then
  echo 'ERRO: Bun não está instalado. Este projeto versiona bun.lock.' >&2
  echo 'Execute em ambiente com Bun e acesso HTTPS ao registry.' >&2
  exit 20
fi

printf '\n[1/5] Instalando dependências pelo bun.lock...\n'
bun install --frozen-lockfile

printf '\n[2/5] Executando suíte de regressão CC03...\n'
bun run test:cc03

printf '\n[3/5] Executando typecheck completo...\n'
bun run lint

printf '\n[4/5] Executando build Vite...\n'
bun run build

printf '\n[5/5] Verificando artefato de build...\n'
test -s dist/index.html
printf 'OK: dist/index.html gerado (%s bytes).\n' "$(wc -c < dist/index.html | tr -d ' ')"

printf '\nSUCESSO: dependências, testes, typecheck e build concluídos.\n'
printf 'A validação do Worker em navegador real permanece uma etapa separada.\n'
