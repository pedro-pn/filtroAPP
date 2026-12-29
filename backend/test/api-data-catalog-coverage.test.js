import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { API_DATA_DOMAINS, CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS, flattenDataCatalogModels } from '../src/lib/api-credentials/data-catalog.js';
import { OPERATIONAL_RESOURCES } from '../src/lib/api-credentials/operational-resources.js';

test('performance cache markers remain infrastructure without external API access', () => {
  assert.ok(CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS.some(item => item.model === 'PerformanceReadRevision'));
  assert.equal(flattenDataCatalogModels().some(item => item.model === 'PerformanceReadRevision'), false);
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'PerformanceReadRevision'), false);
});

test('executable catalog classifies every one of the 206 business Prisma models exactly once', async () => {
  const schema = await readFile(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const prismaModels = [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(match => match[1]);
  const excluded = new Set(CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS.map(item => item.model));
  const businessModels = prismaModels.filter(model => !excluded.has(model));
  const catalogModels = flattenDataCatalogModels().map(item => item.model);
  assert.equal(API_DATA_DOMAINS.length, 20);
  assert.equal(businessModels.length, 206);
  assert.equal(new Set(catalogModels).size, catalogModels.length);
  assert.deepEqual([...catalogModels].sort(), [...businessModels].sort());
  const invoiceModel = flattenDataCatalogModels().find(item => item.model === 'OmieInvoice');
  assert.equal(invoiceModel.domainCode, 'omie');
  assert.equal(invoiceModel.availability, 'AVAILABLE');
  for (const item of flattenDataCatalogModels()) {
    assert.ok(['AVAILABLE', 'PLANNED', 'SENSITIVE', 'RESERVED', 'PROHIBITED'].includes(item.availability));
    assert.ok(item.domainCode);
  }
});

test('Conecta RH bookkeeping stays reserved without generic external read access', () => {
  const models = flattenDataCatalogModels();
  for (const name of ['ConectaRhAggregate', 'ConectaRhReceipt', 'ConectaRhPerson', 'ConectaRhSyncState']) {
    const model = models.find(item => item.model === name);
    assert.equal(model?.domainCode, 'people-access');
    assert.equal(model?.availability, 'RESERVED');
    assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === name), false);
  }
});

test('equipment technical standards remain reserved in the external API catalog', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'EquipmentTechnicalStandard');
  assert.equal(model?.domainCode, 'equipment');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'EquipmentTechnicalStandard'), false);
});

test('notification events and per-user reads remain reserved without external API access', () => {
  const models = flattenDataCatalogModels();
  for (const name of ['NotificationEvent', 'NotificationRead']) {
    const model = models.find(item => item.model === name);
    assert.equal(model?.domainCode, 'operations');
    assert.equal(model?.availability, 'RESERVED');
    assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === name), false);
  }
});

test('signature batches, document shares and shared invite credentials are classified without external API access', () => {
  const models = flattenDataCatalogModels();
  for (const [name, availability] of [['SignatureDocumentBatch', 'SENSITIVE'], ['SignatureDocumentShare', 'RESERVED'], ['SignatureInviteGroup', 'RESERVED']]) {
    const model = models.find(item => item.model === name);
    assert.equal(model?.domainCode, 'standalone-signatures');
    assert.equal(model?.availability, availability);
    assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === name), false);
  }
});

test('RDO public access credentials remain prohibited in the external API catalog', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ReportClientAccess');
  assert.equal(model?.domainCode, 'authentication');
  assert.equal(model?.availability, 'PROHIBITED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ReportClientAccess'), false);
  const domain = API_DATA_DOMAINS.find(item => item.code === 'authentication');
  assert.deepEqual(domain.candidateScopes, []);
  assert.deepEqual(domain.includedFields, []);
});

test('commercial app proposals stay sensitive and delivery records stay reserved', () => {
  const models = flattenDataCatalogModels();
  const proposal = models.find(item => item.model === 'CommercialAppProposal');
  const delivery = models.find(item => item.model === 'CommercialAppDelivery');
  assert.equal(proposal?.domainCode, 'commercial');
  assert.equal(proposal?.availability, 'SENSITIVE');
  assert.equal(delivery?.domainCode, 'commercial');
  assert.equal(delivery?.availability, 'RESERVED');
  const receipt = models.find(item => item.model === 'CommercialAppReceipt');
  assert.equal(receipt?.domainCode, 'commercial');
  assert.equal(receipt?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => ['CommercialAppProposal', 'CommercialAppDelivery', 'CommercialAppReceipt'].includes(item.model)), false);
});

test('weekly execution reviews remain reserved in the external API catalog', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ProjectExecutionWeeklyReview');
  assert.equal(model?.domainCode, 'workforce-planning');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ProjectExecutionWeeklyReview'), false);
});

test('archived remobilization cycles remain reserved without generic external read access', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ProjectWorkflowCycle');
  assert.equal(model?.domainCode, 'workforce-planning');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ProjectWorkflowCycle'), false);
});

test('weekly mission targets remain reserved in the external API catalog', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'MissionWeeklyProgressTarget');
  assert.equal(model?.domainCode, 'project-tracking');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'MissionWeeklyProgressTarget'), false);
});

test('mission presentation snapshots remain reserved, without external API access', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ProjectPresentationCopy');
  assert.equal(model?.domainCode, 'project-tracking');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ProjectPresentationCopy'), false);
});

test('historical service reports are classified without publishing external API access', () => {
  const historicalModel = flattenDataCatalogModels().find(item => item.model === 'HistoricalServiceReport');
  assert.equal(historicalModel?.domainCode, 'rdo');
  assert.equal(historicalModel.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'HistoricalServiceReport'), false);
  assert.equal(CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS.some(item => item.model === 'HistoricalServiceReport'), false);
});

test('customer project systems remain reserved, without external API access', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ProjectServiceSystem');
  assert.equal(model?.domainCode, 'commercial');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ProjectServiceSystem'), false);
});

test('report measurement links remain reserved, without external API access', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ReportMeasurementLink');
  assert.equal(model?.domainCode, 'rdo');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ReportMeasurementLink'), false);
  assert.equal(CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS.some(item => item.model === 'ReportMeasurementLink'), false);
});

test('data book documents and revisions remain reserved in the external API catalog', () => {
  for (const name of ['ProjectDatabook', 'ProjectDatabookRevision']) {
    const model = flattenDataCatalogModels().find(item => item.model === name);
    assert.equal(model?.domainCode, 'rdo');
    assert.equal(model?.availability, 'RESERVED');
    assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === name), false);
  }
});

test('report PDF attachments remain reserved in the external API catalog', () => {
  const model = flattenDataCatalogModels().find(item => item.model === 'ReportPdfAttachment');
  assert.equal(model?.domainCode, 'rdo');
  assert.equal(model?.availability, 'RESERVED');
  assert.equal(OPERATIONAL_RESOURCES.some(item => item.model === 'ReportPdfAttachment'), false);
  assert.equal(CATALOG_EXCLUDED_INFRASTRUCTURE_MODELS.some(item => item.model === 'ReportPdfAttachment'), false);
});

test('weekly allocation review records remain reserved without external API access', () => {
  const names = ['AllocationReviewWeek', 'AllocationReviewWeekEvent', 'AllocationReviewRow', 'AllocationReviewDay', 'AllocationReviewDayProject', 'AllocationReviewVisit', 'AllocationReviewAbsenceAlert'];
  for (const name of names) {
    const model = flattenDataCatalogModels().find(item => item.model === name);
    assert.equal(model?.domainCode, 'time-attendance', name);
    assert.equal(model?.availability, 'RESERVED', name);
  }
});
