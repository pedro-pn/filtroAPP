# Quickstart: validar a localização na Conferência de alocação

Este é o roteiro de validação ponta a ponta. Os contratos estão em [contracts/](./contracts/)
e o modelo em [data-model.md](./data-model.md).

## Pré-requisitos

- **Precifica local**, a partir do worktree `../comercialAPP-043` (branch
  `feat/043-localizacao-obra`, research R17), rodando com `GOOGLE_MAPS_MODE=fake`. O modo fake
  passa a devolver coordenadas determinísticas e fictícias por endereço, para os testes não
  dependerem do Google. Precisa também de `FILTROAPP_API_TOKEN` definido.
- **filtroAPP local**:
  - `COMERCIALAPP_API_URL` apontando para o Precifica local (`http://localhost:<porta>/`);
  - `COMERCIALAPP_SERVICE_TOKEN` igual ao `FILTROAPP_API_TOKEN` do Precifica;
  - `PONTOMAIS_API_TOKEN` só para o cenário 1b, que usa dados reais e é somente leitura.
- **Usuários**: um com o papel `efetivo:allocation-review`, um administrador e um usuário do
  Efetivo sem o papel.
- **Dados de teste**: fictícios. O Precifica tem `check:privacy`, e nenhum endereço ou
  coordenada real de colaborador entra em teste, fixture ou documento.

## Verificações automáticas

```bash
# filtroAPP
cd backend && npm test
cd ../frontend && npm test && npm run build      # build = tsc -b + vite (não usar tsc --noEmit solto)
cd ../frontend && npx playwright test -c playwright.allocation-review.config.ts

# Precifica
cd ../../comercialAPP-043 && npm run build --workspace @comercialapp/rules \
  && npm run test --workspace @comercialapp/rules \
  && npm run check --workspace @comercialapp/backend \
  && npm run test --workspace @comercialapp/frontend
```

Resultado esperado: tudo verde. O teste de goldens do Precifica precisa passar **sem**
regerar nenhum golden.

## Cenários

### 1. Coleta das batidas (US1, FR-001..FR-006)

**1a. Com dados simulados**:

1. Rode uma sincronização com o cliente do Ponto Mais simulado. A amostra deve trazer batidas
   pelo app, app offline, WhatsApp, ajuste de ponto e uma batida `0.0,0.0` com endereço
   digitado.
2. Confira em `PontoPunchLocation`:
   - origem, `noFix`, cidade e coordenadas corretas;
   - `PontoImport`/`contentHash` idêntico ao de uma sincronização sem as colunas novas.
3. Rode a mesma sincronização de novo, com uma batida removida. A linha some, nada é
   duplicado e o import continua marcado como repetido.
4. Com `punchLocationsBackfilledAt` nulo, rode um ciclo do job com o cliente simulado. A
   manutenção diária preenche as batidas desde 2026-11-25 em janelas de até 31 dias, sem
   criar `PontoImport`, e marca a data. Um segundo ciclo no mesmo dia não repete o
   preenchimento, a preparação de locais, as observações nem o expurgo.

**1b. Com dados reais, somente leitura**: rode o backfill em dry-run.

```bash
cd backend && node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25
```

O script informa quantas batidas gravaria, por origem, e não grava nada.

### 2. Painel do dia (US1)

1. Na conferência, abra um dia com batidas.
2. A fonte **Localização** lista as batidas em ordem, com hora, tipo, cidade, origem, avisos e
   link de mapa.
3. Num dia anterior a 25/11/2026 aparece "Localização não disponível para este dia".
4. Com o usuário sem o papel: a rota `GET /efetivo/conferencia-alocacao/semanas/...` responde
   403, e nenhuma outra resposta do app contém campos de localização.

### 3. Invariância D2 (FR-029)

Compare a mesma semana antes e depois de existirem batidas e locais. Fora `location` e
`locationState`, as respostas de semana e mês são idênticas. A exportação
`allocation-review` da API e o relatório mensal também ficam idênticos (teste automatizado).

### 4. Locais das obras (US3)

1. No Precifica local, finalize uma proposta com dois destinos, um com `geo` e outro só com
   texto, e envie ao filtroAPP pelo fluxo atual.
2. Em **Efetivo › Conferência**, visão **Locais** (`?visao=locais`), clique em "Atualizar
   sugestões". O projeto mostra dois locais `SUGGESTED` de origem Orçamento. O segundo foi
   localizado pela rota `localizacoes`.
3. Um projeto legado com local "Cidade - UF" recebe um local de região (30 km).
4. Confirme um local e ajuste outro colando um link do Google Maps. Uma coordenada inválida
   marca o campo em vermelho, com a mensagem de erro.
5. Pare o Precifica e clique em "Atualizar sugestões". Aparece o aviso de indisponibilidade e
   nenhum local é apagado.

### 5. Estados e filtro (US2)

Com locais confirmados para três obras distantes, a Sede e uma obra local sobreposta à Sede,
verifique os estados:

- Confirma;
- Diverge, com indicador na célula e selo "GPS aqui" na opção certa;
- Ambíguo, na região da Sede;
- Inconclusivo, para viagem e obra sem local;
- Sem GPS, quando só há WhatsApp.

Ative "GPS diverge" (`?mostrar=gps`), atualize a página e confira que o filtro persiste.

### 6. Conciliação (US4)

1. Prepare uma obra com local de orçamento a ~40 km das batidas etiquetadas e confirmadas por
   RDO, com pelo menos 5 batidas em 2 dias.
2. Rode o cálculo de observações. Aparece "Conciliação pendente" na lista e no contador.
3. Teste as quatro decisões:
   - "usar o observado" descarta o orçamento;
   - "manter os dois" deixa dois locais confirmados;
   - "manter o existente" confirma o do orçamento;
   - "ajustar manualmente" grava o local informado.
4. Recalcule sem mover as batidas. Nenhuma conciliação nova é aberta.
5. Num projeto legado só com local de cidade (30 km), com batidas confirmadas a ~6 km do
   centro da cidade, rode o cálculo. Aparece "Refinar local", e não divergência, com
   "usar o observado" recomendado.

### 7. Precifica (US5)

1. Escolha um endereço na lista de sugestões. O destino passa a mostrar "Localizado em…", com
   a confiança e o link de mapa.
2. Calcule a distância de um endereço digitado. O `geo` é gravado.
3. Altere o texto do endereço. O local encontrado some até um novo cálculo.
4. Abra uma proposta finalizada antes da mudança. O conteúdo está idêntico.

### 8. Retenção (FR-007)

Com dados de teste de 91 dias atrás:

1. Rode o ciclo do job. Coordenadas, endereço detectado e endereço digitado ficam nulos.
   `city` e `retainedSummary` ficam preenchidos, e o painel mostra cidade e local sem link de
   mapa.
2. Coloque o colaborador em `DataRetentionHold` e repita: nada é expurgado.

## Implantação (operador — rode no servidor)

Os comandos de servidor não são executados pelo agente (Princípio I). A ordem é:

1. **Precifica**: publicar a versão com a rota `localizacoes`, o `geo` e a tela. Não há
   migração de banco.
2. **filtroAPP**:
   - aplicar a migração `*_punch_locations_work_sites`;
   - fazer o rebuild de backend, worker e frontend.
   Os comandos exatos vão no PR, no formato de `deploy/PRODUCTION.md`.
3. **Preenchimento inicial**: é automático na primeira manutenção diária do worker (FR-006).
   Conferir no `PontoSyncState` que `punchLocationsBackfilledAt` foi preenchido. Só em caso de
   falha persistente o operador roda a contingência no servidor, primeiro em dry-run e depois
   com `--apply`:
   `node scripts/pontomais-punch-locations-backfill.mjs --from 2026-11-25`.
4. **Sugestões de locais**: na primeira manutenção diária, ou pelo botão "Atualizar
   sugestões", conferir que os projetos ativos receberam locais sugeridos (SC-004). Com mais de
   25 endereços pendentes, a preparação completa nos dias seguintes (proteção de cota).
5. **Calibração**, depois de cerca de 2 semanas: rodar no servidor o relatório somente
   leitura `node scripts/allocation-review-location-calibration.mjs --from <data> --to <data>`
   e usar os números para revisar os limiares e medir SC-001 e SC-002.
