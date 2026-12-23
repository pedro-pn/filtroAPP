import { Router } from 'express';

import acompanhamentoComercialRouter from './resources/acompanhamento-comercial.js';
import acompanhamentoCustoRouter from './resources/acompanhamento-custo.js';
import acompanhamentoPontoRouter from './resources/acompanhamento-ponto.js';
import authRouter from './resources/auth.js';
import bootstrapRouter from './resources/bootstrap.js';
import collaboratorsRouter from './resources/collaborators.js';
import anotacoesRouter from './resources/anotacoes.js';
import standbyAnaliseRouter from './resources/standby-analise.js';
import countersRouter from './resources/counters.js';
import databookRouter from './resources/databook.js';
import ddsThemesRouter from './resources/dds-themes.js';
import draftsRouter from './resources/drafts.js';
import episRouter from './resources/epis.js';
import equipamentosRouter from './resources/equipamentos.js';
import estoqueRouter from './resources/estoque.js';
import equipmentRouter from './resources/equipment.js';
import inhibitionOptionsRouter from './resources/inhibition-options.js';
import jobRolesRouter from './resources/job-roles.js';
import manometersRouter from './resources/manometers.js';
import operationsRouter from './resources/operations.js';
import operationalReportsRouter from './resources/operational-reports.js';
import projectSegmentsRouter from './resources/project-segments.js';
import privacyRouter from './resources/privacy.js';
import projectIntakeWebhookRouter, { legacyProjectIntakeWebhookRouter } from './resources/project-intake-webhook.js';
import projectsRouter from './resources/projects.js';
import qualidadeRouter from './resources/qualidade.js';
import reportsRouter from './resources/reports.js';
import logisticsRouter from './resources/logistica.js';
import romaneiosRouter from './resources/romaneios.js';
import statisticsRouter from './resources/statistics.js';
import surveysRouter from './resources/surveys.js';
import unitsRouter from './resources/units.js';
import uploadsRouter from './resources/uploads.js';
import particleCountsRouter from './resources/particle-counts.js';
import usersRouter from './resources/users.js';
import allocationReviewRouter from './resources/allocation-review.js';
import efetivoRouter from './resources/efetivo.js';
import projectStageNotificationsPublicRouter from './resources/project-stage-notifications-public.js';
import workforceRouter from './workforce.js';
import assinaturasRouter from './resources/assinaturas.js';
import apiCredentialsRouter from './resources/api-credentials.js';
import integrationsV1Router from './integrations/v1/index.js';
import notificationsRouter from './resources/notifications.js';
import workforceClassificationRouter from './resources/workforce-classification.js';
// module:scaffold import

const router = Router();

function mountRdoRoutes(targetRouter) {
  targetRouter.use('/bootstrap', bootstrapRouter);
  targetRouter.use('/collaborators', collaboratorsRouter);
  targetRouter.use('/job-roles', jobRolesRouter);
  targetRouter.use('/dds-themes', ddsThemesRouter);
  targetRouter.use('/projects', projectsRouter);
  targetRouter.use('/project-segments', projectSegmentsRouter);
  targetRouter.use('/reports', reportsRouter);
  targetRouter.use('/operational-reports', operationalReportsRouter);
  targetRouter.use('/statistics', statisticsRouter);
  targetRouter.use('/surveys', surveysRouter);
  targetRouter.use('/equipment', equipmentRouter);
  targetRouter.use('/inhibition-options', inhibitionOptionsRouter);
  targetRouter.use('/units', unitsRouter);
  targetRouter.use('/manometers', manometersRouter);
  targetRouter.use('/particle-counters', countersRouter);
  targetRouter.use('/drafts', draftsRouter);
  targetRouter.use('/uploads', uploadsRouter);
  targetRouter.use('/contagens-particulas', particleCountsRouter);
  targetRouter.use('/databook', databookRouter);
  targetRouter.use('/anotacoes', anotacoesRouter);
  targetRouter.use('/standby-analise', standbyAnaliseRouter);
}

const rdoRouter = Router();
mountRdoRoutes(rdoRouter);

router.use('/auth', authRouter);
router.use('/notifications', notificationsRouter);
router.use('/privacy', privacyRouter);
router.use('/webhooks/v1/projects', projectIntakeWebhookRouter);
router.use('/webhooks/projects', legacyProjectIntakeWebhookRouter);
router.use('/rdo', rdoRouter);
router.use('/romaneio', romaneiosRouter);
router.use('/logistica', logisticsRouter);
router.use('/epi', episRouter);
router.use('/equipamentos', equipamentosRouter);
router.use('/estoque', estoqueRouter);
router.use('/qualidade', qualidadeRouter);
router.use('/acompanhamento/comercial', acompanhamentoComercialRouter);
router.use('/acompanhamento/custo', acompanhamentoCustoRouter);
router.use('/acompanhamento/ponto', acompanhamentoPontoRouter);
router.use('/operations', operationsRouter);
// Antes de /efetivo: o router do Efetivo exige papéis que a conferência não tem.
router.use('/efetivo/conferencia-alocacao', allocationReviewRouter);
// Link público do e-mail de avanço de etapa: também precisa ficar antes do router do Efetivo (exige sessão).
router.use('/efetivo/notificacoes-evolucao', projectStageNotificationsPublicRouter);
router.use('/efetivo', efetivoRouter);
router.use('/workforce', workforceRouter);
router.use('/assinaturas', assinaturasRouter);
router.use('/admin', apiCredentialsRouter);
router.use('/admin/workforce-classification', workforceClassificationRouter);
router.use('/integracoes/v1', integrationsV1Router);
// module:scaffold mount
router.use('/admin/accounts', usersRouter);
router.use('/users', usersRouter);
mountRdoRoutes(router);

export default router;
