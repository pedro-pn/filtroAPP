import assert from 'node:assert/strict';
import test from 'node:test';

import { purgePunchLocations } from '../src/lib/pontomais/punch-locations.js';

/*
 * Expurgo de 90 dias da localização das batidas (feature 043, FR-007). Dados fictícios.
 * Em 2027-03-10 a retenção começa em 2026-12-11: o que for anterior perde coordenadas e
 * endereços e guarda só o resumo derivado.
 */

const NOW = new Date('2027-03-10T12:00:00.000Z');
const SAO_PAULO = { latitude: -23.55052, longitude: -46.63331 };

function row(id, workDate, extra = {}) {
  return {
    id, externalEmployeeId: 'ext-1', collaboratorId: 'collab-1', workDate: new Date(`${workDate}T00:00:00.000Z`), sequence: 0,
    punchTime: '07:00', punchType: '1ª Entrada', source: 'APP', sourceLabel: 'app',
    latitude: SAO_PAULO.latitude, longitude: SAO_PAULO.longitude,
    originalLatitude: SAO_PAULO.latitude, originalLongitude: SAO_PAULO.longitude,
    accuracyM: 20, noFix: false, detectedAddress: 'Praça Fictícia, 1 - Centro, São Paulo - SP', declaredAddress: 'texto digitado',
    city: 'São Paulo - SP', purgedAt: null, retainedSummary: null,
    ...extra
  };
}

function fakeDb(rows, holds = []) {
  const updates = [];
  const db = {
    rows,
    updates,
    dataRetentionHold: {
      async findMany({ where }) {
        return holds.filter(hold => hold.kind === where.kind).map(hold => ({ targetId: hold.targetId }));
      }
    },
    pontoPunchLocation: {
      async findMany({ where, take }) {
        const held = where.OR?.[1]?.collaboratorId?.notIn || [];
        return rows
          .filter(item => item.purgedAt === null && item.workDate < where.workDate.lt)
          .filter(item => item.collaboratorId === null || !held.includes(item.collaboratorId))
          .slice(0, take);
      },
      async update({ where, data }) {
        const item = rows.find(candidate => candidate.id === where.id);
        Object.assign(item, data);
        updates.push(where.id);
        return item;
      }
    },
    async $transaction(callback) { return callback(db); }
  };
  return db;
}

const SITES = [
  { id: 'site-a', scope: 'PROJECT', projectId: 'project-a', status: 'CONFIRMED', precision: 'PRECISE', ...SAO_PAULO, radiusM: 2000 },
  { id: 'site-far', scope: 'PROJECT', projectId: 'project-far', status: 'CONFIRMED', precision: 'PRECISE', latitude: -22.9, longitude: -43.17, radiusM: 2000 }
];

test('batida antiga perde coordenadas e endereços e guarda cidade e resumo derivado', async () => {
  const db = fakeDb([row('old', '2026-12-10'), row('recent', '2026-12-11')]);
  const result = await purgePunchLocations(db, { now: NOW, sites: SITES });
  assert.equal(result.purged, 1);
  const old = db.rows.find(item => item.id === 'old');
  for (const field of ['latitude', 'longitude', 'originalLatitude', 'originalLongitude', 'accuracyM', 'detectedAddress', 'declaredAddress']) {
    assert.equal(old[field], null, field);
  }
  assert.equal(old.city, 'São Paulo - SP');
  assert.ok(old.purgedAt instanceof Date);
  assert.deepEqual(old.retainedSummary, {
    insideSiteIds: ['site-a'], insideProjectIds: ['project-a'], insideSede: false,
    nearestSiteId: 'site-a', nearestProjectId: 'project-a', nearestIsSede: false, nearestDistanceM: 0
  });
  const recent = db.rows.find(item => item.id === 'recent');
  assert.equal(recent.latitude, SAO_PAULO.latitude);
  assert.equal(recent.purgedAt, null);
});

test('sem locais e sem coordenada, o resumo fica vazio mas a batida é expurgada', async () => {
  const db = fakeDb([row('no-fix', '2026-11-30', { latitude: null, longitude: null, noFix: true })]);
  await purgePunchLocations(db, { now: NOW, sites: [] });
  assert.deepEqual(db.rows[0].retainedSummary, {
    insideSiteIds: [], insideProjectIds: [], insideSede: false,
    nearestSiteId: null, nearestProjectId: null, nearestIsSede: false, nearestDistanceM: null
  });
  assert.equal(db.rows[0].declaredAddress, null);
});

test('colaborador sob exceção de retenção não é expurgado; batida sem vínculo é', async () => {
  const db = fakeDb([
    row('held', '2026-12-01', { collaboratorId: 'collab-held' }),
    row('unlinked', '2026-12-01', { collaboratorId: null })
  ], [{ kind: 'COLLABORATOR', targetId: 'collab-held' }]);
  const result = await purgePunchLocations(db, { now: NOW, sites: SITES });
  assert.equal(result.purged, 1);
  assert.equal(db.rows.find(item => item.id === 'held').latitude, SAO_PAULO.latitude);
  assert.equal(db.rows.find(item => item.id === 'unlinked').latitude, null);
});

test('rodar de novo não altera linhas já expurgadas e percorre lotes', async () => {
  const rows = Array.from({ length: 7 }, (_, index) => row(`r${index}`, '2026-12-01', { sequence: index }));
  const db = fakeDb(rows);
  const first = await purgePunchLocations(db, { now: NOW, sites: SITES, batchSize: 3 });
  assert.equal(first.purged, 7);
  const updatesAfterFirst = db.updates.length;
  const second = await purgePunchLocations(db, { now: NOW, sites: SITES, batchSize: 3 });
  assert.equal(second.purged, 0);
  assert.equal(db.updates.length, updatesAfterFirst);
});
