import assert from 'node:assert/strict';
import test from 'node:test';

import { matchVisit, normalizeVisitName } from '../src/lib/efetivo/allocation-review/visit-matching.js';

const visit = (name, extra = {}) => ({ name, firstDay: '2026-12-01', lastDay: '2026-12-02', dismissedProjectIds: [], ...extra });
const project = (id, extra = {}) => ({
  id, code: id, name: 'Limpeza química de caldeira', clientName: 'Aciaria Modelo S.A.', location: 'Joinville - SC', additionalWorkLocations: [],
  createdAt: new Date('2026-12-15T12:00:00Z'), isActive: true, deletedAt: null, managerOnly: false, ...extra
});
const run = (value, projects) => {
  const { auto, suggestions } = matchVisit(value, projects);
  return [auto?.id || null, suggestions.map(item => item.id)];
};

test('nome sem acento, pontuação nem S.A.', () => {
  assert.equal(normalizeVisitName('  Usinagem São-João S/A. '), 'usinagem sao joao');
  assert.equal(normalizeVisitName('Aciaria Modelo S.A.'), 'aciaria modelo');
});

test('uma única missão nova com todas as palavras vincula sozinha', () => {
  assert.deepEqual(run(visit('Visita técnica Aciaria Modelo Joinville'), [project('5870'), project('5871', { clientName: 'Outra', location: 'Itajaí' })]), ['5870', ['5870']]);
  assert.equal(run(visit('5870'), [project('5870')])[0], '5870');
});

test('duas missões possíveis ou palavra que não bate: só sugere', () => {
  assert.deepEqual(run(visit('Aciaria Modelo'), [project('5870'), project('5871')]), [null, ['5870', '5871']]);
  assert.deepEqual(run(visit('Aciaria Modelo Araquari'), [project('5870')]), [null, ['5870']]);
});

test('cidade ou tipo de serviço sozinhos não identificam a missão', () => {
  assert.deepEqual(run(visit('Joinville'), [project('5870')]), [null, []]);
  assert.deepEqual(run(visit('Joinville'), [project('5870', { clientName: 'Prefeitura de Joinville' })]), [null, []]);
  assert.deepEqual(run(visit('limpeza química'), [project('5870')]), [null, []]);
  assert.deepEqual(run(visit('visita técnica'), [project('5870')]), [null, []]);
});

test('ignora missão anterior à visita, desfeita, inativa, restrita e centro de custo da Sede', () => {
  const name = visit('Aciaria Modelo', { dismissedProjectIds: ['5875'] });
  assert.deepEqual(run(name, [
    project('5000'), project('5871', { createdAt: new Date('2026-11-30T12:00:00Z') }), project('5872', { isActive: false }),
    project('5873', { managerOnly: true }), project('5874', { deletedAt: new Date() }), project('5875')
  ]), [null, []]);
});

test('missão cadastrada mais de 180 dias depois só é sugerida', () => {
  assert.deepEqual(run(visit('Aciaria Modelo'), [project('6000', { createdAt: new Date('2027-07-01T12:00:00Z') })]), [null, ['6000']]);
});
