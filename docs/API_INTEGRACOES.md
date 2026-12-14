# API de integrações

A recepção de RH do Conecta está documentada em [RH — Conecta → FiltroAPP](INTEGRACAO_CONECTA_RH.md), incluindo pré-admissão e datas provisórias.

A exportação das alocações diárias e do status de conferência para o Conecta está disponível em
`GET /api/integracoes/v1/efetivo/conferencia/alocacoes`, com o escopo
`efetivo.conferencia.read`. O contrato 2.0 inclui dias pendentes e sugestões
automáticas com `confirmationStatus`. Consulte o [contrato e exemplos](INTEGRACAO_CONECTA_ALOCACOES.md)
e o [prompt para o desenvolvedor do Conecta](PROMPT_CONECTA_ALOCACOES.md).

Esta API fornece acesso controlado aos dados do Filtrovali sem conceder acesso direto ao banco, incluindo Qualidade, cadastros operacionais, salários e referência de HH por cargo, relatórios, estoque, manutenção, Efetivo, Acompanhamento, Omie, romaneios, ponto e as escritas contratadas do PrismaCRM, do Omni e do Conecta. A disponibilidade no ambiente depende da publicação e homologação do código pelo operador; esta implementação não executa deploy.

O endereço base comum a todas as áreas é `/api/integracoes/v1`. Acrescente o caminho da consulta desejada, como `/projetos`, `/estoque/itens` ou `/qualidade/registros`. O segmento `/qualidade` identifica apenas as consultas desse setor. Na exibição única do token, o exemplo em cURL usa uma consulta compatível com as permissões concedidas.

## Versões e compatibilidade

A versão está no caminho (`/api/integracoes/v1`) e vale para a API inteira. O contrato público é
`specs/015-api-token-playground/contracts/openapi.yaml`, cujo `info.version` segue versionamento
semântico. Uma versão nova *minor* traz só mudanças compatíveis; uma mudança incompatível nunca
entra na `v1`.

**Compatíveis**, entram a qualquer momento, sem aviso:
- rota, escopo, filtro opcional ou coleção nova;
- campo novo na resposta (o consumidor precisa ignorar campo que não conhece);
- valor novo num campo de situação, tipo ou categoria: o consumidor trata valor desconhecido como
  "outro", em vez de falhar;
- limite mais generoso, ou mensagem de erro com texto diferente e o mesmo `code`.

**Incompatíveis**, só numa versão nova (`/v2`):
- remover ou renomear rota, campo, parâmetro ou escopo;
- mudar o tipo, o formato ou o significado de um campo, como uma unidade ou um fuso;
- tornar obrigatório um parâmetro opcional, ou recusar entrada que hoje é aceita;
- mudar o `code` de um erro, o status HTTP de um caso ou a forma de paginar;
- exigir escopo a mais numa rota existente.

**Como uma versão é desligada:**
1. **Publicação da `v2` com aviso prévio.** A `v2` sai com o contrato próprio, e o aviso vai
   ao contato de cada token ativo (`recipientContact`, exibido como **Contato** nos detalhes do
   token em **Tokens de API**) com **pelo menos 90 dias** de antecedência. O formulário da tela
   não edita esse campo: informe-o pela API administrativa, no `POST /api/admin/api-credentials`
   ou no `PATCH /api/admin/api-credentials/{id}` (com `expectedVersion` e `reason`). A rotação
   copia o contato para a substituta. O aviso diz o que muda, a data de desligamento da `v1`
   e o guia de migração.
2. **Marcação das rotas antigas.** Elas ficam como `deprecated` no contrato e passam a responder
   com `Deprecation` ([RFC 9745](https://www.rfc-editor.org/rfc/rfc9745)), `Sunset` com a data de
   desligamento ([RFC 8594](https://www.rfc-editor.org/rfc/rfc8594)) e `Link` para o guia.
3. **Convivência das duas versões.** A `v1` continua funcionando por **no mínimo 6 meses** depois
   da publicação da `v2`. O registro de chamadas (`ApiRequestLog`, por token e operação) mostra quem ainda usa cada rota, e o desligamento
   só acontece depois de conferir que nenhum token ativo ainda chama a rota antiga, ou com o
   consumidor avisado de novo.
4. **Desligamento.** Depois da data, a rota responde `410 Gone` com `code: "API_VERSION_RETIRED"`
   por mais 30 dias antes de ser removida do código.

**Exceção de segurança.** Uma falha de segurança pode exigir mudança incompatível com prazo
menor. Nesse caso, avisamos os consumidores no mesmo dia e o motivo fica registrado em
`docs/incidentes/`.

Rotas fora de `/api/integracoes/v1` (por exemplo, `/api/webhooks/...` e
`/api/acompanhamento/comercial/comercialapp/...`) têm contrato próprio com cada consumidor. Elas
seguem a mesma regra de aviso, com o prazo combinado com ele.

## Autenticação

Uma conta `ADMIN` gera a credencial em **Administração → Tokens de API**. O valor completo aparece uma única vez; guarde-o em um cofre de segredos e identifique o responsável e a finalidade. Sessões humanas do app não funcionam nesta árvore e tokens de integração não funcionam como login.

No formulário, defina finalidade e destinatário, início/vencimento, escopos, recorte de projetos, CIDRs permitidos e cotas. Nenhuma permissão vem selecionada. Prefira validade curta, projetos selecionados e somente as permissões necessárias ao consumidor; acrescente metadados, download ou excluídos quando necessário. Credencial sem expiração exige confirmação explícita de risco.

Padrões do formulário: validade de 30 dias (atalhos de 1 hora a 90 dias, data personalizada ou **Sem expiração**, que pede para digitar `SEM EXPIRAÇÃO`), início imediato, todos os projetos, sem restrição de IP, modo `LIVE` e limites de 60 requisições por minuto, 10.000 por dia, 500.000 linhas por dia e 100 itens por página. O início pode ser agendado, mas não pode ser retroativo. Faixas aceitas: 1 a 600 requisições por minuto, 1 a 100.000 por dia (nunca menos que o limite por minuto), 1 a 10.000.000 linhas por dia e 1 a 500 itens por página; até 100 CIDRs IPv4/IPv6, um por linha (para um único IP, use `/32` ou `/128`, como em `203.0.113.10/32`). Em **Somente selecionados**, informe os IDs internos dos projetos, separados por vírgula. Nome, finalidade e destinatário são obrigatórios e recusam texto que pareça um token.

O token começa com `fva_`. Depois da emissão, a listagem mostra só o início e os quatro últimos caracteres.

Configure o segredo no processo consumidor sem colocá-lo em código, URL, planilha ou log:

```bash
# O processo injeta esta variável a partir do cofre; não registre o valor no shell history.
# Exemplo conceitual: secretRef "filtro/bi-qualidade" -> env FILTRO_API_TOKEN.
test -n "$FILTRO_API_TOKEN" || exit 1
curl --fail-with-body \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H "Accept: application/json" \
  "https://seu-dominio/api/integracoes/v1/qualidade/registros?limit=100"
```

Todas as respostas usam `Cache-Control: no-store`, `Pragma: no-cache` e `X-Request-Id`. Registre o request ID, nunca o header `Authorization`. Para correlacionar com seus logs, envie um `X-Request-Id` próprio (8 a 128 caracteres: letras, números, `.`, `_`, `:` ou `-`, começando por letra ou número); fora desse formato, o servidor gera um UUID.

Em produção a API exige HTTPS (`403 HTTPS_REQUIRED`). O IP comparado com os CIDRs da credencial é o do cliente, conforme `TRUST_PROXY`. Chamadas de navegador, com cabeçalho `Origin`, só passam se a origem estiver em `ALLOWED_ORIGIN`; as demais recebem `403 CORS_NOT_ALLOWED`. Consultas `GET` não aceitam corpo, e escritas exigem `Content-Type: application/json`.

## Simulação de escritas

Envie `Prefer: validate-only` em qualquer escrita de `/api/integracoes/v1` para
executar as mesmas permissões, recorte de projetos, cotas, validações e regras da
escrita real e desfazer a transação ao terminar. As operações suportadas são
Qualidade, oportunidades, criação de projetos, fatos comerciais, documentos CRM,
confirmação de descarga e eventos de RH do Conecta.
Uma operação futura sem suporte recusa com `501 SIMULATION_NOT_SUPPORTED`.

Em **Administração → Tokens de API**, `writeMode: SIMULATE` obriga a simulação de
todas as escritas da credencial, inclusive quando o consumidor omite o cabeçalho.
`LIVE` é o padrão para credenciais existentes e permite escrita real quando não há
pedido de simulação. A listagem mostra o modo; nos detalhes, a alteração exige
justificativa e versão atual e fica na auditoria. O Playground usa simulação por
padrão; selecione **Real — salvar dados no FiltroAPP** para persistir com um token
LIVE. Um token SIMULATE continua simulando mesmo se o Playground pedir LIVE.

Para **Omni – desenvolvimento**, selecione SIMULATE e conceda
`qualidade.registros.create`. Se a credencial atual não possui esse escopo, use
**Rotacionar**, inclua a permissão e mantenha SIMULATE na substituta. Simulação
exige os mesmos escopos da operação real e não amplia a política do token.

Exemplo inteiramente fictício; injete o token pelo cofre de segredos:

```bash
curl --fail-with-body -X POST \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Prefer: validate-only' \
  -H 'Idempotency-Key: 6d655c60-2dc0-4d56-98c3-7349fc19612e' \
  --data-raw '{"type":"DESVIO","projectCode":"05776","eventDate":"2026-10-29","description":"Exemplo fictício de teste","impact":"MEDIO","actionOwnerEmail":"responsavel@example.test","externalRef":{"system":"omni","url":"https://example.test/checagem","reference":"exemplo"}}' \
  'https://seu-dominio/api/integracoes/v1/qualidade/registros'
```

Sucesso simulado é sempre HTTP 200, com `Preference-Applied: validate-only` e:

```json
{
  "simulated": true,
  "operation": "quality.records.create",
  "would": {
    "type": "DESVIO",
    "status": "EM_TRIAGEM",
    "origin": "OMNI",
    "projectCode": "05776",
    "actionOwnerUserId": "usuario-existente-ficticio",
    "eventDate": "2026-10-29",
    "description": "Exemplo fictício de teste",
    "impact": "MEDIO",
    "externalRef": { "system": "omni", "url": "https://example.test/checagem", "reference": "exemplo" },
    "previewNumber": "D-001/26"
  },
  "warnings": [],
  "requestId": "simulacao-ficticia"
}
```

`would` reflete os dados calculados no banco antes do rollback, inclusive replays
e versões antigas ignoradas, sem IDs provisórios de registros, projetos,
oportunidades, documentos ou versões. Referências a usuários existentes são
preservadas. `previewNumber` é provisório e não reserva nem consome numeração.

Erros mantêm o código HTTP e o corpo da escrita real, também com
`Preference-Applied: validate-only`. Exemplo fictício: HTTP 422,
`{"code":"ACTION_OWNER_NOT_FOUND","message":"O e-mail deve identificar um único usuário ativo.","requestId":"simulacao-ficticia"}`.
O consumidor deve conferir cabeçalho e `simulated: true` em todo sucesso simulado.
Escritas reais preservam seus contratos, sem esses marcadores.

A simulação verifica conflitos com chaves reais, mas não salva sua chave. A mesma
Idempotency-Key pode ser usada depois na escrita real. Registros de domínio,
recibos, sequências, feed, notificações e auditoria de domínio ficam no rollback.
Nenhum e-mail, arquivo, job, chamada externa ou efeito pós-commit é produzido;
invalidações de cache das rotas de projetos são suprimidas. Cotas, último uso e o
log `ApiRequestLog.simulated = true` permanecem fora da transação de domínio.

Contrato OpenAPI em [openapi.yaml](../specs/015-api-token-playground/contracts/openapi.yaml)
e evidências por rota em [relatório da entrega](../specs/035-api-simulacao-escritas/implementation-report.md).

## Operações disponíveis

Índice de todas as operações da `v1`. Os caminhos são relativos a `/api/integracoes/v1`. O detalhe de cada uma está na seção indicada ou no documento ligado. Todas aparecem em **Testar API**, exceto as duas do Conecta RH.

| Área | Método e caminho | Escopo obrigatório | Detalhes |
|---|---|---|---|
| Qualidade | `GET /qualidade/registros`, `GET /qualidade/registros/{id}` | `qualidade.registros.read` | abaixo |
| Qualidade | `GET /qualidade/naturezas` | `qualidade.naturezas.read` | abaixo |
| Qualidade | `GET /qualidade/evidencias/{id}/download` | `qualidade.registros.read` + `qualidade.evidencias.metadata.read` + `qualidade.evidencias.download` | abaixo |
| Qualidade | `POST /qualidade/registros` | `qualidade.registros.create` | Omni fase 2 — Entrega A |
| Cargos | `GET /cargos/{id}/salario?referenceDate=AAAA-MM-DD` | `cargos.salarios.read` | Salários por cargo para o ComercialAPP |
| Cargos | `GET /cargos/{id}/referencia-hh?referenceDate=AAAA-MM-DD` | `cargos.salarios.read` | Referência de HH por cargo para o Precifica |
| Cadastros, relatórios, manutenção, estoque | `GET /colaboradores`, `/cargos`, `/projetos`, `/clientes/segmentos`, `/rdo/relatorios`, `/rdo/dds`, `/manutencao/...`, `/producao/limpezas`, `/equipamentos/...`, `/estoque/itens`, `/estoque/categorias` | um escopo por coleção | Novas coleções operacionais |
| Recusas de serviço por segurança | `GET /rdo/recusas-seguranca` | `rdo.relatorios.read` + `rdo.recusas.read` | Recusas de serviço por segurança no RDO |
| Detalhes de relatórios, estoque e manutenção | `GET /rdo/versoes`, `/rdo/equipe`, `/rdo/servicos`, `/rdo/anexos`, `/rdo/assinaturas`, `/rdo/auditoria`, `/estoque/lotes`, `/estoque/movimentos`, `/estoque/documentos`, `/estoque/custos`, `/manutencao/terceiros`, `/manutencao/anexos`, `/manutencao/auditoria` e os três `.../{id}/download` | base do grupo + escopo específico | Expansão de relatórios, estoque e manutenção |
| PDF de relatório | `GET /rdo/relatorios/{id}/pdf` | `rdo.relatorios.read` + `rdo.relatorios.pdf.download` | PDF de relatórios para o Omni |
| Projetos (Omni) | `GET /projetos/responsaveis` | `projetos.responsaveis.read` | Dados de projetos para o Omni |
| Situação no Efetivo | `GET /efetivo/projetos/status`, `GET /efetivo/projetos/{id}/status` | `efetivo.projetos.status.read` | Dados de projetos para o Omni; Escritas do PrismaCRM no Efetivo |
| Eventos | `GET /eventos` | `eventos.read` + escopo de leitura de cada recurso | Omni fase 2 — Entrega A |
| PrismaCRM no Efetivo | `POST /efetivo/projetos` | `efetivo.projetos.create` | Escritas do PrismaCRM no Efetivo |
| PrismaCRM no Efetivo | `POST /efetivo/projetos/{id}/fatos-comerciais` | `efetivo.projetos.fatos-comerciais.write` | Escritas do PrismaCRM no Efetivo |
| PrismaCRM no Efetivo | `POST /efetivo/projetos/{id}/situacao-comercial` | `efetivo.projetos.fatos-comerciais.write` | Escritas do PrismaCRM no Efetivo |
| PrismaCRM no Efetivo | `POST /efetivo/projetos/{id}/documentos` | `efetivo.projetos.documentos.write` | Escritas do PrismaCRM no Efetivo |
| Oportunidades do PrismaCRM | `POST /acompanhamento/oportunidades` | `acompanhamento.oportunidades.write` + `efetivo.projetos.create` | [PRISMACRM_OPORTUNIDADES.md](PRISMACRM_OPORTUNIDADES.md) |
| Oportunidades do PrismaCRM | `GET /acompanhamento/oportunidades/vinculos`, `GET /acompanhamento/oportunidades/por-origem/prismaCRM/{externalId}` | `acompanhamento.oportunidades.read` | [PRISMACRM_OPORTUNIDADES.md](PRISMACRM_OPORTUNIDADES.md) |
| Medição, Omie, romaneios e descarga | `GET /efetivo/projetos/medicoes`, `GET /efetivo/projetos/{id}/medicao`, `GET /omie/notas`, `GET /romaneios`, `GET /omie/projetos/pendencias`, `GET /logistica/descargas`, `POST /logistica/descargas` | um escopo por consulta | Omni — Entrega B |
| Gestão (Omni) | `GET /acompanhamento/projetos/semanas`, `/acompanhamento/projetos/servicos`, `/acompanhamento/projetos/custos`, `/projetos/condicoes`, `/efetivo/alocacoes`, `/ponto/projetos/semanas` | um escopo por consulta | Omni — B6 Gestão; Omni — composição do avanço por serviço |
| Conferência de alocação (Conecta) | `GET /efetivo/conferencia/alocacoes` | `efetivo.conferencia.read` | [INTEGRACAO_CONECTA_ALOCACOES.md](INTEGRACAO_CONECTA_ALOCACOES.md) |
| RH do Conecta | `POST /rh/conecta/eventos`, `GET /rh/conecta/recebimentos/{id}` | `rh.conecta.eventos.write` (salários também exigem `rh.conecta.salarios.write`) | [INTEGRACAO_CONECTA_RH.md](INTEGRACAO_CONECTA_RH.md) |

O catálogo completo, com campos publicados e excluídos de cada escopo, está em **Tokens de API → Novo token** e no [contrato OpenAPI](../specs/015-api-token-playground/contracts/openapi.yaml).

`qualidade.evidencias.metadata.read` inclui metadados allowlisted. `qualidade.excluidos.read` é necessário para `includeDeleted=true`. Caminhos físicos, tokens públicos, sequências internas e identificadores de usuários não são publicados.

`GET /qualidade/registros` aceita `projectCode` ou `projectId` (não os dois), `natureId`, `type` e `status` (um ou mais valores separados por vírgula), `eventDateFrom` e `eventDateTo` (`AAAA-MM-DD`, inclusivos), `updatedSince`, `updatedUntil` (teto, usado como `snapshotAt` quando este falta), `snapshotAt`, `includeDeleted`, `limit` e `cursor`. Tipos: `DESVIO`, `LICAO_APRENDIDA`, `INCIDENTE`, `RECLAMACAO_CLIENTE` e `MELHORIA`. Situações: `ABERTO`, `EM_TRIAGEM`, `EM_OBSERVACAO`, `EM_ACAO`, `FECHADO` e `DIVULGADO`. Sem `limit`, a página tem 100 itens; se o limite por página da credencial for menor, envie `limit`, senão a consulta retorna `400 INVALID_LIMIT`. `GET /qualidade/naturezas` aceita `active`, `updatedSince`, `snapshotAt`, `limit` e `cursor`; o detalhe `GET /qualidade/registros/{id}` aceita só `includeDeleted`.

## Salários por cargo para o ComercialAPP

Na central **Administração → Tokens de API**, conceda **Consultar salário e reajuste HH por cargo** (`cargos.salarios.read`). A operação **Consultar salário por cargo e data** também está disponível no playground. A permissão `cargos.read` permite descobrir os IDs pela listagem `/cargos`, mas não concede acesso a salários.

```http
GET /api/integracoes/v1/cargos/cargo_1/salario?referenceDate=2026-10-15
Authorization: Bearer <token>
```

```json
{
  "jobRoleId": "cargo_1",
  "jobRoleName": "Operador",
  "salary": "4086.57",
  "effectiveDate": "2026-07-01",
  "version": 2
}
```

`referenceDate` é obrigatória e deve ser uma data válida no formato `AAAA-MM-DD`. A consulta retorna o salário base mensal em BRL como texto decimal e seleciona a maior vigência até a data informada, inclusive; em empate, vale a maior versão dessa vigência. Uma versão cadastrada depois com vigência retroativa não substitui uma vigência mais recente. Um reajuste futuro só aparece em consultas a partir da sua vigência.

A resposta contém apenas identificação do cargo, salário, início da vigência e versão. A consulta é global, aceita cargos ativos e inativos e independe do recorte de projetos do token. Não aceita identificadores de colaboradores nem filtros adicionais. Se o cargo não existir, retorna `404 NOT_FOUND`; se não houver salário configurado na data, retorna `404 SALARY_NOT_FOUND`, sem antecipar reajustes nem usar um salário genérico. Se a vigência selecionada foi cancelada na origem (Conecta), retorna `404 SALARY_REFERENCE_CANCELLED`, sem recorrer a um salário anterior. Tokens sem a nova permissão recebem `403 INSUFFICIENT_SCOPE`; tokens existentes precisam ser substituídos para ganhar o novo escopo.

## Referência de HH por cargo para o Precifica

`GET /api/integracoes/v1/cargos/{id}/referencia-hh?referenceDate=AAAA-MM-DD` usa o mesmo escopo `cargos.salarios.read` e os mesmos parâmetros da consulta de salário. Está no Playground como **Consultar salário e reajuste do HH por cargo e data**. É global, não depende do recorte de projetos e não expõe colaboradores nem os parâmetros internos de custo.

Exemplo fictício:

```json
{
  "jobRoleId": "cargo-ficticio",
  "jobRoleName": "Operador",
  "referenceDate": "2026-11-15",
  "salary": "4086.57",
  "effectiveDate": "2026-07-01",
  "version": 2,
  "salaryStatus": "CURRENT",
  "salaryOrigin": "CONECTA",
  "salaryReferenceId": "referencia-ficticia",
  "salarySourceRevision": 1,
  "referenceRevision": 3,
  "hhAdjustmentPct": 0.1,
  "hhAdjustmentEffectiveDate": "2026-07-01",
  "hhAdjustmentVersion": 2
}
```

Diferenças em relação a `/salario`:

- O salário é o mesmo da consulta de salário, sem o reajuste aplicado. O reajuste do HH vem à parte em `hhAdjustmentPct`, como fração (`0.1` = 10%), com a vigência e a versão de onde saiu.
- O reajuste vale da sua vigência em diante. Uma vigência de salário posterior sem o campo herda o último reajuste informado; um reajuste `0` o encerra. Sem reajuste registrado até a data, `hhAdjustmentPct` é `0` e os dois metadados são `null`.
- Sem salário válido na data, a resposta continua `200`: `salary`, `effectiveDate` e `version` vêm `null`, e o reajuste segue disponível. `salaryStatus` diz o motivo: `CURRENT` (há salário), `CANCELLED` (cancelado na origem, sem voltar a um salário anterior) ou `UNAVAILABLE`.
- `salaryOrigin` é `CONECTA`, `LOCAL` ou `null` (nenhuma vigência até a data); `salaryReferenceId` e `salarySourceRevision` identificam a referência do Conecta, quando houver. `referenceRevision` cresce a cada publicação do cargo, inclusive cancelamentos, independentemente da vigência selecionada; use-o para saber se algo mudou.
- Cargo inexistente retorna `404 NOT_FOUND`. Um reajuste fora da faixa de 0 a 1 na origem retorna `422 HH_ADJUSTMENT_INVALID`.

## Paginação e sincronização

### Novas coleções operacionais

Os caminhos abaixo usam a mesma base `/api/integracoes/v1`, autenticação Bearer e resposta paginada de Qualidade:

| Dados | Caminhos GET | Permissão |
|---|---|---|
| Colaboradores e cargos | `/colaboradores`, `/cargos` | `colaboradores.operacional.read`, `cargos.read`, respectivamente |
| Projetos e segmentos | `/projetos`, `/clientes/segmentos` | `projetos.read`, `clientes.segmentos.read`, respectivamente |
| Responsáveis por projeto | `/projetos/responsaveis` | `projetos.responsaveis.read` (PERSONAL) |
| Status operacional em coleção | `/efetivo/projetos/status` | `efetivo.projetos.status.read` |
| Relatórios aprovados e DDS | `/rdo/relatorios`, `/rdo/dds` | `rdo.relatorios.read`, `rdo.dds.read`, respectivamente |
| Recusas de serviço por segurança | `/rdo/recusas-seguranca` | `rdo.relatorios.read` + `rdo.recusas.read` |
| Manutenções aprovadas | `/manutencao/registros` | `manutencao.registros.read` |
| Perfis e itens de manutenção | `/manutencao/perfis`, `/manutencao/perfis/itens` | `manutencao.perfis.read` |
| Limpezas de produção aprovadas | `/producao/limpezas` | `producao.limpezas.read` |
| Equipamentos e cadastro do RDO | `/equipamentos`, `/equipamentos/rdo` | `equipamentos.read` |
| Categorias de equipamentos | `/equipamentos/categorias` | `equipamentos.categorias.read` |
| Itens e categorias de estoque | `/estoque/itens`, `/estoque/categorias` | `estoque.itens.read` |

As permissões-base de relatórios incluem número, código/nome do projeto, tipo, datas, horas, descrição diária e motivo de horas extras; colaboradores trazem código/nome/cargo/ativo; equipamentos e estoque trazem cadastros. Arquivos e custos exigem permissões adicionais descritas abaixo. Consulte os campos exatos em [Contrato operacional](../specs/015-api-token-playground/contracts/operational-read.md).

Exemplo com uma credencial que contenha `rdo.relatorios.read`:

```bash
curl --fail-with-body \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H "Accept: application/json" \
  "https://seu-dominio/api/integracoes/v1/rdo/relatorios?limit=20"
```

No modo de projetos selecionados, relatórios/produção respeitam o projeto; colaboradores são limitados à equipe de relatórios aprovados desses projetos. Manutenções avulsas só aparecem em `ALL`. Cargos, segmentos, DDS, perfis, equipamentos e itens/categorias de estoque são cadastros globais compartilhados e não aceitam filtros de projeto.

Toda coleção vinculada a projeto aceita `projectCode`, que é o filtro recomendado para integrações, e `projectId`, mantido para compatibilidade. O código é texto e preserva zeros à esquerda. Não envie os dois filtros juntos. Em tokens com projetos selecionados, ambos continuam sujeitos ao recorte da credencial. Exceções: `/eventos` não filtra por projeto (o recorte do token já se aplica) e `/efetivo/conferencia/alocacoes` exige acesso a todos os projetos e filtra por período e colaborador.

Ficam fora da API, em todas as consultas, projetos excluídos e projetos sem o canal de API na distribuição (por exemplo, os exclusivos do gestor). `/colaboradores`, `/efetivo/alocacoes` e `/efetivo/conferencia/alocacoes` seguem também a coluna **API de integrações** da matriz de visibilidade por classificação ([classificação de colaboradores](workforce-classification.md)). Nas coleções operacionais (como `/colaboradores`) e na conferência, uma mudança nessa coluna invalida os cursores em andamento (`400 INVALID_CURSOR`); recomece a paginação sem cursor.

```bash
curl --fail-with-body --get \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H "Accept: application/json" \
  --data-urlencode "projectCode=05776" \
  --data-urlencode "limit=100" \
  "https://seu-dominio/api/integracoes/v1/rdo/servicos"
```

### Receita: consultar os RCPUs de um projeto

Para listar somente os relatórios RCPU aprovados do projeto de código `5800`, a operação é `operational.Report.list`, exige `rdo.relatorios.read` e usa esta URI:

```http
GET /api/integracoes/v1/rdo/relatorios?projectCode=5800&reportType=RCPU&limit=100
```

```bash
curl --fail-with-body --get \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H "Accept: application/json" \
  --data-urlencode "projectCode=5800" \
  --data-urlencode "reportType=RCPU" \
  --data-urlencode "limit=100" \
  "https://seu-dominio/api/integracoes/v1/rdo/relatorios"
```

Se o objetivo for consultar os **serviços registrados dentro desses RCPUs**, use `operational.ReportService.list`. Essa operação exige `rdo.relatorios.read` e `rdo.servicos.read`:

```http
GET /api/integracoes/v1/rdo/servicos?projectCode=5800&reportType=RCPU&limit=100
```

`reportType` aceita `RDO`, `RDO_MAINTENANCE`, `RDO_PRODUCTION`, `RTP`, `RLQ`, `RCPU`, `RLM`, `RLF` e `RLI`. Para consultar mais de um tipo, separe os códigos por vírgula, por exemplo `reportType=RCPU,RTP`.

Tokens existentes não ganham permissões: gere um novo token com os escopos necessários no catálogo unificado. Os demais candidatos continuam desabilitados.

### Expansão de relatórios, estoque e manutenção

Foram acrescentadas 16 permissões específicas (13 consultas e 3 downloads). Cada uma exige a permissão-base do grupo; o catálogo seleciona as dependências automaticamente.

| Grupo | Novas consultas GET |
|---|---|
| Relatórios | `/rdo/versoes`, `/rdo/equipe`, `/rdo/servicos`, `/rdo/anexos`, `/rdo/assinaturas`, `/rdo/auditoria` |
| Estoque | `/estoque/lotes`, `/estoque/movimentos`, `/estoque/documentos`, `/estoque/custos` |
| Manutenção | `/manutencao/terceiros`, `/manutencao/anexos`, `/manutencao/auditoria` |

O [contrato da expansão](../specs/015-api-token-playground/contracts/operational-expanded-read.md) lista as permissões e os dados de cada operação. Assinaturas expõem situação/papel/datas, não nomes, imagens ou provas. Auditoria expõe ação/transição e data, não atores ou observações. `estoque.custos.read` requer também `estoque.movimentos.read` e `estoque.itens.read`; custos/quantidades decimais são strings, sem perda de precisão. Documentos de estoque são globais; lotes com projeto selecionado exigem movimento no projeto, mas não representam saldo por projeto.

Filtros por `projectCode`/`projectId`, `reportType`, `reportId`, `maintenanceId` e `itemId` estão disponíveis apenas onde indicados no catálogo. As coleções sem `updatedAt` aceitam `createdSince`, que detecta somente criações. Equipe não possui timestamp: ordena por `(reportId,collaboratorId)` e exige leitura completa para reconciliação. Não envie `updatedSince` nessas operações.

```bash
# Escopos: estoque.itens.read + estoque.movimentos.read
curl --fail-with-body --get \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  -H "Accept: application/json" \
  --data-urlencode "limit=100" \
  --data-urlencode "createdSince=2026-09-01T00:00:00Z" \
  "https://seu-dominio/api/integracoes/v1/estoque/movimentos"
```

Downloads autenticados: `/rdo/anexos/{id}/download`, `/estoque/documentos/{id}/download` e `/manutencao/anexos/{id}/download`. Exigem base + metadados + `.download`. O console verifica acesso/disponibilidade e retorna JSON, sem transferir o arquivo; use um cliente HTTP para baixar. Os arquivos originais podem conter dados pessoais/financeiros e não são redigidos. Limite de 50 MiB por arquivo, medição de bytes e cotas de requisições existentes; não há nova cota diária de bytes.

### PDF de relatórios para o Omni — OpenAPI 1.14.0

`GET /api/integracoes/v1/rdo/relatorios/{id}/pdf` exige
`rdo.relatorios.read` + **`rdo.relatorios.pdf.download`** (`PERSONAL`).
O documento contém nomes e assinaturas. A seleção compartilha a prioridade da
tela: final assinado de versão ativa, ZapSign assinado no cache local, manual
(inclusive versão histórica), base do aprovado e cache fresco. Valida hash de
versões, frescor de cache, armazenamento gerenciado sem symlinks e 50 MiB antes
de ler os bytes. O download responde `application/pdf`, `Content-Length`,
`Content-Disposition` com nome seguro, `Cache-Control: no-store` e `nosniff`.
Cotas e auditoria de bytes são as mesmas dos demais downloads. O playground
valida acesso e integridade, retornando somente JSON, sem conteúdo do PDF.

Para manter o prazo de 15s, serve **somente o PDF base/final pronto**, sem juntar
os anexos PDF (a tela admite até 200 MiB) e sem sobrepor evidências de assinaturas
parciais. O final assinado preserva as assinaturas completas. Não gera, repara
hashes, reconcilia ou busca arquivos remotos da ZapSign durante o pedido, nem
agenda conversões automaticamente. Se necessário, prepare o documento abrindo
seu PDF na tela do FiltroAPP e repita a consulta. Não há fallback para documento
inferior quando uma versão prioritária está ausente ou inválida.

| Resposta | Significado |
|---|---|
| `200` | PDF pronto e autorizado. |
| `404 FILE_NOT_FOUND` | Relatório inexistente/invisível, arquivo persistido ausente, caminho inválido ou RDO_MAINTENANCE. |
| `409 PDF_NOT_READY` | Cache ausente/obsoleto, ZapSign ainda sem cache local, PDF incompleto ou hash divergente. `Retry-After: 30`. |
| `413 FILE_TOO_LARGE` | Documento maior que 50 MiB. |
| `403 PROJECT_NOT_ALLOWED` | Relatório visível de projeto fora do recorte da credencial. |
| `403 INSUFFICIENT_SCOPE` | Falta um dos escopos obrigatórios. |

Aplica a mesma visibilidade de `/rdo/relatorios`: sem `todos.read`, somente
`APPROVED`; com `rdo.relatorios.todos.read`, também `PENDING`, `RETURNED` e
`SIGNED`. Rascunhos, excluídos e projetos sem distribuição API continuam ocultos.

Com `rdo.relatorios.pdf.download`, a listagem acrescenta o indicador barato:

```json
{
  "id": "relatorio-ficticio",
  "reportType": "RDO",
  "status": "SIGNED",
  "pdf": {
    "disponivel": true,
    "versao": "FINAL_ASSINADO",
    "nomeArquivo": "Missão 5719 Jupiá - RDO 147 - 09-11-2026 - segunda.pdf",
    "atualizadoEm": "2026-11-10T12:00:00.000Z"
  }
}
```

Exemplo de item parcial; os demais campos contratados permanecem. O indicador
cobre referências locais de versões ativas final/manual/base e usa `createdAt`
da versão como `atualizadoEm`. Não lê o filesystem, não valida hash e não
inspeciona cache gerado ou ZapSign. Assim, `{"disponivel":false}` pode ainda
permitir download de um cache fresco; `true` não garante existência/integridade
no disco. O download é a verificação definitiva. Manuais históricos fora da
versão ativa também são descobertos apenas no download. Mudanças do arquivo ou
da conta vinculada não alteram necessariamente o `updatedAt` do relatório ou do
colaborador; reconcilie esses metadados por leitura completa.

`RDO_MAINTENANCE` retorna
`"pdf":{"disponivel":false,"maintenanceAttachmentIds":["documento-ficticio"]}`.
São somente IDs de `MaintenanceAttachment` de tipo `DOCUMENT` ligados ao
relatório, aprovados e visíveis pela política atual de manutenção. Para recebê-los,
conceda também `manutencao.registros.read` e `manutencao.anexos.metadata.read`;
sem esses escopos, a lista é vazia. Baixe cada documento pela rota existente
`GET /api/integracoes/v1/manutencao/anexos/{id}/download` com
`manutencao.anexos.download`, além das duas dependências. Não se duplica arquivo.
Relatório `SIGNED` continua sujeito à restrição de publicação da manutenção,
mesmo com `rdo.relatorios.todos.read` (veja a proposta separada abaixo).

Para atualizar o token do Omni, use **Rotacionar** incluindo os escopos atuais e:

- `rdo.relatorios.pdf.download` e a dependência `rdo.relatorios.read`;
- `rdo.relatorios.todos.read` para os quatro estados enviados;
- `manutencao.registros.read`, `manutencao.anexos.metadata.read` e
  `manutencao.anexos.download` para os documentos de manutenção;
- `colaboradores.contato_corporativo.read` e
  `colaboradores.operacional.read` para associação corporativa.

Tokens existentes não ganham permissões automaticamente. Preserve recorte,
validade, cotas e demais escopos necessários ao Omni.

### Contato corporativo do colaborador

`GET /api/integracoes/v1/colaboradores` acrescenta **`emailCorporativo`** e
**`userId`** apenas com **`colaboradores.contato_corporativo.read`** (`PERSONAL`,
dependente de `colaboradores.operacional.read`). Usa a conta `User` vinculada,
nunca o e-mail pessoal do cadastro. Exemplo parcial:
`{"id":"colaborador-ficticio","emailCorporativo":"pessoa@filtrovali.com.br","userId":"usuario-ficticio"}`.
O e-mail é validado, normalizado para minúsculas e deve ter domínio exato
`@filtrovali.com.br`. Sem conta, ambos são `null`; com conta de e-mail pessoal,
`userId` permanece e `emailCorporativo` é `null`. Não exige nem libera
`colaboradores.pii.read`, CPF ou outros contatos. O recorte antigo por equipe de
relatórios aprovados é preservado; ele não representa alocação atual no Efetivo.

### Proposta separada: SIGNED como publicado

O predicado atual `publishedReport` aceita exclusivamente `APPROVED`. A fonte
confirma o comportamento, mas não registra justificativa para excluir `SIGNED`.
Como `SIGNED` é posterior à aprovação, a exclusão parece uma lacuna de publicação.
Esta entrega preserva a regra conforme solicitado. Proposta para outra mudança:
incluir `status: { in: ['APPROVED', 'SIGNED'] }` no predicado, ajustar também o
recorte de colaboradores por relatórios publicados e revisar dependentes
(versões, equipe, anexos, assinaturas, auditoria e manutenção), com testes de
listagem/download e exclusão de rascunhos. Isso amplia o acesso de tokens básicos
existentes e precisa ser comunicado como alteração de política.

```bash
# Escopos: rdo.relatorios.read + rdo.anexos.metadata.read + rdo.anexos.download
# ANEXO_ID deve vir da consulta /rdo/anexos. Escolha um arquivo de saída novo.
curl --fail \
  -H "Authorization: Bearer $FILTRO_API_TOKEN" \
  --output "anexo-baixado.bin" \
  "https://seu-dominio/api/integracoes/v1/rdo/anexos/${ANEXO_ID}/download"
```

Arquivos sem armazenamento local válido, com pasta de outro projeto, com links simbólicos ou fora das pastas gerenciadas retornam 404. Anexos legados de RDO fora da pasta atual do projeto não são liberados por fallback. Documentos legados de estoque em `Estoque/FISPQ` são suportados sem expor seu token.

### Identificação e dados técnicos de RDO e serviços

`GET /rdo/relatorios` retorna `sequenceNumber` (número salvo no relatório), `reportNumber` (por exemplo, `RDO 27` ou `RLQ 3`), `projectCode` (número/código do projeto, preservado como texto), `projectName`, `dailyDescription` e `overtimeReason`, além dos campos já existentes. Um relatório ainda sem sequência tem os dois campos de numeração nulos. O número é contextualizado pelo projeto e pelo tipo de relatório.

`GET /rdo/servicos` inclui `reportId`, `reportNumber`, `reportSequenceNumber`, `reportType`, `reportDate`, `projectId`, `projectCode`, `projectName`, `equipmentName` e `equipmentCode`, além do tipo de serviço, sistema, material, horários e conclusão. O relatório associado pode ser um RDO ou um relatório técnico derivado (RLQ, RTP, RCPU, RLM, RLF ou RLI); filtre com `reportType=RCPU`, por exemplo, para evitar misturar registros diários e consolidações.

O objeto `serviceData` contém os campos técnicos preenchidos no formulário:

| Dados | Campos |
|---|---|
| Medidas | `tubes[]`: `diameter`, `diameterUnit`, `length`, `lengthUnit` |
| Aprovação e descrição | `clientApproved`, `stages`, `drawingsTags`, `notes` |
| Limpeza | `cleaningPiping`, `cleaningMethods`, `cleaningLocations`, `inspectionTypes`, `cleaningUnits` |
| Teste de pressão | `testedEquipment`, `testedEquipmentOther`, `workingPressure`, `testPressure`, `testFluid`, `testOil`, `hydrostaticUnits`, `manometers` |
| Flushing e filtragem | `flushingPiping`, `flushingType`, `oilType`, `oilVolume`, `flushingUnits`, `filtrationUnits` |
| Partículas e umidade | `particleCounting`, `particleCounters`, `initialNas`, `finalNas`, `initialIso`, `finalIso`, `dehydration`, `dehydrationUnits`, `moistureAnalysis`, `initialMoisturePpm`, `finalMoisturePpm` |
| Inibição | `vessel`, `lines`, `steps`, `reportTypes` |
| Equipe do serviço | `collaborators[]`: `id`, `name`; requer também `rdo.equipe.read`, caso contrário retorna `null` |

Pressões e volume são objetos `{ value, unit }`. Unidades, manômetros e contadores retornam listas de `{ id, code, name }`; códigos/nomes registrados no relatório são preservados e os dados faltantes são resolvidos no cadastro. Referências antigas sem cadastro correspondente mantêm o identificador e os rótulos salvos, deixando os demais campos nulos. O equipamento atendido usa o nome informado no relatório; `equipmentCode` é nulo quando não existe vínculo com o cadastro de equipamentos de serviço.

`totalLengthMeters`, na raiz do serviço, soma os comprimentos em metros com precisão decimal e retorna texto. As medidas originais em `serviceData.tubes` mantêm os valores e unidades preenchidos, inclusive vírgulas e diâmetros fracionários. Sem medidas ou com algum comprimento/unidade inválido, o total é `null`, em vez de um total parcial. Campos não preenchidos são `null` ou listas vazias.

Exemplo parcial de um item de `/rdo/servicos`:

```json
{
  "reportNumber": "RDO 27",
  "reportSequenceNumber": 27,
  "reportType": "RDO",
  "projectCode": "05776",
  "projectName": "Projeto demonstrativo",
  "equipmentName": "Bomba principal",
  "system": "Hidráulico",
  "material": "Aço inox",
  "totalLengthMeters": "1.5",
  "serviceData": {
    "tubes": [{ "diameter": "1 1/2", "diameterUnit": "pol", "length": "150", "lengthUnit": "cm" }],
    "testPressure": { "value": "15", "unit": "bar" },
    "stages": ["Execução do teste"],
    "notes": "Sem vazamentos."
  }
}
```

A ampliação usa as permissões existentes `rdo.relatorios.read` e `rdo.servicos.read`, incluindo dados de relatórios já salvos. O catálogo e o Playground mostram os novos campos. Os textos operacionais preenchidos passam a fazer parte dessas projeções; metadados/arquivos de fotos e anexos continuam nos endpoints e permissões próprios. O JSON interno, chaves de continuação, caminhos, tokens e assinaturas não são devolvidos.

A paginação continua usando `updatedAt` do registro consultado. Renumeração do relatório, alteração do nome do projeto ou de um equipamento relacionado não necessariamente atualiza o serviço; para refletir essas mudanças de contexto, faça reconciliação completa periódica.

### Dados de projetos para o Omni

`GET /projetos` acrescenta `clientName`, `clientCnpj`, `commercialProposalCode`, `endDate`, `includesSaturday`, `includesSunday`, `workdayHours`, `weekendWorkdayHours` e `executedAtHeadquarters`. O CNPJ contém 14 dígitos; legado inválido/ausente retorna null. O campo de sede vem do workflow e é null quando não existe. Os campos e filtros atuais permanecem; updatedSince continua usando Project.updatedAt, portanto mudanças somente no workflow exigem reconciliação completa desse campo derivado.

`GET /projetos` também traz `prisma`, o vínculo oficial com a missão do PrismaCRM de produção: `{"missionId":"missao-ficticia","number":"5850","numberScope":"escopo-ficticio"}` ou `null` sem vínculo. `number` e `numberScope` podem ser `null`. O vínculo é sempre o de produção, mesmo numa instalação de homologação. Criar, alterar ou mover o vínculo de produção atualiza `updatedAt` do projeto (e do projeto anterior, quando o vínculo muda de projeto), então `updatedSince` capta essas mudanças.

`GET /projetos/responsaveis` exige o novo escopo AVAILABLE/PERSONAL `projetos.responsaveis.read`. Cada item contém somente `projectId`, `projectCode`, `role`, `userId`, `collaboratorId`, `name`, `email` e `updatedAt`. LEADER vem de leaderUserId (Líder de Projetos), PLANNER de plannerUserId (Gestor de Contrato) e FIELD_OPERATOR de operatorId (colaborador de campo). Somente User.email no domínio exato `filtrovali.com.br`; e-mail pessoal/ausente retorna null, sem fallback para username ou e-mail do colaborador. Aceita limit, cursor, snapshotAt, updatedSince e projectCode/projectId. O carimbo é max(Project.updatedAt, ProjectWorkflow.updatedAt); a ordem é projectId/role. Alterações de cadastro de pessoas e remoções exigem reconciliação completa periódica.

`GET /efetivo/projetos/status` usa o escopo existente `efetivo.projetos.status.read`, agora também para coleção paginada. Cada item repete a projeção individual e acrescenta `commercialExpectedMobilizationDate`, `commercialExpectedStartDate`, `commercialExpectedDurationDays` e `actualMobilizationDate`. A consulta individual por id conserva seu contrato. Filtros: active, projectCode/projectId, stage; paginação: limit, cursor, snapshotAt. Inclui projetos elegíveis no Efetivo, ativos/inativos conforme active; projetos excluídos, exclusivos do gestor e centros de sede ficam fora.

**A coleção de status exige leitura completa e rejeita updatedSince/createdSince.** O avanço muda por RDO sem alterar workflowVersion. SnapshotAt limita a criação dos projetos e fixa a paginação por id, mas não congela gates/avanço. Para 42 projetos com limite de 100, uma requisição substitui 42 consultas individuais.

```http
GET /api/integracoes/v1/projetos/responsaveis?projectCode=05776&limit=100
GET /api/integracoes/v1/efetivo/projetos/status?active=true&stage=EXECUTION&limit=100
```

O Playground oferece as duas novas operações e seus parâmetros. O envelope continua em **schemaVersion 1.0**. Campos exatos, exemplos completos com dados fictícios e testes estão no [contrato/relatório Omni](../specs/033-api-omni-projetos/contracts/omni-read.md). Para acrescentar o novo escopo ao Omni, emita outro token ou rotacione a credencial; não há ampliação automática.

### Omni fase 2 — Entrega A

Escopos novos **AVAILABLE**: `eventos.read`, `rdo.relatorios.todos.read` e
`qualidade.registros.create`. O envelope mantém **schemaVersion 1.0**. Tokens
existentes precisam de rotação ou nova emissão para receber essas permissões.

`GET /eventos?limit=100` lê identificadores das mudanças em feed vivo, gravado na
mesma transação e independente das notificações de usuários. Exige eventos.read
mais a permissão de leitura de cada recurso. Escopos e projetos filtram antes da
paginação; não há contagem global. A janela pública é de **30 dias**; os eventos
não são apagados automaticamente nesta entrega e não há backfill histórico.

```json
{
  "items": [{ "id": "evt_123", "type": "rdo.aprovado", "occurredAt": "2026-10-28T12:00:00.000Z", "projectId": "projeto-ficticio", "projectCode": "5850", "resource": "rdo", "resourceId": "rdo-ficticio" }],
  "page": { "limit": 100, "hasMore": false, "nextCursor": "cursor-assinado-ficticio", "snapshotAt": "2026-10-28T12:01:00.000Z" },
  "generatedAt": "2026-10-28T12:01:00.000Z", "schemaVersion": "1.0", "requestId": "request-ficticio"
}
```

Guarde nextCursor **mesmo quando hasMore=false**, para o próximo polling.
SnapshotAt informa a leitura e não congela o feed. A sequência respeita a ordem
de commit; deduplique pelo id. Cursor assinado vincula credencial, política e
escopos. Cursor atrasado retorna **410 CURSOR_EXPIRED**: reconcilie os recursos e
reinicie sem cursor. Limit aceita 1–500, padrão 100, limitado pela credencial.

| Eventos | Permissão de recurso |
|---|---|
| `rdo.criado`, `rdo.devolvido`, `rdo.assinado` | `rdo.relatorios.todos.read` |
| `rdo.aprovado` | `rdo.relatorios.read` ou `rdo.relatorios.todos.read` |
| `workflow.etapa_alterada` | `efetivo.projetos.status.read` |
| `qualidade.criado`, `qualidade.alterado` | `qualidade.registros.read` |
| `romaneio.emitido` | `romaneios.read` (Entrega B) |
| `projeto.responsaveis_alterados` | `projetos.responsaveis.read` |
| `medicao.alterada` | `efetivo.projetos.medicao.read` (Entrega B) |
| `nota.emitida`, `nota.recebimento_alterado` | `omie.notas.read` (Entrega B) |
| `pendencia.alterada` | `omie.pendencias.read` (Entrega B) |
| `descarga.confirmada` | `logistica.descargas.read` (Entrega B) |
| `acompanhamento.meta_alterada`, `acompanhamento.revisao_concluida` | `acompanhamento.progresso.read` (B6) |
| `alocacao.alterada` | `efetivo.alocacoes.read` (B6) |

Envio inicial e reenvio para PENDING geram rdo.criado. ReportDraft fica fora.
Qualidade inclui alterações de evidências e exclusão lógica, sem duplicar o evento
quando o registro e suas evidências mudam juntos. Romaneio OUTBOUND é emitido ao receber PDF/DOCX;
regenerar o documento não reemite o evento.

`GET /rdo/relatorios` com `rdo.relatorios.todos.read` funciona sem o escopo antigo,
inclui PENDING, RETURNED, APPROVED e SIGNED e aceita `status=PENDING,RETURNED`.
Acrescenta submittedAt, returnedAt, signedAt e clientReleasedAt; approvedAt já
existia. Sem o escopo novo, preserva apenas APPROVED e os campos anteriores; status
exige o novo escopo. UpdatedSince reflete mudanças de status. SubmittedAt representa
o envio mais recente (createdAt para legado); signedAt legado usa evidência de
assinatura/auditoria disponível e pode ser nulo.

`POST /qualidade/registros` exige `qualidade.registros.create` e header
`Idempotency-Key` UUID. Mesma chave/corpo/credencial retorna o mesmo **201**;
corpo diferente retorna **409 IDEMPOTENCY_CONFLICT**. Após falha de rede/5xx, repita
com a mesma chave e corpo. Os recibos não expiram nesta entrega.

```json
{
  "type": "DESVIO", "projectCode": "5850", "eventDate": "2026-10-28",
  "description": "Mobilização adiada: exemplo fictício.", "impact": "MEDIO",
  "actionOwnerEmail": "qualidade@filtrovali.com.br",
  "externalRef": { "system": "omni", "url": "https://omni.filtrovali.com.br/exemplo", "reference": "pergunta-ficticia" }
}
```

Tipos: DESVIO, INCIDENTE, RECLAMACAO_CLIENTE. Impactos: ALTO, MEDIO, BAIXO.
Informe projectCode ou projectId no recorte. Email deve resolver um único User ativo,
sem diferenciar caixa; ausência/ambiguidade retorna **422 ACTION_OWNER_NOT_FOUND**.
Grava FK actionOwnerUserId e actionOwner textual. Origem fixa **OMNI**; não envie
origin no corpo. Cria em **EM_TRIAGEM, sem natureza**, para classificação posterior.
ExternalRef é preservada internamente. A auditoria comum registra a credencial
como ator e a origem; qualidade.criado é emitido na mesma transação.

Resposta fictícia:

```json
{ "id": "qualidade-ficticia", "number": "D-012/26", "status": "EM_TRIAGEM", "createdAt": "2026-10-28T12:00:00.000Z" }
```

O Playground inclui as operações e o campo Idempotency-Key; POST grava dados reais
com a confirmação existente. A Entrega B está documentada adiante; o Omni mantém seu calendário.
Veja o [contrato e decisões](../specs/034-api-omni-fase2/contracts/omni-phase2.md).

### Como percorrer páginas

Coleções retornam `items`, `page`, `generatedAt`, `schemaVersion` e `requestId`. Use `page.nextCursor` exatamente como recebido. O cursor é assinado, fixa `snapshotAt`, inclui a posição de ordenação da coleção e está vinculado à operação, filtros e política de projetos; não o edite nem reutilize com outros filtros.

Para uma carga completa:

1. faça a primeira chamada sem cursor;
2. processe `items` de forma idempotente pelo `id` (equipe: `reportId` + `collaboratorId`; responsáveis: `projectId` + `role`; status, medições, pendências, condições, custos e composição: `projectId`; semanas do Acompanhamento e do ponto: `projectId` + `weekStart`);
3. repita os mesmos filtros com `cursor=page.nextCursor` até `hasMore=false`;
4. grave o maior `updatedAt` confirmado somente ao concluir o snapshot, onde essa coluna existir; `createdAt` acompanha apenas criações e equipe não possui watermark.

Para sincronização incremental, informe `updatedSince` em UTC. Em Qualidade, para remoções, conceda o escopo de excluídos e use `includeDeleted=true`; `deletedAt` funciona como tombstone. As novas coleções operacionais não têm tombstones: faça reconciliação completa periódica para remoções ou mudanças de visibilidade/vínculos. O teto não é um snapshot transacional; use upsert e sobreposição temporal para alterações concorrentes. Em caso de falha intermediária, retome pelo último cursor confirmado.

## Webhook de projetos do PrismaCRM

Fora da API v1 de tokens (`/api/integracoes/v1`), o PrismaCRM envia os projetos criados no CRM para
`POST /api/webhooks/v1/projects` com o token de serviço `PROJECT_INTAKE_WEBHOOK_TOKEN`.
O caminho antigo `POST /api/webhooks/projects` segue aceito, descontinuado, com os
cabeçalhos `Deprecation`/`Link` (e `Sunset` quando a data de desligamento for definida).
Política de versão e passos de migração: [comercialapp-bridge.md](comercialapp-bridge.md#webhook-de-projetos-versão-e-migração).

## Limites e erros

Todo erro tem o corpo `{"code":"...","message":"...","requestId":"..."}`, com `fields: [{ "path", "message" }]` nos erros de validação. A exceção é a árvore `/rh/conecta`, que responde `{"error":{"code","message","fields"},"requestId"}`. Trate pelo `code`; o texto de `message` pode mudar.

- `400 VALIDATION_ERROR`, `UNKNOWN_PARAMETER`, `INVALID_LIMIT`, `INVALID_CURSOR`, `INVALID_SNAPSHOT`, `BODY_NOT_ALLOWED` ou `IDEMPOTENCY_KEY_REQUIRED`: corrija a requisição; não repita automaticamente. Parâmetro fora do catálogo da operação é recusado antes da consulta. Mais de 20 parâmetros ou query string acima de 8.192 caracteres também retorna `VALIDATION_ERROR`.
- `401 INVALID_TOKEN`: token ausente, inválido, agendado, expirado ou revogado. As causas são deliberadamente indistinguíveis.
- `403 INSUFFICIENT_SCOPE`, `PROJECT_NOT_ALLOWED` ou `IP_NOT_ALLOWED`: a política da credencial não permite a operação. `HTTPS_REQUIRED` e `CORS_NOT_ALLOWED` indicam transporte ou origem de navegador não aceitos.
- `404 NOT_FOUND` ou `FILE_NOT_FOUND`: o recurso ou a rota não existe, ou não pertence ao recorte permitido.
- `405 METHOD_NOT_ALLOWED`: método diferente do contratado para o caminho; veja o cabeçalho `Allow`.
- `409`: conflito de idempotência, de versão de origem ou de estado (por exemplo, `IDEMPOTENCY_CONFLICT`, `SOURCE_VERSION_CONFLICT`, `PDF_NOT_READY` com `Retry-After`).
- `410 CURSOR_EXPIRED`: cursor do feed fora da retenção; reconciliar e reiniciar.
- `413 FILE_TOO_LARGE`: arquivo excede 50 MiB. `413 BODY_TOO_LARGE`: corpo JSON acima de 1 MB.
- `415 UNSUPPORTED_MEDIA_TYPE`: escrita sem `Content-Type: application/json`.
- `422`: regra de negócio recusou a escrita ou o dado de origem (por exemplo, `ACTION_OWNER_NOT_FOUND`, `CONFIRMING_USER_NOT_ALLOWED`, `HH_ADJUSTMENT_INVALID`). Os códigos de cada operação estão na sua seção.
- `429 RATE_LIMITED`/`QUOTA_EXCEEDED`: respeite `Retry-After` e aplique backoff com jitter.
- `501 SIMULATION_NOT_SUPPORTED`: a operação não aceita simulação.
- `504 REQUEST_TIMEOUT`: a consulta passou de 15 segundos ou o banco não respondeu a tempo. Repita com página menor.
- `5xx`: repita apenas operações `GET`, com backoff e o mesmo cursor.

O limite efetivo por página é o menor entre o valor global (`API_TOKEN_GLOBAL_MAX_PAGE_SIZE`, 500 no máximo) e o limite da credencial. Sem `limit`, as coleções usam 100 ou o limite da credencial, se menor (Qualidade: veja **Operações disponíveis**).

Antes de autenticar, há um limite grosso por IP: 300 requisições por minuto (`API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE`), com `429 RATE_LIMITED`. Depois, valem as cotas da credencial: requisições por minuto, requisições por dia e linhas por dia. As janelas seguem o relógio UTC (o dia vira às 00:00 UTC). Cada chamada reserva `limit` linhas antes de executar e devolve as não usadas; uma página maior que o saldo de linhas do dia recebe `429 QUOTA_EXCEEDED`. As cotas são persistidas e compartilhadas entre instâncias do backend. Downloads contam requisições e bytes, mas não há cota diária de bytes.

## Rotação e incidente

Para ampliar qualquer permissão, projeto, rede, validade ou limite, rotacione a credencial. Reduções e revogações têm efeito na chamada seguinte. Em suspeita de vazamento, revogue imediatamente, preserve somente request IDs/evidências não sensíveis e gere uma substituta com o menor privilégio possível.

O contrato completo está em `specs/015-api-token-playground/contracts/openapi.yaml`.

## Administração e auditoria

### Gerenciar a política do token

Em **Meus tokens**, use os filtros e **Próxima página** para encontrar a credencial. Os filtros são busca por nome ou destinatário, **Status** (Ativos, Vencem em breve — até 7 dias —, Agendados, Expirados, Revogados), **Escopo** (código exato, como `projetos.read`) e **Vence até**. **Ver detalhes** abre suas ações, consumo e histórico paginado, com responsável, justificativa e resumo da alteração. **Abrir no Playground** seleciona explicitamente esse token para o teste. A seleção e o detalhe ficam na URL pelo identificador público da credencial, inclusive após atualizar a página; nunca pelo segredo. Uma credencial indisponível não é substituída automaticamente por outra.

- **Reduzir acesso** permite retirar permissões e dependentes, restringir projetos/IPs, reduzir os quatro limites e antecipar ou definir expiração. Uma política já restrita não pode virar irrestrita. Justificativa obrigatória; erros aparecem junto aos campos.
- **Rotacionar** copia a política atual para um editor de substituta (nome com o sufixo "(rotação)", mesmo destinatário, contato, modo de escrita, permissões, projetos, IPs, validade e limites), permitindo revisar tudo. Informe justificativa, sobreposição de 0/15/30/60 minutos e digite `ROTACIONAR`. Revise antes de gerar. Validade sem expiração exige uma nova confirmação `SEM EXPIRAÇÃO`. Cada credencial só pode ser rotacionada uma vez; a próxima rotação parte da substituta.
- **Revogar** exige justificativa e o texto `REVOGAR`. A ação é terminal. Nunca informe o segredo na justificativa.

Erros do teste aparecem no console com status HTTP, código, mensagem e requestId, quando recebido; uma nova tentativa limpa o resultado anterior. Falha de conexão não inventa status ou requestId. O envelope administrativo mantém `error` e inclui `message`, `code`, `requestId` e, quando aplicável, `fields`, sem stack ou dados secretos.

### Testar qualquer permissão implementada

1. Em **Testar API**, escolha a credencial e **Permissão a testar**. Todas as permissões implementadas estão disponíveis para seleção; o botão de execução só libera as concedidas ao token.
2. Escolha uma das operações correspondentes. Uma permissão pode participar de várias operações; o painel não a transforma em acesso irrestrito.
3. Preencha somente os parâmetros exibidos. Listagens não exigem ID individual; os filtros são opcionais. Consulta individual e downloads indicam qual ID copiar e de qual listagem. Cursor, snapshot, `projectId` e aliases estão em **Paginação e filtros avançados**. Nas escritas, edite o **Corpo JSON** e escolha o **Modo da escrita**.
4. Execute o teste (**Executar teste seguro**, **Verificar acesso ao arquivo** ou **Enviar POST**). Só credenciais ativas ou que vencem em breve podem ser testadas. Listagens trazem 10 itens por padrão e no máximo 20, marcando o resultado como truncado. O teste consome as cotas da credencial e fica no histórico como teste. Nos cinco downloads (evidência de Qualidade, anexo de RDO, documento de estoque, anexo de manutenção e PDF de relatório), **Verificar acesso ao arquivo** retorna id, MIME e tamanho, sem bytes do arquivo, links públicos ou caminhos. A verificação é limitada a 50 MiB e consome requisição/cota do JSON devolvido, não o volume total do arquivo.
5. Para comprovar o download, o token Bearer e o IP permitido, execute o cURL fora do painel, no ambiente real do consumidor. Defina `FILTRO_API_BASE_URL` com a origem do app, sem barra final (ex.: `https://app.exemplo.com`), e `FILTRO_API_TOKEN` com o segredo de teste no terminal. A simulação administrativa não recupera o segredo do token e não comprova a rede do consumidor.

Ao trocar permissão, operação ou credencial, parâmetros e resposta são limpos. A navegação preserva a seleção na URL, mas nunca o ID consultado, a resposta ou o segredo. Tokens antigos não ganham permissões; use outro token ou rotacione quando necessário.

O painel lista status efetivo, prefixo/últimos quatro caracteres, escopos, projetos, validade, último uso, linhagem de rotação e consumo recente. A trilha administrativa registra criação, redução, troca do modo de escrita, teste, rotação e revogação. Os logs de uso (`ApiRequestLog`) guardam operação, escopo, template de caminho, status, resultado, contagens de linhas e bytes, duração, request ID, IP do cliente, user-agent (redigido), se foi simulação e filtros allowlisted. Headers, corpos, respostas, token e verificador não são persistidos. Os logs ficam 365 dias (`API_TOKEN_LOG_RETENTION_DAYS`) e são apagados pela rotina de retenção.

Uma edição só pode reduzir acesso. Para ampliar escopo, projetos, CIDRs, validade ou limites, use **Rotacionar**, armazene o novo segredo no cofre e encerre a sobreposição em até 60 minutos. **Revogar** é terminal e exige motivo; nunca cole o segredo no motivo.

O catálogo do painel contém os 198 modelos de negócio em 20 domínios. Há 62 permissões disponíveis, selecionáveis dentro de cada domínio, incluindo o escopo próprio de responsáveis e as operações do CRM, do Omni e do Conecta; os 44 candidatos sem contrato implementado continuam bloqueados. Campos e endpoints podem ser consultados na própria linha. Somente as projeções e arquivos explicitamente contratados são publicados. Tokens antigos não recebem permissões novas automaticamente: emita outro ou rotacione com as permissões desejadas.

O histórico interno dos ciclos de remobilização (`ProjectWorkflowCycle`) permanece reservado, incluindo as cópias de preparação, equipe e pós-job. Não há publicação desses registros por tokens de integração.

## Oportunidades quentes do PrismaCRM

O contrato de oportunidades sem número de projeto, exibição em Futuros e vínculo
no fechamento está em [PRISMACRM_OPORTUNIDADES.md](PRISMACRM_OPORTUNIDADES.md).

## Escritas do PrismaCRM no Efetivo

O PrismaCRM cria projetos e mantém fatos comerciais, situação comercial e documentos pela
`v1`, com token Bearer. As quatro escritas aceitam simulação (`Prefer: validate-only` ou token
`SIMULATE`), estão no Playground com corpo de exemplo e recusam parâmetros de consulta
(`400 UNKNOWN_PARAMETER`).

| Operação | Escopo | Recorte | Respostas |
|---|---|---|---|
| `POST /efetivo/projetos` | `efetivo.projetos.create` | exige todos os projetos | `201` com `status: "created"`; `200` com `already_exists` ou `updated` (nova revisão da mesma proposta); `409 PROJECT_CODE_CONFLICT` se o número já existe com outros dados |
| `POST /efetivo/projetos/{id}/fatos-comerciais` | `efetivo.projetos.fatos-comerciais.write` | projeto no recorte | `201` com `outcome: "CREATED"`; `200` com `UPDATED`, `REPLAYED` ou `IGNORED_OLDER`; `404` se o projeto está inativo ou fora da API; `409 WORKFLOW_NOT_STARTED`; `409 SOURCE_VERSION_CONFLICT` |
| `POST /efetivo/projetos/{id}/situacao-comercial` | `efetivo.projetos.fatos-comerciais.write` | projeto no recorte | `201` com `outcome: "CREATED"`; `200` com `UPDATED`, `REPLAYED` ou `IGNORED_OLDER`; `404` se o projeto foi excluído ou está fora da API; `409 SOURCE_VERSION_CONFLICT` |
| `POST /efetivo/projetos/{id}/documentos` | `efetivo.projetos.documentos.write` | projeto no recorte | `201` com `outcome: "CREATED"`; `200` com `CURRENT_UPDATED`, `REPLAYED` ou `IGNORED_OLDER` |

Corpos de exemplo, fictícios:

```json
{"code":"05776","name":"Projeto exemplo","clientName":"Cliente exemplo","clientCnpj":"12345678000195","proposalCode":"1234","revision":0,"location":"São Paulo"}
{"key":"CONTRACT_SIGNED","status":"CONFIRMED","reference":"Contrato 123","occurredOn":"2026-09-30","externalId":"crm-fact-123","sourceVersion":"1","sourceUpdatedAt":"2026-09-30T12:00:00.000Z"}
{"status":"LOST","reason":"Cliente desistiu da contratação","changedAt":"2026-12-10T12:00:00.000Z","dealId":"crm-deal-123","missionId":"crm-mission-123","missionNumber":"05776","externalUrl":"https://crm.exemplo.com/oportunidades/123","sourceVersion":"2","sourceUpdatedAt":"2026-12-10T12:05:00.000Z"}
{"type":"CONTRACT","title":"Contrato 123","externalId":"crm-doc-123","externalUrl":"https://crm.exemplo.com/documentos/123","sourceVersion":"1","sourceUpdatedAt":"2026-09-30T12:00:00.000Z"}
```

- Projeto: mesmo contrato do webhook de projetos (`code`, `name`, `clientName`, `clientCnpj`,
  `proposalCode`, `revision`, `location` e `clientSegment` opcional). Reenviar os mesmos dados
  não duplica; uma revisão maior da mesma proposta atualiza o projeto.
- Fato comercial: `key` é `COMMERCIAL_PROPOSAL_CREATED`, `TECHNICAL_PROPOSAL_CREATED`,
  `PROPOSAL_ACCEPTED`, `PURCHASE_ORDER_RECEIVED`, `CONTRACT_SIGNED`,
  `COMMERCIAL_REGISTRATION_READY`, `MEASUREMENT_TERMS_DEFINED` ou `BILLING_TERMS_DEFINED`;
  `status` é `PENDING`, `CONFIRMED` ou `NOT_APPLICABLE`. Exige a gestão do projeto iniciada no
  Efetivo. Um fato novo ou alterado retira a autorização de mobilização, que precisa ser
  dada de novo.
- Situação comercial: avisa que, depois de o projeto existir, a venda deixou de valer no CRM.
  `status` é `LOST` (perdida), `DISCARDED` (descartada), `REOPENED` (negociação reaberta),
  `POSTPONED` (negociação adiada), `CANCELLED` (missão cancelada), `DELETED` (oportunidade
  excluída) ou `WON` (vale de novo).
  Não arquiva nem cancela nada: o projeto ganha um aviso no Acompanhamento até um gestor
  escolher **Arquivar projeto** ou **Manter projeto**, e uma notificação para quem acompanha
  projetos. `WON` limpa o aviso. Aceita projeto inativo ou arquivado, desde que não excluído.
  Aqui a versão é só `sourceVersion`, um inteiro crescente por missão.
- Documento: `type` é `COMMERCIAL_PROPOSAL`, `TECHNICAL_PROPOSAL`, `PURCHASE_ORDER`, `CONTRACT`,
  `DRAWING`, `SPECIFICATION`, `CERTIFICATE`, `CLIENT_REQUIREMENT`, `TECHNICAL_EVIDENCE` ou
  `OTHER`. Envia referência e link, não o arquivo.
- Versões: a ordem é `sourceUpdatedAt` e, em empate, `sourceVersion` (comparação numérica).
  Versão mais antiga que a gravada é ignorada (`IGNORED_OLDER`); a mesma versão com os mesmos
  dados é `REPLAYED`. No fato comercial, a mesma versão com dados diferentes retorna
  `409 SOURCE_VERSION_CONFLICT`.

`GET /efetivo/projetos/{id}/status` (escopo `efetivo.projetos.status.read`) devolve o resumo
operacional de um projeto ativo para o CRM: etapa, versão do workflow, datas planejadas,
prontidão comercial, gates de mobilização e encerramento, pendências abertas e críticas
(só contagem) e avanço. Não aceita filtros. A coleção equivalente para o Omni está em
**Dados de projetos para o Omni**. Contrato de origem:
[prisma-crm-integration.md](../specs/016-gestao-projetos-efetivo/prisma-crm-integration.md).

## Omni — Entrega B

Consultas aditivas em `/api/integracoes/v1`; envelope e paginação permanecem em
`schemaVersion: 1.0`. Todos os recursos abaixo respeitam o recorte do token antes
da paginação e aceitam `updatedSince`, `projectId` ou `projectCode`, preservando
zeros à esquerda. Não envie os dois filtros de projeto juntos.

| Consulta | Escopo novo | Sensibilidade |
|---|---|---|
| `GET /efetivo/projetos/medicoes` e `GET /efetivo/projetos/{id}/medicao` | `efetivo.projetos.medicao.read` | INTERNAL |
| Valores adicionais na medição | `efetivo.projetos.medicao.valores.read` (exige o base) | FINANCIAL |
| `GET /omie/notas` | `omie.notas.read` | FINANCIAL |
| `GET /romaneios` | `romaneios.read` | INTERNAL |
| `GET /omie/projetos/pendencias` | `omie.pendencias.read` | FINANCIAL |
| `GET /logistica/descargas` | `logistica.descargas.read` | PERSONAL |
| `POST /logistica/descargas` | `logistica.descargas.create` | PERSONAL |

A consulta individual de medição aceita somente o ID no caminho, sem filtros.
Projetos sem medição retornam `SEM_MEDICAO`. As datas definem a situação:
`approvedAt` → `APROVADA`; `sentAt` → `ENVIADA`; `preparedAt` → `PREPARADA`.
`saldoPendente` compara aprovado com executado e é nulo quando faltar valor.
Sem escopo financeiro, `executedAmount`, `measuredAmount`, `approvedAmount` e
`currency` são omitidos. Com ele, valores são strings decimais ou nulos e currency
é `BRL`. Exemplo fictício de item sem escopo financeiro:

```json
{"projectId":"projeto-ficticio","projectCode":"00501","preparedAt":"2026-10-01T00:00:00.000Z","sentAt":"2026-10-02T00:00:00.000Z","approvedAt":null,"situacao":"ENVIADA","saldoPendente":true,"updatedAt":"2026-10-29T12:00:00.000Z"}
```

Notas usam a ligação exata `OmieInvoice.codigoProjeto = OmieProject.codigo`,
seguida de `OmieProject.projectId → Project.id`. Não há fallback por nome, OS ou
código parecido. Nota sem vínculo atual ou com projeto excluído não aparece,
mesmo com token ALL. `tipo` distingue NFSE, NFE e ND; CT-e fica separado.
`situacaoRecebimento` traduz RECEIVED/PARTIAL/OPEN/OVERDUE/UNKNOWN para
RECEBIDA/PARCIAL/EM_ABERTO/ATRASADA/DESCONHECIDA. `valor` é string decimal em BRL.
Reimportar snapshot idêntico não altera o watermark nem repete emissão.

Romaneios trazem saída e retorno (`tipo: SAIDA | RETORNO`), `data`, `emitidoEm`,
`quantidadeItens` (quantidade de linhas), `pesoCarga`, `unidadePeso` e `updatedAt`,
além de identificação/projeto. Peso é string decimal. Não incluem motorista,
placa, assinatura nem URL. `romaneios.itens.read` continua futuro.

Pendências incluem projetos zerados. Cada lado usa `{quantidade,valorEmAberto,
proximoVencimento}`; valores em BRL como string decimal, vencimento ISO/null.
Quitados e cancelados não contam. Um título parcial sem saldo conhecido torna
`valorEmAberto` nulo; não interpretar como zero. Exemplo fictício:

```json
{"projectId":"projeto-ficticio","projectCode":"00501","aPagar":{"quantidade":0,"valorEmAberto":"0.00","proximoVencimento":null},"aReceber":{"quantidade":1,"valorEmAberto":"100.01","proximoVencimento":"2026-11-01T00:00:00.000Z"},"atualizadoEm":"2026-10-29T12:00:00.000Z"}
```

O feed exige `eventos.read` mais o escopo de leitura da família:
`medicao.alterada`, `nota.emitida`, `nota.recebimento_alterado`,
`romaneio.emitido` (agora com `romaneios.read`), `pendencia.alterada` e
`descarga.confirmada`. Sem backfill. Notas mantêm ledger da primeira publicação
por nota/projeto mesmo após cancelamento e reimportação. Mudança de vínculo não
publica a nota no projeto anterior.

Descarga exige romaneio OUTBOUND e usuário ativo identificado univocamente por
e-mail, sem diferenciar caixa, com acesso ao projeto (líder, planejador, autorizado
explicitamente ou administrador global). E-mail sem acesso retorna 422
`CONFIRMING_USER_NOT_ALLOWED`. Datas futuras ou anteriores ao último marco são
rejeitadas. Parcial seguida de total preserva o histórico. TOTAL repetido reaproveita
a confirmação original; nova parcial após total retorna 409.

```http
POST /api/integracoes/v1/logistica/descargas
Authorization: Bearer <token>
Idempotency-Key: f68180e5-7c55-4b62-a74c-79feddd78329
Prefer: validate-only
Content-Type: application/json

{"romaneioId":"romaneio-ficticio","tipo":"TOTAL","confirmadaEm":"2026-10-29T12:00:00.000Z","confirmadaPorEmail":"lider@example.test"}
```

Simulação segue integralmente a spec 035: HTTP 200, `Preference-Applied:
validate-only`, `simulated: true`, operação `logistics.unloadings.create`, `would`
com romaneioId/tipo/confirmadaEm/confirmadaPorEmail, sem ID temporário. Token
SIMULATE força rollback mesmo sem Prefer. LIVE retorna 201 com id, romaneioId,
projectId, tipo, confirmadaEm, confirmadaPorEmail e requestId. Mesma chave/corpo
reproduz a resposta; corpo diferente retorna 409. Nenhum evento/recibo de domínio
é persistido pela simulação.

Na interface: **Efetivo → missão → Ver romaneios → Chegada e descarga**. Confirma
com o usuário da sessão e horário atual. Antes de confirmar, pode importar o CT-e
pelo ID conhecido no Omie e indicar uma NF do mesmo projeto. A importação consulta
`ObterCTe` em `/produtos/dfedocs/`, valida o XML e preserva número, emissão,
transportadora e referências de NF-e. A API Omie consultada não documenta listagem
de CT-es; `ListarNFeTransp` lista NF-e. Por isso, esta entrega usa importação
explícita por ID, sem descoberta automática. Referência oficial:
[ObterCTe](https://app.omie.com.br/api/v1/produtos/dfedocs/).

A leitura de descarga inclui `id`, `romaneioId`, `projectId`, `projectCode`, `tipo`,
`confirmadaEm`, `confirmadaPorEmail`, `updatedAt` e `cte` nulo ou
`{numero,emissao,transportadora}`. A confirmação captura o CT-e quando há exatamente
um vinculado; sem referência inequívoca, cte é nulo. Não infere transportadora.

US6 e as agregações de Gestão da US7 são acrescentadas no B6 abaixo. US8 e
descoberta automática de CT-e ficam para depois. US4 continua dispensada pelo Omni. As novas permissões exigem
concessão/rotação explícita; esta implementação não altera tokens reais nem publica.
Contrato completo: [delivery-b.md](../specs/034-api-omni-fase2/contracts/delivery-b.md).

## Omni — B6 Gestão

Consultas aditivas, disponíveis também no Playground. A entrega B6 trouxe cinco
(catálogo `2026-11-03.2`, OpenAPI `1.12.0`); a composição por serviço entrou depois
(veja a seção própria, adiante). Envelope `schemaVersion: 1.0`. Todas respeitam
projetos e escopos antes da paginação. Não alteram credenciais existentes.

| GET (base `/api/integracoes/v1`) | Escopo | Sensibilidade |
|---|---|---|
| `/acompanhamento/projetos/semanas` | `acompanhamento.progresso.read` | INTERNAL |
| `/acompanhamento/projetos/servicos` | `acompanhamento.progresso.read` | INTERNAL |
| `/acompanhamento/projetos/custos` | `acompanhamento.custos.read` | FINANCIAL |
| `/projetos/condicoes` | `projetos.condicoes.read` | INTERNAL |
| Diária e moeda nas condições | `projetos.condicoes.valores.read` (depende do anterior) | FINANCIAL |
| `/efetivo/alocacoes` | `efetivo.alocacoes.read` | INTERNAL |
| `/ponto/projetos/semanas` | `ponto.resumos.read` | INTERNAL |

Filtros comuns: `projectId` OU `projectCode`, `updatedSince` ISO, `limit`, `cursor`
e `snapshotAt`. G1/G5 aceitam `weekStart=2026-09-28` (segunda-feira) OU
`from=2026-09-28&to=2026-10-11` (datas inclusivas, até 12 semanas). Semana padrão
é a atual em `America/Sao_Paulo`; de segunda a domingo, parcial na semana atual.
Datas inválidas, semanas futuras e combinações incompatíveis retornam 400.
O cursor mantém período, política e escopos. Não reutilize com outro token/filtros.

Avanço semanal usa o histórico diário do mesmo serviço do detalhe. `avancoInicio`
é o último avanço anterior à segunda; `avancoFim`, o último até domingo ou a data
da leitura. Sem registro anterior, null. RDO/ponto usam datas civis; o histórico
manual existente usa o dia UTC de `recordedAt`, preservado para paridade com o
painel (um registro após 21h de São Paulo pode cair no dia UTC seguinte).
`metaPontos` usa a última revisão válida da semana; metas repetíveis seguem o
resolvedor do painel. Projeto precede o grupo ativo; `metaDefinidaPor` é
`PROJETO`, `GRUPO` ou null. Meta estruturada sem `plannedPctPoints` retorna null.

O campo aditivo `meta` entrega o comparativo de `buildWeeklyProgressComparison`,
na unidade cadastrada, com os rótulos e descrições compartilhados com o painel.
É null quando não há meta; contém `situacao`, `rotuloSituacao`, `emAndamento`,
`periodoInicio`, `periodoFim`, `regra`, `cenario`, `atingimentoPct`, `itens` e
`colaboradoresPorDia`. Cada item conserva tipo, serviço, unidade, base,
`valorCadastrado`, `planejado`, `realizado`, `diferenca`, `resultado`,
`pendenciasBase` (códigos) e `descricao`. Presença traz apenas
`{data,planejado,presentes}` por dia contratado, sem pessoas identificáveis;
`presentes: null` significa dia futuro ou sem base confirmada. Não interpretar
como zero. Sem meta de presença, a lista é vazia.

A contagem pode atravessar semanas civis. Use `meta.periodoInicio/periodoFim`,
sem derivá-los de `weekStart`. Um período ainda não iniciado pode ser PLANNED
mesmo na semana atual. Semanas futuras continuam recusadas. `metaPontos` e
`metaDefinidaPor` preservam o contrato anterior. Quando a regra vem do grupo,
o realizado continua restrito ao projeto da linha, sem agregar outros membros.
A API não é uma consulta de totais do grupo.

Releia as últimas quatro semanas a cada 30 minutos: o realizado muda com os
RDOs sem evento novo. `acompanhamento.meta_alterada` cobre edições de meta.
Os dados são carregados em lote por página, reutilizando os serviços do avanço.
Exemplos completos de p.p., listas E/OU, cenário, base produtiva pendente e
presença estão no [contrato B6](../specs/034-api-omni-fase2/contracts/delivery-b6.md#g1--meta-na-unidade-cadastrada).

Exemplo fictício de item G1 sem meta cadastrada:

```json
{"projectId":"projeto-ficticio","projectCode":"00501","weekStart":"2026-09-28","avancoInicio":10,"avancoFim":25,"metaPontos":null,"metaDefinidaPor":null,"meta":null,"revisao":null,"updatedAt":"2026-11-03T12:00:00.000Z"}
```

`revisao`, quando existe, tem `concluidaEm`, `pendencias` (quantidade) e
`itens:[{codigo,rotulo,ok}]`, com os checks/rótulos do filtroAPP. Conclusão legada
continua válida quando anterior à inclusão de um check. Nota livre e identidades
do revisor/autor não são publicadas.

Custos vêm do **detalhe** do Acompanhamento: total = `consumo.gasto` +
`maoDeObra.custo`, incluindo offshore. `porCategoria` traz os quatro agregados
visíveis no detalhe: `COMPRAS_OMIE`, `ESTOQUE`, `CUSTOS_MANUAIS`, `MAO_DE_OBRA`.
Reutiliza exclusões de salário, categorias desmarcadas e substituição de químicos
do Omie pelo estoque líquido de devoluções. Inclui categorias administrativas
como a visão de gestor. Sem lançamentos ou custos por pessoa.
O orçamento selecionado é o da versão 1, independentemente da marcação de vitória (`selectionStatus` UNKNOWN/CHOSEN/LOST); sem seleção, `orcamento` e
`consumoDoCusto` são null. Os previstos seguem o detalhe, incluindo adicionais
selecionados e percentual da proposta; **podem diferir do ProjectBudget bruto e
do card**. `consumoDoCusto` é o percentual inteiro arredondado do detalhe, null
se previsto ausente ou <=0. `ate` é a data da leitura em São Paulo; a cobertura
do ponto pode ser anterior. Projetos sem proposta vinculada também têm realizado,
calculado pelo mesmo serviço; nenhum orçamento é inventado.

```json
{"projectId":"projeto-ficticio","projectCode":"00501","orcamento":{"precoVenda":"2000.00","custoPrevisto":"1000.00","margemPrevista":50,"diasPrevistos":20},"custoRealizado":{"total":"620.00","porCategoria":[{"codigo":"COMPRAS_OMIE","rotulo":"Compras (Omie)","valor":"200.00"},{"codigo":"ESTOQUE","rotulo":"Estoque (químicos/filtros)","valor":"80.00"},{"codigo":"CUSTOS_MANUAIS","rotulo":"Custos manuais","valor":"40.00"},{"codigo":"MAO_DE_OBRA","rotulo":"Mão de obra","valor":"300.00"}],"ate":"2026-11-03"},"avancoFisico":45,"consumoDoCusto":62,"currency":"BRL","atualizadoEm":"2026-11-03T12:00:00.000Z"}
```

Condições: `permanenciaPrevistaDias` vem de `ProjectBudget.plannedDays` versão 1
selecionada; fallback na `CommercialProposal.plannedDays` exatamente vinculada por
`sourceProposalCodBd`. Sem vínculo, null. Com o escopo financeiro adicional,
`diariaStandByEquipamento` vem de `components.diariaEquipamento` dessa mesma
proposta (string decimal/null) e `currency` é BRL. Sem ele, ambos são **omitidos**.
Esta é a única extensão de escopo/campos em relação ao prompt, para proteger
valores em reais. Não depende de `comercial.*` nem seleciona uma revisão posterior.

```json
{"projectId":"projeto-ficticio","projectCode":"00501","permanenciaPrevistaDias":20,"updatedAt":"2026-11-03T12:00:00.000Z"}
```

Alocações: `id`, `projectId`, `projectCode`, `collaboratorId`, `funcao`,
`mobilizacao`, `desmobilizacao`, `updatedAt`, `deletedAt`. Somente plano oficial
ativo e missão confirmada, não excluída. Inclui tombstones de alocação. Datas
civis/null da alocação, sem expandir ciclos. Nome/CPF/salário/contatos ficam fora.

Ponto: `projectId`, `projectCode`, `weekStart`, `minutosNormais`,
`minutosExtra70`, `minutosExtra100`, `minutosNoturnos`, `pessoas`, `atualizadoEm`.
Reutiliza merge de imports, atribuição analítica, aliases e ajustes por dia do
motor existente; extras genéricos respeitam o teto mensal. Minutos efetivos, sem
piso financeiro de 8h48; podem ser fracionários por rateio. Sem identificação de
pessoas. **Projeto/semana com menos de duas pessoas com minutos apropriados é
omitido**, antes da paginação. Não há complemento mensal que permita inferi-lo.

```json
{"projectId":"projeto-ficticio","projectCode":"00501","weekStart":"2026-09-28","minutosNormais":960,"minutosExtra70":120,"minutosExtra100":60,"minutosNoturnos":240,"pessoas":2,"atualizadoEm":"2026-11-03T12:00:00.000Z"}
```

G1/G2/G5 usam watermark da leitura calculada: `updatedSince` pode retornar linhas
sem mudanças, evitando perda quando fonte/configuração muda. Snapshot não
reconstrói estado histórico das fontes/custos. G3/G4 usam carimbos persistidos.
Faça reconciliação completa periódica para alterações de vínculo/visibilidade e
para semanas que passaram a ser omitidas por privacidade.

Feed: `eventos.read` mais `acompanhamento.progresso.read` para
`acompanhamento.meta_alterada` e `acompanhamento.revisao_concluida`;
`eventos.read` mais `efetivo.alocacoes.read` para `alocacao.alterada`.
Eventos são gravados na mesma transação, sem backfill. Metas de grupo geram um
evento por projeto, sem lista de membros. Edição apenas de nota de revisão não
republica conclusão. Sem eventos novos de custos/ponto.

Contrato: [delivery-b6.md](../specs/034-api-omni-fase2/contracts/delivery-b6.md).

## Omni — composição do avanço por serviço (24/11/2026)

`GET /api/integracoes/v1/acompanhamento/projetos/servicos` retorna uma linha por
projeto autorizado, no envelope paginado habitual (`items`, `page`,
`generatedAt`, `schemaVersion: "1.0"`, `requestId`). Disponível no Playground,
catálogo `2026-11-24.1` e OpenAPI `1.16.0`. Usa o escopo existente
`acompanhamento.progresso.read`.

Aceita `projectId` OU `projectCode`, `limit`, `cursor`, `snapshotAt` e
`updatedSince` (também `updated_since`, como alias; envie somente um deles).
Datas inválidas, filtros incompatíveis e cursores de outro token/filtros
retornam 400. O acesso a projetos fora do recorte retorna 403.

```json
{"projectId":"projeto-ficticio","projectCode":"5850","avancoTotal":62.5,"servicos":[{"escopo":"Escopo 1","servico":"LIMPEZA_QUIMICA","rotuloServico":"Limpeza química","equipamento":"UH-01","avancoPct":80,"unidade":"UN","rotuloUnidade":"un","previsto":5,"realizado":4,"sistemas":2}],"updatedAt":"2026-11-24T12:00:00.000Z"}
```

`servicos` usa a mesma projeção compartilhada com os cartões de **Composição do
avanço** do detalhe, com recorte por grupo de escopo e por equipamento quando
há unidades SISTEMA/MANGOTE ligadas. Os demais sistemas permanecem em um cartão
por serviço; sem unidades ligadas, usa os totais do serviço. `escopo` e
`equipamento` são null quando não se aplicam. `sistemas` é a quantidade de linhas
usadas pelo cartão, como na tela.

`avancoPct` conserva o percentual do cartão, inclusive valores acima de 100%,
ou null quando não há base. `unidade`, `rotuloUnidade`, `previsto` e `realizado`
são null quando as quantidades estão incompletas ou usam unidades incompatíveis.
`avancoTotal` é o percentual oficial do detalhe, incluindo a opção de avanço
manual e o modelo por dias trabalhados; não é uma média dos cartões. Sem
composição calculada, `servicos: []`; sem percentual oficial, `avancoTotal: null`.
Não publica nomes de pessoas, notas, descrições livres nem sistemas individuais.

Como nos demais agregados de Gestão, `updatedAt` é o watermark da leitura, igual
a `page.snapshotAt`. `updatedSince`/`updated_since` pode repetir projetos, para
capturar também alterações apenas no RDO ou no escopo sem mudança em
`Project.updatedAt`. O consumidor deve substituir a composição do projeto a cada
leitura. O cursor mantém o watermark e a política de acesso; o snapshot não
reconstrói versões históricas das fontes. Releia periodicamente os projetos de
interesse para atualizar os cartões.

## Recusas de serviço por segurança no RDO (07/12/2026)

`GET /api/integracoes/v1/rdo/recusas-seguranca` lista os RDOs em que algum serviço deixou de
ser feito porque o colaborador o recusou por risco à segurança (direito de recusa). Disponível no
Playground, catálogo `2026-12-07.1` e OpenAPI `1.17.0`. Exige `rdo.relatorios.read` e o escopo
novo `rdo.recusas.read`; operação `operational.ReportSafetyRefusal.list`.

Cada item é um RDO (`id` é o do relatório), com os mesmos campos de identificação de
`/rdo/relatorios` (`projectCode`, `reportNumber`, `reportDate`, `status`...) e a lista
`safetyRefusals`. Cada recusa traz `serviceType` (`limpeza`, `pressao`, `flushing`, `filtragem`,
`mecanica`, `inibicao` ou `outro`; trate valor desconhecido como `outro`), `serviceName` (nome
exibido no RDO), `reason` (relato, obrigatório no formulário) e `collaborators`.

```json
{"id":"relatorio-ficticio","createdAt":"2026-12-07T12:00:00.000Z","updatedAt":"2026-12-07T18:30:00.000Z","projectId":"projeto-ficticio","reportType":"RDO","sequenceNumber":12,"status":"APPROVED","reportDate":"2026-12-07T12:00:00.000Z","reportNumber":"RDO 12","projectCode":"9001","projectName":"Projeto fictício","safetyRefusals":[{"id":"recusa-ficticia","serviceType":"pressao","serviceName":"Teste de pressão","reason":"Linha sem bloqueio confirmado; a PT não foi liberada.","collaborators":[{"id":"colaborador-ficticio","name":"Pessoa Fictícia"}]}]}
```

- **Quem recusou** é dado pessoal: `collaborators` vem preenchido só com `rdo.equipe.read`; sem
  ele, vem `null` (a recusa continua listada).
- **Estados**: só RDOs aprovados; com `rdo.relatorios.todos.read`, também `PENDING`, `RETURNED` e
  `SIGNED`.
- **Filtros**: `projectCode` ou `projectId`, `updatedSince`, `snapshotAt`, `limit` e `cursor`,
  como nas demais coleções operacionais.
- **Remoção**: se a recusa for desmarcada numa revisão, o RDO sai da lista; `updatedSince` não
  avisa a saída. Reconcilie com uma leitura completa periódica.

O mesmo registro aparece no documento do RDO, na tabela **RECUSA DE SERVIÇO POR SEGURANÇA**,
logo depois do DDS (sem recusa, a tabela não sai).
