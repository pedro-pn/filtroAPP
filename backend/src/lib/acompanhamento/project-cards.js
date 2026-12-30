import { rentalTracking } from '../projects/rental-tracking.js';
/*
 * Aba "Projetos" do módulo Acompanhamento — um card por projeto com indicadores cruzando o previsto
 * (comercial + escopo manual) e o realizado (RDOs e relatórios de serviço independentes).
 * Reaproveita listCommercialDashboard como base
 * (mesmos projetos casados com proposta, já com plannedDays/workedDays/startDate/avanço) e enriquece
 * com agregações dos relatórios-fonte: dias trabalhados (datas distintas), horas normais/extra, colaboradores
 * distintos e status do último dia (trabalhado / parado por standby de jornada cheia).
 */

import { countStoppedReportDays, closedDeadlineDate, closedDeadlineReferenceDate, projectElapsedDays } from './project-time-summary.js';
import { listCommercialDashboard } from './access-import.js';
import { computeAlerts } from './alerts.js';
import { loadPlannedHours, plannedHoursAlerts } from './planned-hours.js';
import { isConfirmedReportParticipant, selectRealizedSourceReportData } from './avanco.js';
import { laborCostByProject } from './labor-cost.js';
import { getEquipmentUsageByProject } from './equipment-usage.js';
import { reportAllCollaboratorIds, reportPersonTimeMetrics } from './report-time.js';
import prisma from '../prisma.js';
import { measureRequestStage } from '../operations/request-performance.js';
import { projectCardsCache } from '../resource-list-cache.js';
import { crmCommercialStatusAlertsByProject } from '../projects/crm-commercial-status.js';
import { PROJECT_WORKFLOW_STAGES } from '../../../../shared/schemas/project-workflow.js';
import { legacyMissionKanbanStage } from '../../../../shared/schemas/project-workflow-stage-notifications.js';

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

// "HH:MM" ou minutos em texto/número -> minutos.
function parseMinutes(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  const str = String(value).trim();
  if (/^\d+$/.test(str)) return parseInt(str, 10);
  const parts = str.split(':');
  if (parts.length >= 2) return parseInt(parts[0], 10) * 60 + (parseInt(parts[1], 10) || 0);
  return 0;
}

function dateKey(date) {
  return date instanceof Date ? date.toISOString().slice(0, 10) : String(date).slice(0, 10);
}

function addCalendarDays(startDate, days) {
  const d = new Date(startDate);
  if (Number.isNaN(d.getTime())) return null;
  d.setTime(d.getTime() + days * 86400000);
  return d.toISOString();
}

// Jornada cheia (min) da data do relatório: fim de semana usa weekendWorkdayHours.
function journeyMinutes(project, reportDate) {
  const day = new Date(reportDate).getUTCDay(); // 0=dom, 6=sáb
  const isWeekend = day === 0 || day === 6;
  const hours = isWeekend ? (project?.weekendWorkdayHours || project?.workdayHours) : project?.workdayHours;
  return parseMinutes(hours);
}

function toHours(minutes) {
  return Math.round((Math.max(0, minutes) / 60) * 10) / 10;
}

export function buildWorkedHoursProgress({
  normalWorkedMinutes = 0,
  overtimeWorkedMinutes = 0,
  plannedNormalHours = 0,
  plannedOvertimeHours = 0,
  hasExplicitPlan = false
} = {}) {
  const normalWorkedHours = toHours(normalWorkedMinutes);
  const overtimeWorkedHours = toHours(overtimeWorkedMinutes);
  const totalWorkedHours = Math.round((normalWorkedHours + overtimeWorkedHours) * 10) / 10;
  const plannedNormal = Math.max(0, toNum(plannedNormalHours) ?? 0);
  const plannedOvertime = Math.max(0, toNum(plannedOvertimeHours) ?? 0);
  const plannedTotalHours = plannedNormal + plannedOvertime;
  const hasPositivePlan = plannedTotalHours > 0;
  const hasPlan = hasPositivePlan || hasExplicitPlan;

  return {
    normalWorkedHours,
    overtimeWorkedHours,
    totalWorkedHours,
    plannedNormalHours: plannedNormal,
    plannedOvertimeHours: plannedOvertime,
    plannedTotalHours: hasPlan ? plannedTotalHours : null,
    normalPct: hasPositivePlan ? Math.round((normalWorkedHours / plannedTotalHours) * 100) : null,
    overtimePct: hasPositivePlan ? Math.round((overtimeWorkedHours / plannedTotalHours) * 100) : null,
    totalPct: hasPositivePlan ? Math.round((totalWorkedHours / plannedTotalHours) * 100) : null
  };
}

export const PROJECT_CARD_CATEGORIES = {
  IN_PROGRESS: 'ANDAMENTO',
  FUTURE: 'FUTURO',
  ARCHIVED: 'ARQUIVADO'
};

export function deriveProjectTrackingState({
  archivedInReports = false,
  archivedAt = null,
  reviewedAt = null
} = {}) {
  const archivedInAcompanhamento = Boolean(archivedAt);
  const archived = Boolean(archivedInReports) || archivedInAcompanhamento;
  return {
    archived,
    archivedInReports: Boolean(archivedInReports),
    archivedInAcompanhamento,
    reviewed: archived && Boolean(reviewedAt),
    reviewedAt: archived ? reviewedAt : null
  };
}

// Coluna do projeto na Evolução do Efetivo: etapa da gestão ou, em projeto antigo sem gestão iniciada,
// a etapa da missão oficial.
export function projectEvolutionStage(project) {
  return project?.workflow?.stage ?? legacyMissionKanbanStage(project?.efetivoMissionPlans?.[0]?.stage);
}

function hasStartedExecution(stage) {
  return PROJECT_WORKFLOW_STAGES.indexOf(stage) >= PROJECT_WORKFLOW_STAGES.indexOf('EXECUTION');
}

// A Evolução em Execução (ou etapa posterior) já tira o projeto de Futuros, mesmo antes do primeiro RDO.
export function deriveProjectCardCategory({ archived = false, stage = null, workedDays = 0, workedHours = null, progressPct = null } = {}) {
  if (archived) return PROJECT_CARD_CATEGORIES.ARCHIVED;
  if (hasStartedExecution(stage)) return PROJECT_CARD_CATEGORIES.IN_PROGRESS;

  const days = toNum(workedDays) ?? 0;
  const hours = toNum(workedHours?.totalWorkedHours) ?? 0;
  const progress = toNum(progressPct) ?? 0;

  return days <= 0 && hours <= 0 && progress <= 0
    ? PROJECT_CARD_CATEGORIES.FUTURE
    : PROJECT_CARD_CATEGORIES.IN_PROGRESS;
}

// Status do último relatório-fonte: parado quando houve standby cobrindo a jornada cheia; senão trabalhado.
export function lastDayStatus(lastReport, project) {
  if (!lastReport) return { date: null, status: 'SEM_RDO' };
  const sc = lastReport.specialConditions || {};
  let status = 'TRABALHADO';
  if (sc.standby === true) {
    const standbyMin = parseMinutes(sc.standbyDetails?.total);
    const journeyMin = journeyMinutes(project, lastReport.reportDate);
    if (standbyMin > 0 && journeyMin > 0 && standbyMin >= journeyMin) status = 'PARADO';
  }
  return { date: lastReport.reportDate, status };
}

// Cards da aba Projetos (previsto x realizado por projeto).
export async function listProjectCards({ includeAdminOnlyCategories = true } = {}) {
  const cacheKey = includeAdminOnlyCategories ? 'admin' : 'standard';
  return projectCardsCache.get(cacheKey, () => listProjectCardsUncached({ includeAdminOnlyCategories }));
}

async function listProjectCardsUncached({ includeAdminOnlyCategories = true } = {}) {
  const rows = await listCommercialDashboard({ includeAdminOnlyCategories });
  const projectIds = rows.map(r => r.projectId);
  if (projectIds.length === 0) return [];

  const labor = await measureRequestStage('cards.sources.labor', () => laborCostByProject());
  const [projects, queriedReports, queriedCollaborators, hoursByProject, crmAlerts] = await measureRequestStage('cards.sources.metadata', () => Promise.all([
    prisma.project.findMany({
      where: { id: { in: projectIds } },
      select: { id: true, serviceCategory: true, startDate: true, endDate: true, workdayHours: true, weekendWorkdayHours: true, acompanhamentoCardName: true,
        workflow: { select: { stage: true } },
        efetivoMissionPlans: {
          where: { deletedAt: null, scheduleStatus: { not: 'CANCELLED' }, plan: { kind: 'OFFICIAL', status: 'ACTIVE' } },
          orderBy: { updatedAt: 'desc' }, take: 1, select: { stage: true }
        } }
    }),
    prisma.report.findMany({
      where: { projectId: { in: projectIds }, deletedAt: null },
      select: {
        id: true,
        projectId: true,
        reportType: true,
        reportDate: true,
        specialConditions: true,
        daytimeCount: true,
        daytimeWorkedMinutes: true,
        nighttimeWorkedMinutes: true,
        daytimeOvertimeMinutes: true,
        nighttimeOvertimeMinutes: true,
        totalOvertimeMinutes: true
      },
      orderBy: { reportDate: 'asc' }
    }),
    prisma.reportCollaborator.findMany({
      where: { report: { projectId: { in: projectIds }, deletedAt: null } },
      select: { reportId: true, collaboratorId: true }
    }),
    loadPlannedHours(projectIds),
    crmCommercialStatusAlertsByProject(projectIds)
  ]));
  const { reports, collaborators } = selectRealizedSourceReportData(queriedReports, queriedCollaborators);
  const laborByProject = labor.byProjectId;
  const hasAllocatedHours = (collaboratorId, projectId) => {
    const rate = labor.byCollaboratorId?.get(collaboratorId) || null;
    const allocation = rate?.analyticalByProject?.[projectId] || rate?.byProject?.[projectId] || null;
    return Math.max(0, toNum(allocation?.hours) ?? 0) > 0;
  };
  const equipmentByProject = await getEquipmentUsageByProject(projectIds);
  const now = new Date();

  const projById = new Map(projects.map(p => [p.id, p]));
  const dayCollaboratorIdsByReport = new Map();
  for (const c of collaborators) {
    if (!dayCollaboratorIdsByReport.has(c.reportId)) dayCollaboratorIdsByReport.set(c.reportId, []);
    dayCollaboratorIdsByReport.get(c.reportId).push(c.collaboratorId);
  }

  // Agrega por projeto: datas distintas de execução, colaboradores distintos e o último relatório-fonte.
  const agg = new Map();
  const ensure = (id) => {
    if (!agg.has(id)) {
      agg.set(id, {
        dates: new Set(),
        reportDays: new Map(),
        collabs: new Set(),
        lastReport: null,
        lastRdoDate: null,
        normalWorkedMinutes: 0,
        overtimeWorkedMinutes: 0
      });
    }
    return agg.get(id);
  };
  for (const r of reports) {
    const a = ensure(r.projectId);
    a.dates.add(dateKey(r.reportDate));
    if (!a.lastReport || new Date(r.reportDate) > new Date(a.lastReport.reportDate)) a.lastReport = r;
    if (r.reportType === 'RDO' && (!a.lastRdoDate || new Date(r.reportDate) > new Date(a.lastRdoDate))) a.lastRdoDate = r.reportDate;
    const dayCollaboratorIds = dayCollaboratorIdsByReport.get(r.id) || [];
    const metrics = reportPersonTimeMetrics(r, dayCollaboratorIds);
    const reportDay = a.reportDays.get(dateKey(r.reportDate)) || { statusStandbyMin: 0, reportDate: r.reportDate };
    reportDay.statusStandbyMin += metrics.standbyDurationMinutes;
    a.reportDays.set(dateKey(r.reportDate), reportDay);
    a.overtimeWorkedMinutes += metrics.overtimeWorkedMinutes;
    a.normalWorkedMinutes += metrics.normalWorkedMinutes;
    for (const collaboratorId of reportAllCollaboratorIds(r, dayCollaboratorIds)) {
      if (isConfirmedReportParticipant(r, hasAllocatedHours(collaboratorId, r.projectId))) {
        a.collabs.add(collaboratorId);
      }
    }
  }

  return rows.map(row => {
    const a = agg.get(row.projectId) || {
      dates: new Set(),
      reportDays: new Map(),
      collabs: new Set(),
      lastReport: null,
      lastRdoDate: null,
      normalWorkedMinutes: 0,
      overtimeWorkedMinutes: 0
    };
    const rental = rentalTracking(projById.get(row.projectId), now);
    const workedDays = a.dates.size;
    const totalDays = toNum(row.workedDays) ?? toNum(row.plannedDays);
    const daysConsumedPct = totalDays && totalDays > 0 ? Math.round((workedDays / totalDays) * 100) : null;
    const plannedDays = toNum(row.plannedDays);
    const expectedEndDate = row.startDate && plannedDays ? addCalendarDays(row.startDate, plannedDays) : null;
    const lastDay = lastDayStatus(a.lastReport, projById.get(row.projectId));
    const stoppedDays = countStoppedReportDays(a.reportDays, date => journeyMinutes(projById.get(row.projectId), date));
    const siteReferenceDate = row.archived && lastDay.date ? new Date(lastDay.date) : now;
    const closedDate = closedDeadlineDate(now, row.fieldCompletionDate, a.lastRdoDate);
    const projectReferenceDate = closedDate ? closedDeadlineReferenceDate(closedDate)
      : row.fieldCompletionDate ? now : siteReferenceDate;

    // Tempo de cada equipamento na obra: da saída até o "final do projeto"
    // (arquivado → último RDO; em andamento → hoje). Só equipamentos do módulo Equipamentos.
    const equipEndDate = siteReferenceDate;
    const equipment = (equipmentByProject.get(row.projectId) || [])
      .map(e => {
        const since = new Date(e.sinceDate);
        const days = Math.max(0, Math.round((equipEndDate.getTime() - since.getTime()) / 86400000));
        return { code: e.code, name: e.name, days, since: e.sinceDate };
      })
      .sort((x, y) => y.days - x.days);

    // Realizado total = compras Omie (sem salário) + consumo do estoque + mão de obra do ponto.
    const laborCost = laborByProject.get(row.projectId)?.laborCost ?? null;
    const stockCost = toNum(row.stockCost) ?? 0;
    const plannedCost = toNum(row.plannedTotalCost);
    const gastoTotal = (toNum(row.realizedCost) ?? 0) + (laborCost ?? 0);
    const costConsumedPct = plannedCost && plannedCost > 0 ? Math.round((gastoTotal / plannedCost) * 100) : null;
    const hours = hoursByProject.get(row.projectId);
    // Venda que deixou de valer no Prisma vem primeiro: muda o que fazer com o projeto.
    const crmAlert = crmAlerts.get(row.projectId);
    const alerts = [...(crmAlert ? [crmAlert] : []), ...(rental ? [] : plannedHoursAlerts(hours?.hoursPlan)), ...computeAlerts({
      startDate: row.startDate ?? null,
      plannedDays,
      gasto: gastoTotal,
      plannedCost,
      lastRdoDate: lastDay.date,
      lastDayStatus: lastDay.status,
      progressPct: row.progressPct ?? null,
      now: projectReferenceDate,
      deadlineClosed: Boolean(closedDate),
      inactivityDate: closedDate ?? projectReferenceDate
    })];
    const workedHours = buildWorkedHoursProgress({
      normalWorkedMinutes: a.normalWorkedMinutes,
      overtimeWorkedMinutes: a.overtimeWorkedMinutes,
      hasExplicitPlan: Boolean(hours && hours.hoursPlan.source !== 'NONE'),
      plannedNormalHours: hours?.normalHours.reduce((sum, item) => sum + Number(item.hours), 0) ?? 0,
      plannedOvertimeHours: hours?.overtime.reduce((sum, item) => sum + Number(item.hours), 0) ?? 0
    });
    const trackingState = deriveProjectTrackingState({
      archivedInReports: row.archived,
      archivedAt: row.acompanhamentoArchivedAt,
      reviewedAt: row.acompanhamentoReviewedAt
    });
    const { archived } = trackingState;

    return {
      rentalTracking: rental,
      projectId: row.projectId,
      code: row.code,
      name: row.name,
      crmOpportunity: row.crmOpportunity ?? null,
      crmOpportunities: row.crmOpportunities ?? [],
      awaitingCommercialBudget: row.awaitingCommercialBudget ?? false,
      cardName: projById.get(row.projectId)?.acompanhamentoCardName ?? null,
      clientName: row.clientName,
      clientCnpj: row.clientCnpj ?? null,
      archived,
      ...trackingState,
      reportArchivedAt: trackingState.archivedInReports ? row.acompanhamentoReportArchivedAt ?? null : null,
      category: deriveProjectCardCategory({
        archived,
        stage: projectEvolutionStage(projById.get(row.projectId)),
        workedDays: rental?.elapsedDays ?? workedDays,
        workedHours,
        progressPct: row.progressPct ?? null
      }),
      workedDays,
      ...projectElapsedDays(row.startDate, projectReferenceDate),
      stoppedDays,
      totalDays,
      daysConsumedPct,
      workedHours,
      progressPct: row.progressPct ?? null,
      progressMethod: row.progressMethod ?? null,
      progressWeight: row.progressWeight ?? null,
      plannedCost,
      fullPlannedCost: toNum(row.fullPlannedTotalCost ?? row.plannedTotalCost),
      proposalPercentage: row.proposalPercentage ?? 100,
      originalPlannedCost: toNum(row.originalPlannedTotalCost),
      additionalPlannedCost: toNum(row.additionalPlannedTotalCost),
      originalSalePrice: toNum(row.originalSalePrice),
      additionalSalePrice: toNum(row.additionalSalePrice),
      budgetBreakdown: row.budgetBreakdown ?? null,
      invoicedRevenue: row.invoicedRevenue ?? null,
      invoiceCount: row.invoiceCount ?? 0,
      presumedProfitTaxes: row.presumedProfitTaxes ?? null,
      realizedCost: gastoTotal,
      costConsumedPct,
      lastDay,
      collaboratorsCount: a.collabs.size,
      collaboratorIds: Array.from(a.collabs),
      startDate: row.startDate ?? null,
      expectedEndDate,
      // Custo de mão de obra (HH) do ponto vigente.
      // laborCost = com adicional offshore; laborCostBase = sem offshore (para comparação).
      laborCost,
      laborCostBase: laborByProject.get(row.projectId)?.laborCostBase ?? null,
      laborHours: laborByProject.get(row.projectId)?.hours ?? null,
      stockCost,
      manualCost: toNum(row.manualCost) ?? 0,
      equipment, // equipamentos (módulo Equipamentos) em obra: { code, name, days, since }
      alerts: rental ? alerts.filter(alert => alert.code === 'CUSTO') : alerts
    };
  });
}
