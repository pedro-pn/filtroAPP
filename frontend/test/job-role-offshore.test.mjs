import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { groupJobRoles, isOffshoreJobRole, jobRoleFilterOptions } from '../src/utils/jobRoleDisplay.ts';

const read = file => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

const ROLES = [
  { id: 'enc', name: 'Encarregado de Operações', isOperational: true },
  { id: 'enc2', name: 'Encarregado de Operações II', isOperational: true },
  { id: 'enc1-off', name: 'Encarregado de Operações I – Onshore/Offshore', isOperational: true },
  { id: 'pleno4-off', name: 'Especialista em Operações Pleno IV – Onshore/Offshore', isOperational: true },
  { id: 'pleno', name: 'Especialista em Operações Pleno', isOperational: true }
];

test('cargos Onshore/Offshore entram na família e no filtro do cargo equivalente', () => {
  assert.deepEqual(groupJobRoles(ROLES).map(group => [group.name, group.familyRoleIds]), [
    ['Encarregado de Operações', ['enc', 'enc2', 'enc1-off']],
    ['Especialista em Operações Pleno', ['pleno4-off', 'pleno']]
  ]);
  assert.deepEqual(jobRoleFilterOptions(ROLES).map(option => [option.name, option.roleIds]), [
    ['Encarregado de Operações', ['enc', 'enc1-off']],
    ['Encarregado de Operações II', ['enc2']],
    ['Especialista em Operações Pleno IV', ['pleno4-off']],
    ['Especialista em Operações Pleno', ['pleno']]
  ]);
  assert.equal(isOffshoreJobRole('Encarregado de Operações I – Onshore/Offshore'), true);
  assert.equal(isOffshoreJobRole('Encarregado de Operações'), false);
});

test('seleção de equipe agrupa o filtro de cargo e oferece o filtro de habilitados offshore', () => {
  const selector = read('pages/efetivo/components/MissionTeamSelector.tsx');
  assert.match(selector, /jobRoleFilterOptions\(roles\.filter/);
  assert.match(selector, /label="Somente habilitados offshore"/);
  assert.match(selector, /!offshoreOnly \|\| isOffshoreJobRole\(person\.role\)/);
  // Disponíveis e inativos usam o mesmo critério de cargo.
  assert.equal((selector.match(/matchesRole\(/g) || []).length, 2);
  assert.doesNotMatch(selector, /jobRoleId === roleFilter/);
});

test('lista do Efetivo e classificação enviam o filtro offshore ao backend', () => {
  const board = read('pages/efetivo/components/CollaboratorsBoard.tsx');
  assert.match(board, /offshoreOnly: offshoreOnly \|\| undefined/);
  assert.match(board, /label="Somente habilitados offshore"/);
  const admin = read('pages/admin/AdminWorkforcePage.tsx');
  assert.match(admin, /offshoreOnly: offshoreOnly \? 'true' : undefined/);
  assert.match(admin, /jobRoleFilterOptions\(roles\.data \|\| \[\]\)/);
});
