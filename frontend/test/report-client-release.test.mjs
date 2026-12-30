import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/utils/reportClientRelease.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { canToggleReportClientRelease } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const service = {
  id: 's1', reportType: 'RCPU', status: 'APPROVED', specialConditions: { parentRdoId: 'rdo-1' },
  project: { clientCnpj: '00000000000000', managerOnly: false }
};

test('liberação individual some depois que a assinatura dos RDOs entrega o relatório', () => {
  assert.equal(canToggleReportClientRelease(service), true);
  assert.equal(canToggleReportClientRelease({ ...service, releasedBySignature: true }), false);
  // Também não há o que revogar, mesmo que tenha sido liberado individualmente antes.
  assert.equal(canToggleReportClientRelease({ ...service, releasedBySignature: true, clientReleasedAt: 'u', updatedAt: 'u' }), false);
});

test('liberação individual exige relatório de serviço aprovado, vinculado e com cliente', () => {
  for (const change of [
    { reportType: 'RDO' },
    { status: 'PENDING' },
    { specialConditions: { serviceOnly: true, parentRdoId: 'rdo-1' } },
    { specialConditions: {} },
    { project: { clientCnpj: null } },
    { project: { clientCnpj: '00000000000000', managerOnly: true } }
  ]) assert.equal(canToggleReportClientRelease({ ...service, ...change }), false);
});
