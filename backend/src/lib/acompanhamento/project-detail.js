import { rentalTracking } from '../projects/rental-tracking.js';
/*
 * Dashboard de um projeto (módulo Acompanhamento). Cruza previsto (comercial + escopo manual) com o
 * realizado dos relatórios-fonte e das compras do Omie, para a tela de detalhe aberta ao clicar num card.
 *
 * Regras do cliente:
 *  - Gasto = TOTAL (pago + a pagar) dos títulos do Omie do projeto.
 *  - Excluir custos de salário/mão de obra (serão calculados no app via VR): filtramos categorias
 *    cuja descrição contém palavras-chave de folha (salário, INSS, FGTS, férias, 13º, rescisão...).
 *  - Standby cobrindo a jornada cheia do dia = dia "parado".
 */

import { countStoppedReportDays, projectElapsedDays, reportDayStatus } from './project-time-summary.js';
import { listCommercialDashboard } from './access-import.js';
import { scaleProposalValue } from './proposal-percentage.js';
import { computeAlerts } from './alerts.js';
import { loadPlannedHours, plannedHoursAlerts } from './planned-hours.js';
import { buildOmieCostCategoryWhere } from './cost-categories.js';
import { getEquipmentUsageByProject } from './equipment-usage.js';
import { loadLaborCostCatalog, laborCostByProject } from './labor-cost.js';
import { withCollaboratorRoleNames } from './collaborator-role-sources.js';
import { estimateReportLaborCostByDate, summarizeReportLaborCost } from './report-labor-cost.js';
import { getManualProjectCostsByProject } from './manual-costs.js';
import { buildWorkedHoursProgress } from './project-cards.js';
import {
  computeProjectProgressDetails,
  computeDivisionProgressDetails,
  isConfirmedReportParticipant,
  selectRealizedSourceReportData
} from './avanco.js';
import {
  nightCollaboratorIdsFromReport,
  nightCollaboratorSnapshotsFromReport,
  reportPersonTimeMetrics,
  reportWorkedMinutesByCollaborator
} from './report-time.js';
import { isSalaryCategory } from './salary.js';
import { getStockConsumptionCostByProject } from './stock-cost.js';
import prisma from '../prisma.js';
import { measureRequestStage } from '../operations/request-performance.js';
import { dateInDivision, divisionDateWhere, divisionLaborPeriod } from './tracking-divisions.js';
import { getProjectInvoices } from './project-invoices.js';
import { progressReadOptions } from './progress-projection.js';
import { addCalendarDays, projectProgressCalendar, projectProgressProjection } from './project-progress-projection.js';
import { projectAccessCacheKey } from '../projects/access-scope.js';

/** O projeto guarda o slug do segmento (ex.: geracao_energia); o cabeçalho mostra o nome cadastrado. */
async function clientSegmentLabel(slug) {
  if (!slug) return null;
  const row = await prisma.clientSegment.findUnique({ where: { slug }, select: { label: true } }).catch(() => null);
  return row?.label ?? slug;
}
export { buildProjectCalendarPeriod } from './project-progress-projection.js';

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseMinutes(value) {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  const str = String(value).trim();
  if (/^\d+$/.test(str)) return parseInt(str, 10);
  const parts = str.split(':');
  if (parts.length >= 2) return parseInt(parts[0], 10) * 60 + (parseInt(parts[1], 10) || 0);
  return 0;
}

function journeyMinutes(project, reportDate) {
  const day = new Date(reportDate).getUTCDay();
  const isWeekend = day === 0 || day === 6;
  const hours = isWeekend ? (project?.weekendWorkdayHours || project?.workdayHours) : project?.workdayHours;
  return parseMinutes(hours);
}

function dateKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

function normalizeRole(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function plannedRoleName(item) {
  return item.roleName || item.jobRole?.name || null;
}

function addRoleWork(collaboratorIdsByRole, workedHoursByRole, collaboratorId, role, workedMinutes) {
  const roleKey = normalizeRole(role);
  if (!roleKey || !collaboratorId) return;
  if (!collaboratorIdsByRole.has(roleKey)) collaboratorIdsByRole.set(roleKey, new Set());
  collaboratorIdsByRole.get(roleKey).add(collaboratorId);
  workedHoursByRole.set(roleKey, (workedHoursByRole.get(roleKey) || 0) + (workedMinutes / 60));
}

function nightCollaboratorRole(report, collaboratorId, index, roleByCollaboratorId) {
  const noturnoDetails = report?.specialConditions?.noturnoDetails || {};
  const snapshots = Array.isArray(noturnoDetails.colaboradores) ? noturnoDetails.colaboradores : [];
  const snapshot = snapshots.find(item => item?.id === collaboratorId) || snapshots[index];
  return snapshot && typeof snapshot === 'object'
    ? snapshot.role || roleByCollaboratorId.get(collaboratorId)
    : roleByCollaboratorId.get(collaboratorId);
}

export function buildPlannedRoleCounts(plannedRows = [], collaborators = [], plannedTotalHours = 0, reports = null) {
  const collaboratorIdsByRole = new Map();
  const workedHoursByRole = new Map();
  const roleByCollaboratorId = new Map();
  const useTurnAwareReports = Array.isArray(reports);
  for (const c of collaborators) {
    const currentRole = c.roleNameSnapshot || c.collaborator?.jobRole?.name;
    if (c.collaboratorId && currentRole) roleByCollaboratorId.set(c.collaboratorId, currentRole);
    const workedMinutes = (c.report?.daytimeWorkedMinutes || 0) + (useTurnAwareReports ? 0 : c.report?.nighttimeWorkedMinutes || 0);
    addRoleWork(collaboratorIdsByRole, workedHoursByRole, c.collaboratorId, currentRole, workedMinutes);
  }

  if (useTurnAwareReports) {
    for (const report of reports) {
      const nightWorkedMinutes = report?.nighttimeWorkedMinutes || 0;
      if (nightWorkedMinutes <= 0) continue;
      nightCollaboratorIdsFromReport(report).forEach((collaboratorId, index) => {
        addRoleWork(
          collaboratorIdsByRole,
          workedHoursByRole,
          collaboratorId,
          nightCollaboratorRole(report, collaboratorId, index, roleByCollaboratorId),
          nightWorkedMinutes
        );
      });
    }
  }

  const plannedRoles = new Map();
  for (const row of plannedRows) {
    const label = plannedRoleName(row);
    const roleKey = normalizeRole(label);
    if (roleKey && !plannedRoles.has(roleKey)) plannedRoles.set(roleKey, label);
  }

  return [...plannedRoles.entries()]
    .map(([roleKey, roleName]) => ({
      roleName,
      collaboratorCount: collaboratorIdsByRole.get(roleKey)?.size ?? 0,
      usedHours: Math.round((workedHoursByRole.get(roleKey) || 0) * 10) / 10
    }))
    .map(item => ({
      ...item,
      pctOfPlannedTotal: plannedTotalHours > 0 ? Math.round((item.usedHours / plannedTotalHours) * 100) : null
    }))
    .filter(item => item.collaboratorCount > 0)
    .sort((a, b) => a.roleName.localeCompare(b.roleName, 'pt-BR'));
}

function isPaidTitle(status) {
  return String(status || '').trim().toUpperCase() === 'PAGO';
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function minutesToHours(minutes) {
  return Math.round((Math.max(0, minutes) / 60) * 10) / 10;
}

export function buildOmieCostPaymentSummary(groups = []) {
  let paid = 0;
  let pending = 0;

  for (const group of groups) {
    if (isSalaryCategory(group.categoriaDescricao || group.categoriaCodigo)) continue;
    const value = toNum(group._sum?.valor) ?? 0;
    if (value <= 0) continue;
    if (isPaidTitle(group.statusTitulo)) paid += value;
    else pending += value;
  }

  return {
    pago: roundMoney(paid),
    previstoPagar: roundMoney(pending)
  };
}

export function buildProjectReportHours(reports, collaboratorIdsByReport, projectCode) {
  const byCollaborator = new Map();
  for (const report of reports) {
    const data = dateKey(report.reportDate);
    const ids = collaboratorIdsByReport.get(report.id) || [];
    for (const [collaboratorId, minutes] of reportWorkedMinutesByCollaborator(report, ids)) {
      const entry = byCollaborator.get(collaboratorId) || {
        workedMinutes: 0,
        workedMinutesByDate: new Map(),
        reportSourcesByDate: new Map()
      };
      entry.workedMinutes += minutes;
      entry.workedMinutesByDate.set(data, (entry.workedMinutesByDate.get(data) || 0) + minutes);
      const sources = entry.reportSourcesByDate.get(data) || [];
      sources.push({
        id: report.id,
        tipo: report.reportType,
        numero: report.sequenceNumber ?? null,
        projetoId: report.projectId,
        projetoCodigo: projectCode ? String(projectCode) : null,
        horas: minutes / 60
      });
      entry.reportSourcesByDate.set(data, sources);
      byCollaborator.set(collaboratorId, entry);
    }
  }
  return byCollaborator;
}

async function getReportLaborCostEstimates(project, hoursByCollaborator, sources = null) {
  if (!hoursByCollaborator.size) return new Map();
  const [collaborators, [roleCatalog, annualCosts]] = await Promise.all([
    sources?.loadReportCostCollaborators ? sources.loadReportCostCollaborators([...hoursByCollaborator.keys()]) : prisma.collaborator.findMany({
      where: { id: { in: [...hoursByCollaborator.keys()] } },
      select: {
        id: true,
        rdoCostSimulationExcluded: true,
        jobRoleId: true,
        jobRoleHistory: {
          select: { jobRoleId: true, effectiveDate: true }
        }
      }
    }),
    sources?.loadReportCostCatalog ? sources.loadReportCostCatalog() : loadLaborCostCatalog()
  ]);
  return new Map(collaborators.map(collaborator => [collaborator.id, estimateReportLaborCostByDate({
    collaborator: withCollaboratorRoleNames(collaborator, roleCatalog.rolesById),
    roleParams: roleCatalog.resolver, project, annualCosts,
    workedMinutesByDate: hoursByCollaborator.get(collaborator.id).workedMinutesByDate
  })]));
}

export function buildProjectDetailCollaborator({
  collaboratorId = null,
  name = '',
  role = '',
  rate = null,
  allocation = null,
  projectId = null,
  workedMinutes = 0,
  workedMinutesByDate = new Map(),
  reportSourcesByDate = new Map(),
  reportCostsByDate = new Map(),
  includeCollaboratorCosts = false,
  division = null
} = {}) {
  const custo = allocation?.cost ?? null;
  const horasApropriadas = Math.max(0, toNum(allocation?.hours) ?? 0);
  const horasDeslocamento = Math.min(
    horasApropriadas,
    Math.max(0, toNum(allocation?.travelHours) ?? 0)
  );
  const custoHora = allocation && horasApropriadas > 0 ? allocation.cost / horasApropriadas : null;
  const custoDeslocamento = custo != null && horasApropriadas > 0 && horasDeslocamento > 0
    ? roundMoney(custo * (horasDeslocamento / horasApropriadas))
    : null;
  const horasRelatorios = minutesToHours(workedMinutes);
  const horasRelatoriosPorData = [...workedMinutesByDate.entries()]
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .map(([data, minutes]) => ({
      data,
      horas: minutes / 60,
      ...(includeCollaboratorCosts && horasApropriadas <= 0
        ? { custoEstimado: reportCostsByDate.get(data) ?? null } : {}),
      relatorios: reportSourcesByDate.get(data) || []
    }));
  const diasApropriados = projectId && rate
    ? buildProjectAppropriationDays(rate, projectId).filter(day => dateInDivision(day.data, divisionLaborPeriod(division)))
    : [];

  return {
    collaboratorId,
    name: name || rate?.name || '—',
    role: role || rate?.role || '—',
    // Jornada informada nos RDOs. Em grupos, ela sera deduplicada por pessoa e data.
    horas: horasRelatorios,
    horasLancadas: Math.max(0, workedMinutes) / 60,
    horasApropriadas: allocation?.hours ?? null,
    horasDeslocamento,
    diasApropriados,
    sobreposicaoHoras: 0,
    horasRelatoriosPorData,
    // Custo é dado sensível (salário): só para gestores.
    custo: includeCollaboratorCosts ? custo : null,
    custoHora: includeCollaboratorCosts ? custoHora : null,
    custoDeslocamento: includeCollaboratorCosts ? custoDeslocamento : null,
    ...summarizeReportLaborCost(horasRelatoriosPorData)
  };
}

export function buildProjectAppropriationDays(rate = null, projectId = null) {
  if (!rate || !projectId) return [];
  const analyticalTrail = Array.isArray(rate.analyticalAllocationTrail)
    ? rate.analyticalAllocationTrail
    : [];
  const trail = analyticalTrail.length > 0
    ? analyticalTrail
    : Array.isArray(rate.allocationTrail) ? rate.allocationTrail : [];

  return trail.flatMap(day => {
    const weight = (day.allocations || [])
      .filter(item => item.projectId === projectId)
      .reduce((sum, item) => sum + Math.max(0, Number(item.weight) || 0), 0);
    if (weight <= 0) return [];

    const horasNormais = Math.max(0, Number(day.costNormalHours ?? day.normalHours) || 0) * weight;
    const horasExtras = (
      Math.max(0, Number(day.he70Hours) || 0)
      + Math.max(0, Number(day.he100Hours) || 0)
    ) * weight;
    const rdos = (day.rdoProjects || []).map(item => ({
      numero: item.rdoNumber ?? null,
      projetoId: item.projectId ?? null,
      projetoCodigo: item.projectCode ? String(item.projectCode) : null
    }));

    return [{
      data: day.date,
      horas: horasNormais + horasExtras,
      horasNormais,
      horasExtras,
      emViagem: Boolean(day.travelContext),
      ...(day.noActivityContext ? { semAtividade: true } : {}),
      rdos
    }];
  }).sort((left, right) => left.data.localeCompare(right.data));
}

export function buildRecentReportDays(byDay, project, limit = 10) {
  return [...byDay.entries()]
    .sort((a, b) => new Date(a[1].reportDate) - new Date(b[1].reportDate))
    .slice(-limit)
    .map(([key, day]) => ({
      date: key,
      status: reportDayStatus(day.statusStandbyMin, journeyMinutes(project, day.reportDate)),
      workedMinutes: day.workedMin,
      standbyMinutes: day.standbyMin,
      internalStandbyMinutes: day.internalStandbyMin || 0
    }));
}

// O motor de ponto apura o custo por mês. Distribuímos a parcela do projeto
// pelas horas apropriadas em cada dia do mesmo mês para obter o recorte.
export function divisionLaborAllocation(labor, projectId, division) {
  if (!division) return { total: labor.byProjectId.get(projectId) ?? null, byCollaboratorId: null };
  if (!labor.pontoImport || !division.mobilizationDate) return { total: null, byCollaboratorId: new Map() };
  const period = divisionLaborPeriod(division);
  const byCollaboratorId = new Map();
  const total = { laborCost: 0, laborCostBase: 0, hours: 0 };
  for (const [id, rate] of labor.byCollaboratorId ?? []) {
    const days = buildProjectAppropriationDays(rate, projectId).filter(day => dateInDivision(day.data, period));
    if (!days.length) continue;
    const alloc = { cost: 0, costBase: 0, hours: 0, travelHours: 0 };
    for (const month of rate.months ?? []) {
      const projectMonth = month.analyticalByProject?.[projectId] ?? month.byProject?.[projectId];
      if (!projectMonth) continue;
      const monthDays = days.filter(day => day.data.startsWith(month.month));
      const selectedHours = monthDays.reduce((sum, day) => sum + day.horas, 0);
      const monthHours = Number(projectMonth.hours) || 0;
      if (monthHours <= 0) continue;
      const share = Math.min(1, selectedHours / monthHours);
      alloc.cost += (Number(projectMonth.cost) || 0) * share;
      alloc.costBase += (Number(projectMonth.costBase) || 0) * share;
      alloc.hours += selectedHours;
      alloc.travelHours += monthDays.filter(day => day.emViagem).reduce((sum, day) => sum + day.horas, 0);
    }
    byCollaboratorId.set(id, alloc);
    total.laborCost += alloc.cost;
    total.laborCostBase += alloc.costBase;
    total.hours += alloc.hours;
  }
  return { total, byCollaboratorId };
}

export function purchaseDivisionWhere(division) {
  if (!division) return {};
  return { OR: [
    divisionDateWhere('dataEmissao', division),
    { dataEmissao: null, ...divisionDateWhere('dataVencimento', division) }
  ] };
}

export function buildProjectTimelineDates({ division = null, startDate = null, mobilizationDate = null } = {}) {
  return division
    ? { mobilizationDate: division.mobilizationDate ?? null, startDate: division.startDate }
    : { mobilizationDate, startDate };
}

export function buildRdoSignatureSummary(reports = []) {
  const rdos = reports.filter(report => report.reportType === 'RDO' && !report.deletedAt);
  return {
    signed: rdos.filter(report => report.status === 'SIGNED').length,
    total: rdos.length
  };
}

export async function getProjectDetail(projectId, {
  includeCollaboratorCosts = false,
  includeAdminOnlyCategories = true,
  progressMode = 'full',
  projection = 'detail',
  dashboardRow: preloadedDashboardRow = null,
  progressDetails: preloadedProgressDetails = null,
  plannedHoursByProject: preloadedPlannedHoursByProject = null,
  sharedSources = null,
  division = null,
  projectChannel = 'acompanhamento',
  includeUnlinked = false
} = {}) {
  const rows = preloadedDashboardRow ? [preloadedDashboardRow] : await listCommercialDashboard({
    includeAdminOnlyCategories,
    projectIds: [projectId],
    includeProgress: false, projectChannel, includeUnlinked
  });
  const row = rows.find(r => r.projectId === projectId);
  if (!row) throw new Error('Projeto não encontrado no acompanhamento comercial.');
  const integralDivision = division;
  if (division) {
    division = { ...division, ...Object.fromEntries(['plannedCost', 'plannedRevenue', 'plannedHours', 'plannedDays']
      .map(field => [field, scaleProposalValue(division[field], row.proposalPercentage)])) };
  }
  if (projection === 'progress') {
    const [details, latestRdo] = await Promise.all([
      division ? computeDivisionProgressDetails(projectId, division, progressReadOptions(progressMode))
        : preloadedProgressDetails ?? computeProjectProgressDetails(projectId, progressReadOptions(progressMode)),
      prisma.report.aggregate({
        where: { projectId, reportType: 'RDO', deletedAt: null, ...divisionDateWhere('reportDate', division) },
        _max: { reportDate: true }
      })
    ]);
    return projectProgressProjection(details, progressMode, projectProgressCalendar(row, division, latestRdo._max.reportDate));
  }
  const sources = !division && sharedSources?.projectIds.has(projectId)
    && sharedSources.includeAdminOnlyCategories === includeAdminOnlyCategories
    && sharedSources.accessScope === projectAccessCacheKey() ? sharedSources : null;
  const categoryWhere = sources?.categoryWhere ?? await buildOmieCostCategoryWhere({
    includeAdminOnly: includeAdminOnlyCategories,
    excludeChemicalProducts: true
  });

  const labor = await measureRequestStage('detail.sources.labor', () => laborCostByProject());
  const [
    queriedReports,
    queriedCollaborators,
    costGroups,
    costStatusGroups,
    equipmentByProject,
    stockCosts,
    manualCostsByProject,
    hoursByProject,
    loadedProgressDetails
  ] = await measureRequestStage('detail.sources.metadata', () => Promise.all([
    prisma.report.findMany({
      where: { projectId, deletedAt: null, ...divisionDateWhere('reportDate', division) },
      select: {
        id: true,
        projectId: true,
        reportType: true,
        status: true,
        sequenceNumber: true,
        reportDate: true, specialConditions: true, totalOvertimeMinutes: true,
        daytimeCount: true,
        daytimeWorkedMinutes: true, nighttimeWorkedMinutes: true,
        daytimeOvertimeMinutes: true, nighttimeOvertimeMinutes: true
      },
      orderBy: { reportDate: 'asc' }
    }),
    prisma.reportCollaborator.findMany({
      where: { report: { projectId, deletedAt: null, ...divisionDateWhere('reportDate', division) } },
      select: {
        reportId: true,
        collaboratorId: true,
        roleNameSnapshot: true,
        ...(sources?.loadReportCollaborators ? {} : { collaborator: { select: { name: true, jobRole: { select: { name: true } } } } })
      }
    }).then(async rows => {
      if (!rows.length || !sources?.loadReportCollaborators) return rows;
      // Start identities as soon as a roster arrives, overlapping the other
      // member sources instead of adding a stage after Promise.all completes.
      const catalog = await sources.loadReportCollaborators();
      return rows.map(item => ({ ...item, collaborator: catalog.get(item.collaboratorId) ?? null }));
    }),
    sources?.costGroupsByProject.get(projectId) ?? prisma.omiePurchase.groupBy({
      by: ['categoriaCodigo', 'categoriaDescricao'],
      where: { projectId, ...categoryWhere, ...purchaseDivisionWhere(division) },
      _sum: { valor: true }
    }),
    sources?.costStatusGroupsByProject.get(projectId) ?? prisma.omiePurchase.groupBy({
      by: ['statusTitulo', 'categoriaCodigo', 'categoriaDescricao'],
      where: { projectId, ...categoryWhere, ...purchaseDivisionWhere(division) },
      _sum: { valor: true }
    }),
    sources?.equipmentByProject ?? getEquipmentUsageByProject([projectId]),
    sources?.stockCosts ?? getStockConsumptionCostByProject([projectId], prisma, division),
    sources?.manualCostsByProject ?? getManualProjectCostsByProject([projectId], { includeEntries: true, division }),
    preloadedPlannedHoursByProject ?? loadPlannedHours([projectId]),
    division
      ? computeDivisionProgressDetails(projectId, division, progressReadOptions(progressMode))
      : preloadedProgressDetails ?? computeProjectProgressDetails(projectId, progressReadOptions(progressMode))
  ]));
  const {
    project,
    progress: projectProgress
  } = loadedProgressDetails;
  // The parent reports above already contain both turns. Preserve the roster
  // query/order and attach those hours instead of issuing a nested Report read
  // with one parameter for every historical report in the roster.
  const queriedReportById = new Map(queriedReports.map(report => [report.id, report]));
  const { reports, collaborators } = selectRealizedSourceReportData(queriedReports, queriedCollaborators.map(item => ({
    ...item, report: queriedReportById.get(item.reportId)
  })));

  // Mão de obra (HH) do ponto — mantido SEPARADO do gasto Omie (em validação, não somado).
  const divisionLabor = divisionLaborAllocation(labor, projectId, division);
  const laborAgg = divisionLabor.total;
  const maoDeObra = {
    custo: laborAgg?.laborCost ?? null, // com adicional offshore
    custoBase: laborAgg?.laborCostBase ?? null, // sem offshore
    horas: laborAgg?.hours ?? null,
    periodStart: division ? division.mobilizationDate ?? null : labor.periodStart ?? null,
    periodEnd: division ? division.endDate ?? new Date().toISOString().slice(0, 10) : labor.periodEnd ?? null
  };

  // --- Custos (Omie), excluindo salários ---
  const nonSalary = costGroups
    .filter(g => !isSalaryCategory(g.categoriaDescricao || g.categoriaCodigo))
    .map(g => ({
      categoria: g.categoriaDescricao || g.categoriaCodigo || 'Sem categoria',
      total: toNum(g._sum.valor) ?? 0
    }))
    .filter(g => g.total > 0)
    .sort((a, b) => b.total - a.total);
  const omieGasto = nonSalary.reduce((sum, g) => sum + g.total, 0);
  const omiePayment = buildOmieCostPaymentSummary(costStatusGroups);
  const stockCost = stockCosts.get(projectId) || { total: 0, categories: [] };
  const manualCost = manualCostsByProject.get(projectId) || { total: 0, entries: [], categories: [] };
  const gasto = omieGasto + stockCost.total + manualCost.total;
  const previstoCusto = division ? division.plannedCost : toNum(row.plannedTotalCost);
  const maioresGastos = [...nonSalary, ...stockCost.categories, ...manualCost.categories]
    .filter(g => g.total > 0)
    .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'pt-BR'))
    .slice(0, 5);

  // --- Agregação dos relatórios-fonte de execução (por dia) ---
  const dayCollaboratorIdsByReport = new Map();
  for (const c of collaborators) {
    if (!dayCollaboratorIdsByReport.has(c.reportId)) dayCollaboratorIdsByReport.set(c.reportId, []);
    dayCollaboratorIdsByReport.get(c.reportId).push(c.collaboratorId);
  }

  const byDay = new Map(); // dateKey -> { standbyMin, statusStandbyMin, workedMin, overtimeMin, reportDate }
  let standbyCount = 0;
  let standbyMinutesTotal = 0;
  let internalStandbyCount = 0;
  let internalStandbyMinutesTotal = 0;
  let overtimeMinutesTotal = 0;
  let normalWorkedMinutesTotal = 0;
  let overtimeWorkedMinutesTotal = 0;
  let lastRdoDate = null;
  const reportHoursByCollaborator = buildProjectReportHours(reports, dayCollaboratorIdsByReport, row.code);

  for (const r of reports) {
    const key = dateKey(r.reportDate);
    if (r.reportType === 'RDO' && (!lastRdoDate || new Date(r.reportDate) > new Date(lastRdoDate))) {
      lastRdoDate = r.reportDate;
    }
    const sc = r.specialConditions || {};
    const dayCollaboratorIds = dayCollaboratorIdsByReport.get(r.id) || [];
    const metrics = reportPersonTimeMetrics(r, dayCollaboratorIds);
    const standbyMin = metrics.standbyDurationMinutes;
    if (sc.standby === true) standbyCount += 1;
    standbyMinutesTotal += metrics.standbyPersonMinutes;
    if (metrics.internalStandbyDurationMinutes > 0) internalStandbyCount += 1;
    internalStandbyMinutesTotal += metrics.internalStandbyPersonMinutes;
    overtimeMinutesTotal += metrics.overtimeWorkedMinutes;
    normalWorkedMinutesTotal += metrics.normalWorkedMinutes;
    overtimeWorkedMinutesTotal += metrics.overtimeWorkedMinutes;
    const acc = byDay.get(key) || { standbyMin: 0, internalStandbyMin: 0, statusStandbyMin: 0, workedMin: 0, overtimeMin: 0, reportDate: r.reportDate };
    acc.standbyMin += metrics.standbyPersonMinutes;
    acc.internalStandbyMin += metrics.internalStandbyPersonMinutes;
    acc.statusStandbyMin += standbyMin;
    acc.workedMin += metrics.normalWorkedMinutes + metrics.overtimeWorkedMinutes;
    acc.overtimeMin += metrics.overtimeWorkedMinutes;
    byDay.set(key, acc);
  }

  const workedDays = byDay.size;

  // Últimos 10 dias (cronológico) com status para a régua de bolinhas.
  const ultimosDias = buildRecentReportDays(byDay, project);

  // --- Colaboradores distintos (nome + cargo + custo/hora do ponto vigente) ---
  const ratesById = labor.byCollaboratorId || new Map();
  const reportById = new Map(reports.map(report => [report.id, report]));
  const projectAllocation = collaboratorId => {
    const rate = ratesById.get(collaboratorId) || null;
    return divisionLabor.byCollaboratorId
      ? divisionLabor.byCollaboratorId.get(collaboratorId) ?? null
      : rate?.analyticalByProject?.[projectId] || rate?.byProject?.[projectId] || null;
  };
  const hasAllocatedHours = collaboratorId => (
    Math.max(0, toNum(projectAllocation(collaboratorId)?.hours) ?? 0) > 0
  );
  const reportCostEstimates = includeCollaboratorCosts
    ? await getReportLaborCostEstimates(project, new Map(
        [...reportHoursByCollaborator].filter(([id]) => !hasAllocatedHours(id))
      ), sources)
    : new Map();
  const confirmedReportParticipantIds = new Set();
  for (const item of collaborators) {
    if (isConfirmedReportParticipant(reportById.get(item.reportId), hasAllocatedHours(item.collaboratorId))) {
      confirmedReportParticipantIds.add(item.collaboratorId);
    }
  }
  for (const report of reports) {
    for (const collaboratorId of nightCollaboratorIdsFromReport(report)) {
      if (isConfirmedReportParticipant(report, hasAllocatedHours(collaboratorId))) {
        confirmedReportParticipantIds.add(collaboratorId);
      }
    }
  }
  const collabMap = new Map();
  const ensureCollaborator = (collaboratorId, { name = '', role = '' } = {}) => {
    if (!collaboratorId || collabMap.has(collaboratorId)) return;
    const rate = ratesById.get(collaboratorId) || null;
    const alloc = projectAllocation(collaboratorId);
    collabMap.set(collaboratorId, buildProjectDetailCollaborator({
      collaboratorId,
      name,
      role,
      rate,
      allocation: alloc,
      projectId,
      ...reportHoursByCollaborator.get(collaboratorId),
      reportCostsByDate: reportCostEstimates.get(collaboratorId),
      includeCollaboratorCosts,
      division
    }));
  };
  for (const c of collaborators) {
    ensureCollaborator(c.collaboratorId, {
      name: c.collaborator?.name || '',
      role: c.roleNameSnapshot || c.collaborator?.jobRole?.name || ''
    });
  }
  for (const report of reports) {
    for (const snapshot of nightCollaboratorSnapshotsFromReport(report)) {
      ensureCollaborator(snapshot.id, snapshot);
    }
    for (const collaboratorId of nightCollaboratorIdsFromReport(report)) {
      ensureCollaborator(collaboratorId);
    }
  }
  for (const collaboratorId of reportHoursByCollaborator.keys()) {
    ensureCollaborator(collaboratorId);
  }
  // A exceção de viagem pode apropriar ponto pela janela do cronograma mesmo quando o colaborador
  // não consta em nenhum RDO da obra. Esses colaboradores também precisam aparecer no dashboard.
  for (const [collaboratorId, rate] of ratesById) {
    if (rate?.analyticalByProject?.[projectId] || rate?.byProject?.[projectId]) {
      ensureCollaborator(collaboratorId, { name: rate.name, role: rate.role });
    }
  }
  const colaboradores = [...collabMap.entries()]
    .filter(([collaboratorId]) => (
      confirmedReportParticipantIds.has(collaboratorId)
      || hasAllocatedHours(collaboratorId)
    ))
    .map(([, item]) => item)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  // --- Prazos / dias ---
  const calendar = projectProgressCalendar(row, division, lastRdoDate);
  const { plannedDays, referenceDate: projectReferenceDate, startDate: activeStartDate, elapsed: elapsedCorridos, expectedEndDate } = calendar;
  const proposalWorkedDays = division ? null : toNum(row.workedDays);
  const plannedWorkedDays = division ? division.plannedDays : proposalWorkedDays ?? plannedDays;
  // De onde vêm os dias de trabalho previstos: a proposta (Access `n_dias_trabalhados`), o cronograma da
  // divisão ou, sem nenhum dos dois, os dias corridos repetidos (o Precifica não envia total por projeto).
  const plannedWorkedDaysSource = plannedWorkedDays == null ? null
    : division ? 'DIVISION' : proposalWorkedDays != null ? 'PROPOSAL' : 'CALENDAR_DAYS';

  // --- Equipamentos em obra, no mesmo período usado pelo avanço ---
  const equipmentEndDate = calendar.siteReferenceDate;
  const equipamentos = (equipmentByProject.get(projectId) || [])
    .filter(e => !division || new Date(e.sinceDate) <= equipmentEndDate)
    .map(e => {
      const since = new Date(e.sinceDate);
      const effectiveSince = division ? new Date(Math.max(since.getTime(), new Date(`${division.startDate}T00:00:00.000Z`).getTime())) : since;
      const days = Math.max(0, Math.round((equipmentEndDate.getTime() - effectiveSince.getTime()) / 86400000));
      return { code: e.code, name: e.name, days, since: e.sinceDate };
    })
    .sort((a, b) => b.days - a.days);

  const { businessDays } = projectElapsedDays(activeStartDate, projectReferenceDate);
  const stoppedDays = countStoppedReportDays(byDay, date => journeyMinutes(project, date));
  const diasCorridos = {
    elapsed: elapsedCorridos,
    planned: plannedDays,
    pct: elapsedCorridos != null && plannedDays ? Math.round((elapsedCorridos / plannedDays) * 100) : null
  };
  const diasTrabalhados = {
    worked: workedDays,
    planned: plannedWorkedDays,
    pct: plannedWorkedDays ? Math.round((workedDays / plannedWorkedDays) * 100) : null,
    plannedSource: plannedWorkedDaysSource
  };
  const hours = hoursByProject.get(projectId);
  const plannedNormalHours = hours?.normalHours ?? [];
  const plannedOvertime = hours?.overtime ?? [];
  const plannedNormalHoursTotal = division ? division.plannedHours ?? 0 : plannedNormalHours.reduce((sum, item) => sum + (toNum(item.hours) ?? 0), 0);
  const plannedOvertimeHoursTotal = division ? 0 : plannedOvertime.reduce((sum, item) => sum + (toNum(item.hours) ?? 0), 0);
  const workedHours = buildWorkedHoursProgress({
    normalWorkedMinutes: normalWorkedMinutesTotal,
    overtimeWorkedMinutes: overtimeWorkedMinutesTotal,
    hasExplicitPlan: division ? division.plannedHours != null : Boolean(hours && hours.hoursPlan.source !== 'NONE'),
    plannedNormalHours: plannedNormalHoursTotal,
    plannedOvertimeHours: plannedOvertimeHoursTotal
  });
  workedHours.roleCounts = division ? [] : buildPlannedRoleCounts(
    [...plannedNormalHours, ...plannedOvertime],
    collaborators,
    workedHours.plannedTotalHours ?? 0,
    reports
  );

  const avancoPct = projectProgress.progressPct ?? null;
  const projectedEndByPace = (activeStartDate && elapsedCorridos && elapsedCorridos > 0 && avancoPct && avancoPct > 0)
    ? addCalendarDays(activeStartDate, elapsedCorridos * (100 / avancoPct))
    : null;
  const alerts = [...(division ? [] : plannedHoursAlerts(hours?.hoursPlan)), ...computeAlerts({
    startDate: activeStartDate ?? null,
    plannedDays,
    gasto: gasto + (maoDeObra.custo ?? 0), // realizado total = compras Omie + mão de obra
    plannedCost: previstoCusto,
    lastRdoDate,
    lastDayStatus: ultimosDias.length ? ultimosDias[ultimosDias.length - 1].status : null,
    progressPct: avancoPct,
    now: projectReferenceDate,
    deadlineClosed: Boolean(calendar.closedDate),
    inactivityDate: calendar.closedDate ?? projectReferenceDate
  })];
  const divisionInvoices = division ? (await getProjectInvoices(projectId))?.invoices
    .filter(invoice => dateInDivision(invoice.issuedAt, division)) ?? [] : null;
  const segment = await clientSegmentLabel(project?.clientSegment);

  return {
    rentalTracking: rentalTracking(project),
    header: {
      code: row.code,
      name: row.cardName || row.name,
      clientName: row.clientName,
      clientCnpj: row.clientCnpj ?? null,
      proposalCode: row.proposalCode,
      lastRdoDate,
      segment
    },
    alerts: project?.serviceCategory === 'RENTAL' ? alerts.filter(alert => alert.code === 'CUSTO') : alerts,
    diasCorridos,
    businessDays,
    stoppedDays,
    diasTrabalhados,
    rdoSignatures: buildRdoSignatureSummary(queriedReports),
    proposalPercentage: division ? null : row.proposalPercentage ?? 100,
    fullPlannedDays: division ? null : toNum(row.fullPlannedDays ?? row.plannedDays),
    fullWorkedDays: division ? null : toNum(row.fullWorkedDays ?? row.workedDays),
    consumo: {
      gasto,
      omie: omieGasto,
      pago: omiePayment.pago,
      previstoPagar: omiePayment.previstoPagar,
      estoque: stockCost.total,
      manual: manualCost.total,
      previsto: previstoCusto,
      previstoIntegral: division ? integralDivision.plannedCost : toNum(row.fullPlannedTotalCost ?? row.plannedTotalCost),
      percentualPrevisto: division ? null : row.proposalPercentage ?? 100,
      previstoOriginal: division ? null : toNum(row.originalPlannedTotalCost),
      previstoAdicional: division ? null : toNum(row.additionalPlannedTotalCost),
      pct: previstoCusto && previstoCusto > 0 ? Math.round((gasto / previstoCusto) * 100) : null
    },
    faturamento: {
      previsto: division ? division.plannedRevenue : row.salePrice ?? null,
      previstoIntegral: division ? integralDivision.plannedRevenue : row.fullSalePrice ?? row.salePrice ?? null,
      previstoOriginal: division ? null : row.originalSalePrice ?? null,
      previstoAdicional: division ? null : row.additionalSalePrice ?? null,
      realizado: divisionInvoices ? divisionInvoices.reduce((sum, invoice) => sum + invoice.amount, 0) : row.invoicedRevenue ?? null,
      notas: divisionInvoices ? divisionInvoices.length : row.invoiceCount ?? 0
    },
    budgetBreakdown: division ? null : row.budgetBreakdown ?? null,
    presumedProfitTaxes: division ? null : row.presumedProfitTaxes ?? null,
    maoDeObra,
    workedHours,
    maioresGastos,
    manualCosts: manualCost.entries,
    ...projectProgressProjection(loadedProgressDetails, progressMode, calendar),
    standby: { count: standbyCount, minutes: standbyMinutesTotal },
    // Pausas por nossa conta (uso interno). `standby` acima = somente por conta do cliente.
    internalStandby: { count: internalStandbyCount, minutes: internalStandbyMinutesTotal },
    ultimosDias,
    overtimeMinutes: overtimeMinutesTotal,
    colaboradores,
    equipamentos,
    division: integralDivision ?? null,
    footer: {
      ...buildProjectTimelineDates({ division, startDate: row.startDate, mobilizationDate: project?.mobilizationDate }),
      expectedEndDate,
      projectedEndByPace
    }
  };
}
