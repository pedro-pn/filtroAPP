import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyObservation, planReconciliations } from '../src/lib/work-sites/observations.js';
import { resolveReconciliation } from '../src/lib/work-sites/service.js';

/*
 * Conciliação entre o local da obra e o local observado (feature 043, US4/FR-021/FR-022).
 * Coordenadas fictícias.
 */

const BASE = { latitude: -20, longitude: -45 };
const at = (km, from = BASE) => ({ latitude: from.latitude + km / 111.32, longitude: from.longitude });
const NOW = new Date('2026-12-10T12:00:00.000Z');

function site(id, overrides = {}) {
  return { id, scope: 'PROJECT', projectId: 'P1', status: 'CONFIRMED', origin: 'BUDGET', precision: 'PRECISE', ...BASE, radiusM: 2000, label: id, ...overrides };
}

function observation(point, extra = {}) {
  return { projectId: 'P1', ...point, spreadM: 1200, punchCount: 12, dayCount: 4, periodStart: '2026-12-01', periodEnd: '2026-12-08', ...extra };
}

test('obra sem local abre NO_SITE', () => {
  assert.deepEqual(classifyObservation(observation(BASE), []), { kind: 'NO_SITE', siteId: null, distanceM: null });
});

test('observado a até 3 km de local preciso não abre nada', () => {
  assert.equal(classifyObservation(observation(at(2.5)), [site('a')]), null);
});

test('local só de cidade com a planta a 6 km do centro vira refinamento, não divergência', () => {
  const region = site('r', { precision: 'REGION', radiusM: 30_000 });
  const result = classifyObservation(observation(at(6)), [region]);
  assert.equal(result.kind, 'REFINE_REGION');
  assert.equal(result.siteId, 'r');
  assert.ok(Math.abs(result.distanceM - 6000) < 50);
});

test('longe de todo local preciso e fora de todo local de região é divergência, contra o mais próximo', () => {
  const result = classifyObservation(observation(at(40)), [site('a'), site('b', at(100)), site('r', { ...at(-200), precision: 'REGION', radiusM: 30_000 })]);
  assert.equal(result.kind, 'FAR_FROM_SITE');
  assert.equal(result.siteId, 'a');
  assert.ok(Math.abs(result.distanceM - 40_000) < 100);
});

test('não reabre perto de conciliação resolvida; aberta próxima recebe a amostra nova; resolve sozinha a que deixou de valer', () => {
  const sites = [site('a')];
  const far = observation(at(40));
  const resolvedNear = { id: 'r1', projectId: 'P1', status: 'RESOLVED', observedLatitude: at(41).latitude, observedLongitude: BASE.longitude };
  assert.deepEqual(planReconciliations({ observations: [far], sites, existing: [resolvedNear] }).create, []);

  const openNear = { id: 'o1', projectId: 'P1', status: 'OPEN', kind: 'FAR_FROM_SITE', observedLatitude: at(39).latitude, observedLongitude: BASE.longitude };
  const plan = planReconciliations({ observations: [far], sites, existing: [openNear] });
  assert.deepEqual(plan.create, []);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].id, 'o1');
  assert.equal(plan.update[0].data.punchCount, 12);

  const fresh = planReconciliations({ observations: [far], sites, existing: [] });
  assert.equal(fresh.create.length, 1);
  assert.equal(fresh.create[0].kind, 'FAR_FROM_SITE');
  assert.equal(fresh.create[0].status, 'OPEN');

  // O responsável cadastrou o local certo pela lista: a conciliação aberta deixa de valer.
  const fixed = planReconciliations({ observations: [far], sites: [...sites, site('novo', at(40))], existing: [openNear] });
  assert.deepEqual(fixed.autoResolve, ['o1']);
});

// --- decisões -----------------------------------------------------------------------

function decisionDb({ reconciliation, sites = [] }) {
  const state = { reconciliation: { ...reconciliation }, sites: sites.map(item => ({ ...item })), events: [], sequence: 0 };
  const db = {
    state,
    workSiteReconciliation: {
      async findUnique({ where }) { return where.id === state.reconciliation.id ? state.reconciliation : null; },
      async update({ data }) { Object.assign(state.reconciliation, data); return state.reconciliation; }
    },
    workSiteLocation: {
      async findUnique({ where }) { return state.sites.find(item => item.id === where.id) || null; },
      async findMany({ where }) { return state.sites.filter(item => item.projectId === where.projectId); },
      async create({ data }) {
        const { events, ...rest } = data;
        const created = { id: `novo-${++state.sequence}`, ...rest };
        state.sites.push(created);
        if (events?.create) state.events.push({ siteId: created.id, ...events.create });
        return created;
      },
      async update({ where, data }) {
        const item = state.sites.find(candidate => candidate.id === where.id);
        const { events, ...rest } = data;
        Object.assign(item, rest);
        if (events?.create) state.events.push({ siteId: item.id, ...events.create });
        return item;
      }
    },
    async $transaction(callback) { return callback(db); }
  };
  return db;
}

const OPEN = {
  id: 'rec-1', projectId: 'P1', kind: 'FAR_FROM_SITE', status: 'OPEN', siteId: 'a',
  observedLatitude: at(40).latitude, observedLongitude: BASE.longitude, observedSpreadM: 1800, punchCount: 12, dayCount: 4, distanceM: 40_000
};

test('usar o observado cria local confirmado com raio pela dispersão e descarta o comparado', async () => {
  const db = decisionDb({ reconciliation: OPEN, sites: [site('a', { status: 'SUGGESTED' })] });
  const result = await resolveReconciliation({ db, id: 'rec-1', input: { decision: 'USE_OBSERVED' }, userId: 'u-rev', now: NOW });
  const created = db.state.sites.find(item => item.origin === 'OBSERVED');
  assert.equal(created.status, 'CONFIRMED');
  assert.equal(created.radiusM, 2700);
  assert.equal(created.latitude, OPEN.observedLatitude);
  assert.equal(db.state.sites.find(item => item.id === 'a').status, 'DISMISSED');
  assert.equal(result.reconciliation.status, 'RESOLVED');
  assert.equal(result.reconciliation.decision, 'USE_OBSERVED');
  assert.equal(result.reconciliation.createdSiteId, created.id);
  assert.equal(result.reconciliation.decidedByUserId, 'u-rev');
  assert.ok(db.state.events.every(item => item.actorUserId === 'u-rev'));
  assert.deepEqual(db.state.events.map(item => item.type).sort(), ['CREATED', 'DISMISSED']);
});

test('raio mínimo de 2 km quando a dispersão é pequena', async () => {
  const db = decisionDb({ reconciliation: { ...OPEN, observedSpreadM: 300 }, sites: [site('a')] });
  await resolveReconciliation({ db, id: 'rec-1', input: { decision: 'USE_OBSERVED' }, userId: 'u', now: NOW });
  assert.equal(db.state.sites.find(item => item.origin === 'OBSERVED').radiusM, 2000);
});

test('manter o existente confirma o comparado; manter os dois cria o observado e confirma o existente', async () => {
  const keep = decisionDb({ reconciliation: OPEN, sites: [site('a', { status: 'SUGGESTED' })] });
  await resolveReconciliation({ db: keep, id: 'rec-1', input: { decision: 'KEEP_EXISTING' }, userId: 'u', now: NOW });
  assert.equal(keep.state.sites.length, 1);
  assert.equal(keep.state.sites[0].status, 'CONFIRMED');

  const both = decisionDb({ reconciliation: OPEN, sites: [site('a', { status: 'SUGGESTED' })] });
  await resolveReconciliation({ db: both, id: 'rec-1', input: { decision: 'KEEP_BOTH' }, userId: 'u', now: NOW });
  assert.equal(both.state.sites.length, 2);
  assert.ok(both.state.sites.every(item => item.status === 'CONFIRMED'));
});

test('ajustar manualmente exige o local e grava o informado; obra sem local não aceita manter o existente', async () => {
  const db = decisionDb({ reconciliation: OPEN, sites: [site('a')] });
  await assert.rejects(resolveReconciliation({ db, id: 'rec-1', input: { decision: 'MANUAL' }, userId: 'u', now: NOW }), { code: 'VALIDATION_ERROR', status: 400 });
  await resolveReconciliation({
    db, id: 'rec-1', userId: 'u', now: NOW,
    input: { decision: 'MANUAL', manual: { coordinates: '-19.5, -45.1', radiusKm: 3, label: 'Portaria da planta' } }
  });
  const manual = db.state.sites.find(item => item.origin === 'MANUAL');
  assert.equal(manual.latitude, -19.5);
  assert.equal(manual.radiusM, 3000);
  assert.equal(db.state.sites.find(item => item.id === 'a').status, 'DISMISSED');

  const noSite = decisionDb({ reconciliation: { ...OPEN, kind: 'NO_SITE', siteId: null }, sites: [] });
  await assert.rejects(resolveReconciliation({ db: noSite, id: 'rec-1', input: { decision: 'KEEP_EXISTING' }, userId: 'u', now: NOW }), { code: 'VALIDATION_ERROR' });
});

test('conciliação já resolvida ou inexistente', async () => {
  const db = decisionDb({ reconciliation: { ...OPEN, status: 'RESOLVED' }, sites: [site('a')] });
  await assert.rejects(resolveReconciliation({ db, id: 'rec-1', input: { decision: 'KEEP_EXISTING' }, userId: 'u', now: NOW }), { code: 'RECONCILIATION_ALREADY_RESOLVED', status: 409 });
  await assert.rejects(resolveReconciliation({ db, id: 'outro', input: { decision: 'KEEP_EXISTING' }, userId: 'u', now: NOW }), { code: 'RECONCILIATION_NOT_FOUND', status: 404 });
});
