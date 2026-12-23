---

description: "Tarefas da feature 045 — leitura automática dos tickets de contagem de partículas"
---

# Tasks: Leitura automática dos tickets de contagem de partículas

**Input**: `specs/045-ocr-contagem-particulas/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: obrigatórios para regra de negócio no backend (Princípio V). Testes de UI não são obrigatórios.

**Dados reais**: nenhuma foto, valor, nº de série, Test ID ou nome de projeto real em teste, fixture, doc ou PR. Fotos de
produção só na pasta da avaliação, fora do repositório.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência pendente)
- **[Story]**: US1–US5 da spec

---

## Phase 1: Setup

- [x] T001 Adicionar `OPENAI_OCR_MODEL` (texto opcional; depois da avaliação, padrão e vazio = `gpt-6.2-sol`) e `OPENAI_OCR_REASONING_EFFORT` (enum como `OPENAI_REASONING_EFFORT`, padrão `low`) em `backend/src/config/env.js`, expostos como `openaiOcrModel` e `openaiOcrReasoningEffort`, e documentar em `backend/.env.example` (se existir) e `deploy/PRODUCTION.md` (seção de variáveis da OpenAI)
- [x] T002 [P] Adicionar a categoria `particle-count` (30 por minuto por usuário, mensagem "Muitas leituras de contagem em pouco tempo. Aguarde um minuto.") em `EXPENSIVE_ROUTE_LIMITS` de `backend/src/lib/rate-limit.js`
- [x] T003 [P] Adicionar o script `"openai:avaliar-contagens": "node scripts/avaliar-contagem-particulas.js"` em `backend/package.json`
- [x] T004 [P] Criar `backend/test/fixtures/particle-count/` com tickets inventados em JSON: NAS LCM30 confirmado, NAS com código 99, NAS com contagem lida errada (não confirma), ISO 4406 confirmado, LCM20, ticket sem data/hora, duas leituras repetidas e uma foto "não é ticket"

---

## Phase 2: Foundational (bloqueia todas as histórias)

### Regras compartilhadas

- [x] T005 Criar `shared/modules/particle-count.js` com: tabelas NAS 1638 (classes 00–12, limites por faixa de research.md R3) e ISO 4406 (códigos 0–28, limites por mL); `nasCodeForCount(sizeIndex, count)`, `isoCodeForCount(countPer100ml)`; `normalizeTicket(raw)` (números sem separador, sufixo `e` na contagem/código/rótulo, rótulos de faixa `4-6µ`→`4-6`, data DD/MM/AA ou DD MM AA → `AAAA-MM-DD`, hora `HH:MM`, norma → `NAS1638`/`ISO4406`, nº do teste só dígitos, textos cortados em 80); `checkTicket(ticket)` → `{ confirmed, divergences }` com tolerância de 1% na fronteira; `ticketIdentity(ticket)`; `dedupeTickets(list)`; `selectInitialFinal(entries, { serviceStartDate, reportDate, counterSerial })` → `{ initial, final, standard, orderBasis, warnings, fillable }` (research.md R5); `particleCountFieldValues(selection)` → NAS/ISO inicial/final; `formatParticleClass(value)` (`99`→`>12`, também dentro de ISO); `formatParticleCount(count, estimated)` (milhar pt-BR + `e`)
- [x] T006 [P] Criar `shared/modules/particle-count.d.ts` com os tipos `ParticleTicket`, `ParticleRow`, `ParticleSelection`, `ParticleReading` e as assinaturas de T005
- [x] T007 Criar `backend/test/particle-count-rules.test.js` cobrindo T005 com as fixtures de T004: códigos NAS e ISO conferidos com tickets inventados coerentes, 99 acima da classe 12, divergência quando um dígito muda, tolerância de fronteira, datas com barra e com espaço, LCM20, repetidas, ordem por data/hora, empate por nº do teste, ordem por nº do teste sem data, ordem por resultado sem os dois, uma leitura só, final maior que inicial, normas diferentes (`fillable=false`), data fora do período, serial diferente e `formatParticleClass`

### Leitura com a IA

- [x] T008 Criar `backend/src/lib/particle-counts/instrucoes.js` com `PROMPT_VERSION = 1`, as instruções em pt-BR (formatos LCM30 NAS/ISO e LCM20 de research.md R2; ler tudo como texto bruto; foto sem ticket → `tickets: []`; foto com vários tickets → um item por ticket; não inventar valor ilegível → `null`; visor do contador não é ticket) e o `json_schema` estrito `{ tickets: [{ instrument, serialNumber, testNumber, testId, date, time, standard, result, moisture, rows: [{ size, count, code }] }] }` com campos texto/nulos
- [x] T009 Criar `backend/src/lib/particle-counts/leitura-openai.js`: `lerTicketsDaFoto(bytes, { usuarioId, openai })` chama `responses.create` com `input_image` (data URL JPEG, `detail: "high"`), `env.openaiOcrModel || env.openaiModel`, esforço `env.openaiOcrReasoningEffort`, `store: false`, `safety_identifier` em hash, `text.format` = json_schema; valida a resposta com Zod (máx. 4 tickets, 8 faixas), normaliza com `normalizeTicket` e anexa `checkTicket`; registra só métricas (`evento: 'contagem_lida'`, modelo, ms, tokens, nº de tickets, nº confirmados); reaproveita `traduzirErro` no padrão de `backend/src/lib/anotacoes/adequar.js`, com mensagens de contagem; passa por `reserveOpenAiCall`/`recordOpenAiTokens` de `backend/src/lib/abuse/openai-budget.js`, traduzindo os erros de orçamento para mensagens da contagem
- [x] T010 [P] Criar `backend/scripts/extrair-amostra-contagens.js` (só leitura, para rodar no container com `docker exec -i ... node --input-type=module -`): seleciona serviços flushing/filtragem com contagem e foto (todos ISO, todos com LCM20 conhecido pelo cadastro e NAS de projetos diferentes, `--limite`), lê cada foto com `resolveStoredUploadPath` sem gravar cache e imprime JSONL (`@@JSON` + base64 da foto, tipo do serviço, data do RDO, chave do serviço, valores NAS/ISO digitados); nunca escreve no servidor
- [x] T011 Criar `backend/scripts/avaliar-contagem-particulas.js` (exige `--confirmar`; `--dir`, `--modelo`, `--esforco`, `--limite`, `--concorrencia`): lê as fotos e `gabarito.json` da pasta, chama `lerTicketsDaFoto` com orçamento falso, compara com o gabarito e imprime: fotos ticket/não ticket certas, tickets com todos os campos certos, confirmados, confirmados com erro (lista), inicial/final certos por serviço com `selectInitialFinal`, p50/p90 do tempo e tokens médios; grava `resultado-<data>.json` na própria pasta
- [x] T012 (amostra extraída em 22/12: 90 serviços, 202 fotos, fora do repositório; avaliada uma subamostra de 51 fotos / 21 serviços a pedido do usuário, para baixar o custo) Extrair a amostra de produção (~300 fotos, só leitura) para uma pasta fora do repositório (ex.: o scratchpad da sessão) com T010 pelo acesso SSH de leitura, e montar `gabarito.json`: rodar T011 uma vez, conferir à mão contra a imagem todas as fotos não confirmadas e uma em cada três confirmadas, e corrigir. **Depende de `OPENAI_API_KEY` no `backend/.env` local**
- [x] T013 (feito em 22/12 com a chave local, 3 modelos; metas batidas com `gpt-6.2-sol`/`low` — ver research.md "Resultado da avaliação") Rodar a avaliação e ajustar `instrucoes.js`, modelo, esforço e tolerância até bater SC-001 (≥95% confirmados e certos), SC-002 (≤1% confirmados com erro), SC-003 (inicial/final ≥95%) e SC-004 (p90 ≤ 15 s). Registrar números, modelo e esforço escolhidos em `specs/045-ocr-contagem-particulas/research.md` (seção "Resultado da avaliação", sem dado real). **Gate: sem bater as metas, parar e levar o resultado ao usuário**

### Banco e rotas

- [x] T014 Adicionar `ParticleCountReading` e o enum `ParticleCountReadingOutcome` em `backend/prisma/schema.prisma` (data-model.md), com relação opcional `createdBy User` (`onDelete: SetNull`) e o campo inverso em `User`
- [x] T015 Criar `backend/prisma/migrations/20261222120000_particle_count_readings/migration.sql`: enum, tabela, índice único em `storagePath`, índice em `fileSha256` e em `createdByUserId`, FK, e `CREATE TRIGGER performance_read_revision ... EXECUTE FUNCTION public.bump_performance_read_revision()`; comentário "expand: o código anterior não lê"
- [x] T016 [P] Registrar `ParticleCountReading` como RESERVADO no domínio RDO de `backend/src/lib/api-credentials/data-catalog.js` e na linha 6 de `specs/015-api-token-playground/contracts/data-catalog.md`
- [x] T017 Criar `backend/src/lib/particle-counts/leituras.js`: `lerFoto({ storagePath, refazer, req })` (normaliza o caminho, `authorizeStoredFile`, resolve o arquivo, recusa o que não é imagem, procura por `storagePath`, depois por `fileSha256` e copia a linha, senão chama `lerTicketsDaFoto`, grava `TICKETS`/`NOT_TICKET`, não grava falha; `refazer` apaga a linha do caminho antes), `consultarFotos({ storagePaths, req })` (omite sem acesso) e `apagarLeituraDaFoto(storagePath, client)`; evita duas leituras simultâneas da mesma foto (promessa em andamento por caminho)
- [x] T018 Criar `backend/src/routes/resources/particle-counts.js` com `POST /ler` e `POST /consultar` (contracts/api.md), Zod no corpo, `requireAuth` + papéis internos do RDO, `expensiveRouteLimit('particle-count')` só no `/ler`, `defineRoute` + `rdoRoute` (tag `rdo-contagens-particulas`) e `habilitada` = chave configurada; montar em `mountRdoRoutes` de `backend/src/routes/index.js` como `/contagens-particulas`
- [x] T019 Em `DELETE /file` de `backend/src/routes/resources/uploads.js`, chamar `apagarLeituraDaFoto` na mesma operação
- [x] T020 Criar `backend/test/particle-count-reading.test.js` (OpenAI falsa, banco de teste com sufixo `_test`): leitura gravada e reaproveitada pelo caminho e pelo hash sem nova chamada; `NOT_TICKET` gravado; falha da IA não grava e devolve o código; `refazer` relê; 403 sem acesso à foto; 400 para não imagem; cliente recusado; `/consultar` omite foto sem acesso; `habilitada=false` sem chave; limite de orçamento devolve 429 com mensagem da contagem; exclusão global da foto apaga a leitura; resposta da IA fora do schema vira `FALHA_OPENAI`

**Checkpoint**: regras testadas, leitura medida e aprovada pela avaliação, banco e rotas prontos.

---

## Phase 3: User Story 1 — Enviar as fotos e ter NAS/ISO preenchidos (P1) 🎯 MVP

**Goal**: o colaborador envia as fotos e o formulário preenche NAS/ISO sozinho, sem toggle manual.

**Independent Test**: quickstart.md, seção 4, passos 1–3.

- [x] T021 [P] [US1] Criar `frontend/src/api/particleCounts.ts` com `readParticleCountPhoto(storagePath, refazer?)` e `lookupParticleCountPhotos(storagePaths)` via `apiClient`/`rdoApiPath`, tipos importados de `shared/modules/particle-count.d.ts`
- [x] T022 [US1] Criar `frontend/src/hooks/useParticleCountReadings.ts`: recebe as fotos do grupo do laudo (`getServiceUploadGroup(data, 'Foto do laudo')`, incluindo as `__previouslyAdded`), consulta em lote com React Query, dispara `/ler` para fotos sem leitura quando o modo é automático e o formulário é editável (até 3 ao mesmo tempo), expõe o estado por foto (lendo, lida, não é ticket, não confiável, falhou + mensagem) e `selectInitialFinal` das leituras confirmadas com `reportDate` e o serial do contador selecionado
- [x] T023 [US1] Adicionar ao `UploadField` (`frontend/src/components/ui/UploadField.tsx`) a prop opcional `renderFileStatus?: (file) => ReactNode`, desenhada dentro de `UploadPreviewListItem` sem mudar o comportamento dos outros usos
- [x] T024 [US1] Criar `frontend/src/components/reports/ParticleCountAutomatic.tsx` + `particleCount.css` (só tokens de `variables.css`; grid `minmax(min(100%, 14rem), 1fr)`; `overflow-wrap: anywhere` em valores): cartão no padrão de `StandbyNotice.tsx` com `Alert`, `Badge` e `Button` do DS mostrando Inicial e Final (norma, resultado com `formatParticleClass`, data/hora, nº do teste), intermediárias em linha resumida e contagem de fotos ignoradas; selos por foto com `Badge`/`Spinner` via `renderFileStatus`; quando a seleção é preenchível, aplica `particleCountFieldValues` em `contagemInicialNas`/`contagemFinalNas`/`contagemInicialIso`/`contagemFinalIso` (limpando a norma oposta) e `contagemParticulasModo: 'automatico'` por `onChange`
- [x] T025 [US1] Em `ParticulasBlock` de `frontend/src/components/reports/ServiceFields.tsx`: subir o upload para logo depois do contador, carregar `ParticleCountAutomatic` com `lazy` + `Suspense` (fallback `Skeleton`) e esconder os campos NAS/ISO quando o modo é automático e há inicial/final preenchidas; o componente só carrega com "Sim" marcado
- [x] T026 [P] [US1] Em `frontend/src/utils/reportServicePayload.ts`, gravar `extraData.contagemParticulasModo` (flushing/filtragem, só com contagem "Sim")
- [x] T027 [US1] Definir o modo padrão ao carregar e ao continuar serviço (`frontend/src/pages/collaborator/newReportFormatting.ts`, `frontend/src/utils/ongoingServices.ts` e o carregamento do formulário de revisão em `frontend/src/pages/reportDetailServiceData.ts`): modo gravado vale; sem modo, `manual` se há NAS/ISO digitado e `automatico` se não há
- [x] T028 [US1] Conferir em 375 px e no desktop que cartão, selos e campos não criam scroll horizontal com contagens de 7 dígitos e nomes de teste longos; anexar screenshots ao PR

**Checkpoint**: US1 funciona sozinha; o RDO salvo tem NAS/ISO preenchidos pela leitura.

---

## Phase 4: User Story 2 — Tabela de contagens no RCPU (P1)

**Goal**: o RCPU traz a tabela inicial × final do serviço inteiro.

**Independent Test**: quickstart.md, seção 5.

- [x] T029 [US2] Criar `backend/src/lib/particle-counts/rcpu-summary.js`: `resumoContagensDoServico(tx, serviceHistory)` junta as fotos do laudo de todos os dias (`__uploads__` e `Foto do laudo do contador`), busca as `ParticleCountReading` por `storagePath`, aplica `selectInitialFinal` (início = primeiro dia, data = último RDO) e devolve o snapshot de data-model.md ou `null`; modo = `contagemParticulasModo` do último dia (ausente → regra de T027)
- [x] T030 [US2] Em `syncApprovedRcpReports` de `backend/src/routes/resources/reports.js`, gravar `specialConditions.particleCountSummary` quando o snapshot existe e, nesse caso, sobrescrever `Contagem inicial/final NAS/ISO` de `consolidatedFields` com `particleCountFieldValues` (limpando a norma oposta)
- [x] T031 [US2] Editar `Modelos/definitivos/Modelo - RCPU.docx` (script Node único com adm-zip + xmldom, rodado uma vez, sem commitar o script) clonando o estilo da tabela "CONTAGEM DE PARTÍCULAS" para criar a tabela de contracts/rcpu-template.md logo depois dela; conferir abrindo o DOCX convertido em PDF
- [x] T032 [US2] Em `backend/src/lib/report-rcp.js`: preencher os placeholders de cabeçalho, clonar a linha `{{countsize}}` por faixa, remover a linha de umidade quando vazia, "—" sem final, legenda, `formatParticleClass`/`formatParticleCount`, e remover a tabela inteira sem `particleCountSummary`; aplicar `formatParticleClass` em `startnas`/`endnas`/`startiso`/`endiso`
- [x] T033 [US2] Criar `backend/test/rcpu-particle-count-table.test.js`: DOCX com snapshot tem a tabela, as seis faixas, ">12", "e" e legenda; sem snapshot não tem a tabela nem placeholder sobrando; uma leitura só sai com "—"; e estender `backend/test/rcpu-service-history.test.js` com serviço de dois dias (inicial no 1º, final no 2º), modo manual no último dia (sem snapshot) e foto removida entre os dias
- [x] T034 [P] [US2] Atualizar `Modelos/definitivos/mapa rcpu.txt` com a seção da tabela e os placeholders novos

**Checkpoint**: US1 + US2 entregam o valor principal.

---

## Phase 5: User Story 3 — Corrigir ou preencher à mão (P1)

**Goal**: modo manual sempre possível; leitura errada corrigível pelo cartão.

**Independent Test**: quickstart.md, seção 4, passos 4–5.

- [x] T035 [US3] Em `ParticleCountAutomatic.tsx`: link `Button variant="ghost"` "Preencher manualmente" (muda para `manual`, mantém os valores lidos nos campos) e "Usar leitura automática" (volta e reaplica a seleção); em modo manual, novas leituras não trocam os campos
- [x] T036 [US3] Em `ParticulasBlock`: `Switch` do DS "Preencher manualmente" visível quando não há seleção preenchível, a leitura está desligada (`habilitada=false`) ou falhou; ligado = campos NAS/ISO atuais; leitura não confirmada sugere os valores nos campos com aviso "Confira os valores sugeridos"
- [x] T037 [US3] Selo "Tentar ler de novo" (`Button` `ghost` `size="sm"`) nas fotos com falha, "não confiável" ou "não é ticket", chamando `/ler` com `refazer` só para as duas últimas
- [x] T038 [US3] Mensagens de erro da leitura em pt-BR no cartão (limite, desligada, tempo, conexão) sem bloquear o salvamento do RDO; conferir que salvar com leitura em andamento grava o que já há

---

## Phase 6: User Story 4 — Avisos que pedem conferência (P2)

**Goal**: avisos claros sem bloquear.

- [x] T039 [US4] Exibir no cartão os `warnings` de `selectInitialFinal` como `Alert` de atenção, com textos finais em pt-BR (final maior que inicial, ordem pela contagem/nº do teste, falta a final, data fora do período, serial diferente, normas diferentes, fotos ignoradas)
- [x] T040 [US4] Conferir em `backend/test/particle-count-rules.test.js` que cada aviso sai com o texto exibido e que normas diferentes não preenchem nada (`fillable=false`)

---

## Phase 7: User Story 5 — Revisão pelo coordenador (P3)

**Goal**: quem revisa vê o mesmo cartão sem nova chamada.

- [x] T041 [US5] Usar o mesmo bloco na edição/revisão do RDO (`frontend/src/pages/ReportDetailPage.tsx` via `ServiceFields`): só `/consultar` ao abrir; serviço antigo em modo manual mostra o botão "Ler contagens das fotos", que dispara `/ler` e oferece "Usar leitura automática"
- [x] T042 [US5] Conferir que abrir um RDO salvo, um rascunho e a revisão não chama `/ler` para fotos já lidas (aba de rede) e que a visualização somente leitura mostra o cartão sem ações

---

## Phase 8: Polish & Cross-Cutting

- [x] T043 [P] Aplicar `formatParticleClass` no RDO: `particleAnalysisText` de `backend/src/lib/report-docx.js` e o equivalente em `backend/src/lib/report-pdf.js`, com teste no arquivo de testes existente do DOCX do RDO
- [x] T044 [P] Aplicar `formatParticleClass` em `nas_inicial`/`nas_final`/`iso_*` de `backend/src/lib/databook/servicos.js` e atualizar o `docs/DATABOOK_*.md` correspondente
- [x] T045 [P] Exibir ">12" nos resumos de serviço do frontend que mostram NAS/ISO (`frontend/src/pages/reportDetailServiceData.ts` e telas que usam `Contagem inicial NAS`)
- [x] T046 [P] Criar `frontend/src/utils/rdoParticleCountNovelty.ts` (início = data de implementação, expira 10 dias depois às 23:59:59 -03:00, chave por usuário) e `frontend/src/components/reports/RdoParticleCountNovelty.tsx` no padrão de `RdoDdsNovelty.tsx` + `driverTour.ts`, apontando o envio das fotos e o cartão; mostrar só a quem abre flushing/filtragem com contagem "Sim"
- [x] T047 [P] Nova linha no `LGPD_ROPA.md` (tabela de operações + histórico `ropa_v11`) e menção no `LGPD_COMPLIANCE.md` (OpenAI recebe fotos do laudo de contagem), conforme research.md R11
- [x] T048 [P] Atualizar `README.md`/docs do RDO que descrevem o serviço de flushing/filtragem e o RCPU (`docs/` — localizar com `grep -ril rcpu docs`)
- [x] T049 Rodar `cd frontend && npm run build && npm run performance:check` e conferir que o chunk inicial do formulário do RDO não cresceu além do orçamento
- [ ] T050 Rodar o CI completo localmente (feedback-checagens-pre-pr): shards do backend com bancos novos, `derived-read-cache.integration`, `api-data-catalog-*`, docs-sync com a lista do diff, `architecture-check.mjs` depois do commit
- [ ] T051 Varrer o diff atrás de dados reais vistos na investigação (nºs de série, Test IDs, nomes de missão, valores de contagem copiados) antes do PR
- [ ] T052 Abrir o PR com instruções "rode no servidor": migration, rebuild de backend, worker e frontend, variáveis opcionais `OPENAI_OCR_MODEL`/`OPENAI_OCR_REASONING_EFFORT` com os valores escolhidos em T013

---

## Dependencies & Execution Order

- **Setup (T001–T004)** → **Foundational (T005–T020)**. T012–T013 dependem da chave local e são gate: a UI só começa com as metas batidas.
- **US1 (T021–T028)** depende de T005–T006 e T017–T018.
- **US2 (T029–T034)** depende de T005, T014–T017; independe da UI (testável com leituras gravadas direto no banco).
- **US3 (T035–T038)** depende de US1.
- **US4 (T039–T040)** depende de T005 e T024.
- **US5 (T041–T042)** depende de US1 e US3.
- **Polish**: T043–T048 em paralelo a qualquer momento depois de T005; T049–T052 por último.

## Parallel Opportunities

- Setup: T002, T003, T004 juntos.
- Foundational: T006 com T007; T010 com T008–T009; T016 com T017–T018.
- Depois do gate: US1 (frontend) e US2 (backend/modelo DOCX) em paralelo.
- Polish: T043–T048 juntos.

## Implementation Strategy

1. **Regras + avaliação primeiro** (T001–T013): é o risco principal. Se a leitura não atingir as metas, o resto não vale.
2. **MVP = US1 + US2** (formulário preenchido + tabela no RCPU), já com o modo manual de US3 mínimo (toggle quando não há
   leitura), para nunca deixar o colaborador sem caminho.
3. Depois US3 completo, US4, US5 e o acabamento.
