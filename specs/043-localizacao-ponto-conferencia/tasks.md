---

description: "Tarefas da feature 043 — localização das batidas na Conferência de alocação"
---

# Tasks: Localização das batidas na Conferência de alocação

**Input**: documentos de projeto em `specs/043-localizacao-ponto-conferencia/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: obrigatórios. O Princípio V da constitution exige testes da lógica de negócio do
backend, e a FR-029 exige que um teste prove a invariância da D2. Os testes de cada história
são escritos antes da implementação e devem falhar primeiro.

**Organization**: as tarefas estão agrupadas por história de usuário. A US3 vem antes da US2,
porque os estados da US2 dependem dos locais da US3 (as duas têm prioridade P2).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivo diferente, sem dependência pendente).
- **[Story]**: história de usuário da spec (US1–US5).
- Caminhos relativos à raiz do filtroAPP. Os do Precifica começam com `../comercialAPP-043/`.
- **Dados de teste**: só fictícios. Nenhum nome, endereço ou coordenada real de colaborador em
  teste, fixture, documento ou commit. O Precifica tem `check:privacy`.
- **Ordem de implantação**: Precifica (tarefas das fases US3 e US5 marcadas "Precifica") antes
  do filtroAPP.

## Phase 1: Setup

**Purpose**: branches e fixtures compartilhadas.

- [X] T001 Criar o worktree do Precifica sem tocar no checkout atual de `../comercialAPP` (que pode estar em uso por outra sessão): `git -C ../comercialAPP fetch origin && git -C ../comercialAPP worktree add ../comercialAPP-043 -b feat/043-localizacao-obra origin/main && git -C ../comercialAPP-043 branch --unset-upstream`. Rodar `npm ci` no worktree. Se a branch já existir, parar e avisar o usuário (research R17).
- [X] T002 [P] Criar a fixture fictícia de linhas do relatório `reports/time_cards` com as colunas de localização em `backend/test/fixtures/pontomais-time-cards-location.json`. Cobrir:
  - batidas pelo app, app offline, WhatsApp (sem `accuracy`), ajuste de ponto (`geolocation: null`) e `0.0,0.0` com `edited_address`;
  - Plus Code puro, Plus Code com localidade e endereço em inglês ("State of …");
  - dois colaboradores, um sem vínculo.
  Usar só cidades e coordenadas inventadas ou de centro de cidade.
- [X] T003 [P] Criar a fixture fictícia de `costBreakdown` com `logisticsDestinations` (um destino com `geo`, um só com `address`, um vazio) em `backend/test/fixtures/commercialapp-cost-breakdown-destinations.json`.

---

## Phase 2: Foundational (bloqueia todas as histórias)

**Purpose**: schema, utilitários geográficos e a coordenada no Geocoding do Precifica.

- [X] T004 Acrescentar a `backend/prisma/schema.prisma`, conforme [data-model.md](./data-model.md):
  - os enums `PontoPunchSource`, `WorkSiteScope`, `WorkSiteOrigin`, `WorkSiteStatus`, `WorkSitePrecision`, `WorkSiteEventType`, `WorkSiteReconciliationKind`, `WorkSiteReconciliationStatus` e `WorkSiteReconciliationDecision`;
  - os modelos `PontoPunchLocation`, `WorkSiteLocation`, `WorkSiteLocationEvent`, `WorkSiteObservation` e `WorkSiteReconciliation`, com índices e `@@unique`;
  - as relações em `Collaborator` e `Project`;
  - as colunas opcionais `punchLocationsBackfilledAt`, `lastPunchPurgeDate`, `workSitesPreparedAt`, `workSitesPreparationWarnings` e `workSiteObservationsAt` em `PontoSyncState`.
- [X] T005 Gerar a migração versionada `backend/prisma/migrations/<timestamp>_punch_locations_work_sites/migration.sql` **sem banco** (research R17): salvar `git show origin/main:backend/prisma/schema.prisma` num arquivo do scratchpad e rodar `npx prisma migrate diff --from-schema-datamodel <arquivo do scratchpad> --to-schema-datamodel prisma/schema.prisma --script` em `backend/`. Revisar o SQL: só `CREATE TYPE`, `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN` em `PontoSyncState`, índices e FKs, nada destrutivo. Rodar `npx prisma validate` e `npx prisma generate`. Não usar `prisma migrate dev` nem comandos Docker.
- [X] T006 Classificar as 5 tabelas novas em `backend/src/lib/api-credentials/data-catalog.js`, no domínio `time-attendance` (research R16):
  - `PontoPunchLocation` como `PROHIBITED`;
  - `WorkSiteLocation`, `WorkSiteLocationEvent`, `WorkSiteObservation` e `WorkSiteReconciliation` como `RESERVED`.
  Atualizar `DATA_CATALOG_VERSION`, a contagem 192 → 197 em `backend/test/api-data-catalog-coverage.test.js` e `backend/test/api-data-catalog-contract.test.js`, e a linha "Ponto e presença" e a contagem em `specs/015-api-token-playground/contracts/data-catalog.md`. Rodar os dois testes.
- [X] T007 [P] Escrever os testes de `backend/test/work-sites-geo.test.js` (devem falhar):
  - haversine com distâncias conhecidas;
  - leitura de coordenada a partir de `"lat, lng"`, `"lat lng"`, links `@lat,lng,`, `q=lat,lng` e `query=lat,lng`;
  - rejeição de fora de faixa e de `0,0`;
  - `ownersAt(point, sites)`, contenção ponto a ponto (FR-018), medida do centro de cada local:
    - ponto só no local A → donos {A};
    - ponto na sobreposição de A (projeto) e Sede → {A, Sede};
    - ponto na parte de A que não se sobrepõe → {A};
    - local `REGION` contém com o raio de 30 km;
    - locais `DISMISSED` ignorados.
- [X] T008 Implementar `haversineMeters`, `parseCoordinates`, `isValidCoordinate` e `ownersAt(point, sites)` em `backend/src/lib/work-sites/geo.js`, até T007 passar. Criar também `backend/src/lib/work-sites/thresholds.js`, com as constantes nomeadas dos limiares da spec e o início da coleta (`LOCATION_COLLECTION_START = '2026-11-25'`).
- [X] T009 [P] Precifica: escrever os testes de `../comercialAPP-043/backend/test/distancias-localizacao.test.js` (devem falhar):
  - `geocodificar`/`localizarEndereco` devolvem `latitude`, `longitude` e `locationType` a partir de `geometry`, com `buscar` simulado;
  - confiança `exata`, `parcial` e `regiao` mantida;
  - cache por endereço normalizado (segunda chamada não consome cota);
  - cota esgotada devolve sem coordenada, com `aviso`;
  - modo `fake` devolve coordenada determinística por endereço (mesmo texto → mesmo ponto, textos diferentes → pontos diferentes, dentro do Brasil).
- [X] T010 Precifica: implementar em `../comercialAPP-043/backend/src/comercial/distancias.js`, até T009 passar:
  - `geocodificar` devolve `latitude`/`longitude` (`geometry.location`) e `locationType` (`geometry.location_type`);
  - `localizarEndereco` repassa esses campos e usa um cache próprio, limitado como `CACHE_MAXIMO`;
  - `calcular`/`distanciaAteObra` incluem `local: { latitude, longitude, placeId, enderecoEncontrado, confianca, locationType }`;
  - o modo `fake` gera coordenada fictícia determinística (hash do endereço normalizado mapeado para uma caixa dentro do Brasil).

**Checkpoint**: schema gerado, `geo.js` testado, Precifica devolvendo coordenada. As histórias podem começar.

---

## Phase 3: User Story 1 — Ver onde o colaborador bateu o ponto (Priority: P1) 🎯 MVP

**Goal**: o painel do dia mostra a fonte "Localização" com as batidas (hora, tipo, cidade, origem, avisos, mapa). A coleta fica fora do snapshot de custo, a retenção é de 90 dias e só o papel da conferência acessa.

**Independent Test**: sincronizar com a fixture, abrir um dia na conferência e conferir:
- batidas, avisos e o estado "Localização não disponível" antes de 25/11/2026;
- 403 para quem não tem o papel;
- semana idêntica à de antes, fora o campo `location`.

### Tests for User Story 1 ⚠️ (escrever primeiro e ver falhar)

- [X] T011 [P] [US1] Escrever os testes de `normalizePunchLocation` em `backend/test/pontomais-punch-locations.test.js`, com a fixture de T002:
  - origem derivada de `software_method`;
  - `0.0,0.0` → `noFix`, coordenadas nulas;
  - `accuracy` 0 ou nula → `null`;
  - `punchTime` e `punchType`;
  - cidade "Cidade - UF" extraída de endereço completo, de Plus Code com localidade e de "State of …";
  - Plus Code puro → cidade `null`;
  - `edited_address` em `declaredAddress`.
- [X] T012 [P] [US1] Escrever os testes de gravação em `backend/test/pontomais-punch-locations-sync.test.js`:
  - `replacePunchLocations` substitui só a janela `[max(start, corte), end]`, com corte = max(2026-11-25, hoje − 90d);
  - rodar duas vezes não duplica, e a batida removida some;
  - linhas anteriores ao corte ficam intactas;
  - `runSync` grava batidas tanto no import novo quanto em `skippedDuplicate`;
  - o `contentHash` é idêntico com e sem as colunas de localização;
  - falha na gravação de batidas não derruba a sincronização e vai para `summary.punchLocations`;
  - `linkExternalEmployee` preenche `collaboratorId` das batidas já guardadas.
- [X] T013 [P] [US1] Escrever os testes de expurgo em `backend/test/pontomais-punch-locations-retention.test.js`:
  - batida com mais de 90 dias fica com coordenadas, precisão, endereço detectado e endereço digitado nulos, `purgedAt`, `city` mantida e `retainedSummary` calculado contra os locais ativos;
  - colaborador em `DataRetentionHold` (`kind = COLLABORATOR`) não é expurgado;
  - rodar de novo não altera linhas já expurgadas;
  - `anonymizeCollaborator` (`backend/src/lib/privacy/collaborator-retention.js`) apaga as `PontoPunchLocation` do colaborador na mesma transação (FR-007).
- [X] T014 [P] [US1] Escrever os testes da manutenção diária em `backend/test/pontomais-daily-maintenance.test.js`, com o cliente do Ponto Mais e o banco simulados:
  - `runDailyMaintenance` roda depois da etapa de sincronização mesmo quando ela devolve `NOT_DUE` ou está em bootstrap, e não roda sem lock;
  - ordem preenchimento → locais → observações → expurgo; cada passo no máximo uma vez por dia (fuso de São Paulo), controlado pela data própria em `PontoSyncState`;
  - falha de um passo não impede os seguintes;
  - preenchimento automático com `punchLocationsBackfilledAt` nulo: janelas de até 31 dias desde 2026-11-25, sem `PontoImport`, marca a data ao concluir e deixa nulo em caso de falha;
  - passos ainda não implementados (locais, observações) são opcionais na configuração do job.
- [X] T015 [P] [US1] Escrever o teste de proteção de acesso em `backend/test/punch-location-access-guard.test.js`. Ele varre `backend/src/**/*.js` e falha se algum arquivo fora da lista permitida mencionar `pontoPunchLocation`. A lista permitida é:
  - `lib/pontomais/punch-locations.js`, `lib/pontomais/sync.js`, `lib/pontomais/job.js`;
  - `lib/efetivo/allocation-review/read-model.js`;
  - `lib/work-sites/*`;
  - `lib/privacy/collaborator-retention.js`.
  Garante a FR-009 contra exportações CSV/XLSX futuras.
- [X] T016 [P] [US1] Escrever os testes de leitura em `backend/test/allocation-review-location.test.js`:
  - `assembleReviewWeek` com `includeLocation` anexa `location.punches` em ordem;
  - dia anterior a 2026-11-25 → `state: 'unavailable'`;
  - dia sem batidas → `'no_gps'`;
  - coordenada e endereços ocultos para linhas com mais de 90 dias, mesmo sem `purgedAt`;
  - **invariância D2 (FR-029)**: a resposta com e sem localização é idêntica (deep equal) depois de remover `location`/`locationState`, incluindo `suggestion`, `pending`, `pendingReason`, `summary`, `canConfirm`, `sourceFingerprint` e `sourceChangedAfterReview`.
- [X] T017 [P] [US1] Escrever os testes de acesso e exclusão em `backend/test/allocation-review-location-routes.test.js`:
  - `GET /efetivo/conferencia-alocacao/semanas/:weekStart` devolve `location` para o papel `efetivo:allocation-review` e para ADMIN, e 403 para usuário do Efetivo sem o papel;
  - a exportação `api-credentials/allocation-review.js` e `buildMonthlyAllocationSummary` (`allocation-monthly-report.js`) não carregam batidas (o espião do banco não é chamado) e devolvem o mesmo resultado com e sem batidas no banco (SC-006).

### Implementation for User Story 1

- [X] T018 [US1] Acrescentar `geolocation,original_geolocation,accuracy,original_address,edited_address,software_method,source` a `DEFAULT_COLUMNS.timeCards` em `backend/src/lib/pontomais/client.js`, sem mudar `validTimeCardRow`.
- [X] T019 [US1] Extrair de `normalizePontoMaisSnapshot` o helper `resolveCollaboratorId({ externalId, employee, collaborators, externalLinks })` em `backend/src/lib/pontomais/normalize.js`, com a mesma ordem: vínculo → matrícula → CPF → nome únicos. A normalização passa a usá-lo, e os testes existentes do ponto continuam passando. Criar `backend/src/lib/pontomais/punch-locations.js`:
  - `normalizePunchLocation(row, sequence)` validada com Zod;
  - `extractCity(address)`, com tabela de nomes de estado → UF;
  - `buildPunchLocations({ timeCards, employees, collaborators, externalLinks })`: identificador externo por matrícula ou nome único e `collaboratorId` por `resolveCollaboratorId` (research R4), sem depender dos períodos normalizados;
  - `punchLocationCutoff(now)`.
  Rodar até T011 passar.
- [X] T020 [US1] Implementar `replacePunchLocations(db, { startDate, endDate, punches, now })` numa transação (`deleteMany` da janela efetiva + `createMany`) em `backend/src/lib/pontomais/punch-locations.js`.
- [X] T021 [US1] Integrar em `backend/src/lib/pontomais/sync.js`:
  - depois da publicação do snapshot e também no caminho `skippedDuplicate`, chamar `buildPunchLocations` (com `collaborators` e `externalLinks`, já carregados em `runSync`) + `replacePunchLocations` dentro de `try/catch`;
  - registrar `summary.punchLocations` (`status`, `written`, `window`, `errorCode`) no `PontoSyncRun`;
  - em `linkExternalEmployee`, atualizar o `collaboratorId` das batidas do identificador externo.
  Rodar até T012 passar.
- [X] T022 [US1] Implementar `purgePunchLocations(db, { now, sites })` em `backend/src/lib/pontomais/punch-locations.js`:
  - lotes de 500;
  - ignora colaboradores em `DataRetentionHold`;
  - calcula `retainedSummary` com `ownersAt`/`haversineMeters` de `geo.js` contra locais `SUGGESTED`/`CONFIRMED` (lista vazia quando ainda não houver locais).
  Em `anonymizeCollaborator` (`backend/src/lib/privacy/collaborator-retention.js`), apagar as `PontoPunchLocation` do colaborador na mesma transação. Rodar até T013 passar.
- [X] T023 [US1] Implementar `backfillPunchLocations({ db, client, from, to, apply, now })` em `backend/src/lib/pontomais/punch-locations.js`:
  - janelas de até 31 dias;
  - só `listEmployees` + `listTimeCards`, mais os colaboradores e vínculos do banco;
  - `replacePunchLocations` quando `apply`; sem `apply`, só contagem por origem;
  - sem `PontoImport`.
  Em `backend/src/lib/pontomais/job.js`, criar `runDailyMaintenance(steps)`, chamada em `runCycle` depois da etapa de sincronização, qualquer que seja o resultado dela (research R15). Registrar os passos `backfill` (enquanto `punchLocationsBackfilledAt` for nulo) e `purge` (`lastPunchPurgeDate`). Deixar ganchos opcionais para `prepareSites` e `observe`, registrados nas fases US3 e US4. Rodar até T014 passar.
- [X] T024 [US1] Criar `backend/src/lib/efetivo/allocation-review/location.js` com:
  - `serializePunches(punches, now)`: flags `NO_FIX`, `LOW_ACCURACY`, `WHATSAPP`, `DECLARED_ADDRESS`, `OFFLINE`, `ADJUSTMENT`, `PURGED`; `reliable` conforme research R5; coordenada e endereços ocultos após 90 dias;
  - `locationEvidence({ dateKey, punches, sites: [], value })` mínima: `unavailable` antes de 2026-11-25, `no_gps` sem batida confiável, `inconclusive` nos demais casos (os estados completos vêm na US2).
- [X] T025 [US1] Em `backend/src/lib/efetivo/allocation-review/read-model.js`:
  - opção `includeLocation` (padrão `false`) em `loadReviewSources`, `loadReviewWeekContext`, `loadReviewRangeContexts`, `getReviewWeek` e `getReviewMonth`;
  - carregar `PontoPunchLocation` por `collaboratorId` e intervalo só quando verdadeira;
  - em `assembleReviewWeek`, anexar `location` a cada dia **depois** de `suggestDay`, `sourceFingerprint`, `pending` e `summary`, sem tocar em `input`;
  - na visão do mês, anexar `locationState`.
  Rodar até T016 passar.
- [X] T026 [US1] Passar `includeLocation: true` só em `GET /semanas/:weekStart` e `GET /meses/:yearMonth`, em `backend/src/routes/resources/allocation-review.js`. Conferir que `backend/src/lib/api-credentials/allocation-review.js` e `backend/src/lib/allocation-monthly-report.js` continuam sem a opção. Rodar até T017 e T015 passarem.
- [X] T027 [US1] Criar o script de contingência `backend/scripts/pontomais-punch-locations-backfill.mjs`:
  - argumentos `--from` (padrão 2026-11-25), `--to` (padrão hoje) e `--apply` (sem ele, dry-run que só conta batidas por origem);
  - delega a `backfillPunchLocations` (T023);
  - idempotente e sem criar `PontoImport`.
- [X] T028 [P] [US1] Acrescentar a `frontend/src/api/allocationReview.ts` os tipos `ReviewLocation`, `ReviewLocationPunch`, `ReviewLocationState` e `ReviewLocationFlag`, mais `location` em `ReviewDayView` e `locationState` no dia da visão do mês, conforme [contracts/conferencia-localizacao-api.md](./contracts/conferencia-localizacao-api.md).
- [X] T029 [P] [US1] Acrescentar a `frontend/src/pages/efetivo/components/allocationReviewPresentation.ts`:
  - `LOCATION_STATE_LABELS`, `LOCATION_FLAG_LABELS`, `PUNCH_SOURCE_LABELS`;
  - `mapUrl(lat, lng)` (`https://www.google.com/maps/search/?api=1&query=`);
  - `formatDistance(m)`.
  Testar em `frontend/test/allocation-review-location.test.mjs`.
- [X] T030 [US1] Criar `frontend/src/pages/efetivo/components/AllocationReviewLocationSource.tsx`:
  - lista das batidas (hora, tipo, cidade, origem, avisos com `Badge` de `components/ui/ds`);
  - link "ver no mapa" (`target="_blank" rel="noopener noreferrer"`), só quando há coordenada;
  - mensagem "Localização não disponível para este dia" em `unavailable`.
  Usar tokens de `frontend/src/styles/variables.css` e classes `allocation-review-location__*` em `AllocationReviewBoard.css`.
- [X] T031 [US1] Em `frontend/src/pages/efetivo/components/AllocationReviewDayPanel.tsx`:
  - incluir a `SourceLine` "Localização" depois de Efetivo, com `AllocationReviewLocationSource`;
  - trocar a dica `allocation-review-panel__hint` por texto que reflita que os horários das batidas agora aparecem, sem horas de entrada e saída consolidadas.
- [X] T032 [US1] Verificar o painel em 360 px e em desktop: endereços longos quebram ou recebem ellipsis com `title`; o link de mapa fica em linha própria abaixo de 420 px; o modal não gera scroll horizontal de página. Registrar a evidência em `specs/043-localizacao-ponto-conferencia/checklists/ui-evidence.md`.

**Checkpoint**: a US1 funciona sozinha. Pode ser implantada como MVP, com estados limitados a Não disponível, Sem GPS e Inconclusivo.

---

## Phase 4: User Story 3 — Local de cada obra a partir do orçamento (Priority: P2)

**Goal**: locais sugeridos automaticamente (orçamento, cadastro, Sede), que o responsável confirma, ajusta, acrescenta ou remove, com auditoria.

**Independent Test**: com a fixture de T003 e o Precifica em modo fake, "Atualizar sugestões" cria locais com a origem e a confiança corretas. Confirmar, ajustar (colando um link), remover e restaurar funcionam e geram eventos. Quem não tem o papel não acessa.

### Tests for User Story 3 ⚠️

- [X] T033 [P] [US3] Precifica: escrever os testes de `../comercialAPP-043/backend/test/filtro-localizacoes.test.js` para `POST /api/integrations/filtroapp/localizacoes`:
  - 401 sem token ou com token errado; 503 sem `FILTROAPP_API_TOKEN`;
  - 400 com mais de 25 itens ou campo extra (`.strict()`);
  - resposta na ordem do pedido, com `sede` (ou `null` sem Sede configurada);
  - cota esgotada → item com `confianca: 'nenhuma'` e `motivo`, status 200;
  - `Cache-Control: no-store`.
- [X] T034 [P] [US3] Escrever os testes de `locateAddresses` em `backend/test/commercialapp-locate-addresses.test.js`, com `fetch` simulado: cabeçalho `Authorization: Bearer`, limite de resposta de 256 KiB, timeout, erros `COMERCIALAPP_NOT_CONFIGURED`/`COMERCIALAPP_HTTP_*`, mapeamento da resposta.
- [X] T035 [P] [US3] Escrever os testes de `prepareWorkSiteSuggestions` em `backend/test/work-sites-preparation.test.js`:
  - destino com `geo` cria `BUDGET` sem chamar o Precifica;
  - destino só com texto chama `locateAddresses`;
  - `regiao` → `REGION`/30 km; `exata`/`parcial` → `PRECISE`/2 km;
  - projeto sem proposta `SELECTED` usa `location` + `additionalWorkLocations`;
  - Sede via resposta `sede`;
  - `sourceKey` idempotente; `DISMISSED` não é recriado;
  - `SUGGESTED` de origem sumida → `DISMISSED` com evento `SUPERSEDED`; `CONFIRMED` intocado;
  - Precifica indisponível → avisos, nada apagado;
  - **proteção de cota (FR-015)**: no máximo 25 endereços pedidos por execução; endereço que falhou vai para `failedLookups` e não é pedido de novo antes de 7 dias; o botão "Atualizar sugestões" segue as mesmas regras.
- [X] T036 [P] [US3] Escrever os testes do serviço de locais em `backend/test/work-sites-service.test.js`:
  - criar manual (`MANUAL`/`CONFIRMED`);
  - transições `CONFIRM`/`UPDATE`/`DISMISS`/`RESTORE` válidas e inválidas (409);
  - `WorkSiteLocationEvent` com autor, `before` e `after`;
  - coordenada inválida → `INVALID_COORDINATES`;
  - raio fora de 0,2–50 km rejeitado;
  - `scope = SEDE` com `projectId` rejeitado.
- [X] T037 [P] [US3] Escrever os testes de rota em `backend/test/work-sites-routes.test.js`: `GET /locais`, `POST /locais`, `PATCH /locais/:id` e `POST /locais/preparar` exigem `requireAllocationReviewer` (403 sem papel) e validam com Zod (400 com `fields`).

### Implementation for User Story 3

- [X] T038 [US3] Precifica: implementar `POST /localizacoes` em `createFiltroExportRouter` (`../comercialAPP-043/backend/src/comercial/filtro-export.js`):
  - schema Zod `.strict()` (até 25 itens);
  - `localizarEndereco` por item;
  - Sede por `lerConfiguracao` + `localizarEndereco` (usa `sedePlaceId`).
  Rodar até T033 passar.
- [X] T039 [P] [US3] Precifica: documentar o contrato `localizacoes` em `../comercialAPP-043/docs/INTEGRACOES.md`, na seção "Busca de documentos pelo FiltroAPP", com o exemplo fictício e a ordem de implantação.
- [X] T040 [US3] Implementar `locateAddresses(items, { includeSede })` em `backend/src/lib/projects/commercialapp-client.js`, com `commercialAppConnection` e `readLimitedCommercialResponse` (256 KiB, timeout de 15 s). Rodar até T034 passar.
- [X] T041 [US3] Criar `backend/src/lib/work-sites/preparation.js` com `prepareWorkSiteSuggestions({ db, locate, now })`, conforme research R7, incluindo a proteção de cota (25 por execução, `failedLookups` com nova tentativa só depois de 7 dias, prioridade para projetos ativos com mobilização mais recente). Gravar o resultado em `PontoSyncState.workSitesPreparedAt` e `workSitesPreparationWarnings`. Rodar até T035 passar.
- [X] T042 [US3] Criar `backend/src/lib/work-sites/schemas.js` (Zod: `coordinates`, `radiusKm` 0,2–50, `label` 1–120, `referenceAddress` ≤300, `action`) e `backend/src/lib/work-sites/service.js` (`listWorkSites`, `createManualSite`, `updateSite` com eventos). Rodar até T036 passar.
- [X] T043 [US3] Registrar `prepareWorkSiteSuggestions` como passo `prepareSites` de `runDailyMaintenance` em `backend/src/lib/pontomais/job.js`: depois do preenchimento e antes do expurgo, uma vez por dia (pela data de `workSitesPreparedAt`), com falha isolada. Estender `backend/test/pontomais-daily-maintenance.test.js` para cobrir o passo.
- [X] T044 [US3] Registrar com `defineRoute` + `efetivoRoute` as rotas `GET /locais`, `POST /locais`, `PATCH /locais/:id` e `POST /locais/preparar` em `backend/src/routes/resources/allocation-review.js`, e rodar `npm run contract:build` para atualizar `docs/api/openapi.internal.json`. Rodar até T037 passar.
- [X] T045 [P] [US3] Criar `frontend/src/api/workSites.ts` (`getWorkSites`, `createWorkSite`, `updateWorkSite`, `prepareWorkSites`, tipos `WorkSiteView`) e a query key `WORK_SITES_QUERY_KEY`.
- [X] T046 [P] [US3] Criar `frontend/src/pages/efetivo/components/workSitesPresentation.ts`, com `parseCoordinates` espelhando o backend, rótulos de origem, situação e precisão, e formatação de raio. Testar em `frontend/test/work-sites-presentation.test.mjs`.
- [X] T047 [US3] Criar `frontend/src/pages/efetivo/components/WorkSiteFormModal.tsx`:
  - `Modal` do kit, react-hook-form + Zod;
  - campos coordenada ou link, raio (km), rótulo, endereço de referência, em `field-group`/`admin-form-grid`;
  - campo inválido com `.field-group.field-invalid`, `aria-invalid` e `.field-error`;
  - rodapé fixo com `Button`.
- [X] T048 [US3] Criar `frontend/src/pages/efetivo/components/WorkSitesSection.tsx`:
  - `Card` "Locais das obras" com a Sede no topo e projetos em lista no padrão `efetivo-admin-role-list`;
  - cada local com origem, situação, precisão, raio, endereço e link de mapa;
  - ações Confirmar, Ajustar, Remover e Restaurar (remover pede `ConfirmDialog`);
  - "Acrescentar local"; botão "Atualizar sugestões" com avisos em `Alert`;
  - `Skeleton`/`EmptyState`; `SearchBar` por projeto.
- [X] T049 [US3] Montar `WorkSitesSection` como visão "Locais" da Conferência (`?visao=locais`, em `frontend/src/pages/efetivo/EfetivoPage.tsx` e `AllocationReviewShared.tsx`), visível para quem tem `canReview` (papel da conferência ou ADMIN). Decisão de implementação: fica na Conferência, não na aba Administração, porque quem só confere alocação não acessa a Administração (D3).
- [X] T050 [US3] Verificar em 360 px e em desktop: as linhas viram cards; as coordenadas quebram linha; as ações empilham abaixo de 480 px; salvar o formulário vazio ou inválido destaca os campos em vermelho. Registrar em `specs/043-localizacao-ponto-conferencia/checklists/ui-evidence.md`.

**Checkpoint**: locais existem e são administráveis. A conferência continua com os estados da US1 até a US2.

---

## Phase 5: User Story 2 — Confirma ou contradiz a alocação (Priority: P2)

**Goal**: estados completos da fonte, indicador na grade e no mês, filtro "GPS diverge" e selo "GPS aqui".

**Independent Test**: com locais de três obras distantes, da Sede e de uma obra sobreposta à Sede, cada estado da FR-026 aparece no dia certo, o filtro persiste em `?mostrar=gps` e a invariância D2 (T016) continua passando.

### Tests for User Story 2 ⚠️

- [X] T051 [P] [US2] Escrever a matriz de estados em `backend/test/allocation-review-location-state.test.js`, seguindo a ordem de precedência da FR-026:
  - `unavailable` antes de 2026-11-25, mesmo com batidas;
  - `no_gps` (só WhatsApp, sem GPS, precisão > 1 km ou endereço digitado); batida do app offline sem precisão informada conta como confiável;
  - `confirms` (alguma batida com donos só da alocação, inclusive em alocação com dois projetos, e Sede quando `value.kind = SEDE`). Prevalece sobre outra batida do mesmo dia que caia em outro local;
  - `ambiguous` (batida cujos donos incluem a alocação e outro, sem nenhuma exclusiva da alocação; `sharedCandidates` preenchido);
  - viagem (`value.kind = TRAVEL`): `confirms` só com batida no local de destino; caso contrário `inconclusive`, nunca `diverges`; `travel.fromCity`/`toCity` preenchidos;
  - `diverges` (alguma batida com donos só de outros; ou alocação com local e todas as batidas confiáveis a mais de 30 km do centro de todos os locais dela);
  - `inconclusive` (alocação sem local; fora do raio a menos de 30 km);
  - local `REGION` casa só por região;
  - `unconfirmedSite` quando usa local `SUGGESTED`;
  - `gpsProjectIds`/`gpsSede` só com contenção exclusiva;
  - batidas expurgadas avaliadas por `retainedSummary`.
- [X] T052 [P] [US2] Escrever o teste de desempenho em `backend/test/allocation-review-location-performance.test.js`: uma semana sintética com ~60 colaboradores, ~2.000 batidas e ~50 locais (alguns sobrepostos), avaliada por `locationEvidence` para todos os dias. A avaliação completa deve levar menos de 200 ms (mediana de 5 execuções, depois de uma execução de aquecimento), conforme a meta do plano.

### Implementation for User Story 2

- [X] T053 [US2] Completar `locationEvidence` em `backend/src/lib/efetivo/allocation-review/location.js` com as regras e a ordem de precedência da FR-026, usando `ownersAt` e `haversineMeters` de `backend/src/lib/work-sites/geo.js`. Preencher `nearest` de cada batida e `reason` em pt-BR. Rodar até T051 e T052 passarem.
- [X] T054 [US2] Em `backend/src/lib/efetivo/allocation-review/read-model.js`, carregar os locais `SUGGESTED` + `CONFIRMED` uma vez por leitura, só com `includeLocation`, e passá-los a `locationEvidence` (semana e mês). Rodar T016 de novo para confirmar a invariância D2.
- [X] T055 [P] [US2] Em `frontend/src/pages/efetivo/components/allocationReviewPresentation.ts`:
  - acrescentar `'gps'` a `ReviewShowFilter`, `parseShowFilter` e `filterRows` (linha com algum dia `location.state === 'diverges'`);
  - criar `locationStateTone(state)`.
  Testar em `frontend/test/allocation-review-location.test.mjs`.
- [X] T056 [US2] Em `frontend/src/pages/efetivo/components/AllocationReviewBoard.tsx`:
  - incluir o 4º ponto em `SourceDots` a partir de `day.location.state`, com classes `allocation-review-dot is-location-<state>` em `AllocationReviewBoard.css`, mesma largura dos atuais e destaque em `diverges`;
  - acrescentar `['gps', 'GPS diverge']` a `SHOW_OPTIONS`.
  Conferir que `EfetivoPage.tsx` persiste `?mostrar=gps` e que o F5 mantém o filtro.
- [X] T057 [US2] Em `frontend/src/pages/efetivo/components/AllocationReviewMonthView.tsx`, mostrar o indicador a partir de `day.locationState` e aplicar o filtro `gps` da mesma forma.
- [X] T058 [US2] Em `frontend/src/pages/efetivo/components/AllocationReviewDayPanel.tsx`:
  - mostrar o estado e o `reason` na linha "Localização" (com "local ainda não confirmado" quando `unconfirmedSite`);
  - acrescentar o `Badge` "GPS aqui" às opções de `ChoiceOption` cujo projeto está em `location.gpsProjectIds` (ou Sede com `gpsSede`);
  - em viagem, mostrar "de <fromCity> para <toCity>".
- [X] T059 [US2] Verificar em 360 px: o controle segmentado com 4 opções quebra em 2 linhas sem scroll de página; o 4º ponto não alarga a célula; o selo não quebra o layout das opções. Registrar em `specs/043-localizacao-ponto-conferencia/checklists/ui-evidence.md`.

**Checkpoint**: US1 + US3 + US2 entregam a conferência com evidência completa.

---

## Phase 6: User Story 4 — Conciliar orçamento × GPS (Priority: P3)

**Goal**: local observado por obra e conciliações pendentes com quatro decisões, sem reabrir o que já foi resolvido.

**Independent Test**: com uma obra cujo local do orçamento está a ~40 km das batidas confirmadas (≥ 5 batidas em 2 dias), abre "Conciliação pendente". As quatro decisões produzem os locais esperados, e o recálculo sem movimento não reabre.

### Tests for User Story 4 ⚠️

- [X] T060 [P] [US4] Escrever os testes de observação em `backend/test/work-sites-observations.test.js`:
  - amostra só com batida confiável + etiqueta resolvida para P + confirmação por RDO do colaborador em P ou dia salvo da conferência com P;
  - etiqueta sem confirmação ignorada;
  - agrupamento com 10 km separa frentes a 31 km e mantém obra espalhada por 2,5 km;
  - mínimo de 5 batidas e 2 dias;
  - centro = mediana, dispersão = p90;
  - janela de 60 dias.
- [X] T061 [P] [US4] Escrever os testes de conciliação em `backend/test/work-sites-reconciliation.test.js`:
  - abre `NO_SITE` (obra sem local);
  - abre `REFINE_REGION` quando o observado está dentro de um local `REGION` e não há local `PRECISE` a até 3 km, com `recommendedDecision = 'USE_OBSERVED'`; projeto legado com local de cidade e planta a 6 km do centro **não** gera `FAR_FROM_SITE`;
  - abre `FAR_FROM_SITE` quando o observado está a mais de 3 km de todo local `PRECISE` e fora de todo local `REGION`;
  - observado a até 3 km de um local preciso não abre nada;
  - não abre se existir conciliação aberta ou resolvida a < 3 km (a aberta tem a amostra atualizada);
  - decisões `USE_OBSERVED` (cria `OBSERVED` confirmado, com raio max(2 km, 1,5 × dispersão) arredondado a 100 m, e descarta o comparado), `KEEP_EXISTING`, `KEEP_BOTH` e `MANUAL` (exige `manual`);
  - 409 se já resolvida;
  - eventos gravados com autor.

### Implementation for User Story 4

- [X] T062 [US4] Criar `backend/src/lib/work-sites/observations.js`:
  - `computeWorkSiteObservations({ db, now })`, que reaproveita `buildProjectTagResolver` de `backend/src/lib/pontomais/normalize.js` e os aliases de `PontoProjectTagAlias`;
  - regravar `WorkSiteObservation` por projeto;
  - `reconcileObservations` abrindo e atualizando `WorkSiteReconciliation` com os tipos `NO_SITE`, `REFINE_REGION` e `FAR_FROM_SITE` (research R8).
  Rodar até T060 passar.
- [X] T063 [US4] Implementar `resolveReconciliation({ id, decision, manual, userId })` em `backend/src/lib/work-sites/service.js`, numa transação com os eventos dos locais. Rodar até T061 passar.
- [X] T064 [US4] Registrar `computeWorkSiteObservations` como passo `observe` de `runDailyMaintenance` em `backend/src/lib/pontomais/job.js`: depois de `prepareSites` e antes do expurgo, uma vez por dia (pela data de `workSiteObservationsAt`), com falha isolada. Estender `backend/test/pontomais-daily-maintenance.test.js` para cobrir o passo.
- [X] T065 [US4] Fazer `GET /locais` incluir `observations` e `openReconciliation` por projeto, `counts.reconciliationsOpen` e o filtro `pendentes=true`. Registrar `POST /locais/conciliacoes/:id/resolver` com `defineRoute`. Fazer `GET /pendencias/contagem` devolver `workSiteReconciliationsOpen` (em `backend/src/lib/efetivo/allocation-review/read-model.js` `getReviewPendingCount`). Tudo em `backend/src/routes/resources/allocation-review.js`. Rodar `npm run contract:build`.
- [X] T066 [P] [US4] Acrescentar `resolveReconciliation` e os tipos `ReconciliationView` e `WorkSiteObservationView` a `frontend/src/api/workSites.ts`, e `workSiteReconciliationsOpen` ao tipo da contagem em `frontend/src/api/allocationReview.ts`.
- [X] T067 [US4] Criar `frontend/src/pages/efetivo/components/WorkSiteReconciliationModal.tsx`:
  - `Modal` do kit mostrando local comparado × observado, distância, amostra e links de mapa;
  - título por tipo: "Local divergente" (`FAR_FROM_SITE`), "Refinar local" (`REFINE_REGION`) ou "Obra sem local" (`NO_SITE`);
  - as quatro decisões em grupo de opções do app, com `recommendedDecision` pré-selecionada e marcada como recomendada;
  - em "Ajustar manualmente", os campos do `WorkSiteFormModal` com o mesmo padrão de campo inválido;
  - `ConfirmDialog` para "usar o observado".
- [X] T068 [US4] Em `frontend/src/pages/efetivo/components/WorkSitesSection.tsx`:
  - `Badge` "Conciliação pendente" (ou "Refinar local" em `REFINE_REGION`, com tom informativo e não de alerta);
  - observações sob cada projeto ("Observado: confere" ou "a X km");
  - filtro "Só pendentes" persistido em `?locais=pendentes`, lido em `EfetivoPage.tsx` e limpo ao sair da visão Locais.
- [X] T069 [US4] Em `frontend/src/pages/efetivo/EfetivoPage.tsx`, somar `workSiteReconciliationsOpen` ao badge da seção Conferência, mantendo `openWeeks`. Mostrar o aviso "Há N conciliações de local pendentes" no topo da conferência (`Alert` do kit), com link para `?section=conferencia&visao=locais&locais=pendentes`.
- [X] T070 [US4] Verificar o modal de conciliação em 360 px (rodapé fixo, corpo rolável, coordenadas quebrando) e o F5 com `?locais=pendentes`. Registrar em `specs/043-localizacao-ponto-conferencia/checklists/ui-evidence.md`.

**Checkpoint**: conciliação completa. Um local escolhido errado no orçamento é detectado e corrigido pelo responsável.

---

## Phase 7: User Story 5 — Orçamentista registra e confere o local no Precifica (Priority: P3)

**Goal**: o destino do levantamento guarda o `geo` ao escolher na lista ou calcular a distância, mostra "Localizado em…" com o link de mapa e descarta a coordenada quando o endereço muda. Goldens intactos.

**Independent Test**: no Precifica local (fake), destino escolhido na lista e destino calculado gravam `geo`; distância digitada à mão não grava; editar o endereço some com o local; proposta finalizada antiga fica idêntica; goldens passam sem regerar.

### Tests for User Story 5 ⚠️

- [X] T071 [P] [US5] Precifica: escrever os testes de `normalizeLogisticsDestination` em `../comercialAPP-043/shared/comercial/test/logistics-destination-geo.test.js`:
  - preserva `geo` válido com `resolvidoPara === address`;
  - descarta `geo` quando o endereço mudou, quando a coordenada é inválida ou quando falta campo obrigatório;
  - destino sem `geo` sai sem a chave `geo` (objeto idêntico ao atual).
- [X] T072 [P] [US5] Precifica: escrever os testes de rota em `../comercialAPP-043/backend/test/enderecos-localizar.test.js`: `GET /api/comercial/enderecos/localizar` exige `requireEstimator`, valida com Zod (endereço 4..300, `placeId` ≤255) e devolve `Localizacao`; `GET /api/comercial/distancia` passa a devolver `local`.
- [X] T073 [P] [US5] Precifica: escrever os testes da regra da tela em `../comercialAPP-043/frontend/test/destino-localizacao.test.mjs` (helper puro): `geoValidoPara(destino)`, montagem do `geo` a partir da resposta de `/distancia` e de `/enderecos/localizar`, e `mapUrl`.

### Implementation for User Story 5

- [X] T074 [US5] Precifica: em `../comercialAPP-043/shared/comercial/src/cost-model.browser.ts`:
  - acrescentar o tipo `LogisticsDestinationGeo` e `geo?: LogisticsDestinationGeo` em `LogisticsDestination`;
  - em `normalizeLogisticsDestination`, emitir `...(geo ? { geo } : {})` só quando válido e `resolvidoPara === address`.
  Rodar `npm run build --workspace @comercialapp/rules` e os testes do pacote, incluindo `goldens.test.js`, **sem regerar golden**. Rodar até T071 passar.
- [X] T075 [US5] Precifica: acrescentar `enderecoLocalizarQuery` a `../comercialAPP-043/shared/schemas/comercial.js` e registrar `GET /enderecos/localizar` (`requireEstimator`, `Cache-Control: no-store`) em `../comercialAPP-043/backend/src/comercial/routes.js`, chamando `localizarEndereco` com o `placeId` quando vier. Rodar até T072 passar.
- [X] T076 [US5] Precifica: em `../comercialAPP-043/frontend/src/api/comercial.ts`, criar `localizarEndereco(endereco, placeId?, signal?)` e acrescentar `local` ao tipo de retorno de `calcularDistancia`. Criar o helper puro `../comercialAPP-043/frontend/src/pages/comercial/custos/sections/destinoLocalizacao.ts` (`geoValidoPara`, `geoDaResposta`, `mapUrl`). Rodar até T073 passar.
- [X] T077 [US5] Precifica: em `../comercialAPP-043/frontend/src/pages/comercial/custos/sections/LogisticaSection.tsx`:
  - no `onChange(endereco, placeId)` do `EnderecoInput`, gravar o `address`; com `placeId`, chamar `localizarEndereco` e gravar `geo` (`resolvidoPara = endereco`);
  - sem `placeId`, gravar só o endereço (o `geo` anterior deixa de valer pela regra de normalização);
  - atualizar o comentário que hoje explica o descarte do `placeId`.
- [X] T078 [US5] Precifica: em `../comercialAPP-043/frontend/src/pages/comercial/custos/sections/DistanciaDoDestino.tsx`:
  - nova prop `onLocalizado(geo)`, chamada quando `/distancia` devolve `local`;
  - mostrar "Localizado em: <enderecoEncontrado>" com a confiança e o link "ver no mapa" (nova aba, `rel="noopener noreferrer"`) quando o `geo` do destino é válido, mantendo o aviso atual para `parcial`/`regiao`;
  - classes `com-*` do Precifica, quebrando linha dentro de `.com-celula-larga`.
  Ligar a prop em `LogisticaSection.tsx`.
- [X] T079 [US5] Precifica: rodar `npm run check:privacy`, `npm run check:ported --workspace @comercialapp/frontend`, `npm run test --workspace @comercialapp/frontend`, `npm run check --workspace @comercialapp/backend` e `npm run build`. Verificar a célula do destino em 360 px e em desktop dentro do `.com-table-wrap`.

**Checkpoint**: as propostas novas chegam ao filtroAPP com `geo`, e a preparação da US3 usa a coordenada direto, sem chamar a rota de localização.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T080 [P] Criar `frontend/src/utils/allocationReviewLocationNovelty.ts` no padrão de `frontend/src/utils/allocationReviewNovelty.ts`:
  - `IMPLEMENTED_AT` = data do merge e `EXPIRES_AT` = +10 dias corridos (23:59:59 -03:00);
  - chave `filtrovali:allocation-review-location-novelty:v1:`.
  Testar a expiração em `frontend/test/allocation-review-location.test.mjs`.
- [X] T081 Criar `frontend/src/pages/efetivo/AllocationReviewLocationNovelty.tsx`, no padrão de `AllocationReviewNovelty.tsx` (driver.js, card centralizado), e montá-lo em `frontend/src/pages/efetivo/EfetivoPage.tsx` para `canReview`. O tutorial aponta, nesta ordem:
  1. a fonte Localização no painel;
  2. o 4º ponto da grade;
  3. o filtro "GPS diverge";
  4. Locais das obras.
  Deve terminar sem bloquear o uso.
- [X] T082 Estender `frontend/e2e/allocation-review.behavior.spec.ts`, com rotas simuladas e dados fictícios: painel com Localização e link de mapa; filtro `?mostrar=gps` mantido após recarregar; selo "GPS aqui"; modal de local com campo inválido em vermelho; modal de conciliação. Rodar `npx playwright test -c playwright.allocation-review.config.ts`.
- [X] T083 [P] Rodar `npm run contract:build` e `npm run contract:allowlist` em `backend/`, e confirmar no `docs/api/openapi.internal.json` que todas as rotas novas exigem o papel da conferência.
- [X] T084 [P] Atualizar `docs/GLOSSARIO.md` (verbetes "Local da obra", "Local observado", "Conciliação de local", "Batida confiável"). Acrescentar a `deploy/PRODUCTION.md` a seção da feature 043: ordem Precifica → filtroAPP, migração, rebuild de backend e worker, como blocos "rode no servidor"; preenchimento inicial automático (como conferir `punchLocationsBackfilledAt`) e script de contingência; relatório de calibração depois de cerca de 2 semanas.
- [X] T085 [P] Criar o relatório de calibração somente leitura `backend/scripts/allocation-review-location-calibration.mjs` (`--from`, `--to`; não grava nada; saída JSON agregada, sem nomes nem coordenadas individuais). Ele traz:
  - distribuição dos estados da fonte por semana, separando obras fora e dentro da região da Sede (SC-001);
  - taxa de acerto do selo "GPS aqui" frente à decisão final da conferência nos dias com divergência etiqueta × RDO (SC-002);
  - percentis de distância ao local, dispersão dos locais observados, proporção de batidas não confiáveis por origem e conciliações abertas por tipo.
  Testar a agregação com dados fictícios em `backend/test/allocation-review-location-calibration.test.js`.
- [X] T086 Rodar a suíte completa do filtroAPP: `cd backend && npm test`; `cd frontend && npm test && npm run build` (usar `npm run build`/`tsc -b`, não `tsc --noEmit` solto). Corrigir regressões.
- [ ] T087 Executar os cenários 1 a 8 de [quickstart.md](./quickstart.md) no ambiente local (o cenário 1b é só dry-run, com dados reais somente leitura) e registrar os resultados em `specs/043-localizacao-ponto-conferencia/checklists/ui-evidence.md`.
- [ ] T088 Revisar o diff dos dois repositórios atrás de dado pessoal real (nomes, endereços, coordenadas de batidas, tokens) em testes, fixtures, documentação e mensagens. Só então preparar os commits e PRs separados (Precifica e filtroAPP), com os comandos de implantação para o operador.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências.
- **Foundational (Phase 2)**: depende do Setup e bloqueia todas as histórias.
  - T004 → T005 (schema → migração) → T006 (catálogo de dados da API; o CI quebra sem ele).
  - T007 → T008.
  - T009 → T010 (Precifica).
- **US1 (Phase 3)**: depende da Phase 2. É o MVP.
- **US3 (Phase 4)**: depende da Phase 2. A parte Precifica (T033, T038, T039) é independente do filtroAPP. A parte filtroAPP depende de T038 só para o teste ponta a ponta (os testes unitários usam `fetch` simulado).
- **US2 (Phase 5)**: depende da US1 (`location.js`, read-model) e da US3 (locais).
- **US4 (Phase 6)**: depende da US3 (locais e serviço) e da US1 (batidas gravadas).
- **US5 (Phase 7)**: depende só de T010 (Precifica). Pode correr em paralelo com US1–US4.
- **Polish (Phase 8)**: depende das histórias que forem entrar na entrega.

### User Story Dependencies

```text
Phase 2 ──► US1 (P1, MVP) ──┐
        └─► US3 (P2) ───────┼──► US2 (P2) ──► Polish
                            └──► US4 (P3)
T010 (Precifica) ──► US5 (P3)   (paralela)
```

### Within Each User Story

- Testes antes e falhando primeiro; depois modelo/serviço, rotas e por fim frontend.
- Tarefas no mesmo arquivo são sequenciais:
  - `read-model.js`: T025 → T054;
  - `location.js`: T024 → T053;
  - `job.js`: T023 (`runDailyMaintenance`, preenchimento e expurgo) → T043 (`prepareSites`) → T064 (`observe`);
  - `normalize.js` / `punch-locations.js`: T019 → T020 → T022 → T023;
  - `allocation-review.js` (rotas): T026 → T044 → T065;
  - `AllocationReviewDayPanel.tsx`: T031 → T058.

### Parallel Opportunities

- Phase 1: T002 ‖ T003.
- Phase 2: T007 ‖ T009 (repositórios diferentes).
- US1: testes T011 ‖ T012 ‖ T013 ‖ T014 ‖ T015 ‖ T016 ‖ T017; depois T028 ‖ T029 enquanto o backend é integrado.
- US3: testes T033 ‖ T034 ‖ T035 ‖ T036 ‖ T037; T039 ‖ T045 ‖ T046.
- US2: T051 ‖ T052; T055 em paralelo com T053/T054.
- US4: T060 ‖ T061; T066 em paralelo com T062–T065.
- US5 inteira em paralelo com as histórias do filtroAPP (outro repositório): T071 ‖ T072 ‖ T073.

## Parallel Example: User Story 1

```text
# Testes (arquivos diferentes), juntos:
T011 backend/test/pontomais-punch-locations.test.js
T012 backend/test/pontomais-punch-locations-sync.test.js
T013 backend/test/pontomais-punch-locations-retention.test.js
T014 backend/test/pontomais-daily-maintenance.test.js
T015 backend/test/punch-location-access-guard.test.js
T016 backend/test/allocation-review-location.test.js
T017 backend/test/allocation-review-location-routes.test.js

# Enquanto T019–T026 e T023 avançam no backend:
T028 frontend/src/api/allocationReview.ts
T029 frontend/src/pages/efetivo/components/allocationReviewPresentation.ts
```

## Parallel Example: User Story 3

```text
# Precifica e filtroAPP ao mesmo tempo:
T033 ../comercialAPP-043/backend/test/filtro-localizacoes.test.js
T034 backend/test/commercialapp-locate-addresses.test.js
T035 backend/test/work-sites-preparation.test.js
T036 backend/test/work-sites-service.test.js
T037 backend/test/work-sites-routes.test.js
```

## Implementation Strategy

### MVP First (User Story 1)

1. Phase 1 + Phase 2.
2. Phase 3 (US1): coleta, retenção, painel com batidas e cidade.
3. **Parar e validar**: T016 (invariância D2), T017 (acesso), T006 (catálogo) e T015 (proteção de acesso) verdes; cenários 1–3 do quickstart.
4. Implantável sozinho: o responsável já vê onde cada pessoa bateu o ponto.

### Incremental Delivery

1. **Precifica** (worktree `../comercialAPP-043`): T001, T009–T010 + US3-Precifica (T033, T038, T039) + US5 (T071–T079). Implantar primeiro.
2. **filtroAPP**: US1 (MVP) → US3 (locais) → US2 (estados e filtro) → US4 (conciliação) → Polish.
3. Cada incremento mantém a D2: nenhuma sugestão, pendência, exportação ou relatório muda.

### Notes

- [P] = arquivos diferentes, sem dependência pendente.
- Nenhum comando de servidor nem Docker é executado pelo agente (Princípio I). Migração, rebuild e o script de contingência vão para o operador como "rode no servidor". O preenchimento inicial é automático.
- Os limiares (2 km, 30 km, 3 km, 10 km, 1 km, 5 batidas/2 dias, 60 dias, 25 endereços/7 dias) ficam em constantes nomeadas num único módulo (`backend/src/lib/work-sites/thresholds.js`, criado junto com T008), para a calibração posterior.
- Fazer commit ao fim de cada fase ou grupo lógico, só quando o usuário pedir.
