import { resource, publishedReport } from './operational-resource-definition.js';
import { EXTENDED_OPERATIONAL_RESOURCES } from './extended-operational-resources.js';
import { RDO_PROJECT_SELECT, RDO_REPORT_DERIVED_FIELDS, RDO_SAFETY_REFUSAL_REPORT_FILTER, RDO_SAFETY_REFUSALS_SCHEMA } from './rdo-resource-definition.js';
import { DELIVERY_B_RESOURCES } from './delivery-b-resources.js';
import { OMNI_RESOURCES } from './omni-resources.js';
import { MANAGEMENT_RESOURCES } from './management-resources.js';
import { REPORT_PDF_SCOPE, REPORT_PDF_FIELDS, CORPORATE_CONTACT_SCOPE, CORPORATE_CONTACT_FIELDS } from './omni-document-fields.js';

export const BASE_OPERATIONAL_RESOURCES = Object.freeze([
  resource('Collaborator', '/colaboradores', 'colaboradores.operacional.read', 'Colaboradores — identificação operacional', 'people-access',
    { code: 'string', name: 'string', jobRoleId: 'string', isActive: 'boolean' }, {
      sensitivity: 'PERSONAL', projectPolicy: 'COLLABORATOR_REPORT',
      optionalScopes: [CORPORATE_CONTACT_SCOPE], scopedFields: { [CORPORATE_CONTACT_SCOPE]: CORPORATE_CONTACT_FIELDS },
      projectNotice: 'Com projetos selecionados, inclui somente colaboradores de equipes de relatórios aprovados desses projetos; não representa alocação atual.'
    }),
  resource('JobRole', '/cargos', 'cargos.read', 'Cargos', 'people-access', { name: 'string', isActive: 'boolean', isOperational: 'boolean' }),
  resource('Project', '/projetos', 'projetos.read', 'Projetos — dados operacionais', 'projects-clients',
    { code: 'string', name: 'string', isActive: 'boolean', location: 'string', clientSegment: 'string?', mobilizationDate: 'datetime?', demobilizationDate: 'datetime?', startDate: 'datetime?',
      clientName: 'string', commercialProposalCode: 'string?', endDate: 'datetime?', includesSaturday: 'boolean', includesSunday: 'boolean', workdayHours: 'string', weekendWorkdayHours: 'string' },
    { projectPolicy: 'SELF', projectNotice: 'Somente projetos autorizados e não excluídos. Inclui razão social, CNPJ, regime de trabalho e vínculo oficial com a missão do Prisma de produção. Mudanças no vínculo atualizam updatedAt.', where: { deletedAt: null },
      derivedFields: { clientCnpj: 'string?', executedAtHeadquarters: 'boolean?', prisma: 'object?' },
      fieldSchemas: { prisma: { type: 'object', nullable: true, additionalProperties: false,
        required: ['missionId', 'number', 'numberScope'], properties: {
          missionId: { type: 'string' }, number: { type: ['string', 'null'] }, numberScope: { type: ['string', 'null'] }
        } } },
      select: { clientCnpj: true, workflow: { select: { executedAtHeadquarters: true } } },
      excludedFields: ['e-mail', 'telefone', 'contatos de cliente', 'configurações internas', 'campos não listados no contrato'] }),
  resource('ClientSegment', '/clientes/segmentos', 'clientes.segmentos.read', 'Segmentos de clientes', 'projects-clients', { label: 'string', slug: 'string', isActive: 'boolean' }),
  resource('Report', '/rdo/relatorios', 'rdo.relatorios.read', 'Relatórios aprovados — identificação, descrição e horas', 'rdo',
    { projectId: 'string', reportType: 'string', sequenceNumber: 'integer?', status: 'string', reportDate: 'datetime', arrivalTime: 'string', departureTime: 'string', lunchBreak: 'string', daytimeCount: 'integer', daytimeWorkedMinutes: 'integer', nighttimeWorkedMinutes: 'integer', daytimeOvertimeMinutes: 'integer', nighttimeOvertimeMinutes: 'integer', totalOvertimeMinutes: 'integer', approvedAt: 'datetime?', dailyDescription: 'string?', overtimeReason: 'string?' },
    { projectPolicy: 'DIRECT', projectNotice: 'Número do relatório e código/nome do projeto, descrição diária e motivo de horas extras. Somente relatórios aprovados, não excluídos e de projetos autorizados não excluídos.', where: publishedReport,
      derivedFields: RDO_REPORT_DERIVED_FIELDS, select: { project: RDO_PROJECT_SELECT }, filterFields: ['reportType', 'status'], includesOperationalNotes: true,
      optionalScopes: ['rdo.relatorios.todos.read', REPORT_PDF_SCOPE], scopeAlternatives: [['rdo.relatorios.todos.read']],
      scopedFields: { [REPORT_PDF_SCOPE]: REPORT_PDF_FIELDS },
      conditionalFields: { submittedAt: 'datetime?', returnedAt: 'datetime?', signedAt: 'datetime?', clientReleasedAt: 'datetime?' } }),
  resource('DdsTheme', '/rdo/dds', 'rdo.dds.read', 'Temas de DDS', 'rdo', { name: 'string', isActive: 'boolean' }),
  resource('MaintenanceRecord', '/manutencao/registros', 'manutencao.registros.read', 'Manutenções aprovadas — identificação e datas', 'maintenance-production',
    { reportId: 'string?', equipmentId: 'string', profileId: 'string?', maintenanceDate: 'datetime', status: 'string', approvedAt: 'datetime?' }, {
      projectPolicy: 'REPORT', projectNotice: 'Respeita o projeto do relatório aprovado. Manutenções avulsas aprovadas somente com acesso a todos os projetos.',
      where: { status: 'APPROVED', OR: [{ reportId: null }, { report: publishedReport }] }
    }),
  resource('MaintenanceProfile', '/manutencao/perfis', 'manutencao.perfis.read', 'Perfis e itens de manutenção', 'maintenance-production', { name: 'string', isActive: 'boolean' }),
  resource('MaintenanceProfileItem', '/manutencao/perfis/itens', 'manutencao.perfis.read', 'Itens dos perfis de manutenção', 'maintenance-production', { profileId: 'string', label: 'string', isActive: 'boolean' }),
  resource('ChemicalCleaning', '/producao/limpezas', 'producao.limpezas.read', 'Limpezas químicas — material e quantidade', 'maintenance-production',
    { reportId: 'string', material: 'string', quantityKg: 'decimal' },
    { projectPolicy: 'REPORT', projectNotice: 'Somente limpezas de relatórios aprovados e projetos autorizados não excluídos.', where: { report: publishedReport } }),
  resource('CompanyEquipment', '/equipamentos', 'equipamentos.read', 'Equipamentos — cadastro operacional', 'equipment',
    { code: 'string', name: 'string', categoryId: 'string', maintenanceProfileId: 'string?', isActive: 'boolean' }),
  resource('Equipment', '/equipamentos/rdo', 'equipamentos.read', 'Equipamentos de serviço do RDO', 'equipment', { code: 'string', name: 'string', isActive: 'boolean' }),
  resource('EquipmentCategory', '/equipamentos/categorias', 'equipamentos.categorias.read', 'Categorias de equipamentos', 'equipment', { name: 'string', isActive: 'boolean' }),
  resource('StockItem', '/estoque/itens', 'estoque.itens.read', 'Itens e categorias de estoque', 'stock',
    { type: 'string', categoryId: 'string?', code: 'string', name: 'string', manufacturer: 'string?', unitLabel: 'string', isActive: 'boolean' }),
  resource('StockCategory', '/estoque/categorias', 'estoque.itens.read', 'Categorias de estoque', 'stock', { type: 'string', name: 'string', isActive: 'boolean' })
]);

// Fora de BASE: o filtro JSON em specialConditions tem teste próprio (report-safety-refusals-api).
export const RDO_SAFETY_REFUSAL_RESOURCES = Object.freeze([
  resource('Report', '/rdo/recusas-seguranca', 'rdo.recusas.read', 'Recusas de serviço por segurança', 'rdo',
    { projectId: 'string', reportType: 'string', sequenceNumber: 'integer?', status: 'string', reportDate: 'datetime' }, {
      operationId: 'operational.ReportSafetyRefusal.list', openApiOperationId: 'listIntegrationReportSafetyRefusals',
      dependencies: ['rdo.relatorios.read'], projectPolicy: 'DIRECT', includesOperationalNotes: true,
      where: { AND: [publishedReport, RDO_SAFETY_REFUSAL_REPORT_FILTER] }, reportFilter: RDO_SAFETY_REFUSAL_REPORT_FILTER,
      derivedFields: { ...RDO_REPORT_DERIVED_FIELDS, safetyRefusals: 'array' }, fieldSchemas: { safetyRefusals: RDO_SAFETY_REFUSALS_SCHEMA },
      select: { project: RDO_PROJECT_SELECT, specialConditions: true }, optionalScopes: ['rdo.equipe.read', 'rdo.relatorios.todos.read'],
      projectNotice: 'Um item por RDO com serviço não realizado por recusa de segurança; id é o do relatório. Cada recusa traz o serviço e o relato; quem recusou exige também rdo.equipe.read. Somente RDOs aprovados, ou também PENDING, RETURNED e SIGNED com rdo.relatorios.todos.read. Uma recusa removida tira o RDO da lista: reconciliar por leitura completa.' })
]);

export const OPERATIONAL_RESOURCES = Object.freeze([...BASE_OPERATIONAL_RESOURCES, ...EXTENDED_OPERATIONAL_RESOURCES, ...RDO_SAFETY_REFUSAL_RESOURCES, ...OMNI_RESOURCES, ...DELIVERY_B_RESOURCES, ...MANAGEMENT_RESOURCES]);

export function getOperationalResource(operationId) {
  return OPERATIONAL_RESOURCES.find(item => item.operationId === operationId) || null;
}
