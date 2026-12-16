import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';

import {
  createProjectWorkflowStageSubscription,
  enqueueProjectWorkflowStageNotifications,
  getProjectWorkflowStageSubscriptionByToken,
  listProjectWorkflowStageSubscriptions,
  processProjectWorkflowStageNotifications,
  purgeProjectWorkflowStageNotifications,
  setProjectWorkflowStageSubscriptionActiveByToken,
  updateProjectWorkflowStageSubscription
} from '../src/lib/efetivo/project-workflow/stage-notifications.js';
import {
  PROJECT_WORKFLOW_NOTIFIABLE_STAGES,
  isProjectWorkflowStageAdvance,
  legacyMissionKanbanStage
} from '../../shared/schemas/project-workflow-stage-notifications.js';
import { buildProjectWorkflowStageAdvanceEmailTemplate } from '../src/lib/email-templates.js';
import managementRouter from '../src/routes/efetivo-project-workflow.js';
import publicRouter from '../src/routes/resources/project-stage-notifications-public.js';

const TOKEN = 'a'.repeat(64);

function subscription(overrides = {}) {
  return {
    id: 'sub-1',
    userId: null,
    email: 'avulso@example.com',
    name: 'Avulso',
    stages: ['MOBILIZATION', 'EXECUTION'],
    disabledAt: null,
    disabledSource: null,
    unsubscribeToken: TOKEN,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    user: null,
    ...overrides
  };
}

function matchesWhere(row, where = {}) {
  if (where.disabledAt === null && row.disabledAt) return false;
  if (where.disabledAt?.not === null && !row.disabledAt) return false;
  if (where.stages?.has && !row.stages.includes(where.stages.has)) return false;
  if (where.unsubscribeToken && row.unsubscribeToken !== where.unsubscribeToken) return false;
  if (where.id && row.id !== where.id) return false;
  return true;
}

function fakeClient({ subscriptions = [], notifications = [], users = [] } = {}) {
  const state = { subscriptions, notifications, users, created: [], updates: [] };
  const client = {
    state,
    projectWorkflowStageSubscription: {
      findMany: async ({ where } = {}) => state.subscriptions.filter(row => matchesWhere(row, where)),
      findUnique: async ({ where }) => state.subscriptions.find(row => (where.id ? row.id === where.id : row.unsubscribeToken === where.unsubscribeToken)) || null,
      create: async ({ data }) => {
        if (state.subscriptions.some(row => (data.userId && row.userId === data.userId) || (data.email && row.email === data.email))) {
          throw Object.assign(new Error('duplicate'), { code: 'P2002' });
        }
        const row = subscription({ id: `sub-${state.subscriptions.length + 1}`, name: null, email: null, ...data, user: data.userId ? state.users.find(user => user.id === data.userId) : null });
        state.subscriptions.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const row = state.subscriptions.find(item => item.id === where.id);
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }) => {
        const rows = state.subscriptions.filter(row => matchesWhere(row, where));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
      deleteMany: async ({ where }) => {
        const before = state.subscriptions.length;
        state.subscriptions = state.subscriptions.filter(row => row.id !== where.id);
        return { count: before - state.subscriptions.length };
      }
    },
    projectWorkflowStageNotification: {
      createMany: async ({ data }) => {
        state.created.push(...data);
        return { count: data.length };
      },
      findMany: async ({ where, include }) => {
        state.pendingInclude = include;
        return state.notifications.filter(row => row.status === where.status && row.nextAttemptAt <= where.nextAttemptAt.lte);
      },
      update: async ({ where, data }) => {
        state.updates.push({ id: where.id, data });
        const row = state.notifications.find(item => item.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      },
      deleteMany: async input => {
        state.deleteInput = input;
        return { count: 3 };
      }
    },
    user: {
      findMany: async ({ where } = {}) => (where?.id?.in ? state.users.filter(user => where.id.in.includes(user.id)) : state.users),
      findFirst: async ({ where }) => {
        if (where.id) return state.users.find(user => user.id === where.id && user.isActive && user.accountType !== 'CLIENT') || null;
        const email = where.OR?.[0]?.email?.equals;
        return state.users.find(user => user.email === email && user.isActive) || null;
      }
    }
  };
  return client;
}

test('só avanço no Kanban dispara aviso; Handover não é etapa notificável', () => {
  assert.equal(PROJECT_WORKFLOW_NOTIFIABLE_STAGES.includes('HANDOVER'), false);
  assert.equal(PROJECT_WORKFLOW_NOTIFIABLE_STAGES[0], 'INITIAL_ANALYSIS');
  assert.equal(isProjectWorkflowStageAdvance('PREPARATION', 'MOBILIZATION'), true);
  assert.equal(isProjectWorkflowStageAdvance('MOBILIZATION', 'PREPARATION'), false, 'retrocesso de correção');
  assert.equal(isProjectWorkflowStageAdvance('FINISHED', 'FINAL_MEASUREMENT'), false, 'reabertura');
  assert.equal(isProjectWorkflowStageAdvance('EXECUTION', 'EXECUTION'), false);
  assert.equal(legacyMissionKanbanStage('STANDBY'), 'HANDOVER');
  assert.equal(legacyMissionKanbanStage('EXECUTION'), 'EXECUTION');
});

test('avanço enfileira um aviso por e-mail dos cadastros ativos da etapa, sem duplicar', async () => {
  const client = fakeClient({
    subscriptions: [
      subscription({ id: 'sub-1', email: 'Ana@Example.com' }),
      subscription({ id: 'sub-2', userId: 'user-ana', email: null, user: { email: 'ana@example.com', isActive: true } }),
      subscription({ id: 'sub-3', userId: 'user-old', email: null, user: { email: 'old@example.com', isActive: false } }),
      subscription({ id: 'sub-4', email: 'off@example.com', disabledAt: new Date() }),
      subscription({ id: 'sub-5', email: 'final@example.com', stages: ['FINISHED'] }),
      subscription({ id: 'sub-6', userId: 'user-login', email: null, user: { email: null, username: 'login@example.com', isActive: true } })
    ]
  });
  const now = new Date('2026-12-11T12:00:00Z');
  const result = await enqueueProjectWorkflowStageNotifications(client, {
    projectId: 'project-1', fromStage: 'PREPARATION', toStage: 'MOBILIZATION', actorUserId: 'user-x', cycleNumber: 1, now
  });
  assert.equal(result.queued, 2);
  assert.deepEqual(client.state.created.map(row => [row.subscriptionId, row.recipientEmail]), [
    ['sub-1', 'ana@example.com'],
    ['sub-6', 'login@example.com']
  ]);
  const [first] = client.state.created;
  assert.equal(first.fromStage, 'PREPARATION');
  assert.equal(first.toStage, 'MOBILIZATION');
  assert.equal(first.actorUserId, 'user-x');
  assert.equal(first.nextAttemptAt, now);
  assert.equal(new Set(client.state.created.map(row => row.eventKey)).size, 1, 'mesmo avanço, mesma chave');
});

test('retrocesso e reabertura não enfileiram; remobilização enfileira com o ciclo', async () => {
  const client = fakeClient({ subscriptions: [subscription({ stages: ['PREPARATION', 'FINAL_MEASUREMENT'] })] });
  assert.equal((await enqueueProjectWorkflowStageNotifications(client, { projectId: 'p', fromStage: 'MOBILIZATION', toStage: 'PREPARATION' })).queued, 0);
  assert.equal((await enqueueProjectWorkflowStageNotifications(client, { projectId: 'p', fromStage: 'FINISHED', toStage: 'FINAL_MEASUREMENT' })).queued, 0);
  const remobilization = await enqueueProjectWorkflowStageNotifications(client, {
    projectId: 'p', fromStage: 'EXECUTION', toStage: 'PREPARATION', remobilization: true, cycleNumber: 2
  });
  assert.equal(remobilization.queued, 1);
  assert.equal(client.state.created[0].remobilization, true);
  assert.equal(client.state.created[0].cycleNumber, 2);
});

test('cliente sem as tabelas novas (mocks antigos) não quebra a mudança de etapa', async () => {
  assert.deepEqual(await enqueueProjectWorkflowStageNotifications({}, { projectId: 'p', fromStage: 'PREPARATION', toStage: 'MOBILIZATION' }), { queued: 0 });
});

function pendingNotification(overrides = {}) {
  return {
    id: 'n-1',
    eventKey: 'event-1',
    projectId: 'project-1',
    subscriptionId: 'sub-1',
    fromStage: 'PREPARATION',
    toStage: 'MOBILIZATION',
    remobilization: false,
    cycleNumber: 1,
    actorUserId: 'user-x',
    recipientEmail: 'avulso@example.com',
    status: 'PENDING',
    attempts: 0,
    nextAttemptAt: new Date('2026-12-11T12:00:00Z'),
    createdAt: new Date('2026-12-11T12:00:00Z'),
    project: { id: 'project-1', code: '5846', name: 'Parada geral', clientName: 'Cliente A', clientCnpj: '12345678000195' },
    subscription: subscription(),
    ...overrides
  };
}

test('worker envia o aviso com link de desativação e cabeçalho de um clique', async () => {
  const client = fakeClient({ notifications: [pendingNotification()], users: [{ id: 'user-x', name: 'Gestor X' }] });
  const messages = [];
  const result = await processProjectWorkflowStageNotifications({
    client,
    mailer: async message => messages.push(message),
    now: new Date('2026-12-11T12:01:00Z'),
    missingMailerConfig: [],
    appUrl: 'https://app.example.com/'
  });
  assert.deepEqual(result, { checked: 1, sent: 1, skipped: 0, retried: 0, failed: 0 });
  assert.equal(messages.length, 1);
  const [message] = messages;
  assert.equal(message.to, 'avulso@example.com');
  assert.match(message.subject, /5846 - Parada geral avançou para Mobilização/);
  assert.match(message.html, /Desativar estas notificações/);
  assert.match(message.html, new RegExp(`https://app.example.com/notificacoes/evolucao/${TOKEN}`));
  assert.match(message.html, /https:\/\/app.example.com\/efetivo\?section=evolucao&amp;projeto=project-1/);
  assert.equal(client.state.pendingInclude.project.select.clientCnpj, true);
  assert.match(message.text, /Cliente: Cliente A\nCNPJ do cliente: 12\.345\.678\/0001-95\nProjeto: 5846 - Parada geral/);
  assert.match(message.html, /<strong>CNPJ do cliente:<\/strong> 12\.345\.678\/0001-95/);
  assert.match(message.text, /Etapa anterior: Preparação/);
  assert.match(message.text, /Movido por: Gestor X/);
  assert.match(message.text, /nas etapas: Mobilização, Em execução/);
  assert.equal(message.headers['List-Unsubscribe'], `<https://app.example.com/api/efetivo/notificacoes-evolucao/${TOKEN}/desativar>`);
  assert.equal(message.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(client.state.updates[0].data.status, 'SENT');
});

test('projeto sem CNPJ cadastrado envia o aviso sem a linha do CNPJ', async () => {
  const client = fakeClient({
    notifications: [pendingNotification({ project: { id: 'project-1', code: '5846', name: 'Parada geral', clientName: 'Cliente A', clientCnpj: '' } })]
  });
  const messages = [];
  await processProjectWorkflowStageNotifications({ client, mailer: async message => messages.push(message), now: new Date('2026-12-11T12:01:00Z'), missingMailerConfig: [] });
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /Cliente: Cliente A\nProjeto: 5846 - Parada geral/);
  assert.doesNotMatch(messages[0].text + messages[0].html, /CNPJ/);
});

test('cadastro desativado ou sem a etapa depois do avanço descarta o aviso', async () => {
  const client = fakeClient({
    notifications: [
      pendingNotification({ id: 'n-1', subscription: subscription({ disabledAt: new Date() }) }),
      pendingNotification({ id: 'n-2', subscription: subscription({ stages: ['FINISHED'] }) }),
      pendingNotification({ id: 'n-3', subscriptionId: null, subscription: null })
    ]
  });
  const messages = [];
  const result = await processProjectWorkflowStageNotifications({ client, mailer: async message => messages.push(message), now: new Date('2026-12-11T13:00:00Z'), missingMailerConfig: [] });
  assert.equal(messages.length, 0);
  assert.equal(result.skipped, 3);
  assert.deepEqual(client.state.updates.map(update => update.data.error), ['subscription_inactive', 'subscription_inactive', 'subscription_removed']);
});

test('falha de envio reagenda e, esgotadas as tentativas, marca como falha', async () => {
  const now = new Date('2026-12-11T13:00:00Z');
  const client = fakeClient({ notifications: [pendingNotification({ attempts: 0 }), pendingNotification({ id: 'n-2', eventKey: 'event-2', attempts: 4 })] });
  const result = await processProjectWorkflowStageNotifications({
    client,
    mailer: async () => { throw new Error('SMTP fora'); },
    now,
    missingMailerConfig: [],
    logger: { error() {} }
  });
  assert.equal(result.retried, 1);
  assert.equal(result.failed, 1);
  const [retry, exhausted] = client.state.updates.map(update => update.data);
  assert.equal(retry.status, 'PENDING');
  assert.equal(retry.attempts, 1);
  assert.equal(retry.nextAttemptAt.getTime(), now.getTime() + 5 * 60_000);
  assert.equal(exhausted.status, 'FAILED');
  assert.equal(exhausted.error, 'SMTP fora');
});

test('limpeza só apaga avisos já processados e antigos', async () => {
  const client = fakeClient();
  const now = new Date('2026-12-11T00:00:00Z');
  assert.deepEqual(await purgeProjectWorkflowStageNotifications({ client, now }), { deleted: 3 });
  assert.deepEqual(client.state.deleteInput.where.status, { not: 'PENDING' });
  assert.equal(client.state.deleteInput.where.createdAt.lt.toISOString(), '2026-06-14T00:00:00.000Z');
});

test('template escapa os dados e mostra a remobilização', () => {
  const template = buildProjectWorkflowStageAdvanceEmailTemplate({
    recipientName: '<Ana>',
    projectCode: '5846',
    projectName: 'Obra <b>X</b>',
    clientName: 'Cliente',
    fromStageLabel: 'Em execução',
    toStageLabel: 'Preparação',
    remobilization: true,
    cycleNumber: 2,
    occurredAt: new Date('2026-12-11T15:30:00Z'),
    appUrl: 'https://app.example.com/efetivo?section=evolucao&projeto=p',
    unsubscribeUrl: 'https://app.example.com/notificacoes/evolucao/t'
  });
  assert.match(template.subject, /remobilizado/);
  assert.doesNotMatch(template.html, /<b>X<\/b>/);
  assert.match(template.html, /&lt;Ana&gt;/);
  assert.match(template.text, /iniciou o ciclo 2 \(remobilização\)/);
  assert.match(template.text, /Quando: 11\/12\/2026, 12:30/);
});

test('cadastro: conta precisa ser interna, ativa e com e-mail; e-mail de conta entra pela conta; sem duplicar', async () => {
  const client = fakeClient({
    users: [
      { id: 'user-1', name: 'Ana', email: 'ana@example.com', username: 'ana', isActive: true, accountType: 'INTERNAL' },
      { id: 'user-client', name: 'Cliente', email: 'cliente@example.com', username: 'cli', isActive: true, accountType: 'CLIENT' }
    ]
  });
  const database = client;
  const created = await createProjectWorkflowStageSubscription({ userId: 'user-1', stages: ['EXECUTION', 'MOBILIZATION'] }, { actorUserId: 'manager' }, { database });
  assert.equal(created.kind, 'USER');
  assert.equal(created.email, 'ana@example.com');
  assert.deepEqual(created.stages, ['MOBILIZATION', 'EXECUTION']);
  assert.match(client.state.subscriptions[0].unsubscribeToken, /^[a-f0-9]{64}$/);
  await assert.rejects(
    createProjectWorkflowStageSubscription({ userId: 'user-client', stages: ['EXECUTION'] }, {}, { database }),
    error => error.code === 'STAGE_SUBSCRIPTION_USER_INVALID'
  );
  await assert.rejects(
    createProjectWorkflowStageSubscription({ email: 'ana@example.com', stages: ['EXECUTION'] }, {}, { database }),
    error => error.code === 'STAGE_SUBSCRIPTION_EMAIL_HAS_ACCOUNT'
  );
  await assert.rejects(
    createProjectWorkflowStageSubscription({ userId: 'user-1', stages: ['EXECUTION'] }, {}, { database }),
    error => error.statusCode === 409
  );
  const avulso = await createProjectWorkflowStageSubscription({ email: 'externo@example.com', name: 'Externo', stages: ['FINISHED'] }, {}, { database });
  assert.equal(avulso.kind, 'EMAIL');
  assert.equal(avulso.name, 'Externo');
});

test('gestor desativa e reativa; edição de etapas não mexe no estado nem no nome', async () => {
  const client = fakeClient({ subscriptions: [subscription()] });
  const now = new Date('2026-12-11T10:00:00Z');
  let result = await updateProjectWorkflowStageSubscription('sub-1', { active: false }, { actorUserId: 'manager' }, { database: client, now });
  assert.equal(result.active, false);
  assert.equal(result.disabledSource, 'MANAGER');
  result = await updateProjectWorkflowStageSubscription('sub-1', { stages: ['FINISHED'] }, {}, { database: client, now });
  assert.equal(result.active, false);
  assert.equal(result.name, 'Avulso');
  assert.deepEqual(result.stages, ['FINISHED']);
  result = await updateProjectWorkflowStageSubscription('sub-1', { active: true }, {}, { database: client, now });
  assert.equal(result.active, true);
  assert.equal(result.disabledSource, null);
  await assert.rejects(updateProjectWorkflowStageSubscription('missing', { active: true }, {}, { database: client }), error => error.statusCode === 404);
});

test('link do e-mail: consulta não altera; desativar e reativar são idempotentes', async () => {
  const client = fakeClient({ subscriptions: [subscription()] });
  const opened = await getProjectWorkflowStageSubscriptionByToken(TOKEN, { database: client });
  assert.equal(opened.valid, true);
  assert.equal(opened.active, true);
  assert.deepEqual(opened.stages.map(stage => stage.label), ['Mobilização', 'Em execução']);
  const now = new Date('2026-12-11T10:00:00Z');
  let status = await setProjectWorkflowStageSubscriptionActiveByToken(TOKEN, false, { database: client, now });
  assert.equal(status.active, false);
  assert.equal(status.disabledSource, 'RECIPIENT');
  status = await setProjectWorkflowStageSubscriptionActiveByToken(TOKEN, false, { database: client, now: new Date('2026-12-12T10:00:00Z') });
  assert.equal(status.disabledAt.toISOString(), now.toISOString(), 'segundo clique não muda a data');
  status = await setProjectWorkflowStageSubscriptionActiveByToken(TOKEN, true, { database: client });
  assert.equal(status.active, true);
  assert.deepEqual(await getProjectWorkflowStageSubscriptionByToken('b'.repeat(64), { database: client }), { valid: false });
});

test('lista do diálogo traz cadastros e só contas com e-mail', async () => {
  const client = fakeClient({
    subscriptions: [subscription()],
    users: [
      { id: 'u1', name: 'Com e-mail', email: 'a@example.com', username: 'a' },
      { id: 'u2', name: 'Login e-mail', email: null, username: 'b@example.com' },
      { id: 'u3', name: 'Sem e-mail', email: '', username: 'c' }
    ]
  });
  const result = await listProjectWorkflowStageSubscriptions({ database: client });
  assert.equal(result.subscriptions.length, 1);
  assert.deepEqual(result.users.map(user => user.email), ['a@example.com', 'b@example.com']);
});

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('rotas de gestão exigem o gestor do Efetivo e validam a entrada', async t => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const roles = req.get('x-test-roles') ? req.get('x-test-roles').split(',') : [];
    req.auth = { user: { id: 'user-1', accountType: 'INTERNAL', moduleRoles: roles } };
    next();
  });
  app.use(managementRouter);
  app.use((error, _req, res, _next) => res.status(error.name === 'ZodError' ? 400 : error.statusCode || 500).json({ error: error.message }));
  const base = await listen(t, app);
  const viewer = await fetch(`${base}/stage-notifications`, { headers: { 'x-test-roles': 'efetivo:viewer' } });
  assert.equal(viewer.status, 403);
  const invalid = await fetch(`${base}/stage-notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-roles': 'efetivo:manager' },
    body: JSON.stringify({ email: 'x@example.com', stages: [] })
  });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /ao menos uma etapa/);
});

test('rota pública recusa token malformado sem consultar o banco', async t => {
  const app = express();
  app.use(publicRouter);
  const base = await listen(t, app);
  const opened = await fetch(`${base}/token-invalido`);
  assert.equal(opened.status, 404);
  assert.equal(opened.headers.get('cache-control'), 'no-store');
  const disabled = await fetch(`${base}/token-invalido/desativar`, { method: 'POST' });
  assert.equal(disabled.status, 404);
});
