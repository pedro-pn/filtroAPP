# Filtrovali — Plataforma de Gestão de Campo

Aplicação web modular para a gestão operacional da Filtrovali. Nasceu como sistema de relatórios técnicos de campo e evoluiu para uma plataforma que reúne relatórios e projetos (RDO), manutenção e produção, acompanhamento financeiro, qualidade, planejamento de efetivo, logística de equipamentos, estoque, EPI, assinaturas e privacidade (LGPD). Os módulos são acessados por um hub central com controle de acesso por papel; integrações externas consultam dados autorizados por uma API somente leitura com tokens de menor privilégio.

## Índice

- [Visão Geral](#visão-geral)
- [Módulos](#módulos)
- [Stack](#stack)
- [Estrutura do Repositório](#estrutura-do-repositório)
- [Hub e Controle de Acesso](#hub-e-controle-de-acesso)
- [Funcionalidades por Módulo](#funcionalidades-por-módulo)
- [Tipos de Relatório](#tipos-de-relatório)
- [Integrações](#integrações)
- [API de Integrações e Playground](#api-de-integrações-e-playground)
- [Configuração do Ambiente](#configuração-do-ambiente)
  - [Desenvolvimento local (Node direto)](#desenvolvimento-local-node-direto)
  - [Desenvolvimento local (Docker)](#desenvolvimento-local-docker)
- [Validação e Testes](#validação-e-testes)
- [Deploy em Produção](#deploy-em-produção)
- [Variáveis de Ambiente](#variáveis-de-ambiente)
- [Banco de Dados](#banco-de-dados)
- [Geração de PDF](#geração-de-pdf)
- [Assinatura Interna](#assinatura-interna)
- [Scripts Utilitários](#scripts-utilitários)
- [Rotas da API](#rotas-da-api)

---

## Visão Geral

A plataforma centraliza o ciclo operacional da Filtrovali em módulos independentes. O fluxo original de relatórios permanece no núcleo:

1. Colaborador cria o relatório no campo.
2. Gestor revisa e aprova.
3. Cliente acessa o portal, visualiza e pode reprovar (com justificativa obrigatória) para revisão.
4. Relatório aprovado segue para assinatura eletrônica pelo sistema interno.
5. Relatório assinado fica disponível para download em PDF.
6. Ao arquivar o projeto, o cliente recebe uma pesquisa de satisfação NPS por e-mail.

Em torno desse núcleo, os demais módulos cobrem custos e previsto x realizado, RDOs de manutenção e produção, registros de qualidade, capacidade e alocação de efetivo, logística de equipamentos, estoque, entrega de EPI, assinaturas avulsas e atendimento a solicitações LGPD.

---

## Módulos

Cada módulo tem sua própria área na aplicação, papéis de acesso e prefixo de rota. Usuários enxergam no hub (`/modulos`) apenas os módulos para os quais possuem papel.

| Módulo | Prefixo API | Descrição |
|---|---|---|
| **Relatórios e Projetos (RDO)** | `/api/rdo` | Relatórios técnicos, aprovações, portal do cliente, projetos e estatísticas |
| **Manutenção e Produção** | `/api/rdo/operational-reports` | RDOs operacionais de manutenção e produção, aprovações, anexos e histórico |
| **Acompanhamento de Projetos** | `/api/acompanhamento` | Previsto x realizado, custos (mão de obra, EPI, estoque, Omie), cronograma |
| **Qualidade** | `/api/qualidade` | Melhorias, desvios, lições aprendidas, incidentes, evidências e naturezas |
| **Efetivo Operacional** | `/api/efetivo` e `/api/workforce` | Capacidade, missões, ciclos, alocações, calendários e produtividade |
| **Romaneio de Equipamentos** | `/api/romaneio` | Romaneios de saída/retorno, catálogo, checklist e notificações |
| **Estoque** | `/api/estoque` | Filtros, produtos químicos, lotes e movimentações |
| **Equipamentos** | `/api/equipamentos` | Cadastro, calibração, documentação técnica e notificações de equipamentos |
| **Liberação de EPI** | `/api/epi` | Fichas de entrega/devolução e assinatura por colaborador |
| **Assinaturas** | `/api/assinaturas` | Envio de PDFs, coleta de assinaturas avulsas, evidências e validação pública |
| **Privacidade (LGPD)** | `/api/privacy` | Solicitações de titulares e protocolos LGPD |
| **Gestão de Contas** | `/api/admin/accounts` | Administração inicial de usuários e acessos do hub |
| **Tokens de API** | `/api/admin/api-credentials` | Credenciais, escopos, restrições, consumo, auditoria e playground da API |

---

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + TypeScript 7 + Vite 8 |
| Estado / Fetching | TanStack Query v5 + Zustand |
| Formulários | React Hook Form + Zod |
| Roteamento | React Router v8 |
| Onboarding / tours | Driver.js |
| Backend | Node.js 22 + Express 5 |
| ORM | Prisma 7 (adapter `pg`) |
| Banco | PostgreSQL 16 |
| E-mail | Nodemailer (SMTP / Microsoft Exchange / Office 365) |
| PDF | LibreOffice headless (Linux) |
| Assinatura digital | Sistema interno |
| Integração financeira | Omie (contas a pagar/receber, categorias, projetos) |
| Proxy / SSL | Caddy (TLS e proxy externo) + Nginx (SPA e proxy interno) |
| Containers | Docker + Docker Compose |

---

## Estrutura do Repositório

```
.
├── backend/
│   ├── prisma/               # Schema, migrations e seed
│   ├── scripts/              # Utilitários de manutenção, imports e sync
│   ├── src/
│   │   ├── config/           # Variáveis de ambiente
│   │   ├── lib/              # Lógica de negócio por domínio
│   │   │   ├── acompanhamento/   # Custos, comercial, ponto, dashboards
│   │   │   ├── job-roles/        # Cargos e parâmetros de custo
│   │   │   └── ...               # email, PDF, assinaturas, estoque, romaneio…
│   │   ├── middleware/       # Auth e autorização por módulo/papel
│   │   ├── routes/
│   │   │   ├── index.js          # Montagem dos routers por módulo
│   │   │   └── resources/        # Rotas REST por recurso
│   │   └── app.js / server.js
│   ├── .env.example
│   └── Dockerfile
├── frontend/
│   └── src/
│       ├── api/              # Clientes HTTP por recurso
│       ├── auth/             # AuthContext, navegação e acesso por módulo
│       ├── modules/          # Registry de módulos e roteamento
│       ├── components/       # Componentes compartilhados e por módulo
│       ├── hooks/            # React Query hooks
│       ├── pages/            # Páginas por módulo e perfil (inclui hub)
│       ├── store/            # Zustand stores
│       └── utils/
├── shared/                   # Schemas e contratos compartilhados entre backend e frontend
├── deploy/
│   ├── nginx/                # Nginx interno: SPA + proxy para o backend
│   ├── INFRA-PROXY.md        # Integração com o proxy compartilhado externo
│   ├── PRODUCTION.md         # Guia detalhado de produção
│   ├── STAGING.md            # Guia de homologação
│   ├── BACKUP.md             # Backup e restore
│   ├── backup-prod.sh
│   └── restore-prod.sh
├── docs/                     # Documentação operacional e de integrações
├── specs/                    # Especificações spec-kit das features
├── Modelos/                  # Templates DOCX para geração de relatórios
├── docker-compose.yml        # Apenas PostgreSQL (dev Node direto)
├── docker-compose.local.yml  # PostgreSQL + backend em container (dev)
├── docker-compose.staging.yml # Homologação: PostgreSQL + backend + Nginx via Caddy/HTTPS
└── docker-compose.prod.yml   # Produção: PostgreSQL + backend + Nginx
```

O registry de módulos do frontend é gerado por `scripts/generate-module-registry.mjs` (`registry.generated.ts`) — não edite o arquivo gerado manualmente.

---

## Hub e Controle de Acesso

O acesso é organizado por **módulo** e **papel dentro do módulo** (`ModuleRole`), coexistindo com os papéis legados do módulo de relatórios.

### Papéis por módulo

| Módulo | Papéis |
|---|---|
| RDO | Gestor, Coordenador, Colaborador, Cliente |
| Qualidade | Gestor, Visualizador |
| Efetivo | Gestor, Visualizador |
| Acompanhamento | Gestor, Visualizador |
| Romaneio | Gestor, Operador |
| Estoque | Gestor, Visualizador |
| Equipamentos | Gestor, Visualizador |
| EPI | Técnico, Colaborador |
| Privacidade | Admin |
| Assinaturas | Usuário |

Manutenção e Produção usa permissões individuais de emissão (`SITE_RDO`, `MAINTENANCE` e `PRODUCTION`) em vez de papéis próprios do registry. A gestão de contas e tokens de API é restrita a administradores do hub.

### Perfis do módulo de Relatórios (RDO)

| Perfil | Descrição |
|---|---|
| **MANAGER** (Gestor) | Acesso total: gerencia projetos, colaboradores, usuários, aprova e solicita assinatura de relatórios |
| **COORDINATOR** (Coordenador) | Visão gerencial similar ao gestor, com restrições específicas em edição |
| **COLLABORATOR** (Colaborador) | Cria e edita relatórios de campo; visibilidade limitada aos projetos vinculados |
| **CLIENT** (Cliente) | Visualiza e avalia (aprova/reprova) os relatórios dos seus projetos via portal dedicado |

### Navegação

- O hub em `/modulos` lista apenas os módulos liberados para a conta.
- No primeiro login com mais de um módulo, o usuário é levado ao hub com um tutorial de boas-vindas.
- A plataforma memoriza o último módulo acessado por usuário e restaura na próxima entrada.
- Contas de cliente entram direto no portal (`/rdo/cliente`).
- Rotas legadas (`/gestor`, `/coordenador`, `/cliente`, `/home`, `/relatorios/...`) continuam válidas e são mapeadas para o módulo RDO.

---

## Funcionalidades por Módulo

### Relatórios e Projetos (RDO)

**Projetos**
- Cadastro com dados do cliente (nome, CNPJ, e-mails principal e CC, signatários)
- Categorização por segmento de cliente (`clientSegment`)
- Arquivamento e desarquivamento
- Controle de visibilidade (visível a colaboradores / somente gestor)
- Provisionamento automático de conta de cliente ao associar e-mail
- Disparo automático de pesquisa de satisfação ao arquivar

**Relatórios**
- Criação assistida com rascunho automático
- Múltiplos tipos (ver seção abaixo)
- Fluxo de status: `PENDING → APPROVED → SIGNED`, com retorno para revisão (`RETURNED`)
- Versionamento e log de auditoria dos relatórios
- Registro de **DDS (Diálogo Diário de Segurança) por turno** no RDO, com temas configuráveis
- Download individual ou em lote (ZIP) em PDF
- Anexos de fotos e arquivos (com conversão HEIC)
- Numeração sequencial por tipo e projeto
- Campos obrigatórios de diâmetro e comprimento por tubulação (RDO)
- Upload manual de RDO com dados operacionais (horas, equipes, colaboradores históricos)

**Portal do Cliente**
- Acesso sem VPN via usuário CNPJ
- Visualização de relatórios dos projetos vinculados
- Aprovação ou reprovação com **justificativa obrigatória**
- Identificação do cliente que reprovou (nome + e-mail) na notificação ao gestor
- Histórico de reprovações exibido por relatório

**Pesquisa de Satisfação (NPS)**
- Enviada automaticamente ao cliente por e-mail ao arquivar um projeto
- Link público com token criptografado, válido por 30 dias (`/survey/:token`)
- Tipos de pergunta: NPS (0–10), SCALE (1–5), SELECT, TEXT
- Perguntas configuráveis pelo gestor; lembretes automáticos com opt-out
- Notificação ao gestor quando respondida; follow-up: `OPEN`, `CONTACTED`, `RESOLVED`, `NOT_APPLICABLE`

**Dashboard NPS**
- Restrito a Gestor e Coordenador
- Filtros por ano, trimestre e mês
- Score NPS com benchmark, distribuição (Promotores / Neutros / Detratores), médias por pergunta e evolução mensal

**Dashboard de Estatísticas de Projetos**
- Restrito a Gestor e Coordenador
- Filtros: período (máx. 2 anos), projeto(s), segmento e status (ativo / arquivado / todos)
- Granularidade: dia, semana, mês, ano
- Métricas: dias executados, horas diurnas/noturnas, horas extras, dias e horas em standby, médias de colaboradores por RDO
- Breakdown por serviço: filtragem (volume de óleo em L), flushing/limpeza/pressão (tubulações por diâmetro em metros)
- Timeline gráfica e exportação CSV (resumo geral, por projeto, por serviço)
- **Relatório de alocação** de colaboradores com envio por e-mail a destinatários configuráveis

### Acompanhamento de Projetos

- Dashboard de **previsto x realizado** por projeto, com cronograma e escopo previsto (sistemas/serviços)
- Cards de projetos com barra de progresso de custo e histórico semanal de avanço
- **Custos de mão de obra (HH)** calculados a partir da importação do ponto, com perfis e parâmetros por cargo, teto de horas extras, rateio mensal, hospedagem e EPI
- **Custos manuais** lançados por projeto no dashboard
- Contabilização de **estoque** e **EPI** consumidos como custo do projeto
- Integração com o **Omie**: contas a pagar/receber e categorias de custo, com toggles por categoria e cálculo de impostos (INSS de NF, ISS/NFSe, motor de IRPJ e CSLL)
- **Importação comercial** de propostas e projetos, com unificação de projetos, grupos de missões (mesclar/desmesclar) e revisões
- Aba **Sede** (centro de custo) com filtros de período e resumo de custos pagos/pendentes
- Aba de **projetos futuros**, separação entre projetos em andamento e arquivados
- Histórico de vigências dos modelos de custo por cargo
- Custos restritos ao papel de Gestor do módulo

### Manutenção e Produção

- Emissão de RDOs operacionais de manutenção (`RDO_MAINTENANCE`) e produção (`RDO_PRODUCTION`)
- Controle de missão, equipe, atividades, itens de perfil, serviços de terceiros e períodos de parada
- Fluxo de revisão e aprovação, histórico de eventos e auditoria
- Anexos, evidências e geração dos documentos operacionais
- Permissões de emissão separadas por modalidade

### Qualidade

- Registros de melhoria, desvio, lição aprendida e incidente
- Cadastro de naturezas e classificação dos registros
- Fluxo de acompanhamento com responsáveis, prazos e status
- Evidências e anexos associados ao registro
- Consulta externa somente leitura, sujeita aos projetos e escopos autorizados no token

### Efetivo Operacional

- Planejamento de capacidade por missão e ciclo
- Demandas, alocações, contratações planejadas e cenários de efetivo
- Calendários de trabalho, feriados, ausências, disponibilidade e conflitos
- Indicadores de pessoas, missões e produtividade
- Integração com dados de ponto para acompanhamento operacional

### Romaneio de Equipamentos

- Romaneios de saída e retorno de equipamentos, com rascunhos
- Catálogo de itens sincronizável (com origem externa) e categorias
- **Checklist consolidado** no romaneio, com geração de PDF
- Itens extras de entrada/retorno e mapa de checklist
- Notificações por e-mail a destinatários configuráveis
- Geração de romaneio em PDF e DOCX

### Estoque

- Categorias e itens (filtros e produtos químicos), com ativação/desativação
- Controle de **lotes** e **movimentações** (entrada/saída) com motivos
- Estorno de movimentações
- Resumo de estoque
- Integração com o romaneio e com os custos do Acompanhamento

### Equipamentos

- Cadastro de equipamentos e categorias, com catálogo de unidades
- **Calibração** com certificados e notificações de vencimento
- **Documentação técnica** (upload e geração de documento por equipamento)
- Configuração de slots de equipamento no RDO
- Exibição de equipamentos no dashboard do projeto
- Destinatários e configuração de notificações

### Liberação de EPI

- Fichas de entrega e devolução por colaborador, com catálogo de EPIs
- **Assinatura por link público** (token), com geração de PDF assinado
- Solicitações de assinatura e log de auditoria
- Arquivamento de registros e edição de perfil do colaborador

### Privacidade (LGPD)

- Registro e acompanhamento de **solicitações de titulares** (acesso, exclusão, etc.)
- Verificação de identidade e controle de status das solicitações
- Autoatendimento: exportação de dados e pedido de exclusão pela própria conta
- Retenção de dados executada por script/job (dry-run e apply)

### Assinaturas Avulsas

- Envio de um ou vários PDFs, sem limite de quantidade e com até 200 MB por arquivo, com verificação SHA-256
- Preparação de lote com rolagem contínua, separadores sem sobreposição, navegação anterior/próximo, seleção direta e posições salvas para retomada
- Um único link por assinante reúne somente os documentos nos quais ele possui campos; uma confirmação aplica a assinatura a todos eles, com PDFs finais separados
- Biblioteca com um card por lote, PDFs listados dentro dele e convites centralizados por assinante, inclusive com status diferentes entre documentos
- Publicação e assinatura do conjunto em transações, com auditoria e finalização independentes por documento
- Convites individuais por e-mail ou cópia manual, com renovação, revogação, expiração e retry durável
- Link público recebido no fragmento da URL e enviado à API somente no header `X-Signature-Token`
- Finalização recuperável do PDF, página de evidências, código/QR e validação pública por hash
- Arquivamento, cancelamento e exclusão lógica com retenção de arquivos por 90 dias
- Exclusão de conta com quarentena recuperável dos documentos não concluídos e preservação dos concluídos sem proprietário
- Auditoria append-only e anonimização posterior de IP/User-Agent

Para habilitar os lotes em um ambiente existente, aplique as migrações com
`npm --prefix backend run prisma:deploy` e publique frontend, backend e as
configurações atualizadas do Nginx. Os arquivos Compose de produção, homologação e
desenvolvimento fixam `ASSINATURAS_MAX_PDF_MB=200`, prevalecendo sobre o limite de
20 MB de env-files antigos. Recrie os containers para aplicar a configuração;
apenas reiniciar um container existente não atualiza suas variáveis. Para executar
o backend fora do Compose, ajuste essa variável para `200` no ambiente do processo.

### E-mails Automáticos

- Autenticação do Exchange Online por OAuth2 app-only, sem senha da caixa ou interação de MFA ([configuração](docs/OUTLOOK_OAUTH2.md))
- Boas-vindas ao criar conta de cliente ou conta interna
- Novo projeto vinculado
- Relatório aprovado, reprovado ou revisado
- Convite e lembrete de pesquisa de satisfação; notificação ao gestor quando respondida
- Notificações de romaneio, calibração de equipamentos e assinatura de EPI
- Relatório de alocação de colaboradores
- Recuperação de senha e troca de e-mail

O relatório mensal de alocação é processado no dia 1º em `America/Sao_Paulo`,
referente ao mês anterior. A rotina verifica a data a cada hora e na inicialização
do worker. O envio manual também exige um mês encerrado; a consulta e o PDF
continuam disponíveis para o mês atual. Destinatários em `ERROR` podem ser
retomados sem repetir envios em `SENT`. Registros em `CLAIMED` não são retomados
automaticamente, pois um envio pode ter sido aceito pelo SMTP antes de uma falha
na gravação no banco.

O status mensal é `SENT` quando todos os destinatários ativos têm envio concluído,
`SENT_WITH_ERRORS` quando apenas parte foi concluída e `ERROR` quando nenhum foi
concluído. `SENT` registra o envio ao SMTP, sem confirmar recebimento na caixa postal.

### Usuários e Contas

- Gerenciamento de usuários, colaboradores e papéis por módulo pelo gestor
- Reenvio de credenciais e alteração de senha via token de recuperação
- Troca de e-mail com token de confirmação
- Segmentos de cliente configuráveis, usados como filtro nas estatísticas

---

## Tipos de Relatório

| Sigla | Nome |
|---|---|
| RDO | Relatório Diário de Obra |
| RTP | Relatório de Teste de Pressão |
| RLQ | Relatório de Limpeza Química |
| RCPU | Relatório de Contagem de Partículas e Umidade |
| RLM | Relatório de Limpeza Mecânica |
| RLF | Relatório de Flushing |
| RLI | Relatório de Inibição |
| RDO_MAINTENANCE | Relatório Diário Operacional de Manutenção |
| RDO_PRODUCTION | Relatório Diário Operacional de Produção |

---

## Integrações

- **Omie**: sincronização periódica de contas a pagar/receber, categorias e projetos para o módulo de Acompanhamento. Habilitada por `OMIE_SYNC_ENABLED` e credenciais `OMIE_APP_KEY` / `OMIE_APP_SECRET`.
- **Reconciliação de custos Omie**: cada ciclo de compras lê o histórico completo antes de atualizar o espelho em uma transação. Títulos alterados são atualizados pelo ID Omie, sem deduplicar despesas legítimas de mesmo valor. Como o Omie pode incluir ou excluir registros enquanto as páginas são lidas, variações de total e repetições entre páginas são toleradas. A confirmação usa somente `ListarContasPagar`, sem consultar individualmente códigos apagados. Cada página deve estar estritamente ordenada por código: um ID não observado dentro do intervalo dessa mesma página está comprovadamente ausente; lacunas entre páginas não comprovam exclusão. Esses limites ambíguos são conferidos com páginas sobrepostas de 99/98/97 registros, com busca e número de chamadas limitados e reutilização das janelas já lidas. Se a ausência não puder ser comprovada, a publicação é abortada e os custos anteriores são preservados. Cancelamentos e mudanças de projeto são reconhecidos nos títulos efetivamente listados. Títulos válidos omitidos pela movimentação das páginas são recuperados. A primeira execução também elimina registros antigos, mesmo quando `purchasesBackfilledAt` já está preenchido. Projetos inativos e centros de custo da Sede são reconciliados; projetos com o canal Omie desabilitado são preservados. Respostas incompletas, falhas na confirmação dos ausentes ou na gravação preservam a última versão concluída.
- **Impacto e acompanhamento da carga Omie**: as consultas são sequenciais, com 100 registros por página e pausa de 100 ms entre chamadas. Falhas transitórias têm até três tentativas na mesma página, respeitando a espera informada pelo Omie e um intervalo mínimo de 61 segundos antes de repetir uma consulta. Uma reconsulta intencional também respeita essa janela; HTTP 425 sem duração explícita aguarda 30 minutos, conforme os [limites oficiais do Omie](https://ajuda.omie.com.br/pt-BR/articles/8112984-limites-de-consumo-da-api-do-omie). As esperas são registradas nos logs, sem reiniciar a leitura já concluída. O banco só mantém uma transação durante a publicação em lotes, após terminar as consultas externas. A exclusão também confere o `syncedAt` original para preservar registros atualizados durante a leitura. Os logs mostram o progresso a cada 25 páginas e na conferência de sobreposições; o resumo registra `mode: FULL_SNAPSHOT`, `paginationChanges`, `duplicateRows`, `verifiedMissing`, `recoveredMissing`, `overlapPagesRead`, `apiCalls`, `retries`, `cooldownWaitMs`, `recordsDeleted` e `superseded`. A leitura completa usa mais chamadas à API que a janela incremental. `node scripts/omie-sync.js compras` executa somente essa reconciliação manualmente, sem alterar o Omie; receitas e faturamentos não precisam ser reprocessados para recuperar custos.
- **Faturamentos realizados**: o dashboard de cada projeto e grupo de missões lista NFS-e faturadas e NF-e de venda, com valor bruto, tomador e situação de recebimento. O histórico fiscal completo fica em `OmieInvoice`, separado dos títulos incrementais; parcelas não duplicam notas, e cancelamentos, remessas e notas de débito não entram no total. A atualização ocorre no ciclo Omie; falhas preservam a última consulta concluída. Após aplicar as migrations e gerar o Prisma Client, `node scripts/omie-sync.js faturamentos` (em `backend`) permite carregar somente esse histórico. A consulta usa o vínculo atual dos projetos Omie e não altera os cálculos gerenciais existentes de receita/impostos.
- **Importação comercial**: propostas e projetos importados via endpoint protegido por `COMMERCIAL_IMPORT_TOKEN`.
- **Webhook de projetos**: recebe número, nome, cliente, CNPJ, `proposalCode`, revisão e local em `POST /api/webhooks/v1/projects`, protegido por `PROJECT_INTAKE_WEBHOOK_TOKEN`. O caminho antigo `POST /api/webhooks/projects` continua aceito, descontinuado (cabeçalhos `Deprecation`/`Link`, uso contado no painel de Operações; ver [docs/comercialapp-bridge.md](docs/comercialapp-bridge.md#webhook-de-projetos-versão-e-migração)). A proposta é exibida como `3088 Rev. 2`; quando a origem envia `revision: -1`, fica somente `3088` e a seleção comercial procura a revisão `0`. Quando a revisão principal existe na base comercial e ainda não há escolha vigente, ela é selecionada automaticamente. O projeto entra destacado e aguarda verificação manual do cadastro, mantendo disponível a troca manual da revisão. Reenvio idêntico retorna `already_exists`; uma revisão superior da mesma proposta e dos mesmos dados cadastrais atualiza o vínculo com retorno `updated`. Revisão inferior ou dados divergentes continuam retornando 409. `contractCode` não é aceito pelo webhook. A criação/revisão e alterações manuais agendam a [busca de PDFs e escopo no ComercialAPP](docs/comercialapp-bridge.md), quando a conexão estiver configurada.
- **Ponto**: importação de espelhos de ponto para cálculo de custo de mão de obra.
- **Monitoramento operacional**: endpoint `/operations/status` e job de alerta configurável (backup/restore, webhooks) para saúde da stack.
- **Error tracking**: captura de erros de cliente (`/operations/client-errors`) e provider configurável no backend/frontend.
- **ZapSign (legado)**: apenas download de PDFs de relatórios já assinados anteriormente pela ZapSign, quando necessário.

---

## API de Integrações e Playground

A API de integrações é uma interface **somente leitura** para consumo servidor a servidor. O prefixo público é `/api/integracoes/v1`, e cada chamada precisa de uma credencial Bearer com os escopos e projetos necessários. Administradores do hub gerenciam essas credenciais em **Administração → Tokens de API** (`/admin/tokens`), onde também podem restringir projetos, CIDRs, validade, tamanho de página e cotas de uso.

O segredo do token é exibido somente na criação ou rotação. Guarde-o em um cofre de segredos e envie-o no header:

```http
Authorization: Bearer <token>
```

### Exemplo: RCPUs do projeto 5800

Para listar os relatórios RCPU aprovados do projeto cujo código cadastrado é `5800`, use a operação `operational.Report.list` com o escopo `rdo.relatorios.read`:

```http
GET /api/integracoes/v1/rdo/relatorios?projectCode=5800&reportType=RCPU&limit=100
```

Para obter os serviços registrados nesses RCPUs, a operação é `operational.ReportService.list` e o token também precisa do escopo `rdo.servicos.read`:

```http
GET /api/integracoes/v1/rdo/servicos?projectCode=5800&reportType=RCPU&limit=100
```

Exemplo completo:

```bash
curl --get \
  --header "Authorization: Bearer $FILTROVALI_API_TOKEN" \
  --data-urlencode "projectCode=5800" \
  --data-urlencode "reportType=RCPU" \
  --data-urlencode "limit=100" \
  "https://app.filtrovali.com.br/api/integracoes/v1/rdo/servicos"
```

Use `projectCode` nas integrações: ele corresponde ao código de negócio cadastrado no projeto e preserva zeros à esquerda. `projectId` permanece disponível por compatibilidade, mas é o identificador interno; os dois filtros são mutuamente exclusivos. O filtro `reportType` aceita um ou mais códigos separados por vírgula: `RDO`, `RDO_MAINTENANCE`, `RDO_PRODUCTION`, `RTP`, `RLQ`, `RCPU`, `RLM`, `RLF` e `RLI`.

### Filtros e paginação

O playground mostra apenas os parâmetros aceitos pela operação selecionada, explica cada campo e gera a URI/cURL resultante. Os filtros possíveis no catálogo incluem:

- `projectCode` ou `projectId`: projeto vinculado ao recurso; o projeto também precisa estar no recorte do token.
- `reportType` e `reportId`: tipo ou relatório específico nas coleções relacionadas a relatórios.
- `maintenanceId` e `itemId`: filtros de relacionamento nas coleções correspondentes.
- `natureId`, `type`, `status`, `eventDateFrom` e `eventDateTo`: classificação, situação e período dos registros de Qualidade.
- `active`: situação dos cadastros que possuem `isActive`.
- `includeDeleted`: inclui registros de Qualidade excluídos e exige o escopo `qualidade.excluidos.read`.
- `updatedSince`, `updatedUntil` ou `createdSince`: janela de leitura incremental, conforme os timestamps existentes no recurso.
- `limit`, `cursor` e `snapshotAt`: paginação estável. Reutilize `page.nextCursor` sem alterá-lo e mantenha os mesmos filtros nas páginas seguintes.

Operações de detalhe e download também mostram o parâmetro de caminho `id`, obtido na listagem do recurso correspondente.

Nem toda operação aceita todos os filtros. No painel, abra **Administração → Tokens de API → Testar API**, selecione a credencial e a operação; a seção **Parâmetros da URI** apresenta os campos válidos e exemplos específicos. Para a referência completa e os contratos versionados, consulte:

- [Guia da API de Integrações](docs/API_INTEGRACOES.md)
- [Contrato OpenAPI](specs/015-api-token-playground/contracts/openapi.yaml)
- [Catálogo operacional básico](specs/015-api-token-playground/contracts/operational-read.md)
- [Catálogo operacional expandido](specs/015-api-token-playground/contracts/operational-expanded-read.md)

---

## Configuração do Ambiente

### Desenvolvimento local (Node direto)

**Pré-requisitos:** Node.js 22+, Docker (para o PostgreSQL).

#### 1. Subir o banco

```bash
POSTGRES_PASSWORD=postgres docker compose up -d
```

#### 2. Configurar o backend

```bash
cp backend/.env.example backend/.env
# Editar backend/.env com DATABASE_URL, SMTP_* e APP_URL
```

#### 3. Instalar dependências, gerar cliente Prisma e aplicar migrations

```bash
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

#### 4. Subir o backend

```bash
npm run dev
# API disponível em http://localhost:4000
```

#### 5. Subir o frontend

Em outro terminal:

```bash
cd frontend
npm install
npm run dev
# SPA disponível em http://localhost:5173
```

O Vite já encaminha `/api`, assets, uploads e relatórios para `http://localhost:4000`. Crie `frontend/.env` apenas quando precisar sobrescrever alguma variável `VITE_*`.

---

### Desenvolvimento local (Docker)

Sobe o PostgreSQL e o backend containerizado, útil para testar o ambiente próximo ao de produção.

```bash
# Criar backend/.env.docker.local com as variáveis necessárias
docker compose -f docker-compose.local.yml up -d --build

# Aplicar migrations (primeira vez)
docker compose -f docker-compose.local.yml exec backend npx prisma migrate deploy
docker compose -f docker-compose.local.yml exec backend npx prisma db seed
```

O volume `./backend/src` é montado, então alterações no código são refletidas com o watch do Node.

---

## Validação e Testes

O frontend usa TypeScript 7 para a checagem de tipos (`tsc`, incluído em `npm run build` e `npm run typecheck:rdo:e2e`). O alias `@typescript/native` instala esse compilador; o alias `typescript` aponta para `@typescript/typescript6`, que mantém a API usada pelo ESLint e pelos testes que analisam ou transpilam código TypeScript.

Preserve os dois aliases ao atualizar as dependências. A instalação continua sendo feita com `npm ci` dentro de `frontend`.

Antes de enviar uma alteração, execute as verificações correspondentes:

```bash
# Contratos de arquitetura e registry dos módulos
npm run architecture:check

# Backend (requer PostgreSQL e DATABASE_URL configurado)
cd backend
npm test

# Frontend
cd ../frontend
npm test
npm run lint
npm run build
```

O CI repete os testes e auditorias de dependências de backend e frontend, valida lint/build, aplica as migrations em PostgreSQL 16 e constrói as imagens Docker de homologação.

---

## Deploy em Produção

A aplicação usa `docker-compose.prod.yml` para PostgreSQL, backend e Nginx interno. O repositório independente [infra-proxy](https://github.com/pedro-pn/infra-proxy), mantido em `../infra-proxy` ao lado deste checkout, executa o Caddy, que ocupa as portas públicas 80/443, termina o TLS e encaminha o domínio da aplicação para o Nginx pela rede externa `proxy-net`. O Caddyfile, o Compose e os runbooks do proxy pertencem a esse repositório; veja [deploy/INFRA-PROXY.md](deploy/INFRA-PROXY.md) para o contrato de integração e a migração de uma VPS existente.

A homologação usa `https://filtrostaging.filtrovali.com.br` no mesmo Caddy, com acesso restrito pelos IPs de `STAGING_ALLOWED_IPS` e sem publicar a porta `8080`. Veja a configuração e a migração em [deploy/STAGING.md](deploy/STAGING.md).

> Consulte [deploy/PRODUCTION.md](deploy/PRODUCTION.md), [deploy/INFRA-PROXY.md](deploy/INFRA-PROXY.md), [deploy/BACKUP.md](deploy/BACKUP.md), `Checklist-Producao.txt` e o `RUNBOOK.md` do repositório `infra-proxy` antes de operar a produção. Os comandos abaixo são apenas um resumo e pressupõem que volumes, rede e arquivos de ambiente já foram preparados conforme esses guias.

### Subida inicial

```bash
# No servidor, com backend/.env.production preenchido, volumes preparados
# e a rede proxy-net criada conforme deploy/INFRA-PROXY.md
POSTGRES_PASSWORD=<senha> docker compose -f docker-compose.prod.yml config -q
POSTGRES_PASSWORD=<senha> docker compose -f docker-compose.prod.yml up -d --build

# O serviço one-shot `migrate` aplica as migrations (com MIGRATION_DATABASE_URL, o dono
# das tabelas) antes de o backend iniciar; para conferir/reaplicar explicitamente:
docker compose -f docker-compose.prod.yml run --rm --no-deps migrate

# Seed (somente em banco vazio)
docker compose -f docker-compose.prod.yml exec backend npx prisma db seed

# Proxy compartilhado, se ainda não estiver em execução
docker compose -f ../infra-proxy/docker-compose.yml up -d
```

### Atualização de versão

Caminho padrão (build marcado com o commit, conferência pós-deploy e volta
automática; detalhes em `deploy/PRODUCTION.md`, "Deploy versionado e volta de versão"):

```bash
git pull --ff-only
deploy/deploy-prod.sh              # publica HEAD; volta sozinho se a conferência falhar
deploy/deploy-prod.sh --rollback   # volta manual para a versão anterior
```

Incidentes (fora do ar, banco cheio, deploy ruim, restore, troca de credencial,
serviço externo parado): `docs/RUNBOOK_INCIDENTES.md`.

Termos do negócio (RDO, RLQ, HH, Missão, Efetivo, Romaneio…): [`docs/GLOSSARIO.md`](docs/GLOSSARIO.md). Registros de incidentes: [`docs/incidentes/`](docs/incidentes/README.md). Revisão de segurança: [`docs/seguranca/REVISAO_2026-11.md`](docs/seguranca/REVISAO_2026-11.md).

Caminho manual (plano B):

```bash
# 1. Fazer backup com o ambiente protegido do servidor antes de qualquer deploy
LOCAL_BACKUP_KEEP=2 /usr/local/sbin/filtroapp-backup-run

# 2. Rebuild e restart
POSTGRES_PASSWORD=<senha> docker compose -f docker-compose.prod.yml up -d --build

# 3. Conferir as migrations (o `up` já roda o serviço `migrate` antes do backend)
docker compose -f docker-compose.prod.yml logs migrate
```

API e worker conectam com o papel restrito `filtrovali_app`; só o `migrate` usa o
dono das tabelas. Ativação e volta atrás: `deploy/PRODUCTION.md`, seção
"Papel restrito do banco".

### Arquitetura de produção

```
Internet
   │
   ▼
Caddy :80/:443 (TLS e proxy reverso compartilhado)
   │
   ▼
Nginx HTTP interno
   ├── /                → SPA React (arquivos estáticos)
   └── /api/*           → Backend Express :4000
                               │
                               ▼
                         PostgreSQL :5432
```

- Nginx, backend (`4000`) e PostgreSQL (`5432`) **não** publicam portas no host em produção.
- O Caddy emite e renova os certificados TLS; não há Certbot ativo nessa topologia.
- Upload máximo configurado: **30 MB**.
- Domínio principal: `app.filtrovali.com.br`
- Domínio legado: `relatorios.filtrovali.com.br` redireciona para o app; a raiz antiga aponta para o módulo de relatórios.

---

O backup automático de produção é executado pelo crontab de `root` em UTC:
cópias completas locais às 00h, 03h, 08h, 13h, 18h e 23h; envio diário ao B2 às
02h; mensal no dia 1 às 01h; ensaio de restauração no dia 2 às 04h30.
Configuração, retenção e caminhos conferidos em 25/11/2026:
[guia de backup e restore](deploy/BACKUP.md).

## Variáveis de Ambiente

### Backend (`backend/.env`)

Onde ficam: em produção, todas as variáveis abaixo vão em `backend/.env.production` (homologação: `backend/.env.staging`), carregado pelo Compose em backend, worker e migrate. Exceções: `POSTGRES_PASSWORD` (container do Postgres e backup, também no env do backup em `/root/.config/filtroapp-backup/env`), `APP_GIT_SHA` (gravada na imagem pelo `deploy/deploy-prod.sh`), `NODE_ENV`/`BACKGROUND_JOBS_IN_API`/limites de conexão (fixados no `docker-compose.prod.yml`). Nunca registre valores reais aqui nem no Git; `backend/.env.example` lista todas as variáveis lidas pelo backend (o teste `backend/test/env-example-coverage.test.js` falha se faltar alguma).

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DATABASE_URL` | Sim | Connection string PostgreSQL usada pela API, worker e scripts. Em produção/homologação, com o papel restrito `filtrovali_app` (`deploy/db/app-role.sql`) |
| `MIGRATION_DATABASE_URL` | Não | Connection string do dono das tabelas, usada só pela CLI do Prisma (`migrate deploy`) no serviço `migrate`. Sem ela, a CLI usa `DATABASE_URL`. O Compose a zera em backend e worker |
| `OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE` | Não | `true` faz o status operacional (e o alerta) acusar quando a aplicação conecta com papel de dono/superusuário. Padrão `false` |
| `DATABASE_CONNECTION_LIMIT` | Não | Limite de conexões do pool Prisma anexado à `DATABASE_URL` quando `connection_limit` ainda não estiver definido |
| `PRISMA_SLOW_QUERY_MS` | Não | Ativa log de queries Prisma acima do limite informado em ms |
| `SLOW_OPERATION_LOG_MS` | Não | Ativa log de operações internas lentas acima do limite informado em ms |
| `PORT` | Não | Porta do backend (padrão: `4000`) |
| `APP_URL` | Sim | URL base pública (use `https://app.filtrovali.com.br`; usado em links de e-mail) |
| `ALLOWED_ORIGIN` | Sim | Origem(s) CORS permitida(s), separadas por vírgula |
| `TRUST_PROXY` | Sim em produção | Configuração Express `trust proxy`. Na stack Docker com Nginx use `uniquelocal` ou CIDRs explícitos |
| `SURVEY_TOKEN_SECRET` | Sim em produção | Segredo longo e estável para tokens de pesquisa |
| `SURVEY_TOKEN_SECRET_PREVIOUS` | Não | Segredos antigos aceitos durante rotação de tokens de pesquisa |
| `SIGNATURE_TOKEN_SECRET` | Sim em produção | Segredo longo e estável para links de assinatura de RDO, EPI e assinaturas avulsas |
| `SIGNATURE_TOKEN_SECRET_PREVIOUS` | Não | Segredos antigos aceitos durante rotação de tokens de assinatura |
| `ASSINATURAS_MAX_PDF_MB` | Não | Limite de cada PDF de assinatura em MB (padrão: `200`) |
| `ASSINATURAS_MAX_PAGES` | Não | Máximo de páginas por PDF avulso (padrão: `100`) |
| `ASSINATURAS_MAX_SIGNERS` | Não | Máximo de assinantes por documento (padrão: `20`) |
| `ASSINATURAS_TOKEN_MAX_DAYS` | Não | Validade máxima do convite em dias (padrão: `90`) |
| `ASSINATURAS_DELETED_RETENTION_DAYS` | Não | Retenção de arquivos excluídos em dias (padrão: `90`) |
| `ASSINATURAS_PREVIEW_SCALE` | Não | Escala inicial da renderização da prévia (padrão: `1.5`) |
| `COMMERCIAL_IMPORT_TOKEN` | Não | Token que protege o endpoint de importação comercial do Acompanhamento |
| `PROJECT_INTAKE_WEBHOOK_TOKEN` | Não | Token Bearer exclusivo do webhook de projetos; vazio mantém o endpoint desabilitado |
| `OMIE_APP_KEY` / `OMIE_APP_SECRET` | Não | Credenciais da API Omie |
| `OMIE_SYNC_ENABLED` | Não | Ativa a sincronização automática com o Omie |
| `OMIE_SYNC_INTERVAL_MINUTES` | Não | Intervalo entre sincronizações Omie |
| `OMIE_SYNC_SINCE_DAYS` | Não | Janela incremental de receitas Omie; compras sempre reconciliam o histórico completo |
| `OMIE_TIMEOUT_MS` | Não | Prazo de cada chamada à API Omie (padrão 30000; até 2 novas tentativas em falha de rede/502/503/504) |
| `ZAPSIGN_TIMEOUT_MS` | Não | Prazo de cada chamada à ZapSign (padrão 30000) |
| `REMOTE_IMAGE_TIMEOUT_MS` | Não | Prazo para baixar imagem remota no PDF de relatório (padrão 15000) |
| `HEALTH_DB_TIMEOUT_MS` | Não | Prazo do `SELECT 1` de `GET /health`; acima disso responde 503 (padrão 2000) |
| `PONTOMAIS_API_TOKEN` | Não | Token usado pela integração de dados de ponto e produtividade |
| `API_TOKEN_HASH_KEY_V1` | Sim em produção | Chave de pelo menos 32 caracteres usada para derivar hashes dos tokens da API de integrações |
| `API_TOKEN_ACTIVE_KEY_VERSION` | Não | Versão ativa da chave de hash dos tokens (padrão: `1`) |
| `API_TOKEN_GLOBAL_MAX_PAGE_SIZE` | Não | Teto global de itens por página da API (padrão: `500`) |
| `API_TOKEN_DEFAULT_REQUESTS_PER_MINUTE` / `API_TOKEN_DEFAULT_REQUESTS_PER_DAY` | Não | Cotas padrão de requisições por credencial |
| `API_TOKEN_DEFAULT_ROWS_PER_DAY` | Não | Cota padrão diária de linhas retornadas (padrão: `500000`) |
| `API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE` | Não | Limite preventivo por IP antes da identificação da credencial |
| `API_TOKEN_LOG_RETENTION_DAYS` | Não | Retenção dos logs de requisição da API (padrão: `365`) |
| `API_TOKEN_MAX_OVERLAP_MINUTES` | Não | Sobreposição máxima entre tokens durante rotação (padrão: `60`) |
| `DATA_RETENTION_JOB_ENABLED` | Não | Liga o job diário de retenção LGPD no worker: sessões/tokens expirados, IP/User-Agent antigos, logs da API (padrão: `false`) |
| `COLLABORATOR_RETENTION_ENABLED` | Não | Com o job ligado, anonimiza colaboradores desligados há mais de 5 anos, exceto os marcados em `DataRetentionHold` (padrão: `false`) |
| `PROJECT_FILE_RETENTION_ENABLED` | Não | Com o job ligado, remove fotos e PDFs anexados dos RDOs 10 anos após o encerramento do projeto, mantendo os PDFs emitidos/assinados e as exceções (padrão: `false`) |
| `SURVEY_RESPONSE_RETENTION_ENABLED` | Não | Com o job ligado, apaga e-mail, notas e texto livre de pesquisas com mais de 2 anos (padrão: `false`) |
| `SMTP_HOST` | Sim | Servidor SMTP (`smtp.office365.com`) |
| `SMTP_PORT` | Sim | Porta SMTP (padrão: `587`) |
| `SMTP_SECURE` | Não | Para Exchange Online na porta 587, use `false` (STARTTLS) |
| `SMTP_AUTH_MODE` | Não | `oauth2` para aplicação Microsoft Entra; `password` mantém o modo legado. Se omitido, OAuth2 é selecionado quando alguma credencial Microsoft existe |
| `SMTP_USER` | Sim | Caixa do Exchange usada como remetente e identidade XOAUTH2 |
| `SMTP_PASS` | Só no modo `password` | Senha SMTP legada; não é usada no modo OAuth2 |
| `SMTP_FROM` | Sim | Remetente (ex: `Filtrovali <no-reply@…>`) |
| `MICROSOFT_TENANT_ID` | No modo `oauth2` | ID do diretório (tenant) do Microsoft Entra |
| `MICROSOFT_CLIENT_ID` | No modo `oauth2` | ID da aplicação (client) registrada no Microsoft Entra |
| `MICROSOFT_CLIENT_SECRET` | No modo `oauth2` | **Valor** do segredo da aplicação, nunca o “Secret ID” |
| `SEND_CLIENT_EMAILS` | Não | Use `false` em homologação/testes para bloquear todos os envios operacionais |
| `SESSION_ABSOLUTE_HOURS` / `SESSION_REMEMBER_DAYS` / `SESSION_IDLE_HOURS` | Não | Prazos da sessão do navegador: 168 h, 30 dias com "lembrar", 12 h de inatividade (0 desliga) |
| `SESSION_COOKIE_SECURE` | Não | Atributo `Secure` dos cookies de sessão; padrão `true` em produção |
| `SESSION_BEARER_BROWSER_UNTIL` | Não | Fim da transição Bearer→cookie da sessão (data ISO ou `never`); padrão 2026-12-20 em produção |
| `SMTP_TEST_DEST` | Não | E-mail destino do script `test-email.js` |
| `ASSETS_DIR` | Não | Diretório de assets estáticos |
| `REPORTS_DIR` | Não | Diretório de relatórios gerados |
| `LIBREOFFICE_BINARY` | Não | Caminho do LibreOffice (padrão: `soffice`) |
| `OPERATIONS_ALERT_JOB_ENABLED` | Não | Ativa o job de alertas operacionais |
| `OPERATIONS_ALERT_INTERVAL_MS` | Não | Intervalo do job de alertas operacionais |
| `OPERATIONS_ALERT_WEBHOOK_URL` | Não | Webhook de alertas operacionais |
| `OPERATIONS_ALERT_EMAILS` | Não (recomendado em produção) | E-mails, separados por vírgula, que recebem erros 5xx, falhas de processo/job e alertas operacionais |
| `OPENAI_DAILY_TOKEN_BUDGET` / `OPENAI_MONTHLY_TOKEN_BUDGET` | Não | Teto de tokens da OpenAI no sistema, somando todos os usuários (padrão 1.500.000/dia e 20.000.000/mês; 0 desliga). Persistido no banco. Não substitui o limite no painel da OpenAI |
| `OPENAI_USER_DAILY_CALLS` / `OPENAI_BUDGET_ALERT_PERCENT` / `OPENAI_USD_PER_MILLION_TOKENS` | Não | Adequações por usuário por dia (padrão 100, no banco); percentual do teto que dispara alerta (padrão 80); preço opcional para estimar custo |
| `ABUSE_WINDOW_MINUTES`, `ABUSE_LOGIN_FAILURES_TOTAL`, `ABUSE_LOGIN_FAILURES_PER_IP`, `ABUSE_LOGIN_FAILURES_PER_ACCOUNT`, `ABUSE_RATE_LIMIT_HITS` | Não | Limites de alerta de abuso na janela (padrões 15 min, 100, 30, 15, 50). Ver `deploy/PRODUCTION.md`, "Abuso e custo" |
| `OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES` | Não | Janela mínima entre e-mails do mesmo erro (padrão 30) |
| `OPERATIONS_ALERT_REPEAT_HOURS` | Não | Reenvio do mesmo alerta operacional enquanto persistir (padrão 6) |
| `APP_GIT_SHA` | Não | Versão (SHA do commit) gravada na imagem; aparece nos alertas |
| `OPERATIONS_REQUIRE_BACKUP_STATUS` / `OPERATIONS_BACKUP_STATUS_FILE` / `OPERATIONS_BACKUP_MAX_AGE_HOURS` | Não | Monitoramento de backup |
| `OPERATIONS_REQUIRE_RESTORE_STATUS` / `OPERATIONS_RESTORE_STATUS_FILE` / `OPERATIONS_RESTORE_MAX_AGE_DAYS` | Não | Monitoramento de restore |
| `OPERATIONS_DEPLOY_STATUS_FILE` / `OPERATIONS_REQUIRE_DEPLOY_STATUS` | Não | Resultado do último `deploy-prod.sh` no painel e nos alertas (padrão `/ops-status/deploy-latest.json`) |
| `ERROR_TRACKING_PROVIDER` / `ERROR_TRACKING_WEBHOOK_URL` | Não | Captura e encaminhamento de erros |
| `ZAPSIGN_API_TOKEN` / `ZAPSIGN_ORGANIZATION_ID` | Não | Apenas para download de PDFs legados já assinados pela ZapSign |
| `ZAPSIGN_API_BASE_URL` / `ZAPSIGN_REFRESH_TOKEN` / `ZAPSIGN_USERNAME` / `ZAPSIGN_PASSWORD` | Não | Alternativa ao token fixo da ZapSign (download legado). Aliases antigos aceitos: `APSIGN_REFRESH_TOKEN`, `ZAPSIGN_LOGIN`, `ZAPSIGN_EMAIL`, `ZAPSIGN_SENHA`, `ZAPSIGN_ORG_ID` |
| `NODE_ENV` | Sim em produção | `production` ativa as validações obrigatórias (`TRUST_PROXY`, `ALLOWED_ORIGIN`, segredos de token); o Compose de produção já define |
| `APP_ENV` | Não | `development` / `test` / `staging` / `production`; distingue homologação de produção quando `NODE_ENV=production` nas duas |
| `ALLOWED_ORIGIN` | Sim em produção | Origens do frontend aceitas pelo CORS, separadas por vírgula; vazio liberaria qualquer origem |
| `BACKGROUND_JOBS_IN_API` | Não | `false` em produção (Compose): os jobs rodam no worker |
| `WORKER_HEALTH_FILE` | Não | Arquivo de batimento do worker lido pelo healthcheck (padrão `/tmp/filtro-worker-health.json`) |
| `DATABASE_CONNECT_TIMEOUT_MS` / `DATABASE_IDLE_TIMEOUT_MS` / `DATABASE_STATEMENT_TIMEOUT_MS` / `DATABASE_LOCK_TIMEOUT_MS` / `DATABASE_IDLE_TRANSACTION_TIMEOUT_MS` | Não | Limites do pool `pg` e da sessão PostgreSQL |
| `HTTP_PERFORMANCE_ENABLED` / `HTTP_PERFORMANCE_WINDOW_MS` / `HTTP_PERFORMANCE_SAMPLE_MS` | Não | Métricas de tempo por rota (p50/p95) no painel de Operações |
| `RESOURCE_LIST_CACHE_TTL_MS` / `DASHBOARD_CACHE_TTL_MS` | Não | Cache em memória das listagens e dos cards do painel, em ms (padrão 60000; 0 desliga) |
| `ACOMPANHAMENTO_READ_CACHE_ENABLED` e `ACOMPANHAMENTO_{RESPONSE,MONTHLY,REFERENCE,PROGRESS}_CACHE_ENABLED` | Não | Caches derivados do Acompanhamento; os subcontroles só valem com o principal ligado |
| `UPLOAD_DIR` | Não | Alias antigo de `REPORTS_DIR` |
| `PROJECT_DOCUMENT_MAX_MB` | Não | Tamanho máximo dos documentos do projeto (padrão 20, máximo 100) |
| `ASSINATURAS_PREVIEW_CONCURRENCY` | Não | Renderizações simultâneas de pré-visualização de PDF (1–4) |
| `LIBREOFFICE_BINARY` / `DOCX_TO_PDF_TIMEOUT_MS` | Não | Conversão DOCX → PDF |
| `DATABOOK_PYTHON` / `DATABOOK_TIMEOUT_MS` / `DATABOOK_HUNSPELL` / `DATABOOK_HUNSPELL_DICT` | Não | Gerador Python do Data Book e verificação ortográfica |
| `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_REASONING_EFFORT` / `OPENAI_TIMEOUT_MS` | Não | "Adequar para relatório"; sem chave, o botão não aparece. A chave só existe no backend |
| `LGPD_NOTIFICATION_EMAIL` / `PRIVACY_NOTIFICATION_EMAIL` | Não (recomendado em produção) | Destino dos pedidos de titulares; `PRIVACY_NOTIFICATION_EMAIL` tem prioridade |
| `PRIVACY_NOTICE_LEGACY_ROLLOUT_COMPAT_ENABLED` | Não | Compatibilidade do aviso de privacidade para contas antigas sem versão aceita |
| `CONECTA_RH_COMPANY_ID` / `CONECTA_RH_API_URL` / `CONECTA_RH_READ_TOKEN` | Não | Integração Conecta RH: empresa autorizada a publicar e recuperação por snapshot/feed no worker |
| `CONECTA_RH_ALERT_AFTER_FAILURES` | Não | Alerta por e-mail da sincronização de RH só depois de N ciclos seguidos com falha (padrão 3 = 15 min); dentro de cada ciclo as leituras já têm nova tentativa com espera crescente |
| `COMERCIALAPP_API_URL` / `COMERCIALAPP_SERVICE_TOKEN` / `COMERCIALAPP_ADDITIONAL_CONTRACT` / `COMERCIALAPP_ALLOW_STAGING_HTTP` | Não | Ponte com o ComercialAPP (`docs/comercialapp-bridge.md`) |
| `CRM_PLANNING_ENVIRONMENT` / `CRM_PLANNING_TENANT_ID` | Não | Namespace do contrato planning-1.0 (PrismaCRM); vazio infere sandbox fora de produção |
| `ROMANEIO_EQUIPMENT_FILE` | Não | Catálogo de equipamentos do Romaneio (padrão: arquivo do repositório) |

### Frontend (`frontend/.env`)

| Variável | Padrão | Descrição |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Base URL da API (prefixo das chamadas HTTP) |
| `VITE_ASSETS_BASE_URL` | _(vazio)_ | Base URL para assets estáticos do backend |
| `VITE_ERROR_TRACKING_ENABLED` | `false` | Ativa o envio de erros de cliente |
| `VITE_ERROR_TRACKING_ENDPOINT` | _(vazio)_ | Endpoint para captura de erros de cliente |

---

## Banco de Dados

O schema Prisma (`backend/prisma/schema.prisma`) cobre todos os módulos. Modelos principais por domínio:

**Relatórios e Projetos**

| Modelo | Descrição |
|---|---|
| `Project` / `ProjectAuthorizedUser` / `ProjectReportSeq` | Projeto de campo, acesso autorizado e numeração sequencial |
| `Report` / `ReportVersion` / `ReportDraft` / `ReportAttachment` | Relatório técnico, versões, rascunho e anexos |
| `ReportService` / `ReportCollaborator` / `ReportAuditLog` | Serviços, colaboradores e auditoria do relatório |
| `ReportSignature` / `ReportApprovalPostProcessingJob` | Assinatura interna e pós-processamento da aprovação |
| `ClientReportReview` | Registro de aprovação/reprovação pelo cliente |
| `DdsTheme` | Temas de DDS configuráveis |
| `SatisfactionSurvey` / `SatisfactionSurveyQuestion` | Pesquisa de satisfação NPS e perguntas configuráveis |
| `AllocationReport*` | Relatório de alocação e destinatários |
| `ClientSegment` | Segmentos de cliente configuráveis |

**Acompanhamento**

| Modelo | Descrição |
|---|---|
| `CommercialProposal` / `AccessImport` | Propostas comerciais e importações |
| `AcompanhamentoSetting` / `AcompanhamentoMissionGroup(+Member)` | Configurações e grupos de missões |
| `CostProfile` / `CostParameterSet` / `JobRole` | Perfis e parâmetros de custo por cargo |
| `PontoImport` / `PontoPeriodSummary` / `PontoNameAlias` | Importação e apuração do ponto |
| `ProjectBudget` / `ProjectManualCost` / `ProjectManualProgressHistory` | Orçamento, custos manuais e histórico de avanço |
| `ProjectPlanned*` | Escopo, serviços, sistemas e horas previstas |
| `Omie*` / `IntegrationSyncRun` | Espelho de dados do Omie e execuções de sincronização |

**Manutenção, Qualidade e Efetivo**

| Modelo | Descrição |
|---|---|
| `MaintenanceRecord` / `MaintenanceThirdPartyService` / `MaintenanceAttachment` | Manutenções, serviços de terceiros e evidências |
| `OperationalReviewAudit` | Histórico de revisão dos relatórios operacionais e manutenções |
| `QualityRecord` / `QualityNature` / `QualityEvidence` | Registros, classificações e evidências de qualidade |
| `EfetivoPlan` / `EfetivoMissionPlan` / `EfetivoMissionCycle` | Plano oficial ou cenário, missões e ciclos operacionais |
| `EfetivoMissionDemand` / `EfetivoMissionAllocation` / `EfetivoPlannedHire` | Demandas, alocações e contratações planejadas |
| `WorkforceHoliday` / `WorkforceCalendarState` / `EfetivoAuditEvent` | Calendário e trilha de auditoria do planejamento |

**Romaneio / Estoque / Equipamentos / EPI**

| Modelo | Descrição |
|---|---|
| `Romaneio` / `RomaneioItem` / `RomaneioChecklist` / `RomaneioCatalog*` | Romaneios, itens, checklist e catálogo |
| `StockItem` / `StockCategory` / `StockBatch` / `StockMovement` | Estoque, lotes e movimentações |
| `Equipment` / `EquipmentCategory` / `EquipmentAttachment` / `CalibrationCertificate` | Equipamentos, documentação e calibração |
| `CompanyEquipment` / `RdoEquipmentSlot` / `EquipmentNotification*` | Equipamentos da empresa, slots no RDO e notificações |
| `EpiRecord` / `EpiCatalogItem` / `EpiSignatureRequest(+AuditLog)` | Fichas, catálogo e assinatura de EPI |
| `Unit` / `Manometer` / `ParticleCounter` / `InhibitionSystem` / `InhibitionVessel` | Cadastros de apoio aos relatórios |

**Contas, Privacidade e Infraestrutura**

| Modelo | Descrição |
|---|---|
| `User` / `UserSession` / `ModuleRole` | Usuário, sessões JWT e papéis por módulo |
| `Collaborator` / `PasswordResetToken` / `EmailChangeToken` | Colaborador e tokens de conta |
| `DataSubjectRequest*` / `DataRetentionRun` | Solicitações LGPD e retenção de dados |
| `ApiCredential` / `ApiCredentialScope` / `ApiCredentialProject` | Credenciais da API, escopos e projetos autorizados |
| `ApiCredentialEvent` / `ApiRequestLog` / `ApiUsageBucket` | Auditoria, requisições e cotas da API de integrações |
| `JobRun` / `JobLock` | Execução e trava de jobs em background |

### Comandos Prisma

```bash
npm run prisma:generate   # Regenera o client após mudanças no schema
npm run prisma:migrate    # Cria e aplica nova migration (dev)
npm run prisma:deploy     # Aplica migrations pendentes (produção)
npm run prisma:seed       # Popula dados iniciais
```

---

## Geração de PDF

Os PDFs são gerados a partir de templates DOCX localizados em `Modelos/`, processados pelo LibreOffice em modo headless.

- **Linux (produção/container):** LibreOffice instalado no `Dockerfile` via `apt-get install libreoffice-writer`.
- **Windows (desenvolvimento):** LibreOffice ou Microsoft Word via COM/PowerShell.
- A variável `LIBREOFFICE_BINARY` aponta para o executável (`soffice` ou caminho absoluto).

---

## Assinatura Interna

Relatórios com status `APPROVED` são assinados pelo sistema interno.

- A solicitação individual usa `POST /api/rdo/reports/:id/request-signature`.
- A identidade do signatário é validada pelos e-mails configurados no projeto.
- Evidências e hash do PDF final ficam registrados para auditoria.
- Relatórios antigos já assinados pela ZapSign continuam disponíveis para download do PDF assinado; tokens ZapSign pendentes são reconciliados em background.
- A liberação de EPI usa um fluxo de assinatura próprio, por link público com token.

O módulo **Assinaturas** é independente do fluxo interno de RDO: recebe PDFs avulsos, cria convites próprios e gera um PDF final com evidências. O proprietário acessa `/assinaturas`; o assinante usa `/assinaturas/assinar#convite=...`; a autenticidade do concluído é consultada em `/validar-documento/:codigo` sem revelar e-mail, IP ou User-Agent.

---

## Scripts Utilitários

```bash
# Testar configuração SMTP
cd backend && node scripts/test-email.js

# Importar dados mestres (equipamentos, unidades, etc.)
npm run import:master-data
npm run import:collaborators-csv
npm run import:inhibition-systems-csv

# Cargos e componentes comerciais
npm run normalize:collaborator-roles
npm run backfill:commercial-components

# Integração Omie
npm run omie:explore
npm run omie:sync

# Romaneio / equipamentos
npm run sync:romaneio-catalog
npm run backfill:equipment
npm run backfill:equipment-notifications
npm run backfill:equipment-technical

# Assinaturas e arquivos de relatório
npm run migrate:signatures
npm run backfill:report-attachments
npm run audit:report-files
npm run repair:report-file-paths

# Retenção de dados (LGPD)
npm run retention:dry-run
npm run retention:apply
```

Para recuperar relatórios mensais pendentes, aplique as migrations e publique o
backend/worker atualizado. Execute na pasta `backend`, com o ambiente da VPS:

```bash
# Consulta os envios concluídos e pendentes, sem alterar registros ou enviar e-mails
node scripts/retry-allocation-monthly-report.js 2026-08 2026-09

# Retoma destinatários novos ou em ERROR e recalcula o status mensal
node scripts/retry-allocation-monthly-report.js 2026-08 2026-09 --apply
```

A recuperação também confere os destinatários quando o mês está incorretamente
marcado como `SENT`. Se um mês continuar pendente, o comando encerra com erro
antes de iniciar o próximo. Para um registro preso em `CLAIMED`, confira os logs
do worker e o rastreamento do Microsoft 365 antes de decidir se o envio precisa
ser retomado. O comando preserva os registros anteriores de envio concluído.

---

## Senhas e sessões

Senhas novas (criação, troca, redefinição e definição pelo
admin) precisam de pelo menos 10 caracteres (`shared/modules/password-policy.js`);
o login não aplica o mínimo, então contas antigas continuam entrando. Redefinir a
senha por link derruba todas as sessões; trocar a própria senha derruba as outras;
o admin definir a senha de alguém ou desativar a conta derruba todas as sessões
daquela conta. Conta ativa sem e-mail não consegue usar "Esqueci minha senha":
em **Gestão de contas**, o admin gera para ela um link de redefinição e o repassa
ao usuário (`POST /api/admin/accounts/:id/password-reset-link`). O link é de uso
único, vale 24 horas e invalida os links anteriores ainda não usados; a senha
atual continua valendo até o link ser usado. O login tem três limites em memória por janela de 15 minutos: 8
tentativas por IP + usuário, 50 falhas por IP (qualquer usuário) e 20 falhas por
usuário (qualquer IP), sempre com a mesma resposta 429 genérica.

**Verificação em duas etapas (2FA, spec 039).** Contas ADMIN são obrigadas a
confirmar o login com um código de 6 dígitos enviado ao e-mail da conta; contas
internas podem ativar em **Minha conta**; contas de cliente ficam de fora. O
código vale 10 minutos, aceita 5 tentativas, é de uso único e pode ser reenviado
até 3 vezes. "Lembrar este navegador" dispensa o código por 30 dias naquele
navegador; trocar ou redefinir a senha, o admin definir a senha ou desativar a
conta, e desligar o 2FA removem os navegadores lembrados. Contas ADMIN precisam
de e-mail (o cadastro recusa salvar sem). Escolha registrada: código por e-mail
em vez de app autenticador; se a caixa de e-mail for comprometida, o segundo
fator cai junto. Emergência: `scripts/disable-2fa.js` libera um login sem código
para uma conta, e `TWO_FACTOR_ENFORCEMENT=off` desliga o 2FA de todos (veja
`docs/RUNBOOK_INCIDENTES.md`). Fora de produção o padrão é `off`; na homologação
o compose força `off`, porque ela não envia e-mails.

**Sessão do navegador (spec 041).** O login entrega a sessão num cookie
`fv_session` com `HttpOnly`, `Secure` (em produção) e `SameSite=Strict`: o token
nunca fica acessível ao JavaScript da página nem no `localStorage`. Toda escrita
autenticada por cookie exige o cabeçalho `X-Filtrovali-Request: 1` (o app envia
sempre) e uma origem permitida (`Origin`/`Referer` do próprio sistema ou de
`ALLOWED_ORIGIN`); caso contrário a resposta é 403 `CSRF_*`. Prazos: 7 dias, 30 com
"lembrar" e 12 horas de inatividade (`SESSION_ABSOLUTE_HOURS`, `SESSION_REMEMBER_DAYS`,
`SESSION_IDLE_HOURS`); a sessão parada além do limite cai com `SESSION_IDLE` e a tela
de login avisa. O navegador lembrado do 2FA fica no cookie `fv_trusted_device`
(`HttpOnly`, caminho `/api/auth`). Sair numa aba desconecta as outras
(`BroadcastChannel`). Transição: até `SESSION_BEARER_BROWSER_UNTIL` (padrão
2026-12-20 em produção) o token antigo enviado por `Authorization: Bearer` ainda vale
e ganha o cookie automaticamente; depois disso, só o cookie. Tokens da API de
integração (`fva_…`, `/api/integracoes/v1`) não mudam.

---

## Rotas da API

Prefixo base: `/api`. As rotas do módulo de relatórios são servidas tanto sob `/api/rdo/*` quanto na raiz (`/api/*`) por compatibilidade.

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/auth/login` · `/auth/logout` | Autenticação |
| `POST` | `/auth/2fa/verify` · `/auth/2fa/resend` | Segunda etapa do login (código por e-mail) |
| `GET/POST/DELETE` | `/auth/2fa` · `/auth/2fa/enable` · `/auth/2fa/enable/confirm` · `/auth/2fa/disable` · `/auth/2fa/devices[/:id]` | 2FA da própria conta e navegadores lembrados |
| `GET/POST` | `/rdo/projects` · `GET/PATCH/DELETE /rdo/projects/:id` | Projetos |
| `GET/POST` | `/rdo/reports` · `GET/PATCH/DELETE /rdo/reports/:id` | Relatórios |
| `GET/POST/PATCH` | `/rdo/operational-reports` · `/rdo/operational-reports/:id/...` | RDOs de manutenção e produção, revisão, anexos e documentos |
| `POST` | `/rdo/reports/:id/request-signature` | Solicitar assinatura individual |
| `GET/POST` | `/assinaturas/documentos` · `GET/PATCH/DELETE /assinaturas/documentos/:id` | Acervo e ciclo de vida de documentos avulsos |
| `PUT/POST` | `/assinaturas/documentos/:id/assinantes` · `/campos` · `/publicar` | Preparação e publicação para assinatura |
| `GET/POST` | `/assinaturas/publico` · `/publico/assinar` · `/publico/pdf` | Fluxo público via `X-Signature-Token` (sem segredo na URL da API) |
| `GET` | `/assinaturas/validar/:code` | Validação pública do PDF concluído |
| `GET/POST` | `/rdo/dds-themes` | Temas de DDS |
| `GET` | `/rdo/statistics/projects` · `/rdo/statistics/projects/export` · `/rdo/statistics/overview` | Estatísticas de RDOs |
| `GET/POST` | `/rdo/statistics/allocation-report` (+ `/pdf`, `/send`, `/recipients`) | Relatório de alocação |
| `GET/POST` | `/rdo/surveys` · `GET /rdo/surveys/dashboard` | Pesquisas e dashboard NPS |
| `GET/POST` | `/rdo/surveys/public/:token` (+ `/respond`) | Pesquisa pública |
| `GET/PUT` | `/rdo/surveys/questions` · `PATCH /rdo/surveys/:id/follow-up` | Perguntas e follow-up |
| `GET/POST` | `/rdo/project-segments` | Segmentos de cliente |
| `GET/POST` | `/acompanhamento/comercial/import` · `/imports` | Importação comercial |
| `POST` | `/webhooks/v1/projects` | Recebimento autenticado e idempotente de projeto externo para revisão manual |
| `POST` | `/webhooks/projects` | Mesmo recebimento no caminho antigo, descontinuado (use `/webhooks/v1/projects`) |
| `GET` | `/acompanhamento/comercial/dashboard` · `/projetos-cards` · `/sede` · `/pendencias` | Dashboards do Acompanhamento |
| `GET/POST/PATCH/DELETE` | `/acompanhamento/comercial/projetos/:id/...` | Detalhe, avanço, cronograma, escopo, custos manuais e revisões |
| `GET/PUT/POST` | `/acompanhamento/custo/perfis` · `/cargos` · `/config` · `/simular` · `/categorias-omie` | Parâmetros e simulação de custo |
| `POST/GET` | `/acompanhamento/ponto/import` · `/imports` · `/colaboradores` · `/vincular` | Importação do ponto |
| `GET/POST/PUT/DELETE` | `/qualidade/registros` · `/qualidade/naturezas` · `/qualidade/registros/export` | Registros, naturezas e exportação de qualidade |
| `GET/POST/PATCH/DELETE` | `/efetivo/...` · `/workforce/...` | Planejamento, missões, alocações, calendários e produtividade do efetivo |
| `GET/POST/PUT/DELETE` | `/romaneio` (+ `/drafts`, `/catalog`, `/notifications`, `/:id/pdf`, `/:id/checklist/pdf`) | Romaneios |
| `GET/POST/PUT/PATCH/DELETE` | `/estoque/categorias` · `/itens` · `/movimentacoes` · `/lotes` · `/resumo` | Estoque |
| `GET/POST/PUT/DELETE` | `/equipamentos` (+ `/categories`, `/rdo-slots`, `/notifications`, `/:id/technical-doc`) | Equipamentos |
| `GET/POST/PUT/DELETE` | `/epi/collaborators` · `/catalog` · `/records` · `/public-sign/:token` | Liberação de EPI |
| `GET/POST/PATCH` | `/privacy/requests` (+ `/me/data-export`, `/me/delete-request`) | Solicitações LGPD |
| `GET/POST` | `/operations/status` · `/operations/client-errors` | Monitoramento operacional |
| `GET/POST` | `/admin/accounts` · `/users` · `/rdo/collaborators` | Contas, usuários e colaboradores |
| `GET/POST/PATCH` | `/admin/api-credentials` · `/admin/api-credentials/:id/...` | Tokens, rotação, revogação, auditoria, consumo e playground |
| `GET` | `/integracoes/v1/...` | API externa somente leitura; catálogo e filtros em [docs/API_INTEGRACOES.md](docs/API_INTEGRACOES.md) |
