import { withoutLeaderSignature } from './report-route-helpers.js';

// O que o portal do cliente e o link público de assinatura recebem. São listas do
// que pode sair: campo novo no banco ou no formulário só chega ao cliente se for
// incluído aqui. As telas que leem isto são ClientPage e ReportSummaryView.

const PROJECT_FIELDS = [
  'id', 'code', 'name', 'isActive', 'location', 'serviceCategory', 'requireServiceReportSignatures',
  'clientName', 'clientCnpj', 'clientEmailPrimary', 'clientEmailCc', 'clientSignerFirstName', 'clientSignerLastName',
  'clientSignerSignsServiceReports', 'clientSigners', 'surveys'
];

const REPORT_FIELDS = [
  'id', 'projectId', 'reportType', 'sequenceNumber', 'status', 'clientReleasedAt', 'physicalSignedAt', 'signedAt',
  'reportDate', 'arrivalTime', 'departureTime', 'lunchBreak', 'daytimeCount', 'daytimeWorkedMinutes', 'nighttimeWorkedMinutes',
  'daytimeOvertimeMinutes', 'nighttimeOvertimeMinutes', 'totalOvertimeMinutes', 'overtimeReason', 'dailyDescription',
  'reviewNotes', 'approvedAt', 'returnedAt', 'createdAt', 'updatedAt', 'parentRdoStatus', '_count'
];

const SIGNATURE_FIELDS = [
  'id', 'signerName', 'declaredSignerName', 'signerEmail', 'status', 'isRequired', 'signedAt', 'rejectedAt'
];

const SERVICE_FIELDS = [
  'id', 'serviceType', 'equipmentId', 'system', 'material', 'startTime', 'endTime', 'finalized'
];

const SPECIAL_FIELDS = [
  'workLocation', 'standby', 'noturno', 'somenteNoturno', 'dds', 'safetyRefusal', 'safetyRefusals', 'generalUploads',
  'serviceOnly', 'parentRdoId', 'resolvedUnits', 'resolvedThermoUnit', 'resolvedCounter', 'resolvedManometers', 'totalMinutes',
  '__clientRejectedAt', '__clientRejectionComment', '__clientRejectionResolvedAt'
];

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function pick(source, fields) {
  return Object.fromEntries(fields.filter(field => source[field] !== undefined).map(field => [field, source[field]]));
}

function pickOrNull(source, fields) {
  return isRecord(source) ? pick(source, fields) : null;
}

const pickList = (list, fields) => list.filter(isRecord).map(item => pick(item, fields));

// Dados do serviço têm rótulos livres; as chaves "__" são controle interno.
function serviceFormData(value) {
  if (!isRecord(value)) return value ?? null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !key.startsWith('__')));
}

function clientSpecialConditions(special) {
  if (!isRecord(special)) return null;
  const view = pick(special, SPECIAL_FIELDS);
  if (isRecord(special.serviceData)) view.serviceData = serviceFormData(special.serviceData);
  if (isRecord(special.__manualUpload)) {
    view.__manualUpload = pick(special.__manualUpload, ['uploadedAt', 'requiresSignature', 'allowsOptionalSignature']);
  }
  if (Array.isArray(special.resolvedCollaborators)) {
    view.resolvedCollaborators = pickList(special.resolvedCollaborators, ['id', 'name', 'role', 'shift']);
  }
  if (isRecord(special.noturnoDetails)) {
    view.noturnoDetails = pick(special.noturnoDetails, ['enabled', 'inicio', 'termino', 'intervalo', 'collaboratorIds']);
    if (Array.isArray(special.noturnoDetails.colaboradores)) {
      view.noturnoDetails.colaboradores = pickList(special.noturnoDetails.colaboradores, ['name', 'role']);
    }
  }
  return view;
}

function clientService(service) {
  return {
    ...pick(service, SERVICE_FIELDS),
    equipment: pickOrNull(service.equipment, ['id', 'code', 'name']),
    extraData: serviceFormData(service.extraData)
  };
}

export function clientProjectView(project) {
  return pickOrNull(project, PROJECT_FIELDS);
}

export function reportSignatureView(signature) {
  return pick(signature, SIGNATURE_FIELDS);
}

export function clientReportView(report) {
  if (!isRecord(report)) return report;
  const view = pick(report, REPORT_FIELDS);
  if (report.project !== undefined) view.project = clientProjectView(report.project);
  if (report.createdBy !== undefined) {
    view.createdBy = pickOrNull(report.createdBy, ['id', 'name']);
    // A busca do portal também compara com o nome do cadastro do colaborador.
    if (isRecord(report.createdBy?.collaborator)) view.createdBy.collaborator = pick(report.createdBy.collaborator, ['id', 'name']);
  }
  if (report.specialConditions !== undefined) view.specialConditions = clientSpecialConditions(report.specialConditions);
  if (Array.isArray(report.services)) view.services = report.services.map(clientService);
  if (Array.isArray(report.reportSignatures)) view.reportSignatures = report.reportSignatures.map(reportSignatureView);
  if (Array.isArray(report.collaborators)) {
    view.collaborators = report.collaborators.map(link => ({
      collaboratorId: link.collaboratorId, collaborator: pickOrNull(link.collaborator, ['id', 'name'])
    }));
  }
  if (Array.isArray(report.clientReviews)) {
    view.clientReviews = report.clientReviews.map(review => ({
      ...pick(review, ['id', 'action', 'comment', 'createdAt']), clientUser: pickOrNull(review.clientUser, ['id', 'name'])
    }));
  }
  return view;
}

export function reportViewForRole(role, report) {
  return role === 'CLIENT' ? clientReportView(report) : withoutLeaderSignature(report);
}
