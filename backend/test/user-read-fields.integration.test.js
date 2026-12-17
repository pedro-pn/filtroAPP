import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { hashPassword } from '../src/lib/password.js';
import { CLIENT_PRIVACY_NOTICE_VERSION } from '../src/lib/privacy-consent.js';

// Opt-in: cria dados só em um banco de teste indicado explicitamente.
// Campo de login só é lido por quem confere a senha.
test('leitura de usuário: campos mínimos no relatório; login, troca de senha e 2FA continuam conferindo a senha', {
  skip: !process.env.USER_FIELDS_TEST_DATABASE_URL
}, async t => {
  const databaseUrl = new URL(process.env.USER_FIELDS_TEST_DATABASE_URL);
  assert.match(databaseUrl.pathname, /_test$/);
  process.env.DATABASE_URL = databaseUrl.toString();
  const { default: prisma } = await import('../src/lib/prisma.js');
  const { default: app } = await import('../src/app.js');
  const suffix = randomUUID();
  const password = `Senha-${suffix}`;
  const cnpj = String(Date.now()).padStart(14, '0').slice(-14);
  const clientEmail = `fields-client-${suffix}@example.com`;
  const passwordHash = await hashPassword(password);
  const project = await prisma.project.create({ data: {
    code: `fields-${suffix}`, name: 'Projeto teste', clientName: 'Cliente teste', clientCnpj: cnpj, clientEmailPrimary: clientEmail,
    contractCode: '', location: '', visibleToCollaborators: true
  } });
  const createUser = (name, role, accountType, moduleRole, extra = {}) => prisma.user.create({ data: {
    username: `fields-${name}-${suffix}`, name, email: `fields-${name}-${suffix}@example.com`, passwordHash, role, accountType,
    moduleRoles: { create: { module: 'RDO', role: moduleRole } }, ...extra
  } });
  const manager = await createUser('gestor', 'MANAGER', 'ADMIN', 'RDO_MANAGER');
  const author = await createUser('autor', 'COLLABORATOR', 'INTERNAL', 'RDO_COLLABORATOR');
  const client = await createUser('cliente', 'CLIENT', 'CLIENT', 'RDO_CLIENT', {
    username: cnpj, email: clientEmail, privacyPolicyVersion: CLIENT_PRIVACY_NOTICE_VERSION
  });
  const users = [manager, author, client];
  await prisma.projectAuthorizedUser.create({ data: { projectId: project.id, userId: author.id } });
  const report = await prisma.report.create({ data: {
    projectId: project.id, createdByUserId: author.id, reviewedByUserId: manager.id, reportType: 'RDO', sequenceNumber: 1,
    status: 'SIGNED', reportDate: new Date('2026-12-01'), arrivalTime: '08:00', departureTime: '17:00', lunchBreak: '01:00', daytimeCount: 1
  } });
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.report.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  });
  const tokens = new Map(users.map(user => [user.id, randomUUID()]));
  await prisma.userSession.createMany({ data: users.map(user => ({
    userId: user.id, tokenHash: createHash('sha256').update(tokens.get(user.id)).digest('hex'), expiresAt: new Date(Date.now() + 600_000)
  })) });
  const request = async (path, { body, as } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `Bearer ${tokens.get(as.id)}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, data: await response.json() };
  };
  const login = (user, value) => request('/auth/login', { body: { username: user.username, password: value } });

  // Nem criar nem ler um usuário devolve o hash sem pedido explícito.
  assert.equal(Object.hasOwn(author, 'passwordHash'), false);
  const withHash = await prisma.user.findUniqueOrThrow({ where: { id: author.id }, omit: { passwordHash: false } });
  assert.equal(withHash.passwordHash, passwordHash);

  for (const as of users) {
    const detail = await request(`/rdo/reports/${report.id}`, { as });
    assert.equal(detail.status, 200, JSON.stringify(detail.data));
    // O portal do cliente mostra só quem fez o relatório.
    if (as === client) {
      assert.deepEqual(detail.data.createdBy, { id: author.id, name: author.name });
      assert.equal(Object.hasOwn(detail.data, 'reviewedBy'), false);
    } else for (const [person, expected] of [[detail.data.createdBy, author], [detail.data.reviewedBy, manager]]) {
      assert.deepEqual(Object.keys(person).sort(), ['collaborator', 'email', 'id', 'name', 'role']);
      assert.equal(person.name, expected.name);
    }
    const list = await request(`/rdo/reports?projectId=${project.id}&summary=true`, { as });
    assert.equal(list.status, 200);
    const body = JSON.stringify([detail.data, list.data]);
    assert.equal(body.includes('passwordHash'), false);
    assert.equal(body.includes(passwordHash), false);
  }

  for (const user of [author, client]) {
    assert.equal((await login(user, 'senha-errada')).status, 401);
    const entered = await login(user, password);
    assert.equal(entered.status, 200, JSON.stringify(entered.data));
    assert.equal(entered.data.user.id, user.id);
    assert.equal(JSON.stringify(entered.data).includes('passwordHash'), false);
  }

  assert.equal((await request('/auth/2fa/disable', { as: author, body: { currentPassword: 'senha-errada' } })).status, 400);
  assert.equal((await request('/auth/2fa/disable', { as: author, body: { currentPassword: password } })).status, 200);

  const newPassword = `Nova-${suffix}`;
  assert.equal((await request('/auth/change-password', { as: author, body: { currentPassword: 'senha-errada', newPassword } })).status, 400);
  assert.equal((await request('/auth/change-password', { as: author, body: { currentPassword: password, newPassword } })).status, 200);
  assert.equal((await login(author, password)).status, 401);
  assert.equal((await login(author, newPassword)).status, 200);
});
