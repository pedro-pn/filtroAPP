import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { z } from 'zod';

import { makeProjectWorkflowSchemas } from '../../shared/schemas/project-workflow.js';

test('remobilização exige versão, justificativa e datas válidas em ordem, sem correção ou campos extras', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  const payload = { action: 'remobilize', version: 4, reason: 'Nova etapa contratada',
    plannedMobilizationDate: '2026-12-10', plannedExecutionStartDate: '2026-12-11', plannedExecutionEndDate: '2026-12-20' };
  assert.deepEqual(patch.parse(payload), payload);
  for (const change of [{ version: undefined }, { reason: ' ' }, { plannedMobilizationDate: '2026-02-30' },
    { plannedExecutionStartDate: undefined }, { plannedExecutionEndDate: '2026-12-09' },
    { plannedMobilizationDate: '2026-12-12' }, { correctionStage: 'PREPARATION' }, { force: true }]) {
    assert.equal(patch.safeParse({ ...payload, ...change }).success, false, JSON.stringify(change));
  }
});

test('conversão administrativa exige versão, motivo e uma etapa do fluxo resumido', () => {
  const { convertLegacySummary, patch } = makeProjectWorkflowSchemas(z);
  const payload = { version: 2, stage: 'FINISHED', reason: '  Projeto já concluído.  ' };
  assert.deepEqual(convertLegacySummary.parse(payload), { ...payload, reason: 'Projeto já concluído.' });
  for (const invalid of [
    { ...payload, version: undefined }, { ...payload, version: 0 },
    { ...payload, reason: '   ' }, { ...payload, reason: 'x'.repeat(1001) },
    { ...payload, stage: 'HANDOVER' }, { ...payload, stage: 'PREPARATION' },
    { ...payload, force: true }
  ]) assert.equal(convertLegacySummary.safeParse(invalid).success, false);
  assert.equal(patch.safeParse({ action: 'stage', version: 2, stage: 'FINISHED', legacySummaryEntryStage: 'FINISHED' }).success, false);
});

test('pré-job aceita não aplicável sem exigir datas e mantém a validação dos campos', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  for (const notApplicable of [true, false]) {
    const payload = { action: 'pre_job', version: 1, notApplicable };
    assert.deepEqual(patch.parse(payload), payload);
  }
  for (const notApplicable of [null, 'true', 1]) {
    assert.equal(patch.safeParse({ action: 'pre_job', version: 1, notApplicable }).success, false);
  }
  assert.equal(patch.safeParse({ action: 'pre_job', version: 1 }).success, false);
  assert.equal(patch.safeParse({ action: 'pre_job', notApplicable: true }).success, false);
  assert.equal(patch.safeParse({ action: 'pre_job', version: 1, scheduledDate: '2026-09-10' }).success, true);
  assert.equal(patch.safeParse({ action: 'pre_job', version: 1, notApplicable: false, scheduledDate: '2026-09-10', completedDate: '2026-09-09' }).success, false);
});

test('mobilização exige uma data efetiva válida e aceita correção de etapa', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  assert.equal(patch.safeParse({ action: 'mobilization', version: 1, mobilizationDate: '2026-09-10', correctionStage: 'MOBILIZATION' }).success, true);
  for (const mobilizationDate of [null, '', '2026-02-30', undefined]) {
    assert.equal(patch.safeParse({ action: 'mobilization', version: 1, mobilizationDate }).success, false);
  }
});

test('entrada em execução exige confirmação do início real e outras etapas não recebem essa data', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  const payload = { action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-10', operatorId: 'collaborator-1' };
  assert.deepEqual(patch.parse(payload), payload);
  for (const startDate of [undefined, null, '', '2026-02-30']) {
    const result = patch.safeParse({ ...payload, startDate });
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, ['startDate']);
  }
  assert.equal(patch.safeParse({ action: 'stage', version: 1, stage: 'MOBILIZATION' }).success, true);
  assert.equal(patch.safeParse({ ...payload, stage: 'MOBILIZATION' }).success, false);
  assert.equal(patch.safeParse({ ...payload, operatorId: undefined }).success, true, 'a equipe elegível é validada pelo serviço');
  for (const operatorId of [null, '', '   ']) {
    const result = patch.safeParse({ ...payload, operatorId });
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, ['operatorId']);
  }
  assert.equal(patch.safeParse({ action: 'stage', version: 1, stage: 'MOBILIZATION', operatorId: 'collaborator-1' }).success, false);
});

test('router de gestão fica sob autenticação do Efetivo e valida todas as entradas com Zod', () => {
  const parent = fs.readFileSync(new URL('../src/routes/resources/efetivo.js', import.meta.url), 'utf8');
  const router = fs.readFileSync(new URL('../src/routes/efetivo-project-workflow.js', import.meta.url), 'utf8');
  assert.ok(parent.indexOf('router.use(requireAuth)') < parent.indexOf("router.use('/project-workflow'"));
  assert.match(router, /schemas\.list\.parse\(req\.query\)/);
  assert.match(router, /schemas\.start\.parse\(req\.body\)/);
  assert.match(router, /schemas\.patch\.parse\(req\.body\)/);
  assert.match(router, /executionSchemas\.reportTargets\.parse\(req\.body\)/);
  assert.match(router, /executionSchemas\.deviationCreate\.parse\(req\.body\)/);
  assert.match(router, /executionSchemas\.deviationStatus\.parse\(req\.body\)/);
  assert.match(router, /getProjectCloseoutDashboard/);
  assert.match(router, /requireEfetivoManager/);
  assert.match(router, /requireEfetivoViewer/);
});

test('entrada em execução valida os destinatários juntos e preserva clientes sem o novo campo', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  const payload = { action: 'stage', version: 1, stage: 'EXECUTION', startDate: '2026-09-10' };
  assert.equal(patch.safeParse(payload).success, true);
  const reportRecipients = {
    clientEmailPrimary: ' Cliente@Example.com ', clientEmailCc: ['ana@example.com'],
    clientSigners: [{ email: 'ana@example.com', firstName: 'Ana', lastName: 'Silva', signsServiceReports: false }]
  };
  const parsed = patch.parse({ ...payload, reportRecipients });
  assert.equal(parsed.reportRecipients.clientEmailPrimary, 'cliente@example.com');
  assert.equal(parsed.reportRecipients.clientSigners[0].signsServiceReports, false);
  for (const invalid of [
    { ...reportRecipients, clientEmailPrimary: '' },
    { ...reportRecipients, clientEmailCc: ['invalido'] },
    { ...reportRecipients, clientSigners: [{ ...reportRecipients.clientSigners[0], lastName: '' }] },
    { ...reportRecipients, clientEmailCc: [] }
  ]) assert.equal(patch.safeParse({ ...payload, reportRecipients: invalid }).success, false);
  assert.equal(patch.safeParse({ action: 'stage', version: 1, stage: 'MOBILIZATION', reportRecipients }).success, false);
});

test('contrato de desmobilização recebe a mobilização do cronograma sem quebrar clientes anteriores', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  assert.equal(patch.safeParse({
    action: 'demobilization', version: 1, mobilizationDate: '2026-09-10', returnDate: '2026-09-22'
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'demobilization', version: 1, returnDate: '2026-09-22'
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'demobilization', version: 1, mobilizationDate: null, returnDate: '2026-09-22'
  }).success, false);
});

test('contrato valida o planejamento estruturado de insumos e logística', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  assert.equal(patch.safeParse({
    action: 'supply_plan', version: 1, defined: true,
    items: [{ id: 'stock-item-1', stockItemId: 'item-1', type: 'FILTRO', name: 'Filtro 10 µm', unitLabel: 'un', requiredQuantity: 4, requestedAt: null, purchasedAt: null }]
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'supply_plan', version: 1, defined: true, items: []
  }).success, false);
  assert.equal(patch.safeParse({
    action: 'supply_plan', version: 1, defined: true,
    items: [{ id: 'custom-1', stockItemId: null, type: 'PRODUTO_QUIMICO', name: 'Produto especial', unitLabel: 'L', requiredQuantity: 2, requestedAt: null, purchasedAt: '2026-09-12' }]
  }).success, false);
  assert.equal(patch.safeParse({
    action: 'logistics_plan', version: 1,
    vehicleRequired: true, vehicleQuantity: null, vehicleType: null,
    freightRequired: null,
    lodgingRequired: true, lodgingPeopleCount: null, lodgingExpectedDate: '2026-09-20', lodgingRequested: null,
    lodgingRequestedAt: null, lodgingCompletedAt: null
  }).success, true);
});

test('contrato vincula líder e planejador e aceita exceções auditáveis de reserva', () => {
  const { start, patch } = makeProjectWorkflowSchemas(z);
  assert.equal(start.safeParse({
    leaderUserId: 'leader-1', plannerUserId: 'planner-1', plannedMobilizationDate: '2026-10-20'
  }).success, true);
  assert.equal(start.safeParse({
    leaderUserId: 'leader-1', plannerUserId: 'planner-1'
  }).success, true);
  assert.equal(start.safeParse({
    leaderUserId: 'leader-1', plannedMobilizationDate: '2026-10-20'
  }).success, false);
  assert.equal(patch.safeParse({
    action: 'settings', version: 1, plannedMobilizationDate: null
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'analysis_criticality', version: 1, isCritical: false
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'analysis_criticality', version: 1, isCritical: true, preparationLeadTimeDays: 45
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'analysis_criticality', version: 1, isCritical: true, preparationLeadTimeDays: 14
  }).success, false);
  assert.equal(patch.safeParse({
    action: 'equipment_plan', version: 2, defined: true,
    selections: [{
      categoryId: 'category-1', equipmentIds: ['equipment-1'],
      exceptions: [{ equipmentId: 'equipment-1', reason: 'Uso coordenado com o outro projeto.' }]
    }]
  }).success, true);
  assert.equal(patch.safeParse({
    action: 'equipment_plan', version: 2, defined: true,
    selections: [{
      categoryId: 'category-1', equipmentIds: ['equipment-1'],
      exceptions: [{ equipmentId: 'equipment-2', reason: 'Equipamento fora da seleção.' }]
    }]
  }).success, false);
});

test('destinatários exigem e-mail principal válido, cópias válidas e nome dos assinantes selecionados', () => {
  const { patch } = makeProjectWorkflowSchemas(z);
  const base = { action: 'report_recipients', version: 1, clientEmailPrimary: ' Cliente@Example.com ' };
  assert.equal(patch.parse(base).clientEmailPrimary, 'cliente@example.com');
  assert.equal(patch.safeParse({ ...base, clientEmailPrimary: '' }).success, false);
  assert.equal(patch.safeParse({ ...base, clientEmailPrimary: 'sem-email' }).success, false);
  assert.equal(patch.safeParse({ ...base, clientEmailCc: ['invalido'] }).success, false);
  const copy = { ...base, clientEmailCc: ['copia@example.com'] };
  assert.equal(patch.safeParse(copy).success, true, 'cópia não precisa assinar');
  const signer = { email: 'copia@example.com', firstName: 'Ana', lastName: 'Silva' };
  assert.equal(patch.safeParse({ ...copy, clientSigners: [signer] }).success, true);
  assert.equal(patch.safeParse({ ...copy, clientSigners: [{ ...signer, lastName: '' }] }).success, false);
  assert.equal(patch.safeParse({ ...copy, clientSigners: [{ ...signer, email: 'outro@example.com' }] }).success, false);
  assert.equal(patch.safeParse({ ...copy, clientSigners: [signer, signer] }).success, false);
});
