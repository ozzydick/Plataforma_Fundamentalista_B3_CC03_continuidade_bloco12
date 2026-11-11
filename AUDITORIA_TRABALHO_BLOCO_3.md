# Auditoria de trabalho — Bloco 3 (CC03)

## Alterações implementadas

1. O processador incremental de linhas agora valida o tamanho do lote (1 a 10.000 linhas).
2. Foi adicionado limite explícito por linha (`limiteLinhaBytes`, padrão 1 MiB estimado em UTF-16), incluindo linhas sem delimitador e última linha do arquivo.
3. O orçamento estimado de buffers ativos agora considera também o lote de linhas retido, além do chunk e fragmento pendente.
4. Ao exceder o orçamento por linha ou de buffers, o processamento interrompe com erro explícito em vez de continuar acumulando texto sem limite.
5. Foram acrescentados testes T49–T51 para linha excessiva, lote inválido e preservação de linhas em lotes válidos.
6. HTML e TXT foram sincronizados e comparados byte a byte.

## Limites e ressalvas

- O limite é um orçamento conservador de buffers controlados por este processador; não representa um teto rígido para todo o heap do navegador, runtime, descompressor nativo, estruturas dos acumuladores ou React.
- A entrada principal da interface já passa `File` como `Blob` e usa leitura por fatias/streams; a função antiga `extrairArquivosDeZipOffline(zipBytes)` ainda materializa saída textual completa e não deve ser usada no fluxo principal para arquivos grandes. Ela permanece por compatibilidade.
- O orçamento usa estimativa de 2 bytes por caractere JavaScript, não medição exata do alocador.
- `tsc --noEmit` foi tentado, mas não iniciou a verificação do projeto porque as dependências/tipos locais não estão instalados (`vite/client` ausente). A instalação npm anterior expirou; portanto T49–T51 foram adicionados, mas não executados nesta etapa.
- Nenhum status de homologação foi promovido. O relatório oficial continua parcial até a execução da suíte e homologação integral com as bases oficiais dentro do próprio aplicativo.

## Próxima ação técnica

Instalar dependências em ambiente com acesso ao registry e executar build, typecheck e toda a suíte; corrigir eventuais falhas em conjunto. Depois executar a importação oficial completa pelo fluxo Blob/ZIP e conferir os resultados e relatórios antes de declarar homologação.
