import { Router } from 'express';

import asyncHandler from '../../lib/async-handler.js';
import { requireAllocationReviewer } from '../../lib/efetivo/access.js';
import { getReviewMonth, getReviewPendingCount, getReviewWeek } from '../../lib/efetivo/allocation-review/read-model.js';
import {
  confirmRowsBodySchema,
  discardDaysBodySchema,
  linkVisitBodySchema,
  parseIfMatchVersion,
  reopenBodySchema,
  saveDaysBodySchema,
  unconfirmRowsBodySchema,
  weekStartParamSchema,
  yearMonthParamSchema
} from '../../lib/efetivo/allocation-review/schemas.js';
import {
  AllocationReviewError,
  closeReviewWeek,
  confirmReviewRows,
  discardReviewDays,
  reopenReviewWeek,
  saveReviewDays,
  unconfirmReviewRows
} from '../../lib/efetivo/allocation-review/service.js';
import { linkVisit, listVisits, unlinkVisit } from '../../lib/efetivo/allocation-review/visits.js';
import { prepareAndRecordWorkSites } from '../../lib/work-sites/preparation.js';
import { createWorkSiteSchema, listWorkSitesQuerySchema, resolveReconciliationSchema, updateWorkSiteSchema } from '../../lib/work-sites/schemas.js';
import { createManualSite, listWorkSites, resolveReconciliation, updateSite, WorkSiteError } from '../../lib/work-sites/service.js';
import { requireAuth } from '../../middleware/auth.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { efetivoRoute, jsonResponseSchema } from '../../lib/api-contract/domains/efetivo.js';

// API da conferência semanal de alocação (feature 037, contracts/allocation-review-api.md).

export const defaultAllocationReviewServices = Object.freeze({
  getReviewWeek,
  getReviewMonth,
  getReviewPendingCount,
  saveReviewDays,
  discardReviewDays,
  confirmReviewRows,
  unconfirmReviewRows,
  closeReviewWeek,
  reopenReviewWeek,
  listVisits,
  linkVisit,
  unlinkVisit,
  // Locais das obras (feature 043, US3).
  listWorkSites,
  createWorkSite: createManualSite,
  updateWorkSite: updateSite,
  prepareWorkSites: prepareAndRecordWorkSites,
  resolveReconciliation
});

function invalid(res, parsed, code) {
  return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.', code });
}

function sendError(res, error) {
  if (error instanceof AllocationReviewError) {
    return res.status(error.status).json({ error: error.message, code: error.code, ...error.details });
  }
  if (error instanceof WorkSiteError) {
    return res.status(error.status).json({ error: error.message, code: error.code, ...(error.fields ? { fields: error.fields } : {}) });
  }
  throw error;
}

export function createAllocationReviewRouter({ authenticate = requireAuth, services = defaultAllocationReviewServices } = {}) {
  const router = Router();
  router.use(authenticate, requireAllocationReviewer);

  function weekStartOf(req, res) {
    const parsed = weekStartParamSchema.safeParse(req.params.weekStart);
    if (!parsed.success) {
      invalid(res, parsed, 'INVALID_WEEK_START');
      return null;
    }
    return parsed.data;
  }

  function versionOf(req, res) {
    const version = parseIfMatchVersion(req.get ? req.get('If-Match-Version') : req.headers['if-match-version']);
    if (version === null) {
      res.status(428).json({ error: 'Informe If-Match-Version com a versão atual da semana.', code: 'VERSION_REQUIRED' });
      return null;
    }
    return version;
  }

  function write(schema, handler) {
    return asyncHandler(async (req, res) => {
      const weekStart = weekStartOf(req, res);
      if (!weekStart) return undefined;
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) return invalid(res, parsed, 'INVALID_ALLOCATION_REVIEW');
      const expectedVersion = versionOf(req, res);
      if (expectedVersion === null) return undefined;
      try {
        return res.json(await handler({ weekStart, body: parsed.data, expectedVersion, user: req.auth?.user }));
      } catch (error) {
        return sendError(res, error);
      }
    });
  }

  defineRoute(router, efetivoRoute('GET /pendencias/contagem', { summary: 'Quantidade de semanas com conferência pendente', tag: 'efetivo-conferencia', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (req, res) => {
    res.json(await services.getReviewPendingCount({}));
  }));

  defineRoute(router, efetivoRoute('GET /meses/:yearMonth', { summary: 'Conferência de alocação do mês', tag: 'efetivo-conferencia', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }), asyncHandler(async (req, res) => {
    const parsed = yearMonthParamSchema.safeParse(req.params.yearMonth);
    if (!parsed.success) return invalid(res, parsed, 'INVALID_YEAR_MONTH');
    // Localização das batidas (feature 043): só estas duas rotas pedem, e o router inteiro
    // já exige o papel da conferência (FR-008).
    return res.json(await services.getReviewMonth({ yearMonth: parsed.data, user: req.auth?.user, includeLocation: true }));
  }));

  defineRoute(router, efetivoRoute('GET /semanas/:weekStart', { summary: 'Conferência de alocação da semana', tag: 'efetivo-conferencia', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404] }), asyncHandler(async (req, res) => {
    const weekStart = weekStartOf(req, res);
    if (!weekStart) return undefined;
    return res.json(await services.getReviewWeek({ weekStart, user: req.auth?.user, includeLocation: true }));
  }));

  defineRoute(router, efetivoRoute('PUT /semanas/:weekStart/dias', { summary: 'Salvar dias conferidos da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: saveDaysBodySchema, validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(saveDaysBodySchema, ({ weekStart, body, expectedVersion, user }) => (
    services.saveReviewDays({ weekStart, items: body.items, expectedVersion, user })
  )));

  defineRoute(router, efetivoRoute('DELETE /semanas/:weekStart/dias', { summary: 'Descartar ajustes de dias da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: discardDaysBodySchema, validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(discardDaysBodySchema, ({ weekStart, body, expectedVersion, user }) => (
    services.discardReviewDays({ weekStart, items: body.items, expectedVersion, user })
  )));

  defineRoute(router, efetivoRoute('POST /semanas/:weekStart/linhas/conferir', { summary: 'Conferir linhas de colaboradores da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: confirmRowsBodySchema, validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(confirmRowsBodySchema, ({ weekStart, body, expectedVersion, user }) => (
    services.confirmReviewRows({
      weekStart,
      collaboratorIds: body.collaboratorIds || null,
      allReady: body.allReady === true,
      expectedVersion,
      user
    })
  )));

  defineRoute(router, efetivoRoute('POST /semanas/:weekStart/linhas/desconferir', { summary: 'Desfazer conferência de linhas da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: unconfirmRowsBodySchema, validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(unconfirmRowsBodySchema, ({ weekStart, body, expectedVersion, user }) => (
    services.unconfirmReviewRows({ weekStart, collaboratorIds: body.collaboratorIds, expectedVersion, user })
  )));

  defineRoute(router, efetivoRoute('POST /semanas/:weekStart/fechar', { summary: 'Fechar a conferência da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: reopenBodySchema.partial(), validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(reopenBodySchema.partial(), ({ weekStart, expectedVersion, user }) => (
    services.closeReviewWeek({ weekStart, expectedVersion, user })
  )));

  defineRoute(router, efetivoRoute('POST /semanas/:weekStart/reabrir', { summary: 'Reabrir a conferência da semana (exige If-Match-Version)', tag: 'efetivo-conferencia', body: reopenBodySchema, validatedBy: 'handler (write(): mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409, 428] }), write(reopenBodySchema, ({ weekStart, body, expectedVersion, user }) => (
    services.reopenReviewWeek({ weekStart, expectedVersion, note: body.note || null, user })
  )));

  // --- Visitas técnicas ainda sem missão, vinculadas depois. ---

  defineRoute(router, efetivoRoute('GET /visitas', { summary: 'Visitas técnicas sem missão (com sugestões) e vinculadas há pouco', tag: 'efetivo-conferencia', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (req, res) => {
    res.json(await services.listVisits({}));
  }));

  defineRoute(router, efetivoRoute('POST /visitas/:id/vincular', { summary: 'Vincular a visita técnica a uma missão (vale para todos os dias dela)', tag: 'efetivo-conferencia', body: linkVisitBodySchema, validatedBy: 'handler (mesmo schema do contrato)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409] }), asyncHandler(async (req, res) => {
    const parsed = linkVisitBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed, 'INVALID_VISIT_LINK');
    try {
      return res.json(await services.linkVisit({ id: req.params.id, projectId: parsed.data.projectId, userId: req.auth?.user?.id || null }));
    } catch (error) {
      return sendError(res, error);
    }
  }));

  defineRoute(router, efetivoRoute('POST /visitas/:id/desvincular', { summary: 'Desfazer o vínculo da visita técnica com a missão', tag: 'efetivo-conferencia', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [401, 403, 404, 409] }), asyncHandler(async (req, res) => {
    try {
      return res.json(await services.unlinkVisit({ id: req.params.id }));
    } catch (error) {
      return sendError(res, error);
    }
  }));

  // --- Locais das obras (feature 043, US3). Mesmo papel exigido pelo router inteiro (FR-008). ---

  defineRoute(router, efetivoRoute('GET /locais', { summary: 'Locais das obras e da Sede usados pela localização das batidas', tag: 'efetivo-conferencia', query: listWorkSitesQuerySchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), asyncHandler(async (req, res) => {
    const parsed = listWorkSitesQuerySchema.safeParse(req.query || {});
    if (!parsed.success) return invalid(res, parsed, 'INVALID_WORK_SITE_QUERY');
    return res.json(await services.listWorkSites({
      status: parsed.data.status,
      pendingOnly: parsed.data.pendentes === 'true',
      search: parsed.data.busca || ''
    }));
  }));

  defineRoute(router, efetivoRoute('POST /locais/preparar', { summary: 'Atualizar as sugestões de locais (orçamento, cadastro e Sede)', tag: 'efetivo-conferencia', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), asyncHandler(async (req, res) => {
    return res.json(await services.prepareWorkSites({}));
  }));

  defineRoute(router, efetivoRoute('POST /locais/conciliacoes/:id/resolver', { summary: 'Decidir a conciliação entre o local da obra e o local observado pelo GPS', tag: 'efetivo-conferencia', body: resolveReconciliationSchema, validatedBy: 'serviço (mesmo schema do contrato, com erros por campo)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409] }), asyncHandler(async (req, res) => {
    try {
      return res.json(await services.resolveReconciliation({ id: req.params.id, input: req.body ?? {}, userId: req.auth?.user?.id || null }));
    } catch (error) {
      return sendError(res, error);
    }
  }));

  defineRoute(router, efetivoRoute('POST /locais', { summary: 'Acrescentar local manual de obra ou da Sede', tag: 'efetivo-conferencia', body: createWorkSiteSchema, validatedBy: 'serviço (mesmo schema do contrato, com erros por campo)', responses: { 201: jsonResponseSchema }, errors: [400, 401, 403, 404] }), asyncHandler(async (req, res) => {
    try {
      return res.status(201).json(await services.createWorkSite({ input: req.body ?? {}, userId: req.auth?.user?.id || null }));
    } catch (error) {
      return sendError(res, error);
    }
  }));

  defineRoute(router, efetivoRoute('PATCH /locais/:id', { summary: 'Confirmar, ajustar, remover ou restaurar um local', tag: 'efetivo-conferencia', body: updateWorkSiteSchema, validatedBy: 'serviço (mesmo schema do contrato, com erros por campo)', responses: { 200: jsonResponseSchema }, errors: [400, 401, 403, 404, 409] }), asyncHandler(async (req, res) => {
    try {
      return res.json(await services.updateWorkSite({ id: req.params.id, input: req.body ?? {}, userId: req.auth?.user?.id || null }));
    } catch (error) {
      return sendError(res, error);
    }
  }));

  return router;
}

export default createAllocationReviewRouter();
