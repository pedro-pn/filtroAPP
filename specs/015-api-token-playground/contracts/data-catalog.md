# Catálogo de dados para API de integração

## Finalidade e regra de publicação

Este catálogo cobre os **206 modelos Prisma de negócio** existentes em `backend/prisma/schema.prisma` em 2026-12-29, excluindo os modelos de infraestrutura listados neste contrato. Ele responde quais dados podem ser avaliados para endpoint, quais exigem revisão reforçada e quais nunca devem ser expostos por tokens desta funcionalidade.

Mapeamento não concede acesso. Um escopo só aparece habilitado no painel quando estiver `DISPONÍVEL` e possuir contrato versionado, projeção por allowlist, autorização, limites, auditoria e testes de concessão/negação.

**Atualização 2026-11-17 — CONECTA RH:** agregados, recibos, mapeamentos de pessoas e cursores de sincronização permanecem reservados. Os escopos `rh.conecta.eventos.write` e `rh.conecta.salarios.write` autorizam a recepção e a consulta mínima dos recibos pelo contrato próprio de RH; não concedem leitura genérica dos payloads ou dos modelos internos. Essas operações não são executadas no Playground.

**Atualização 2026-09-30 — CRM Prisma:** `efetivo.projetos.status.read` publica apenas o resumo operacional de um projeto autorizado em `GET /efetivo/projetos/{id}/status`. O endpoint não libera leitura dos modelos internos `ProjectWorkflow`, `ProjectWorkflowIssue` ou seus textos livres. A criação de projetos usa outro webhook e não é uma operação do playground, que atualmente testa somente consultas GET.

### Estados

- **DISPONÍVEL**: endpoint homologado e escopo concedível. A versão atual inclui Qualidade, coleções operacionais selecionadas e o resumo de status do projeto para o CRM.
- **PLANEJADO**: candidato legítimo a leitura, ainda sem endpoint externo homologado.
- **SENSÍVEL**: candidato condicionado a finalidade específica, minimização e aprovação de privacidade/negócio.
- **RESERVADO**: dado operacional ou administrativo interno; não entra na API geral e exige uma especificação própria para mudar de estado.
- **PROIBIDO**: segredo, credencial, material criptográfico, trava/contador interno ou detalhe de infraestrutura que não pode virar campo/escopo desta API.

Quando um modelo mistura campos, a coluna descreve a classificação por subconjunto. Toda futura projeção deve listar os campos, nunca retornar o modelo integral.

**Infraestrutura adicionada em 2026-11-10:** `PerformanceReadRevision` contém apenas
marcadores transacionais de invalidação de cache. Está excluída dos modelos de
negócio e não habilita campo, escopo ou endpoint externo.

## Matriz completa por domínio

**Atualização 2026-10-26:** `ReportPdfAttachment` foi incluído no domínio RDO como RESERVADO; a gestão dos PDFs anexados permanece restrita aos revisores internos.

**Atualização 2026-10-23:** confirmações persistidas de importação do ComercialAPP foram incluídas como RESERVADO no domínio Comercial, sem habilitar sua consulta pela API geral.

**Atualização 2026-10-21:** os eventos da central e o histórico de leitura por usuário foram incluídos no domínio Operações como RESERVADOS, sem habilitar acesso externo às notificações ou ao estado de leitura.

**Atualização 2026-10-20:** as credenciais de consulta pública de RDO foram incluídas em autenticação e tokens internos como PROIBIDO, sem habilitar escopos ou endpoints de integração.

**Atualização 2026-10-19:** os padrões reutilizáveis de dados técnicos de equipamentos foram incluídos como RESERVADO, sem habilitar escopos ou endpoints de integração.

**Atualização 2026-10-16:** os lotes de assinaturas foram incluídos como SENSÍVEL e os convites agrupados como RESERVADO. Isso não habilita endpoints de integração nem expõe credenciais ou os dados pessoais do lote.

**Atualização 2026-10-09:** as cópias de apresentação de missões foram incluídas no domínio Acompanhamento como RESERVADO. Seus snapshots são internos e não habilitam escopos ou endpoints de integração.

**Atualização 2026-10-01:** as metas semanais de avanço das missões foram incluídas no domínio Acompanhamento como RESERVADO, preservando as revisões internas sem habilitar escopos ou endpoints de integração.

**Atualização 2026-09-30:** `CommercialAppProposal` foi classificado como SENSÍVEL e `CommercialAppDelivery` como RESERVADO. Isso não habilita acesso externo às propostas, ao snapshot comercial nem aos registros de entrega.

**Atualização 2026-09-14:** os quantitativos importados de relatórios antigos foram incluídos no domínio RDO como RESERVADO. Essa classificação não publica os lançamentos, seus itens em JSON, nomes de arquivos, fingerprints ou identificadores de importação pela API externa; qualquer futura exposição exige contrato e revisão próprios.

**Atualização 2026-09-11:** `ProjectWorkflowTeamDemand` e `ProjectWorkflowEquipmentCategoryPlan` foram incluídos como RESERVADOS; o planejamento interno de recursos não cria novos escopos externos.

**Atualização 2026-09-24:** `ProjectExecutionWeeklyReview` foi incluído como RESERVADO; as verificações internas da execução não criam novos escopos externos.

**Atualização 2026-09-10:** `ProjectDocument` e `ProjectDocumentVersion` foram incluídos como RESERVADOS; arquivos, caminhos, aceite e referências do CRM continuam fora da API geral.

**Atualização 2026-09-09:** a gestão do ciclo de projetos do Efetivo foi incluída como RESERVADA, sem habilitar escopos ou endpoints de integração.

**Atualização 2026-09-09:** o histórico de faturamentos foi incluído no domínio Omie como SENSÍVEL, sem habilitar escopos ou endpoints de integração.

**Atualização 2026-12-11:** os nomes dos fornecedores das compras (`OmieSupplier`, que pode conter nome de pessoa física) entraram no domínio Omie como SENSÍVEL, sem escopo nem endpoint de integração.

**Atualização 2026-09-08:** a matriz abaixo preserva a classificação inicial de 2026-09-04. O primeiro subconjunto operacional (15 coleções, 12 escopos) está em [operational-read.md](operational-read.md); a expansão autorizada de relatórios, estoque e manutenção (13 coleções, 3 downloads e 16 escopos) está em [operational-expanded-read.md](operational-expanded-read.md). São 33 escopos disponíveis no total e 49 candidatos bloqueados. O catálogo executável marca somente os modelos/projeções contratados como disponíveis; disponibilidade não concede todos os campos de um modelo.

| # | Domínio e modelos cobertos | Estado por subconjunto | Escopos candidatos | Projeção mínima candidata | Exclusões obrigatórias |
|---|---|---|---|---|---|
| 1 | **Pessoas, cargos e acesso** — `Collaborator`, `CollaboratorJobRoleHistory`, `CollaboratorSignatureNoticeLog`, `JobRole`, `User`, `ModuleRole`, `ProjectAuthorizedUser`, `ConectaRhAggregate`, `ConectaRhReceipt`, `ConectaRhPerson`, `ConectaRhSyncState`, `WorkforceClassificationEvent` | `JobRole` e identificação operacional de `Collaborator`: PLANEJADO; histórico funcional e diretório de usuários: SENSÍVEL; logs de aviso/autorizações/admin e controles da ingestão de RH: RESERVADO | `colaboradores.operacional.read`, `colaboradores.pii.read`, `cargos.read`, `usuarios.diretorio.read` | IDs estáveis, código/nome operacional, cargo, ativo; usuário por nome/status/papéis somente se justificado | senha/hash, assinatura/imagem, documento, e-mail/telefone sem escopo PII, preferências de segurança, metadados de sessão, conteúdo de notificações |
| 2 | **Projetos, clientes e configurações** — `ClientSegment`, `Project`, `AcompanhamentoSetting`, `EfetivoSetting` | Projeto e segmento: PLANEJADO; configurações globais: RESERVADO | `projetos.read`, `clientes.segmentos.read`, `projetos.contatos.read` | id, código, nome, status, segmento, local e datas; contato somente em escopo sensível separado | CNPJ, e-mail, telefone, códigos externos e configurações internas sem finalidade explícita |
| 3 | **Ponto e presença** — `CollaboratorAbsence`, `PontoImport`, `PontoPeriodSummary`, `PontoNameAlias`, `PontoSyncRun`, `PontoSyncState`, `PontoExternalEmployeeLink`, `PontoExternalEmployee`, `PontoProjectTagAlias`, `PontoIgnoredProjectTag`, `PontoDayProjectOverride`, `AllocationReviewWeek`, `AllocationReviewWeekEvent`, `AllocationReviewRow`, `AllocationReviewDay`, `AllocationReviewDayProject`, `AllocationReviewVisit`, `AllocationReviewAbsenceAlert`, `WorkSiteLocation`, `WorkSiteLocationEvent`, `WorkSiteObservation`, `WorkSiteReconciliation`, `PontoPunchLocation` | Resumos e ausências: SENSÍVEL; importação, pessoas externas, aliases, override, sincronização, conferência semanal de alocação e locais das obras (043): RESERVADO; localização das batidas (043): PROIBIDO | `ponto.resumos.read`, `ponto.ausencias.read`, `ponto.sincronizacoes.read` | totais por período/projeto e estado resumido de sincronização; ausências apenas com finalidade de RH | arquivo/payload bruto, hash de arquivo, erros brutos, identificadores externos pessoais, justificativas/documentos médicos, aliases e regras internas |
| 4 | **Planejamento de efetivo** — `EfetivoPlan`, `EfetivoMissionPlan`, `EfetivoMissionCycle`, `EfetivoMissionDemand`, `EfetivoMissionAllocation`, `EfetivoAllocationCycle`, `EfetivoPlannedHire`, `WorkforceHoliday`, `WorkforceCalendarState`, `EfetivoAuditEvent`, `ProjectWorkflow`, `ProjectWorkflowCycle`, `ProjectWorkflowChecklist`, `ProjectExecutionWeeklyReview`, `ProjectWorkflowTeamMemberCheck`, `ProjectWorkflowPreparationItemCheck`, `ProjectWorkflowClientRelease`, `ProjectWorkflowCriticalAnswer`, `ProjectWorkflowIssue`, `ProjectWorkflowCommercialFact`, `ProjectWorkflowDocumentationCategory`, `ProjectWorkflowDocumentationRequirement`, `ProjectWorkflowDocumentationHistory`, `ProjectWorkflowTeamDemand`, `ProjectWorkflowEquipmentCategoryPlan`, `ProjectWorkflowEvent`, `ProjectWorkflowPostJob`, `ProjectWorkflowMeasurement`, `ProjectWorkflowEmailNotification`, `ProjectWorkflowStageSubscription`, `ProjectWorkflowStageNotification`, `ProjectDocument`, `ProjectDocumentVersion` | Planos/demandas/feriados: PLANEJADO; alocações e contratações: SENSÍVEL; estado de calendário: PROIBIDO; auditoria, gestão interna e documentos de projetos: RESERVADO | `efetivo.planos.read`, `efetivo.demandas.read`, `efetivo.alocacoes.read`, `efetivo.contratacoes.read`, `efetivo.feriados.read` | períodos, missões, quantidade/posição, capacidade e alocação operacional minimizada | salários/custos pessoais, observações livres com PII, estado técnico, checklists, pendências, fatos comerciais, acompanhamento documental, respostas críticas, pós-job, medição, notificações internas e destinatários, documentos/caminhos de arquivo, evento bruto e dados de ator sem escopo de auditoria |
| 5 | **Acompanhamento e custos** — `CostProfile`, `CostParameterSet`, `ProjectManualProgressHistory`, `ProjectManualCost`, `ProjectManagementNote`, `ProjectRealizedCorrection`, `MissionWeeklyProgressTarget`, `ProjectPresentationCopy`, `AcompanhamentoMissionGroup`, `AcompanhamentoMissionGroupMember`, `CrmOpportunity`, `CrmOpportunityEvent`, `CrmPlanningReceipt`, `CrmProjectMapping`, `CrmOpportunityLinkEvent`, `ProjectCrmCommercialStatus` | Progresso e grupos: PLANEJADO; custo, parâmetros e notas: SENSÍVEL; correções do realizado, metas semanais, cópias de apresentação, histórico de oportunidades e situação comercial no CRM: RESERVADO | `acompanhamento.progresso.read`, `acompanhamento.grupos.read`, `acompanhamento.custos.read`, `acompanhamento.notas.read` | progresso por projeto/período, agrupamentos e valores consolidados conforme finalidade | margens/precificação sem escopo financeiro, notas livres com PII, justificativas das correções, parâmetros internos, snapshots internos de apresentação e identidade do editor sem necessidade |
| 6 | **RDO e relatórios** — `DdsTheme`, `ProjectReportSeq`, `Report`, `ReportApprovalPostProcessingJob`, `ClientReportReview`, `ReportVersion`, `ReportSignature`, `ReportAuditLog`, `ReportCollaborator`, `ReportService`, `ReportDraft`, `ReportAttachment`, `HistoricalServiceReport`, `ReportMeasurementLink`, `ReportPdfAttachment`, `ReportServiceClosure`, `ParticleCountReading`, `ProjectDatabook`, `ProjectDatabookRevision` | Relatórios/versões/serviços/DDS: PLANEJADO; assinaturas, revisões e auditoria: SENSÍVEL; sequência/job/rascunho: RESERVADO ou PROIBIDO; anexo: SENSÍVEL; PDFs anexados por revisores, quantitativos históricos importados, vínculos de medição, encerramentos de pendência de serviço, leituras automáticas de tickets de contagem de partículas e Data Books (documento, revisões, entrada do gerador e PDF): RESERVADO | `rdo.relatorios.read`, `rdo.versoes.read`, `rdo.equipe.read`, `rdo.servicos.read`, `rdo.dds.read`, `rdo.recusas.read`, `rdo.anexos.metadata.read`, `rdo.anexos.download`, `rdo.assinaturas.read`, `rdo.auditoria.read` | dados operacionais aprovados, projeto, data, serviço, equipe minimizada e metadado de anexo | contador sequencial, payload/job, rascunho não publicado, PDFs anexados e quantitativos históricos e vínculos de medição sem contrato próprio, caminho do arquivo, token/link permanente, imagem da assinatura, IP/user-agent e prova de assinatura por padrão |
| 7 | **Manutenção e produção** — `MaintenanceProfile`, `MaintenanceProfileItem`, `MaintenanceConfiguration`, `MaintenanceRecord`, `MaintenanceThirdPartyService`, `MaintenanceAttachment`, `MaintenanceEditRequest`, `ChemicalCleaning`, `OperationalReviewAudit` | Perfis, registros, serviços e limpeza química: PLANEJADO; configuração: RESERVADO; anexos e auditoria: SENSÍVEL | `manutencao.registros.read`, `manutencao.perfis.read`, `manutencao.terceiros.read`, `producao.limpezas.read`, `manutencao.anexos.metadata.read`, `manutencao.anexos.download`, `manutencao.auditoria.read` | identificação, projeto, datas, equipamento, execução, resultado e estado de revisão | caminhos, arquivos sem endpoint autenticado, valores/contatos de terceiro sem finalidade, payload de auditoria e campos internos de configuração |
| 8 | **Equipamentos, calibração e inibição** — `Equipment`, `InhibitionVessel`, `InhibitionSystem`, `Unit`, `Manometer`, `ParticleCounter`, `CalibrationCertificate`, `CalibrationNotificationLog`, `EquipmentCategory`, `CompanyEquipment`, `EquipmentNotificationRecipient`, `EquipmentNotificationConfig`, `RdoEquipmentSlot`, `EquipmentAttachment`, `EquipmentTechnicalStandard` | Cadastros, categorias, unidades e certificados: PLANEJADO; destinatários/configurações/logs e padrões técnicos: RESERVADO; documentos e anexos: SENSÍVEL | `equipamentos.read`, `equipamentos.categorias.read`, `equipamentos.calibracoes.read`, `equipamentos.certificados.metadata.read`, `equipamentos.documentos.download`, `equipamentos.inibicao.read` | patrimônio/identificação técnica, categoria, condição, calibração e validade | e-mails de notificação, regras internas, caminho/URL/token de arquivo, logs de envio, anexos sem escopo, relação interna de slot sem necessidade |
| 9 | **Estoque** — `StockItem`, `StockItemDocument`, `StockCategory`, `StockBatch`, `StockMovement` | Cadastro/categoria/lote/movimento: PLANEJADO; documentos e custos: SENSÍVEL | `estoque.itens.read`, `estoque.lotes.read`, `estoque.movimentos.read`, `estoque.documentos.metadata.read`, `estoque.documentos.download`, `estoque.custos.read` | item, unidade, categoria, lote, validade, quantidades e movimento | custo sem escopo financeiro, nota livre com PII, caminho/token de documento e identidade de ator por padrão |
| 10 | **Qualidade** — `QualityNature`, `QualitySubnature`, `QualityRecord`, `QualityEvidence`, `QualityRecordSeq` | Natureza/subnatureza/registro: DISPONÍVEL; evidência: DISPONÍVEL por escopos separados; sequência: PROIBIDO | `qualidade.naturezas.read`, `qualidade.registros.read`, `qualidade.evidencias.metadata.read`, `qualidade.evidencias.download`, `qualidade.excluidos.read` | contrato detalhado na seção “Qualidade v1” | `storagePath`, `publicToken`, sequência interna, relações de usuário completas, hash/segredo e arquivo sem autorização |
| 11 | **EPI** — `EpiCatalogItem`, `EpiRecord`, `EpiSignatureRequest`, `EpiCollaboratorProfile`, `EpiSignatureRequestAuditLog` | Catálogo e entrega minimizada: PLANEJADO/SENSÍVEL; perfil, solicitação e auditoria de assinatura: RESERVADO | `epi.catalogo.read`, `epi.entregas.read`, `epi.documentos.download` | EPI, quantidade, datas, colaborador por ID/nome operacional e situação de entrega | token/hash, assinatura/imagem, CPF, IP/user-agent, caminho de PDF, erro/log de envio e perfil de assinatura |
| 12 | **Romaneios** — `LogisticsUnloading`, `LogisticsCte`, `Romaneio`, `RomaneioItem`, `RomaneioChecklist`, `RomaneioCatalogItem`, `RomaneioCatalogSyncState`, `RomaneioNotificationRecipient` | Romaneio/item/checklist/catálogo: PLANEJADO; estado de sync: PROIBIDO; destinatários: RESERVADO | `romaneios.read`, `romaneios.itens.read`, `romaneios.checklist.read`, `romaneios.catalogo.read`, `romaneios.documentos.download` | identificação, projeto, datas, itens, quantidades e checklist | sequência/estado técnico, e-mails de notificação, payload de sincronização e caminho/token de documento |
| 13 | **Relatórios de alocação e entregas** — `AllocationReportRecipient`, `AllocationReportDelivery`, `AllocationReportRecipientDelivery` | Entrega agregada: PLANEJADO; destinatários e detalhe de envio: RESERVADO/SENSÍVEL | `alocacao.relatorios.read`, `alocacao.entregas.read` | período, projeto, situação, contagens e timestamps de entrega | e-mail/destinatário por padrão, mensagem de erro bruta, conteúdo do arquivo e configuração de distribuição |
| 14 | **Operações, retenção e jobs** — `DataRetentionRun`, `DataRetentionHold`, `JobRun`, `JobLock`, `IntegrationSyncRun`, `NotificationEvent`, `NotificationRead`, `UsageCounter` | Estados sanitizados de execução/sync e notificações internas: RESERVADO; trava e contadores de uso/abuso (guardam IP): PROIBIDO | `operacoes.jobs.read`, `operacoes.integracoes.read`, `operacoes.retencao.read` | nome conhecido, início/fim, situação, totais e erro redigido | lock/lease, stack trace, segredo/configuração, payload/raw metadata, comando, caminho de backup, conteúdo de notificações e histórico de leitura por usuário |
| 15 | **Pesquisa de satisfação** — `SatisfactionSurvey`, `SatisfactionSurveyQuestion` | Agregados anônimos: PLANEJADO; respostas individuais/identidade: SENSÍVEL | `pesquisas.agregados.read`, `pesquisas.respostas.read` | pergunta, período, contagem e métricas; resposta individual apenas com base/finalidade aprovada | token/hash/material criptográfico, destinatário/contato, vínculo identificável, IP/user-agent e texto livre sem revisão |
| 16 | **Autenticação e tokens internos** — `NotificationPreferenceToken`, `PasswordResetToken`, `EmailChangeToken`, `UserSession`, `ReportClientAccess`, `TwoFactorChallenge`, `TrustedDevice`, `AuthSecurityEvent` | PROIBIDO | nenhum | nenhuma | todos os campos; nem hash, seletor, validade, sessão, e-mail pendente ou metadados viram endpoint de integração |
| 17 | **Privacidade/LGPD** — `DataSubjectRequest`, `DataSubjectRequestResponseAttempt` | RESERVADO e SENSÍVEL; fora da API geral | eventual `privacidade.solicitacoes.read` somente após especificação jurídica própria | nenhuma na v1 | identidade/contato do titular, documento, prova, anexos, resposta, tentativas de entrega, IP/user-agent, justificativas e trilha completa |
| 18 | **Comercial, orçamento e planejamento** — `CommercialProposal`, `CommercialAppProposal`, `CommercialAppDelivery`, `CommercialAppReceipt`, `CommercialProposalSyncJob`, `ProjectContributionEvent`, `AccessImport`, `ProjectBudget`, `ProjectAdditionalProposal`, `ProjectPlannedService`, `ProjectPlannedServiceSystem`, `ProjectPlannedNormalHours`, `ProjectPlannedOvertime`, `ProjectServiceSystem` | Proposta/orçamento/horas/custos: SENSÍVEL; registro de entrega, fila de sincronização, auditoria de contribuição, importação bruta e sistemas do cliente: RESERVADO | `comercial.propostas.read`, `comercial.orcamentos.read`, `comercial.servicos-planejados.read`, `comercial.horas.read`, `comercial.contatos.read` | projeto, versão, estado, composição e valores somente conforme finalidade financeira | `rawRow`, snapshot comercial, arquivo/hash de importação, contato/e-mail/CNPJ sem escopo, observação livre, custo/margem sem escopo e identidade interna desnecessária |
| 19 | **Integração Omie** — `OmieProject`, `OmieCategory`, `OmiePurchase`, `OmieReceivable`, `OmieInvoice`, `OmieSupplier` | Projetos/categorias: PLANEJADO; compras/recebíveis/faturamentos/fornecedores: SENSÍVEL | `omie.projetos.read`, `omie.categorias.read`, `omie.compras.read`, `omie.recebiveis.read` | IDs externos necessários, projeto/categoria, documento, datas, situação e valores com escopo financeiro | credencial Omie, payload bruto, logs técnicos, dados bancários/fiscais excessivos e contato sem finalidade |
| 20 | **Assinaturas avulsas** — `SignatureDocumentBatch`, `SignatureDocumentShare`, `SignatureInviteGroup`, `SignatureDocument`, `SignatureDocumentSigner`, `SignatureDocumentField`, `SignatureDocumentAuditLog`, `SignatureDocumentFilePurge`, `SignatureDocumentCompletionNotification` | Lotes/documentos/status/campos: SENSÍVEL; permissões de compartilhamento, convites agrupados, auditoria, purge e notificação: RESERVADO | `assinaturas.documentos.read`, `assinaturas.signatarios.read`, `assinaturas.campos.read`, `assinaturas.arquivos.download`, `assinaturas.auditoria.read` | título, estado, datas, signatários minimizados e definição de campos quando justificado | token/hash/cifra/IV/auth tag, assinatura desenhada, CPF/documento, IP/user-agent, caminho do arquivo, prova integral, erro e configuração de notificação |

**Cobertura**: **206 modelos** distribuídos nos 20 domínios acima.

## Famílias de endpoints candidatas

Todas as famílias abaixo são `GET` e vivem sob `/api/integracoes/v1`. Apenas as marcadas **DISPONÍVEL** entram no primeiro marco; as demais são endereços reservados de planejamento, não rotas ativas.

| Domínio | Famílias propostas | Estado inicial |
|---|---|---|
| Projetos/clientes | `/projetos`, `/projetos/{id}`, `/clientes/segmentos` | PLANEJADO |
| Pessoas/cargos | `/colaboradores`, `/colaboradores/{id}`, `/cargos` | PLANEJADO/SENSÍVEL |
| Usuários/acessos | `/usuarios`, `/usuarios/{id}/modulos` | RESERVADO |
| Ponto | `/ponto/resumos`, `/ponto/ausencias`, `/ponto/sincronizacoes` | SENSÍVEL/RESERVADO |
| Efetivo | `/efetivo/planos`, `/efetivo/demandas`, `/efetivo/alocacoes`, `/efetivo/feriados` | PLANEJADO/SENSÍVEL |
| Acompanhamento | `/acompanhamento/progresso`, `/acompanhamento/grupos`, `/acompanhamento/custos`, `/acompanhamento/notas` | PLANEJADO/SENSÍVEL |
| RDO | `/rdo/relatorios`, `/rdo/relatorios/{id}`, `/rdo/versoes`, `/rdo/servicos`, `/rdo/anexos/{id}/download` | PLANEJADO/SENSÍVEL |
| Manutenção/produção | `/manutencao/registros`, `/manutencao/perfis`, `/manutencao/terceiros`, `/producao/limpezas`, `/manutencao/anexos/{id}/download` | PLANEJADO/SENSÍVEL |
| Equipamentos | `/equipamentos`, `/equipamentos/calibracoes`, `/equipamentos/inibicao`, `/equipamentos/documentos/{id}/download` | PLANEJADO/SENSÍVEL |
| Estoque | `/estoque/itens`, `/estoque/lotes`, `/estoque/movimentos`, `/estoque/documentos/{id}/download` | PLANEJADO/SENSÍVEL |
| Qualidade | `/qualidade/registros`, `/qualidade/registros/{id}`, `/qualidade/naturezas`, `/qualidade/evidencias/{id}/download` | **DISPONÍVEL** |
| EPI | `/epi/catalogo`, `/epi/entregas`, `/epi/documentos/{id}/download` | PLANEJADO/SENSÍVEL |
| Romaneios | `/romaneios`, `/romaneios/{id}`, `/romaneios/catalogo`, `/romaneios/documentos/{id}/download` | PLANEJADO |
| Alocação | `/alocacao/relatorios`, `/alocacao/entregas` | PLANEJADO/RESERVADO |
| Operações | `/operacoes/jobs`, `/operacoes/integracoes`, `/operacoes/retencao` | RESERVADO |
| Pesquisas | `/pesquisas/agregados`, `/pesquisas/respostas` | PLANEJADO/SENSÍVEL |
| Privacidade | `/privacidade/solicitacoes` | RESERVADO; exige especificação jurídica |
| Comercial | `/comercial/propostas`, `/comercial/orcamentos`, `/comercial/servicos-planejados`, `/comercial/horas` | SENSÍVEL |
| Omie | `/omie/projetos`, `/omie/categorias`, `/omie/compras`, `/omie/recebiveis` | PLANEJADO/SENSÍVEL |
| Assinaturas | `/assinaturas/documentos`, `/assinaturas/signatarios`, `/assinaturas/campos`, `/assinaturas/arquivos/{id}/download` | SENSÍVEL/RESERVADO |
| Autenticação/tokens internos | nenhuma família | PROIBIDO |

## Qualidade v1 — escopos concedíveis

| Escopo | Operações | Dependência | Efeito |
|---|---|---|---|
| `qualidade.registros.read` | listar e obter registro | nenhuma | Campos públicos do registro ativo e referências minimizadas de projeto/natureza |
| `qualidade.naturezas.read` | listar naturezas | nenhuma | Naturezas ativas/inativas conforme filtro permitido, sem configuração interna |
| `qualidade.evidencias.metadata.read` | incluir metadados de evidência no registro | `qualidade.registros.read` | id, tipo, rótulo, nome seguro, MIME, posição e data; sem URL/caminho/token |
| `qualidade.evidencias.download` | baixar arquivo por ID | `qualidade.registros.read` e metadados | Streaming autenticado, sujeito ao projeto e ao estado do registro |
| `qualidade.excluidos.read` | incluir tombstones/registros excluídos | `qualidade.registros.read` | Inclui `deletedAt` e dados mínimos de sincronização; nunca restaura o registro |

### Projeção pública de registro

| Campo público | Origem/regra |
|---|---|
| `id` | `QualityRecord.id` |
| `number` | número funcional; não deriva de `QualityRecordSeq` na resposta |
| `type` | tipo do registro |
| `registeredAt` | data de cadastro funcional |
| `origin` | origem controlada |
| `project` | somente `{ id, code, name }`, respeitando projetos permitidos |
| `eventDate` | data do evento |
| `nature` | somente `{ id, name, isActive }` |
| `description` | descrição do desvio/ocorrência |
| `impact` | impacto documentado |
| `recurrence` | `{ occurrences12m, recurrent }` calculado pelo mesmo conceito funcional do módulo |
| `linkedRnc` | referência RNC, quando houver |
| `disposition` | disposição definida |
| `definedAction` | ação definida |
| `actionOwner` | responsável textual minimizado |
| `actionDeadline` | prazo |
| `evidenceSummary` | resumo textual legado de `QualityRecord.evidence`; não é caminho ou arquivo |
| `resultVerification` | verificação do resultado |
| `status` | situação funcional |
| `evidences` | ausente sem escopo; array da projeção de metadados quando autorizado |
| `createdAt`/`updatedAt` | marcos de sincronização |
| `deletedAt` | ausente por padrão; presente somente com `qualidade.excluidos.read` |

Nunca incluir `seq`, `year` como mecanismo interno, `createdById`, `updatedById`, `deletedById`, objetos completos de usuário, `storagePath`, `publicToken` ou campos adicionados futuramente sem atualização explícita do serializer e do contrato.

### Filtros públicos de registros

- `updatedSince` e `updatedUntil` em ISO-8601 UTC.
- `projectCode` (preferencial) ou `projectId` (compatibilidade) somente dentro da allowlist da credencial; nunca os dois juntos.
- `type`, `status`, `natureId`, `eventDateFrom`, `eventDateTo` e `includeDeleted`.
- `limit` entre 1 e o menor de 500 ou `maxPageSize` da credencial.
- `cursor` opaco vinculado à versão, operação e hash dos demais filtros.
- A primeira página fixa `snapshotAt`; páginas seguintes reutilizam o valor embutido no cursor para não misturar atualizações posteriores na mesma carga.
- Ordenação fixa por `updatedAt ASC, id ASC`; não há `orderBy` arbitrário na v1.

## Gate para habilitar um domínio futuro

Todos os itens precisam estar concluídos:

1. finalidade e destinatário documentados;
2. escopo de menor privilégio e dependências definidas;
3. classificação de cada campo e aprovação de privacidade/negócio quando sensível;
4. operação e schemas incluídos no OpenAPI versionado;
5. consulta com `select` explícito e serializer por allowlist;
6. filtro por projeto/tenant aplicado antes da consulta;
7. paginação, limites, cota e timeout definidos;
8. logs redigidos e retenção definida;
9. testes de sucesso, escopo ausente, projeto negado e ausência de todos os campos proibidos;
10. catálogo alterado de `PLANEJADO`/`SENSÍVEL` para `DISPONÍVEL` em revisão específica.

## Exclusões globais invariáveis

- Senha, hash de senha, sessão e qualquer token/hash de reset, confirmação, preferência, assinatura ou integração.
- `Authorization`, segredo da nova credencial, verificador HMAC e `pepper`.
- Material criptográfico: chave, IV, authentication tag, token cifrado ou chave de versão.
- Caminho físico de arquivo, nome temporário interno, diretório de backup e URL pública permanente não sujeita ao token.
- Lock, lease, sequência/contador de geração e estado técnico usado apenas para coordenação.
- Payload/linha/arquivo bruto de importação ou integração e stack trace.
- Imagem de assinatura, prova de identidade e documento pessoal sem especificação jurídica dedicada.
- Campos novos do Prisma por padrão: adicionar coluna ao banco nunca adiciona campo à API automaticamente.


## Entrega B — 2026-10-29

Medição, notas e agregados de pendências publicados com projeções mínimas da spec 034.
Romaneio e LogisticsUnloading possuem consultas operacionais; LogisticsCte é armazenado
separadamente e somente sua referência mínima aparece em descargas. Recibos
IntegrationUnloadingReceipt e ledger IntegrationInvoicePublication são infraestrutura
interna, fora da matriz de modelos de negócio. Escopos financeiros não expõem pessoas.
Ver [contrato](../../034-api-omni-fase2/contracts/delivery-b.md).
