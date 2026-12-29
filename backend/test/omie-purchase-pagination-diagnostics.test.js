import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPurchaseSnapshot } from '../src/lib/omie/purchase-snapshot.js';

const row = id => ({ codigo_lancamento_omie: id, codigo_projeto: 'fake-project', privateContent: 'not-for-logs' });
const response = (rows, extra = {}) => ({ pagina: 1, total_de_paginas: 1, total_de_registros: rows.length,
  registros: rows.length, conta_pagar_cadastro: rows, ...extra });
const snapshot = (call, existing = []) => readPurchaseSnapshot({ call, linked: new Map(), categoryNames: new Map(),
  existing, requestDelayMs: 0, wait: async () => {}, now: () => 0 });
const event = warn => {
  assert.equal(warn.mock.callCount(), 1);
  const [message] = warn.mock.calls[0].arguments;
  assert.match(message, /paginação rejeitada/);
  assert.doesNotMatch(message, /not-for-logs|fake-project|malformed-secret/);
  return JSON.parse(message.slice(message.indexOf('{')));
};

for (const [reason, invalid, expected] of [
  ['returned_page_mismatch', { pagina: '2' }, { returnedPage: 2 }],
  ['invalid_total_records', { total_de_registros: 'malformed-secret' }, { totalRecords: null }],
  ['invalid_total_pages', { total_de_paginas: null }, { totalPages: null }],
  ['missing_rows_array', { conta_pagar_cadastro: { privateContent: 'malformed-secret' } }, { actualRecords: null }],
  ['record_count_mismatch', { registros: 2 }, { declaredRecords: 2, actualRecords: 1 }],
  ['inconsistent_page_bounds', { total_de_paginas: 0 }, { totalPages: 0 }]
]) test(`registra somente metadados: ${reason}`, async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  await assert.rejects(snapshot(async () => response([row(1)], invalid)), /versão anterior preservada/);
  assert.deepEqual(event(warn), { reason, stage: 'scan', requestedPage: 1, requestedSize: 100,
    returnedPage: 1, totalPages: 1, totalRecords: 1, declaredRecords: 1, actualRecords: 1, ...expected });
});

test('distingue sondagem sobreposta rejeitada da varredura principal', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  await assert.rejects(snapshot(async (_path, _method, params) => {
    if (params.registros_por_pagina !== 100) return response([row(1)], { registros: 0 });
    return response([row(params.pagina === 1 ? 1 : 3)], { pagina: params.pagina, total_de_registros: 2, total_de_paginas: 2 });
  }, [{ omieId: '2' }]), /versão anterior preservada/);
  assert.deepEqual(event(warn), { reason: 'record_count_mismatch', stage: 'overlap', requestedPage: 1, requestedSize: 99,
    returnedPage: 1, totalPages: 1, totalRecords: 1, declaredRecords: 0, actualRecords: 1 });
});

test('identifica confirmação do fim rejeitada e preserva o erro', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  let calls = 0;
  await assert.rejects(snapshot(async (_path, _method, params) => {
    if (params.pagina === 2) throw Object.assign(new Error('Página não existe mais'), { status: 400 });
    if (++calls === 1) return response([row(1)], { total_de_registros: 2, total_de_paginas: 2 });
    return response([row(1)], { pagina: 'malformed-secret' });
  }), /versão anterior preservada/);
  // A leitura intencional da primeira página também pode emitir aviso de espera.
  const diagnostics = warn.mock.calls.filter(c => /paginação rejeitada/.test(c.arguments[0]));
  assert.equal(diagnostics.length, 1);
  assert.doesNotMatch(diagnostics[0].arguments[0], /malformed-secret|not-for-logs/);
  assert.deepEqual(JSON.parse(diagnostics[0].arguments[0].slice(diagnostics[0].arguments[0].indexOf('{'))), {
    reason: 'returned_page_mismatch', stage: 'confirm_end', requestedPage: 1, requestedSize: 100,
    returnedPage: null, totalPages: 1, totalRecords: 1, declaredRecords: 1, actualRecords: 1 });
});
