import { API_DATA_DOMAINS, futureScopeDefinitions } from './data-catalog.js';
import { OPERATIONAL_RESOURCES } from './operational-resources.js';
import { OPERATIONAL_DOWNLOADS } from './extended-operational-resources.js';
import { describePlaygroundParameters } from './playground-parameters.js';
import { CRM_PLANNING_EXAMPLE } from '../../../../shared/modules/crm-planning-example.js';

export const API_CATALOG_VERSION = '2026-12-07.1';
export { API_DATA_DOMAINS, DATA_CATALOG_VERSION, flattenDataCatalogModels, futureScopeDefinitions } from './data-catalog.js';

const QUALITY_RECORD_FIELDS = ['id', 'number', 'type', 'registeredAt', 'origin', 'project', 'eventDate', 'nature', 'subnature', 'description', 'impact', 'recurrence', 'linkedRnc', 'disposition', 'definedAction', 'actionOwner', 'actionDeadline', 'evidenceSummary', 'resultVerification', 'status', 'createdAt', 'updatedAt'];
const QUALITY_SCOPE_FIELDS = {
  'qualidade.registros.read': QUALITY_RECORD_FIELDS,
  'qualidade.naturezas.read': ['id', 'name', 'isActive', 'position', 'createdAt', 'updatedAt', 'subnatures'],
  'qualidade.evidencias.metadata.read': ['id', 'kind', 'label', 'fileName', 'mimeType', 'position', 'createdAt', 'downloadAvailable'],
  'qualidade.evidencias.download': ['arquivo original'],
  'qualidade.excluidos.read': [...QUALITY_RECORD_FIELDS, 'deletedAt']
};

export const API_SCOPES = Object.freeze([
  { code: 'rh.conecta.eventos.write', domain: 'Pessoas, cargos e acesso', label: 'Receber eventos de RH do Conecta',
    description: 'Recebe cargos, vínculos, histórico e conformidade com idempotência. Exige acesso global.',
    sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: [], models: ['ConectaRhAggregate', 'ConectaRhReceipt', 'ConectaRhPerson'],
    exposedFields: ['receiptId', 'statusUrl', 'status', 'reasonCode', 'receivedAt'], excludedFields: ['corpo dos eventos', 'CPF', 'salários'] },
  { code: 'rh.conecta.salarios.write', domain: 'Pessoas, cargos e acesso', label: 'Receber salários-base do Conecta',
    description: 'Autoriza eventos job_role_salary; não publica remuneração individual.', sensitivity: 'FINANCIAL', status: 'AVAILABLE',
    dependencies: ['rh.conecta.eventos.write'], models: ['CostParameterSet'], exposedFields: ['receiptId', 'status'], excludedFields: ['salário individual'] },
  { code: 'colaboradores.contato_corporativo.read', domain: 'Pessoas, cargos e acesso', label: 'Ler contato corporativo do colaborador',
    description: 'Acrescenta emailCorporativo exclusivamente @filtrovali.com.br e userId da conta vinculada. Sem conta, retorna null. Não inclui e-mail pessoal, CPF nem outros dados PII.',
    sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: ['colaboradores.operacional.read'], models: ['Collaborator', 'User'],
    exposedFields: ['emailCorporativo', 'userId'], excludedFields: ['e-mail pessoal', 'CPF', 'telefone', 'credenciais', 'dados completos do usuário'] },
  { code: 'efetivo.conferencia.read', domain: 'Planejamento de efetivo', label: 'Ler alocação diária e status de conferência (Conecta)',
    description: 'Alocações conferidas, ajustes e sugestões automáticas, com status de confirmação, colaborador, matrícula, projetos e CNPJ do cliente. Exige acesso a todos os projetos.',
    sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: [], models: ['AllocationReviewDay', 'AllocationReviewRow', 'AllocationReviewWeek', 'AllocationReviewDayProject', 'AllocationReviewVisit'],
    exposedFields: ['id', 'date', 'kind', 'collaborator.id', 'collaborator.code', 'collaborator.name', 'collaborator.registrationNumber', 'projects.id', 'projects.code', 'projects.name', 'projects.clientName', 'projects.clientCnpj', 'confirmationStatus', 'confirmedAt', 'weekStart', 'weekVersion', 'updatedAt'],
    excludedFields: ['CPF', 'salários', 'observações livres', 'documentos médicos', 'fontes detalhadas da sugestão', 'identidade do conferente'] },
  { code: 'projetos.condicoes.valores.read', domain: 'Projetos, clientes e configurações', label: 'Ler diária de stand-by dos equipamentos',
    description: 'Acrescenta exclusivamente a diária da proposta vinculada e a moeda BRL às condições dos projetos autorizados.',
    sensitivity: 'FINANCIAL', status: 'AVAILABLE', dependencies: ['projetos.condicoes.read'], models: ['CommercialProposal'],
    exposedFields: ['diariaStandByEquipamento', 'currency'], excludedFields: ['demais preços', 'margens', 'componentes livres'] },
  { code: 'efetivo.projetos.medicao.valores.read', domain: 'Planejamento de efetivo', label: 'Ler valores da medição',
    description: 'Acrescenta valores executado, medido e aprovado em BRL à medição dos projetos autorizados.', sensitivity: 'FINANCIAL', status: 'AVAILABLE',
    dependencies: ['efetivo.projetos.medicao.read'], models: ['ProjectWorkflowMeasurement'], exposedFields: ['executedAmount','measuredAmount','approvedAmount','currency'], excludedFields: ['observações', 'pessoas'] },
  { code: 'logistica.descargas.create', domain: 'Romaneios', label: 'Confirmar descarga dos equipamentos',
    description: 'Confirma descarga parcial ou total por usuário ativo com acesso ao projeto. Exige idempotência e suporta simulação.', sensitivity: 'PERSONAL',
    status: 'AVAILABLE', dependencies: [], models: ['LogisticsUnloading'], exposedFields: ['id','romaneioId','projectId','tipo','confirmadaEm','confirmadaPorEmail'], excludedFields: ['dados completos do usuário'] },
  { code: 'rdo.relatorios.todos.read', domain: 'RDO e relatórios', label: 'Ler relatórios em todos os estados', description: 'Consulta relatórios enviados PENDING, RETURNED, APPROVED e SIGNED; inclui carimbos de envio, devolução, assinatura e liberação.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [], models: ['Report'], exposedFields: [...Object.keys(OPERATIONAL_RESOURCES.find(resource => resource.model === 'Report').fields), 'submittedAt', 'returnedAt', 'signedAt', 'clientReleasedAt'], excludedFields: ['rascunhos', 'tokens', 'imagens de assinatura'] },
  { code: 'qualidade.registros.create', domain: 'Qualidade', label: 'Criar registro de Qualidade pelo Omni', description: 'Cria desvio, incidente ou reclamação em triagem, com origem OMNI, responsável ativo e idempotência obrigatória.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [], models: ['QualityRecord'], exposedFields: ['id', 'number', 'status', 'createdAt'], excludedFields: ['usuário completo', 'dados internos de auditoria'] },
  { code: 'cargos.salarios.read', domain: 'Pessoas, cargos e acesso', label: 'Consultar salário e reajuste HH por cargo', description: 'Salário base e reajuste do HH vigentes na data de referência, em projeções próprias. Cadastro global compartilhado, independente do recorte de projetos.', sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: [], models: ['JobRole', 'CostProfile', 'CostParameterSet'], exposedFields: ['jobRoleId', 'jobRoleName', 'salary', 'effectiveDate', 'version', 'referenceDate', 'hhAdjustmentPct', 'hhAdjustmentEffectiveDate', 'hhAdjustmentVersion', 'salaryStatus', 'salaryOrigin', 'salaryReferenceId', 'salarySourceRevision', 'referenceRevision'], excludedFields: ['colaboradores', 'dados pessoais', 'parâmetros internos de custo', 'observações', 'identidade do editor'] },
  { code: 'qualidade.registros.read', domain: 'Qualidade', label: 'Ler registros', description: 'Consulta registros de qualidade permitidos.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  { code: 'qualidade.naturezas.read', domain: 'Qualidade', label: 'Ler naturezas', description: 'Consulta o catálogo de naturezas e suas subnaturezas de qualidade.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  { code: 'qualidade.evidencias.metadata.read', domain: 'Qualidade', label: 'Ler metadados de evidências', description: 'Inclui metadados allowlisted das evidências.', sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: ['qualidade.registros.read'] },
  { code: 'qualidade.evidencias.download', domain: 'Qualidade', label: 'Baixar evidências', description: 'Permite download autenticado de evidências.', sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: ['qualidade.registros.read', 'qualidade.evidencias.metadata.read'] },
  { code: 'qualidade.excluidos.read', domain: 'Qualidade', label: 'Ler excluídos', description: 'Inclui tombstones e registros excluídos.', sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: ['qualidade.registros.read'] },
  { code: 'efetivo.projetos.status.read', domain: 'Planejamento de efetivo', label: 'Ler situação operacional de projetos', description: 'Resumo individual para o CRM e coleção paginada para o Omni. Coleção exige leitura completa, sem updatedSince; não expõe equipe, textos de pendências ou documentos.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [], exposedFields: ['projectId', 'projectCode', 'workflowStarted', 'stage', 'workflowVersion', 'plannedMobilizationDate', 'plannedExecutionStartDate', 'plannedExecutionEndDate', 'fieldCompletionDate', 'demobilizationDate', 'commercialReadiness', 'mobilizationReady', 'closureReady', 'openIssueCount', 'criticalIssueCount', 'progressPercent', 'progressMethod', 'closedAt', 'commercialExpectedMobilizationDate', 'commercialExpectedStartDate', 'commercialExpectedDurationDays', 'actualMobilizationDate', 'generatedAt', 'schemaVersion', 'requestId'], excludedFields: ['pessoas', 'observações livres', 'documentos', 'valores financeiros', 'fatos comerciais de origem'] },
  { code: 'efetivo.projetos.create', domain: 'Planejamento de efetivo', label: 'Criar projetos pelo CRM', description: 'Criação idempotente com os dados mínimos do projeto. Exige acesso a todos os projetos.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  { code: 'acompanhamento.oportunidades.write', domain: 'Acompanhamento e custos', label: 'Enviar oportunidades sinalizadas para planejamento do CRM', description: 'Recebe oportunidades sem número de projeto e vincula o projeto no fechamento. Exige acesso a todos os projetos.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: ['efetivo.projetos.create'] },
  { code: 'acompanhamento.oportunidades.read', domain: 'Acompanhamento e custos', label: 'Reconciliar planejamento do CRM', description: 'Consulta estados e vínculos de oportunidades, inclusive retiradas e encerradas, no ambiente autorizado. Exige acesso ALL.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  { code: 'efetivo.projetos.fatos-comerciais.write', domain: 'Planejamento de efetivo', label: 'Enviar fatos comerciais do CRM', description: 'Atualiza fatos comerciais e a situação comercial no CRM (perda, descarte, reabertura) em projetos autorizados, com controle de versão.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  { code: 'efetivo.projetos.documentos.write', domain: 'Planejamento de efetivo', label: 'Enviar documentos do CRM', description: 'Envia referências e versões de documentos comerciais de projetos autorizados.', sensitivity: 'INTERNAL', status: 'AVAILABLE', dependencies: [] },
  ...[...new Set(OPERATIONAL_RESOURCES.map(item => item.scope))].filter(code => code !== 'efetivo.projetos.status.read').map(code => {
    const resources = OPERATIONAL_RESOURCES.filter(item => item.scope === code);
    const domain = API_DATA_DOMAINS.find(item => item.code === resources[0].domainCode);
    return {
      code, label: resources[0].label, domain: domain.label, sensitivity: resources[0].sensitivity || 'INTERNAL',
      status: 'AVAILABLE', dependencies: resources[0].dependencies, description: resources[0].projectNotice,
      models: resources.map(item => item.model), exposedFields: [...new Set(resources.flatMap(item => [
        ...Object.keys(item.fields), ...Object.entries(item.fieldSchemas || {}).flatMap(([field, schema]) => Object.keys(schema.properties ?? schema.items?.properties ?? {}).map(name => `${field}.${name}`))
      ]))],
      excludedFields: [...(resources[0].excludedFields || domain.excludedFields), 'campos JSON livres', ...(resources.some(item => item.includesOperationalNotes) ? [] : ['observações livres']), 'campos não listados no contrato']
    };
  }),
  ...OPERATIONAL_DOWNLOADS.map(item => ({ code: item.scope, domain: API_DATA_DOMAINS.find(domain => domain.code === item.domainCode).label,
    label: item.label, sensitivity: 'PERSONAL', status: 'AVAILABLE', dependencies: item.dependencies,
    description: item.description || `${item.metadata.projectNotice} Download autenticado do arquivo original (até 50 MiB), que pode conter dados pessoais ou financeiros.`,
    models: [item.model], exposedFields: item.storage === 'REPORT_PDF' ? ['PDF base/final', 'pdf.disponivel', 'pdf.versao', 'pdf.nomeArquivo', 'pdf.atualizadoEm', 'pdf.maintenanceAttachmentIds'] : ['arquivo original'], excludedFields: ['caminhos internos', 'tokens de armazenamento'] }))
].map(scope => QUALITY_SCOPE_FIELDS[scope.code] ? { ...scope, exposedFields: QUALITY_SCOPE_FIELDS[scope.code] } : scope));

export const API_OPERATIONS = Object.freeze([
  { operationId: 'rh.conecta.events.post', openApiOperationId: 'receiveConectaRhEvent', method: 'POST', path: '/rh/conecta/eventos',
    label: 'Receber evento de RH do Conecta', requiredScopes: ['rh.conecta.eventos.write'], optionalScopes: ['rh.conecta.salarios.write'],
    pathParams: [], queryParams: [], headerParams: ['Idempotency-Key'], supportsPlayground: false,
    simulation: { strategy: 'rollback', testCase: 'rh.conecta.events.post' },
    bodyExample: { schemaVersion: '1.0', eventId: '00000000-0000-4000-8000-000000000002', companyId: '00000000-0000-4000-8000-000000000001',
      eventType: 'job_role.upserted', aggregateType: 'job_role', aggregateId: '00000000-0000-4000-8000-000000000003', revision: 1, occurredAt: '2026-11-13T12:00:00Z',
      data: { id: '00000000-0000-4000-8000-000000000003', name: 'Cargo fictício Conecta', cbo: null, isActive: true, isOperational: true } } },
  { operationId: 'rh.conecta.receipts.get', openApiOperationId: 'getConectaRhReceipt', method: 'GET', path: '/rh/conecta/recebimentos/:id',
    label: 'Consultar aplicação de evento de RH', requiredScopes: ['rh.conecta.eventos.write'], optionalScopes: [],
    pathParams: ['id'], queryParams: [], supportsPlayground: false },
  { operationId: 'efetivo.allocationReview.list', openApiOperationId: 'listIntegrationConfirmedAllocations', method: 'GET', path: '/efetivo/conferencia/alocacoes',
    label: 'Consultar alocações e status de conferência para o Conecta', requiredScopes: ['efetivo.conferencia.read'], optionalScopes: [], pathParams: [],
    queryParams: ['from', 'to', 'collaboratorId', 'limit', 'cursor'], supportsPlayground: true },
  { operationId: 'efetivo.projects.measurement.get', openApiOperationId: 'getIntegrationProjectMeasurement', method: 'GET', path: '/efetivo/projetos/:id/medicao',
    label: 'Consultar medição do projeto', requiredScopes: ['efetivo.projetos.medicao.read'], optionalScopes: ['efetivo.projetos.medicao.valores.read'],
    pathParams: ['id'], queryParams: [], supportsPlayground: true },
  { operationId: 'logistics.unloadings.create', openApiOperationId: 'createIntegrationUnloading', method: 'POST', path: '/logistica/descargas',
    label: 'Confirmar descarga no projeto', requiredScopes: ['logistica.descargas.create'], optionalScopes: [], pathParams: [], queryParams: [],
    headerParams: ['Idempotency-Key'], supportsPlayground: true, simulation: { strategy: 'rollback', testCase: 'logistics.unloadings.create' },
    bodyExample: { romaneioId: 'romaneio-ficticio', tipo: 'TOTAL', confirmadaEm: '2026-10-29T12:00:00.000Z', confirmadaPorEmail: 'lider@example.test' } },
  {
    simulation: { strategy: 'rollback', testCase: 'quality.records.create' },
    operationId: 'quality.records.create', openApiOperationId: 'qualityRecordCreate', method: 'POST', path: '/qualidade/registros',
    label: 'Abrir registro de Qualidade pelo Omni', requiredScopes: ['qualidade.registros.create'], optionalScopes: [],
    pathParams: [], queryParams: [], headerParams: ['Idempotency-Key'], supportsPlayground: true,
    bodyExample: { type: 'DESVIO', projectCode: '5850', eventDate: '2026-10-28', description: 'Mobilização adiada: exemplo fictício.', impact: 'MEDIO', actionOwnerEmail: 'qualidade@filtrovali.com.br', externalRef: { system: 'omni', url: 'https://omni.filtrovali.com.br/exemplo', reference: 'pergunta-ficticia' } }
  },
  {
    simulation: { strategy: 'rollback', testCase: 'acompanhamento.opportunities.post' },
    operationId: 'acompanhamento.opportunities.post', openApiOperationId: 'postIntegrationCrmOpportunity', method: 'POST', path: '/acompanhamento/oportunidades',
    label: 'Enviar planejamento do Prisma (planning-1.0)', requiredScopes: ['acompanhamento.oportunidades.write', 'efetivo.projetos.create'],
    optionalScopes: [], pathParams: [], queryParams: [], supportsPlayground: true,
    bodyExample: CRM_PLANNING_EXAMPLE
  },
  {
    operationId: 'acompanhamento.opportunities.links.list', openApiOperationId: 'listIntegrationCrmPlanningLinks', method: 'GET', path: '/acompanhamento/oportunidades/vinculos',
    label: 'Reconciliar vínculos do planejamento', requiredScopes: ['acompanhamento.oportunidades.read'],
    optionalScopes: [], pathParams: [], queryParams: ['after', 'limit', 'updatedSince'], supportsPlayground: true
  },
  {
    operationId: 'acompanhamento.opportunities.get', openApiOperationId: 'getIntegrationCrmPlanningState', method: 'GET', path: '/acompanhamento/oportunidades/por-origem/prismaCRM/:externalId',
    label: 'Consultar planejamento por ID da oportunidade', requiredScopes: ['acompanhamento.oportunidades.read'],
    optionalScopes: [], pathParams: ['externalId'], queryParams: [], supportsPlayground: true
  },
  {
    operationId: 'jobRoles.salary.get', openApiOperationId: 'getIntegrationJobRoleSalary', method: 'GET', path: '/cargos/:id/salario',
    label: 'Consultar salário por cargo e data', requiredScopes: ['cargos.salarios.read'],
    optionalScopes: [], pathParams: ['id'], queryParams: ['referenceDate'], supportsPlayground: true
  },
  {
    operationId: 'jobRoles.hourlyReference.get', openApiOperationId: 'getIntegrationJobRoleHourlyReference', method: 'GET', path: '/cargos/:id/referencia-hh',
    label: 'Consultar salário e reajuste do HH por cargo e data', requiredScopes: ['cargos.salarios.read'],
    optionalScopes: [], pathParams: ['id'], queryParams: ['referenceDate'], supportsPlayground: true
  },
  {
    operationId: 'quality.records.list', openApiOperationId: 'qualityRecordsList', method: 'GET', path: '/qualidade/registros',
    requiredScopes: ['qualidade.registros.read'],
    optionalScopes: ['qualidade.evidencias.metadata.read', 'qualidade.excluidos.read'],
    queryParams: ['limit', 'cursor', 'updatedSince', 'updatedUntil', 'snapshotAt', 'projectCode', 'projectId', 'natureId', 'eventDateFrom', 'eventDateTo', 'status', 'type', 'includeDeleted'],
    supportsPlayground: true
  },
  {
    operationId: 'quality.records.get', openApiOperationId: 'qualityRecordGet', method: 'GET', path: '/qualidade/registros/:id',
    requiredScopes: ['qualidade.registros.read'], optionalScopes: ['qualidade.evidencias.metadata.read', 'qualidade.excluidos.read'],
    pathParams: ['id'], queryParams: ['includeDeleted'], supportsPlayground: true
  },
  {
    operationId: 'quality.natures.list', openApiOperationId: 'qualityNaturesList', method: 'GET', path: '/qualidade/naturezas',
    requiredScopes: ['qualidade.naturezas.read'], optionalScopes: [], queryParams: ['limit', 'cursor', 'updatedSince', 'snapshotAt', 'active'], supportsPlayground: true
  },
  {
    operationId: 'quality.evidence.download', openApiOperationId: 'qualityEvidenceDownload', method: 'GET', path: '/qualidade/evidencias/:id/download',
    requiredScopes: ['qualidade.registros.read', 'qualidade.evidencias.metadata.read', 'qualidade.evidencias.download'],
    label: 'Verificar download de evidência de Qualidade',
    optionalScopes: [], pathParams: ['id'], queryParams: [], supportsPlayground: true, responseKind: 'DOWNLOAD_CHECK'
  },
  {
    operationId: 'efetivo.projects.status.get', openApiOperationId: 'getIntegrationEfetivoProjectStatus', method: 'GET', path: '/efetivo/projetos/:id/status',
    label: 'Consultar situação operacional do projeto para o CRM', requiredScopes: ['efetivo.projetos.status.read'],
    optionalScopes: [], pathParams: ['id'], queryParams: [], supportsPlayground: true
  },
  {
    simulation: { strategy: 'rollback', testCase: 'efetivo.projects.create' },
    operationId: 'efetivo.projects.create', openApiOperationId: 'createIntegrationEfetivoProject', method: 'POST', path: '/efetivo/projetos',
    label: 'Criar projeto a partir do Prisma', requiredScopes: ['efetivo.projetos.create'], optionalScopes: [],
    pathParams: [], queryParams: [], supportsPlayground: true,
    bodyExample: { code: '05776', name: 'Projeto exemplo', clientName: 'Cliente exemplo', clientCnpj: '12345678000195', proposalCode: '1234', revision: 0, location: 'São Paulo' }
  },
  {
    simulation: { strategy: 'rollback', testCase: 'efetivo.projects.commercialFact.post' },
    operationId: 'efetivo.projects.commercialFact.post', openApiOperationId: 'postIntegrationEfetivoCommercialFact', method: 'POST', path: '/efetivo/projetos/:id/fatos-comerciais',
    label: 'Enviar fato comercial do Prisma', requiredScopes: ['efetivo.projetos.fatos-comerciais.write'], optionalScopes: [],
    pathParams: ['id'], queryParams: [], supportsPlayground: true,
    bodyExample: { key: 'CONTRACT_SIGNED', status: 'CONFIRMED', reference: 'Contrato 123', occurredOn: '2026-09-30', externalId: 'crm-fact-123', sourceVersion: '1', sourceUpdatedAt: '2026-09-30T12:00:00.000Z' }
  },
  {
    simulation: { strategy: 'rollback', testCase: 'efetivo.projects.commercialStatus.post' },
    operationId: 'efetivo.projects.commercialStatus.post', openApiOperationId: 'postIntegrationEfetivoCommercialStatus', method: 'POST', path: '/efetivo/projetos/:id/situacao-comercial',
    label: 'Enviar situação comercial do projeto no Prisma', requiredScopes: ['efetivo.projetos.fatos-comerciais.write'], optionalScopes: [],
    pathParams: ['id'], queryParams: [], supportsPlayground: true,
    bodyExample: { status: 'LOST', reason: 'Cliente desistiu da contratação', changedAt: '2026-12-10T12:00:00.000Z', dealId: 'crm-deal-123',
      missionId: 'crm-mission-123', missionNumber: '05776', externalUrl: 'https://crm.exemplo.com/oportunidades/123', sourceVersion: '2', sourceUpdatedAt: '2026-12-10T12:05:00.000Z' }
  },
  {
    simulation: { strategy: 'rollback', testCase: 'efetivo.projects.document.post' },
    operationId: 'efetivo.projects.document.post', openApiOperationId: 'postIntegrationEfetivoDocument', method: 'POST', path: '/efetivo/projetos/:id/documentos',
    label: 'Enviar documento do Prisma', requiredScopes: ['efetivo.projetos.documentos.write'], optionalScopes: [],
    pathParams: ['id'], queryParams: [], supportsPlayground: true,
    bodyExample: { type: 'CONTRACT', title: 'Contrato 123', externalId: 'crm-doc-123', externalUrl: 'https://crm.exemplo.com/documentos/123', sourceVersion: '1', sourceUpdatedAt: '2026-09-30T12:00:00.000Z' }
  },
  ...OPERATIONAL_RESOURCES.map(resource => ({
    operationId: resource.operationId, openApiOperationId: resource.openApiOperationId,
    label: resource.label, method: 'GET', path: resource.path,
    requiredScopes: resource.requiredScopes, optionalScopes: resource.optionalScopes || [], queryParams: resource.queryParams,
    ...(resource.scopeAlternatives ? { scopeAlternatives: resource.scopeAlternatives } : {}),
    pathParams: [], supportsPlayground: true
  })),
  ...OPERATIONAL_DOWNLOADS.map(item => ({ operationId: item.operationId, openApiOperationId: item.openApiOperationId,
    label: item.label, method: 'GET', path: item.path, requiredScopes: item.requiredScopes,
    optionalScopes: [], queryParams: [], pathParams: ['id'], supportsPlayground: true, responseKind: 'DOWNLOAD_CHECK' }))
]);

export function publicApiOperations() {
  return API_OPERATIONS.filter(operation => operation.supportsPlayground).map(operation => ({
    operationId: operation.operationId, label: operation.label || ({
      'quality.records.list': 'Listar registros de Qualidade',
      'quality.records.get': 'Consultar um registro de Qualidade',
      'quality.natures.list': 'Listar naturezas de Qualidade'
    })[operation.operationId], method: operation.method, path: operation.path,
    requiredScopes: operation.requiredScopes, optionalScopes: operation.optionalScopes,
    scopeAlternatives: operation.scopeAlternatives || [],
    domain: API_SCOPES.find(scope => scope.code === operation.requiredScopes[0])?.domain || 'Integrações',
    responseKind: operation.responseKind || 'JSON', parameters: describePlaygroundParameters(operation),
    queryParams: operation.queryParams, pathParams: operation.pathParams || [],
    bodyExample: operation.bodyExample || null
  }));
}

export function getApiScope(code) {
  return API_SCOPES.find(scope => scope.code === code) || null;
}

export function getApiOperation(operationId) {
  return API_OPERATIONS.find(operation => operation.operationId === operationId) || null;
}

export function findApiOperationForRequest(method, path) {
  const localPath = String(path || '').split('?')[0].replace(/^\/api\/integracoes\/v1/, '');
  return API_OPERATIONS.find(operation => operation.method === method && new RegExp(`^${operation.path
    .split('/').map(part => part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/')}/?$`, 'i').test(localPath)) || null;
}

export function assertApiCatalogIntegrity() {
  const scopeCodes = new Set(API_SCOPES.map(scope => scope.code));
  const futureScopes = futureScopeDefinitions();
  const futureCodes = new Set(futureScopes.map(scope => scope.code));
  if (scopeCodes.size !== API_SCOPES.length) throw new Error('Catálogo contém escopos duplicados.');
  if (futureCodes.size !== futureScopes.length) throw new Error('Catálogo contém escopos futuros duplicados.');
  if ([...futureCodes].some(code => scopeCodes.has(code))) throw new Error('Escopo futuro não pode estar concedível.');
  const operationIds = new Set(API_OPERATIONS.map(operation => operation.operationId));
  if (operationIds.size !== API_OPERATIONS.length) throw new Error('Catálogo contém operações duplicadas.');
  for (const scope of API_SCOPES) {
    for (const dependency of scope.dependencies) {
      if (!scopeCodes.has(dependency)) throw new Error(`Dependência de escopo desconhecida: ${dependency}.`);
    }
  }
  for (const operation of API_OPERATIONS) {
    describePlaygroundParameters(operation);
    for (const scope of [...operation.requiredScopes, ...operation.optionalScopes]) {
      if (!scopeCodes.has(scope)) throw new Error(`Operação ${operation.operationId} usa escopo desconhecido: ${scope}.`);
    }
  }
  for (const scope of API_SCOPES) {
    if (!API_OPERATIONS.some(operation => [...operation.requiredScopes, ...operation.optionalScopes].includes(scope.code))) {
      throw new Error(`Escopo disponível sem operação: ${scope.code}.`);
    }
  }
  if (API_DATA_DOMAINS.some(domain => domain.code !== 'quality' && domain.models.some(model => model.availability === 'AVAILABLE' && !OPERATIONAL_RESOURCES.some(resource => resource.model === model.model)))) {
    throw new Error('Modelo disponível sem contrato operacional.');
  }
  return true;
}

assertApiCatalogIntegrity();
