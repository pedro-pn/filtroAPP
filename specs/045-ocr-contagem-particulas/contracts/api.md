# Contrato da API interna: leitura de contagens (045)

Rotas do RDO (montadas em `/api/rdo` e, por compatibilidade, em `/api`), registradas no catálogo de contratos
(`defineRoute` + `rdoRoute`, tag `rdo-contagens-particulas`). Exigem sessão e papel interno do RDO
(`rdo:manager`, `rdo:coordinator`, `rdo:collaborator`). Cliente nunca acessa. Corpo validado com Zod.

Cada foto é autorizada com `authorizeStoredFile` (o mesmo critério do download). Foto sem acesso → 403 para a foto
inteira da requisição.

## POST /rdo/contagens-particulas/ler

Lê uma foto. Se já existe leitura para o caminho (ou para o mesmo conteúdo), devolve sem chamar a IA.

Corpo:

```json
{ "storagePath": "Missão 0000 - Exemplo/1766400000000-uuid.jpg", "refazer": false }
```

- `storagePath`: string 1–500, caminho como gravado no RDO.
- `refazer`: opcional. `true` apaga a leitura gravada e lê de novo (botão "Tentar ler de novo" numa foto "não confiável"
  ou "não é ticket").

200:

```json
{
  "leitura": {
    "storagePath": "Missão 0000 - Exemplo/1766400000000-uuid.jpg",
    "estado": "TICKETS",
    "tickets": [
      {
        "index": 0, "instrument": "Parker LCM30", "serialNumber": "AA.0XX.00", "testNumber": "101",
        "testId": "TESTE-A", "date": "2026-01-15", "time": "08:30", "standard": "NAS1638", "result": "7",
        "moisture": null,
        "rows": [
          { "size": "4-6", "count": 150000, "countEstimated": false, "code": "--", "codeEstimated": false },
          { "size": "6-14", "count": 30000, "countEstimated": false, "code": "7", "codeEstimated": false },
          { "size": "14-21", "count": 2000, "countEstimated": false, "code": "6", "codeEstimated": false },
          { "size": "21-38", "count": 300, "countEstimated": false, "code": "5", "codeEstimated": false },
          { "size": "38-70", "count": 20, "countEstimated": true, "code": "4", "codeEstimated": true },
          { "size": ">70", "count": 2, "countEstimated": true, "code": "3", "codeEstimated": true }
        ],
        "checks": { "confirmed": true, "divergences": [] }
      }
    ],
    "reaproveitada": false
  }
}
```

(valores inventados)

- `estado`: `TICKETS` ou `NAO_E_TICKET`.
- `reaproveitada`: `true` quando veio do banco, sem chamada.

Erros (corpo `{ "error": "<mensagem pt-BR>", "codigo": "..." }`):

| Status | `codigo` | Quando |
|---|---|---|
| 400 | `INVALIDA` | corpo inválido, arquivo que não é imagem |
| 403 | — | sem acesso à foto |
| 404 | — | arquivo não encontrado |
| 429 | sem `codigo` (limite por minuto, padrão dos limitadores); `ORCAMENTO_DIARIO`, `ORCAMENTO_MENSAL`, `LIMITE_DIARIO` (por usuário) | limites de uso (R10) |
| 503 | `DESABILITADA` | servidor sem chave da OpenAI |
| 502/503/504 | `FALHA_OPENAI`, `CONEXAO`, `TIMEOUT`, `LIMITE_OPENAI`, `CONFIGURACAO`, `INCOMPLETA` | falha da IA; nada é gravado |

## POST /rdo/contagens-particulas/consultar

Devolve as leituras já gravadas, sem chamar a IA. Usado ao abrir um RDO salvo, um rascunho ou a revisão.

Corpo: `{ "storagePaths": ["...", "..."] }` (1–30 itens). Fotos sem acesso são omitidas da resposta.

200: `{ "leituras": [ <mesmo formato de "leitura">, ... ], "habilitada": true }`

- `habilitada`: `false` quando o servidor não tem chave (o formulário mostra só o modo manual e não tenta ler).

## Efeitos em rotas existentes

- `DELETE /rdo/uploads/file`: apaga também a `ParticleCountReading` da foto.
- `GET`/`PUT` de relatórios: sem mudança de formato; `extraData.contagemParticulasModo` é só mais uma chave do serviço.
- API de integração v1 (`rdo-resource-definition`): sem mudança; NAS/ISO continuam com o valor bruto.
