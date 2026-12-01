import { Router } from 'express';
import { z } from 'zod';

import {
  MAX_CARACTERES_FONTE,
  MAX_FONTES,
  analiseStandbyConfigurada,
  analisarStandby
} from '../../lib/anotacoes/standby.js';
import asyncHandler from '../../lib/async-handler.js';
import { createMemoryRateLimit } from '../../lib/rate-limit.js';
import { requireAuth, requireModuleRole } from '../../middleware/auth.js';

import { defineRoute } from '../../lib/api-contract/registry.js';
import { opsRoute, jsonResponseSchema } from '../../lib/api-contract/domains/operacoes.js';

// Sugestão de standby no RDO: quem preenche ou revisa o relatório (cliente não).
export const STANDBY_ANALISE_ROLES = ['rdo:manager', 'rdo:coordinator', 'rdo:collaborator'];

const horario = z.string().trim().max(8).nullable();
const turnoSchema = z.object({ entrada: horario, saida: horario, intervalo: horario }).nullable();

const corpoSchema = z.object({
  fontes: z.array(z.object({
    indice: z.number().int().min(0).max(MAX_FONTES - 1),
    nome: z.string().trim().max(80),
    texto: z.string().max(MAX_CARACTERES_FONTE, `Cada anotação pode ter no máximo ${MAX_CARACTERES_FONTE} caracteres.`)
  })).max(MAX_FONTES),
  jornada: z.object({ diurna: turnoSchema, noturna: turnoSchema })
});

const porUsuario = req => `standby-analise:${req.auth?.user?.id || req.ip}`;

export function createStandbyAnaliseRouter({
  authenticate = requireAuth,
  analisar = analisarStandby,
  configurada = analiseStandbyConfigurada,
  // A análise roda sozinha enquanto a anotação é editada (com espera e cache no frontend);
  // a rajada por minuto protege o servidor, e o limite diário fica no banco.
  limites = [
    createMemoryRateLimit({ name: 'standby-analise-minuto', windowMs: 60 * 1000, max: 20, keyGenerator: porUsuario,
      message: 'Muitas análises de pausas em sequência. Aguarde um minuto.' })
  ]
} = {}) {
  const router = Router();
  router.use(authenticate, requireModuleRole(...STANDBY_ANALISE_ROLES));

  // Sem a chave da OpenAI, o frontend usa a identificação local por palavras-chave.
  defineRoute(router, opsRoute('GET /config', { tag: 'anotacoes', summary: 'Standby: disponibilidade da análise de pausas por IA', responses: { 200: jsonResponseSchema }, errors: [401, 403] }), (_req, res) => {
    res.json({ disponivel: configurada() });
  });

  defineRoute(router, opsRoute('POST /', { tag: 'anotacoes', summary: 'Standby: identificar pausas nas anotações do RDO com IA (OpenAI)', body: corpoSchema, responses: { 200: jsonResponseSchema }, errors: [400, 401, 403] }), ...limites, asyncHandler(async (req, res) => {
    const parsed = corpoSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Anotações inválidas.', codigo: 'INVALIDA' });
    }
    try {
      const { pausas } = await analisar(parsed.data, { usuarioId: req.auth.user.id });
      return res.json({ pausas });
    } catch (error) {
      if (!error.codigo) throw error; // inesperado: segue para o tratador global
      return res.status(error.status).json({ error: error.message, codigo: error.codigo });
    }
  }));

  return router;
}

export default createStandbyAnaliseRouter();
