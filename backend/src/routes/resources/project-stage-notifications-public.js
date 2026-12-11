import { Router } from 'express';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import {
  getProjectWorkflowStageSubscriptionByToken,
  setProjectWorkflowStageSubscriptionActiveByToken
} from '../../lib/efetivo/project-workflow/stage-notifications.js';
import { createMemoryRateLimit } from '../../lib/rate-limit.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { efetivoRoute, jsonResponseSchema } from '../../lib/api-contract/domains/efetivo.js';

// Link "Desativar estas notificações" dos avisos de avanço de etapa (Evolução do Efetivo). Público pelo
// token do cadastro: quem recebe o e-mail pode não ter conta (e-mail avulso). Montado antes de /efetivo,
// cujo router exige sessão. O GET só consulta: abrir o link (ou um antivírus de e-mail que o visite) não
// desativa nada. O POST /desativar também atende o "cancelar inscrição" de um clique (RFC 8058).
const router = Router();
const tokenSchema = z.string().trim().regex(/^[a-f0-9]{64}$/, 'Link inválido.');
const publicLimiter = createMemoryRateLimit({
  name: 'efetivo-stage-notifications-public',
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Muitas tentativas. Tente novamente mais tarde.'
});

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

function parsedToken(req) {
  const result = tokenSchema.safeParse(req.params.token);
  return result.success ? result.data : null;
}

async function respond(res, statusPromise) {
  const status = await statusPromise;
  if (!status.valid) return res.status(404).json({ valid: false, error: 'Link inválido ou cadastro removido.' });
  return res.json(status);
}

const publicRoute = (key, options) => efetivoRoute(key, { tag: 'efetivo-fluxo-projeto', auth: 'publicToken', ...options });

defineRoute(router, publicRoute('GET /:token', { summary: 'Avisos de avanço de etapa: abrir o cadastro pelo link do e-mail', responses: { 200: jsonResponseSchema }, errors: [404, 429] }), publicLimiter, asyncHandler(async (req, res) => {
  const token = parsedToken(req);
  return respond(res, token ? getProjectWorkflowStageSubscriptionByToken(token) : { valid: false });
}));

defineRoute(router, publicRoute('POST /:token/desativar', { summary: 'Avisos de avanço de etapa: desativar pelo link do e-mail', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [404, 429] }), publicLimiter, asyncHandler(async (req, res) => {
  const token = parsedToken(req);
  return respond(res, token ? setProjectWorkflowStageSubscriptionActiveByToken(token, false) : { valid: false });
}));

defineRoute(router, publicRoute('POST /:token/reativar', { summary: 'Avisos de avanço de etapa: reativar pelo link do e-mail', noBody: 'Sem corpo: a ação é definida pelo caminho.', responses: { 200: jsonResponseSchema }, errors: [404, 429] }), publicLimiter, asyncHandler(async (req, res) => {
  const token = parsedToken(req);
  return respond(res, token ? setProjectWorkflowStageSubscriptionActiveByToken(token, true) : { valid: false });
}));

export default router;
