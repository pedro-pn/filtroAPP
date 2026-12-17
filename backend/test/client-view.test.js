import assert from 'node:assert/strict';
import test from 'node:test';

import { clientProjectView, clientReportView, reportSignatureView, reportViewForRole } from '../src/lib/reports/client-view.js';

const report = {
  id: 'r1', projectId: 'p1', reportType: 'RDO', sequenceNumber: 7, status: 'SIGNED', reportDate: '2026-12-01', updatedAt: 'u', clientReleasedAt: 'u',
  campoNovo: 'interno', pendingDerivedTypes: ['x'], _count: { pdfAttachments: 2 },
  project: { id: 'p1', code: 'C1', name: 'Projeto', clientSigners: [{ email: 'a@example.com' }], campoNovo: 'interno', operator: { name: 'Líder' } },
  createdBy: { id: 'u1', name: 'Autor', email: 'autor@example.com', role: 'COLLABORATOR', collaborator: { id: 'c9', name: 'Autor do cadastro', campoNovo: 'interno' } },
  collaborators: [{ collaboratorId: 'c1', roleNameSnapshot: 'x', collaborator: { id: 'c1', name: 'Pessoa', code: '1', campoNovo: 'interno' } }],
  services: [{
    id: 's1', serviceType: 'limpeza', system: 'S1', finalized: true, campoNovo: 'interno',
    equipment: { id: 'e1', code: 'EQ', name: 'Equipamento', campoNovo: 'interno' }, extraData: { Sistema: 'S1', __serviceLinkKey: 'interno' }
  }],
  reportSignatures: [{ id: 'a1', signerName: 'Cliente', signerEmail: 'a@example.com', status: 'SIGNED', campoNovo: 'interno' }],
  clientReviews: [{ id: 'v1', action: 'APPROVED', comment: 'ok', campoNovo: 'interno', clientUser: { id: 'u2', name: 'Cliente', username: 'interno' } }],
  specialConditions: {
    standby: true, internalStandby: true, internalStandbyDetails: { motivo: 'interno' }, campoNovo: 'interno',
    serviceData: { Sistema: 'S1', __ongoingKey: 'interno' },
    __leaderSnapshot: { name: 'interno' }, __editOriginalSnapshot: { x: 'interno' }, __clientRejectedAt: '2026-12-02',
    __manualUpload: { uploadedAt: '2026-12-01', requiresSignature: true, campoNovo: 'interno' },
    noturnoDetails: { enabled: true, collaboratorIds: ['c1'], colaboradores: [{ id: 'c1', name: 'Pessoa', role: 'Técnico', campoNovo: 'interno' }], campoNovo: 'interno' },
    resolvedCollaborators: [{ id: 'c1', name: 'Pessoa', role: 'Técnico', shift: 'Diurno', campoNovo: 'interno' }]
  }
};

test('o cliente recebe o que o portal mostra e nada que não esteja na lista', () => {
  const view = clientReportView(report);
  assert.doesNotMatch(JSON.stringify(view), /interno|campoNovo|internalStandby/);
  assert.equal(view.project.code, 'C1');
  assert.deepEqual(view.project.clientSigners, [{ email: 'a@example.com' }]);
  assert.deepEqual(view.createdBy, { id: 'u1', name: 'Autor', collaborator: { id: 'c9', name: 'Autor do cadastro' } });
  assert.deepEqual(view.collaborators, [{ collaboratorId: 'c1', collaborator: { id: 'c1', name: 'Pessoa' } }]);
  assert.deepEqual(view.services[0].equipment, { id: 'e1', code: 'EQ', name: 'Equipamento' });
  assert.deepEqual(view.services[0].extraData, { Sistema: 'S1' });
  assert.equal(view.reportSignatures[0].signerEmail, 'a@example.com');
  assert.deepEqual(view.clientReviews[0].clientUser, { id: 'u2', name: 'Cliente' });
  assert.deepEqual(view.specialConditions, {
    standby: true, __clientRejectedAt: '2026-12-02', serviceData: { Sistema: 'S1' },
    __manualUpload: { uploadedAt: '2026-12-01', requiresSignature: true },
    noturnoDetails: { enabled: true, collaboratorIds: ['c1'], colaboradores: [{ name: 'Pessoa', role: 'Técnico' }] },
    resolvedCollaborators: [{ id: 'c1', name: 'Pessoa', role: 'Técnico', shift: 'Diurno' }]
  });
  // A tela compara as duas datas para dizer que a liberação foi individual.
  assert.equal(view.clientReleasedAt, view.updatedAt);
  assert.equal(report.specialConditions.internalStandby, true, 'o original não muda');
});

test('só o perfil CLIENT recebe a visão reduzida', () => {
  for (const role of ['MANAGER', 'COORDINATOR', 'COLLABORATOR']) assert.equal(reportViewForRole(role, report), report);
  assert.notEqual(reportViewForRole('CLIENT', report), report);
});

test('campos ausentes ou nulos não quebram a visão', () => {
  assert.deepEqual(clientReportView({ id: 'r2', specialConditions: null, createdBy: null, project: null }), {
    id: 'r2', specialConditions: null, createdBy: null, project: null
  });
  assert.equal(clientReportView(null), null);
  assert.equal(clientProjectView(null), null);
  assert.deepEqual(reportSignatureView({ id: 'a1', status: 'PENDING', outro: 1 }), { id: 'a1', status: 'PENDING' });
});
