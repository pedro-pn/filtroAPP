import assert from 'node:assert/strict';
import test from 'node:test';

import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname, server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
const { canExtendMissionForecast, defaultNewAllocationPeriod, missionForecastEnd, missionAllocationPeriods } = await server.ssrLoadModule('/src/utils/missionAllocationPeriod.ts');
await server.close();

test('períodos da remobilização preservam a presença anterior e não atribuem a primeira ida aos novos integrantes', () => {
  const mission = { mobilizationDate: '2026-12-10', executionEndDate: '2026-12-20', returnDate: null, cycles: [
    { id: 'first', workflowCycleNumber: 1, mobilizationDate: '2026-10-01', demobilizationDate: '2026-10-10' },
    { id: 'second', workflowCycleNumber: 2, mobilizationDate: '2026-12-10', demobilizationDate: null }
  ] };
  const existing = { cycles: [{ id: 'own', workflowCycleNumber: 1, mobilizationDate: '2026-10-02', demobilizationDate: '2026-10-09' }] };
  assert.deepEqual(missionAllocationPeriods(existing, mission).map(period => period.startDate), ['2026-10-02', '2026-12-10']);
  assert.deepEqual(missionAllocationPeriods({ cycles: [], inheritedFromCycleNumber: 2 }, mission).map(period => period.startDate), ['2026-12-10']);
  existing.cycles.push({ id: 'own-second', workflowCycleNumber: 2, mobilizationDate: '2026-12-12', demobilizationDate: '2026-12-18' });
  assert.deepEqual(missionAllocationPeriods(existing, mission).map(period => period.startDate), ['2026-10-02', '2026-12-12']);
});

test('nova pessoa na execução começa na data da entrada, mesmo com a previsão de término vencida', () => {
  const mission = { stage: 'EXECUTION', mobilizationDate: '2026-09-01', executionEndDate: '2026-09-29', returnDate: '2026-09-30' };
  assert.deepEqual(defaultNewAllocationPeriod(mission, true, '2026-09-15'), {
    mobilizationDate: '2026-09-15', demobilizationDate: ''
  });
  assert.deepEqual(defaultNewAllocationPeriod(mission, true, '2026-08-20').mobilizationDate, '2026-09-01');
  // Antes a entrada era presa ao término previsto (30/09) e escondia quem foi admitido depois.
  assert.deepEqual(defaultNewAllocationPeriod(mission, true, '2026-12-01').mobilizationDate, '2026-12-01');
});

test('término usado na validação considera ciclos do projeto além da previsão', () => {
  const base = { executionEndDate: '2026-10-16', returnDate: '2026-10-06' };
  assert.equal(missionForecastEnd({ ...base, cycles: [{ isDefault: true, mobilizationDate: '2026-09-15', demobilizationDate: null }] }), '2026-10-06');
  assert.equal(missionForecastEnd({ ...base, cycles: [
    { isDefault: true, mobilizationDate: '2026-09-15', demobilizationDate: '2026-10-01' },
    { isDefault: false, mobilizationDate: '2026-11-03', demobilizationDate: null }
  ] }), '2026-11-03');
  assert.equal(missionForecastEnd({ executionEndDate: '2026-10-16', returnDate: null, cycles: [] }), '2026-10-16');
});

test('previsão só pode ser estendida antes da desmobilização do projeto', () => {
  assert.equal(canExtendMissionForecast({ stage: 'EXECUTION', project: { workflow: { stage: 'EXECUTION' } } }), true);
  assert.equal(canExtendMissionForecast({ stage: 'EXECUTION', project: { workflow: { stage: 'DEMOBILIZATION' } } }), false);
  assert.equal(canExtendMissionForecast({ stage: 'FINAL_MEASUREMENT', project: {} }), false);
});

test('equipe inicial conserva o período completo da missão', () => {
  const mission = { stage: 'MOBILIZATION', mobilizationDate: '2026-09-01', executionEndDate: '2026-09-29', returnDate: '2026-09-30' };
  assert.deepEqual(defaultNewAllocationPeriod(mission, false, '2026-09-15'), {
    mobilizationDate: '2026-09-01', demobilizationDate: '2026-09-30'
  });
});
