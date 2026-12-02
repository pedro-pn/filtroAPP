# Classificação de colaboradores

Administradores acessam **Administração → Colaboradores e classificação** (`/admin/workforce`).

O cadastro conserva todos os colaboradores. A participação em módulos operacionais é uma decisão local do filtroAPP, independente da situação do vínculo no RH e das permissões de login da conta.

| Classificação aplicada | EPI por padrão | Demais listagens por padrão |
| --- | --- | --- |
| Operacional | Permitido | Permitido |
| Não operacional | Permitido | Bloqueado |
| Aguardando classificação | Permitido | Bloqueado |

A aba **Visibilidade por módulo** permite ao ADM alterar esses padrões. A situação do vínculo, o acesso a projetos e as permissões do usuário continuam sendo verificados independentemente da classificação. A conferência de alocação é a exceção: mostra só operacionais e tem participação individual (ver abaixo).

## Administração

A página tem três abas: **Colaboradores**, **Padrões por cargo** e **Visibilidade por módulo**.

A aba **Colaboradores** permite buscar por nome, código e matrícula e filtrar por classificação, cargo, setor, situação (ativo/pré-admitido ou inativo), **Somente divergências com o Conecta** e **Somente habilitados offshore**. O filtro de cargo junta o cargo base e a variante "– Onshore/Offshore" do mesmo nível. O filtro offshore mostra só quem está em um cargo com essa marcação. A seleção em lote limita a alteração à página selecionada (até 100 pessoas na interface) e pode também atualizar o setor das pessoas selecionadas. A API aceita até 200 pessoas por transação.

Em **Padrões por cargo**, a classificação é aplicada às pessoas que herdam o cargo. Cada variante Onshore/Offshore continua sendo um cargo próprio nessa lista, com classificação própria. Uma classificação individual tem precedência. Escolher **Herdar padrão do cargo** remove a exceção individual. O setor é informativo e não concede participação automaticamente.

Toda alteração exige motivo e a versão que estava sendo visualizada. Um conflito de versão desfaz o lote completo. O histórico registra antes/depois, motivo, data e autor; o histórico individual deve ser consultado em conjunto com o do cargo quando há herança.

Os editores existentes de cargo continuam respeitando suas permissões. Ao alterar a opção Operacional, também atualizam a classificação local e o histórico. Alterações de nome, cor ou limite de permanência não classificam o cargo implicitamente.

## Visibilidade por módulo

Em **Visibilidade por módulo**, cada linha é uma listagem e cada coluna é uma classificação. O ADM pode permitir qualquer combinação, inclusive nenhuma classificação, separadamente para RDO e relatórios operacionais, planejamento e equipes do Efetivo, produtividade e ausências do Efetivo, Acompanhamento e ponto, supervisores de equipamentos, Romaneio e logística, API de integrações e EPI.

A interface apresenta o antes/depois antes de salvar, exige motivo e controla a versão da configuração. Uma edição desatualizada recebe `VISIBILITY_VERSION_CONFLICT`, sem gravar alterações parciais. **Restaurar padrão** apenas prepara o formulário; o ADM precisa salvar com motivo. O histórico registra a matriz anterior e a nova, o autor e a data.

A matriz é global e não altera a classificação de nenhuma pessoa. A API de integrações tem sua própria regra, aplicada também ao playground. A regra controla consultas, seletores e novas inclusões por ID. Na administração do cadastro e no vínculo de contas, todas as pessoas continuam disponíveis para revisão. Entregas e assinaturas de EPI já existentes permanecem acessíveis pelas permissões habituais.

A configuração é persistida na chave reservada `workforce.visibility.v1` de `EfetivoSetting`. Backend e worker carregam a matriz antes de iniciar e consultam a versão a cada cinco segundos. Cada requisição mantém uma configuração consistente; caches são separados por listagem e versão. Se uma atualização periódica falhar, o processo mantém a última configuração carregada e registra a falha. Uma configuração inválida impede a inicialização.

Restringir uma classificação no planejamento do Efetivo sinaliza as missões futuras ou em andamento afetadas para replanejamento. Não apaga equipes, documentos ou dias já conferidos. Mudanças na regra da API invalidam os cursores de paginação anteriores; o consumidor deve reiniciar a paginação.

## Participação na conferência de alocação

A conferência de alocação não aparece na matriz. Ela mostra somente colaboradores operacionais com a participação ativada em **Efetivo → Administração → Conferência**.

- A lista traz só operacionais, com função e vínculo (ativo, pré-admissão ou inativo). Quem tem acesso de consulta ao Efetivo vê a lista; só o gestor do Efetivo ou o ADM altera.
- Cada pessoa tem uma chave **Participa da conferência**, salva na hora. A alteração usa a versão do colaborador (`409 PARTICIPATION_VERSION_CONFLICT` se estiver desatualizada) e é registrada na atividade do Efetivo.
- Novos cadastros começam fora da conferência. A conferência respeita as datas do vínculo.
- Reclassificar alguém como não operacional tira a pessoa da conferência; os dias já gravados continuam armazenados.
- A exportação de alocações para o Conecta não depende dessa participação: segue a regra **API de integrações** da matriz (ver [INTEGRACAO_CONECTA_ALOCACOES.md](INTEGRACAO_CONECTA_ALOCACOES.md)).

## Rotas internas

- `/api/admin/workforce-classification` (somente ADM): `GET`/`PATCH /collaborators`, `GET /job-roles`, `PATCH /job-roles/:id`, `GET`/`PUT /visibility`, `GET /history?entityType=COLLABORATOR|JOB_ROLE|VISIBILITY&entityId=` (últimos 100 eventos) e `GET /collaborator-options` (todas as pessoas, para vincular contas).
- `/api/efetivo/administracao/conferencia/colaboradores`: `GET /` lista os participantes possíveis; `PATCH /:id` recebe `{ allocationReviewEnabled, version }`.

## Sincronização e restrições

O Conecta atualiza nome, cargo, vínculo e a classificação de origem separadamente. Receber um vínculo ou uma mudança de cargo nunca torna um cargo operacional automaticamente nem apaga exceções locais. Cargos novos recebidos sem regra local ficam aguardando classificação. Uma pessoa nova recebida como não operacional em um cargo local operacional aguarda revisão individual.

A política compartilhada em `backend/src/lib/collaborators/workforce-policy.js` aplica a matriz aos seletores, Efetivo, produtividade, equipes de relatórios, supervisão de equipamentos, EPI e consultas externas. Escritas autenticadas e integrações validam os IDs de colaboradores; os serviços de alocação, equipe, ausência e relatório também validam a política. A conferência de alocação usa sempre a classificação operacional, somada à participação individual. Administração do cadastro e recepção de RH conservam os dados de todos os setores. O Conecta não modifica a matriz definida pelo ADM.

Registros históricos e consultas financeiras que os utilizam não são excluídos ou recalculados por uma reclassificação. Missões futuras ou em andamento afetadas são sinalizadas para replanejamento. Alocações e documentos antigos permanecem armazenados.

## Implantação e revisão inicial

1. Fazer o backup habitual do banco antes da implantação.
2. Gerar o cliente Prisma e aplicar `20261118150000_workforce_classification`, `20261118160000_workforce_visibility` e `20261118170000_workforce_classification_read_revision` pelo fluxo normal de migrações (`prisma migrate deploy`). A última mantém a nova tabela de auditoria no mecanismo compartilhado de invalidação de cache. Backend, worker e frontend devem usar a mesma versão.
3. A migração recupera a classificação original dos agregados Conecta, restringe vínculos não operacionais, conserva cargos locais já não operacionais e registra a classificação inicial. Ela não remove colaboradores, entregas de EPI, dias conferidos ou alocações.
4. Revisar **Padrões por cargo**, os filtros **Aguardando classificação** e **Somente divergências com o Conecta**, e a aba **Visibilidade por módulo**, definindo as exceções de negócio no aplicativo. A migração da visibilidade mantém o padrão da tabela acima e preserva uma configuração já existente.
5. Depois da revisão, os consumidores externos devem reconciliar a lista completa e reler os períodos da conferência. Registros de classificações desabilitadas saem das consultas; dados já copiados no sistema consumidor precisam ser reconciliados por ele.
6. A participação na conferência vem de `20261124150000_allocation_review_participation` e `20261124190000_efetivo_review_participation`. A segunda mantém na conferência os operacionais que já participavam, retira os demais e faz novos cadastros começarem fora. Depois de aplicá-las, revisar a lista em **Efetivo → Administração → Conferência**.

O teste `backend/test/workforce-classification.integration.test.js` usa PostgreSQL WASM descartável com Prisma real, sem acessar o banco da aplicação. Ele executa a migração real e cobre herança, exceções, conflitos de versão, autorização HTTP, sincronização, replanejamento e preservação do histórico.

`backend/test/workforce-visibility.integration.test.js` usa o mesmo banco descartável para validar a migração da matriz, filtros e inclusões por ID em diferentes listagens, seleção vazia, cargos disponíveis, autorização do ADM, concorrência, auditoria, caches, propagação entre processos, API Bearer e invalidação de cursores.

`backend/test/allocation-review-participation.integration.test.js` e `backend/test/efetivo-review-participation-migration.test.js` cobrem a participação na conferência e a migração que a move para a administração do Efetivo.
