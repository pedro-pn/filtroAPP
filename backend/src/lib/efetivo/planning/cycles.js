import { recordEfetivoAudit } from './audit.js';
import {
  allocationPeriodWithinMission,
  allocationPeriods,
  missionCycles
} from './allocation-period.js';
import {
  collectAllocationConflicts,
  ensureNoPlanningConflicts,
  loadCollaboratorConflictData,
  lockCollaborator
} from './conflicts.js';
import { parseDateKey, periodsOverlap } from './date-only.js';
import { workflowMissionDefaultCycle } from '../../../../../shared/modules/mission-default-cycle.js';
import { conflictError, notFound, planningError } from './errors.js';
import { missionPeriod } from './mission-period.js';
import { missionInclude } from './mission-planning.js';
import { bumpPlanRevision, requireEditablePlan, resolvePlanningDatabase, runPlanningTransaction } from './plan-context.js';

function utcDate(value) {
  return value ? new Date(`${parseDateKey(value)}T00:00:00.000Z`) : null;
}

function hasActualIndividualCycles(mission) {
  return mission.plan?.kind === 'OFFICIAL'
    && ['MOBILIZATION', 'EXECUTION', 'FINAL_MEASUREMENT', 'FINISHED'].includes(mission.stage);
}

function cyclePeriod(payload, mission, individual = false) {
  const bounds = missionPeriod(mission);
  const startDate = parseDateKey(payload.mobilizationDate);
  const endDate = payload.demobilizationDate
    ? parseDateKey(payload.demobilizationDate)
    : bounds.endDate < startDate ? startDate : bounds.endDate;
  const period = { startDate, endDate };
  const actualCycle = mission.plan?.kind === 'OFFICIAL' && ['EXECUTION', 'FINAL_MEASUREMENT', 'FINISHED'].includes(mission.stage);
  // Actual individual dates can differ from the project's general cycle.
  const independent = individual && hasActualIndividualCycles(mission);
  if (startDate > endDate || (!independent && (actualCycle ? startDate < bounds.startDate : !allocationPeriodWithinMission(period, mission)))) {
    throw planningError('O ciclo deve ficar dentro das datas gerais da missão.', {
      code: 'CYCLE_OUTSIDE_MISSION_PERIOD'
    });
  }
  return period;
}

function storedCycle(payload) {
  return {
    mobilizationDate: utcDate(payload.mobilizationDate),
    demobilizationDate: utcDate(payload.demobilizationDate)
  };
}

function openCycleError(label, cycle) {
  const date = parseDateKey(cycle.mobilizationDate);
  throw conflictError(
    `${label} ainda possui uma mobilização aberta desde ${date}. Registre a desmobilização desse ciclo antes de criar uma nova mobilização.`,
    [],
    'OPEN_MOBILIZATION_CYCLE'
  );
}

export function assertCycleCreationStage(mission) {
  if (mission.plan?.kind === 'OFFICIAL' && mission.stage !== 'EXECUTION') {
    throw planningError('Novos ciclos da equipe só podem ser acrescentados durante a execução do projeto.', {
      code: 'MISSION_CYCLE_EXECUTION_REQUIRED'
    });
  }
}

export function validateNewCycle(cycles, payload, mission, label, individual = false) {
  const openCycle = cycles.find(cycle => !cycle.demobilizationDate);
  if (openCycle) openCycleError(label, openCycle);
  const period = cyclePeriod(payload, mission, individual);
  const overlapping = cycles.find(cycle => periodsOverlap(period, {
    startDate: parseDateKey(cycle.mobilizationDate),
    endDate: parseDateKey(cycle.demobilizationDate || missionPeriod(mission).endDate)
  }));
  if (overlapping) {
    throw conflictError('O novo ciclo se sobrepõe a uma mobilização já registrada.', [], 'OVERLAPPING_MOBILIZATION_CYCLE');
  }
  return period;
}

function validateUpdatedCycle(cycles, existing, payload, mission, label, individual = false) {
  if (!payload.demobilizationDate) {
    const otherOpen = cycles.find(cycle => cycle.id !== existing.id && !cycle.demobilizationDate);
    if (otherOpen) openCycleError(label, otherOpen);
  }
  const period = cyclePeriod(payload, mission, individual);
  const overlapping = cycles.find(cycle => cycle.id !== existing.id && periodsOverlap(period, {
    startDate: parseDateKey(cycle.mobilizationDate),
    endDate: parseDateKey(cycle.demobilizationDate || missionPeriod(mission).endDate)
  }));
  if (overlapping) {
    throw conflictError('O ciclo informado se sobrepõe a outra mobilização já registrada.', [], 'OVERLAPPING_MOBILIZATION_CYCLE');
  }
  return period;
}

async function requireCycleMission(tx, missionId) {
  const mission = await tx.efetivoMissionPlan.findUnique({
    where: { id: missionId },
    include: {
      ...missionInclude,
      plan: true
    }
  });
  if (!mission || mission.deletedAt) throw notFound('Missão operacional não encontrada.');
  return mission;
}

function ensureInsideProjectCycle(mission, period) {
  if (hasActualIndividualCycles(mission)) return;
  const inside = missionCycles(mission).some(cycle => (
    period.startDate >= cycle.startDate && (cycle.isOpen || period.endDate <= cycle.endDate)
  ));
  if (!inside) {
    throw planningError('O ciclo individual deve ficar dentro de um único ciclo ativo do projeto.', {
      code: 'ALLOCATION_CYCLE_OUTSIDE_PROJECT_CYCLE'
    });
  }
}

async function validateCollaboratorPeriod(tx, mission, allocation, period, allowInactiveCollaborator = false, allowPreAdmissionCollaborator = false) {
  await lockCollaborator(tx, allocation.collaboratorId);
  const data = await loadCollaboratorConflictData(tx, allocation.collaboratorId, period, mission.planId);
  if (!data.collaborator) throw notFound('Colaborador não encontrado.');
  ensureNoPlanningConflicts(collectAllocationConflicts({
    ...data,
    collaborator: data.collaborator,
    jobRoleId: allocation.jobRoleId,
    period,
    ignoredMissionId: mission.id,
    allowMissionOverlap: allocation.allowMissionOverlap,
    allowInactiveCollaborator,
    allowPreAdmissionCollaborator
  }));
}

function ensureIndividualCyclesInsideProject(mission, proposedCycles) {
  if (hasActualIndividualCycles(mission)) return;
  const projectPeriods = missionCycles({ ...mission, cycles: proposedCycles });
  for (const allocation of mission.allocations || []) {
    if (!allocation.cycles?.length) continue;
    for (const period of allocationPeriods(allocation, mission)) {
      if (!projectPeriods.some(projectPeriod => (
        period.startDate >= projectPeriod.startDate && period.endDate <= projectPeriod.endDate
      ))) {
        throw conflictError(
          `${allocation.collaborator?.name || 'Um colaborador'} possui ciclo individual fora dos novos ciclos do projeto. Ajuste o ciclo individual primeiro.`,
          [],
          'ALLOCATION_CYCLE_OUTSIDE_PROJECT_CYCLE'
        );
      }
    }
  }
}

async function validateInheritedAllocationsForPeriod(tx, mission, period, allowInactiveCollaborator = false, allowPreAdmissionCollaborator = false) {
  const number = mission.project?.workflow?.cycleNumber || 1;
  for (const allocation of mission.allocations || []) {
    if (allocation.deletedAt || allocation.cycles?.some(cycle => (cycle.workflowCycleNumber || 1) === number)) continue;
    await validateCollaboratorPeriod(tx, mission, allocation, period, allowInactiveCollaborator, allowPreAdmissionCollaborator);
  }
}

async function finishCycleMutation(tx, mission, context, audit) {
  const plan = await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
  await bumpPlanRevision(tx, plan);
  await recordEfetivoAudit(tx, {
    planId: plan.id,
    actorUserId: context.actorUserId,
    entityType: audit.entityType,
    entityId: audit.entityId,
    action: audit.action,
    summary: audit.summary,
    beforeData: audit.beforeData,
    afterData: audit.afterData,
    evidence: context.evidence
  });
}

export async function createMissionCycle(missionId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    assertCycleCreationStage(mission);
    const period = validateNewCycle(mission.cycles || [], payload, mission, `O projeto ${mission.project.code}`);
    await validateInheritedAllocationsForPeriod(tx, mission, period, payload.allowInactiveCollaborator === true, payload.allowPreAdmissionCollaborator === true);
    const cycle = await tx.efetivoMissionCycle.create({
      data: { missionId, workflowCycleNumber: mission.project?.workflow?.cycleNumber || 1, ...storedCycle(payload), createdByUserId: context.actorUserId || null }
    });
    await finishCycleMutation(tx, mission, context, {
      action: 'MISSION_CYCLE_CREATE', entityType: 'MISSION_CYCLE', entityId: cycle.id,
      summary: `Novo ciclo de mobilização criado para ${mission.project.code}.`, afterData: { ...cycle, preAdmissionCollaboratorConfirmed: payload.allowPreAdmissionCollaborator === true, inactiveCollaboratorConfirmed: payload.allowInactiveCollaborator === true }
    });
    return cycle;
  });
}

export async function updateMissionCycle(missionId, cycleId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    const existing = mission.cycles.find(cycle => cycle.id === cycleId);
    if (!existing) throw notFound('Ciclo da missão não encontrado.');
    if ((existing.isDefault || ((mission.project?.workflow?.cycleNumber || 1) > 1 && workflowMissionDefaultCycle(mission)?.id === existing.id)) && parseDateKey(payload.mobilizationDate) !== parseDateKey(existing.mobilizationDate)) {
      throw planningError('Corrija a mobilização efetiva na etapa Mobilização do projeto.', { code: 'DEFAULT_CYCLE_MOBILIZATION_REQUIRES_CONFIRMATION' });
    }
    const period = validateUpdatedCycle(mission.cycles, existing, payload, mission, `O projeto ${mission.project.code}`);
    const proposedCycles = mission.cycles.map(cycle => cycle.id === cycleId ? { ...cycle, ...storedCycle(payload) } : cycle);
    ensureIndividualCyclesInsideProject(mission, proposedCycles);
    // Registrar ou corrigir a saída efetiva não realoca a equipe já mobilizada.
    // Mudanças posteriores no RH não devem impedir o registro desse histórico.
    const onlyUpdatesActualDemobilization = mission.plan?.kind === 'OFFICIAL'
      && ['EXECUTION', 'FINAL_MEASUREMENT', 'FINISHED'].includes(mission.stage)
      && parseDateKey(payload.mobilizationDate) === parseDateKey(existing.mobilizationDate);
    if (!onlyUpdatesActualDemobilization) {
      await validateInheritedAllocationsForPeriod(tx, mission, period, payload.allowInactiveCollaborator === true, payload.allowPreAdmissionCollaborator === true);
    }
    const cycle = await tx.efetivoMissionCycle.update({ where: { id: cycleId }, data: storedCycle(payload) });
    await finishCycleMutation(tx, mission, context, {
      action: 'MISSION_CYCLE_UPDATE', entityType: 'MISSION_CYCLE', entityId: cycle.id,
      summary: `Ciclo de mobilização atualizado para ${mission.project.code}.`, beforeData: existing, afterData: { ...cycle, preAdmissionCollaboratorConfirmed: payload.allowPreAdmissionCollaborator === true, inactiveCollaboratorConfirmed: payload.allowInactiveCollaborator === true }
    });
    return cycle;
  });
}

/** Confirms the actual first mobilization without copying the scheduled end into a cycle. */
export async function confirmOfficialMissionMobilization(tx, projectId, mobilizationDate, context = {}) {
  const found = await tx.efetivoMissionPlan.findFirst({
    where: { projectId, deletedAt: null, scheduleStatus: { not: 'CANCELLED' }, plan: { kind: 'OFFICIAL', status: 'ACTIVE' } },
    select: { id: true }
  });
  if (!found) throw planningError('A programação oficial é necessária para confirmar a mobilização.', { code: 'PROJECT_WORKFLOW_OFFICIAL_MISSION_REQUIRED' });
  const mission = await requireCycleMission(tx, found.id);
  await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
  const number = mission.project?.workflow?.cycleNumber || 1;
  const existing = workflowMissionDefaultCycle(mission);
  const payload = { mobilizationDate, demobilizationDate: existing?.demobilizationDate || null };
  const end = parseDateKey(mission.returnDate || mission.executionEndDate);
  const proposedMission = { ...mission, mobilizationDate, executionEndDate: end < mobilizationDate ? mobilizationDate : mission.executionEndDate };
  // The confirmed date may differ from the forecast; existing history still must fit.
  const proposedCycles = existing
    ? mission.cycles.map(cycle => cycle.id === existing.id ? { ...cycle, ...storedCycle(payload) } : cycle)
    : [{ ...storedCycle(payload), isDefault: true }];
  proposedMission.cycles = proposedCycles;
  const period = existing
    ? validateUpdatedCycle(proposedCycles, existing, payload, proposedMission, `O projeto ${mission.project.code}`)
    : cyclePeriod(payload, proposedMission);
  ensureIndividualCyclesInsideProject(proposedMission, proposedCycles);
  await validateInheritedAllocationsForPeriod(tx, proposedMission, period);
  const cycle = existing
    ? await tx.efetivoMissionCycle.update({ where: { id: existing.id }, data: { ...storedCycle(payload), ...(number === 1 ? { isDefault: true } : {}) } })
    : await tx.efetivoMissionCycle.create({ data: { missionId: mission.id, ...storedCycle(payload), workflowCycleNumber: number, isDefault: number === 1, createdByUserId: context.actorUserId || null } });
  await finishCycleMutation(tx, mission, context, {
    action: 'MISSION_MOBILIZATION_CONFIRM', entityType: 'MISSION_CYCLE', entityId: cycle.id,
    summary: `Mobilização efetiva confirmada para ${mission.project.code}.`, beforeData: existing || null, afterData: cycle
  });
  return cycle;
}

export async function createAllocationCycle(missionId, allocationId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    assertCycleCreationStage(mission);
    const allocation = mission.allocations.find(item => item.id === allocationId && !item.deletedAt);
    if (!allocation) throw notFound('Alocação não encontrada.');
    const label = allocation.collaborator?.name || 'O colaborador';
    const period = validateNewCycle(allocation.cycles || [], payload, mission, label, true);
    ensureInsideProjectCycle(mission, period);
    await validateCollaboratorPeriod(tx, mission, allocation, period, payload.allowInactiveCollaborator === true, payload.allowPreAdmissionCollaborator === true);
    const cycle = await tx.efetivoAllocationCycle.create({
      data: { allocationId, workflowCycleNumber: mission.project?.workflow?.cycleNumber || 1, ...storedCycle(payload), createdByUserId: context.actorUserId || null }
    });
    await finishCycleMutation(tx, mission, context, {
      action: 'ALLOCATION_CYCLE_CREATE', entityType: 'ALLOCATION_CYCLE', entityId: cycle.id,
      summary: `Novo ciclo individual criado para ${label}.`, afterData: { ...cycle, preAdmissionCollaboratorConfirmed: payload.allowPreAdmissionCollaborator === true, inactiveCollaboratorConfirmed: payload.allowInactiveCollaborator === true }
    });
    return cycle;
  });
}

export async function initializeAllocationCycles(missionId, allocationId, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    // Personalizing existing history does not create a new mobilization.
    if (mission.stage !== 'MOBILIZATION') assertCycleCreationStage(mission);
    const allocation = mission.allocations.find(item => item.id === allocationId && !item.deletedAt);
    if (!allocation) throw notFound('Alocação não encontrada.');
    const cycles = [...(allocation.cycles || [])];
    for (const period of allocationPeriods(allocation, mission)) {
      if (cycles.some(cycle => cycle.id === period.id)) continue;
      const inherited = mission.cycles?.find(cycle => cycle.id === period.id);
      cycles.push(await tx.efetivoAllocationCycle.create({
        data: {
          allocationId,
          workflowCycleNumber: inherited?.workflowCycleNumber || 1,
          mobilizationDate: utcDate(period.startDate),
          demobilizationDate: period.isOpen ? null : utcDate(period.endDate),
          createdByUserId: context.actorUserId || null
        }
      }));
    }
    await finishCycleMutation(tx, mission, context, {
      action: 'ALLOCATION_CYCLES_INITIALIZE', entityType: 'ALLOCATION', entityId: allocation.id,
      summary: `Ciclos individuais habilitados para ${allocation.collaborator?.name || 'o colaborador'}.`,
      afterData: { cycles }
    });
    return cycles;
  });
}

export async function updateAllocationCycle(missionId, allocationId, cycleId, payload, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    const allocation = mission.allocations.find(item => item.id === allocationId && !item.deletedAt);
    if (!allocation) throw notFound('Alocação não encontrada.');
    const existing = (allocation.cycles || []).find(cycle => cycle.id === cycleId);
    if (!existing) throw notFound('Ciclo individual não encontrado.');
    const label = allocation.collaborator?.name || 'O colaborador';
    const period = validateUpdatedCycle(allocation.cycles, existing, payload, mission, label, true);
    ensureInsideProjectCycle(mission, period);
    await validateCollaboratorPeriod(tx, mission, allocation, period, payload.allowInactiveCollaborator === true, payload.allowPreAdmissionCollaborator === true);
    const cycle = await tx.efetivoAllocationCycle.update({ where: { id: cycleId }, data: storedCycle(payload) });
    await finishCycleMutation(tx, mission, context, {
      action: 'ALLOCATION_CYCLE_UPDATE', entityType: 'ALLOCATION_CYCLE', entityId: cycle.id,
      summary: `Ciclo individual atualizado para ${label}.`, beforeData: existing, afterData: { ...cycle, preAdmissionCollaboratorConfirmed: payload.allowPreAdmissionCollaborator === true, inactiveCollaboratorConfirmed: payload.allowInactiveCollaborator === true }
    });
    return cycle;
  });
}

export async function deleteAllocationCycle(missionId, allocationId, cycleId, context = {}, dependencies = {}) {
  const database = await resolvePlanningDatabase(dependencies.database);
  return runPlanningTransaction(database, async tx => {
    const mission = await requireCycleMission(tx, missionId);
    await requireEditablePlan(tx, mission.planId, { actorUserId: context.actorUserId });
    const allocation = mission.allocations.find(item => item.id === allocationId && !item.deletedAt);
    if (!allocation) throw notFound('Alocação não encontrada.');
    const existing = (allocation.cycles || []).find(cycle => cycle.id === cycleId);
    if (!existing) throw notFound('Ciclo individual não encontrado.');
    await tx.efetivoAllocationCycle.delete({ where: { id: cycleId } });
    await finishCycleMutation(tx, mission, context, {
      action: 'ALLOCATION_CYCLE_DELETE', entityType: 'ALLOCATION_CYCLE', entityId: cycleId,
      summary: `Ciclo individual removido de ${allocation.collaborator?.name || 'um colaborador'}.`,
      beforeData: existing
    });
    return existing;
  });
}
