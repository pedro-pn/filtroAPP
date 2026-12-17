import assert from 'node:assert/strict';
import test from 'node:test';

import { assertReportMutable } from '../src/lib/reports/mutability.js';
import { attachServiceClosures, closePendingService, serviceClosureBodySchema, withServiceClosureSelect } from '../src/lib/reports/service-closure.js';

const openService = { id: 'svc-1', finalized: false, extraData: {} };
const signedRdo = { id: 'rdo-1', reportType: 'RDO', sequenceNumber: 12, status: 'SIGNED', reportSignatures: [], services: [openService] };

function clientStub({ count = 1 } = {}) {
  const created = [];
  return {
    created,
    reportServiceClosure: {
      createMany: async args => { created.push(args); return { count }; },
      findUniqueOrThrow: async ({ where }) => ({ ...where, reason: created[0].data[0].reason, closedAt: new Date(), closedBy: null }),
      findMany: async () => [{ reportServiceId: 'svc-1', reason: 'Engano', closedAt: new Date(), closedBy: null }]
    }
  };
}

test('o erro de relatório assinado diz qual relatório está travado', () => {
  assert.throws(() => assertReportMutable(signedRdo), error => error.statusCode === 409 && error.message === 'O RDO 12 já está assinado e não pode mais ser alterado.');
  assert.throws(
    () => assertReportMutable({ ...signedRdo, reportType: 'RTP', sequenceNumber: 3, status: 'APPROVED', reportSignatures: [{ status: 'SIGNED' }] }),
    /^Error: O RTP 3 já recebeu assinatura e não pode mais ser alterado\.$/
  );
  assert.throws(() => assertReportMutable({ status: 'SIGNED' }), /O relatório já está assinado/);
  assert.doesNotThrow(() => assertReportMutable({ ...signedRdo, status: 'APPROVED', reportSignatures: [{ status: 'PENDING' }] }));
});

test('encerrar registra motivo e autor do serviço aberto em RDO assinado', async () => {
  const client = clientStub();
  const closure = await closePendingService(client, { report: signedRdo, serviceId: 'svc-1', reason: 'Lançado por engano', userId: 'adm-1' });
  assert.deepEqual(client.created[0].data, [{ reportServiceId: 'svc-1', reason: 'Lançado por engano', closedByUserId: 'adm-1' }]);
  assert.equal(closure.reason, 'Lançado por engano');
});

test('encerrar recusa RDO editável, serviço finalizado, de outro relatório ou já encerrado', async () => {
  const attempt = (report, { serviceId = 'svc-1', client = clientStub() } = {}) => closePendingService(client, { report, serviceId, reason: 'x', userId: 'adm-1' });
  await assert.rejects(attempt({ ...signedRdo, status: 'APPROVED' }), error => error.statusCode === 409 && /RDO 12 ainda pode ser alterado/.test(error.message));
  await assert.rejects(attempt({ ...signedRdo, services: [{ ...openService, finalized: true }] }), error => error.statusCode === 409 && /já foi finalizado/.test(error.message));
  await assert.rejects(attempt({ ...signedRdo, services: [{ ...openService, finalized: null, extraData: { 'Serviço finalizado?': 'Sim' } }] }), /já foi finalizado/);
  await assert.rejects(attempt(signedRdo, { serviceId: 'svc-2' }), error => error.statusCode === 404);
  await assert.rejects(attempt({ ...signedRdo, reportType: 'RTP' }), error => error.statusCode === 409);
  await assert.rejects(attempt(signedRdo, { client: clientStub({ count: 0 }) }), error => error.statusCode === 409 && /já foi encerrada/.test(error.message));
});

test('o motivo é obrigatório e limitado', () => {
  assert.equal(serviceClosureBodySchema.parse({ reason: '  Engano  ' }).reason, 'Engano');
  assert.equal(serviceClosureBodySchema.safeParse({ reason: '   ' }).success, false);
  assert.equal(serviceClosureBodySchema.safeParse({ reason: 'a'.repeat(501) }).success, false);
});

test('a leitura do encerramento não altera o select original e só consulta RDO assinado', async () => {
  const select = { id: true, services: { select: { id: true } } };
  assert.ok(withServiceClosureSelect(select).services.select.closure);
  assert.equal(select.services.select.closure, undefined);

  assert.equal((await attachServiceClosures(clientStub(), signedRdo)).services[0].closure.reason, 'Engano');
  const untouched = { reportServiceClosure: { findMany: async () => assert.fail('RDO editável não tem encerramento') } };
  const editable = { ...signedRdo, status: 'APPROVED' };
  assert.equal(await attachServiceClosures(untouched, editable), editable);
});
