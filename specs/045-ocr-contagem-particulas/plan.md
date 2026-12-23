# Implementation Plan: Leitura automática dos tickets de contagem de partículas

**Branch**: `feat/ocr-contagem-particulas` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/045-ocr-contagem-particulas/spec.md`

## Summary

Ao enviar as fotos do laudo no serviço de flushing ou filtragem do RDO, o app lê cada ticket com a OpenAI (imagem +
saída JSON estrita), grava a leitura numa tabela própria (`ParticleCountReading`, uma linha por foto) e confere cada
ticket sem IA, recalculando os códigos NAS 1638/ISO 4406 a partir das contagens. Uma regra compartilhada entre formulário e
servidor escolhe a contagem inicial e a final (data/hora, nº do teste, resultado) e gera os avisos. O formulário preenche
NAS/ISO sozinho e esconde o toggle manual. O cartão do resultado oferece "Preencher manualmente". Na aprovação, o RCPU
grava um snapshot de inicial × final de todos os dias do serviço, e o modelo DOCX ganha a tabela de faixas. A classe 99
passa a ser exibida como ">12". Detalhes das decisões em [research.md](./research.md).

## Technical Context

**Language/Version**: Node.js 22 (backend, ESM), TypeScript + React 18 (frontend), JS compartilhado em `shared/modules`

**Primary Dependencies**: Express, Prisma 7 + PostgreSQL, Zod, SDK `openai` (Responses API), sharp (já usado), adm-zip +
@xmldom (DOCX); React Query, componentes `components/ui/ds`, driver.js (tutorial)

**Storage**: PostgreSQL. Tabela nova `ParticleCountReading`; chave nova `contagemParticulasModo` no `extraData` do
serviço; snapshot `particleCountSummary` no `specialConditions` do RCPU

**Testing**: `node --test` em `backend/test` (regras, rotas com OpenAI falsa, RCPU/DOCX); avaliação com a API real por
script manual (`npm run openai:avaliar-contagens`); build e `performance:check` do frontend

**Target Platform**: VPS Linux (Docker), navegador mobile em campo

**Project Type**: aplicação web (backend + frontend + módulos compartilhados)

**Performance Goals**: resultado de uma foto em até 15 s (p90); formulário do RDO sem crescer no carregamento inicial

**Constraints**: limites de uso de IA existentes (diário, mensal, por usuário); falha da IA nunca bloqueia envio de foto nem
salvamento; sem dado real no repositório

**Scale/Scope**: ~10–30 fotos de contagem por dia; 2 serviços (flushing, filtragem); 1 relatório derivado (RCPU)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Situação |
|---|---|
| I. Servidor | Migration, deploy e extração de amostra vão como comandos "rode no servidor". A extração usa o acesso SSH de leitura já liberado pelo usuário. ✅ |
| II. pt-BR e mobile-first | Cartão, selos e mensagens em pt-BR; inicial/final empilham em telas estreitas; números grandes quebram sem scroll horizontal. ✅ |
| III. Zod nas duas pontas | Rotas novas com Zod; o JSON devolvido pela IA também passa por Zod antes de ser gravado. Os campos NAS/ISO do formulário do RDO não usam react-hook-form hoje (formulário legado); o bloco segue o padrão existente sem campo obrigatório novo. ✅ (sem regressão; justificativa no Complexity Tracking) |
| IV. Prisma | Migration nova com tabela, enum e trigger `performance_read_revision`. Sem backfill (não há leitura retroativa). ✅ |
| V. Testes | Regras (códigos, conferência, ordem, avisos, ">12"), rotas (cache, acesso, limites, falhas) e RCPU (snapshot, DOCX) em `backend/test`. ✅ |
| VI. Visual | `Alert`/`Button`/`Badge`/`Spinner`/`Switch` do DS; referência `StandbyNotice.tsx`; aviso de novidade + tutorial de 10 dias no padrão de `RdoDdsNovelty.tsx`; sem dropdown novo, sem drag and drop novo, sem navegação interna. ✅ |

**Evidência visual exigida**:

| Surface | Existing reference audited | Shared component/classes | Field/dropdown states covered | Reorder drag/drop pattern | Navigation persistence | Novelty/tutorial plan | Mobile/desktop overflow evidence |
|---------|----------------------------|--------------------------|-------------------------------|---------------------------|------------------------|------------------------|----------------------------------|
| Bloco de contagem no serviço | `ParticulasBlock` (`ServiceFields.tsx`), `rdo-reading-group`, `fg-r2` | `field-group`, `UploadField`, `Switch` | Campos NAS/ISO herdados (default/focus/disabled); sem obrigatório novo | N/A | N/A (bloco de formulário) | Novidade + tutorial de 10 dias apontando o envio e o cartão | Screenshot 375 px e desktop no PR |
| Selo de estado por foto | `UploadPreviewListItem` (`UploadField.tsx`) | `Badge`, `Spinner`, `Button` `ghost` | lendo / lida / não é ticket / não confiável / falhou | Ordem das fotos inalterada (padrão do `UploadField`) | N/A | Coberto pelo tutorial | Selo dentro da miniatura |
| Cartão do resultado | `StandbyNotice.tsx` + `standby.css` | `Alert`, `Button`, `Badge`; CSS novo só com tokens de `variables.css` | N/A | N/A | N/A | Alvo do tutorial | Valores com `overflow-wrap:anywhere`, grid `minmax(min(100%, …), 1fr)` |
| Tabela no RCPU | Quadro "CONTAGEM DE PARTÍCULAS" do `Modelo - RCPU.docx` | Estilos do próprio modelo | N/A | N/A | N/A | N/A | Largura útil A4, conferida no PDF |

Gate: **aprovado**.

## Project Structure

### Documentation (this feature)

```text
specs/045-ocr-contagem-particulas/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api.md
│   └── rcpu-template.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
shared/modules/
├── particle-count.js           # tabelas NAS/ISO, normalização, conferência, repetidas, inicial/final, avisos, ">12"
└── particle-count.d.ts

backend/
├── prisma/schema.prisma                                    # ParticleCountReading + enum
├── prisma/migrations/2026122xxxxxxx_particle_count_readings/migration.sql
├── src/config/env.js                                       # OPENAI_OCR_MODEL, OPENAI_OCR_REASONING_EFFORT (opcionais)
├── src/lib/particle-counts/
│   ├── instrucoes.js            # instruções e json_schema da leitura (versão)
│   ├── leitura-openai.js        # chamada à OpenAI, Zod da resposta, métricas, tradução de erros
│   ├── leituras.js              # ler/consultar com banco, hash, limites e autorização por foto
│   └── rcpu-summary.js          # escolha de inicial/final a partir do histórico do serviço (snapshot)
├── src/routes/resources/particle-counts.js                 # POST /ler, POST /consultar
├── src/routes/index.js                                     # monta /contagens-particulas no router do RDO
├── src/routes/resources/uploads.js                         # exclusão global apaga a leitura
├── src/routes/resources/reports.js                         # syncApprovedRcpReports grava particleCountSummary
├── src/lib/report-rcp.js                                   # tabela do modelo + ">12"
├── src/lib/report-docx.js, src/lib/report-pdf.js           # ">12" no RDO
├── src/lib/databook/servicos.js                            # ">12" no Data Book
├── src/lib/rate-limit.js                                   # categoria 'particle-count'
├── src/lib/api-credentials/data-catalog.js                 # modelo RESERVADO
├── scripts/avaliar-contagem-particulas.js                  # avaliação com a API real (--confirmar)
├── scripts/extrair-amostra-contagens.js                    # extração só leitura (roda no container)
├── package.json                                            # npm run openai:avaliar-contagens
└── test/
    ├── particle-count-rules.test.js
    ├── particle-count-reading.test.js
    ├── rcpu-particle-count-table.test.js
    └── fixtures/particle-count/                            # tickets inventados (JSON) e imagem sintética

frontend/src/
├── api/particleCounts.ts
├── hooks/useParticleCountReadings.ts
├── components/reports/
│   ├── ParticleCountAutomatic.tsx   # chunk sob demanda: cartão + estado das fotos + modos
│   ├── particleCount.css
│   └── RdoParticleCountNovelty.tsx  # aviso + tutorial (10 dias)
├── components/reports/ServiceFields.tsx                   # ParticulasBlock usa o chunk acima
├── components/ui/UploadField.tsx                           # prop opcional de selo por foto
├── utils/reportServicePayload.ts                           # contagemParticulasModo no extraData
├── utils/ongoingServices.ts / pages/collaborator/newReportFormatting.ts  # modo padrão ao carregar/continuar
└── utils/rdoParticleCountNovelty.ts

Modelos/definitivos/Modelo - RCPU.docx, Modelos/definitivos/mapa rcpu.txt
LGPD_ROPA.md, LGPD_COMPLIANCE.md, specs/015-api-token-playground/contracts/data-catalog.md
```

**Structure Decision**: aplicação web existente. Regra de negócio única em `shared/modules/particle-count.js` (como
`rdo-safety-refusal.js`), integração com a IA em `backend/src/lib/particle-counts/` (como `lib/anotacoes/`), e a parte nova
do formulário num chunk sob demanda.

## Fases de entrega

1. **Regras + avaliação** (sem UI): módulo compartilhado com testes; chamada à OpenAI; scripts de extração e avaliação.
   Rodar a avaliação com a chave local e ajustar instruções, modelo e tolerância de fronteira até bater as metas
   SC-001 a SC-004. **Sem bater as metas, não segue para a UI**: o resultado volta ao usuário.
2. **Backend**: migration, rotas, exclusão de foto, snapshot do RCPU, tabela no modelo, ">12" nos documentos, catálogo e
   LGPD.
3. **Frontend**: hook, cartão, selos, modos, payload, novidade/tutorial; build e `performance:check`.
4. **PR**: CI local completo, docs-sync, screenshots 375 px/desktop, instruções de deploy (migration + rebuild de backend,
   worker e frontend, variáveis opcionais).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Bloco de contagem sem react-hook-form | O formulário de serviços do RDO inteiro é legado (estado próprio + validação própria); o bloco só ganha estado de leitura e um modo | Migrar o formulário do RDO para react-hook-form é outra feature, com risco alto em tela de campo |
