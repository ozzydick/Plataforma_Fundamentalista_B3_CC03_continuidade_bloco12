# Atualização — selo “Ótimo para compra pelos critérios” + correção dos fundamentos

Este pacote inclui **também a correção do bug de fundamentos** (a prévia que
não abria). É um envio só: não precisa enviar o pacote
`plataforma-b3-correcao-fundamentos.zip` separadamente.

## Como enviar

1. Extraia o ZIP.
2. No GitHub: **Add files → Upload files**, arraste as pastas `src` e
   `tests` e o arquivo `package.json` da raiz, mantendo as pastas.
3. Confirme o commit. A Vercel republica sozinha.

## O que muda

- **Correção**: “Atualizar fundamentos” abre a prévia para confirmar; o
  cabeçalho só afirma as competências após a gravação.
- **Selo “★ Ótimo para compra pelos critérios”** no cartão Situação do
  ativo e na Biblioteca, só quando: situação Favorável, análise completa,
  nenhum alerta grave e margem de segurança positiva em todos os modelos
  aplicáveis (ação: mínimo de 2 entre Graham, Bazin a 6% e DCF padrão;
  FII/FIAGRO: P/VP < 1, DY entre 6% e 20% e até/a partir das medianas dos
  pares quando há mediana). É diagnóstico dos critérios do sistema, não
  recomendação de compra/venda.
- **Filtro “★ Ótimo para compra (n)”** na Biblioteca, maior margem primeiro.
- **Aviso de entradas**: após atualizar cotações ou confirmar fundamentos,
  um aviso mostra quais ativos entraram na condição desde a última
  atualização, com tickers clicáveis. A primeira medição só registra a
  base, sem aviso; quem saiu é mencionado de forma discreta.

Depois de publicar: Biblioteca → Atualizar fundamentos → conferir a
prévia → Confirmar. Aí o filtro e o selo passam a ter dados para avaliar.
