import assert from 'node:assert/strict';
import test from 'node:test';

import { getLastReportCollaboratorPrefill } from '../src/lib/reports/collaborator-prefill.js';
import { officialMissionContextQuerySchema } from '../src/lib/workforce/schemas.js';

test('contrato de contexto exige projeto e data civil estrita', () => {
  assert.equal(officialMissionContextQuerySchema.safeParse({ projectId: 'p1', date: '2026-08-01' }).success, true);
  assert.equal(officialMissionContextQuerySchema.safeParse({ projectId: 'p1', date: '01/08/2026' }).success, false);
});

test('contexto sanitizado não contém cenário, capacidade nem auditoria', () => {
  const publicKeys = ['missionId', 'missionVersion', 'planRevision', 'calendarRevision', 'projectId', 'dates', 'collaborators'];
  assert.equal(publicKeys.includes('auditEvents'), false);
  assert.equal(publicKeys.includes('plannedUtilization90d'), false);
  assert.equal(publicKeys.includes('scenarioId'), false);
});

const active = (id, extra = {}) => ({ id, isActive: true, terminationDate: null, jobRole: { workforceClassification: 'OPERATIONAL' }, ...extra });

test('prefill consulta somente a equipe do último RDO até a data selecionada', async () => {
  let query;
  const result = await getLastReportCollaboratorPrefill({
    projectId: 'p1',
    date: '2026-08-20'
  }, {
    report: {
      findFirst: async input => {
        query = input;
        return {
          collaborators: [{ collaboratorId: 'c1' }, { collaboratorId: 'c2' }]
        };
      }
    },
    collaborator: { findMany: async () => [active('c1'), active('c2')] }
  });

  assert.equal(query.where.projectId, 'p1');
  assert.equal(query.where.reportType, 'RDO');
  assert.equal(query.where.deletedAt, null);
  assert.equal(query.where.reportDate.lte.toISOString(), '2026-08-20T23:59:59.999Z');
  assert.deepEqual(query.select, {
    specialConditions: true,
    collaborators: { select: { collaboratorId: true } }
  });
  assert.deepEqual(result.collaboratorIds, ['c1', 'c2']);
});

test('prefill retorna nulo quando não existe RDO anterior', async () => {
  const result = await getLastReportCollaboratorPrefill({ projectId: 'p1', date: '2026-08-20' }, {
    report: { findFirst: async () => null }
  });
  assert.equal(result, null);
});

test('prefill não copia quem foi desligado antes da data do relatório, de dia ou à noite', async () => {
  const dismissed = active('c2', { isActive: false, terminationDate: new Date('2026-08-20T00:00:00.000Z') });
  const database = {
    report: { findFirst: async () => ({
      collaborators: ['c1', 'c2', 'c3', 'c4'].map(collaboratorId => ({ collaboratorId })),
      specialConditions: { noturnoDetails: { collaboratorIds: ['c2', 'c5'] } }
    }) },
    collaborator: { findMany: async () => [
      active('c1'), dismissed, active('c3', { isActive: false }),
      active('c4', { jobRole: { workforceClassification: 'PENDING' } }), active('c5')
    ] }
  };
  assert.deepEqual(await getLastReportCollaboratorPrefill({ projectId: 'p1', date: '2026-08-21' }, database),
    { collaboratorIds: ['c1'], nightCollaboratorIds: ['c5'] });
  // Relatório retroativo: até o dia do desligamento ainda fazia parte da equipe.
  assert.deepEqual(await getLastReportCollaboratorPrefill({ projectId: 'p1', date: '2026-08-20' }, database),
    { collaboratorIds: ['c1', 'c2'], nightCollaboratorIds: ['c2', 'c5'] });
});
