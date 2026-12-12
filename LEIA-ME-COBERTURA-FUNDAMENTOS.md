# Correção — cobertura dos fundamentos (VPA/DPA/LPA/FCL) e tela de valuation

**O que aconteceu:** confirmar fundamentos gravava 965 ativos, mas VPA e
DPA de ação ficavam vazios em 100% dos casos, BBAS3/VALE3 sem nem LPA,
PETR4 sem FCL — Graham/Bazin/DCF inaplicáveis e o filtro "Ótimo para
compra" em 0 por campo essencial vazio, não pelos critérios.

**Causas (conferidas nos arquivos reais da CVM):**

1. A composição de capital real usa `QT_ACAO_*_TESOURO`; o parser lia
   `TESOURARIA` → tesouraria sempre vazia → ações em circulação nunca
   derivadas → VPA/DPA/DCF sem base.
2. VPA e DPA nunca eram derivados (a DFP não traz conta unitária de VPA).
   Agora: VPA = PL atribuído aos controladores / ações em circulação;
   DPA = dividendos/JCP pagos no exercício (DFC 6.03, só acionistas,
   sem recebidos nem não controladores) / ações em circulação;
   LPA derivado (lucro atribuído / ações) quando a conta 3.99 vem
   zerada. Metodologia registrada na prévia/ficha.
3. LPA por classe assumia sufixo fixo: na Vale a ON é a subconta .02
   (a .01 é PNA zerada); no BB o LPA está na conta 3.99 (2,40) com a
   básica zerada. Classe agora vem da descrição.
4. CAPEX não casava "Aquisições de ativos imobilizados e intangíveis"
   (Petrobras) nem "Compra de ativo imobilizado" (BB). Casamento por
   verbo de aquisição + imobilizado, único e inequívoco; ambíguo
   continua vazio, sem estimar.
5. Quantidades em milhares de ações (Vale) escaladas ×1.000 após
   conferência lucro atribuído/LPA, com aviso registrado.
6. Lucro e PL agora são os atribuídos aos controladores (antes podia
   entrar o total com não controladores).
7. FII: DPA = soma de DY mensal × VP/cota nos meses do informe anual
   (em dez/2026 são 10 competências — o DY subestima o de 12 meses, e
   a prévia avisa quantos meses entraram).
8. FIAGRO: `Dividend_Yield_Mes` é percentual (0,83 = 0,83% a.m.), não
   fração como no FII — estava inflado ×100. DPA anualizado do mês,
   com a anualização explícita.
9. Tela Valuation de Ações: LPA/VPA/DPA/FCL/dívida líquida/ações em
   circulação agora vêm preenchidos da ficha ao abrir Analisar (antes
   o FCL exigia clique e campo ausente virava o texto "null"; valores
   do ativo anterior podiam vazar). Biblioteca: ausência mostra
   "não consta na fonte" ou "aguardando fundamentos", nunca branco mudo.

**Cobertura medida no pipeline real** (DFP 2025 + Informe FII 2026 +
FIAGRO 11/2026, 965 reconciliados; antes → depois):

| Campo | Ações (502) | FII (456) | FIAGRO (7) |
|---|---|---|---|
| LPA | 386 → 498 | — | — |
| VPA / VP por cota | 0 → 499 | 453 → 453 | 5 → 5 |
| DPA | 0 → 322 | 0 → 306 | 0 → 3 |
| Ações em circulação | 0 → 502 | — | — |
| FCO | 495 → 495 | — | — |
| CAPEX | 208 → 360 | — | — |
| FCL | 215 → 375 | — | — |
| Lucro líquido | 487 → 498 | — | — |
| Caixa | 460 → 494 | — | — |

Casos: PETR4 LPA 8,54, VPA 32,26, DPA 3,51 (DY 8,8%), FCL R$ 91,6 bi,
margens 47,6%/29,3%/22,1%, liquidez corrente 0,71x, situação Favorável
e selo ótimo (Graham 49,5%, Bazin 31,9%, DCF 54,2%). BBAS3 LPA 2,40,
VPA 33,15, DPA 1,17. VALE3 LPA 3,24, VPA 43,17, DPA 4,68.
Simulação com cotações reais (pregão 11/12/2026): **107 ativos**
atingiriam o selo "Ótimo para compra pelos critérios".

**O que continua ausente, com evidência:** DPA de 180 ações sem linha
de proventos pagos na DFC (não pagaram ou não consta); CAPEX de 142
ações sem casamento único (só intangível, ambíguo ou ausente — não
estimado); 3 ações com DFP zerada (ex.: TIMS3/GEPA3, holding sem
demonstrativo consolidado com valores); FII sem DPA quando o informe
não traz DY/VP nos meses; maioria dos 57 FIAGROs não consta dos
informes FII/FIAGRO de out/nov/2026 (só 7 reconciliam; SNAG11 ausente
do informe 11/2026) — ausência na fonte oficial, sem vínculo por nome.
EV/EBITDA, ROIC, cobertura de juros, inadimplência/Basileia e
vacância/garantias seguem sem fonte estruturada aberta.

**Publicação:** extrair o ZIP, GitHub → Add files → Upload files,
arrastar as pastas (não arquivos soltos), confirmar o commit; a Vercel
republica. Depois, no site: "Atualizar fundamentos" → confirmar a
prévia para regravar as fichas com VPA/DPA/FCL.
