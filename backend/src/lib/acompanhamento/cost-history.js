/*
 * Curva semanal do custo realizado de um projeto. Soma as mesmas fontes do card "Consumo de
 * gastos" (compras Omie sem salários, estoque, custos manuais e mão de obra), mas por data.
 */
import prisma from '../prisma.js';
import { listCommercialDashboard } from './access-import.js';
import { buildOmieCostCategoryWhere } from './cost-categories.js';
import { laborCostByProject } from './labor-cost.js';
import { getManualProjectCostsByProject } from './manual-costs.js';
import { getActiveMissionGroup } from './mission-groups.js';
import { buildProjectAppropriationDays, divisionLaborAllocation, purchaseDivisionWhere } from './project-detail.js';
import { isSalaryCategory } from './salary.js';
import { getStockConsumptionCostEntries } from './stock-cost.js';
import { dateInDivision, divisionLaborPeriod } from './tracking-divisions.js';

function dayKey(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function weekStart(day) {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Um ponto por semana com lançamento (segunda a domingo), datado no último dia com custo.
// Datas futuras (título sem emissão, só com vencimento) entram em hoje.
export function buildWeeklyCostHistory(entries = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  let undatedCost = 0;
  const dated = [];
  for (const entry of entries) {
    const amount = Number(entry.amount) || 0;
    if (!amount) continue;
    const day = dayKey(entry.date);
    if (!day) undatedCost += amount;
    else dated.push({ date: day > today ? today : day, amount });
  }
  dated.sort((a, b) => a.date.localeCompare(b.date));

  const weeks = new Map();
  let total = 0;
  for (const { date, amount } of dated) {
    const week = weekStart(date);
    total += amount;
    weeks.set(week, {
      date,
      weekCost: (weeks.get(week)?.weekCost ?? 0) + amount,
      cumulativeCost: total
    });
  }
  return {
    points: [...weeks.values()].map(point => ({
      date: point.date,
      weekCost: roundMoney(point.weekCost),
      cumulativeCost: roundMoney(point.cumulativeCost)
    })),
    undatedCost: roundMoney(undatedCost)
  };
}

// O ponto apura o custo por mês; cada dia recebe a fração das horas apropriadas nele. Sem recorte
// de divisão, o resultado é ajustado para fechar com o total de mão de obra do projeto.
export function buildLaborCostEntries(labor, projectId, division = null) {
  const period = divisionLaborPeriod(division);
  const entries = [];
  for (const rate of labor.byCollaboratorId?.values() ?? []) {
    const days = buildProjectAppropriationDays(rate, projectId)
      .filter(day => !period || dateInDivision(day.data, period));
    for (const month of rate.months ?? []) {
      const projectMonth = month.analyticalByProject?.[projectId] ?? month.byProject?.[projectId];
      const cost = Number(projectMonth?.cost) || 0;
      if (!cost) continue;
      const monthDays = days.filter(day => day.data.startsWith(month.month) && day.horas > 0);
      const dayHours = monthDays.reduce((sum, day) => sum + day.horas, 0);
      const monthHours = Number(projectMonth.hours) || 0;
      if (dayHours > 0) {
        const share = division && monthHours > 0 ? Math.min(1, dayHours / monthHours) : 1;
        for (const day of monthDays) entries.push({ date: day.data, amount: cost * share * day.horas / dayHours });
      } else if (!division) {
        const [year, monthNumber] = month.month.split('-').map(Number);
        entries.push({ date: new Date(Date.UTC(year, monthNumber, 0)), amount: cost });
      }
    }
  }
  const total = divisionLaborAllocation(labor, projectId, division).total?.laborCost ?? 0;
  const sum = entries.reduce((acc, entry) => acc + entry.amount, 0);
  if (!sum) return total ? [{ date: null, amount: total }] : [];
  return entries.map(entry => ({ ...entry, amount: entry.amount * total / sum }));
}

async function loadProjectCostEntries(projectId, { division, labor, categoryWhere }) {
  const [purchases, stockEntries, manualCosts] = await Promise.all([
    prisma.omiePurchase.findMany({
      where: { projectId, ...categoryWhere, ...purchaseDivisionWhere(division) },
      select: { valor: true, dataEmissao: true, dataVencimento: true, categoriaCodigo: true, categoriaDescricao: true }
    }),
    getStockConsumptionCostEntries(projectId, division),
    getManualProjectCostsByProject([projectId], { includeEntries: true, division })
  ]);
  return [
    ...purchases
      .filter(item => !isSalaryCategory(item.categoriaDescricao || item.categoriaCodigo))
      .map(item => ({ date: item.dataEmissao ?? item.dataVencimento, amount: Number(item.valor) || 0 })),
    ...stockEntries,
    ...(manualCosts.get(projectId)?.entries ?? [])
      .map(item => ({ date: item.costDate ?? item.createdAt, amount: item.amount })),
    ...buildLaborCostEntries(labor, projectId, division)
  ];
}

async function costHistoryForProjects(projectIds, { includeAdminOnlyCategories = true, division = null } = {}) {
  const [labor, categoryWhere] = await Promise.all([
    laborCostByProject(),
    buildOmieCostCategoryWhere({ includeAdminOnly: includeAdminOnlyCategories, excludeChemicalProducts: true })
  ]);
  const entries = await Promise.all(projectIds.map(projectId => loadProjectCostEntries(projectId, { division, labor, categoryWhere })));
  return buildWeeklyCostHistory(entries.flat());
}

export async function getProjectCostHistory(projectId, options = {}) {
  const rows = await listCommercialDashboard({
    includeAdminOnlyCategories: options.includeAdminOnlyCategories,
    projectIds: [projectId], includeProgress: false, projectChannel: 'acompanhamento'
  });
  if (!rows.some(row => row.projectId === projectId)) throw new Error('Projeto não encontrado no acompanhamento comercial.');
  return costHistoryForProjects([projectId], options);
}

export async function getMissionGroupCostHistory(groupId, options = {}) {
  const group = await getActiveMissionGroup({ groupId });
  return costHistoryForProjects((group.members ?? []).map(member => member.projectId), options);
}
