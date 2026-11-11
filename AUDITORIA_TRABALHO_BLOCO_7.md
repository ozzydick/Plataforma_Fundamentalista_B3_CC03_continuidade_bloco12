# Auditoria de trabalho — Bloco 7

Data: 06/11/2026  
Projeto: Plataforma Fundamentalista B3 — CC03

## Otimizações aplicadas

1. O acumulador CVM DFP passou a aceitar uma lista de CNPJs permitidos e descarta, antes de armazenar contas, companhias fora do escopo de identidade homologado. A lista é derivada dos vínculos oficiais e dos vínculos manuais informados. A normalização mantém o formato de CNPJ esperado pelo parser.
2. No modo de homologação, o COTAHIST é limitado aos cinco ativos-alvo BBAS3, ITUB4, HGLG11, MXRF11 e SNAG11. Fora desse modo, o comportamento geral permanece sem filtro implícito, salvo quando o chamador fornece `apenasTickersB3`.
3. O cálculo SHA-256 usa WebCrypto nativo para arquivos de até 96 MiB, evitando custo excessivo do hasher JavaScript puro. Acima desse limite, mantém o caminho incremental em blocos, sem materializar o arquivo inteiro.
4. A verificação de heap no acumulador COTAHIST passou a ser amostrada a cada 4.096 linhas, em vez de consultar o runtime a cada registro. Isso remove uma chamada de medição por linha em arquivos anuais multimilionários.
5. O helper de homologação passou a aceitar configuração explícita do tamanho do bloco e do lote, para execução controlada em ambientes com diferentes capacidades.
6. HTML e TXT foram sincronizados e comparados byte a byte.

## Testes automatizados

- Suíte CC03 T01–T52: **52 aprovados, 0 falhas** após as alterações do bloco.
- Typecheck direcionado do módulo `src/services/importacaoBasesPublicas/index.ts`: **aprovado** usando TypeScript global e declaração mínima de `process` para o ambiente sem `@types/node`.
- Build Vite e typecheck integral do aplicativo: ainda pendentes, pois as dependências do projeto não estão instaladas.

## Execução com arquivos oficiais completos

Foi executada a importação integrada de quatro ZIPs oficiais reais (COTAHIST diário, DFP 2025, Informe Mensal FII 2026 e Informe Mensal FIAGRO 09/2026), sem o COTAHIST anual:

- Conclusão em aproximadamente 24,2 segundos.
- Os quatro arquivos foram reconhecidos.
- COTAHIST diário: 5 registros-alvo aceitos, sem erros.
- DFP: 1.181.144 linhas contabilizadas, com 2 erros reportados no arquivo; parser acumulou apenas as companhias vinculadas ao conjunto oficial de identidades.
- FII: 35.205 registros contabilizados, sem erros.
- FIAGRO: 1.009 registros contabilizados, sem erros e 5 avisos.
- Prévia gerou os cinco ativos do escopo de homologação no relatório, mas também trouxe outros ativos vinculados e 1.737 pendências de correspondência do universo CVM. Não se deve tratar a prévia ampla como homologação final dos cinco ativos sem revisar esse conjunto de pendências.

O COTAHIST anual real foi iniciado separadamente. A execução alcançou aproximadamente 70% (cerca de 2,37 milhões de linhas processadas) em cinco minutos e foi interrompida pelo limite de execução do ambiente. Portanto, o COTAHIST anual **não foi homologado integralmente** e a conferência integrada Diário × Anual com o arquivo oficial completo continua pendente.

## Limitações e próximo passo

- O COTAHIST anual contém cerca de 3,37 milhões de registros tipo 01 e é o gargalo de tempo atual. A leitura é incremental e reporta progresso, mas ainda precisa de uma estratégia de execução mais eficiente/assíncrona (por exemplo, Worker) ou de uma rotina de auditoria em execução prolongada.
- O limite de memória implementado protege buffers internos e amostra heap quando a API do runtime está disponível; não representa garantia absoluta de limite para todo o heap do navegador.
- Build completo, typecheck integral e homologação final dos cinco ZIPs oficiais em uma única execução permanecem pendentes.

## Conclusão

Bloco 7 melhora o desempenho do hash e reduz o custo de acumulação DFP/COTAHIST. Os testes unitários e o typecheck direcionado passaram. A CC03 permanece candidata de trabalho, não homologada integralmente, até concluir a importação do COTAHIST anual real e as verificações de build e integração.
