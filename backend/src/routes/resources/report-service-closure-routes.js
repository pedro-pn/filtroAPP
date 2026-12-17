import asyncHandler from '../../lib/async-handler.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { rdoRoute } from '../../lib/api-contract/domains/rdo.js';
import { closePendingService, serviceClosureBodySchema, serviceClosureSchema } from '../../lib/reports/service-closure.js';
import { clearProjectDerivedCaches } from '../../lib/resource-list-cache.js';
import { requireAuth } from '../../middleware/auth.js';

export function registerReportServiceClosureRoutes(router, { database, include, isUnavailable, requireRdoManager }) {
  defineRoute(router, rdoRoute('POST /:id/services/:serviceId/closure', { summary: 'Encerrar a pendência de um serviço lançado em RDO assinado', responses: { 201: serviceClosureSchema }, errors: [400, 401, 403, 404, 409], body: serviceClosureBodySchema }), requireAuth, requireRdoManager, asyncHandler(async (req, res) => {
    const { reason } = serviceClosureBodySchema.parse(req.body);
    const report = await database.report.findUniqueOrThrow({ where: { id: req.params.id }, include });
    if (isUnavailable(report)) return res.status(404).json({ error: 'Relatório não encontrado.' });

    const closure = await closePendingService(database, {
      report, serviceId: req.params.serviceId, reason, userId: req.auth.user.id
    });
    clearProjectDerivedCaches();
    res.status(201).json(closure);
  }));
}
