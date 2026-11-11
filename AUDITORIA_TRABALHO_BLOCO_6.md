# Auditoria de trabalho — Bloco 6

Data: 06/11/2026
Projeto: Plataforma Fundamentalista B3 — CC03

## Correções realizadas

1. Corrigido o teste T32: ele tentava provocar estouro de memória configurando 128 bytes, mas o próprio contrato do importador rejeita limites abaixo de 16 MiB antes de iniciar o processamento. O teste agora verifica explicitamente essa rejeição, sem confundir validação de parâmetro com estouro durante o streaming.
2. Corrigida a identidade do SNAG11 nos dados de referência e nos testes para ISIN `BRSNAGCTF000` e CNPJ `28.152.777/0001-90`.
3. Atualizadas as cotações de fechamento de 30/10/2026 nos dados de homologação e expectativas relacionadas para BBAS3 R$ 16,47; ITUB4 R$ 38,69; HGLG11 R$ 149,50; MXRF11 R$ 8,88; SNAG11 R$ 9,58.
4. Corrigida a divergência entre os arquivos COTAHIST diário e anual de referência. Antes, o diário mantinha preços antigos para BBAS3 e ITUB4 enquanto o anual já tinha os preços auditados.
5. Removido o arquivo temporário de homologação utilizado durante a investigação.
6. Reconfirmada a identidade byte a byte entre `public/plataforma_b3_CC01.html` e `.txt`.

## Execução de testes

- Suíte `tests/test_importacao_bases_publicas_cc03.ts`: **52 aprovados, 0 falhas**.
- Execução realizada com o `ts-node` global disponível no ambiente, em modo transpile-only, com resolução ESM experimental. Portanto, este resultado é execução funcional da suíte, não substitui o typecheck integral do projeto.
- Typecheck direcionado do módulo `src/services/importacaoBasesPublicas/index.ts`, com TypeScript global e bibliotecas DOM/ES2022: **aprovado, sem erros**.
- Typecheck completo do projeto: não executado com sucesso porque a dependência de tipos `vite/client` não está instalada no ambiente (`TS2688`).
- Build Vite: pendente, pois Vite e dependências do projeto não estão instalados localmente e a instalação npm não concluiu.

## Homologação dos ZIPs oficiais completos

Foi iniciada uma execução integrada dos cinco ZIPs oficiais reais. A execução ultrapassou 5 minutos sem produzir resultado final e foi interrompida por timeout do ambiente. Portanto, **não se declara homologação integrada concluída**. A auditoria independente dos arquivos oficiais e os testes funcionais com fixtures permanecem evidências distintas e não devem ser confundidos.

## Resultado do bloco

O conjunto de testes da CC03 passa integralmente (52/52) e o módulo central de importação passa no typecheck direcionado. A versão ainda é candidata de trabalho: build completo e homologação integrada dos ZIPs oficiais permanecem pendentes.
