# RH — Conecta → FiltroAPP

Implementação do receptor baseada na [resposta do Conecta de 11/11/2026](integracoes/conecta/integracao-rh-filtroapp.md) e no [OpenAPI de leitura recebido](integracoes/conecta/integracao-rh-filtroapp-openapi.yaml). O contrato do receptor integra o [OpenAPI do FiltroAPP](../specs/015-api-token-playground/contracts/openapi.yaml).

## Pré-admissão e datas

Decisão acordada com o responsável pelo FiltroAPP em 13/11/2026:

- `PRE_ADMISSION` aceita admissão prevista, inclusive futura, ou `null`.
- Quando `admissionDate=null`, o cadastro usa provisoriamente o dia do **primeiro recebimento do vínculo** no fuso `America/Sao_Paulo`. `occurredAt` não é a data de recebimento.
- A referência é persistida antes de resolver dependências. Reenvios, novas revisões sem data, reinícios e recuperação por feed não a alteram.
- O estado original do Conecta continua com `admissionDate=null`; o cadastro local marca `admissionDateProvisional=true`.
- Se a ocorrência de cargo também vier com `effectiveDate=null`, sua vigência acompanha essa referência. Quando vier a admissão oficial, a vigência derivada acompanha a data oficial. Uma vigência expressamente informada pelo RH permanece a informada.
- `ACTIVE` e `TERMINATED` exigem admissão oficial. O calendário não ativa a pessoa. A ativação é um novo evento de RH para o mesmo `employmentId`.
- Recontratação mantém a pessoa e cria outra referência no novo vínculo. Correções de vínculos anteriores ficam no histórico.
- O app identifica a pré-admissão e pede confirmação para mobilizar. A API também exige confirmação; a autoalocação não confirma essa condição automaticamente. Datas provisórias não geram alertas de férias.

**Adequação para o desenvolvedor do Conecta:** o OpenAPI recebido exige `role_change.effectiveDate` preenchida. O receptor aceita `null` para a ocorrência ligada à pré-admissão sem data, conforme a decisão acima; o emissor precisa permitir essa representação. Se o cargo já vier em `employment.currentJobRoleId`, o FiltroAPP já cria a referência provisória do cargo, mesmo antes da chegada da ocorrência.

## Recepção

`POST /api/integracoes/v1/rh/conecta/eventos`

- Bearer técnico existente, autorização `ALL`, escopo `rh.conecta.eventos.write`.
- `job_role_salary` exige também `rh.conecta.salarios.write`.
- `Idempotency-Key` obrigatório, igual ao `eventId`.
- `companyId` deve corresponder a `CONECTA_RH_COMPANY_ID`.
- Resposta `202 {receiptId, statusUrl, status, reasonCode?, receivedAt, requestId}`.
- `GET statusUrl` (`/api/integracoes/v1/rh/conecta/recebimentos/:id`), com Bearer, acesso `ALL` e escopo `rh.conecta.eventos.write`, retorna o estado atual. `PENDING` indica dependência ou conciliação pendente; `APPLIED` indica aplicação; `SUPERSEDED` indica revisão ultrapassada; `FAILED` indica evento inconsistente que não será aplicado sem correção na origem.
- Mesmo evento retorna o mesmo recibo e o mesmo recebimento inicial. Reutilizar evento ou revisão com outro conteúdo retorna `409`.
- Erros desse receptor usam `{error: {code, message}, requestId}`. Salários, CPF, tokens e corpos de eventos não integram a telemetria de requisições.
- `Prefer: validate-only` e credenciais `SIMULATE` executam o serviço com rollback, sem emitir recibo persistente.

| HTTP | `error.code` | Situação |
| --- | --- | --- |
| 400 | `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_MISMATCH` | Sem `Idempotency-Key` ou diferente do `eventId`. |
| 403 | `GLOBAL_ACCESS_REQUIRED` | Credencial sem acesso `ALL`. |
| 403 | `INSUFFICIENT_SCOPE` | `job_role_salary` sem `rh.conecta.salarios.write`. |
| 403 | `COMPANY_NOT_ALLOWED` | `companyId` diferente de `CONECTA_RH_COMPANY_ID`. |
| 409 | `EVENT_CONTENT_CONFLICT`, `REVISION_CONTENT_CONFLICT` | Mesmo evento ou mesma revisão com outro conteúdo. |
| 422 | `AGGREGATE_MISMATCH`, `SUPERSEDES_MISMATCH`, `CLINICAL_EVIDENCE_NOT_ALLOWED` | Tipo/ID incompatível com o agregado, ocorrência que substitui a si mesma ou evidência em ASO/toxicológico. |
| 503 | `INTEGRATION_NOT_CONFIGURED` | `CONECTA_RH_COMPANY_ID` não configurado. |
| 503 | `CONCURRENT_UPDATE` | Concorrência persistente após novas tentativas; reenviar o mesmo evento. |

`reasonCode` no recibo:

| `reasonCode` | Status | Significado |
| --- | --- | --- |
| `JOB_ROLE_PENDING` | `PENDING` | Cargo do vínculo ou do salário ainda não recebido. |
| `PERSON_PENDING` | `PENDING` | Conformidade de pessoa ainda sem vínculo conciliado. |
| `DEPENDENCY_PENDING` | `PENDING` | Troca de cargo aguardando vínculo ou cargo. |
| `SUPERSEDES_PENDING` | `PENDING` | `supersedesId` aponta para ocorrência ainda não recebida. |
| `FUTURE_ROLE_CHANGE` | `PENDING` | Troca de cargo com vigência futura, fora da pré-admissão; o job aplica quando a data chega. |
| `PERSON_MAPPING_AMBIGUOUS` | `PENDING` | CPF/matrícula com mais de um cadastro, CPF divergente ou cadastro já ligado a outra pessoa do Conecta. |
| `JOB_ROLE_MAPPING_CONFLICT` | `PENDING` | Outro cargo do Conecta já ocupa o mesmo cargo local, ou o nome colide com outro cargo. |
| `ROLE_HISTORY_CONFLICT` | `PENDING` | Já existe histórico local de cargo na mesma data. |
| `PERSON_EMPLOYMENT_MISMATCH` | `FAILED` | A troca de cargo cita pessoa diferente da do vínculo. |
| `SUPERSEDES_MISMATCH` | `FAILED` | A ocorrência substituída é de outra pessoa, vínculo ou cargo. |

Todos os cinco agregados são preservados, inclusive cancelamentos e revogações. Cargos são conciliados pela chave canônica do nome. Um cargo novo entra como não operacional e **Aguardando classificação**; receber vínculos ou trocas de cargo não o libera no Efetivo (ver [Classificação de colaboradores](workforce-classification.md)). Pessoas são conciliadas por CPF ou matrícula exatos e inequívocos. Nome não é chave de pessoa. Matrícula sem nenhum dígito (ex.: `"não tem"`) não é identificador: é ignorada na conciliação e não é gravada no cadastro; o emissor deve publicar `null` nesse caso. Sem correspondência cadastra-se uma pessoa com código local `COL-001`, seguindo o maior sufixo numérico já utilizado; códigos personalizados não entram nessa sequência. Uma pessoa já vinculada conserva seu código nas revisões, mesmo quando a grafia muda. O `personId` externo permanece em `ConectaRhPerson`. Correspondências ambíguas ficam pendentes, com `PERSON_MAPPING_AMBIGUOUS`, até a correção dos identificadores no cadastro. Os IDs externos ficam em tabelas de origem; não substituem os IDs locais.

Os salários alimentam parâmetros do cargo na vigência recebida, preservando os demais parâmetros de custo. Cada revisão recebida vira uma versão própria dos parâmetros; vale a maior revisão de cada ocorrência, e uma ocorrência substituída por outra (`supersedesId`) deixa de valer. Uma ausência de salário não cria valor zero. Um salário cancelado grava uma versão com salário-base vazio e a nota "Referência salarial cancelada pelo Conecta; regularização necessária". A partir dessa vigência, o custo de mão de obra fica sem parâmetros para o cargo (não volta ao valor anterior) e a consulta de salário por cargo da API responde `SALARY_REFERENCE_CANCELLED`, até chegar uma nova ocorrência ou ser cadastrado um parâmetro local com vigência igual ou posterior. Trocas de cargo canceladas ou substituídas removem somente o histórico de cargo criado pela integração. A conformidade é mantida por pessoa e seu status é recalculado para a data consultada.

## Documentação no planejamento das missões

A seleção da equipe e os cartões da equipe definitiva exibem os documentos, exames, treinamentos e certificados publicados pelo CONECTA. A consulta considera os períodos individuais e cada ciclo de participação; um item válido na mobilização que vence antes do fim do ciclo recebe aviso. O vencimento é inclusivo. O cadastro de colaboradores usa o mesmo painel.

- `GET /api/efetivo/planning/collaborators/rh?ids=...&date=YYYY-MM-DD&endDate=YYYY-MM-DD`: consulta até 100 colaboradores por período, com acesso ao Efetivo e sem cache HTTP. Informa vínculo ausente, ausência de itens, integração não configurada e última sincronização bem-sucedida. A tela agrupa pessoas pelo período e atualiza a consulta a cada minuto. Uma falha ou mais de 15 minutos sem sincronização bem-sucedida gera aviso.
- `GET /api/efetivo/planning/collaborators/:collaboratorId/rh?date=YYYY-MM-DD`: versão de um colaborador só, sem dados de evidência nem estado da sincronização.
- `GET /api/efetivo/planning/collaborators/:collaboratorId/rh/:itemId/evidence?revision=N`: resolve um link temporário novo por clique, usando a credencial de leitura somente no servidor. Confere empresa, pessoa, versão e revogação. O cliente recebe o link temporário e seu vencimento; o caminho autenticado e o token do CONECTA não aparecem no DTO de conformidade. ASO e toxicológico oferecem somente a situação de conformidade. A origem precisa usar `https` e o link recebido precisa vencer em até 10 minutos. Códigos de erro: `RH_EVIDENCE_NOT_PUBLISHED` (404), `RH_DOCUMENT_UPDATED` (409), `RH_CLINICAL_EVIDENCE_NOT_ALLOWED` (403), `RH_EVIDENCE_REVOKED` (410), `RH_EVIDENCE_UNAVAILABLE` (404/410 na origem), `RH_EVIDENCE_NOT_CONFIGURED` (503) e `RH_EVIDENCE_SOURCE_UNAVAILABLE` (502).

Quando `evidence=null`, a tela informa que o RH não publicou comprovante. A ação de abrir aparece quando a referência é publicada. Uma alteração de revisão exige atualizar a consulta; ausência, revogação e indisponibilidade da origem têm mensagens próprias.

Esta consulta apoia a conferência humana dos requisitos do cliente. Os checklists continuam manuais. A reabertura automática de confirmações e os alertas por vencimento permanecem como etapa posterior.

Onde a documentação aparece:

- **Efetivo › Colaboradores**: clicar na linha abre, logo abaixo do nome, a tabela de documentos (Documento, Tipo, Situação, Emissão, Validade, Comprovante) na data de referência. Clicar de novo fecha.
- **Efetivo › Quadro de equipes**: o balão de passar o mouse lista, abaixo das habilidades, os códigos dos documentos (NR-35, ASO…) coloridos pela situação na data do quadro. A consulta só é feita ao passar o mouse e fica em cache por 5 minutos. Ao clicar no colaborador, o diálogo de mobilização ganha a aba **Documentação e habilidades**, com a tabela de documentos no período da missão e a matriz completa de habilidades.

### Documentação exigida pelo projeto

Na etapa **Aguardando planejamento** do fluxo de gestão, o card **Documentação exigida dos colaboradores** registra quais documentos o cliente vai exigir de cada colaborador. O catálogo vem dos tipos já publicados pelo CONECTA, agrupados por Documento, Exame, Treinamento e Certificado. O planejador, o líder ou o gestor marcam os itens, e cada alteração gera o evento `collaborator_documents` no histórico do fluxo. O limite é de 60 itens. Códigos repetidos são recusados, e a comparação ignora maiúsculas e espaços.

A lista fica em `ProjectWorkflow.collaboratorDocumentRequirements` (JSON, migration `20261208120000_project_workflow_collaborator_documents`). `null` significa que ainda não foi informada; `[]` significa que nada foi exigido. Ela **não** entra na prontidão da documentação antecipada e não bloqueia etapas nem alocações.

Um colaborador está **apto** quando todos os tipos exigidos têm um item válido em todo o período consultado. Um item válido na data inicial que vence antes do fim conta como "vence no período" e não atende. A regra pura fica em `backend/src/lib/conecta-rh/document-fit-rules.js`. Colaborador sem vínculo com o CONECTA é tratado como sem documentos, então nunca aparece como apto; o diálogo de aptos do Acompanhamento informa quantos estão nessa situação.

- `GET /api/efetivo/planning/documentation/types`: catálogo de tipos publicados, com a quantidade de colaboradores que possuem cada um.
- `GET /api/efetivo/planning/documentation/projects`: projetos em andamento com documentação exigida cadastrada.
- `GET /api/efetivo/planning/documentation/fit?projectId=...&date=YYYY-MM-DD&endDate=YYYY-MM-DD&includeInactive=true|false`: avaliação de cada colaborador operacional visível no Efetivo, com os itens que faltam (`unmet`).
- `GET /api/acompanhamento/comercial/projetos/:projectId/colaboradores-aptos?date=YYYY-MM-DD`: colaboradores ativos aptos na data (padrão: hoje), para o botão **Colaboradores aptos** da aba Equipe do dashboard do projeto. Grupos e cópias de apresentação não exibem o botão.

Os filtros que usam a lista são opcionais e começam desligados. Eles só organizam a lista e não impedem selecionar outras pessoas:

- **Efetivo › Colaboradores**: seletor "Documentação em dia para o projeto".
- **Seleção da equipe da missão**: chave "Somente com a documentação do projeto em dia", exibida só quando o projeto tem documentação exigida. Cada cartão mostra se a documentação da obra está em dia ou o que falta.

## Preparação e homologação

O [roteiro de homologação](HOMOLOGACAO_CONECTA_RH.md) detalha as 12 etapas, os testes nas telas e os resultados esperados.

1. Aplicar as migrations `20261113100000_conecta_rh`, `20261117190000_conecta_rh_read_revision` e `20261118190000_salary_cancellation_history` e publicar API/worker da mesma versão. A segunda registra os agregados e o mapeamento de pessoas como fontes do cache derivado; recibos e cursores são metadados operacionais e não invalidam os cálculos financeiros. A terceira marca os salários já projetados com a referência do Conecta e grava como canceladas as ocorrências canceladas antes dela.
2. Configurar `CONECTA_RH_COMPANY_ID` com o UUID real da empresa, informado pelo Conecta.
3. Criar uma credencial técnica de RH com os escopos de eventos e, se desejado, de salário, ou rotacionar a credencial existente para ampliar os privilégios. Uma credencial `SIMULATE` não serve para ativar o envio real.
4. Para carga inicial e recuperação automática, configurar no backend `CONECTA_RH_API_URL` com a URL completa terminada em `/api/integracoes/filtroapp/v1` e `CONECTA_RH_READ_TOKEN` com o token de leitura emitido pelo Conecta. Não incluir segredos no frontend.
5. O worker executa `conecta-rh` a cada cinco minutos, somente com `CONECTA_RH_COMPANY_ID` configurado. Sem credencial de leitura, apenas reavalia as dependências dos eventos recebidos. Com a credencial, conclui todos os recursos do snapshot antes de gravar o watermark e depois consome o feed. Salários podem ser omitidos por falta de escopo. Cursores expirados iniciam outro snapshot; ausência em snapshot não exclui registros. Em produção, `CONECTA_RH_API_URL` precisa ser `https`, sem usuário, senha, query ou fragmento. Leituras com falha transitória (rede, prazo, 429/502/503/504) têm até três tentativas no mesmo ciclo; a criação do snapshot não é repetida. O alerta por e-mail só sai depois de `CONECTA_RH_ALERT_AFTER_FAILURES` ciclos seguidos com falha (padrão 3, ou 15 minutos). O registro do job guarda só um texto fixo, sem URL, token ou dado de origem.
6. Homologar pré-admissão sem data, data prevista futura, ativação, desistência, desligamento, recontratação, troca de cargo, correção de salário e revogação de conformidade. Verificar a consulta de status pelo Conecta antes de ligar o envio automático.

As credenciais reais, a publicação e a ativação do envio não são feitas por essa alteração de código.

## Atualizações de homologação de 16/11/2026

O responsável confirmou que a Engenharia também participa das equipes do Efetivo. A origem publica Operacional e Engenharia; `employment.isOperational` continua descrevendo o setor original e não determina sozinho a atividade local. Vínculos publicados em `ACTIVE`/`PRE_ADMISSION` ficam ativos. Os valores originais permanecem nas tabelas de origem. A liberação dos cargos no Efetivo por essa regra foi substituída em 18/11/2026 pela [classificação local](workforce-classification.md): receber um vínculo ou uma troca de cargo não torna o cargo operacional, e cargos novos ficam aguardando classificação do ADM.

Em conformidade, `issuedOn=null` é permitido: ausência de emissão não torna pendente um item já publicado como válido com vencimento conhecido ou sem prazo. O cálculo por referência preserva revogação, pendência e validade desconhecida, considera emissão futura quando informada e mantém o vencimento inclusivo.

O [resultado do lote 20261116-A](HOMOLOGACAO_CONECTA_RH_LOTE_20261116_A_RESULTADO.md) registra as verificações e correções publicadas no staging naquela rodada. A [conferência de 17/11](HOMOLOGACAO_CONECTA_RH_RESULTADO_20261117.md) confirmou a resolução dos impedimentos cadastrais, a conclusão da carga inicial, o feed real e as entregas do emissor. As [provas finais e o encerramento](HOMOLOGACAO_CONECTA_RH_PROVAS_FINAIS_20261117_RESULTADO.md) foram aprovados na VPS: A/B revogadas retornam `401`, a original retorna `200`, e o worker continua sem erros ou pendências. A homologação funcional está encerrada no staging.

## Respostas às perguntas do Conecta

O receptor suporta `employmentId` estável por período e preserva as limitações declaradas de histórico de cargo e piso, sem inventar períodos anteriores. CPF continua opcional no contrato e pode ajudar a conciliar cadastros existentes. `statusUrl` fornece `status` e, quando houver pendência, `reasonCode`, além dos identificadores do recibo.
