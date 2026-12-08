import type { CollaboratorDocumentRequirement } from '../../../shared/modules/collaborator-documents.js';
import { apiClient, type ApiClientError } from './client';
import type { ProjectRomaneiosResponse } from './acompanhamentoComercial';
import type { ProjectDocumentRequirementSummary } from './projectDocuments';
import type { ClientSigner } from '../types/domain';
import type { CollaboratorSkillLevels } from '../../../shared/modules/collaborator-skills.js';
import type { ProjectReportRecipients } from '../../../shared/schemas/project-report-recipients.js';

export type ProjectWorkflowStage = 'HANDOVER' | 'INITIAL_ANALYSIS' | 'WAITING_PLANNING' | 'MOBILIZATION_PLANNING' | 'PREPARATION' | 'MOBILIZATION' | 'EXECUTION' | 'DEMOBILIZATION' | 'POST_JOB' | 'FINAL_MEASUREMENT' | 'FINISHED';
export type ProjectWorkflowChecklistStatus = 'PENDING' | 'DONE' | 'NOT_APPLICABLE';
export type ProjectWorkflowTeamMemberCheckKey = 'NOTIFIED' | 'DOCUMENTS_CHECKED' | 'EXAMS_RELEASED' | 'TRAININGS_RELEASED';
export type ProjectWorkflowPreparationItemType = 'EQUIPMENT' | 'MATERIAL';
export type ProjectWorkflowPreparationItemCheckKey = 'TESTED' | 'ACCESSORIES_SEPARATED' | 'SEPARATED';
export type ProjectWorkflowClientReleaseKey = 'CUSTOMER_REGISTRATION' | 'DOCUMENTS_SENT' | 'INTEGRATION_REQUEST';
export type ProjectWorkflowTransportMode = 'OWN' | 'RENTAL' | 'THIRD_PARTY';
export type ProjectWorkflowTeamTransportMode = ProjectWorkflowTransportMode | 'BUS' | 'PLANE';
export type ProjectWorkflowIssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type ProjectWorkflowCriticality = 'HIGH' | 'MEDIUM' | 'LOW';
export type ProjectWorkflowCommercialFactStatus = 'PENDING' | 'CONFIRMED' | 'NOT_APPLICABLE';
export type ProjectWorkflowCommercialFactSource = 'MANUAL' | 'CRM';
export type ProjectWorkflowDocumentationType = 'DOCUMENT' | 'EXAM' | 'TRAINING' | 'QUALITY' | 'CERTIFICATION';
export type ProjectWorkflowDocumentationStatus = 'PENDING' | 'REQUESTED' | 'CONFIRMED';
export type ProjectExecutionReportType = 'RTP' | 'RLQ' | 'RLR' | 'RCPU' | 'RLM' | 'RLF' | 'RLI';
export type ProjectExecutionDeviationCategory = 'PRAZO' | 'ESCOPO' | 'CLIENTE' | 'EQUIPAMENTO' | 'PESSOAL' | 'MATERIAL' | 'SEGURANCA' | 'QUALIDADE' | 'COMERCIAL';
export type ProjectExecutionImpact = 'ALTO' | 'MEDIO' | 'BAIXO';
export type ProjectExecutionDeviationStatus = 'ABERTO' | 'EM_TRIAGEM' | 'EM_OBSERVACAO' | 'EM_ACAO' | 'FECHADO' | 'DIVULGADO';
export type ProjectWorkflowChecklistSection = 'INITIAL_ANALYSIS' | 'D30_TEAM' | 'D30_EQUIPMENT' | 'D30_MATERIALS' | 'D30_LOGISTICS' | 'D15_TEAM' | 'D15_CLIENT' | 'D15_EQUIPMENT' | 'D15_MATERIALS' | 'D15_PRE_JOB' | 'D15_TRAVEL' | 'D15_QSMS' | 'DEMOBILIZATION_FIELD' | 'DEMOBILIZATION_LOGISTICS' | 'DEMOBILIZATION_ASSETS' | 'POST_JOB_FEEDBACK' | 'POST_JOB_LEARNING' | 'CLOSEOUT_DOCUMENTATION' | 'CLOSEOUT_MEASUREMENT' | 'FINAL_CLOSEOUT';

export interface ProjectWorkflowPermissions {
  canInitialize: boolean;
  canConvertLegacySummary: boolean;
  canEdit: boolean;
  canReopen: boolean;
  canRemobilize?: boolean;
  canAccept: boolean;
  canChangeLeader: boolean;
  canChangePlanner: boolean;
  canEditCommercial: boolean;
  canEditTeamPlanning: boolean;
  canEditEquipmentPlanning: boolean;
  canEditSupplyPlanning: boolean;
  canEditLogisticsPlanning: boolean;
}

export interface ProjectOperationalMissionSummary {
  id: string;
  stage: 'STANDBY' | 'MOBILIZATION' | 'EXECUTION' | 'FINAL_MEASUREMENT' | 'FINISHED';
  scheduleStatus: 'DRAFT' | 'CONFIRMED' | 'CANCELLED';
  version: number;
  kanbanOrder: number;
  mobilizationDate: string;
  executionStartDate: string;
  executionEndDate: string;
  returnDate: string | null;
  headquartersResponsibleName: string;
  headquartersResponsibleRole: string;
  headquartersResponsibleCollaboratorId: string | null;
  participantCount: number;
  allocations: Array<{
    id: string;
    collaboratorId: string;
    jobRoleId: string;
    periods?: Array<{ startDate: string; endDate: string }>;
    collaborator: { id: string; name: string; isActive: boolean; role: string; canOperateReports?: boolean; skillLevels?: CollaboratorSkillLevels } | null;
    jobRole: { id: string; name: string } | null;
  }>;
}

export interface ProjectWorkflowProject {
  id: string;
  code: string;
  name: string;
  clientName: string;
  clientEmailPrimary?: string;
  clientSignerFirstName?: string;
  clientSignerLastName?: string;
  clientEmailCc?: string[];
  clientSigners?: ClientSigner[];
  commercialProposalSync?: { status: string; proposalCode: string; revisionNumber: number } | null;
  location: string;
  startDate?: string | null;
  operatorId?: string | null;
  defaultReportResponsibleUser?: { id: string; name: string } | null;
  mobilizationDate?: string | null;
  demobilizationDate?: string | null;
  operationalMission?: ProjectOperationalMissionSummary | null;
}

export interface ProjectWorkflowMilestones {
  daysUntilMobilization: number | null;
  items: Array<{ key: string; label: string; days: number; date: string; due: boolean }>;
  dueMilestones: string[];
  nextMilestone: { key: string; label: string; days: number; date: string; due: boolean } | null;
  d30Date: string | null;
  d30Due: boolean;
  preparationLeadTimeDays: number;
  preparationDate: string | null;
  preparationDue: boolean;
}

export interface ProjectWorkflowChecklist {
  id?: string;
  key: string;
  stage: ProjectWorkflowStage | null;
  section: ProjectWorkflowChecklistSection;
  areaRoles: string[];
  label: string;
  status: ProjectWorkflowChecklistStatus;
  note: string | null;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  canEdit: boolean;
}

export interface ProjectWorkflowTeamPreparation {
  defined: boolean;
  members: Array<{
    allocationId: string;
    collaboratorId: string;
    periods?: Array<{ startDate: string; endDate: string }>;
    name: string;
    role: string;
    skillLevels?: CollaboratorSkillLevels;
    checks: Array<{
      key: ProjectWorkflowTeamMemberCheckKey;
      label: string;
      status: 'PENDING' | 'DONE';
      source: 'MANUAL' | 'EXTERNAL';
      sourceRecordId: string | null;
      sourceUpdatedAt: string | null;
      updatedAt: string | null;
      updatedBy: { id: string; name: string } | null;
      canEdit: boolean;
    }>;
  }>;
}

export interface ProjectWorkflowCustomerRegistrationRelease {
  key: 'CUSTOMER_REGISTRATION';
  label: string;
  requested: boolean;
  requestedAt: string | null;
  email: string | null;
  completed: boolean;
  completedAt: string | null;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  canEdit: boolean;
}

export interface ProjectWorkflowScheduleConfirmationField {
  value: string | null;
  relevant: boolean;
  confirmed: boolean;
  confirmedAt: string | null;
}

export interface ProjectWorkflowClientReleases {
  // Cadastro no cliente: acompanhado à parte, nos itens críticos da Análise inicial — não faz parte de `items`.
  customerRegistration: ProjectWorkflowCustomerRegistrationRelease;
  // Datas comerciais estimadas (mobilização/início), digitadas manualmente enquanto não existe integração com o
  // CRM: confirmadas ou corrigidas aqui, no D-15, antes da mobilização.
  scheduleConfirmation: {
    start: ProjectWorkflowScheduleConfirmationField;
    mobilization: ProjectWorkflowScheduleConfirmationField;
    canEdit: boolean;
  };
  attendance: {
    date: string | null;
    confirmed: boolean;
    confirmedAt: string | null;
    source: 'MANUAL' | 'EXTERNAL';
    updatedAt: string | null;
    updatedBy: { id: string; name: string } | null;
    canEdit: boolean;
  };
  items: Array<{
    key: ProjectWorkflowClientReleaseKey;
    label: string;
    requested: boolean;
    requestedAt: string | null;
    requestedTo: string | null;
    completed: boolean;
    completedAt: string | null;
    source: 'MANUAL' | 'EXTERNAL';
    sourceRecordId: string | null;
    sourceUpdatedAt: string | null;
    updatedAt: string | null;
    updatedBy: { id: string; name: string } | null;
    canEdit: boolean;
  }>;
}

export interface ProjectWorkflowDocumentationReadiness {
  status: 'OK' | 'IN_PROGRESS' | 'CRITICAL';
  completed: number;
  total: number;
  blockers: Array<{ key: string; label: string; reason: string }>;
}

export interface ProjectWorkflowDocumentationHistory {
  id: string;
  changes: {
    before: null | { name: string; status: ProjectWorkflowDocumentationStatus; requestedAt: string | null; confirmedAt: string | null; archivedAt: string | null };
    after: { name: string; status: ProjectWorkflowDocumentationStatus; requestedAt: string | null; confirmedAt: string | null; archivedAt: string | null };
  };
  createdAt: string;
  actor: { id: string; name: string } | null;
}

export interface ProjectWorkflowDocumentationRequirement {
  id: string;
  name: string;
  status: ProjectWorkflowDocumentationStatus;
  requestedAt: string | null;
  confirmedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
  history: ProjectWorkflowDocumentationHistory[];
}

export interface ProjectWorkflowDocumentationCategory {
  id: string | null;
  type: ProjectWorkflowDocumentationType;
  label: string;
  description: string;
  singularLabel: string;
  nameLabel: string;
  required: boolean | null;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  requirements: ProjectWorkflowDocumentationRequirement[];
}

export interface ProjectWorkflowPlanningReadiness {
  completed: number;
  total: number;
  percentage: number;
  /** `optional`: na Sede a seção continua visível, mas não bloqueia nem compõe o total. */
  sections: Array<{ key: ProjectWorkflowChecklistSection | ProjectWorkflowReadinessExtraSection; completed: number; total: number; percentage: number; optional?: boolean }>;
}

/** Itens que o gate da etapa exige além dos checklists e que também entram no progresso. */
export type ProjectWorkflowReadinessExtraSection = 'D15_DOCUMENTATION' | 'D15_CRITICAL_ISSUES' | 'DEMOBILIZATION_DATES' | 'POST_JOB_MEETING' | 'CLOSEOUT_MEASUREMENT_APPROVAL';

export interface ProjectWorkflowRolePlanningOption {
  id: string;
  name: string;
  calendarColor: string;
  order: number;
  activeCount: number;
  availableCount: number;
  roleIds?: string[];
}

export interface ProjectWorkflowTeamDemand {
  id: string;
  jobRoleId: string;
  jobRoleName: string;
  calendarColor: string;
  requiredCount: number;
  availableCount: number;
  hiringNeed: number;
}

export interface ProjectWorkflowEquipmentAssignment {
  expectedReturnDate: string | null;
}

export interface ProjectWorkflowEquipmentReservationConflict {
  projectId: string;
  projectCode: string;
  projectName: string;
  startsOn: string;
  endsOn: string;
}

export interface ProjectWorkflowEquipmentPlanningItem {
  id: string;
  code: string;
  name: string;
  availabilityStatus: 'AVAILABLE' | 'EXPECTED_RETURN' | 'ALLOCATED' | 'RESERVED';
  availableAtMobilization: boolean;
  assignments: ProjectWorkflowEquipmentAssignment[];
  reservationConflicts: ProjectWorkflowEquipmentReservationConflict[];
  reservationExceptionReason: string | null;
  calibration: {
    required: boolean;
    status: 'NOT_REQUIRED' | 'MISSING' | 'VALID' | 'EXPIRED';
    expiresAt: string | null;
    valid: boolean;
  };
  maintenance: {
    required: boolean;
    status: 'NOT_REQUIRED' | 'UPCOMING' | 'DUE_TODAY' | 'OVERDUE' | 'NO_HISTORY' | 'UNCONFIGURED';
    lastMaintenanceDate: string | null;
    nextMaintenanceDate: string | null;
    valid: boolean;
  };
}

export interface ProjectWorkflowEquipmentPlanningCategory {
  id: string;
  name: string;
  order: number;
  equipment: ProjectWorkflowEquipmentPlanningItem[];
  totalCount: number;
  availableCount: number;
}

export interface ProjectWorkflowPreparationItemCheck {
  key: ProjectWorkflowPreparationItemCheckKey;
  label: string;
  status: 'PENDING' | 'DONE';
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  canEdit: boolean;
}

export interface ProjectWorkflowPreparationEquipmentItem extends Omit<ProjectWorkflowEquipmentPlanningItem, 'code' | 'availabilityStatus' | 'availableAtMobilization' | 'calibration' | 'maintenance'> {
  code: string | null;
  categoryId: string;
  categoryName: string;
  availabilityStatus: ProjectWorkflowEquipmentPlanningItem['availabilityStatus'] | null;
  availableAtMobilization: boolean | null;
  calibration: ProjectWorkflowEquipmentPlanningItem['calibration'] | null;
  maintenance: ProjectWorkflowEquipmentPlanningItem['maintenance'] | null;
  checks: ProjectWorkflowPreparationItemCheck[];
}

export type ProjectWorkflowSupplyType = 'FILTRO' | 'PRODUTO_QUIMICO';

export interface ProjectWorkflowSupplyCatalogItem {
  id: string;
  type: ProjectWorkflowSupplyType;
  code: string;
  name: string;
  unitLabel: string;
  categoryName: string | null;
  balance: number;
  reservedQuantity: number;
  availableQuantity: number;
  reservationConflicts: Array<{
    projectId: string;
    projectCode: string;
    projectName: string;
    quantity: number;
    mobilizationDate: string | null;
  }>;
}

export interface ProjectWorkflowSupplyPlanItem {
  id: string;
  stockItemId: string | null;
  type: ProjectWorkflowSupplyType;
  code: string | null;
  name: string;
  unitLabel: string;
  requiredQuantity: number;
  physicalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  shortageQuantity: number;
  purchaseRequired: boolean;
  reservationConflicts: ProjectWorkflowSupplyCatalogItem['reservationConflicts'];
  reservationExceptionReason: string | null;
  requestedAt: string | null;
  purchasedAt: string | null;
}

export interface ProjectWorkflowPreparationResources {
  equipment: {
    defined: boolean;
    items: ProjectWorkflowPreparationEquipmentItem[];
  };
  materials: {
    defined: boolean;
    items: Array<ProjectWorkflowSupplyPlanItem & {
      availableInStock: boolean;
      checks: ProjectWorkflowPreparationItemCheck[];
    }>;
  };
}

export interface ProjectWorkflowLogisticsPlanning {
  vehicleRequired: boolean | null;
  vehicleQuantity: number | null;
  vehicleType: 'CARRO' | 'CAMINHAO' | null;
  freightRequired: boolean | null;
  lodgingRequired: boolean | null;
  lodgingPeopleCount: number | null;
  lodgingExpectedDate: string | null;
  lodgingRequested: boolean | null;
  lodgingRequestedAt: string | null;
  lodgingCompletedAt: string | null;
  complete: boolean;
  issues: string[];
  warnings: string[];
}

export interface ProjectWorkflowResourcePlanning {
  targetDate?: string | null;
  /** Data usada para calcular disponibilidade; difere de targetDate quando a mobilização prevista não foi informada. */
  referenceDate?: string | null;
  referenceDateSource?: 'PLANNED' | 'COMMERCIAL' | 'TODAY' | null;
  team: {
    defined: boolean | null;
    demands: ProjectWorkflowTeamDemand[];
    catalog: ProjectWorkflowRolePlanningOption[];
    hiringRequired: boolean;
    complianceSource: 'CONECTA';
    complianceStatus: 'PER_COLLABORATOR';
  };
  equipment: {
    defined: boolean | null;
    categoryIds: string[];
    equipmentIds: string[];
    selections: Array<{ categoryId: string; equipmentIds: string[]; exceptionReasons: Record<string, string> }>;
    categories: ProjectWorkflowEquipmentPlanningCategory[];
    catalog: ProjectWorkflowEquipmentPlanningCategory[];
  };
  supplies: {
    defined: boolean | null;
    items: ProjectWorkflowSupplyPlanItem[];
    catalog: ProjectWorkflowSupplyCatalogItem[];
    purchasePendingCount: number;
  };
  logistics: ProjectWorkflowLogisticsPlanning;
}

export type ProjectWorkflowPreparationReadiness = ProjectWorkflowPlanningReadiness;
export type ProjectWorkflowDemobilizationReadiness = ProjectWorkflowPlanningReadiness;
export type ProjectWorkflowPostJobReadiness = ProjectWorkflowPlanningReadiness;
export type ProjectWorkflowCloseoutReadiness = ProjectWorkflowPlanningReadiness;
export interface ProjectWorkflowClosureReadiness {
  completed: number;
  total: number;
  percentage: number;
}

export interface ProjectWorkflowClosureGate {
  ready: boolean;
  completed: number;
  total: number;
  percentage: number;
  blockers: Array<{ key: string; label: string; reason: string }>;
  documents?: ProjectDocumentRequirementSummary;
}

export interface ProjectWorkflowPostJob {
  meetingDate: string | null;
  fieldLeaderFeedback: string | null;
  teamFeedback: string | null;
  problemsFound: string | null;
  solutionsAdopted: string | null;
  improvementOpportunities: string | null;
  lessonsLearned: string | null;
  equipmentFeedback: string | null;
  planningFeedback: string | null;
  serviceTypes: string[];
  qualityRecord: { id: string; number: string } | null;
  createdAt: string | null;
  updatedAt: string | null;
  createdBy: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
}

export interface RelatedProjectPostJob {
  projectId: string;
  project: { code: string; name: string; clientName: string };
  meetingDate: string | null;
  serviceTypes: string[];
  matches: { sameClient: boolean; services: string[] };
  problemsFound: string | null;
  solutionsAdopted: string | null;
  improvementOpportunities: string | null;
  lessonsLearned: string | null;
  equipmentFeedback: string | null;
  planningFeedback: string | null;
  qualityRecord: { id: string; number: string } | null;
}

export interface ProjectWorkflowMeasurement {
  quantitiesSummary: string | null;
  additionalServicesNote: string | null;
  evidenceNote: string | null;
  executedAmount: number | null;
  measuredAmount: number | null;
  approvedAmount: number | null;
  preparedAt: string | null;
  sentAt: string | null;
  approvedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  createdBy: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
}

export interface ProjectWorkflowMobilizationGateBlocker {
  key: string;
  label: string;
  reason: string;
  front: string;
}

export interface ProjectWorkflowMobilizationGateFront {
  key: string;
  label: string;
  status: 'READY' | 'BLOCKED';
  completed: number;
  total: number;
  blockers: Array<Omit<ProjectWorkflowMobilizationGateBlocker, 'front'>>;
  /** Na Sede a frente é opcional: aparece no gate, mas não bloqueia. */
  optional?: boolean;
}

export interface ProjectWorkflowMobilizationGate {
  ready: boolean;
  fronts: ProjectWorkflowMobilizationGateFront[];
  preJob: ProjectWorkflowMobilizationGateFront;
  blockers: ProjectWorkflowMobilizationGateBlocker[];
  deadlineStatus: 'READY' | 'RISK' | 'ATTENTION' | 'PENDING';
}

export interface ProjectWorkflowMobilizationAuthorization {
  status: 'NOT_AUTHORIZED' | 'AUTHORIZED';
  authorized: boolean;
  authorizedAt: string | null;
  authorizedVersion: number | null;
  currentVersion: number;
}

export interface ProjectWorkflowCriticalAnswer {
  id?: string;
  key: string;
  label: string;
  area: string;
  issueDescription: string;
  answer: boolean | null;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
}

export interface ProjectWorkflowClientContactChecklistItem {
  key: string;
  label: string;
  answer: boolean | null;
  note: string | null;
  updatedAt: string | null;
  canEdit: boolean;
}

export interface ProjectWorkflowIssue {
  id: string;
  sourceQuestion: string | null;
  description: string;
  area: string;
  ownerName: string | null;
  requiredLeadTimeDays: number | null;
  dueDate: string | null;
  criticality: ProjectWorkflowCriticality;
  status: ProjectWorkflowIssueStatus;
  overdue: boolean;
  updatedAt: string;
}

export interface ProjectWorkflowEvent {
  id: string;
  action: string;
  data: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
}

export interface ProjectWorkflowCommercialFact {
  id: string | null;
  key: string;
  label: string;
  allowNotApplicable: boolean;
  evidence: 'reference' | 'note';
  status: ProjectWorkflowCommercialFactStatus;
  source: ProjectWorkflowCommercialFactSource;
  evidenceDocumentId: string | null;
  reference: string | null;
  note: string | null;
  occurredOn: string | null;
  externalId: string | null;
  externalUrl: string | null;
  sourceVersion: string | null;
  sourceUpdatedAt: string | null;
  lastSyncedAt: string | null;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  readOnly: boolean;
}

export interface ProjectWorkflowCommercialReadiness {
  status: 'RELEASED' | 'NOT_RELEASED';
  resolvedCount: number;
  totalCount: number;
  blockers?: Array<{ key: string; label: string; reasons: string[] }>;
  pendingSignals?: Array<{ key: string; label: string; reasons: string[] }>;
  blockedOperations: Array<'PURCHASE' | 'HIRING' | 'MOBILIZATION'>;
}

export interface ProjectWorkflowTransitionOption {
  stage: ProjectWorkflowStage;
  allowed: boolean;
  issues: string[];
}

// Datas reais de cada etapa, reconstruídas no backend a partir do histórico de mudanças.
export type ProjectWorkflowStageTimeline = Partial<Record<ProjectWorkflowStage, { enteredAt: string; completedAt: string | null }>>;

export interface ProjectWorkflow {
  projectId: string;
  cycleNumber?: number;
  cycleStartedAt?: string | null;
  cycleHistory?: ProjectWorkflowCycle[];
  stage: ProjectWorkflowStage;
  /** Setado quando a gestão entrou no fluxo legado resumido: etapa de entrada, usada para tratar as etapas
   * anteriores como "não se aplica" em vez de pendência real. `null` em todo projeto do handover normal. */
  legacySummaryEntryStage: ProjectWorkflowStage | null;
  stageTimeline: ProjectWorkflowStageTimeline;
  leaderUserId: string;
  leader: { id: string; name: string; email: string | null; isActive: boolean };
  plannerUserId: string | null;
  planner: { id: string; name: string; email: string | null; isActive: boolean } | null;
  acceptedAt: string | null;
  commercialExpectedMobilizationDate: string | null;
  commercialExpectedStartDate: string | null;
  commercialExpectedDurationDays: number | null;
  commercialWhatsappGroupCreated: boolean | null;
  commercialWhatsappGroupUrl: string | null;
  commercialParticipantsIncluded: boolean | null;
  commercialClientContactName: string | null;
  commercialClientContactPhone: string | null;
  commercialClientContactEmail: string | null;
  commercialAssumptions: string | null;
  commercialSourceUpdatedAt: string | null;
  analysisClientContactMade: boolean | null;
  analysisClientContactName: string | null;
  analysisClientContactPhone: string | null;
  analysisClientContactDate: string | null;
  plannedExecutionStartDate: string | null;
  plannedExecutionEndDate: string | null;
  isCritical: boolean | null;
  /** `null` = ainda não respondido (segue o fluxo de campo). `true` = executado na Sede, sem mobilização em campo. */
  executedAtHeadquarters: boolean | null;
  /** Sugestão da modalidade da proposta comercial (Pop/Sede × In loco). */
  headquartersSuggestion?: boolean | null;
  preparationLeadTimeDays: number;
  preJob: {
    notApplicable: boolean;
    scheduledDate: string | null;
    completedDate: string | null;
    canEdit: boolean;
  };
  qsms: {
    verified: boolean | null;
    verificationNote: string | null;
    canEdit: boolean;
  };
  travel: {
    lodgingRequestedDate: string | null;
    lodgingConfirmedDate: string | null;
    teamTransportDefined: boolean | null;
    teamTransportMode: ProjectWorkflowTeamTransportMode | null;
    teamTransportVehicleType: string | null;
    teamTransportQuantity: number | null;
    teamTransportOverrides: Record<string, { mode: ProjectWorkflowTeamTransportMode; vehicleType: string | null }>;
    freightDefined: boolean | null;
    freightMode: ProjectWorkflowTransportMode | null;
    freightVehicleType: string | null;
    freightQuantity: number | null;
    freightDepartureDate: string | null;
    freightDepartureTime: string | null;
    lodgingRequired: boolean;
    freightRequired: boolean;
    canEditLodging: boolean;
    canEditLogistics: boolean;
  };
  teamPlanDefined: boolean | null;
  equipmentPlanDefined: boolean | null;
  supplyPlanDefined: boolean | null;
  closedAt: string | null;
  closedBy: { id: string; name: string } | null;
  plannedMobilizationDate: string | null;
  actualMobilizationDate: string | null;
  fieldCompletionDate: string | null;
  demobilizationDate: string | null;
  version: number;
  checklists: ProjectWorkflowChecklist[];
  criticalAnswers: ProjectWorkflowCriticalAnswer[];
  clientContactChecklist: ProjectWorkflowClientContactChecklistItem[];
  commercialFacts: ProjectWorkflowCommercialFact[];
  commercialReadiness: ProjectWorkflowCommercialReadiness;
  documentationCategories: ProjectWorkflowDocumentationCategory[];
  /** Documentos de cada colaborador exigidos pelo cliente (catálogo do Conecta). null = ainda não informado. */
  collaboratorDocumentRequirements: CollaboratorDocumentRequirement[] | null;
  teamPreparation: ProjectWorkflowTeamPreparation;
  preparationResources: ProjectWorkflowPreparationResources;
  clientReleases: ProjectWorkflowClientReleases;
  documentRequirements: Record<'HANDOVER' | 'MOBILIZATION' | 'CLOSEOUT', ProjectDocumentRequirementSummary>;
  documentationReadiness: ProjectWorkflowDocumentationReadiness;
  analysisReadiness: ProjectWorkflowClosureReadiness;
  resourcePlanning: ProjectWorkflowResourcePlanning;
  planningReadiness: ProjectWorkflowPlanningReadiness;
  preparationReadiness: ProjectWorkflowPreparationReadiness;
  demobilizationReadiness: ProjectWorkflowDemobilizationReadiness;
  postJobReadiness: ProjectWorkflowPostJobReadiness;
  postJob: ProjectWorkflowPostJob;
  closeoutReadiness: ProjectWorkflowCloseoutReadiness;
  closureReadiness: ProjectWorkflowClosureReadiness;
  closureGate: ProjectWorkflowClosureGate;
  measurement: ProjectWorkflowMeasurement;
  relatedPostJobs: RelatedProjectPostJob[];
  mobilizationGate: ProjectWorkflowMobilizationGate;
  mobilizationAuthorization: ProjectWorkflowMobilizationAuthorization;
  issues: ProjectWorkflowIssue[];
  events: ProjectWorkflowEvent[];
  milestones: ProjectWorkflowMilestones;
  permissions: ProjectWorkflowPermissions;
  handoverGate: { ready: boolean; issues: string[] };
  transitionOptions: ProjectWorkflowTransitionOption[];
}

export interface ProjectWorkflowSummary extends ProjectWorkflowProject {
  workflow: null | {
    projectId: string;
    stage: ProjectWorkflowStage;
    stageTimeline?: ProjectWorkflowStageTimeline;
    leader: { id: string; name: string; email: string | null; isActive: boolean };
    planner: { id: string; name: string; email: string | null; isActive: boolean } | null;
    acceptedAt: string | null;
    closedAt: string | null;
    closedBy: { id: string; name: string } | null;
    plannedMobilizationDate: string | null;
    plannedExecutionStartDate: string | null;
    executedAtHeadquarters: boolean | null;
    isCritical: boolean | null;
    preparationLeadTimeDays: number;
    fieldCompletionDate: string | null;
    demobilizationDate: string | null;
    version: number;
    milestones: ProjectWorkflowMilestones;
    issueCount: number;
    overdueIssueCount: number;
    weeklyReviewPendingCount: number;
    commercialReadiness: ProjectWorkflowCommercialReadiness;
    documentRequirements: Record<'HANDOVER' | 'MOBILIZATION' | 'CLOSEOUT', ProjectDocumentRequirementSummary>;
    documentationReadiness: ProjectWorkflowDocumentationReadiness;
    planningReadiness: ProjectWorkflowPlanningReadiness;
    preparationReadiness: ProjectWorkflowPreparationReadiness;
    demobilizationReadiness: ProjectWorkflowDemobilizationReadiness;
    postJobReadiness: ProjectWorkflowPostJobReadiness;
    postJob: ProjectWorkflowPostJob;
    closeoutReadiness: ProjectWorkflowCloseoutReadiness;
    closureReadiness: ProjectWorkflowClosureReadiness;
    closureGate: ProjectWorkflowClosureGate;
    measurement: ProjectWorkflowMeasurement;
    mobilizationGate: ProjectWorkflowMobilizationGate;
    mobilizationAuthorization: ProjectWorkflowMobilizationAuthorization;
  };
  permissions: ProjectWorkflowPermissions;
}

export interface ProjectWorkflowDetail {
  project: ProjectWorkflowProject;
  workflow: ProjectWorkflow | null;
  permissions: ProjectWorkflowPermissions;
}

export interface ProjectWorkflowCycle {
  id: string;
  number: number;
  reason: string;
  archivedAt: string;
  archivedByUserId: string | null;
  snapshot: { detail: ProjectWorkflowDetail; mission: import('./efetivoPlanning').PlanningMission };
}

export interface ProjectExecutionDeviation {
  id: string;
  number: string;
  registeredAt: string;
  eventDate: string;
  origin: string | null;
  nature: { id?: string; name: string; isActive?: boolean } | null;
  description: string | null;
  impact: ProjectExecutionImpact | null;
  definedAction: string | null;
  actionOwner: string | null;
  actionDeadline: string | null;
  status: ProjectExecutionDeviationStatus | null;
  recurrent?: boolean;
  occurrences12m?: number;
}

export interface ProjectExecutionReportSummary {
  id: string;
  reportType: string;
  sequenceNumber: number | null;
  status: 'PENDING' | 'APPROVED' | 'RETURNED' | 'SIGNED';
  reportDate: string | null;
  createdAt: string | null;
}

export type ProjectExecutionWeeklyCheckKey = 'PROGRESS' | 'SERVICE_FRONTS' | 'DIFFICULTIES' | 'DEVIATIONS_INCIDENTS' | 'REPORT_DELIVERY' | 'REPORT_SIGNATURES' | 'WEEKLY_TARGET';
export type ProjectExecutionWeeklyChecks = Record<ProjectExecutionWeeklyCheckKey, boolean>;

export interface ProjectExecutionWeeklyReviewWeek {
  weekStartDate: string;
  dueDate: string;
  checks: ProjectExecutionWeeklyChecks;
  checkedCount: number;
  note: string;
  completedAt: string | null;
  completedBy: { id: string; name: string } | null;
}

export interface ProjectExecutionWeeklyReview {
  active: boolean;
  pendingCount: number;
  pending: ProjectExecutionWeeklyReviewWeek[];
  recentCompleted: ProjectExecutionWeeklyReviewWeek[];
  nextDueDate: string | null;
  permissions: { canVerify: boolean };
}

export interface ProjectExecutionWeeklyReviewInput {
  weekStartDate: string;
  checks: ProjectExecutionWeeklyChecks;
  note: string | null;
}

export interface ProjectExecutionDashboard {
  schedule: {
    plannedProgressPct: number | null;
    actualProgressPct: number | null;
    progressMethod: string | null;
    elapsedDays: number | null;
    plannedDays: number | null;
    startDate: string | null;
    expectedEndDate: string | null;
    projectedEndDate: string | null;
  };
  rdo: {
    receivedCount: number;
    overdueCount: number;
    overdueDates: string[];
    recent: ProjectExecutionReportSummary[];
    pendingOrReturnedCount: number;
    releasedToClientCount: number;
    signedCount: number;
    withQuantitiesCount: number;
    withEvidenceCount: number;
    evidenceCount: number;
    lastReportDate: string | null;
  };
  reports: ProjectExecutionReportSummary[];
  signatures: {
    signedCount: number;
    pendingCount: number;
    signedReports: ProjectExecutionReportSummary[];
    pendingReports: ProjectExecutionReportSummary[];
  };
  scope: import('./acompanhamentoComercial').PlannedScope | null;
  progress: import('./acompanhamentoComercial').ProjectProgress | null;
  weeklyReview: ProjectExecutionWeeklyReview;
  technicalReports: Array<{
    reportType: ProjectExecutionReportType;
    label: string;
    source: 'SYSTEM' | 'MANUAL';
    issuedCount: number;
    expectedCount: number;
    approvedCount: number;
    signedCount: number;
    returnedCount: number;
    missingCount: number;
  }>;
  deviations: ProjectExecutionDeviation[];
  permissions: { canEdit: boolean };
}

export interface ProjectCloseoutDashboard {
  documentation: {
    rdo: ProjectExecutionDashboard['rdo'] & { clientAcceptedCount: number };
    technicalReports: Array<ProjectExecutionDashboard['technicalReports'][number] & { clientAcceptedCount: number }>;
    totalTechnicalIssued: number;
    totalTechnicalExpected: number;
    totalClientAccepted: number;
  };
  financial: {
    originalContractAmount: number | null;
    additionalContractAmount: number | null;
    contractAmount: number | null;
    invoicedAmount: number | null;
    invoiceCount: number;
  };
  measurement: Pick<ProjectWorkflowMeasurement, 'quantitiesSummary' | 'additionalServicesNote' | 'evidenceNote' | 'executedAmount' | 'measuredAmount' | 'approvedAmount' | 'preparedAt' | 'sentAt' | 'approvedAt' | 'updatedAt' | 'updatedBy'> & {
    unmeasuredAmount: number | null;
    pendingApprovalAmount: number | null;
  };
  permissions: { canEdit: boolean };
}

export interface ProjectExecutionReportTargetInput {
  reportType: ProjectExecutionReportType;
  expectedCount: number;
  completedCount?: number;
}

export interface ProjectExecutionDeviationInput {
  category: ProjectExecutionDeviationCategory;
  description: string;
  ownerName: string;
  dueDate: string;
  impact: ProjectExecutionImpact;
  action: string;
  status: ProjectExecutionDeviationStatus;
}

export type ProjectWorkflowPatch = { correctionStage?: ProjectWorkflowStage | null } & (
  | { action: 'remobilize'; version: number; reason: string; plannedMobilizationDate: string; plannedExecutionStartDate: string; plannedExecutionEndDate: string }
  | { action: 'report_recipients'; version: number; clientEmailPrimary: string; clientSignerFirstName: string; clientSignerLastName: string; clientEmailCc: string[]; clientSigners: ClientSigner[] }
  | { action: 'settings'; version: number; leaderUserId?: string; plannerUserId?: string; plannedMobilizationDate?: string | null }
  | { action: 'checklist'; version: number; key: string; status: ProjectWorkflowChecklistStatus; note?: string | null }
  | { action: 'team_member_check'; version: number; collaboratorId: string; key: ProjectWorkflowTeamMemberCheckKey; status: 'PENDING' | 'DONE' }
  | { action: 'preparation_item_check'; version: number; itemType: ProjectWorkflowPreparationItemType; itemId: string; key: ProjectWorkflowPreparationItemCheckKey; status: 'PENDING' | 'DONE' }
  | { action: 'client_attendance'; version: number; attendanceDate: string }
  | { action: 'client_release'; version: number; key: ProjectWorkflowClientReleaseKey; requested: boolean; requestedAt: string | null; requestedTo?: string | null; completed: boolean; completedAt: string | null; notificationEmail?: string; makeDefaultEmail?: boolean }
  | { action: 'pre_job'; version: number; notApplicable?: boolean; scheduledDate?: string | null; completedDate?: string | null }
  | { action: 'qsms'; version: number; verified?: boolean | null; verificationNote?: string | null }
  | { action: 'travel'; version: number; lodgingRequestedDate?: string | null; lodgingConfirmedDate?: string | null; teamTransportDefined?: boolean | null; teamTransportMode?: ProjectWorkflowTeamTransportMode | null; teamTransportVehicleType?: string | null; teamTransportQuantity?: number | null; teamTransportMember?: { collaboratorId: string; mode: ProjectWorkflowTeamTransportMode | null; vehicleType: string | null }; teamTransportApplyAll?: true; freightDefined?: boolean | null; freightMode?: ProjectWorkflowTransportMode | null; freightVehicleType?: string | null; freightQuantity?: number | null; freightDepartureDate?: string | null; freightDepartureTime?: string | null }
  | { action: 'critical'; version: number; key: string; answer: boolean }
  | { action: 'client_contact_check'; version: number; key: string; answer: boolean; note?: string | null }
  | { action: 'analysis_schedule'; version: number; plannedExecutionStartDate: string | null; plannedExecutionEndDate: string | null }
  | { action: 'commercial_dates'; version: number; expectedMobilizationDate?: string | null; expectedStartDate?: string | null }
  | { action: 'commercial_schedule_confirm'; version: number; field: 'MOBILIZATION' | 'START'; date?: string | null }
  | { action: 'analysis_contact'; version: number; made: boolean; contactName?: string | null; contactPhone?: string | null; contactDate?: string | null }
  | { action: 'analysis_criticality'; version: number; isCritical: boolean; preparationLeadTimeDays?: number }
  | { action: 'analysis_location'; version: number; executedAtHeadquarters: boolean }
  | { action: 'team_plan'; version: number; defined: boolean; demands: Array<{ jobRoleId: string; requiredCount: number }> }
  | { action: 'equipment_plan'; version: number; defined: boolean; selections: Array<{ categoryId: string; equipmentIds: string[]; exceptions: Array<{ equipmentId: string; reason: string }> }> }
  | { action: 'supply_plan'; version: number; defined: boolean; items: Array<{ id: string; stockItemId: string | null; type: ProjectWorkflowSupplyType; name: string; unitLabel: string; requiredQuantity: number; requestedAt: string | null; purchasedAt: string | null; reservationExceptionReason?: string | null }> }
  | { action: 'logistics_plan'; version: number; vehicleRequired: boolean | null; vehicleQuantity: number | null; vehicleType: 'CARRO' | 'CAMINHAO' | null; freightRequired: boolean | null; lodgingRequired: boolean | null; lodgingPeopleCount: number | null; lodgingExpectedDate: string | null; lodgingRequested: boolean | null; lodgingRequestedAt: string | null; lodgingCompletedAt: string | null }
  | { action: 'documentation_category'; version: number; type: ProjectWorkflowDocumentationType; required: boolean }
  | { action: 'documentation_requirement_create'; version: number; type: ProjectWorkflowDocumentationType; name: string }
  | { action: 'documentation_requirement_update'; version: number; requirementId: string; name?: string; status?: ProjectWorkflowDocumentationStatus; requestedAt?: string | null; confirmedAt?: string | null }
  | { action: 'documentation_requirement_archive'; version: number; requirementId: string; archived: boolean }
  | { action: 'collaborator_documents'; version: number; items: CollaboratorDocumentRequirement[] }
  | { action: 'issue'; version: number; issueId: string; description: string; ownerName: string | null; requiredLeadTimeDays: number | null; dueDate: string | null; criticality: ProjectWorkflowCriticality; status: ProjectWorkflowIssueStatus }
  | { action: 'accept'; version: number }
  | { action: 'stage'; version: number; stage: ProjectWorkflowStage; startDate?: string; operatorId?: string; reportRecipients?: ProjectReportRecipients; reason?: string }
  | { action: 'mobilization'; version: number; mobilizationDate: string }
  | { action: 'demobilization'; version: number; mobilizationDate?: string | null; fieldCompletionDate?: string | null; returnDate?: string | null }
  | { action: 'post_job'; version: number; meetingDate?: string | null; fieldLeaderFeedback?: string | null; teamFeedback?: string | null; problemsFound?: string | null; solutionsAdopted?: string | null; improvementOpportunities?: string | null; lessonsLearned?: string | null; equipmentFeedback?: string | null; planningFeedback?: string | null }
  | { action: 'measurement'; version: number; quantitiesSummary?: string | null; additionalServicesNote?: string | null; evidenceNote?: string | null; executedAmount?: number | null; measuredAmount?: number | null; approvedAmount?: number | null; preparedAt?: string | null; sentAt?: string | null; approvedAt?: string | null }
);

const base = '/efetivo/project-workflow';

export async function listProjectWorkflows(search = '', page = 1) {
  return (await apiClient.get<{ items: ProjectWorkflowSummary[]; total: number; page: number; pageSize: number }>(base, {
    params: { ...(search ? { search } : {}), page }
  })).data;
}

export async function listProjectWorkflowLeaders() {
  return (await apiClient.get<Array<{ id: string; name: string; email: string | null }>>(`${base}/leaders`)).data;
}

export async function getProjectWorkflow(projectId: string) {
  return (await apiClient.get<ProjectWorkflowDetail>(`${base}/${encodeURIComponent(projectId)}`)).data;
}

export async function getEfetivoProjectRomaneios(projectId: string): Promise<ProjectRomaneiosResponse> {
  return (await apiClient.get<ProjectRomaneiosResponse>(`${base}/${encodeURIComponent(projectId)}/romaneios`)).data;
}

export async function startProjectWorkflow(projectId: string, input: { leaderUserId: string; plannerUserId: string; plannedMobilizationDate?: string }) {
  return (await apiClient.post<ProjectWorkflowDetail>(`${base}/${encodeURIComponent(projectId)}`, input)).data;
}

// Fluxo legado resumido: só serve para projetos "Fluxo legado" (missão oficial já existente, sem gestão
// iniciada) que entram direto numa etapa de campo, pulando handover/análise/planejamento/preparação.
export type ProjectWorkflowLegacySummaryStage = 'MOBILIZATION' | 'EXECUTION' | 'DEMOBILIZATION' | 'POST_JOB' | 'FINAL_MEASUREMENT' | 'FINISHED';

export interface ProjectWorkflowLegacySummaryEquipmentCategory {
  id: string;
  name: string;
  equipment: Array<{ id: string; code: string; name: string }>;
}

export interface ProjectWorkflowLegacySummaryEquipmentCatalog {
  categories: ProjectWorkflowLegacySummaryEquipmentCategory[];
  /** Equipamentos que, pelo histórico de romaneios do projeto, ainda estão em campo hoje — vêm pré-marcados. */
  currentEquipmentIds: string[];
}

export interface ProjectWorkflowLegacySummaryInput {
  stage: ProjectWorkflowLegacySummaryStage;
  leaderUserId: string;
  plannerUserId: string;
  startDate: string;
  endDate?: string | null;
  demobilizationDate?: string | null;
  equipmentSelections: Array<{ categoryId: string; equipmentIds: string[] }>;
}

export interface ProjectWorkflowLegacySummaryConversionInput {
  version: number;
  stage: ProjectWorkflowLegacySummaryStage;
  reason: string;
}

export async function listProjectWorkflowLegacySummaryEquipment(projectId: string) {
  return (await apiClient.get<ProjectWorkflowLegacySummaryEquipmentCatalog>(`${base}/${encodeURIComponent(projectId)}/legacy-summary/equipment`)).data;
}

export async function startLegacyProjectWorkflowSummary(projectId: string, input: ProjectWorkflowLegacySummaryInput) {
  return (await apiClient.post<ProjectWorkflowDetail>(`${base}/${encodeURIComponent(projectId)}/legacy-summary`, input)).data;
}

export async function convertProjectWorkflowToLegacySummary(projectId: string, input: ProjectWorkflowLegacySummaryConversionInput) {
  return (await apiClient.post<ProjectWorkflowDetail>(`${base}/${encodeURIComponent(projectId)}/legacy-summary/convert`, input)).data;
}

export async function updateProjectWorkflow(projectId: string, input: ProjectWorkflowPatch) {
  return (await apiClient.patch<ProjectWorkflowDetail>(`${base}/${encodeURIComponent(projectId)}`, input)).data;
}

export async function getProjectExecutionDashboard(projectId: string) {
  return (await apiClient.get<ProjectExecutionDashboard>(`${base}/${encodeURIComponent(projectId)}/execution`)).data;
}

export async function saveProjectExecutionWeeklyReview(projectId: string, input: ProjectExecutionWeeklyReviewInput) {
  return (await apiClient.put<ProjectExecutionDashboard>(`${base}/${encodeURIComponent(projectId)}/execution/weekly-review`, input)).data;
}

export async function getProjectCloseoutDashboard(projectId: string) {
  return (await apiClient.get<ProjectCloseoutDashboard>(`${base}/${encodeURIComponent(projectId)}/closeout`)).data;
}

export async function updateProjectExecutionReportTargets(projectId: string, targets: ProjectExecutionReportTargetInput[]) {
  return (await apiClient.put<ProjectExecutionDashboard>(`${base}/${encodeURIComponent(projectId)}/execution/report-targets`, { targets })).data;
}

export async function createProjectExecutionDeviation(projectId: string, input: ProjectExecutionDeviationInput) {
  return (await apiClient.post<ProjectExecutionDeviation>(`${base}/${encodeURIComponent(projectId)}/execution/deviations`, input)).data;
}

export async function updateProjectExecutionDeviationStatus(projectId: string, deviationId: string, status: ProjectExecutionDeviationStatus) {
  return (await apiClient.patch<ProjectExecutionDeviation>(`${base}/${encodeURIComponent(projectId)}/execution/deviations/${encodeURIComponent(deviationId)}`, { status })).data;
}

export function projectWorkflowErrorIssues(error: unknown) {
  const issues = (error as ApiClientError)?.issues as unknown[] | undefined;
  return (issues || []).map(issue => typeof issue === 'string' ? issue : String((issue as { message?: unknown })?.message || '')).filter(Boolean);
}
