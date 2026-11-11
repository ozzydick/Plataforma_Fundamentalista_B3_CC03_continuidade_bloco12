# Auditoria de trabalho — Bloco 4 (CC03)

## Proteção adicional de arquivos ZIP

Foi adicionada validação preventiva dos metadados do Central Directory antes da descompactação:

- Máximo de 1 GiB descompactado por entrada.
- Máximo de 2 GiB descompactados por pacote ZIP.
- Rejeição de razão de expansão acima de 1.000:1 para entradas maiores que 1 MiB.
- A rejeição retorna erro explícito e não inicia a extração da entrada suspeita.

Esses limites são barreiras contra arquivos ZIP maliciosos ou impraticáveis; não substituem o orçamento de buffers do streaming nem constituem limite rígido de memória do navegador.

## Verificação independente de compatibilidade com os cinco ZIPs oficiais

Os metadados foram lidos diretamente dos cinco arquivos oficiais com `zipfile` (sem extrair o conteúdo integral):

| Arquivo | Total descompactado | Maior entrada | Maior razão relevante | Resultado dos novos limites |
|---|---:|---:|---:|---|
| COTAHIST_A2026.ZIP | 831.439.545 B | 831.439.545 B | 9,23:1 | Dentro |
| COTAHIST_D30102026.ZIP | 4.152.811 B | 4.152.811 B | 7,06:1 | Dentro |
| dfp_cia_aberta_2025.zip | 284.274.565 B | 64.632.563 B | 34,67:1 | Dentro |
| inf_mensal_fii_2026.zip | 9.065.471 B | 4.659.238 B | 19,11:1 | Dentro |
| inf_mensal_fiagro_202609.zip | 385.396 B | 316.656 B | abaixo de 1 MiB | Dentro |

## Integridade do pacote

- `plataforma_b3_CC01.html` e `plataforma_b3_CC01.txt` continuam idênticos byte a byte.
- O relatório oficial de homologação não foi promovido nem alterado para indicar aprovação.

## Pendências que permanecem

- A instalação das dependências npm continua expirando por timeout; build, typecheck e suíte T01–T51 não foram executados.
- Os cinco ZIPs foram verificados por leitura independente de metadados e conteúdo em auditorias anteriores, mas ainda não houve homologação completa do fluxo dentro da aplicação executada.
- O orçamento de memória cobre buffers controlados pelo processador; não é um teto global do heap JavaScript ou do descompressor nativo.

**Status:** pacote de trabalho com proteção preventiva ZIP; não homologado.
