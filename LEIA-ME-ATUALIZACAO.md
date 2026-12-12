# Atualização — FIAGROs + fundamentos automáticos + painel fundamentalista

Envie os arquivos deste ZIP ao repositório do GitHub **mantendo as pastas**
(inclusive a pasta `api/`, com os arquivos novos `fundamentos.js`,
`_fundamentos.js`, `mercado.js` e `_mercado.js`). A Vercel republica sozinha.

O que muda:

- Biblioteca: **1.395 ativos** (693 ações/units, 645 FIIs, **57 FIAGROs**).
  Os 56 FIAGROs novos entram na abertura, sem apagar nada; exclusões suas
  continuam respeitadas.
- Botão **“Atualizar fundamentos”** na Biblioteca: baixa DFP + informes
  FII/FIAGRO direto da CVM e abre a prévia para você confirmar (mesma
  conferência da importação manual). Também atualiza liquidez/volatilidade.
- **Situação do ativo** em destaque no topo da análise (Favorável / Neutra /
  Cautela / Desfavorável / Análise incompleta), com motivos e números, e o
  painel completo: valuation, rentabilidade, crescimento, caixa, solidez,
  renda, mercado/risco e comparativo setorial com mediana e n de pares.

Sem configuração extra na Vercel. Se algo falhar na busca (CVM/B3 fora do
ar), seus dados atuais ficam intactos e a importação manual continua valendo.
