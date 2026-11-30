# Implementation Plan: Localização das batidas na Conferência de alocação

**Branch**: `feat/043-localizacao-ponto-conferencia` (filtroAPP) + `feat/043-localizacao-obra` (Precifica, no worktree `../comercialAPP-043`) | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/043-localizacao-ponto-conferencia/spec.md`

## Summary

A Conferência de alocação ganha uma 4ª fonte de evidência: a localização de cada batida do
Ponto Mais. A entrega tem quatro partes.

1. **Coleta**: a sincronização do ponto, que já consulta o relatório de batidas, passa a pedir
   as colunas de localização. Grava cada batida na tabela própria `PontoPunchLocation`, fora do
   snapshot de horas e custo (não mexe no hash, no custo nem nas pendências). A coordenada é
   expurgada em 90 dias, no próprio job do ponto.
2. **Locais das obras**: a tabela `WorkSiteLocation` é preenchida automaticamente com:
   - os destinos do orçamento do Precifica, que já chegam ao filtroAPP em
     `CommercialAppProposal.snapshot.costBreakdown`;
   - o local do cadastro, para projetos legados;
   - a Sede.
   Endereços sem coordenada são localizados por uma rota nova do Precifica. O responsável pela
   conferência confirma, ajusta, acrescenta ou remove (D3).
3. **Conciliação**: o job calcula onde as batidas etiquetadas e confirmadas de cada obra se
   concentram (`WorkSiteObservation`). Quando a concentração fica a mais de 3 km do local, ou a
   obra não tem local, abre uma `WorkSiteReconciliation` para decisão humana.
4. **Conferência**:
   - uma função pura `locationEvidence()` avalia cada dia contra a alocação vigente e devolve
     Confirma, Diverge, Ambíguo, Inconclusivo, Sem GPS ou Não disponível;
   - o painel lista as batidas;
   - a grade ganha um indicador e o filtro "GPS diverge";
   - as opções de alocação ganham o selo "GPS aqui".
   Tudo é informativo (D2): a evidência é anexada depois da sugestão e do fingerprint e só é
   carregada pelas rotas da conferência.

No Precifica, o Geocoding passa a devolver a coordenada. O destino do levantamento guarda o
`geo` (descartado automaticamente se o endereço mudar), o orçamentista vê onde o endereço foi
localizado, e o filtroAPP ganha a rota `POST /api/integrations/filtroapp/localizacoes`.

## Technical Context

**Language/Version**: Node.js (ESM) no backend; TypeScript + React no frontend. Os dois
repositórios usam a mesma stack.

**Primary Dependencies**:
- filtroAPP: Express, Prisma, Zod, React, @tanstack/react-query, react-hook-form, driver.js
  (novidade).
- Precifica: Express, Prisma, Zod, React. O pacote `@comercialapp/rules` (`shared/comercial`)
  contém o modelo de custo.

Nenhuma dependência nova.

**Storage**: PostgreSQL via Prisma. No filtroAPP, uma migração cria:

- 5 tabelas: `PontoPunchLocation`, `WorkSiteLocation`, `WorkSiteLocationEvent`,
  `WorkSiteObservation`, `WorkSiteReconciliation`;
- 9 enums;
- 5 colunas opcionais em `PontoSyncState`, que controlam a manutenção diária.

A migração é gerada com `prisma migrate diff`, sem banco (research R17). As 5 tabelas são
classificadas no catálogo de dados da API (research R16). No Precifica não há migração: o
`geo` vive no payload JSON do levantamento.

**Testing**:
- `node --test` em `backend/test` e `frontend/test` do filtroAPP;
- Playwright (`frontend/playwright.allocation-review.config.ts`);
- Precifica: `npm run check --workspace @comercialapp/backend`, testes de
  `@comercialapp/rules` (goldens intactos) e do frontend.

**Target Platform**: servidor Linux (Docker na VPS) e navegadores mobile e desktop.

**Project Type**: aplicação web (backend + worker + frontend), com integração entre dois
apps.

**Performance Goals**:
- A semana da conferência carrega no máximo ~2.000 batidas (≈60 colaboradores × 7 dias × 4).
  A avaliação de cada dia é O(batidas × locais), com locais na casa das dezenas. A meta é não
  acrescentar mais de 200 ms ao `GET /semanas`, verificada por teste de desempenho com semana
  sintética (~2.000 batidas, ~50 locais).
- A visão do mês carrega só o estado.

**Constraints**:
- D2: zero mudança em sugestão, pendências, fingerprint, exportação e relatório.
- Acesso restrito ao papel da conferência.
- Retenção de 90 dias.
- Cota de Geocoding do Precifica (`GOOGLE_MAPS_MAX_DIA`, padrão 200/dia), compartilhada com os
  orçamentistas. O filtroAPP pede no máximo 25 endereços por preparação e tenta de novo um
  endereço que falhou só depois de 7 dias.
- Nenhum dado de colaborador sai do filtroAPP. Só endereços de obra vão ao Precifica.

**Scale/Scope**:
- ~60 colaboradores com ponto, ~500 batidas/dia útil, ~45 mil linhas na janela de 90 dias.
- Dezenas de projetos ativos.
- Telas: 1 painel alterado, a grade semanal e a mensal, 1 seção administrativa com 2 modais e
  1 campo do Precifica.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Situação | Como é atendido |
|-----------|----------|-----------------|
| I. Operação de servidor | ✅ | Migração, rebuild, backfill e publicação do Precifica vão como blocos "rode no servidor" ([quickstart](./quickstart.md#implantação-operador--rode-no-servidor)). O agente não executa comandos de servidor |
| II. pt-BR e mobile-first | ✅ | Todos os textos em pt-BR. A lista de batidas é empilhada; a lista de locais vira cards no mobile; os modais usam rodapé fixo (`Modal` do kit); endereços e coordenadas quebram linha |
| III. Zod nas duas pontas | ✅ | Rotas novas com Zod (`contracts/conferencia-localizacao-api.md`). Formulários de local e conciliação com react-hook-form + Zod. Rota do Precifica com Zod `.strict()` |
| IV. Banco só via Prisma | ✅ | Uma migração versionada. O backfill (`pontomais-punch-locations-backfill.mjs`) é idempotente, com dry-run padrão |
| V. Testes de lógica no backend | ✅ | Normalização, substituição, expurgo, preparação, agrupamento, conciliação, matriz de estados, invariância D2, exclusão de exportações e rotas protegidas, todos em `backend/test` (research R13) |
| VI. Consistência visual | ✅ | Ver tabela abaixo. Kit `components/ui`, tokens, `.field-group.field-invalid`, filtros em URL (`?mostrar=gps`, `?locais=pendentes`), novidade de 10 dias |

**Required visual evidence when frontend changes are present:**

| Surface | Existing reference audited | Shared component/classes | Field/dropdown states covered | Reorder drag/drop pattern | Navigation persistence | Novelty/tutorial plan | Mobile/desktop overflow evidence |
|---------|----------------------------|--------------------------|-------------------------------|---------------------------|------------------------|------------------------|----------------------------------|
| Painel do dia — fonte Localização | `frontend/src/pages/efetivo/components/AllocationReviewDayPanel.tsx` (`SourceLine`, `allocation-review-panel__hint`) | `SourceLine` existente, `Badge`, `Alert` (`components/ui/ds`), tokens | N/A (somente leitura) | N/A | Painel segue o estado atual da conferência | Passo do tutorial temporário (`allocationReviewLocationNovelty.ts`, 10 dias) | Lista em coluna única; endereço com quebra e `title` completo; ação "ver no mapa" em linha própria abaixo de 420 px |
| Grade semanal e visão do mês | `AllocationReviewBoard.tsx` (`SourceDots`, `SHOW_OPTIONS`), `AllocationReviewMonthView.tsx`, `allocationReviewPresentation.ts` (`filterRows`) | 4º ponto em `allocation-review-cell__dots`; opção nova no controle segmentado existente | Controle segmentado atual (foco/ativo) | N/A | `?mostrar=gps` via `parseShowFilter` em `EfetivoPage.tsx` | Passo do tutorial apontando o filtro | O ponto extra não alarga a célula (mesma largura dos três atuais); o controle com 4 opções quebra em 2 linhas no mobile |
| Conferência › visão Locais — Locais das obras | `AllocationReviewShared.tsx` (seletor de visão), cabeçalho e notas da conferência; fica na Conferência porque quem só confere não acessa a Administração (D3) | `Card`, `Badge`, `EmptyState`, `Skeleton`, `Modal`, `Button`, `ConfirmDialog`, `SearchBar`, `field-group`, `admin-form-grid` | Coordenada, raio e rótulo: padrão, foco, desabilitado (sem permissão), erro com `.field-invalid` + `aria-invalid` + `.field-error`, vazio obrigatório em vermelho | N/A | `?section=conferencia&visao=locais&locais=pendentes` | Último passo do tutorial temporário | Linhas viram cards; coordenadas em fonte tabular com quebra; botões de ação empilhados abaixo de 480 px |
| Precifica — destinos do levantamento | `../comercialAPP/.../LogisticaSection.tsx`, `DistanciaDoDestino.tsx`, `EnderecoField.tsx` | Classes `com-*` do próprio Precifica | Campo de endereço existente; nenhum campo novo obrigatório | N/A | N/A | N/A: mudança discreta no campo existente | Texto "Localizado em…" e link quebram dentro de `.com-celula-larga`, sem alargar a tabela além do `.com-table-wrap` rolável |

- **Fonte de clone conferida**: as telas da 037 já seguem a constitution v1.9.0 (auditoria de
  UI/UX aplicada no PR #513), então não há débito a corrigir antes.
- **Precifica**: é outro aplicativo, com identidade e regras próprias (`check:privacy`,
  `check:ported`). A mudança segue o padrão daquele app. Não é um módulo do filtroAPP, então a
  exceção de identidade portada não se aplica.

**Gate inicial**: PASS. **Gate pós-design**: PASS (reavaliado depois do data-model e dos
contratos, sem violação nova).

## Project Structure

### Documentation (this feature)

```text
specs/043-localizacao-ponto-conferencia/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── conferencia-localizacao-api.md
│   └── precifica-localizacao.md
├── checklists/requirements.md
└── tasks.md              # /speckit-tasks
```

### Source Code

```text
# filtroAPP
backend/
├── prisma/
│   ├── schema.prisma                                   # 5 modelos + 9 enums + relações + 5 colunas em PontoSyncState
│   └── migrations/<ts>_punch_locations_work_sites/     # gerada com prisma migrate diff (R17)
├── src/lib/pontomais/
│   ├── client.js                                       # colunas de localização em timeCards
│   ├── normalize.js                                    # extrai resolveCollaboratorId (helper compartilhado, R4)
│   ├── punch-locations.js                    (novo)    # normalizePunchLocation, cidade/UF, build/replace/purge, backfillPunchLocations
│   ├── sync.js                                         # grava batidas nos dois caminhos; vínculo atualiza collaboratorId
│   └── job.js                                          # runDailyMaintenance: preenchimento → locais → observações → expurgo (R15)
├── src/lib/work-sites/                       (novo)
│   ├── thresholds.js                                   # limiares nomeados + início da coleta
│   ├── geo.js                                          # haversine, leitura de coordenada/link, ownersAt (contenção por ponto)
│   ├── preparation.js                                  # prepareWorkSiteSuggestions (orçamento, cadastro, Sede) + proteção de cota
│   ├── observations.js                                 # agrupamento + conciliações (NO_SITE, REFINE_REGION, FAR_FROM_SITE)
│   ├── schemas.js                                      # Zod das rotas /locais
│   └── service.js                                      # CRUD, decisões, eventos
├── src/lib/projects/commercialapp-client.js            # locateAddresses()
├── src/lib/efetivo/allocation-review/
│   ├── location.js                           (novo)    # locationEvidence() pura
│   └── read-model.js                                   # includeLocation; anexa location/locationState
├── src/lib/privacy/collaborator-retention.js           # anonimização apaga PontoPunchLocation
├── src/lib/api-credentials/data-catalog.js             # 5 modelos novos classificados (R16)
├── src/routes/resources/allocation-review.js           # includeLocation nas rotas GET; rotas /locais
├── scripts/
│   ├── pontomais-punch-locations-backfill.mjs (novo)   # contingência do preenchimento inicial
│   └── allocation-review-location-calibration.mjs (novo) # relatório somente leitura (SC-001/SC-002)
└── test/
    ├── work-sites-geo.test.js                (novo)
    ├── pontomais-punch-locations.test.js     (novo)
    ├── pontomais-punch-locations-sync.test.js (novo)
    ├── pontomais-punch-locations-retention.test.js (novo) # expurgo, legal hold, anonimização
    ├── pontomais-daily-maintenance.test.js   (novo)    # ordem, uma vez por dia, preenchimento automático
    ├── punch-location-access-guard.test.js   (novo)    # só módulos permitidos leem pontoPunchLocation
    ├── allocation-review-location.test.js    (novo)    # serialização + invariância D2
    ├── allocation-review-location-state.test.js (novo) # matriz de estados (FR-026)
    ├── allocation-review-location-performance.test.js (novo) # < 200 ms por semana sintética
    ├── allocation-review-location-routes.test.js (novo) # acesso, exportação e relatório sem localização
    ├── commercialapp-locate-addresses.test.js (novo)
    ├── work-sites-preparation.test.js        (novo)
    ├── work-sites-service.test.js            (novo)
    ├── work-sites-routes.test.js             (novo)
    ├── work-sites-observations.test.js       (novo)
    ├── work-sites-reconciliation.test.js     (novo)
    ├── api-data-catalog-coverage.test.js               # contagem 192 → 197
    └── api-data-catalog-contract.test.js               # contagem 192 → 197

specs/015-api-token-playground/contracts/data-catalog.md # linha "Ponto e presença" + contagem

frontend/
├── src/api/allocationReview.ts                         # tipos location/locationState
├── src/api/workSites.ts                      (novo)
├── src/pages/efetivo/components/
│   ├── AllocationReviewDayPanel.tsx                    # SourceLine Localização + selo "GPS aqui"
│   ├── AllocationReviewLocationSource.tsx    (novo)
│   ├── AllocationReviewBoard.tsx / .css                # 4º ponto + filtro gps
│   ├── AllocationReviewMonthView.tsx                   # indicador
│   ├── allocationReviewPresentation.ts                 # filterRows 'gps', rótulos, mapUrl
│   ├── workSitesPresentation.ts              (novo)    # parseCoordinates, rótulos de locais
│   ├── AllocationReviewShared.tsx                      # seletor de visão ganha "Locais"
│   └── WorkSitesSection.tsx / WorkSiteFormModal.tsx / WorkSiteReconciliationModal.tsx (novos)
├── src/pages/efetivo/EfetivoPage.tsx                   # parseShowFilter aceita 'gps'; ?locais=
├── src/pages/efetivo/AllocationReviewLocationNovelty.tsx (novo)
├── src/utils/allocationReviewLocationNovelty.ts (novo)
├── e2e/allocation-review.behavior.spec.ts              # cenários de localização
└── test/
    ├── allocation-review-location.test.mjs   (novo)
    └── work-sites-presentation.test.mjs      (novo)

# Precifica (worktree ../comercialAPP-043, branch feat/043-localizacao-obra)
backend/src/comercial/distancias.js                     # coordenada + location_type; cache de localizar; fake determinístico
backend/src/comercial/routes.js                         # GET /enderecos/localizar; /distancia com `local`
backend/src/comercial/filtro-export.js                  # POST /localizacoes
backend/test/distancias-localizacao.test.js / filtro-localizacoes.test.js / enderecos-localizar.test.js (novos)
shared/comercial/src/cost-model.browser.ts              # LogisticsDestination.geo + normalização
shared/comercial/test/logistics-destination-geo.test.js (novo) # geo preservado/descartado; goldens intactos
shared/schemas/comercial.js                             # enderecoLocalizarQuery
frontend/src/api/comercial.ts                           # localizarEndereco(); tipo de /distancia
frontend/src/pages/comercial/custos/sections/destinoLocalizacao.ts (novo)
frontend/src/pages/comercial/custos/sections/LogisticaSection.tsx / DistanciaDoDestino.tsx
frontend/test/destino-localizacao.test.mjs (novo)
docs/INTEGRACOES.md                                     # contrato localizacoes
```

**Structure Decision**: aplicação web existente nos dois repositórios. Nenhum diretório de
topo novo. No filtroAPP, a lógica de locais fica em `backend/src/lib/work-sites/`, porque é
reaproveitável fora da conferência. A avaliação de evidência fica junto do read-model da 037.

## Complexity Tracking

Nenhuma violação da constitution. Duas observações de projeto:

| Ponto | Por que é necessário | Alternativa mais simples rejeitada porque |
|-------|----------------------|-------------------------------------------|
| Mudança em dois repositórios com ordem de implantação | A coordenada do orçamento e a localização sob demanda dependem da chave e da cota do Google, que ficam no Precifica | Geocodificar no filtroAPP exigiria uma segunda chave do Google e duplicaria o critério de confiança (research R7/R9) |
| Manutenção diária própria no job do Ponto Mais (preenchimento, locais, observações, expurgo) | A D1 precisa valer mesmo com `DATA_RETENTION_JOB_ENABLED=false`, que é o padrão, e o SC-004 não pode depender da janela das 3h da sincronização | Pôr o expurgo só no job geral o deixaria inativo em ambientes sem a flag; pendurar as etapas na sincronização atrasaria tudo quando o ciclo retorna cedo (research R6, R15) |
