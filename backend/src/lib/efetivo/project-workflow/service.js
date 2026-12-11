import { normalizeCollaboratorSkillLevels } from '../../../../../shared/modules/collaborator-skills.js';
import { normalizeCollaboratorDocumentRequirements } from '../../../../../shared/modules/collaborator-documents.js';
import { jobRoleVisibilityWhere } from '../../collaborators/workforce-policy.js';
import {
  PROJECT_WORKFLOW_CHECKLISTS,
  PROJECT_WORKFLOW_CLIENT_CONTACT_CHECKLIST,
  PROJECT_WORKFLOW_CLIENT_RELEASES,
  PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE,
  PROJECT_WORKFLOW_STAGES,
  PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS,
  PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS,
  PROJECT_WORKFLOW_CRITICAL_QUESTIONS,
  PROJECT_WORKFLOW_HEADQUARTERS_EDITABLE_STAGES,
  PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_CLIENT_RELEASES,
  PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_CRITICAL_QUESTIONS,
  PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_TEAM_CHECKS,
  PROJECT_WORKFLOW_TRANSPORT_MODES,
  PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES,
  PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES,
  isHeadquartersWorkflow,
  projectWorkflowMilestones,
  projectWorkflowReferenceDate,
  projectWorkflowVisibleStages
} from '../../../../../shared/schemas/project-workflow.js';
import { canEditEfetivoChecklistArea } from '../access.js';
import { allocationPeriods } from '../planning/allocation-period.js';
import { assignMissionReportTeam, canOperateReports, reportOperatorUserSelect, validateMissionReportOperator } from '../report-team.js';
import { hasModuleRole } from '../../module-roles.js';
import { ensureCommercialProposalSync } from '../../projects/commercial-proposal-sync-state.js';
import { efetivoWorkflowProjectWhere as eligibleProjectWhere } from '../project-visibility.js';
import { synchronizeProjectReportArchive } from '../project-report-archive.js';
import { conflictError, notFound, planningError } from '../planning/errors.js';
import { confirmOfficialMissionMobilization } from '../planning/cycles.js';
import { resolvePlanningDatabase, runPlanningTransaction } from '../planning/plan-context.js';
import {
  synchronizeOfficialMissionDemobilization,
  synchronizeOfficialMissionStage
} from '../planning/mission-stage-sync.js';
import {
  activeProjectWorkflowIssues,
  allowedProjectWorkflowTransition,
  commercialScheduleConfirmationStatus,
  handoverGateIssues,
  normalizeProjectWorkflowCommercialFacts,
  normalizeProjectWorkflowDocumentation,
  projectWorkflowAnalysisReadiness,
  projectWorkflowCommercialReadiness,
  projectWorkflowCloseoutReadiness,
  projectWorkflowClosureGate,
  projectWorkflowClosureReadiness,
  projectWorkflowDemobilizationReadiness,
  projectWorkflowDocumentationReadiness,
  projectWorkflowMobilizationAuthorization,
  projectWorkflowMobilizationGate,
  projectWorkflowPlanningReadiness,
  projectWorkflowPostJobReadiness,
  projectWorkflowPreparationReadiness,
  projectWorkflowStageTimeline,
  projectWorkflowTransitionIssues,
  PROJECT_WORKFLOW_STAGE_EVENT_ACTIONS
} from './rules.js';
import { synchronizePostJobQualityRecord } from './post-job-quality.js';
import { applyRemobilization, REMOBILIZATION_STAGES } from './remobilization.js';
import { projectDocumentReadiness, projectDocumentRequirements } from './documents.js';
import { notifyProjectWorkflowClientRegistrationRequested, notifyProjectWorkflowResourceConflicts } from './email-alerts.js';
import { enqueueProjectWorkflowStageNotifications } from './stage-notifications.js';
import { legacyMissionKanbanStage } from '../../../../../shared/schemas/project-workflow-stage-notifications.js';
import { getNotificationEmailSetting, setNotificationEmailSetting } from '../notification-email-settings.js';
import { detectResourceConflicts, syncResourceConflictIssues } from './resource-conflicts.js';
import { reconcileProjectReportRecipients, saveProjectReportRecipients } from '../../projects/report-recipients.js';
import { buildProjectExecutionWeeklyReview, reviewStartDate } from './weekly-review.js';
import {
  currentRomaneioEquipmentForProject,
  emptyProjectWorkflowResourcePlanning,
  loadProjectWorkflowResourcePlanning
} from './resource-planning.js';

const PAGE_SIZE = 100;
const SAO_PAULO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const PROJECT_FIELDS = {
  id: true,
  code: true,
  name: true,
  clientName: true,
  clientEmailPrimary: true,
  clientEmailCc: true,
  clientSigners: true,
  clientSignerFirstName: true,
  clientSignerLastName: true,
  commercialProposalSync: true,
  contractCode: true,
  isActive: true,
  deletedAt: true,
  managerOnly: true,
  distributionSettings: true,
  location: true,
  startDate: true,
  operatorId: true,
  defaultReportResponsibleUser: { select: { id: true, name: true } },
  mobilizationDate: true,
  demobilizationDate: true
};
const POST_JOB_INCLUDE = {
  qualityRecord: { select: { id: true, number: true, deletedAt: true } },
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } }
};
const MEASUREMENT_INCLUDE = {
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } }
};
const PROJECT_GATE_DOCUMENT_SELECT = {
  id: true,
  projectId: true,
  type: true,
  title: true,
  requirementStage: true,
  acceptanceMode: true,
  archivedAt: true,
  currentVersion: {
    select: {
      id: true,
      documentId: true,
      contentKind: true,
      storagePath: true,
      externalUrl: true,
      acceptanceStatus: true,
      signatureDocument: {
        select: { status: true, finalStoragePath: true, deletedAt: true }
      }
    }
  }
};
const OPERATIONAL_MISSION_QUERY = {
  where: { deletedAt: null, scheduleStatus: { not: 'CANCELLED' }, plan: { kind: 'OFFICIAL', status: 'ACTIVE' } },
  orderBy: { updatedAt: 'desc' },
  take: 1,
  select: {
    id: true,
    stage: true,
    scheduleStatus: true,
    version: true,
    kanbanOrder: true,
    mobilizationDate: true,
    executionStartDate: true,
    executionEndDate: true,
    returnDate: true,
    headquartersResponsibleName: true,
    headquartersResponsibleRole: true,
    headquartersResponsibleCollaboratorId: true,
    cycles: { select: { id: true, isDefault: true, workflowCycleNumber: true, mobilizationDate: true, demobilizationDate: true } },
    allocations: {
      where: { deletedAt: null },
      select: {
        id: true,
        collaboratorId: true,
        inheritedFromCycleNumber: true,
        jobRoleId: true,
        mobilizationDate: true,
        demobilizationDate: true,
        cycles: { select: { id: true, workflowCycleNumber: true, mobilizationDate: true, demobilizationDate: true } },
        collaborator: {
          select: {
            id: true,
            name: true,
            isActive: true,
            skillLevels: true,
            user: { select: reportOperatorUserSelect },
            jobRole: { select: { id: true, name: true } }
          }
        },
        jobRole: { select: { id: true, name: true } }
      }
    }
  }
};
const WORKFLOW_INCLUDE = {
  project: { select: { clientEmailPrimary: true, clientEmailCc: true, clientSigners: true, clientSignerFirstName: true, clientSignerLastName: true } },
  leader: { select: { id: true, name: true, email: true, isActive: true } },
  planner: { select: { id: true, name: true, email: true, isActive: true } },
  closedBy: { select: { id: true, name: true } },
  weeklyExecutionReviews: true,
  checklists: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: { key: 'asc' } },
  teamMemberChecks: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: [{ collaboratorId: 'asc' }, { key: 'asc' }] },
  preparationItemChecks: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: [{ itemType: 'asc' }, { itemId: 'asc' }, { key: 'asc' }] },
  clientReleases: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: { key: 'asc' } },
  criticalAnswers: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: { key: 'asc' } },
  commercialFacts: { include: { updatedBy: { select: { id: true, name: true } } }, orderBy: { key: 'asc' } },
  documentationCategories: {
    include: {
      updatedBy: { select: { id: true, name: true } },
      requirements: {
        include: {
          createdBy: { select: { id: true, name: true } },
          updatedBy: { select: { id: true, name: true } },
          history: { include: { actor: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } }
        },
        orderBy: { createdAt: 'asc' }
      }
    },
    orderBy: { type: 'asc' }
  },
  teamDemands: {
    include: { jobRole: { select: { id: true, name: true, calendarColor: true } } },
    orderBy: { jobRole: { order: 'asc' } }
  },
  equipmentCategoryPlans: {
    include: { category: { select: { id: true, name: true, order: true } } },
    orderBy: { category: { order: 'asc' } }
  },
  issues: { orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }] },
  events: {
    include: { actor: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50
  },
  postJob: { include: POST_JOB_INCLUDE },
  measurement: { include: MEASUREMENT_INCLUDE }
};

// O resumo da integração precisa dos gates, mas não dos catálogos de disponibilidade,
// eventos, autores ou pós-jobs de outros projetos carregados pela tela de detalhe.
const STATUS_WORKFLOW_INCLUDE = {
  project: { select: { clientEmailPrimary: true, clientEmailCc: true, clientSigners: true, clientSignerFirstName: true, clientSignerLastName: true } },
  checklists: { select: { key: true, status: true } },
  teamMemberChecks: { select: { collaboratorId: true, key: true, status: true } },
  preparationItemChecks: { select: { itemType: true, itemId: true, key: true, status: true } },
  criticalAnswers: { select: { key: true, answer: true } },
  clientReleases: { select: { key: true, attendanceDate: true, attendanceConfirmedAt: true, requested: true, requestedAt: true, completed: true, completedAt: true } },
  commercialFacts: { select: { key: true, status: true, occurredOn: true, note: true, reference: true, evidenceDocumentId: true } },
  documentationCategories: {
    select: { type: true, required: true, requirements: { select: { id: true, name: true, status: true, requestedAt: true, confirmedAt: true, archivedAt: true } } }
  },
  equipmentCategoryPlans: {
    select: { categoryId: true, equipmentIds: true,
      category: { select: { id: true, name: true, isActive: true, equipment: { where: { isActive: true }, select: { id: true } } } } }
  },
  issues: { select: { id: true, sourceQuestion: true, status: true, criticality: true } },
  postJob: { select: { meetingDate: true } },
  measurement: { select: { approvedAt: true, approvedAmount: true } }
};

const POST_JOB_FIELDS = [
  'fieldLeaderFeedback',
  'teamFeedback',
  'problemsFound',
  'solutionsAdopted',
  'improvementOpportunities',
  'lessonsLearned',
  'equipmentFeedback',
  'planningFeedback'
];
const MEASUREMENT_TEXT_FIELDS = ['quantitiesSummary', 'additionalServicesNote', 'evidenceNote'];
const MEASUREMENT_AMOUNT_FIELDS = ['executedAmount', 'measuredAmount', 'approvedAmount'];
const MEASUREMENT_DATE_FIELDS = ['preparedAt', 'sentAt', 'approvedAt'];

function utcDate(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateKey(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10) || null;
}

function todayKey(now = new Date()) {
  return SAO_PAULO_DATE_FORMATTER.format(now);
}

function projectServiceTypes(project) {
  const values = (project?.plannedServices || []).map(item => String(item.serviceType || '').trim()).filter(Boolean);
  if (!values.length && project?.name) values.push(String(project.name).trim());
  return [...new Set(values)];
}

function publicPostJob(postJob, serviceTypes = []) {
  return {
    meetingDate: dateKey(postJob?.meetingDate),
    fieldLeaderFeedback: postJob?.fieldLeaderFeedback || null,
    teamFeedback: postJob?.teamFeedback || null,
    problemsFound: postJob?.problemsFound || null,
    solutionsAdopted: postJob?.solutionsAdopted || null,
    improvementOpportunities: postJob?.improvementOpportunities || null,
    lessonsLearned: postJob?.lessonsLearned || null,
    equipmentFeedback: postJob?.equipmentFeedback || null,
    planningFeedback: postJob?.planningFeedback || null,
    serviceTypes: postJob?.serviceTypes?.length ? postJob.serviceTypes : serviceTypes,
    qualityRecord: postJob?.qualityRecord && !postJob.qualityRecord.deletedAt
      ? { id: postJob.qualityRecord.id, number: postJob.qualityRecord.number }
      : null,
    createdAt: postJob?.createdAt || null,
    updatedAt: postJob?.updatedAt || null,
    createdBy: postJob?.createdBy || null,
    updatedBy: postJob?.updatedBy || null
  };
}

function decimalNumber(value) {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function publicMeasurement(measurement) {
  return {
    quantitiesSummary: measurement?.quantitiesSummary || null,
    additionalServicesNote: measurement?.additionalServicesNote || null,
    evidenceNote: measurement?.evidenceNote || null,
    executedAmount: decimalNumber(measurement?.executedAmount),
    measuredAmount: decimalNumber(measurement?.measuredAmount),
    approvedAmount: decimalNumber(measurement?.approvedAmount),
    preparedAt: dateKey(measurement?.preparedAt),
    sentAt: dateKey(measurement?.sentAt),
    approvedAt: dateKey(measurement?.approvedAt),
    createdAt: measurement?.createdAt || null,
    updatedAt: measurement?.updatedAt || null,
    createdBy: measurement?.createdBy || null,
    updatedBy: measurement?.updatedBy || null
  };
}

function operationalMissionSummary(project) {
  const mission = project?.efetivoMissionPlans?.[0];
  if (!mission) return null;
  return {
    id: mission.id,
    stage: mission.stage,
    scheduleStatus: mission.scheduleStatus,
    version: mission.version,
    kanbanOrder: mission.kanbanOrder,
    mobilizationDate: dateKey(mission.mobilizationDate),
    executionStartDate: dateKey(mission.executionStartDate),
    executionEndDate: dateKey(mission.executionEndDate),
    returnDate: dateKey(mission.returnDate),
    headquartersResponsibleName: mission.headquartersResponsibleName,
    headquartersResponsibleRole: mission.headquartersResponsibleRole,
    headquartersResponsibleCollaboratorId: mission.headquartersResponsibleCollaboratorId,
    participantCount: mission.allocations?.length || 0,
    allocations: (mission.allocations || []).map(allocation => ({
      id: allocation.id,
      collaboratorId: allocation.collaboratorId,
      jobRoleId: allocation.jobRoleId,
      periods: mission.mobilizationDate && mission.executionEndDate
        ? allocationPeriods(allocation, mission).map(({ startDate, endDate }) => ({ startDate, endDate })) : [],
      collaborator: allocation.collaborator ? {
        id: allocation.collaborator.id,
        name: allocation.collaborator.name,
        isActive: allocation.collaborator.isActive,
        canOperateReports: canOperateReports(allocation.collaborator),
        role: allocation.collaborator.jobRole?.name || allocation.jobRole?.name || '',
        skillLevels: normalizeCollaboratorSkillLevels(allocation.collaborator.skillLevels)
      } : null,
      jobRole: allocation.jobRole
    }))
  };
}

function contextIsManager(context) {
  return context.isManager === true || context.user?.accountType === 'ADMIN' || hasModuleRole(context.user, 'efetivo:manager');
}

function contextIsOperational(context) {
  return contextIsManager(context)
    || hasModuleRole(context.user, ['efetivo:manager', 'efetivo:viewer']);
}

export function canEditWorkflow(workflow, context) {
  return contextIsManager(context) || Boolean(
    contextIsOperational(context)
    && context.actorUserId
    && [workflow?.leaderUserId, workflow?.plannerUserId].includes(context.actorUserId)
  );
}

function validateCorrectionStage(workflow, payload, context) {
  if (!payload.correctionStage) return null;
  if (payload.action === 'stage' || payload.action === 'accept' || payload.action === 'remobilize') {
    throw planningError('A correção não pode alterar a etapa do Kanban.', { statusCode: 400, code: 'PROJECT_WORKFLOW_CORRECTION_ACTION_FORBIDDEN' });
  }
  if (workflow.stage === 'FINISHED' || !canEditWorkflow(workflow, context)) {
    throw planningError('Somente projetos ativos podem receber correções pelo Líder ou Gestor de Contrato.', { statusCode: 403, code: 'PROJECT_WORKFLOW_CORRECTION_FORBIDDEN' });
  }
  const currentIndex = PROJECT_WORKFLOW_STAGES.indexOf(workflow.stage);
  const correctionIndex = PROJECT_WORKFLOW_STAGES.indexOf(payload.correctionStage);
  if (correctionIndex < 0 || correctionIndex >= currentIndex) {
    throw planningError('A correção deve apontar para uma etapa já concluída.', { statusCode: 409, code: 'PROJECT_WORKFLOW_CORRECTION_STAGE_INVALID' });
  }
  return payload.correctionStage;
}

// Líder, gestor e Gestor de Contrato podem corrigir etapas já concluídas ("Fazer correção"). As validações de
// escrita usam a etapa corrigida; estes helpers só evitam que os controles cheguem ao front como somente leitura.
function canCorrectStage(workflow, stage, context) {
  const stageIndex = PROJECT_WORKFLOW_STAGES.indexOf(stage);
  return Boolean(
    workflow
    && workflow.stage !== 'FINISHED'
    && stageIndex >= 0
    && stageIndex < PROJECT_WORKFLOW_STAGES.indexOf(workflow.stage)
    && canEditWorkflow(workflow, context)
  );
}

function checklistIsAvailable(workflow, definition) {
  if (definition?.stage == null || definition.stage === workflow?.stage) return true;
  // Sem "Pronto para mobilizar": o checklist da Preparação continua editável enquanto o projeto avança pela Mobilização.
  return definition?.stage === 'PREPARATION' && workflow?.stage === 'MOBILIZATION';
}

function canEditChecklist(workflow, definition, context) {
  if (!workflow || !definition || !checklistIsAvailable(workflow, definition)) return false;
  return canEditWorkflow(workflow, context)
    || canEditEfetivoChecklistArea(context.user, definition.areaRoles);
}

function canEditChecklistOrCorrect(workflow, definition, context) {
  return canEditChecklist(workflow, definition, context) || canCorrectStage(workflow, definition?.stage, context);
}

function preparationIsAvailable(workflow) {
  return ['PREPARATION', 'MOBILIZATION'].includes(workflow?.stage);
}

function canEditPreparationAreaOrCorrect(workflow, areaRoles, context) {
  return canEditPreparationArea(workflow, areaRoles, context) || canCorrectStage(workflow, 'PREPARATION', context);
}

function canEditPreparationArea(workflow, areaRoles, context) {
  return preparationIsAvailable(workflow) && (
    canEditWorkflow(workflow, context)
    || canEditEfetivoChecklistArea(context.user, areaRoles)
  );
}

// O cadastro no cliente é solicitado ainda na Análise inicial (não na Preparação), por isso não usa o gate de
// etapa do `canEditPreparationArea` — só a permissão por área.
function canEditAreaAnyStage(workflow, areaRoles, context) {
  return canEditWorkflow(workflow, context) || canEditEfetivoChecklistArea(context.user, areaRoles);
}

function assertCustomerRegistrationEditable(workflow, context) {
  if (!canEditAreaAnyStage(workflow, PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.areaRoles, context)) {
    throw planningError('A alteração é restrita ao Líder, gestor ou área responsável.', {
      statusCode: 403,
      code: 'PROJECT_WORKFLOW_CLIENT_RELEASE_EDIT_FORBIDDEN'
    });
  }
}

function publicTeamPreparation(workflow, mission, context) {
  const recordByKey = new Map((workflow?.teamMemberChecks || []).map(item => [`${item.collaboratorId}:${item.key}`, item]));
  const hiddenTeamChecks = isHeadquartersWorkflow(workflow) ? PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_TEAM_CHECKS : [];
  const members = (mission?.allocations || []).map(allocation => ({
    allocationId: allocation.id,
    collaboratorId: allocation.collaboratorId,
    name: allocation.collaborator?.name || 'Colaborador',
    role: allocation.jobRole?.name || allocation.collaborator?.role || 'Função não informada',
    skillLevels: normalizeCollaboratorSkillLevels(allocation.collaborator?.skillLevels),
    periods: allocation.periods || [],
    checks: PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS.filter(definition => !hiddenTeamChecks.includes(definition.key)).map(definition => {
      const record = recordByKey.get(`${allocation.collaboratorId}:${definition.key}`);
      return {
        key: definition.key,
        label: definition.label,
        status: record?.status || 'PENDING',
        source: record?.source || 'MANUAL',
        sourceRecordId: record?.sourceRecordId || null,
        sourceUpdatedAt: record?.sourceUpdatedAt || null,
        updatedAt: record?.updatedAt || null,
        updatedBy: record?.updatedBy || null,
        canEdit: canEditPreparationAreaOrCorrect(workflow, definition.areaRoles, context) && record?.source !== 'EXTERNAL'
      };
    })
  }));
  return { defined: members.length > 0, members };
}

function publicPreparationResources(workflow, resourcePlanning, context) {
  const records = new Map((workflow?.preparationItemChecks || []).map(item => [
    `${item.itemType}:${item.itemId}:${item.key}`,
    item
  ]));
  const checksFor = (itemType, itemId) => PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS[itemType].map(definition => {
    const record = records.get(`${itemType}:${itemId}:${definition.key}`);
    return {
      key: definition.key,
      label: definition.label,
      status: record?.status || 'PENDING',
      updatedAt: record?.updatedAt || null,
      updatedBy: record?.updatedBy || null,
      canEdit: canEditPreparationAreaOrCorrect(workflow, definition.areaRoles, context)
    };
  });
  const detailedEquipment = (resourcePlanning?.equipment?.categories || []).flatMap(category => (
    category.equipment.map(item => ({
      ...item,
      categoryId: category.id,
      categoryName: category.name,
      checks: checksFor('EQUIPMENT', item.id)
    }))
  ));
  const detailedEquipmentIds = new Set(detailedEquipment.map(item => item.id));
  const equipment = [
    ...detailedEquipment,
    ...(workflow?.equipmentCategoryPlans || []).flatMap(plan => {
      const storedIds = Array.isArray(plan.equipmentIds) ? plan.equipmentIds : [];
      const equipmentIds = storedIds.length
        ? storedIds
        : (plan.category?.equipment || []).map(item => item.id);
      const exceptionReasons = plan.exceptionReasons && typeof plan.exceptionReasons === 'object' && !Array.isArray(plan.exceptionReasons)
        ? plan.exceptionReasons
        : {};
      return equipmentIds.filter(id => !detailedEquipmentIds.has(id)).map(id => ({
        id,
        code: null,
        name: 'Equipamento reservado',
        categoryId: plan.categoryId,
        categoryName: plan.category?.name || 'Categoria não informada',
        availabilityStatus: null,
        availableAtMobilization: null,
        assignments: [],
        reservationConflicts: [],
        reservationExceptionReason: exceptionReasons[id] || null,
        calibration: null,
        maintenance: null,
        checks: checksFor('EQUIPMENT', id)
      }));
    })
  ];
  const materials = (resourcePlanning?.supplies?.items || []).map(item => ({
    ...item,
    availableInStock: Boolean(item.stockItemId && item.availableQuantity >= item.requiredQuantity),
    checks: checksFor('MATERIAL', item.id)
  }));
  return {
    equipment: { defined: equipment.length > 0, items: equipment },
    materials: { defined: materials.length > 0, items: materials }
  };
}

function publicClientReleases(workflow, context) {
  const recordByKey = new Map((workflow?.clientReleases || []).map(item => [item.key, item]));
  const attendance = recordByKey.get('ATTENDANCE_CONFIRMATION');
  const hiddenClientReleases = isHeadquartersWorkflow(workflow) ? PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_CLIENT_RELEASES : [];
  const customerRegistration = recordByKey.get(PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.key);
  return {
    // Cadastro no cliente: acompanhado à parte (itens críticos da Análise inicial), não faz parte de `items`.
    customerRegistration: {
      key: PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.key,
      label: PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.label,
      requested: customerRegistration?.requested === true,
      requestedAt: dateKey(customerRegistration?.requestedAt),
      email: customerRegistration?.requestedTo || null,
      completed: customerRegistration?.completed === true,
      completedAt: dateKey(customerRegistration?.completedAt),
      updatedAt: customerRegistration?.updatedAt || null,
      updatedBy: customerRegistration?.updatedBy || null,
      canEdit: canEditAreaAnyStage(workflow, PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.areaRoles, context)
    },
    // Datas comerciais estimadas (mobilização/início), digitadas manualmente enquanto não existe integração com
    // o CRM: confirmadas ou corrigidas aqui no D-15, antes da mobilização.
    scheduleConfirmation: {
      ...commercialScheduleConfirmationStatus(workflow),
      canEdit: canEditPreparationAreaOrCorrect(workflow, ['efetivo:operations'], context)
    },
    attendance: {
      date: dateKey(attendance?.attendanceDate)
        || dateKey(workflow?.commercialExpectedStartDate)
        || dateKey(projectWorkflowReferenceDate(workflow)),
      confirmed: Boolean(attendance?.attendanceConfirmedAt),
      confirmedAt: attendance?.attendanceConfirmedAt || null,
      source: attendance?.source || 'MANUAL',
      updatedAt: attendance?.updatedAt || null,
      updatedBy: attendance?.updatedBy || null,
      canEdit: canEditPreparationAreaOrCorrect(workflow, ['efetivo:operations'], context) && attendance?.source !== 'EXTERNAL'
    },
    items: PROJECT_WORKFLOW_CLIENT_RELEASES.filter(definition => !hiddenClientReleases.includes(definition.key)).map(definition => {
      const record = recordByKey.get(definition.key);
      return {
        key: definition.key,
        label: definition.label,
        requested: record?.requested === true,
        requestedAt: dateKey(record?.requestedAt),
        requestedTo: record?.requestedTo || null,
        completed: record?.completed === true,
        completedAt: dateKey(record?.completedAt),
        source: record?.source || 'MANUAL',
        sourceRecordId: record?.sourceRecordId || null,
        sourceUpdatedAt: record?.sourceUpdatedAt || null,
        updatedAt: record?.updatedAt || null,
        updatedBy: record?.updatedBy || null,
        canEdit: canEditPreparationAreaOrCorrect(workflow, definition.areaRoles, context) && record?.source !== 'EXTERNAL'
      };
    })
  };
}

// Checklist de verificação obrigatória do contato inicial com o cliente (17 perguntas Sim/Não + observação
// opcional), guardado como objeto simples (chave -> {answer, note}) direto no workflow.
function publicClientContactChecklist(workflow, context) {
  const raw = workflow?.clientContactChecklist && typeof workflow.clientContactChecklist === 'object' && !Array.isArray(workflow.clientContactChecklist)
    ? workflow.clientContactChecklist
    : {};
  const canEdit = canEditWorkflow(workflow, context);
  return PROJECT_WORKFLOW_CLIENT_CONTACT_CHECKLIST.map(definition => {
    const entry = raw[definition.key];
    return {
      key: definition.key,
      label: definition.label,
      answer: typeof entry?.answer === 'boolean' ? entry.answer : null,
      note: entry?.note || null,
      updatedAt: entry?.updatedAt || null,
      canEdit
    };
  });
}

function publicPreJob(workflow, context) {
  return {
    notApplicable: workflow?.preJobNotApplicable === true,
    scheduledDate: dateKey(workflow?.preJobScheduledDate),
    completedDate: dateKey(workflow?.preJobCompletedDate),
    canEdit: canEditPreparationAreaOrCorrect(workflow, ['efetivo:operations'], context)
  };
}

function publicQsms(workflow, context) {
  return {
    verified: typeof workflow?.qsmsVerified === 'boolean' ? workflow.qsmsVerified : null,
    verificationNote: workflow?.qsmsVerificationNote || null,
    canEdit: canEditPreparationAreaOrCorrect(workflow, ['efetivo:qsms'], context)
  };
}

function publicTransportVehicleType(mode, vehicleType) {
  const catalog = PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES[mode];
  return catalog?.includes(vehicleType) ? vehicleType : null;
}

function publicTravel(workflow, context) {
  const plan = workflow?.travelPlan && typeof workflow.travelPlan === 'object' && !Array.isArray(workflow.travelPlan)
    ? workflow.travelPlan
    : {};
  const teamTransportMode = PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES.includes(plan.teamTransportMode) ? plan.teamTransportMode : null;
  const freightMode = PROJECT_WORKFLOW_TRANSPORT_MODES.includes(plan.freightMode) ? plan.freightMode : null;
  const rawOverrides = plan.teamTransportOverrides && typeof plan.teamTransportOverrides === 'object' && !Array.isArray(plan.teamTransportOverrides)
    ? plan.teamTransportOverrides : {};
  const teamTransportOverrides = Object.fromEntries(Object.entries(rawOverrides).filter(([, entry]) => PROJECT_WORKFLOW_TEAM_TRANSPORT_MODES.includes(entry?.mode)).map(([collaboratorId, entry]) => [collaboratorId, {
    mode: entry.mode,
    vehicleType: publicTransportVehicleType(entry.mode, entry.vehicleType)
  }]));
  return {
    lodgingRequestedDate: plan.lodgingRequestedDate || null,
    lodgingConfirmedDate: plan.lodgingConfirmedDate || null,
    teamTransportDefined: typeof plan.teamTransportDefined === 'boolean' ? plan.teamTransportDefined : null,
    teamTransportMode,
    teamTransportVehicleType: publicTransportVehicleType(teamTransportMode, plan.teamTransportVehicleType),
    teamTransportQuantity: Number.isInteger(plan.teamTransportQuantity) ? plan.teamTransportQuantity : null,
    teamTransportOverrides,
    freightDefined: typeof plan.freightDefined === 'boolean' ? plan.freightDefined : null,
    freightMode,
    freightVehicleType: publicTransportVehicleType(freightMode, plan.freightVehicleType),
    freightQuantity: Number.isInteger(plan.freightQuantity) ? plan.freightQuantity : null,
    freightDepartureDate: plan.freightDepartureDate || null,
    freightDepartureTime: plan.freightDepartureTime || null,
    lodgingRequired: !isHeadquartersWorkflow(workflow) && workflow?.logisticsPlan?.lodgingRequired !== false,
    freightRequired: workflow?.logisticsPlan?.freightRequired !== false,
    canEditLodging: canEditPreparationAreaOrCorrect(workflow, ['efetivo:administrative'], context),
    canEditLogistics: canEditPreparationAreaOrCorrect(workflow, ['efetivo:operations'], context)
  };
}

function publicPermissions(workflow, context) {
  const manager = contextIsManager(context);
  const isLeader = Boolean(contextIsOperational(context) && context.actorUserId && workflow?.leaderUserId === context.actorUserId);
  const isPlanner = Boolean(contextIsOperational(context) && context.actorUserId && workflow?.plannerUserId === context.actorUserId);
  const canManage = Boolean(workflow && (manager || isLeader || isPlanner));
  const finished = workflow?.stage === 'FINISHED';
  const planning = workflow?.stage === 'MOBILIZATION_PLANNING' && !finished;
  const planningCorrectable = canCorrectStage(workflow, 'MOBILIZATION_PLANNING', context);
  return {
    canInitialize: manager && !workflow,
    canConvertLegacySummary: Boolean(workflow && context.user?.accountType === 'ADMIN'),
    canEdit: canManage && !finished,
    canReopen: canManage && finished,
    canRemobilize: canManage && !workflow.executedAtHeadquarters && REMOBILIZATION_STAGES.includes(workflow.stage),
    canAccept: Boolean(workflow && isLeader && !workflow.acceptedAt && workflow.stage === 'HANDOVER'),
    canChangeLeader: Boolean(workflow && manager && !finished),
    canChangePlanner: Boolean(workflow && manager && !finished),
    canEditCommercial: false,
    canEditTeamPlanning: Boolean((planning && (canManage || canEditEfetivoChecklistArea(context.user, ['efetivo:operations']))) || planningCorrectable),
    canEditEquipmentPlanning: Boolean((planning && (canManage || canEditEfetivoChecklistArea(context.user, ['efetivo:assets']))) || planningCorrectable),
    canEditSupplyPlanning: Boolean((planning && (canManage || canEditEfetivoChecklistArea(context.user, ['efetivo:supplies']))) || planningCorrectable),
    canEditLogisticsPlanning: Boolean((planning && (canManage || canEditEfetivoChecklistArea(context.user, ['efetivo:operations']))) || planningCorrectable),
  };
}

function projectDocumentGateState(documents = []) {
  const activeDocuments = documents.filter(document => !document.archivedAt);
  return {
    documentRequirements: projectDocumentRequirements(activeDocuments)
  };
}

function publicDocumentationCategories(workflow) {
  return normalizeProjectWorkflowDocumentation(workflow).map(category => ({
    ...category,
    requirements: category.requirements.map(requirement => ({
      ...requirement,
      requestedAt: dateKey(requirement.requestedAt),
      confirmedAt: dateKey(requirement.confirmedAt),
      history: (requirement.history || []).map(entry => ({
        ...entry,
        changes: entry.changes || {},
        actor: entry.actor || null
      }))
    }))
  }));
}

async function loadProjectDocumentGateState(database, projectId) {
  if (!database.projectDocument?.findMany) return projectDocumentGateState();
  const documents = await database.projectDocument.findMany({
    where: { projectId, archivedAt: null },
    select: PROJECT_GATE_DOCUMENT_SELECT
  });
  return projectDocumentGateState(documents);
}

function decorateWorkflow(workflow, context, now, demobilizationDate = null, serviceTypes = [], relatedPostJobs = [], documents = [], resourcePlanning = null, operationalMission = null) {
  if (!workflow) return null;
  const documentState = projectDocumentGateState(documents);
  const workflowWithDocuments = { ...workflow, ...documentState };
  const today = todayKey(now);
  const milestones = projectWorkflowMilestones(dateKey(projectWorkflowReferenceDate(workflow)), today, workflow.preparationLeadTimeDays);
  const checklistByKey = new Map((workflow.checklists || []).map(item => [item.key, item]));
  const answerByKey = new Map((workflow.criticalAnswers || []).map(item => [item.key, item]));
  const checklists = PROJECT_WORKFLOW_CHECKLISTS.map(definition => ({
    ...definition,
    status: 'PENDING',
    note: null,
    updatedAt: null,
    updatedBy: null,
    ...checklistByKey.get(definition.key),
    canEdit: canEditChecklistOrCorrect(workflow, definition, context)
  }));
  const hiddenCriticalQuestions = isHeadquartersWorkflow(workflow) ? PROJECT_WORKFLOW_HEADQUARTERS_HIDDEN_CRITICAL_QUESTIONS : [];
  const criticalAnswers = PROJECT_WORKFLOW_CRITICAL_QUESTIONS.filter(definition => !hiddenCriticalQuestions.includes(definition.key)).map(definition => ({
    ...definition,
    answer: null,
    updatedAt: null,
    updatedBy: null,
    ...answerByKey.get(definition.key)
  }));
  const commercialFacts = normalizeProjectWorkflowCommercialFacts(workflow).map(fact => ({
    ...fact,
    occurredOn: dateKey(fact.occurredOn)
  }));
  const commercialReadiness = projectWorkflowCommercialReadiness({ commercialFacts });
  const documentationCategories = publicDocumentationCategories(workflow);
  const issues = activeProjectWorkflowIssues(workflow).map(issue => ({
    ...issue,
    dueDate: dateKey(issue.dueDate),
    overdue: issue.status !== 'RESOLVED' && Boolean(issue.dueDate) && dateKey(issue.dueDate) < today
  }));
  const documentationReadiness = projectWorkflowDocumentationReadiness({ documentationCategories, executedAtHeadquarters: workflow.executedAtHeadquarters }, milestones, today);
  const teamPreparation = publicTeamPreparation(workflow, operationalMission, context);
  const clientReleases = publicClientReleases(workflow, context);
  const normalizedResourcePlanning = resourcePlanning || emptyProjectWorkflowResourcePlanning(workflow);
  const preparationResources = publicPreparationResources(workflow, normalizedResourcePlanning, context);
  const planningReadiness = projectWorkflowPlanningReadiness({ ...workflow, checklists });
  const preJob = publicPreJob(workflow, context);
  const qsms = publicQsms(workflow, context);
  const travel = publicTravel(workflow, context);
  const preparationReadiness = projectWorkflowPreparationReadiness({ ...workflowWithDocuments, checklists, documentationCategories, teamPreparation, clientReleases, preparationResources, qsms, travel, issues });
  const analysisReadiness = projectWorkflowAnalysisReadiness({ ...workflowWithDocuments, checklists, issues });
  const demobilizationReadiness = projectWorkflowDemobilizationReadiness({ checklists, fieldCompletionDate: workflow.fieldCompletionDate, demobilizationDate });
  const postJobReadiness = projectWorkflowPostJobReadiness({ checklists, postJob: workflow.postJob });
  const closeoutReadiness = projectWorkflowCloseoutReadiness({ checklists, measurement: workflow.measurement });
  const closureReadiness = projectWorkflowClosureReadiness({ checklists });
  const closureGate = projectWorkflowClosureGate({ ...workflowWithDocuments, checklists, issues });
  const mobilizationGate = projectWorkflowMobilizationGate({ ...workflowWithDocuments, checklists, commercialFacts, documentationCategories, teamPreparation, clientReleases, preparationResources, qsms, issues }, milestones, today);
  const mobilizationAuthorization = projectWorkflowMobilizationAuthorization(workflow, mobilizationGate);
  const permissions = publicPermissions(workflow, context);
  const transitionOptions = PROJECT_WORKFLOW_STAGES
    .filter(stage => allowedProjectWorkflowTransition(workflow.stage, stage, workflow))
    .map(stage => {
      const gateIssues = projectWorkflowTransitionIssues({
        ...workflowWithDocuments,
        checklists,
        commercialFacts,
        documentationCategories,
        teamPreparation,
        clientReleases,
        preparationResources,
        qsms,
        issues,
        demobilizationDate
      }, stage);
      const hasPermission = workflow.stage === 'FINISHED' && stage === 'FINAL_MEASUREMENT'
        ? permissions.canReopen
        : permissions.canEdit;
      const permissionIssues = hasPermission ? [] : ['Somente o gestor, o Líder de Projetos ou o Gestor de Contrato pode alterar a etapa'];
      const transitionIssues = [...permissionIssues, ...gateIssues];
      return { stage, allowed: transitionIssues.length === 0, issues: transitionIssues };
    });
  const handoverIssues = handoverGateIssues({ ...workflowWithDocuments, checklists, commercialFacts });
  return {
    ...workflow,
    plannedMobilizationDate: dateKey(workflow.plannedMobilizationDate),
    actualMobilizationDate: dateKey(workflow.actualMobilizationDate),
    commercialExpectedMobilizationDate: dateKey(workflow.commercialExpectedMobilizationDate),
    commercialExpectedStartDate: dateKey(workflow.commercialExpectedStartDate),
    analysisClientContactDate: dateKey(workflow.analysisClientContactDate),
    plannedExecutionStartDate: dateKey(workflow.plannedExecutionStartDate),
    plannedExecutionEndDate: dateKey(workflow.plannedExecutionEndDate),
    fieldCompletionDate: dateKey(workflow.fieldCompletionDate),
    demobilizationDate: dateKey(demobilizationDate),
    checklists,
    criticalAnswers,
    clientContactChecklist: publicClientContactChecklist(workflow, context),
    commercialFacts,
    commercialReadiness,
    documentationCategories,
    collaboratorDocumentRequirements: normalizeCollaboratorDocumentRequirements(workflow.collaboratorDocumentRequirements),
    teamPreparation,
    preparationResources,
    clientReleases,
    preJob,
    qsms,
    travel,
    documentRequirements: documentState.documentRequirements,
    documentationReadiness,
    analysisReadiness,
    resourcePlanning: normalizedResourcePlanning,
    planningReadiness,
    preparationReadiness,
    demobilizationReadiness,
    postJobReadiness,
    postJob: publicPostJob(workflow.postJob, serviceTypes),
    closeoutReadiness,
    closureReadiness,
    closureGate,
    measurement: publicMeasurement(workflow.measurement),
    relatedPostJobs,
    mobilizationGate,
    mobilizationAuthorization,
    issues,
    milestones,
    permissions,
    handoverGate: { ready: handoverIssues.length === 0, issues: handoverIssues },
    transitionOptions
  };
}

async function findEligibleProject(database, projectId, { workflow = false, includeInactive = false } = {}) {
  const where = eligibleProjectWhere({ id: projectId }, { includeFinished: workflow, includeInactive });
  return database.project.findFirst({
    where,
    select: {
      ...PROJECT_FIELDS,
      plannedServices: { select: { serviceType: true }, orderBy: { order: 'asc' } },
      efetivoMissionPlans: OPERATIONAL_MISSION_QUERY,
      ...(workflow ? {
        workflow: { include: WORKFLOW_INCLUDE },
        documents: { where: { archivedAt: null }, select: PROJECT_GATE_DOCUMENT_SELECT }
      } : {})
    }
  });
}

async function relatedPostJobs(database, project) {
  if (!database.projectWorkflowPostJob?.findMany) return [];
  const services = projectServiceTypes(project);
  const clientName = String(project.clientName || '').trim();
  const matches = [
    ...(clientName ? [{ workflow: { project: { clientName: { equals: clientName, mode: 'insensitive' } } } }] : []),
    ...(services.length ? [{ serviceTypes: { hasSome: services } }] : [])
  ];
  if (!matches.length) return [];
  const rows = await database.projectWorkflowPostJob.findMany({
    where: {
      projectId: { not: project.id },
      workflow: { project: { deletedAt: null } },
      OR: matches
    },
    select: {
      projectId: true,
      meetingDate: true,
      serviceTypes: true,
      problemsFound: true,
      solutionsAdopted: true,
      improvementOpportunities: true,
      lessonsLearned: true,
      equipmentFeedback: true,
      planningFeedback: true,
      qualityRecord: { select: { id: true, number: true, deletedAt: true } },
      workflow: { select: { project: { select: { code: true, name: true, clientName: true } } } }
    },
    orderBy: [{ meetingDate: 'desc' }, { updatedAt: 'desc' }],
    take: 10
  });
  const clientKey = clientName.toLocaleLowerCase('pt-BR');
  const serviceSet = new Set(services);
  return rows.map(row => {
    const relatedProject = row.workflow.project;
    const matchedServices = row.serviceTypes.filter(service => serviceSet.has(service));
    return {
      projectId: row.projectId,
      project: relatedProject,
      meetingDate: dateKey(row.meetingDate),
      serviceTypes: row.serviceTypes,
      matches: {
        sameClient: Boolean(clientKey && String(relatedProject.clientName || '').trim().toLocaleLowerCase('pt-BR') === clientKey),
        services: matchedServices
      },
      problemsFound: row.problemsFound,
      solutionsAdopted: row.solutionsAdopted,
      improvementOpportunities: row.improvementOpportunities,
      lessonsLearned: row.lessonsLearned,
      equipmentFeedback: row.equipmentFeedback,
      planningFeedback: row.planningFeedback,
      qualityRecord: row.qualityRecord && !row.qualityRecord.deletedAt
        ? { id: row.qualityRecord.id, number: row.qualityRecord.number }
        : null
    };
  });
}

async function requireEligibleWorkflowUser(database, userId, code) {
  const user = await database.user.findFirst({
    where: {
      id: userId,
      isActive: true,
      OR: [
        { accountType: 'ADMIN' },
        { moduleRoles: { some: { module: 'EFETIVO', role: { in: ['EFETIVO_MANAGER', 'EFETIVO_VIEWER'] } } } }
      ]
    },
    select: { id: true, name: true, isActive: true }
  });
  if (!user) throw planningError('Selecione uma conta ativa com acesso ao Efetivo.', { code });
  return user;
}

async function requireEligibleLeader(database, leaderUserId) {
  return requireEligibleWorkflowUser(database, leaderUserId, 'INVALID_PROJECT_WORKFLOW_LEADER');
}

async function requireEligiblePlanner(database, plannerUserId) {
  return requireEligibleWorkflowUser(database, plannerUserId, 'INVALID_PROJECT_WORKFLOW_PLANNER');
}

async function recordEvent(tx, projectId, actorUserId, action, data = null) {
  return tx.projectWorkflowEvent.create({
    data: { projectId, actorUserId: actorUserId || null, action, data }
  });
}

export async function listProjectWorkflows(filters = {}, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const page = filters.page || 1;
  const search = String(filters.search || '').trim();
  const where = eligibleProjectWhere({
    ...(search ? {
      OR: [
        { code: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { clientName: { contains: search, mode: 'insensitive' } }
      ]
    } : {})
  }, { includeFinished: true });
  const [total, projects] = await Promise.all([
    database.project.count({ where }),
    database.project.findMany({
      where,
      select: {
        ...PROJECT_FIELDS,
        efetivoMissionPlans: OPERATIONAL_MISSION_QUERY,
        workflow: {
          include: {
            leader: { select: { id: true, name: true, email: true, isActive: true } },
            planner: { select: { id: true, name: true, email: true, isActive: true } },
            closedBy: { select: { id: true, name: true } },
            events: {
              where: { action: { in: PROJECT_WORKFLOW_STAGE_EVENT_ACTIONS } },
              select: { action: true, data: true, createdAt: true },
              orderBy: { createdAt: 'asc' }
            },
            checklists: { select: { key: true, status: true } },
            weeklyExecutionReviews: { select: { weekStartDate: true, checks: true, completedAt: true } },
            teamMemberChecks: { select: { collaboratorId: true, key: true, status: true, source: true, sourceUpdatedAt: true } },
            preparationItemChecks: { select: { itemType: true, itemId: true, key: true, status: true } },
            clientReleases: { select: { key: true, attendanceDate: true, attendanceConfirmedAt: true, requested: true, requestedAt: true, requestedTo: true, completed: true, completedAt: true, source: true, sourceUpdatedAt: true } },
            criticalAnswers: { select: { key: true, answer: true } },
            issues: { select: { id: true, sourceQuestion: true, status: true, dueDate: true, criticality: true, area: true, description: true } },
            commercialFacts: { select: { key: true, status: true, source: true, evidenceDocumentId: true, reference: true, note: true, occurredOn: true } },
            documentationCategories: {
              select: {
                id: true,
                type: true,
                required: true,
                requirements: { select: { id: true, name: true, status: true, requestedAt: true, confirmedAt: true, archivedAt: true } }
              }
            },
            teamDemands: {
              select: {
                id: true,
                jobRoleId: true,
                requiredCount: true,
                jobRole: { select: { id: true, name: true, calendarColor: true } }
              }
            },
            equipmentCategoryPlans: {
              select: {
                id: true,
                categoryId: true,
                equipmentIds: true,
                category: {
                  select: {
                    id: true,
                    name: true,
                    order: true,
                    equipment: { where: { isActive: true }, select: { id: true } }
                  }
                }
              }
            },
            postJob: { select: { meetingDate: true, serviceTypes: true, qualityRecord: { select: { id: true, number: true, deletedAt: true } } } },
            measurement: { select: { executedAmount: true, measuredAmount: true, approvedAmount: true, preparedAt: true, sentAt: true, approvedAt: true } }
          }
        },
        documents: { where: { archivedAt: null }, select: PROJECT_GATE_DOCUMENT_SELECT }
      },
      orderBy: [{ workflow: { plannedMobilizationDate: 'asc' } }, { code: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE
    })
  ]);
  const now = dependencies.now || new Date();
  return {
    items: projects.map(project => {
      const workflow = project.workflow;
      const documentState = projectDocumentGateState(project.documents || []);
      const workflowWithDocuments = workflow ? { ...workflow, ...documentState } : null;
      const issues = workflow ? activeProjectWorkflowIssues(workflow) : [];
      const commercialReadiness = workflow ? projectWorkflowCommercialReadiness(workflowWithDocuments) : null;
      const milestones = workflow ? projectWorkflowMilestones(dateKey(projectWorkflowReferenceDate(workflow)), todayKey(now), workflow.preparationLeadTimeDays) : null;
      const documentationReadiness = workflow ? projectWorkflowDocumentationReadiness(workflow, milestones, todayKey(now)) : null;
      const mission = operationalMissionSummary(project);
      const weeklyReviewPendingCount = workflow ? buildProjectExecutionWeeklyReview({
        stage: workflow.stage,
        startDate: reviewStartDate(mission, null, workflow.createdAt),
        rows: workflow.weeklyExecutionReviews || [],
        now
      }).pendingCount : 0;
      const teamPreparation = workflow ? publicTeamPreparation(workflow, mission, context) : null;
      const clientReleases = workflow ? publicClientReleases(workflow, context) : null;
      const preparationResources = workflow
        ? publicPreparationResources(workflow, emptyProjectWorkflowResourcePlanning(workflow), context)
        : null;
      const planningReadiness = workflow ? projectWorkflowPlanningReadiness(workflow) : null;
      const preparationReadiness = workflow ? projectWorkflowPreparationReadiness({ ...workflowWithDocuments, teamPreparation, clientReleases, preparationResources }) : null;
      const demobilizationReadiness = workflow ? projectWorkflowDemobilizationReadiness({ ...workflow, demobilizationDate: dateKey(project.demobilizationDate) }) : null;
      const postJobReadiness = workflow ? projectWorkflowPostJobReadiness(workflow) : null;
      const closeoutReadiness = workflow ? projectWorkflowCloseoutReadiness(workflow) : null;
      const closureReadiness = workflow ? projectWorkflowClosureReadiness(workflow) : null;
      const closureGate = workflow ? projectWorkflowClosureGate(workflowWithDocuments) : null;
      const mobilizationGate = workflow ? projectWorkflowMobilizationGate({ ...workflowWithDocuments, teamPreparation, clientReleases, preparationResources }, milestones, todayKey(now)) : null;
      const mobilizationAuthorization = workflow ? projectWorkflowMobilizationAuthorization(workflow, mobilizationGate) : null;
      return {
        id: project.id,
        code: project.code,
        name: project.name,
        clientName: project.clientName,
        clientEmailPrimary: project.clientEmailPrimary,
        clientEmailCc: project.clientEmailCc || [],
        clientSigners: project.clientSigners || [],
        clientSignerFirstName: project.clientSignerFirstName || '',
        clientSignerLastName: project.clientSignerLastName || '',
        location: project.location,
        startDate: dateKey(project.startDate),
        operatorId: project.operatorId || null,
        defaultReportResponsibleUser: project.defaultReportResponsibleUser || null,
        mobilizationDate: dateKey(project.mobilizationDate),
        operationalMission: mission,
        workflow: workflow ? {
          projectId: workflow.projectId,
          stage: workflow.stage,
          cycleNumber: workflow.cycleNumber || 1,
          stageTimeline: projectWorkflowStageTimeline(workflow.events || [], workflow.cycleStartedAt),
          leader: workflow.leader,
          planner: workflow.planner,
          acceptedAt: workflow.acceptedAt,
          closedAt: workflow.closedAt,
          closedBy: workflow.closedBy,
          plannedMobilizationDate: dateKey(workflow.plannedMobilizationDate),
          plannedExecutionStartDate: dateKey(workflow.plannedExecutionStartDate),
          executedAtHeadquarters: workflow.executedAtHeadquarters ?? null,
          isCritical: workflow.isCritical,
          preparationLeadTimeDays: workflow.preparationLeadTimeDays,
          fieldCompletionDate: dateKey(workflow.fieldCompletionDate),
          demobilizationDate: dateKey(project.demobilizationDate),
          version: workflow.version,
          milestones,
          issueCount: issues.filter(item => item.status !== 'RESOLVED').length,
          overdueIssueCount: issues.filter(item => item.status !== 'RESOLVED' && item.dueDate && dateKey(item.dueDate) < todayKey(now)).length,
          weeklyReviewPendingCount,
          commercialReadiness: commercialReadiness ? {
            status: commercialReadiness.status,
            resolvedCount: commercialReadiness.resolvedCount,
            totalCount: commercialReadiness.totalCount,
            blockedOperations: commercialReadiness.blockedOperations
          } : null,
          documentRequirements: documentState.documentRequirements,
          documentationReadiness,
          planningReadiness,
          preparationReadiness,
          demobilizationReadiness,
          postJobReadiness,
          postJob: publicPostJob(workflow.postJob),
          closeoutReadiness,
          closureReadiness,
          closureGate,
          measurement: publicMeasurement(workflow.measurement),
          mobilizationGate,
          mobilizationAuthorization
        } : null,
        permissions: publicPermissions(workflow, context)
      };
    }),
    total,
    page,
    pageSize: PAGE_SIZE
  };
}

export async function listProjectWorkflowLeaders(dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return database.user.findMany({
    where: {
      isActive: true,
      OR: [{ accountType: 'ADMIN' }, { moduleRoles: { some: { module: 'EFETIVO', role: { in: ['EFETIVO_MANAGER', 'EFETIVO_VIEWER'] } } } }]
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: 'asc' }
  });
}

export async function getProjectWorkflowStatuses(projectIds, dependencies = {}) {
  const ids = [...new Set(projectIds)];
  if (!ids.length) return new Map();
  const database = await resolvePlanningDatabase(dependencies.database);
  const where = eligibleProjectWhere({ id: { in: ids } }, {
    includeFinished: true, includeInactive: dependencies.includeInactive === true
  });
  const projects = await database.project.findMany({
    where,
    select: {
      id: true, code: true, demobilizationDate: true,
      efetivoMissionPlans: OPERATIONAL_MISSION_QUERY,
      workflow: { include: STATUS_WORKFLOW_INCLUDE },
      documents: { where: { archivedAt: null }, select: PROJECT_GATE_DOCUMENT_SELECT }
    }
  });
  const now = dependencies.now || new Date();
  return new Map(projects.map(project => {
    const workflow = project.workflow;
    const needsResourcePlanning = ['MOBILIZATION_PLANNING', 'PREPARATION', 'MOBILIZATION'].includes(workflow?.stage);
    const summaryWorkflow = workflow ? {
      ...workflow,
      equipmentCategoryPlans: (workflow.equipmentCategoryPlans || []).map(plan => ({
        ...plan,
        // Seleção legada sem IDs significa todos os equipamentos ativos da categoria
        // durante o planejamento. Os gates usam seus checks, não a disponibilidade.
        category: needsResourcePlanning && plan.category?.isActive
          ? plan.category
          : { id: plan.categoryId, name: plan.category?.name }
      }))
    } : null;
    return [project.id, {
      project: { id: project.id, code: project.code, demobilizationDate: dateKey(project.demobilizationDate) },
      workflow: decorateWorkflow(summaryWorkflow, {}, now, project.demobilizationDate, [], [],
        project.documents || [], null, operationalMissionSummary(project))
    }];
  }));
}

export async function getProjectWorkflow(projectId, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const project = await findEligibleProject(database, projectId, { workflow: true, includeInactive: dependencies.includeInactive === true });
  if (!project) throw notFound('Projeto não encontrado ou indisponível no Efetivo.');
  const services = projectServiceTypes(project);
  const history = project.workflow ? await relatedPostJobs(database, project) : [];
  const needsResourcePlanning = ['MOBILIZATION_PLANNING', 'PREPARATION', 'MOBILIZATION'].includes(project.workflow?.stage)
    || canCorrectStage(project.workflow, 'MOBILIZATION_PLANNING', context);
  const resourcePlanning = needsResourcePlanning
    ? await loadProjectWorkflowResourcePlanning(database, project.workflow)
    : emptyProjectWorkflowResourcePlanning(project.workflow || {});
  // Consulta própria, sem o limite dos 50 eventos recentes: uma obra longa acumula eventos de
  // preenchimento que empurrariam as mudanças de etapa antigas para fora da lista.
  const stageEvents = project.workflow
    ? await database.projectWorkflowEvent.findMany({
      where: { projectId: project.id, action: { in: PROJECT_WORKFLOW_STAGE_EVENT_ACTIONS } },
      select: { action: true, data: true, createdAt: true },
      orderBy: { createdAt: 'asc' }
    })
    : [];
  // Sugestão para o toggle "Sede ou campo" da Análise inicial: a modalidade da proposta comercial (Pop/Sede × In loco).
  const budget = project.workflow && database.projectBudget?.findFirst
    ? await database.projectBudget.findFirst({
      where: { projectId: project.id },
      orderBy: { version: 'desc' },
      select: { serviceModality: true }
    })
    : null;
  const headquartersSuggestion = budget?.serviceModality === 'POP_SEDE' ? true : budget?.serviceModality === 'INLOCO' ? false : null;
  const workflow = decorateWorkflow(
    project.workflow,
    context,
    dependencies.now || new Date(),
    project.demobilizationDate,
    services,
    history,
    project.documents || [],
    resourcePlanning,
    operationalMissionSummary(project)
  );
  return {
    project: {
      id: project.id,
      code: project.code,
      name: project.name,
      clientName: project.clientName,
      clientEmailPrimary: project.clientEmailPrimary,
      clientEmailCc: project.clientEmailCc || [],
      clientSigners: project.clientSigners || [],
      clientSignerFirstName: project.clientSignerFirstName || '',
      clientSignerLastName: project.clientSignerLastName || '',
      commercialProposalSync: project.commercialProposalSync ? {
        status: project.commercialProposalSync.status,
        proposalCode: project.commercialProposalSync.proposalCode,
        revisionNumber: project.commercialProposalSync.revisionNumber
      } : null,
      location: project.location,
      startDate: dateKey(project.startDate),
      operatorId: project.operatorId || null,
      defaultReportResponsibleUser: project.defaultReportResponsibleUser || null,
      mobilizationDate: dateKey(project.mobilizationDate),
      demobilizationDate: dateKey(project.demobilizationDate),
      operationalMission: operationalMissionSummary(project)
    },
    workflow: workflow ? { ...workflow, cycleNumber: workflow.cycleNumber || 1, headquartersSuggestion,
      cycleHistory: database.projectWorkflowCycle && dependencies.includeCycleHistory !== false
        ? await database.projectWorkflowCycle.findMany({ where: { projectId }, orderBy: { number: 'desc' } }) : [],
      stageTimeline: projectWorkflowStageTimeline(stageEvents, workflow.cycleStartedAt) } : null,
    permissions: publicPermissions(project.workflow, context)
  };
}

export async function startProjectWorkflow(projectId, payload, context = {}, dependencies = {}) {
  if (!contextIsManager(context)) {
    throw planningError('Somente o gestor do Efetivo pode iniciar a gestão do projeto.', { statusCode: 403, code: 'PROJECT_WORKFLOW_MANAGER_REQUIRED' });
  }
  const database = await resolvePlanningDatabase(dependencies.database);
  await runPlanningTransaction(database, async tx => {
    const project = await findEligibleProject(tx, projectId);
    if (!project) throw notFound('Projeto não encontrado ou indisponível no Efetivo.');
    const plannerUserId = payload.plannerUserId || payload.leaderUserId;
    await requireEligibleLeader(tx, payload.leaderUserId);
    await requireEligiblePlanner(tx, plannerUserId);
    try {
      await tx.projectWorkflow.create({
        data: {
          projectId,
          leaderUserId: payload.leaderUserId,
          plannerUserId,
          plannedMobilizationDate: payload.plannedMobilizationDate ? utcDate(payload.plannedMobilizationDate) : null
        }
      });
    } catch (error) {
      if (error?.code === 'P2002') throw conflictError('Este projeto já possui gestão iniciada.', [], 'PROJECT_WORKFLOW_ALREADY_EXISTS');
      throw error;
    }
    await ensureCommercialProposalSync(tx, project, { now: dependencies.now });
    await recordEvent(tx, projectId, context.actorUserId, 'WORKFLOW_STARTED', {
      leaderUserId: payload.leaderUserId,
      plannerUserId,
      plannedMobilizationDate: payload.plannedMobilizationDate
    });
  });
  return getProjectWorkflow(projectId, context, { ...dependencies, database });
}

// Fluxo legado resumido: projeto que já vinha do Efetivo antigo (com missão oficial, sem gestão iniciada) entra
// direto numa etapa de campo, pulando handover/análise/planejamento/preparação. Só os dados mínimos do payload
// são pedidos; as etapas anteriores viram "não se aplica" (ver `legacySummaryEntryStage`, rules.js).
export async function startLegacyProjectWorkflowSummary(projectId, payload, context = {}, dependencies = {}) {
  if (!contextIsManager(context)) {
    throw planningError('Somente o gestor do Efetivo pode iniciar a gestão do projeto.', { statusCode: 403, code: 'PROJECT_WORKFLOW_MANAGER_REQUIRED' });
  }
  const database = await resolvePlanningDatabase(dependencies.database);
  await runPlanningTransaction(database, async tx => {
    const project = await findEligibleProject(tx, projectId);
    if (!project) throw notFound('Projeto não encontrado ou indisponível no Efetivo.');
    if (!project.efetivoMissionPlans?.length) {
      throw planningError('O fluxo resumido é só para projetos com uma programação oficial da equipe já existente. Use o fluxo completo.', {
        statusCode: 409,
        code: 'PROJECT_WORKFLOW_LEGACY_SUMMARY_MISSION_REQUIRED'
      });
    }
    await requireEligibleLeader(tx, payload.leaderUserId);
    await requireEligiblePlanner(tx, payload.plannerUserId);
    const now = new Date();
    const closing = payload.stage === 'FINISHED';
    try {
      await tx.projectWorkflow.create({
        data: {
          projectId,
          stage: payload.stage,
          legacySummaryEntryStage: payload.stage,
          leaderUserId: payload.leaderUserId,
          plannerUserId: payload.plannerUserId,
          executedAtHeadquarters: false,
          fieldCompletionDate: payload.endDate ? utcDate(payload.endDate) : null,
          ...(closing ? { closedAt: now, closedByUserId: context.actorUserId || null } : {})
        }
      });
    } catch (error) {
      if (error?.code === 'P2002') throw conflictError('Este projeto já possui gestão iniciada.', [], 'PROJECT_WORKFLOW_ALREADY_EXISTS');
      throw error;
    }
    await tx.project.update({
      where: { id: projectId },
      data: {
        startDate: utcDate(payload.startDate),
        ...(payload.demobilizationDate ? { demobilizationDate: utcDate(payload.demobilizationDate) } : {})
      }
    });
    if (payload.equipmentSelections.length) {
      const categoryIds = payload.equipmentSelections.map(item => item.categoryId);
      const categories = await tx.equipmentCategory.findMany({
        where: { id: { in: categoryIds }, isActive: true },
        select: { id: true, equipment: { where: { isActive: true }, select: { id: true } } }
      });
      if (categories.length !== categoryIds.length) {
        throw planningError('A seleção de equipamentos contém categoria inexistente ou inativa.', { code: 'PROJECT_WORKFLOW_EQUIPMENT_CATEGORY_INVALID' });
      }
      const categoryById = new Map(categories.map(category => [category.id, new Set(category.equipment.map(item => item.id))]));
      const hasInvalidEquipment = payload.equipmentSelections.some(selection => (
        selection.equipmentIds.some(equipmentId => !categoryById.get(selection.categoryId)?.has(equipmentId))
      ));
      if (hasInvalidEquipment) {
        throw planningError('A seleção de equipamentos contém item inexistente, inativo ou de outra categoria.', { code: 'PROJECT_WORKFLOW_EQUIPMENT_INVALID' });
      }
      await tx.projectWorkflowEquipmentCategoryPlan.createMany({
        data: payload.equipmentSelections.map(selection => ({
          projectId,
          categoryId: selection.categoryId,
          equipmentIds: selection.equipmentIds
        }))
      });
      await tx.projectWorkflow.update({ where: { projectId }, data: { equipmentPlanDefined: true } });
    }
    // Alinha a etapa da missão oficial já existente (Stand by/Mobilização/Execução/Medição final/Finalizada) e
    // valida que ela tem o mínimo (líder, datas, equipe) para a etapa escolhida — mesma checagem usada quando o
    // fluxo normal avança de etapa.
    await (dependencies.synchronizeOfficialMissionStage || synchronizeOfficialMissionStage)(tx, projectId, payload.stage, context);
    await synchronizeProjectReportArchive(tx, projectId, null, payload.stage, now);
    await recordEvent(tx, projectId, context.actorUserId, 'WORKFLOW_STARTED', {
      legacySummary: true,
      stage: payload.stage,
      leaderUserId: payload.leaderUserId,
      plannerUserId: payload.plannerUserId
    });
    // Antes da gestão, o card do projeto antigo ficava na coluna da etapa da missão oficial.
    await (dependencies.enqueueStageNotifications || enqueueProjectWorkflowStageNotifications)(tx, {
      projectId,
      fromStage: legacyMissionKanbanStage(project.efetivoMissionPlans[0]?.stage),
      toStage: payload.stage,
      actorUserId: context.actorUserId,
      now
    });
  });
  return getProjectWorkflow(projectId, context, { ...dependencies, database });
}

// Conversão administrativa preserva os registros existentes e dispensa os gates da etapa de entrada.
export async function convertProjectWorkflowToLegacySummary(projectId, payload, context = {}, dependencies = {}) {
  if (context.user?.accountType !== 'ADMIN') {
    throw planningError('Somente administradores podem converter o projeto para o fluxo resumido.', {
      statusCode: 403, code: 'PROJECT_WORKFLOW_ADMIN_REQUIRED'
    });
  }
  const database = await resolvePlanningDatabase(dependencies.database);
  const now = dependencies.now || new Date();
  await runPlanningTransaction(database, async tx => {
    const project = await findEligibleProject(tx, projectId, { workflow: true });
    if (!project) throw notFound('Projeto não encontrado ou indisponível no Efetivo.');
    const workflow = project.workflow;
    if (!workflow) throw notFound('A gestão deste projeto ainda não foi iniciada.');
    if (!projectWorkflowVisibleStages(isHeadquartersWorkflow(workflow)).includes(payload.stage)) {
      throw planningError('Esta etapa não está disponível para projetos executados na Sede.', {
        code: 'PROJECT_WORKFLOW_STAGE_BLOCKED'
      });
    }
    await reserveVersion(tx, workflow, payload.version);
    const closing = payload.stage === 'FINISHED';
    await tx.projectWorkflow.update({
      where: { projectId },
      data: {
        stage: payload.stage,
        legacySummaryEntryStage: payload.stage,
        closedAt: closing ? (workflow.closedAt || now) : null,
        closedByUserId: closing ? (workflow.closedByUserId || context.actorUserId || null) : null
      }
    });
    await (dependencies.synchronizeOfficialMissionStage || synchronizeOfficialMissionStage)(
      tx, projectId, payload.stage, context, { force: true }
    );
    await synchronizeProjectReportArchive(tx, projectId, workflow.stage, payload.stage, now);
    await (dependencies.enqueueStageNotifications || enqueueProjectWorkflowStageNotifications)(tx, {
      projectId, fromStage: workflow.stage, toStage: payload.stage, cycleNumber: workflow.cycleNumber || 1, actorUserId: context.actorUserId, now
    });
    await recordEvent(tx, projectId, context.actorUserId, 'WORKFLOW_ADMIN_LEGACY_SUMMARY', {
      stage: payload.stage,
      reason: payload.reason,
      previousStage: workflow.stage,
      previousLegacySummaryEntryStage: workflow.legacySummaryEntryStage,
      previousClosedAt: workflow.closedAt ? new Date(workflow.closedAt).toISOString() : null,
      previousClosedByUserId: workflow.closedByUserId || null
    });
  }, { required: true });
  return getProjectWorkflow(projectId, context, { ...dependencies, database, now });
}

// Fluxo legado resumido: catálogo completo de equipamentos ativos (por categoria) + quais deles, pelo
// histórico de romaneios do projeto, ainda estão em campo hoje — pré-marcados, mas o usuário pode adicionar
// qualquer outro equipamento do catálogo ou desmarcar os sugeridos.
export async function listProjectWorkflowLegacySummaryEquipment(projectId, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const project = await findEligibleProject(database, projectId);
  if (!project) throw notFound('Projeto não encontrado ou indisponível no Efetivo.');
  const [categories, current] = await Promise.all([
    database.equipmentCategory.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        equipment: { where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }
      },
      orderBy: { order: 'asc' }
    }),
    currentRomaneioEquipmentForProject(database, projectId, todayKey())
  ]);
  return {
    categories: categories.map(category => ({ id: category.id, name: category.name, equipment: category.equipment })),
    currentEquipmentIds: current.map(item => item.id)
  };
}

async function loadWorkflowForMutation(tx, projectId, context) {
  const workflow = await tx.projectWorkflow.findUnique({
    where: { projectId },
    include: WORKFLOW_INCLUDE
  });
  if (!workflow) throw notFound('A gestão deste projeto ainda não foi iniciada.');
  Object.assign(workflow, await loadProjectDocumentGateState(tx, projectId));
  const mission = await tx.efetivoMissionPlan.findFirst({
    where: { ...OPERATIONAL_MISSION_QUERY.where, projectId },
    orderBy: OPERATIONAL_MISSION_QUERY.orderBy,
    select: OPERATIONAL_MISSION_QUERY.select
  });
  const missionSummary = operationalMissionSummary({ efetivoMissionPlans: mission ? [mission] : [] });
  const resourcePlanning = ['PREPARATION', 'MOBILIZATION'].includes(workflow.stage)
    ? await loadProjectWorkflowResourcePlanning(tx, workflow)
    : emptyProjectWorkflowResourcePlanning(workflow);
  Object.assign(workflow, {
    teamPreparation: publicTeamPreparation(workflow, missionSummary, context),
    clientReleases: publicClientReleases(workflow, context),
    preparationResources: publicPreparationResources(workflow, resourcePlanning, context)
  });
  return workflow;
}

function assertEditable(workflow, context) {
  if (!canEditWorkflow(workflow, context)) {
    throw planningError('A alteração é restrita ao gestor do Efetivo, ao Líder de Projetos ou ao Gestor de Contrato designado.', {
      statusCode: 403,
      code: 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
    });
  }
}

function assertChecklistEditable(workflow, key, context) {
  const definition = PROJECT_WORKFLOW_CHECKLISTS.find(item => item.key === key);
  if (!definition) {
    throw planningError('Item de checklist inválido.', { statusCode: 400, code: 'PROJECT_WORKFLOW_CHECKLIST_INVALID' });
  }
  if (!checklistIsAvailable(workflow, definition)) {
    throw planningError('Este item não pertence à etapa atual do projeto.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_CHECKLIST_STAGE_FORBIDDEN'
    });
  }
  if (definition.areaRoles.length === 0) {
    assertEditable(workflow, context);
    return;
  }
  if (!canEditChecklist(workflow, definition, context)) {
    throw planningError('A alteração deste item é restrita ao Líder, gestor ou área responsável.', {
      statusCode: 403,
      code: 'PROJECT_WORKFLOW_CHECKLIST_EDIT_FORBIDDEN'
    });
  }
}

function assertPreparationAreaEditable(workflow, areaRoles, context) {
  if (!preparationIsAvailable(workflow)) {
    throw planningError('Este acompanhamento pertence à preparação para mobilização.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_PREPARATION_STAGE_FORBIDDEN'
    });
  }
  if (!canEditPreparationArea(workflow, areaRoles, context)) {
    throw planningError('A alteração é restrita ao Líder, gestor ou área responsável.', {
      statusCode: 403,
      code: 'PROJECT_WORKFLOW_PREPARATION_EDIT_FORBIDDEN'
    });
  }
}

async function reserveVersion(tx, workflow, version) {
  const result = await tx.projectWorkflow.updateMany({
    where: { projectId: workflow.projectId, version },
    data: { version: { increment: 1 } }
  });
  if (result.count !== 1) {
    throw conflictError('A gestão foi atualizada por outra pessoa. Recarregue os dados.', [], 'PROJECT_WORKFLOW_VERSION_CONFLICT');
  }
}

async function applySettings(tx, workflow, payload, context) {
  const data = {};
  if (Object.hasOwn(payload, 'plannedMobilizationDate')) {
    data.plannedMobilizationDate = payload.plannedMobilizationDate ? utcDate(payload.plannedMobilizationDate) : null;
  }
  if (payload.leaderUserId && payload.leaderUserId !== workflow.leaderUserId) {
    if (!contextIsManager(context)) {
      throw planningError('Somente o gestor do Efetivo pode trocar o Líder de Projetos.', { statusCode: 403, code: 'PROJECT_WORKFLOW_MANAGER_REQUIRED' });
    }
    await requireEligibleLeader(tx, payload.leaderUserId);
    data.leaderUserId = payload.leaderUserId;
    data.acceptedAt = null;
    data.stage = 'HANDOVER';
  }
  if (payload.plannerUserId && payload.plannerUserId !== workflow.plannerUserId) {
    if (!contextIsManager(context)) {
      throw planningError('Somente o gestor do Efetivo pode trocar o Gestor de Contrato.', { statusCode: 403, code: 'PROJECT_WORKFLOW_MANAGER_REQUIRED' });
    }
    await requireEligiblePlanner(tx, payload.plannerUserId);
    data.plannerUserId = payload.plannerUserId;
  }
  if (Object.keys(data).length) await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
}

async function applyChecklist(tx, workflow, payload, context) {
  await tx.projectWorkflowChecklist.upsert({
    where: { projectId_key: { projectId: workflow.projectId, key: payload.key } },
    create: {
      projectId: workflow.projectId,
      key: payload.key,
      status: payload.status,
      note: payload.note || null,
      updatedByUserId: context.actorUserId || null
    },
    update: {
      status: payload.status,
      note: payload.note || null,
      updatedByUserId: context.actorUserId || null
    }
  });
}

async function applyPreJob(tx, workflow, payload) {
  const scheduledDate = Object.hasOwn(payload, 'scheduledDate')
    ? payload.scheduledDate
    : dateKey(workflow.preJobScheduledDate);
  const completedDate = Object.hasOwn(payload, 'completedDate')
    ? payload.completedDate
    : dateKey(workflow.preJobCompletedDate);
  if (scheduledDate && completedDate && completedDate < scheduledDate) {
    throw planningError('A realização do pré-job não pode ser anterior ao agendamento.', {
      code: 'PROJECT_WORKFLOW_PRE_JOB_DATE_INVALID'
    });
  }
  const data = {};
  if (Object.hasOwn(payload, 'notApplicable')) data.preJobNotApplicable = payload.notApplicable;
  if (Object.hasOwn(payload, 'scheduledDate')) data.preJobScheduledDate = payload.scheduledDate ? utcDate(payload.scheduledDate) : null;
  if (Object.hasOwn(payload, 'completedDate')) data.preJobCompletedDate = payload.completedDate ? utcDate(payload.completedDate) : null;
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
}

async function applyQsms(tx, workflow, payload) {
  const data = {};
  if (Object.hasOwn(payload, 'verified')) data.qsmsVerified = payload.verified;
  if (Object.hasOwn(payload, 'verificationNote')) data.qsmsVerificationNote = payload.verificationNote || null;
  if (Object.hasOwn(payload, 'verified') && payload.verified !== true) data.qsmsVerificationNote = null;
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
}

async function applyTravel(tx, workflow, payload) {
  const previous = workflow?.travelPlan && typeof workflow.travelPlan === 'object' && !Array.isArray(workflow.travelPlan)
    ? workflow.travelPlan
    : {};
  const fields = [
    'lodgingRequestedDate', 'lodgingConfirmedDate',
    'teamTransportDefined', 'teamTransportMode', 'teamTransportVehicleType', 'teamTransportQuantity',
    'freightDefined', 'freightMode', 'freightVehicleType', 'freightQuantity',
    'freightDepartureDate', 'freightDepartureTime'
  ];
  const plan = { ...previous };
  for (const field of fields) {
    if (Object.hasOwn(payload, field)) plan[field] = payload[field];
  }
  if (payload.teamTransportMember) {
    const mission = await tx.efetivoMissionPlan.findFirst({ ...OPERATIONAL_MISSION_QUERY, where: { ...OPERATIONAL_MISSION_QUERY.where, projectId: workflow.projectId } });
    if (!mission?.allocations?.some(allocation => allocation.collaboratorId === payload.teamTransportMember.collaboratorId)) {
      throw planningError('O colaborador não pertence à equipe atual do projeto.', { code: 'PROJECT_WORKFLOW_TEAM_TRANSPORT_MEMBER_INVALID' });
    }
    const overrides = { ...plan.teamTransportOverrides };
    const { collaboratorId, mode, vehicleType } = payload.teamTransportMember;
    if (mode === null) delete overrides[collaboratorId];
    else overrides[collaboratorId] = { mode, vehicleType: publicTransportVehicleType(mode, vehicleType) };
    plan.teamTransportOverrides = overrides;
  }
  if (payload.teamTransportApplyAll) {
    if (!plan.teamTransportMode || !Number.isInteger(plan.teamTransportQuantity) || plan.teamTransportQuantity < 1 || ((plan.teamTransportMode === 'OWN' || plan.teamTransportMode === 'THIRD_PARTY') && !publicTransportVehicleType(plan.teamTransportMode, plan.teamTransportVehicleType))) {
      throw planningError('Selecione o transporte e a quantidade antes de aplicar à equipe.', { code: 'PROJECT_WORKFLOW_TEAM_TRANSPORT_INCOMPLETE' });
    }
    plan.teamTransportOverrides = {};
  }
  if (plan.teamTransportDefined === false) {
    plan.teamTransportMode = null;
    plan.teamTransportVehicleType = null;
    plan.teamTransportQuantity = null;
    plan.teamTransportOverrides = {};
  } else if (!PROJECT_WORKFLOW_TRANSPORT_VEHICLE_TYPES[plan.teamTransportMode]) {
    plan.teamTransportVehicleType = null;
  }
  if (plan.freightDefined === false) {
    plan.freightMode = null;
    plan.freightVehicleType = null;
    plan.freightQuantity = null;
    plan.freightDepartureDate = null;
    plan.freightDepartureTime = null;
  } else if (plan.freightMode === 'RENTAL') {
    plan.freightVehicleType = null;
  }
  if (plan.lodgingRequestedDate && plan.lodgingConfirmedDate && plan.lodgingConfirmedDate < plan.lodgingRequestedDate) {
    throw planningError('A confirmação da hospedagem não pode ser anterior à solicitação.', {
      code: 'PROJECT_WORKFLOW_LODGING_DATE_INVALID'
    });
  }
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data: { travelPlan: plan } });
}

async function applyTeamMemberCheck(tx, workflow, payload, context) {
  const mission = await tx.efetivoMissionPlan.findFirst({
    where: {
      projectId: workflow.projectId,
      deletedAt: null,
      scheduleStatus: { not: 'CANCELLED' },
      plan: { kind: 'OFFICIAL', status: 'ACTIVE' }
    },
    select: {
      allocations: {
        where: { collaboratorId: payload.collaboratorId, deletedAt: null },
        select: { id: true },
        take: 1
      }
    }
  });
  if (!mission?.allocations?.length) {
    throw planningError('O colaborador não pertence à equipe definitiva atual.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_TEAM_MEMBER_INVALID'
    });
  }
  await tx.projectWorkflowTeamMemberCheck.upsert({
    where: {
      projectId_collaboratorId_key: {
        projectId: workflow.projectId,
        collaboratorId: payload.collaboratorId,
        key: payload.key
      }
    },
    create: {
      projectId: workflow.projectId,
      collaboratorId: payload.collaboratorId,
      key: payload.key,
      status: payload.status,
      source: 'MANUAL',
      updatedByUserId: context.actorUserId || null
    },
    update: {
      status: payload.status,
      source: 'MANUAL',
      sourceRecordId: null,
      sourceUpdatedAt: null,
      updatedByUserId: context.actorUserId || null
    }
  });
}

async function applyPreparationItemCheck(tx, workflow, payload, context) {
  const definitions = PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS[payload.itemType] || [];
  if (!definitions.some(item => item.key === payload.key)) {
    throw planningError('O controle não pertence a este tipo de item.', {
      statusCode: 400,
      code: 'PROJECT_WORKFLOW_PREPARATION_ITEM_CHECK_INVALID'
    });
  }
  let selected = false;
  if (payload.itemType === 'MATERIAL') {
    selected = Array.isArray(workflow.supplyPlan) && workflow.supplyPlan.some(item => item.id === payload.itemId);
  } else {
    const plans = workflow.equipmentCategoryPlans || [];
    selected = plans.some(plan => Array.isArray(plan.equipmentIds) && plan.equipmentIds.includes(payload.itemId));
    const legacyCategoryIds = plans
      .filter(plan => !Array.isArray(plan.equipmentIds) || plan.equipmentIds.length === 0)
      .map(plan => plan.categoryId);
    if (!selected && legacyCategoryIds.length && tx.companyEquipment?.findFirst) {
      selected = Boolean(await tx.companyEquipment.findFirst({
        where: { id: payload.itemId, isActive: true, categoryId: { in: legacyCategoryIds } },
        select: { id: true }
      }));
    }
  }
  if (!selected) {
    throw planningError('O item não pertence ao planejamento atual do projeto.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_PREPARATION_ITEM_INVALID'
    });
  }
  await tx.projectWorkflowPreparationItemCheck.upsert({
    where: {
      projectId_itemType_itemId_key: {
        projectId: workflow.projectId,
        itemType: payload.itemType,
        itemId: payload.itemId,
        key: payload.key
      }
    },
    create: {
      projectId: workflow.projectId,
      itemType: payload.itemType,
      itemId: payload.itemId,
      key: payload.key,
      status: payload.status,
      updatedByUserId: context.actorUserId || null
    },
    update: {
      status: payload.status,
      updatedByUserId: context.actorUserId || null
    }
  });
}

async function applyClientAttendance(tx, workflow, payload, context, now) {
  await tx.projectWorkflowClientRelease.upsert({
    where: { projectId_key: { projectId: workflow.projectId, key: 'ATTENDANCE_CONFIRMATION' } },
    create: {
      projectId: workflow.projectId,
      key: 'ATTENDANCE_CONFIRMATION',
      attendanceDate: utcDate(payload.attendanceDate),
      attendanceConfirmedAt: now,
      source: 'MANUAL',
      updatedByUserId: context.actorUserId || null
    },
    update: {
      attendanceDate: utcDate(payload.attendanceDate),
      attendanceConfirmedAt: now,
      source: 'MANUAL',
      sourceRecordId: null,
      sourceUpdatedAt: null,
      updatedByUserId: context.actorUserId || null
    }
  });
}

// A edição pontual do e-mail (key === CUSTOMER_REGISTRATION) reenvia o aviso para o novo endereço, e opcionalmente
// atualiza o padrão global; os demais itens seguem o fluxo simples de sempre (sem e-mail).
async function applyClientRelease(tx, workflow, payload, context) {
  const isCustomerRegistration = payload.key === PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.key;
  let resolvedEmail = null;
  if (isCustomerRegistration && payload.notificationEmail) {
    resolvedEmail = payload.notificationEmail.trim();
    if (payload.makeDefaultEmail) {
      await setNotificationEmailSetting('PROJECT_WORKFLOW_CLIENT_REGISTRATION', resolvedEmail, context.actorUserId || null, tx);
    }
  }
  await tx.projectWorkflowClientRelease.upsert({
    where: { projectId_key: { projectId: workflow.projectId, key: payload.key } },
    create: {
      projectId: workflow.projectId,
      key: payload.key,
      requested: payload.requested,
      requestedAt: payload.requestedAt ? utcDate(payload.requestedAt) : null,
      requestedTo: resolvedEmail || payload.requestedTo || null,
      completed: payload.completed,
      completedAt: payload.completedAt ? utcDate(payload.completedAt) : null,
      source: 'MANUAL',
      updatedByUserId: context.actorUserId || null
    },
    update: {
      requested: payload.requested,
      requestedAt: payload.requestedAt ? utcDate(payload.requestedAt) : null,
      ...(resolvedEmail
        ? { requestedTo: resolvedEmail }
        : Object.hasOwn(payload, 'requestedTo') ? { requestedTo: payload.requestedTo || null } : {}),
      completed: payload.completed,
      completedAt: payload.completedAt ? utcDate(payload.completedAt) : null,
      source: 'MANUAL',
      sourceRecordId: null,
      sourceUpdatedAt: null,
      updatedByUserId: context.actorUserId || null
    }
  });
  // Só reenvia se a solicitação continua de pé; se o item foi resetado (`requested: false`), a correção do
  // e-mail fica só registrada para a próxima vez.
  return resolvedEmail && payload.requested ? { email: resolvedEmail } : null;
}

// A resposta "Sim" solicita o cadastro no cliente (data automática) e agenda o aviso por e-mail ao Administrativo;
// "Não" reverte a solicitação, preservando o e-mail já usado para uma eventual nova solicitação.
// "Sim" só pré-preenche o e-mail (padrão global, se o projeto ainda não tiver um específico) para o campo já vir
// preenchido; não solicita nem envia nada sozinho — quem dispara é o botão "Solicitar cadastro" (`client_release`),
// que também vale para reenviar depois de corrigir o e-mail.
async function applyClientRegistrationCriticalAnswer(tx, workflow, payload, context) {
  const releaseKey = PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.key;
  if (!payload.answer) {
    await tx.projectWorkflowClientRelease.upsert({
      where: { projectId_key: { projectId: workflow.projectId, key: releaseKey } },
      create: { projectId: workflow.projectId, key: releaseKey, requested: false, completed: false, source: 'MANUAL', updatedByUserId: context.actorUserId || null },
      update: {
        requested: false,
        requestedAt: null,
        completed: false,
        completedAt: null,
        source: 'MANUAL',
        updatedByUserId: context.actorUserId || null
      }
    });
    return null;
  }
  const existing = await tx.projectWorkflowClientRelease.findUnique({
    where: { projectId_key: { projectId: workflow.projectId, key: releaseKey } }
  });
  if (!existing?.requestedTo) {
    const defaultEmail = await getNotificationEmailSetting('PROJECT_WORKFLOW_CLIENT_REGISTRATION', tx);
    if (defaultEmail) {
      await tx.projectWorkflowClientRelease.upsert({
        where: { projectId_key: { projectId: workflow.projectId, key: releaseKey } },
        create: { projectId: workflow.projectId, key: releaseKey, requested: false, completed: false, requestedTo: defaultEmail, source: 'MANUAL', updatedByUserId: context.actorUserId || null },
        update: { requestedTo: defaultEmail, updatedByUserId: context.actorUserId || null }
      });
    }
  }
  return null;
}

// Pergunta crítica ("É necessário cadastro da Filtrovali junto ao cliente?") que aciona a solicitação e o aviso
// por e-mail — chave diferente da liberação que ela controla (PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE).
const CLIENT_REGISTRATION_CRITICAL_QUESTION_KEY = 'CLIENT_REGISTRATION';

async function applyCriticalAnswer(tx, workflow, payload, context) {
  await tx.projectWorkflowCriticalAnswer.upsert({
    where: { projectId_key: { projectId: workflow.projectId, key: payload.key } },
    create: { projectId: workflow.projectId, key: payload.key, answer: payload.answer, updatedByUserId: context.actorUserId || null },
    update: { answer: payload.answer, updatedByUserId: context.actorUserId || null }
  });
  if (payload.key === CLIENT_REGISTRATION_CRITICAL_QUESTION_KEY) {
    return applyClientRegistrationCriticalAnswer(tx, workflow, payload, context);
  }
  const question = PROJECT_WORKFLOW_CRITICAL_QUESTIONS.find(item => item.key === payload.key);
  if (question.createsIssue === false) return null;
  if (!payload.answer) {
    await tx.projectWorkflowIssue.updateMany({
      where: { projectId: workflow.projectId, sourceQuestion: payload.key },
      data: { status: 'RESOLVED' }
    });
    return;
  }
  await tx.projectWorkflowIssue.upsert({
    where: { projectId_sourceQuestion: { projectId: workflow.projectId, sourceQuestion: payload.key } },
    create: {
      projectId: workflow.projectId,
      sourceQuestion: payload.key,
      description: question.issueDescription,
      area: question.area,
      criticality: 'HIGH',
      status: 'OPEN'
    },
    update: { status: 'OPEN' }
  });
}

async function applyClientContactCheck(tx, workflow, payload, now) {
  const raw = workflow.clientContactChecklist && typeof workflow.clientContactChecklist === 'object' && !Array.isArray(workflow.clientContactChecklist)
    ? workflow.clientContactChecklist
    : {};
  const checklist = { ...raw };
  checklist[payload.key] = {
    answer: payload.answer,
    note: Object.hasOwn(payload, 'note') ? (payload.note || null) : (checklist[payload.key]?.note || null),
    updatedAt: dateKey(now)
  };
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data: { clientContactChecklist: checklist } });
}

async function applyAnalysisContact(tx, workflow, payload) {
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: {
      analysisClientContactMade: payload.made,
      analysisClientContactName: payload.made ? payload.contactName : null,
      analysisClientContactPhone: payload.made ? payload.contactPhone : null,
      analysisClientContactDate: payload.made && payload.contactDate ? utcDate(payload.contactDate) : null
    }
  });
}

async function applyAnalysisSchedule(tx, workflow, payload) {
  const start = payload.plannedExecutionStartDate || null;
  const end = payload.plannedExecutionEndDate || null;
  const mobilization = dateKey(workflow.plannedMobilizationDate);
  if (!isHeadquartersWorkflow(workflow) && start && mobilization && start < mobilization) {
    throw planningError('O início da execução não pode ser anterior à mobilização prevista.', {
      code: 'INVALID_PROJECT_WORKFLOW_EXECUTION_SCHEDULE'
    });
  }
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: {
      plannedExecutionStartDate: start ? utcDate(start) : null,
      plannedExecutionEndDate: end ? utcDate(end) : null
    }
  });
}

function normalizeScheduleConfirmation(workflow) {
  const value = workflow?.commercialScheduleConfirmation;
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

// Editável a qualquer momento (mesmo padrão de analysis_schedule) enquanto não existe integração com o CRM.
// Não mexe na confirmação: se a data mudar, `commercialScheduleConfirmationStatus` detecta sozinha que o valor
// confirmado ficou desatualizado (ver rules.js).
async function applyCommercialDates(tx, workflow, payload) {
  const data = {};
  if (Object.hasOwn(payload, 'expectedMobilizationDate')) data.commercialExpectedMobilizationDate = payload.expectedMobilizationDate ? utcDate(payload.expectedMobilizationDate) : null;
  if (Object.hasOwn(payload, 'expectedStartDate')) data.commercialExpectedStartDate = payload.expectedStartDate ? utcDate(payload.expectedStartDate) : null;
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
}

// D-15: "Sim, continua igual" (sem `date`) confirma o valor atual; "Não, mudou" (com `date`) corrige a data
// comercial estimada e já confirma o novo valor — a correção em si já é a confirmação.
async function applyCommercialScheduleConfirm(tx, workflow, payload, now) {
  const isStart = payload.field === 'START';
  const dateField = isStart ? 'commercialExpectedStartDate' : 'commercialExpectedMobilizationDate';
  const data = {};
  let confirmedValue;
  if (Object.hasOwn(payload, 'date')) {
    data[dateField] = payload.date ? utcDate(payload.date) : null;
    confirmedValue = payload.date || null;
  } else {
    confirmedValue = dateKey(workflow[dateField]);
  }
  const confirmation = normalizeScheduleConfirmation(workflow);
  const today = dateKey(now);
  if (isStart) {
    confirmation.startConfirmedAt = today;
    confirmation.startConfirmedValue = confirmedValue;
  } else {
    confirmation.mobilizationConfirmedAt = today;
    confirmation.mobilizationConfirmedValue = confirmedValue;
  }
  data.commercialScheduleConfirmation = confirmation;
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
}

async function applyAnalysisCriticality(tx, workflow, payload) {
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: {
      isCritical: payload.isCritical,
      preparationLeadTimeDays: payload.isCritical ? payload.preparationLeadTimeDays : 15
    }
  });
}

// A resposta muda o fluxo do projeto; por isso só é editável até o fim do Planejamento D-30. Vale a etapa real
// do projeto, não a etapa em correção.
function assertHeadquartersEditable(workflow) {
  if (!PROJECT_WORKFLOW_HEADQUARTERS_EDITABLE_STAGES.includes(workflow.stage)) {
    throw planningError('Sede ou campo só pode ser alterado até o fim do Planejamento da mobilização.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_HEADQUARTERS_LOCKED'
    });
  }
}

async function applyAnalysisLocation(tx, workflow, payload) {
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { executedAtHeadquarters: payload.executedAtHeadquarters }
  });
}

function assertPlanningStage(workflow) {
  if (workflow.stage !== 'MOBILIZATION_PLANNING') {
    throw planningError('A definição estruturada de recursos pertence ao Planejamento da mobilização.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_RESOURCE_PLANNING_STAGE_REQUIRED'
    });
  }
}

function assertInitialAnalysisStage(workflow) {
  if (workflow.stage !== 'INITIAL_ANALYSIS') {
    throw planningError('A classificação da obra pertence à Análise inicial.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_INITIAL_ANALYSIS_STAGE_REQUIRED'
    });
  }
}

function assertResourcePlanningEditable(workflow, action, context) {
  assertPlanningStage(workflow);
  const rolesByAction = {
    team_plan: ['efetivo:operations'],
    equipment_plan: ['efetivo:assets'],
    supply_plan: ['efetivo:supplies'],
    logistics_plan: ['efetivo:operations']
  };
  if (!canEditWorkflow(workflow, context) && !canEditEfetivoChecklistArea(context.user, rolesByAction[action] || [])) {
    throw planningError('A alteração deste planejamento é restrita ao Líder, gestor ou área responsável.', {
      statusCode: 403,
      code: 'PROJECT_WORKFLOW_RESOURCE_PLANNING_EDIT_FORBIDDEN'
    });
  }
}

async function applyTeamPlan(tx, workflow, payload) {
  assertPlanningStage(workflow);
  await tx.projectWorkflowTeamDemand.deleteMany({ where: { projectId: workflow.projectId } });
  if (payload.defined) {
    const roleIds = payload.demands.map(item => item.jobRoleId);
    const roles = await tx.jobRole.findMany({
      where: { id: { in: roleIds }, isActive: true, ...jobRoleVisibilityWhere('EFETIVO') },
      select: { id: true }
    });
    if (roles.length !== roleIds.length) {
      throw planningError('A equipe contém cargo inexistente, inativo ou não operacional.', {
        code: 'PROJECT_WORKFLOW_TEAM_ROLE_INVALID'
      });
    }
    await tx.projectWorkflowTeamDemand.createMany({
      data: payload.demands.map(item => ({ projectId: workflow.projectId, ...item }))
    });
  }
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { teamPlanDefined: payload.defined }
  });
}

async function applyEquipmentPlan(tx, workflow, payload) {
  assertPlanningStage(workflow);
  await tx.projectWorkflowEquipmentCategoryPlan.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflowPreparationItemCheck.deleteMany({ where: { projectId: workflow.projectId, itemType: 'EQUIPMENT' } });
  if (payload.defined) {
    const categoryIds = payload.selections.map(item => item.categoryId);
    const categories = await tx.equipmentCategory.findMany({
      where: { id: { in: categoryIds }, isActive: true },
      select: {
        id: true,
        equipment: {
          where: { isActive: true },
          select: { id: true }
        }
      }
    });
    if (categories.length !== categoryIds.length) {
      throw planningError('A seleção contém categoria de equipamento inexistente ou inativa.', {
        code: 'PROJECT_WORKFLOW_EQUIPMENT_CATEGORY_INVALID'
      });
    }
    const categoryById = new Map(categories.map(category => [category.id, new Set(category.equipment.map(item => item.id))]));
    const hasInvalidEquipment = payload.selections.some(selection => (
      selection.equipmentIds.some(equipmentId => !categoryById.get(selection.categoryId)?.has(equipmentId))
    ));
    if (hasInvalidEquipment) {
      throw planningError('A seleção contém equipamento inexistente, inativo ou pertencente a outra categoria.', {
        code: 'PROJECT_WORKFLOW_EQUIPMENT_INVALID'
      });
    }
    await tx.projectWorkflowEquipmentCategoryPlan.createMany({
      data: payload.selections.map(selection => ({
        projectId: workflow.projectId,
        categoryId: selection.categoryId,
        equipmentIds: selection.equipmentIds,
        exceptionReasons: Object.fromEntries((selection.exceptions || []).map(item => [item.equipmentId, item.reason]))
      }))
    });
  }
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { equipmentPlanDefined: payload.defined }
  });
}

async function applySupplyPlan(tx, workflow, payload) {
  assertPlanningStage(workflow);
  await tx.projectWorkflowPreparationItemCheck.deleteMany({ where: { projectId: workflow.projectId, itemType: 'MATERIAL' } });
  const stockIds = payload.items.map(item => item.stockItemId).filter(Boolean);
  const stockItems = stockIds.length
    ? await tx.stockItem.findMany({
      where: { id: { in: stockIds }, isActive: true, type: { in: ['FILTRO', 'PRODUTO_QUIMICO'] } },
      select: { id: true, type: true, name: true, unitLabel: true }
    })
    : [];
  if (stockItems.length !== stockIds.length) {
    throw planningError('A seleção contém item inexistente, inativo ou indisponível para planejamento.', {
      code: 'PROJECT_WORKFLOW_SUPPLY_INVALID'
    });
  }
  const stockById = new Map(stockItems.map(item => [item.id, item]));
  const items = payload.defined ? payload.items.map(item => {
    const stockItem = item.stockItemId ? stockById.get(item.stockItemId) : null;
    return {
      id: item.id,
      stockItemId: stockItem?.id || null,
      type: stockItem?.type || item.type,
      name: stockItem?.name || item.name,
      unitLabel: stockItem?.unitLabel || item.unitLabel,
      requiredQuantity: item.requiredQuantity,
      requestedAt: item.requestedAt || null,
      purchasedAt: item.purchasedAt || null,
      reservationExceptionReason: item.reservationExceptionReason || null
    };
  }) : [];
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { supplyPlanDefined: payload.defined, supplyPlan: items }
  });
}

async function applyLogisticsPlan(tx, workflow, payload) {
  assertPlanningStage(workflow);
  const lodgingRequired = payload.lodgingRequired === true;
  const lodgingRequested = lodgingRequired && payload.lodgingRequested === true;
  const logisticsPlan = {
    vehicleRequired: payload.vehicleRequired,
    vehicleQuantity: payload.vehicleRequired === true ? payload.vehicleQuantity : null,
    vehicleType: payload.vehicleRequired === true ? payload.vehicleType : null,
    freightRequired: payload.freightRequired,
    lodgingRequired: payload.lodgingRequired,
    lodgingPeopleCount: lodgingRequired ? payload.lodgingPeopleCount : null,
    lodgingExpectedDate: lodgingRequired ? payload.lodgingExpectedDate || dateKey(workflow.plannedMobilizationDate) : null,
    lodgingRequested: lodgingRequired ? payload.lodgingRequested : null,
    lodgingRequestedAt: lodgingRequested ? payload.lodgingRequestedAt : null,
    lodgingCompletedAt: lodgingRequested ? payload.lodgingCompletedAt : null
  };
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { logisticsPlan }
  });
}

async function documentationRequirementForProject(tx, projectId, requirementId) {
  const requirement = await tx.projectWorkflowDocumentationRequirement.findFirst({
    where: { id: requirementId, category: { projectId } }
  });
  if (!requirement) throw notFound('Requisito documental não encontrado neste projeto.');
  return requirement;
}

function documentationSnapshot(requirement) {
  return {
    name: requirement.name,
    status: requirement.status,
    requestedAt: dateKey(requirement.requestedAt),
    confirmedAt: dateKey(requirement.confirmedAt),
    archivedAt: requirement.archivedAt instanceof Date ? requirement.archivedAt.toISOString() : requirement.archivedAt || null
  };
}

async function recordDocumentationHistory(tx, requirementId, actorUserId, before, after) {
  await tx.projectWorkflowDocumentationHistory.create({
    data: { requirementId, actorUserId: actorUserId || null, changes: { before, after } }
  });
}

async function applyDocumentationCategory(tx, workflow, payload, context) {
  await tx.projectWorkflowDocumentationCategory.upsert({
    where: { projectId_type: { projectId: workflow.projectId, type: payload.type } },
    create: { projectId: workflow.projectId, type: payload.type, required: payload.required, updatedByUserId: context.actorUserId || null },
    update: { required: payload.required, updatedByUserId: context.actorUserId || null }
  });
}

async function applyCollaboratorDocuments(tx, workflow, payload) {
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { collaboratorDocumentRequirements: normalizeCollaboratorDocumentRequirements(payload.items) }
  });
}

async function applyDocumentationRequirementCreate(tx, workflow, payload, context) {
  const category = await tx.projectWorkflowDocumentationCategory.upsert({
    where: { projectId_type: { projectId: workflow.projectId, type: payload.type } },
    create: { projectId: workflow.projectId, type: payload.type, required: true, updatedByUserId: context.actorUserId || null },
    update: { required: true, updatedByUserId: context.actorUserId || null }
  });
  const requirement = await tx.projectWorkflowDocumentationRequirement.create({
    data: {
      categoryId: category.id,
      name: payload.name,
      createdByUserId: context.actorUserId || null,
      updatedByUserId: context.actorUserId || null
    }
  });
  await recordDocumentationHistory(tx, requirement.id, context.actorUserId, null, documentationSnapshot(requirement));
}

async function applyDocumentationRequirementUpdate(tx, workflow, payload, context) {
  const requirement = await documentationRequirementForProject(tx, workflow.projectId, payload.requirementId);
  const before = documentationSnapshot(requirement);
  const status = payload.status || requirement.status;
  let requestedAt = Object.hasOwn(payload, 'requestedAt') ? payload.requestedAt : dateKey(requirement.requestedAt);
  let confirmedAt = Object.hasOwn(payload, 'confirmedAt') ? payload.confirmedAt : dateKey(requirement.confirmedAt);
  if (status === 'PENDING') {
    requestedAt = null;
    confirmedAt = null;
  } else if (status === 'REQUESTED') {
    confirmedAt = null;
  }
  if (status !== 'PENDING' && !requestedAt) {
    throw planningError('Informe a data em que a solicitação foi feita.', { code: 'PROJECT_WORKFLOW_DOCUMENTATION_REQUEST_DATE_REQUIRED' });
  }
  if (status === 'CONFIRMED' && !confirmedAt) {
    throw planningError('Informe a data da confirmação.', { code: 'PROJECT_WORKFLOW_DOCUMENTATION_CONFIRMATION_DATE_REQUIRED' });
  }
  if (requestedAt && confirmedAt && requestedAt > confirmedAt) {
    throw planningError('A confirmação não pode ser anterior à solicitação.', { code: 'PROJECT_WORKFLOW_DOCUMENTATION_DATE_ORDER_INVALID' });
  }
  const updated = await tx.projectWorkflowDocumentationRequirement.update({
    where: { id: requirement.id },
    data: {
      ...(payload.name ? { name: payload.name } : {}),
      status,
      requestedAt: requestedAt ? utcDate(requestedAt) : null,
      confirmedAt: confirmedAt ? utcDate(confirmedAt) : null,
      updatedByUserId: context.actorUserId || null
    }
  });
  await recordDocumentationHistory(tx, requirement.id, context.actorUserId, before, documentationSnapshot(updated));
}

async function applyDocumentationRequirementArchive(tx, workflow, payload, context, now) {
  const requirement = await documentationRequirementForProject(tx, workflow.projectId, payload.requirementId);
  const before = documentationSnapshot(requirement);
  const updated = await tx.projectWorkflowDocumentationRequirement.update({
    where: { id: requirement.id },
    data: { archivedAt: payload.archived ? now : null, updatedByUserId: context.actorUserId || null }
  });
  await recordDocumentationHistory(tx, requirement.id, context.actorUserId, before, documentationSnapshot(updated));
}

async function applyIssue(tx, workflow, payload) {
  const issue = await tx.projectWorkflowIssue.findFirst({ where: { id: payload.issueId, projectId: workflow.projectId } });
  if (!issue) throw notFound('Pendência não encontrada neste projeto.');
  await tx.projectWorkflowIssue.update({
    where: { id: issue.id },
    data: {
      description: payload.description,
      ownerName: payload.ownerName || null,
      requiredLeadTimeDays: payload.requiredLeadTimeDays,
      dueDate: payload.dueDate ? utcDate(payload.dueDate) : null,
      criticality: payload.criticality,
      status: payload.status
    }
  });
}

const RESOURCE_CONFLICT_STAGES = ['MOBILIZATION_PLANNING', 'PREPARATION', 'MOBILIZATION'];

// Ao mudar a mobilização prevista, reavalia a equipe e os equipamentos já definidos para a nova data.
// Incompatibilidades viram pendências críticas (e um aviso por e-mail); quando somem, a pendência é resolvida.
async function refreshResourceConflicts(tx, workflow, payload, context) {
  // Na Sede não há mobilização em campo: a data de mobilização do handover não gera incompatibilidade de recursos.
  if (isHeadquartersWorkflow(workflow)) return null;
  const newDate = payload.plannedMobilizationDate || null;
  if (!newDate || newDate === dateKey(workflow.plannedMobilizationDate)) return null;
  const current = await tx.projectWorkflow.findUnique({ where: { projectId: workflow.projectId }, include: WORKFLOW_INCLUDE });
  if (!current || !RESOURCE_CONFLICT_STAGES.includes(current.stage)) return null;
  if (current.teamPlanDefined !== true && current.equipmentPlanDefined !== true) return null;
  const planning = await loadProjectWorkflowResourcePlanning(tx, current);
  const detected = detectResourceConflicts(planning, planning.referenceDate);
  const { notify, resolved } = await syncResourceConflictIssues(tx, current, detected, planning.referenceDate);
  if (notify.length || resolved.length) {
    await recordEvent(tx, workflow.projectId, context.actorUserId, 'WORKFLOW_RESOURCE_CONFLICTS', {
      plannedMobilizationDate: newDate,
      conflicts: notify.map(item => item.type),
      resolved
    });
  }
  return notify.length ? { conflicts: notify } : null;
}

async function applyAccept(tx, workflow, context, now) {
  if (workflow.leaderUserId !== context.actorUserId) {
    throw planningError('Somente o Líder de Projetos designado pode confirmar o recebimento.', { statusCode: 403, code: 'PROJECT_WORKFLOW_LEADER_REQUIRED' });
  }
  const issues = handoverGateIssues(workflow);
  if (issues.length) {
    throw planningError('Conclua o handover antes de assumir o projeto.', {
      code: 'PROJECT_WORKFLOW_HANDOVER_INCOMPLETE',
      issues: issues.map(message => ({ message }))
    });
  }
  await tx.projectWorkflow.update({
    where: { projectId: workflow.projectId },
    data: { acceptedAt: now, stage: 'INITIAL_ANALYSIS' }
  });
}

async function applyStage(tx, workflow, payload, now, context, dependencies) {
  if (workflow.stage === 'FINISHED' && payload.stage === 'FINAL_MEASUREMENT' && !payload.reason?.trim()) {
    throw planningError('Informe uma justificativa para reabrir o projeto.', {
      code: 'PROJECT_WORKFLOW_REOPEN_REASON_REQUIRED'
    });
  }
  const projectDates = payload.stage === 'POST_JOB'
    ? await tx.project.findUnique({ where: { id: workflow.projectId }, select: { demobilizationDate: true } })
    : null;
  const issues = projectWorkflowTransitionIssues({
    ...workflow,
    ...(payload.stage === 'EXECUTION' && payload.reportRecipients ? { project: { ...workflow.project, ...payload.reportRecipients } } : {}),
    demobilizationDate: projectDates?.demobilizationDate || null
  }, payload.stage);
  if (issues.length) {
    throw planningError('Não é possível avançar para esta etapa.', {
      code: 'PROJECT_WORKFLOW_STAGE_BLOCKED',
      issues: issues.map(message => ({ message }))
    });
  }
  let reportTeam = [];
  if (payload.stage === 'EXECUTION') {
    if (!payload.startDate) {
      throw planningError('Confirme a data de início real da execução.', {
        code: 'PROJECT_WORKFLOW_EXECUTION_START_REQUIRED'
      });
    }
    const mobilizationDate = isHeadquartersWorkflow(workflow) ? null : dateKey(workflow.actualMobilizationDate);
    if (payload.startDate > todayKey(now) || (mobilizationDate && payload.startDate < mobilizationDate)) {
      throw planningError('O início real deve ser uma data já ocorrida e não pode ser anterior à mobilização efetiva.', {
        code: 'INVALID_PROJECT_WORKFLOW_EXECUTION_START'
      });
    }
    const mission = await tx.efetivoMissionPlan.findFirst({
      where: { ...OPERATIONAL_MISSION_QUERY.where, projectId: workflow.projectId },
      orderBy: OPERATIONAL_MISSION_QUERY.orderBy,
      select: OPERATIONAL_MISSION_QUERY.select
    });
    reportTeam = validateMissionReportOperator(mission, payload.operatorId);
    if (payload.reportRecipients) {
      await saveProjectReportRecipients(tx, workflow.projectId, payload.reportRecipients, dependencies);
    }
  }
  // Voltar para a Preparação (da Mobilização em campo, ou da Execução na Sede) devolve a missão a Stand by:
  // sem "Pronto para mobilizar", essa é a única forma de sair de uma etapa operacional de volta à Preparação.
  const synchronizesOperationalStage = ['MOBILIZATION', 'EXECUTION', 'DEMOBILIZATION', 'POST_JOB', 'FINAL_MEASUREMENT', 'FINISHED'].includes(payload.stage)
    || (payload.stage === 'PREPARATION' && ['MOBILIZATION', 'EXECUTION'].includes(workflow.stage));
  if (synchronizesOperationalStage) {
    await (dependencies.synchronizeOfficialMissionStage || synchronizeOfficialMissionStage)(
      tx,
      workflow.projectId,
      payload.stage,
      context
    );
  }
  if (payload.stage === 'EXECUTION') {
    await assignMissionReportTeam(tx, workflow.projectId, payload.operatorId, reportTeam, payload.startDate, workflow.plannerUserId);
  }
  const data = { stage: payload.stage };
  if (payload.stage === 'FINISHED') {
    data.closedAt = now;
    data.closedByUserId = context.actorUserId || null;
  } else if (workflow.stage === 'FINISHED') {
    data.closedAt = null;
    data.closedByUserId = null;
  }
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data });
  await synchronizeProjectReportArchive(tx, workflow.projectId, workflow.stage, payload.stage, now);
}

async function applyPostJob(tx, workflow, payload, context, dependencies, now) {
  if (workflow.stage !== 'POST_JOB') {
    throw planningError('O fechamento técnico só pode ser registrado durante o Pós-job.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_POST_JOB_STAGE_REQUIRED'
    });
  }
  const project = await tx.project.findUnique({
    where: { id: workflow.projectId },
    select: {
      id: true,
      name: true,
      plannedServices: { select: { serviceType: true }, orderBy: { order: 'asc' } }
    }
  });
  if (!project) throw notFound('Projeto não encontrado.');
  const current = workflow.postJob || null;
  const data = {};
  if (Object.hasOwn(payload, 'meetingDate')) data.meetingDate = payload.meetingDate ? utcDate(payload.meetingDate) : null;
  for (const field of POST_JOB_FIELDS) {
    if (Object.hasOwn(payload, field)) data[field] = payload[field] || null;
  }
  const serviceTypes = projectServiceTypes(project);
  const merged = {
    ...current,
    ...data,
    meetingDate: Object.hasOwn(data, 'meetingDate') ? data.meetingDate : current?.meetingDate || null
  };
  const qualityRecordId = await (dependencies.synchronizePostJobQualityRecord || synchronizePostJobQualityRecord)(tx, {
    projectId: workflow.projectId,
    qualityRecordId: current?.qualityRecordId || null,
    postJob: merged,
    serviceTypes,
    actorUserId: context.actorUserId || null,
    now
  });
  await tx.projectWorkflowPostJob.upsert({
    where: { projectId: workflow.projectId },
    create: {
      projectId: workflow.projectId,
      ...data,
      serviceTypes,
      qualityRecordId,
      createdByUserId: context.actorUserId || null,
      updatedByUserId: context.actorUserId || null
    },
    update: {
      ...data,
      serviceTypes,
      qualityRecordId,
      updatedByUserId: context.actorUserId || null
    }
  });
}

function validateMergedMeasurement(measurement) {
  const executed = decimalNumber(measurement.executedAmount);
  const measured = decimalNumber(measurement.measuredAmount);
  const approved = decimalNumber(measurement.approvedAmount);
  const issues = [];
  if (executed != null && measured != null && measured > executed) issues.push('O valor medido não pode ser maior que o executado');
  if (measured != null && approved != null && approved > measured) issues.push('O valor aprovado não pode ser maior que o medido');
  const preparedAt = dateKey(measurement.preparedAt);
  const sentAt = dateKey(measurement.sentAt);
  const approvedAt = dateKey(measurement.approvedAt);
  if (preparedAt && sentAt && preparedAt > sentAt) issues.push('A data de envio não pode ser anterior à preparação');
  if (sentAt && approvedAt && sentAt > approvedAt) issues.push('A data de aprovação não pode ser anterior ao envio');
  if (preparedAt && approvedAt && preparedAt > approvedAt) issues.push('A data de aprovação não pode ser anterior à preparação');
  if (issues.length) {
    throw planningError('Revise os dados da medição.', {
      code: 'PROJECT_WORKFLOW_MEASUREMENT_INVALID',
      issues: issues.map(message => ({ message }))
    });
  }
}

async function applyMeasurement(tx, workflow, payload, context) {
  if (workflow.stage !== 'FINAL_MEASUREMENT') {
    throw planningError('A medição só pode ser registrada durante Documentação / medição.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_MEASUREMENT_STAGE_REQUIRED'
    });
  }
  const data = {};
  for (const field of MEASUREMENT_TEXT_FIELDS) {
    if (Object.hasOwn(payload, field)) data[field] = payload[field] || null;
  }
  for (const field of MEASUREMENT_AMOUNT_FIELDS) {
    if (Object.hasOwn(payload, field)) data[field] = payload[field];
  }
  for (const field of MEASUREMENT_DATE_FIELDS) {
    if (Object.hasOwn(payload, field)) data[field] = payload[field] ? utcDate(payload[field]) : null;
  }
  validateMergedMeasurement({ ...(workflow.measurement || {}), ...data });
  await tx.projectWorkflowMeasurement.upsert({
    where: { projectId: workflow.projectId },
    create: {
      projectId: workflow.projectId,
      ...data,
      createdByUserId: context.actorUserId || null,
      updatedByUserId: context.actorUserId || null
    },
    update: { ...data, updatedByUserId: context.actorUserId || null }
  });
}

async function applyMobilization(tx, workflow, payload, context, dependencies) {
  if (workflow.stage !== 'MOBILIZATION') {
    throw planningError('Confirme a data efetiva na etapa Mobilização.', { statusCode: 409, code: 'PROJECT_WORKFLOW_MOBILIZATION_STAGE_REQUIRED' });
  }
  await (dependencies.confirmOfficialMissionMobilization || confirmOfficialMissionMobilization)(tx, workflow.projectId, payload.mobilizationDate, context);
  await tx.project.update({ where: { id: workflow.projectId }, data: { mobilizationDate: utcDate(payload.mobilizationDate) } });
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data: { actualMobilizationDate: utcDate(payload.mobilizationDate) } });
}

async function applyDemobilization(tx, workflow, payload, context, dependencies) {
  if (workflow.stage !== 'DEMOBILIZATION') {
    throw planningError('As datas efetivas só podem ser registradas durante a desmobilização.', {
      statusCode: 409,
      code: 'PROJECT_WORKFLOW_DEMOBILIZATION_STAGE_REQUIRED'
    });
  }
  const project = await tx.project.findUnique({
    where: { id: workflow.projectId },
    select: { id: true, mobilizationDate: true, demobilizationDate: true }
  });
  if (!project) throw notFound('Projeto não encontrado.');
  const fieldCompletionDate = Object.hasOwn(payload, 'fieldCompletionDate')
    ? payload.fieldCompletionDate
    : dateKey(workflow.fieldCompletionDate);
  const returnDate = Object.hasOwn(payload, 'returnDate')
    ? payload.returnDate
    : dateKey(project.demobilizationDate);
  const mobilizationDate = Object.hasOwn(payload, 'mobilizationDate')
    ? payload.mobilizationDate
    : dateKey(project.mobilizationDate);
  if (returnDate && payload.mobilizationDate === null) {
    throw planningError('Informe a mobilização no cronograma antes da desmobilização.', {
      code: 'PROJECT_MOBILIZATION_REQUIRED'
    });
  }
  if (mobilizationDate && returnDate && returnDate < mobilizationDate) {
    throw planningError('A desmobilização não pode ser anterior à mobilização.', {
      code: 'INVALID_PROJECT_WORKFLOW_DEMOBILIZATION'
    });
  }
  if (fieldCompletionDate && returnDate && returnDate < fieldCompletionDate) {
    throw planningError('A desmobilização não pode ser anterior à conclusão de campo.', {
      code: 'INVALID_PROJECT_WORKFLOW_DEMOBILIZATION'
    });
  }
  if (Object.hasOwn(payload, 'mobilizationDate')) {
    if (payload.mobilizationDate && payload.mobilizationDate !== dateKey(workflow.actualMobilizationDate)) {
      await (dependencies.confirmOfficialMissionMobilization || confirmOfficialMissionMobilization)(tx, workflow.projectId, payload.mobilizationDate, context);
    }
    await tx.project.update({
      where: { id: workflow.projectId },
      data: { mobilizationDate: payload.mobilizationDate ? utcDate(payload.mobilizationDate) : null }
    });
    await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data: { actualMobilizationDate: payload.mobilizationDate ? utcDate(payload.mobilizationDate) : null } });
  }
  if (Object.hasOwn(payload, 'returnDate')) {
    await (dependencies.synchronizeOfficialMissionDemobilization || synchronizeOfficialMissionDemobilization)(
      tx,
      workflow.projectId,
      payload.returnDate,
      context
    );
  }
  if (Object.hasOwn(payload, 'fieldCompletionDate')) {
    await tx.projectWorkflow.update({
      where: { projectId: workflow.projectId },
      data: { fieldCompletionDate: payload.fieldCompletionDate ? utcDate(payload.fieldCompletionDate) : null }
    });
  }
}

// Mudança de etapa do Kanban provocada por esta ação, para o aviso por e-mail (stage-notifications.js).
function projectWorkflowStageChange(workflow, payload) {
  if (payload.action === 'accept') return { fromStage: workflow.stage, toStage: 'INITIAL_ANALYSIS' };
  if (payload.action === 'stage') return { fromStage: workflow.stage, toStage: payload.stage, cycleNumber: workflow.cycleNumber || 1 };
  if (payload.action === 'remobilize') {
    return { fromStage: workflow.stage, toStage: 'PREPARATION', remobilization: true, cycleNumber: (workflow.cycleNumber || 1) + 1 };
  }
  return null;
}

export async function updateProjectWorkflow(projectId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const now = dependencies.now || new Date();
  let resourceConflictNotice = null;
  let clientRegistrationNotice = null;
  await runPlanningTransaction(database, async tx => {
    const workflow = await loadWorkflowForMutation(tx, projectId, context);
    const correctionStage = validateCorrectionStage(workflow, payload, context);
    const workflowForMutation = correctionStage ? { ...workflow, stage: correctionStage } : workflow;
    const reopening = workflow.stage === 'FINISHED' && payload.action === 'stage' && payload.stage === 'FINAL_MEASUREMENT';
    if (workflow.stage === 'FINISHED' && !reopening) {
      throw planningError('O projeto está encerrado. Reabra-o para alterar os dados.', {
        statusCode: 409,
        code: 'PROJECT_WORKFLOW_FINISHED_READ_ONLY'
      });
    }
    if (payload.action === 'report_recipients') {
      assertEditable(workflow, context);
      if (!['MOBILIZATION_PLANNING', 'PREPARATION', 'MOBILIZATION', 'EXECUTION'].includes(workflowForMutation.stage)) {
        throw planningError('Cadastre os destinatários durante o planejamento, preparação, mobilização ou execução.', {
          statusCode: 409, code: 'PROJECT_WORKFLOW_REPORT_RECIPIENTS_STAGE_REQUIRED'
        });
      }
    } else if (payload.action === 'checklist') assertChecklistEditable(workflowForMutation, payload.key, context);
    else if (payload.action === 'team_member_check') {
      const definition = PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS.find(item => item.key === payload.key);
      assertPreparationAreaEditable(workflowForMutation, definition?.areaRoles || [], context);
    } else if (payload.action === 'preparation_item_check') {
      const definition = PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS[payload.itemType]?.find(item => item.key === payload.key);
      assertPreparationAreaEditable(workflowForMutation, definition?.areaRoles || [], context);
    } else if (payload.action === 'client_attendance') {
      assertPreparationAreaEditable(workflowForMutation, ['efetivo:operations'], context);
    } else if (payload.action === 'commercial_schedule_confirm') {
      assertPreparationAreaEditable(workflowForMutation, ['efetivo:operations'], context);
    } else if (payload.action === 'client_release') {
      if (payload.key === PROJECT_WORKFLOW_CUSTOMER_REGISTRATION_RELEASE.key) {
        assertCustomerRegistrationEditable(workflowForMutation, context);
      } else {
        const definition = PROJECT_WORKFLOW_CLIENT_RELEASES.find(item => item.key === payload.key);
        assertPreparationAreaEditable(workflowForMutation, definition?.areaRoles || [], context);
      }
    } else if (payload.action === 'pre_job') {
      assertPreparationAreaEditable(workflowForMutation, ['efetivo:operations'], context);
    } else if (payload.action === 'qsms') {
      assertPreparationAreaEditable(workflowForMutation, ['efetivo:qsms'], context);
    } else if (payload.action === 'travel') {
      const lodgingFields = ['lodgingRequestedDate', 'lodgingConfirmedDate'];
      const logisticsFields = [
        'teamTransportDefined', 'teamTransportMode', 'teamTransportVehicleType', 'teamTransportQuantity', 'teamTransportMember', 'teamTransportApplyAll',
        'freightDefined', 'freightMode', 'freightVehicleType', 'freightQuantity',
        'freightDepartureDate', 'freightDepartureTime'
      ];
      if (lodgingFields.some(field => Object.hasOwn(payload, field))) {
        assertPreparationAreaEditable(workflowForMutation, ['efetivo:administrative'], context);
      }
      if (logisticsFields.some(field => Object.hasOwn(payload, field))) {
        assertPreparationAreaEditable(workflowForMutation, ['efetivo:operations'], context);
      }
    }
    else if (['team_plan', 'equipment_plan', 'supply_plan', 'logistics_plan'].includes(payload.action)) {
      assertResourcePlanningEditable(workflowForMutation, payload.action, context);
    } else {
      if (payload.action === 'analysis_criticality') assertInitialAnalysisStage(workflowForMutation);
      if (payload.action === 'analysis_location') assertHeadquartersEditable(workflow);
      assertEditable(workflow, context);
    }
    if (workflow.version !== payload.version) {
      throw conflictError('A gestão foi atualizada por outra pessoa. Recarregue os dados.', [], 'PROJECT_WORKFLOW_VERSION_CONFLICT');
    }
    await reserveVersion(tx, workflow, payload.version);
    if (payload.action === 'settings') await applySettings(tx, workflowForMutation, payload, context);
    else if (payload.action === 'report_recipients') await saveProjectReportRecipients(tx, projectId, payload, dependencies);
    else if (payload.action === 'checklist') await applyChecklist(tx, workflowForMutation, payload, context);
    else if (payload.action === 'team_member_check') await applyTeamMemberCheck(tx, workflowForMutation, payload, context);
    else if (payload.action === 'preparation_item_check') await applyPreparationItemCheck(tx, workflowForMutation, payload, context);
    else if (payload.action === 'client_attendance') await applyClientAttendance(tx, workflowForMutation, payload, context, now);
    else if (payload.action === 'client_release') clientRegistrationNotice = await applyClientRelease(tx, workflowForMutation, payload, context);
    else if (payload.action === 'pre_job') await applyPreJob(tx, workflowForMutation, payload);
    else if (payload.action === 'qsms') await applyQsms(tx, workflowForMutation, payload);
    else if (payload.action === 'travel') await applyTravel(tx, workflowForMutation, payload);
    else if (payload.action === 'critical') clientRegistrationNotice = await applyCriticalAnswer(tx, workflowForMutation, payload, context);
    else if (payload.action === 'client_contact_check') await applyClientContactCheck(tx, workflowForMutation, payload, now);
    else if (payload.action === 'analysis_contact') await applyAnalysisContact(tx, workflowForMutation, payload);
    else if (payload.action === 'analysis_schedule') await applyAnalysisSchedule(tx, workflowForMutation, payload);
    else if (payload.action === 'commercial_dates') await applyCommercialDates(tx, workflowForMutation, payload);
    else if (payload.action === 'commercial_schedule_confirm') await applyCommercialScheduleConfirm(tx, workflowForMutation, payload, now);
    else if (payload.action === 'analysis_criticality') await applyAnalysisCriticality(tx, workflowForMutation, payload);
    else if (payload.action === 'analysis_location') await applyAnalysisLocation(tx, workflowForMutation, payload);
    else if (payload.action === 'team_plan') await applyTeamPlan(tx, workflowForMutation, payload);
    else if (payload.action === 'equipment_plan') await applyEquipmentPlan(tx, workflowForMutation, payload);
    else if (payload.action === 'supply_plan') await applySupplyPlan(tx, workflowForMutation, payload);
    else if (payload.action === 'logistics_plan') await applyLogisticsPlan(tx, workflowForMutation, payload);
    else if (payload.action === 'documentation_category') await applyDocumentationCategory(tx, workflowForMutation, payload, context);
    else if (payload.action === 'documentation_requirement_create') await applyDocumentationRequirementCreate(tx, workflowForMutation, payload, context);
    else if (payload.action === 'documentation_requirement_update') await applyDocumentationRequirementUpdate(tx, workflowForMutation, payload, context);
    else if (payload.action === 'documentation_requirement_archive') await applyDocumentationRequirementArchive(tx, workflowForMutation, payload, context, now);
    else if (payload.action === 'collaborator_documents') await applyCollaboratorDocuments(tx, workflowForMutation, payload);
    else if (payload.action === 'issue') await applyIssue(tx, workflowForMutation, payload);
    else if (payload.action === 'accept') await applyAccept(tx, workflow, context, now);
    else if (payload.action === 'stage') await applyStage(tx, workflow, payload, now, context, dependencies);
    else if (payload.action === 'remobilize') await applyRemobilization(tx, workflow, payload, context, now,
      () => getProjectWorkflow(projectId, {}, { database: tx, now, includeCycleHistory: false }));
    else if (payload.action === 'mobilization') await applyMobilization(tx, workflowForMutation, payload, context, dependencies);
    else if (payload.action === 'demobilization') await applyDemobilization(tx, workflowForMutation, payload, context, dependencies);
    else if (payload.action === 'post_job') await applyPostJob(tx, workflowForMutation, payload, context, dependencies, now);
    else if (payload.action === 'measurement') await applyMeasurement(tx, workflowForMutation, payload, context);
    if (payload.action === 'settings' || payload.action === 'remobilize') resourceConflictNotice = await refreshResourceConflicts(tx, workflow, payload, context);
    const eventData = { ...payload };
    eventData.cycleNumber = payload.action === 'remobilize' ? (workflow.cycleNumber || 1) + 1 : (workflow.cycleNumber || 1);
    if (payload.action === 'remobilize') eventData.stage = 'PREPARATION';
    delete eventData.version;
    await recordEvent(tx, projectId, context.actorUserId, `WORKFLOW_${payload.action.toUpperCase()}`, eventData);
    const stageChange = projectWorkflowStageChange(workflow, payload);
    if (stageChange) {
      await (dependencies.enqueueStageNotifications || enqueueProjectWorkflowStageNotifications)(tx, {
        projectId, ...stageChange, actorUserId: context.actorUserId, now
      });
    }
  }, { required: payload.action === 'remobilize' });
  if (payload.action === 'report_recipients' || (payload.action === 'stage' && payload.stage === 'EXECUTION' && payload.reportRecipients)) {
    await reconcileProjectReportRecipients(projectId, context, dependencies);
  }
  if (resourceConflictNotice) {
    try {
      await (dependencies.notifyResourceConflicts || notifyProjectWorkflowResourceConflicts)({
        client: database,
        projectId,
        conflicts: resourceConflictNotice.conflicts,
        now
      });
    } catch (error) {
      // o aviso é complementar: a pendência já foi registrada e a data já foi alterada
      console.error('Falha ao notificar incompatibilidade de recursos.', { projectId, error: String(error?.message || error) });
    }
  }
  if (clientRegistrationNotice?.email) {
    try {
      await (dependencies.notifyClientRegistrationRequested || notifyProjectWorkflowClientRegistrationRequested)({
        client: database,
        projectId,
        email: clientRegistrationNotice.email,
        now
      });
    } catch (error) {
      // o aviso é complementar: a solicitação já foi registrada
      console.error('Falha ao notificar solicitação de cadastro de cliente.', { projectId, error: String(error?.message || error) });
    }
  }
  return getProjectWorkflow(projectId, context, { ...dependencies, database, now });
}
