import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { documentSituation, evaluateCollaboratorDocuments } from '../src/lib/conecta-rh/document-fit-rules.js';
import { makeProjectWorkflowSchemas } from '../../shared/schemas/project-workflow.js';
import { normalizeCollaboratorDocumentRequirements, normalizeDocumentTypeCode } from '../../shared/modules/collaborator-documents.js';

const nr35 = { typeCode: 'NR-35', title: 'NR-35 Trabalho em altura', status: 'VALID', issuedOn: '2026-01-10', expiresOn: '2026-12-20', hasNoExpiry: false };
const aso = { typeCode: 'ASO', title: 'ASO', status: 'VALID', issuedOn: '2026-06-01', expiresOn: null, hasNoExpiry: true };
const requirements = [{ typeCode: 'NR-35', title: 'NR-35' }, { typeCode: 'ASO', title: 'ASO' }];

test('apto quando todo documento exigido vale no período inteiro (vencimento inclusivo)', () => {
  assert.deepEqual(evaluateCollaboratorDocuments([nr35, aso], requirements, '2026-12-10', '2026-12-20'), { fit: true, unmet: [] });
});

test('documento que vence durante o período não torna a pessoa apta', () => {
  const result = evaluateCollaboratorDocuments([nr35, aso], requirements, '2026-12-10', '2026-12-21');
  assert.equal(result.fit, false);
  assert.deepEqual(result.unmet, [{ typeCode: 'NR-35', title: 'NR-35', situation: 'EXPIRES_DURING' }]);
});

test('ausência, vencimento, revogação e pendência aparecem como motivo', () => {
  assert.equal(documentSituation([aso], 'NR-35', '2026-12-10'), 'MISSING');
  assert.equal(documentSituation([nr35], 'NR-35', '2026-12-21'), 'EXPIRED');
  assert.equal(documentSituation([{ ...nr35, status: 'REVOKED' }], 'NR-35', '2026-12-10'), 'REVOKED');
  assert.equal(documentSituation([{ ...nr35, status: 'PENDING' }], 'NR-35', '2026-12-10'), 'PENDING');
  assert.equal(documentSituation([{ ...nr35, expiresOn: null }], 'NR-35', '2026-12-10'), 'UNKNOWN');
});

test('com mais de um item do mesmo tipo vale o melhor, e o código ignora caixa e espaços', () => {
  const renewed = { ...nr35, issuedOn: '2026-12-01', expiresOn: '2028-12-01' };
  assert.equal(documentSituation([{ ...nr35, status: 'REVOKED' }, renewed], ' nr-35 ', '2026-12-10', '2027-02-01'), 'VALID');
});

test('sem exigência cadastrada o resultado é indefinido, não apto', () => {
  assert.deepEqual(evaluateCollaboratorDocuments([nr35], [], '2026-12-10'), { fit: null, unmet: [] });
});

test('lista do projeto: normaliza código, remove repetidos e preserva nulo como "não informado"', () => {
  assert.equal(normalizeCollaboratorDocumentRequirements(null), null);
  assert.deepEqual(normalizeCollaboratorDocumentRequirements([]), []);
  assert.deepEqual(normalizeCollaboratorDocumentRequirements([
    { typeCode: 'nr-35', title: 'NR-35', category: 'TRAINING' },
    { typeCode: 'NR-35 ', title: 'Repetido', category: 'TRAINING' },
    { typeCode: 'CBSP', title: '', category: 'OUTRA' }
  ]), [
    { typeCode: 'NR-35', title: 'NR-35', category: 'TRAINING' },
    { typeCode: 'CBSP', title: 'CBSP', category: null }
  ]);
  assert.equal(normalizeDocumentTypeCode('  nr   33 '), 'NR 33');
});

test('ação collaborator_documents do fluxo valida tamanho e repetição', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  const base = { action: 'collaborator_documents', version: 3 };
  assert.equal(patch.safeParse({ ...base, items: [] }).success, true);
  assert.equal(patch.safeParse({ ...base, items: [{ typeCode: 'NR-35', title: 'NR-35', category: 'TRAINING' }] }).success, true);
  const repeated = patch.safeParse({ ...base, items: [{ typeCode: 'NR-35', title: 'A' }, { typeCode: 'nr-35', title: 'B' }] });
  assert.equal(repeated.success, false);
  assert.match(JSON.stringify(repeated.error.issues), /uma única vez/);
  assert.equal(patch.safeParse({ ...base, items: [{ typeCode: 'NR-35', title: 'NR-35', category: 'OUTRA' }] }).success, false);
});
