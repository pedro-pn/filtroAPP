import assert from 'node:assert/strict';
import test from 'node:test';

import { buildOmieCostEntries, omieSupplierLabel } from '../src/lib/acompanhamento/cost-entries.js';
import { buildBatchPurchaseInfoMap, buildStockCostEntries } from '../src/lib/acompanhamento/stock-cost.js';

function purchase(overrides = {}) {
  return {
    id: overrides.id ?? 'p1',
    projectId: 'project-1',
    valor: 100,
    statusTitulo: 'PAGO',
    categoriaCodigo: '2.01.01',
    categoriaDescricao: 'Material de consumo',
    fornecedorCodigo: '501',
    numeroDocumento: 'DOC-1',
    numeroDocumentoFiscal: '123',
    dataEmissao: new Date('2026-03-02T00:00:00.000Z'),
    dataVencimento: new Date('2026-03-30T00:00:00.000Z'),
    ...overrides
  };
}

test('títulos do Omie trazem nome do fornecedor, parcela e fecham com o total do card', () => {
  const result = buildOmieCostEntries([
    purchase({ id: 'p1', valor: 100 }),
    purchase({ id: 'p2', valor: '50.5', statusTitulo: 'A VENCER', fornecedorCodigo: '777', dataEmissao: new Date('2026-03-05T00:00:00.000Z') }),
    purchase({ id: 'p3', valor: 900, categoriaDescricao: 'Salários e ordenados', categoriaCodigo: '2.10.01' }),
    // Categoria com saldo negativo também fica fora do card.
    purchase({ id: 'p4', valor: -30, categoriaCodigo: '2.02.02', categoriaDescricao: 'Estorno de frete' })
  ], {
    suppliersByCode: new Map([['501', { codigo: '501', razaoSocial: 'Química Exemplo Ltda', nomeFantasia: 'Química Exemplo', cnpj: '11222333000181' }]]),
    installmentsById: new Map([['p1', '001/003']]),
    projectCodeById: new Map([['project-1', '5001']])
  });

  assert.equal(result.total, 150.5);
  assert.equal(result.paid, 100);
  assert.equal(result.pending, 50.5);
  assert.deepEqual(result.entries.map(entry => entry.id), ['p2', 'p1']);
  const [unknown, known] = result.entries;
  assert.equal(known.supplierName, 'Química Exemplo');
  assert.equal(known.supplierLegalName, 'Química Exemplo Ltda');
  assert.equal(known.supplierCnpj, '11222333000181');
  assert.equal(known.supplierNamed, true);
  assert.equal(known.installment, '001/003');
  assert.equal(known.projectCode, '5001');
  assert.equal(known.paid, true);
  assert.equal(unknown.supplierName, 'Fornecedor Omie nº 777');
  assert.equal(unknown.supplierNamed, false);
  assert.equal(unknown.amount, 50.5);
  assert.equal(unknown.paid, false);
});

test('rótulo de fornecedor sem cadastro ou sem código', () => {
  assert.equal(omieSupplierLabel(null, null), 'Fornecedor não informado');
  assert.equal(omieSupplierLabel('9', { razaoSocial: 'Razão', nomeFantasia: null }), 'Razão');
  assert.equal(omieSupplierLabel('9', { razaoSocial: null, nomeFantasia: null }), 'Fornecedor Omie nº 9');
});

test('estoque lista cada movimento com item, custo do lote e fornecedor da compra', () => {
  const purchaseInfo = buildBatchPurchaseInfoMap([
    { batchId: 'batch-1', supplier: ' Fornecedor A ', nfNumber: '55', reversedBy: { id: 'r1' } },
    { batchId: 'batch-1', supplier: 'Fornecedor B', nfNumber: '56', reversedBy: null },
    { batchId: 'batch-1', supplier: 'Fornecedor C', nfNumber: '57', reversedBy: null }
  ]);
  const chemical = { type: 'PRODUTO_QUIMICO', code: 'Q-1', name: 'Solvente', unitLabel: 'L' };
  const filter = { type: 'FILTRO', code: 'F-1', name: 'Elemento filtrante', unitLabel: 'un' };
  const result = buildStockCostEntries([
    { id: 'm1', projectId: 'project-1', batchId: 'batch-1', type: 'SAIDA', reason: 'USO_EM_PROJETO', quantity: '4', unitCost: null, date: new Date('2026-03-01T00:00:00.000Z'), item: chemical },
    { id: 'm2', projectId: 'project-1', batchId: 'batch-1', type: 'ENTRADA', reason: 'DEVOLUCAO_OBRA', quantity: '1', unitCost: null, date: new Date('2026-03-04T00:00:00.000Z'), item: chemical },
    // Filtros só devolvidos: a categoria fica negativa e sai do total, como no card.
    { id: 'm3', projectId: 'project-1', batchId: 'batch-2', type: 'ENTRADA', reason: 'DEVOLUCAO_OBRA', quantity: '2', unitCost: '8', item: filter },
    { id: 'm4', projectId: 'project-1', batchId: 'batch-1', type: 'SAIDA', reason: 'USO_EM_PROJETO', quantity: '1', excludeFromProjectCost: true, item: chemical }
  ], new Map([['batch-1', 12.5]]), purchaseInfo);

  assert.equal(result.total, 37.5);
  assert.deepEqual(result.entries.map(entry => [entry.id, entry.amount, entry.unitCost]), [['m1', 50, 12.5], ['m2', -12.5, 12.5]]);
  assert.equal(result.entries[0].itemName, 'Solvente');
  assert.equal(result.entries[0].unitLabel, 'L');
  assert.equal(result.entries[0].supplier, 'Fornecedor B');
  assert.equal(result.entries[0].nfNumber, '56');
  assert.equal(result.entries[0].category, 'Produtos químicos (estoque)');
});
