# Research: Localização das batidas na Conferência de alocação

Este documento resolve as dúvidas técnicas da [spec](./spec.md). As evidências vêm de:

- consultas somente leitura à API do Ponto Mais (27/11/2026);
- leitura do código do filtroAPP e do Precifica (`../comercialAPP`) em 30/11/2026.

## R1. Onde a localização está na API do Ponto Mais

**Decision**: pedir colunas a mais no relatório que a sincronização já consulta,
`POST /external_api/v1/reports/time_cards`. As colunas novas são:

- `geolocation`, `original_geolocation`, `accuracy`;
- `original_address`, `edited_address`;
- `software_method`, `source`.

As colunas atuais continuam: `employee_name`, `registration_number`, `date`, `time`,
`time_card_index`, `tag_manager`.

**Rationale**: é a única fonte de coordenada por batida.

- Não existe `GET /time_cards` (retorna 404).
- O webhook "Registro de Ponto" manda só `address`, sem coordenada.
- O relatório já é consultado em toda sincronização (`backend/src/lib/pontomais/client.js`,
  `DEFAULT_COLUMNS.timeCards`). Logo, não há chamada nova nem cota nova.

Formatos observados em produção:

| Campo | Formato |
|-------|---------|
| `geolocation` | `"-26.12345,-48.54321"`; `"0.0,0.0"` sem GPS; `null` em ajuste de ponto |
| `accuracy` | float em metros; `0.0` sem GPS; `null` no WhatsApp |
| `original_address` | endereço completo, Plus Code com localidade (`"QH57+WG Murici - Igarité, Barra - BA, Brazil"`), Plus Code puro (`"585MGFMC+JM"`) ou `""` |

**Alternatives considered**:

- **Webhook**: rejeitado. Não traz coordenada e exigiria um receptor público novo.
- **Cercas virtuais ("pontos de referência") do Ponto Mais**: rejeitado. A API só aceita o ID
  como filtro e não lista as cercas.

## R2. Guardar fora do snapshot de horas e custo

**Decision**: criar a tabela própria `PontoPunchLocation`. Ela é gravada pelo serviço de
sincronização depois da publicação do snapshot, nos dois caminhos: import novo e import
repetido (`skippedDuplicate`).

**Rationale**:

- `normalizePontoMaisSnapshot` calcula `contentHash` sobre `periods.monthly`. Se a localização
  entrasse nesse JSON, toda mudança de GPS geraria `PontoImport` novo, duplicaria dados entre
  imports e tornaria a retenção de 90 dias impraticável.
- Uma tabela separada não toca no custo (`labor-cost.js`), nas pendências nem na deduplicação.
  Isso atende a FR-004.

Falha ao gravar a localização não pode derrubar a sincronização de horas. O erro vai para
`PontoSyncRun.summary.punchLocations`, com `status`, `written` e `errorCode`.

**Alternatives considered**:

- **JSON diário dentro de `PontoPeriodSummary.monthly`**: rejeitado. Altera o hash e duplica
  dados a cada import.
- **Chamada separada só para localização**: rejeitado. Dobra as consultas ao Ponto Mais sem
  ganho.

## R3. Idempotência e janela de gravação

**Decision**: a cada sincronização do período `[start, end]`, numa transação:

1. apagar e recriar as batidas da janela `[max(start, corte), end]`, onde
   `corte = max(2026-11-25, hoje − 90 dias)`;
2. não tocar nas linhas anteriores ao corte, que estão expurgadas ou fora da coleta.

A chave técnica é `(externalEmployeeId, workDate, sequence)`, sendo `sequence` a ordem da
batida no dia.

**Rationale**:

- O relatório devolve todas as batidas da janela (`with_inactives,has_time_cards`).
  Substituir a janela inteira elimina batidas ajustadas ou removidas no Ponto Mais (FR-005).
- O histórico inicial da sincronização (bootstrap desde a admissão) não grava anos de batidas
  sem GPS, nem regrava linhas já expurgadas.

**Alternatives considered**:

- **Upsert por chave natural**: rejeitado. Não remove batidas que deixaram de existir.
- **Gravar todo o histórico**: rejeitado. Não há GPS antes de 25/11/2026, e o que tiver mais
  de 90 dias seria expurgado em seguida.

## R4. Associar a batida ao colaborador

**Decision**: usar a mesma regra de correspondência da normalização, extraída para um helper
compartilhado (`resolveCollaboratorId`, em `backend/src/lib/pontomais/normalize.js`) e usada
pela normalização e pelas batidas:

- **Identificador externo**: matrícula normalizada → `employees` (único), com o nome
  normalizado único como alternativa.
- **Colaborador**: vínculo persistido (`PontoExternalEmployeeLink`) → matrícula → CPF → nome,
  cada um só quando único, como em `normalizePontoMaisSnapshot`.

As entradas são `employees`, `collaborators` e `externalLinks`. Não dependem dos períodos
normalizados, então o preenchimento inicial (R12) funciona sem baixar o relatório de jornadas.

Batidas sem vínculo ficam com `collaboratorId = null`. Quando alguém cria o vínculo
(`linkExternalEmployee`), as batidas existentes daquele identificador externo recebem o
`collaboratorId` na hora.

**Rationale**: `time_cards` não traz `employee_id` (research da 010, item 3). Um helper único
evita duas regras de correspondência que poderiam divergir com o tempo.

**Alternatives considered**:

- **Resolver na leitura via `PontoExternalEmployeeLink`**: rejeitado. A tabela não contém as
  correspondências automáticas por matrícula, CPF ou nome.

## R5. Normalização de cada batida

**Decision**: uma função pura `normalizePunchLocation(row)` em
`backend/src/lib/pontomais/punch-locations.js`, com estas regras:

- **Coordenadas**:
  - `"lat,lng"` vira dois `Float`, validados (lat ±90, lng ±180);
  - `"0.0,0.0"` vira `null`, com `noFix = true`;
  - `null` vira `null`.
- **Origem** (`software_method`):
  - contém "WhatsApp" → `WHATSAPP`;
  - "offline" → `APP_OFFLINE`;
  - "aplicativo" → `APP`;
  - "ajuste" → `ADJUSTMENT`;
  - demais → `OTHER`.
  O texto original é guardado.
- **`accuracy`**: `0` ou ausente vira `null`.
- **Cidade**: extraída do endereço detectado, no padrão "Cidade - UF". Variações em inglês
  ("State of Rio de Janeiro") passam por uma tabela de nomes de estado → UF. Plus Code sem
  localidade resulta em cidade `null`, e a tela mostra "fora de endereço conhecido".
- **Evidência confiável**, decidida na leitura e não na gravação, para os limiares poderem
  mudar: coordenada presente, origem `APP` ou `APP_OFFLINE`, precisão ≤ 1.000 m (ou precisão
  ausente com origem app offline).

**Rationale**: a tela e a regra de estado precisam de cidade e origem estáveis. Os limiares
são premissas ajustáveis da spec.

## R6. Retenção de 90 dias

**Decision**: a etapa `purgePunchLocations` roda na manutenção diária do job do Ponto Mais
(`backend/src/lib/pontomais/job.js`, ver R15). Para batidas com mais de 90 dias, sem
`purgedAt` e cujo colaborador não está em `DataRetentionHold` (kind `COLLABORATOR`):

1. calcula o resumo derivado contra os locais vigentes: cidade, local e projeto dentro dos
   quais caiu, local mais próximo e distância;
2. grava o resumo em `retainedSummary`;
3. zera coordenadas, precisão, endereço detectado e endereço digitado;
4. marca `purgedAt`.

A leitura também esconde a coordenada de qualquer linha com mais de 90 dias, mesmo que o
expurgo atrase (defesa em profundidade).

As linhas derivadas seguem o ciclo do colaborador: `anonymizeCollaborator`
(`backend/src/lib/privacy/collaborator-retention.js`), que já trata o `PontoPeriodSummary`,
passa a apagar as `PontoPunchLocation` do colaborador na mesma transação.

**Rationale**: o job geral de retenção (`startDataRetentionJob`) depende de
`DATA_RETENTION_JOB_ENABLED`, que vem desligado por padrão. A D1 é compromisso da feature, então
o expurgo tem que rodar sempre que a integração estiver ativa. Expurgar no mesmo worker que
coleta garante isso.

**Alternatives considered**:

- **Estender `runDataRetention`**: rejeitado como único mecanismo, pela dependência da flag.
- **Apagar a linha inteira**: rejeitado. A D1 manda manter cidade, obra e distância.

## R7. Locais das obras: modelo e preparação automática

**Decision**: criar a tabela `WorkSiteLocation`, com:

- escopo `PROJECT` ou `SEDE`;
- origem `BUDGET`, `REGISTRATION`, `OBSERVED` ou `MANUAL`;
- situação `SUGGESTED`, `CONFIRMED` ou `DISMISSED`;
- precisão `PRECISE` ou `REGION`;
- centro, raio em metros, rótulo, endereço de referência e confiança do Google;
- `sourceKey` único, autor e data da decisão.

Os eventos ficam em `WorkSiteLocationEvent`.

A preparação (`prepareWorkSiteSuggestions`) roda no ciclo diário do job do Ponto Mais e pelo
botão "Atualizar sugestões":

- **Projetos ativos com proposta `SELECTED` em `CommercialAppProposal`**: um local por item de
  `snapshot.costBreakdown.logisticsDestinations[]` com endereço.
  - Se o destino tem `geo`, usa a coordenada direto.
  - Se não tem, pede a localização ao Precifica (R9).
  - `sourceKey = budget:<proposalCode>:<revision>:<destinationId>`.
- **Projetos ativos sem proposta selecionada**: `Project.location` e cada item de
  `additionalWorkLocations`, localizados pelo Precifica.
  `sourceKey = registration:<projectId>:<hash do texto normalizado>`.
- **Sede**: `sourceKey = sede:precifica:<hash do endereço>`, a partir da resposta do Precifica.

Regras de ciclo de vida:

- Um `sourceKey` existente nunca é recriado, inclusive quando `DISMISSED`. Assim, remover um
  local não o faz voltar.
- Um local `SUGGESTED` cuja origem desapareceu (outra revisão selecionada, texto do cadastro
  alterado) passa a `DISMISSED` com evento `SUPERSEDED`. Um local `CONFIRMED` nunca muda sem
  decisão humana.
- Confiança `regiao` do Google vira `REGION`, com raio de 30 km. `exata` e `parcial` viram
  `PRECISE`, com raio de 2 km; `parcial` traz o aviso "confira".

Proteção da cota (FR-015), porque a cota do Google é compartilhada com os orçamentistas:

- cada execução pede no máximo 25 endereços ao Precifica, priorizando projetos ativos com
  mobilização mais recente;
- endereço não localizado fica em `PontoSyncState.workSitesPreparationWarnings.failedLookups`
  (`{ [hash do texto]: { lastTriedAt, motivo } }`) e só é tentado de novo depois de 7 dias;
- o botão "Atualizar sugestões" respeita as mesmas regras.

**Rationale**:

- O endereço do orçamento já está no banco do filtroAPP (o `costBreakdown` chega pela
  integração, em `comercialAPP/backend/src/comercial/filtro-export.js:95`).
- O `sourceKey` dá idempotência e respeita a D3: só o responsável confirma.

**Alternatives considered**:

- **Coordenadas como colunas em `Project`**: rejeitado. Um projeto pode ter vários destinos e
  frentes (Araxá + Tapira).
- **Geocodificar direto do filtroAPP**: rejeitado. Exigiria outra chave do Google e espalharia
  o envio de endereços. O Precifica já tem chave, cota, cache e o critério de confiança.

## R8. Local observado e conciliação

**Decision**: na manutenção diária (R15), `computeWorkSiteObservations` faz o seguinte.

**Amostra** (últimos 60 dias, dentro da retenção): batidas confiáveis (R5) cuja etiqueta
resolve para o projeto P, usando o resolvedor atual (`buildProjectTagResolver` + aliases), num
dia em que P é confirmado por:

- um RDO do colaborador em P (não excluído); ou
- um dia salvo da conferência com P (`AllocationReviewDay` de tipo PROJECT/TRAVEL incluindo P).

**Agrupamento**: ligação simples com limiar de 10 km. Cada grupo com ≥ 5 batidas em ≥ 2 dias
distintos vira uma observação:

- centro = mediana das latitudes e mediana das longitudes;
- dispersão = p90 das distâncias ao centro.

As observações são regravadas por projeto em `WorkSiteObservation`.

**Conciliação** (`WorkSiteReconciliation`):

- **Quando abre**, avaliado nesta ordem:
  - `NO_SITE`: a obra não tem local ativo;
  - `REFINE_REGION`: o centro observado está dentro do raio de um local `REGION` da obra, e
    nenhum local `PRECISE` da obra está a até 3 km. Na tela aparece como "Refinar local", com
    `USE_OBSERVED` recomendado (substitui o local de cidade);
  - `FAR_FROM_SITE`: o centro observado está a mais de 3 km de todos os locais `PRECISE` e
    fora do raio de todos os locais `REGION` da obra.
  Observação a até 3 km de um local preciso não abre nada.
- **Quando não abre**: se já existe uma resolvida, ou uma aberta, com centro observado a menos
  de 3 km. A aberta tem a amostra atualizada.
- **Decisões**:
  - `USE_OBSERVED`: cria local `OBSERVED` confirmado, com raio = max(2 km, 1,5 × dispersão)
    arredondado a 100 m, e descarta o local comparado;
  - `KEEP_EXISTING`: confirma o local comparado;
  - `KEEP_BOTH`: cria o observado confirmado e confirma o existente;
  - `MANUAL`: grava o local informado.
  A conciliação guarda o centro observado no momento da decisão (FR-022).

**Rationale**:

- No teste real, as frentes da mesma obra ficaram a 31 km (Araxá/Tapira), e a dispersão
  interna, abaixo de 2,5 km. Um limiar de 10 km separa frentes sem fragmentar obras grandes.
- A mediana resiste aos pontos de viagem que escapam da etiqueta.
- Exigir confirmação por RDO ou pela conferência impede que etiqueta errada contamine o local.

**Alternatives considered**:

- **k-means ou DBSCAN**: rejeitados. Pedem parâmetros a mais, e o volume é pequeno (dezenas a
  centenas de batidas por obra).
- **Atualizar o local automaticamente**: rejeitado pela D3.
- **Tratar local de cidade como divergência**: rejeitado. Todo projeto legado tem local só de
  cidade, cujo centro raramente coincide com a planta. Abriria "divergência" em quase todos,
  quando o caso real é de refinamento.

## R9. Integração com o Precifica

**Decision** (no Precifica, repositório `../comercialAPP`):

1. **Coordenada no Geocoding**: `geocodificar()` passa a devolver também
   `geometry.location` (lat/lng) e `geometry.location_type`. Os resultados de `localizar`
   ganham um cache por endereço normalizado, como o cache de distância.
2. **Cálculo de distância**: `GET /api/comercial/distancia` passa a devolver
   `local: { latitude, longitude, placeId, enderecoEncontrado, confianca, locationType }`.
   O campo é aditivo e o frontend antigo o ignora.
3. **Escolha na lista**: `GET /api/comercial/enderecos/localizar?endereco=…&placeId=…` faz
   uma geocodificação, usando o `place_id` quando vier.
4. **Destino do levantamento**: `LogisticsDestination` ganha o campo opcional `geo`:
   `{ latitude, longitude, placeId, enderecoEncontrado, confianca, locationType,
   resolvidoPara, resolvidoEm }`.
   - `normalizeLogisticsDestination` só emite `geo` quando é válido **e**
     `geo.resolvidoPara === address`. Editar o texto do endereço descarta a coordenada sem
     código extra na tela (FR-011).
   - Payloads sem `geo` continuam idênticos, então os goldens não mudam. A regra "NUNCA regere
     um golden" é respeitada.
5. **Rota para o filtroAPP**: `POST /api/integrations/filtroapp/localizacoes`, no router
   existente (`createFiltroExportRouter`), já protegido por `requireFiltroExportToken`.
   - Corpo: até 25 endereços.
   - Resposta: a localização de cada endereço e a da Sede configurada.
   - Usa a mesma cota diária (`GOOGLE_MAPS_MAX_DIA`) e o mesmo cache. Cota esgotada ou falha
     vira item sem coordenada, com `motivo`.

No filtroAPP:

- `locateAddresses()` em `backend/src/lib/projects/commercialapp-client.js` reaproveita
  `commercialAppConnection` e `readLimitedCommercialResponse`, com token e URL já existentes
  (`COMERCIALAPP_SERVICE_TOKEN`, `COMERCIALAPP_API_URL`).
- Não há variável de ambiente nova.

**Rationale**:

- O `estimate.payload` é `passthrough` (`shared/schemas/comercial.js:160`), então o `geo`
  viaja ao filtroAPP pelo contrato atual.
- Guardar a coordenada na origem atende ao pedido do mantenedor de salvar no Precifica.
- A rota cobre orçamentos antigos e projetos legados.

**Alternatives considered**:

- **Só a rota, sem gravar no orçamento**: rejeitado pelo mantenedor (30/11).
- **Guardar o `placeId` e geocodificar depois**: rejeitado. A coordenada já vem na resposta
  que o Precifica recebe hoje.

## R10. Evidência de localização na conferência

**Decision**: uma função pura `locationEvidence()` em
`backend/src/lib/efetivo/allocation-review/location.js`.

- **Entradas**:
  - batidas do dia, já com o resumo derivado quando expurgadas;
  - locais ativos (`SUGGESTED` + `CONFIRMED`);
  - a alocação do dia (`value`: salva ou sugerida);
  - a data de início da coleta (`2026-11-25`).
- **Saída**: `state`, a lista de batidas para exibir, `gpsProjectIds`, `gpsSede`,
  `sharedCandidates`, `travel` (cidade da primeira e da última batida) e
  `unconfirmedSiteUsed`.

As regras de estado e a ordem de precedência são as da FR-026. A região compartilhada é
avaliada ponto a ponto (FR-018): para cada batida confiável, `ownersAt(point, sites)` devolve
o conjunto de donos (projetos e/ou Sede) cujos locais a contêm, medindo a distância a partir do
centro de cada local, com haversine. Daí saem:

- **exclusiva da alocação**: todos os donos pertencem à alocação → Confirma;
- **compartilhada**: entre os donos estão a alocação e outro → Ambíguo;
- **exclusiva de outro**: nenhum dono pertence à alocação → Diverge.

Os locais `REGION` participam da contenção com o raio deles (30 km).

**Desempenho**: a semana tem até ~2.000 batidas × ~50 locais, ou seja, ~100 mil cálculos de
haversine, na ordem de milissegundos. O teste de desempenho exige que a avaliação da semana
leve menos de 200 ms (meta do plano).

O read-model só carrega batidas e locais com `includeLocation: true`. Só as rotas
`GET /semanas/:weekStart` e `GET /meses/:yearMonth` passam essa opção, e o router inteiro já
exige `requireAllocationReviewer` (FR-008).

Quem **não** passa `includeLocation`, e por isso nunca vê nem processa localização (FR-009):

- a exportação pela API (`api-credentials/allocation-review.js`);
- o relatório mensal (`allocation-monthly-report.js`);
- o motor de custo.

A localização é anexada **depois** de `suggestDay` e de `sourceFingerprint`, num campo
próprio do dia (`location`). Não entra em `input`, `summary`, `pending` nem `canConfirm`
(D2/FR-029).

**Rationale**:

- Isolar a avaliação numa função pura permite testar a matriz de estados.
- O carregamento condicional mantém o custo zero para quem não usa o dado.

**Alternatives considered**:

- **Calcular o estado no job e gravar por dia**: rejeitado. Mudar um local exigiria
  recalcular tudo, e a decisão salva da conferência muda a alocação de referência a qualquer
  momento.

## R11. Interface

**Decision**:

- **Painel do dia**: `SourceLine` nova "Localização", com uma lista de batidas (tipo, hora,
  cidade, origem, distância, avisos, link de mapa) e um `Badge` "GPS aqui" nas opções de
  escolha.
- **Grade**:
  - um 4º ponto em `SourceDots`, com a fonte `location`;
  - um filtro "GPS diverge" como 4ª opção de `SHOW_OPTIONS`;
  - o filtro persiste em `?mostrar=gps`, reaproveitando `parseShowFilter`.
- **Visão do mês**: mesmo indicador, a partir de `day.locationState`.
- **Efetivo › Administração › Conferência** (`?adminTab=conferencia`): card "Locais das
  obras", com lista por projeto e filtro "Conciliação pendente" (`?locais=pendentes`).
  - Modal de ajuste com react-hook-form + Zod. Aceita coordenada `lat, lng` ou link do Google
    Maps (`@lat,lng` ou `q=lat,lng`) e o raio em km.
  - Modal de conciliação com as quatro decisões.
- **Link de mapa**: `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`, em nova aba
  com `rel="noopener noreferrer"`.
- **Novidade**: `utils/allocationReviewLocationNovelty.ts`, no padrão de
  `allocationReviewNovelty.ts`, com data-limite de 10 dias após a implantação.

**Rationale**: segue as telas da 037 e o Princípio VI (kit, tokens, campo inválido,
persistência em URL, novidade de 10 dias).

## R12. Preenchimento inicial

**Decision**: dois caminhos, que compartilham a mesma função
`backfillPunchLocations({ db, client, from, to, apply })` em
`backend/src/lib/pontomais/punch-locations.js`.

- **Automático (FR-006)**: na manutenção diária (R15), se `PontoSyncState.punchLocationsBackfilledAt`
  estiver nulo, roda `backfillPunchLocations` de 2026-11-25 até hoje, em janelas de até
  31 dias, usando só `listEmployees` + `listTimeCards`. Ao terminar, marca a data. Uma falha
  deixa o campo nulo, e a próxima manutenção tenta de novo.
- **Contingência**: o script `backend/scripts/pontomais-punch-locations-backfill.mjs
  --from 2026-11-25 [--to AAAA-MM-DD] [--apply]`, com dry-run por padrão. É executado pelo
  operador ("rode no servidor") quando for preciso repetir.

Nos dois casos: idempotente, sem criar `PontoImport`, respeitando o corte de 90 dias (R3).

**Rationale**: a FR-006 exige que o preenchimento aconteça sem intervenção do operador. O
script atende ao Princípio IV (backfill idempotente com dry-run) como contingência.

## R13. Testes

**Decision**:

- **Backend do filtroAPP** (`node --test`, em `backend/test`):
  - normalização das batidas;
  - substituição idempotente e janela de corte;
  - expurgo com exceção de retenção;
  - preparação de locais (idempotência por `sourceKey` e substituição);
  - agrupamento e conciliação;
  - matriz de estados de `locationEvidence`;
  - invariância D2: semana idêntica com e sem localização, fora o campo `location`;
  - ausência de localização na exportação da API e no relatório mensal;
  - rotas protegidas pelo papel;
  - **proteção de acesso**: um teste falha se algum módulo fora de uma lista permitida
    consultar `pontoPunchLocation` (protege a FR-009 contra exportações CSV/XLSX futuras);
  - **catálogo de dados da API** com as 5 tabelas novas classificadas (R16);
  - **desempenho** da avaliação de uma semana sintética (~2.000 batidas, ~50 locais) abaixo
    de 200 ms;
  - **anonimização** do colaborador apagando as batidas.
- **Frontend do filtroAPP** (`frontend/test/*.test.mjs`): leitura de link e coordenada, filtro
  `gps` e rótulos de estado.
- **E2E**: `playwright.allocation-review.config.ts`, cobrindo painel com Localização, filtro e
  modal de local.
- **Precifica**:
  - backend: geocodificação com coordenada, rota `localizacoes` com token, cota e cache;
  - `shared/comercial`: `normalizeLogisticsDestination` preserva e descarta `geo`;
  - goldens inalterados.

## R14. Implantação

**Decision**: a ordem é:

1. **Precifica**: rota, `geo` e tela. Sem migração de banco, porque o `geo` vive no payload
   JSON do levantamento.
2. **filtroAPP**: migração Prisma e rebuild de backend + worker + frontend. O preenchimento
   inicial roda sozinho na primeira manutenção diária (R12).

Todos os comandos vão para o operador como "rode no servidor" (Princípio I). Nenhuma variável
de ambiente nova.

## R15. Manutenção diária no job do Ponto Mais

**Decision**: `runCycle` (`backend/src/lib/pontomais/job.js`) ganha uma etapa
`runDailyMaintenance`, executada **depois** da etapa de sincronização, qualquer que seja o
resultado dela (`NOT_DUE`, bootstrap, sucesso ou falha). Só não roda quando o ciclo não
conseguiu o lock. Cada passo é controlado pela própria data em `PontoSyncState`, roda no máximo
uma vez por dia (fuso de São Paulo) e tem falha isolada, registrada sem interromper os
seguintes. A ordem é:

1. preenchimento inicial, enquanto `punchLocationsBackfilledAt` estiver nulo (R12);
2. preparação de locais (`workSitesPreparedAt`, R7);
3. observações e conciliações (`workSiteObservationsAt`, R8);
4. expurgo de 90 dias (`lastPunchPurgeDate`, R6), por último, para o resumo derivado usar os
   locais já atualizados.

**Rationale**: hoje `runCycle` retorna cedo em vários caminhos (fora do horário, bootstrap).
Pendurar as etapas novas nesses caminhos atrasaria o SC-004 ("até o fim do primeiro dia") e
o expurgo. Datas próprias desacoplam a manutenção da janela das 3h da sincronização.

## R16. Catálogo de dados da API de integrações

**Decision**: classificar as 5 tabelas novas no domínio `time-attendance` de
`backend/src/lib/api-credentials/data-catalog.js`:

- `PontoPunchLocation` como `PROHIBITED`: localização de pessoa, que nunca pode ser exposta
  por token (FR-009);
- `WorkSiteLocation`, `WorkSiteLocationEvent`, `WorkSiteObservation` e
  `WorkSiteReconciliation` como `RESERVED`.

Também atualizar:

- a contagem de 192 para 197 em `backend/test/api-data-catalog-coverage.test.js` e
  `backend/test/api-data-catalog-contract.test.js`;
- a linha 3 ("Ponto e presença") e a contagem em
  `specs/015-api-token-playground/contracts/data-catalog.md`;
- `DATA_CATALOG_VERSION`.

**Rationale**: o teste de cobertura exige que toda tabela do schema esteja classificada
exatamente uma vez. Sem isso o CI quebra. A classificação é também a garantia formal de que
nenhum endpoint de integração exporá esses dados.

## R17. Ambiente de trabalho nos dois repositórios

**Decision**:

- **Precifica**: o trabalho acontece num worktree próprio,
  `git worktree add ../comercialAPP-043 -b feat/043-localizacao-obra origin/main` (seguido de
  `git -C ../comercialAPP-043 branch --unset-upstream`). Assim o checkout atual de
  `../comercialAPP`, que pode estar em uso por outra sessão, não é tocado.
- **Migração do filtroAPP**: gerada sem banco, com
  `npx prisma migrate diff --from-schema-datamodel <schema de origin/main> --to-schema-datamodel prisma/schema.prisma --script`.
  O schema de `origin/main` vai para um arquivo temporário fora do repositório (scratchpad).

**Rationale**:

- O banco local roda dentro da rede do Docker (host `postgres`), inacessível daqui, e a regra
  do mantenedor proíbe comandos Docker.
- O `migrate diff` entre os dois schemas produz o mesmo SQL que o `migrate dev --create-only`,
  sem precisar de banco nem de shadow database.
