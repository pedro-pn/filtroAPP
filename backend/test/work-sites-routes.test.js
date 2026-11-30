import assert from 'node:assert/strict';
import test from 'node:test';

import { createAllocationReviewRouter } from '../src/routes/resources/allocation-review.js';
import { WorkSiteError } from '../src/lib/work-sites/service.js';

/*
 * Rotas dos locais das obras (feature 043, US3): mesmo router da conferência, mesmo papel
 * exigido (FR-008). Dados fictícios.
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

async function dispatch(router, path, { method = 'GET', user = 'reviewer', body } = {}) {
  const parsedUrl = new URL(path, 'http://local.test');
  const headers = { 'x-test-user': user };
  const request = {
    method, url: `${parsedUrl.pathname}${parsedUrl.search}`, originalUrl: `${parsedUrl.pathname}${parsedUrl.search}`, headers,
    get: name => headers[String(name).toLowerCase()], query: Object.fromEntries(parsedUrl.searchParams), body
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

function routerWith(overrides = {}) {
  const calls = [];
  const record = name => async input => { calls.push([name, input]); return { ok: name }; };
  const services = {
    getReviewWeek: record('week'), getReviewMonth: record('month'), getReviewPendingCount: record('count'),
    saveReviewDays: record('save'), discardReviewDays: record('discard'), confirmReviewRows: record('confirm'),
    unconfirmReviewRows: record('unconfirm'), closeReviewWeek: record('close'), reopenReviewWeek: record('reopen'),
    listWorkSites: record('list'), createWorkSite: record('create'), updateWorkSite: record('update'),
    prepareWorkSites: record('prepare'), resolveReconciliation: record('resolve'),
    ...overrides
  };
  return { calls, router: createAllocationReviewRouter({ authenticate, services }) };
}

test('usuário sem o papel da conferência não lista nem altera locais', async () => {
  const { calls, router } = routerWith();
  for (const [method, path] of [['GET', '/locais'], ['POST', '/locais'], ['PATCH', '/locais/s1'], ['POST', '/locais/preparar'], ['POST', '/locais/conciliacoes/r1/resolver']]) {
    assert.equal((await dispatch(router, path, { method, user: 'viewer', body: {} })).status, 403, `${method} ${path}`);
  }
  assert.equal(calls.length, 0);
});

test('lista com filtros, cria, ajusta e prepara passando o autor', async () => {
  const { calls, router } = routerWith();
  assert.equal((await dispatch(router, '/locais?status=ALL&pendentes=true&busca=obra')).status, 200);
  assert.deepEqual(calls[0], ['list', { status: 'ALL', pendingOnly: true, search: 'obra' }]);
  const created = await dispatch(router, '/locais', { method: 'POST', body: { scope: 'SEDE', coordinates: '-20,-45', radiusKm: 1, label: 'Sede' } });
  assert.equal(created.status, 201);
  assert.equal(calls[1][1].userId, 'u-rev');
  assert.deepEqual(calls[1][1].input, { scope: 'SEDE', coordinates: '-20,-45', radiusKm: 1, label: 'Sede' });
  assert.equal((await dispatch(router, '/locais/s1', { method: 'PATCH', body: { action: 'CONFIRM' }, user: 'admin' })).status, 200);
  assert.deepEqual(calls[2], ['update', { id: 's1', input: { action: 'CONFIRM' }, userId: 'u-admin' }]);
  assert.equal((await dispatch(router, '/locais/preparar', { method: 'POST' })).status, 200);
  assert.equal(calls[3][0], 'prepare');
});

test('filtro de situação inválido é recusado com 400', async () => {
  const { calls, router } = routerWith();
  const response = await dispatch(router, '/locais?status=QUALQUER');
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test('erros do serviço viram resposta com código e campos', async () => {
  const { router } = routerWith({
    createWorkSite: async () => { throw new WorkSiteError(400, 'INVALID_COORDINATES', 'Coordenada inválida.', { coordinates: 'Use latitude, longitude.' }); },
    updateWorkSite: async () => { throw new WorkSiteError(409, 'WORK_SITE_STATE_CONFLICT', 'Mudou.'); }
  });
  const created = await dispatch(router, '/locais', { method: 'POST', body: { coordinates: 'x' } });
  assert.equal(created.status, 400);
  assert.deepEqual(created.body, { error: 'Coordenada inválida.', code: 'INVALID_COORDINATES', fields: { coordinates: 'Use latitude, longitude.' } });
  const updated = await dispatch(router, '/locais/s1', { method: 'PATCH', body: { action: 'CONFIRM' } });
  assert.equal(updated.status, 409);
  assert.equal(updated.body.code, 'WORK_SITE_STATE_CONFLICT');
});

test('resolver conciliação passa o id, a decisão e o autor', async () => {
  const { calls, router } = routerWith();
  const response = await dispatch(router, '/locais/conciliacoes/r1/resolver', { method: 'POST', body: { decision: 'USE_OBSERVED' } });
  assert.equal(response.status, 200);
  assert.deepEqual(calls[0], ['resolve', { id: 'r1', input: { decision: 'USE_OBSERVED' }, userId: 'u-rev' }]);
});
