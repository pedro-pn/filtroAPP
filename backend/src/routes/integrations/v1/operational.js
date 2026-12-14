import { Router } from 'express';
import { withProjectChannel } from '../../../lib/projects/access-scope.js';
import { pipeline } from 'node:stream/promises';
import env from '../../../config/env.js';
import asyncHandler from '../../../lib/async-handler.js';
import prisma from '../../../lib/prisma.js';
import { OPERATIONAL_RESOURCES } from '../../../lib/api-credentials/operational-resources.js';
import { OPERATIONAL_DOWNLOADS } from '../../../lib/api-credentials/extended-operational-resources.js';
import { getEfetivoProjectStatus, validateEfetivoProjectStatusRequest } from '../../../lib/api-credentials/efetivo-project-status.js';
import { getJobRoleSalary, validateJobRoleSalaryRequest } from '../../../lib/api-credentials/job-role-salary.js';
import { getJobRoleHourlyReference } from '../../../lib/api-credentials/job-role-hourly-reference.js';
import { ALLOCATION_REVIEW_OPERATION, ALLOCATION_REVIEW_SCHEMA_VERSION, listReviewAllocations, validateAllocationReviewQuery } from '../../../lib/api-credentials/allocation-review.js';
import { createCrmDocument, createCrmProject, upsertCrmCommercialFact, validateCommercialFact, validateCrmDocument, validateProjectCreation, validateProjectWriteAccess } from '../../../lib/api-credentials/efetivo-project-writes.js';
import { receiveCrmOpportunity, validateCrmOpportunity } from '../../../lib/projects/crm-opportunities.js';
import { upsertCrmCommercialStatus, validateCrmCommercialStatus } from '../../../lib/projects/crm-commercial-status.js';
import { getCrmPlanningState, listCrmPlanningStates, validatePlanningReadAccess, validatePlanningListQuery, validatePlanningDetailParams } from '../../../lib/projects/crm-planning-read.js';
import { IntegrationApiError } from '../../../middleware/api-request-context.js';
import { openOperationalDownload, validateOperationalDownload } from '../../../lib/api-credentials/operational-downloads.js';
import {
  listOperationalResources,
  prepareOperationalQuery
} from '../../../lib/api-credentials/operational-service.js';
import {
  requireApiOperation,
  runMeteredApiOperation
} from '../../../middleware/api-token-auth.js';

import { getProjectMeasurement, validateProjectMeasurementRequest } from '../../../lib/api-credentials/project-measurement.js';
import { createUnloading, validateUnloading } from '../../../lib/logistica/unloading.js';
import { defineRoute } from '../../../lib/api-contract/registry.js';
import { integrationRoute } from '../../../lib/api-contract/domains/integracoes.js';
import { projectServicesRouteContract } from '../../../lib/api-credentials/project-services-contract.js';

const operationalRouteContracts = { 'acompanhamento.projects.services.list': projectServicesRouteContract };

export function createOperationalRouter({
  prismaClient = prisma,
  envConfig = env
} = {}) {
  const router = Router();
  router.use((_req, _res, next) => withProjectChannel('api', next));
  defineRoute(router, integrationRoute('GET /efetivo/conferencia/alocacoes', ALLOCATION_REVIEW_OPERATION), requireApiOperation(ALLOCATION_REVIEW_OPERATION), asyncHandler(async (req, res) => {
    const context = {
      credentialId: req.apiAuth.credential.id, scopes: req.apiAuth.scopeCodes,
      projectAccessMode: req.apiAuth.credential.projectAccessMode,
      maxPageSize: Math.min(req.apiAuth.credential.maxPageSize, envConfig.apiTokenGlobalMaxPageSize),
      cursorKey: envConfig.apiTokenHashKeys[envConfig.apiTokenActiveKeyVersion]
    };
    const query = validateAllocationReviewQuery(req.query, context);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: ALLOCATION_REVIEW_OPERATION, requestedRows: query.limit,
      execute: async () => {
        const body = await listReviewAllocations(prismaClient, query, context);
        return { rows: body.items.length, body: { ...body, generatedAt: new Date().toISOString(), schemaVersion: ALLOCATION_REVIEW_SCHEMA_VERSION, requestId: req.requestId } };
      }
    });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /efetivo/projetos/:id/medicao', 'efetivo.projects.measurement.get'), requireApiOperation('efetivo.projects.measurement.get'), asyncHandler(async (req, res) => {
    const context = { scopes: req.apiAuth.scopeCodes, projectAccessMode: req.apiAuth.credential.projectAccessMode, projectIds: req.apiAuth.projectIds };
    validateProjectMeasurementRequest(req.params, req.query, context);
    const result = await runMeteredApiOperation(req, { prismaClient, operationId: 'efetivo.projects.measurement.get', requestedRows: 1,
      execute: async () => ({ rows: 1, body: { ...await getProjectMeasurement(prismaClient, req.params, req.query, context),
        generatedAt: new Date().toISOString(), schemaVersion: '1.0', requestId: req.requestId } }) });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('POST /logistica/descargas', 'logistics.unloadings.create'), requireApiOperation('logistics.unloadings.create'), asyncHandler(async (req, res) => {
    const context = { credentialId: req.apiAuth.credentialId, scopes: req.apiAuth.scopeCodes,
      projectAccessMode: req.apiAuth.credential.projectAccessMode, projectIds: req.apiAuth.projectIds };
    validateUnloading(req.body, req.headers['idempotency-key'], context, req.query);
    const result = await runMeteredApiOperation(req, { prismaClient, operationId: 'logistics.unloadings.create', requestedRows: 1,
      execute: async database => ({ rows: 1, statusCode: 201, body: {
        ...await createUnloading(database, req.body, req.headers['idempotency-key'], context), requestId: req.requestId } }) });
    res.status(result.statusCode).json(result.body);
  }));
  defineRoute(router, integrationRoute('POST /acompanhamento/oportunidades', 'acompanhamento.opportunities.post'), requireApiOperation('acompanhamento.opportunities.post'), asyncHandler(async (req, res) => {
    validateProjectWriteAccess(null, req.query, req.apiAuth.credential, { create: true });
    validateCrmOpportunity(req.body);
    if (!req.headers['idempotency-key']) throw new IntegrationApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Envie Idempotency-Key igual ao eventId.');
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'acompanhamento.opportunities.post', requestedRows: 1,
      execute: async database => {
        const received = await receiveCrmOpportunity(database, req.body, { envConfig, idempotencyKey: req.headers['idempotency-key'] });
        return { rows: 1, statusCode: received.statusCode, outcomeCode: received.body.disposition.toUpperCase(), body: { ...received.body, requestId: req.requestId } };
      }
    });
    res.status(result.statusCode).json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /acompanhamento/oportunidades/vinculos', 'acompanhamento.opportunities.links.list'), requireApiOperation('acompanhamento.opportunities.links.list'), asyncHandler(async (req, res) => {
    validatePlanningReadAccess(req.apiAuth.credential);
    validatePlanningListQuery(req.query);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'acompanhamento.opportunities.links.list', requestedRows: Number(req.query.limit) || Math.min(100, req.apiAuth.credential.maxPageSize),
      execute: async database => {
        const body = await listCrmPlanningStates(prismaClient, req.query, { envConfig,
          maxPageSize: Math.min(req.apiAuth.credential.maxPageSize, envConfig.apiTokenGlobalMaxPageSize),
          cursorKey: envConfig.apiTokenHashKeys[envConfig.apiTokenActiveKeyVersion] });
        return { rows: body.items.length, body: { ...body, requestId: req.requestId } };
      }
    });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /acompanhamento/oportunidades/por-origem/prismaCRM/:externalId', 'acompanhamento.opportunities.get'), requireApiOperation('acompanhamento.opportunities.get'), asyncHandler(async (req, res) => {
    validatePlanningReadAccess(req.apiAuth.credential);
    const { externalId } = validatePlanningDetailParams(req.params, req.query);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'acompanhamento.opportunities.get', requestedRows: 1,
      execute: async () => ({ rows: 1, body: { ...await getCrmPlanningState(prismaClient, externalId, envConfig), requestId: req.requestId } })
    });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /cargos/:id/referencia-hh', 'jobRoles.hourlyReference.get'), requireApiOperation('jobRoles.hourlyReference.get'), asyncHandler(async (req, res) => {
    validateJobRoleSalaryRequest(req.params, req.query);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'jobRoles.hourlyReference.get', requestedRows: 1,
      execute: async () => ({ rows: 1,
        body: await getJobRoleHourlyReference(prismaClient, req.params, req.query, { scopes: req.apiAuth.scopeCodes }) })
    });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /cargos/:id/salario', 'jobRoles.salary.get'), requireApiOperation('jobRoles.salary.get'), asyncHandler(async (req, res) => {
    validateJobRoleSalaryRequest(req.params, req.query);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'jobRoles.salary.get', requestedRows: 1,
      execute: async () => ({
        rows: 1,
        body: await getJobRoleSalary(prismaClient, req.params, req.query, { scopes: req.apiAuth.scopeCodes })
      })
    });
    res.json(result.body);
  }));
  defineRoute(router, integrationRoute('POST /efetivo/projetos', 'efetivo.projects.create'), requireApiOperation('efetivo.projects.create'), asyncHandler(async (req, res) => {
    validateProjectWriteAccess(null, req.query, req.apiAuth.credential, { create: true });
    validateProjectCreation(req.body);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'efetivo.projects.create', requestedRows: 1,
      execute: async database => {
        const body = await createCrmProject(database, req.body);
        return { rows: 1, statusCode: body.status === 'created' ? 201 : 200, outcomeCode: body.status.toUpperCase(), body: { ...body, requestId: req.requestId } };
      }
    });
    res.status(result.statusCode).json(result.body);
  }));
  defineRoute(router, integrationRoute('POST /efetivo/projetos/:id/fatos-comerciais', 'efetivo.projects.commercialFact.post'), requireApiOperation('efetivo.projects.commercialFact.post'), asyncHandler(async (req, res) => {
    const id = validateProjectWriteAccess(req.params.id, req.query, { projectAccessMode: req.apiAuth.credential.projectAccessMode, projectIds: req.apiAuth.projectIds });
    validateCommercialFact(req.body);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'efetivo.projects.commercialFact.post', requestedRows: 1,
      filterSummary: { projectId: id },
      execute: async database => {
        const body = await upsertCrmCommercialFact(database, id, req.body);
        return { rows: 1, statusCode: body.outcome === 'CREATED' ? 201 : 200, outcomeCode: body.outcome, body: { ...body, requestId: req.requestId } };
      }
    });
    res.status(result.statusCode).json(result.body);
  }));
  // Situação comercial no CRM depois da criação do projeto (perda, descarte, reabertura...). Só avisa.
  defineRoute(router, integrationRoute('POST /efetivo/projetos/:id/situacao-comercial', 'efetivo.projects.commercialStatus.post'), requireApiOperation('efetivo.projects.commercialStatus.post'), asyncHandler(async (req, res) => {
    const id = validateProjectWriteAccess(req.params.id, req.query, { projectAccessMode: req.apiAuth.credential.projectAccessMode, projectIds: req.apiAuth.projectIds });
    validateCrmCommercialStatus(req.body);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'efetivo.projects.commercialStatus.post', requestedRows: 1,
      filterSummary: { projectId: id },
      execute: async database => {
        const body = await upsertCrmCommercialStatus(database, id, req.body);
        return { rows: 1, statusCode: body.outcome === 'CREATED' ? 201 : 200, outcomeCode: body.outcome, body: { ...body, requestId: req.requestId } };
      }
    });
    res.status(result.statusCode).json(result.body);
  }));
  defineRoute(router, integrationRoute('POST /efetivo/projetos/:id/documentos', 'efetivo.projects.document.post'), requireApiOperation('efetivo.projects.document.post'), asyncHandler(async (req, res) => {
    const id = validateProjectWriteAccess(req.params.id, req.query, { projectAccessMode: req.apiAuth.credential.projectAccessMode, projectIds: req.apiAuth.projectIds });
    validateCrmDocument(req.body);
    const result = await runMeteredApiOperation(req, {
      prismaClient, operationId: 'efetivo.projects.document.post', requestedRows: 1,
      filterSummary: { projectId: id },
      execute: async database => {
        const body = await createCrmDocument(database, id, req.body);
        return { rows: 1, statusCode: body.outcome === 'CREATED' ? 201 : 200, outcomeCode: body.outcome, body: { ...body, requestId: req.requestId } };
      }
    });
    res.status(result.statusCode).json(result.body);
  }));
  defineRoute(router, integrationRoute('GET /efetivo/projetos/:id/status', 'efetivo.projects.status.get'), requireApiOperation('efetivo.projects.status.get'), asyncHandler(async (req, res) => {
    const context = {
      projectAccessMode: req.apiAuth.credential.projectAccessMode,
      projectIds: req.apiAuth.projectIds
    };
    const id = validateEfetivoProjectStatusRequest(req.params, req.query, context);
    const result = await runMeteredApiOperation(req, {
      prismaClient,
      operationId: 'efetivo.projects.status.get',
      requestedRows: 1,
      execute: async () => ({ rows: 1, body: {
        ...await getEfetivoProjectStatus(prismaClient, id, context),
        generatedAt: new Date().toISOString(), schemaVersion: '1.0', requestId: req.requestId
      } })
    });
    res.json(result.body);
  }));
  // Registra somente caminhos declarados no contrato; não recebe modelo/campos do cliente.
  for (const resource of OPERATIONAL_RESOURCES) {
    const contract = operationalRouteContracts[resource.operationId];
    defineRoute(
      router,
      integrationRoute(`GET ${resource.path}`, resource.operationId, contract || {}),
      requireApiOperation(resource.operationId),
      asyncHandler(async (req, res) => {
        const context = {
          envConfig,
          credentialId: req.apiAuth.credentialId,
          scopes: req.apiAuth.scopeCodes,
          projectAccessMode: req.apiAuth.credential.projectAccessMode,
          projectIds: req.apiAuth.projectIds,
          projectCodes: req.apiAuth.projectCodes,
          maxPageSize: Math.min(
            req.apiAuth.credential.maxPageSize,
            envConfig.apiTokenGlobalMaxPageSize
          ),
          cursorKey:
            envConfig.apiTokenHashKeys[envConfig.apiTokenActiveKeyVersion],
          snapshotAt: new Date()
        };
        const { query } = prepareOperationalQuery(
          resource.operationId,
          req.query,
          context
        );
        const result = await runMeteredApiOperation(req, {
          prismaClient,
          operationId: resource.operationId,
          requestedRows: query.limit,
          filterSummary: {
            ...(query.projectCode ? { projectCode: query.projectCode } : {}),
            ...(query.projectId ? { projectId: query.projectId } : {}),
            ...(query.reportType ? { reportType: query.reportType.join(',') } : {}),
            ...(query.updatedSince ? { updatedSince: query.updatedSince } : {})
          },
          execute: async () => {
            const page = await listOperationalResources(
              prismaClient,
              resource.operationId,
              query,
              context
            );
            return {
              rows: page.items.length,
              body: {
                ...page,
                generatedAt: new Date().toISOString(),
                schemaVersion: '1.0',
                requestId: req.requestId
              }
            };
          }
        });
        res.json(result.body);
      })
    );
  }
  for (const download of OPERATIONAL_DOWNLOADS) {
    defineRoute(router, integrationRoute(`GET ${download.path}`, download.operationId), requireApiOperation(download.operationId), asyncHandler(async (req, res) => {
      const context = { scopes: req.apiAuth.scopeCodes, projectAccessMode: req.apiAuth.credential.projectAccessMode,
        projectIds: req.apiAuth.projectIds, maxPageSize: req.apiAuth.credential.maxPageSize };
      validateOperationalDownload(download.operationId, req.params, req.query, context);
      let file;
      try {
        await runMeteredApiOperation(req, { prismaClient, operationId: download.operationId, execute: async () => {
          file = await openOperationalDownload(prismaClient, download.operationId, req.params, req.query, context, envConfig);
          return { rows: 0, bytes: file.bytes };
        } });
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', file.contentType);
        res.setHeader('Content-Disposition', file.disposition);
        res.setHeader('Content-Length', String(file.bytes));
        if (file.buffer) res.end(file.buffer);
        else if (!file.bytes) res.end();
        else await pipeline(file.handle.createReadStream({ autoClose: false, start: 0, end: file.bytes - 1 }), res);
      } catch (error) {
        if (res.headersSent) res.destroy();
        else throw error;
      } finally {
        if (file?.handle) await file.handle.close().catch(() => {});
      }
    }));
  }
  return router;
}

export default createOperationalRouter();
