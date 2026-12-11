import assert from 'node:assert/strict';
import test from 'node:test';
import { allocationPeriods } from '../src/lib/efetivo/planning/allocation-period.js';
import { PROJECT_EXECUTION_WEEKLY_CHECKS } from '../../shared/schemas/project-execution.js';

import {
  PROJECT_WORKFLOW_COMMERCIAL_FACTS,
  PROJECT_WORKFLOW_CHECKLISTS,
  PROJECT_WORKFLOW_CLIENT_CONTACT_CHECKLIST,
  PROJECT_WORKFLOW_CLIENT_RELEASES,
  PROJECT_WORKFLOW_CRITICAL_QUESTIONS,
  PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS,
  PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS
} from '../../shared/schemas/project-workflow.js';
import {
  convertProjectWorkflowToLegacySummary,
  getProjectWorkflow,
  listProjectWorkflowLegacySummaryEquipment,
  listProjectWorkflows,
  listProjectWorkflowLeaders,
  startLegacyProjectWorkflowSummary,
  startProjectWorkflow,
  updateProjectWorkflow
} from '../src/lib/efetivo/project-workflow/service.js';

// Checklist de verificação do contato com o cliente todo respondido (fixture padrão para não poluir os testes
// que não são sobre esse checklist especificamente).
function fullClientContactChecklist() {
  return Object.fromEntries(PROJECT_WORKFLOW_CLIENT_CONTACT_CHECKLIST.map(item => [item.key, { answer: false, note: null, updatedAt: '2026-09-01' }]));
}

function fakeDatabase() {
  const state = {
    project: { id: 'project-1', code: 'P-001', name: 'Flushing', clientName: 'Cliente', clientEmailPrimary: 'cliente@example.com', isActive: true, location: 'Santos', mobilizationDate: null, startDate: null, demobilizationDate: null },
    workflow: null,
    checklists: [],
    teamMemberChecks: [],
    preparationItemChecks: [],
    clientReleases: [],
    efetivoSettings: [],
    answers: [],
    issues: [],
    weeklyReviews: [],
    commercialFacts: [],
    documentationCategories: [],
    documentationRequirements: [],
    documentationHistory: [],
    teamDemands: [],
    equipmentCategoryPlans: [],
    jobRoles: [{ id: 'role-1', name: 'Mecânico', calendarColor: '#2563EB', order: 1, isActive: true, isOperational: true }],
    equipmentCategories: [{
      id: 'category-1', name: 'Bombas', order: 1, isActive: true, supportsCalibration: false, maintenanceIntervalDays: null,
      equipment: [{ id: 'equipment-1', code: 'B-01', name: 'Bomba 1', isActive: true, hasCalibration: false, expiresAt: null, maintenanceRecords: [] }]
    }],
    stockItems: [
      { id: 'stock-filter-1', type: 'FILTRO', code: 'F-001', name: 'Filtro 10 µm', unitLabel: 'un', isActive: true, category: { name: 'Filtros cartucho' } },
      { id: 'stock-chemical-1', type: 'PRODUTO_QUIMICO', code: 'Q-001', name: 'Desengraxante', unitLabel: 'L', isActive: true, category: { name: 'Produtos químicos' } }
    ],
    stockMovements: [
      { itemId: 'stock-filter-1', type: 'ENTRADA', quantity: 4 },
      { itemId: 'stock-chemical-1', type: 'ENTRADA', quantity: 20 }
    ],
    events: [],
    postJob: null,
    measurement: null,
    relatedPostJobs: [],
    operationalMission: null,
    authorizedUsers: [],
    notifications: [],
    lastProjectFindManyInput: null,
    lastUserFindManyInput: null
  };
  const users = {
    'manager-1': { id: 'manager-1', name: 'Gestora', email: 'gestora@example.com', isActive: true, accountType: 'ADMIN' },
    'leader-1': { id: 'leader-1', name: 'Líder A', email: 'lider.a@example.com', isActive: true, accountType: 'INTERNAL' },
    'leader-2': { id: 'leader-2', name: 'Líder B', email: 'lider.b@example.com', isActive: true, accountType: 'INTERNAL' },
    'viewer-1': { id: 'viewer-1', name: 'Leitor', isActive: true, accountType: 'INTERNAL' },
    'commercial-1': { id: 'commercial-1', name: 'Comercial', isActive: true, accountType: 'INTERNAL' }
  };
  const withRelations = () => state.workflow ? {
    ...state.workflow,
    project: { ...state.project },
    leader: users[state.workflow.leaderUserId],
    planner: users[state.workflow.plannerUserId] || null,
    closedBy: users[state.workflow.closedByUserId] || null,
    checklists: state.checklists.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    teamMemberChecks: state.teamMemberChecks.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    preparationItemChecks: state.preparationItemChecks.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    clientReleases: state.clientReleases.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    criticalAnswers: state.answers.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    commercialFacts: state.commercialFacts.map(item => ({ ...item, updatedBy: users[item.updatedByUserId] || null })),
    documentationCategories: state.documentationCategories.map(category => ({
      ...category,
      updatedBy: users[category.updatedByUserId] || null,
      requirements: state.documentationRequirements.filter(item => item.categoryId === category.id).map(requirement => ({
        ...requirement,
        createdBy: users[requirement.createdByUserId] || null,
        updatedBy: users[requirement.updatedByUserId] || null,
        history: state.documentationHistory.filter(item => item.requirementId === requirement.id).map(item => ({ ...item, actor: users[item.actorUserId] || null })).reverse()
      }))
    })),
    teamDemands: state.teamDemands.map(item => ({ ...item, jobRole: state.jobRoles.find(role => role.id === item.jobRoleId) })),
    equipmentCategoryPlans: state.equipmentCategoryPlans.map(item => ({ ...item, category: state.equipmentCategories.find(category => category.id === item.categoryId) })),
    issues: state.issues.map(item => ({ ...item })),
    weeklyExecutionReviews: state.weeklyReviews.map(item => ({ ...item })),
    events: state.events.map(item => ({ ...item, actor: users[item.actorUserId] || null })).reverse(),
    postJob: state.postJob ? {
      ...state.postJob,
      qualityRecord: state.postJob.qualityRecordId ? { id: state.postJob.qualityRecordId, number: 'L-001/26', deletedAt: null } : null,
      createdBy: users[state.postJob.createdByUserId] || null,
      updatedBy: users[state.postJob.updatedByUserId] || null
    } : null,
    measurement: state.measurement ? {
      ...state.measurement,
      createdBy: users[state.measurement.createdByUserId] || null,
      updatedBy: users[state.measurement.updatedByUserId] || null
    } : null
  } : null;
  const database = {
    $transaction: async callback => {
      const snapshot = structuredClone(state);
      try {
        return await callback(database);
      } catch (error) {
        Object.assign(state, snapshot);
        throw error;
      }
    },
    project: {
      findFirst: async input => input.where.id === state.project.id && (input.where.isActive !== true || state.project.isActive) ? { ...state.project, defaultReportResponsibleUser: users[state.project.defaultReportResponsibleUserId] || null, plannedServices: [{ serviceType: 'FLUSHING' }], efetivoMissionPlans: state.operationalMission ? [state.operationalMission] : [], ...(input.select?.workflow ? { workflow: withRelations() } : {}) } : null,
      findUnique: async input => input.where.id === state.project.id ? { ...state.project, plannedServices: [{ serviceType: 'FLUSHING' }] } : null,
      update: async input => {
        state.project = { ...state.project, ...input.data };
        return state.project;
      },
      updateMany: async ({ where, data }) => {
        if (where.id !== state.project.id || where.contractCode !== state.project.contractCode || state.project.commercialProposalSync != null) return { count: 0 };
        Object.assign(state.project, data);
        return { count: 1 };
      },
      count: async () => 1,
      findMany: async input => {
        state.lastProjectFindManyInput = input;
        return [{ ...state.project, defaultReportResponsibleUser: users[state.project.defaultReportResponsibleUserId] || null, efetivoMissionPlans: state.operationalMission ? [state.operationalMission] : [], workflow: withRelations() }];
      }
    },
    efetivoMissionPlan: { findFirst: async () => state.operationalMission },
    notificationEvent: {
      upsert: async ({ create }) => {
        const existing = state.notifications.find(item => item.dedupeKey === create.dedupeKey);
        if (existing) return existing;
        state.notifications.push(create);
        return create;
      }
    },
    projectAuthorizedUser: {
      createMany: async ({ data }) => {
        for (const link of data) {
          if (!state.authorizedUsers.some(item => item.projectId === link.projectId && item.userId === link.userId)) {
            state.authorizedUsers.push(link);
          }
        }
      }
    },
    user: {
      findFirst: async input => users[input.where.id] && !['viewer-1', 'commercial-1'].includes(input.where.id) ? users[input.where.id] : null,
      findMany: async input => {
        state.lastUserFindManyInput = input;
        return Object.values(users).filter(item => !['viewer-1', 'commercial-1'].includes(item.id)).map(({ id, name, email }) => ({ id, name, email }));
      }
    },
    projectWorkflow: {
      create: async input => {
        if (state.workflow) throw Object.assign(new Error('duplicate'), { code: 'P2002' });
        state.workflow = {
          projectId: input.data.projectId,
          stage: input.data.stage || 'HANDOVER',
          // Fluxo legado resumido: guarda a etapa de nascimento quando o projeto entra direto numa etapa de
          // campo (ver `startLegacyProjectWorkflowSummary`); `null` no handover normal.
          legacySummaryEntryStage: input.data.legacySummaryEntryStage || null,
          leaderUserId: input.data.leaderUserId,
          plannerUserId: input.data.plannerUserId,
          acceptedAt: null,
          plannedMobilizationDate: input.data.plannedMobilizationDate,
          commercialExpectedMobilizationDate: null,
          commercialExpectedStartDate: null,
          analysisClientContactMade: null,
          analysisClientContactName: null,
          analysisClientContactPhone: null,
          analysisClientContactDate: null,
          isCritical: null,
          executedAtHeadquarters: Object.hasOwn(input.data, 'executedAtHeadquarters') ? input.data.executedAtHeadquarters : null,
          preparationLeadTimeDays: 15,
          teamPlanDefined: null,
          equipmentPlanDefined: null,
          supplyPlanDefined: null,
          supplyPlan: [],
          logisticsPlan: {},
          travelPlan: {},
          preJobNotApplicable: false,
          preJobScheduledDate: null,
          preJobCompletedDate: null,
          qsmsVerified: null,
          qsmsVerificationNote: null,
          fieldCompletionDate: input.data.fieldCompletionDate || null,
          closedAt: input.data.closedAt || null,
          closedByUserId: input.data.closedByUserId || null,
          version: 1,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        state.checklists.push(...(input.data.checklists?.create || []).map((item, index) => ({ id: `check-${index}`, projectId: state.project.id, ...item })));
        return withRelations();
      },
      findUnique: async () => withRelations(),
      updateMany: async input => {
        if (!state.workflow || state.workflow.version !== input.where.version) return { count: 0 };
        state.workflow.version += 1;
        return { count: 1 };
      },
      update: async input => {
        state.workflow = { ...state.workflow, ...input.data, updatedAt: new Date() };
        return withRelations();
      }
    },
    projectWorkflowChecklist: {
      upsert: async input => {
        const key = input.where.projectId_key.key;
        const existing = state.checklists.find(item => item.key === key);
        if (existing) Object.assign(existing, input.update);
        else state.checklists.push({ id: `check-${state.checklists.length}`, ...input.create });
      }
    },
    projectWorkflowTeamMemberCheck: {
      upsert: async input => {
        const key = input.where.projectId_collaboratorId_key;
        const existing = state.teamMemberChecks.find(item => item.projectId === key.projectId && item.collaboratorId === key.collaboratorId && item.key === key.key);
        if (existing) Object.assign(existing, input.update, { updatedAt: new Date() });
        else state.teamMemberChecks.push({ id: `team-check-${state.teamMemberChecks.length + 1}`, createdAt: new Date(), updatedAt: new Date(), sourceRecordId: null, sourceUpdatedAt: null, ...input.create });
      }
    },
    projectWorkflowPreparationItemCheck: {
      deleteMany: async input => {
        const previousLength = state.preparationItemChecks.length;
        state.preparationItemChecks = state.preparationItemChecks.filter(item => (
          item.projectId !== input.where.projectId || item.itemType !== input.where.itemType
        ));
        return { count: previousLength - state.preparationItemChecks.length };
      },
      upsert: async input => {
        const key = input.where.projectId_itemType_itemId_key;
        const existing = state.preparationItemChecks.find(item => item.projectId === key.projectId && item.itemType === key.itemType && item.itemId === key.itemId && item.key === key.key);
        if (existing) Object.assign(existing, input.update, { updatedAt: new Date() });
        else state.preparationItemChecks.push({ id: `preparation-item-check-${state.preparationItemChecks.length + 1}`, createdAt: new Date(), updatedAt: new Date(), ...input.create });
      }
    },
    projectWorkflowClientRelease: {
      findUnique: async input => {
        const key = input.where.projectId_key.key;
        return state.clientReleases.find(item => item.key === key) || null;
      },
      upsert: async input => {
        const key = input.where.projectId_key.key;
        const existing = state.clientReleases.find(item => item.key === key);
        if (existing) Object.assign(existing, input.update, { updatedAt: new Date() });
        else state.clientReleases.push({ id: `client-release-${state.clientReleases.length + 1}`, attendanceDate: null, attendanceConfirmedAt: null, requested: false, requestedAt: null, requestedTo: null, completed: false, completedAt: null, sourceRecordId: null, sourceUpdatedAt: null, createdAt: new Date(), updatedAt: new Date(), ...input.create });
      }
    },
    efetivoSetting: {
      findUnique: async input => state.efetivoSettings.find(item => item.key === input.where.key) || null,
      upsert: async input => {
        const existing = state.efetivoSettings.find(item => item.key === input.where.key);
        if (existing) Object.assign(existing, input.update, { updatedAt: new Date() });
        else state.efetivoSettings.push({ numberValue: null, textValue: null, updatedByUserId: null, updatedAt: new Date(), ...input.create });
        return state.efetivoSettings.find(item => item.key === input.where.key);
      }
    },
    projectWorkflowCriticalAnswer: {
      upsert: async input => {
        const key = input.where.projectId_key.key;
        const existing = state.answers.find(item => item.key === key);
        if (existing) Object.assign(existing, input.update);
        else state.answers.push({ id: `answer-${state.answers.length}`, ...input.create });
      }
    },
    projectWorkflowTeamDemand: {
      deleteMany: async input => {
        state.teamDemands = state.teamDemands.filter(item => item.projectId !== input.where.projectId);
        return { count: 0 };
      },
      createMany: async input => {
        state.teamDemands.push(...input.data.map((item, index) => ({ id: `team-demand-${index + 1}`, ...item })));
        return { count: input.data.length };
      }
    },
    projectWorkflowEquipmentCategoryPlan: {
      deleteMany: async input => {
        state.equipmentCategoryPlans = state.equipmentCategoryPlans.filter(item => item.projectId !== input.where.projectId);
        return { count: 0 };
      },
      createMany: async input => {
        state.equipmentCategoryPlans.push(...input.data.map((item, index) => ({ id: `equipment-plan-${index + 1}`, ...item })));
        return { count: input.data.length };
      }
    },
    jobRole: {
      findMany: async input => state.jobRoles.filter(role => (!input.where?.id?.in || input.where.id.in.includes(role.id)) && role.isActive && role.isOperational)
    },
    equipmentCategory: {
      findMany: async input => state.equipmentCategories.filter(category => (!input.where?.id?.in || input.where.id.in.includes(category.id)) && category.isActive)
    },
    stockItem: {
      findMany: async input => state.stockItems.filter(item => (
        (!input.where?.id?.in || input.where.id.in.includes(item.id))
        && item.isActive
        && (!input.where?.type?.in || input.where.type.in.includes(item.type))
      ))
    },
    stockMovement: {
      groupBy: async input => {
        const allowed = input.where?.itemId?.in || state.stockItems.map(item => item.id);
        return state.stockMovements.filter(item => allowed.includes(item.itemId)).map(item => ({
          itemId: item.itemId,
          type: item.type,
          _sum: { quantity: item.quantity }
        }));
      }
    },
    projectWorkflowCommercialFact: {
      findUnique: async input => state.commercialFacts.find(item => item.projectId === input.where.projectId_key.projectId && item.key === input.where.projectId_key.key) || null,
      upsert: async input => {
        const key = input.where.projectId_key.key;
        const existing = state.commercialFacts.find(item => item.key === key);
        if (existing) Object.assign(existing, input.update, { updatedAt: new Date() });
        else state.commercialFacts.push({ id: `commercial-${state.commercialFacts.length + 1}`, createdAt: new Date(), updatedAt: new Date(), externalId: null, externalUrl: null, sourceVersion: null, sourceUpdatedAt: null, lastSyncedAt: null, ...input.create });
      }
    },
    projectWorkflowDocumentationCategory: {
      upsert: async input => {
        const { projectId, type } = input.where.projectId_type;
        let category = state.documentationCategories.find(item => item.projectId === projectId && item.type === type);
        if (category) Object.assign(category, input.update, { updatedAt: new Date() });
        else {
          category = { id: `documentation-category-${state.documentationCategories.length + 1}`, projectId, type, required: null, createdAt: new Date(), updatedAt: new Date(), ...input.create };
          state.documentationCategories.push(category);
        }
        return category;
      }
    },
    projectWorkflowDocumentationRequirement: {
      create: async input => {
        const requirement = { id: `documentation-requirement-${state.documentationRequirements.length + 1}`, status: 'PENDING', requestedAt: null, confirmedAt: null, archivedAt: null, createdAt: new Date(), updatedAt: new Date(), ...input.data };
        state.documentationRequirements.push(requirement);
        return requirement;
      },
      findFirst: async input => state.documentationRequirements.find(item => item.id === input.where.id && state.documentationCategories.some(category => category.id === item.categoryId && category.projectId === input.where.category.projectId)) || null,
      update: async input => {
        const requirement = state.documentationRequirements.find(item => item.id === input.where.id);
        Object.assign(requirement, input.data, { updatedAt: new Date() });
        return requirement;
      }
    },
    projectWorkflowDocumentationHistory: {
      create: async input => {
        const entry = { id: `documentation-history-${state.documentationHistory.length + 1}`, createdAt: new Date(), ...input.data };
        state.documentationHistory.push(entry);
        return entry;
      }
    },
    projectWorkflowIssue: {
      upsert: async input => {
        const sourceQuestion = input.where.projectId_sourceQuestion.sourceQuestion;
        const existing = state.issues.find(item => item.sourceQuestion === sourceQuestion);
        if (existing) Object.assign(existing, input.update);
        else state.issues.push({ id: `issue-${state.issues.length + 1}`, ownerName: null, requiredLeadTimeDays: null, dueDate: null, createdAt: new Date(), updatedAt: new Date(), ...input.create });
      },
      findFirst: async input => state.issues.find(item => item.id === input.where.id && item.projectId === input.where.projectId) || null,
      updateMany: async input => {
        const matches = state.issues.filter(item => item.projectId === input.where.projectId && item.sourceQuestion === input.where.sourceQuestion);
        matches.forEach(item => Object.assign(item, input.data, { updatedAt: new Date() }));
        return { count: matches.length };
      },
      update: async input => {
        const issue = state.issues.find(item => item.id === input.where.id);
        Object.assign(issue, input.data, { updatedAt: new Date() });
        return issue;
      }
    },
    projectWorkflowEvent: {
      create: async input => {
        const event = { id: `event-${state.events.length + 1}`, createdAt: new Date(), ...input.data };
        state.events.push(event);
        return event;
      },
      findMany: async input => state.events
        .filter(event => event.projectId === input.where.projectId && input.where.action.in.includes(event.action))
        .sort((left, right) => left.createdAt - right.createdAt)
    },
    projectWorkflowPostJob: {
      upsert: async input => {
        const now = new Date();
        if (state.postJob) Object.assign(state.postJob, input.update, { updatedAt: now });
        else state.postJob = { createdAt: now, updatedAt: now, ...input.create };
        return state.postJob;
      },
      findMany: async () => state.relatedPostJobs
    },
    projectWorkflowMeasurement: {
      upsert: async input => {
        const now = new Date();
        if (state.measurement) Object.assign(state.measurement, input.update, { updatedAt: now });
        else state.measurement = { createdAt: now, updatedAt: now, ...input.create };
        return state.measurement;
      }
    }
  };
  return { database, state, users };
}

const manager = { actorUserId: 'manager-1', isManager: true, user: { id: 'manager-1', accountType: 'ADMIN' } };
const leader = { actorUserId: 'leader-1', user: { id: 'leader-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'] } };
const planner = { actorUserId: 'leader-2', user: { id: 'leader-2', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'] } };
const viewer = { actorUserId: 'viewer-1', user: { id: 'viewer-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'] } };
const commercial = { actorUserId: 'commercial-1', user: { id: 'commercial-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:commercial'] } };
const operations = { actorUserId: 'operations-1', user: { id: 'operations-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:operations'] } };
const assets = { actorUserId: 'assets-1', user: { id: 'assets-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:assets'] } };
const supplies = { actorUserId: 'supplies-1', user: { id: 'supplies-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:supplies'] } };
const administrative = { actorUserId: 'administrative-1', user: { id: 'administrative-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:administrative'] } };
const qsms = { actorUserId: 'qsms-1', user: { id: 'qsms-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:qsms'] } };

test('gestor inicia handover sem programação de equipe e sem presumir aceite', async () => {
  const { database, state } = fakeDatabase();
  const result = await startProjectWorkflow('project-1', {
    leaderUserId: 'leader-1',
    plannedMobilizationDate: '2027-02-15'
  }, manager, { database, now: new Date('2026-09-09T12:00:00Z') });
  assert.equal(result.workflow.stage, 'HANDOVER');
  assert.equal(result.workflow.acceptedAt, null);
  assert.equal(result.workflow.planner.id, 'leader-1');
  // Sede ou campo ainda não foi respondido: bloqueia o gate do handover.
  assert.equal(result.workflow.handoverGate.ready, false);
  assert.deepEqual(result.workflow.handoverGate.issues, ['Informar se o projeto será executado na Sede ou em campo']);
  assert.equal(result.workflow.checklists.filter(item => item.stage === 'HANDOVER').length, 0);
  assert.equal(state.events[0].action, 'WORKFLOW_STARTED');

  const answered = await updateProjectWorkflow('project-1', { action: 'analysis_location', version: result.workflow.version, executedAtHeadquarters: false }, manager, { database });
  assert.equal(answered.workflow.handoverGate.ready, true);
  assert.equal(answered.workflow.handoverGate.issues.length, 0);
});

test('início do handover agenda os PDFs para um projeto anterior à integração', async () => {
  const { database, state } = fakeDatabase();
  Object.assign(state.project, { contractCode: '4064 Rev. 2', isActive: true, managerOnly: false });
  const result = await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  assert.equal(state.project.commercialProposalSync.status, 'PENDING');
  assert.equal(state.project.commercialProposalSync.proposalCode, '4064');
  assert.equal(state.project.commercialProposalSync.revisionNumber, 2);
  assert.ok(state.project.commercialProposalSyncNextAttemptAt instanceof Date);
  assert.equal(result.project.commercialProposalSync.status, 'PENDING');
});

test('gestor inicia handover sem mobilização prevista e configura antecedência de obra crítica', async () => {
  const { database, state } = fakeDatabase();
  let result = await startProjectWorkflow('project-1', {
    leaderUserId: 'leader-1',
    plannerUserId: 'leader-2'
  }, manager, { database, now: new Date('2026-09-09T12:00:00Z') });
  assert.equal(result.workflow.plannedMobilizationDate, null);
  assert.deepEqual(result.workflow.milestones.items, []);

  state.workflow.stage = 'INITIAL_ANALYSIS';
  result = await updateProjectWorkflow('project-1', {
    action: 'analysis_criticality', version: 1, isCritical: true, preparationLeadTimeDays: 45
  }, leader, { database, now: new Date('2026-09-09T12:00:00Z') });
  assert.equal(result.workflow.isCritical, true);
  assert.equal(result.workflow.preparationLeadTimeDays, 45);
  assert.equal(result.workflow.milestones.preparationLeadTimeDays, 45);

  result = await updateProjectWorkflow('project-1', {
    action: 'settings', version: result.workflow.version, plannedMobilizationDate: '2026-10-29'
  }, leader, { database, now: new Date('2026-09-09T12:00:00Z') });
  assert.equal(result.workflow.plannedMobilizationDate, '2026-10-29');
  assert.equal(result.workflow.milestones.preparationDate, '2026-09-14');

  result = await updateProjectWorkflow('project-1', {
    action: 'settings', version: result.workflow.version, plannedMobilizationDate: null
  }, leader, { database, now: new Date('2026-09-09T12:00:00Z') });
  assert.equal(result.workflow.plannedMobilizationDate, null);
  assert.deepEqual(result.workflow.milestones.items, []);
});

test('planejador vinculado mantém o workflow sem assumir aceite ou autorização do Líder', async () => {
  const { database, state } = fakeDatabase();
  let result = await startProjectWorkflow('project-1', {
    leaderUserId: 'leader-1',
    plannerUserId: 'leader-2',
    plannedMobilizationDate: '2027-02-15'
  }, manager, { database });
  assert.equal(result.workflow.leader.id, 'leader-1');
  assert.equal(result.workflow.planner.id, 'leader-2');
  result = await getProjectWorkflow('project-1', planner, { database });
  assert.equal(result.workflow.permissions.canEdit, true);
  assert.equal(result.workflow.permissions.canAccept, false);

  result = await updateProjectWorkflow('project-1', {
    action: 'settings', version: 1, plannedMobilizationDate: '2027-02-20'
  }, planner, { database });
  assert.equal(result.workflow.plannedMobilizationDate, '2027-02-20');
});

test('somente o líder designado aceita o handover informativo', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'accept', version: 1 }, viewer, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'accept', version: 1 }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_HANDOVER_INCOMPLETE'
  );
  await updateProjectWorkflow('project-1', { action: 'analysis_location', version: 1, executedAtHeadquarters: false }, leader, { database });
  const result = await updateProjectWorkflow('project-1', { action: 'accept', version: 2 }, leader, { database, now: new Date('2026-09-10T10:00:00Z') });
  assert.equal(result.workflow.stage, 'INITIAL_ANALYSIS');
  assert.equal(result.workflow.acceptedAt.toISOString(), '2026-09-10T10:00:00.000Z');
  const { HANDOVER, INITIAL_ANALYSIS } = result.workflow.stageTimeline;
  assert.ok(HANDOVER.enteredAt, 'início da gestão abre o Handover');
  assert.equal(HANDOVER.completedAt, INITIAL_ANALYSIS.enteredAt, 'o aceite conclui o Handover e abre a análise');
  assert.equal(INITIAL_ANALYSIS.completedAt, null);
  const listing = await listProjectWorkflows({}, leader, { database });
  assert.equal(listing.items[0].workflow.stageTimeline.INITIAL_ANALYSIS.enteredAt, INITIAL_ANALYSIS.enteredAt);
  assert.deepEqual(state.lastProjectFindManyInput.select.workflow.include.events.where.action.in, ['WORKFLOW_STARTED', 'WORKFLOW_ACCEPT', 'WORKFLOW_STAGE', 'WORKFLOW_ADMIN_LEGACY_SUMMARY', 'WORKFLOW_REMOBILIZE']);
});

test('aceite e avanço de etapa enfileiram o aviso por e-mail na mesma transação; edição comum não', async () => {
  const { database } = fakeDatabase();
  const queued = [];
  const enqueueStageNotifications = async (tx, input) => {
    assert.ok(tx, 'recebe o cliente da transação');
    queued.push(input);
    return { queued: 1 };
  };
  const now = new Date('2026-09-10T10:00:00Z');
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  await updateProjectWorkflow('project-1', { action: 'analysis_location', version: 1, executedAtHeadquarters: false }, leader, { database, enqueueStageNotifications });
  assert.deepEqual(queued, [], 'ação sem mudança de etapa não avisa');
  await updateProjectWorkflow('project-1', { action: 'accept', version: 2 }, leader, { database, now, enqueueStageNotifications });
  assert.deepEqual(queued, [{
    projectId: 'project-1', fromStage: 'HANDOVER', toStage: 'INITIAL_ANALYSIS', actorUserId: 'leader-1', now
  }]);
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 3, stage: 'WAITING_PLANNING' }, leader, { database, now, enqueueStageNotifications }),
    error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED'
  );
  assert.equal(queued.length, 1, 'avanço bloqueado não avisa');
});

test('pendência só aparece enquanto o item crítico correspondente está em Sim', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  let detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 1, key: 'SPECIAL_EQUIPMENT', answer: true }, leader, { database });
  assert.equal(state.issues.length, 1);
  assert.equal(state.issues[0].area, 'Ativos');
  assert.equal(detail.workflow.issues.length, 1);
  detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 2, key: 'SPECIAL_EQUIPMENT', answer: false }, leader, { database });
  assert.equal(detail.workflow.issues.length, 0);
  assert.equal(state.issues[0].status, 'RESOLVED');
  let list = await listProjectWorkflows({}, leader, { database });
  assert.equal(list.items[0].workflow.issueCount, 0);
  detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 3, key: 'SPECIAL_EQUIPMENT', answer: true }, leader, { database });
  assert.equal(state.issues.length, 1);
  assert.equal(state.issues[0].status, 'OPEN');
  assert.equal(detail.workflow.issues.length, 1);
  list = await listProjectWorkflows({}, leader, { database });
  assert.equal(list.items[0].workflow.issueCount, 1);
});

test('cadastro no cliente: "Sim" só pré-preenche o e-mail padrão, sem solicitar nem avisar; "Solicitar cadastro" que dispara o aviso', async () => {
  const { database, state } = fakeDatabase();
  state.efetivoSettings.push({ key: 'notificationEmail.PROJECT_WORKFLOW_CLIENT_REGISTRATION', textValue: 'administrativo@filtrovali.com.br', numberValue: null, updatedByUserId: null, updatedAt: new Date() });
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  const notified = [];
  const notifyClientRegistrationRequested = async args => { notified.push(args); return { emailsSent: 1 }; };
  let detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 1, key: 'CLIENT_REGISTRATION', answer: true }, leader, { database, notifyClientRegistrationRequested });
  // "Sim" não solicita nem avisa sozinho — só deixa o e-mail padrão já preenchido no campo
  assert.equal(state.issues.length, 0);
  assert.equal(detail.workflow.clientReleases.customerRegistration.requested, false);
  assert.equal(detail.workflow.clientReleases.customerRegistration.requestedAt, null);
  assert.equal(detail.workflow.clientReleases.customerRegistration.email, 'administrativo@filtrovali.com.br');
  assert.equal(notified.length, 0);

  // clicar em "Solicitar cadastro" (envia para o que estiver no campo, aqui o próprio padrão) que dispara o aviso
  detail = await updateProjectWorkflow('project-1', {
    action: 'client_release', version: detail.workflow.version, key: 'CUSTOMER_REGISTRATION',
    requested: true, requestedAt: '2026-12-01', completed: false, completedAt: null,
    notificationEmail: 'administrativo@filtrovali.com.br'
  }, leader, { database, notifyClientRegistrationRequested });
  assert.equal(detail.workflow.clientReleases.customerRegistration.requested, true);
  assert.ok(detail.workflow.clientReleases.customerRegistration.requestedAt);
  assert.equal(notified.length, 1);
  assert.equal(notified[0].email, 'administrativo@filtrovali.com.br');
  assert.equal(notified[0].projectId, 'project-1');

  detail = await updateProjectWorkflow('project-1', { action: 'critical', version: detail.workflow.version, key: 'CLIENT_REGISTRATION', answer: false }, leader, {
    database, notifyClientRegistrationRequested: async args => { notified.push(args); }
  });
  assert.equal(detail.workflow.clientReleases.customerRegistration.requested, false);
  assert.equal(detail.workflow.clientReleases.customerRegistration.requestedAt, null);
  assert.equal(detail.workflow.clientReleases.customerRegistration.email, 'administrativo@filtrovali.com.br');
  assert.equal(notified.length, 1);
});

test('cadastro no cliente: "Solicitar cadastro" pode usar um e-mail digitado na hora (não precisa ser o padrão) e pode virar o novo padrão', async () => {
  const { database, state } = fakeDatabase();
  state.efetivoSettings.push({ key: 'notificationEmail.PROJECT_WORKFLOW_CLIENT_REGISTRATION', textValue: 'administrativo@filtrovali.com.br', numberValue: null, updatedByUserId: null, updatedAt: new Date() });
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  const notified = [];
  const notifyClientRegistrationRequested = async args => { notified.push(args); return { emailsSent: 1 }; };
  let detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 1, key: 'CLIENT_REGISTRATION', answer: true }, leader, { database, notifyClientRegistrationRequested });
  detail = await updateProjectWorkflow('project-1', {
    action: 'client_release', version: detail.workflow.version, key: 'CUSTOMER_REGISTRATION',
    requested: true, requestedAt: '2026-12-01', completed: false, completedAt: null,
    notificationEmail: 'nova@filtrovali.com.br', makeDefaultEmail: true
  }, administrative, { database, notifyClientRegistrationRequested });
  assert.equal(detail.workflow.clientReleases.customerRegistration.email, 'nova@filtrovali.com.br');
  assert.equal(notified.length, 1);
  assert.equal(notified[0].email, 'nova@filtrovali.com.br');
  assert.equal(state.efetivoSettings.find(item => item.key === 'notificationEmail.PROJECT_WORKFLOW_CLIENT_REGISTRATION').textValue, 'nova@filtrovali.com.br');

  // corrigir o e-mail depois de já solicitado reenvia o aviso
  detail = await updateProjectWorkflow('project-1', {
    action: 'client_release', version: detail.workflow.version, key: 'CUSTOMER_REGISTRATION',
    requested: true, requestedAt: detail.workflow.clientReleases.customerRegistration.requestedAt, completed: false, completedAt: null,
    notificationEmail: 'outra@filtrovali.com.br', makeDefaultEmail: false
  }, administrative, { database, notifyClientRegistrationRequested });
  assert.equal(detail.workflow.clientReleases.customerRegistration.email, 'outra@filtrovali.com.br');
  assert.equal(notified.length, 2);
  assert.equal(notified[1].email, 'outra@filtrovali.com.br');
  // makeDefaultEmail:false não mexeu no padrão global
  assert.equal(state.efetivoSettings.find(item => item.key === 'notificationEmail.PROJECT_WORKFLOW_CLIENT_REGISTRATION').textValue, 'nova@filtrovali.com.br');

  detail = await updateProjectWorkflow('project-1', {
    action: 'client_release', version: detail.workflow.version, key: 'CUSTOMER_REGISTRATION',
    requested: true, requestedAt: detail.workflow.clientReleases.customerRegistration.requestedAt, completed: true, completedAt: '2027-01-10'
  }, administrative, { database, notifyClientRegistrationRequested });
  assert.equal(detail.workflow.clientReleases.customerRegistration.completed, true);
  assert.equal(detail.workflow.clientReleases.customerRegistration.completedAt, '2027-01-10');
});

test('requisito documental crítico usa os cards e não cria pendência genérica', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  const detail = await updateProjectWorkflow('project-1', { action: 'critical', version: 1, key: 'CLIENT_REQUIREMENTS', answer: true }, leader, { database });
  assert.equal(state.issues.length, 0);
  assert.equal(detail.workflow.criticalAnswers.find(item => item.key === 'CLIENT_REQUIREMENTS').answer, true);
});

test('análise bloqueia pendência sem responsável/prazo e libera após encaminhamento', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'INITIAL_ANALYSIS';
  state.workflow.acceptedAt = new Date();
  state.workflow.analysisClientContactMade = true;
  state.workflow.analysisClientContactName = 'Marina';
  state.workflow.analysisClientContactPhone = '(11) 99999-9999';
  state.workflow.analysisClientContactDate = new Date('2026-09-10T00:00:00Z');
  state.workflow.isCritical = false;
  state.workflow.executedAtHeadquarters = false;
  state.workflow.clientContactChecklist = fullClientContactChecklist();
  state.checklists.push(...PROJECT_WORKFLOW_CHECKLISTS.filter(item => item.stage === 'INITIAL_ANALYSIS').map(item => ({ id: item.key, projectId: 'project-1', key: item.key, status: 'DONE' })));
  state.answers.push(...PROJECT_WORKFLOW_CRITICAL_QUESTIONS.map(item => ({ id: item.key, projectId: 'project-1', key: item.key, answer: item.key === 'SPECIAL_EQUIPMENT' })));
  state.issues.push({ id: 'issue-1', projectId: 'project-1', sourceQuestion: 'SPECIAL_EQUIPMENT', description: 'Equipamento', area: 'Ativos', ownerName: null, requiredLeadTimeDays: null, dueDate: null, criticality: 'HIGH', status: 'OPEN' });
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'WAITING_PLANNING' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED'
  );
  const updated = await updateProjectWorkflow('project-1', {
    action: 'issue', version: 1, issueId: 'issue-1', description: 'Providenciar equipamento',
    ownerName: 'Leandro', requiredLeadTimeDays: 45, dueDate: '2026-09-20', criticality: 'HIGH', status: 'IN_PROGRESS'
  }, leader, { database });
  assert.equal(updated.workflow.transitionOptions.find(item => item.stage === 'WAITING_PLANNING').allowed, true);
  const result = await updateProjectWorkflow('project-1', { action: 'stage', version: updated.workflow.version, stage: 'WAITING_PLANNING' }, leader, { database });
  assert.equal(result.workflow.stage, 'WAITING_PLANNING');
});

test('versão desatualizada falha e troca de líder invalida aceite', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.workflow.acceptedAt = new Date();
  state.workflow.stage = 'INITIAL_ANALYSIS';
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'settings', version: 99, plannedMobilizationDate: '2027-02-20' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_VERSION_CONFLICT'
  );
  const result = await updateProjectWorkflow('project-1', { action: 'settings', version: 1, leaderUserId: 'leader-2' }, manager, { database });
  assert.equal(result.workflow.leaderUserId, 'leader-2');
  assert.equal(result.workflow.stage, 'HANDOVER');
  assert.equal(result.workflow.acceptedAt, null);
});

test('listagem usa ordenação aceita pelo Prisma, o dia civil de São Paulo e mantém projeto sem gestão no Handover', async () => {
  const { database, state } = fakeDatabase();
  let result = await listProjectWorkflows({}, viewer, { database, now: new Date('2026-09-10T01:00:00.000Z') });
  assert.deepEqual(state.lastProjectFindManyInput.orderBy, [
    { workflow: { plannedMobilizationDate: 'asc' } },
    { code: 'asc' }
  ]);
  assert.equal(result.items[0].workflow, null);
  assert.equal(result.items[0].permissions.canInitialize, false);
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-10' }, manager, { database });
  result = await listProjectWorkflows({}, leader, { database, now: new Date('2026-09-10T01:00:00.000Z') });
  assert.equal(result.items[0].workflow.milestones.daysUntilMobilization, 1);
  assert.equal(result.items[0].permissions.canEdit, true);
  assert.equal(result.items[0].workflow.commercialReadiness.status, 'NOT_RELEASED');
});

test('card da execução mostra verificações semanais vencidas até serem concluídas', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-01' }, manager, { database });
  state.workflow.stage = 'EXECUTION';
  state.workflow.createdAt = new Date('2026-09-01T12:00:00Z');
  const beforeThursday = await listProjectWorkflows({}, manager, { database, now: new Date('2026-09-10T02:59:59Z') });
  assert.equal(beforeThursday.items[0].workflow.weeklyReviewPendingCount, 1);
  const onThursday = await listProjectWorkflows({}, manager, { database, now: new Date('2026-09-10T03:00:00Z') });
  assert.equal(onThursday.items[0].workflow.weeklyReviewPendingCount, 2);
  state.weeklyReviews.push({
    weekStartDate: new Date('2026-08-31T00:00:00Z'),
    checks: Object.fromEntries(PROJECT_EXECUTION_WEEKLY_CHECKS.map(item => [item.key, true])),
    completedAt: new Date('2026-09-10T12:00:00Z')
  });
  const afterReview = await listProjectWorkflows({}, manager, { database, now: new Date('2026-09-10T12:00:00Z') });
  assert.equal(afterReview.items[0].workflow.weeklyReviewPendingCount, 1);
});

test('listagem preserva líder e equipe da programação operacional no card do projeto', async () => {
  const { database, state } = fakeDatabase();
  state.operationalMission = {
    id: 'mission-1',
    stage: 'MOBILIZATION',
    scheduleStatus: 'CONFIRMED',
    version: 3,
    kanbanOrder: 2,
    mobilizationDate: new Date('2026-09-15T00:00:00Z'),
    executionStartDate: new Date('2026-09-16T00:00:00Z'),
    executionEndDate: new Date('2026-09-20T00:00:00Z'),
    returnDate: null,
    headquartersResponsibleName: 'Líder de Campo',
    headquartersResponsibleRole: 'Supervisor',
    headquartersResponsibleCollaboratorId: 'collaborator-1',
    allocations: [{
      id: 'allocation-1',
      collaboratorId: 'collaborator-1',
      jobRoleId: 'role-1',
      collaborator: {
        id: 'collaborator-1',
        name: 'Líder de Campo',
        isActive: true,
        jobRole: { id: 'role-1', name: 'Supervisor' }
      },
      jobRole: { id: 'role-1', name: 'Supervisor' }
    }]
  };
  const result = await listProjectWorkflows({}, manager, { database });
  const mission = result.items[0].operationalMission;
  assert.equal(mission.headquartersResponsibleName, 'Líder de Campo');
  assert.equal(mission.headquartersResponsibleRole, 'Supervisor');
  assert.equal(mission.participantCount, 1);
  assert.equal(mission.allocations[0].collaborator.name, 'Líder de Campo');
  assert.equal(mission.allocations[0].collaborator.role, 'Supervisor');
  assert.deepEqual(mission.allocations[0].periods, [{ startDate: '2026-09-15', endDate: '2026-09-20' }]);
  assert.equal(state.lastProjectFindManyInput.select.efetivoMissionPlans.select.allocations.select.collaborator.select.jobRole.select.name, true);
});

test('documentação da equipe definitiva usa ciclos individuais e preserva confirmações manuais', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-11-17' }, manager, { database });
  state.operationalMission = {
    id: 'mission-docs', stage: 'STANDBY', scheduleStatus: 'CONFIRMED', version: 1,
    mobilizationDate: new Date('2026-11-17'), executionStartDate: new Date('2026-11-18'), executionEndDate: new Date('2026-12-15'), returnDate: null,
    allocations: [{ id: 'allocation-docs', collaboratorId: 'person-docs', jobRoleId: 'role-1',
      collaborator: { id: 'person-docs', name: 'Pessoa', isActive: true }, jobRole: { id: 'role-1', name: 'Mecânico' },
      cycles: [{ mobilizationDate: new Date('2026-11-20'), demobilizationDate: new Date('2026-11-25') },
        { mobilizationDate: new Date('2026-12-01'), demobilizationDate: null }] }]
  };
  const result = await getProjectWorkflow('project-1', manager, { database });
  const member = result.workflow.teamPreparation.members[0];
  assert.deepEqual(member.periods, [{ startDate: '2026-11-20', endDate: '2026-11-25' }, { startDate: '2026-12-01', endDate: '2026-12-15' }]);
  assert(member.checks.every(check => check.status === 'PENDING' && check.source === 'MANUAL'));
  assert.equal(result.workflow.resourcePlanning.team.complianceSource, 'CONECTA');
});

test('fluxo legado resumido nasce direto na etapa escolhida, sincroniza a missão oficial e libera o gate de mobilização', async () => {
  const { database, state } = fakeDatabase();
  state.operationalMission = {
    id: 'mission-1', stage: 'STANDBY', scheduleStatus: 'CONFIRMED', version: 3, kanbanOrder: 0,
    mobilizationDate: new Date('2026-09-01T00:00:00Z'),
    executionStartDate: new Date('2026-09-02T00:00:00Z'),
    executionEndDate: new Date('2026-09-10T00:00:00Z'),
    returnDate: null,
    headquartersResponsibleName: 'Líder de Campo', headquartersResponsibleRole: 'Supervisor', headquartersResponsibleCollaboratorId: 'collaborator-1',
    allocations: [{ id: 'allocation-1', collaboratorId: 'collaborator-1', jobRoleId: 'role-1', collaborator: { id: 'collaborator-1', name: 'Líder de Campo', isActive: true, jobRole: { id: 'role-1', name: 'Supervisor' } }, jobRole: { id: 'role-1', name: 'Supervisor' } }]
  };
  const synchronizedStages = [];
  const result = await startLegacyProjectWorkflowSummary('project-1', {
    stage: 'EXECUTION',
    leaderUserId: 'leader-1',
    plannerUserId: 'leader-2',
    startDate: '2026-09-02',
    endDate: null,
    demobilizationDate: null,
    equipmentSelections: [{ categoryId: 'category-1', equipmentIds: ['equipment-1'] }]
  }, manager, { database, synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage) });
  assert.equal(result.workflow.stage, 'EXECUTION');
  assert.equal(result.workflow.legacySummaryEntryStage, 'EXECUTION');
  assert.deepEqual(synchronizedStages, ['EXECUTION']);
  assert.equal(state.project.startDate.toISOString().slice(0, 10), '2026-09-02');
  assert.equal(state.equipmentCategoryPlans.length, 1);
  assert.deepEqual(state.equipmentCategoryPlans[0].equipmentIds, ['equipment-1']);
  assert.equal(result.workflow.equipmentPlanDefined, true);
  // Preparação foi deliberadamente pulada: o gate não pode bloquear retiradas do Estoque por frentes
  // que nunca existiram para este projeto.
  assert.equal(result.workflow.mobilizationGate.ready, true);
  assert.deepEqual(result.workflow.mobilizationGate.blockers, []);
  assert.equal(result.workflow.mobilizationAuthorization.authorized, true);
  // Etapas anteriores à de entrada (Handover, Análise inicial, Planejamento, Preparação, Mobilização) somem da
  // pendência real — a régua de etapas do front trata isso via `legacySummaryEntryStage`.
  assert.equal(result.workflow.handoverGate.ready, true);
});

test('fluxo legado resumido fecha o projeto direto quando a etapa escolhida é Encerrada', async () => {
  const { database, state } = fakeDatabase();
  state.operationalMission = {
    id: 'mission-1', stage: 'STANDBY', scheduleStatus: 'CONFIRMED', version: 1, kanbanOrder: 0,
    mobilizationDate: new Date('2026-08-01T00:00:00Z'),
    executionStartDate: new Date('2026-08-02T00:00:00Z'),
    executionEndDate: new Date('2026-08-10T00:00:00Z'),
    returnDate: new Date('2026-08-12T00:00:00Z'),
    headquartersResponsibleName: 'Líder de Campo', headquartersResponsibleRole: 'Supervisor', headquartersResponsibleCollaboratorId: 'collaborator-1',
    allocations: [{ id: 'allocation-1', collaboratorId: 'collaborator-1', jobRoleId: 'role-1', collaborator: { id: 'collaborator-1', name: 'Líder de Campo', isActive: true, jobRole: { id: 'role-1', name: 'Supervisor' } }, jobRole: { id: 'role-1', name: 'Supervisor' } }]
  };
  const result = await startLegacyProjectWorkflowSummary('project-1', {
    stage: 'FINISHED',
    leaderUserId: 'leader-1',
    plannerUserId: 'leader-2',
    startDate: '2026-08-02',
    endDate: '2026-08-10',
    demobilizationDate: '2026-08-12',
    equipmentSelections: []
  }, manager, { database, synchronizeOfficialMissionStage: async () => null });
  assert.equal(result.workflow.stage, 'FINISHED');
  assert.equal(result.workflow.fieldCompletionDate, '2026-08-10');
  assert.ok(result.workflow.closedAt);
  assert.equal(state.project.isActive, false);
  assert.equal(state.project.acompanhamentoReviewedAt, null);
  assert.ok(state.project.acompanhamentoReportArchivedAt);
  assert.equal(state.project.demobilizationDate.toISOString().slice(0, 10), '2026-08-12');
});

test('admin encerra handover pelo fluxo resumido sem missão, preservando dados e histórico', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannerUserId: 'leader-2' }, manager, { database });
  const previous = structuredClone(state);
  const now = new Date('2026-10-27T12:00:00Z');
  const detail = await convertProjectWorkflowToLegacySummary('project-1', {
    version: 1, stage: 'FINISHED', reason: 'Projeto antigo já concluído.'
  }, manager, { database, now });
  assert.equal(detail.workflow.stage, 'FINISHED');
  assert.equal(detail.workflow.legacySummaryEntryStage, 'FINISHED');
  assert.equal(detail.workflow.version, 2);
  assert.equal(detail.workflow.closedAt.toISOString(), now.toISOString());
  assert.equal(detail.workflow.closedBy.id, 'manager-1');
  assert.equal(detail.workflow.acceptedAt, null);
  assert.equal(detail.workflow.leaderUserId, 'leader-1');
  assert.equal(detail.workflow.plannerUserId, 'leader-2');
  assert.equal(detail.workflow.permissions.canConvertLegacySummary, true);
  assert.equal(detail.workflow.permissions.canEdit, false);
  assert.equal(state.operationalMission, null);
  assert.deepEqual(state.project, {
    ...previous.project, isActive: false, acompanhamentoReviewedAt: null, acompanhamentoReportArchivedAt: now
  });
  assert.deepEqual(state.checklists, previous.checklists);
  assert.deepEqual(state.authorizedUsers, previous.authorizedUsers);
  assert.deepEqual(state.events.slice(0, -1), previous.events);
  const event = state.events.at(-1);
  assert.equal(event.actorUserId, 'manager-1');
  assert.equal(event.action, 'WORKFLOW_ADMIN_LEGACY_SUMMARY');
  assert.equal(event.data.previousStage, 'HANDOVER');
  assert.equal(event.data.reason, 'Projeto antigo já concluído.');
  assert.equal(detail.workflow.stageTimeline.FINISHED.enteredAt, event.createdAt.toISOString());
  const listing = await listProjectWorkflows({}, manager, { database });
  assert.equal(listing.items[0].workflow.stageTimeline.FINISHED.enteredAt, event.createdAt.toISOString());
});

test('admin reposiciona o fluxo resumido em qualquer etapa e limpa o encerramento ao voltar', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  const stages = ['FINISHED', 'MOBILIZATION', 'EXECUTION', 'DEMOBILIZATION', 'POST_JOB', 'FINAL_MEASUREMENT'];
  for (const [index, stage] of stages.entries()) {
    const detail = await convertProjectWorkflowToLegacySummary('project-1', {
      version: index + 1, stage, reason: 'Correção administrativa da etapa.'
    }, manager, { database });
    assert.equal(detail.workflow.stage, stage);
    assert.equal(detail.workflow.legacySummaryEntryStage, stage);
    assert.equal(detail.workflow.mobilizationGate.ready, true);
    if (stage !== 'FINISHED') {
      assert.equal(state.workflow.closedAt, null);
      assert.equal(state.workflow.closedByUserId, null);
      assert.equal(state.project.isActive, true);
      assert.equal(state.project.acompanhamentoReportArchivedAt, null);
    }
  }
  assert.equal(state.events[2].data.previousStage, 'FINISHED');
  assert.ok(state.events[2].data.previousClosedAt);
});

test('falha ao arquivar desfaz o encerramento e preserva a versão e o histórico', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  const previous = structuredClone(state);
  database.project.update = async () => { throw new Error('Falha ao arquivar'); };
  await assert.rejects(convertProjectWorkflowToLegacySummary('project-1', {
    version: 1, stage: 'FINISHED', reason: 'Obra concluída.'
  }, manager, { database }), /Falha ao arquivar/);
  assert.deepEqual(state.workflow, previous.workflow);
  assert.deepEqual(state.project, previous.project);
  assert.deepEqual(state.events, previous.events);
});

test('conversão administrativa não fica disponível para gestor, líder ou demais contas internas', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  const before = structuredClone(state);
  const internalManager = { ...leader, isManager: true, user: { ...leader.user, moduleRoles: ['efetivo:manager'] } };
  for (const context of [internalManager, leader, planner, viewer, commercial, { isManager: true }]) {
    await assert.rejects(convertProjectWorkflowToLegacySummary('project-1', {
      version: 1, stage: 'FINISHED', reason: 'Encerramento.'
    }, context, { database }), error => error.statusCode === 403 && error.code === 'PROJECT_WORKFLOW_ADMIN_REQUIRED');
    const detail = await getProjectWorkflow('project-1', context, { database });
    assert.equal(detail.workflow.permissions.canConvertLegacySummary, false);
  }
  assert.deepEqual(state, before);
});

test('conversão administrativa rejeita versão desatualizada e desfaz tudo se a sincronização falhar', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  const before = structuredClone(state);
  const payload = { version: 1, stage: 'FINISHED', reason: 'Encerramento.' };
  await assert.rejects(convertProjectWorkflowToLegacySummary('project-1', { ...payload, version: 2 }, manager, { database }),
    error => error.code === 'PROJECT_WORKFLOW_VERSION_CONFLICT');
  assert.deepEqual(state, before);
  await assert.rejects(convertProjectWorkflowToLegacySummary('project-1', payload, manager, {
    database, synchronizeOfficialMissionStage: async () => { throw new Error('Falha na missão'); }
  }), /Falha na missão/);
  assert.deepEqual(state, before);
});

test('conversão preserva a execução na Sede e rejeita etapas exclusivas de campo', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  state.workflow.executedAtHeadquarters = true;
  for (const stage of ['MOBILIZATION', 'DEMOBILIZATION']) {
    await assert.rejects(convertProjectWorkflowToLegacySummary('project-1', {
      version: 1, stage, reason: 'Correção.'
    }, manager, { database }), error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED');
  }
  const result = await convertProjectWorkflowToLegacySummary('project-1', {
    version: 1, stage: 'EXECUTION', reason: 'Obra na Sede já em execução.'
  }, manager, { database });
  assert.equal(result.workflow.executedAtHeadquarters, true);
  assert.equal(result.workflow.stage, 'EXECUTION');
});

test('fluxo legado resumido exige uma programação oficial já existente', async () => {
  const { database } = fakeDatabase();
  await assert.rejects(
    startLegacyProjectWorkflowSummary('project-1', {
      stage: 'EXECUTION', leaderUserId: 'leader-1', plannerUserId: 'leader-2', startDate: '2026-09-02', endDate: null, demobilizationDate: null, equipmentSelections: []
    }, manager, { database }),
    error => error.code === 'PROJECT_WORKFLOW_LEGACY_SUMMARY_MISSION_REQUIRED'
  );
});

test('fluxo legado resumido: catálogo de equipamentos traz todas as categorias ativas para adicionar, não só as do romaneio', async () => {
  const { database } = fakeDatabase();
  const result = await listProjectWorkflowLegacySummaryEquipment('project-1', manager, { database });
  assert.equal(result.categories.length, 1);
  assert.equal(result.categories[0].id, 'category-1');
  assert.deepEqual(result.categories[0].equipment.map(item => item.id), ['equipment-1']);
  // Sem romaneio cadastrado no banco fake, nada aparece pré-marcado — só o catálogo para adicionar manualmente.
  assert.deepEqual(result.currentEquipmentIds, []);
});

test('Comercial consulta os sinais sem receber campos de edição ou permissão operacional', async () => {
  const { database } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  const result = await getProjectWorkflow('project-1', commercial, { database });
  assert.equal(result.workflow.permissions.canEditCommercial, false);
  assert.equal(result.workflow.permissions.canEdit, false);
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'checklist', version: 1, key: 'HANDOVER_WHATSAPP_GROUP', status: 'DONE' }, commercial, { database }),
    error => error.code === 'PROJECT_WORKFLOW_CHECKLIST_INVALID'
  );
  await assert.rejects(
    startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, commercial, { database }),
    error => error.code === 'PROJECT_WORKFLOW_MANAGER_REQUIRED'
  );
});

test('antigo líder com papel Comercial não mantém poderes operacionais', async () => {
  const { database } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  const formerLeader = { actorUserId: 'leader-1', user: { id: 'leader-1', accountType: 'INTERNAL', moduleRoles: ['efetivo:commercial'] } };
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'checklist', version: 1, key: 'HANDOVER_WHATSAPP_GROUP', status: 'DONE' }, formerLeader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_CHECKLIST_INVALID'
  );
});

test('fato CRM é exposto como somente leitura', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.commercialFacts.push({
    id: 'crm-fact', projectId: 'project-1', key: 'CONTRACT_SIGNED', status: 'CONFIRMED', source: 'CRM',
    reference: 'CTR-1', note: null, occurredOn: new Date('2026-09-01T00:00:00Z'), sourceVersion: 'v2', updatedAt: new Date()
  });
  Object.assign(state.workflow, {
    commercialExpectedMobilizationDate: new Date('2026-09-29T00:00:00Z'),
    commercialExpectedStartDate: new Date('2026-10-01T00:00:00Z'),
    commercialExpectedDurationDays: 30,
    commercialWhatsappGroupCreated: true,
    commercialParticipantsIncluded: true,
    commercialClientContactName: 'Contato Cliente',
    commercialAssumptions: 'Atendimento em turno administrativo.',
    commercialSourceUpdatedAt: new Date('2026-09-01T12:00:00Z')
  });
  const detail = await getProjectWorkflow('project-1', commercial, { database });
  const crmFact = detail.workflow.commercialFacts.find(item => item.key === 'CONTRACT_SIGNED');
  assert.equal(crmFact.readOnly, true);
  assert.equal(crmFact.sourceVersion, 'v2');
  assert.equal(detail.workflow.commercialExpectedMobilizationDate, '2026-09-29');
  assert.equal(detail.workflow.commercialExpectedStartDate, '2026-10-01');
  assert.equal(detail.workflow.commercialExpectedDurationDays, 30);
  assert.equal(detail.workflow.commercialWhatsappGroupCreated, true);
  assert.equal(state.workflow.version, 1);
  assert.equal(state.commercialFacts[0].status, 'CONFIRMED');
  assert.equal(state.events.length, 1);
});

test('Líder registra o contato inicial com nome e data sem editar as datas do CRM', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.workflow.stage = 'INITIAL_ANALYSIS';
  let detail = await updateProjectWorkflow('project-1', {
    action: 'analysis_contact', version: 1, made: true, contactName: 'Marina Souza', contactPhone: '(11) 99999-9999', contactDate: '2026-09-11'
  }, leader, { database });
  assert.equal(detail.workflow.analysisClientContactMade, true);
  assert.equal(detail.workflow.analysisClientContactName, 'Marina Souza');
  assert.equal(detail.workflow.analysisClientContactPhone, '(11) 99999-9999');
  assert.equal(detail.workflow.analysisClientContactDate, '2026-09-11');
  assert.equal(state.events.at(-1).action, 'WORKFLOW_ANALYSIS_CONTACT');
  detail = await updateProjectWorkflow('project-1', {
    action: 'analysis_contact', version: detail.workflow.version, made: false
  }, leader, { database });
  assert.equal(detail.workflow.analysisClientContactMade, false);
  assert.equal(detail.workflow.analysisClientContactName, null);
  assert.equal(detail.workflow.analysisClientContactPhone, null);
  assert.equal(detail.workflow.analysisClientContactDate, null);
});

test('checklist do contato com o cliente: responde Sim/Não com observação opcional e persiste por chave', async () => {
  const { database } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  let detail = await updateProjectWorkflow('project-1', {
    action: 'client_contact_check', version: 1, key: 'MULTI_DAY_INTEGRATION', answer: true, note: 'Três dias, presencial.'
  }, leader, { database });
  let item = detail.workflow.clientContactChecklist.find(entry => entry.key === 'MULTI_DAY_INTEGRATION');
  assert.equal(item.answer, true);
  assert.equal(item.note, 'Três dias, presencial.');
  assert.equal(detail.workflow.clientContactChecklist.filter(entry => entry.answer !== null).length, 1);
  // outra pergunta não fica contaminada pela primeira resposta
  const untouched = detail.workflow.clientContactChecklist.find(entry => entry.key === 'ONSITE_MEALS');
  assert.equal(untouched.answer, null);
  // responder sem nota preserva a nota já registrada
  detail = await updateProjectWorkflow('project-1', {
    action: 'client_contact_check', version: detail.workflow.version, key: 'MULTI_DAY_INTEGRATION', answer: false
  }, leader, { database });
  item = detail.workflow.clientContactChecklist.find(entry => entry.key === 'MULTI_DAY_INTEGRATION');
  assert.equal(item.answer, false);
  assert.equal(item.note, 'Três dias, presencial.');
});

test('papel Comercial não pode ser designado Líder nem aparece nos candidatos', async () => {
  const { database, state } = fakeDatabase();
  await assert.rejects(
    startProjectWorkflow('project-1', { leaderUserId: 'commercial-1', plannedMobilizationDate: '2027-02-15' }, manager, { database }),
    error => error.code === 'INVALID_PROJECT_WORKFLOW_LEADER'
  );
  const leaders = await listProjectWorkflowLeaders({ database });
  assert.equal(leaders.some(item => item.id === 'commercial-1'), false);
  assert.deepEqual(state.lastUserFindManyInput.where.OR[1].moduleRoles.some.role.in, ['EFETIVO_MANAGER', 'EFETIVO_VIEWER']);
});

test('oito fatos recebidos do CRM completam a sinalização sem mover a etapa', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.commercialFacts.push(...PROJECT_WORKFLOW_COMMERCIAL_FACTS.map((definition, index) => ({
    id: `crm-${index}`, projectId: 'project-1', key: definition.key, status: 'CONFIRMED', source: 'CRM',
    occurredOn: new Date('2026-09-09T00:00:00Z'), reference: definition.evidence === 'reference' ? 'REF-1' : null,
    note: definition.evidence === 'note' ? 'Condição definida' : null
  })));
  const result = await getProjectWorkflow('project-1', manager, { database });
  assert.equal(result.workflow.commercialReadiness.status, 'RELEASED');
  assert.equal(result.workflow.stage, 'HANDOVER');
  const list = await listProjectWorkflows({}, manager, { database });
  assert.equal(list.items[0].workflow.commercialReadiness.status, result.workflow.commercialReadiness.status);
});

test('áreas editam somente suas frentes do planejamento e não obtêm poderes do Líder', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'MOBILIZATION_PLANNING';
  let detail = await updateProjectWorkflow('project-1', {
    action: 'logistics_plan', version: 1,
    vehicleRequired: false, vehicleQuantity: null, vehicleType: null,
    freightRequired: false,
    lodgingRequired: false, lodgingPeopleCount: null, lodgingExpectedDate: null,
    lodgingRequested: null, lodgingRequestedAt: null, lodgingCompletedAt: null
  }, operations, { database });
  assert.equal(detail.workflow.planningReadiness.completed, 2);
  assert.equal(detail.workflow.permissions.canEditLogisticsPlanning, true);
  detail = await updateProjectWorkflow('project-1', { action: 'team_plan', version: 2, defined: true, demands: [{ jobRoleId: 'role-1', requiredCount: 2 }] }, operations, { database });
  assert.equal(detail.workflow.planningReadiness.completed, 3);
  await assert.rejects(
    updateProjectWorkflow('project-1', {
      action: 'supply_plan', version: 3, defined: true,
      items: [{ id: 'stock-stock-filter-1', stockItemId: 'stock-filter-1', type: 'FILTRO', name: 'Filtro 10 µm', unitLabel: 'un', requiredQuantity: 2, requestedAt: null, purchasedAt: null }]
    }, operations, { database }),
    error => error.code === 'PROJECT_WORKFLOW_RESOURCE_PLANNING_EDIT_FORBIDDEN'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 3, stage: 'WAITING_PLANNING' }, operations, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'documentation_category', version: 3, type: 'EXAM', required: true }, administrative, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
});

test('Líder acompanha documentação nomeada com datas e histórico', async () => {
  const { database, state } = fakeDatabase();
  let detail = await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  detail = await updateProjectWorkflow('project-1', { action: 'documentation_category', version: detail.workflow.version, type: 'EXAM', required: true }, leader, { database });
  detail = await updateProjectWorkflow('project-1', { action: 'documentation_requirement_create', version: detail.workflow.version, type: 'EXAM', name: 'Audiometria' }, leader, { database });
  const item = detail.workflow.documentationCategories.find(category => category.type === 'EXAM').requirements[0];
  assert.equal(item.status, 'PENDING');
  detail = await updateProjectWorkflow('project-1', {
    action: 'documentation_requirement_update', version: detail.workflow.version, requirementId: item.id,
    status: 'REQUESTED', requestedAt: '2026-09-10', confirmedAt: null
  }, leader, { database });
  detail = await updateProjectWorkflow('project-1', {
    action: 'documentation_requirement_update', version: detail.workflow.version, requirementId: item.id,
    status: 'CONFIRMED', requestedAt: '2026-09-10', confirmedAt: '2026-09-11'
  }, leader, { database });
  const confirmed = detail.workflow.documentationCategories.find(category => category.type === 'EXAM').requirements[0];
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.equal(confirmed.requestedAt, '2026-09-10');
  assert.equal(confirmed.confirmedAt, '2026-09-11');
  assert.equal(confirmed.history.length, 3);
  assert.equal(state.documentationHistory.length, 3);
  assert.equal(detail.workflow.documentationReadiness.completed, 1);
});

test('checklist de outra etapa não pode ser antecipado por chamada direta', async () => {
  const { database } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'checklist', version: 1, key: 'DEMOB_FIELD_SCOPE_COMPLETED', status: 'DONE' }, manager, { database }),
    error => error.code === 'PROJECT_WORKFLOW_CHECKLIST_STAGE_FORBIDDEN'
  );
});

function makeStateReadyForMobilization(state) {
  state.workflow.stage = 'PREPARATION';
  state.workflow.acceptedAt = new Date('2026-09-01T12:00:00Z');
  state.workflow.equipmentPlanDefined = true;
  state.workflow.supplyPlanDefined = true;
  state.workflow.logisticsPlan = { lodgingRequired: true, freightRequired: false };
  state.workflow.preJobScheduledDate = new Date('2026-09-09T00:00:00Z');
  state.workflow.preJobCompletedDate = new Date('2026-09-10T00:00:00Z');
  state.workflow.qsmsVerified = true;
  state.workflow.qsmsVerificationNote = 'APR e requisitos específicos do cliente verificados.';
  state.workflow.travelPlan = {
    lodgingRequestedDate: '2026-09-09',
    lodgingConfirmedDate: '2026-09-10',
    teamTransportDefined: true,
    teamTransportMode: 'OWN',
    teamTransportVehicleType: 'PICKUP',
    teamTransportQuantity: 1,
    freightDefined: false,
    freightMode: null,
    freightVehicleType: null,
    freightQuantity: null,
    freightDepartureDate: null,
    freightDepartureTime: null
  };
  state.workflow.supplyPlan = [{
    id: 'stock-stock-filter-1',
    stockItemId: 'stock-filter-1',
    type: 'FILTRO',
    name: 'Filtro 10 µm',
    unitLabel: 'un',
    requiredQuantity: 2,
    requestedAt: null,
    purchasedAt: null
  }];
  state.equipmentCategoryPlans.push({
    id: 'equipment-plan-ready',
    projectId: 'project-1',
    categoryId: 'category-1',
    equipmentIds: ['equipment-1']
  });
  state.preparationItemChecks.push(
    ...PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS.EQUIPMENT.map(item => ({
      id: `preparation-equipment-${item.key}`,
      projectId: 'project-1',
      itemType: 'EQUIPMENT',
      itemId: 'equipment-1',
      key: item.key,
      status: 'DONE',
      createdAt: new Date(),
      updatedAt: new Date()
    })),
    ...PROJECT_WORKFLOW_PREPARATION_ITEM_CHECKS.MATERIAL.map(item => ({
      id: `preparation-material-${item.key}`,
      projectId: 'project-1',
      itemType: 'MATERIAL',
      itemId: 'stock-stock-filter-1',
      key: item.key,
      status: 'DONE',
      createdAt: new Date(),
      updatedAt: new Date()
    }))
  );
  state.checklists.push(...PROJECT_WORKFLOW_CHECKLISTS
    .filter(item => item.section.startsWith('D15_'))
    .filter(item => !state.checklists.some(existing => existing.key === item.key))
    .map(item => ({ id: `check-${item.key}`, projectId: 'project-1', key: item.key, status: 'DONE' })));
  state.commercialFacts.push(...PROJECT_WORKFLOW_COMMERCIAL_FACTS.map(item => ({
    id: `fact-${item.key}`,
    projectId: 'project-1',
    key: item.key,
    status: 'CONFIRMED',
    source: 'MANUAL',
    occurredOn: new Date('2026-09-09T00:00:00Z'),
    reference: item.evidence === 'reference' ? 'REF-1' : null,
    note: item.evidence === 'note' ? 'Condição definida' : null
  })));
  state.documentationCategories.push(...['DOCUMENT', 'EXAM', 'TRAINING', 'QUALITY', 'CERTIFICATION'].map((type, index) => ({
    id: `documentation-category-${index + 1}`,
    projectId: 'project-1',
    type,
    required: false,
    createdAt: new Date(),
    updatedAt: new Date()
  })));
  state.operationalMission = {
    id: 'mission-ready',
    stage: 'STANDBY',
    scheduleStatus: 'CONFIRMED',
    version: 1,
    kanbanOrder: 0,
    mobilizationDate: new Date('2026-09-29T00:00:00Z'),
    executionStartDate: new Date('2026-09-30T00:00:00Z'),
    executionEndDate: new Date('2026-10-10T00:00:00Z'),
    returnDate: null,
    headquartersResponsibleName: 'Responsável de campo',
    headquartersResponsibleRole: 'Supervisor',
    headquartersResponsibleCollaboratorId: 'collaborator-1',
    allocations: [{
      id: 'allocation-ready',
      collaboratorId: 'collaborator-1',
      jobRoleId: 'role-1',
      collaborator: { id: 'collaborator-1', name: 'João da Silva', isActive: true, jobRole: { id: 'role-1', name: 'Mecânico' },
        user: { id: 'report-user-1', isActive: true, accountType: 'INTERNAL', role: 'COLLABORATOR', moduleRoles: [{ role: 'RDO_COLLABORATOR' }] } },
      jobRole: { id: 'role-1', name: 'Mecânico' }
    }]
  };
  state.teamMemberChecks.push(...PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS.map(item => ({
    id: `team-check-${item.key}`,
    projectId: 'project-1',
    collaboratorId: 'collaborator-1',
    key: item.key,
    status: 'DONE',
    source: 'MANUAL',
    createdAt: new Date(),
    updatedAt: new Date()
  })));
  state.clientReleases.push({
    id: 'client-attendance',
    projectId: 'project-1',
    key: 'ATTENDANCE_CONFIRMATION',
    attendanceDate: new Date('2026-09-30T00:00:00Z'),
    attendanceConfirmedAt: new Date(),
    requested: false,
    completed: false,
    source: 'MANUAL',
    createdAt: new Date(),
    updatedAt: new Date()
  }, ...PROJECT_WORKFLOW_CLIENT_RELEASES.map(item => ({
    id: `client-${item.key}`,
    projectId: 'project-1',
    key: item.key,
    attendanceDate: null,
    attendanceConfirmedAt: null,
    requested: true,
    requestedAt: new Date('2026-09-09T00:00:00Z'),
    requestedTo: 'Marina',
    completed: true,
    completedAt: new Date('2026-09-10T00:00:00Z'),
    source: 'MANUAL',
    createdAt: new Date(),
    updatedAt: new Date()
  })));
}

test('D-30 completo permite entrar em Preparação', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'MOBILIZATION_PLANNING';
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'PREPARATION' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED'
  );
  let detail = await updateProjectWorkflow('project-1', { action: 'team_plan', version: 1, defined: true, demands: [{ jobRoleId: 'role-1', requiredCount: 2 }] }, leader, { database });
  assert.equal(detail.workflow.resourcePlanning.team.demands[0].hiringNeed, 2);
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'equipment_plan', version: detail.workflow.version, defined: true, selections: [{ categoryId: 'category-1', equipmentIds: ['equipment-inexistente'] }] }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EQUIPMENT_INVALID'
  );
  detail = await updateProjectWorkflow('project-1', { action: 'equipment_plan', version: detail.workflow.version, defined: true, selections: [{ categoryId: 'category-1', equipmentIds: ['equipment-1'] }] }, leader, { database });
  assert.equal(detail.workflow.resourcePlanning.equipment.categories[0].name, 'Bombas');
  assert.deepEqual(detail.workflow.resourcePlanning.equipment.equipmentIds, ['equipment-1']);
  detail = await updateProjectWorkflow('project-1', {
    action: 'supply_plan', version: detail.workflow.version, defined: true,
    items: [
      { id: 'stock-stock-filter-1', stockItemId: 'stock-filter-1', type: 'FILTRO', name: 'nome ignorado', unitLabel: 'kg', requiredQuantity: 6, requestedAt: '2026-09-10', purchasedAt: null },
      { id: 'custom-chemical-1', stockItemId: null, type: 'PRODUTO_QUIMICO', name: 'Produto especial', unitLabel: 'L', requiredQuantity: 2, requestedAt: null, purchasedAt: null }
    ]
  }, supplies, { database });
  assert.equal(detail.workflow.resourcePlanning.supplies.items[0].name, 'Filtro 10 µm');
  assert.equal(detail.workflow.resourcePlanning.supplies.items[0].availableQuantity, 4);
  assert.equal(detail.workflow.resourcePlanning.supplies.items[0].shortageQuantity, 2);
  assert.equal(detail.workflow.resourcePlanning.supplies.items[1].stockItemId, null);
  assert.equal(detail.workflow.resourcePlanning.supplies.items[1].purchaseRequired, true);
  assert.equal(detail.workflow.resourcePlanning.supplies.purchasePendingCount, 2);
  detail = await updateProjectWorkflow('project-1', {
    action: 'logistics_plan', version: detail.workflow.version,
    vehicleRequired: true, vehicleQuantity: 1, vehicleType: 'CAMINHAO',
    freightRequired: false,
    lodgingRequired: true, lodgingPeopleCount: 4, lodgingExpectedDate: null,
    lodgingRequested: false, lodgingRequestedAt: null, lodgingCompletedAt: null
  }, operations, { database });
  assert.equal(detail.workflow.resourcePlanning.logistics.lodgingExpectedDate, '2026-09-29');
  assert.equal(detail.workflow.resourcePlanning.logistics.complete, true);
  assert.deepEqual(detail.workflow.resourcePlanning.logistics.warnings, ['Hospedagem ainda não solicitada']);
  const result = await updateProjectWorkflow('project-1', { action: 'stage', version: detail.workflow.version, stage: 'PREPARATION' }, leader, { database });
  assert.equal(result.workflow.stage, 'PREPARATION');
  assert.ok(result.workflow.preparationReadiness.total > 0);
  assert.equal(result.workflow.preparationResources.equipment.items.length, 1);
  assert.equal(result.workflow.preparationResources.materials.items.length, 2);
  assert.equal(result.workflow.preparationResources.equipment.items[0].availabilityStatus, 'AVAILABLE');
  assert.equal(result.workflow.preparationResources.equipment.items[0].maintenance.status, 'NOT_REQUIRED');
  assert.equal(result.workflow.preparationResources.equipment.items[0].calibration.status, 'NOT_REQUIRED');
  assert.equal(result.workflow.preparationResources.materials.items[0].availableInStock, false);
});

test('QSMS edita sua frente sem avançar a etapa', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'PREPARATION';
  let result = await updateProjectWorkflow('project-1', { action: 'qsms', version: 1, verified: true }, qsms, { database });
  assert.equal(result.workflow.qsms.verified, true);
  // marcado como verificado já libera a frente, mesmo sem o registro do que foi verificado
  assert.equal(result.workflow.preparationReadiness.completed, 1);
  result = await updateProjectWorkflow('project-1', { action: 'qsms', version: 2, verificationNote: 'APR e documentação de segurança.' }, qsms, { database });
  assert.equal(result.workflow.qsms.verificationNote, 'APR e documentação de segurança.');
  assert.equal(result.workflow.preparationReadiness.completed, 1);
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'preparation_item_check', version: 3, itemType: 'EQUIPMENT', itemId: 'equipment-1', key: 'TESTED', status: 'DONE' }, qsms, { database }),
    error => error.code === 'PROJECT_WORKFLOW_PREPARATION_EDIT_FORBIDDEN'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 3, stage: 'MOBILIZATION_PLANNING' }, qsms, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
});

test('preparação acompanha equipe por colaborador e liberações do cliente com datas', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  let result = await updateProjectWorkflow('project-1', {
    action: 'team_member_check', version: 1, collaboratorId: 'collaborator-1', key: 'NOTIFIED', status: 'PENDING'
  }, operations, { database });
  assert.equal(result.workflow.teamPreparation.members[0].checks.find(item => item.key === 'NOTIFIED').status, 'PENDING');
  result = await updateProjectWorkflow('project-1', {
    action: 'team_member_check', version: 2, collaboratorId: 'collaborator-1', key: 'EXAMS_RELEASED', status: 'PENDING'
  }, administrative, { database });
  assert.equal(result.workflow.mobilizationGate.fronts.find(item => item.key === 'DOCUMENTATION').status, 'BLOCKED');
  result = await updateProjectWorkflow('project-1', {
    action: 'client_attendance', version: 3, attendanceDate: '2026-10-01'
  }, operations, { database, now: new Date('2026-09-12T15:00:00Z') });
  assert.equal(result.workflow.clientReleases.attendance.date, '2026-10-01');
  assert.equal(result.workflow.clientReleases.attendance.confirmed, true);
  result = await updateProjectWorkflow('project-1', {
    action: 'client_release', version: 4, key: 'CUSTOMER_REGISTRATION', requested: true,
    requestedAt: '2026-09-12', requestedTo: 'cadastro@filtrovali.com.br', completed: false, completedAt: null
  }, administrative, { database });
  const registration = result.workflow.clientReleases.customerRegistration;
  assert.equal(registration.email, 'cadastro@filtrovali.com.br');
  assert.equal(registration.completed, false);
  assert.equal(result.workflow.clientReleases.items.some(item => item.key === 'CUSTOMER_REGISTRATION'), false);
  result = await updateProjectWorkflow('project-1', {
    action: 'preparation_item_check', version: 5, itemType: 'MATERIAL', itemId: 'stock-stock-filter-1', key: 'SEPARATED', status: 'PENDING'
  }, supplies, { database });
  assert.equal(result.workflow.preparationResources.materials.items[0].checks[0].status, 'PENDING');
  assert.equal(result.workflow.mobilizationGate.fronts.find(item => item.key === 'MATERIALS').status, 'BLOCKED');
});

test('pré-job não aplicável é salvo, pode ser desmarcado e permite avançar sem datas', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.workflow.preJobScheduledDate = null;
  state.workflow.preJobCompletedDate = null;
  let detail = await getProjectWorkflow('project-1', leader, { database });
  assert.equal(detail.workflow.preJob.notApplicable, false);
  assert.equal(detail.workflow.mobilizationGate.ready, false);

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'pre_job', version: 1, notApplicable: true }, administrative, { database }),
    error => error.code === 'PROJECT_WORKFLOW_PREPARATION_EDIT_FORBIDDEN'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'pre_job', version: 2, notApplicable: true }, operations, { database }),
    error => error.code === 'PROJECT_WORKFLOW_VERSION_CONFLICT'
  );
  detail = await updateProjectWorkflow('project-1', { action: 'pre_job', version: 1, notApplicable: true }, operations, { database });
  assert.equal(state.workflow.preJobNotApplicable, true);
  assert.equal(detail.workflow.preJob.notApplicable, true);
  assert.equal(detail.workflow.preJob.scheduledDate, null);
  assert.equal(detail.workflow.preJob.completedDate, null);
  assert.equal(detail.workflow.preparationReadiness.percentage, 100);
  assert.equal(detail.workflow.mobilizationGate.ready, true);
  assert.equal(state.events.at(-1).action, 'WORKFLOW_PRE_JOB');
  assert.equal(state.events.at(-1).data.notApplicable, true);
  detail = await getProjectWorkflow('project-1', leader, { database });
  assert.equal(detail.workflow.preJob.notApplicable, true);

  detail = await updateProjectWorkflow('project-1', { action: 'pre_job', version: 2, notApplicable: false }, operations, { database });
  assert.equal(detail.workflow.preJob.notApplicable, false);
  assert.equal(detail.workflow.mobilizationGate.ready, false);
  assert.equal(detail.workflow.mobilizationGate.preJob.blockers.length, 2);

  detail = await updateProjectWorkflow('project-1', { action: 'pre_job', version: 3, notApplicable: true }, operations, { database });
  detail = await updateProjectWorkflow('project-1', { action: 'stage', version: detail.workflow.version, stage: 'MOBILIZATION' }, leader, {
    database,
    now: new Date('2026-09-09T18:00:00Z'),
    synchronizeOfficialMissionStage: async () => null
  });
  assert.equal(detail.workflow.stage, 'MOBILIZATION');
  assert.equal(detail.workflow.mobilizationAuthorization.authorized, true);
});

test('alternar não aplicável preserva as datas já registradas do pré-job', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  for (const notApplicable of [true, false]) {
    const detail = await updateProjectWorkflow('project-1', { action: 'pre_job', version: state.workflow.version, notApplicable }, operations, { database });
    assert.equal(detail.workflow.preJob.notApplicable, notApplicable);
    assert.equal(detail.workflow.preJob.scheduledDate, '2026-09-09');
    assert.equal(detail.workflow.preJob.completedDate, '2026-09-10');
    assert.equal(detail.workflow.mobilizationGate.ready, true);
  }
});

test('preparação registra pré-job e viagem em campos estruturados com salvamento por área', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'PREPARATION';
  state.workflow.logisticsPlan = { lodgingRequired: true };

  let detail = await updateProjectWorkflow('project-1', {
    action: 'pre_job', version: 1, scheduledDate: '2026-09-12'
  }, operations, { database });
  assert.equal(detail.workflow.preJob.scheduledDate, '2026-09-12');
  assert.equal(detail.workflow.preJob.completedDate, null);

  detail = await updateProjectWorkflow('project-1', {
    action: 'pre_job', version: 2, completedDate: '2026-09-13'
  }, operations, { database });
  assert.equal(detail.workflow.preJob.completedDate, '2026-09-13');

  detail = await updateProjectWorkflow('project-1', {
    action: 'travel', version: 3, lodgingRequestedDate: '2026-09-12'
  }, administrative, { database });
  assert.equal(detail.workflow.travel.lodgingRequestedDate, '2026-09-12');

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'travel', version: 4, freightDefined: false }, administrative, { database }),
    error => error.code === 'PROJECT_WORKFLOW_PREPARATION_EDIT_FORBIDDEN'
  );
  detail = await updateProjectWorkflow('project-1', {
    action: 'travel', version: 4, teamTransportDefined: true
  }, operations, { database });
  detail = await updateProjectWorkflow('project-1', {
    action: 'travel', version: 5, teamTransportMode: 'OWN', teamTransportVehicleType: 'PICKUP', teamTransportQuantity: 2, freightDefined: false
  }, operations, { database });
  assert.equal(detail.workflow.travel.teamTransportMode, 'OWN');
  assert.equal(detail.workflow.travel.teamTransportVehicleType, 'PICKUP');
  assert.equal(detail.workflow.travel.teamTransportQuantity, 2);
  assert.equal(detail.workflow.travel.freightDefined, false);
  assert.equal(state.events.at(-1).action, 'WORKFLOW_TRAVEL');
});

test('transporte da equipe aceita ônibus, escolhas individuais e aplicação geral', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.workflow.stage = 'PREPARATION';
  state.operationalMission = {
    id: 'mission-1', stage: 'STANDBY', scheduleStatus: 'CONFIRMED', version: 1, kanbanOrder: 0,
    allocations: [
      { id: 'allocation-1', collaboratorId: 'collaborator-1', collaborator: { id: 'collaborator-1', name: 'Ana', isActive: true }, jobRole: { name: 'Técnica' } },
      { id: 'allocation-2', collaboratorId: 'collaborator-2', collaborator: { id: 'collaborator-2', name: 'Bruno', isActive: true }, jobRole: { name: 'Técnico' } }
    ]
  };
  let detail = await updateProjectWorkflow('project-1', { action: 'travel', version: 1, teamTransportDefined: true, teamTransportMode: 'BUS', teamTransportQuantity: 1 }, operations, { database });
  assert.equal(detail.workflow.travel.teamTransportMode, 'BUS');
  assert.equal(detail.workflow.teamPreparation.members.length, 2);
  detail = await updateProjectWorkflow('project-1', { action: 'travel', version: 2, teamTransportMember: { collaboratorId: 'collaborator-2', mode: 'PLANE', vehicleType: null } }, operations, { database });
  assert.deepEqual(detail.workflow.travel.teamTransportOverrides['collaborator-2'], { mode: 'PLANE', vehicleType: null });
  await assert.rejects(updateProjectWorkflow('project-1', { action: 'travel', version: 3, teamTransportMember: { collaboratorId: 'outsider', mode: 'PLANE', vehicleType: null } }, operations, { database }), error => error.code === 'PROJECT_WORKFLOW_TEAM_TRANSPORT_MEMBER_INVALID');
  detail = await updateProjectWorkflow('project-1', { action: 'travel', version: 3, teamTransportApplyAll: true }, operations, { database });
  assert.deepEqual(detail.workflow.travel.teamTransportOverrides, {});
});

test('datas comerciais destravadas (sem CRM) editáveis a qualquer momento; D-15 exige confirmar ou corrigir', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });

  // editável já na Análise inicial (qualquer etapa ativa), sem precisar de papel de área específico
  let detail = await updateProjectWorkflow('project-1', {
    action: 'commercial_dates', version: 1, expectedMobilizationDate: '2027-01-20', expectedStartDate: '2027-01-25'
  }, leader, { database });
  assert.equal(detail.workflow.commercialExpectedMobilizationDate, '2027-01-20');
  assert.equal(detail.workflow.commercialExpectedStartDate, '2027-01-25');
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.start.confirmed, false);
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.mobilization.confirmed, false);

  // exige papel de operações para confirmar/corrigir em D-15 (mesmo padrão da confirmação de atendimento)
  state.workflow.stage = 'PREPARATION';
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'commercial_schedule_confirm', version: detail.workflow.version, field: 'START' }, administrative, { database }),
    error => error.code === 'PROJECT_WORKFLOW_PREPARATION_EDIT_FORBIDDEN'
  );

  // "Sim, continua igual" confirma o valor atual sem alterar a data
  detail = await updateProjectWorkflow('project-1', {
    action: 'commercial_schedule_confirm', version: detail.workflow.version, field: 'START'
  }, operations, { database });
  assert.equal(detail.workflow.commercialExpectedStartDate, '2027-01-25');
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.start.confirmed, true);
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.mobilization.confirmed, false);

  // "Não, mudou" corrige a data e já confirma o novo valor
  detail = await updateProjectWorkflow('project-1', {
    action: 'commercial_schedule_confirm', version: detail.workflow.version, field: 'MOBILIZATION', date: '2027-01-22'
  }, operations, { database });
  assert.equal(detail.workflow.commercialExpectedMobilizationDate, '2027-01-22');
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.mobilization.confirmed, true);

  // editar a data de novo (ex.: correção posterior) desconfirma sozinho, sem reset explícito
  detail = await updateProjectWorkflow('project-1', {
    action: 'commercial_dates', version: detail.workflow.version, expectedStartDate: '2027-01-28'
  }, leader, { database });
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.start.confirmed, false);
  assert.equal(detail.workflow.clientReleases.scheduleConfirmation.mobilization.confirmed, true);
});

test('gate verde libera a mobilização direto, sem autorização manual, e volta a bloquear com o gate', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  // sem "Pronto para mobilizar": a Preparação com o gate limpo já vai direto para a Mobilização
  let result = await updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'MOBILIZATION' }, leader, {
    database,
    now: new Date('2026-09-09T18:00:00Z'),
    synchronizeOfficialMissionStage: async () => null
  });
  assert.equal(result.workflow.stage, 'MOBILIZATION');
  assert.equal(result.workflow.mobilizationAuthorization.status, 'AUTHORIZED');
  // quebrar o gate derruba a autorização na hora, sem precisar de nenhum passo de "suspensão"
  result = await updateProjectWorkflow('project-1', { action: 'preparation_item_check', version: 2, itemType: 'EQUIPMENT', itemId: 'equipment-1', key: 'TESTED', status: 'PENDING' }, assets, { database });
  assert.equal(result.workflow.mobilizationGate.ready, false);
  assert.equal(result.workflow.mobilizationAuthorization.status, 'NOT_AUTHORIZED');
  // e corrigir o item já libera de novo, também sem nenhuma ação manual de revalidação
  result = await updateProjectWorkflow('project-1', { action: 'preparation_item_check', version: 3, itemType: 'EQUIPMENT', itemId: 'equipment-1', key: 'TESTED', status: 'DONE' }, assets, { database });
  assert.equal(result.workflow.mobilizationGate.ready, true);
  assert.equal(result.workflow.mobilizationAuthorization.status, 'AUTHORIZED');
});

test('avanço para execução não passa mais por "Pronto para mobilizar"', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  const synchronizedStages = [];
  let result = await updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'MOBILIZATION' }, leader, {
    database,
    now: new Date('2026-09-09T18:00:00Z'),
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  await assert.rejects(updateProjectWorkflow('project-1', { action: 'stage', version: 2, stage: 'EXECUTION' }, leader, { database }), error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED');
  await updateProjectWorkflow('project-1', { action: 'mobilization', version: 2, mobilizationDate: '2026-09-10' }, leader, { database, confirmOfficialMissionMobilization: async () => null });
  result = await updateProjectWorkflow('project-1', { action: 'stage', version: 3, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-10' }, leader, {
    database,
    now: new Date('2026-09-10T09:00:00Z'),
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  assert.equal(result.workflow.stage, 'EXECUTION');
  assert.equal(result.workflow.version, 4);
  assert.equal(result.workflow.mobilizationAuthorization.status, 'AUTHORIZED');
  assert.deepEqual(synchronizedStages, ['MOBILIZATION', 'EXECUTION']);
});

test('início real confirmado na execução alimenta o acompanhamento, em campo e na Sede', async () => {
  for (const executedAtHeadquarters of [false, true]) {
    const { database, state } = fakeDatabase();
    await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
    makeStateReadyForMobilization(state);
    state.workflow.executedAtHeadquarters = executedAtHeadquarters;
    state.workflow.stage = executedAtHeadquarters ? 'PREPARATION' : 'MOBILIZATION';
    state.workflow.actualMobilizationDate = executedAtHeadquarters ? null : new Date('2026-09-10T00:00:00Z');
    state.workflow.plannedExecutionStartDate = new Date('2026-09-11T00:00:00Z');
    const missionStart = state.operationalMission.executionStartDate.toISOString();
    const dependencies = { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null };

    let detail = await updateProjectWorkflow('project-1', {
      action: 'stage', version: 1, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-12'
    }, leader, dependencies);
    assert.equal(detail.workflow.stage, 'EXECUTION');
    assert.equal(detail.project.startDate, '2026-09-12');
    assert.equal(state.project.startDate.toISOString(), '2026-09-12T00:00:00.000Z');
    assert.equal(detail.workflow.plannedExecutionStartDate, '2026-09-11');
    assert.equal(state.operationalMission.executionStartDate.toISOString(), missionStart);
    assert.equal(state.events.at(-1).data.startDate, '2026-09-12');
    const list = await listProjectWorkflows({}, manager, dependencies);
    assert.equal(list.items[0].startDate, '2026-09-12');
    assert.equal(state.lastProjectFindManyInput.select.startDate, true);

    detail = await updateProjectWorkflow('project-1', {
      action: 'stage', version: 2, stage: executedAtHeadquarters ? 'PREPARATION' : 'MOBILIZATION'
    }, leader, dependencies);
    assert.equal(detail.project.startDate, '2026-09-12');
    detail = await updateProjectWorkflow('project-1', {
      action: 'stage', version: 3, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-12'
    }, leader, dependencies);
    assert.equal(detail.project.startDate, '2026-09-12');
  }
});

test('início da execução define operador e autoriza toda a equipe habilitada sem remover acessos existentes', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.workflow.stage = 'MOBILIZATION';
  state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
  state.authorizedUsers.push({ projectId: 'project-1', userId: 'already-authorized' });
  const base = state.operationalMission.allocations[0];
  state.operationalMission.allocations.push(...[
    ['collaborator-2', { ...base.collaborator.user, id: 'report-user-2' }],
    ['coordinator', { ...base.collaborator.user, id: 'report-coordinator', role: 'COORDINATOR', moduleRoles: [{ role: 'RDO_COORDINATOR' }] }],
    ['no-account', null],
    ['inactive-user', { ...base.collaborator.user, id: 'inactive', isActive: false }],
    ['client-user', { ...base.collaborator.user, id: 'client', accountType: 'CLIENT' }],
    ['no-rdo-access', { ...base.collaborator.user, id: 'no-rdo', moduleRoles: [{ role: 'EFETIVO_VIEWER' }] }]
  ].map(([collaboratorId, user]) => ({ ...base, id: `allocation-${collaboratorId}`, collaboratorId,
    collaborator: { ...base.collaborator, id: collaboratorId, user } })));
  for (const allocation of state.operationalMission.allocations.slice(1)) {
    state.teamMemberChecks.push(...PROJECT_WORKFLOW_TEAM_MEMBER_CHECKS.map(item => ({
      id: `team-check-${allocation.collaboratorId}-${item.key}`, projectId: 'project-1',
      collaboratorId: allocation.collaboratorId, key: item.key, status: 'DONE', source: 'MANUAL'
    })));
  }
  const dependencies = { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null };
  const result = await updateProjectWorkflow('project-1', {
    action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-12', operatorId: 'collaborator-2'
  }, leader, dependencies);
  assert.equal(state.project.operatorId, 'collaborator-2');
  assert.equal(state.project.defaultReportResponsibleUserId, null);
  assert.equal(result.project.operatorId, 'collaborator-2');
  assert.deepEqual(state.authorizedUsers.map(link => link.userId), ['already-authorized', 'report-user-1', 'report-user-2']);
  assert.equal(state.events.at(-1).data.operatorId, 'collaborator-2');
  assert.equal(state.notifications.length, 0);
  const publicTeam = result.project.operationalMission.allocations;
  assert.deepEqual(publicTeam.filter(item => item.collaborator.canOperateReports).map(item => item.collaboratorId), ['collaborator-1', 'collaborator-2', 'coordinator']);
  assert.equal(Object.hasOwn(publicTeam[0].collaborator, 'user'), false);
  const list = await listProjectWorkflows({}, manager, dependencies);
  assert.equal(list.items[0].operatorId, 'collaborator-2');
  await updateProjectWorkflow('project-1', { action: 'stage', version: 2, stage: 'MOBILIZATION' }, leader, dependencies);
  await updateProjectWorkflow('project-1', {
    action: 'stage', version: 3, stage: 'EXECUTION', startDate: '2026-09-12', operatorId: 'collaborator-2'
  }, leader, dependencies);
  assert.equal(state.authorizedUsers.length, 3);
});

test('execução exige operador da missão com colaborador e conta interna ativos e acesso ao Relatório', async () => {
  for (const invalid of ['missing', 'outsider', 'no-account', 'inactive-user', 'inactive-collaborator', 'client', 'no-rdo']) {
    const { database, state } = fakeDatabase();
    await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
    makeStateReadyForMobilization(state);
    state.workflow.stage = 'MOBILIZATION';
    state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
    const collaborator = state.operationalMission.allocations[0].collaborator;
    if (invalid === 'no-account') collaborator.user = null;
    if (invalid === 'inactive-user') collaborator.user.isActive = false;
    if (invalid === 'inactive-collaborator') collaborator.isActive = false;
    if (invalid === 'client') collaborator.user.accountType = 'CLIENT';
    if (invalid === 'no-rdo') collaborator.user.moduleRoles = [];
    const beforeEvents = state.events.length;
    let syncCount = 0;
    await assert.rejects(updateProjectWorkflow('project-1', {
      action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-12',
      operatorId: invalid === 'missing' ? undefined : invalid === 'outsider' ? 'outsider' : 'collaborator-1'
    }, leader, { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => { syncCount += 1; } }),
    error => error.code === (invalid === 'missing' ? 'PROJECT_WORKFLOW_REPORT_OPERATOR_REQUIRED' : 'INVALID_PROJECT_WORKFLOW_REPORT_OPERATOR'), invalid);
    assert.equal(state.workflow.version, 1);
    assert.equal(state.workflow.stage, 'MOBILIZATION');
    assert.equal(state.project.operatorId, undefined);
    assert.equal(state.project.startDate, null);
    assert.equal(state.authorizedUsers.length, 0);
    assert.equal(state.events.length, beforeEvents);
    assert.equal(syncCount, 0);
  }
});

test('início da execução cadastra os destinatários na mesma transação, inclusive na Sede', async () => {
  for (const executedAtHeadquarters of [false, true]) {
    const { database, state } = fakeDatabase();
    await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
    makeStateReadyForMobilization(state);
    state.workflow.executedAtHeadquarters = executedAtHeadquarters;
    state.workflow.stage = executedAtHeadquarters ? 'PREPARATION' : 'MOBILIZATION';
    state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
    state.project.clientEmailPrimary = '';
    const effects = [];
    const reportRecipients = {
      clientEmailPrimary: ' Novo@Example.com ', clientSignerFirstName: ' Joana ', clientSignerLastName: ' Souza ',
      clientEmailCc: ['ana@example.com', 'ANA@example.com', 'leitor@example.com'],
      clientSigners: [{ email: 'ana@example.com', firstName: 'Ana', lastName: 'Silva', signsServiceReports: false }]
    };
    const result = await updateProjectWorkflow('project-1', {
      action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-12', operatorId: 'collaborator-1', reportRecipients
    }, leader, {
      database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null,
      clientAccounts: {
        ensureClientAccountForProject: async tx => { assert.equal(tx, database); effects.push('primary'); },
        ensureClientCcAccounts: async () => effects.push('copies')
      },
      reconcileProjectClientSignatureRequirements: async projectId => { assert.equal(projectId, 'project-1'); effects.push('signatures'); },
      clearProjectDerivedCaches: () => effects.push('cache')
    });
    assert.equal(result.workflow.stage, 'EXECUTION');
    assert.equal(result.project.clientEmailPrimary, 'novo@example.com');
    assert.deepEqual(result.project.clientEmailCc, ['ana@example.com', 'leitor@example.com']);
    assert.equal(result.project.clientSigners[0].signsServiceReports, false);
    assert.equal(result.project.clientSigners[0].name, 'Ana Silva');
    assert.equal(result.project.operatorId, 'collaborator-1');
    assert.equal(result.project.startDate, '2026-09-12');
    assert.deepEqual(effects, ['primary', 'copies', 'signatures', 'cache']);
    assert.deepEqual(state.events.at(-1).data.reportRecipients, reportRecipients);
    const list = await listProjectWorkflows({}, manager, { database });
    assert.equal(list.items[0].clientSigners[0].name, 'Ana Silva');
    assert.equal(list.items[0].clientSignerFirstName, 'Joana');
    assert.deepEqual(list.items[0].clientEmailCc, ['ana@example.com', 'leitor@example.com']);
  }
});

test('equipe sem conta habilitada inicia sem operador, atribui Gestor de Contrato e notifica uma vez', async () => {
  for (const unavailable of ['no-account', 'inactive-user', 'no-rdo']) {
    const { database, state } = fakeDatabase();
    await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannerUserId: 'leader-2' }, manager, { database });
    makeStateReadyForMobilization(state);
    state.workflow.stage = 'MOBILIZATION';
    state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
    state.project.operatorId = 'previous-contract-manager';
    const collaborator = state.operationalMission.allocations[0].collaborator;
    if (unavailable === 'no-account') collaborator.user = null;
    if (unavailable === 'inactive-user') collaborator.user.isActive = false;
    if (unavailable === 'no-rdo') collaborator.user.moduleRoles = [];
    const dependencies = { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null };
    const result = await updateProjectWorkflow('project-1', {
      action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-12'
    }, leader, dependencies);
    assert.equal(result.workflow.stage, 'EXECUTION');
    assert.equal(result.project.operatorId, null);
    assert.equal(state.project.defaultReportResponsibleUserId, 'leader-2');
    assert.equal(result.project.defaultReportResponsibleUser.name, 'Líder B');
    assert.equal(result.project.startDate, '2026-09-12');
    assert.deepEqual(state.authorizedUsers, [{ projectId: 'project-1', userId: 'leader-2' }]);
    assert.deepEqual(state.notifications, [{
      kind: 'EXECUTION_WITHOUT_REPORT_OPERATOR', projectId: 'project-1',
      dedupeKey: 'execution-without-report-operator:project-1:2026-09-12', data: { startDate: '2026-09-12', defaultResponsibleUserId: 'leader-2' }
    }]);
    await updateProjectWorkflow('project-1', { action: 'stage', version: 2, stage: 'MOBILIZATION' }, leader, dependencies);
    await updateProjectWorkflow('project-1', {
      action: 'stage', version: 3, stage: 'EXECUTION', startDate: '2026-09-12'
    }, leader, dependencies);
    assert.equal(state.notifications.length, 1, 'retornar à execução não duplica o aviso do mesmo início');
  }
});

test('falha ao iniciar execução sem operador desfaz o aviso e a mudança do responsável', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.workflow.stage = 'MOBILIZATION';
  state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
  state.project.operatorId = 'previous-operator';
  state.operationalMission.allocations[0].collaborator.user = null;
  const originalUpdate = database.projectWorkflow.update;
  database.projectWorkflow.update = async input => {
    if (input.data.stage === 'EXECUTION') throw new Error('Falha ao gravar etapa');
    return originalUpdate(input);
  };
  await assert.rejects(updateProjectWorkflow('project-1', {
    action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-12'
  }, leader, { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null }), /Falha ao gravar etapa/);
  assert.equal(state.project.operatorId, 'previous-operator');
  assert.equal(state.project.startDate, null);
  assert.equal(state.workflow.stage, 'MOBILIZATION');
  assert.equal(state.workflow.version, 1);
  assert.deepEqual(state.notifications, []);
});

test('execução recusa início sem confirmação, anterior à mobilização ou futuro na data de São Paulo', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.workflow.stage = 'MOBILIZATION';
  state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
  const dependencies = { database, now: new Date('2026-09-14T01:00:00Z'), synchronizeOfficialMissionStage: async () => null };

  for (const startDate of [undefined, '2026-09-09', '2026-09-14']) {
    await assert.rejects(updateProjectWorkflow('project-1', {
      action: 'stage', version: 1, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate
    }, leader, dependencies), error => error.code === (startDate ? 'INVALID_PROJECT_WORKFLOW_EXECUTION_START' : 'PROJECT_WORKFLOW_EXECUTION_START_REQUIRED'));
    assert.equal(state.workflow.stage, 'MOBILIZATION');
    assert.equal(state.workflow.version, 1);
    assert.equal(state.project.startDate, null);
  }
  const detail = await updateProjectWorkflow('project-1', {
    action: 'stage', version: 1, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-13'
  }, leader, dependencies);
  assert.equal(detail.project.startDate, '2026-09-13');
});

test('falha ao salvar a etapa desfaz o início real e preserva a data anterior', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.workflow.stage = 'MOBILIZATION';
  state.workflow.actualMobilizationDate = new Date('2026-09-10T00:00:00Z');
  state.project.startDate = new Date('2026-09-11T00:00:00Z');
  state.project.operatorId = 'previous-operator';
  state.authorizedUsers.push({ projectId: 'project-1', userId: 'previous-user' });
  const originalUpdate = database.projectWorkflow.update;
  database.projectWorkflow.update = async input => {
    if (input.data.stage === 'EXECUTION') throw new Error('Falha ao gravar etapa');
    return originalUpdate(input);
  };
  await assert.rejects(updateProjectWorkflow('project-1', {
    action: 'stage', version: 1, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-12',
    reportRecipients: { clientEmailPrimary: 'novo@example.com', clientEmailCc: [], clientSigners: [] }
  }, leader, { database, now: new Date('2026-09-14T12:00:00Z'), synchronizeOfficialMissionStage: async () => null,
    clientAccounts: { ensureClientAccountForProject: async () => {}, ensureClientCcAccounts: async () => {} }
  }), /Falha ao gravar etapa/);
  assert.equal(state.project.clientEmailPrimary, 'cliente@example.com');
  assert.equal(state.project.startDate.toISOString(), '2026-09-11T00:00:00.000Z');
  assert.equal(state.project.operatorId, 'previous-operator');
  assert.deepEqual(state.authorizedUsers, [{ projectId: 'project-1', userId: 'previous-user' }]);
  assert.equal(state.workflow.stage, 'MOBILIZATION');
  assert.equal(state.workflow.version, 1);
});

test('desmobilização sincroniza etapa e datas sem perder os dados operacionais', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  makeStateReadyForMobilization(state);
  const synchronizedStages = [];
  const stageDependencies = {
    database,
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  };
  let result = await updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'MOBILIZATION' }, leader, stageDependencies);
  await assert.rejects(updateProjectWorkflow('project-1', { action: 'stage', version: 2, stage: 'EXECUTION' }, leader, { database }), error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED');
  await updateProjectWorkflow('project-1', { action: 'mobilization', version: 2, mobilizationDate: '2026-09-10' }, leader, { database, confirmOfficialMissionMobilization: async () => null });
  result = await updateProjectWorkflow('project-1', { action: 'stage', version: 3, stage: 'EXECUTION', operatorId: 'collaborator-1', startDate: '2026-09-10' }, leader, stageDependencies);
  result = await updateProjectWorkflow('project-1', { action: 'stage', version: 4, stage: 'DEMOBILIZATION' }, leader, stageDependencies);
  assert.equal(result.workflow.stage, 'DEMOBILIZATION');
  assert.equal(result.workflow.demobilizationReadiness.total, 17);
  assert.deepEqual(synchronizedStages, ['MOBILIZATION', 'EXECUTION', 'DEMOBILIZATION']);
  // a Desmobilização encerra a autorização para retiradas do Estoque; o retorno à
  // Execução usa o gate de mobilização diretamente, não esse status
  assert.equal(result.workflow.mobilizationAuthorization.authorized, false);

  result = await updateProjectWorkflow('project-1', {
    action: 'demobilization', version: 5, mobilizationDate: '2026-09-10', fieldCompletionDate: '2026-09-20', returnDate: '2026-09-22'
  }, leader, {
    database,
    synchronizeOfficialMissionDemobilization: async (_tx, _projectId, returnDate) => {
      state.project.demobilizationDate = new Date(`${returnDate}T00:00:00Z`);
    }
  });
  assert.equal(result.workflow.fieldCompletionDate, '2026-09-20');
  assert.equal(result.workflow.demobilizationDate, '2026-09-22');
  assert.equal(result.project.mobilizationDate, '2026-09-10');
  assert.equal(state.project.mobilizationDate.toISOString().slice(0, 10), '2026-09-10');
  assert.equal(state.events.at(-1).action, 'WORKFLOW_DEMOBILIZATION');

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'demobilization', version: 6, returnDate: '2026-09-19' }, leader, { database }),
    error => error.code === 'INVALID_PROJECT_WORKFLOW_DEMOBILIZATION'
  );
  assert.equal(state.workflow.version, 6);

  result = await updateProjectWorkflow('project-1', {
    action: 'checklist', version: 6, key: 'DEMOB_FIELD_SCOPE_COMPLETED', status: 'DONE'
  }, operations, { database });
  // 1 controle do checklist + as datas de conclusão de campo e de desmobilização exigidas pelo gate
  assert.equal(result.workflow.demobilizationReadiness.completed, 3);
});

test('confirmação e correção de mobilização preservam a previsão e a etapa atual', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  const confirmations = [];
  const dependencies = { database, confirmOfficialMissionMobilization: async (_tx, _id, date) => confirmations.push(date) };
  await assert.rejects(updateProjectWorkflow('project-1', { action: 'mobilization', version: 1, mobilizationDate: '2026-09-10' }, leader, dependencies), error => error.code === 'PROJECT_WORKFLOW_MOBILIZATION_STAGE_REQUIRED');
  state.workflow.stage = 'MOBILIZATION';
  let detail = await updateProjectWorkflow('project-1', { action: 'mobilization', version: 1, mobilizationDate: '2026-09-10' }, leader, dependencies);
  assert.equal(detail.workflow.actualMobilizationDate, '2026-09-10');
  assert.equal(detail.workflow.plannedMobilizationDate, '2026-09-29');
  assert.equal(detail.project.mobilizationDate, '2026-09-10');
  state.workflow.stage = 'EXECUTION';
  detail = await updateProjectWorkflow('project-1', { action: 'mobilization', correctionStage: 'MOBILIZATION', version: 2, mobilizationDate: '2026-09-12' }, leader, dependencies);
  assert.equal(detail.workflow.stage, 'EXECUTION');
  assert.equal(detail.workflow.actualMobilizationDate, '2026-09-12');
  assert.equal(detail.workflow.plannedMobilizationDate, '2026-09-29');
  assert.equal(detail.project.mobilizationDate, '2026-09-12');
  assert.deepEqual(confirmations, ['2026-09-10', '2026-09-12']);
  assert.equal(state.events.at(-1).action, 'WORKFLOW_MOBILIZATION');
  assert.equal(state.events.at(-1).data.correctionStage, 'MOBILIZATION');
});

test('primeira confirmação no fluxo resumido em execução registra a mobilização efetiva sem mover a gestão', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  state.workflow.stage = 'EXECUTION';
  state.workflow.legacySummaryEntryStage = 'EXECUTION';
  state.project.mobilizationDate = new Date('2026-07-06T00:00:00Z');
  const confirmations = [];
  const payload = { action: 'mobilization', correctionStage: 'MOBILIZATION', version: 1, mobilizationDate: '2026-07-06' };
  const dependencies = { database, confirmOfficialMissionMobilization: async (_tx, projectId, date) => confirmations.push({ projectId, date }) };
  assert.equal((await getProjectWorkflow('project-1', leader, { database })).workflow.actualMobilizationDate, null);
  await assert.rejects(updateProjectWorkflow('project-1', payload, viewer, dependencies), error => error.code === 'PROJECT_WORKFLOW_CORRECTION_FORBIDDEN');
  const detail = await updateProjectWorkflow('project-1', payload, leader, dependencies);
  assert.equal(detail.workflow.stage, 'EXECUTION');
  assert.equal(detail.workflow.legacySummaryEntryStage, 'EXECUTION');
  assert.equal(detail.workflow.actualMobilizationDate, '2026-07-06');
  assert.equal(detail.project.mobilizationDate, '2026-07-06');
  assert.equal(detail.workflow.plannedMobilizationDate, null);
  assert.deepEqual(confirmations, [{ projectId: 'project-1', date: '2026-07-06' }]);
  assert.equal(state.events.at(-1).action, 'WORKFLOW_MOBILIZATION');
  assert.equal(state.events.at(-1).data.correctionStage, 'MOBILIZATION');
});

test('datas efetivas não podem ser antecipadas fora da desmobilização', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'demobilization', version: 1, fieldCompletionDate: '2026-09-20' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_DEMOBILIZATION_STAGE_REQUIRED'
  );
  assert.equal(state.workflow.version, 1);
  assert.equal(state.workflow.fieldCompletionDate, null);
});

test('Pós-job persiste fechamento, sincroniza Qualidade e expõe histórico relacionado', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'DEMOBILIZATION';
  state.workflow.fieldCompletionDate = new Date('2026-09-20T00:00:00Z');
  state.project.demobilizationDate = new Date('2026-09-22T00:00:00Z');
  state.checklists.push(...PROJECT_WORKFLOW_CHECKLISTS
    .filter(item => item.stage === 'DEMOBILIZATION')
    .map(item => ({ id: `check-${item.key}`, projectId: 'project-1', key: item.key, status: 'DONE' })));
  const synchronizedStages = [];
  let detail = await updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'POST_JOB' }, leader, {
    database,
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  assert.equal(detail.workflow.stage, 'POST_JOB');
  assert.deepEqual(synchronizedStages, ['POST_JOB']);
  assert.equal(detail.workflow.postJobReadiness.total, 10);

  let synchronizedInput = null;
  detail = await updateProjectWorkflow('project-1', {
    action: 'post_job',
    version: 2,
    meetingDate: '2026-09-25',
    fieldLeaderFeedback: 'Execução segura.',
    lessonsLearned: 'Identificar kits por sistema.'
  }, leader, {
    database,
    synchronizePostJobQualityRecord: async (_tx, input) => {
      synchronizedInput = input;
      return 'quality-1';
    }
  });
  assert.equal(detail.workflow.postJob.meetingDate, '2026-09-25');
  assert.equal(detail.workflow.postJob.qualityRecord.number, 'L-001/26');
  assert.deepEqual(detail.workflow.postJob.serviceTypes, ['FLUSHING']);
  assert.equal(Object.hasOwn(detail.workflow.postJob, 'qualityRecordId'), false);
  assert.equal(Object.hasOwn(detail.workflow.postJob, 'createdByUserId'), false);
  assert.equal(synchronizedInput.postJob.lessonsLearned, 'Identificar kits por sistema.');
  assert.equal(state.events.at(-1).action, 'WORKFLOW_POST_JOB');

  detail = await updateProjectWorkflow('project-1', {
    action: 'checklist', version: 3, key: 'POST_JOB_MEETING_COMPLETED', status: 'DONE'
  }, leader, { database });
  // 1 controle do checklist + a data da reunião de pós-job exigida pelo gate
  assert.equal(detail.workflow.postJobReadiness.completed, 2);

  state.relatedPostJobs.push({
    projectId: 'project-2',
    meetingDate: new Date('2026-08-10T00:00:00Z'),
    serviceTypes: ['FLUSHING'],
    problemsFound: 'Kit sem etiqueta.',
    solutionsAdopted: 'Etiquetagem em campo.',
    improvementOpportunities: 'Etiquetar na sede.',
    lessonsLearned: 'Separar antes da viagem.',
    equipmentFeedback: null,
    planningFeedback: null,
    qualityRecord: { id: 'quality-2', number: 'L-002/26', deletedAt: null },
    workflow: { project: { code: 'P-002', name: 'Flushing anterior', clientName: 'Cliente' } }
  });
  detail = await getProjectWorkflow('project-1', leader, { database });
  assert.equal(detail.workflow.relatedPostJobs.length, 1);
  assert.equal(detail.workflow.relatedPostJobs[0].matches.sameClient, true);
  assert.deepEqual(detail.workflow.relatedPostJobs[0].matches.services, ['FLUSHING']);
});

test('Documentação e medição avança pelo gate e persiste valores auditáveis', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'POST_JOB';
  state.postJob = { projectId: 'project-1', meetingDate: new Date('2026-09-25T00:00:00Z'), serviceTypes: ['FLUSHING'], createdAt: new Date(), updatedAt: new Date() };
  state.checklists.push(...PROJECT_WORKFLOW_CHECKLISTS.filter(item => item.stage === 'POST_JOB').map(item => ({ id: `check-${item.key}`, projectId: 'project-1', key: item.key, status: 'DONE' })));
  const synchronizedStages = [];
  let detail = await updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'FINAL_MEASUREMENT' }, leader, {
    database,
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  assert.equal(detail.workflow.stage, 'FINAL_MEASUREMENT');
  assert.deepEqual(synchronizedStages, ['FINAL_MEASUREMENT']);
  assert.equal(detail.workflow.closeoutReadiness.total, 16);

  detail = await updateProjectWorkflow('project-1', {
    action: 'measurement',
    version: 2,
    quantitiesSummary: 'Quantitativos consolidados.',
    executedAmount: 835000,
    measuredAmount: 835000,
    approvedAmount: 820000,
    preparedAt: '2026-09-26',
    sentAt: '2026-09-27',
    approvedAt: '2026-09-30'
  }, leader, { database });
  assert.equal(detail.workflow.measurement.approvedAmount, 820000);
  assert.equal(detail.workflow.measurement.approvedAt, '2026-09-30');
  assert.equal(detail.workflow.measurement.updatedBy.name, 'Líder A');
  assert.equal(state.events.at(-1).action, 'WORKFLOW_MEASUREMENT');

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'measurement', version: 3, measuredAmount: 840000 }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_MEASUREMENT_INVALID'
  );
  assert.equal(state.workflow.version, 3);
});

test('Encerramento registra autoria e reabertura exige justificativa auditável', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'FINAL_MEASUREMENT';
  state.postJob = {
    projectId: 'project-1', meetingDate: new Date('2026-09-25T00:00:00Z'), serviceTypes: ['FLUSHING'], createdAt: new Date(), updatedAt: new Date()
  };
  state.measurement = {
    projectId: 'project-1', approvedAt: new Date('2026-09-30T00:00:00Z'), approvedAmount: 0, createdAt: new Date(), updatedAt: new Date()
  };
  state.checklists.push(...PROJECT_WORKFLOW_CHECKLISTS
    .filter(item => item.stage === 'FINAL_MEASUREMENT')
    .map(item => ({ id: `check-${item.key}`, projectId: 'project-1', key: item.key, status: 'DONE' })));
  const synchronizedStages = [];
  let detail = await updateProjectWorkflow('project-1', {
    action: 'stage', version: 1, stage: 'FINISHED'
  }, leader, {
    database,
    now: new Date('2026-10-01T12:00:00Z'),
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  assert.equal(detail.workflow.stage, 'FINISHED');
  assert.equal(detail.workflow.closedAt.toISOString(), '2026-10-01T12:00:00.000Z');
  assert.equal(detail.workflow.closedBy.name, 'Líder A');
  assert.equal(state.project.isActive, false);
  assert.equal(state.project.acompanhamentoReviewedAt, null);
  assert.equal(state.project.acompanhamentoReportArchivedAt.toISOString(), '2026-10-01T12:00:00.000Z');
  const listing = await listProjectWorkflows({}, leader, { database });
  assert.equal(listing.items[0].workflow.stage, 'FINISHED');
  assert.equal(listing.items[0].clientEmailPrimary, 'cliente@example.com');
  assert.ok(state.lastProjectFindManyInput.where.AND.some(condition => condition.OR?.some(item => item.workflow?.is?.stage === 'FINISHED')));
  assert.equal(detail.workflow.permissions.canEdit, false);
  assert.equal(detail.workflow.permissions.canReopen, true);
  assert.deepEqual(synchronizedStages, ['FINISHED']);

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'checklist', version: 2, key: 'FINAL_SCOPE_CLOSED', status: 'PENDING' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_FINISHED_READ_ONLY'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 2, stage: 'FINAL_MEASUREMENT' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_REOPEN_REASON_REQUIRED'
  );
  detail = await updateProjectWorkflow('project-1', {
    action: 'stage', version: 2, stage: 'FINAL_MEASUREMENT', reason: 'Cliente solicitou ajuste no valor final.'
  }, leader, {
    database,
    synchronizeOfficialMissionStage: async (_tx, _projectId, stage) => synchronizedStages.push(stage)
  });
  assert.equal(detail.workflow.stage, 'FINAL_MEASUREMENT');
  assert.equal(detail.workflow.closedAt, null);
  assert.equal(detail.workflow.closedBy, null);
  assert.equal(state.project.isActive, true);
  assert.equal(state.project.acompanhamentoReportArchivedAt, null);
  assert.deepEqual(synchronizedStages, ['FINISHED', 'FINAL_MEASUREMENT']);
  assert.equal(state.events.at(-1).data.reason, 'Cliente solicitou ajuste no valor final.');
});

test('gate bloqueado impede a entrada em Mobilização e papel de área não edita a etapa', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-10' }, manager, { database });
  makeStateReadyForMobilization(state);
  state.preparationItemChecks = state.preparationItemChecks.filter(item => !(item.itemType === 'MATERIAL' && item.key === 'SEPARATED'));
  // sem "Pronto para mobilizar": o próprio avanço para a Mobilização é quem barra com o gate incompleto
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'MOBILIZATION' }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_STAGE_BLOCKED'
  );
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'stage', version: 1, stage: 'MOBILIZATION' }, operations, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
});

test('modo de correção libera todos os controles de etapas concluídas para quem pode corrigir', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  await updateProjectWorkflow('project-1', { action: 'analysis_location', version: 1, executedAtHeadquarters: false }, leader, { database });
  await updateProjectWorkflow('project-1', { action: 'accept', version: 2 }, leader, { database });
  state.workflow.stage = 'EXECUTION';

  const analysisChecklist = detail => detail.workflow.checklists.filter(item => item.stage === 'INITIAL_ANALYSIS');
  const planningChecklist = detail => detail.workflow.checklists.filter(item => item.stage === 'MOBILIZATION_PLANNING');

  let detail = await getProjectWorkflow('project-1', leader, { database });
  assert.ok(analysisChecklist(detail).length > 0);
  assert.ok(analysisChecklist(detail).every(item => item.canEdit), 'checklist da análise inicial editável na correção');
  assert.equal(detail.workflow.permissions.canEditTeamPlanning, true);
  assert.equal(detail.workflow.permissions.canEditEquipmentPlanning, true);
  assert.deepEqual(detail.workflow.resourcePlanning.equipment.catalog.map(category => category.id), ['category-1']);
  assert.deepEqual(detail.workflow.resourcePlanning.equipment.catalog[0].equipment.map(item => item.id), ['equipment-1']);
  assert.equal(detail.workflow.permissions.canEditSupplyPlanning, true);
  assert.equal(detail.workflow.permissions.canEditLogisticsPlanning, true);
  assert.equal(detail.workflow.preJob.canEdit, true);
  assert.equal(detail.workflow.travel.canEditLodging, true);
  assert.equal(planningChecklist(detail).every(item => item.canEdit), true);

  // sem poder de correção (nem Líder, nem gestor, nem Gestor de Contrato) nada é liberado
  detail = await getProjectWorkflow('project-1', viewer, { database });
  assert.ok(analysisChecklist(detail).every(item => !item.canEdit));
  assert.equal(detail.workflow.permissions.canEditTeamPlanning, false);
  assert.equal(detail.workflow.preJob.canEdit, false);

  // O catálogo e os itens da preparação precisam continuar disponíveis após o D-30 para a correção.
  const equipmentCorrection = await updateProjectWorkflow('project-1', {
    action: 'equipment_plan', version: state.workflow.version, correctionStage: 'MOBILIZATION_PLANNING',
    defined: true, selections: [{ categoryId: 'category-1', equipmentIds: ['equipment-1'], exceptions: [] }]
  }, leader, { database });
  assert.equal(equipmentCorrection.workflow.stage, 'EXECUTION');
  assert.deepEqual(equipmentCorrection.workflow.resourcePlanning.equipment.equipmentIds, ['equipment-1']);
  assert.equal(equipmentCorrection.workflow.preparationResources.equipment.items[0].name, 'Bomba 1');

  // a correção realmente grava em etapa anterior
  const edited = await updateProjectWorkflow('project-1', {
    action: 'checklist', version: state.workflow.version, key: 'ANALYSIS_RESPONSIBILITIES', status: 'DONE', correctionStage: 'INITIAL_ANALYSIS'
  }, leader, { database });
  assert.equal(edited.workflow.checklists.find(item => item.key === 'ANALYSIS_RESPONSIBILITIES').status, 'DONE');

  // projeto encerrado não aceita correção
  state.workflow.stage = 'FINISHED';
  detail = await getProjectWorkflow('project-1', leader, { database });
  assert.ok(analysisChecklist(detail).every(item => !item.canEdit));
});

test('mudar a data de mobilização vira pendência quando a equipe definida fica incompatível e avisa os responsáveis', async () => {
  const { database, state } = fakeDatabase();
  database.collaborator = { findMany: async () => [{ id: 'collab-1', name: 'Ana', jobRoleId: 'role-1', admissionDate: null, terminationDate: null, isActive: true }] };
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  state.workflow.stage = 'MOBILIZATION_PLANNING';
  state.workflow.teamPlanDefined = true;
  state.teamDemands.push({ id: 'demand-1', projectId: 'project-1', jobRoleId: 'role-1', requiredCount: 3 });
  const notices = [];
  const notifyResourceConflicts = async input => { notices.push(input); };

  let detail = await updateProjectWorkflow('project-1', {
    action: 'settings', version: state.workflow.version, plannedMobilizationDate: '2027-03-01'
  }, manager, { database, notifyResourceConflicts });
  const conflict = detail.workflow.issues.find(issue => issue.sourceQuestion === 'RESOURCE_TEAM_CONFLICT');
  assert.ok(conflict, 'a pendência aparece para o projeto');
  assert.equal(conflict.status, 'OPEN');
  assert.equal(conflict.criticality, 'HIGH');
  assert.match(conflict.description, /Mecânico: necessário 3, disponível 1/);
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0].conflicts.map(item => item.type), ['TEAM']);
  assert.equal(state.events.at(-2).action, 'WORKFLOW_RESOURCE_CONFLICTS');
  // bloqueia a mobilização até ser resolvida
  assert.ok(detail.workflow.mobilizationGate.blockers.some(blocker => blocker.label === conflict.description));

  // data que não altera nada não gera novo aviso
  detail = await updateProjectWorkflow('project-1', {
    action: 'settings', version: state.workflow.version, plannedMobilizationDate: '2027-03-01'
  }, manager, { database, notifyResourceConflicts });
  assert.equal(notices.length, 1);

  // com a equipe compatível, a próxima mudança de data resolve a pendência sozinha
  state.teamDemands[0].requiredCount = 1;
  detail = await updateProjectWorkflow('project-1', {
    action: 'settings', version: state.workflow.version, plannedMobilizationDate: '2027-03-10'
  }, manager, { database, notifyResourceConflicts });
  assert.equal(detail.workflow.issues.find(issue => issue.sourceQuestion === 'RESOURCE_TEAM_CONFLICT').status, 'RESOLVED');
  assert.equal(notices.length, 1);

  // falha ao avisar não desfaz a alteração da data
  state.teamDemands[0].requiredCount = 3;
  detail = await updateProjectWorkflow('project-1', {
    action: 'settings', version: state.workflow.version, plannedMobilizationDate: '2027-03-20'
  }, manager, { database, notifyResourceConflicts: async () => { throw new Error('sem e-mail'); } });
  assert.equal(detail.workflow.plannedMobilizationDate, '2027-03-20');
  assert.equal(detail.workflow.issues.find(issue => issue.sourceQuestion === 'RESOURCE_TEAM_CONFLICT').status, 'OPEN');
});

test('a previsão de início e fim da execução é registrada na análise inicial e validada', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2027-02-15' }, manager, { database });
  await updateProjectWorkflow('project-1', { action: 'analysis_location', version: 1, executedAtHeadquarters: false }, leader, { database });
  await updateProjectWorkflow('project-1', { action: 'accept', version: 2 }, leader, { database });

  let detail = await updateProjectWorkflow('project-1', {
    action: 'analysis_schedule', version: state.workflow.version, plannedExecutionStartDate: '2027-02-20', plannedExecutionEndDate: '2027-04-30'
  }, leader, { database });
  assert.equal(detail.workflow.plannedExecutionStartDate, '2027-02-20');
  assert.equal(detail.workflow.plannedExecutionEndDate, '2027-04-30');

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'analysis_schedule', version: state.workflow.version, plannedExecutionStartDate: '2027-02-10', plannedExecutionEndDate: null }, leader, { database }),
    error => error.code === 'INVALID_PROJECT_WORKFLOW_EXECUTION_SCHEDULE'
  );
  detail = await updateProjectWorkflow('project-1', {
    action: 'analysis_schedule', version: state.workflow.version, plannedExecutionStartDate: null, plannedExecutionEndDate: null
  }, leader, { database });
  assert.equal(detail.workflow.plannedExecutionStartDate, null);
  assert.equal(detail.workflow.plannedExecutionEndDate, null);

  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'analysis_schedule', version: state.workflow.version, plannedExecutionStartDate: '2027-02-20', plannedExecutionEndDate: '2027-02-01' }, viewer, { database }),
    error => error.code === 'PROJECT_WORKFLOW_EDIT_FORBIDDEN'
  );
});

test('Sede ou campo é respondido na Análise inicial, muda o fluxo e trava depois do Planejamento', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'INITIAL_ANALYSIS';
  state.workflow.acceptedAt = new Date();
  let detail = await getProjectWorkflow('project-1', leader, { database });
  assert.ok(detail.workflow.executedAtHeadquarters == null);
  assert.ok(detail.workflow.analysisReadiness.percentage < 100);

  detail = await updateProjectWorkflow('project-1', { action: 'analysis_location', version: detail.workflow.version, executedAtHeadquarters: true }, leader, { database });
  assert.equal(detail.workflow.executedAtHeadquarters, true);
  // itens removidos da análise e da documentação
  assert.equal(detail.workflow.criticalAnswers.some(item => item.key === 'CLIENT_REQUIREMENTS'), false);
  assert.equal(detail.workflow.documentationCategories.some(item => item.type === 'EXAM'), false);

  // depois de sair do Planejamento a resposta fica travada
  state.workflow.stage = 'PREPARATION';
  await assert.rejects(
    updateProjectWorkflow('project-1', { action: 'analysis_location', version: detail.workflow.version, executedAtHeadquarters: false }, leader, { database }),
    error => error.code === 'PROJECT_WORKFLOW_HEADQUARTERS_LOCKED'
  );
  detail = await getProjectWorkflow('project-1', leader, { database });
  const stages = detail.workflow.transitionOptions.map(item => item.stage);
  assert.ok(stages.includes('EXECUTION'));
  assert.equal(stages.includes('MOBILIZATION'), false);
});

test('em campo, o fluxo segue com Pronto para mobilizar e a pergunta de exigências do cliente', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannedMobilizationDate: '2026-09-29' }, manager, { database });
  state.workflow.stage = 'INITIAL_ANALYSIS';
  state.workflow.acceptedAt = new Date();
  const detail = await updateProjectWorkflow('project-1', { action: 'analysis_location', version: 1, executedAtHeadquarters: false }, leader, { database });
  assert.equal(detail.workflow.executedAtHeadquarters, false);
  assert.equal(detail.workflow.criticalAnswers.some(item => item.key === 'CLIENT_REQUIREMENTS'), true);
  assert.equal(detail.workflow.documentationCategories.some(item => item.type === 'EXAM'), true);
});

test('planejador cadastra destinatários no projeto durante planejamento e execução, com auditoria e assinaturas', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannerUserId: 'leader-2' }, manager, { database });
  const planner = { actorUserId: 'leader-2', user: { id: 'leader-2', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'] } };
  const effects = [];
  const dependencies = {
    database,
    clientAccounts: {
      ensureClientAccountForProject: async (tx, project, options) => { assert.equal(tx, database); effects.push(['primary', project, options]); },
      ensureClientCcAccounts: async (tx, project) => { assert.equal(tx, database); effects.push(['copies', project]); }
    },
    reconcileProjectClientSignatureRequirements: async (projectId, options) => { effects.push(['signatures', projectId, options]); },
    clearProjectDerivedCaches: () => { effects.push(['cache']); }
  };
  for (const stage of ['MOBILIZATION_PLANNING', 'EXECUTION']) {
    state.workflow.stage = stage;
    const result = await updateProjectWorkflow('project-1', {
      action: 'report_recipients', version: state.workflow.version,
      clientEmailPrimary: ' Novo@Example.com ', clientSignerFirstName: ' Joana ', clientSignerLastName: ' Souza ',
      clientEmailCc: ['copia@example.com', 'COPIA@example.com', 'novo@example.com', 'leitor@example.com'],
      clientSigners: [{ email: 'copia@example.com', firstName: ' Ana ', lastName: ' Silva ', signsServiceReports: false }]
    }, planner, dependencies);
    assert.equal(result.project.clientEmailPrimary, 'novo@example.com');
    assert.equal(result.project.clientSignerFirstName, 'Joana');
    assert.deepEqual(result.project.clientEmailCc, ['copia@example.com', 'leitor@example.com']);
    assert.deepEqual(result.project.clientSigners, [{ email: 'copia@example.com', firstName: 'Ana', lastName: 'Silva', name: 'Ana Silva', signsServiceReports: false }]);
    assert.equal(state.events.at(-1).action, 'WORKFLOW_REPORT_RECIPIENTS');
    assert.deepEqual(effects.slice(-4).map(effect => effect[0]), ['primary', 'copies', 'signatures', 'cache']);
    assert.equal(effects.at(-2)[2].userId, 'leader-2');
    assert.equal(effects.at(-2)[2].includeApprovedWithoutRound, true, 'RDOs aprovados antes do cadastro ganham a rodada');
    assert.equal(state.project.name, 'Flushing');
  }
  const reloaded = await getProjectWorkflow('project-1', planner, { database });
  assert.equal(reloaded.project.clientSigners[0].email, 'copia@example.com');
  const version = state.workflow.version;
  await updateProjectWorkflow('project-1', {
    action: 'report_recipients', version, clientEmailPrimary: 'novo@example.com', clientEmailCc: [], clientSigners: []
  }, planner, dependencies);
  assert.deepEqual(state.project.clientSigners, [], 'desmarcar ou remover cópia remove o assinante');
});

test('destinatários rejeitam leitores, etapa indevida, versão antiga e e-mail vazio sem gravar no projeto', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  const input = { action: 'report_recipients', version: state.workflow.version, clientEmailPrimary: 'novo@example.com' };
  await assert.rejects(updateProjectWorkflow('project-1', input, leader, { database }), error => error.code === 'PROJECT_WORKFLOW_REPORT_RECIPIENTS_STAGE_REQUIRED');
  state.workflow.stage = 'EXECUTION';
  await assert.rejects(updateProjectWorkflow('project-1', input, viewer, { database }), error => error.statusCode === 403);
  await assert.rejects(updateProjectWorkflow('project-1', { ...input, version: 0 }, leader, { database }), error => error.code === 'PROJECT_WORKFLOW_VERSION_CONFLICT');
  await assert.rejects(updateProjectWorkflow('project-1', { ...input, clientEmailPrimary: '' }, leader, { database }), error => error.name === 'ZodError');
  assert.equal(state.project.clientEmailPrimary, 'cliente@example.com');
  assert.equal(state.workflow.version, input.version);
  state.workflow.stage = 'FINISHED';
  await assert.rejects(updateProjectWorkflow('project-1', input, manager, { database }), error => error.code === 'PROJECT_WORKFLOW_FINISHED_READ_ONLY');
});

test('falha no cadastro das contas dos destinatários desfaz projeto, versão e auditoria', async () => {
  const { database, state } = fakeDatabase();
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1' }, manager, { database });
  state.workflow.stage = 'EXECUTION';
  const version = state.workflow.version;
  const eventCount = state.events.length;
  let reconciled = false;
  await assert.rejects(updateProjectWorkflow('project-1', {
    action: 'report_recipients', version, clientEmailPrimary: 'novo@example.com'
  }, leader, {
    database,
    clientAccounts: {
      ensureClientAccountForProject: async () => {},
      ensureClientCcAccounts: async () => { throw new Error('Falha simulada nas contas'); }
    },
    reconcileProjectClientSignatureRequirements: async () => { reconciled = true; }
  }), /Falha simulada/);
  assert.equal(state.project.clientEmailPrimary, 'cliente@example.com');
  assert.equal(state.workflow.version, version);
  assert.equal(state.events.length, eventCount);
  assert.equal(reconciled, false);
});

const remobilizationPayload = { action: 'remobilize', version: 1, reason: 'Nova mobilização do projeto 5800',
  plannedMobilizationDate: '2026-12-10', plannedExecutionStartDate: '2026-12-11', plannedExecutionEndDate: '2026-12-20' };

async function remobilizationFixture() {
  const fixture = fakeDatabase();
  const { database, state } = fixture;
  await startProjectWorkflow('project-1', { leaderUserId: 'leader-1', plannerUserId: 'leader-2' }, manager, { database });
  makeStateReadyForMobilization(state);
  Object.assign(state.workflow, { stage: 'POST_JOB', cycleNumber: 1, executedAtHeadquarters: false,
    actualMobilizationDate: new Date('2026-09-29'), fieldCompletionDate: new Date('2026-10-09') });
  Object.assign(state.project, { mobilizationDate: new Date('2026-09-29'), startDate: new Date('2026-09-30'), demobilizationDate: new Date('2026-10-10') });
  Object.assign(state.operationalMission, { planId: 'official', stage: 'FINAL_MEASUREMENT', returnDate: new Date('2026-10-10'),
    cycles: [{ id: 'cycle-1', workflowCycleNumber: 1, isDefault: true, mobilizationDate: new Date('2026-09-29'), demobilizationDate: new Date('2026-10-10') }] });
  state.operationalMission.allocations[0].cycles = [];
  state.checklists.push({ projectId: 'project-1', key: 'POST_JOB_MEETING_COMPLETED', status: 'DONE', note: 'Primeira reunião' });
  state.postJob = { meetingDate: new Date('2026-10-15'), lessonsLearned: 'Lição anterior', qualityRecordId: 'quality-1' };
  state.measurement = { approvedAmount: 100, approvedAt: new Date('2026-10-17') };
  state.weeklyReviews.push({ weekStartDate: '2026-10-05', checks: { team: true } });
  state.cycleHistory = [];
  state.cycleAudits = [];
  const plan = { id: 'official', kind: 'OFFICIAL', status: 'ACTIVE', revision: 1 };
  const missionView = () => ({ ...state.operationalMission, plan,
    project: { ...state.project, workflow: { cycleNumber: state.workflow.cycleNumber, actualMobilizationDate: state.workflow.actualMobilizationDate } } });
  database.efetivoMissionPlan = {
    findFirst: async () => missionView(), findUnique: async () => missionView(), findMany: async () => [],
    update: async ({ data }) => {
      const version = state.operationalMission.version;
      Object.assign(state.operationalMission, data);
      if (data.version?.increment) state.operationalMission.version = version + data.version.increment;
      return missionView();
    }
  };
  database.efetivoPlan = { findUnique: async () => plan, update: async () => plan };
  database.efetivoAuditEvent = { create: async ({ data }) => state.cycleAudits.push(data) };
  database.projectWorkflowCycle = {
    findMany: async () => [...state.cycleHistory].reverse(),
    create: async ({ data }) => {
      if (state.cycleHistory.some(item => item.number === data.number)) throw new Error('duplicate cycle');
      const row = { id: `archive-${data.number}`, ...data };
      state.cycleHistory.push(row);
      return row;
    }
  };
  database.efetivoMissionCycle = {
    create: async ({ data }) => { const cycle = { id: `cycle-${state.operationalMission.cycles.length + 1}`, ...data }; state.operationalMission.cycles.push(cycle); return cycle; },
    update: async ({ where, data }) => Object.assign(state.operationalMission.cycles.find(cycle => cycle.id === where.id), data)
  };
  database.efetivoAllocationCycle = { create: async ({ data }) => {
    const allocation = state.operationalMission.allocations.find(item => item.id === data.allocationId);
    const cycle = { id: `own-${allocation.cycles.length + 1}`, ...data };
    allocation.cycles.push(cycle);
    return cycle;
  } };
  database.efetivoAllocationCycle.createMany = async ({ data }) => {
    for (const item of data) await database.efetivoAllocationCycle.create({ data: item });
  };
  database.efetivoAllocationCycle.update = async ({ where, data }) => {
    const cycle = state.operationalMission.allocations.flatMap(allocation => allocation.cycles || []).find(item => item.id === where.id);
    Object.assign(cycle, data);
    return cycle;
  };
  database.efetivoMissionAllocation = { ...database.efetivoMissionAllocation, update: async ({ where, data }) => {
    const allocation = state.operationalMission.allocations.find(item => item.id === where.id);
    Object.assign(allocation, data);
    return allocation;
  } };
  database.projectWorkflowChecklist.deleteMany = async ({ where }) => { state.checklists = state.checklists.filter(item => !where.key.in.includes(item.key)); };
  database.projectWorkflowTeamMemberCheck.deleteMany = async () => { state.teamMemberChecks = []; };
  database.projectWorkflowPreparationItemCheck.deleteMany = async () => { state.preparationItemChecks = []; };
  database.projectWorkflowClientRelease.deleteMany = async () => { state.clientReleases = []; };
  database.projectWorkflowDocumentationRequirement.updateMany = async ({ data }) => { state.documentationRequirements.forEach(item => Object.assign(item, data)); };
  database.projectWorkflowPostJob.deleteMany = async () => { state.postJob = null; };
  database.projectWorkflowMeasurement.deleteMany = async () => { state.measurement = null; };
  database.projectExecutionWeeklyReview = { deleteMany: async () => { state.weeklyReviews = []; } };
  return fixture;
}

test('remobilização arquiva o ciclo anterior, reabre preparação e preserva o histórico operacional', async () => {
  const { database, state } = await remobilizationFixture();
  state.workflow.legacySummaryEntryStage = 'POST_JOB';
  const previousCycles = structuredClone(state.operationalMission.cycles);
  const detail = await updateProjectWorkflow('project-1', remobilizationPayload, leader, { database });
  assert.equal(detail.workflow.stage, 'PREPARATION');
  assert.equal(detail.workflow.cycleNumber, 2);
  assert.equal(detail.workflow.legacySummaryEntryStage, null, 'o novo ciclo exige preparação mesmo para obras do fluxo resumido');
  assert.equal(detail.workflow.version, 2);
  assert.equal(detail.project.operationalMission.stage, 'STANDBY');
  assert.equal(detail.workflow.actualMobilizationDate, null);
  assert.equal(detail.project.demobilizationDate, null);
  assert.equal(detail.project.startDate, null);
  assert.equal(detail.workflow.preJob.completedDate, null);
  assert.equal(detail.workflow.qsms.verified, null);
  assert.equal(detail.workflow.mobilizationGate.ready, false);
  assert.equal(state.postJob, null);
  assert.equal(state.measurement, null);
  assert.equal(state.weeklyReviews.length, 0);
  assert.deepEqual(state.operationalMission.cycles.slice(0, 1), previousCycles);
  assert.equal(state.operationalMission.cycles[1].workflowCycleNumber, 2);
  const archive = detail.workflow.cycleHistory[0];
  assert.equal(archive.number, 1);
  assert.equal(archive.snapshot.detail.workflow.postJob.lessonsLearned, 'Lição anterior');
  assert.equal(archive.snapshot.detail.workflow.postJob.qualityRecord.id, 'quality-1');
  assert.equal(archive.snapshot.detail.workflow.measurement.approvedAmount, 100);
  assert.equal(archive.snapshot.detail.project.demobilizationDate, '2026-10-10');
  assert.equal(archive.snapshot.records.weeklyExecutionReviews.length, 1);
  assert.equal(archive.snapshot.detail.workflow.cycleHistory, undefined);
  assert.equal(state.events.at(-1).action, 'WORKFLOW_REMOBILIZE');
  assert.equal(state.events.at(-1).data.cycleNumber, 2);
  assert.equal(state.cycleAudits.at(-1).action, 'PROJECT_REMOBILIZATION');
  const periods = allocationPeriods(state.operationalMission.allocations[0], state.operationalMission);
  assert.deepEqual(periods.map(period => [period.startDate, period.endDate]), [
    ['2026-09-29', '2026-10-10'], ['2026-12-10', '2026-12-20']
  ]);
  await assert.rejects(updateProjectWorkflow('project-1', remobilizationPayload, leader, { database }), error => error.code === 'PROJECT_WORKFLOW_VERSION_CONFLICT');
  assert.equal(state.cycleHistory.length, 1);
});

test('remobilização rejeita leitores, etapa indevida, ciclo geral aberto, Sede e cronologia incompatível sem alterar dados', async () => {
  for (const failure of ['viewer', 'execution', 'finished', 'headquarters', 'project-open', 'person-after-return', 'person-overlap', 'missing-return', 'overlap']) {
    const { database, state } = await remobilizationFixture();
    if (failure === 'execution') state.workflow.stage = 'EXECUTION';
    if (failure === 'finished') state.workflow.stage = 'FINISHED';
    if (failure === 'headquarters') state.workflow.executedAtHeadquarters = true;
    if (failure === 'project-open') state.operationalMission.cycles[0].demobilizationDate = null;
    if (failure === 'person-after-return') state.operationalMission.allocations[0].cycles = [{ id: 'own-open', mobilizationDate: '2026-10-11', demobilizationDate: null }];
    if (failure === 'person-overlap') state.operationalMission.allocations[0].cycles = [
      { id: 'own-closed', mobilizationDate: '2026-10-01', demobilizationDate: '2026-10-04' },
      { id: 'own-open', mobilizationDate: '2026-09-29', demobilizationDate: null }
    ];
    if (failure === 'missing-return') state.project.demobilizationDate = null;
    const before = structuredClone(state);
    const payload = failure === 'overlap' ? { ...remobilizationPayload, plannedMobilizationDate: '2026-10-10' } : remobilizationPayload;
    await assert.rejects(updateProjectWorkflow('project-1', payload, failure === 'viewer' ? viewer : leader, { database }));
    assert.deepEqual(state, before, failure);
  }
});

test('falha ao sincronizar a missão desfaz arquivo, datas, controles e versão da remobilização', async () => {
  const { database, state } = await remobilizationFixture();
  state.operationalMission.allocations[0].cycles = [{ id: 'left-open', workflowCycleNumber: 1,
    mobilizationDate: '2026-09-29', demobilizationDate: null }];
  const before = structuredClone(state);
  database.efetivoMissionPlan.update = async () => { throw new Error('Falha de gravação da missão'); };
  await assert.rejects(updateProjectWorkflow('project-1', remobilizationPayload, manager, { database }), /Falha de gravação/);
  assert.deepEqual(state, before);
});

test('5800: desmobilização geral registrada encerra saídas individuais pendentes e preserva as preenchidas', async () => {
  const { database, state } = await remobilizationFixture();
  state.project.demobilizationDate = new Date('2026-11-18');
  state.operationalMission.returnDate = new Date('2026-11-18');
  Object.assign(state.operationalMission.cycles[0], { mobilizationDate: new Date('2026-07-06'), demobilizationDate: new Date('2026-11-18') });
  const allocation = state.operationalMission.allocations[0];
  Object.assign(allocation, { mobilizationDate: new Date('2026-08-20'), demobilizationDate: null, cycles: [
    { id: 'person-1-open', workflowCycleNumber: 1, mobilizationDate: new Date('2026-08-20'), demobilizationDate: null }
  ] });
  state.operationalMission.allocations.push({ ...allocation, id: 'person-2', collaboratorId: 'person-2', cycles: [
    { id: 'person-2-open', workflowCycleNumber: 1, mobilizationDate: new Date('2026-10-05'), demobilizationDate: null }
  ] }, { ...allocation, id: 'person-3', collaboratorId: 'person-3', cycles: [
    { id: 'person-3-closed', workflowCycleNumber: 1, mobilizationDate: new Date('2026-08-20'), demobilizationDate: new Date('2026-11-10') }
  ] });
  const closed = structuredClone(state.operationalMission.allocations[2].cycles);
  const result = await updateProjectWorkflow('project-1', remobilizationPayload, leader, { database });
  assert.equal(result.workflow.stage, 'PREPARATION');
  assert.equal(result.workflow.cycleNumber, 2);
  const archived = result.workflow.cycleHistory[0].snapshot;
  assert.deepEqual(archived.mission.allocations.slice(0, 2).map(item => item.cycles[0].demobilizationDate), ['2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z']);
  assert.deepEqual(state.operationalMission.allocations[2].cycles, closed);
  assert.equal(archived.teamDemobilization.length, 2);
  assert.deepEqual(state.cycleAudits.at(-1).afterData.teamDemobilization, archived.teamDemobilization);
  for (const change of archived.teamDemobilization) {
    assert.equal(change.previousDemobilizationDate, null);
    assert.equal(change.demobilizationDate, '2026-11-18');
  }
  assert.deepEqual(state.operationalMission.allocations.slice(0, 2).map(item => allocationPeriods(item, state.operationalMission).map(period => period.startDate)), [
    ['2026-08-20', '2026-12-10'], ['2026-10-05', '2026-12-10']
  ]);
});

test('remobilização encerra período individual legado sem ciclos sem alterar a data de entrada', async () => {
  const { database, state } = await remobilizationFixture();
  Object.assign(state.operationalMission.allocations[0], { mobilizationDate: new Date('2026-10-01'), demobilizationDate: null });
  const result = await updateProjectWorkflow('project-1', remobilizationPayload, leader, { database });
  const prior = result.workflow.cycleHistory[0].snapshot.mission.allocations[0];
  assert.equal(prior.mobilizationDate, '2026-10-01T00:00:00.000Z');
  assert.equal(prior.demobilizationDate, '2026-10-10T00:00:00.000Z');
  assert.equal(prior.cycles.length, 0);
  assert.equal(state.operationalMission.allocations[0].cycles[0].demobilizationDate.toISOString().slice(0, 10), '2026-10-10');
});

test('terceiro ciclo preserva ambos os arquivos sem incorporar os arquivos antigos no novo registro', async () => {
  const { database, state } = await remobilizationFixture();
  await updateProjectWorkflow('project-1', remobilizationPayload, leader, { database });
  const firstArchive = structuredClone(state.cycleHistory[0]);
  state.workflow.stage = 'POST_JOB';
  state.workflow.actualMobilizationDate = new Date('2026-12-10');
  state.project.mobilizationDate = new Date('2026-12-10');
  state.project.demobilizationDate = new Date('2026-12-21');
  state.operationalMission.cycles[1].demobilizationDate = new Date('2026-12-21');
  state.postJob = { lessonsLearned: 'Lição do segundo ciclo' };
  const result = await updateProjectWorkflow('project-1', { ...remobilizationPayload, version: 2,
    plannedMobilizationDate: '2027-01-05', plannedExecutionStartDate: '2027-01-06', plannedExecutionEndDate: '2027-01-10'
  }, leader, { database });
  assert.equal(result.workflow.cycleNumber, 3);
  assert.equal(result.workflow.cycleHistory.length, 2);
  assert.deepEqual(state.cycleHistory[0], firstArchive);
  assert.equal(state.cycleHistory[1].snapshot.detail.workflow.cycleHistory, undefined);
  assert.equal(state.cycleHistory[1].snapshot.detail.workflow.postJob.lessonsLearned, 'Lição do segundo ciclo');
  assert.equal(state.operationalMission.allocations[0].cycles.length, 2);
  assert.deepEqual(state.operationalMission.cycles.map(cycle => cycle.workflowCycleNumber), [1, 2, 3]);
});
