import assert from 'node:assert/strict';
import test from 'node:test';

import {
  groupJobRoles,
  groupJobRoleVariants,
  isOffshoreJobRole,
  jobRoleBaseKey,
  jobRoleBaseName,
  jobRoleFamilyKey,
  jobRoleFamilyName,
  jobRoleVariantIds
} from '../../shared/job-role-display.js';
import { listPlanningCollaborators } from '../src/lib/efetivo/planning/read-model.js';
import { listWorkforce } from '../src/lib/collaborators/workforce-classification.js';

// Nomes no formato publicado pelo Conecta em 17/11/2026.
const ROLES = [
  { id: 'enc', name: 'Encarregado de Operações', isOperational: true },
  { id: 'enc2', name: 'Encarregado de Operações II', isOperational: true },
  { id: 'enc1-off', name: 'Encarregado de Operações I – Onshore/Offshore', isOperational: true },
  { id: 'enc2-off', name: 'Encarregado de Operações II – Onshore/Offshore', isOperational: true },
  { id: 'esp-sr', name: 'Especialista em Operações Sênior', isOperational: true },
  { id: 'esp-sr2', name: 'Especialista em Operações Senior II', isOperational: true },
  { id: 'esp-sr1-off', name: 'Especialista em Operações Sênior I – Onshore/Offshore', isOperational: true },
  { id: 'esp', name: 'Especialista em Operações', isOperational: true }
];

test('reconhece a marcação Onshore/Offshore com travessão, hífen ou parênteses', () => {
  assert.equal(isOffshoreJobRole('Encarregado de Operações I – Onshore/Offshore'), true);
  assert.equal(isOffshoreJobRole('Encarregado de Operações I - onshore / offshore'), true);
  assert.equal(isOffshoreJobRole('Encarregado de Operações I (Onshore/Offshore)'), true);
  assert.equal(isOffshoreJobRole('Encarregado de Operações I'), false);
  assert.equal(isOffshoreJobRole('Analista Offshore'), false);
  assert.equal(isOffshoreJobRole(null), false);
});

test('a variante Onshore/Offshore é o mesmo cargo do mesmo nível; o nível I equivale ao cargo sem numeral', () => {
  assert.equal(jobRoleBaseName('Encarregado de Operações I – Onshore/Offshore'), 'Encarregado de Operações');
  assert.equal(jobRoleBaseKey('Encarregado de Operações I – Onshore/Offshore'), jobRoleBaseKey('Encarregado de Operações'));
  assert.equal(jobRoleBaseKey('Encarregado de Operações II – Onshore/Offshore'), jobRoleBaseKey('Encarregado de Operações II'));
  assert.notEqual(jobRoleBaseKey('Encarregado de Operações II – Onshore/Offshore'), jobRoleBaseKey('Encarregado de Operações'));
  assert.equal(jobRoleBaseKey('Especialista em Operações Sênior II – Onshore/Offshore'), jobRoleBaseKey('Especialista em Operações Senior II'));
});

test('a família ignora a marcação Onshore/Offshore e o nível', () => {
  assert.equal(jobRoleFamilyName('Especialista em Operações Pleno I – Onshore/Offshore'), 'Especialista em Operações Pleno');
  assert.equal(jobRoleFamilyKey('Especialista em Operações Sênior I – Onshore/Offshore'), jobRoleFamilyKey('Especialista em Operações Sênior'));
  assert.equal(jobRoleFamilyKey('Especialista em Operações Senior II'), jobRoleFamilyKey('Especialista em Operações Sênior'));
  assert.notEqual(jobRoleFamilyKey('Especialista em Operações Sênior I – Onshore/Offshore'), jobRoleFamilyKey('Especialista em Operações'));
});

test('agrupa por família mantendo o primeiro cargo da ordem como representante', () => {
  const groups = groupJobRoles(ROLES);
  const encarregado = groups.find(group => group.name === 'Encarregado de Operações');
  assert.equal(encarregado.id, 'enc');
  assert.deepEqual(encarregado.roleIds, ['enc', 'enc2', 'enc1-off', 'enc2-off']);
  assert.deepEqual(groups.find(group => group.name === 'Especialista em Operações Sênior').roleIds, ['esp-sr', 'esp-sr2', 'esp-sr1-off']);
  assert.deepEqual(groups.find(group => group.name === 'Especialista em Operações').roleIds, ['esp']);
  assert.equal(groups.some(group => /Onshore/.test(group.name)), false);
});

test('filtro por cargo junta só a variante Onshore/Offshore do mesmo nível', () => {
  const options = groupJobRoleVariants(ROLES);
  assert.deepEqual(options.map(option => [option.name, option.roleIds]), [
    ['Encarregado de Operações', ['enc', 'enc1-off']],
    ['Encarregado de Operações II', ['enc2', 'enc2-off']],
    ['Especialista em Operações Sênior', ['esp-sr', 'esp-sr1-off']],
    ['Especialista em Operações Senior II', ['esp-sr2']],
    ['Especialista em Operações', ['esp']]
  ]);
  assert.deepEqual(jobRoleVariantIds(ROLES, 'enc1-off'), ['enc', 'enc1-off']);
  assert.deepEqual(jobRoleVariantIds(ROLES, 'desconhecido'), ['desconhecido']);
});

function planningDatabase(collaborators) {
  return {
    efetivoPlan: { findFirst: async () => ({ id: 'p1' }) },
    collaborator: { findMany: async () => collaborators },
    jobRole: { findMany: async () => ROLES.map(role => ({ ...role, isActive: true })) },
    efetivoMissionPlan: { findMany: async () => [] },
    collaboratorAbsence: { findMany: async () => [] },
    workforceHoliday: { findMany: async () => [] },
    workforceCalendarState: { findUnique: async () => ({ id: 'global', revision: 1 }) },
    efetivoSetting: { findUnique: async () => null },
    efetivoPlannedHire: { findMany: async () => [] }
  };
}

test('lista do Efetivo: por padrão a variante offshore aparece junto; o filtro mostra só os habilitados', async () => {
  const person = (id, jobRoleId) => {
    const role = ROLES.find(item => item.id === jobRoleId);
    return { id, name: id, jobRoleId, jobRole: { id: role.id, name: role.name }, admissionDate: null, terminationDate: null, isActive: true };
  };
  const database = planningDatabase([person('Ana', 'enc'), person('Bia', 'enc1-off'), person('Caio', 'esp')]);
  const byFamily = await listPlanningCollaborators({ date: '2026-12-01', jobRoleId: 'enc' }, { database });
  assert.deepEqual(byFamily.map(item => item.name), ['Ana', 'Bia']);
  const offshore = await listPlanningCollaborators({ date: '2026-12-01', offshoreOnly: true }, { database });
  assert.deepEqual(offshore.map(item => item.name), ['Bia']);
});

test('classificação: filtro de cargo inclui a variante Onshore/Offshore e o filtro offshore restringe', async () => {
  const wheres = [];
  const database = {
    jobRole: { findMany: async () => ROLES },
    $transaction: async callback => callback({
      collaborator: {
        count: async ({ where }) => { wheres.push(where); return 0; },
        findMany: async () => []
      }
    })
  };
  await listWorkforce(database, { jobRoleId: 'enc' });
  assert.deepEqual(wheres.at(-1).AND, [{ jobRoleId: { in: ['enc', 'enc1-off'] } }]);
  await listWorkforce(database, { offshoreOnly: 'true' });
  assert.deepEqual(wheres.at(-1).AND, [{ jobRoleId: { in: ['enc1-off', 'enc2-off', 'esp-sr1-off'] } }]);
});
