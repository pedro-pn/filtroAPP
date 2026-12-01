import assert from 'node:assert/strict';
import test from 'node:test';

import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname, server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
const { canExtendMissionForecast, defaultNewAllocationPeriod, missionForecastEnd } = await server.ssrLoadModule('/src/utils/missionAllocationPeriod.ts');
await server.close();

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
