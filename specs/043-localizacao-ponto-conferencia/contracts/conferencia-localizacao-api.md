# Contrato: localização na API da Conferência de alocação (filtroAPP)

- **Base**: `/efetivo/conferencia-alocacao`, o router existente
  `backend/src/routes/resources/allocation-review.js`.
- **Autenticação**: `requireAuth` + `requireAllocationReviewer` (ADMIN ou
  `efetivo:allocation-review`) em **todas** as rotas abaixo. Nenhuma outra rota do app expõe
  estes dados (FR-008, FR-009).
- **Registro**: toda rota nova é registrada com `defineRoute` + `efetivoRoute`, e o
  `docs/api/openapi.internal.json` é regenerado (contrato da feature 042).
- **Validação**: Zod em toda entrada (Princípio III). Datas `YYYY-MM-DD`; coordenadas com
  ponto decimal.
- **Erros**: `{ error: string (pt-BR), code: string }`.

## Alterações em rotas existentes

### GET `/semanas/:weekStart`

Cada `ReviewDayView` ganha o campo `location`. Os demais campos **não mudam de valor**
(FR-029).

```text
location: {
  state: 'confirms' | 'diverges' | 'ambiguous' | 'inconclusive' | 'no_gps' | 'unavailable',
  reason: string | null,             // frase pt-BR curta explicando o estado
  unconfirmedSite: boolean,          // a avaliação usou algum local ainda SUGGESTED
  gpsProjectIds: string[],           // projetos cujo local contém, de forma exclusiva, batida confiável
  gpsSede: boolean,                  // idem para a Sede
  sharedCandidates: [{ projectId: string | null, isSede: boolean }],  // donos das batidas compartilhadas, quando ambiguous
  travel: { fromCity: string | null, toCity: string | null } | null,  // só em dia de viagem
  punches: [{
    sequence: number,
    time: 'HH:MM',
    type: string | null,             // "1ª Entrada"…
    source: 'APP' | 'APP_OFFLINE' | 'WHATSAPP' | 'ADJUSTMENT' | 'OTHER',
    city: string | null,
    address: string | null,          // endereço detectado; null após 90 dias
    declaredAddress: string | null,  // digitado pelo colaborador; null após 90 dias
    latitude: number | null,         // null sem GPS, em ajuste ou após 90 dias
    longitude: number | null,
    accuracyM: number | null,
    reliable: boolean,               // conta como evidência (R5)
    flags: ('NO_FIX' | 'LOW_ACCURACY' | 'WHATSAPP' | 'DECLARED_ADDRESS' | 'OFFLINE' | 'ADJUSTMENT' | 'PURGED')[],
    nearest: { siteId: string, projectId: string | null, isSede: boolean, distanceM: number, inside: boolean } | null
  }]
}
```

- Dia anterior a 2026-11-25: `state = 'unavailable'`, `punches = []`.
- Dia sem nenhuma batida: `state = 'no_gps'`, `punches = []`.

### GET `/meses/:yearMonth`

Cada dia de `rows[].days[]` ganha só `locationState` (mesmo domínio de `location.state`). As
batidas não vêm na visão do mês.

### Inalterados

`PUT/DELETE /semanas/:weekStart/dias`, conferir/desconferir, fechar/reabrir e
`GET /pendencias/contagem` continuam como estão.

A contagem de pendências passa a devolver também `workSiteReconciliationsOpen: number`, que
alimenta o badge (FR-023).

## Rotas novas — locais das obras

### GET `/locais`

Query: `status?=SUGGESTED|CONFIRMED|DISMISSED|ALL` (padrão: `SUGGESTED` + `CONFIRMED`),
`pendentes?=true` (só projetos com conciliação aberta), `busca?`.

```text
200 {
  sede: [WorkSiteView],
  projects: [{
    project: { id, code, name, clientName, isActive, offshore },
    sites: [WorkSiteView],
    observations: [{ id, latitude, longitude, spreadM, punchCount, dayCount,
                     periodStart, periodEnd, nearestSiteId|null, nearestDistanceM|null }],
    openReconciliation: ReconciliationView | null
  }],
  counts: { suggested, confirmed, reconciliationsOpen, projectsWithoutSite },
  lastPreparedAt: ISO | null,
  preparationWarnings: [{ projectId|null, message }]   // ex.: Precifica indisponível
}

WorkSiteView = {
  id, scope: 'PROJECT'|'SEDE', projectId|null, origin, status, precision,
  latitude, longitude, radiusM, label, referenceAddress|null, geocodeConfidence|null,
  sourceDetail|null, decidedBy: { id, name }|null, decidedAt|null, updatedAt
}
```

### POST `/locais/preparar`

Roda a preparação de sugestões na hora (R7). É idempotente e respeita a proteção de cota:
no máximo 25 endereços pedidos ao Precifica, e endereço que falhou só é tentado de novo depois
de 7 dias (`warnings` informa os adiados).

```text
200 { created: number, superseded: number, warnings: [{ projectId|null, message }] }
```

Precifica indisponível ou não configurado não vira erro HTTP: a resposta é 200, com o aviso em
`warnings`, e nenhum local existente é apagado (US3, cenário 6). A data e os avisos ficam em
`PontoSyncState`, como na manutenção diária.

### POST `/locais`

Cria um local manual.

```text
body {
  scope: 'PROJECT'|'SEDE',
  projectId?: string,            // obrigatório quando scope = PROJECT
  coordinates: string,           // "lat, lng" ou link do Google Maps
  radiusKm: number,              // 0,2 a 50
  label: string,                 // 1..120
  referenceAddress?: string      // até 300
}
201 WorkSiteView   (origin MANUAL, status CONFIRMED)
400 { code: 'INVALID_COORDINATES' | 'VALIDATION_ERROR', fields?: { coordinates?: string, ... } }
```

### PATCH `/locais/:id`

```text
body {
  action: 'CONFIRM' | 'UPDATE' | 'DISMISS' | 'RESTORE',
  coordinates?: string, radiusKm?: number, label?: string, note?: string   // UPDATE
}
200 WorkSiteView
404 { code: 'WORK_SITE_NOT_FOUND' }
409 { code: 'WORK_SITE_STATE_CONFLICT' }   // ex.: CONFIRM em DISMISSED
```

Toda ação grava um `WorkSiteLocationEvent`, com o autor.

### POST `/locais/conciliacoes/:id/resolver`

```text
body {
  decision: 'USE_OBSERVED' | 'KEEP_EXISTING' | 'KEEP_BOTH' | 'MANUAL',
  manual?: { coordinates: string, radiusKm: number, label: string }   // obrigatório em MANUAL
}
200 { reconciliation: ReconciliationView, sites: [WorkSiteView] }   // locais da obra após a decisão
409 { code: 'RECONCILIATION_ALREADY_RESOLVED' }

ReconciliationView = {
  id, projectId, kind: 'NO_SITE'|'REFINE_REGION'|'FAR_FROM_SITE', status, siteId|null,
  recommendedDecision: 'USE_OBSERVED' | null,   // preenchido em REFINE_REGION e NO_SITE
  observedLatitude, observedLongitude, observedSpreadM, punchCount, dayCount,
  distanceM|null, decision|null, decidedAt|null, createdAt
}
```

## Leitura de coordenadas (compartilhada entre frontend e backend)

Formatos aceitos em `coordinates`:

- `"-26.12345, -48.54321"` (vírgula ou espaço como separador);
- link com `@-26.12345,-48.54321,` ou `q=-26.12345,-48.54321`;
- link com `query=-26.12345,-48.54321`.

Qualquer outro formato devolve `INVALID_COORDINATES`. O formulário marca o campo com
`.field-invalid` e mostra a mensagem em `.field-error`.
