/*
 * Detalhamento dos custos importados de um projeto (diálogo "Custos detalhados" do painel).
 * Usa as mesmas fontes e regras do card "Consumo de gastos": títulos do Omie sem salários,
 * consumo de químicos/filtros do estoque e custos manuais. O total de cada fonte fecha com o card.
 * Mão de obra fica fora: vem do ponto e já é detalhada por colaborador na aba Equipe.
 */
import prisma from '../prisma.js';
import { listCommercialDashboard } from './access-import.js';
import { buildOmieCostCategoryWhere } from './cost-categories.js';
import { getManualProjectCostsByProject } from './manual-costs.js';
import { getActiveMissionGroup } from './mission-groups.js';
import { buildOmieCostPaymentSummary, purchaseDivisionWhere } from './project-detail.js';
import { isSalaryCategory } from './salary.js';
import { getStockConsumptionCostDetails } from './stock-cost.js';

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

function roundMoney(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

function isPaidTitle(status) {
  return String(status || '').trim().toUpperCase() === 'PAGO';
}

function dateValue(value) {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? -Infinity : time;
}

export function omieSupplierLabel(codigo, supplier) {
  if (supplier) return supplier.nomeFantasia || supplier.razaoSocial || `Fornecedor Omie nº ${codigo}`;
  return codigo ? `Fornecedor Omie nº ${codigo}` : 'Fornecedor não informado';
}

/**
 * Títulos do Omie que compõem o custo. Segue o card: salários ficam fora e uma categoria cujo
 * total é zero ou negativo não entra (o card agrupa por categoria antes de somar).
 */
export function buildOmieCostEntries(purchases = [], { suppliersByCode = new Map(), installmentsById = new Map(), projectCodeById = new Map() } = {}) {
  const rows = purchases
    .filter(row => !isSalaryCategory(row.categoriaDescricao || row.categoriaCodigo))
    .map(row => ({ row, amount: toNum(row.valor) ?? 0, categoryKey: `${row.categoriaCodigo ?? ''}\u0000${row.categoriaDescricao ?? ''}` }));
  const categoryTotals = new Map();
  for (const { categoryKey, amount } of rows) categoryTotals.set(categoryKey, (categoryTotals.get(categoryKey) || 0) + amount);
  const included = rows.filter(({ categoryKey }) => categoryTotals.get(categoryKey) > 0);

  const statusGroups = new Map();
  for (const { row, amount } of included) {
    const key = `${row.statusTitulo ?? ''}\u0000${row.categoriaCodigo ?? ''}\u0000${row.categoriaDescricao ?? ''}`;
    const group = statusGroups.get(key) ?? { statusTitulo: row.statusTitulo, categoriaCodigo: row.categoriaCodigo,
      categoriaDescricao: row.categoriaDescricao, _sum: { valor: 0 } };
    group._sum.valor += amount;
    statusGroups.set(key, group);
  }
  const payment = buildOmieCostPaymentSummary([...statusGroups.values()]);

  const entries = included.map(({ row, amount }) => {
    const supplier = row.fornecedorCodigo ? suppliersByCode.get(row.fornecedorCodigo) ?? null : null;
    return {
      id: row.id,
      projectId: row.projectId ?? null,
      projectCode: projectCodeById.get(row.projectId) ?? null,
      supplierCode: row.fornecedorCodigo ?? null,
      supplierName: omieSupplierLabel(row.fornecedorCodigo, supplier),
      supplierLegalName: supplier?.razaoSocial && supplier.razaoSocial !== supplier.nomeFantasia ? supplier.razaoSocial : null,
      supplierCnpj: supplier?.cnpj ?? null,
      supplierNamed: Boolean(supplier?.nomeFantasia || supplier?.razaoSocial),
      category: row.categoriaDescricao || row.categoriaCodigo || 'Sem categoria',
      document: row.numeroDocumento ?? null,
      fiscalDocument: row.numeroDocumentoFiscal ?? null,
      installment: installmentsById.get(row.id) ?? null,
      issueDate: row.dataEmissao ?? null,
      dueDate: row.dataVencimento ?? null,
      status: row.statusTitulo ?? null,
      paid: isPaidTitle(row.statusTitulo),
      amount: roundMoney(amount)
    };
  }).sort((a, b) => dateValue(b.issueDate ?? b.dueDate) - dateValue(a.issueDate ?? a.dueDate) || b.amount - a.amount);

  const total = roundMoney([...categoryTotals.values()].filter(value => value > 0).reduce((sum, value) => sum + value, 0));
  return { total, paid: payment.pago, pending: payment.previstoPagar, entries };
}

async function loadOmieCostEntries(projectIds, { categoryWhere, division, projectCodeById }) {
  const purchases = await prisma.omiePurchase.findMany({
    where: { projectId: { in: projectIds }, ...categoryWhere, ...purchaseDivisionWhere(division) },
    select: {
      id: true, projectId: true, valor: true, statusTitulo: true, categoriaCodigo: true, categoriaDescricao: true,
      fornecedorCodigo: true, numeroDocumento: true, numeroDocumentoFiscal: true, dataEmissao: true, dataVencimento: true
    }
  });
  if (!purchases.length) return buildOmieCostEntries([]);
  const supplierCodes = [...new Set(purchases.map(row => row.fornecedorCodigo).filter(Boolean))];
  const ids = purchases.map(row => row.id);
  const [suppliers, installments] = await Promise.all([
    supplierCodes.length ? prisma.omieSupplier.findMany({
      where: { codigo: { in: supplierCodes } },
      select: { codigo: true, razaoSocial: true, nomeFantasia: true, cnpj: true }
    }) : [],
    // A parcela só existe no payload bruto; lê o campo, não o JSON inteiro.
    prisma.$queryRaw`SELECT id, "rawPayload"->>'numero_parcela' AS installment
      FROM "OmiePurchase" WHERE id = ANY(${ids}::text[]) AND "rawPayload"->>'numero_parcela' IS NOT NULL`
  ]);
  return buildOmieCostEntries(purchases, {
    suppliersByCode: new Map(suppliers.map(supplier => [supplier.codigo, supplier])),
    installmentsById: new Map(installments.filter(row => row.installment?.trim()).map(row => [row.id, row.installment.trim()])),
    projectCodeById
  });
}

async function costEntriesForProjects(projects, { includeAdminOnlyCategories = true, division = null } = {}) {
  const projectIds = projects.map(project => project.id);
  const projectCodeById = new Map(projects.map(project => [project.id, project.code ?? null]));
  const categoryWhere = await buildOmieCostCategoryWhere({ includeAdminOnly: includeAdminOnlyCategories, excludeChemicalProducts: true });
  const [omie, stock, manualByProject] = await Promise.all([
    loadOmieCostEntries(projectIds, { categoryWhere, division, projectCodeById }),
    getStockConsumptionCostDetails(projectIds, division),
    getManualProjectCostsByProject(projectIds, { includeEntries: true, division })
  ]);
  const manualEntries = projectIds.flatMap(id => manualByProject.get(id)?.entries ?? [])
    .map(entry => ({ ...entry, projectCode: entry.projectCode ?? projectCodeById.get(entry.projectId) ?? null }));
  const manualTotal = roundMoney(projectIds.reduce((sum, id) => sum + (manualByProject.get(id)?.total ?? 0), 0));
  const stockEntries = stock.entries
    .map(entry => ({ ...entry, projectCode: projectCodeById.get(entry.projectId) ?? null }))
    .sort((a, b) => dateValue(b.date) - dateValue(a.date) || b.amount - a.amount);
  return {
    total: roundMoney(omie.total + stock.total + manualTotal),
    omie,
    stock: { total: stock.total, entries: stockEntries },
    manual: { total: manualTotal, entries: manualEntries }
  };
}

export async function getProjectCostEntries(projectId, options = {}) {
  const rows = await listCommercialDashboard({
    includeAdminOnlyCategories: options.includeAdminOnlyCategories,
    projectIds: [projectId], includeProgress: false, projectChannel: 'acompanhamento'
  });
  const row = rows.find(item => item.projectId === projectId);
  if (!row) throw new Error('Projeto não encontrado no acompanhamento comercial.');
  return costEntriesForProjects([{ id: projectId, code: row.code ?? null }], options);
}

export async function getMissionGroupCostEntries(groupId, options = {}) {
  const group = await getActiveMissionGroup({ groupId });
  return costEntriesForProjects((group.members ?? []).map(member => ({
    id: member.projectId, code: member.project?.code ?? null
  })), options);
}
