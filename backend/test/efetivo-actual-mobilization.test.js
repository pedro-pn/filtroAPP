import assert from 'node:assert/strict';
import test from 'node:test';

import { confirmOfficialMissionMobilization, updateMissionCycle, validateNewCycle } from '../src/lib/efetivo/planning/cycles.js';
import { missionPeriod } from '../src/lib/efetivo/planning/mission-period.js';

function fixture() {
  const mission = {
    id: 'mission', planId: 'plan', projectId: 'project', stage: 'MOBILIZATION',
    mobilizationDate: '2026-10-10', executionEndDate: '2026-10-20', returnDate: null,
    plan: { id: 'plan', kind: 'OFFICIAL', status: 'ACTIVE' }, project: { code: 'P-1' },
    cycles: [{ id: 'default', isDefault: true, mobilizationDate: '2026-10-10', demobilizationDate: null }], allocations: []
  };
  const audits = [];
  const database = {
    efetivoMissionPlan: { findFirst: async () => mission, findUnique: async () => mission },
    efetivoMissionCycle: {
      update: async ({ where, data }) => Object.assign(mission.cycles.find(cycle => cycle.id === where.id), data),
      create: async ({ data }) => { const cycle = { id: 'created', ...data }; mission.cycles.push(cycle); return cycle; }
    },
    efetivoPlan: { findUnique: async () => mission.plan, update: async () => mission.plan },
    efetivoAuditEvent: { create: async ({ data }) => audits.push(data) }
  };
  return { mission, database, audits };
}

test('confirmação usa a data efetiva no ciclo padrão, mantém a previsão e deixa a saída em aberto', async () => {
  const { mission, database, audits } = fixture();
  const cycle = await confirmOfficialMissionMobilization(database, 'project', '2026-10-08', { actorUserId: 'leader' });
  assert.equal(cycle.mobilizationDate.toISOString().slice(0, 10), '2026-10-08');
  assert.equal(cycle.demobilizationDate, null);
  assert.equal(mission.mobilizationDate, '2026-10-10');
  assert.equal(mission.executionEndDate, '2026-10-20');
  assert.deepEqual(missionPeriod(mission), { startDate: '2026-10-08', endDate: '2026-10-20' });
  assert.equal(audits.at(-1).action, 'MISSION_MOBILIZATION_CONFIRM');
});

test('corrigir a mobilização atualiza somente o ciclo padrão, preservando ciclos encerrados de remobilização', async () => {
  const { mission, database } = fixture();
  mission.cycles[0].demobilizationDate = '2026-10-12';
  const remobilization = { id: 'second', mobilizationDate: '2026-10-15', demobilizationDate: '2026-10-18' };
  mission.cycles.push(remobilization);
  await confirmOfficialMissionMobilization(database, 'project', '2026-10-09');
  assert.equal(mission.cycles[0].demobilizationDate.toISOString().slice(0, 10), '2026-10-12');
  assert.deepEqual(mission.cycles[1], remobilization);
  await assert.rejects(confirmOfficialMissionMobilization(database, 'project', '2026-10-16'), /datas gerais da missão/);
  assert.equal(mission.cycles[0].mobilizationDate.toISOString().slice(0, 10), '2026-10-09');
});

test('correção geral mantém o histórico individual mesmo quando as datas diferem', async () => {
  const { mission, database } = fixture();
  mission.allocations.push({ id: 'allocation', collaborator: { name: 'Pessoa' }, cycles: [{ id: 'own', mobilizationDate: '2026-10-10', demobilizationDate: '2026-10-12' }] });
  const before = structuredClone(mission.allocations);
  await confirmOfficialMissionMobilization(database, 'project', '2026-10-11');
  assert.equal(mission.cycles[0].mobilizationDate.toISOString().slice(0, 10), '2026-10-11');
  assert.deepEqual(mission.allocations, before);
});

test('confirmar e corrigir a segunda mobilização altera somente o ciclo atual do projeto', async () => {
  const { mission, database } = fixture();
  mission.project.workflow = { cycleNumber: 2, actualMobilizationDate: null };
  mission.cycles[0].demobilizationDate = '2026-10-12';
  mission.cycles[0].workflowCycleNumber = 1;
  const first = structuredClone(mission.cycles[0]);
  mission.cycles.push({ id: 'remobilization', workflowCycleNumber: 2, isDefault: false,
    mobilizationDate: '2026-11-01', demobilizationDate: null });
  mission.mobilizationDate = '2026-11-01';
  mission.executionEndDate = '2026-11-20';
  await confirmOfficialMissionMobilization(database, 'project', '2026-11-02');
  await confirmOfficialMissionMobilization(database, 'project', '2026-11-03');
  assert.deepEqual(mission.cycles[0], first);
  assert.equal(mission.cycles.length, 2);
  assert.equal(mission.cycles[1].mobilizationDate.toISOString().slice(0, 10), '2026-11-03');
  assert.equal(mission.cycles[1].isDefault, false);
  await assert.rejects(confirmOfficialMissionMobilization(database, 'project', '2026-10-11'), error => error.code === 'OVERLAPPING_MOBILIZATION_CYCLE');
  assert.deepEqual(mission.cycles[0], first);
});

test('edição de ciclo exige que a data padrão seja corrigida pela confirmação do projeto', async () => {
  const { mission, database } = fixture();
  await assert.rejects(updateMissionCycle(mission.id, 'default', { mobilizationDate: '2026-10-09', demobilizationDate: null }, {}, { database }), error => error.code === 'DEFAULT_CYCLE_MOBILIZATION_REQUIRES_CONFIRMATION');
  assert.equal(mission.cycles[0].mobilizationDate, '2026-10-10');
});

test('desmobilização efetiva pode ocorrer depois da previsão; novos ciclos ainda exigem saída registrada', () => {
  const { mission } = fixture();
  mission.stage = 'EXECUTION';
  assert.deepEqual(validateNewCycle([], { mobilizationDate: '2026-10-15', demobilizationDate: '2026-10-25' }, mission, 'Projeto'), { startDate: '2026-10-15', endDate: '2026-10-25' });
  assert.deepEqual(validateNewCycle([], { mobilizationDate: '2026-10-25', demobilizationDate: null }, mission, 'Projeto'), { startDate: '2026-10-25', endDate: '2026-10-25' });
  assert.throws(() => validateNewCycle(mission.cycles, { mobilizationDate: '2026-10-18', demobilizationDate: null }, mission, 'Projeto'), error => error.code === 'OPEN_MOBILIZATION_CYCLE');
});

for (const change of ['planejamento', 'remobilização']) {
  test(`${change} continua validando a equipe quando não se trata somente de registrar a saída efetiva`, async () => {
    const { mission, database } = fixture();
    mission.stage = change === 'planejamento' ? 'STANDBY' : 'EXECUTION';
    mission.allocations = [{ collaboratorId: 'person', jobRoleId: 'old-role', cycles: [] }];
    database.collaborator = { findUnique: async () => ({ id: 'person', name: 'Pessoa', jobRoleId: 'new-role', isActive: true }) };
    database.collaboratorAbsence = { findMany: async () => [] };
    database.efetivoMissionAllocation = { findMany: async () => [] };
    let cycle = mission.cycles[0];
    if (change === 'remobilização') {
      cycle.demobilizationDate = '2026-10-12';
      cycle = { id: 'second', mobilizationDate: '2026-10-15', demobilizationDate: null };
      mission.cycles.push(cycle);
    }
    await assert.rejects(updateMissionCycle(mission.id, cycle.id, {
      mobilizationDate: change === 'remobilização' ? '2026-10-16' : '2026-10-10',
      demobilizationDate: '2026-10-20'
    }, {}, { database }), error => error.conflicts?.some(conflict => conflict.code === 'WRONG_JOB_ROLE'));
    assert.equal(cycle.demobilizationDate, null);
  });
}
