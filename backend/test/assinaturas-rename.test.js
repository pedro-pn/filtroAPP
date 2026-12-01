import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { apiSimulationDatabase } from './helpers/api-simulation-db.js';

test('renomear por HTTP e PostgreSQL: vale em qualquer status, exceto finalizando, e registra o nome anterior', async t => {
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
  for (const name of ['owner', 'editor', 'reader']) {
    users[name] = await client.user.create({ data: {
      username: name, name, email: `${name}@example.com`, passwordHash: 'test-only', role: 'COLLABORATOR',
      moduleRoles: { create: { module: 'ASSINATURAS', role: 'ASSINATURAS_USER' } }
    } });
    await client.userSession.create({ data: {
      userId: users[name].id, tokenHash: createHash('sha256').update(name).digest('hex'), expiresAt: new Date(Date.now() + 600_000)
    } });
  }
  const create = data => client.signatureDocument.create({ data: {
    ownerUserId: users.owner.id, requesterNameSnapshot: 'Proprietário', originalFileName: 'contrato.pdf', fileSizeBytes: 10, pageCount: 1,
    pageDimensions: [{ page: 1, widthPt: 612, heightPt: 792, rotation: 0 }],
    sourceStoragePath: 'Assinaturas/Documentos/source.pdf', sourceDocumentHash: 'a'.repeat(64), ...data
  } });
  const draft = await create({ title: 'Rascunho' });
  const waiting = await create({ title: 'Aguardando', status: 'AGUARDANDO_ASSINATURAS' });
  const done = await create({ title: 'Concluído', status: 'CONCLUIDO', completedAt: new Date() });
  const archived = await create({ title: 'Arquivado', status: 'CONCLUIDO', completedAt: new Date(), archivedAt: new Date() });
  const finalizing = await create({ title: 'Finalizando', status: 'FINALIZANDO' });
  const deleted = await create({ title: 'Excluído', deletedAt: new Date() });
  await client.signatureDocumentShare.create({ data: { documentId: waiting.id, userId: users.editor.id, permission: 'EDIT' } });
  await client.signatureDocumentShare.create({ data: { documentId: waiting.id, userId: users.reader.id, permission: 'VIEW' } });

  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const rename = async (id, body, actor = 'owner') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/assinaturas/documentos/${id}`, {
      method: 'PATCH', headers: { authorization: `Bearer ${actor}`, 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  };
  const title = async id => (await client.signatureDocument.findUnique({ where: { id }, select: { title: true } })).title;
  const descriptions = async id => (await client.signatureDocumentAuditLog.findMany({ where: { documentId: id }, orderBy: { createdAt: 'asc' } }))
    .map(event => `${event.action}: ${event.description}`);

  await t.test('valida o título', async () => {
    assert.equal((await rename(draft.id, { title: '   ' })).status, 400);
    assert.equal((await rename(draft.id, { title: 'x'.repeat(181) })).status, 400);
    assert.equal((await rename(draft.id, { title: 'Novo', fileName: 'outro.pdf' })).status, 400, 'o nome do arquivo não muda por esta rota');
    assert.equal(await title(draft.id), 'Rascunho');
  });

  await t.test('o dono renomeia rascunho, em andamento, concluído e arquivado', async () => {
    for (const [document, next] of [[draft, 'Contrato revisado'], [waiting, 'Termo de adesão'], [done, 'Aditivo assinado'], [archived, 'Contrato antigo']]) {
      const result = await rename(document.id, { title: `  ${next}  ` });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.deepEqual(result.data, { id: document.id, title: next }, 'resposta não expõe caminhos nem hashes do arquivo');
      assert.equal(await title(document.id), next);
    }
    assert.deepEqual(await descriptions(done.id), ['CONFIGURACAO_ATUALIZADA: Documento renomeado de "Concluído" para "Aditivo assinado".']);
    const file = await client.signatureDocument.findUnique({ where: { id: done.id }, select: { originalFileName: true } });
    assert.equal(file.originalFileName, 'contrato.pdf');
  });

  await t.test('mesmo título não gera novo registro', async () => {
    const result = await rename(done.id, { title: 'Aditivo assinado' });
    assert.equal(result.status, 200);
    assert.equal((await descriptions(done.id)).length, 1);
  });

  await t.test('bloqueia durante a finalização e em documento excluído', async () => {
    const result = await rename(finalizing.id, { title: 'Outro nome' });
    assert.equal(result.status, 409);
    assert.match(result.data.error || result.data.message || '', /finalização/);
    assert.equal(await title(finalizing.id), 'Finalizando');
    assert.equal((await rename(deleted.id, { title: 'Outro nome' })).status, 404);
    assert.equal(await title(deleted.id), 'Excluído');
  });

  await t.test('compartilhado com edição renomeia; só visualização não', async () => {
    assert.equal((await rename(waiting.id, { title: 'Termo pelo editor' }, 'editor')).status, 200);
    assert.equal(await title(waiting.id), 'Termo pelo editor');
    assert.equal((await rename(waiting.id, { title: 'Termo pelo leitor' }, 'reader')).status, 403);
    assert.equal(await title(waiting.id), 'Termo pelo editor');
  });
});
