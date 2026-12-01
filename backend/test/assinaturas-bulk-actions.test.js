import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { applyBulkDocumentAction, MAX_BULK_DOCUMENTS } from '../src/lib/assinaturas/service.js';
import { apiSimulationDatabase } from './helpers/api-simulation-db.js';

function silentLogger() {
  const entries = [];
  const write = payload => entries.push(payload);
  return { entries, info: write, error: write };
}

function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

test('ação em lote valida a ação, remove ids repetidos e limita a quantidade', async () => {
  const calls = [];
  const operations = { arquivar: async (_client, id, owner) => { calls.push([id, owner]); } };
  const logger = silentLogger();
  await assert.rejects(applyBulkDocumentAction({}, 'owner', { action: 'apagar', documentIds: ['a'] }, { operations, logger }), error => error.statusCode === 400);
  await assert.rejects(applyBulkDocumentAction({}, 'owner', { action: 'arquivar', documentIds: [' ', ''] }, { operations, logger }), /pelo menos um documento/);
  const tooMany = Array.from({ length: MAX_BULK_DOCUMENTS + 1 }, (_, index) => `doc-${index}`);
  await assert.rejects(applyBulkDocumentAction({}, 'owner', { action: 'arquivar', documentIds: tooMany }, { operations, logger }), /no máximo/);
  assert.equal(calls.length, 0);

  const result = await applyBulkDocumentAction({}, 'owner', { action: 'arquivar', documentIds: ['a', ' a ', 'b'] }, { operations, logger });
  assert.deepEqual(result, { action: 'arquivar', succeeded: ['a', 'b'], failed: [] });
  assert.deepEqual(calls, [['a', 'owner'], ['b', 'owner']]);
});

test('falha em um documento não interrompe os demais e erro interno não vaza detalhes', async () => {
  const logger = silentLogger();
  const operations = {
    excluir: async (_client, id) => {
      if (id === 'finalizando') throw httpError('Aguarde a finalização do documento antes de excluí-lo.', 409);
      if (id === 'quebrado') throw new Error('connection terminated: host db-interno');
    }
  };
  const result = await applyBulkDocumentAction({}, 'owner', { action: 'excluir', documentIds: ['ok-1', 'finalizando', 'quebrado', 'ok-2'] }, { operations, logger });
  assert.deepEqual(result.succeeded, ['ok-1', 'ok-2']);
  assert.deepEqual(result.failed, [
    { id: 'finalizando', error: 'Aguarde a finalização do documento antes de excluí-lo.' },
    { id: 'quebrado', error: 'Não foi possível concluir a ação neste documento.' }
  ]);
  const serialized = JSON.stringify(logger.entries);
  assert.doesNotMatch(serialized, /db-interno|ok-1|quebrado/, 'logs não carregam mensagem interna nem ids');
  assert.ok(logger.entries.some(entry => entry.event === 'documents.bulk' && entry.completed === 2 && entry.found === 4));
});

test('ações em lote por HTTP e PostgreSQL: arquivar, restaurar e excluir só documentos do proprietário', async t => {
  const database = await apiSimulationDatabase();
  const { client } = database;
  t.after(() => database.close());
  const stub = (target, method, implementation) => {
    const previous = target[method];
    target[method] = implementation;
    t.after(() => { target[method] = previous; });
  };
  for (const model of ['user', 'userSession', 'signatureDocument', 'signatureDocumentShare', 'signatureDocumentSigner', 'signatureDocumentField', 'signatureDocumentAuditLog', 'signatureDocumentBatch']) {
    for (const method of ['findUnique', 'findFirst', 'findMany', 'create', 'update', 'upsert', 'delete', 'deleteMany', 'createMany', 'updateMany', 'count']) {
      stub(prisma[model], method, (...args) => client[model][method](...args));
    }
  }
  stub(prisma, '$transaction', (...args) => client.$transaction(...args));

  const users = {};
  for (const name of ['owner', 'viewer', 'without-module']) {
    users[name] = await client.user.create({ data: {
      username: name, name, email: `${name}@example.com`, passwordHash: 'test-only', role: 'COLLABORATOR',
      ...(name !== 'without-module' ? { moduleRoles: { create: { module: 'ASSINATURAS', role: 'ASSINATURAS_USER' } } } : {})
    } });
    await client.userSession.create({ data: {
      userId: users[name].id, tokenHash: createHash('sha256').update(name).digest('hex'), expiresAt: new Date(Date.now() + 600_000)
    } });
  }
  const documentData = {
    ownerUserId: users.owner.id, requesterNameSnapshot: 'Proprietário', originalFileName: 'contrato.pdf', fileSizeBytes: 10, pageCount: 1,
    pageDimensions: [{ page: 1, widthPt: 612, heightPt: 792, rotation: 0 }],
    sourceStoragePath: 'Assinaturas/Documentos/source.pdf', sourceDocumentHash: 'a'.repeat(64)
  };
  const create = data => client.signatureDocument.create({ data: { ...documentData, ...data } });
  const draft = await create({ title: 'Rascunho' });
  const done = await create({ title: 'Concluído', status: 'CONCLUIDO', completedAt: new Date() });
  const finalizing = await create({ title: 'Finalizando', status: 'FINALIZANDO' });
  const batch = await client.signatureDocumentBatch.create({ data: { ownerUserId: users.owner.id } });
  const batchDocuments = [await create({ title: 'Lote 1', batchId: batch.id }), await create({ title: 'Lote 2', batchId: batch.id })];
  const foreign = await create({ title: 'Do visualizador', ownerUserId: users.viewer.id });
  await client.signatureDocumentShare.create({ data: { documentId: foreign.id, userId: users.owner.id, permission: 'EDIT' } });

  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const bulk = async (body, actor = 'owner') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/assinaturas/documentos/acoes-em-lote`, {
      method: 'POST', headers: { authorization: `Bearer ${actor}`, 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  };
  const state = async id => client.signatureDocument.findUnique({ where: { id }, select: { archivedAt: true, deletedAt: true } });
  const events = async id => (await client.signatureDocumentAuditLog.findMany({ where: { documentId: id }, orderBy: { createdAt: 'asc' } })).map(event => event.action);

  await t.test('valida corpo e permissão do módulo', async () => {
    assert.equal((await bulk({ action: 'apagar', documentIds: [draft.id] })).status, 400);
    assert.equal((await bulk({ action: 'arquivar', documentIds: [] })).status, 400);
    assert.equal((await bulk({ action: 'arquivar', documentIds: [draft.id], extra: true })).status, 400);
    assert.equal((await bulk({ action: 'arquivar', documentIds: [draft.id] }, 'without-module')).status, 403);
    assert.equal((await state(draft.id)).archivedAt, null);
  });

  await t.test('arquiva os documentos do dono e informa os que não puderam ser arquivados', async () => {
    const ids = [draft.id, done.id, ...batchDocuments.map(document => document.id), finalizing.id, foreign.id, 'inexistente'];
    const result = await bulk({ action: 'arquivar', documentIds: ids });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.deepEqual(result.data.succeeded, [draft.id, done.id, ...batchDocuments.map(document => document.id)]);
    assert.deepEqual(result.data.failed.map(item => item.id), [finalizing.id, foreign.id, 'inexistente']);
    assert.match(result.data.failed[0].error, /finalização/);
    assert.equal(result.data.failed[1].error, 'Documento não encontrado.', 'compartilhado com edição não autoriza arquivar');
    for (const id of result.data.succeeded) assert.ok((await state(id)).archivedAt);
    assert.equal((await state(foreign.id)).archivedAt, null);
    assert.equal((await state(finalizing.id)).archivedAt, null);
    assert.deepEqual(await events(draft.id), ['DOCUMENTO_ARQUIVADO'], 'cada documento recebe a própria auditoria');
  });

  await t.test('restaura os arquivados e é idempotente', async () => {
    const result = await bulk({ action: 'restaurar', documentIds: [draft.id, done.id, done.id] });
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { action: 'restaurar', succeeded: [draft.id, done.id], failed: [] });
    assert.equal((await state(draft.id)).archivedAt, null);
    const again = await bulk({ action: 'restaurar', documentIds: [draft.id] });
    assert.deepEqual(again.data.failed, []);
    assert.deepEqual(await events(draft.id), ['DOCUMENTO_ARQUIVADO', 'DOCUMENTO_RESTAURADO']);
  });

  await t.test('exclui logicamente, inclusive arquivados, e não toca em documento de outro usuário', async () => {
    const ids = [draft.id, done.id, batchDocuments[0].id, foreign.id];
    const result = await bulk({ action: 'excluir', documentIds: ids });
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.succeeded, [draft.id, done.id, batchDocuments[0].id]);
    assert.deepEqual(result.data.failed.map(item => item.id), [foreign.id]);
    for (const id of result.data.succeeded) assert.ok((await state(id)).deletedAt);
    assert.equal((await state(foreign.id)).deletedAt, null);
    assert.equal((await state(batchDocuments[1].id)).deletedAt, null, 'excluir um PDF do lote preserva os demais');
    assert.ok((await events(done.id)).includes('DOCUMENTO_EXCLUIDO'));
    const repeated = await bulk({ action: 'excluir', documentIds: [draft.id] });
    assert.deepEqual(repeated.data.failed, [{ id: draft.id, error: 'Documento não encontrado.' }]);
  });
});
