import { normalizeCollaboratorSkillLevels } from '../../../../../shared/modules/collaborator-skills.js';
import { jobRoleVisibilityWhere, isCollaboratorVisible } from '../../collaborators/workforce-policy.js';
import { recordEfetivoAudit } from './audit.js';
import { hasEditableDefaultMissionCycle, workflowMissionDefaultCycle } from '../../../../../shared/modules/mission-default-cycle.js';
import { collectAllocationConflicts, ensureNoPlanningConflicts, loadCollaboratorConflictData, lockCollaborator } from './conflicts.js';
import { parseDateKey } from './date-only.js';
import { legacyMissionKanbanStage } from '../../../../../shared/schemas/project-workflow-stage-notifications.js';
import { conflictError, notFound, planningError } from './errors.js';
import {
  allocationPeriods,
  allocationPeriodWithinMission,
  maximumConcurrentAllocationCount,
  missionCycles
} from './allocation-period.js';
import { resolveSelectedMissionTeam, syncSelectedMissionTeam } from './mission-team.js';
import { missionEndDate } from './mission-period.js';
import { efetivoProjectWhere } from '../project-visibility.js';
import { synchronizeProjectReportArchive } from '../project-report-archive.js';
import { assertProjectMobilizationAuthorized } from '../project-workflow/operational-gate.js';
import { assignMissionReportTeam, reportOperatorUserSelect, validateMissionReportOperator } from '../report-team.js';
import {
  bumpPlanRevision,
  requireEditablePlan,
  resolvePlanningDatabase,
  runPlanningTransaction
} from './plan-context.js';

export const missionInclude = {
  project: { select: { id: true, code: true, name: true, clientName: true, location: true, mobilizationDate: true, demobilizationDate: true, workflow: { select: { stage: true, actualMobilizationDate: true, cycleNumber: true } } } },
  plan: { select: { kind: true } },
  cycles: { orderBy: { mobilizationDate: 'asc' } },
  demands: { include: { jobRole: { select: { id: true, name: true, calendarColor: true } } }, orderBy: { jobRole: { order: 'asc' } } },
  allocations: {
    where: { deletedAt: null },
    include: {
      collaborator: { select: { id: true, name: true, isActive: true, rhStatus: true, jobRoleId: true, skillLevels: true, jobRole: { select: { id: true, name: true } } } },
      jobRole: { select: { id: true, name: true } },
      cycles: { orderBy: { mobilizationDate: 'asc' } }
    },
    orderBy: { createdAt: 'asc' }
  }
};

function missionWithCurrentRoles(mission) {
  if (!mission) return mission;
  return {
    ...mission,
    allocations: (mission.allocations || []).map(allocation => ({
      ...allocation,
      collaborator: allocation.collaborator
        ? { ...allocation.collaborator, role: allocation.collaborator.jobRole?.name || '', skillLevels: normalizeCollaboratorSkillLevels(allocation.collaborator.skillLevels) }
        : allocation.collaborator
    }))
  };
}

function dateValue(value) {
  return new Date(`${parseDateKey(value)}T00:00:00.000Z`);
}

export function validateMissionChronology(payload) {
  const values = [
    parseDateKey(payload.mobilizationDate),
    parseDateKey(payload.executionStartDate),
    parseDateKey(payload.executionEndDate)
  ];
  if (values.some((value, index) => index > 0 && value < values[index - 1])) {
    throw planningError('Use a ordem mobilização ≤ início da execução ≤ fim da execução.', {
      code: 'INVALID_MISSION_CHRONOLOGY'
    });
  }
  const demobilizationDate = payload.returnDate ? parseDateKey(payload.returnDate) : null;
  if (demobilizationDate && demobilizationDate < values[0]) {
    throw planningError('A desmobilização não pode ser anterior à mobilização.', {
      code: 'INVALID_MISSION_CHRONOLOGY'
    });
  }
  return [...values, demobilizationDate];
}

export function normalizeMissionDemands(demands = [], scheduleStatus = 'DRAFT') {
  const result = new Map();
  for (const demand of demands) {
    const count = Number(demand.requiredCount);
    if (!Number.isInteger(count) || count < 0) throw planningError('A demanda deve ser um inteiro não negativo.');
    if (result.has(demand.jobRoleId)) throw planningError('Cada função deve aparecer uma única vez na demanda.');
    if (count > 0) result.set(demand.jobRoleId, count);
  }
  if (scheduleStatus === 'CONFIRMED' && result.size === 0) {
    throw planningError('Uma missão confirmada precisa ter ao menos uma demanda positiva.', { code: 'MISSION_WITHOUT_DEMAND' });
  }
  return [...result].map(([jobRoleId, requiredCount]) => ({ jobRoleId, requiredCount }));
}

function missionData(payload, actorUserId, demands, responsible, stage, currentReturnDate = null) {
  return {
    projectId: payload.projectId,
    scheduleStatus: payload.scheduleStatus,
    stage,
    headquartersResponsibleName: responsible.name,
    headquartersResponsibleRole: responsible.role,
    headquartersResponsibleCollaboratorId: responsible.collaboratorId,
    headquartersResponsibleUserId: responsible.userId,
    mobilizationDate: dateValue(payload.mobilizationDate),
    executionStartDate: dateValue(payload.executionStartDate),
    executionEndDate: dateValue(payload.executionEndDate),
    returnDate: payload.returnDate === undefined
      ? currentReturnDate
      : payload.returnDate ? dateValue(payload.returnDate) : null,
    updatedByUserId: actorUserId || null,
    demands: { create: demands }
  };
}

export async function syncMissionDemobilization(tx, project, returnDate, mobilizationDate = undefined) {
  if (returnDate === undefined && mobilizationDate === undefined) return;
  const workflow = mobilizationDate !== undefined && tx.projectWorkflow?.findUnique
    ? await tx.projectWorkflow.findUnique({ where: { projectId: project.id }, select: { actualMobilizationDate: true } })
    : null;
  const effectiveMobilization = mobilizationDate === undefined
    ? project.mobilizationDate
    : workflow?.actualMobilizationDate || (mobilizationDate ? dateValue(mobilizationDate) : null);
  const mobilizationChanged = mobilizationDate !== undefined
    && (project.mobilizationDate ? parseDateKey(project.mobilizationDate) : null)
      !== (effectiveMobilization ? parseDateKey(effectiveMobilization) : null);
  if (returnDate) {
    if (!effectiveMobilization) {
      throw planningError('Informe a mobilização no cronograma do Planejamento antes da desmobilização.', {
        code: 'PROJECT_MOBILIZATION_REQUIRED'
      });
    }
    if (parseDateKey(returnDate) < parseDateKey(effectiveMobilization)) {
      throw planningError('A desmobilização não pode ser anterior à mobilização registrada no cronograma.', {
        code: 'INVALID_PROJECT_DEMOBILIZATION'
      });
    }
  }
  const data = {};
  if (mobilizationDate !== undefined) data.mobilizationDate = effectiveMobilization;
  if (returnDate !== undefined) data.demobilizationDate = returnDate ? dateValue(returnDate) : null;
  await tx.project.update({
    where: { id: project.id },
    data
  });
  if ((mobilizationChanged || (workflow?.actualMobilizationDate && mobilizationDate !== undefined)) && tx.projectWorkflow?.updateMany) {
    await tx.projectWorkflow.updateMany({
      where: { projectId: project.id, OR: [{ plannedMobilizationDate: null }, { plannedMobilizationDate: { not: mobilizationDate ? dateValue(mobilizationDate) : null } }] },
      data: { plannedMobilizationDate: mobilizationDate ? dateValue(mobilizationDate) : null, version: { increment: 1 } }
    });
  }
}

export async function resolveMissionResponsible(tx, payload) {
  if (!payload.headquartersResponsibleUserId) {
    throw planningError('Selecione uma conta ativa para vincular o líder da missão.', {
      code: 'INVALID_MISSION_COORDINATOR'
    });
  }
  // O Líder de Projetos do fluxo de gestão já foi definido na análise e responde pela missão dessa obra, mesmo
  // sem ser conta coordenadora nem ter colaborador vinculado.
  const workflowLeader = payload.projectId && tx.projectWorkflow?.findFirst
    ? await tx.projectWorkflow.findFirst({
      where: { projectId: payload.projectId, leaderUserId: payload.headquartersResponsibleUserId },
      select: { projectId: true }
    })
    : null;
  const coordinator = await tx.user.findFirst({
    where: {
      id: payload.headquartersResponsibleUserId,
      isActive: true,
      ...(workflowLeader ? {} : {
        OR: [
          { role: 'COORDINATOR' },
          { moduleRoles: { some: { role: 'RDO_COORDINATOR' } } }
        ]
      })
    },
    select: {
      id: true,
      name: true,
      collaborator: { select: { id: true, name: true, isActive: true, workforceClassificationOverride: true, jobRole: { select: { name: true, isOperational: true, workforceClassification: true } } } }
    }
  });
  if (!coordinator) {
    throw planningError('Selecione uma conta ativa para vincular o líder da missão.', {
      code: 'INVALID_MISSION_COORDINATOR'
    });
  }
  const linkedCollaborator = coordinator.collaborator;
  if (workflowLeader && !(linkedCollaborator?.isActive && linkedCollaborator.jobRole?.name && isCollaboratorVisible(linkedCollaborator, 'EFETIVO'))) {
    return {
      name: coordinator.name,
      role: 'Líder de Projetos',
      collaboratorId: null,
      userId: coordinator.id
    };
  }
  if (!linkedCollaborator?.isActive || !linkedCollaborator.jobRole?.name || !isCollaboratorVisible(linkedCollaborator, 'EFETIVO')) {
    throw planningError('A conta selecionada precisa estar vinculada a um colaborador ativo com cargo.', {
      code: 'INVALID_MISSION_LEADER'
    });
  }
  return {
    name: linkedCollaborator.name || coordinator.name,
    role: linkedCollaborator.jobRole.name,
    collaboratorId: linkedCollaborator.id,
    userId: coordinator.id
  };
}

export function missionMovePendencies(mission, { requireTeam = true } = {}) {
  const pendencies = [];
  if (!mission.headquartersResponsibleUserId || !mission.headquartersResponsibleName || !mission.headquartersResponsibleRole) {
    pendencies.push('vincular o líder');
  }
  if (![mission.mobilizationDate, mission.executionStartDate, mission.executionEndDate].every(Boolean)) {
    pendencies.push('preencher as datas obrigatórias');
  }
  if (requireTeam) {
    const required = (mission.demands || []).reduce((sum, demand) => sum + Number(demand.requiredCount || 0), 0);
    const covered = (mission.demands || []).reduce((sum, demand) => {
      const rolePeriods = (mission.allocations || [])
        .filter(allocation => !allocation.deletedAt && allocation.jobRoleId === demand.jobRoleId)
        .flatMap(allocation => allocationPeriods(allocation, mission));
      return sum + Math.min(Number(demand.requiredCount || 0), maximumConcurrentAllocationCount(rolePeriods));
    }, 0);
    if (!required) pendencies.push('selecionar a equipe');
    else if (covered < required) pendencies.push('completar a equipe');
  }
  if (mission.scheduleStatus !== 'CONFIRMED') pendencies.push('confirmar a programação');
  return pendencies;
}

export function missionMoveRequiresMobilizationAuthorization(planKind, currentStage, targetStage) {
  return planKind === 'OFFICIAL'
    && currentStage !== targetStage
    && ['MOBILIZATION', 'EXECUTION'].includes(targetStage);
}

async function validateDemandRoles(tx, demands) {
  const ids = demands.map(item => item.jobRoleId);
  if (!ids.length) return;
  const roles = await tx.jobRole.findMany({ where: { id: { in: ids }, isActive: true, ...jobRoleVisibilityWhere('EFETIVO') }, select: { id: true } });
  if (roles.length !== new Set(ids).size) throw planningError('A demanda contém função inexistente, inativa ou não operacional.', { code: 'INVALID_JOB_ROLE' });
}

async function validateExistingAllocations(tx, mission, payload) {
  const proposedMission = { ...mission, ...payload };
  for (const cycle of missionCycles(proposedMission)) {
    if (!allocationPeriodWithinMission(cycle, proposedMission)) {
      throw conflictError('A nova programação deixa um ciclo do projeto fora das datas gerais da missão.', [], 'MISSION_CYCLE_OUTSIDE_MISSION_PERIOD');
    }
  }
  for (const allocation of mission.allocations || []) {
    const allocationCyclePeriods = allocationPeriods(allocation, proposedMission);
    for (const period of allocationCyclePeriods) {
      if (!allocationPeriodWithinMission(period, proposedMission)) {
        throw conflictError(
          'A nova programação deixa um ciclo individual fora das datas da missão.',
          [],
          'ALLOCATION_OUTSIDE_MISSION_PERIOD'
        );
      }
    }
  }
  if (payload.scheduleStatus !== 'CONFIRMED') return;
  for (const allocation of mission.allocations || []) {
    for (const period of allocationPeriods(allocation, proposedMission)) {
      await lockCollaborator(tx, allocation.collaboratorId);
      const data = await loadCollaboratorConflictData(tx, allocation.collaboratorId, period, mission.planId);
      if (!data.collaborator) throw notFound('Colaborador alocado não encontrado.');
      ensureNoPlanningConflicts(collectAllocationConflicts({
        ...data,
        collaborator: data.collaborator,
        jobRoleId: allocation.jobRoleId,
        period,
        ignoredMissionId: mission.id,
        allowMissionOverlap: allocation.allowMissionOverlap,
        allowPreAdmissionCollaborator: (payload.confirmedPreAdmissionCollaboratorIds || []).includes(allocation.collaboratorId),
        allowInactiveCollaborator: (payload.confirmedInactiveCollaboratorIds || []).includes(allocation.collaboratorId)
      }));
    }
  }
}

export async function listMissions(filters = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const plan = filters.planId
    ? await database.efetivoPlan.findUnique({ where: { id: filters.planId } })
    : await database.efetivoPlan.findFirst({ where: { kind: 'OFFICIAL', status: 'ACTIVE' } });
  if (!plan) return [];
  const missions = await database.efetivoMissionPlan.findMany({
    where: {
      planId: plan.id,
      deletedAt: null,
      project: efetivoProjectWhere(),
      ...(filters.status ? { scheduleStatus: filters.status } : {}),
      ...(filters.stage ? { stage: filters.stage } : {})
    },
    include: missionInclude,
    orderBy: [{ stage: 'asc' }, { kanbanOrder: 'asc' }, { mobilizationDate: 'asc' }]
  });
  return missions.map(missionWithCurrentRoles);
}

export async function getMission(missionId, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const mission = await database.efetivoMissionPlan.findUnique({
    where: { id: missionId, project: efetivoProjectWhere() },
    include: missionInclude
  });
  if (!mission || mission.deletedAt) throw notFound('Missão operacional não encontrada.');
  return missionWithCurrentRoles(mission);
}

export async function createMission(payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  validateMissionChronology(payload);
  return runPlanningTransaction(database, async tx => {
    const plan = await requireEditablePlan(tx, payload.planId, { actorUserId: context.actorUserId });
    const project = await tx.project.findFirst({
      where: { id: payload.projectId, isActive: true, deletedAt: null, ...efetivoProjectWhere() }
    });
    if (!project) throw notFound('Projeto não encontrado ou inativo.');
    if (plan.kind === 'OFFICIAL') await syncMissionDemobilization(tx, project, payload.returnDate, payload.mobilizationDate);
    const responsible = await resolveMissionResponsible(tx, payload);
    const team = Array.isArray(payload.collaboratorIds)
      ? await resolveSelectedMissionTeam(tx, payload, plan.id)
      : null;
    const demands = team?.demands || normalizeMissionDemands(payload.demands, payload.scheduleStatus);
    await validateDemandRoles(tx, demands);
    const stage = 'STANDBY';
    const maxOrder = await tx.efetivoMissionPlan.aggregate({ where: { planId: plan.id, stage, deletedAt: null }, _max: { kanbanOrder: true } });
    const existing = await tx.efetivoMissionPlan.findUnique({
      where: { planId_projectId: { planId: plan.id, projectId: payload.projectId } }
    });
    if (existing && !existing.deletedAt) {
      throw conflictError('Este projeto já possui programação neste plano.', [], 'MISSION_PROJECT_ALREADY_PLANNED');
    }
    const kanbanOrder = (maxOrder._max.kanbanOrder ?? -1) + 1;
    let mission;
    if (existing) {
      const removedAt = new Date();
      await Promise.all([
        tx.efetivoMissionDemand.deleteMany({ where: { missionId: existing.id } }),
        ...(tx.efetivoMissionCycle ? [tx.efetivoMissionCycle.deleteMany({ where: { missionId: existing.id } })] : []),
        tx.efetivoMissionAllocation.updateMany({
          where: { missionId: existing.id, deletedAt: null },
          data: { deletedAt: removedAt }
        })
      ]);
      mission = await tx.efetivoMissionPlan.update({
        where: { id: existing.id },
        data: {
          ...missionData(payload, context.actorUserId, demands, responsible, stage),
          deletedAt: null,
          version: { increment: 1 },
          kanbanOrder
        },
        include: missionInclude
      });
    } else {
      mission = await tx.efetivoMissionPlan.create({
        data: {
          ...missionData(payload, context.actorUserId, demands, responsible, stage),
          planId: plan.id,
          createdByUserId: context.actorUserId || null,
          kanbanOrder
        },
        include: missionInclude
      });
    }
    if (tx.efetivoMissionCycle) {
      await tx.efetivoMissionCycle.create({
        data: {
          missionId: mission.id,
          isDefault: true,
          mobilizationDate: dateValue(payload.mobilizationDate),
          demobilizationDate: payload.returnDate ? dateValue(payload.returnDate) : null,
          createdByUserId: context.actorUserId || null
        }
      });
    }
    if (team) {
      await syncSelectedMissionTeam(tx, mission.id, team, context);
    }
    if (team || tx.efetivoMissionCycle) {
      mission = await tx.efetivoMissionPlan.findUnique({ where: { id: mission.id }, include: missionInclude });
    }
    await bumpPlanRevision(tx, plan);
    await recordEfetivoAudit(tx, {
      planId: plan.id,
      actorUserId: context.actorUserId,
      action: existing ? 'MISSION_RESTORE' : 'MISSION_CREATE',
      entityType: 'MISSION',
      entityId: mission.id,
      summary: existing
        ? `Programação restaurada para ${project.name}.`
        : `Programação criada para ${project.name}.`,
      beforeData: existing,
      afterData: { ...mission, confirmedPreAdmissionCollaboratorIds: payload.confirmedPreAdmissionCollaboratorIds || [], confirmedInactiveCollaboratorIds: payload.confirmedInactiveCollaboratorIds || [] },
      evidence: context.evidence
    });
    return missionWithCurrentRoles(mission);
  });
}

export async function updateMission(missionId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  validateMissionChronology(payload);
  return runPlanningTransaction(database, async tx => {
    const existing = await tx.efetivoMissionPlan.findUnique({ where: { id: missionId }, include: { ...missionInclude, plan: true } });
    if (!existing || existing.deletedAt) throw notFound('Missão operacional não encontrada.');
    const plan = await requireEditablePlan(tx, existing.planId, { actorUserId: context.actorUserId });
    if (context.version && existing.version !== context.version) throw conflictError('A missão foi alterada por outra pessoa.', [], 'MISSION_VERSION_CONFLICT');
    if (payload.projectId !== existing.projectId) throw conflictError('O projeto da programação não pode ser substituído.', [], 'MISSION_PROJECT_IMMUTABLE');
    if (plan.kind === 'OFFICIAL') await syncMissionDemobilization(tx, existing.project, payload.returnDate, payload.mobilizationDate);
    const defaultCycle = hasEditableDefaultMissionCycle(existing);
    const editableCycle = workflowMissionDefaultCycle(existing);
    const remobilizing = (existing.project?.workflow?.cycleNumber || 1) > 1;
    const missionForValidation = defaultCycle ? { ...existing, cycles: remobilizing
      ? existing.cycles.map(cycle => cycle.id === editableCycle.id ? { ...cycle, mobilizationDate: payload.mobilizationDate } : cycle)
      : [] } : existing;
    if (!defaultCycle) {
      const proposedMission = { ...existing, ...payload };
      for (const cycle of missionCycles(proposedMission)) {
        if (!allocationPeriodWithinMission(cycle, proposedMission)) {
          throw conflictError('As datas gerais precisam abranger todos os ciclos já registrados. Para ajustar uma remobilização, use “Gerenciar equipe”.', [], 'MISSION_CYCLE_OUTSIDE_MISSION_PERIOD');
        }
      }
    }
    const responsible = await resolveMissionResponsible(tx, payload);
    const preserveExistingPeriods = ['mobilizationDate', 'executionStartDate', 'executionEndDate', 'returnDate']
      .every(field => payload[field] === undefined
        || (payload[field] ? parseDateKey(payload[field]) : null) === (existing[field] ? parseDateKey(existing[field]) : null));
    const team = Array.isArray(payload.collaboratorIds)
      ? await resolveSelectedMissionTeam(tx, payload, existing.planId, existing.id, { mission: missionForValidation, preserveExistingPeriods })
      : null;
    const demands = team?.demands || normalizeMissionDemands(payload.demands, payload.scheduleStatus);
    await validateDemandRoles(tx, demands);
    if (!team) await validateExistingAllocations(tx, missionForValidation, payload);
    await tx.efetivoMissionDemand.deleteMany({ where: { missionId } });
    let updated = await tx.efetivoMissionPlan.update({
      where: { id: missionId },
      data: {
        ...missionData(payload, context.actorUserId, demands, responsible, existing.stage, existing.returnDate),
        version: { increment: 1 }
      },
      include: missionInclude
    });
    if (defaultCycle) {
      await tx.efetivoMissionCycle.update({
        where: { id: editableCycle.id },
        data: {
          mobilizationDate: dateValue(payload.mobilizationDate),
          demobilizationDate: !remobilizing && payload.returnDate ? dateValue(payload.returnDate) : null
        }
      });
    }
    if (team) {
      await syncSelectedMissionTeam(tx, missionId, team, context);
    }
    updated = await tx.efetivoMissionPlan.findUnique({ where: { id: missionId }, include: missionInclude });
    await bumpPlanRevision(tx, plan);
    await recordEfetivoAudit(tx, {
      planId: plan.id,
      actorUserId: context.actorUserId,
      action: 'MISSION_UPDATE', entityType: 'MISSION', entityId: missionId,
      summary: `Programação de ${updated.project.name} atualizada.`,
      beforeData: existing, afterData: { ...updated, confirmedPreAdmissionCollaboratorIds: payload.confirmedPreAdmissionCollaboratorIds || [], confirmedInactiveCollaboratorIds: payload.confirmedInactiveCollaboratorIds || [] }, evidence: context.evidence
    });
    return missionWithCurrentRoles(updated);
  });
}

// Etapas em que a obra ainda não registrou a desmobilização: a data de retorno é só previsão.
const FORECAST_EXTENSION_MISSION_STAGES = ['STANDBY', 'MOBILIZATION', 'EXECUTION'];
const FORECAST_EXTENSION_BLOCKED_WORKFLOW_STAGES = ['DEMOBILIZATION', 'POST_JOB', 'FINAL_MEASUREMENT', 'FINISHED'];

function displayDateKey(value) {
  const [year, month, day] = parseDateKey(value).split('-');
  return `${day}/${month}/${year}`;
}

/**
 * Estende a previsão de término quando ela venceu com a obra ainda em campo (ex.: incluir alguém
 * na equipe depois do término previsto). Só avança datas: não registra desmobilização nem mexe nos
 * ciclos. Atualiza o fim da execução da programação, o retorno previsto já vencido (espelhado na
 * desmobilização do projeto, como na edição da missão) e o fim da execução previsto do fluxo.
 */
export async function extendMissionForecastEnd(missionId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const nextEnd = parseDateKey(payload.executionEndDate, 'a nova previsão de término');
  return runPlanningTransaction(database, async tx => {
    const existing = await tx.efetivoMissionPlan.findUnique({ where: { id: missionId }, include: { ...missionInclude, plan: true } });
    if (!existing || existing.deletedAt) throw notFound('Missão operacional não encontrada.');
    const plan = await requireEditablePlan(tx, existing.planId, { actorUserId: context.actorUserId });
    if (context.version && existing.version !== context.version) throw conflictError('A missão foi alterada por outra pessoa.', [], 'MISSION_VERSION_CONFLICT');
    if (!FORECAST_EXTENSION_MISSION_STAGES.includes(existing.stage)
      || FORECAST_EXTENSION_BLOCKED_WORKFLOW_STAGES.includes(existing.project?.workflow?.stage)) {
      throw planningError('A previsão de término só pode ser estendida enquanto a obra não entrou em desmobilização.', {
        statusCode: 409,
        code: 'MISSION_FORECAST_STAGE_LOCKED'
      });
    }
    const currentEnd = missionEndDate(existing);
    if (nextEnd <= currentEnd) {
      throw planningError(`Informe uma previsão de término posterior à atual (${displayDateKey(currentEnd)}).`, {
        code: 'MISSION_FORECAST_NOT_EXTENDED'
      });
    }
    const extendsReturn = Boolean(existing.returnDate) && parseDateKey(existing.returnDate) < nextEnd;
    if (plan.kind === 'OFFICIAL' && extendsReturn) await syncMissionDemobilization(tx, existing.project, nextEnd);
    await tx.efetivoMissionPlan.update({
      where: { id: missionId },
      data: {
        executionEndDate: dateValue(nextEnd),
        ...(extendsReturn ? { returnDate: dateValue(nextEnd) } : {}),
        updatedByUserId: context.actorUserId || null,
        version: { increment: 1 }
      }
    });
    if (plan.kind === 'OFFICIAL' && tx.projectWorkflow?.updateMany) {
      // Nunca antecipa o fim previsto do fluxo: só acompanha a extensão.
      await tx.projectWorkflow.updateMany({
        where: { projectId: existing.projectId, OR: [{ plannedExecutionEndDate: null }, { plannedExecutionEndDate: { lt: dateValue(nextEnd) } }] },
        data: { plannedExecutionEndDate: dateValue(nextEnd), version: { increment: 1 } }
      });
    }
    const updated = await tx.efetivoMissionPlan.findUnique({ where: { id: missionId }, include: missionInclude });
    await bumpPlanRevision(tx, plan);
    await recordEfetivoAudit(tx, {
      planId: plan.id,
      actorUserId: context.actorUserId,
      action: 'MISSION_UPDATE', entityType: 'MISSION', entityId: missionId,
      summary: `Previsão de término de ${updated.project.name} estendida de ${displayDateKey(currentEnd)} para ${displayDateKey(nextEnd)}.`,
      beforeData: existing, afterData: updated, evidence: context.evidence
    });
    return missionWithCurrentRoles(updated);
  });
}

export async function deleteMission(missionId, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const existing = await tx.efetivoMissionPlan.findUnique({ where: { id: missionId }, include: { plan: true, project: true } });
    if (!existing || existing.deletedAt) throw notFound('Missão operacional não encontrada.');
    const plan = await requireEditablePlan(tx, existing.planId, { actorUserId: context.actorUserId });
    const deleted = await tx.efetivoMissionPlan.update({ where: { id: missionId }, data: { deletedAt: new Date(), version: { increment: 1 }, updatedByUserId: context.actorUserId || null } });
    await bumpPlanRevision(tx, plan);
    await recordEfetivoAudit(tx, {
      planId: plan.id, actorUserId: context.actorUserId, action: 'MISSION_DELETE', entityType: 'MISSION', entityId: missionId,
      summary: `Programação de ${existing.project.name} removida.`, beforeData: existing, afterData: deleted, evidence: context.evidence
    });
    return deleted;
  });
}

export async function moveMissionStage(missionId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  const recipientsService = payload.reportRecipients ? await import('../../projects/report-recipients.js') : null;
  const result = await runPlanningTransaction(database, async tx => {
    const existing = await tx.efetivoMissionPlan.findUnique({
      where: { id: missionId },
      include: {
        ...missionInclude,
        plan: true,
        ...(payload.stage === 'EXECUTION' ? {
          allocations: {
            ...missionInclude.allocations,
            include: {
              ...missionInclude.allocations.include,
              collaborator: { select: { ...missionInclude.allocations.include.collaborator.select, user: { select: reportOperatorUserSelect } } }
            }
          }
        } : {})
      }
    });
    if (!existing || existing.deletedAt) throw notFound('Missão operacional não encontrada.');
    const plan = await requireEditablePlan(tx, existing.planId, { actorUserId: context.actorUserId });
    if (context.version && existing.version !== context.version) throw conflictError('A posição da missão ficou desatualizada.', [], 'MISSION_VERSION_CONFLICT');
    if (plan.kind === 'OFFICIAL' && existing.stage !== payload.stage) {
      const managedWorkflow = await tx.projectWorkflow.findUnique({
        where: { projectId: existing.projectId },
        select: { projectId: true }
      });
      if (managedWorkflow) {
        throw planningError('A etapa desta obra é controlada pelo Kanban único de projetos.', {
          statusCode: 409,
          code: 'MISSION_STAGE_MANAGED_BY_PROJECT'
        });
      }
    }
    const pendencies = missionMovePendencies(existing, {
      requireTeam: !['FINAL_MEASUREMENT', 'FINISHED'].includes(payload.stage)
    });
    if (pendencies.length) {
      throw planningError(`Complete os dados obrigatórios antes de mover a missão: ${pendencies.join(', ')}.`, {
        code: 'MISSION_INCOMPLETE_FOR_KANBAN',
        issues: pendencies.map(message => ({ message }))
      });
    }
    const entersOperationalMobilization = missionMoveRequiresMobilizationAuthorization(
      plan.kind,
      existing.stage,
      payload.stage
    );
    if (entersOperationalMobilization) {
      await assertProjectMobilizationAuthorized(tx, existing.projectId);
    }
    const startsExecution = plan.kind === 'OFFICIAL' && existing.stage !== 'EXECUTION' && payload.stage === 'EXECUTION';
    if (payload.reportRecipients && !startsExecution) {
      throw planningError('Confirme os destinatários ao iniciar a execução de uma missão oficial.', { code: 'MISSION_REPORT_RECIPIENTS_EXECUTION_REQUIRED' });
    }
    if (startsExecution) {
      if (!payload.startDate) throw planningError('Confirme a data de início real da execução.', { code: 'PROJECT_WORKFLOW_EXECUTION_START_REQUIRED' });
      const today = (dependencies.now || new Date()).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const mobilizationDate = existing.project.mobilizationDate ? parseDateKey(existing.project.mobilizationDate) : null;
      if (payload.startDate > today || (mobilizationDate && payload.startDate < mobilizationDate)) {
        throw planningError('O início real deve ser uma data já ocorrida e não pode ser anterior à mobilização efetiva.', { code: 'INVALID_PROJECT_WORKFLOW_EXECUTION_START' });
      }
      const reportTeam = validateMissionReportOperator(existing, payload.operatorId);
      if (payload.reportRecipients) await recipientsService.saveProjectReportRecipients(tx, existing.projectId, payload.reportRecipients, dependencies);
      await assignMissionReportTeam(tx, existing.projectId, payload.operatorId, reportTeam, payload.startDate);
    }
    const updatesDemobilization = payload.stage === 'FINISHED' && payload.returnDate !== undefined;
    if (updatesDemobilization) {
      validateMissionChronology({ ...existing, returnDate: payload.returnDate });
      if (plan.kind === 'OFFICIAL') await syncMissionDemobilization(
        tx,
        existing.project,
        payload.returnDate,
        existing.project.mobilizationDate ? undefined : parseDateKey(existing.mobilizationDate)
      );
    }
    const target = await tx.efetivoMissionPlan.findMany({
      where: { planId: plan.id, stage: payload.stage, deletedAt: null, id: { not: missionId } },
      orderBy: { kanbanOrder: 'asc' }, select: { id: true }
    });
    const index = Math.min(payload.order, target.length);
    target.splice(index, 0, { id: missionId });
    const source = existing.stage === payload.stage ? [] : await tx.efetivoMissionPlan.findMany({
      where: { planId: plan.id, stage: existing.stage, deletedAt: null, id: { not: missionId } },
      orderBy: { kanbanOrder: 'asc' }, select: { id: true }
    });
    await Promise.all([
      ...source.map((item, order) => tx.efetivoMissionPlan.update({ where: { id: item.id }, data: { kanbanOrder: order } })),
      ...target.map((item, order) => tx.efetivoMissionPlan.update({ where: { id: item.id }, data: { stage: payload.stage, kanbanOrder: order } }))
    ]);
    if (plan.kind === 'OFFICIAL') {
      await synchronizeProjectReportArchive(tx, existing.projectId || existing.project.id, existing.stage, payload.stage, dependencies.now);
    }
    const moved = await tx.efetivoMissionPlan.update({
      where: { id: missionId },
      data: {
        ...(updatesDemobilization ? { returnDate: payload.returnDate ? dateValue(payload.returnDate) : null } : {}),
        version: { increment: 1 },
        updatedByUserId: context.actorUserId || null
      },
      include: missionInclude
    });
    await bumpPlanRevision(tx, plan);
    await recordEfetivoAudit(tx, {
      planId: plan.id, actorUserId: context.actorUserId, action: 'MISSION_STAGE_CHANGE', entityType: 'MISSION', entityId: missionId,
      summary: `${existing.project.name} movida para ${payload.stage}.`, beforeData: { stage: existing.stage, order: existing.kanbanOrder },
      afterData: { stage: payload.stage, order: index, ...(startsExecution ? { startDate: payload.startDate, operatorId: payload.operatorId, ...(payload.reportRecipients ? { reportRecipients: payload.reportRecipients } : {}) } : {}) }, evidence: context.evidence
    });
    // Projeto antigo (sem gestão iniciada): a etapa da missão oficial é a coluna do card no Kanban da Evolução,
    // então avançá-la também avisa quem está cadastrado para a etapa (mesma transação).
    if (plan.kind === 'OFFICIAL' && existing.stage !== payload.stage && (dependencies.enqueueStageNotifications || tx.projectWorkflowStageSubscription)) {
      const enqueue = dependencies.enqueueStageNotifications
        || (await import('../project-workflow/stage-notifications.js')).enqueueProjectWorkflowStageNotifications;
      await enqueue(tx, {
        projectId: existing.projectId,
        fromStage: legacyMissionKanbanStage(existing.stage),
        toStage: legacyMissionKanbanStage(payload.stage),
        actorUserId: context.actorUserId,
        now: dependencies.now || new Date()
      });
    }
    return missionWithCurrentRoles(moved);
  });
  if (payload.reportRecipients) await recipientsService.reconcileProjectReportRecipients(result.projectId, context, dependencies);
  return result;
}
