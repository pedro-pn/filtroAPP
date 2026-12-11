import prisma from '../prisma.js';
import { divisionDateWhere } from './tracking-divisions.js';
import { loadRequestSource } from '../operations/request-sources.js';

const PROJECT_STOCK_REASONS = ['USO_EM_PROJETO', 'DEVOLUCAO_OBRA', 'ESTORNO'];

const STOCK_CATEGORY_LABELS = {
  FILTRO: 'Filtros (estoque)',
  PRODUTO_QUIMICO: 'Produtos químicos (estoque)'
};

function toNum(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const n = Number(value.toString());
  return Number.isFinite(n) ? n : null;
}

function roundMoney(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

function stockCategoryLabel(itemType) {
  return STOCK_CATEGORY_LABELS[itemType] || 'Estoque (químicos/filtros)';
}

export function buildBatchUnitCostMap(purchaseMovements = []) {
  const byBatch = new Map();
  for (const movement of purchaseMovements) {
    if (!movement?.batchId || movement.reversedBy) continue;
    const quantity = toNum(movement.quantity);
    const unitCost = toNum(movement.unitCost);
    if (!quantity || quantity <= 0 || unitCost === null) continue;

    const acc = byBatch.get(movement.batchId) || { quantity: 0, total: 0 };
    acc.quantity += quantity;
    acc.total += quantity * unitCost;
    byBatch.set(movement.batchId, acc);
  }

  const out = new Map();
  for (const [batchId, acc] of byBatch.entries()) {
    if (acc.quantity > 0) out.set(batchId, roundMoney(acc.total / acc.quantity));
  }
  return out;
}

// Valor que o movimento soma ao custo do projeto (devolução abate). null = não entra no custo.
function stockMovementCost(movement, unitCostByBatch) {
  if (!movement?.projectId || !PROJECT_STOCK_REASONS.includes(movement.reason)) return null;
  if (movement.excludeFromProjectCost) return null;
  const quantity = toNum(movement.quantity);
  if (!quantity || quantity <= 0) return null;
  const unitCost = toNum(movement.unitCost) ?? toNum(unitCostByBatch.get(movement.batchId)) ?? 0;
  const sign = movement.type === 'SAIDA' ? 1 : movement.type === 'ENTRADA' ? -1 : 0;
  return sign === 0 ? null : sign * quantity * unitCost;
}

export function aggregateStockConsumptionMovements(movements = [], unitCostByBatch = new Map()) {
  const rawByProject = new Map();

  for (const movement of movements) {
    const amount = stockMovementCost(movement, unitCostByBatch);
    if (amount === null) continue;
    const category = stockCategoryLabel(movement.item?.type);
    const project = rawByProject.get(movement.projectId) || { total: 0, categories: new Map() };
    project.total += amount;
    project.categories.set(category, (project.categories.get(category) || 0) + amount);
    rawByProject.set(movement.projectId, project);
  }

  const normalized = new Map();
  for (const [projectId, project] of rawByProject.entries()) {
    const categories = [...project.categories.entries()]
      .map(([categoria, total]) => ({ categoria, total: roundMoney(total) }))
      .filter(item => item.total > 0)
      .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria, 'pt-BR'));
    const total = roundMoney(categories.reduce((sum, item) => sum + item.total, 0));
    normalized.set(projectId, { total, categories });
  }

  return normalized;
}

export async function getStockConsumptionCostByProject(projectIds = null, client = prisma, division = null) {
  if (Array.isArray(projectIds) && projectIds.length === 0) return new Map();
  const ids = Array.isArray(projectIds) ? [...new Set(projectIds)].sort() : null;
  return loadRequestSource(client, ['stock.project-costs', ids, division],
    () => loadStockConsumptionCostByProject(projectIds, client, division));
}

async function loadStockConsumptionCostByProject(projectIds, client, division) {
  const { movements, unitCostByBatch } = await loadStockConsumptionMovements(projectIds, client, division);
  return aggregateStockConsumptionMovements(movements, unitCostByBatch);
}

// Mesmos movimentos do custo consolidado, com a data de cada um.
export async function getStockConsumptionCostEntries(projectId, division = null, client = prisma) {
  const { movements, unitCostByBatch } = await loadStockConsumptionMovements([projectId], client, division);
  return movements.flatMap(movement => {
    const amount = stockMovementCost(movement, unitCostByBatch);
    return amount === null ? [] : [{ date: movement.date, amount }];
  });
}

// Fornecedor e NF da compra de cada lote (primeira compra não estornada).
export function buildBatchPurchaseInfoMap(purchaseMovements = []) {
  const byBatch = new Map();
  for (const movement of purchaseMovements) {
    if (!movement?.batchId || movement.reversedBy || byBatch.has(movement.batchId)) continue;
    const supplier = movement.supplier?.trim() || null;
    const nfNumber = movement.nfNumber?.trim() || null;
    if (supplier || nfNumber) byBatch.set(movement.batchId, { supplier, nfNumber });
  }
  return byBatch;
}

/**
 * Cada movimento que compõe o custo de estoque, com o mesmo corte do total consolidado:
 * categoria (filtros/químicos) com saldo zero ou negativo não entra.
 */
export function buildStockCostEntries(movements = [], unitCostByBatch = new Map(), purchaseInfoByBatch = new Map()) {
  const entries = [];
  const categoryTotals = new Map();
  for (const movement of movements) {
    const amount = stockMovementCost(movement, unitCostByBatch);
    if (amount === null) continue;
    const category = stockCategoryLabel(movement.item?.type);
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + amount);
    const quantity = toNum(movement.quantity) ?? 0;
    const purchase = purchaseInfoByBatch.get(movement.batchId) ?? null;
    entries.push({
      id: movement.id ?? `${movement.projectId}:${movement.batchId}:${entries.length}`,
      projectId: movement.projectId,
      date: movement.date ?? null,
      category,
      itemCode: movement.item?.code ?? null,
      itemName: movement.item?.name ?? null,
      unitLabel: movement.item?.unitLabel ?? null,
      reason: movement.reason,
      quantity,
      unitCost: quantity > 0 ? roundMoney(Math.abs(amount) / quantity) : 0,
      amount: roundMoney(amount),
      supplier: purchase?.supplier ?? null,
      nfNumber: purchase?.nfNumber ?? null
    });
  }
  const included = new Set([...categoryTotals].filter(([, total]) => roundMoney(total) > 0).map(([category]) => category));
  const shown = entries.filter(entry => included.has(entry.category));
  const total = roundMoney([...included].reduce((sum, category) => sum + roundMoney(categoryTotals.get(category)), 0));
  return { total, entries: shown };
}

export async function getStockConsumptionCostDetails(projectIds, division = null, client = prisma) {
  if (!projectIds?.length) return { total: 0, entries: [] };
  const { movements, unitCostByBatch, purchaseInfoByBatch } = await loadStockConsumptionMovements(projectIds, client, division, { detailed: true });
  return buildStockCostEntries(movements, unitCostByBatch, purchaseInfoByBatch);
}

async function loadStockConsumptionMovements(projectIds, client, division, { detailed = false } = {}) {
  const movements = await client.stockMovement.findMany({
    where: {
      projectId: Array.isArray(projectIds) ? { in: projectIds } : { not: null },
      ...divisionDateWhere('date', division),
      reason: { in: PROJECT_STOCK_REASONS }
    },
    select: {
      ...(detailed ? { id: true } : {}),
      projectId: true,
      date: true,
      batchId: true,
      type: true,
      reason: true,
      quantity: true,
      unitCost: true,
      excludeFromProjectCost: true,
      itemId: true
    }
  });
  if (movements.length === 0) return { movements, unitCostByBatch: new Map(), purchaseInfoByBatch: new Map() };
  const items = await client.stockItem.findMany({
    where: { id: { in: [...new Set(movements.map(row => row.itemId))] } },
    select: { id: true, type: true, ...(detailed ? { code: true, name: true, unitLabel: true } : {}) }
  });
  const itemsById = new Map(items.map(({ id, ...item }) => [id, item]));

  const batchIds = [...new Set(movements.map(movement => movement.batchId).filter(Boolean))];
  const purchaseMovements = batchIds.length
    ? await client.stockMovement.findMany({
      where: {
        batchId: { in: batchIds },
        type: 'ENTRADA',
        reason: 'COMPRA',
        ...(detailed ? {} : { unitCost: { not: null } })
      },
      select: {
        batchId: true,
        quantity: true,
        unitCost: true,
        reversedBy: { select: { id: true } },
        ...(detailed ? { supplier: true, nfNumber: true } : {})
      },
      ...(detailed ? { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] } : {})
    })
    : [];

  return {
    movements: movements.map(row => ({ ...row, item: itemsById.get(row.itemId) ?? null })),
    unitCostByBatch: buildBatchUnitCostMap(purchaseMovements),
    purchaseInfoByBatch: detailed ? buildBatchPurchaseInfoMap(purchaseMovements) : new Map()
  };
}
