# Correção urgente — banner de corrupção após confirmar fundamentos (12/12/2026)

## O que aconteceu

Ao confirmar a atualização de fundamentos com o pacote de cobertura, a
Biblioteca zerou e, ao recarregar, apareceu "CORRUPÇÃO DETECTADA NO
ARMAZENAMENTO LOCAL — GRAVAÇÃO BLOQUEADA".

Causa exata: 12 FIIs reconciliados (APXR11, APXU11, ASRF11, EZTB11,
MGHT11, RBRI11, RBRK11, RDLS11, SHIP11, TRNT11, TSNC11, XPML11) têm DY
mensal negativo no informe oficial da CVM. A distribuição acumulada
derivada ficou negativa e foi gravada como **DPA negativo** na
biblioteca. A leitura rejeita DPA negativo e um único ativo inválido
marcava o estado inteiro como corrompido.

Os dados NÃO foram perdidos: biblioteca (1.395), cotações, fundamentos,
carteira, associações manuais e exclusões continuam gravados no
localStorage do navegador — só estavam bloqueados pela validação.

## Correção

- Parsers FII/FIAGRO: distribuição ≤ 0 vira ausência (null) explicada,
  nunca DPA negativo.
- Validador da prévia: DPA negativo/não-finito vira ausência com ressalva.
- Confirmação valida a biblioteca inteira antes de gravar: nunca mais
  "sucesso" gravando estado que a leitura julgaria corrompido.
- **Recuperação automática**: ao abrir com esta versão, o estado já
  gravado com DPA negativo é saneado (DPA → ausência), regravado e a
  biblioteca volta íntegra, sem exigir backup. Corrupção real (classe
  inválida, JSON truncado) continua detectada e bloqueada.

## Como publicar

Extraia o ZIP e envie ao GitHub arrastando as pastas `src` e `tests`,
com o `package.json` na raiz. A Vercel republica sozinha. Depois é só
abrir o site: a biblioteca volta com os 1.395 ativos e os fundamentos
gravados. Não restaure backup e não limpe os dados do navegador antes
disso. Em seguida, "Atualizar fundamentos" → Confirmar grava os campos
novos normalmente.

## Validação

- Reprodução com o informe FII real 2026: antes, confirmar → biblioteca
  0/CORRUPTED; depois, confirmar → recarregar com 1.395 íntegros.
- Novo `test:recuperacao-dpa` 12/12 (recuperação sem backup, carteira/
  associações/exclusões preservadas, corrupção real ainda bloqueada,
  ponta a ponta confirmar→recarregar, trava pré-gravação).
- Regressões verdes: cobertura 9/9, confirmar-quota 10/10, gate 10/10,
  fundamentos 13/13, ótimo-compra 14/14, painel 21/21, catálogo 39/39,
  cotações 14/14, associação manual 33/33, valuation 52/52, CC01, CC02,
  CC03 + worker, médios 35/35. Lint limpo, build passando.
