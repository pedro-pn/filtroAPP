import { collaboratorVisibilityWhere } from '../collaborators/workforce-policy.js';
import { workforceVisibilityClasses } from '../collaborators/workforce-visibility-context.js';
import { z } from 'zod';
import { projectChannelWhere } from '../projects/distribution.js';
import { createHash } from 'node:crypto';
import { hasIntegrationScopes, makeOperationalReadQuerySchema } from '../../../../shared/schemas/integration-api.js';
import { IntegrationApiError } from '../../middleware/api-request-context.js';
import { createSignedCursor, readSignedCursor, stableJson } from './cursor.js';
import { getOperationalResource } from './operational-resources.js';
import { enrichOperationalRows, serializeOperationalResource } from './operational-serialization.js';
import { reportAttachmentWhere } from './extended-operational-resources.js';
import { loadProjectResponsibleRows } from './project-responsibles.js';
import { listIntegrationEvents } from './event-feed.js';

import { loadInvoiceRows } from './invoice-rows.js';
import { listManagementResources } from './management-service.js';
import { projectServicesQuerySchema } from './project-services-contract.js';

const querySchema = makeOperationalReadQuerySchema(z);

export function prepareOperationalQuery(operationId, input, context) {
  let resource = getOperationalResource(operationId);
  if (!resource) throw new IntegrationApiError(400, 'UNKNOWN_OPERATION', 'Operação indisponível.');
  if (!hasIntegrationScopes(resource, context.scopes)) throw new IntegrationApiError(403, 'INSUFFICIENT_SCOPE', 'A credencial não possui a permissão necessária.');
  if (operationId === 'acompanhamento.projects.services.list') {
    const { updated_since, ...canonical } = projectServicesQuerySchema.parse(input);
    input = updated_since ? { ...canonical, updatedSince: updated_since } : canonical;
  }
  const query = querySchema.parse(input);
  if (resource.conditionalScope && context.scopes.has(resource.conditionalScope)) {
    resource = { ...resource, fields: { ...resource.fields, ...resource.conditionalFields } };
  }
  if (resource.model === 'Report') {
    const allStates = context.scopes.has('rdo.relatorios.todos.read');
    if (query.status && !allStates) throw new IntegrationApiError(403, 'INSUFFICIENT_SCOPE', 'O filtro de status exige rdo.relatorios.todos.read.');
    const allStatesWhere = { status: { in: ['PENDING', 'RETURNED', 'APPROVED', 'SIGNED'] }, deletedAt: null, project: { deletedAt: null } };
    // reportFilter recorta a coleção (ex.: só RDOs com recusa) e vale também com todos os estados.
    if (allStates) resource = { ...resource,
      fields: { ...resource.fields, ...resource.conditionalFields },
      select: { ...resource.select, ...Object.fromEntries(Object.keys(resource.conditionalFields || {}).map(field => [field, true])) },
      where: resource.reportFilter ? { AND: [allStatesWhere, resource.reportFilter] } : allStatesWhere
    };
  }
  for (const [scope, extra] of Object.entries(resource.scopedFields || {})) {
    if (context.scopes.has(scope)) resource = { ...resource,
      fields: { ...resource.fields, ...extra.fields }, select: { ...resource.select, ...extra.select } };
  }
  if (Object.keys(query).some(key => !resource.queryParams.includes(key))) {
    throw new IntegrationApiError(400, 'UNKNOWN_PARAMETER', 'Parâmetro não disponível nesta operação.');
  }
  const max = Math.min(context.maxPageSize || 100, 500);
  query.limit ??= Math.min(100, max);
  if (query.limit > max) throw new IntegrationApiError(400, 'INVALID_LIMIT', `O limite por página deve estar entre 1 e ${max}.`);
  if (!['ALL', 'SELECTED'].includes(context.projectAccessMode)
    || (context.projectAccessMode === 'SELECTED' && !context.projectIds?.size)
    || (query.projectId && context.projectAccessMode === 'SELECTED' && !context.projectIds.has(query.projectId))
    || (query.projectCode && context.projectAccessMode === 'SELECTED' && !context.projectCodes?.has(query.projectCode))) {
    throw new IntegrationApiError(403, 'PROJECT_NOT_ALLOWED', 'O projeto solicitado não está autorizado.');
  }
  return { resource, query };
}

function projectWhere(resource, query, context) {
  const ids = query.projectId ? [query.projectId] : context.projectAccessMode === 'SELECTED' ? [...context.projectIds] : null;
  const code = query.projectCode;
  if (resource.projectPolicy === 'GLOBAL') return {};
  const visibleProject = { ...projectChannelWhere('api'), ...(code ? { code } : {}) };
  const projectId = ids ? { in: ids } : null;
  const direct = {
    ...(projectId ? { projectId } : {}),
    project: visibleProject
  };
  const report = {
    ...(projectId ? { projectId } : {}),
    project: visibleProject
  };
  switch (resource.projectPolicy) {
    case 'SELF': return { ...visibleProject, ...(projectId ? { id: projectId } : {}) };
    case 'DIRECT': return !ids && !code && resource.model === 'StockMovement' ? { OR: [{ projectId: null }, direct] } : direct;
    case 'REPORT': return { ...(!ids && !code && resource.model === 'MaintenanceRecord' ? { OR: [{ reportId: null }, { report }] } : { report }),
      ...(['ReportSignature', 'ReportAuditLog'].includes(resource.model) ? { OR: [{ versionId: null }, { version: { report } }] } : {}) };
    case 'MAINTENANCE': return { maintenance: !ids && !code ? { OR: [{ reportId: null }, { report }] } : { report } };
    case 'STOCK_BATCH': return !ids && !code ? {} : { movements: { some: {
      ...(projectId ? { projectId } : {}), project: visibleProject
    } } };
    case 'REPORT_ATTACHMENT': return reportAttachmentWhere(report);
    case 'COLLABORATOR_REPORT': return !ids && !code ? {} : { reportLinks: { some: { report: {
      ...(projectId ? { projectId } : {}), status: 'APPROVED', deletedAt: null,
      project: visibleProject
    } } } };
    default: throw new IntegrationApiError(403, 'PROJECT_NOT_ALLOWED', 'Política de projeto indisponível.');
  }
}

export function operationalVisibilityWhere(resource, query, context) {
  return { AND: [resource.where, ...(resource.model === 'Collaborator' ? [collaboratorVisibilityWhere('API')] : []), projectWhere(resource, query, context),
    ...(resource.projectChannel ? [projectChannelWhere(resource.projectChannel)] : []),
    ...resource.filterFields.filter(field => query[field]).map(field => {
      if (field === 'stage') return { workflow: { is: { stage: query.stage } } };
      if (field === 'status') return { status: { in: query.status } };
      if (field === 'reportId' && resource.projectPolicy === 'REPORT_ATTACHMENT') {
        return { OR: [{ reportId: query[field] }, { reportService: { reportId: query[field] } }] };
      }
      if (field === 'reportType') {
        const reportType = { in: query[field] };
        if (resource.projectPolicy === 'REPORT_ATTACHMENT') {
          return { OR: [{ report: { reportType } }, { reportService: { report: { reportType } } }] };
        }
        if (resource.projectPolicy === 'REPORT') return { report: { reportType } };
        return { reportType };
      }
      return { [field]: query[field] };
    })
  ] };
}

export async function listOperationalResources(client, operationId, input, context) {
  const { resource, query } = prepareOperationalQuery(operationId, input, context);
  if (resource.collectionKind === 'EVENT_FEED') return listIntegrationEvents(client, query, context);
  if (resource.collectionKind === 'MANAGEMENT') return listManagementResources(client, resource, query, context, operationalVisibilityWhere(resource, query, context));
  const filters = {
    ...(query.projectCode ? { projectCode: query.projectCode } : {}),
    ...(query.projectId ? { projectId: query.projectId } : {}),
    ...(query.updatedSince ? { updatedSince: new Date(query.updatedSince).toISOString() } : {}),
    ...(query.createdSince ? { createdSince: new Date(query.createdSince).toISOString() } : {}),
    ...Object.fromEntries(resource.filterFields.filter(field => query[field])
      .map(field => [field, Array.isArray(query[field]) ? [...query[field]].sort() : query[field]])),
    ...(query.active !== undefined ? { active: query.active } : {}),
    ...(resource.model === 'Report' && context.scopes.has('rdo.relatorios.todos.read') ? { allStates: true } : {}),
    ...(resource.conditionalScope ? { conditionalValues: context.scopes.has(resource.conditionalScope) } : {}),
    ...(Object.keys(resource.scopedFields || {}).some(scope => context.scopes.has(scope))
      ? { scopedFields: Object.keys(resource.scopedFields).filter(scope => context.scopes.has(scope)).sort() } : {}),
    policyFingerprint: createHash('sha256').update(stableJson({
      workforceClassifications: workforceVisibilityClasses('API'),
      projectAccessMode: context.projectAccessMode,
      projectIds: context.projectAccessMode === 'SELECTED' ? [...context.projectIds].sort() : []
    })).digest('hex')
  };
  const now = new Date(context.snapshotAt || new Date());
  let snapshotAt = query.snapshotAt ? new Date(query.snapshotAt) : now;
  let position;
  const timestamp = resource.timestampField;
  const orderFields = [...(timestamp ? [timestamp] : []), ...resource.keyFields];
  const since = query.updatedSince || query.createdSince;
  if (query.cursor) {
    const cursor = readSignedCursor({ cursor: query.cursor, key: context.cursorKey, operationId, filters, positionKeys: orderFields });
    if (query.snapshotAt && snapshotAt.toISOString() !== cursor.snapshotAt) throw new IntegrationApiError(400, 'INVALID_CURSOR', 'Snapshot incompatível com o cursor.');
    snapshotAt = new Date(cursor.snapshotAt);
    position = cursor.position;
  }
  if (!Number.isFinite(snapshotAt.getTime()) || snapshotAt > now
    || (since && new Date(since) > snapshotAt)
    || (position && timestamp && (!Number.isFinite(new Date(position[timestamp]).getTime()) || new Date(position[timestamp]) > snapshotAt))) {
    throw new IntegrationApiError(400, 'INVALID_SNAPSHOT', 'Informe um intervalo válido, sem datas futuras.');
  }
  const positionValue = field => field === timestamp ? new Date(position[field]) : position[field];
  const visibility = operationalVisibilityWhere(resource, query, context);
  const rows = resource.collectionKind === 'OMIE_INVOICES'
    ? await loadInvoiceRows(client, { query, context, snapshotAt, position })
    : resource.collectionKind === 'PROJECT_RESPONSIBLES'
    ? await loadProjectResponsibleRows(client, { resource, query, visibility, snapshotAt, position })
    : await client[resource.delegate].findMany({
    select: resource.select,
    where: { AND: [visibility,
      timestamp ? { [timestamp]: { lte: snapshotAt, ...(since ? { gte: new Date(since) } : {}) } }
        : resource.snapshotField ? { [resource.snapshotField]: { lte: snapshotAt } } : { report: { createdAt: { lte: snapshotAt } } },
      ...(query.active !== undefined ? [{ isActive: query.active }] : []),
      ...(position ? [{ OR: orderFields.map((field, index) => ({
        ...Object.fromEntries(orderFields.slice(0, index).map(previous => [previous, positionValue(previous)])),
        [field]: { gt: positionValue(field) }
      })) }] : [])
    ] },
    orderBy: orderFields.map(field => ({ [field]: 'asc' })), take: query.limit + 1
  });
  const pageRows = rows.slice(0, query.limit);
  const hasMore = rows.length > query.limit;
  const last = pageRows.at(-1);
  const nextCursor = hasMore && last ? createSignedCursor({ key: context.cursorKey, payload: {
    version: 1, operationId, filters, snapshotAt: snapshotAt.toISOString(),
    position: Object.fromEntries(orderFields.map(field => [field, field === timestamp ? new Date(last[field]).toISOString() : last[field]]))
  } }) : null;
  const outputRows = await enrichOperationalRows(client, resource, pageRows, context);
  return { items: outputRows.map(row => serializeOperationalResource(resource, row, context)),
    page: { limit: query.limit, hasMore, nextCursor, snapshotAt: snapshotAt.toISOString() } };
}
