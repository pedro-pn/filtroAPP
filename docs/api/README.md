# Contrato da API interna

`openapi.internal.json` é o contrato OpenAPI 3.1 da API interna (`/api/*`, usada pelo
frontend). Ele é **gerado** a partir do código (spec 042): cada rota migrada é declarada com
`defineRoute` (`backend/src/lib/api-contract/registry.js`) e os schemas zod que validam a
entrada são os mesmos que documentam. Não edite o arquivo à mão.

A API pública de integração (v1, `/api/integracoes/v1`) tem contrato próprio em
`specs/015-api-token-playground/contracts/openapi.yaml`. As rotas dela também passam por
`defineRoute`, com `integrationRoute('MÉTODO caminho', operationId)` de
`backend/src/lib/api-contract/domains/integracoes.js`: o contrato interno amarra a rota à
operação do catálogo (`lib/api-credentials/catalog.js`, com escopos e rótulo) e aponta para a
operação do contrato público (`externalContract`). Por isso a v1 não aparece em
`openapi.internal.json`; o teste de contrato confere que cada rota v1 existe no YAML com o
mesmo método e caminho.

**Toda rota da API tem contrato** desde a fase 5b: a lista de rotas sem contrato está vazia e
o teste reprova rota nova sem `defineRoute`.

O inventário percorre o router montado em `/api` (`backend/src/routes/index.js`). As rotas do
RDO são montadas duas vezes, em `/api/rdo/...` e na raiz (`/api/reports`, `/api/projects`...),
e aparecem nos dois caminhos. Em dezembro de 2026 o arquivo tinha 739 operações em 588
caminhos; a v1 soma mais 65 no contrato público.

Ficam fora do contrato as rotas registradas direto em `backend/src/app.js`, antes do router:
`GET /health`, os arquivos estáticos de `/assets`, os arquivos de relatório
(`/relatorios/*`, `/uploads/*`, com login), o certificado público
`/certificados-calibracao/:token`, os anexos públicos por token
(`/api/equipamentos-anexos/:token`, `/api/estoque-anexos/:token`,
`/api/qualidade-anexos/:token`) e a página do QR code do equipamento
(`/api/equipamentos-qr/:token` e seus downloads em `/documentos/...`).

## Comandos (no `backend/`)

| Comando | O que faz |
|---|---|
| `npm run contract:build` | Regera `docs/api/openapi.internal.json` |
| `npm run contract:build -- --check` | Falha se o arquivo estiver desatualizado (o CI confere isso no `npm test`) |
| `npm run contract:allowlist` | Regrava a lista de rotas ainda sem contrato (`backend/src/lib/api-contract/unmigrated-routes.json`) |
| `npm run contract:view` | Abre o contrato no Redoc em `http://127.0.0.1:4010` (outra porta: `CONTRACT_VIEW_PORT`) — **só em desenvolvimento**, não existe em produção. A página carrega o Redoc do CDN jsDelivr, então precisa de internet |

## Como migrar uma rota

```js
import { defineRoute } from '../../lib/api-contract/registry.js';

defineRoute(router, {
  method: 'post', path: '/login', summary: 'Entrar com usuário e senha', tags: ['auth'],
  auth: 'public',                // public | session | publicToken | apiToken
  body: loginSchema,             // params / query também; escrita sem corpo exige noBody: 'motivo'
  responses: { 200: loginResponseSchema },
  errors: [400, 401, 429]
}, loginRateLimit, asyncHandler(async (req, res) => { /* req.body já validado */ }));
```

Os middlewares passados (limites, `requireAuth`) rodam primeiro; a validação entra logo antes
do handler final. Depois de migrar: rode `npm run contract:build`, tire as linhas do domínio de
`unmigrated-routes.json` e baixe `UNMIGRATED_ROUTES_BASELINE` em
`backend/test/internal-api-contract.test.js` — a lista só pode diminuir.

### Onde a entrada é validada (`validateInput`)

| Modo | O contrato | O handler recebe | Quando usar |
|---|---|---|---|
| `replace` (padrão) | valida | o valor validado (com defaults do zod) | rotas novas |
| `check` | valida | o corpo original | rotas antigas que normalizam o corpo à mão depois (ex.: Data Book, destinatários de estatísticas) |
| `handler` | só documenta | o corpo original; o handler valida com o mesmo schema (`validatedBy` diz onde) | domínios migrados sem mudar a ordem das respostas (ex.: 403 de papel antes do 400 de dados) |

Os domínios antigos (RDO na fase 2) usam `rdoRoute('MÉTODO caminho', { ... })` de
`backend/src/lib/api-contract/domains/rdo.js`, que aplica os padrões (`auth: 'session'`,
`validateInput: 'handler'`, parâmetros de caminho a partir do próprio caminho). As fases
seguintes usam o mesmo padrão por domínio: `efetivoRoute` (`domains/efetivo.js`, fase 3,
tag `efetivo`) e `opsRoute` (`domains/operacoes.js`, fases 4 e 5).

### Multipart

`bodyContentType: 'multipart/form-data'` com `bodyFiles: { campo: 'descrição' }` documenta
envios de arquivo. O upload manual de RDO (`manual-upload`, `manual-extract`,
`:id/manual-pdf`) manda o PDF na parte `pdf` e os demais campos como JSON na parte
`payload` (`backend/src/lib/http/multipart-form.js`, sem dependência nova). O envio JSON
antigo, com o PDF em base64, só passa até o limite padrão de 1 MB.

## Formato de erro

Toda resposta de erro da API interna tem `{ error, code, requestId, details? }`:

- `error`: mensagem em texto para mostrar ao usuário (o frontend lê este campo).
- `code`: código estável (ex.: `VALIDATION_ERROR`, `TWO_FACTOR_INVALID`); sem código específico,
  um genérico pelo status (`BAD_REQUEST`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`...).
- `requestId`: o mesmo do cabeçalho `X-Request-Id`, para achar a requisição no log.
- `details`: quando houver, por exemplo os campos inválidos.

Handlers novos usam `sendError(res, status, code, message, details)` de
`backend/src/lib/http/error-response.js`.

## Fases (spec 042)

1. **auth** ✅ (22 rotas)
2. **RDO e relatórios** ✅ (95 rotas, nos caminhos `/api/rdo/...` e na raiz; upload manual em multipart)
3. **Efetivo, workforce e conferência de alocação** ✅
4. **Equipamentos, EPI, estoque, qualidade, romaneio e logística** ✅
5. **Acompanhamento, assinaturas, pesquisas, cadastros, admin, privacidade, operação e notificações** ✅ (5a, 242 rotas) e **integração v1** ✅ (5b, 65 rotas, contrato público em specs/015)
