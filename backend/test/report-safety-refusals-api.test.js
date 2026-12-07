import assert from 'node:assert/strict';
import test from 'node:test';

import { apiSimulationDatabase } from './helpers/api-simulation-db.js';
import { API_SCOPES, publicApiOperations } from '../src/lib/api-credentials/catalog.js';
import { getOperationalResource } from '../src/lib/api-credentials/operational-resources.js';
import { serializeOperationalResource } from '../src/lib/api-credentials/operational-serialization.js';
import { listOperationalResources } from '../src/lib/api-credentials/operational-service.js';
import { RDO_SAFETY_REFUSAL_REPORT_FILTER } from '../src/lib/api-credentials/rdo-resource-definition.js';

const operationId = 'operational.ReportSafetyRefusal.list';
const resource = getOperationalResource(operationId);
const date = new Date('2026-12-07T12:00:00Z');
const refusal = { id: 'recusa-1', serviceType: 'pressao', serviceName: 'Teste de pressão',
  collaborators: [{ id: 'c1', name: 'Pessoa Fictícia' }], reason: 'Linha sem bloqueio confirmado.' };
const report = { id: 'r1', projectId: 'p1', reportType: 'RDO', sequenceNumber: 4, status: 'APPROVED', reportDate: date, createdAt: date, updatedAt: date,
  project: { code: '05776', name: 'Projeto fictício' },
  specialConditions: { safetyRefusal: true, safetyRefusals: [refusal], internalStandbyDetails: { motivo: 'NEVER_EXPOSE' }, __leaderSnapshot: { name: 'NEVER_EXPOSE' } } };
const ctx = (scopes, overrides = {}) => ({ scopes: new Set(scopes), projectAccessMode: 'SELECTED', projectIds: new Set(['p1']), projectCodes: new Set(['05776']),
  maxPageSize: 100, cursorKey: 'synthetic-safety-refusal-cursor-key-at-least-32', snapshotAt: new Date('2026-12-08T12:00:00Z'), ...overrides });
const baseScopes = ['rdo.relatorios.read', 'rdo.recusas.read'];

test('escopo próprio depende da leitura de relatórios e aparece no playground', () => {
  const scope = API_SCOPES.find(item => item.code === 'rdo.recusas.read');
  assert.equal(scope.status, 'AVAILABLE');
  assert.deepEqual(scope.dependencies, ['rdo.relatorios.read']);
  assert.deepEqual(resource.requiredScopes, baseScopes);
  assert.deepEqual(resource.optionalScopes, ['rdo.equipe.read', 'rdo.relatorios.todos.read']);
  assert.ok(publicApiOperations().some(operation => operation.operationId === operationId && operation.path === '/rdo/recusas-seguranca'));
});

test('projeção publica somente os campos do contrato; quem recusou exige rdo.equipe.read', () => {
  const withoutTeam = serializeOperationalResource(resource, report, ctx(baseScopes));
  assert.deepEqual(Object.keys(withoutTeam).sort(), Object.keys(resource.fields).sort());
  assert.equal(withoutTeam.reportNumber, 'RDO 4');
  assert.equal(withoutTeam.projectCode, '05776');
  assert.deepEqual(withoutTeam.safetyRefusals, [{ id: 'recusa-1', serviceType: 'pressao', serviceName: 'Teste de pressão', reason: 'Linha sem bloqueio confirmado.', collaborators: null }]);
  assert.doesNotMatch(JSON.stringify(withoutTeam), /NEVER_EXPOSE|specialConditions/);

  const withTeam = serializeOperationalResource(resource, report, ctx([...baseScopes, 'rdo.equipe.read']));
  assert.deepEqual(withTeam.safetyRefusals[0].collaborators, [{ id: 'c1', name: 'Pessoa Fictícia' }]);
});

test('consulta mantém o recorte de recusa com e sem todos os estados, e recusa parâmetros fora do contrato', async () => {
  const calls = [];
  const db = { report: { async findMany(args) { calls.push(args); return []; } } };
  await listOperationalResources(db, operationId, {}, ctx(baseScopes));
  await listOperationalResources(db, operationId, {}, ctx([...baseScopes, 'rdo.relatorios.todos.read']));
  for (const call of calls) assert.match(JSON.stringify(call.where), new RegExp(JSON.stringify(RDO_SAFETY_REFUSAL_REPORT_FILTER).replace(/[[\]{}]/g, '\\$&')));
  assert.match(JSON.stringify(calls[0].where), /"status":"APPROVED"/);
  assert.match(JSON.stringify(calls[1].where), /"PENDING","RETURNED","APPROVED","SIGNED"/);
  assert.equal(calls[0].select.specialConditions, true);

  await assert.rejects(listOperationalResources(db, operationId, {}, ctx(['rdo.recusas.read'])), error => error.code === 'INSUFFICIENT_SCOPE');
  await assert.rejects(listOperationalResources(db, operationId, { status: 'PENDING' }, ctx(baseScopes)));
  await assert.rejects(listOperationalResources(db, operationId, { reportType: 'RDO' }, ctx(baseScopes)), error => error.code === 'UNKNOWN_PARAMETER');
});

test('PostgreSQL: lista só RDOs com recusa ligada, respeitando estado, tipo e projeto', { timeout: 120_000 }, async t => {
  const database = await apiSimulationDatabase();
  t.after(() => database.close());
  const client = database.client;
  const project = await client.project.create({ data: { code: '05776', name: 'Projeto fictício', clientName: 'Cliente', clientCnpj: '', contractCode: 'X', location: 'Local' } });
  const other = await client.project.create({ data: { code: '09999', name: 'Outro projeto', clientName: 'Cliente', clientCnpj: '', contractCode: 'Y', location: 'Local' } });
  const blocks = { on: { safetyRefusal: true, safetyRefusals: [refusal] }, off: { safetyRefusal: false, safetyRefusals: [] } };
  let sequence = 0;
  const create = (data, specialConditions) => client.report.create({ data: { projectId: project.id, reportType: 'RDO', status: 'APPROVED',
    reportDate: date, arrivalTime: '08:00', departureTime: '17:00', lunchBreak: '01:00', daytimeCount: 1, sequenceNumber: ++sequence,
    specialConditions, ...data } });
  const approved = await create({}, blocks.on);
  const pending = await create({ status: 'PENDING' }, blocks.on);
  await create({}, blocks.off);
  await create({}, { workLocation: 'sem bloco' });
  await create({}, null);
  await create({ reportType: 'RLQ' }, blocks.on);
  await create({ deletedAt: date }, blocks.on);
  await create({ projectId: other.id }, blocks.on);

  const context = scopes => ctx(scopes, { projectIds: new Set([project.id]), projectCodes: new Set(['05776']), snapshotAt: new Date(Date.now() + 1000) });
  const onlyApproved = await listOperationalResources(client, operationId, {}, context(baseScopes));
  assert.deepEqual(onlyApproved.items.map(item => item.id), [approved.id]);
  assert.equal(onlyApproved.items[0].safetyRefusals[0].reason, refusal.reason);
  assert.equal(onlyApproved.items[0].safetyRefusals[0].collaborators, null);

  const allStates = await listOperationalResources(client, operationId, {}, context([...baseScopes, 'rdo.relatorios.todos.read', 'rdo.equipe.read']));
  assert.deepEqual(allStates.items.map(item => item.id).sort(), [approved.id, pending.id].sort());
  assert.deepEqual(allStates.items[0].safetyRefusals[0].collaborators, refusal.collaborators);

  const firstPage = await listOperationalResources(client, operationId, { limit: 1 }, context([...baseScopes, 'rdo.relatorios.todos.read']));
  const secondPage = await listOperationalResources(client, operationId, { limit: 1, cursor: firstPage.page.nextCursor }, context([...baseScopes, 'rdo.relatorios.todos.read']));
  assert.equal(firstPage.page.hasMore, true);
  assert.equal(secondPage.page.hasMore, false);
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
});
