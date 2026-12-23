// O que as telas do RDO e o painel do gestor usam do projeto (tipo Project do
// frontend). Dados da proposta, do custo e das integrações ficam nas rotas do
// Acompanhamento e do Efetivo. Campo novo só vai para a tela se entrar aqui.
const PROJECT_FIELDS = [
  'id', 'code', 'name', 'isActive', 'visibleToCollaborators', 'managerOnly', 'registrationPending', 'distributionSettings',
  'serviceCategory', 'startDate', 'endDate', 'commercialProposalCode', 'contractCode', 'clientSegment', 'inhibitionServiceEnabled',
  'requireServiceReportSignatures', 'clientName', 'clientCnpj', 'clientEmailPrimary', 'clientEmailCc', 'clientSignerFirstName',
  'clientSignerLastName', 'clientSignerSignsServiceReports', 'clientSigners', 'location', 'additionalWorkLocations',
  'workdayHours', 'weekendWorkdayHours', 'includesSaturday', 'includesSunday', 'operatorId', 'operator',
  'defaultReportResponsibleUserId', 'defaultReportResponsibleUser', 'authorizedUsers', 'efetivoMissionPlans', 'plannedServices',
  'reportSequences', 'surveys', 'createdAt', 'updatedAt', 'deletedAt'
];

export function projectView(project) {
  if (!project) return project;
  return Object.fromEntries(PROJECT_FIELDS.filter(field => project[field] !== undefined).map(field => [field, project[field]]));
}
