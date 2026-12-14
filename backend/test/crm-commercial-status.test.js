import assert from 'node:assert/strict';
import test from 'node:test';

import {
  acknowledgeProjectCrmCommercialStatus,
  crmCommercialStatusAlert,
  publicCrmCommercialStatus,
  upsertCrmCommercialStatus,
  validateCrmCommercialStatus
} from '../src/lib/projects/crm-commercial-status.js';
import { validatePlaygroundRequest } from '../src/lib/api-credentials/playground.js';
import { publicNotification } from '../src/lib/notifications/center.js';
import { createOperationalRouter } from '../src/routes/integrations/v1/operational.js';

// Dados fictícios: nenhum identificador real do CRM.
const lost = {
  status: 'LOST', reason: 'Cliente desistiu da contratação', changedAt: '2026-12-10T12:00:00.000Z',
  dealId: 'crm-deal-1', missionId: 'crm-mission-1', missionNumber: '09001',
  externalUrl: 'https://crm.exemplo.com/oportunidades/1', sourceVersion: '2', sourceUpdatedAt: '2026-12-10T12:05:00.000Z'
};

function databaseDouble({ project = { id: 'p1' } } = {}) {
  let stored = null;
  const notifications = new Map();
  const database = {
    project: { findFirst: async () => project },
    projectCrmCommercialStatus: {
      findUnique: async () => stored,
      upsert: async ({ create, update }) => { stored = stored ? { ...stored, ...update, updatedAt: new Date() } : { ...create, updatedAt: new Date() }; },
      update: async ({ data }) => { stored = { ...stored, ...data }; },
      updateMany: async ({ where, data }) => {
        if (!stored || stored.status !== where.status || stored.status === 'WON') return { count: 0 };
        stored = { ...stored, ...data };
        return { count: 1 };
      }
    },
    user: { findUnique: async () => ({ name: 'Gestora fictícia' }) },
    notificationEvent: {
      upsert: async ({ where, create }) => { if (!notifications.has(where.dedupeKey)) notifications.set(where.dedupeKey, create); }
    },
    $transaction: async callback => callback(database),
    get state() { return { stored, notifications: [...notifications.values()] }; }
  };
  return database;
}

test('situação comercial: corpo estrito, versão inteira e HTTPS', () => {
  assert.equal(validateCrmCommercialStatus(lost).status, 'LOST');
  assert.equal(validateCrmCommercialStatus({ ...lost, reason: '  ', missionId: undefined }).reason, null);
  assert.throws(() => validateCrmCommercialStatus({ ...lost, status: 'ARCHIVED' }));
  assert.throws(() => validateCrmCommercialStatus({ ...lost, sourceVersion: 'v2' }));
  assert.throws(() => validateCrmCommercialStatus({ ...lost, externalUrl: 'http://crm.exemplo.com/1' }));
  assert.throws(() => validateCrmCommercialStatus({ ...lost, archive: true }));
  assert.equal(validatePlaygroundRequest({ operationId: 'efetivo.projects.commercialStatus.post', pathParams: { id: 'p1' }, body: lost }).operationId,
    'efetivo.projects.commercialStatus.post');
});

test('rota exige o escopo de fatos comerciais do CRM', () => {
  const route = createOperationalRouter().stack.find(layer => layer.route?.path === '/efetivo/projetos/:id/situacao-comercial')?.route;
  assert.equal(route?.methods.post, true);
  let allowed = false;
  route.stack[0].handle({ apiAuth: { scopeCodes: new Set(['efetivo.projetos.fatos-comerciais.write']) }, query: {} }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
  const res = { status(code) { this.statusCode = code; return this; }, setHeader() {}, json(body) { this.body = body; } };
  route.stack[0].handle({ apiAuth: { scopeCodes: new Set(['efetivo.projetos.status.read']) }, query: {}, requestId: 'r1' }, res, () => assert.fail('leitura não autoriza'));
  assert.equal(res.statusCode, 403);
});

test('perda cria aviso e notificação; reenvio não duplica; versão antiga é ignorada', async () => {
  const database = databaseDouble();
  assert.equal((await upsertCrmCommercialStatus(database, 'p1', lost)).outcome, 'CREATED');
  assert.equal(database.state.stored.status, 'LOST');
  assert.equal(database.state.notifications.length, 1);
  assert.equal(database.state.notifications[0].kind, 'PROJECT_CRM_COMMERCIAL_STATUS');

  assert.equal((await upsertCrmCommercialStatus(database, 'p1', lost)).outcome, 'REPLAYED');
  assert.equal(database.state.notifications.length, 1);
  await assert.rejects(() => upsertCrmCommercialStatus(database, 'p1', { ...lost, reason: 'Outro motivo' }),
    error => error.statusCode === 409 && error.code === 'SOURCE_VERSION_CONFLICT');

  const older = await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'WON', sourceVersion: '1' });
  assert.equal(older.outcome, 'IGNORED_OLDER');
  assert.equal(older.commercialStatus, 'LOST');
  assert.equal(database.state.stored.status, 'LOST');
});

test('versões comparadas como inteiros, não como texto', async () => {
  const database = databaseDouble();
  await upsertCrmCommercialStatus(database, 'p1', { ...lost, sourceVersion: '9' });
  assert.equal((await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'WON', sourceVersion: '10' })).outcome, 'UPDATED');
  assert.equal(database.state.stored.status, 'WON');
});

test('ciência some quando a venda volta a valer e a nova perda avisa de novo', async () => {
  const database = databaseDouble();
  await upsertCrmCommercialStatus(database, 'p1', lost);
  assert.deepEqual(crmCommercialStatusAlert(database.state.stored), { code: 'CRM_COMERCIAL', level: 'danger', label: 'Perdido no Prisma' });

  await acknowledgeProjectCrmCommercialStatus('p1', { userId: 'u1', status: 'LOST' }, database);
  assert.equal(crmCommercialStatusAlert(database.state.stored), null);
  const shown = publicCrmCommercialStatus(database.state.stored, 'Gestora fictícia');
  assert.equal(shown.pendingReview, false);
  assert.equal(shown.acknowledged.by, 'Gestora fictícia');

  // Mesma situação com motivo corrigido: a ciência continua valendo.
  await upsertCrmCommercialStatus(database, 'p1', { ...lost, reason: 'Motivo corrigido', sourceVersion: '3' });
  assert.equal(crmCommercialStatusAlert(database.state.stored), null);
  assert.equal(database.state.notifications.length, 1);

  await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'WON', reason: null, sourceVersion: '4' });
  assert.equal(database.state.stored.acknowledgedStatus, null);
  assert.equal(crmCommercialStatusAlert(database.state.stored), null);

  await upsertCrmCommercialStatus(database, 'p1', { ...lost, sourceVersion: '5' });
  assert.equal(crmCommercialStatusAlert(database.state.stored)?.label, 'Perdido no Prisma');
  assert.equal(database.state.notifications.length, 2);
});

test('adiamento avisa em amarelo', async () => {
  const database = databaseDouble();
  await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'POSTPONED' });
  assert.deepEqual(crmCommercialStatusAlert(database.state.stored), { code: 'CRM_COMERCIAL', level: 'warn', label: 'Venda adiada no Prisma' });
});

test('reabertura avisa em amarelo e muda a ciência dada à perda', async () => {
  const database = databaseDouble();
  await upsertCrmCommercialStatus(database, 'p1', lost);
  await acknowledgeProjectCrmCommercialStatus('p1', { userId: 'u1', status: 'LOST' }, database);
  await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'REOPENED', sourceVersion: '3' });
  assert.equal(crmCommercialStatusAlert(database.state.stored)?.level, 'warn');
  assert.equal(database.state.stored.acknowledgedStatus, null);
});

test('ciência recusa situação que mudou entre a leitura e o clique', async () => {
  const database = databaseDouble();
  await upsertCrmCommercialStatus(database, 'p1', { ...lost, status: 'DISCARDED' });
  await assert.rejects(() => acknowledgeProjectCrmCommercialStatus('p1', { userId: 'u1', status: 'LOST' }, database),
    error => error.statusCode === 409);
});

test('projeto excluído ou fora da API responde 404', async () => {
  await assert.rejects(() => upsertCrmCommercialStatus(databaseDouble({ project: null }), 'p1', lost),
    error => error.statusCode === 404 && error.code === 'NOT_FOUND');
});

test('notificação descreve a situação e leva ao projeto no Acompanhamento', () => {
  const notification = publicNotification({
    id: 'n1', kind: 'PROJECT_CRM_COMMERCIAL_STATUS', projectId: 'p1', createdAt: new Date('2026-12-10T12:00:00Z'), reads: [],
    data: { status: 'LOST', reason: 'Cliente desistiu da contratação' },
    project: { code: '09001', name: 'Projeto fictício', registrationPending: false, managerOnly: false }
  }, { accountType: 'ADMIN', role: 'MANAGER', moduleRoles: ['acompanhamento:manager'] });
  assert.equal(notification.title, 'Projeto perdido no Prisma');
  assert.match(notification.description, /09001 — Projeto fictício · Motivo: Cliente desistiu da contratação/);
  assert.equal(notification.href, '/acompanhamento?section=projetos&project=p1');
});
