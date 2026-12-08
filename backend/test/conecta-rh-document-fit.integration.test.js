import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { apiSimulationDatabase } from './helpers/api-simulation-db.js';
import { getProjectDocumentationFit, listConectaDocumentTypes, listProjectsWithCollaboratorDocuments } from '../src/lib/conecta-rh/document-fit.js';
import { createEfetivoDocumentationRouter } from '../src/routes/efetivo-documentation.js';

test('documentação exigida pelo projeto: catálogo, aptos e filtro do Efetivo', { timeout: 120_000 }, async t => {
  const database = await apiSimulationDatabase();
  t.after(() => database.close());
  const db = database.client;
  const companyId = randomUUID();
  const now = new Date('2026-12-08T12:00:00Z');
  await db.jobRun.create({ data: { name: 'conecta-rh', status: 'COMPLETED', startedAt: now, finishedAt: now } });
  const role = await db.jobRole.create({ data: { name: 'Mecânico', normalizedKey: 'mecanico', isOperational: true } });
  const office = await db.jobRole.create({ data: { name: 'Analista', normalizedKey: 'analista', isOperational: false } });
  const people = { apto: true, vence: true, semAso: true, semVinculo: false, inativo: true, escritorio: true };
  for (const [id, mapped] of Object.entries(people)) {
    await db.collaborator.create({ data: { id, code: id, name: id, jobRoleId: id === 'escritorio' ? office.id : role.id, isActive: id !== 'inativo' } });
    if (mapped) await db.conectaRhPerson.create({ data: { companyId, personId: randomUUID(), collaboratorId: id } });
  }
  const personOf = async id => (await db.conectaRhPerson.findFirst({ where: { collaboratorId: id } })).personId;
  const item = async (collaboratorId, typeCode, expiresOn, extra = {}) => {
    const id = randomUUID();
    const data = { id, personId: await personOf(collaboratorId), employmentId: null, category: typeCode === 'ASO' ? 'EXAM' : 'TRAINING', typeCode, title: typeCode === 'NR-35' ? 'NR-35 Trabalho em altura' : typeCode,
      status: 'VALID', issuedOn: '2026-01-10', expiresOn, hasNoExpiry: false, evidence: null, ...extra };
    await db.conectaRhAggregate.create({ data: { companyId, aggregateType: 'compliance', externalId: id, revision: 1, data, localId: collaboratorId, status: 'APPLIED', occurredAt: now } });
  };
  for (const id of ['apto', 'inativo', 'escritorio']) { await item(id, 'NR-35', '2027-06-30'); await item(id, 'ASO', '2027-03-01'); }
  await item('vence', 'NR-35', '2026-12-15'); await item('vence', 'ASO', '2027-03-01');
  await item('semAso', 'NR-35', '2027-06-30');
  // Item de outra pessoa do Conecta não conta para o cadastro ligado hoje.
  await item('semAso', 'ASO', '2027-03-01', { personId: randomUUID() });

  const leader = await db.user.create({ data: { username: 'lider-docs', name: 'Líder', passwordHash: 'test-only', role: 'MANAGER' } });
  const project = await db.project.create({ data: { code: '5999', name: 'Obra com NR-35', clientName: 'Cliente', clientCnpj: '', contractCode: '', location: '' } });
  const other = await db.project.create({ data: { code: '5998', name: 'Obra sem exigência', clientName: 'Cliente', clientCnpj: '', contractCode: '', location: '' } });
  await db.projectWorkflow.create({ data: { projectId: project.id, leaderUserId: leader.id, stage: 'WAITING_PLANNING', collaboratorDocumentRequirements: [
    { typeCode: 'NR-35', title: 'NR-35 Trabalho em altura', category: 'TRAINING' }, { typeCode: 'ASO', title: 'ASO', category: 'EXAM' }
  ] } });
  await db.projectWorkflow.create({ data: { projectId: other.id, leaderUserId: leader.id, stage: 'WAITING_PLANNING' } });

  await t.test('catálogo lista os tipos publicados com o número de pessoas', async () => {
    const catalog = await listConectaDocumentTypes(db, { companyId });
    assert.equal(catalog.configured, true);
    assert.deepEqual(catalog.items.map(entry => [entry.typeCode, entry.category, entry.collaboratorCount]), [['ASO', 'EXAM', 5], ['NR-35', 'TRAINING', 5]]);
    assert.deepEqual(await listConectaDocumentTypes(db, { companyId: null }), { configured: false, items: [] });
  });

  await t.test('apto exige todos os documentos válidos no período, só entre os visíveis no Efetivo', async () => {
    const fit = await getProjectDocumentationFit(db, { projectId: project.id, date: '2026-12-10', endDate: '2026-12-20' }, { companyId, now });
    const byId = Object.fromEntries(fit.collaborators.map(row => [row.collaboratorId, row]));
    assert.deepEqual(Object.keys(byId).sort(), ['apto', 'semAso', 'semVinculo', 'vence']);
    assert.equal(byId.apto.fit, true);
    assert.deepEqual(byId.vence.unmet.map(entry => entry.situation), ['EXPIRES_DURING']);
    assert.deepEqual(byId.semAso.unmet.map(entry => [entry.typeCode, entry.situation]), [['ASO', 'MISSING']]);
    assert.equal(byId.semVinculo.state, 'UNMAPPED'); assert.equal(byId.semVinculo.fit, false);
    assert.equal(fit.sync.status, 'OK');
    const sameDay = await getProjectDocumentationFit(db, { projectId: project.id, date: '2026-12-10' }, { companyId, now });
    assert.equal(sameDay.collaborators.find(row => row.collaboratorId === 'vence').fit, true);
    const withInactive = await getProjectDocumentationFit(db, { projectId: project.id, date: '2026-12-10', includeInactive: true }, { companyId, now });
    assert.equal(withInactive.collaborators.find(row => row.collaboratorId === 'inativo').fit, true);
  });

  await t.test('projeto sem exigência não aprova ninguém e fica fora do filtro', async () => {
    const fit = await getProjectDocumentationFit(db, { projectId: other.id, date: '2026-12-10' }, { companyId, now });
    assert.deepEqual(fit.requirements, []);
    assert(fit.collaborators.every(row => row.fit === null));
    assert.deepEqual((await listProjectsWithCollaboratorDocuments(db)).map(row => [row.code, row.requirements.length]), [['5999', 2]]);
    await assert.rejects(() => getProjectDocumentationFit(db, { projectId: 'inexistente', date: '2026-12-10' }, { companyId, now }), error => error.statusCode === 404);
  });

  await t.test('HTTP exige acesso ao Efetivo e valida o período', async () => {
    const app = express();
    app.use((req, _res, next) => { req.auth = { user: { accountType: 'INTERNAL', moduleRoles: req.headers['x-viewer'] ? ['efetivo:viewer'] : [] } }; next(); });
    app.use('/documentation', createEfetivoDocumentationRouter({ database: db, config: { conectaRhCompanyId: companyId } }));
    app.use((error, _req, res, _next) => res.status(error.name === 'ZodError' ? 400 : error.statusCode || 500).json({ error: error.message, code: error.code }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/documentation`;
    const viewer = { headers: { 'x-viewer': '1' } };
    assert.equal((await fetch(base + '/types')).status, 403);
    assert.equal((await fetch(`${base}/fit?projectId=${project.id}&date=2026-12-10&endDate=2026-12-09`, viewer)).status, 400);
    const response = await fetch(`${base}/fit?projectId=${project.id}&date=2026-12-10&endDate=2026-12-20`, viewer);
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await response.json()).collaborators.filter(row => row.fit).map(row => row.collaboratorId), ['apto']);
    assert.equal((await (await fetch(base + '/types', viewer)).json()).items.length, 2);
    assert.equal((await (await fetch(base + '/projects', viewer)).json()).length, 1);
  });
});
