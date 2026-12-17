import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';

import { CLIENT_PRIVACY_NOTICE_VERSION } from '../src/lib/privacy-consent.js';

// Opt-in: cria dados só em um banco de teste indicado explicitamente.
test('encerrar pendência: permissão, RDO assinado intacto, listas e cliente sem o motivo', {
  skip: !process.env.SERVICE_CLOSURE_TEST_DATABASE_URL
}, async t => {
  const databaseUrl = new URL(process.env.SERVICE_CLOSURE_TEST_DATABASE_URL);
  assert.match(databaseUrl.pathname, /_test$/);
  process.env.DATABASE_URL = databaseUrl.toString();
  const { default: prisma } = await import('../src/lib/prisma.js');
  const { default: app } = await import('../src/app.js');
  const suffix = randomUUID();
  const cnpj = String(Date.now()).padStart(14, '0').slice(-14);
  const clientEmail = `closure-client-${suffix}@example.com`;
  const project = await prisma.project.create({ data: {
    code: `closure-${suffix}`, name: 'Projeto teste', clientName: 'Cliente teste', clientCnpj: cnpj, clientEmailPrimary: clientEmail,
    contractCode: '', location: '', visibleToCollaborators: true
  } });
  const createUser = (name, role, accountType, moduleRole, extra = {}) => prisma.user.create({ data: {
    username: `closure-${name}-${suffix}`, name, passwordHash: 'test-only', role, accountType,
    moduleRoles: { create: { module: 'RDO', role: moduleRole } }, ...extra
  } });
  const users = [
    await createUser('Administrador', 'MANAGER', 'ADMIN', 'RDO_MANAGER'),
    await createUser('Colaborador', 'COLLABORATOR', 'INTERNAL', 'RDO_COLLABORATOR'),
    await createUser('Cliente', 'CLIENT', 'CLIENT', 'RDO_CLIENT', { username: cnpj, email: clientEmail, privacyPolicyVersion: CLIENT_PRIVACY_NOTICE_VERSION })
  ];
  await prisma.projectAuthorizedUser.create({ data: { projectId: project.id, userId: users[1].id } });
  const tokens = users.map(() => randomUUID());
  await prisma.userSession.createMany({ data: users.map((user, index) => ({
    userId: user.id, tokenHash: createHash('sha256').update(tokens[index]).digest('hex'), expiresAt: new Date(Date.now() + 600_000)
  })) });
  const createReport = (sequenceNumber, status) => prisma.report.create({
    data: {
      projectId: project.id, createdByUserId: users[1].id, reportType: 'RDO', sequenceNumber, status, reportDate: new Date(`2026-12-0${sequenceNumber}`),
      arrivalTime: '08:00', departureTime: '17:00', lunchBreak: '01:00', daytimeCount: 1,
      services: { create: { serviceType: 'limpeza', system: 'SYS-01', finalized: false, extraData: { __serviceLinkKey: `chain-${sequenceNumber}` } } }
    },
    include: { services: true }
  });
  const signed = await createReport(1, 'SIGNED');
  const editable = await createReport(2, 'PENDING');
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await prisma.report.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  });
  const request = async (path, { method = 'GET', body, as = 0 } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/rdo/reports${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[as]}` }, ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, data: await response.json() };
  };
  const servicePath = report => `/${report.id}/services/${report.services[0].id}`;
  const close = (report, options = {}) => request(`${servicePath(report)}/closure`, { method: 'POST', body: { reason: 'Lançado por engano' }, ...options });
  const listed = async as => (await request(`?projectId=${project.id}&summary=true`, { as })).data.find(item => item.id === signed.id);

  const blocked = await request(servicePath(signed), { method: 'DELETE' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, 'O RDO 1 já está assinado e não pode mais ser alterado.');

  assert.equal((await close(signed, { as: 1 })).status, 403);
  assert.equal((await close(signed, { body: { reason: ' ' } })).status, 400);
  assert.match((await close(editable)).data.error, /RDO 2 ainda pode ser alterado/);
  assert.equal((await listed(0)).services[0].closure, null);

  const before = await prisma.report.findUniqueOrThrow({ where: { id: signed.id }, include: { services: true } });
  const closed = await close(signed);
  assert.equal(closed.status, 201, JSON.stringify(closed.data));
  assert.equal(closed.data.closedBy.name, 'Administrador');
  assert.deepEqual(await prisma.report.findUniqueOrThrow({ where: { id: signed.id }, include: { services: true } }), before);
  assert.equal((await close(signed)).status, 409);

  for (const as of [0, 1]) {
    assert.equal((await listed(as)).services[0].closure.reason, 'Lançado por engano');
    assert.equal((await request(`/${signed.id}`, { as })).data.services[0].closure.reason, 'Lançado por engano');
  }
  // O cliente vê o RDO assinado, mas nunca o encerramento.
  const clientItem = await listed(2);
  assert.ok(clientItem, 'o cliente deve enxergar o RDO assinado');
  const clientDetail = await request(`/${signed.id}`, { as: 2 });
  assert.equal(clientDetail.status, 200);
  assert.doesNotMatch(JSON.stringify([clientItem, clientDetail.data]), /"closure"|Lançado por engano/);
});
