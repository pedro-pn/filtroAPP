import assert from 'node:assert/strict';
import test from 'node:test';

import { REPORT_WRITE_TRANSACTION_OPTIONS } from '../src/routes/resources/reports.js';

// Prisma encerra a transação interativa em 5 s e desiste de abri-la em 2 s.
// A edição de RDO de 08/12/2026 levou 7 s com o pool saturado e falhou (P2028).
const PRISMA_DEFAULT_TIMEOUT_MS = 5_000;
const PRISMA_DEFAULT_MAX_WAIT_MS = 2_000;

test('report write transactions outlast a saturated pool instead of expiring at the Prisma default', () => {
  assert.ok(REPORT_WRITE_TRANSACTION_OPTIONS.timeout >= 6 * PRISMA_DEFAULT_TIMEOUT_MS);
  assert.ok(REPORT_WRITE_TRANSACTION_OPTIONS.maxWait >= 5 * PRISMA_DEFAULT_MAX_WAIT_MS);
  assert.ok(Object.isFrozen(REPORT_WRITE_TRANSACTION_OPTIONS));
});
