import assert from 'node:assert/strict';
import test from 'node:test';

import { loadReviewWeekContext } from '../src/lib/efetivo/allocation-review/read-model.js';
import { createAllocationReviewRouter } from '../src/routes/resources/allocation-review.js';

/*
 * Acesso à localização das batidas (feature 043, FR-008/FR-009): só as rotas da conferência
 * pedem a localização, e o read-model só lê as batidas quando pedido. Dados fictícios.
 */

const USERS = {
  reviewer: { id: 'u-rev', accountType: 'INTERNAL', moduleRoles: ['efetivo:allocation-review'] },
  viewer: { id: 'u-view', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer', 'efetivo:manager'] },
  admin: { id: 'u-admin', accountType: 'ADMIN', moduleRoles: [] }
};

function authenticate(req, res, next) {
  const user = USERS[req.headers['x-test-user']];
  if (!user) return res.status(401).json({ error: 'Sessão ausente.' });
  req.auth = { user };
  return next();
}

async function dispatch(router, path, user) {
  const parsedUrl = new URL(path, 'http://local.test');
  const headers = { 'x-test-user': user };
  const request = {
    method: 'GET', url: parsedUrl.pathname, originalUrl: parsedUrl.pathname, headers,
    get: name => headers[String(name).toLowerCase()], query: {}, body: undefined
  };
  return new Promise((resolve, reject) => {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload }); return this; },
      send(payload) { resolve({ status: this.statusCode, body: payload }); return this; },
      end(payload) { resolve({ status: this.statusCode, body: payload }); return this; },
      setHeader() {},
      getHeader() { return undefined; }
    };
    router.handle(request, response, error => (error ? reject(error) : resolve({ status: 404, body: null })));
  });
}

function routerWithSpies() {
  const calls = [];
  const record = name => async input => { calls.push([name, input]); return { ok: name }; };
  const services = {
    getReviewWeek: record('week'), getReviewMonth: record('month'), getReviewPendingCount: record('count'),
    saveReviewDays: record('save'), discardReviewDays: record('discard'), confirmReviewRows: record('confirm'),
    unconfirmReviewRows: record('unconfirm'), closeReviewWeek: record('close'), reopenReviewWeek: record('reopen')
  };
  return { calls, router: createAllocationReviewRouter({ authenticate, services }) };
}

test('semana e mês pedem a localização para o papel da conferência e para ADMIN', async () => {
  for (const user of ['reviewer', 'admin']) {
    const { calls, router } = routerWithSpies();
    assert.equal((await dispatch(router, '/semanas/2026-11-23', user)).status, 200);
    assert.equal((await dispatch(router, '/meses/2026-11', user)).status, 200);
    assert.equal(calls[0][1].includeLocation, true);
    assert.equal(calls[1][1].includeLocation, true);
  }
});

test('usuário do Efetivo sem o papel da conferência recebe 403 e nada é lido', async () => {
  const { calls, router } = routerWithSpies();
  assert.equal((await dispatch(router, '/semanas/2026-11-23', 'viewer')).status, 403);
  assert.equal((await dispatch(router, '/meses/2026-11', 'viewer')).status, 403);
  assert.equal(calls.length, 0);
});

function readModelDeps({ onPunches, onSites }) {
  const database = {
    report: { findMany: async () => [] },
    pontoDayProjectOverride: { findMany: async () => [] },
    collaboratorAbsence: { findMany: async () => [] },
    allocationReviewWeek: { findUnique: async () => null },
    collaborator: { findMany: async () => [{ id: 'c1', name: 'Colaborador Ficticio', isActive: true, jobRole: { isActive: true } }] },
    project: { findMany: async () => [] },
    user: { findUnique: async () => null },
    pontoPunchLocation: { findMany: async args => onPunches(args) },
    workSiteLocation: { findMany: async args => onSites(args) }
  };
  return {
    database,
    getTrails: async () => new Map(),
    loadEffectiveIndex: async () => new Map(),
    loadCalendar: async () => ({ holidays: [], holidayDates: new Set() })
  };
}

test('sem includeLocation o read-model não toca nas batidas nem nos locais', async () => {
  const deps = readModelDeps({
    onPunches: () => { throw new Error('não deveria ler batidas'); },
    onSites: () => { throw new Error('não deveria ler locais'); }
  });
  const context = await loadReviewWeekContext({ weekStart: '2026-11-23' }, deps);
  assert.equal(context.punchLocations, undefined);
});

test('com includeLocation lê as batidas da semana dos colaboradores e os locais ativos', async () => {
  const seen = {};
  const deps = readModelDeps({
    onPunches: args => { seen.punches = args; return [{ collaboratorId: 'c1', workDate: new Date('2026-11-26T00:00:00.000Z'), sequence: 0 }]; },
    onSites: args => { seen.sites = args; return []; }
  });
  const context = await loadReviewWeekContext({ weekStart: '2026-11-23', includeLocation: true }, deps);
  assert.deepEqual(seen.punches.where.collaboratorId, { in: ['c1'] });
  assert.equal(seen.punches.where.workDate.gte.toISOString(), '2026-11-23T00:00:00.000Z');
  assert.equal(seen.punches.where.workDate.lte.toISOString(), '2026-11-29T00:00:00.000Z');
  assert.deepEqual(seen.sites.where, { status: { in: ['SUGGESTED', 'CONFIRMED'] } });
  assert.equal(context.punchLocations.get('c1').get('2026-11-26').length, 1);
  assert.deepEqual(context.workSites, []);
});
