import { projectChannelWhere } from '../../lib/projects/distribution.js';
import { canViewProjectFinancials } from '../../../../shared/modules/acompanhamento-permissions.js';
import { assignReportContribution } from '../../lib/acompanhamento/proposal-scopes.js';
import { getProposalScopeTracking } from '../../lib/acompanhamento/proposal-scope-tracking.js';
/*
 * Módulo Acompanhamento de Projetos — importação do banco comercial Access.
 *
 *   POST /api/acompanhamento/comercial/import   — envio do .accdb por script (token de serviço)
 *   GET  /api/acompanhamento/comercial/imports  — histórico (admin do hub)
 *
 * Auth do POST é não-interativa (token de serviço COMMERCIAL_IMPORT_TOKEN) porque o envio é feito
 * por um script periódico na máquina do comercial — ver tools/comercial-import/.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

import express, { Router } from 'express';
import { z } from 'zod';

import env from '../../config/env.js';
import asyncHandler from '../../lib/async-handler.js';
import { importCommercialAccess, listCommercialDashboard, listCommercialPendencias, listProjectRevisions, removeProjectAdditionalProposal, setProjectAdditionalProposalRevision, setProjectBudgetRevision, setProjectSchedule } from '../../lib/acompanhamento/access-import.js';
import { createManualProjectCost, deleteManualProjectCost } from '../../lib/acompanhamento/manual-costs.js';
import { getPlannedScope, setPlannedScope } from '../../lib/acompanhamento/planned-scope.js';
import { resolvePlannedHoursDecision } from '../../lib/acompanhamento/planned-hours.js';
import { computeProjectProgress, computeDivisionProgressDetails, computeProgressHistoryForProjects } from '../../lib/acompanhamento/avanco.js';
import { listRealizedCorrections, saveRealizedCorrection } from '../../lib/acompanhamento/realized-corrections-store.js';
import { buildOmieCostCategoryWhere } from '../../lib/acompanhamento/cost-categories.js';
import { listProjectCards } from '../../lib/acompanhamento/project-cards.js';
import { listCrmOpportunityCards } from '../../lib/projects/crm-opportunities.js';
import { setProjectCardName } from '../../lib/acompanhamento/project-card-name.js';
import { getProjectStandbyHistory } from '../../lib/acompanhamento/standby-history.js';
import { getMissionGroupRomaneios, getProjectRomaneios } from '../../lib/acompanhamento/project-romaneios.js';
import { groupProjectCards } from '../../lib/acompanhamento/project-card-groups.js';
import { groupDashboardRows } from '../../lib/acompanhamento/dashboard-groups.js';
import { getProjectDetail } from '../../lib/acompanhamento/project-detail.js';
import { downloadSharePointProposal, listSharePointProposals, publicSharePointList, SharePointProposalError } from '../../lib/acompanhamento/sharepoint-proposals.js';
import { sendAcompanhamentoResponse } from '../../lib/acompanhamento/read-cache.js';
import { getProjectInvoices, getMissionGroupInvoices } from '../../lib/acompanhamento/project-invoices.js';
import { createProjectManagementNote, listProjectManagementNotes, PROJECT_MANAGEMENT_NOTE_MAX_LENGTH } from '../../lib/acompanhamento/project-notes.js';
import { deleteWeeklyProgressTarget, listWeeklyProgressTargets, saveWeeklyProgressTarget, weeklyTargetWorkdays, weeklyTargetsNeedAttendance } from '../../lib/acompanhamento/weekly-progress-targets.js';
import { loadWeeklyServiceHistory } from '../../lib/acompanhamento/weekly-service-history.js';
import { loadWeeklyAttendanceHistory } from '../../lib/acompanhamento/weekly-attendance-history.js';
import { getOfficialMissionContext } from '../../lib/efetivo/planning/official-mission-context.js';
import { getProjectDocumentationFit } from '../../lib/conecta-rh/document-fit.js';
import { getMissionGroupDetail } from '../../lib/acompanhamento/project-detail-groups.js';
import { createMissionGroup, dissolveMissionGroup, listMissionGroups, loadActiveMissionGroups, MissionGroupError, updateMissionGroup } from '../../lib/acompanhamento/mission-groups.js';
import { isSalaryCategory } from '../../lib/acompanhamento/salary.js';
import { listSedeCosts } from '../../lib/acompanhamento/sede-costs.js';
import { listSedeOperationalMetrics } from '../../lib/acompanhamento/sede-operational-metrics.js';
import prisma from '../../lib/prisma.js';
import { canViewAcompanhamentoLaborCosts, requireAcompanhamentoAccess, requireAcompanhamentoManager, requireAuth } from '../../middleware/auth.js';
import { acknowledgeProjectCrmCommercialStatus, CRM_COMMERCIAL_STATUSES, CrmCommercialStatusError, getProjectCrmCommercialStatus } from '../../lib/projects/crm-commercial-status.js';
import { projectSystemScopeInclude, projectSystemWithMeasurements, saveSystemAlias } from '../../lib/acompanhamento/project-systems.js';
import { assertHistoricalProject } from '../../lib/reports/historical-services-store.js';
import { clearProjectDerivedCaches } from '../../lib/resource-list-cache.js';
import { createSystemReconciliationRouter } from './system-reconciliation.js';
import { projectFinancialsForUser, requireProjectFinancials } from '../../lib/acompanhamento/financial-access.js';
import { getTrackingDivisions, setTrackingDivision, setTrackingDivisions } from '../../lib/acompanhamento/tracking-divisions.js';
import { getMissionGroupCostHistory, getProjectCostHistory } from '../../lib/acompanhamento/cost-history.js';
import { getMissionGroupCostEntries, getProjectCostEntries } from '../../lib/acompanhamento/cost-entries.js';
import { getPresentationCopy, isPresentationCopyId, listPresentationCopies, presentationPayload } from '../../lib/acompanhamento/presentation-copies.js';
import {
  CommercialAppBridgeError, receiveCommercialAppProposal,
  listCommercialAppRevisions, selectCommercialAppRevision
} from '../../lib/acompanhamento/comercialapp-bridge.js';
import { resolveProjectDocumentFile } from '../../lib/efetivo/project-workflow/documents.js';
import { findProjectProposalFileVersion, listProjectProposals } from '../../lib/acompanhamento/project-proposals.js';
import { removeContribution, resolveContributionScope } from '../../lib/acompanhamento/commercial-contributions.js';
import { progressReadModeSchema } from '../../lib/acompanhamento/progress-projection.js';
import { requestAdditionalProposalQuery } from '../../lib/projects/commercial-proposal-sync.js';

import { defineRoute } from '../../lib/api-contract/registry.js';
import { opsRoute, FILE, jsonResponseSchema, libValidatedBodySchema } from '../../lib/api-contract/domains/operacoes.js';
const router = Router();
const detailReadQuerySchema = z.object({
  progress: progressReadModeSchema.default('full'),
  fields: z.enum(['progress', 'cost-history', 'cost-entries']).optional()
});
const projectDetailReadQuerySchema = detailReadQuerySchema.extend({ division: z.string().max(500).optional() });

// Serve the frozen copy before any operational handler can read or write its ID.
router.use('/projetos/:projectId', requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res, next) => {
  if (!isPresentationCopyId(req.params.projectId)) return next();
  const copy = await getPresentationCopy(req.params.projectId);
  if (!copy) return res.status(404).json({ error: 'Apresentação não encontrada ou encerrada.' });
  if (req.method !== 'GET') return res.status(409).json({ error: 'Esta cópia é exclusiva para apresentação e não permite alterações.' });
  const key = req.path.slice(1);
  if (key === 'faturamentos') {
    if (!projectFinancialsForUser({}, req.auth.user).canViewProjectFinancials) return res.status(403).json({ error: 'Sem permissão para visualizar faturamentos.' });
  }
  if (req.query.division) return res.status(404).json({ error: 'Divisão não disponível nesta apresentação.' });
  const payload = presentationPayload(copy, key, req.auth.user.accountType === 'ADMIN');
  if (payload === undefined) return res.status(404).json({ error: 'Consulta não disponível nesta apresentação.' });
  return res.json(key === 'detalhe' ? projectFinancialsForUser(payload, req.auth.user) : payload);
}));

for (const [path, ownerKey, param] of [
  ['/projetos/:projectId/metas-semanais', 'projectId', 'projectId'],
  ['/grupos-missoes/:groupId/metas-semanais', 'groupId', 'groupId']
]) {
  const ownerLabel = ownerKey === 'projectId' ? 'projeto' : 'grupo de missões';
  const weeklyRoute = (verb, summary, extra = {}) => opsRoute(`${verb} ${path}`, {
    tag: 'acompanhamento-comercial', summary: `Acompanhamento comercial: ${summary} (${ownerLabel})`,
    responses: { 200: jsonResponseSchema }, ...extra
  });
  defineRoute(router, weeklyRoute('GET', 'Consultar metas semanais', { errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res) => {
    const owner = { [ownerKey]: req.params[param] };
    const [targets, workdays] = await Promise.all([
      listWeeklyProgressTargets(owner), weeklyTargetWorkdays(owner)
    ]);
    const progressHistory = ownerKey === 'projectId' && req.query.history === 'true'
      ? (await computeProgressHistoryForProjects([req.params[param]], { daily: true })).get(req.params[param]) ?? [] : undefined;
    const serviceHistory = req.query.services === 'true' ? await loadWeeklyServiceHistory({ [ownerKey]: req.params[param] }) : undefined;
    const attendanceHistory = req.query.services === 'true' && weeklyTargetsNeedAttendance(targets)
      ? await loadWeeklyAttendanceHistory(owner) : undefined;
    res.json({ targets, workdays, ...(progressHistory ? { progressHistory } : {}), ...(serviceHistory ? { serviceHistory } : {}), ...(attendanceHistory ? { attendanceHistory } : {}) });
  }));
  defineRoute(router, weeklyRoute('PUT', 'Salvar meta semanal', { body: libValidatedBodySchema, validatedBy: 'saveWeeklyProgressTarget (lib)', errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
    res.json(await saveWeeklyProgressTarget({ [ownerKey]: req.params[param] }, req.body, {
      userId: req.auth.user.id, userName: req.auth.user.name
    }));
  }));
  defineRoute(router, weeklyRoute('DELETE', 'Excluir meta semanal', { body: libValidatedBodySchema, bodyOptional: true, validatedBy: 'deleteWeeklyProgressTarget (lib)', errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
    res.json(await deleteWeeklyProgressTarget({ [ownerKey]: req.params[param] }, req.body, {
      userId: req.auth.user.id, userName: req.auth.user.name
    }));
  }));
}

function requireComercialAppToken(req, res, next) {
  const expected = env.comercialAppServiceToken;
  if (!expected) return res.status(503).json({ error: 'COMERCIALAPP_SERVICE_TOKEN não configurado.' });
  const provided = (req.get('authorization') || '').match(/^Bearer (\S+)$/)?.[1] || '';
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  if (!provided || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'Token de serviço inválido.' });
  next();
}

defineRoute(router, opsRoute('GET /comercialapp/capabilities', { tag: 'acompanhamento-comercial', summary: 'ComercialAPP: Versões e recursos aceitos pela ponte', auth: 'apiToken', responses: { 200: jsonResponseSchema } }), requireComercialAppToken, (_req, res) => {
  const ready = env.comercialAppAdditionalContract === '3';
  res.set('Cache-Control', 'no-store').json(ready ? { contractVersion: 3, additionalProposals: true, budgetMode: 'CONTRIBUTIONS' }
    : { contractVersion: 1, additionalProposals: false, budgetMode: 'MAIN' });
});

defineRoute(router, opsRoute('POST /comercialapp/propostas', { tag: 'acompanhamento-comercial', summary: 'ComercialAPP: Receber propostas e revisões', auth: 'apiToken', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400] }), requireComercialAppToken, asyncHandler(async (req, res) => {
  try {
    const result = await receiveCommercialAppProposal(req.body);
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    if (error instanceof CommercialAppBridgeError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
}));

defineRoute(router, opsRoute('GET /comercialapp/projetos', { tag: 'acompanhamento-comercial', summary: 'ComercialAPP: Listar projetos vinculados a propostas', auth: 'apiToken', responses: { 200: jsonResponseSchema }, errors: [400] }), requireComercialAppToken, asyncHandler(async (req, res) => {
  const { busca } = z.object({ busca: z.string().trim().min(2).max(100) }).parse(req.query);
  const items = await prisma.project.findMany({
    where: { ...projectChannelWhere('commercial'), isActive: true,
      OR: [
        { code: { contains: busca, mode: 'insensitive' } },
        { name: { contains: busca, mode: 'insensitive' } },
        { clientName: { contains: busca, mode: 'insensitive' } }
      ] },
    select: { id: true, code: true, name: true, clientName: true },
    orderBy: { code: 'asc' }, take: 20
  });
  res.json({ items });
}));

defineRoute(router, opsRoute('GET /projetos/:projectId/comercialapp/revisoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar revisões do ComercialAPP do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const [items, budget, jobs] = await Promise.all([
      listCommercialAppRevisions(req.params.projectId),
      prisma.projectBudget.findUnique({
        where: { projectId_version: { projectId: req.params.projectId, version: 1 } },
        select: { source: true }
      }),
      prisma.commercialProposalSyncJob.findMany({ where: { projectId: req.params.projectId }, select: { proposalCode: true, state: true } })
    ]);
    res.json({ items, budgetSource: budget?.source || null, queries: jobs.map(job => ({
      proposalCode: job.proposalCode, revisionNumber: job.state.revisionNumber, status: job.state.status,
      errorMessage: job.state.errorMessage ?? null
    })) });
  }));

defineRoute(router, opsRoute('POST /projetos/:projectId/comercialapp/selecionar', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Selecionar a revisão do ComercialAPP que vale para o projeto', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { externalId, replaceLegacy, ...options } = z.object({ externalId: z.string().min(1),
      replaceLegacy: z.boolean().optional().default(false),
      expectedSelectionVersion: z.number().int().nonnegative().optional(),
      allowOlderRevision: z.boolean().optional(), reason: z.string().trim().min(1).max(1000).optional(),
      metricInclusion: z.object({ plannedDays: z.boolean(), workedDays: z.boolean(), plannedCost: z.boolean(),
        salePrice: z.boolean(), expectedProfit: z.boolean(), taxes: z.boolean(), hours: z.boolean() }).strict().optional()
    }).parse(req.body);
    try {
      res.json(await selectCommercialAppRevision(req.params.projectId, externalId,
        req.auth?.user?.id, { replaceLegacy, ...options }));
    } catch (error) {
      if (error instanceof CommercialAppBridgeError) return res.status(error.status).json({ error: error.message });
      throw error;
    }
  }));


defineRoute(router, opsRoute('GET /projetos/:projectId/comercialapp/documentos', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar documentos do ComercialAPP do projeto', responses: { 200: FILE }, errors: [400, 401, 403, 404] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { proposalId, documentId } = z.object({ proposalId: z.string().min(1), documentId: z.string().min(1) }).parse(req.query);
    const proposal = await prisma.commercialAppProposal.findFirst({ where: { projectId: req.params.projectId, externalId: proposalId } });
    if (!proposal?.snapshot?.documents?.some(document => document.id === documentId)) {
      return res.status(404).json({ error: 'Documento não pertence a esta proposta/revisão.' });
    }
    const version = await prisma.projectDocumentVersion.findFirst({ where: {
      document: { projectId: req.params.projectId }, source: 'SYSTEM',
      externalId: { startsWith: `comercialapp:${proposal.proposalCode}:` },
      OR: [{ sourceVersion: `${proposal.proposalCode}:${proposal.revisionNumber}:${documentId}` },
        { sourceVersion: { startsWith: `${proposal.proposalCode}:${proposal.revisionNumber}:${documentId}:` } }]
    } });
    if (!version) return res.status(404).json({ error: 'Documento ainda não sincronizado. Aguarde a consulta da revisão.' });
    const file = await resolveProjectDocumentFile(req.params.projectId, version.documentId, version.id);
    res.type(file.mimeType).setHeader('Content-Disposition', file.disposition);
    res.sendFile(file.targetPath);
  }));

defineRoute(router, opsRoute('GET /projetos/:projectId/propostas', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar as propostas do projeto e os PDFs disponíveis', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const result = await listProjectProposals(req.params.projectId);
    if (!result) return res.status(404).json({ error: 'Projeto não encontrado.' });
    res.json(result);
  }));

defineRoute(router, opsRoute('GET /projetos/:projectId/propostas/documentos/:documentId/versoes/:versionId/arquivo', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Abrir o arquivo de um documento de proposta do projeto', responses: { 200: FILE }, errors: [401, 403, 404] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { projectId, documentId, versionId } = req.params;
    if (!await findProjectProposalFileVersion(projectId, documentId, versionId)) {
      return res.status(404).json({ error: 'Arquivo da proposta não encontrado.' });
    }
    const file = await resolveProjectDocumentFile(projectId, documentId, versionId);
    res.type(file.mimeType).setHeader('Content-Disposition', file.disposition);
    res.sendFile(file.targetPath);
  }));

defineRoute(router, opsRoute('GET /projetos/:projectId/propostas/sharepoint', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar as propostas da pasta do projeto no SharePoint', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.projectId }, select: { id: true } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado.' });
    res.json(publicSharePointList(await listSharePointProposals(project.id)));
  }));

defineRoute(router, opsRoute('GET /projetos/:projectId/propostas/sharepoint/arquivos/:fileKey', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Abrir uma proposta da pasta do projeto no SharePoint', responses: { 200: FILE }, errors: [401, 403, 404] }), requireAuth, requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { projectId, fileKey } = req.params;
    if (!/^[A-Za-z0-9_-]{32}$/.test(fileKey)) return res.status(404).json({ error: 'Arquivo não encontrado na pasta do projeto.' });
    try {
      const file = await downloadSharePointProposal(projectId, fileKey);
      res.type(file.mimeType)
        .setHeader('Content-Disposition', `${file.mimeType === 'application/pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`)
        .setHeader('Cache-Control', 'private, no-store')
        .send(file.buffer);
    } catch (error) {
      if (error instanceof SharePointProposalError) return res.status(error.status).json({ error: error.message });
      throw error;
    }
  }));

defineRoute(router, opsRoute('POST /projetos/:projectId/comercialapp/consultar-adicional', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Consultar proposta adicional no ComercialAPP', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const reference = z.object({ proposalCode: z.string().regex(/^\d{1,40}$/),
      revisionNumber: z.number().int().nonnegative().max(2_147_483_647) }).parse(req.body);
    res.status(202).json(await requestAdditionalProposalQuery(req.params.projectId, reference));
  }));

defineRoute(router, opsRoute('POST /projetos/:projectId/comercialapp/resolver-escopo', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Resolver o escopo da proposta do ComercialAPP', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { proposalCode, ...options } = z.object({ proposalCode: z.string().min(1).max(40),
      expectedSelectionVersion: z.number().int().positive(), choice: z.enum(['MANUAL', 'COMMERCIAL']),
      reason: z.string().trim().min(1).max(1000) }).parse(req.body);
    res.json(await resolveContributionScope(req.params.projectId, proposalCode, { ...options, userId: req.auth.user.id }));
  }));

defineRoute(router, opsRoute('POST /projetos/:projectId/comercialapp/remover-adicional', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Remover proposta adicional do ComercialAPP', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { proposalCode, ...options } = z.object({ proposalCode: z.string().min(1).max(40),
      expectedSelectionVersion: z.number().int().positive(), reason: z.string().trim().min(1).max(1000)
    }).parse(req.body);
    res.json(await removeContribution(req.params.projectId, 'COMERCIAL_APP', proposalCode,
      { ...options, userId: req.auth.user.id }));
  }));

router.use('/projetos/:projectId/conciliacao', createSystemReconciliationRouter());

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (arquivo real ~1 MB)
const monthParamSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido. Use o formato YYYY-MM.');
const sedeCostRangeQuerySchema = z
  .object({
    from: monthParamSchema.optional(),
    to: monthParamSchema.optional()
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.from) !== Boolean(value.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Informe mês inicial e final para filtrar a Sede.'
      });
    }
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Período inválido: mês final anterior ao inicial.'
      });
    }
  });

export function parseSedeCostRangeQuery(query) {
  const { from, to } = sedeCostRangeQuerySchema.parse(query ?? {});
  return from && to ? { fromMonth: from, toMonth: to } : null;
}

const missionGroupStatusQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'DISSOLVED', 'ALL']).optional().default('ACTIVE')
});

const missionGroupCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    projectIds: z.array(z.string().trim().min(1)).min(2).max(50)
  })
  .superRefine((value, ctx) => {
    if (new Set(value.projectIds).size !== value.projectIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectIds'],
        message: 'Selecione missões diferentes para unificar.'
      });
    }
  });

const missionGroupUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Informe um nome para o agrupamento.').max(120, 'Nome muito longo.').optional(),
    laborAllocationMode: z.enum(['VISUAL_ONLY', 'SHARED_EXECUTION', 'CONSOLIDATE_PRIMARY']).optional(),
    primaryLaborProjectId: z.string().trim().min(1).max(200).nullable().optional()
  })
  .strict()
  .refine(value => value.name !== undefined || value.laborAllocationMode !== undefined, {
    message: 'Informe o nome ou a política de mão de obra a alterar.'
  })
  .superRefine((value, ctx) => {
    if (value.laborAllocationMode === 'CONSOLIDATE_PRIMARY' && !value.primaryLaborProjectId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['primaryLaborProjectId'],
        message: 'Selecione a missão principal da consolidação.'
      });
    }
  });

export function parseMissionGroupUpdate(body) {
  return missionGroupUpdateSchema.parse(body);
}

const projectTrackingStateSchema = z
  .object({
    archived: z.boolean().optional(),
    reviewed: z.boolean().optional()
  })
  .refine(value => Number(value.archived !== undefined) + Number(value.reviewed !== undefined) === 1, {
    message: 'Informe apenas archived ou reviewed.'
  });

const projectIdParamSchema = z.object({
  projectId: z.string().trim().min(1).max(200)
});
const projectCardNameSchema = z.object({
  name: z.string().trim().min(1, 'Informe um nome para o card.').max(120, 'Nome muito longo.')
}).strict();

const projectManagementNoteSchema = z
  .object({
    content: z.string().trim().min(1, 'Escreva uma nota antes de adicionar.').max(PROJECT_MANAGEMENT_NOTE_MAX_LENGTH, `A nota deve ter no máximo ${PROJECT_MANAGEMENT_NOTE_MAX_LENGTH} caracteres.`)
  })
  .strict();

function missionGroupErrorResponse(error, res) {
  if (error instanceof MissionGroupError) {
    const status = error.code === 'GROUP_NOT_FOUND' ? 404 : 400;
    return res.status(status).json({ error: error.message, code: error.code });
  }
  throw error;
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest();
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

// Compara o token de serviço em tempo constante.
function requireServiceToken(req, res, next) {
  const expected = env.commercialImportToken;
  const provided = bearerToken(req);
  if (!expected) {
    return res.status(503).json({
      error: 'Importação comercial não configurada (COMMERCIAL_IMPORT_TOKEN ausente).'
    });
  }
  if (!provided) {
    return res.status(401).json({ error: 'Token de serviço ausente.' });
  }
  const a = sha256(provided);
  const b = sha256(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Token de serviço inválido.' });
  }
  return next();
}

// Recebe o .accdb como binário cru (mais simples para um script: `curl --data-binary @arquivo`).
defineRoute(router, opsRoute('POST /import', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Importar base comercial (.accdb)', auth: 'apiToken', noBody: 'Corpo binário: o .accdb cru (application/octet-stream), lido e validado pelo handler; não é JSON.', responses: { 200: jsonResponseSchema }, errors: [400, 422] }),
  requireServiceToken,
  express.raw({
    type: ['application/octet-stream', 'application/x-msaccess'],
    limit: MAX_FILE_BYTES
  }),
  asyncHandler(async (req, res) => {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return res.status(400).json({
        error: 'Corpo vazio. Envie o arquivo .accdb como application/octet-stream.'
      });
    }
    const fileName = String(req.headers['x-file-name'] || 'propostas_bd.accdb');

    try {
      const summary = await importCommercialAccess({
        buffer,
        fileName,
        importedByUserId: null,
        source: 'SCRIPT'
      });
      clearProjectDerivedCaches();
      return res.status(summary.skippedDuplicate ? 200 : 201).json(summary);
    } catch (error) {
      return res.status(422).json({ error: `Falha ao importar o banco Access: ${error.message}` });
    }
  })
);

// Histórico de importações (auditoria). Por ora restrito ao admin do hub; quando os papéis
// `acompanhamento:*` existirem, trocar por requireModuleRole.
defineRoute(router, opsRoute('GET /imports', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Histórico de importações', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const take = Math.min(Number(req.query.limit) || 50, 200);
    const imports = await prisma.accessImport.findMany({
      orderBy: { createdAt: 'desc' },
      take
    });
    res.json(imports);
  })
);

// Dashboard de acompanhamento (previsto + realizado parcial por projeto).
defineRoute(router, opsRoute('GET /dashboard', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Painel (previsto e realizado por projeto)', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const categoryCode = typeof req.query.category === 'string' && req.query.category ? req.query.category : null;
    const includeAdminOnlyCategories = req.auth?.user?.accountType === 'ADMIN';
    const [rows, groups] = await Promise.all([listCommercialDashboard({ categoryCode, includeAdminOnlyCategories }), loadActiveMissionGroups()]);
    res.json(projectFinancialsForUser(groupDashboardRows(rows, groups), req.auth.user));
  })
);

// Cards da aba "Projetos": indicadores por projeto (dias trabalhados, avanço, colaboradores, prazos).
defineRoute(router, opsRoute('GET /projetos-cards', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Cards da aba Projetos', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const includeAdminOnlyCategories = req.auth?.user?.accountType === 'ADMIN';
    return sendAcompanhamentoResponse(req, res, ['project-cards', includeAdminOnlyCategories,
      canViewProjectFinancials(req.auth.user)], async () => {
      const [cards, groups, copies, opportunities] = await Promise.all([listProjectCards({ includeAdminOnlyCategories }), loadActiveMissionGroups(), listPresentationCopies(), listCrmOpportunityCards()]);
      const presentationCards = copies.map(copy => presentationPayload(copy, 'card', includeAdminOnlyCategories));
      const convertedIds = new Set(cards.flatMap(card => card.crmOpportunity ? [card.crmOpportunity.id] : []));
      return projectFinancialsForUser([...groupProjectCards(cards, groups), ...presentationCards,
        ...opportunities.filter(opportunity => !convertedIds.has(opportunity.id))], req.auth.user);
    });
  })
);

defineRoute(router, opsRoute('PATCH /projetos/:projectId/card-name', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Renomear o card do projeto', body: projectCardNameSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { projectId } = projectIdParamSchema.parse(req.params);
    const { name } = projectCardNameSchema.parse(req.body ?? {});
    const updated = await setProjectCardName({ projectId, name });
    if (!updated) return res.status(404).json({ error: 'Projeto não encontrado.' });
    return res.json(updated);
  })
);

defineRoute(router, opsRoute('GET /projetos/:projectId/romaneios', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Romaneios do projeto', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = projectIdParamSchema.parse(req.params);
    const result = await getProjectRomaneios(projectId);
    if (!result) return res.status(404).json({ error: 'Projeto não encontrado.' });
    return res.json(result);
  })
);

defineRoute(router, opsRoute('GET /grupos-missoes/:groupId/romaneios', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Romaneios do grupo de missões', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    try {
      const groupId = z.string().trim().min(1).max(200).parse(req.params.groupId);
      return res.json(await getMissionGroupRomaneios(groupId));
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

defineRoute(router, opsRoute('GET /projetos/:projectId/standby-historico', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Histórico de standby do projeto', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = projectIdParamSchema.parse(req.params);
    const history = await getProjectStandbyHistory(projectId);
    if (!history) return res.status(404).json({ error: 'Projeto não encontrado.' });
    return res.json(history);
  })
);

defineRoute(router, opsRoute('GET /projetos/:projectId/notas-gestao', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar notas de gestão do projeto', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = projectIdParamSchema.parse(req.params);
    try {
      return res.json(await listProjectManagementNotes(projectId));
    } catch (error) {
      return res.status(404).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('POST /projetos/:projectId/notas-gestao', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Criar nota de gestão do projeto', body: projectManagementNoteSchema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { projectId } = projectIdParamSchema.parse(req.params);
    const { content } = projectManagementNoteSchema.parse(req.body ?? {});
    try {
      const note = await createProjectManagementNote(projectId, content, {
        userId: req.auth.user.id,
        userName: req.auth.user.name
      });
      return res.status(201).json(note);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('PATCH /projetos/:projectId/acompanhamento-status', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Alterar o status de acompanhamento do projeto', body: projectTrackingStateSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = projectTrackingStateSchema.parse(req.body ?? {});
    const project = await prisma.project.findFirst({
      where: { id: req.params.projectId, deletedAt: null },
      select: { id: true, isActive: true, acompanhamentoArchivedAt: true }
    });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado.' });

    if (data.reviewed !== undefined && project.isActive && !project.acompanhamentoArchivedAt) {
      return res.status(400).json({
        error: 'Apenas projetos arquivados podem ser marcados como conferidos.'
      });
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data:
        data.archived !== undefined
          ? {
              acompanhamentoArchivedAt: data.archived ? new Date() : null,
              acompanhamentoReviewedAt: null
            }
          : { acompanhamentoReviewedAt: data.reviewed ? new Date() : null },
      select: {
        id: true,
        isActive: true,
        acompanhamentoArchivedAt: true,
        acompanhamentoReviewedAt: true
      }
    });
    clearProjectDerivedCaches();
    res.json({
      projectId: updated.id,
      archived: !updated.isActive || Boolean(updated.acompanhamentoArchivedAt),
      archivedInReports: !updated.isActive,
      archivedInAcompanhamento: Boolean(updated.acompanhamentoArchivedAt),
      reviewed: Boolean(updated.acompanhamentoReviewedAt),
      reviewedAt: updated.acompanhamentoReviewedAt
    });
  })
);

// Situação comercial do projeto no Prisma (perdida, descartada, reaberta...). Só aviso.
defineRoute(router, opsRoute('GET /projetos/:projectId/situacao-crm', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Situação comercial do projeto no CRM', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findFirst({ where: { id: req.params.projectId, deletedAt: null },
      select: { id: true, isActive: true, acompanhamentoArchivedAt: true } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado.' });
    res.json({
      commercialStatus: await getProjectCrmCommercialStatus(project.id),
      archived: !project.isActive || Boolean(project.acompanhamentoArchivedAt)
    });
  })
);

const crmCommercialStatusAcknowledgeSchema = z.object({ status: z.enum(CRM_COMMERCIAL_STATUSES.filter(status => status !== 'WON')) }).strict();

defineRoute(router, opsRoute('POST /projetos/:projectId/situacao-crm/ciencia', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Manter o projeto apesar da situação no CRM', body: crmCommercialStatusAcknowledgeSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = crmCommercialStatusAcknowledgeSchema.parse(req.body ?? {});
    const project = await prisma.project.findFirst({ where: { id: req.params.projectId, deletedAt: null }, select: { id: true } });
    if (!project) return res.status(404).json({ error: 'Projeto não encontrado.' });
    try {
      res.json({ commercialStatus: await acknowledgeProjectCrmCommercialStatus(project.id, { userId: req.auth.user.id, status: data.status }) });
    } catch (error) {
      if (error instanceof CrmCommercialStatusError) return res.status(error.statusCode).json({ error: error.message });
      throw error;
    }
  })
);

defineRoute(router, opsRoute('GET /grupos-missoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Listar grupos de missões', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const { status } = missionGroupStatusQuerySchema.parse(req.query ?? {});
    const groups = await listMissionGroups({ status });
    res.json(groups);
  })
);

defineRoute(router, opsRoute('POST /grupos-missoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Criar grupo de missões (mesclar projetos)', body: missionGroupCreateSchema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = missionGroupCreateSchema.parse(req.body);
    try {
      const group = await createMissionGroup({
        ...data,
        userId: req.auth?.user?.id ?? null
      });
      res.status(201).json(group);
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

defineRoute(router, opsRoute('PATCH /grupos-missoes/:groupId', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Atualizar grupo de missões', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = parseMissionGroupUpdate(req.body);
    try {
      const group = await updateMissionGroup({
        groupId: req.params.groupId,
        ...data
      });
      res.json(group);
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

defineRoute(router, opsRoute('GET /grupos-missoes/:groupId/detalhe', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Detalhe do grupo de missões', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const query = detailReadQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'Opções de leitura inválidas.' });
    try {
      const includeCollaboratorCosts = canViewAcompanhamentoLaborCosts(req.auth?.user);
      const includeAdminOnlyCategories = req.auth?.user?.accountType === 'ADMIN';
      return await sendAcompanhamentoResponse(req, res, ['mission-detail', req.params.groupId, query.data,
        includeCollaboratorCosts, includeAdminOnlyCategories, canViewProjectFinancials(req.auth.user)],
        async () => query.data.fields === 'cost-history'
          ? getMissionGroupCostHistory(req.params.groupId, { includeAdminOnlyCategories })
          : query.data.fields === 'cost-entries'
            ? getMissionGroupCostEntries(req.params.groupId, { includeAdminOnlyCategories })
          : projectFinancialsForUser(await getMissionGroupDetail(req.params.groupId, {
            progressMode: query.data.progress,
            projection: query.data.fields === 'progress' ? 'progress' : 'detail',
            includeCollaboratorCosts,
            includeAdminOnlyCategories
          }), req.auth.user));
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

defineRoute(router, opsRoute('POST /grupos-missoes/:groupId/desmesclar', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Desfazer grupo de missões', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    try {
      const result = await dissolveMissionGroup({
        groupId: req.params.groupId,
        userId: req.auth?.user?.id ?? null
      });
      res.json(result);
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

// Realizado (compras Omie) agrupado por categoria de gasto. Opcional: ?projectId= para um projeto.
defineRoute(router, opsRoute('GET /realizado-categorias', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Realizado (compras Omie) por categoria de gasto', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    const categoryWhere = await buildOmieCostCategoryWhere({
      includeAdminOnly: req.auth?.user?.accountType === 'ADMIN'
    });
    const where = {
      ...(projectId ? { projectId } : { projectId: { not: null } }),
      ...categoryWhere
    };
    const groups = await prisma.omiePurchase.groupBy({
      by: ['categoriaCodigo', 'categoriaDescricao'],
      where,
      _sum: { valor: true },
      _count: { _all: true }
    });
    const rows = groups
      .filter(g => !isSalaryCategory(g.categoriaDescricao || g.categoriaCodigo)) // salários nunca contam
      .map(g => ({
        categoriaCodigo: g.categoriaCodigo,
        categoria: g.categoriaDescricao || g.categoriaCodigo || 'Sem categoria',
        total: g._sum.valor,
        count: g._count._all
      }))
      .sort((a, b) => Number(b.total ?? 0) - Number(a.total ?? 0));
    res.json(rows);
  })
);

// Custos administrativos por códigos fixos do Omie, sem cadastrar esses códigos como Project.
defineRoute(router, opsRoute('GET /sede', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Custos administrativos da Sede (códigos fixos do Omie)', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const range = parseSedeCostRangeQuery(req.query);
    const [data, operational] = await Promise.all([
      listSedeCosts({
        range,
        includeAdminOnlyCategories: req.auth?.user?.accountType === 'ADMIN'
      }),
      listSedeOperationalMetrics({ range })
    ]);
    res.json({ ...data, operational });
  })
);

// Projetos cuja proposta bate com propostas importadas (sinalização de pendência na aba Projetos).
defineRoute(router, opsRoute('GET /pendencias', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Projetos com proposta importada pendente de vínculo', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (_req, res) => {
    const pendencias = await listCommercialPendencias();
    res.json(pendencias);
  })
);

// Mesmo vínculo operacional usado na projeção do Data Book por proposta.
defineRoute(router, opsRoute('GET /projetos/:projectId/escopos-propostas', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Vínculo dos relatórios com os escopos das propostas', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res) => {
  res.json(await getProposalScopeTracking(req.params.projectId));
}));
defineRoute(router, opsRoute('PUT /projetos/:projectId/escopos-propostas/:reportId', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Vincular relatório a um escopo de proposta', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  const payload = z.object({ serviceKey: z.string().length(64), contributionKey: z.string().min(1).max(200).nullable(),
    version: z.string().length(64), reason: z.string().trim().max(1000).optional() }).parse(req.body);
  const result = await assignReportContribution(req.params.projectId, req.params.reportId, payload, req.auth.user.id);
  clearProjectDerivedCaches();
  res.json(result);
}));

// Revisões da proposta de um projeto (interface simples para escolher qual revisão vale).
defineRoute(router, opsRoute('GET /projetos/:projectId/revisoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Revisões da proposta do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    try {
      const data = await listProjectRevisions(req.params.projectId);
      res.json(data);
    } catch (error) {
      res.status(404).json({ error: error.message });
    }
  })
);

const revisionSchema = z.object({ codBd: z.number().int() });
const additionalRevisionSchema = revisionSchema.extend({
  expectedSelectionVersion: z.number().int().nonnegative().optional(),
  allowOlderRevision: z.boolean().optional(), reason: z.string().trim().min(1).max(1000).optional(),
  metricInclusion: z.object({
    plannedDays: z.boolean(), workedDays: z.boolean(), plannedCost: z.boolean(),
    salePrice: z.boolean(), expectedProfit: z.boolean(), taxes: z.boolean(), hours: z.boolean()
  }).strict().optional()
});
const proposalCodeParamSchema = z.coerce.number().int();

defineRoute(router, opsRoute('POST /projetos/:projectId/revisao', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Escolher a revisão da proposta do projeto', body: revisionSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { codBd } = revisionSchema.parse(req.body);
    try {
      const budget = await setProjectBudgetRevision(req.params.projectId, codBd);
      clearProjectDerivedCaches();
      res.json(budget);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('POST /projetos/:projectId/propostas-adicionais/revisao', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Escolher a revisão de uma proposta adicional', body: additionalRevisionSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const { codBd, metricInclusion, ...options } = additionalRevisionSchema.parse(req.body);
    try {
      const selection = await setProjectAdditionalProposalRevision(req.params.projectId, codBd, {
        metricInclusion, ...options,
        selectedByUserId: req.auth?.user?.id ?? null
      });
      clearProjectDerivedCaches();
      res.json(selection);
    } catch (error) {
      res.status(error.status || 400).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('DELETE /projetos/:projectId/propostas-adicionais/:codProp', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Remover proposta adicional do projeto', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const codProp = proposalCodeParamSchema.parse(req.params.codProp);
    try {
      const result = await removeProjectAdditionalProposal(req.params.projectId, codProp, {
        ...z.object({ expectedSelectionVersion: z.number().int().positive(), reason: z.string().trim().min(1).max(1000) }).parse(req.body),
        userId: req.auth.user.id
      });
      clearProjectDerivedCaches();
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  })
);

const scheduleSchema = z.object({
  approvedAt: z.string().datetime().nullable().optional(),
  startDate: z.string().datetime().nullable().optional(),
  mobilizationDate: z.string().datetime().nullable().optional(),
  demobilizationDate: z.string().datetime().nullable().optional(),
  manualProgressPct: z.number().min(0).max(100).nullable().optional(),
  forceManualProgress: z.boolean().optional(),
  progressModel: z.enum(['QUANTITIES', 'WORKED_DAYS']).optional(),
  plannedCollaborators: z.number().int().positive().max(2147483647).nullable().optional(),
  proposalPercentage: z.number().min(0).max(100)
    .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Use no máximo duas casas decimais.').optional(),
  offshore: z.boolean().optional(),
  laborSleepModeByCollaborator: z.record(z.enum(['HOME', 'AWAY'])).optional(),
  laborCollaboratorIds: z.array(z.string()).optional()
});

const manualCostSchema = z.object({
  description: z.string().trim().min(1).max(120),
  amount: z.number().positive().max(999999999.99),
  costDate: z
    .string()
    .trim()
    .nullable()
    .optional()
    .refine(value => !value || !Number.isNaN(new Date(value).getTime()), 'Data do custo manual inválida.'),
  note: z.string().trim().max(500).nullable().optional()
});

defineRoute(router, opsRoute('PATCH /projetos/:projectId/cronograma', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Atualizar o cronograma do projeto', body: scheduleSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  (req, res, next) => Object.hasOwn(req.body ?? {}, 'proposalPercentage')
    ? requireAcompanhamentoManager(req, res, next) : next(),
  asyncHandler(async (req, res) => {
    const data = scheduleSchema.parse(req.body);
    try {
      await setProjectSchedule(req.params.projectId, data);
      clearProjectDerivedCaches();
      res.json({ ok: true });
    } catch (error) {
      res.status(error.code === 'P2025' ? 404 : 400).json({ error: error.code === 'P2025' ? 'Projeto não encontrado.' : error.message });
    }
  })
);

defineRoute(router, opsRoute('POST /projetos/:projectId/custos-manuais', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Lançar custo manual no projeto', body: manualCostSchema, responses: { 201: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = manualCostSchema.parse(req.body || {});
    try {
      const cost = await createManualProjectCost(req.params.projectId, data, {
        userId: req.auth?.user?.id ?? null
      });
      clearProjectDerivedCaches();
      res.status(201).json(cost);
    } catch (error) {
      res.status(error.status || 400).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('DELETE /projetos/:projectId/custos-manuais/:costId', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Excluir custo manual do projeto', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    try {
      const result = await deleteManualProjectCost(req.params.projectId, req.params.costId);
      clearProjectDerivedCaches();
      res.json(result);
    } catch (error) {
      res.status(404).json({ error: error.message });
    }
  })
);

// === Escopo previsto: quantitativo de serviços vendidos + previsão de horas (manual) ===

// Quantitativos com fonte no RDO: tubulação (m), óleo (L), sistemas completos (un) e teste de mangueiras (un).
const plannedSystemSchema = z.object({
  projectSystemId: z.string().max(100).nullable().optional(),
  equipment: z.string().trim().max(180).nullable().optional(),
  systemName: z.string().trim().max(180).nullable().optional(),
  systemType: z.enum(['TUBULACAO', 'OLEO', 'SISTEMA', 'MANGOTE', 'MECANICA_M', 'MECANICA_UN', 'MECANICA_KG', 'MECANICA_T', 'MECANICA_L', 'LOCACAO']),
  description: z.string().trim().max(180).nullable().optional(),
  diameter: z.string().trim().max(40).nullable().optional(),
  diameterUnit: z.enum(['pol', 'mm']).nullable().optional(),
  quantity: z.number().nonnegative().nullable().optional(),
  unit: z.enum(['M', 'L', 'UN', 'KG', 'T', 'DIA']).nullable().optional()
});

const plannedServiceSchema = z.object({
  contributionKey: z.string().max(100).nullable().optional(),
  serviceType: z.string().trim().min(1).max(60),
  scopeName: z.string().trim().max(180).nullable().optional(),
  weight: z.number().nonnegative().max(100).optional(), // peso do serviço no avanço, em % (0–100)
  note: z.string().max(300).nullable().optional(),
  systems: z.array(plannedSystemSchema).max(500).default([])
});

const plannedHoursSchema = z.object({
  jobRoleId: z.string().nullable().optional(),
  roleName: z.string().max(80).nullable().optional(),
  collaboratorCount: z.number().int().positive().max(999).optional().default(1),
  hours: z.number().nonnegative().max(100000)
});

const plannedScopeSchema = z.object({
  services: z.array(plannedServiceSchema).max(50).optional(),
  normalHours: z.array(plannedHoursSchema).max(50).optional(),
  overtime: z.array(plannedHoursSchema).max(50).optional(),
  hoursFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  commercialScopeFingerprint: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
  contributionsFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional()
});

defineRoute(router, opsRoute('GET /projetos/:projectId/escopo-previsto', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Escopo previsto do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    try {
      const scope = await getPlannedScope(req.params.projectId);
      res.json(scope);
    } catch (error) {
      res.status(404).json({ error: error.message });
    }
  })
);

defineRoute(router, opsRoute('PUT /projetos/:projectId/escopo-previsto', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Salvar o escopo previsto do projeto', body: plannedScopeSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoManager,
  asyncHandler(async (req, res) => {
    const data = plannedScopeSchema.parse(req.body);
    try {
      const scope = await setPlannedScope(req.params.projectId, data);
      clearProjectDerivedCaches();
      res.json(scope);
    } catch (error) {
      res.status(error.code === 'P2034' ? 409 : error.status ?? 400).json({ error: error.code === 'P2034' ? 'Os dados mudaram. Atualize o cronograma e tente novamente.' : error.message });
    }
  })
);

defineRoute(router, opsRoute('POST /projetos/:projectId/horas-previstas/resolver', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Escolher horas previstas (comercial ou manual)', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  const data = z.object({ choice: z.enum(['COMMERCIAL', 'MANUAL']), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).parse(req.body);
  try {
    await resolvePlannedHoursDecision(req.params.projectId, data, req.auth.user.id);
    clearProjectDerivedCaches();
    res.json(await getPlannedScope(req.params.projectId));
  } catch (error) {
    res.status(error.code === 'P2034' ? 409 : error.status ?? 400).json({ error: error.code === 'P2034' ? 'Os dados mudaram. Atualize o cronograma e tente novamente.' : error.message });
  }
}));

defineRoute(router, opsRoute('GET /projetos/:projectId/sistemas', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Sistemas do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res) => {
  await assertHistoricalProject(prisma, req.params.projectId);
  const systems = await prisma.projectServiceSystem.findMany({
    where: { projectId: req.params.projectId }, orderBy: [{ equipment: 'asc' }, { name: 'asc' }], include: projectSystemScopeInclude
  });
  res.json(systems.map(projectSystemWithMeasurements));
}));

defineRoute(router, opsRoute('PUT /projetos/:projectId/sistemas/:id/alias', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Renomear (apelido) um sistema do projeto', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  const data = z.object({
    equipment: z.string().trim().min(1).max(180), system: z.string().trim().min(1).max(180),
    serviceType: z.enum(['LIMPEZA_QUIMICA', 'TESTE_PRESSAO', 'FLUSHING', 'FILTRAGEM', 'LIMPEZA_MECANICA']),
    revision: z.number().int().positive(), remove: z.boolean().optional()
  }).parse(req.body);
  await assertHistoricalProject(prisma, req.params.projectId);
  const item = await saveSystemAlias(prisma, { ...data, ...req.params });
  clearProjectDerivedCaches();
  res.json(item);
}));

// Colaboradores com toda a documentação exigida pelo projeto (cadastrada no planejamento) em dia na data.
// Mostra só nome e cargo dos aptos; a situação de cada documento fica nas telas do Efetivo.
defineRoute(router, opsRoute('GET /projetos/:projectId/colaboradores-aptos', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Colaboradores com a documentação exigida pelo projeto em dia', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const date = z.string().date().optional().parse(req.query.date)
      || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    res.setHeader('Cache-Control', 'no-store');
    let fit;
    try {
      fit = await getProjectDocumentationFit(prisma, { projectId: req.params.projectId, date, endDate: date });
    } catch (error) {
      if (error?.code !== 'PROJECT_WORKFLOW_NOT_FOUND') throw error;
      return res.json({ date, hasWorkflow: false, requirements: [], sync: null, evaluatedCount: 0, unmappedCount: 0, collaborators: [] });
    }
    res.json({
      date,
      hasWorkflow: true,
      requirements: fit.requirements,
      sync: fit.sync,
      evaluatedCount: fit.collaborators.length,
      unmappedCount: fit.collaborators.filter(item => item.state === 'UNMAPPED').length,
      collaborators: fit.collaborators.filter(item => item.fit === true).map(({ collaboratorId, name, role }) => ({ collaboratorId, name, role }))
    });
  })
);

// Dashboard detalhado de um projeto (aberto ao clicar no card da aba Projetos).
defineRoute(router, opsRoute('GET /projetos/:projectId/planning-context', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Contexto de planejamento do projeto', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const date = z.string().date().optional().parse(req.query.date) || new Date().toISOString().slice(0, 10);
    res.json(
      await getOfficialMissionContext({
        projectId: req.params.projectId,
        date
      })
    );
  })
);

defineRoute(router, opsRoute('GET /projetos/:projectId/faturamentos', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Faturamentos do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  requireProjectFinancials,
  asyncHandler(async (req, res) => {
    const result = await getProjectInvoices(req.params.projectId);
    if (!result) return res.status(404).json({ error: 'Projeto não encontrado.' });
    res.json(result);
  })
);

defineRoute(router, opsRoute('GET /grupos-missoes/:groupId/faturamentos', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Faturamentos do grupo de missões', responses: { 200: jsonResponseSchema }, errors: [401, 403] }),
  requireAuth,
  requireAcompanhamentoAccess,
  requireProjectFinancials,
  asyncHandler(async (req, res) => {
    try {
      res.json(await getMissionGroupInvoices(req.params.groupId));
    } catch (error) {
      return missionGroupErrorResponse(error, res);
    }
  })
);

defineRoute(router, opsRoute('GET /projetos/:projectId/detalhe', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Painel detalhado do projeto', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    const query = projectDetailReadQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'Opções de leitura inválidas.' });
    try {
      const divisionKey = query.data.division;
      const divisions = divisionKey ? await getTrackingDivisions(req.params.projectId) : null;
      const division = divisionKey ? divisions.divisions.find(item => item.key === divisionKey) : null;
      if (divisionKey && !division) return res.status(404).json({ error: 'Divisão não encontrada.' });
      const includeCollaboratorCosts = canViewAcompanhamentoLaborCosts(req.auth?.user);
      const includeAdminOnlyCategories = req.auth?.user?.accountType === 'ADMIN';
      return await sendAcompanhamentoResponse(req, res, ['project-detail', req.params.projectId, query.data,
        includeCollaboratorCosts, includeAdminOnlyCategories, canViewProjectFinancials(req.auth.user)],
        async () => query.data.fields === 'cost-history'
          ? getProjectCostHistory(req.params.projectId, { includeAdminOnlyCategories, division })
          : query.data.fields === 'cost-entries'
            ? getProjectCostEntries(req.params.projectId, { includeAdminOnlyCategories, division })
          : projectFinancialsForUser(await getProjectDetail(req.params.projectId, {
            progressMode: query.data.progress,
            projection: query.data.fields === 'progress' ? 'progress' : 'detail',
            includeCollaboratorCosts,
            includeAdminOnlyCategories,
            division
          }), req.auth.user));
    } catch (error) {
      res.status(error.status || 404).json({ error: error.message });
    }
  })
);

const trackingDivisionRowSchema = z.object({
  key: z.string().min(1).max(500),
  label: z.string().trim().min(1).max(100).optional(),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable().optional(),
  mobilizationDate: z.iso.date().optional(),
  plannedCost: z.number().nonnegative().nullable().optional(),
  plannedRevenue: z.number().nonnegative().nullable().optional(),
  plannedHours: z.number().nonnegative().nullable().optional(),
  plannedDays: z.number().nonnegative().nullable().optional(),
  manualProgressPct: z.number().min(0).max(100).nullable().optional(),
  forceManualProgress: z.boolean().optional()
}).strict();

defineRoute(router, opsRoute('GET /projetos/:projectId/divisoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Divisões do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res) => {
  res.json(await getTrackingDivisions(req.params.projectId));
}));

defineRoute(router, opsRoute('PUT /projetos/:projectId/divisoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Salvar as divisões do projeto', body: libValidatedBodySchema, validatedBy: 'handler/serviço (corpo conferido fora do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  try {
    const rows = z.array(trackingDivisionRowSchema).max(500).parse(req.body?.divisions);
    const result = await setTrackingDivisions(req.params.projectId, rows);
    clearProjectDerivedCaches();
    res.json(result);
  } catch (error) {
    res.status(error.message === 'Projeto não encontrado.' ? 404 : 400).json({ error: error.message });
  }
}));

defineRoute(router, opsRoute('PATCH /projetos/:projectId/divisoes', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Atualizar parte das divisões do projeto', body: trackingDivisionRowSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  try {
    const row = trackingDivisionRowSchema.parse(req.body?.division);
    const result = await setTrackingDivision(req.params.projectId, row);
    clearProjectDerivedCaches();
    res.json(result);
  } catch (error) {
    res.status(error.message === 'Projeto não encontrado.' ? 404 : 400).json({ error: error.message });
  }
}));

// Avanço físico do projeto (RDO ponderado por serviço) — previsto × realizado dos RDOs.
defineRoute(router, opsRoute('GET /projetos/:projectId/correcoes-realizado', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Correções do realizado do projeto', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), requireAuth, requireAcompanhamentoAccess, asyncHandler(async (req, res) => {
  res.json(await listRealizedCorrections(req.params.projectId));
}));

const realizedCorrectionSchema = z.object({
  date: z.iso.date(),
  serviceType: z.enum(['TESTE_PRESSAO', 'LIMPEZA_QUIMICA', 'FLUSHING']),
  quantityM: z.number().nonnegative().max(999999999999.99)
    .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-7, 'Use no máximo duas casas decimais.').nullable(),
  reason: z.string().trim().min(10).max(1000),
  reference: z.string().trim().max(500).nullable().optional(),
  expectedRevision: z.number().int().nonnegative(),
  expectedSourceMeters: z.number().nonnegative()
}).strict();

defineRoute(router, opsRoute('PUT /projetos/:projectId/correcoes-realizado', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Salvar correções do realizado do projeto', body: realizedCorrectionSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), requireAuth, requireAcompanhamentoManager, asyncHandler(async (req, res) => {
  const data = realizedCorrectionSchema.parse(req.body);
  try {
    const saved = await saveRealizedCorrection(req.params.projectId, data, req.auth.user.id);
    clearProjectDerivedCaches();
    res.json(saved);
  } catch (error) {
    res.status(error.status ?? 400).json({ error: error.message });
  }
}));

defineRoute(router, opsRoute('GET /projetos/:projectId/avanco', { tag: 'acompanhamento-comercial', summary: 'Acompanhamento comercial: Avanço físico do projeto (RDO ponderado por serviço)', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404] }),
  requireAuth,
  requireAcompanhamentoAccess,
  asyncHandler(async (req, res) => {
    try {
      const divisionKey = typeof req.query.division === 'string' ? req.query.division : null;
      const divisions = divisionKey ? await getTrackingDivisions(req.params.projectId) : null;
      const division = divisionKey ? divisions.divisions.find(item => item.key === divisionKey) : null;
      if (divisionKey && !division) return res.status(404).json({ error: 'Divisão não encontrada.' });
      const progress = division
        ? (await computeDivisionProgressDetails(req.params.projectId, division)).progress
        : await computeProjectProgress(req.params.projectId);
      res.json(progress);
    } catch (error) {
      res.status(404).json({ error: error.message });
    }
  })
);

export default router;
