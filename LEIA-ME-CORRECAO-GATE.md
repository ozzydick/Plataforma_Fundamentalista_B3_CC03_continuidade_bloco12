# Correção — gate de qualidade bloqueava Confirmar fundamentos

Causa: alias de coluna ausente rejeitava um componente inteiro dos ZIPs
oficiais da CVM (FII: Percentual_Dividend_Yield_Mes; FIAGRO subclasse:
Numero_Cotas/Valor_Patrimonial_Cota e sem Versao), e o gate contava
essas linhas como rejeição (33,3% e 67%).

Envio: extrair e arrastar as pastas `src` e `tests` + `package.json`
para o GitHub (Add files → Upload files), confirmar o commit.
A Vercel republica sozinha. Depois: Biblioteca → Atualizar
fundamentos → conferir a prévia → Confirmar.
