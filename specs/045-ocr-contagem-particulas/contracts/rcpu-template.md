# Contrato do modelo RCPU: tabela de contagens (045)

Arquivo: `Modelos/definitivos/Modelo - RCPU.docx`. Atualizar também `Modelos/definitivos/mapa rcpu.txt`.

## Posição

Tabela nova logo depois da tabela "CONTAGEM DE PARTÍCULAS / ANÁLISE DE UMIDADE" e antes de "FOTOS DA CONTAGEM DE
PARTÍCULAS", com a mesma largura, fonte, bordas e cabeçalho sombreado dessas tabelas.

## Estrutura

```text
| RESULTADO DAS CONTAGENS DE PARTÍCULAS                                              |  ← título (mesmo estilo dos outros)
|                     | Contagem inicial              | Contagem final                |
| Data/hora           | {{countstartdatetime}}        | {{countenddatetime}}          |
| Teste               | {{countstarttest}}            | {{countendtest}}              |
| Norma               | {{countstartstandard}}        | {{countendstandard}}          |
| Resultado           | {{countstartresult}}          | {{countendresult}}            |
| Umidade (sensor)    | {{countstartmoisture}}        | {{countendmoisture}}          |  ← removida se as duas vazias
| Faixa µm(c)         | Contagem/100 mL | Código      | Contagem/100 mL | Código      |
| {{countsize}}       | {{countstart}}  | {{countstartcode}} | {{countend}} | {{countendcode}} |  ← linha-modelo, uma por faixa
| {{countlegend}}                                                                    |  ← legenda
```

## Valores

| Placeholder | Conteúdo |
|---|---|
| `countstartdatetime` / `countenddatetime` | "DD/MM/AAAA HH:MM"; só o que foi lido |
| `countstarttest` / `countendtest` | "Nº 1350 · TESTE-A" (nº do teste e identificação, o que houver) |
| `countstartstandard` / `countendstandard` | "NAS 1638" ou "ISO 4406" |
| `countstartresult` / `countendresult` | NAS: classe com ">12" no lugar de 99; ISO: "21/19/17" |
| `countstartmoisture` / `countendmoisture` | texto do ticket ("37% RH 23°C") |
| `countsize` | rótulo da faixa como impresso ("6-14", ">4") |
| `countstart` / `countend` | contagem com separador de milhar pt-BR e sufixo "e" se estimada ("1.486", "86e") |
| `countstartcode` / `countendcode` | código; "99" → ">12"; "--" mantido; sufixo "e" se estimado |
| `countlegend` | "Contagens por 100 mL. Tamanhos em µm(c). \"e\": valor estimado pelo contador (baixa contagem)." |

## Regras do gerador

- Sem `specialConditions.particleCountSummary` → a tabela inteira é removida, sem deixar parágrafo vazio no lugar.
- Sem contagem final (só uma leitura) → colunas da final com "—".
- As linhas de faixa seguem a ordem da contagem inicial; faixa ausente num dos tickets → "—".
- O quadro "CONTAGEM DE PARTÍCULAS" existente continua igual, com `{{startnas}}` etc. vindos do snapshot no modo
  automático e com ">12".
