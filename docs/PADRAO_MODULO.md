# Padrao de modulo

Este documento define o formato minimo para novos modulos do FiltroAPP. A regra
principal e simples: modulo novo deve nascer com fronteira clara de backend,
frontend, permissao, teste e auditoria. O CI ja bloqueia parte desse padrao via
`npm run architecture:check`.

## Regras ja impostas pelo CI

O script `scripts/architecture-check.mjs` roda no check `Architecture` e reprova
PRs que violem estas regras:

- arquivos criticos nao podem crescer acima do budget atual:
  - `backend/src/routes/resources/reports.js`: 7186 linhas;
  - `frontend/src/pages/gestor/GestorPage.tsx`: 4581 linhas;
  - `frontend/src/pages/ReportDetailPage.tsx`: 2082 linhas;
  - `frontend/src/pages/collaborator/NewReportPage.tsx`: 1702 linhas;
- `backend/src/server.js` nao pode importar de `backend/src/routes`;
- arquivos de rota nao podem exportar jobs, queues, schedules ou processors;
- arquivo novo de dominio nao pode ser criado solto na raiz de `backend/src/lib/`;
- `shared/modules/registry.json` precisa ser valido, `frontend/src/modules/registry.generated.ts`
  precisa estar sincronizado e os enums `AppModule`/`ModuleRoleCode` do Prisma precisam
  conter o que o registry declara (ver "Permissoes");
- `backend/Dockerfile` precisa copiar `shared` e `backend/prisma.config.ts`, e o
  `docker-compose.local.yml` precisa montar `./shared` (o backend le o registry em runtime);
- nos `.tsx`/`.jsx` alterados no PR: `input` dentro de linha flex com `style` inline e
  `input` com placeholder como unico rotulo sao recusados;
- toda escrita da API de integracao v1 precisa de operacao no catalogo, executor
  transacional e caso de simulacao com rollback
  (`scripts/check-integration-write-simulation.mjs`).

Quando uma refatoracao reduzir um arquivo critico, o budget deve ser reduzido no
mesmo PR. O teto existe para impedir piora progressiva.

## Backend

Estrutura esperada para modulo novo:

```text
backend/src/routes/resources/<modulo>.js
backend/src/lib/<modulo>/
  access.js
  service.js
  audit.js
  jobs.js
  document.js
  notifications.js
backend/test/<modulo>.test.js
```

Arquivos opcionais devem ser criados apenas quando houver necessidade real. A rota
deve ficar fina: validar entrada, aplicar permissao e chamar servicos de dominio.

Toda rota montada em `backend/src/routes/index.js` precisa de contrato: declare-a com
`defineRoute` (`backend/src/lib/api-contract/registry.js`) e regere
`docs/api/openapi.internal.json` com `npm --prefix backend run contract:build`. O teste
`backend/test/internal-api-contract.test.js` reprova rota sem contrato e arquivo
desatualizado. Detalhes em [docs/api/README.md](api/README.md).

Nao colocar em rota:

- regra de negocio extensa;
- geracao de documento;
- envio de e-mail;
- job recorrente;
- sincronizacao com integracao externa;
- acesso direto a arquivo que deveria passar por helper de dominio.

Jobs vivem em `backend/src/lib/<modulo>/jobs.js`. O servidor pode importar jobs de
`lib`, nunca de `routes`.

## Frontend

Estrutura esperada para modulo novo:

```text
frontend/src/api/<modulo>.ts
frontend/src/hooks/use<Modulo>.ts
frontend/src/pages/<modulo>/<Modulo>Page.tsx
frontend/src/pages/<modulo>/components/
frontend/src/pages/<modulo>/utils/
frontend/test/<modulo>.test.mjs
```

Telas novas devem comecar pequenas. Se uma pagina passar de 700 a 900 linhas, o
modulo deve ser dividido antes de acumular mais fluxo na mesma tela.

Modulo com dashboard, tabelas, cards em grade ou formulario de multiplas colunas deve
usar o shell largo de desktop, seguindo o padrao de Equipamentos/Acompanhamento
(`.equip-page` ou equivalente documentado). Nao comprimir modulos operacionais no
container padrao de 420/540px quando houver largura disponivel.

No mobile, cards e grades devem caber na largura util da tela sem scroll horizontal de
pagina. Grades com largura minima visual devem usar padrao encolhivel, como
`minmax(min(100%, 280px), 1fr)`, e containers/filhos flex ou grid devem declarar
`min-width: 0` quando necessario. Valores longos, badges, links e linhas de acao
devem quebrar, truncar com ellipsis ou empilhar sem cortar bordas do card.

Abas, segmented controls e filtros que funcionam como abas tambem devem caber no
mobile. Use quebra de linha, grid responsivo, rolagem interna intencional ou troque por
`select`/menu mobile quando houver muitas opcoes. Rotulo longo nao pode aumentar a
largura da pagina.

Navegacao interna de modulo deve sobreviver ao refresh da pagina. Abas, secoes
laterais, filtros que funcionam como abas e detalhes que substituem a lista devem ser
representados por URL/query params (`?tab=...`, `?section=...`, `?project=...`) sempre
que nao forem sensiveis. Ao trocar para uma secao incompativel, limpar parametros
relacionados para evitar reabrir categoria/card antigo por acidente.

Campos selecionaveis (`select`, combobox, multiselect e dropdown de filtro) devem usar
o estilo compartilhado do app: borda, raio, padding, foco, disabled, erro e mobile
consistentes. Select nativo com aparencia crua do navegador e bloqueante em review.

Excecao de identidade portada (Principio VI da constitution): modulo que reproduz
fielmente um aplicativo ja aprovado pode manter a identidade visual de origem, desde que
declare a excecao na spec, escope todo o CSS sob uma raiz do modulo sem vazamento nos
dois sentidos, centralize paleta e medidas em custom properties prefixadas sem redefinir
tokens globais, e preserve os comportamentos obrigatorios (aria-invalid com mensagem,
estados de select, drag and drop compartilhado, navegacao em URL, tutorial de primeiro
acesso e ausencia de scroll horizontal no mobile). A excecao vale so para porte fiel;
modulo novo sem app de origem continua obrigado ao kit e aos tokens.

Formularios devem usar o estado visual compartilhado para obrigatorios vazios ou
invalidos. Ao tentar salvar, cada campo obrigatorio com erro deve ficar vermelho com
`.field-group.field-invalid`, mensagem `.field-error` abaixo do controle e
`aria-invalid` quando aplicavel. A validacao nativa do navegador nao substitui esse
padrao.

Reordenacao por drag and drop deve seguir o padrao compartilhado do app: handle dedicado
de arraste, placeholder com espaco e legenda da posicao atual, fantasma visual seguindo
o cursor/toque, reorganizacao ao vivo durante o arraste, cancelamento restaurando a ordem
inicial e persistencia apenas da ordem final ao soltar. Em mobile, o gesto deve funcionar
por Pointer Events ou mecanismo equivalente com `touch-action: none`; drag nativo do
navegador nao pode ser o unico suporte.

Funcao nova visivel ao usuario deve incluir divulgacao temporaria no padrao do app:

- card centralizado via Driver.js, no mesmo modelo usado para novidades como DDS;
- marcador "visto" em `localStorage`, por usuario e navegador;
- data-limite global exatamente 10 dias corridos apos a data de implementacao;
- depois da data-limite, o aviso nao aparece para ninguem, mesmo em primeiro acesso;
- tutorial guiado apontando os controles reais da funcao durante a mesma janela de
  10 dias e apenas no primeiro acesso do publico impactado.

Tutorial permanente de primeiro acesso e exigido para modulo novo. Funcao nova dentro
de modulo existente usa apenas campanha temporaria de novidade, nao onboarding
permanente.

Evitar misturar no mesmo arquivo:

- provider e hook compartilhado;
- componente React e constantes exportadas para outras telas;
- pagina, regra de negocio, normalizador de payload e UI repetida.

## Permissoes

Modulo novo deve nascer no registry compartilhado `shared/modules/registry.json`.
Esse arquivo e a fonte de verdade para:

- identificacao do modulo;
- roles publicas e codigos Prisma;
- card do hub;
- rotas principais;
- grupos de acesso usados pelo frontend;
- fallback de roles legadas.

Depois de alterar o registry, rode:

```bash
npm run modules:generate
```

O CI valida que `frontend/src/modules/registry.generated.ts` esta sincronizado
com `shared/modules/registry.json` e que os enums `AppModule` e `ModuleRoleCode`
do Prisma contem os valores declarados no registry.

Roles modulares seguem o formato `<modulo>:<papel>`: o validador do registry recusa
role publica que nao comece com o id do modulo. O scaffold cria `<modulo>:manager`
(Gestor) e `<modulo>:viewer` (Visualizador), com codigos Prisma `<MODULO>_MANAGER` e
`<MODULO>_VIEWER`. Papeis especificos usam nomes do proprio dominio, como
`romaneio:operator`, `epi:technician`, `assinaturas:user` ou
`efetivo:allocation-review`.

Evitar novas regras baseadas apenas em `MANAGER`, `COORDINATOR` ou `ADMIN`, exceto
quando a regra for realmente de administracao global.

## Scaffold

Para criar a estrutura inicial de um modulo, use:

```bash
npm run new:module -- <nome-do-modulo> --title "Nome do Modulo"
```

O nome vira o id do modulo (letras minusculas, numeros e hifen). `--title` e opcional;
sem ele, o titulo sai do nome. O scaffold cria:

- entrada em `shared/modules/registry.json`;
- arquivo gerado do frontend via `npm run modules:generate`;
- valores novos em `backend/prisma/schema.prisma`;
- migration SQL para `AppModule` e `ModuleRoleCode`;
- rota em `backend/src/routes/resources/<modulo>.js`;
- service inicial em `backend/src/lib/<modulo>/service.js`;
- teste backend inicial;
- API, hook, pagina e teste frontend iniciais;
- mount no `backend/src/routes/index.js`;
- rota no `frontend/src/modules/moduleRoutes.tsx`.

O scaffold entrega apenas a casca minima e segura. A regra de negocio real,
auditoria, documentos, jobs e testes do fluxo principal ainda precisam ser
implementados no PR do modulo.

A rota `GET /api/<modulo>/status` gerada usa `router.get` sem contrato. Antes do PR,
troque-a por `defineRoute` e rode `npm --prefix backend run contract:build`; sem isso o
teste de contrato da API falha (ver "Backend").

## Banco

Tabelas de modulo devem ter, quando aplicavel:

- `createdAt` e `updatedAt`;
- `createdByUserId`;
- status explicito;
- indices para filtros e listagens principais;
- soft delete quando exclusao fisica gerar risco operacional;
- tabela de auditoria para aprovacao, assinatura, exclusao, envio externo ou
  alteracao sensivel.

Campos `Json` sao aceitaveis para formularios dinamicos, mas o contrato do payload
deve ficar validado por schema e coberto por teste.

### Migrations (expand/contract)

Migrations so andam para frente, e a volta de versao do `deploy-prod.sh` troca o
codigo, nao o schema. Para a volta funcionar, **toda migration precisa ser
compativel com o codigo anterior** ("expand"). Mudancas que quebram o codigo
anterior ("contract") saem em um deploy separado, depois que nenhum codigo no ar
usa mais o que vai sumir.

| Quero... | Deploy 1 (expand) | Deploy 2 (contract, depois que o 1 estabilizou) |
|---|---|---|
| campo obrigatorio novo | `ADD COLUMN` opcional ou com `DEFAULT`; codigo passa a gravar; backfill | `SET NOT NULL` |
| renomear coluna/tabela | coluna nova + codigo grava nas duas e le da nova + backfill | `DROP COLUMN` da antiga |
| remover coluna/tabela/enum | codigo para de ler e gravar | `DROP ...` |
| mudar tipo | coluna nova com o tipo novo + gravacao dupla + backfill | `DROP` da antiga |

O teste `backend/test/migration-safety.test.js` (job obrigatorio `Backend`) recusa
migration nova com `DROP TABLE/COLUMN/TYPE/VIEW`, `RENAME` de tabela/coluna/enum,
`ALTER COLUMN ... TYPE`, `SET NOT NULL`, `DROP DEFAULT`, `ADD COLUMN ... NOT NULL`
sem `DEFAULT`, `TRUNCATE` ou `DELETE` sem `WHERE`, a menos que a primeira linha
declare a quebra com o motivo:

```sql
-- migration-safety: contract — coluna "role" sem uso desde o deploy de 2026-11-20 (substituida por "jobRoleId")
ALTER TABLE "Collaborator" DROP COLUMN "role";
```

`npm --prefix backend run migration:check` mostra a classificacao de cada
migration nova (indice unico e `CHECK` novos aparecem como aviso). No deploy, uma
migration contract pendente faz o `deploy/deploy-prod.sh` parar antes do build e
pedir `--allow-contract`. As migrations ate `20261117190000_conecta_rh_read_revision`
sao historico ja aplicado e ficam fora da regra.

## Ambiente

Variaveis de ambiente sao validadas em `backend/src/config/env.js` com Zod. O boot
deve falhar cedo quando:

- `DATABASE_URL` nao estiver configurado;
- variavel numerica ou booleana tiver valor invalido;
- em producao (`NODE_ENV=production`) faltar `TRUST_PROXY`, `ALLOWED_ORIGIN`,
  `SIGNATURE_TOKEN_SECRET` ou `SURVEY_TOKEN_SECRET`, ou `API_TOKEN_HASH_KEY_V1` tiver
  menos de 32 caracteres;
- em producao `TRUST_PROXY=true` for usado.

Modulo novo que exigir env propria deve adiciona-la ao schema, documentar no
`backend/.env.example` e incluir teste em `backend/test/env.test.js`. O teste
`backend/test/env-example-coverage.test.js` falha se uma variavel lida em `env.js` ou
por `process.env` em `backend/src` faltar no `.env.example`. Documente tambem a variavel
na tabela "Variaveis de Ambiente" do README.

## Testes e CI

Todo modulo novo deve ter teste no mesmo PR. A suite minima esperada e:

- backend: teste de permissao e teste do fluxo principal;
- frontend: teste de utilitario/hook quando houver transformacao de payload ou
  estado persistido;
- arquitetura: `npm run architecture:check`;
- backend: `npm test` (inclui o contrato da API, a cobertura do `.env.example` e a
  regra expand/contract das migrations);
- frontend: `npm run lint`, `npm test`, `npm run build` e
  `npm run performance:check` (depois do build).

A protecao da `main` exige os checks `Architecture`, `Backend`, `Frontend`, `Docker`,
`Database least-privilege role (PostgreSQL)`, os jobs de PostgreSQL por tema
(`Commercial contributions`, `PrismaCRM planning`, `Omni phase 2`,
`HTTP performance contracts`, `Conecta allocation`, `Notifications`, `RDO equipment`),
`E2E (real stack)` e `Docs in sync`. Nao fazer merge quando algum deles falhar.

`Docs in sync` (`scripts/check-docs-sync.mjs`) cobra documentacao no mesmo PR quando o
codigo muda um tema de `.github/docs-map.json`; sem mudanca de documentacao, a
descricao do PR precisa da linha `Documentação: não se aplica — <motivo>`. Ao criar
documentacao para um tema novo, acrescente a regra no mapa
(`docs/decisoes/2026-11-25-documentacao-no-mesmo-pr.md`).

## Definicao de pronto

Um modulo novo so esta pronto quando:

- segue a estrutura de pastas deste documento;
- usa permissao modular;
- nao aumenta arquivos criticos acima do budget;
- nao cria arquivo novo solto em `backend/src/lib/`;
- nao exporta job de rota;
- tem env validada quando precisar de configuracao;
- esta registrado em `shared/modules/registry.json` e com registry gerado;
- tem teste automatizado;
- passa no CI completo.

## Referência: módulo Assinaturas

`Assinaturas` é uma implementação de referência para módulos com documentos e uma superfície pública. A fronteira de domínio está em `backend/src/lib/assinaturas/`; a rota autenticada exige `assinaturas:user`, enquanto convite e validação têm contratos públicos mínimos e independentes.

Decisões reutilizáveis desse módulo:

- segredo público no fragmento do navegador, somente em memória, e enviado à API por header dedicado; nunca em path/query, log, telemetria ou auditoria;
- escrita de PDF original/final e prévias apenas em armazenamento gerenciado, com hash de integridade;
- operações pós-commit recuperáveis por claim, retry/backoff e jobs rastreados;
- exclusão que cruza banco e filesystem usa manifesto durável e quarentena com rollback/reconciliação;
- navegação interna usa `?doc=`, `?page=`, `?tab=` e `?status=`, limpando combinações incompatíveis;
- datas de negócio são exibidas com formatador compartilhado em `America/Sao_Paulo`;
- onboarding permanente via Driver.js é marcado por usuário no `localStorage`.

Na exclusão da conta proprietária (decisão D16 da feature), documentos não concluídos são excluídos e seus bytes passam por quarentena; documentos concluídos são preservados como órfãos, com o nome histórico e a auditoria intactos.


## Carregamento, cache e regressões de performance

Rotas novas usam imports dinâmicos. Seções, visualizadores de PDF, editores e
modais pesados carregam ao serem abertos, com estado de carregamento próprio,
foco, Escape e URL preservados. Consultas ficam habilitadas apenas para os
consumidores ativos; não antecipar dados de outra aba para disfarçar o download.
CSS exclusivo acompanha a rota ou componente; conservar a camada `legacy` ao
extrair estilos antigos para manter a precedência dos estilos do Design System.

O build gera um manifesto. `npm --prefix frontend run performance:check` soma
JS/CSS comprimidos e suas dependências estáticas. Toda entrada `*Page.tsx` tem
um limite padrão. Registrar as superfícies importantes e seus componentes adiados
em `frontend/performance-budgets.json`; alterações de limites exigem comparação
antes/depois e justificativa. Não avaliar apenas o chunk que leva o nome da página.

Novos consumidores podem usar `useUsefulQueryContent` junto das consultas que
alimentam seu primeiro conteúdo útil. Registrar um rótulo fixo em
`observability/pagePerformance.ts`, sem IDs, URLs, termos pesquisados ou dados
pessoais. A coleta fica desativada e é habilitada apenas na sessão de diagnóstico.
Distinguir conteúdo em cache visível de atualização de dados em segundo plano.

Caches precisam respeitar usuário, permissões, divisão e filtros. Dados de revisão
imutável devem representar todas as fontes utilizadas, inclusive escritas do worker;
`Project.updatedAt` isolado não representa alterações em medições. Históricos não
precisam ser reconstruídos em cada polling. Dados atuais devem refletir gravações
em outro navegador dentro do prazo do módulo, sem polling na página oculta.

O middleware `requestSourceContext` compartilha promessas de fontes somente durante
o mesmo GET/HEAD, por cliente Prisma e escopo de projetos. Escritas saem desse
contexto. Usar `loadRequestSource` para catálogos repetidos, conservando opções na
chave; isso não autoriza cache global de dados financeiros.

As respostas de cards, detalhe individual/grupo e colaboradores do ponto podem usar
`readAcompanhamentoResponse`, depois da autenticação, autorização e validação.
A chave inclui usuário, escopo, permissões financeiras e variante normalizada.
A versão transacional prefixa também os caches intermediários. O recurso exige a
migration `20261110230000_performance_read_revision` e fica desativado por padrão;
falha ao verificar a revisão retorna 503 sem servir uma resposta antiga.
Novas tabelas Prisma que possam alimentar essas respostas precisam do trigger
`performance_read_revision` na própria migration. O gate PostgreSQL compara a
cobertura com o schema inteiro; exclusões operacionais exigem justificar que os
dados não alimentam essas respostas. Não reutilizar esse cache para sessões, jobs
ou outras fontes excluídas. Ver [operação e aceite](PERFORMANCE_OPERACAO.md).

O cálculo mensal pode compartilhar `readMonthlyCostSnapshot` somente dentro de
GET/HEAD com revisão verificada. A chave inclui importação e escopo/canal de
projetos. O snapshot preserva `Map`, datas, precisão e referências internas com
serialização V8 em memória; cada consumidor recebe seu próprio grafo de objetos.
O limite adicional é de oito entradas/8 MiB, com até 2 MiB por entrada e 15 s.
Chamadores sem esse contexto, incluindo jobs e escritas, recalculam normalmente.
O cálculo compartilhado alimenta as projeções finais por usuário/permissão; nomes
ignorados continuam sendo metadados internos opcionais. Não persistir esse formato
nem recebê-lo de clientes. JSON permanece o formato dos DTOs HTTP.

Os catálogos de cargos/parâmetros, custos anuais e filtros de categorias usam
`readVerifiedCostSource` para compartilhar dados somente sob a mesma revisão
verificada, cliente Prisma, escopo/canal e opções. O limite conjunto adicional é
16 entradas/4 MiB, até 1 MiB por entrada e 15 s. Manter os resolvers fora do
snapshot e reconstruí-los para cada consumidor a partir de dados próprios.
Uma gravação externa deve provocar nova leitura sem limpar a memória da API.
Comparações com o caminho sem revisão precisam de uma referência nova: seus
caches legados por TTL não constituem uma referência sem cache após gravação.

Revisões de avanço usam chaves de objetos canônicas e tratam a coleção de serviços
realizados como sem ordem somente no digest. Preservar a ordem dos escopos,
histórico manual e arrays internos das medições. A canonização não reordena as
fontes entregues aos cálculos; incluir teste de revisão estável com retorno SQL
em outra ordem e revisão diferente após uma alteração real.

O relatório HTTP agrega `activePool`, amostrado uma única vez por intervalo global
com requisições ativas. Somar os máximos de cada requisição duplicaria observações
concorrentes e não mede a fração de intervalos sem fila. Logs antigos, sem essas
amostras, não permitem aceitar a meta de 95%.

Mudanças nesses contratos incluem testes comportamentais de requisições por aba,
revisão, gravação e visibilidade. Rodar `npm --prefix frontend run test:performance`,
além dos testes de domínio relevantes. O CI executa esses cenários com fontes
simuladas e o componente real; o aceite publicado ainda exige permissões, volume
e medições HTTP representativas, com pelo menos cem chamadas por cenário.

Sondagens de jobs só podem declarar `hasWork=false` com os mesmos critérios de
seleção do processador, incluindo retries e recuperação. A agregação de sondagens
vazias não agrega trabalho ou falhas e não exclui histórico. Retenção de `JobRun`
fica desativada sem prazo explícito; sua política e aplicação são operacionais.
