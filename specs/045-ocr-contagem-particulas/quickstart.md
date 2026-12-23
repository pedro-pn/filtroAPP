# Quickstart: validar a leitura de contagens (045)

## Pré-requisitos

- Banco local com as migrations aplicadas (`cd backend && npx prisma migrate deploy` no banco de desenvolvimento).
- `OPENAI_API_KEY` no `backend/.env` local para os passos com a IA real. Sem a chave, a leitura fica desligada e o
  formulário mostra só o modo manual (passo 5 continua válido).
- Fotos de teste: tickets **inventados** (fixtures dos testes) para os testes automáticos; fotos reais só na pasta da
  avaliação, fora do repositório.

## 1. Regras sem IA

```bash
cd backend && node --test test/particle-count-rules.test.js
```

Esperado: códigos NAS 1638 e ISO 4406 recalculados, conferência, repetidas, ordem de inicial/final, avisos e ">12".

## 2. Leitura com IA falsa, RCPU e rotas

```bash
cd backend && node --test test/particle-count-reading.test.js test/rcpu-particle-count-table.test.js test/rcpu-service-history.test.js
```

Esperado: foto lida uma vez (caminho e hash), "não é ticket" gravado, falha não gravada, 403 sem acesso, limite de uso,
snapshot no RCPU com dias diferentes, tabela no DOCX no modo automático e ausente no manual.

## 3. Avaliação com a OpenAI real (custo pequeno)

```bash
# amostra extraída de produção, só leitura, para uma pasta fora do repositório
cd backend && npm run openai:avaliar-contagens -- --dir /caminho/da/amostra --confirmar
npm run openai:avaliar-contagens -- --dir /caminho/da/amostra --confirmar --modelo <outro> --esforco medium
```

Esperado (spec SC-001 a SC-004): ≥95% tickets confirmados e certos, ≤1% confirmados com erro, inicial/final certos em
≥95% dos serviços, p90 ≤ 15 s. O relatório lista as fotos com erro para inspeção.

## 4. Formulário (app local)

1. Novo RDO → serviço de Flushing → "Houve contagem de partículas? Sim" → contador.
2. Enviar duas fotos de ticket. Cada foto mostra "Lendo…" e depois "Lida".
3. Cartão: "Inicial" e "Final" com norma, resultado, data/hora e nº do teste. Sem toggle manual.
4. "Preencher manualmente": campos com os valores lidos; trocar um valor e salvar. Reabrir: modo manual mantido.
5. Enviar foto de um filtro num serviço novo: "Não é ticket", toggle manual visível.
6. Celular (375 px): cartão e campos sem scroll horizontal.

## 5. RCPU

1. Finalizar o serviço e aprovar o RDO.
2. Abrir o RCPU: tabela "Resultado das contagens de partículas" entre o quadro de contagem e as fotos; ">12" onde o
   ticket diz 99.
3. Repetir com o serviço em modo manual: RCPU igual ao de hoje.

## 6. Checagens de PR

```bash
node scripts/check-docs-sync.mjs --files "<arquivos do diff>" --body ""
cd frontend && npm run build && npm run performance:check
```

Conferir o trigger `performance_read_revision` na migration e o catálogo de dados (RESERVADO).
