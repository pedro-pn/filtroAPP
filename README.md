# Filtrovali — Plataforma de Gestão de Campo

Aplicação web modular para a gestão operacional da Filtrovali. Nasceu como sistema de relatórios técnicos de campo e evoluiu para uma plataforma que reúne relatórios e projetos (RDO), manutenção e produção, acompanhamento financeiro, qualidade, planejamento de efetivo, logística de equipamentos, estoque, EPI, assinaturas e privacidade (LGPD). Os módulos são acessados por um hub central com controle de acesso por papel; integrações externas usam uma API servidor a servidor, com tokens de menor privilégio, para consultar dados autorizados e fazer algumas escritas contratadas.

## Índice

- [Visão Geral](#visão-geral)
- [Módulos](#módulos)
- [Stack](#stack)
- [Estrutura do Repositório](#estrutura-do-repositório)
- [Hub e Controle de Acesso](#hub-e-controle-de-acesso)
  - [Papéis por módulo](#papéis-por-módulo)
  - [Papéis do Efetivo Operacional](#papéis-do-efetivo-operacional)
  - [Perfis do módulo de Relatórios (RDO)](#perfis-do-módulo-de-relatórios-rdo)
  - [Navegação](#navegação)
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
- [Senhas e sessões](#senhas-e-sessões)
- [Rotas da API](#rotas-da-api)

---

## Visão Geral

A plataforma centraliza o ciclo operacional da Filtrovali em módulos independentes. O fluxo original de relatórios permanece no núcleo:

1. Colaborador cria o relatório no campo.
2. Gestor, ou coordenador com a permissão "Revisar relatórios", revisa e aprova ou devolve para correção.
3. Na aprovação, o RDO aparece no portal do cliente e os signatários recebem por e-mail um link de assinatura (válido por 30 dias); quem está só em cópia recebe um link de leitura.
4. O cliente assina pelo portal ou pelo link, ou reprova com justificativa obrigatória; o gestor corrige e reaprova.
5. O RDO assinado fica disponível em PDF, com página de evidências. Os relatórios de serviço dele são liberados ao cliente nessa hora, ou antes, por liberação manual do gestor.
6. Ao arquivar o projeto no RDO, ou encerrá-lo no Efetivo, o sistema oferece o envio da pesquisa de satisfação NPS por e-mail.

Em torno desse núcleo, os demais módulos cobrem custos e previsto x realizado, RDOs de manutenção e produção, registros de qualidade, gestão de projetos e alocação de efetivo, logística de equipamentos, estoque, entrega de EPI, assinaturas avulsas e atendimento a solicitações LGPD. O Data Book do projeto e os recursos de IA (adequação de textos e sugestão de standby) completam o RDO.

---

## Módulos

Cada módulo tem sua própria área na aplicação, papéis de acesso e prefixo de rota. A lista vem de `shared/modules/registry.json`. O hub (`/modulos`) mostra só os módulos liberados para a conta: por papel no módulo, por permissão de emissão (Manutenção e Produção) ou por ser conta ADMIN (Gestão de Contas e Sincronizações).

| Módulo | Tela | Prefixo API | Descrição |
|---|---|---|---|
| **Relatórios e Projetos (RDO)** | `/rdo/...` (início conforme o perfil) | `/api/rdo` (também na raiz `/api`) | Relatórios técnicos, aprovações, portal do cliente, projetos, pesquisas, Data Book e estatísticas |
| **Manutenção e Produção** | `/manutencao-producao` | `/api/rdo/operational-reports` (também `/api/operational-reports`) | RDOs de manutenção e produção, manutenções avulsas, aprovação da produção, programação e histórico de manutenção |
| **Acompanhamento de Projetos** | `/acompanhamento` | `/api/acompanhamento` | Previsto x realizado, avanço, metas semanais, custos (mão de obra, EPI, estoque, Omie), impostos, ponto e cronograma |
| **Qualidade** | `/qualidade` | `/api/qualidade` | Desvios, lições aprendidas, incidentes, reclamações de cliente e melhorias, com naturezas e evidências |
| **Efetivo Operacional** | `/efetivo` | `/api/efetivo` e `/api/workforce` | Gestão de projetos por etapas, missões, ciclos e alocações, disponibilidade, ausências, habilidades, conferência de alocação, produtividade e simulação de custo de viagem |
| **Romaneio de Equipamentos** | `/romaneio` | `/api/romaneio` e `/api/logistica` | Romaneios de saída/entrada, catálogo, checklist, etiquetas QR, notificações e descarga com CT-e |
| **Estoque** | `/estoque` | `/api/estoque` | Filtros, produtos químicos, lotes e movimentações |
| **Equipamentos** | `/equipamentos` | `/api/equipamentos` | Cadastro, calibração, dados técnicos, manutenção, manual de operação, checklist de funcionamento, QR Code e notificações |
| **Liberação de EPI** | `/epi` | `/api/epi` | Fichas de entrega/devolução e assinatura por colaborador |
| **Assinaturas** | `/assinaturas` | `/api/assinaturas` | Envio de PDFs, coleta de assinaturas avulsas, evidências e validação pública |
| **Privacidade (LGPD)** | `/privacidade/solicitacoes` | `/api/privacy` | Solicitações de titulares e protocolos LGPD |
| **Gestão de Contas** | `/admin/accounts`, `/admin/tokens`, `/admin/workforce` | `/api/admin/accounts`, `/api/admin/api-credentials`, `/api/admin/api-scopes`, `/api/admin/workforce-classification` | Usuários e acessos; tokens da API de integrações (escopos, modo de escrita, consumo, auditoria e playground); classificação da força de trabalho. Só ADMIN |
| **Sincronizações** | `/operacoes` | `/api/operations` | Status de deploy, backups, sincronizações, recebimentos e rotinas do sistema; exceções de retenção LGPD. Só ADMIN |

A API pública de integração (`/api/integracoes/v1`) não é um módulo do hub: é administrada em Gestão de Contas › Tokens de API (ver [API de Integrações e Playground](#api-de-integrações-e-playground)).

---

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + TypeScript 7 (`tsc` nativo; TypeScript 6 mantido para ESLint e testes) + Vite 8 |
| Estado / Fetching | TanStack Query v5 + Zustand + axios |
| Formulários | React Hook Form + Zod 4 |
| Roteamento | React Router v8 |
| Estilo | Tailwind CSS 4 (`@tailwindcss/vite`) + design system próprio (`docs/filtrovali-ds`), ícones lucide-react, fonte Inter |
| Onboarding / tours | Driver.js |
| Leitura no navegador | pdfjs-dist (PDF), @zxing/browser (QR code do Romaneio) |
| Backend | Node.js 22 + Express 5; em produção, API e worker de jobs em processos separados |
| ORM | Prisma 7 (`@prisma/adapter-pg`) |
| Banco | PostgreSQL 16 |
| E-mail | Nodemailer (SMTP; Microsoft 365 com OAuth2 ou senha) |
| PDF | LibreOffice headless (DOCX → PDF), pdf-lib, pdfjs-dist + @napi-rs/canvas (prévias), sharp e heic-convert (imagens) |
| Data Book | Python 3 (ReportLab, pypdf, Pillow) + hunspell pt-BR |
| OCR | tesseract.js (português), na extração de RDO manual em PDF |
| IA | OpenAI (adequação de anotações e sugestão de standby) |
| Assinatura digital | Sistema interno (ZapSign só para PDFs legados) |
| Integração financeira | Omie (contas a pagar/receber, categorias, projetos) |
| Testes | node:test (backend e frontend), Playwright (navegador e E2E real), PGlite |
| Qualidade de código | ESLint 10 + typescript-eslint, Prettier 3 |
| Proxy / SSL | Caddy (TLS e proxy externo) + Nginx (SPA e proxy interno) |
| Containers | Docker + Docker Compose |

---

## Estrutura do Repositório

```
.
├── backend/
│   ├── prisma/               # schema.prisma, migrations, seed.js (demo) e e2e-seed.js
│   ├── scripts/              # Manutenção, imports, backfills, contrato da API, testes em fatias
│   ├── databook/             # Gerador Python do Data Book (+ testes e requirements.txt)
│   ├── data/ · assets/       # Dados de apoio e logos copiados para a imagem
│   ├── src/
│   │   ├── config/           # env.js: validação das variáveis (zod)
│   │   ├── jobs/             # Jobs em background (worker)
│   │   ├── lib/              # Lógica de negócio por domínio (api-contract/, acompanhamento/, efetivo/, assinaturas/…)
│   │   ├── middleware/       # Auth e autorização por módulo/papel
│   │   ├── routes/
│   │   │   ├── index.js          # Montagem dos routers sob /api
│   │   │   ├── resources/        # Rotas REST por recurso
│   │   │   ├── integrations/v1/  # API pública de integração (tokens fva_…)
│   │   │   └── efetivo-*.js · workforce.js
│   │   ├── app.js            # Express + rotas fora do router (health, arquivos, links públicos)
│   │   ├── server.js         # API
│   │   └── worker.js         # Worker de jobs
│   ├── test/                 # node:test
│   ├── .env.example
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── api/ · hooks/     # Clientes HTTP e hooks React Query
│   │   ├── auth/             # AuthContext, navegação e acesso por módulo
│   │   ├── modules/          # registry.generated.ts (gerado) e roteamento
│   │   ├── components/ · pages/ · layout/
│   │   ├── store/            # Zustand
│   │   ├── schemas/ · types/ · constants/ · utils/
│   │   ├── styles/ · theme/  # Tailwind, tokens e tema claro/escuro
│   │   └── observability/    # Envio de erros do navegador
│   ├── e2e/                  # Playwright (inclui e2e/real/: jornadas com backend real)
│   ├── test/                 # node:test e fixtures dos testes de navegador
│   ├── scripts/              # Auditoria de dependências e orçamento de performance
│   ├── design-preview/ · implementation-preview/
│   └── performance-budgets.json
├── shared/                   # Usado por backend e frontend
│   ├── modules/              # registry.json (fonte dos módulos e papéis), permissões, senha
│   └── schemas/              # Schemas zod compartilhados
├── scripts/                  # Raiz: architecture-check, check-docs-sync, gerador do registry, new-module
├── deploy/
│   ├── nginx/                # Nginx interno: SPA, proxy para o backend e página de manutenção
│   ├── db/                   # Papel restrito do banco (app-role.sql) e anonimização da homologação
│   ├── logs/                 # Coleta de logs (Grafana Alloy); ver LOGS.md
│   ├── PRODUCTION.md · STAGING.md · BACKUP.md · INFRA-PROXY.md · LOGS.md · QUALIDADE.md
│   ├── deploy-prod.sh · backup-prod.sh · restore-prod.sh · restore-drill.sh · sync-staging.sh · maintenance.sh
│   └── test-*.py             # Testes do Nginx e da homologação
├── docs/                     # Operação, integrações, api/, decisoes/, incidentes/, filtrovali-ds/
├── specs/ · .specify/        # Especificações spec-kit das features
├── tools/comercial-import/   # Envio das propostas do banco Access ao Acompanhamento
├── Modelos/                  # Templates DOCX para geração de relatórios
├── equipamentos              # Catálogo de equipamentos do Romaneio (arquivo texto)
├── .github/                  # CI (ci.yml, docs-sync.yml), docs-map.json e modelo de PR
├── docker-compose.yml        # Apenas PostgreSQL (dev Node direto)
├── docker-compose.local.yml  # PostgreSQL + backend em container (dev)
├── docker-compose.staging.yml # Homologação: postgres, migrate, backend, worker, nginx
└── docker-compose.prod.yml   # Produção: postgres, migrate, backend, worker, nginx
```

O registry de módulos do frontend é gerado por `scripts/generate-module-registry.mjs` (`npm run modules:generate` na raiz) a partir de `shared/modules/registry.json` — não edite o arquivo gerado. Para criar um módulo, veja [docs/PADRAO_MODULO.md](docs/PADRAO_MODULO.md) (`npm run new:module`).

---

## Hub e Controle de Acesso

O acesso é organizado por **módulo** e **papel dentro do módulo** (`ModuleRole`), coexistindo com os papéis legados do módulo de relatórios.

### Papéis por módulo

Há três tipos de conta: `ADMIN`, `INTERNAL` e `CLIENT`. Os papéis por módulo têm o formato `<modulo>:<papel>` (enum `ModuleRoleCode`).

| Módulo | Papéis | Observação |
|---|---|---|
| RDO | Gestor, Coordenador, Colaborador, Cliente | Gestor só em conta ADMIN; Coordenador e Colaborador em conta INTERNAL; Cliente em conta CLIENT |
| Acompanhamento | Gestor, Visualizador | Gestor interno pode receber "Visualizar impostos pagos e faturamentos realizados no projeto"; ADMIN sempre vê |
| Qualidade | Gestor, Visualizador | |
| Efetivo | Gestor, Visualizador, Comercial, Operações, Ativos, Suprimentos, Administrativo/RH, QSMS, Conferência de alocação | Conta interna com papel do Efetivo pode receber "Simulador de transporte"; ADMIN sempre vê. Ver [Papéis do Efetivo Operacional](#papéis-do-efetivo-operacional) |
| Romaneio | Gestor, Operador | Editar um romaneio exige conta Gestor ou Coordenador do RDO |
| Estoque | Gestor, Visualizador | |
| Equipamentos | Gestor, Visualizador | |
| EPI | Técnico, Colaborador | |
| Privacidade | Admin | Só em conta ADMIN |
| Assinaturas | Usuário | Contas ADMIN e INTERNAL |

Manutenção e Produção não tem papéis no registry: o card aparece para contas ADMIN ou INTERNAL com permissão de emissão `MAINTENANCE` ou `PRODUCTION` (Gestão de contas › Emissão de relatórios). `SITE_RDO` libera a emissão de RDO de obra no módulo RDO; sem papel no RDO, a conta entra direto em `/rdo/relatorio/novo`. Gestão de Contas (contas, tokens de API e classificação da força de trabalho) e Sincronizações são só de contas ADMIN.

### Papéis do Efetivo Operacional

Contas ADMIN têm acesso completo, inclusive à Conferência e ao Simulador de transporte. O simulador mostra o custo da viagem de cada colaborador, que sai do salário do cargo, por isso é uma **permissão adicional** marcada conta a conta em Gestão de contas: aparece para contas internas com qualquer papel do Efetivo e some se o papel for retirado. O valor-hora em si só aparece para ADMIN e o Gestor do Efetivo.

| Papel | O que pode fazer |
|---|---|
| Gestor | Edita tudo no módulo: colaboradores e habilidades, ausências, missões, ciclos, alocações, metas semanais, feriados e parâmetros; inicia e conduz o fluxo de gestão de qualquer projeto; define quem participa da conferência. A aba Conferência exige o papel próprio. |
| Visualizador | Consulta todas as abas, menos Conferência e Simulador de transporte (permissão adicional); edita o fluxo de gestão dos projetos em que é Líder de Projetos ou Gestor de Contrato. |
| Comercial | Consulta o módulo e cadastra documentos comerciais do projeto (proposta comercial, pedido de compra, contrato). |
| Operações | Consulta o módulo e responde os itens de Operações: aviso aos colaboradores, planos de equipe e logística, atendimento e datas do cliente, pré-job, transporte e frete, conclusão de campo e retorno; cadastra documentos técnicos. |
| Ativos | Consulta o módulo e responde os itens de equipamentos: plano, teste e acessórios, retorno e avarias; cadastra requisitos do cliente e certificados. |
| Suprimentos | Consulta o módulo e responde os itens de materiais: plano de insumos, separação e conferência. |
| Administrativo/RH | Consulta o módulo e responde documentação, exames e treinamentos por colaborador, cadastro no cliente, envio de documentos, integração e hospedagem; cadastra requisitos do cliente e certificados. |
| QSMS | Consulta o módulo e responde a verificação de QSMS da preparação; cadastra requisitos do cliente e certificados. |
| Conferência de alocação | Só a aba Conferência (semana, mês e locais das obras): salva dias, confere colaboradores, fecha e reabre semanas. Não lê o restante do Efetivo. |

### Perfis do módulo de Relatórios (RDO)

| Perfil | Descrição |
|---|---|
| **MANAGER** (Gestor) | Conta ADMIN. Acesso total: gerencia projetos, colaboradores e usuários, revisa, aprova, solicita assinatura e cria relatórios "Somente serviço" |
| **COORDINATOR** (Coordenador) | Conta INTERNAL. Vê a fila de pendentes de todos os projetos. Pode receber duas permissões adicionais em Gestão de Contas: **Revisar relatórios** (abrir a edição do gestor, salvar, aprovar e devolver) e **Somente serviço** (criar relatórios de serviço sem RDO de obra). Não exclui relatórios |
| **COLLABORATOR** (Colaborador) | Cria e edita relatórios de campo; visibilidade limitada aos projetos vinculados |
| **CLIENT** (Cliente) | Visualiza, assina (aprova) ou reprova os relatórios dos seus projetos via portal dedicado |

### Navegação

- O hub em `/modulos` lista apenas os módulos liberados para a conta.
- Contas de cliente entram direto no portal (`/rdo/cliente`).
- No primeiro login com mais de um módulo, o usuário é levado ao hub com um tutorial de boas-vindas. Avisos de novidade de módulo ainda não vistos (com prazo) também abrem o hub.
- Fora isso, a entrada é o último módulo acessado, lembrado por usuário neste navegador (`localStorage`); sem registro, o primeiro módulo disponível.
- Conta só com emissão de RDO de obra (`SITE_RDO`, sem papel no RDO) abre o formulário `/rdo/relatorio/novo`.
- Rotas legadas continuam válidas e abrem as telas do RDO: `/home`, `/andamento`, `/meus-relatorios` (e `/arquivados`), `/relatorio/novo`, `/relatorios/novo`, `/relatorios/:id`, `/gestor`, `/coordenador`, `/cliente` e subrotas. `/rdo/relatorios-operacionais` redireciona para `/manutencao-producao`.
- Páginas sem login: `/login`, `/forgot-password`, `/reset-password`, `/confirmar-email`, `/privacidade` (e `/direitos`), `/notificacoes/:token`, `/pesquisa/:token`, `/assinar/:token`, `/rdo-publico/:token`, `/epi/assinar/:token`, `/assinaturas/assinar`, `/validar-assinatura/:codigo`, `/validar-documento/:codigo`, `/validar-epi/:codigo` e `/q/:token` (QR code do equipamento). `/conta` é a página da própria conta.
- A aplicação avisa quando há uma versão nova publicada (`app-version.json`) e oferece atualizar a página.

---

## Funcionalidades por Módulo

### Relatórios e Projetos (RDO)

#### Projetos

- Cadastro com dados do cliente (nome, CNPJ, e-mails principal e CC, signatários), código, contrato, locais, operador, jornada padrão e numeração inicial por tipo de relatório
- Signatários marcados para assinar ou não os relatórios de serviço, e opção de exigir assinatura desses relatórios
- Categorização por segmento de cliente (`clientSegment`, só segmentos ativos)
- Arquivamento, desarquivamento e exclusão (gestor)
- Controle de visibilidade (visível a colaboradores / somente gestor), usuários autorizados por projeto e escolha das áreas em que um projeto "somente gestor" aparece (Efetivo, Acompanhamento, API, CRM, Omie, Pontomais)
- Projeto recebido por integração fica pendente de conferência antes de receber relatórios
- Conta de cliente criada automaticamente com CNPJ e e-mail principal (também para e-mails em cópia e signatários; não em projeto "somente gestor")
- Ao arquivar, a tela oferece o envio da pesquisa de satisfação

#### Relatórios

- Criação assistida com rascunho automático (um por usuário, projeto e data, protegido contra salvamentos simultâneos)
- Equipe sugerida pelo último RDO e pelo planejamento do Efetivo; equipamentos sugeridos pelo romaneio de saída; equipamento e sistema do cliente sugeridos pelo escopo ([guia](docs/SISTEMAS_DO_CLIENTE.md))
- Múltiplos tipos (ver [Tipos de Relatório](#tipos-de-relatório)); cada serviço finalizado do RDO gera seu relatório técnico
- Serviço não finalizado fica **em andamento** no projeto e pode ser continuado nos RDOs seguintes. O gestor pode excluí-lo enquanto o RDO de origem não tem assinatura; depois disso, encerra a pendência informando o motivo, sem alterar o RDO assinado e sem contar no avanço
- Fluxo de status: `PENDING → APPROVED → SIGNED`, com retorno para revisão (`RETURNED`). Editar um relatório aprovado o leva de volta a `PENDING` como edição pendente, que o autor pode desfazer e o revisor pode descartar. A reprovação do cliente não muda o status: marca o relatório para correção
- Revisão pelo gestor ou pelo coordenador com a permissão **Revisar relatórios**; coordenador com **Criar relatórios somente de serviço** cria relatórios só de serviço (Gestão de contas)
- Versionamento e log de auditoria dos relatórios (auditoria visível a quem revisa)
- Registro de **DDS (Diálogo Diário de Segurança) por turno** no RDO, com temas configuráveis
- **Recusa de serviço por segurança** no RDO: serviço não realizado, quem recusou (da equipe do dia) e relato obrigatório; sai numa tabela própria do documento e pela API (`GET /api/integracoes/v1/rdo/recusas-seguranca`)
- Standby do cliente separado da pausa por nossa conta, com sugestão a partir das anotações (ver [Recursos de IA no RDO](#recursos-de-ia-no-rdo-openai))
- Aviso não bloqueante quando a data do relatório está no futuro ou em outro ano
- Download individual ou em lote (ZIP, até 100) em PDF; DOCX individual e em lote para quem revisa
- Fotos PNG/JPG/WebP/HEIC convertidas para JPEG, com download de cada foto
- Anexos PDF do revisor (até 20 arquivos, 200 MB no total), reordenáveis e juntados ao PDF entregue
- Numeração sequencial por tipo e projeto; quem revisa pode alterar o número
- Campos obrigatórios de diâmetro e comprimento por tubulação (limpeza, flushing e pressão); a medição definida no escopo aparece direto no serviço
- Upload manual de RDO (gestor), com leitura automática dos campos do PDF, dados operacionais (horas, equipes, colaboradores históricos), troca do PDF e modo de assinatura
- Serviços históricos por CSV, sem PDF, para o avanço do Acompanhamento ([guia](docs/SERVICOS_HISTORICOS.md))
- Reemissão do PDF por administrador, exceto em relatórios assinados ou enviados manualmente

#### Portal do Cliente

- Login com o e-mail principal do projeto (contas antigas por CNPJ continuam reconhecidas)
- Abas por tipo de relatório com contagens; RDOs a partir da aprovação; relatórios de serviço depois que o RDO de origem e os anteriores forem assinados, ou por liberação manual do gestor
- Aprovação por assinatura eletrônica (portal ou link do e-mail), com "Assinar selecionados" e "Baixar selecionados"
- Reprovação do RDO com **justificativa obrigatória**, pelo portal ou pelo link de assinatura
- Identificação do cliente que reprovou (nome + e-mail) no e-mail a quem aprovou o relatório
- Histórico de reprovações exibido por relatório
- Link da pesquisa de satisfação ativa e aceite do aviso de privacidade

#### Pesquisa de Satisfação (NPS)

- Envio manual por e-mail, só para projeto arquivado com e-mail principal: a tela oferece o envio ao arquivar no RDO e ao encerrar no Efetivo; também há **Enviar pesquisa** e **Reenviar pesquisa** nos projetos arquivados
- Podem enviar: gestor do RDO com conta de administrador, gestor do Efetivo, ou o Líder de Projetos / Gestor de Contrato do projeto encerrado; o reenvio é do gestor
- Link público com token criptografado, válido por 30 dias (`/pesquisa/:token`); reenviar uma pesquisa expirada gera outra
- Tipos de pergunta: NPS (0–10), SCALE (1–5), SELECT, TEXT
- Perguntas configuráveis pelo gestor; lembretes automáticos a cada 3 dias até expirar, com opt-out
- Resposta exige aceite do aviso de privacidade; e-mail a quem enviou e aos coordenadores quando respondida, e a gestores e coordenadores quando expira
- Follow-up: `OPEN`, `CONTACTED`, `RESOLVED`, `NOT_APPLICABLE`

#### Dashboard NPS

- Restrito a Gestor e Coordenador (o coordenador não vê projetos "somente gestor")
- Filtros por ano, trimestre e mês
- Score NPS com benchmark, distribuição (Promotores / Neutros / Detratores), médias por pergunta e evolução mensal
- Alerta de queda, NPS por responsável, drivers de satisfação, evolução por cliente e painel de follow-up
- Exportação CSV e planilha XLSX

#### Dashboard de Estatísticas de Projetos

- Restrito a Gestor e Coordenador
- Filtros: período (máx. 2 anos), projeto(s), segmento e status (ativo / arquivado / todos)
- Granularidade: dia, semana, mês, ano
- Considera relatórios aprovados e assinados (até 5.000 RDOs por consulta)
- Métricas: dias executados, horas diurnas/noturnas, horas extras, dias e horas em standby do cliente e pausas por nossa conta, médias de colaboradores por RDO
- Breakdown por serviço: filtragem (volume de óleo em L), flushing/limpeza/pressão (tubulações por diâmetro em metros), sistemas e mangueiras por unidade; usa as correções feitas nos relatórios de serviço depois da assinatura
- Timeline gráfica e exportação em CSV ou XLSX (resumo geral, por projeto, por serviço)
- **Relatório de alocação** mensal de colaboradores: consulta, PDF, envio manual de mês encerrado e destinatários configuráveis

#### Data Book

- PDF consolidado do projeto (dados gerais, curva de avanço, diário com fotos, RLQ/RCPU/RTP/RLM, FDS e certificados de calibração), pelo botão **Data Book** (gestor: Projetos e Arquivados; coordenador: Aprovados e Arquivados)
- Escopo do projeto completo ou de uma proposta (principal ou adicional), no período entre o primeiro e o último RDO aprovado
- Revisão de textos, responsáveis, limites de RCPU, FDS do Estoque, certificados, ortografia e avisos; prévia editável no próprio documento
- Cada geração cria uma revisão `DB-<código>-<seq>`; **Editar** salva uma nova revisão sem alterar as anteriores. Geração em fila no worker (Python). Detalhes: [backend/databook/README.md](backend/databook/README.md) e [docs/DATABOOK_POR_PROPOSTA.md](docs/DATABOOK_POR_PROPOSTA.md)

#### Recursos de IA no RDO (OpenAI)

- **Adequar para relatório:** gestor e coordenador reescrevem Atividades do dia, Observações, Motivo da hora extra, Motivo do standby e textos do Data Book; o texto só vai para o campo depois de revisado e aplicado
- **Sugestão de standby:** as anotações são lidas como linha do tempo para achar as paradas e deduzir o fim de cada uma (retomada escrita, próximo horário citado ou saída do turno). O aviso aparece abaixo da anotação assim que a parada é identificada, e um diálogo curto mostra o que foi achado para confirmar. O almoço (12h às 13h) sai sozinho; só a janta é perguntada. Problema no nosso equipamento ou acidente nosso vai para a pausa por nossa conta, que é controle interno (estatísticas e Acompanhamento), fora do PDF e do portal; o resto vira standby no RDO
- Sem `OPENAI_API_KEY`, o botão não aparece e a sugestão de standby usa a identificação local por palavras-chave. Limites e tetos: [docs/ADEQUAR_ANOTACOES.md](docs/ADEQUAR_ANOTACOES.md)

### Acompanhamento de Projetos

- Seções **Dashboard**, **Projetos**, **Sede** e **Custo** (esta só para o Gestor do módulo)
- **Dashboard** de previsto x realizado por projeto (venda e custo previstos, realizado pago, margem e execução), com filtros de modalidade, situação, categoria de gasto e indicador, e o realizado das compras Omie por categoria
- **Cards de projetos** em **Em andamento**, **Futuros**, **Pausadas**, **Arquivados** e **Conferidas** (arquivados marcados como conferidos pelo Gestor), com avanço do escopo, custo consumido, dias e HH trabalhados e alertas de prazo, custo, parado e standby; projeto não arquivado sai de **Futuros** quando chega à Execução na Evolução do Efetivo ou quando já tem dias, horas ou avanço lançados; **Futuros** e **Pausadas** também mostram as oportunidades sinalizadas no PrismaCRM
- **Detalhe do projeto** com gastos, avanço, relatórios assinados e prazo, e abas de equipe, financeiro, qualidade e notas da gestão, equipamentos e romaneios e avanço diário; histórico de standby (cliente × pausa por nossa conta)
- **Avanço** por quantitativos dos serviços (medições dos RDOs ponderadas por serviço, com composição por serviço) ou por dias trabalhados (equipe dos RDOs ÷ dias previstos × colaboradores planejados), escolhido no cronograma; avanço manual quando não há escopo mensurável ou forçado por projeto ou divisão
- **Cronograma e escopo previsto** (serviços, sistemas, quantitativos e horas) a partir da revisão selecionada do Access ou do ComercialAPP, com conferência das [horas previstas comerciais](docs/HORAS_PREVISTAS_COMERCIAIS.md), percentual da proposta considerado, divisões (escopo, equipamento do cliente ou período), [conciliação de sistemas](docs/conciliacao-por-medicao.md) e correção da metragem validada
- **Meta semanal** por projeto ou grupo de missões: até 6 metas (serviço, qualquer serviço, avanço do projeto ou equipe mínima no dia), por colaborador por dia ou no total da semana, regra E/OU, dias de contagem e repetição nas semanas seguintes; no detalhe do projeto, um card próprio abaixo dos indicadores mostra a meta e o resultado da última semana fechada e expande o detalhe; aparece também no Efetivo
- **Propostas**: escolha da revisão que vale e propostas adicionais (extra escopo) com inclusão por métrica ([ponte ComercialAPP](docs/comercialapp-bridge.md), [extra escopo](docs/COMERCIALAPP_EXTRA_ESCOPO.md)); **grupos de missões** (mesclar/desmesclar) somam cards, detalhe, metas, romaneios e faturamentos
- **Custos de mão de obra (HH)** a partir do ponto sincronizado com o Ponto Mais, por mês-calendário: folha rateada pelas horas de RDO, sobra em Sede e folga, teto de horas extras por cargo, dias de quem dorme fora ou em casa (por colaborador) e custos anuais fixos de EPI e exames/treinamentos; parâmetros por cargo com histórico de vigências, reajuste de HH em lote, valor-hora por colaborador e exclusão de colaboradores do custo dos projetos
- Demais custos: compras do **Omie** por categoria (incluída/ignorada pelo Gestor; só o admin oculta categorias), **estoque** consumido (filtros e químicos; químicos pela saída em romaneio ou, sem ela, pelo Omie) e **custos manuais** lançados no detalhe do projeto
- **Custos detalhados**: no bloco "De onde veio o custo" do painel do projeto (ou do grupo de missões, respeitando a divisão aberta), o botão *Ver custos detalhados* abre um diálogo com cada custo importado: títulos do Omie por fornecedor ou por título (categoria, NF/documento, parcela, emissão, vencimento, pago/a pagar), movimentos de estoque (item, quantidade, custo unitário do lote, fornecedor e NF da compra; devoluções abatem) e custos manuais. Os totais seguem as mesmas regras do card. A mão de obra continua detalhada por colaborador na aba Equipe. Leitura: `GET /api/acompanhamento/comercial/projetos/:id/detalhe?fields=cost-entries` (e `/grupos-missoes/:id/detalhe`)
- **Impostos e faturamento**: ISS, PIS, COFINS, INSS de NF e [motor de IRPJ e CSLL](docs/MOTOR_IRPJ_CSLL_PRESUMIDO.md), sobre a venda prevista ou o faturamento real; faturamentos realizados (NFS-e, NF-e e notas de débito) por projeto e grupo
- Aba **Sede**: Sede 5002, Galpão 5003 e Sede 5000, com período (mês, trimestre, semestre, ano ou personalizado), total, pago, em aberto, categorias principais e indicadores operacionais de Manutenção (5002) e Produção (5004)
- Aba **Custo** (Gestor): Cargos, Ponto, Auditoria (ponto × RDO, exporta CSV/XLSX), Custo/hora, Categorias Omie e Simulador
- Permissões: o visualizador vê Dashboard, Projetos e Sede, inclusive custos de mão de obra; o Gestor configura custos, metas, escopo, divisões, grupos, revisões e custos manuais; impostos e faturamentos exigem admin ou Gestor com a permissão adicional **Visualizar impostos pagos e faturamentos realizados no projeto**

### Manutenção e Produção

- Emissão de RDOs de manutenção (`RDO_MAINTENANCE`) e de produção (`RDO_PRODUCTION`), lançados nos projetos fixos 5002 e 5004
- Jornada da equipe, turno noturno e justificativa obrigatória quando há hora extra; rascunho salvo no navegador
- **Manutenção**: descrição das atividades do dia e, por equipamento, serviços do perfil de manutenção, observações, serviços de terceiros e até 10 fotos
- **Produção**: ao menos uma limpeza química, com descrição, material (aço carbono, inox, CuNiFe ou outros) e quantidade em kg
- **Manutenção avulsa**: registro de manutenção de um equipamento sem RDO
- **Manutenção não passa por aprovação**: ao salvar, o RDO de manutenção ou a manutenção avulsa é concluído (`APPROVED`, exibido como *Concluído*) e entra no histórico, na programação e nos indicadores; o autor ou um administrador ainda pode editar, mas **a edição passa por aprovação**. Se o PDF falhar, o registro fica `PENDING` até ser salvo de novo
- **Edição de manutenção concluída**: vira um pedido com o antes e o depois de cada campo. A versão publicada e o PDF continuam valendo até o supervisor da manutenção ou um administrador aprovar (o PDF é refeito) ou recusar com motivo; o autor pode cancelar. Uma edição pendente por registro; os dois lados são avisados na central de notificações. O **Histórico de edições** no próprio registro guarda quem editou, o que mudou, quem decidiu e quando (`MaintenanceEditRequest`)
- Registros aprovados por uma pessoa no fluxo antigo continuam só para consulta; os que ficaram pendentes são concluídos com `node scripts/conclude-pending-maintenance.js` (`--apply` para gravar)
- **Produção** segue com revisão `PENDING` → `APPROVED` ou `RETURNED`; o devolvido é corrigido e reenviado pelo autor; aprovado não é mais editado; cada mudança fica no histórico de revisão
- Produção é aprovada pelo Gestor do RDO
- Cada manutenção gera um PDF guardado no equipamento, com o nome e a assinatura do supervisor global (Equipamentos › Manutenção, com conta interna e assinatura); sem supervisor válido, sai sem assinatura
- Abas **Programação** (próxima manutenção pelo prazo da categoria: vencida, vence hoje, em dia, sem histórico, não configurado) e **Histórico de manutenção** (busca, filtro por categoria e ordenação)
- Somente contas internas; só o autor ou um administrador edita o relatório
- Papéis de Equipamentos consultam as manutenções concluídas no histórico do equipamento
- Histórico do controle legado importável por script ([guia](docs/importacao-historico-manutencao-legado.md))

### Qualidade

- Registros de desvio, lição aprendida, incidente, reclamação de cliente e melhoria, numerados por tipo e ano (ex.: `D-001/26`)
- Naturezas e subnaturezas, com ordenação e ativação/desativação
- Impacto (alto, médio, baixo), disposição (tratar, monitorar, arquivar/divulgar), ação, responsável e prazo; em desvio, natureza, descrição, impacto, disposição e status são obrigatórios, e "Tratar" exige a ação definida
- Status: aberto, em triagem, em observação, em ação, fechado e divulgado
- Registro marcado como recorrente quando a mesma natureza tem 3 ou mais ocorrências em 12 meses
- Até 20 evidências por registro (links ou anexos de imagem/PDF) e exportação em XLSX
- Desvios do projeto também aparecem no painel do projeto do Acompanhamento, para quem tem papel na Qualidade
- Gestor cria, edita e exclui; Visualizador consulta e exporta
- API de integrações: consulta de registros, naturezas e evidências e criação de desvio, incidente ou reclamação de cliente (com `Idempotency-Key`), limitada aos projetos e escopos do token

### Efetivo Operacional

Planejamento e acompanhamento das equipes de campo em `/efetivo`. Quem participa depende da classificação local (Administração → Colaboradores e classificação; ver [docs/workforce-classification.md](docs/workforce-classification.md)). Abas:

- **Visão geral**: capacidade, alocação e alertas do dia, com filtro por função.
- **Calendário**: missões e ausências por dia, semana ou mês.
- **Colaboradores**: cadastro operacional, situação, alocação planejada em 90 dias, admissão (inclusive provisória), alerta de férias e ausências (férias, folga, afastamento, fadiga offshore, ASO e treinamento). Visão **Lista** ou **Por habilidades**, com a matriz 0–3 de Flushing, Limpeza química, Filtragem, Hidrojato e Teste hidrostático. Filtro **Somente habilitados offshore**; nos demais filtros, o cargo "– Onshore/Offshore" conta como o cargo base. Painel de documentos, exames e treinamentos publicados pelo Conecta RH.
- **Disponibilidade**: situação diária e necessidade de equipe num período de até 370 dias, em Kanban ou calendário.
- **Evolução**: Kanban da gestão de projetos, de Handover comercial a Encerrado (Análise inicial, Aguardando planejamento, Planejamento da mobilização, Preparação, Mobilização, Em execução, Desmobilização, Pós-job e Documentação/medição). Cada etapa tem checklists por área, documentos do projeto e condições para avançar.
  - No Handover se definem Líder de Projetos, Gestor de Contrato e se o projeto será executado na Sede. Na Sede não há Mobilização nem Desmobilização, e equipamentos, insumos, logística e QSMS deixam de ser obrigatórios.
  - O planejamento define cargos e quantidades e monta a missão: ciclos de mobilização, alocações com ciclos individuais, alocação automática, conflitos, pré-admissão e documentação do Conecta. Os destinatários dos relatórios são exigidos antes da Preparação e revisados ao iniciar a execução.
  - A Preparação traz o pré-job, com data agendada e data real editáveis.
  - Em campo, entrar em execução exige a data efetiva de mobilização. O painel da execução tem meta semanal, revisão semanal e desvios. Com a previsão de término vencida, alocar alguém pede a nova previsão.
  - Pós-job e encerramento têm checklists próprios. Ao encerrar, o projeto é arquivado em Relatórios e o app oferece enviar a pesquisa de satisfação.
  - Avisos por e-mail cobrem os marcos D-90 a D-1, o cadastro no cliente e conflitos de recursos. Projetos já em andamento podem entrar pelo resumo legado.
- **Produtividade**: indicadores realizados e evolução mensal por colaborador, com parâmetros de referência.
- **Simulador de transporte** (permissão adicional do Efetivo): para cada colaborador, compara as opções de ônibus e avião, somando passagem, traslado e horas em viagem pelo valor-hora do cargo, e mostra a opção mais barata para ele e o custo total da equipe. Endereços pelo Google Maps e trajetos pesquisados na web pela IA da OpenAI, em até 3 trechos quando não há linha direta. O preço não vem da pesquisa: cada trajeto tem o link da busca na Decolar da Livelo, na ClickBus ou na Quero Passagem, já na data da viagem, e a pessoa digita o preço que viu. O tempo de viagem vem estimado e pode ser trocado: ônibus pelas linhas do Google Maps (ou tempo de carro mais 40%, sem linha cadastrada) e avião pelos voos registrados na ANAC, numa tabela do repositório refeita com `node scripts/update-flight-times.mjs` (em `backend/`). O custo é calculado no servidor: o valor-hora só chega à tela de ADMIN e do Gestor do Efetivo. Nada é gravado. Ver [specs/044-simulador-transporte](specs/044-simulador-transporte/spec.md).
- **Conferência** (papel próprio): conferência semanal, visão mensal e locais das obras. A sugestão de cada dia combina ponto, RDO, planejamento, ajustes manuais, ausências e calendário; a localização das batidas do Ponto Mais aparece só como evidência. Falta é registrada manualmente. Conferir folga, férias ou afastamento sem ausência cadastrada avisa os gestores. A semana fecha depois do domingo, com todos conferidos. O Conecta lê o resultado pela API de integrações.
- **Administração**: funções operacionais (cor e limite de permanência), meta de utilização planejada, acessos do módulo, participação na conferência, feriados, e-mails de aviso e histórico de atividade, salvos automaticamente.

Cenários de planejamento e contratações previstas existem só na API interna (`/api/efetivo/planning/scenarios`), sem tela.

### Romaneio de Equipamentos

- Romaneios de saída e entrada, com rascunhos por usuário
- Saída só para obra não concluída; a entrada aceita obra concluída e lista o saldo enviado e ainda não devolvido do projeto; itens extras só na entrada
- Catálogo por categoria: itens manuais, do arquivo (`ROMANEIO_EQUIPMENT_FILE`), dos equipamentos de categorias com "Sincronizar com o Romaneio" e dos itens de Estoque; itens de Equipamentos ou Estoque são editados no módulo de origem
- Etiquetas com QR Code por item ou por categoria e leitura de QR pela câmera ao montar o romaneio; o QR abre a página pública `/q/:token`
- **Checklist** na saída para categorias com checklist de romaneio: conforme, não conforme ou não aplicável, com assinatura do responsável e PDF próprio
- Romaneio em PDF e DOCX; PDF do catálogo
- E-mail aos destinatários da aba E-mails (só Gestor) a cada romaneio criado, com PDF e checklist anexados
- Itens de Estoque geram movimentações automáticas (uso em projeto na saída, devolução de obra na entrada); editar o romaneio estorna e refaz só os itens alterados
- Gestor e Operador criam e consultam; editar um romaneio exige conta Gestor ou Coordenador do RDO
- **Chegada e descarga** (`/api/logistica`): em Efetivo › fluxo de gestão do projeto › Ver romaneios, cada saída registra descarga parcial ou total (a total encerra o romaneio) e importa o CT-e do Omie pelo ID, com nota fiscal opcional do mesmo projeto. Disponível para administradores, líder ou planejador do fluxo e usuários autorizados no projeto; também pela API (`POST /api/integracoes/v1/logistica/descargas`)
- Consolidação do catálogo de equipamentos por script ([guia](backend/scripts/consolidate-romaneio-equipment-catalog.md))

### Estoque

- Categorias e itens de dois tipos: filtro (quantidade inteira) e produto químico (kg ou L, com UN, CAS e dados da FDS usados no Data Book); ativação/desativação e exclusão só sem movimentações
- Lotes com NF, fornecedor, validade e custo unitário; produto químico exige lote e validade na compra
- Entradas (compra, devolução de obra, inventário) e saídas (uso em projeto, perda, descarte por validade, inventário), até 100 itens por operação; perda, descarte e inventário exigem justificativa
- Saída de lote vencido pede confirmação; lotes que vencem em até 30 dias são sinalizados
- Estorno de movimentações
- Resumo de saldos, obras de cada item e exportação das movimentações em CSV/XLSX
- Documentos em PDF por item e checklist de romaneio por categoria ou item
- Integração com o romaneio (lote pela validade mais próxima) e com os custos do Acompanhamento
- Gestor cadastra e movimenta; Visualizador consulta

### Equipamentos

- Cadastro por categoria, com campos próprios (texto, número, data, lista, texto longo); categoria só é excluída sem equipamentos
- Recursos ligados por categoria: anexar documentos, calibração, documentação técnica em PDF, Dados Técnicos, Manual de Operação, módulo de manutenção, sincronização com o Romaneio e checklist de romaneio
- **Visão geral**: situação da calibração, com filtros e exportação CSV/XLSX
- **Calibração** com data, vencimento e certificado em PDF com link público
- **Dados Técnicos**: datasheet gerado em PDF, com fotos e revisão; os anteriores ficam arquivados. **Padrões de dados técnicos** reaproveitam os campos entre categorias
- **Manual de Operação**: passos com até 10 fotos, modelo na categoria e passos próprios por equipamento, em PDF
- **Checklist de funcionamento** (modelo da categoria ou do equipamento) para impressão em PDF ou XLSX
- **QR Code**: página pública `/q/:token` com manual, datasheet, certificado, checklist, última manutenção e arquivos; por documento, acesso público, com login de colaborador ou oculto
- **Manutenção** (Gestor): supervisor global, perfis de serviços, perfil e prazo por categoria, perfil próprio por equipamento; histórico de manutenções concluídas
- **Configurações** (Gestor): categorias, padrões de dados técnicos e vínculo das categorias com os campos de equipamento do RDO
- **Notificações** (Gestor): vencimento da calibração (padrão 30, 15 e 7 dias, no dia e a cada 5 dias depois de vencer, entre 9h e 10h de Brasília), calibração renovada e equipamento cadastrado (desligado por padrão); contas internas ou e-mails avulsos, com escolha por aviso
- Unidades, manômetros e contadores de partículas do RDO são cadastrados aqui; `/api/units`, `/api/manometers` e `/api/particle-counters` só leem (escrita responde 409)
- Equipamentos enviados por romaneio aparecem no painel do projeto do Acompanhamento
- Manual do usuário em `/equipamentos/manual`

### Liberação de EPI

- Catálogo por nome e CA, com tamanhos opcionais (padrão P, M, G, GG, XG e Especial); item com tamanhos exige tamanho na entrega; remover do catálogo só desativa
- Fichas por colaborador, com busca, seleção em lote e PDF da ficha (ativos ou arquivados)
- **Assinatura por link público** (`/epi/assinar/:token`, válido por 7 dias), com aviso de privacidade; o PDF assinado fica no link por 24 horas e a autenticidade é conferida em `/validar-epi/:codigo`
- Solicitar de novo substitui o link ativo; solicitações têm log de auditoria
- **Devolução total ou parcial** de EPI assinado: quantidade e data geram novo link de assinatura, sem passar do saldo não devolvido; vários EPIs selecionados saem em um único link, e devoluções ainda não assinadas podem ser reemitidas (o link anterior deixa de valer); a página do link informa que se trata de devolução
- EPI não assinado pode ser editado (sem solicitação ativa) ou removido; remover com assinatura pendente cancela a entrega e expira o link
- **Guarda de 20 anos (NR-6)**: entrega assinada não é editada nem excluída, só arquivada; a regra também vale no banco, por trigger
- Arquivar e restaurar registros, inclusive assinados; um EPI devolvido só é restaurado sem devolução vinculada ativa
- Perfil do colaborador para a ficha (CPF, matrícula, admissão e cargo)
- Técnico gerencia fichas e catálogo; Colaborador vê só a própria ficha
- O link de assinatura é compartilhado manualmente (não há e-mail); consolidação de tamanhos por script ([guia](backend/scripts/consolidate-epi-sizes.md))

### Privacidade (LGPD)

- Formulário público em `/privacidade/direitos`, com protocolo `LGPD-AAAAMMDD-…`, até 5 pedidos por IP a cada 15 minutos e deduplicação em 24 horas; sem SMTP ou sem destinatário o pedido é recusado (503), para nenhum ficar sem aviso
- Módulo **Privacidade › Solicitações LGPD** (`/privacidade/solicitacoes`), só para contas ADMIN com o papel `privacy:admin`: aviso por e-mail a essas contas e a `PRIVACY_NOTIFICATION_EMAIL`, verificação de identidade registrada, resposta por e-mail (acuse, pedido de verificação ou resposta final) e conclusão com evidência
- Autoatendimento em **Minha conta › Privacidade**: exportação dos próprios dados em JSON e pedido de eliminação (vira solicitação para análise manual; nada é apagado na hora)
- Conta de cliente precisa aceitar o termo de privacidade vigente; sem o aceite a API responde 428 `CLIENT_PRIVACY_CONSENT_REQUIRED`
- Retenção por job diário no worker (`DATA_RETENTION_JOB_ENABLED`) ou script (`npm run retention:dry-run` / `retention:apply`); colaboradores, pesquisas e arquivos de projetos têm flags próprias, e exceções por projeto ou colaborador ficam em **Sincronizações › Exceções da retenção LGPD** ([procedimento](LGPD_PROCEDIMENTO_TITULARES_INCIDENTES.md), [ROPA](LGPD_ROPA.md), [conformidade](LGPD_COMPLIANCE.md))

### Assinaturas Avulsas

- Envio de um ou vários PDFs, sem limite de quantidade e com até 200 MB e 500 páginas por arquivo e até 20 assinantes por documento, com verificação SHA-256
- Preparação de lote com rolagem contínua, separadores sem sobreposição, navegação anterior/próximo, seleção direta e posições salvas para retomada
- Um único link por assinante reúne somente os documentos nos quais ele possui campos; uma confirmação aplica a assinatura a todos eles, com PDFs finais separados
- Biblioteca com um card por lote, PDFs listados dentro dele e convites centralizados por assinante, inclusive com status diferentes entre documentos
- Publicação e assinatura do conjunto em transações, com auditoria e finalização independentes por documento
- Convites individuais por e-mail ou cópia manual, com renovação, revogação, expiração (link válido de 1 hora a 90 dias) e retry durável
- Link público recebido no fragmento da URL e enviado à API somente no header `X-Signature-Token`
- Finalização recuperável do PDF, página de evidências, código/QR e validação pública por hash
- Arquivamento, cancelamento e exclusão lógica em qualquer status, exceto durante a finalização (concluídos também, com confirmação digitada); a exclusão pode ser desfeita por 90 dias (`ASSINATURAS_DELETED_RETENTION_DAYS`) e depois os PDFs são apagados, ficando registro, hashes e trilha
- Ações em lote (arquivar, restaurar, excluir) em até 500 documentos, com seleção por seção da biblioteca e resultado por documento; renomear em qualquer status, exceto durante a finalização
- Compartilhamento pelo proprietário com usuários que têm o papel `assinaturas:user`: **ver** (PDF, páginas e auditoria) ou **editar** (também o rascunho e o nome); publicar, gerar links, cancelar, arquivar, excluir e compartilhar continuam só do proprietário
- Exclusão da conta apaga na hora os documentos não concluídos do proprietário e mantém os concluídos sem proprietário; fica bloqueada (409) se houver documento em finalização
- Auditoria append-only e anonimização do IP/User-Agent da trilha após 2 anos

Para habilitar os lotes em um ambiente existente, aplique as migrações com
`npm --prefix backend run prisma:deploy` e publique frontend, backend e as
configurações atualizadas do Nginx. Os arquivos Compose de produção, homologação e
desenvolvimento fixam `ASSINATURAS_MAX_PDF_MB=200`, prevalecendo sobre o limite de
20 MB de env-files antigos. Recrie os containers para aplicar a configuração;
apenas reiniciar um container existente não atualiza suas variáveis. Fora do Compose
o padrão do backend já é 200 (`backend/src/config/env.js`); só confira se um env-file
antigo ainda define 20.

### Central de Notificações

- Sininho no cabeçalho com contador, abas **Não lidas**/**Todas**, atualização a cada 30 s e pop-ups de novos avisos (desativáveis por conta)
- Avisos de projeto cadastrado/recebido/liberado, relatório pendente de revisão ou devolvido, proposta do ComercialAPP, execução sem operador, falha de sincronização ou backup (administradores) e ausência a cadastrar na conferência de alocação (gestores do Efetivo)
- Leitura e exclusão por conta; permissões conferidas no servidor ([detalhes](docs/notification-center.md))

### E-mails Automáticos

- Autenticação do Exchange Online por OAuth2 app-only, sem senha da caixa ou interação de MFA ([configuração](docs/OUTLOOK_OAUTH2.md))
- Boas-vindas ao criar conta de cliente ou conta interna, e reenvio do primeiro acesso
- Novo projeto vinculado a um cliente que já tem conta
- Relatório aprovado (ao cliente: link de assinatura para signatários e de leitura para os demais, 30 dias), reprovado pelo cliente (a quem aprovou) e revisado após a reprovação
- Assinaturas: lembrete aos signatários a cada 3 dias por até 30 dias, agrupado por projeto; aviso de assinatura e cópia do RDO assinado (PDF ou ZIP), agrupados por projeto após 10 minutos sem novas assinaturas
- Relatórios de serviço liberados ao cliente, com os PDFs, quando o RDO é assinado
- Convite (envio manual) e lembrete da pesquisa de satisfação; aviso a quem enviou e aos coordenadores quando respondida, e a gestores e coordenadores quando expira
- Romaneio criado; lembretes de calibração; equipamento calibrado ou cadastrado
- Efetivo: marcos antes da mobilização, incompatibilidade de recursos e pedido de cadastro junto ao cliente
- Assinaturas avulsas: convite ao signatário e documento concluído
- Relatório mensal de alocação de colaboradores
- Recuperação de senha, troca de e-mail e código de verificação em duas etapas
- Pedidos LGPD e resposta ao titular
- Alertas operacionais para `OPERATIONS_ALERT_EMAILS` (erros, status, abuso e teto da OpenAI)
- Preferências por categoria pelo link no rodapé do e-mail (`/notificacoes/:token`)
- A liberação de EPI não envia e-mail: o link de assinatura é compartilhado manualmente

O relatório mensal de alocação, referente ao mês anterior, é enviado entre o dia 1º
e o 3º dia útil em `America/Sao_Paulo` (feriados corporativos e nacionais excluídos).
Antes do 3º dia útil, só sai se todas as semanas da conferência de alocação que tocam
o mês estiverem fechadas; no 3º dia útil, sai com o que houver. A rotina verifica a
data a cada hora e na inicialização do worker. O envio manual também exige um mês encerrado; a consulta e o PDF
continuam disponíveis para o mês atual. Destinatários em `ERROR` podem ser
retomados sem repetir envios em `SENT`. Registros em `CLAIMED` não são retomados
automaticamente, pois um envio pode ter sido aceito pelo SMTP antes de uma falha
na gravação no banco.

O status mensal é `SENT` quando todos os destinatários ativos têm envio concluído,
`SENT_WITH_ERRORS` quando apenas parte foi concluída e `ERROR` quando nenhum foi
concluído. `SENT` registra o envio ao SMTP, sem confirmar recebimento na caixa postal.

### Usuários e Contas

- Módulo **Administração** (só contas ADMIN): Contas (`/admin/accounts`), Tokens de API e Colaboradores e classificação; contas internas e de cliente, papéis por módulo, permissões de emissão e revisão de relatórios, desativação e exclusão com prévia do impacto (digita-se o usuário para confirmar)
- Conta nova é criada sem senha: o link de primeiro acesso (7 dias) vai por e-mail quando há e-mail e envio configurado; senão, a tela mostra o link para repassar à mão
- **Reenviar acesso** para conta de cliente com e-mail (link de redefinição de 1 hora) e **Gerar link de senha** para conta sem e-mail (24 horas)
- "Esqueci minha senha" (link de 1 hora) e troca de e-mail confirmada por link enviado ao novo endereço (1 hora); em conta de cliente cujo usuário é o e-mail, a troca também atualiza o usuário e os e-mails dos projetos
- **Minha conta** (`/conta`): e-mail, senha, notificações por e-mail, verificação em duas etapas e privacidade; os e-mails trazem link para ajustar as notificações sem login (`/notificacoes/:token`, 30 dias, uso único)
- Segmentos de cliente configuráveis, usados como filtro nas estatísticas

---

## Tipos de Relatório

| Sigla | Nome | Origem |
|---|---|---|
| RDO | Relatório Diário de Obra | Preenchido no campo; base dos demais |
| RTP | Relatório de Teste de Pressão | Serviço "Teste de pressão" finalizado no RDO |
| RLQ | Relatório de Limpeza Química | Serviço "Limpeza química" |
| RCPU | Relatório de Contagem de Partículas e Umidade | Serviços "Filtragem" e "Flushing" |
| RLM | Relatório de Limpeza Mecânica | Serviço "Limpeza mecânica" |
| RLF | Relatório de Flushing | Serviço "Flushing/Inibição" com tipo RLF |
| RLI | Relatório de Inibição | Serviço "Flushing/Inibição" com tipo RLI |
| RDO_MAINTENANCE | RDO de manutenção | Módulo Manutenção e Produção |
| RDO_PRODUCTION | RDO de produção | Módulo Manutenção e Produção |

---

## Integrações

- **Omie**: sincronização periódica de projetos, categorias, contas a pagar (compras), nomes dos fornecedores, contas a receber e faturamentos (NFS-e, NF-e de venda e notas de débito), nessa ordem; uma falha interrompe as etapas seguintes do ciclo, exceto a dos fornecedores, que só registra o erro. Habilitada por `OMIE_SYNC_ENABLED` e credenciais `OMIE_APP_KEY` / `OMIE_APP_SECRET`. Roda a cada `OMIE_SYNC_INTERVAL_MINUTES` (padrão 360; abaixo de 5 volta a 360), a primeira vez 60 s após a subida, no worker em produção. `OMIE_SYNC_SINCE_DAYS` (padrão 7) é a janela incremental só das contas a receber; `OMIE_TIMEOUT_MS` (padrão 30 s) é o prazo de cada chamada. O projeto Omie é vinculado ao projeto do app pelo número da OS (primeiro número de 3 ou mais dígitos do nome no Omie). Projetos com o canal **Omie** desligado na distribuição não são vinculados e mantêm os dados já gravados. Execução manual, só leitura no Omie: `node scripts/omie-sync.js [projetos|categorias|compras|fornecedores|receitas [dias]|faturamentos]` (em `backend`; sem argumento, roda tudo com as contas a receber completas).
- **Fornecedores do Omie** (`OmieSupplier`): o título de contas a pagar só traz o código do fornecedor; o nome vem de `ListarClientes` (500 por página). Ficam só os fornecedores citados nas compras espelhadas, com razão social, nome fantasia e CNPJ; de pessoa física fica só o nome, sem o CPF. A listagem completa roda quando há fornecedor novo sem nome ou uma vez por dia (para pegar renomeações); fora disso o ciclo pula a etapa. `node scripts/omie-sync.js fornecedores` força a leitura. Sem nome sincronizado, o detalhamento mostra "Fornecedor Omie nº <código>".
- **Reconciliação de custos Omie**: cada ciclo de compras lê o histórico completo antes de atualizar o espelho em uma transação. Títulos alterados são atualizados pelo ID Omie, sem deduplicar despesas legítimas de mesmo valor. Como o Omie pode incluir ou excluir registros enquanto as páginas são lidas, variações de total e repetições entre páginas são toleradas. A confirmação usa somente `ListarContasPagar`, sem consultar individualmente códigos apagados. Cada página deve estar estritamente ordenada por código: um ID não observado dentro do intervalo dessa mesma página está comprovadamente ausente; lacunas entre páginas não comprovam exclusão. Esses limites ambíguos são conferidos com páginas sobrepostas de 99/98/97 registros, em busca binária de até 20 páginas por tamanho para cada ID ausente, reaproveitando as páginas sobrepostas já lidas na mesma carga. Se a ausência não puder ser comprovada, a publicação é abortada e os custos anteriores são preservados. Cancelamentos e mudanças de projeto são reconhecidos nos títulos efetivamente listados. Títulos já espelhados que a movimentação das páginas omitiu são recuperados nas páginas sobrepostas; um título novo omitido só entra numa leitura seguinte. A primeira execução também elimina registros antigos, mesmo quando `purchasesBackfilledAt` já está preenchido. Projetos inativos e centros de custo da Sede são reconciliados; projetos com o canal Omie desabilitado são preservados. Respostas incompletas, falhas na confirmação dos ausentes ou na gravação preservam a última versão concluída.
- **Diagnóstico de paginação Omie (compras)**: quando uma página é rejeitada, o worker registra `[omie-sync] compras: paginação rejeitada` com motivo, etapa (`scan`, `overlap` ou `confirm_end`), página e tamanho solicitados, página retornada, totais e contagens declarada/recebida. Metadados não numéricos ou fora do intervalo seguro são registrados como `null`; não são registrados títulos, respostas brutas nem credenciais. A publicação continua bloqueada nas mesmas condições para preservar a versão anterior.
- **Impacto e acompanhamento da carga Omie**: as consultas de compras são sequenciais, com 100 registros por página e pausa de 100 ms entre chamadas (projetos, categorias e contas a receber usam 500 por página e faturamentos, 100, sem pausa). Falhas transitórias têm até três tentativas na mesma página, respeitando a espera informada pelo Omie e um intervalo mínimo de 61 segundos antes de repetir uma consulta. Antes disso, o cliente HTTP do Omie repete a mesma chamada até duas vezes, após 1 s e 3 s, em falha de rede, prazo esgotado ou HTTP 502/503/504; essas repetições não entram em `apiCalls` nem `retries`. Uma reconsulta intencional também respeita essa janela; HTTP 425 sem duração explícita aguarda 30 minutos, conforme os [limites oficiais do Omie](https://ajuda.omie.com.br/pt-BR/articles/8112984-limites-de-consumo-da-api-do-omie). As esperas são registradas nos logs, sem reiniciar a leitura já concluída. O banco só mantém uma transação durante a publicação em lotes, após terminar as consultas externas. A exclusão também confere o `syncedAt` original para preservar registros atualizados durante a leitura. Os logs mostram o progresso a cada 25 páginas e na conferência de sobreposições; o resumo registra `mode: FULL_SNAPSHOT`, `paginationChanges`, `duplicateRows`, `verifiedMissing`, `recoveredMissing`, `overlapPagesRead`, `apiCalls`, `retries`, `cooldownWaitMs`, `recordsDeleted` e `superseded`. Compras sempre leem o histórico completo; `OMIE_SYNC_SINCE_DAYS` e o argumento de dias não se aplicam a elas. `node scripts/omie-sync.js compras` executa somente essa reconciliação manualmente, sem alterar o Omie; receitas e faturamentos não precisam ser reprocessados para recuperar custos.
- **Faturamentos realizados**: o dashboard de cada projeto e grupo de missões lista NFS-e faturadas, NF-e de venda e notas de débito (ND) do contas a receber, com valor bruto, tomador e situação de recebimento. O histórico fiscal completo fica em `OmieInvoice`, separado dos títulos incrementais; parcelas não duplicam notas; cancelamentos, remessas, NF-e inutilizadas ou denegadas e NFS-e de homologação não entram no total. Notas de débito entram no total faturado, mas não na base do cálculo de impostos. Faturamentos e impostos só aparecem para administradores e gestores com a permissão adicional de impostos e faturamento. A atualização ocorre no ciclo Omie; falhas preservam a última consulta concluída. Após aplicar as migrations e gerar o Prisma Client, `node scripts/omie-sync.js faturamentos` (em `backend`) permite carregar somente esse histórico. A consulta usa o vínculo atual dos projetos Omie e não altera os cálculos gerenciais existentes de receita/impostos.
- **Importação comercial (Access)**: o `propostas_bd.accdb` é enviado em binário para `POST /api/acompanhamento/comercial/import` (até 10 MB, `Authorization: Bearer <COMMERCIAL_IMPORT_TOKEN>`) pelos scripts de [tools/comercial-import](tools/comercial-import/README.md). Grava só as propostas, por `cod_bd`, sem criar projetos; reenvio idêntico é reconhecido por hash.
- **Webhook de projetos**: recebe número, nome, cliente, CNPJ, `proposalCode`, revisão e local em `POST /api/webhooks/v1/projects`, protegido por `PROJECT_INTAKE_WEBHOOK_TOKEN`. O caminho antigo `POST /api/webhooks/projects` continua aceito, descontinuado (cabeçalhos `Deprecation`/`Link`, uso contado no painel de Operações; ver [docs/comercialapp-bridge.md](docs/comercialapp-bridge.md#webhook-de-projetos-versão-e-migração)). A proposta é exibida como `3088 Rev. 2`; quando a origem envia `revision: -1`, fica somente `3088` e a seleção comercial procura a revisão `0`. Quando a revisão principal existe na base comercial e ainda não há escolha vigente, ela é selecionada automaticamente. O projeto entra destacado e aguarda verificação manual do cadastro, mantendo disponível a troca manual da revisão. Reenvio idêntico retorna `already_exists`; uma revisão superior da mesma proposta e dos mesmos dados cadastrais atualiza o vínculo com retorno `updated`. Revisão inferior ou dados divergentes continuam retornando 409. `contractCode` não é aceito pelo webhook. `clientSegment` (opcional) preenche o segmento do cliente. Projeto excluído retorna 409; projeto com o canal **CRM e propostas comerciais** desligado na distribuição retorna 404. A criação/revisão e alterações manuais agendam a [busca de PDFs e escopo no ComercialAPP](docs/comercialapp-bridge.md), quando a conexão estiver configurada.
- **ComercialAPP (Precifica)**: recebe propostas aprovadas em `POST /api/acompanhamento/comercial/comercialapp/propostas` e, por uma fila persistida no worker, busca a revisão vinculada a cada projeto (orçamento, horas, escopo previsto e PDFs comercial/técnico no handover do Efetivo), confirmando cada importação com recibo. Propostas adicionais entram como contribuições do orçamento com `COMERCIALAPP_ADDITIONAL_CONTRACT=3`. Configurada por `COMERCIALAPP_API_URL` (HTTPS) e `COMERCIALAPP_SERVICE_TOKEN`; sem os dois, a fila fica desligada. Ver [docs/comercialapp-bridge.md](docs/comercialapp-bridge.md) e [docs/COMERCIALAPP_EXTRA_ESCOPO.md](docs/COMERCIALAPP_EXTRA_ESCOPO.md).
- **PrismaCRM — planejamento (`planning-1.0`)**: oportunidades sinalizadas chegam por `POST /api/integracoes/v1/acompanhamento/oportunidades` (escopos `acompanhamento.oportunidades.write` e `efetivo.projetos.create`, `Idempotency-Key` igual ao `eventId`) e aparecem em **Futuros**/**Pausadas**; a venda ganha principal com dados completos cria o projeto. Namespace por `CRM_PLANNING_TENANT_ID`/`CRM_PLANNING_ENVIRONMENT`; reconciliação em `GET .../oportunidades/vinculos` e `.../por-origem/prismaCRM/{externalId}`. Ver [docs/PRISMACRM_OPORTUNIDADES.md](docs/PRISMACRM_OPORTUNIDADES.md).
- **Ponto Mais**: com `PONTOMAIS_API_TOKEN`, o worker faz a carga histórica de jornada (lotes de até 31 dias) e depois atualiza diariamente, a partir das 03:00 (America/Sao_Paulo), os 31 dias anteriores até a véspera; o Gestor também sincroniza um período manualmente em Acompanhamento › Custo › Ponto. Pendências de vínculo (funcionários e etiquetas de projeto), correção do projeto do dia, dias com ponto e sem alocação e auditoria ponto × RDO alimentam o custo de mão de obra; o ponto também alimenta a sugestão da conferência de alocação do Efetivo. A coordenada de cada batida fica guardada por 90 dias e aparece só como evidência de local na conferência; depois sobra um resumo calculado contra os locais das obras. O upload de planilha `.xlsx` (`POST /api/acompanhamento/ponto/import`) é só contingência.
- **Conecta RH**: recebe do Conecta, em `POST /api/integracoes/v1/rh/conecta/eventos` (credencial com acesso global e escopo `rh.conecta.eventos.write`; salário-base exige `rh.conecta.salarios.write`), cargos, salário-base por cargo, vínculos (inclusive pré-admissão), trocas de cargo e documentos, exames e treinamentos. O worker reconcilia pendências a cada 5 minutos e, com `CONECTA_RH_API_URL` e `CONECTA_RH_READ_TOKEN`, recupera por snapshot e feed. Cargos novos aguardam classificação local antes de entrar no Efetivo. No sentido inverso, o Conecta lê alocações diárias e status da conferência em `GET /api/integracoes/v1/efetivo/conferencia/alocacoes` (escopo `efetivo.conferencia.read`). Ver [docs/INTEGRACAO_CONECTA_RH.md](docs/INTEGRACAO_CONECTA_RH.md) e [docs/INTEGRACAO_CONECTA_ALOCACOES.md](docs/INTEGRACAO_CONECTA_ALOCACOES.md).
- **OpenAI**: adequação de textos e sugestão de standby no RDO (ver [Recursos de IA no RDO](#recursos-de-ia-no-rdo-openai)); a chave fica só no backend e há tetos diários e mensais de tokens.
- **Monitoramento operacional**: `GET /api/operations/status` (só ADMIN) alimenta o módulo **Sincronizações** do hub (`/operacoes`), atualizado a cada minuto: último deploy, backup local, cópia externa (B2), teste de restauração, abuso e uso da OpenAI, Omie, banco comercial, uso do webhook antigo do PrismaCRM, jobs recorrentes e travas, e as exceções da retenção LGPD (`GET`/`PUT /api/operations/retention-holds`). O job `operational-alert-check` (`OPERATIONS_ALERT_JOB_ENABLED=true`) avisa os pontos de atenção por e-mail (`OPERATIONS_ALERT_EMAILS`) e/ou webhook (`OPERATIONS_ALERT_WEBHOOK_URL`); erros 5xx e falhas de job também saem por e-mail, com controle de repetição. Detalhes em [deploy/PRODUCTION.md](deploy/PRODUCTION.md#observabilidade-operacional).
- **Error tracking**: com `VITE_ERROR_TRACKING_ENABLED=true` (ou `VITE_ERROR_TRACKING_ENDPOINT` definido), o frontend envia erros não tratados para `POST /api/operations/client-errors` (rota pública, até 60 por minuto), que os repassa só ao webhook `ERROR_TRACKING_WEBHOOK_URL`. Erros 5xx, exceções não tratadas e falhas de job do backend e do worker vão para o mesmo webhook e, com `OPERATIONS_ALERT_EMAILS`, por e-mail. `ERROR_TRACKING_PROVIDER` só rotula o evento.
- **ZapSign (legado)**: só para RDOs antigos assinados pela ZapSign: download do PDF assinado (guardado em cache local após o primeiro download) e o job `legacy-zapsign-reconciliation`, que a cada 15 min marca como assinados os RDOs aprovados já concluídos na ZapSign. Credenciais `ZAPSIGN_USERNAME`/`ZAPSIGN_PASSWORD`/`ZAPSIGN_ORGANIZATION_ID` ou `ZAPSIGN_API_TOKEN`; sem elas, o download responde 503 e o job só registra o aviso. As Assinaturas Avulsas não usam a ZapSign.
- **Logs centralizados**: o Grafana Alloy de `deploy/logs` (projeto `filtrovali-logs`) envia os logs dos contêineres de produção e homologação ao Grafana Cloud (Loki), mascarando senhas, tokens, e-mails e CPFs. O painel "filtroAPP — saúde" está em `deploy/logs/painel-saude.json`. Ativação e buscas em [deploy/LOGS.md](deploy/LOGS.md).

---

## API de Integrações e Playground

A API de integrações é uma interface servidor a servidor, majoritariamente de consulta. O prefixo público é `/api/integracoes/v1`, e cada chamada precisa de uma credencial Bearer com os escopos e projetos necessários. Algumas escritas contratadas (projetos, fatos comerciais, documentos e oportunidades do PrismaCRM; registros de Qualidade e confirmação de descarga do Omni; eventos de RH do Conecta) aceitam simulação com `Prefer: validate-only`, sem gravar dados. Administradores do hub gerenciam essas credenciais em **Administração → Tokens de API** (`/admin/tokens`), onde também podem restringir projetos, CIDRs, validade, tamanho de página e cotas de uso e definir o modo das escritas (`LIVE` ou `SIMULATE`).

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
curl --fail-with-body --get \
  --header "Authorization: Bearer $FILTRO_API_TOKEN" \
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
- `status` em `/rdo/relatorios`: `PENDING`, `RETURNED`, `APPROVED` e `SIGNED`, separados por vírgula; exige `rdo.relatorios.todos.read`.
- `stage`: etapa do workflow em `/efetivo/projetos/status` (de `HANDOVER` a `FINISHED`).
- `weekStart` (segunda-feira) ou `from` e `to`: semanas do Acompanhamento e do ponto, até 12 semanas. Na conferência de alocação, `from` e `to` (até 93 dias) e `collaboratorId`.
- `referenceDate` (`AAAA-MM-DD`, obrigatório): salário e referência de HH por cargo.
- `maintenanceId` e `itemId`: filtros de relacionamento nas coleções correspondentes.
- `natureId`, `type`, `status`, `eventDateFrom` e `eventDateTo`: classificação, situação e período dos registros de Qualidade.
- `active`: situação dos cadastros que possuem `isActive`.
- `includeDeleted`: inclui registros de Qualidade excluídos e exige o escopo `qualidade.excluidos.read`.
- `updatedSince`, `updatedUntil` ou `createdSince`: janela de leitura incremental, conforme os timestamps existentes no recurso.
- `limit`, `cursor` e `snapshotAt`: paginação estável. Reutilize `page.nextCursor` sem alterá-lo e mantenha os mesmos filtros nas páginas seguintes. Na reconciliação de oportunidades do PrismaCRM, o cursor se chama `after`; na composição do avanço, `updated_since` é alias de `updatedSince`.

Operações de detalhe e download também mostram o parâmetro de caminho `id` (ou `externalId`, na consulta de oportunidade por origem do PrismaCRM), obtido na listagem do recurso correspondente.

Nem toda operação aceita todos os filtros. No painel, abra **Administração → Tokens de API → Testar API**, selecione a credencial e a operação; a seção **2. Informe os parâmetros** apresenta os campos válidos e exemplos específicos; cursor, snapshot e `projectId` ficam em **Paginação e filtros avançados**. Para a referência completa e os contratos versionados, consulte:

- [Guia da API de Integrações](docs/API_INTEGRACOES.md): índice de todas as operações, erros, cotas e política de versões
- [Contrato OpenAPI](specs/015-api-token-playground/contracts/openapi.yaml)
- [Catálogo operacional básico](specs/015-api-token-playground/contracts/operational-read.md)
- [Catálogo operacional expandido](specs/015-api-token-playground/contracts/operational-expanded-read.md)
- [Conferência de alocação para o Conecta](docs/INTEGRACAO_CONECTA_ALOCACOES.md)
- [RH — Conecta → FiltroAPP](docs/INTEGRACAO_CONECTA_RH.md)
- [Oportunidades do PrismaCRM](docs/PRISMACRM_OPORTUNIDADES.md)

---

## Configuração do Ambiente

### Desenvolvimento local (Node direto)

**Pré-requisitos:** Node.js 22+ (o CI usa 22 no backend e 24 no frontend), Docker (para o PostgreSQL). Para gerar PDF localmente: LibreOffice (`soffice` no PATH ou `LIBREOFFICE_BINARY`). Para o Data Book: Python 3 com `backend/databook/requirements.txt` e hunspell pt-BR.

#### 1. Subir o banco

```bash
POSTGRES_PASSWORD=postgres docker compose up -d
```

A senha precisa bater com a `DATABASE_URL` do `.env` (o `.env.example` usa `postgres:postgres@localhost:5432/filtrovali`). Não suba junto com o `docker-compose.local.yml`: os dois usam a porta 5432.

#### 2. Configurar o backend

```bash
cp backend/.env.example backend/.env
# Fora de produção só DATABASE_URL é obrigatória; SMTP_* e APP_URL só para enviar e-mails
```

#### 3. Instalar dependências, gerar cliente Prisma e aplicar migrations

```bash
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

O seed cria usuários de demonstração com senhas conhecidas (gestor, colaboradores e dois clientes) e, se já existirem, redefine a senha deles. Use só em banco local.

#### 4. Subir o backend

```bash
npm run dev   # node --watch; API em http://localhost:4000
```

Em desenvolvimento os jobs rodam dentro da API (`BACKGROUND_JOBS_IN_API`, padrão `true`). Para testar o worker separado: `BACKGROUND_JOBS_IN_API=false npm run dev` em um terminal e `npm run start:worker` em outro.

#### 5. Subir o frontend

Em outro terminal:

```bash
cd frontend
npm install
npm run dev
# SPA disponível em http://localhost:5173
```

O Vite encaminha `/api`, `/assets`, `/uploads`, `/relatorios` e `/certificados-calibracao` para `VITE_API_PROXY_TARGET` (padrão `http://localhost:4000`). `npm run preview` serve o build em `http://localhost:4173` com o mesmo proxy. Não há `frontend/.env.example`: crie `frontend/.env` só para sobrescrever alguma variável (veja [Variáveis de Ambiente › Frontend](#frontend-frontendenv)).

---

### Desenvolvimento local (Docker)

Sobe o PostgreSQL e o backend containerizado, útil para testar o ambiente próximo ao de produção.

```bash
# Criar backend/.env.docker.local (base: backend/.env.example) com, no mínimo:
#   DATABASE_URL=postgresql://postgres:postgres@postgres:5432/filtrovali?schema=public
#   NODE_ENV=development    (a imagem define production, que exige TRUST_PROXY, ALLOWED_ORIGIN e segredos)
#   REPORTS_DIR=/data/relatorios    (grava no volume do compose)
docker compose -f docker-compose.local.yml up -d --build

# As migrations rodam sozinhas na subida (prisma migrate deploy). Dados de demonstração, se quiser:
docker compose -f docker-compose.local.yml exec backend npx prisma db seed
```

O compose monta `backend/src`, `prisma`, `scripts`, `assets`, `shared`, `Modelos`, `equipamentos` e o pacote do Data Book. O container roda `node src/server.js` **sem watch**: depois de mudar o código, rode `docker compose -f docker-compose.local.yml restart backend`. Dependência nova ou mudança no `Dockerfile` pede `up -d --build`.

---

## Validação e Testes

O frontend usa TypeScript 7 para a checagem de tipos (`tsc`, incluído em `npm run build` e `npm run typecheck:rdo:e2e`). O alias `@typescript/native` instala esse compilador; o alias `typescript` aponta para `@typescript/typescript6`, que mantém a API usada pelo ESLint e pelos testes que analisam ou transpilam código TypeScript.

Preserve os dois aliases ao atualizar as dependências. A instalação continua sendo feita com `npm ci` dentro de `frontend`.

Antes de enviar uma alteração, rode as verificações correspondentes:

```bash
# Raiz: registry dos módulos, enums do Prisma, Dockerfile/compose, contrato visual e simulação das escritas v1
npm run architecture:check

# Backend
cd backend
npm test                  # node:test; inclui contrato da API, cobertura do .env.example e segurança das migrations
npm run contract:build    # se mudou rota: regera docs/api/openapi.internal.json

# Frontend
cd ../frontend
npm test                  # node:test (test/*.test.mjs)
npm run lint
npm run build             # tsc -b + vite build
npm run performance:check # orçamento de tamanho do bundle (depois do build)
```

No frontend, `tsc --noEmit` solto não confere nada (o projeto usa referências); use `npm run build` ou `tsc -b`.

As suítes do backend que precisam de PostgreSQL só rodam com a variável do banco de teste definida (`TEST_DATABASE_URL`, `ACOMPANHAMENTO_TEST_DATABASE_URL`, `HTTP_PERFORMANCE_TEST_DATABASE_URL`… e `EFETIVO_DB_TESTS=1`); sem ela são puladas. Use banco descartável. `backend/test/ci-db-suite-coverage.test.js` garante que cada suíte de banco está ligada no CI.

Testes de navegador com API simulada: `npm run test:rdo`, `npm run test:performance` e as configs `frontend/playwright.*.config.ts`. Jornadas com backend e banco reais: [frontend/e2e/real/README.md](frontend/e2e/real/README.md).

**CI** (`.github/workflows/ci.yml`):
- arquitetura;
- backend em 3 fatias com PostgreSQL 16 (`scripts/run-test-shard.js`), testes Python do Data Book e auditoria de dependências;
- suítes de PostgreSQL por tema;
- frontend: build + `performance:check`, testes, lint, auditoria e testes de navegador;
- E2E real com a imagem de produção do backend e Mailpit;
- Docker: composes, testes do Nginx e build das imagens de homologação;
- papel restrito do banco.

Checks obrigatórios na `main`: Architecture, Backend, Frontend, Docker, Commercial contributions, PrismaCRM planning, Omni phase 2, HTTP performance contracts, Conecta allocation, Notifications, RDO equipment, Database least-privilege role, E2E (real stack) e Docs in sync.

**Documentação no mesmo PR.** `.github/docs-map.json` liga áreas do código aos docs. PR que muda o código de uma área sem mudar o doc correspondente reprova no check **Docs in sync** (`.github/workflows/docs-sync.yml`). Se a mudança não altera o que está documentado, ponha na descrição do PR a linha `Documentação: não se aplica — <motivo>`. Para conferir localmente: `node scripts/check-docs-sync.mjs --base origin/main --head HEAD --body "<descrição do PR>"`.

---

## Deploy em Produção

A aplicação usa `docker-compose.prod.yml` para PostgreSQL, o serviço one-shot `migrate` (aplica as migrations e termina), o backend (API), o worker (jobs recorrentes, filas e alertas) e o Nginx interno. O repositório independente [infra-proxy](https://github.com/pedro-pn/infra-proxy), mantido em `../infra-proxy` ao lado deste checkout, executa o Caddy, que ocupa as portas públicas 80/443, termina o TLS e encaminha o domínio da aplicação para o Nginx pela rede externa `proxy-net`. O Caddyfile, o Compose e os runbooks do proxy pertencem a esse repositório; veja [deploy/INFRA-PROXY.md](deploy/INFRA-PROXY.md) para o contrato de integração e a migração de uma VPS existente.

A homologação usa `https://filtrostaging.filtrovali.com.br` no mesmo Caddy, com acesso restrito pelos IPs de `STAGING_ALLOWED_IPS` e sem publicar a porta `8080`. Veja a configuração e a migração em [deploy/STAGING.md](deploy/STAGING.md).

> Consulte [deploy/PRODUCTION.md](deploy/PRODUCTION.md), [deploy/INFRA-PROXY.md](deploy/INFRA-PROXY.md), [deploy/BACKUP.md](deploy/BACKUP.md), `Checklist-Producao.txt` e o `RUNBOOK.md` do repositório `infra-proxy` antes de operar a produção. Os comandos abaixo são apenas um resumo e pressupõem que volumes, rede e arquivos de ambiente já foram preparados conforme esses guias.

### Subida inicial

```bash
# No servidor, com backend/.env.production preenchido (modelo: backend/.env.example)
docker network inspect proxy-net >/dev/null 2>&1 || docker network create proxy-net
for v in filtrovali_pgdata filtrovali_relatorios filtrovali_certs filtrovali_certbot_www; do
  docker volume inspect "$v" >/dev/null 2>&1 || docker volume create "$v"
done
mkdir -p /root/backups/filtrovali/status

# Proxy compartilhado, se ainda não estiver em execução
docker compose -f ../infra-proxy/docker-compose.yml up -d

docker compose --env-file backend/.env.production -f docker-compose.prod.yml config -q
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d --build

# O serviço one-shot `migrate` aplica as migrations (com MIGRATION_DATABASE_URL, o dono
# das tabelas) antes de backend e worker iniciarem; para conferir/reaplicar:
docker compose --env-file backend/.env.production -f docker-compose.prod.yml run --rm --no-deps migrate
```

> **Não rode o seed (`prisma db seed`) em produção.** Ele cria contas de demonstração com
> senhas conhecidas, inclusive o administrador `gestor`, e redefine a senha delas se já
> existirem. Se ele for usado para obter o primeiro acesso de um banco novo, troque a senha
> dessas contas ou desative-as logo em seguida.

O `--env-file` entrega ao Compose a senha do Postgres e as variáveis de interpolação
(`BACKEND_DATABASE_CONNECTION_LIMIT`, `OPERATIONS_STATUS_DIR` etc.); sem ele, use um `.env`
na raiz do projeto no servidor com essas variáveis.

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
docker compose --env-file backend/.env.production -f docker-compose.prod.yml up -d --build

# 3. Conferir as migrations (o `up` já roda o serviço `migrate` antes do backend)
docker compose --env-file backend/.env.production -f docker-compose.prod.yml logs migrate
```

API e worker conectam com o papel restrito `filtrovali_app`; só o `migrate` usa o
dono das tabelas. Ativação e volta atrás: `deploy/PRODUCTION.md`, seção
"Papel restrito do banco".

### Arquitetura de produção

```
Internet
   │
   ▼
Caddy :80/:443 (TLS e proxy reverso compartilhado, repositório infra-proxy)
   │  rede proxy-net
   ▼
Nginx HTTP interno
   ├── /                         → SPA React (arquivos estáticos)
   ├── /assets/*                 → imagem do Nginx; se faltar, backend
   └── /api, /health, /uploads,
       /relatorios, /certificados-calibracao → Backend Express :4000
                                                    │
   Worker (jobs, filas e alertas) ──────────────────┤
   migrate (one-shot, aplica migrations) ───────────┤
                                                    ▼
                                              PostgreSQL :5432
```

- Nginx, backend (`4000`) e PostgreSQL (`5432`) **não** publicam portas no host em produção.
- O Caddy emite e renova os certificados TLS; não há Certbot ativo nessa topologia.
- Tamanho máximo de requisição no Nginx: **270 MB** (`client_max_body_size`, para PDFs de assinatura avulsa de até 200 MB em base64). Cada rota do backend tem limite menor: 200 MB no PDF de assinatura avulsa (`ASSINATURAS_MAX_PDF_MB`), 50 MB no PDF de RDO enviado à mão, 20 MB em documentos do projeto (`PROJECT_DOCUMENT_MAX_MB`) e 1 MB no JSON comum.
- Domínio principal: `app.filtrovali.com.br`
- Domínio legado: `relatorios.filtrovali.com.br` responde 301 para `https://app.filtrovali.com.br` com o mesmo caminho; a raiz `/` vai para `/rdo`.

### Backup

O backup automático de produção é executado pelo crontab de `root` em UTC:
cópias completas locais às 00h, 03h, 08h, 13h, 18h e 23h; envio diário ao B2 às
02h; mensal no dia 1 às 01h; ensaio de restauração no dia 2 às 04h30.
Configuração, retenção e caminhos conferidos em 25/11/2026:
[guia de backup e restore](deploy/BACKUP.md). Cada execução grava
`status/backup-latest.json` (e `offsite-latest.json` nas rotinas com B2), lidos pelo
módulo Sincronizações (`/operacoes`).

---

## Variáveis de Ambiente

### Backend (`backend/.env`)

Onde ficam: em produção, todas as variáveis abaixo vão em `backend/.env.production` (homologação: `backend/.env.staging`), carregado pelo Compose em backend, worker e migrate. Exceções: `POSTGRES_PASSWORD` (container do Postgres e backup, também no env do backup em `/root/.config/filtroapp-backup/env`), `APP_GIT_SHA` (gravada na imagem pelo `deploy/deploy-prod.sh`), `NODE_ENV`/`BACKGROUND_JOBS_IN_API`/limites de conexão (fixados no `docker-compose.prod.yml`; os limites vêm de `BACKEND_DATABASE_CONNECTION_LIMIT` e `WORKER_DATABASE_CONNECTION_LIMIT`, padrões 8 e 2). Nunca registre valores reais aqui nem no Git; `backend/.env.example` lista todas as variáveis lidas pelo backend (o teste `backend/test/env-example-coverage.test.js` falha se faltar alguma).

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DATABASE_URL` | Sim | Connection string PostgreSQL da API, worker e scripts; o backend não sobe sem ela. Em produção/homologação, com o papel restrito `filtrovali_app` (`deploy/db/app-role.sql`) |
| `MIGRATION_DATABASE_URL` | Não | Connection string do dono das tabelas, lida só pela CLI do Prisma (`backend/prisma.config.ts`) no serviço `migrate`. Sem ela, a CLI usa `DATABASE_URL`. O Compose a zera em backend e worker |
| `DATABASE_CONNECTION_LIMIT` | Não | Tamanho do pool (padrão 10, de 1 a 50) quando a `DATABASE_URL` não traz `connection_limit` |
| `DATABASE_CONNECT_TIMEOUT_MS` / `DATABASE_IDLE_TIMEOUT_MS` / `DATABASE_STATEMENT_TIMEOUT_MS` / `DATABASE_LOCK_TIMEOUT_MS` / `DATABASE_IDLE_TRANSACTION_TIMEOUT_MS` | Não | Limites do pool `pg` e da sessão PostgreSQL (padrões 5000, 30000, 30000, 5000 e 30000 ms) |
| `PRISMA_SLOW_QUERY_MS` | Não | Loga queries Prisma acima do limite em ms (padrão 0, desligado) |
| `SLOW_OPERATION_LOG_MS` | Não | Loga operações internas lentas acima do limite em ms (padrão 0, desligado) |
| `NODE_ENV` | Sim em produção | Padrão `development`. `production` ativa as validações obrigatórias (`TRUST_PROXY`, `ALLOWED_ORIGIN`, `SIGNATURE_TOKEN_SECRET`, `SURVEY_TOKEN_SECRET`, `API_TOKEN_HASH_KEY_V1`). A imagem Docker do backend já define `production` |
| `APP_ENV` | Não | `development` / `test` / `staging` / `production`; distingue homologação de produção quando `NODE_ENV=production` nas duas |
| `PORT` | Não | Porta do backend (padrão `4000`) |
| `BACKGROUND_JOBS_IN_API` | Não | Roda os jobs dentro da API (padrão `true`); o Compose de produção usa `false` e os jobs rodam no worker |
| `WORKER_HEALTH_FILE` | Não | Arquivo de batimento do worker lido pelo healthcheck (`scripts/check-worker-health.js`; padrão `/tmp/filtro-worker-health.json`) |
| `APP_GIT_SHA` | Não | SHA do commit gravado na imagem; aparece em `/health` e nos alertas |
| `APP_URL` | Para e-mail | URL base pública dos links de e-mail (produção: `https://app.filtrovali.com.br`). O boot não a exige |
| `ALLOWED_ORIGIN` | Sim em produção | Origens do frontend aceitas pelo CORS e pela checagem de origem das escritas por cookie, separadas por vírgula. Em produção o boot falha se vazia; fora dela, vazia libera qualquer origem |
| `TRUST_PROXY` | Sim em produção | Configuração Express `trust proxy`. Na stack Docker com Nginx use `uniquelocal` ou CIDRs explícitos |
| `SURVEY_TOKEN_SECRET` | Sim em produção | Segredo longo e estável para tokens de pesquisa |
| `SURVEY_TOKEN_SECRET_PREVIOUS` | Não | Segredos antigos aceitos durante rotação de tokens de pesquisa |
| `SIGNATURE_TOKEN_SECRET` | Sim em produção | Segredo longo e estável para links de assinatura de RDO, EPI e assinaturas avulsas |
| `SIGNATURE_TOKEN_SECRET_PREVIOUS` | Não | Segredos antigos aceitos durante rotação de tokens de assinatura |
| `SESSION_ABSOLUTE_HOURS` / `SESSION_REMEMBER_DAYS` / `SESSION_IDLE_HOURS` | Não | Prazos da sessão do navegador: 168 h, 30 dias com "lembrar", 12 h de inatividade (0 desliga) |
| `SESSION_COOKIE_SECURE` | Não | Atributo `Secure` dos cookies de sessão; padrão `true` em produção |
| `SESSION_BEARER_BROWSER_UNTIL` | Não | Fim da transição Bearer→cookie da sessão (data ISO ou `never`); padrão 2026-12-20 em produção |
| `TWO_FACTOR_ENFORCEMENT` | Não | `on`/`off`: exige o código por e-mail das contas ADMIN. Padrão `on` em produção e `off` fora dela. `off` desliga o 2FA de todos (emergência, veja [Senhas e sessões](#senhas-e-sessões)). Na homologação o compose usa `off`, salvo `STAGING_TWO_FACTOR_ENFORCEMENT=on` |
| `SMTP_HOST` | Para e-mail | Servidor SMTP (`smtp.office365.com`) |
| `SMTP_PORT` | Não | Porta SMTP (padrão `587`) |
| `SMTP_SECURE` | Não | Padrão `false`; para Exchange Online na porta 587, mantenha `false` (STARTTLS) |
| `SMTP_AUTH_MODE` | Não | `oauth2` para aplicação Microsoft Entra; `password` mantém o modo legado. Se omitido, OAuth2 é escolhido quando alguma credencial Microsoft existe |
| `SMTP_USER` | Para e-mail | Caixa do Exchange usada como remetente e identidade XOAUTH2 |
| `SMTP_PASS` | Só no modo `password` | Senha SMTP legada; não é usada no modo OAuth2 |
| `SMTP_FROM` | Para e-mail | Remetente (ex.: `Filtrovali <no-reply@…>`) |
| `MICROSOFT_TENANT_ID` | No modo `oauth2` | ID do diretório (tenant) do Microsoft Entra |
| `MICROSOFT_CLIENT_ID` | No modo `oauth2` | ID da aplicação (client) registrada no Microsoft Entra |
| `MICROSOFT_CLIENT_SECRET` | No modo `oauth2` | **Valor** do segredo da aplicação, nunca o "Secret ID" |
| `SEND_CLIENT_EMAILS` | Não | Padrão `true`. Use `false` em homologação/testes para bloquear todos os envios operacionais |
| `SMTP_TEST_DEST` | Não | E-mail destino do script `test-email.js` |
| `ASSETS_DIR` | Não | Diretório de assets estáticos servidos em `/assets` (padrão `<cwd>/assets`) |
| `REPORTS_DIR` | Não | Diretório dos relatórios e uploads (padrão `<cwd>/Relatórios`) |
| `UPLOAD_DIR` | Não | Alias antigo de `REPORTS_DIR` |
| `LIBREOFFICE_BINARY` / `DOCX_TO_PDF_TIMEOUT_MS` | Não | Executável do LibreOffice (padrão `soffice`) e prazo da conversão DOCX → PDF (padrão 60000 ms) |
| `REMOTE_IMAGE_TIMEOUT_MS` | Não | Prazo para baixar imagem remota no PDF de relatório (padrão 15000) |
| `DATABOOK_PYTHON` / `DATABOOK_TIMEOUT_MS` / `DATABOOK_HUNSPELL` / `DATABOOK_HUNSPELL_DICT` | Não | Gerador Python do Data Book e verificação ortográfica (padrões `python3`, 600000 ms, `hunspell`, `pt_BR`; a imagem usa `/opt/databook-venv/bin/python`) |
| `PROJECT_DOCUMENT_MAX_MB` | Não | Tamanho máximo dos documentos do projeto (padrão 20, máximo 100) |
| `ROMANEIO_EQUIPMENT_FILE` | Não | Catálogo de equipamentos do Romaneio (padrão: arquivo `equipamentos` da raiz; na imagem, `/workspace/equipamentos`) |
| `ASSINATURAS_MAX_PDF_MB` | Não | Limite de cada PDF de assinatura em MB (padrão `200`) |
| `ASSINATURAS_MAX_PAGES` | Não | Máximo de páginas por PDF avulso (padrão `500`) |
| `ASSINATURAS_MAX_SIGNERS` | Não | Máximo de assinantes por documento (padrão `20`) |
| `ASSINATURAS_TOKEN_MAX_DAYS` | Não | Validade máxima do convite em dias (padrão `90`) |
| `ASSINATURAS_DELETED_RETENTION_DAYS` | Não | Retenção de arquivos excluídos em dias (padrão `90`) |
| `ASSINATURAS_PREVIEW_SCALE` | Não | Escala inicial da renderização da prévia (padrão `1.5`) |
| `ASSINATURAS_PREVIEW_CONCURRENCY` | Não | Renderizações simultâneas de prévia de PDF (padrão 1, de 1 a 4) |
| `API_TOKEN_HASH_KEY_V1` | Sim em produção | Chave de pelo menos 32 caracteres usada para derivar hashes dos tokens da API de integrações |
| `API_TOKEN_ACTIVE_KEY_VERSION` | Não | Versão ativa da chave de hash dos tokens (padrão `1`) |
| `API_TOKEN_GLOBAL_MAX_PAGE_SIZE` | Não | Teto global de itens por página da API (padrão `500`) |
| `API_TOKEN_DEFAULT_REQUESTS_PER_MINUTE` / `API_TOKEN_DEFAULT_REQUESTS_PER_DAY` | Não | Cotas padrão de requisições por credencial (60 por minuto, 10000 por dia) |
| `API_TOKEN_DEFAULT_ROWS_PER_DAY` | Não | Cota padrão diária de linhas retornadas (padrão `500000`) |
| `API_TOKEN_COARSE_IP_REQUESTS_PER_MINUTE` | Não | Limite preventivo por IP antes de identificar a credencial (padrão 300) |
| `API_TOKEN_LOG_RETENTION_DAYS` | Não | Retenção dos logs de requisição da API (padrão `365`). Hoje só vale para `npm run retention:dry-run`/`retention:apply`; o job diário do worker usa sempre 365 |
| `API_TOKEN_MAX_OVERLAP_MINUTES` | Não | Sobreposição máxima entre tokens durante rotação (padrão `60`) |
| `COMMERCIAL_IMPORT_TOKEN` | Não | Token que protege o endpoint de importação comercial do Acompanhamento |
| `PROJECT_INTAKE_WEBHOOK_TOKEN` | Não | Token Bearer exclusivo do webhook de projetos; vazio mantém o endpoint desabilitado |
| `PROJECT_WEBHOOK_LEGACY_SUNSET` | Não | Data ISO (ex.: `2027-03-01`) enviada no cabeçalho `Sunset` do caminho antigo `/api/webhooks/projects`; vazio não envia |
| `OMIE_APP_KEY` / `OMIE_APP_SECRET` | Não | Credenciais da API Omie |
| `OMIE_SYNC_ENABLED` | Não | Ativa a sincronização automática com o Omie (padrão `false`) |
| `OMIE_SYNC_INTERVAL_MINUTES` | Não | Intervalo entre sincronizações Omie (padrão 360) |
| `OMIE_SYNC_SINCE_DAYS` | Não | Janela incremental de receitas Omie (padrão 7); compras sempre reconciliam o histórico completo |
| `OMIE_TIMEOUT_MS` | Não | Prazo de cada chamada à API Omie (padrão 30000; até 2 novas tentativas em falha de rede/502/503/504) |
| `PONTOMAIS_API_TOKEN` | Não | Token do Ponto Mais (cabeçalho `access-token`). Preenchido, o worker carrega o histórico de jornada e sincroniza diariamente às 03:00; vazio desliga a integração e o job |
| `CONECTA_RH_COMPANY_ID` / `CONECTA_RH_API_URL` / `CONECTA_RH_READ_TOKEN` | Não | Integração Conecta RH: empresa autorizada a publicar (UUID) e recuperação por snapshot/feed no worker |
| `CONECTA_RH_ALERT_AFTER_FAILURES` | Não | Alerta por e-mail da sincronização de RH só depois de N ciclos seguidos com falha (padrão 3 = 15 min); dentro de cada ciclo as leituras já têm nova tentativa com espera crescente |
| `COMERCIALAPP_API_URL` / `COMERCIALAPP_SERVICE_TOKEN` / `COMERCIALAPP_ADDITIONAL_CONTRACT` / `COMERCIALAPP_ALLOW_STAGING_HTTP` | Não | Ponte com o ComercialAPP (`docs/comercialapp-bridge.md`); `COMERCIALAPP_ADDITIONAL_CONTRACT` aceita vazio ou `3` |
| `CRM_PLANNING_ENVIRONMENT` / `CRM_PLANNING_TENANT_ID` | Não | Namespace do contrato planning-1.0 (PrismaCRM): `production` ou `sandbox` (vazio infere sandbox fora de produção); tenant padrão `filtrovali` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_REASONING_EFFORT` / `OPENAI_TIMEOUT_MS` | Não | "Adequar para relatório" e sugestão de standby; sem chave, o botão não aparece e o standby usa a identificação local. Padrões: `gpt-6-luna`, esforço `low` (`none`, `minimal`, `low`, `medium`, `high`), 30000 ms. A chave só existe no backend |
| `OPENAI_OCR_MODEL` / `OPENAI_OCR_REASONING_EFFORT` | Não | Leitura automática dos tickets de contagem de partículas no flushing/filtragem (feature 045). Padrão `gpt-6.2-sol` / `low` (avaliação de 22/12/2026; não usa `OPENAI_MODEL`, que é o Luna, mais barato e menos preciso na leitura de dígitos). Sem `OPENAI_API_KEY`, a leitura fica desligada e o RDO pede NAS/ISO à mão |
| `OPENAI_DAILY_TOKEN_BUDGET` / `OPENAI_MONTHLY_TOKEN_BUDGET` | Não | Teto de tokens da OpenAI no sistema, somando todos os usuários (padrão 1.500.000/dia e 20.000.000/mês; 0 desliga). Persistido no banco. Não substitui o limite no painel da OpenAI |
| `OPENAI_USER_DAILY_CALLS` / `OPENAI_BUDGET_ALERT_PERCENT` / `OPENAI_USD_PER_MILLION_TOKENS` | Não | Adequações por usuário por dia (padrão 100, no banco); percentual do teto que dispara alerta (padrão 80); preço opcional para estimar custo |
| `ABUSE_WINDOW_MINUTES`, `ABUSE_LOGIN_FAILURES_TOTAL`, `ABUSE_LOGIN_FAILURES_PER_IP`, `ABUSE_LOGIN_FAILURES_PER_ACCOUNT`, `ABUSE_RATE_LIMIT_HITS` | Não | Limites de alerta de abuso na janela (padrões 15 min, 100, 30, 15, 50). Ver `deploy/PRODUCTION.md`, "Abuso e custo" |
| `ABUSE_MONITOR_FLUSH_MS` | Não | Intervalo de gravação dos contadores de abuso no banco (padrão 30000, mínimo 1000) |
| `OPERATIONS_ALERT_JOB_ENABLED` | Não | Ativa o job de alertas operacionais (padrão `false`) |
| `OPERATIONS_ALERT_INTERVAL_MS` | Não | Intervalo do job de alertas (padrão 3600000, mínimo 60000) |
| `OPERATIONS_ALERT_WEBHOOK_URL` | Não | Webhook de alertas operacionais |
| `OPERATIONS_ALERT_EMAILS` | Não (recomendado em produção) | E-mails, separados por vírgula, que recebem erros 5xx, falhas de processo/job e alertas operacionais |
| `OPERATIONS_ALERT_EMAIL_THROTTLE_MINUTES` | Não | Janela mínima entre e-mails do mesmo erro (padrão 30) |
| `OPERATIONS_ALERT_REPEAT_HOURS` | Não | Reenvio do mesmo alerta operacional enquanto persistir (padrão 6) |
| `OPERATIONS_REQUIRE_BACKUP_STATUS` / `OPERATIONS_BACKUP_STATUS_FILE` / `OPERATIONS_BACKUP_MAX_AGE_HOURS` | Não | Monitoramento do backup local (idade máxima padrão 26 h) |
| `OPERATIONS_REQUIRE_OFFSITE_BACKUP_STATUS` / `OPERATIONS_OFFSITE_BACKUP_STATUS_FILE` / `OPERATIONS_OFFSITE_BACKUP_MAX_AGE_HOURS` | Não | Monitoramento da cópia externa (B2): padrão `false`, `/ops-status/offsite-latest.json`, 26 h |
| `OPERATIONS_REQUIRE_RESTORE_STATUS` / `OPERATIONS_RESTORE_STATUS_FILE` / `OPERATIONS_RESTORE_MAX_AGE_DAYS` | Não | Monitoramento do teste de restore (idade máxima padrão 30 dias) |
| `OPERATIONS_DEPLOY_STATUS_FILE` / `OPERATIONS_REQUIRE_DEPLOY_STATUS` | Não | Resultado do último `deploy-prod.sh` no painel e nos alertas (padrão `/ops-status/deploy-latest.json`) |
| `OPERATIONS_REQUIRE_RESTRICTED_DB_ROLE` | Não | `true` faz o status operacional (e o alerta) acusar quando a aplicação conecta com papel de dono/superusuário. Padrão `false` |
| `ERROR_TRACKING_PROVIDER` / `ERROR_TRACKING_WEBHOOK_URL` | Não | Captura e encaminhamento de erros (provedor padrão `webhook`, só rotula o evento) |
| `HEALTH_DB_TIMEOUT_MS` | Não | Prazo do `SELECT 1` de `GET /health`; acima disso responde 503 (padrão 2000) |
| `HTTP_PERFORMANCE_ENABLED` / `HTTP_PERFORMANCE_WINDOW_MS` / `HTTP_PERFORMANCE_SAMPLE_MS` | Não | Métricas de tempo por rota (p50/p95) gravadas no log como `[HTTP PERFORMANCE]` (padrões `false`, 900000, 100); resumo com `npm run performance:report` |
| `RESOURCE_LIST_CACHE_TTL_MS` / `DASHBOARD_CACHE_TTL_MS` | Não | Cache em memória das listagens e dos cards do painel, em ms (padrão 60000; 0 desliga) |
| `ACOMPANHAMENTO_READ_CACHE_ENABLED` e `ACOMPANHAMENTO_{RESPONSE,MONTHLY,REFERENCE,PROGRESS}_CACHE_ENABLED` | Não | Caches derivados do Acompanhamento: o principal tem padrão `false`; os subcontroles têm padrão `true` e só valem com o principal ligado |
| `DATA_RETENTION_JOB_ENABLED` | Não | Liga o job diário de retenção LGPD no worker: sessões/tokens expirados, IP/User-Agent antigos, logs da API (padrão `false`) |
| `COLLABORATOR_RETENTION_ENABLED` | Não | Com o job ligado, anonimiza colaboradores desligados há mais de 5 anos, exceto os marcados em `DataRetentionHold` (padrão `false`) |
| `PROJECT_FILE_RETENTION_ENABLED` | Não | Com o job ligado, remove fotos e PDFs anexados dos RDOs 10 anos após o encerramento do projeto, mantendo os PDFs emitidos/assinados e as exceções (padrão `false`) |
| `SURVEY_RESPONSE_RETENTION_ENABLED` | Não | Com o job ligado, apaga e-mail, notas e texto livre de pesquisas com mais de 2 anos (padrão `false`) |
| `LGPD_NOTIFICATION_EMAIL` / `PRIVACY_NOTIFICATION_EMAIL` | Não (recomendado em produção) | Destino dos pedidos de titulares; `PRIVACY_NOTIFICATION_EMAIL` tem prioridade |
| `PRIVACY_NOTICE_LEGACY_ROLLOUT_COMPAT_ENABLED` | Não | Compatibilidade do aviso de privacidade para contas antigas sem versão aceita (padrão `false`) |
| `ZAPSIGN_API_TOKEN` / `ZAPSIGN_ORGANIZATION_ID` | Não | Apenas para download de PDFs legados já assinados pela ZapSign |
| `ZAPSIGN_API_BASE_URL` / `ZAPSIGN_REFRESH_TOKEN` / `ZAPSIGN_USERNAME` / `ZAPSIGN_PASSWORD` | Não | Alternativa ao token fixo da ZapSign (download legado); base padrão `https://api.zapsign.com.br/api/v1`. Aliases antigos aceitos: `APSIGN_REFRESH_TOKEN`, `ZAPSIGN_LOGIN`, `ZAPSIGN_EMAIL`, `ZAPSIGN_SENHA`, `ZAPSIGN_ORG_ID` |
| `ZAPSIGN_TIMEOUT_MS` | Não | Prazo de cada chamada à ZapSign (padrão 30000) |

### Frontend (`frontend/.env`)

Não há `frontend/.env.example`. As variáveis `VITE_*` são lidas no build.

| Variável | Padrão | Descrição |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Base URL da API (prefixo das chamadas HTTP) |
| `VITE_ASSETS_BASE_URL` | _(vazio)_ | Base URL para assets estáticos do backend |
| `VITE_ERROR_TRACKING_ENABLED` | `false` | Ativa o envio de erros do navegador; também liga quando `VITE_ERROR_TRACKING_ENDPOINT` está definido |
| `VITE_ERROR_TRACKING_ENDPOINT` | `<VITE_API_BASE_URL>/operations/client-errors` | Destino dos erros do navegador |
| `VITE_MAINTENANCE_MODE` | _(vazio)_ | `true` gera um build que mostra só a página de manutenção (argumento de build da imagem Nginx) |
| `VITE_API_PROXY_TARGET` | `http://localhost:4000` | Só em `npm run dev`/`preview`: destino do proxy do Vite |
| `VITE_CACHE_DIR` | _(padrão do Vite)_ | Pasta de cache do Vite |
| `APP_GIT_SHA` | — | Versão gravada no build em `app-version.json` |

---

## Banco de Dados

O schema Prisma (`backend/prisma/schema.prisma`, 211 modelos) cobre todos os módulos. Modelos principais por domínio (`Prefixo*` = família de modelos):

**Relatórios e Projetos**

| Modelo | Descrição |
|---|---|
| `Project` / `ProjectAuthorizedUser` / `ProjectReportSeq` | Projeto de campo, acesso autorizado e numeração sequencial |
| `Report` / `ReportVersion` / `ReportDraft` / `ReportAttachment` | Relatório técnico, versões, rascunho e anexos |
| `ReportService` / `ReportCollaborator` / `ReportAuditLog` | Serviços, colaboradores e auditoria do relatório |
| `ReportSignature` / `ReportApprovalPostProcessingJob` | Assinatura interna e pós-processamento da aprovação |
| `ReportPdfAttachment` / `ReportEmailJob` | PDFs anexados ao relatório e fila durável de e-mails |
| `ReportMeasurementLink` | Vínculo do relatório com as medições do Acompanhamento |
| `ReportClientAccess` / `ClientReportReview` | Link do cliente ao relatório (token com validade) e aprovação/reprovação |
| `ChemicalCleaning` | Limpeza química registrada no relatório |
| `HistoricalServiceReport` | Serviços históricos (`docs/SERVICOS_HISTORICOS.md`) |
| `ProjectDatabook` / `ProjectDatabookRevision` | Data Book do projeto e revisões |
| `ProjectDocument` / `ProjectDocumentVersion` | Documentos do projeto e versões |
| `DdsTheme` | Temas de DDS configuráveis |
| `SatisfactionSurvey` / `SatisfactionSurveyQuestion` | Pesquisa de satisfação NPS e perguntas configuráveis |
| `AllocationReport*` | Relatório de alocação, destinatários e envios |
| `ClientSegment` | Segmentos de cliente configuráveis |

**Acompanhamento**

| Modelo | Descrição |
|---|---|
| `CommercialProposal` / `AccessImport` | Propostas comerciais e importações |
| `ProjectAdditionalProposal` / `ProjectContributionEvent` | Propostas adicionais no orçamento previsto e auditoria da seleção |
| `CommercialApp*` / `CommercialProposalSyncJob` | Ponte com o ComercialAPP: propostas, entregas, recibos e fila de sincronização |
| `Crm*` | Oportunidades do PrismaCRM, eventos, vínculo com projetos e recibos do contrato planning |
| `AcompanhamentoSetting` / `AcompanhamentoMissionGroup(+Member)` | Configurações e grupos de missões |
| `CostProfile` / `CostParameterSet` / `JobRole` | Perfis e parâmetros de custo por cargo |
| `PontoImport` / `PontoPeriodSummary` / `PontoNameAlias` | Importação e apuração do ponto |
| `PontoSync*` / `PontoExternalEmployee(+Link)` / `PontoProjectTagAlias` / `PontoIgnoredProjectTag` / `PontoDayProjectOverride` | Sincronização com o Ponto Mais, vínculo de funcionários, tags de projeto e escolha manual por dia |
| `PontoPunchLocation` / `WorkSite*` | Localização das batidas e locais de obra/Sede usados para avaliá-las |
| `ProjectBudget` / `ProjectManualCost` / `ProjectManualProgressHistory` | Orçamento, custos manuais e histórico de avanço |
| `ProjectPlanned*` / `ProjectServiceSystem` | Escopo, serviços, sistemas e horas previstas; equipamentos e sistemas do cliente |
| `ProjectRealizedCorrection` | Revisões do realizado validado |
| `ProjectPresentationCopy` / `ProjectManagementNote` / `ProjectExecutionWeeklyReview` / `MissionWeeklyProgressTarget` | Cópias congeladas para reunião, anotações de gestão, revisão semanal e meta semanal |
| `Omie*` / `IntegrationSyncRun` | Espelho de dados do Omie e execuções de sincronização |

**Manutenção, Qualidade e Efetivo**

| Modelo | Descrição |
|---|---|
| `MaintenanceRecord` / `MaintenanceThirdPartyService` / `MaintenanceAttachment` | Manutenções, serviços de terceiros e evidências |
| `MaintenanceProfile(+Item)` / `MaintenanceConfiguration` | Perfis de manutenção (padrão por categoria) e supervisor da manutenção |
| `OperationalReviewAudit` | Histórico de revisão dos relatórios operacionais e manutenções |
| `QualityRecord` / `QualityNature` / `QualitySubnature` / `QualityEvidence` | Registros, classificações e evidências de qualidade |
| `QualityRecordSeq` / `QualityRecordAuditLog` | Numeração e auditoria dos registros |
| `EfetivoPlan` / `EfetivoMissionPlan` / `EfetivoMissionCycle` / `EfetivoAllocationCycle` | Plano oficial ou cenário, missões e ciclos |
| `EfetivoMissionDemand` / `EfetivoMissionAllocation` / `EfetivoPlannedHire` | Demandas, alocações e contratações planejadas |
| `EfetivoSetting` / `WorkforceHoliday` / `WorkforceCalendarState` / `EfetivoAuditEvent` | Parâmetros, calendário e trilha de auditoria do planejamento |
| `ProjectWorkflow*` | Fluxo de gestão do projeto: demandas, checklists, documentação, fatos comerciais, liberação ao cliente, pendências, pós-job e eventos |
| `AllocationReview*` | Conferência de alocação semanal: semanas, linhas, dias, projetos do dia, visitas técnicas ainda sem missão e alertas de ausência |
| `CollaboratorAbsence` / `CollaboratorJobRoleHistory` / `WorkforceClassificationEvent` | Ausências, histórico de cargo e trilha da classificação da força de trabalho |
| `ConectaRh*` | Integração Conecta RH: eventos recebidos, recibos, pessoas e estado da sincronização |

**Romaneio / Estoque / Equipamentos / EPI**

| Modelo | Descrição |
|---|---|
| `Romaneio` / `RomaneioItem` / `RomaneioChecklist` / `RomaneioCatalog*` / `RomaneioNotificationRecipient` | Romaneios, itens, checklist, catálogo e destinatários de aviso |
| `LogisticsCte` / `LogisticsUnloading` | CT-e e descargas |
| `StockItem` / `StockCategory` / `StockBatch` / `StockMovement` / `StockItemDocument` | Estoque, lotes, movimentações e documentos |
| `Equipment` / `EquipmentCategory` / `EquipmentAttachment` / `EquipmentTechnicalStandard` | Equipamentos, documentação e normas técnicas |
| `CalibrationCertificate` / `CalibrationNotificationLog` | Calibração e avisos enviados |
| `CompanyEquipment` / `RdoEquipmentSlot` / `EquipmentNotification*` | Equipamentos da empresa, slots no RDO e notificações |
| `EpiRecord` / `EpiCatalogItem` / `EpiSignatureRequest(+AuditLog)` / `EpiCollaboratorProfile` | Fichas, catálogo, assinatura e cargo de EPI do colaborador |
| `Unit` / `Manometer` / `ParticleCounter` / `InhibitionSystem` / `InhibitionVessel` | Cadastros de apoio aos relatórios |

**Assinaturas**

| Modelo | Descrição |
|---|---|
| `SignatureDocument` / `SignatureDocumentBatch` / `SignatureDocumentShare` | Documento avulso, lotes e compartilhamento |
| `SignatureDocumentSigner` / `SignatureDocumentField` / `SignatureInviteGroup` | Assinantes, campos e grupos de convite |
| `SignatureDocumentAuditLog` / `SignatureDocumentFilePurge` / `SignatureDocumentCompletionNotification` | Trilha de auditoria, expurgo de arquivos e aviso de conclusão |

**Contas, Privacidade e Infraestrutura**

| Modelo | Descrição |
|---|---|
| `User` / `UserSession` / `ModuleRole` | Usuário, sessões (token opaco guardado como hash) e papéis por módulo |
| `TwoFactorChallenge` / `TrustedDevice` / `AuthSecurityEvent` | Código do 2FA, navegadores lembrados e trilha de segurança |
| `Collaborator` / `PasswordResetToken` / `EmailChangeToken` / `NotificationPreferenceToken` | Colaborador e tokens de conta |
| `CollaboratorSignatureNoticeLog` | Ciência do aviso de assinatura pelo colaborador |
| `NotificationEvent` / `NotificationRead` | Central de notificações |
| `DataSubjectRequest*` / `DataRetentionRun` / `DataRetentionHold` | Solicitações LGPD, retenção de dados e exceções |
| `ApiCredential` / `ApiCredentialScope` / `ApiCredentialProject` | Credenciais da API, escopos e projetos autorizados |
| `ApiCredentialEvent` / `ApiRequestLog` / `ApiUsageBucket` | Auditoria, requisições e cotas da API de integrações |
| `IntegrationEvent(+Sequence)` / `IntegrationQualityReceipt` / `IntegrationUnloadingReceipt` / `IntegrationInvoicePublication` | Fila de eventos da API de integrações, idempotência das escritas v1 e publicação de notas |
| `UsageCounter` | Contadores do teto da OpenAI e dos sinais de abuso |
| `PerformanceReadRevision` | Invalidação dos caches de leitura (`docs/PERFORMANCE_OPERACAO.md`) |
| `JobRun` / `JobLock` | Execução e trava de jobs em background |

### Comandos Prisma

```bash
npm run prisma:generate   # Regenera o client após mudanças no schema
npm run prisma:migrate    # Cria e aplica nova migration (dev)
npm run prisma:deploy     # Aplica migrations pendentes (produção)
npm run prisma:seed       # Usuários e dados de demonstração (senhas conhecidas) — só em banco local
npm run migration:check   # Segurança das migrations (expand/contract); também roda no npm test
```

---

## Geração de PDF

Os PDFs são gerados a partir de templates DOCX em `Modelos/definitivos/` (RDO: `Modelo definitivo.docx`; serviços: `Modelo - <TIPO>.docx`; manutenção em `Manutenção/`).

- **Linux (produção/container):** LibreOffice headless, instalado no `Dockerfile` (`libreoffice-writer`), com perfil temporário por conversão.
- **Windows (desenvolvimento):** sempre Microsoft Word via COM/PowerShell; `LIBREOFFICE_BINARY` é ignorada.
- `LIBREOFFICE_BINARY` aponta para o executável (`soffice` ou caminho absoluto). `DOCX_TO_PDF_TIMEOUT_MS` (padrão 60000) limita cada conversão; ao estourar, a resposta é 504.
- Todas as conversões DOCX→PDF passam por uma fila única, uma por vez; fechar o download cancela a conversão.
- O PDF fica em cache e é refeito quando mudam o relatório, as fotos, os certificados de calibração ou as horas extras.
- O download usa, nesta ordem: PDF final assinado, ZapSign, PDF enviado manualmente, PDF-base da aprovação, cache.
- Os PDFs anexados pelo revisor são juntados só na entrega, sem alterar hash nem assinatura.
- Administradores reemitem o PDF com `POST /api/rdo/reports/:id/regenerate`, exceto em relatórios assinados, enviados manualmente, de manutenção/produção ou com ZapSign pendente; a reemissão recria a rodada de assinatura.
- O Data Book é gerado por um gerador Python próprio (`backend/databook`, `DATABOOK_PYTHON`), não pelos templates DOCX.

---

## Assinatura Interna

Relatórios com status `APPROVED` são assinados pelo cliente no sistema interno (exceto em projetos "somente gestor" ou com reprovação ativa).

- Na aprovação, um job cria a rodada de assinatura (PDF-base com hash) e envia o link ao e-mail principal e aos signatários do projeto. O RDO sempre entra; relatórios de serviço só se o projeto exigir, e só para os signatários marcados para assiná-los.
- O cliente logado assina pelo portal com `POST /api/rdo/reports/:id/request-signature` (nome completo, imagem da assinatura e aceite do aviso de privacidade).
- Pelo link do e-mail (`/assinar/:token`, 30 dias), o signatário assina um ou vários RDOs do projeto (até 100 por vez), recusa com justificativa e baixa PDF/ZIP.
- A identidade do signatário é validada pelos e-mails configurados no projeto.
- Evidências e hash ficam registrados: SHA-256 do PDF-base e do final, IP, navegador, imagem da assinatura e código de validação com QR, consultável em `/validar-assinatura/:codigo`.
- Lembretes a cada 3 dias, por até 30 dias. Assinatura física: o gestor anexa o PDF assinado em papel a um RDO aprovado (individual ou em lote), que passa a `SIGNED`.
- Mudar os signatários ajusta as rodadas pendentes; RDOs aprovados sem signatário recebem a rodada quando um signatário é cadastrado. Devolver o relatório invalida a rodada.
- Relatórios antigos já assinados pela ZapSign continuam disponíveis para download do PDF assinado; tokens ZapSign pendentes são reconciliados em background, a cada 15 minutos.
- A liberação de EPI usa um fluxo de assinatura próprio, por link público com token.

O módulo **Assinaturas** é independente do fluxo interno de RDO: recebe PDFs avulsos, cria convites próprios e gera um PDF final com evidências. O acesso usa o papel `assinaturas:user` (contas ADMIN e INTERNAL), e o proprietário pode compartilhar cada documento para ver ou editar. A página de evidências do PDF final traz nome, e-mail, IP e navegador de cada assinante. O proprietário acessa `/assinaturas`; o assinante usa `/assinaturas/assinar#convite=...`; a autenticidade do concluído é consultada em `/validar-documento/:codigo` sem revelar e-mail, IP ou User-Agent; a página confere o SHA-256 do arquivo no próprio navegador.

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

```bash
# Raiz do repositório
npm run architecture:check
npm run modules:generate               # regera frontend/src/modules/registry.generated.ts
npm run new:module -- <nome> [--title "Nome"]

# backend/: execução e operação
npm run start                          # API sem watch
npm run start:worker                   # worker de jobs
npm run ops:test-alert                 # envia um alerta operacional de teste
npm run assets:brand                   # gera os ícones/marca do frontend
npm run generate:quality-models        # gera os modelos DOCX da Qualidade
npm run benchmark:assinaturas

# Histórico legado (docs/importacao-historico-manutencao-legado.md)
npm run import:rdo-manual-pdfs
npm run extract:legacy-maintenance
npm run download:legacy-maintenance-assets
npm run import:legacy-maintenance

# OpenAI
npm run openai:check                   # confere o modelo configurado
npm run openai:avaliar -- --confirmar  # avaliação da adequação (consome tokens)
npm run openai:avaliar-standby

# Desempenho e carga (docs/PERFORMANCE_OPERACAO.md, docs/TESTE_DE_CARGA.md)
npm run performance:report
npm run performance:http
npm run load:test

# Banco, migrations e contrato da API
npm run migration:check
npm run e2e:seed                       # só bancos terminados em _e2e
npm run contract:build                 # docs/api/README.md
npm run contract:view
```

Scripts avulsos em `backend/scripts/`. Os que alteram dados rodam em modo de simulação até receber `--apply`:

| Script | Uso |
|---|---|
| `disable-2fa.js --username <usuário> [--minutes 60]` | Libera um login sem código (emergência do 2FA) |
| `merge-collaborators.js --keep <código> --remove <código> [--apply --backup <arquivo>]` | Unifica dois cadastros da mesma pessoa numa transação |
| `centralize-report-images.js [--apply]` | Centraliza as imagens dos relatórios |
| `consolidate-epi-sizes.js` · `consolidate-romaneio-equipment-catalog.js` | Consolidações com guia próprio (`.md` ao lado do script) |
| `backfill-commercialapp-receipts.js --project-id <id> [--apply]` | Recria recibos do ComercialAPP |
| `pontomais-punch-locations-backfill.mjs` | Carga retroativa da localização das batidas |
| `allocation-review-location-calibration.mjs` | Calibração dos locais da conferência de alocação (só leitura) |
| `check-database-role.js [--require-restricted]` | Confere se a aplicação conecta com o papel restrito |
| `check-worker-health.js` | Healthcheck do worker |
| `compact-read-revisions.js` · `report-job-run-volume.js` | Manutenção de performance (`docs/PERFORMANCE_OPERACAO.md`) |
| `run-test-shard.js --shard=<n> --of=<N> [--list]` | Roda uma fatia dos testes do backend (CI) |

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
daquela conta (na própria conta, a sessão atual continua). Conta ativa sem e-mail não consegue usar "Esqueci minha senha":
em **Gestão de contas**, o admin gera para ela um link de redefinição e o repassa
ao usuário (`POST /api/admin/accounts/:id/password-reset-link`). O link é de uso
único, vale 24 horas e invalida os links anteriores ainda não usados; a senha
atual continua valendo até o link ser usado. O login tem três limites em memória por janela de 15 minutos: 8
tentativas por IP + usuário, 50 falhas por IP (qualquer usuário) e 20 falhas por
usuário (qualquer IP), sempre com a mesma resposta 429 genérica.

**Verificação em duas etapas (2FA, spec 039).** Contas ADMIN são obrigadas a
confirmar o login com um código de 6 dígitos enviado ao e-mail da conta; contas
internas podem ativar em **Minha conta**; contas de cliente ficam de fora. O
código vale 10 minutos, aceita 5 tentativas, é de uso único e vai em até 3 envios
por login (o inicial e 2 reenvios, com 30 segundos entre eles); cada reenvio troca o
código e reinicia o prazo e as tentativas. "Lembrar este navegador" dispensa o código por 30 dias naquele
navegador; trocar ou redefinir a senha, o admin definir a senha ou desativar a
conta, e desligar o 2FA removem os navegadores lembrados. Contas ADMIN precisam
de e-mail (o cadastro recusa salvar sem). Escolha registrada: código por e-mail
em vez de app autenticador; se a caixa de e-mail for comprometida, o segundo
fator cai junto. Emergência: `scripts/disable-2fa.js` libera um login sem código
para uma conta, e `TWO_FACTOR_ENFORCEMENT=off` desliga o 2FA de todos (veja
`docs/RUNBOOK_INCIDENTES.md`). Fora de produção o padrão é `off`; na homologação
o compose usa `off`, porque ela não envia e-mails, salvo `STAGING_TWO_FACTOR_ENFORCEMENT=on`.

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
(`BroadcastChannel`). Sair não esquece o navegador lembrado do 2FA. Transição: até `SESSION_BEARER_BROWSER_UNTIL` (padrão
2026-12-20 em produção) o token antigo enviado por `Authorization: Bearer` ainda vale
e ganha o cookie automaticamente; depois disso, só o cookie, e o Bearer recebe 401
`SESSION_BEARER_RETIRED`. Tokens da API de
integração (`fva_…`, `/api/integracoes/v1`) não mudam.

---

## Rotas da API

Prefixo base: `/api`. O contrato completo (método, parâmetros, corpo, respostas e erros de cada rota) é gerado do código em [docs/api/openapi.internal.json](docs/api/openapi.internal.json). Para navegar: `cd backend && npm run contract:view` (Redoc em `http://127.0.0.1:4010`, só em desenvolvimento). Como declarar rotas: [docs/api/README.md](docs/api/README.md). A API de integração v1 tem contrato próprio em `specs/015-api-token-playground/contracts/openapi.yaml` ([docs/API_INTEGRACOES.md](docs/API_INTEGRACOES.md)).

As rotas do RDO são servidas tanto em `/api/rdo/*` quanto na raiz (`/api/reports`, `/api/projects`…). O acesso é por sessão (login), salvo indicação. Resumo por prefixo:

| Prefixo | Métodos | Conteúdo |
|---|---|---|
| `/auth` | GET POST PUT DELETE | Login, logout, sessão atual (`GET /me`), 2FA, conta, troca e redefinição de senha, primeiro acesso, troca de e-mail, preferências de notificação e aceite de privacidade do cliente. Públicos: login, `2fa/verify`, `2fa/resend`, `forgot-password`; por token: redefinição de senha, troca de e-mail e preferências |
| `/notifications` | GET POST DELETE | Central de notificações |
| `/privacy` | GET POST PATCH | Pedidos de titulares (`POST /requests` é público), verificação de identidade, status e resposta; exportação e pedido de eliminação da própria conta (`/me/data-export`, `/me/delete-request`) |
| `/rdo/reports` | GET POST PUT PATCH DELETE | Relatórios (`GET/PUT/DELETE /:id`), status, liberação ao cliente, numeração, assinatura, anexos PDF, reemissão, lote, upload manual, Somente serviço, serviços históricos. Por token: `public-sign`, `public-view`, `validate-signature` |
| `/rdo/operational-reports` | GET POST PUT PATCH | RDOs de manutenção e produção, manutenções avulsas, revisão, anexos e documentos |
| `/rdo/projects` · `/rdo/project-segments` | GET POST PUT DELETE | Projetos (`PUT/DELETE /:id`) e segmentos de cliente |
| `/rdo/bootstrap` · `/rdo/drafts` · `/rdo/uploads` | GET POST PUT DELETE | Dados iniciais das telas, rascunhos e arquivos |
| `/rdo/statistics` | GET POST PATCH DELETE | Estatísticas e relatório de alocação (PDF, envio, destinatários) |
| `/rdo/surveys` | GET POST PUT PATCH | Pesquisas NPS, perguntas, envio (`POST /:projectId/send`), dashboard e follow-up. Por token: `respond/:token` e `reminders/:token/opt-out` |
| `/rdo/databook` | GET POST | Data Book: prévia, revisão, geração e PDF |
| `/rdo/anotacoes` · `/rdo/standby-analise` | GET POST | Adequação de anotações e análise de standby por IA |
| `/rdo/collaborators` · `/rdo/job-roles` · `/rdo/dds-themes` · `/rdo/equipment` · `/rdo/units` · `/rdo/manometers` · `/rdo/particle-counters` · `/rdo/inhibition-options` | GET POST PUT PATCH DELETE | Cadastros de apoio |
| `/romaneio` · `/logistica` | GET POST PUT DELETE | Romaneios, rascunhos, catálogo, checklist, notificações, retorno; CT-e e descargas |
| `/epi` | GET POST PUT DELETE | Liberação de EPI, devoluções e catálogo. Por token: `public-sign/:token`, `validate-signature/:code` |
| `/equipamentos` | GET POST PUT DELETE | Equipamentos, categorias, documentos, manual de operação, checklist de funcionamento, QR Code, manutenção, normas técnicas, slots do RDO e notificações |
| `/estoque` | GET POST PUT PATCH DELETE | Categorias, itens, lotes, movimentações e resumo |
| `/qualidade` | GET POST PUT PATCH DELETE | Registros, naturezas, evidências, exportação e projetos |
| `/acompanhamento/comercial` | GET POST PUT PATCH DELETE | Dashboards, cards, Sede, pendências, detalhe do projeto, cronograma, escopo, metas, grupos de missões, revisões, conciliação de sistemas e importação. Por token de serviço: `comercialapp/*` e `POST import` |
| `/acompanhamento/custo` | GET POST PUT PATCH | Perfis, cargos, configuração, simulação e categorias Omie |
| `/acompanhamento/ponto` | GET POST DELETE | Importação e sincronização do ponto, vínculos, pendências e auditoria de alocação |
| `/efetivo` | GET POST PUT PATCH DELETE | Planejamento, fluxo de gestão do projeto (`project-workflow`), colaboradores, ausências, parâmetros, produtividade, participação na conferência e administração |
| `/efetivo/conferencia-alocacao` | GET POST PUT PATCH DELETE | Conferência de alocação (semanas, meses, visitas técnicas, locais das obras) |
| `/workforce` | GET POST PATCH DELETE | Ausências, disponibilidade e calendário |
| `/assinaturas` | GET POST PUT PATCH DELETE | Documentos avulsos (ciclo de vida, assinantes, campos, convites, compartilhamento, ações em lote) e lotes. `publico/*` via `X-Signature-Token`; `validar/:code` público |
| `/admin/accounts` (alias `/users`) | GET POST PUT DELETE | Contas, impacto da exclusão, link de redefinição de senha (`POST /:id/password-reset-link`), reenvio de acesso do cliente. Só ADMIN |
| `/admin/api-credentials` · `/admin/api-scopes` | GET POST PATCH | Tokens da API: criação, rotação, revogação, teste, eventos e consumo; catálogo de escopos |
| `/admin/workforce-classification` | GET PUT PATCH | Classificação da força de trabalho e visibilidade por módulo. Só ADMIN |
| `/operations` | GET POST PUT | Status operacional e exceções de retenção (só ADMIN); `POST client-errors` público |
| `/webhooks/v1/projects` · `/webhooks/projects` | POST | Recebimento de projeto externo por token Bearer; o caminho sem `v1` está descontinuado |
| `/integracoes/v1/...` | GET POST | API de integração por token `fva_…` (escopos, cotas, escritas contratadas); contrato em `specs/015` |

Ficam fora do contrato as rotas registradas direto em `backend/src/app.js`: `GET /health`, `/assets`, `/relatorios/*` e `/uploads/*` (com login), `/certificados-calibracao/:token`, os anexos públicos `/api/{equipamentos,estoque,qualidade}-anexos/:token` e `/api/equipamentos-qr/:token`.
