import assert from 'node:assert/strict';
import test from 'node:test';

import { ReportSignatureStatus, ReportStatus, ReportType, ReportVersionStatus } from '@prisma/client';

import {
  canClientSeeReport,
  isManualClientReleaseActive,
  removedPendingRequiredClientSignatureIds,
  previousRdosSignedForServiceReport,
  projectEmailRecipients,
  releasedServiceReportsAfterRdoSignature,
  sendReleasedServiceReportsEmail
} from '../src/routes/resources/reports.js';
import { processManualReleasedServiceReportEmail } from '../src/routes/resources/report-release-routes.js';
import { markReportsReleasedBySignature } from '../src/lib/reports/client-visibility.js';

function report(overrides = {}) {
  return {
    id: overrides.id || 'report-1',
    projectId: 'project-1',
    reportType: ReportType.RDO,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-20',
    deletedAt: null,
    specialConditions: {},
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'responsavel@example.com',
      clientEmailCc: [],
      deletedAt: null
    },
    ...overrides
  };
}

function byId(reports) {
  return new Map(reports.map(item => [item.id, item]));
}

test('service report stays hidden while any previous project RDO is not signed', () => {
  const firstRdo = report({
    id: 'rdo-1',
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-20'
  });
  const finalRdo = report({
    id: 'rdo-2',
    status: ReportStatus.SIGNED,
    reportDate: '2026-05-21'
  });
  const serviceReport = report({
    id: 'rcpu-1',
    reportType: ReportType.RCPU,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-21',
    specialConditions: { parentRdoId: finalRdo.id }
  });

  const reports = byId([firstRdo, finalRdo, serviceReport]);

  assert.equal(previousRdosSignedForServiceReport(serviceReport, finalRdo, reports), false);
  assert.equal(canClientSeeReport(serviceReport, reports), false);
});

test('service report is visible when parent and all previous project RDOs are signed', () => {
  const firstRdo = report({
    id: 'rdo-1',
    status: ReportStatus.SIGNED,
    reportDate: '2026-05-20'
  });
  const finalRdo = report({
    id: 'rdo-2',
    status: ReportStatus.SIGNED,
    reportDate: '2026-05-21'
  });
  const serviceReport = report({
    id: 'rcpu-1',
    reportType: ReportType.RCPU,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-21',
    specialConditions: { parentRdoId: finalRdo.id }
  });

  const reports = byId([firstRdo, finalRdo, serviceReport]);

  assert.equal(previousRdosSignedForServiceReport(serviceReport, finalRdo, reports), true);
  assert.equal(canClientSeeReport(serviceReport, reports), true);
});

test('manager can release one approved linked service report before its RDO is signed', () => {
  const parent = report({ id: 'rdo-unsigned', status: ReportStatus.APPROVED });
  const releaseTime = new Date('2026-09-24T12:00:00.000Z');
  const released = report({
    id: 'service-released', reportType: ReportType.RLQ, status: ReportStatus.APPROVED,
    specialConditions: { parentRdoId: parent.id },
    clientReleasedAt: releaseTime, updatedAt: releaseTime
  });
  const stillHidden = report({
    id: 'service-hidden', reportType: ReportType.RTP, status: ReportStatus.APPROVED,
    specialConditions: { parentRdoId: parent.id }
  });
  const reports = byId([parent, released, stillHidden]);

  assert.equal(isManualClientReleaseActive(released), true);
  assert.equal(canClientSeeReport(released, reports), true);
  assert.equal(canClientSeeReport(stillHidden, reports), false);
  assert.equal(canClientSeeReport({ ...released, status: ReportStatus.RETURNED }, reports), false);
  assert.equal(canClientSeeReport({ ...released, updatedAt: new Date('2026-09-24T12:01:00.000Z') }, reports), false);
});

test('scanned RDO with signed status releases linked service reports through the normal rule', () => {
  const parent = report({
    id: 'rdo-paper', status: ReportStatus.SIGNED,
    physicalSignedAt: new Date('2026-09-24T12:00:00.000Z')
  });
  const service = report({
    id: 'service-paper', reportType: ReportType.RCPU, status: ReportStatus.APPROVED,
    specialConditions: { parentRdoId: parent.id }
  });
  assert.equal(canClientSeeReport(service, byId([parent, service])), true);
});

test('removed pending signer no longer blocks an existing RDO signature round', () => {
  const oldRound = report({
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'responsavel@example.com',
      clientEmailCc: ['novo@example.com'],
      clientSigners: [{ name: 'Novo signatario', email: 'novo@example.com' }],
      deletedAt: null
    },
    versions: [{
      id: 'version-1',
      status: ReportVersionStatus.ACTIVE,
      signatures: [
        {
          id: 'signature-primary',
          signerEmail: 'responsavel@example.com',
          status: ReportSignatureStatus.SIGNED,
          isRequired: true
        },
        {
          id: 'signature-removed',
          signerEmail: 'removido@example.com',
          status: ReportSignatureStatus.PENDING,
          isRequired: true
        }
      ]
    }]
  });

  assert.deepEqual(removedPendingRequiredClientSignatureIds(oldRound), ['signature-removed']);
});

test('removed pending signer is invalidated when the old round has no current project signer', () => {
  const oldRound = report({
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'novo@example.com',
      clientEmailCc: [],
      clientSigners: [],
      deletedAt: null
    },
    versions: [{
      id: 'version-1',
      status: ReportVersionStatus.ACTIVE,
      signatures: [{
        id: 'signature-old-primary',
        signerEmail: 'antigo@example.com',
        status: ReportSignatureStatus.PENDING,
        isRequired: true
      }]
    }]
  });

  assert.deepEqual(removedPendingRequiredClientSignatureIds(oldRound), ['signature-old-primary']);
});

test('client cannot see approved reports under soft-deleted projects', () => {
  const archivedReport = report({
    status: ReportStatus.APPROVED,
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'responsavel@example.com',
      clientEmailCc: [],
      deletedAt: new Date('2026-05-28T12:00:00.000Z')
    }
  });

  assert.equal(canClientSeeReport(archivedReport, byId([archivedReport])), false);
});

test('signing an earlier RDO reports service documents that become visible', async () => {
  const firstRdo = report({
    id: 'rdo-1',
    status: ReportStatus.SIGNED,
    reportDate: '2026-05-20'
  });
  const finalRdo = report({
    id: 'rdo-2',
    status: ReportStatus.SIGNED,
    reportDate: '2026-05-21'
  });
  const serviceReport = report({
    id: 'rcpu-1',
    reportType: ReportType.RCPU,
    sequenceNumber: 7,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-21',
    specialConditions: { parentRdoId: finalRdo.id }
  });
  const client = {
    report: {
      findMany: async () => [firstRdo, finalRdo, serviceReport]
    }
  };

  const released = await releasedServiceReportsAfterRdoSignature(firstRdo, client);

  assert.deepEqual(released.map(item => ({
    id: item.id,
    projectId: item.projectId,
    reportType: item.reportType,
    sequenceNumber: item.sequenceNumber,
    project: item.project
  })), [{
    id: 'rcpu-1',
    projectId: 'project-1',
    reportType: ReportType.RCPU,
    sequenceNumber: 7,
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1'
    }
  }]);
});

test('signing the last same-day pending RDO releases later service reports by sequence', async () => {
  const sameDate = '2026-05-20';
  const makeRdo = (sequenceNumber, status) => report({
    id: `rdo-${sequenceNumber}`,
    status,
    sequenceNumber,
    reportDate: sameDate
  });
  const makeServiceReport = sequenceNumber => report({
    id: `rcpu-${sequenceNumber}`,
    reportType: ReportType.RCPU,
    sequenceNumber: 100 + sequenceNumber,
    status: ReportStatus.APPROVED,
    reportDate: sameDate,
    specialConditions: { parentRdoId: `rdo-${sequenceNumber}` }
  });

  const beforeLastSignature = [
    makeRdo(1, ReportStatus.SIGNED),
    makeRdo(2, ReportStatus.SIGNED),
    makeRdo(3, ReportStatus.APPROVED),
    ...[4, 5, 6, 7, 8, 9, 10].map(sequenceNumber => makeRdo(sequenceNumber, ReportStatus.SIGNED)),
    ...[3, 4, 5, 6, 7, 8, 9, 10].map(makeServiceReport)
  ];
  const afterLastSignature = beforeLastSignature.map(item => (
    item.id === 'rdo-3' ? { ...item, status: ReportStatus.SIGNED } : item
  ));

  const releaseAfterRdo2 = await releasedServiceReportsAfterRdoSignature(makeRdo(2, ReportStatus.SIGNED), {
    report: {
      findMany: async () => beforeLastSignature
    }
  });
  const releaseAfterRdo3 = await releasedServiceReportsAfterRdoSignature(makeRdo(3, ReportStatus.SIGNED), {
    report: {
      findMany: async () => afterLastSignature
    }
  });

  assert.deepEqual(releaseAfterRdo2.map(item => item.id), []);
  assert.deepEqual(releaseAfterRdo3.map(item => item.id), [
    'rcpu-3',
    'rcpu-4',
    'rcpu-5',
    'rcpu-6',
    'rcpu-7',
    'rcpu-8',
    'rcpu-9',
    'rcpu-10'
  ]);
});

test('project email recipients include primary and cc without duplicates', () => {
  const recipients = projectEmailRecipients({
    clientEmailPrimary: ' Responsavel@Example.com ',
    clientEmailCc: ['copia@example.com', 'responsavel@example.com', 'COPIA@example.com', ''],
    clientSigners: [
      { name: 'Assinante', email: 'assinante@example.com' },
      { name: 'Duplicado', email: 'copia@example.com' }
    ]
  });

  assert.deepEqual(recipients, {
    to: 'responsavel@example.com',
    cc: ['copia@example.com', 'assinante@example.com'],
    recipients: ['responsavel@example.com', 'copia@example.com', 'assinante@example.com']
  });
});

test('released service reports email sends project recipients with pdf attachments', async () => {
  const rdo = report({
    id: 'rdo-1',
    status: ReportStatus.SIGNED,
    sequenceNumber: 12,
    project: {
      id: 'project-1',
      code: 'P-1',
      name: 'Projeto 1',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'responsavel@example.com',
      clientEmailCc: ['copia@example.com'],
      deletedAt: null
    }
  });
  const serviceReport = report({
    id: 'rcpu-1',
    reportType: ReportType.RCPU,
    sequenceNumber: 7,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-21',
    specialConditions: { parentRdoId: rdo.id },
    project: rdo.project
  });
  const sent = [];

  const result = await sendReleasedServiceReportsEmail(rdo, [serviceReport], {
    missingMailerConfig: [],
    mailer: async message => {
      sent.push(message);
      return { messageId: 'mail-1' };
    },
    getPdfDownload: async reportItem => ({
      fileName: `${reportItem.reportType}-${reportItem.sequenceNumber}.pdf`,
      buffer: Buffer.from(`pdf-${reportItem.id}`)
    }),
    client: {}
  });

  assert.deepEqual(result, { ok: true, sentCount: 2, attachmentCount: 1 });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, 'responsavel@example.com');
  assert.equal(sent[1].to, 'copia@example.com');
  assert.match(sent[0].subject, /Relatórios de serviço liberados/);
  assert.equal(sent[0].attachments.length, 1);
  assert.equal(sent[0].attachments[0].filename, 'RCPU-7.pdf');
  assert.equal(sent[0].attachments[0].content.toString(), 'pdf-rcpu-1');
});

test('released service reports email decodes percent-encoded attachment filenames', async () => {
  const rdo = report({
    id: 'rdo-1',
    status: ReportStatus.SIGNED,
    sequenceNumber: 12,
    project: {
      id: 'project-1',
      code: '5719',
      name: 'Ilha Solteira',
      clientCnpj: '12345678000190',
      clientEmailPrimary: 'responsavel@example.com',
      clientEmailCc: [],
      deletedAt: null
    }
  });
  const serviceReport = report({
    id: 'rcpu-1',
    reportType: ReportType.RCPU,
    sequenceNumber: 53,
    status: ReportStatus.APPROVED,
    reportDate: '2026-05-21',
    specialConditions: {
      parentRdoId: rdo.id,
      serviceData: {
        'Equipamento(s)': 'UG01',
        Sistema: 'Unidade hidr%C3%A1ulica do RV'
      }
    },
    project: rdo.project
  });
  const sent = [];

  await sendReleasedServiceReportsEmail(rdo, [serviceReport], {
    missingMailerConfig: [],
    mailer: async message => {
      sent.push(message);
      return { messageId: 'mail-1' };
    },
    getPdfDownload: async () => ({
      fileName: 'Missão 5719 Ilha Solteira - RCPU 53 - UG01 - Unidade hidr%C3%A1ulica do RV.pdf',
      buffer: Buffer.from('pdf-rcpu-1')
    }),
    client: {}
  });

  assert.equal(
    sent[0].attachments[0].filename,
    'Missão 5719 Ilha Solteira - RCPU 53 - UG01 - Unidade hidráulica do RV.pdf'
  );
});

test('manual release email identifies the manager action and sends the PDF to registered addresses', async () => {
  const rdo = report({ id: 'rdo-1', sequenceNumber: 12, project: {
    code: 'P-1', name: 'Projeto 1', clientEmailPrimary: 'responsavel@example.com',
    clientEmailCc: ['copia@example.com']
  } });
  const service = report({ id: 'service-1', reportType: ReportType.RLQ, sequenceNumber: 3,
    specialConditions: { parentRdoId: rdo.id }, project: rdo.project });
  const sent = [];

  const result = await sendReleasedServiceReportsEmail(rdo, [service], {
    manualRelease: true,
    missingMailerConfig: [],
    client: {},
    mailer: async message => { sent.push(message); },
    getPdfDownload: async () => ({ fileName: 'RLQ-3.pdf', buffer: Buffer.from('pdf-service-1') })
  });

  assert.deepEqual(result, { ok: true, sentCount: 2, attachmentCount: 1 });
  assert.deepEqual(sent.map(message => message.to), ['responsavel@example.com', 'copia@example.com']);
  assert.match(sent[0].text, /liberado para o cliente pelo gestor/);
  assert.doesNotMatch(sent[0].text, /Com a assinatura/);
  assert.match(sent[0].html, /RDO vinculado/);
  assert.equal(sent[0].attachments[0].content.toString(), 'pdf-service-1');
});

test('manual release delivery skips reports revoked before background processing', async () => {
  const releasedAt = new Date('2026-09-24T12:00:00.000Z');
  const parent = report({ id: 'rdo-1' });
  const service = report({ id: 'service-1', reportType: ReportType.RLQ,
    clientReleasedAt: releasedAt, updatedAt: releasedAt,
    specialConditions: { parentRdoId: parent.id } });
  const client = { report: { findUnique: async ({ where }) => where.id === service.id ? service : parent } };
  const calls = [];
  const sendEmail = async (...args) => { calls.push(args); };

  await processManualReleasedServiceReportEmail(service.id, releasedAt, { client, sendEmail });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], parent);
  assert.deepEqual(calls[0][1], [service]);
  assert.equal(calls[0][2].manualRelease, true);

  service.clientReleasedAt = null;
  await processManualReleasedServiceReportEmail(service.id, releasedAt, { client, sendEmail });
  assert.equal(calls.length, 1);
});

test('lista do gestor marca só o relatório de serviço já liberado pela assinatura dos RDOs', async () => {
  const rdo = (id, day, status) => report({ id, status, reportDate: `2026-05-${day}` });
  const service = (id, parentRdoId, overrides = {}) => report({
    id, reportType: ReportType.RCPU, specialConditions: { parentRdoId }, ...overrides
  });
  const rdos = [
    rdo('rdo-1', '20', ReportStatus.SIGNED),
    rdo('rdo-2', '21', ReportStatus.APPROVED),
    rdo('rdo-3', '22', ReportStatus.SIGNED)
  ];
  const queries = [];
  const client = { report: { findMany: async args => {
    queries.push(args);
    const [{ id: { in: parentIds } }] = args.where.OR;
    return rdos.filter(item => parentIds.includes(item.id) || item.status !== ReportStatus.SIGNED);
  } } };
  const items = [
    rdos[0],
    service('assinado', 'rdo-1'),
    service('rdo-pendente', 'rdo-2'),
    service('anterior-pendente', 'rdo-3'),
    service('em-revisao', 'rdo-1', { status: ReportStatus.PENDING }),
    service('sem-pai', 'rdo-excluido'),
    service('somente-servico', undefined, { specialConditions: { serviceOnly: true } })
  ];

  const marked = await markReportsReleasedBySignature(items, client, { previousRdosSignedForServiceReport });
  assert.deepEqual(marked.map(item => item.id), items.map(item => item.id));
  assert.deepEqual(marked.filter(item => item.releasedBySignature).map(item => item.id), ['assinado']);
  assert.equal(queries.length, 1);

  rdos[1].status = ReportStatus.SIGNED;
  const afterSignature = await markReportsReleasedBySignature(items, client, { previousRdosSignedForServiceReport });
  assert.deepEqual(afterSignature.filter(item => item.releasedBySignature).map(item => item.id), ['assinado', 'rdo-pendente', 'anterior-pendente']);

  queries.length = 0;
  await markReportsReleasedBySignature([rdos[0]], client, { previousRdosSignedForServiceReport });
  assert.equal(queries.length, 0);
});
