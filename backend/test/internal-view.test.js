import assert from 'node:assert/strict';
import test from 'node:test';

import { projectView } from '../src/lib/projects/project-view.js';
import { internalReportView, reportViewForRole } from '../src/lib/reports/internal-view.js';

const leader = { name: 'Responsável', role: 'Técnico', signatureImage: 'interno' };
const user = { id: 'u1', name: 'Pessoa', email: 'interno', role: 'MANAGER', collaborator: { id: 'c1', name: 'Pessoa do cadastro' } };
const report = {
  id: 'r1', status: 'PENDING', reviewNotes: 'Corrigir horário', services: [{ id: 's1', extraData: { __serviceLinkKey: 'k' } }],
  createdBy: user, reviewedBy: user, zapsignDocToken: 'interno', zapsignSignerToken: 'interno', versions: [{ sourcePdfUrl: 'interno' }],
  project: { id: 'p1', code: 'C1', contractCode: 'CT', operator: { id: 'c2', ...leader }, authorizedUsers: [{ userId: 'u1' }], campoNovo: 'interno' },
  reportSignatures: [{ id: 'a1', signerName: 'Cliente', signerEmail: 'a@example.com', status: 'SIGNED', tokenHash: 'interno', ipAddress: 'interno', userAgent: 'interno' }],
  specialConditions: {
    internalStandby: true, __leaderSnapshot: leader, serviceData: { Sistema: 'S1' },
    __editOriginalSnapshot: { status: 'APPROVED', specialConditions: { noturno: true, __leaderSnapshot: leader } }
  }
};

test('a tela interna recebe o relatório sem a assinatura do líder, os e-mails e os dados técnicos da assinatura', () => {
  const original = structuredClone(report);
  const view = internalReportView(report);
  const person = { id: 'u1', name: 'Pessoa', collaborator: { id: 'c1', name: 'Pessoa do cadastro' } };
  const snapshot = { name: 'Responsável', role: 'Técnico' };
  assert.deepEqual(view, {
    id: 'r1', status: 'PENDING', reviewNotes: 'Corrigir horário', services: report.services, createdBy: person, reviewedBy: person,
    project: { id: 'p1', code: 'C1', contractCode: 'CT', operator: { id: 'c2', ...snapshot }, authorizedUsers: [{ userId: 'u1' }] },
    reportSignatures: [{ id: 'a1', signerName: 'Cliente', signerEmail: 'a@example.com', status: 'SIGNED' }],
    specialConditions: {
      internalStandby: true, __leaderSnapshot: snapshot, serviceData: { Sistema: 'S1' },
      __editOriginalSnapshot: { status: 'APPROVED', specialConditions: { noturno: true, __leaderSnapshot: snapshot } }
    }
  });
  assert.deepEqual(report, original, 'o original não muda');
});

test('cada perfil recebe a própria visão; o recado da devolução é só interno', () => {
  for (const role of ['MANAGER', 'COORDINATOR', 'COLLABORATOR']) {
    assert.deepEqual(reportViewForRole(role, report), internalReportView(report));
  }
  const client = reportViewForRole('CLIENT', report);
  assert.equal('reviewNotes' in client, false);
  assert.equal('internalStandby' in client.specialConditions, false);
});

test('relatório e projeto sem os campos opcionais passam como estão', () => {
  for (const item of [{ id: 'r1' }, { id: 'r1', specialConditions: null, project: null, createdBy: null }, { id: 'r1', specialConditions: { __leaderSnapshot: null } }]) {
    assert.deepEqual(internalReportView(item), item);
  }
  assert.equal(internalReportView(null), null);
  assert.equal(projectView(null), null);
  assert.deepEqual(projectView({ id: 'p1', operator: null, proposalPercentage: 50 }), { id: 'p1', operator: null });
});
