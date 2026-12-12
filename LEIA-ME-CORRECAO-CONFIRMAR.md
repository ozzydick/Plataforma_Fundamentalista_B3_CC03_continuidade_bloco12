# Correção — botão Confirmar parecia morto (quota do navegador)

## O que acontecia
Ao clicar em "Confirmar e Atualizar Fichas Reconciliadas", a gravação
estourava o limite de armazenamento local do navegador (quota), o sistema
desfazia tudo (rollback) e o aviso de erro aparecia atrás da janela de
importação. Resultado: nada gravado e nenhum sinal visível.

A causa do tamanho: indicadores calculados (dado derivado, com fórmula e
mensagem de cada um) eram gravados dentro das 1.395 fichas e de cada
snapshot do histórico, o histórico duplicava os dados e a biblioteca era
gravada em chaves duplicadas. O estado passava de 7,5 MB.

## Correção
- Forma gravada compacta: sem indicadores derivados (recalculáveis), sem
  duplicação no histórico e sem chaves duplicadas. Uso medido em escala
  real (biblioteca 1.395 + 965 fichas): de ~8,1 MB para ~3,2 MB.
- Erro de confirmação aparece dentro da janela de importação e o aviso
  flutuante fica acima dela — nunca silencioso.
- O botão mostra "Gravando fichas…" ao clicar.
- Nenhum dado existente é apagado: biblioteca, cotações, associações e
  exclusões são preservados; a compactação é só da forma gravada.

## Como enviar
Extraia o ZIP e envie ao GitHub arrastando as pastas `src` e `tests`, com
o `package.json` na raiz. A Vercel republica sozinha. Depois:
Biblioteca → Atualizar fundamentos → conferir a prévia → Confirmar.
