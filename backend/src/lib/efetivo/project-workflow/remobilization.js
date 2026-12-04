import { PROJECT_WORKFLOW_CHECKLISTS, PROJECT_WORKFLOW_STAGES } from '../../../../../shared/schemas/project-workflow.js';
import { missionInclude } from '../planning/mission-planning.js';
import { bumpPlanRevision, requireEditablePlan } from '../planning/plan-context.js';
import { planningError } from '../planning/errors.js';
import { allocationPeriods } from '../planning/allocation-period.js';
import { periodsOverlap } from '../planning/date-only.js';
import { recordEfetivoAudit } from '../planning/audit.js';
import { synchronizeOfficialMissionStage } from '../planning/mission-stage-sync.js';

export const REMOBILIZATION_STAGES = ['DEMOBILIZATION', 'POST_JOB', 'FINAL_MEASUREMENT'];
const dateKey = value => value instanceof Date ? value.toISOString().slice(0, 10) : value?.slice(0, 10);
const utcDate = value => new Date(`${value}T00:00:00.000Z`);

function completedTeam(mission, returnDate) {
  const changes = [];
  const allocations = (mission.allocations || []).map(allocation => {
    const label = allocation.collaborator?.name || 'Um integrante da equipe';
    const closePeriod = (period, cycleId = null) => {
      const start = dateKey(period.mobilizationDate);
      if (start > returnDate || (allocation.cycles || []).some(other => other.id !== cycleId
        && (!other.demobilizationDate || periodsOverlap({ startDate: start, endDate: returnDate }, {
          startDate: dateKey(other.mobilizationDate), endDate: dateKey(other.demobilizationDate)
        })))) {
        throw planningError(`${label} possui um ciclo individual incompatível com a desmobilização do projeto em ${returnDate}. Revise as datas desse integrante antes de remobilizar.`, {
          statusCode: 409, code: 'PROJECT_WORKFLOW_REMOBILIZATION_TEAM_CHRONOLOGY'
        });
      }
      changes.push({ allocationId: allocation.id, cycleId, mobilizationDate: start,
        previousDemobilizationDate: null, demobilizationDate: returnDate });
      return { ...period, demobilizationDate: utcDate(returnDate) };
    };
    if (allocation.cycles?.length) return { ...allocation, cycles: allocation.cycles.map(cycle =>
      cycle.demobilizationDate ? cycle : closePeriod(cycle, cycle.id)) };
    return allocation.mobilizationDate && !allocation.demobilizationDate ? closePeriod(allocation) : allocation;
  });
  return { mission: { ...mission, allocations }, changes };
}

export async function applyRemobilization(tx, workflow, payload, context, now, readDetail) {
  if (!REMOBILIZATION_STAGES.includes(workflow.stage) || workflow.executedAtHeadquarters) {
    throw planningError('A nova mobilização exige um projeto de campo desmobilizado e ainda não encerrado.', {
      statusCode: 409, code: 'PROJECT_WORKFLOW_REMOBILIZATION_STAGE_REQUIRED'
    });
  }
  const query = { where: { projectId: workflow.projectId, deletedAt: null,
    scheduleStatus: { not: 'CANCELLED' }, plan: { kind: 'OFFICIAL', status: 'ACTIVE' } },
  include: { ...missionInclude, plan: true } };
  const found = await tx.efetivoMissionPlan.findFirst(query);
  if (!found) throw planningError('A programação oficial é necessária para abrir uma nova mobilização.', {
    code: 'PROJECT_WORKFLOW_OFFICIAL_MISSION_REQUIRED'
  });
  const plan = await requireEditablePlan(tx, found.planId, context);
  const storedMission = await tx.efetivoMissionPlan.findFirst(query);
  const project = await tx.project.findUnique({ where: { id: workflow.projectId } });
  const returnDate = dateKey(project.demobilizationDate);
  if (!returnDate || !storedMission.cycles.length || storedMission.cycles.some(cycle => !cycle.demobilizationDate)) {
    throw planningError('Registre a desmobilização do projeto e encerre todos os ciclos da equipe antes de remobilizar.', {
      statusCode: 409, code: 'PROJECT_WORKFLOW_REMOBILIZATION_OPEN_CYCLE'
    });
  }
  // A completed project supplies the effective exit for individual records that were left open.
  // Preserve explicit individual exits, including those different from the project's return date.
  const { mission, changes: teamDemobilization } = completedTeam(storedMission, returnDate);
  const periods = mission.allocations.flatMap(allocation => allocationPeriods(allocation, mission));
  const latestEnd = [returnDate, ...mission.cycles.map(cycle => dateKey(cycle.demobilizationDate)),
    ...periods.map(period => period.endDate)].sort().at(-1);
  if (payload.plannedMobilizationDate <= latestEnd) {
    throw planningError('A nova mobilização deve ser posterior à última desmobilização registrada.', {
      statusCode: 409, code: 'PROJECT_WORKFLOW_REMOBILIZATION_OVERLAP'
    });
  }
  const number = workflow.cycleNumber || 1;
  const nextNumber = number + 1;
  for (const change of teamDemobilization) {
    const model = change.cycleId ? tx.efetivoAllocationCycle : tx.efetivoMissionAllocation;
    await model.update({ where: { id: change.cycleId || change.allocationId },
      data: { demobilizationDate: utcDate(change.demobilizationDate) } });
  }
  const detail = await readDetail();
  // Do not recursively embed archives in later archives. Each row holds only its own cycle.
  const { cycleHistory: _history, ...publicWorkflow } = detail.workflow;
  const snapshot = JSON.parse(JSON.stringify({
    detail: { ...detail, workflow: { ...publicWorkflow, version: workflow.version } },
    records: workflow,
    mission,
    teamDemobilization
  }));
  await tx.projectWorkflowCycle.create({ data: { projectId: workflow.projectId, number,
    reason: payload.reason, snapshot, archivedAt: now, archivedByUserId: context.actorUserId || null } });

  // Freeze inherited periods before a future general cycle can extend them to a different team.
  const frozenPeriods = [];
  for (const allocation of mission.allocations || []) {
    for (const period of allocationPeriods(allocation, mission)) {
      if (allocation.cycles?.some(cycle => cycle.id === period.id)) continue;
      const source = mission.cycles.find(cycle => cycle.id === period.id);
      frozenPeriods.push({ allocationId: allocation.id,
        workflowCycleNumber: source?.workflowCycleNumber || number,
        mobilizationDate: utcDate(period.startDate), demobilizationDate: utcDate(period.endDate),
        createdByUserId: context.actorUserId || null });
    }
  }
  if (frozenPeriods.length) await tx.efetivoAllocationCycle.createMany({ data: frozenPeriods });
  const resetKeys = PROJECT_WORKFLOW_CHECKLISTS.filter(item =>
    PROJECT_WORKFLOW_STAGES.indexOf(item.stage) >= PROJECT_WORKFLOW_STAGES.indexOf('PREPARATION')).map(item => item.key);
  await tx.projectWorkflowChecklist.deleteMany({ where: { projectId: workflow.projectId, key: { in: resetKeys } } });
  await tx.projectWorkflowTeamMemberCheck.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflowPreparationItemCheck.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflowClientRelease.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflowDocumentationRequirement.updateMany({
    where: { category: { projectId: workflow.projectId }, archivedAt: null },
    data: { status: 'PENDING', requestedAt: null, confirmedAt: null, updatedByUserId: context.actorUserId || null }
  });
  await tx.projectWorkflowPostJob.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflowMeasurement.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectExecutionWeeklyReview.deleteMany({ where: { projectId: workflow.projectId } });
  await tx.projectWorkflow.update({ where: { projectId: workflow.projectId }, data: {
    stage: 'PREPARATION', cycleNumber: nextNumber, cycleStartedAt: now,
    // Remobilization always revalidates preparation, including projects imported through the short flow.
    legacySummaryEntryStage: null,
    plannedMobilizationDate: utcDate(payload.plannedMobilizationDate),
    plannedExecutionStartDate: utcDate(payload.plannedExecutionStartDate),
    plannedExecutionEndDate: utcDate(payload.plannedExecutionEndDate),
    commercialExpectedMobilizationDate: utcDate(payload.plannedMobilizationDate),
    commercialExpectedStartDate: utcDate(payload.plannedExecutionStartDate),
    commercialScheduleConfirmation: {}, actualMobilizationDate: null, fieldCompletionDate: null,
    mobilizationAuthorizedAt: null, mobilizationAuthorizationVersion: null,
    preJobNotApplicable: false, preJobScheduledDate: null, preJobCompletedDate: null,
    qsmsVerified: null, qsmsVerificationNote: null, travelPlan: {}, executionReportTargets: {},
    logisticsPlan: { ...(workflow.logisticsPlan || {}), lodgingRequested: null, lodgingRequestedAt: null, lodgingCompletedAt: null },
    supplyPlan: (workflow.supplyPlan || []).map(item => ({ ...item, requestedAt: null, purchasedAt: null })),
    closedAt: null, closedByUserId: null
  } });
  await tx.project.update({ where: { id: workflow.projectId }, data: {
    mobilizationDate: null, startDate: null, demobilizationDate: null, operatorId: null
  } });
  await tx.efetivoMissionPlan.update({ where: { id: mission.id }, data: {
    mobilizationDate: utcDate(payload.plannedMobilizationDate),
    executionStartDate: utcDate(payload.plannedExecutionStartDate),
    executionEndDate: utcDate(payload.plannedExecutionEndDate), returnDate: null,
    version: { increment: 1 }, updatedByUserId: context.actorUserId || null
  } });
  await tx.efetivoMissionCycle.create({ data: { missionId: mission.id, workflowCycleNumber: nextNumber,
    mobilizationDate: utcDate(payload.plannedMobilizationDate), demobilizationDate: null,
    createdByUserId: context.actorUserId || null } });
  await synchronizeOfficialMissionStage(tx, workflow.projectId, 'PREPARATION', context);
  await bumpPlanRevision(tx, plan);
  await recordEfetivoAudit(tx, { planId: plan.id, actorUserId: context.actorUserId,
    action: 'PROJECT_REMOBILIZATION', entityType: 'MISSION', entityId: mission.id,
    summary: `Novo ciclo ${nextNumber} de preparação para ${project.code}.`,
    beforeData: { cycleNumber: number, stage: workflow.stage },
    afterData: { cycleNumber: nextNumber, stage: 'PREPARATION', reason: payload.reason, teamDemobilization }, evidence: context.evidence });
  return nextNumber;
}
