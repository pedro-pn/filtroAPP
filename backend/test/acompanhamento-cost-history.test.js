import assert from 'node:assert/strict';
import test from 'node:test';

import { buildLaborCostEntries, buildWeeklyCostHistory } from '../src/lib/acompanhamento/cost-history.js';

test('acumula o custo por semana de segunda a domingo', () => {
  const history = buildWeeklyCostHistory([
    { date: '2026-03-09', amount: 50 },
    { date: '2026-03-02', amount: 100 },
    { date: '2026-03-08', amount: 20 },
    { date: new Date('2026-03-10T00:00:00.000Z'), amount: -10 }
  ], { today: '2026-03-31' });

  assert.deepEqual(history.points, [
    { date: '2026-03-08', weekCost: 120, cumulativeCost: 120 },
    { date: '2026-03-10', weekCost: 40, cumulativeCost: 160 }
  ]);
  assert.equal(history.undatedCost, 0);
});

test('traz datas futuras para hoje e separa lançamentos sem data', () => {
  const history = buildWeeklyCostHistory([
    { date: '2026-05-20', amount: 30 },
    { date: null, amount: 7 }
  ], { today: '2026-03-31' });

  assert.deepEqual(history.points, [{ date: '2026-03-31', weekCost: 30, cumulativeCost: 30 }]);
  assert.equal(history.undatedCost, 7);
});

test('distribui a mão de obra pelas horas de cada dia e fecha com o total do projeto', () => {
  const labor = {
    byProjectId: new Map([['p1', { laborCost: 800 }]]),
    byCollaboratorId: new Map([['c1', {
      allocationTrail: [
        { date: '2026-03-02', normalHours: 6, allocations: [{ projectId: 'p1', weight: 1 }] },
        { date: '2026-03-09', normalHours: 2, allocations: [{ projectId: 'p1', weight: 1 }] }
      ],
      months: [{ month: '2026-03', byProject: { p1: { cost: 800, hours: 8 } } }]
    }]])
  };

  assert.deepEqual(buildLaborCostEntries(labor, 'p1'), [
    { date: '2026-03-02', amount: 600 },
    { date: '2026-03-09', amount: 200 }
  ]);
});
