# Atualização — Biblioteca completa (ações + FIIs) e cotação automática

## O que muda
- Biblioteca passa a ter todas as ações/units (693) e todos os FIIs (645)
  listados na B3 no pregão de 11/12/2026, mais o SNAG11 já existente:
  1.339 ativos, só com identidade oficial (ticker, nome, ISIN e CNPJ quando
  inequívoco). Cotação/fundamentos não são inventados: aparecem como
  "aguardando importação" até atualizar.
- Sua biblioteca atual recebe os ativos que faltam sem apagar nem
  sobrescrever nada seu. Ativo excluído não volta.
- Botão "Atualizar cotações" na aba Biblioteca: busca o fechamento do
  último pregão direto na B3 (função serverless em api/, custo zero, sem
  chave e sem configuração extra na Vercel). Não é tempo real.
  A importação manual continua como reserva.

## Como publicar
1. Extraia este ZIP.
2. No GitHub do repositório, use "Add files → Upload files" e arraste as
   PASTAS (api, scripts, src, tests) e os arquivos da raiz
   (CATALOGO_B3_FONTES.md, package.json), mantendo a estrutura.
   Não arraste os arquivos soltos sem as pastas.
3. Confirme o commit. A Vercel republica sozinha, incluindo a função
   api/cotacoes.js — nenhuma configuração adicional é necessária.
4. Abra o site, aba Biblioteca: a lista completa aparece e o botão
   "Atualizar cotações" preenche os preços do último pregão.

Detalhes de fontes e critérios: CATALOGO_B3_FONTES.md
