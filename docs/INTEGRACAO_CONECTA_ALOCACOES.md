# Alocações e status de conferência — FiltroAPP → Conecta

## Alteração do contrato em 18/11/2026

A resposta passa a usar `schemaVersion: "2.0"`. O mesmo endpoint, token e escopo
agora disponibilizam alocações conferidas, ajustes salvos e sugestões automáticas,
mesmo quando ninguém abriu ou salvou a semana na conferência. O Conecta consulta
esta API; não há envio de webhook pelo FiltroAPP.

O novo campo obrigatório `confirmationStatus` distingue `CONFIRMED` de `PENDING`.
O Conecta deve importar os dois e mostrar **Aguardando confirmação** em cada dia
`PENDING`, mesmo quando todas as fontes automáticas concordam. A confirmação
continua sendo feita no FiltroAPP, por colaborador/semana, e vale para os dias
persistidos daquela linha. Fechamento da semana não é requisito.

Mudanças que o consumidor deve aceitar: `confirmedAt` e `updatedAt` podem ser
`null`; `weekVersion` pode ser `0`; `kind` pode ser `NONE`. Após a publicação,
reiniciar consultas sem cursores antigos e reimportar os períodos desejados.

Desde 24/11/2026, `kind` também pode ser `FALTA`, sem mudança de `schemaVersion`.
É uma situação escolhida manualmente na conferência, sem projetos.

Desde 29/12/2026, `kind` também pode ser `VISITA_TECNICA`, sem mudança de
`schemaVersion`: visita a um lugar que ainda não tinha missão. Só esses dias trazem
o campo `technicalVisit: { "name": "..." }`, com o nome digitado na conferência.
`projects` vem vazio até a missão ser cadastrada e vinculada; depois traz a missão,
inclusive em dias já importados e semanas fechadas. O vínculo muda `updatedAt` e
`weekVersion`: reimporte o período para atualizar o projeto. O consumidor precisa
aceitar o novo valor **antes** de o FiltroAPP ser publicado com ele.

## Consulta

`GET /api/integracoes/v1/efetivo/conferencia/alocacoes`

Autenticação: `Authorization: Bearer <token técnico>`. No hub, um administrador
deve criar uma credencial exclusiva do Conecta com o escopo
`efetivo.conferencia.read` e acesso `ALL` (todos os projetos). Dias na sede e
afastamentos não pertencem a projetos e exigem autorização para o calendário
completo. Não é necessário liberar salários ou outras operações. Sem o escopo,
a resposta é `403 INSUFFICIENT_SCOPE`; sem acesso `ALL`, `403 PROJECT_NOT_ALLOWED`.

O endpoint integra o catálogo, playground, auditoria e cotas existentes.
Disponível após publicar o backend atualizado; não exige migration adicional
além das migrations da própria conferência semanal (inclusive
`20261124160000_allocation_review_falta`, que acrescenta `FALTA`).

```bash
curl --fail-with-body --get \
  "$FILTRO_API_BASE_URL/api/integracoes/v1/efetivo/conferencia/alocacoes" \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  --data-urlencode 'from=2026-10-01' \
  --data-urlencode 'to=2026-10-31' \
  --data-urlencode 'limit=100'
```

`FILTRO_API_BASE_URL` é a origem informada pela equipe do FiltroAPP, sem `/api`.
Segredos devem permanecer exclusivamente no backend do Conecta.

| Parâmetro | Obrigatório | Semântica |
| --- | --- | --- |
| `from` | Sim | Primeiro dia, `AAAA-MM-DD`, inclusivo. |
| `to` | Sim | Último dia, inclusivo; até 93 dias por consulta. |
| `collaboratorId` | Não | ID interno do colaborador no FiltroAPP. |
| `limit` | Não | 1–500, respeitando o teto da credencial; padrão até 100. |
| `cursor` | Não | `page.nextCursor` da página anterior, codificado na URL. |

Não aceita `updatedSince`, `snapshotAt`, seleção de campos ou filtros arbitrários.
Ordenação: data crescente, depois ID do colaborador. O limite conta dias, não
projetos; todos os projetos do mesmo dia ficam no mesmo item.

## Resposta sintética

```json
{
  "items": [
    {
      "id": "dia-exemplo",
      "date": "2026-10-01",
      "kind": "TRAVEL",
      "confirmationStatus": "CONFIRMED",
      "collaborator": {
        "id": "colaborador-exemplo",
        "code": "0042",
        "name": "Pessoa de Exemplo",
        "registrationNumber": "000123"
      },
      "projects": [
        {
          "id": "projeto-exemplo",
          "code": "05747",
          "name": "Projeto de exemplo",
          "clientName": "Cliente de exemplo",
          "clientCnpj": "12345678000195"
        }
      ],
      "confirmedAt": "2026-10-05T12:00:00.000Z",
      "weekStart": "2026-09-28",
      "weekVersion": 3,
      "updatedAt": "2026-10-05T12:00:00.000Z"
    }
  ],
  "page": {
    "limit": 100,
    "hasMore": false,
    "nextCursor": null,
    "snapshotAt": "2026-11-05T12:00:00.000Z"
  },
  "generatedAt": "2026-11-05T12:00:00.000Z",
  "schemaVersion": "2.0",
  "requestId": "requisicao-exemplo"
}
```

| `kind` | Exibição | Projetos |
| --- | --- | --- |
| `PROJECT` | Número do projeto e cliente | Um ou mais; exibir todos. |
| `TRAVEL` | Viagem + projeto de destino | Exatamente um. |
| `SEDE` | Sede | Lista vazia. |
| `FOLGA` | Folga | Lista vazia. |
| `FERIAS` | Férias | Lista vazia. |
| `AFASTAMENTO` | Afastamento | Lista vazia; sem motivo clínico. |
| `TREINAMENTO` | Treinamento | Lista vazia. |
| `FALTA` | Falta | Lista vazia; escolha manual na conferência. |
| `VISITA_TECNICA` | Visita técnica + `technicalVisit.name` | Vazia até vincular; depois, a missão. |
| `NONE` | Sem informação | Lista vazia; manter aviso de confirmação pendente. |

`projects[].code` é o número do projeto e deve ser tratado como texto.
`clientCnpj` retorna 14 dígitos sem máscara, preservando zeros; `null` indica
ausência ou tamanho inválido no cadastro, sem completar ou truncar números.
Não há validação de dígito verificador nesta exportação. Sede não possui projeto
ou CNPJ de cliente neste modelo; o endpoint não inventa CNPJ da empresa.

Cada dia usa o ajuste salvo na conferência, quando houver; caso contrário, usa
o mesmo cálculo automático da tela de conferência (ponto, RDO, Efetivo, ajustes
manuais, ausências e calendário). Não é necessário persistir a semana antes.
Dias elegíveis sem informação também são publicados como `NONE`. Dias futuros
podem ser retornados como previsão e permanecem pendentes. Dias fora do vínculo
não recebem sugestões; dias já persistidos são preservados no histórico.
Colaboradores hoje inativos e projetos arquivados continuam no histórico.
Se algum projeto de um dia estiver excluído ou indisponível para o canal API,
o dia inteiro é omitido para não publicar uma alocação parcial.

Só são publicados colaboradores cuja classificação está liberada na regra
**API de integrações** de Administração → Colaboradores e classificação →
Visibilidade por módulo (padrão: operacionais; ver
[workforce-classification.md](workforce-classification.md)). A participação na
conferência manual, definida em Efetivo → Administração → Conferência, não altera
a exportação: quem está fora da conferência continua publicado, e seus dias sem
conferência saem como sugestões automáticas `PENDING`. A localização das batidas (GPS do Ponto Mais) é só
informativa na tela da conferência e não entra na sugestão nem nesta exportação.

Ausência de um dia significa **sem alocação publicada**; não significa sede,
folga ou falta. Não contém fontes detalhadas da sugestão, observações livres,
CPF, salários ou identidade de quem conferiu. Nome, matrícula, código e dados do
cliente refletem o cadastro atual; não são snapshots históricos do cadastro.

| Campo | Regra |
| --- | --- |
| `confirmationStatus` | `CONFIRMED`: exibir “Conferido”; `PENDING`: exibir “Aguardando confirmação”. |
| `confirmedAt` | Data/hora da conferência efetiva, ou `null` para pendentes. |
| `updatedAt` | Última edição persistida do dia; `null` em sugestões ainda não gravadas. Não usar para incremental. |
| `weekVersion` | Versão da semana; `0` quando ainda não gravada. Não ordena revisões de sugestões automáticas. |
| `id` | ID persistido ou sintético `automatic:<collaboratorId>:<date>`. Pode mudar ao confirmar; a chave é `(collaborator.id, date)`. |

Exemplo dos campos de um dia automático ainda não conferido:

```json
{
  "id": "automatic:colaborador-exemplo:2026-11-16",
  "date": "2026-11-16",
  "kind": "PROJECT",
  "confirmationStatus": "PENDING",
  "confirmedAt": null,
  "weekStart": "2026-11-16",
  "weekVersion": 0,
  "updatedAt": null
}
```

O exemplo acima é parcial; `collaborator` e `projects` seguem o formato completo
da resposta sintética. A mudança de `PENDING` para `CONFIRMED` deve atualizar a
mesma entrada no Conecta e retirar o aviso. Desconferir faz o caminho inverso,
preservando a alocação como pendente; não deve apagá-la apenas por esse motivo.

## Importação e correções

1. Importar um período completo, preferencialmente um mês por vez, em área
   temporária. Repetir as requisições mantendo `from`, `to` e `collaboratorId`,
   passando `page.nextCursor` até `hasMore=false`.
2. Conciliar pessoas por vínculo explícito entre `collaborator.id` e o cadastro
   do Conecta. Matrícula pode ajudar se for única e compatível. Não presumir que
   `code` seja a matrícula nem associar automaticamente apenas por nome.
3. Depois de concluir todas as páginas, substituir atomicamente apenas os dados
   dessa integração no período e colaborador consultados. Chave lógica:
   `(collaborator.id, date)`. Remover entradas antigas ausentes da nova consulta,
   inclusive quando a resposta completa for vazia. Preservar dados próprios do RH.
4. Não aplicar páginas parciais. Se ocorrer `409 ALLOCATION_REVIEW_CHANGED`,
   descartar a área temporária e reiniciar o período sem cursor. O cursor é
   assinado, vinculado à credencial/filtros/versão do contrato e verifica o
   resultado completo, incluindo sugestões, status de conferência e cadastros,
   dentro de leituras Repeatable Read.
5. Reconsultar periodicamente períodos já importados: desconfirmações, edições,
   exclusões e correções retroativas não geram tombstones neste endpoint.
   `updatedAt` do dia não detecta todas as mudanças de fontes ou de confirmação;
   pode ser `null`. Não implementar incremental usando esse campo. Disponibilizar
   reimportação manual de qualquer mês.

Em timeout, 429 e 5xx, repetir com backoff e respeitar `Retry-After`. Em 400,
corrigir parâmetros/cursor; em 401/403, corrigir credencial/permissões. Registrar
`requestId`, período, quantidade e resultado sem token ou payload pessoal em logs.
Se a credencial for rotacionada durante a importação, reiniciar sem cursor.

Contrato formal: [OpenAPI](../specs/015-api-token-playground/contracts/openapi.yaml).
Esta exportação é independente da proposta de recepção de eventos de RH
documentada em `specs/036-integracao-conecta/`.
