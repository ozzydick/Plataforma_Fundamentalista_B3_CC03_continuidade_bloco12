# Auditoria de trabalho — Bloco 5 (CC03)

## Correção do caminho de extração integral

A função `extrairArquivosDeZipOffline` retornava strings completas, acumulando todas as linhas em arrays e depois juntando o texto. Isso podia materializar bases muito grandes apesar de usar um leitor incremental internamente.

Foi adicionado um limite explícito de materialização (32 MiB por padrão, configurável pelo chamador). A função soma os tamanhos descompactados das entradas TXT/CSV antes de iniciar a leitura e retorna erro claro se o total exceder o orçamento. Isso evita começar uma extração que inevitavelmente acumularia conteúdo acima do limite.

O fluxo principal da CC03 permanece baseado em `criarStreamDescompactadoEntradaZip` + `processarStreamLinhasIncremental` no `validadorBases.ts`; não foi alterada sua semântica de prévia/reconciliação.

## Teste adicionado

- T52: verifica que a API de extração integral bloqueia conteúdo acima do limite configurado.

## Verificações

- `plataforma_b3_CC01.html` e `.txt` sincronizados a partir do mesmo conteúdo.
- Não houve alteração do relatório oficial de homologação.
- `npm install` foi tentado novamente com timeout de 60 segundos e expirou; build, typecheck e testes T01–T52 permanecem não executados.

## Limitações explícitas

- A API legada ainda recebe o ZIP como `Uint8Array`, portanto o próprio ZIP comprimido já está materializado na memória. O limite novo controla apenas a materialização do conteúdo descompactado retornado como strings.
- O fluxo oficial baseado em `Blob.slice` é o caminho recomendado para arquivos grandes, mas ainda requer execução integrada em navegador para homologação final.
- Não se declara teto global de heap JavaScript nem homologação concluída.

**Status:** correção defensiva aplicada; candidato de trabalho, não homologado.
