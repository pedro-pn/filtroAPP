import assert from 'node:assert/strict';
import test from 'node:test';

import { extendMissionForecastEnd } from '../src/lib/efetivo/planning/mission-planning.js';
import { missionForecastEndInputSchema } from '../src/lib/efetivo/planning/schemas.js';

// Caso do 5815 (dados fictícios): obra em execução com ciclo aberto e retorno previsto já vencido.
function fixture({ planKind = 'OFFICIAL', stage = 'EXECUTION', workflowStage = 'EXECUTION', returnDate = '2026-10-06', cycles } = {}) {
  const plan = { id: 'plan', kind: planKind, status: planKind === 'OFFICIAL' ? 'ACTIVE' : 'DRAFT', revision: 3 };
  const project = { id: 'project', name: 'Projeto em campo', mobilizationDate: new Date('2026-09-15T03:00:00.000Z'), demobilizationDate: returnDate ? new Date(`${returnDate}T00:00:00.000Z`) : null, workflow: { stage: workflowStage } };
  const mission = {
    id: 'mission', planId: plan.id, projectId: project.id, project, plan,
    version: 4, stage, scheduleStatus: 'CONFIRMED',
    mobilizationDate: new Date('2026-09-15T00:00:00.000Z'),
    executionStartDate: new Date('2026-09-16T00:00:00.000Z'),
    executionEndDate: new Date('2026-10-16T00:00:00.000Z'),
    returnDate: returnDate ? new Date(`${returnDate}T00:00:00.000Z`) : null,
    cycles: cycles || [{ id: 'cycle', isDefault: true, mobilizationDate: new Date('2026-09-15T00:00:00.000Z'), demobilizationDate: null }],
    allocations: [], demands: []
  };
  const calls = { missionUpdates: [], projectUpdates: [], workflowUpdates: [], cycleUpdates: 0, audits: [], revisions: 0 };
  const database = {
    efetivoPlan: { findUnique: async () => plan, update: async () => { calls.revisions += 1; return plan; } },
    efetivoMissionPlan: {
      findUnique: async () => mission,
      update: async ({ data }) => {
        calls.missionUpdates.push(data);
        Object.assign(mission, { ...data, version: mission.version + 1 });
        return mission;
      }
    },
    efetivoMissionCycle: { update: async () => { calls.cycleUpdates += 1; } },
    project: { update: async ({ data }) => { calls.projectUpdates.push(data); Object.assign(project, data); } },
    projectWorkflow: { updateMany: async args => { calls.workflowUpdates.push(args); return { count: 1 }; } },
    efetivoAuditEvent: { create: async ({ data }) => { calls.audits.push(data); } }
  };
  return { mission, project, database, calls };
}

test('estende a previsão vencida sem registrar desmobilização nem mexer nos ciclos', async () => {
  const { mission, project, database, calls } = fixture();
  const result = await extendMissionForecastEnd(mission.id, { executionEndDate: '2026-12-31' }, { actorUserId: 'planner', version: 4 }, { database });
  assert.equal(result.executionEndDate.toISOString().slice(0, 10), '2026-12-31');
  // O retorno previsto vencido acompanha a nova previsão e continua espelhado no projeto.
  assert.equal(result.returnDate.toISOString().slice(0, 10), '2026-12-31');
  assert.equal(project.demobilizationDate.toISOString().slice(0, 10), '2026-12-31');
  assert.equal(calls.cycleUpdates, 0);
  assert.equal(mission.cycles[0].demobilizationDate, null);
  // O fim previsto do fluxo só avança.
  assert.deepEqual(calls.workflowUpdates[0].where.OR[1], { plannedExecutionEndDate: { lt: new Date('2026-12-31T00:00:00.000Z') } });
  assert.equal(calls.revisions, 1);
  assert.match(calls.audits[0].summary, /de 06\/10\/2026 para 31\/12\/2026/);
});

test('sem retorno previsto, só o fim da execução avança e o projeto não muda', async () => {
  const { mission, database, calls } = fixture({ returnDate: null });
  await extendMissionForecastEnd(mission.id, { executionEndDate: '2026-11-30' }, { version: 4 }, { database });
  assert.equal(mission.returnDate, null);
  assert.equal(calls.missionUpdates[0].returnDate, undefined);
  assert.equal(calls.projectUpdates.length, 0);
});

test('simulação não altera o projeto nem o fluxo oficial', async () => {
  const { mission, database, calls } = fixture({ planKind: 'SCENARIO' });
  await extendMissionForecastEnd(mission.id, { executionEndDate: '2026-12-31' }, {}, { database });
  assert.equal(calls.projectUpdates.length, 0);
  assert.equal(calls.workflowUpdates.length, 0);
});

test('recusa antecipar a previsão, datas iguais e versão desatualizada', async () => {
  const early = fixture();
  await assert.rejects(
    extendMissionForecastEnd(early.mission.id, { executionEndDate: '2026-10-06' }, { version: 4 }, { database: early.database }),
    error => error.code === 'MISSION_FORECAST_NOT_EXTENDED' && /06\/10\/2026/.test(error.message)
  );
  const stale = fixture();
  await assert.rejects(
    extendMissionForecastEnd(stale.mission.id, { executionEndDate: '2026-12-31' }, { version: 3 }, { database: stale.database }),
    error => error.code === 'MISSION_VERSION_CONFLICT'
  );
  assert.equal(early.calls.missionUpdates.length + stale.calls.missionUpdates.length, 0);
});

test('ciclos do projeto além da previsão contam como término atual', async () => {
  const { mission, database } = fixture({ cycles: [
    { id: 'c1', isDefault: true, mobilizationDate: new Date('2026-09-15T00:00:00.000Z'), demobilizationDate: new Date('2026-10-01T00:00:00.000Z') },
    { id: 'c2', isDefault: false, mobilizationDate: new Date('2026-11-03T00:00:00.000Z'), demobilizationDate: null }
  ] });
  await assert.rejects(
    extendMissionForecastEnd(mission.id, { executionEndDate: '2026-11-01' }, { version: 4 }, { database }),
    error => error.code === 'MISSION_FORECAST_NOT_EXTENDED' && /03\/11\/2026/.test(error.message)
  );
});

test('depois da desmobilização a previsão não é estendida por aqui', async () => {
  for (const options of [{ workflowStage: 'DEMOBILIZATION' }, { stage: 'FINAL_MEASUREMENT', workflowStage: 'FINAL_MEASUREMENT' }]) {
    const { mission, database, calls } = fixture(options);
    await assert.rejects(
      extendMissionForecastEnd(mission.id, { executionEndDate: '2026-12-31' }, { version: 4 }, { database }),
      error => error.code === 'MISSION_FORECAST_STAGE_LOCKED' && error.statusCode === 409
    );
    assert.equal(calls.missionUpdates.length, 0);
  }
});

test('entrada da rota aceita só a nova data', () => {
  assert.deepEqual(missionForecastEndInputSchema.parse({ executionEndDate: '2026-12-31' }), { executionEndDate: '2026-12-31' });
  assert.throws(() => missionForecastEndInputSchema.parse({ executionEndDate: '2026-12-31', returnDate: null }));
  assert.throws(() => missionForecastEndInputSchema.parse({ executionEndDate: '31/12/2026' }));
});
