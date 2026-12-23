import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const url = process.env.MAINTENANCE_EDITS_TEST_DATABASE_URL;

// LibreOffice de mentira: gera um PDF mínimo, ou falha quando o arquivo "falha" existe.
const FAKE_OFFICE = `#!/bin/bash
[ -f "$(dirname "$0")/falha" ] && exit 1
while [ $# -gt 0 ]; do case "$1" in --outdir) out="$2"; shift;; *.docx) src="$1";; esac; shift; done
printf '%%PDF-1.4\\n%%%%EOF\\n%20s' ' ' > "$out/$(basename "\${src%.docx}").pdf"
`;

test('PostgreSQL: edição de manutenção concluída passa por aprovação e deixa trilha', { skip: !url }, async t => {
  assert.match(new URL(url).pathname, /_test$/);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'maintenance-edits-'));
  const office = path.join(dir, 'office');
  await writeFile(office, FAKE_OFFICE);
  await chmod(office, 0o755);
  Object.assign(process.env, { DATABASE_URL: url, REPORTS_DIR: dir, LIBREOFFICE_BINARY: office });
  const { default: router } = await import('../src/routes/resources/operational-reports.js');
  const { default: db } = await import('../src/lib/prisma.js');
  const { listNotifications } = await import('../src/lib/notifications/center.js');
  const { default: sharp } = await import('sharp');
  const key = `edicao-${Date.now()}`;
  const ids = { users: [], reports: [] };
  t.after(async () => {
    await db.notificationEvent.deleteMany({ where: { kind: { startsWith: 'MAINTENANCE_EDIT_' } } });
    await db.report.deleteMany({ where: { id: { in: ids.reports } } });
    await db.maintenanceRecord.deleteMany({ where: { equipment: { code: { startsWith: key } } } });
    await db.companyEquipment.deleteMany({ where: { code: { startsWith: key } } });
    await db.equipmentCategory.deleteMany({ where: { systemKey: key } });
    await db.maintenanceProfile.deleteMany({ where: { key } });
    await db.collaborator.deleteMany({ where: { code: { startsWith: key } } });
    await db.jobRole.deleteMany({ where: { normalizedKey: key } });
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
    await db.$disconnect();
    await rm(dir, { recursive: true, force: true });
  });

  const call = (method, route, user, { params = {}, body } = {}) => new Promise(resolve => {
    const layer = router.stack.find(item => item.route?.path === route && item.route.methods[method]);
    assert.ok(layer, `${method} ${route}`);
    let code = 200;
    const done = value => resolve({ code, value });
    const res = {
      status(value) { code = value; return this; },
      setHeader() {},
      json: value => done(JSON.parse(JSON.stringify(value))),
      send: done
    };
    layer.route.stack.at(-1).handle({ method, path: route, params, body, query: {}, auth: { user } }, res,
      error => resolve({ code: error.statusCode || 500, error: error.message }));
  });
  const ok = (result, code = 200) => { assert.equal(result.code, code, result.error); return result.value; };

  const makeUser = async (name, accountType = 'INTERNAL') => {
    const row = await db.user.create({ data: { username: `${key}-${name}`, name, email: `${key}-${name}@example.test`, passwordHash: 'x', role: 'COLLABORATOR', accountType } });
    ids.users.push(row.id);
    return { id: row.id, name, accountType, isActive: true, role: 'COLLABORATOR', moduleRoles: [], reportEmissionPermissions: ['MAINTENANCE'] };
  };
  const author = await makeUser('Autor');
  const other = await makeUser('Colega');
  const admin = await makeUser('Admin', 'ADMIN');
  const profile = await db.maintenanceProfile.create({ data: { key, name: key, items: { create: [{ label: 'Pintura', order: 1 }, { label: 'Limpeza', order: 2 }] } }, include: { items: { orderBy: { order: 'asc' } } } });
  const category = await db.equipmentCategory.create({ data: { systemKey: key, name: key, maintenanceProfileId: profile.id } });
  const equipment = await db.companyEquipment.create({ data: { code: `${key}-1`, name: 'Bomba', categoryId: category.id } });
  const jobRole = await db.jobRole.create({ data: { name: key, normalizedKey: key } });
  const people = await Promise.all(['Ana', 'Bruno'].map(name => db.collaborator.create({ data: { code: `${key}-${name}`, name, jobRoleId: jobRole.id } })));
  const card = { equipmentId: equipment.id, selectedServiceIds: [profile.items[0].id], observations: 'original', thirdPartyServices: [], photos: [], removePhotoIds: [] };
  const photo = {
    fileName: 'foto.png', mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${(await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).png().toBuffer()).toString('base64')}`
  };
  const kinds = async user => (await listNotifications({ user }, { limit: 50 })).items.filter(item => item.kind.startsWith('MAINTENANCE_EDIT_'));

  await t.test('avulsa: a versão publicada só muda na aprovação', async () => {
    const created = ok(await call('post', '/maintenance', author, { body: { ...card, maintenanceDate: '2026-12-10' } }), 201);
    const params = { id: created.id };
    const edit = body => call('put', '/maintenance/:id', author, { params, body: { ...card, maintenanceDate: '2026-12-10', ...body } });
    const trail = async () => ok(await call('get', '/maintenance/:id/edit-requests', author, { params }));
    const decide = (user, id, body) => call('patch', '/maintenance/edit-requests/:id', user, { params: { id }, body });

    assert.equal((await edit({})).code, 400, 'sem alteração não vira pedido');
    const requested = ok(await edit({ observations: 'corrigida', selectedServiceIds: [profile.items[1].id], photos: [photo] }), 202);
    assert.equal(requested.status, 'APPROVED');
    assert.equal(requested.pendingEdit, true);
    assert.equal(requested.observations, 'original');
    assert.equal(requested.document.id, created.document.id, 'o PDF publicado não muda');
    assert.equal((await edit({ observations: 'outra' })).code, 409, 'uma edição pendente por vez');

    const [pending] = await trail();
    assert.deepEqual(pending.changes, [
      { field: 'Serviços realizados', before: 'Pintura', after: 'Limpeza' },
      { field: 'Observações', before: 'original', after: 'corrigida' },
      { field: 'Fotos adicionadas', before: '', after: '1' }
    ]);
    assert.equal(pending.requestedByName, 'Autor');
    const bytes = ok(await call('get', '/maintenance/edit-requests/:id/photos/:token', admin, { params: { id: pending.id, token: pending.photos[0].id } }));
    assert.ok(Buffer.isBuffer(bytes));
    assert.deepEqual((await kinds(admin)).map(item => item.kind), ['MAINTENANCE_EDIT_PENDING']);
    assert.deepEqual(await kinds(author), []);
    assert.equal((await decide(author, pending.id, { status: 'APPROVED' })).code, 403);
    assert.equal((await decide(other, pending.id, { status: 'CANCELED' })).code, 403);

    // Duas aprovações ao mesmo tempo: só uma aplica.
    const both = await Promise.all([decide(admin, pending.id, { status: 'APPROVED' }), decide(admin, pending.id, { status: 'APPROVED' })]);
    assert.deepEqual(both.map(item => item.code).sort(), [200, 409]);
    const approved = both.find(item => item.code === 200).value;
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.observations, 'corrigida');
    assert.equal(approved.photos.length, 1);
    assert.equal(approved.pendingEdit, false);
    assert.equal(approved.automaticallyConcluded, true);
    assert.notEqual(approved.document.id, created.document.id);
    assert.deepEqual(await kinds(admin), []);
    assert.deepEqual((await kinds(author)).map(item => item.title), ['Edição de manutenção aprovada']);

    // Recusa exige motivo, mantém o registro e apaga a foto proposta.
    ok(await edit({ observations: 'recusar', photos: [photo] }), 202);
    const [toReject] = await trail();
    const stored = (await db.maintenanceEditRequest.findUnique({ where: { id: toReject.id } })).payload.photos[0].storagePath;
    assert.ok(existsSync(path.join(dir, stored)));
    await assert.rejects(async () => { const result = await decide(admin, toReject.id, { status: 'REJECTED' }); if (result.error) throw new Error(result.error); }, /motivo da recusa/);
    ok(await decide(admin, toReject.id, { status: 'REJECTED', notes: 'Data errada' }));
    assert.equal(existsSync(path.join(dir, stored)), false);
    ok(await edit({ observations: 'cancelar' }), 202);
    ok(await decide(author, (await trail())[0].id, { status: 'CANCELED' }));
    const history = await trail();
    assert.deepEqual(history.map(item => [item.status, item.decidedByName, item.decisionNotes]), [
      ['CANCELED', 'Autor', null], ['REJECTED', 'Admin', 'Data errada'], ['APPROVED', 'Admin', null]
    ]);
    assert.equal(ok(await call('get', '/maintenance/:id', author, { params })).observations, 'corrigida');

    // PDF falhou depois da aprovação: fica pendente, sem brecha para editar direto.
    await writeFile(path.join(dir, 'falha'), '');
    ok(await edit({ observations: 'sem pdf' }), 202);
    const failed = ok(await decide(admin, (await trail())[0].id, { status: 'APPROVED' }));
    assert.equal(failed.status, 'PENDING');
    assert.equal(failed.awaitingDocument, true);
    assert.equal((await edit({ observations: 'direto' })).code, 409);
    rmSync(path.join(dir, 'falha'));
    const concluded = ok(await call('patch', '/maintenance/:id/status', author, { params, body: { status: 'APPROVED' } }));
    assert.equal(concluded.observations, 'sem pdf');
    assert.ok(concluded.document);
  });

  await t.test('RDO 5002: equipe, manutenção incluída e excluída entram na trilha', async () => {
    const body = {
      kind: 'MAINTENANCE', reportDate: '2031-03-10', arrivalTime: '07:00', departureTime: '16:00', lunchBreak: '01:00:00',
      collaboratorIds: [people[0].id], nightShift: { enabled: false, collaboratorIds: [] }, overtimeReason: 'teste',
      dailyDescription: 'Atividades', maintenanceRecords: [card], chemicalCleanings: []
    };
    const created = ok(await call('post', '/', author, { body }), 201);
    ids.reports.push(created.id);
    const params = { id: created.id };
    const old = created.maintenanceRecords[0];
    ok(await call('put', '/:id', author, { params, body: {
      ...body, departureTime: '16:30', collaboratorIds: people.map(item => item.id),
      maintenanceRecords: [{ ...card, observations: 'nova', photos: [photo] }]
    } }), 202);
    const published = ok(await call('get', '/:id', author, { params }));
    assert.deepEqual(published.maintenanceRecords.map(item => item.id), [old.id]);
    assert.equal(published.departureTime, '16:00');
    const [pending] = ok(await call('get', '/:id/edit-requests', admin, { params }));
    const field = name => pending.changes.find(item => item.field === name);
    assert.deepEqual(field('Saída'), { field: 'Saída', before: '16:00', after: '16:30' });
    assert.deepEqual(field('Equipe'), { field: 'Equipe', before: 'Ana', after: 'Ana\nBruno' });
    assert.equal(field(`Nova manutenção ${equipment.code} · Observações`).after, 'nova');
    assert.equal(field(`Manutenção excluída ${equipment.code} · Observações`).before, 'original');
    const approved = ok(await call('patch', '/maintenance/edit-requests/:id', admin, { params: { id: pending.id }, body: { status: 'APPROVED' } }));
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.collaborators.length, 2);
    assert.equal(approved.maintenanceRecords.length, 1);
    assert.equal(approved.maintenanceRecords[0].photos.length, 1);
    assert.ok(approved.maintenanceRecords[0].document);
    assert.equal(approved.maintenanceRecords[0].createdBy.id, author.id, 'a autoria continua de quem editou');
  });
});
