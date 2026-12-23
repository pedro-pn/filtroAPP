# Data Model: Leitura automática dos tickets de contagem de partículas (045)

## ParticleCountReading (tabela nova)

Uma linha por foto lida. Migration nova com o trigger `performance_read_revision`.

| Campo | Tipo | Regra |
|---|---|---|
| `id` | `String @id @default(cuid())` | |
| `storagePath` | `String @unique` | Caminho canônico do upload (o mesmo gravado no RDO, normalizado por `normalizeReportUploadReference`) |
| `fileSha256` | `String` (índice) | Hash do conteúdo. Foto igual enviada de novo copia a leitura sem nova chamada |
| `outcome` | enum `ParticleCountReadingOutcome { TICKETS NOT_TICKET }` | Falha de leitura não é gravada |
| `tickets` | `Json` | Lista de `Ticket` (abaixo); `[]` quando `NOT_TICKET` |
| `model` | `String` | Modelo de IA usado (ou `copia:<id>` quando copiada pelo hash) |
| `promptVersion` | `Int` | Versão das instruções. Mudança de versão não relê sozinha |
| `durationMs` | `Int?` | Métrica |
| `inputTokens` / `outputTokens` | `Int?` | Métrica |
| `createdByUserId` | `String?` → `User` (`onDelete: SetNull`) | Quem disparou a leitura |
| `createdAt` / `updatedAt` | `DateTime` | |

Sem relação com `Project` ou `Report`: o acesso é decidido pela foto (`authorizeStoredFile`), como no download. Por isso
não entra no `access-scope` de projeto.

Catálogo de dados: RESERVADO (domínio RDO). Não sai pela API de integração.

## Ticket (JSON dentro de `tickets`)

Gravado já normalizado. A conferência (`checks`) é recalculada sempre que o ticket é usado; o valor gravado serve só de
métrica.

```text
Ticket {
  index: number                 // ordem na foto (0, 1…)
  instrument: string | null     // "Parker LCM30"
  serialNumber: string | null   // S/N impresso
  testNumber: string | null     // "1350" (só dígitos)
  testId: string | null         // texto livre do teste
  date: "AAAA-MM-DD" | null     // de DD/MM/AA ou DD MM AA
  time: "HH:MM" | null
  standard: "NAS1638" | "ISO4406" | null
  result: string | null         // NAS: "00".."12" ou "99"; ISO: "21/19/17"
  moisture: string | null       // "37% RH 23°C" (texto)
  rows: Row[]                   // 6 faixas, na ordem impressa
  raw: { date, time, standard, result }   // texto como lido, para conferência humana
  checks?: { confirmed: boolean, divergences: string[] }
}

Row {
  size: "4-6" | "6-14" | "14-21" | "21-38" | "38-70" | ">70"      // NAS
      | ">4" | ">6" | ">14" | ">21" | ">38" | ">70"               // ISO
  count: number | null          // por 100 mL
  countEstimated: boolean       // sufixo "e" na contagem ou no rótulo
  code: string | null           // "--", "00".."12", "99" (NAS); "0".."28" (ISO)
  codeEstimated: boolean
  codeAbove?: boolean           // código impresso com ">" (ex.: ">8"); sai assim no RCPU
}
```

Regras de validação (Zod no servidor, ao gravar o que a IA devolveu):
- no máximo 4 tickets por foto e 8 faixas por ticket;
- `count` inteiro ≥ 0 e < 100.000.000;
- `standard` desconhecido → `null` (o ticket não é confirmado);
- texto livre cortado em 80 caracteres.

## Campos novos no `extraData` do serviço (flushing/filtragem)

| Chave | Valores | Regra |
|---|---|---|
| `contagemParticulasModo` | `"automatico"` \| `"manual"` | Ausente = serviço anterior à função: `manual` se já tem NAS/ISO digitado, `automatico` se não tem (inclui continuação de serviço, cujos valores são zerados) |

Os campos de hoje continuam: `Contagem inicial NAS`, `Contagem final NAS`, `Contagem inicial ISO`, `Contagem final ISO`
(no formulário: `contagemInicialNas` etc.). Em modo automático, o formulário os preenche com a escolha de inicial/final;
em modo manual, valem os digitados.

## `specialConditions.particleCountSummary` do RCPU (snapshot)

Gravado por `syncApprovedRcpReports` quando o último dia do serviço está em modo automático e há ao menos uma leitura
confirmada.

```text
ParticleCountSummary {
  version: 1
  standard: "NAS1638" | "ISO4406"
  initial: Ticket & { storagePath }
  final: (Ticket & { storagePath }) | null
  orderBasis: "datetime" | "testNumber" | "result"
  warnings: string[]
}
```

Ausente → RCPU como hoje, sem a tabela.

## Transições do modo

```text
(serviço novo) ── leitura confirmada da inicial ──▶ automatico (toggle oculto)
automatico ── "Preencher manualmente" ──▶ manual (campos com os valores lidos)
manual ── "Usar leitura automática" (há leitura confirmada) ──▶ automatico
(sem leitura confirmada / leitura desligada / falha) ──▶ toggle visível; ligar = manual
```
