# Auditoria integrada CC03 — B3/CVM, prévia, persistência e confirmação

**Status:** bloco de implementação e auditoria estática concluído; homologação executável integral ainda pendente.

## Escopo tratado em conjunto

1. Integração de importação B3/CVM e reconciliação.
2. Cancelamento, reinício seguro e integridade da prévia.
3. Persistência, histórico e rollback.
4. Confirmação explícita, inclusive importação parcial.
5. Interface da prévia e relatório de homologação.

## Alterações implementadas

### 1. Confirmação parcial deixou de ser automática

- `confirmarImportacaoPrevia` agora usa `permitirParcial: false` como padrão.
- A interface detecta rejeitados, conflitos e duplicidades conflitantes.
- Quando existem pendências, apresenta aviso visual e pede confirmação adicional via diálogo do navegador.
- A mensagem informa quantos itens serão aprovados, rejeitados e conflitantes.
- Se o usuário cancelar o diálogo, nenhuma gravação é executada.
- A gravação parcial continua disponível apenas após consentimento explícito.

### 2. Cancelamento e retomada segura

- Ao iniciar novo processamento, uma prévia anterior é descartada para impedir confirmação acidental de dados obsoletos.
- Ao cancelar, a prévia e o relatório em memória são limpos.
- Os arquivos originais selecionados permanecem retidos na sessão.
- O botão de retomada/reprocessamento fica disponível após cancelamento.
- A retomada reinicia a leitura a partir dos arquivos originais; não tenta continuar de um offset ou checkpoint parcial.
- A persistência permanece intocada durante leitura, cancelamento e geração de prévia.
- A interface explica que retomada significa reiniciar o processamento e que nenhum resultado parcial foi gravado.

### 3. Persistência, histórico e rollback

A camada `ServicePersistence.executarImportacaoLote` já executa a sequência transacional: captura snapshot bruto, monta novo estado, registra snapshot anterior e novo histórico, grava lote e salva o estado. Em falha de histórico ou gravação, restaura o snapshot bruto.

Foram adicionados testes para comparar o estado completo antes/depois do rollback, abrangendo biblioteca, carteira, fichas financeiras, histórico e lotes de importação.

### 4. Testes adicionados

- **T53:** importação com rejeitados é bloqueada por padrão e não altera o estado sem consentimento explícito.
- **T54:** falha simulada de gravação restaura integralmente biblioteca, carteira, fichas, histórico e lotes.
- **T55:** retomada reprocessa os arquivos originais do início, gera prévia válida e não persiste resultados parciais.
- **W01 reforçado:** resultado válido também confirma encerramento do Worker.
- **W03 reforçado:** cancelamento confirma término imediato do Worker.
- **W04 reforçado:** timeout confirma rejeição e término do Worker.
- **W05:** erro no callback visual de progresso não interrompe o processamento nem impede o resultado final.

A suíte principal passa a conter T01–T55; a suíte do cliente Worker passa a conter W01–W05. Os novos testes foram escritos, mas não executados neste ambiente.

### 5. Interface e relatório

- A ação de reprocessamento foi renomeada para “Retomar / Reprocessar”.
- O texto da interface explica a semântica de reinício seguro.
- O botão de retomada fica disponível quando há arquivos retidos, mesmo se a prévia foi limpa após cancelamento.
- O relatório de homologação existente continua exportável em JSON e apresenta identificação da execução, fontes, reconciliação, dados ausentes e ressalvas.
- HTML e TXT públicos foram mantidos byte a byte idênticos.

## Evidências verificadas nesta rodada

| Verificação | Resultado |
|---|---|
| Transpilação sintática de `App.tsx` | Aprovada |
| Transpilação sintática dos serviços de importação | Aprovada |
| Transpilação sintática dos testes CC03 | Aprovada |
| Transpilação sintática dos testes Worker | Aprovada |
| Paridade `plataforma_b3_CC01.html` / `.txt` | Idênticos |
| Suíte T01–T55 | Não executada |
| Suíte W01–W05 | Não executada |
| Typecheck integral do projeto | Pendente |
| Build Vite | Pendente |
| Worker em navegador real | Pendente |
| Importação integrada dos cinco ZIPs dentro do navegador | Pendente |

## Limitações e decisão

O ambiente ainda não dispõe das dependências locais do projeto (Vite, React e Bun) e a recuperação via registry npm já falhou por DNS nas tentativas anteriores. A transpilação sintática feita com o TypeScript global detecta erros de sintaxe, mas não substitui typecheck, execução de testes, build ou validação real no navegador.

A importação B3/CVM possui testes de integração no código e auditorias independentes anteriores dos arquivos oficiais. Isso não deve ser confundido com a execução atual da suíte integrada nem com a homologação do Worker em navegador.

**Conclusão:** as melhorias do bloco foram aplicadas em conjunto. A CC03 permanece em homologação até que T01–T55, W01–W05, typecheck, build e execução real do Worker sejam executados em ambiente com dependências instaladas.
