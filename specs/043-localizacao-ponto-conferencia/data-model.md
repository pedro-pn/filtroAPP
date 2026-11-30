# Data Model: Localização das batidas na Conferência de alocação

Este documento descreve as tabelas novas do filtroAPP, que entram numa única migração Prisma
(`backend/prisma/migrations/<timestamp>_punch_locations_work_sites`), e o campo novo do
Precifica, que dispensa migração porque vive no payload JSON do levantamento.

## filtroAPP

### Enums

| Enum | Valores |
|------|---------|
| `PontoPunchSource` | `APP`, `APP_OFFLINE`, `WHATSAPP`, `ADJUSTMENT`, `OTHER` |
| `WorkSiteScope` | `PROJECT`, `SEDE` |
| `WorkSiteOrigin` | `BUDGET`, `REGISTRATION`, `OBSERVED`, `MANUAL` |
| `WorkSiteStatus` | `SUGGESTED`, `CONFIRMED`, `DISMISSED` |
| `WorkSitePrecision` | `PRECISE`, `REGION` |
| `WorkSiteEventType` | `CREATED`, `CONFIRMED`, `UPDATED`, `DISMISSED`, `SUPERSEDED`, `RESTORED` |
| `WorkSiteReconciliationKind` | `NO_SITE`, `REFINE_REGION`, `FAR_FROM_SITE` |
| `WorkSiteReconciliationStatus` | `OPEN`, `RESOLVED` |
| `WorkSiteReconciliationDecision` | `USE_OBSERVED`, `KEEP_EXISTING`, `KEEP_BOTH`, `MANUAL` |

### PontoPunchLocation

Uma linha por batida do Ponto Mais, a partir de 25/11/2026. Fica fora do snapshot de horas e
custo (research R2).

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | String (cuid) | PK |
| `externalEmployeeId` | String | Identificador do colaborador no Ponto Mais (R4) |
| `collaboratorId` | String? | FK `Collaborator` (`onDelete: SetNull`). Nulo sem vínculo; preenchido ao vincular |
| `workDate` | Date | Data da batida |
| `sequence` | Int | Ordem da batida no dia (0..n), conforme o relatório |
| `punchTime` | String | `HH:MM` |
| `punchType` | String? | Texto do Ponto Mais ("1ª Entrada", "2ª Saída") |
| `source` | `PontoPunchSource` | Derivado de `software_method` (R5) |
| `sourceLabel` | String? | Texto original de `software_method` |
| `latitude` / `longitude` | Float? | Coordenada final. Nula quando sem GPS, ajuste ou expurgada |
| `originalLatitude` / `originalLongitude` | Float? | Coordenada original. Mesmas regras |
| `accuracyM` | Float? | Precisão em metros. Nula sem GPS, no WhatsApp ou expurgada |
| `noFix` | Boolean | `true` quando o Ponto Mais mandou `0.0,0.0` |
| `detectedAddress` | String? | Endereço detectado. Expurgado em 90 dias (FR-007) |
| `declaredAddress` | String? | Endereço digitado pelo colaborador. Expurgado em 90 dias |
| `city` | String? | "Cidade - UF", extraída do endereço detectado. **Mantida** após o expurgo |
| `purgedAt` | DateTime? | Momento do expurgo |
| `retainedSummary` | Json? | Gravado no expurgo: `{ insideSiteIds[], insideProjectIds[], insideSede, nearestSiteId, nearestProjectId, nearestIsSede, nearestDistanceM }` |
| `syncedAt` | DateTime | Sincronização que gravou a linha |
| `createdAt` | DateTime | default now |

**Restrições e índices**:

- `@@unique([externalEmployeeId, workDate, sequence])`;
- `@@index([collaboratorId, workDate])`;
- `@@index([workDate])`, usado pela janela de substituição e pelo expurgo.

**Validação** (Zod, na normalização):

- latitude entre −90 e 90, longitude entre −180 e 180;
- `0,0` vira `null` com `noFix = true`;
- precisão ≥ 0;
- `punchTime` no formato `^\d{2}:\d{2}$`.

**Ciclo de vida**:

```text
gravada (sync) ──substituída na mesma janela (sync seguinte)──► gravada
     │
     └── workDate < hoje − 90d e colaborador sem DataRetentionHold ──► expurgada
                                                                     (coords/endereços nulos,
                                                                      city + retainedSummary)
                                                                          │
     colaborador anonimizado pela retenção de cadastro (5 anos) ──► linha apagada
```

### WorkSiteLocation

O local de referência de uma obra ou da Sede.

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | String (cuid) | PK |
| `scope` | `WorkSiteScope` | `SEDE` exige `projectId = null`; `PROJECT` exige `projectId` |
| `projectId` | String? | FK `Project` (`onDelete: Cascade`) |
| `origin` | `WorkSiteOrigin` | |
| `status` | `WorkSiteStatus` | Só `SUGGESTED` e `CONFIRMED` participam da evidência |
| `precision` | `WorkSitePrecision` | `REGION` só casa por região (FR-016) |
| `latitude` / `longitude` | Float | Obrigatórios |
| `radiusM` | Int | 200 a 50.000. Padrão: 2.000 (`PRECISE`) ou 30.000 (`REGION`) |
| `label` | String | Ex.: "Destino: Obra principal", "Cadastro", "Observado (12 batidas)" |
| `referenceAddress` | String? | Endereço encontrado ou informado |
| `geocodeConfidence` | String? | `exata`, `parcial` ou `regiao`, quando veio do Google via Precifica |
| `sourceKey` | String? @unique | Idempotência da preparação (R7). Nulo para `MANUAL` |
| `sourceDetail` | Json? | `{ proposalCode, revision, destinationId, destinationName }`, `{ text }` ou `{ reconciliationId }` |
| `decidedByUserId` | String? | Autor da última decisão humana |
| `decidedAt` | DateTime? | |
| `createdAt` / `updatedAt` | DateTime | |

**Índices**: `@@index([projectId, status])`, `@@index([scope, status])`.

**Transições de estado**:

```text
SUGGESTED ──confirmar──► CONFIRMED
SUGGESTED ──remover / origem substituída──► DISMISSED
CONFIRMED ──ajustar──► CONFIRMED          (evento UPDATED)
CONFIRMED ──remover──► DISMISSED
DISMISSED ──restaurar──► SUGGESTED         (evento RESTORED)
```

Um local `DISMISSED` nunca é recriado pela preparação, porque o `sourceKey` é preservado.

### WorkSiteLocationEvent

A trilha de auditoria dos locais (FR-017).

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | String (cuid) | PK |
| `siteId` | String | FK `WorkSiteLocation` (`onDelete: Cascade`) |
| `type` | `WorkSiteEventType` | |
| `actorUserId` | String? | Nulo quando automático (preparação e substituição) |
| `before` | Json? | Campos relevantes antes |
| `after` | Json? | Campos relevantes depois |
| `note` | String? | Até 500 caracteres |
| `createdAt` | DateTime | |

**Índice**: `@@index([siteId, createdAt])`.

### WorkSiteObservation

Onde as batidas confiáveis e confirmadas de uma obra se concentram (FR-020). É regravada por
projeto a cada cálculo.

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | String (cuid) | PK |
| `projectId` | String | FK `Project` (`onDelete: Cascade`) |
| `latitude` / `longitude` | Float | Mediana das batidas do grupo |
| `spreadM` | Int | p90 das distâncias ao centro |
| `punchCount` | Int | ≥ 5 |
| `dayCount` | Int | ≥ 2 |
| `periodStart` / `periodEnd` | Date | Período das batidas usadas |
| `nearestSiteId` | String? | Local ativo mais próximo da obra |
| `nearestDistanceM` | Int? | |
| `computedAt` | DateTime | |

**Índice**: `@@index([projectId])`.

### WorkSiteReconciliation

Aviso ao responsável e decisão tomada (FR-021, FR-022).

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | String (cuid) | PK |
| `projectId` | String | FK `Project` (`onDelete: Cascade`) |
| `kind` | `WorkSiteReconciliationKind` | |
| `status` | `WorkSiteReconciliationStatus` | |
| `siteId` | String? | Local comparado (`FAR_FROM_SITE`: o mais próximo; `REFINE_REGION`: o local de região que contém o observado). FK `WorkSiteLocation` (`onDelete: SetNull`) |
| `observedLatitude` / `observedLongitude` | Float | Centro observado no momento da abertura e da decisão |
| `observedSpreadM` | Int | |
| `punchCount` / `dayCount` | Int | Amostra |
| `distanceM` | Int? | Distância ao local comparado |
| `decision` | `WorkSiteReconciliationDecision`? | Preenchido ao resolver |
| `createdSiteId` | String? | Local criado pela decisão |
| `decidedByUserId` / `decidedAt` | String? / DateTime? | |
| `createdAt` / `updatedAt` | DateTime | |

**Índices**: `@@index([status])`, `@@index([projectId, status])`.

**Regras**:

- **Tipo**, avaliado nesta ordem (research R8):
  - `NO_SITE`: a obra não tem local ativo;
  - `REFINE_REGION`: o observado está dentro de um local `REGION` e não há local `PRECISE` a
    até 3 km;
  - `FAR_FROM_SITE`: o observado está a mais de 3 km de todo local `PRECISE` e fora de todo
    local `REGION`.
- Não se abre uma conciliação nova quando já existe outra (aberta ou resolvida) da mesma obra
  com centro observado a menos de 3 km.
- Uma aberta é atualizada com a amostra mais recente.

### Campos novos em tabelas existentes

`PontoSyncState`, a linha `id = 'pontomais'` usada pelo job diário, ganha cinco colunas
opcionais na mesma migração. Elas controlam a manutenção diária (research R15):

| Campo | Tipo | Uso |
|-------|------|-----|
| `punchLocationsBackfilledAt` | DateTime? | Preenchimento inicial automático concluído (FR-006). Nulo = pendente |
| `lastPunchPurgeDate` | Date? | Garante um expurgo por dia (FR-007) |
| `workSitesPreparedAt` | DateTime? | Última preparação de locais. Garante uma por dia e alimenta `lastPreparedAt` em `GET /locais` |
| `workSitesPreparationWarnings` | Json? | `{ warnings: [{ projectId, message }], failedLookups: { [hash do texto]: { lastTriedAt, motivo } } }`. Proteção de cota (FR-015) |
| `workSiteObservationsAt` | DateTime? | Último cálculo de observações e conciliações. Garante um por dia |

`PontoSyncRun.summary` (Json, sem coluna nova) passa a incluir:

```json
"punchLocations": {
  "status": "OK | FAILED | SKIPPED",
  "written": 0,
  "window": ["AAAA-MM-DD", "AAAA-MM-DD"],
  "errorCode": null
}
```

### Relações acrescentadas aos modelos existentes

- `Collaborator.punchLocations PontoPunchLocation[]`
- `Project.workSites WorkSiteLocation[]`, `Project.workSiteObservations WorkSiteObservation[]`,
  `Project.workSiteReconciliations WorkSiteReconciliation[]`

## Precifica (`../comercialAPP`)

### LogisticsDestination.geo (opcional, payload JSON do levantamento)

| Campo | Tipo | Regra |
|-------|------|-------|
| `latitude` / `longitude` | number | Faixas válidas; obrigatórios quando `geo` existe |
| `placeId` | string | Pode ser vazio |
| `enderecoEncontrado` | string | `formatted_address` do Google |
| `confianca` | `'exata' \| 'parcial' \| 'regiao'` | Critério atual de `distancias.js` |
| `locationType` | string | `ROOFTOP`, `RANGE_INTERPOLATED`, `GEOMETRIC_CENTER` ou `APPROXIMATE` |
| `resolvidoPara` | string | Texto exato do `address` que foi localizado |
| `resolvidoEm` | string (ISO) | |

**Regra de normalização**: `normalizeLogisticsDestination` só emite `geo` quando os campos
são válidos **e** `resolvidoPara === address` (após `textValue`). Payloads sem `geo` ficam
idênticos aos atuais, por isso os goldens não mudam.
