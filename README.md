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
bun run test:valuation
bun run test:cc01
bun run test:cc02
bun run test:numeros-ptbr
bun run test:cc03-medios
bun run tests/test_recomendacoes_finais.ts
bun run test:associacao-manual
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

## Valuation (Graham, Bazin e DCF)

O módulo Valuation de Ações calcula Graham Number, Preço Teto de Bazin, múltiplos (DY, P/L, P/VP) e, desde a CC03.3, o **Fluxo de Caixa Descontado (DCF)** com valor terminal de Gordon:

- Valor da empresa = soma dos fluxos de caixa livre projetados e descontados + valor presente do valor terminal.
- Valor terminal (Gordon) = FCL do ano seguinte / (taxa de desconto − crescimento na perpetuidade).
- Valor do equity = valor da empresa − dívida líquida; valor por ação = equity / quantidade de ações.

**Premissas explícitas:** todas as premissas do DCF (fluxo de caixa livre base, taxa de desconto, crescimento do FCL, crescimento na perpetuidade, anos de projeção, dívida líquida e quantidade de ações) são visíveis e editáveis na tela; não há nenhum default escondido. O fluxo de caixa livre base pode ser informado manualmente a partir da DFC da empresa ou preenchido com a extração automática da DFP importada: o extrator lê o **FCO (conta 6.01)** e o **CAPEX (subconta de 6.02 de aquisição de imobilizado, somente com casamento único e inequívoco)** e deriva o FCL = FCO + CAPEX, mostrando na tela a conta DFP de origem de cada número. Quando o casamento do CAPEX é ambíguo ou a conta não existe, nada é estimado — o campo fica como não extraído e a entrada manual continua valendo. O DCF é informativo e não configura recomendação de compra ou venda.

## Como ler as cores (CC03.4)

O sistema usa um conjunto pequeno e fixo de cores semânticas, definido em `src/index.css` (`@theme --color-sinal-*` e classes `.selo-sinal-*`). A mesma cor tem sempre o mesmo significado em todo o sistema, e a cor **nunca** é a única forma de entender: todo estado colorido vem acompanhado de texto/rótulo e número. A legenda também aparece na tela, logo abaixo da navegação de abas.

| Cor | Significado | Onde aparece |
| --- | --- | --- |
| Verde | Favorável / aprovado / abaixo do valor justo | Margem de segurança positiva (Graham, Bazin, DCF), veredito, P/VP abaixo de 1x, resultado e rentabilidade positivos, status "Aprovado" |
| Âmbar | Atenção / ressalva / dado incompleto ou duvidoso | P/VP acima da referência (1,5x), status "Aprovado com ressalvas", cotação indisponível, importação com ressalvas |
| Vermelho | Desfavorável / rejeitado / bloqueado / acima do valor justo | Margem de segurança negativa, resultado e rentabilidade negativos, registros rejeitados, importação bloqueada |
| Azul | Informação / dado de referência | Diagnósticos informativos, origem dos dados, links e ações secundárias |
| Cinza | Neutro / sem avaliação / sem dados | Margem zero (cotação igual à estimativa), valor ausente ("—"), estado sem dados |

Regras aplicadas:

- **Preço vs. valor justo:** cada modelo (Graham, Bazin, DCF) mostra um selo com a palavra — "Abaixo do valor justo", "No valor justo", "Acima do valor justo" ou "Sem dados suficientes" — além do valor em R$ e da margem em %.
- **Indicadores:** o P/VP na Biblioteca é comparado com a referência de Graham (1,5x) e rotulado ("Abaixo do valor patrimonial", "Até a referência (1,5x)", "Acima da referência (1,5x)"). O DY é exibido em cor neutra, porque o valor sozinho não tem referência de "bom" ou "ruim".
- **Dados e importação:** aprovado, aprovado com ressalvas, rejeitado e bloqueado usam sempre as mesmas cores e os mesmos rótulos; uma importação bloqueada explica o motivo na tela, junto ao botão de confirmação.
- O aplicativo usa apenas o tema escuro (fundo `#0b0e17`); os tons foram escolhidos para contraste legível sobre esse fundo.

## Estrutura da interface (CC03.4)

A hierarquia segue um princípio simples: **o resultado primeiro, o detalhe depois**.

- **Valuation de Ações:** a faixa "Veredito — preço vs. valor estimado" aparece antes do formulário, com um selo por modelo e uma frase de síntese (ex.: "Cotação abaixo do valor estimado em 2 de 3 modelos aplicáveis"). Abaixo, os parâmetros à esquerda e os cartões de cada modelo à direita, com as premissas e a origem dos dados. O veredito é uma síntese dos modelos calculados e **não** é uma recomendação de compra.
- **Importação (Bases B3/CVM):** fluxo guiado em passos — selecionar arquivos → acompanhar o progresso → conferir a prévia (arquivos, reconciliados, pendentes, conflitos) → confirmar. Nada é gravado sem confirmação, e um bloqueio explica o motivo e o próximo passo em linguagem simples.
- **Biblioteca e Carteira:** tabelas com rolagem horizontal contida em telas estreitas; estados vazios orientam o próximo passo ("Sua biblioteca está vazia. Importe as bases...").
- **O que foi deliberadamente simplificado:** o banner do código-fonte do checkpoint (CC01) foi removido do topo de todas as abas — as mesmas ações (baixar, copiar, ver código) continuam no cabeçalho. Rótulos internos ("Checkpoint CC01", "Modo Homologação Offline-First", códigos como `DADO_INSUFICIENTE` e `null`) foram substituídos por texto em português claro.
- **O que não foi feito de propósito:** nenhum gráfico, aba, configuração ou funcionalidade nova além das aprovadas.

## Recomendações finais (aprovadas por Rodrigo)

1. **Calculadoras de FII e FIAGRO:** as abas de FIIs e FIAGROs agora calculam os indicadores do fundo selecionado na biblioteca, reutilizando `gerarFichaPadraoAtivo` + `calcularIndicadoresFicha` (P/VP, DY, vacâncias, Cap Rate, spread, LTV, inadimplência, exposição a CRAs). Mesma estrutura premium das demais abas — veredito (P/VP vs. valor patrimonial) primeiro, detalhe depois, cores semânticas sempre com texto e número. Sem VP/VPA, o indicador aparece como "Sem dados suficientes" e o P/VP nunca é fabricado.
2. **Extração de FCO e CAPEX da DFP para o DCF:** ver a seção Valuation acima. Regras: FCO da conta 6.01; CAPEX só com casamento único de subconta 6.02 de aquisição de imobilizado (ambíguo ou ausente = não extraído); FCL = FCO + CAPEX só quando ambos existem. A tela do DCF mostra a conta de origem e permite preencher — e corrigir — o FCL manualmente.
3. **Higiene:** removidas as dependências mortas `@google/genai`, `dotenv`, `express`, `motion`, `lucide-react`, `autoprefixer`, `esbuild`, `tsx` e `@types/express` (nenhuma importada em lugar nenhum; `bun.lock` atualizado). O campo de inflação do simulador agora calcula o retorno real (Fisher) e o patrimônio final em valores de hoje, sem alterar o cálculo nominal de juros compostos. Corrigido o formato do spread negativo (`+-1.50%` → `-1.50%`).

Suíte dedicada: `tests/test_recomendacoes_finais.ts` (30 testes: R1.1–R1.9, R2.1–R2.14, R3.1–R3.7).

## Associação manual de pendências (aprovada por Rodrigo)

Quando um registro importado não tem correspondência automática por ISIN ou CNPJ com o catálogo, ele cai na aba **Pendentes de Correspondência** do modal de importação. A sub-aba **Associações manuais** (botão no modal ou no botão “Resolver por associação manual →”) resolve esses casos, um registro por vez:

1. Escolha o ativo de destino na lista (só ativos da sua biblioteca) e clique em **Vincular**.
2. Confira o painel — registro → ativo, data e avisos — e clique em **Confirmar vínculo**.
3. A prévia é processada novamente sozinha: o registro sai da lista de pendentes e passa a reconciliar com o critério **ASSOCIACAO_MANUAL_USUARIO**.

Regras (Seção 9 — nunca vincular por semelhança de nome):

- A associação é sempre uma escolha explícita sua, registrada com data e origem `ASSOCIACAO_MANUAL`. Nada é vinculado automaticamente.
- Um registro só pode ter **uma** associação ativa. Vincular de novo um registro que já tem associação exige confirmação explícita e **substitui** a anterior — nunca há duas ativas nem substituição silenciosa.
- Se o ISIN ou o CNPJ do registro já aponta no catálogo para outro ticker, a criação exige confirmação explícita. (O ISIN/CNPJ do ativo de destino ser diferente do registro **não** é conflito: se fossem iguais, o registro teria reconciliado sozinho.)
- FIAGRO com várias classes no mesmo CNPJ (ex.: CNPJ 19.123.456/0001-77, sem ISIN): o vínculo carrega o nome da classe do registro, e só aquela classe reconcilia.
- **Desfazer** (com confirmação) remove a associação e o registro volta para a lista de pendentes na próxima prévia.
- As associações são salvas junto aos dados locais (mesma chave e versionamento); nenhuma gravação parcial as apaga em silêncio. O backup JSON ainda não as inclui — a restauração mantém as associações atuais.

Suíte dedicada: `tests/test_associacao_manual.ts` (33 testes: AM1–AM12), comando `bun run test:associacao-manual`.

## Acesso e distribuição

O build gera uma aplicação web estática em `dist/`, que pode ser publicada em hospedagem estática compatível. O acesso de uso é pelo navegador; o uso cotidiano não exige Google AI Studio nem terminal.

## Observações

- O arquivo `public/plataforma_b3_CC01.html` é mantido em paridade byte a byte com `public/plataforma_b3_CC01.txt`.
- A aplicação React/Vite tem seu ponto de entrada em `index.html` e `src/main.tsx`.
- Não configure chaves privadas no código publicado. Use variáveis de ambiente no ambiente de build/servidor conforme a integração utilizada.
