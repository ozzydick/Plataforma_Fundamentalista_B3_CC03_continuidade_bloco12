# Auditoria e correções agrupadas — Plataforma Fundamentalista B3

## Base analisada
Pacote recebido: `plataforma-fundamentalista-b3 (12).zip` (CC03.1.2-R1).

## Correções aplicadas neste bloco
- Definido limite padrão de 256 MiB na interface, serviço de homologação, validador, parser e leitor de streams.
- Rejeitados limites inválidos ou inferiores a 16 MiB.
- Removido o mapa de deduplicação limitado a 50.000 chaves, que podia esquecer duplicidades antigas.
- Mantida detecção de duplicidade adjacente sem retenção crescente de chaves históricas.
- Atualizada a cópia TXT para permanecer byte a byte idêntica ao HTML.

## Limitações ainda abertas
- A deduplicação adjacente não prova deduplicação global para registros arbitrariamente fora de ordem. Não declarar essa garantia.
- A suíte ainda contém T01–T48; T49–T70 não foram implementados neste bloco.
- Os cinco ZIPs oficiais completos estão disponíveis no ambiente, mas ainda não foi executada a homologação integral do conjunto.
- `npm install` não concluiu dentro do tempo disponível; build TypeScript/Vite e suítes automatizadas não foram executados. Não declarar compilação ou testes aprovados.
- O relatório de homologação continua PARCIAL e não deve ser promovido a integral.

## Arquivos oficiais presentes no ambiente
- `/mnt/data/COTAHIST_D30102026.ZIP`
- `/mnt/data/COTAHIST_A2026.ZIP`
- `/mnt/data/dfp_cia_aberta_2025.zip`
- `/mnt/data/inf_mensal_fii_2026 (1).zip`
- `/mnt/data/inf_mensal_fiagro_202609 (2).zip`

Este pacote é uma candidata de trabalho com correções agrupadas, não uma versão homologada.
