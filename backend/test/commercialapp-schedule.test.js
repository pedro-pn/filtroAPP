import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialAppScheduleDays, proposalDays } from '../src/lib/acompanhamento/commercialapp-schedule.js';
import { commercialAppBudgetSource } from '../src/lib/acompanhamento/access-import.js';
import { canUpgradeLegacyProposal, commercialAppPayloadSchema } from '../src/lib/acompanhamento/comercialapp-bridge.js';

test('prazos do Precifica: schedule enviado tem prioridade e a cópia da proposta cobre revisões antigas', () => {
  assert.equal(proposalDays('30'), 30);
  assert.equal(proposalDays('30 dias corridos'), 30);
  assert.equal(proposalDays('22 dias trabalhados'), 22);
  assert.equal(proposalDays(12), 12);
  assert.equal(proposalDays('a combinar'), null);
  assert.equal(proposalDays(''), null);
  assert.equal(proposalDays('99999'), null);
  assert.deepEqual(commercialAppScheduleDays({ schedule: { calendarDays: 45, workingDays: 33 },
    proposalSnapshot: { permanence: '40', execution: '30' } }), { plannedDays: 45, workedDays: 33 });
  // Revisão recebida antes do campo `schedule`: lê permanência e execução da proposta.
  assert.deepEqual(commercialAppScheduleDays({ proposalSnapshot: { permanence: '40', execution: '30 dias' } }),
    { plannedDays: 40, workedDays: 30 });
  assert.deepEqual(commercialAppScheduleDays({ schedule: { calendarDays: null, workingDays: null },
    proposalSnapshot: { permanence: '40' } }), { plannedDays: 40, workedDays: null });
  assert.deepEqual(commercialAppScheduleDays(null), { plannedDays: null, workedDays: null });

  const source = commercialAppBudgetSource({ externalId: 'ext-1', proposalCode: '5839', revisionNumber: 2,
    salePrice: 1000, plannedTotalCost: 600, expectedMargin: 40,
    snapshot: { schedule: { calendarDays: 45, workingDays: 33 } } });
  assert.equal(source.plannedDays, 45);
  assert.equal(source.workedDays, 33);
});

test('schedule é aceito no contrato e não muda a identidade do conteúdo recebido', () => {
  const base = {
    contractVersion: 1, eventId: '11111111-1111-4111-8111-111111111111', source: 'COMERCIAL_APP',
    proposalId: 'proposal-1', proposalCode: '8700', revisionNumber: 0, projectId: 'project-1',
    nectarOpportunityId: null, approvedAt: '2026-09-30T00:00:00.000Z',
    client: { name: 'Cliente', cnpj: '', contact: '', email: '' }, title: 'Proposta', site: 'Obra',
    scope: [], salePrice: 1500, plannedTotalCost: null, expectedMargin: null, costBreakdown: null,
    proposalSnapshot: { permanence: '45', execution: '33' }
  };
  const withSchedule = commercialAppPayloadSchema.parse({ ...base, schedule: { calendarDays: 45, workingDays: 33 } });
  assert.deepEqual(withSchedule.schedule, { calendarDays: 45, workingDays: 33 });
  assert.throws(() => commercialAppPayloadSchema.parse({ ...base, schedule: { calendarDays: -1, workingDays: 2 } }));
  // Mesmo conteúdo sem e com schedule não é tratado como atualização divergente nem como upgrade.
  assert.equal(canUpgradeLegacyProposal({ snapshot: commercialAppPayloadSchema.parse(base) }, withSchedule), false);
});
