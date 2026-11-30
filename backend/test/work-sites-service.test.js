import assert from 'node:assert/strict';
import test from 'node:test';

import { createManualSite, listWorkSites, updateSite, WorkSiteError } from '../src/lib/work-sites/service.js';

/*
 * Serviço dos locais das obras (feature 043, US3/FR-017). Coordenadas fictícias.
 */

const NOW = new Date('2026-12-01T12:00:00.000Z');

function fakeDb({ sites = [], projects = [{ id: 'p1', code: '9901', name: 'Obra Fictícia', clientName: 'Cliente', isActive: true, offshore: false }] } = {}) {
  const state = { sites: sites.map(site => ({ ...site })), events: [], sequence: 0 };
  const db = {
    state,
    project: {
      async findUnique({ where }) { return projects.find(item => item.id === where.id) || null; },
      async findMany() { return projects; }
    },
    workSiteLocation: {
      async findUnique({ where }) { return state.sites.find(item => item.id === where.id) || null; },
      async findMany() { return state.sites; },
      async create({ data }) {
        const { events, ...rest } = data;
        const site = { id: `site-${++state.sequence}`, createdAt: NOW, updatedAt: NOW, ...rest };
        state.sites.push(site);
        if (events?.create) state.events.push({ siteId: site.id, ...events.create });
        return site;
      },
      async update({ where, data }) {
        const site = state.sites.find(item => item.id === where.id);
        const { events, ...rest } = data;
        Object.assign(site, rest);
        if (events?.create) state.events.push({ siteId: site.id, ...events.create });
        return site;
      }
    },
    workSiteObservation: { async findMany() { return []; } },
    workSiteReconciliation: { async findMany() { return []; } },
    user: { async findMany() { return [{ id: 'u-rev', name: 'Responsável Fictício' }]; } },
    pontoSyncState: { async findUnique() { return { workSitesPreparedAt: NOW, workSitesPreparationWarnings: { warnings: [{ projectId: null, message: 'aviso' }], failedLookups: {} } }; } },
    async $transaction(callback) { return callback(db); }
  };
  return db;
}

const suggested = { id: 's1', scope: 'PROJECT', projectId: 'p1', origin: 'BUDGET', status: 'SUGGESTED', precision: 'PRECISE', latitude: -20, longitude: -45, radiusM: 2000, label: 'Orçamento: Obra', referenceAddress: 'Endereço fictício', geocodeConfidence: 'exata', sourceKey: 'budget:1:1:d', sourceDetail: null, decidedByUserId: null, decidedAt: null };

test('cria local manual confirmado a partir de link de mapa, com evento e autor', async () => {
  const db = fakeDb();
  const site = await createManualSite({
    db, userId: 'u-rev', now: NOW,
    input: { scope: 'PROJECT', projectId: 'p1', coordinates: 'https://maps.google.com/?q=-20.5,-45.25', radiusKm: 1.5, label: 'Portaria da planta' }
  });
  assert.equal(site.origin, 'MANUAL');
  assert.equal(site.status, 'CONFIRMED');
  assert.equal(site.latitude, -20.5);
  assert.equal(site.radiusM, 1500);
  assert.equal(site.decidedByUserId, 'u-rev');
  assert.equal(db.state.events[0].type, 'CREATED');
  assert.equal(db.state.events[0].actorUserId, 'u-rev');
});

test('valida coordenada, raio e escopo', async () => {
  const db = fakeDb();
  const base = { scope: 'PROJECT', projectId: 'p1', coordinates: '-20, -45', radiusKm: 2, label: 'Local' };
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, coordinates: 'Rua Tal, 10' } }),
    error => error instanceof WorkSiteError && error.code === 'INVALID_COORDINATES' && error.status === 400 && Boolean(error.fields.coordinates));
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, radiusKm: 0.1 } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, radiusKm: 51 } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, label: '' } }), error => error.code === 'VALIDATION_ERROR' && Boolean(error.fields.label));
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, scope: 'SEDE' } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, projectId: undefined } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(createManualSite({ db, userId: 'u', input: { ...base, projectId: 'p-x' } }), { code: 'PROJECT_NOT_FOUND', status: 404 });
  const sede = await createManualSite({ db, userId: 'u', input: { ...base, scope: 'SEDE', projectId: undefined } });
  assert.equal(sede.projectId, null);
});

test('confirmar, ajustar, remover e restaurar seguem as transições e registram eventos', async () => {
  const db = fakeDb({ sites: [suggested] });
  const confirmed = await updateSite({ db, id: 's1', userId: 'u-rev', now: NOW, input: { action: 'CONFIRM' } });
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.equal(confirmed.decidedByUserId, 'u-rev');
  await assert.rejects(updateSite({ db, id: 's1', userId: 'u-rev', input: { action: 'CONFIRM' } }), { code: 'WORK_SITE_STATE_CONFLICT', status: 409 });

  const adjusted = await updateSite({ db, id: 's1', userId: 'u-rev', now: NOW, input: { action: 'UPDATE', coordinates: '-21, -46', radiusKm: 3, note: 'Portaria correta' } });
  assert.equal(adjusted.latitude, -21);
  assert.equal(adjusted.radiusM, 3000);
  assert.equal(adjusted.precision, 'PRECISE');
  const updateEvent = db.state.events.find(item => item.type === 'UPDATED');
  assert.equal(updateEvent.before.latitude, -20);
  assert.equal(updateEvent.after.latitude, -21);
  assert.equal(updateEvent.note, 'Portaria correta');

  const dismissed = await updateSite({ db, id: 's1', userId: 'u-rev', input: { action: 'DISMISS' } });
  assert.equal(dismissed.status, 'DISMISSED');
  await assert.rejects(updateSite({ db, id: 's1', userId: 'u-rev', input: { action: 'UPDATE', radiusKm: 2 } }), { code: 'WORK_SITE_STATE_CONFLICT' });
  const restored = await updateSite({ db, id: 's1', userId: 'u-rev', input: { action: 'RESTORE' } });
  assert.equal(restored.status, 'SUGGESTED');
  assert.deepEqual(db.state.events.map(item => item.type), ['CONFIRMED', 'UPDATED', 'DISMISSED', 'RESTORED']);
  assert.ok(db.state.events.every(item => item.actorUserId === 'u-rev'));
});

test('ajuste sem campos, ação desconhecida e local inexistente são recusados', async () => {
  const db = fakeDb({ sites: [suggested] });
  await assert.rejects(updateSite({ db, id: 's1', userId: 'u', input: { action: 'UPDATE' } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(updateSite({ db, id: 's1', userId: 'u', input: { action: 'APAGAR' } }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(updateSite({ db, id: 'nao-existe', userId: 'u', input: { action: 'CONFIRM' } }), { code: 'WORK_SITE_NOT_FOUND', status: 404 });
});

test('lista a Sede, os projetos com locais e os contadores', async () => {
  const db = fakeDb({
    sites: [
      suggested,
      { ...suggested, id: 's2', status: 'DISMISSED', sourceKey: 'x' },
      { ...suggested, id: 'sede', scope: 'SEDE', projectId: null, status: 'CONFIRMED', decidedByUserId: 'u-rev', decidedAt: NOW }
    ],
    projects: [
      { id: 'p1', code: '9901', name: 'Obra Fictícia', clientName: 'Cliente', isActive: true, offshore: false },
      { id: 'p2', code: '9902', name: 'Sem Local', clientName: 'Cliente', isActive: true, offshore: false }
    ]
  });
  const result = await listWorkSites({ db });
  assert.equal(result.sede.length, 1);
  assert.equal(result.sede[0].decidedBy.name, 'Responsável Fictício');
  assert.deepEqual(result.projects.map(item => item.project.id), ['p1', 'p2']);
  assert.deepEqual(result.projects[0].sites.map(item => item.id), ['s1']);
  assert.deepEqual(result.counts, { suggested: 1, confirmed: 1, reconciliationsOpen: 0, projectsWithoutSite: 1 });
  assert.equal(result.lastPreparedAt, NOW.toISOString());
  assert.deepEqual(result.preparationWarnings, [{ projectId: null, message: 'aviso' }]);

  const all = await listWorkSites({ db, status: 'ALL' });
  assert.deepEqual(all.projects[0].sites.map(item => item.id).sort(), ['s1', 's2']);
  const filtered = await listWorkSites({ db, search: 'sem local' });
  assert.deepEqual(filtered.projects.map(item => item.project.id), ['p2']);
});
