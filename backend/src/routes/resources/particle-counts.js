import { Router } from 'express';
import { z } from 'zod';

import asyncHandler from '../../lib/async-handler.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { jsonObjectSchema, rdoRoute } from '../../lib/api-contract/domains/rdo.js';
import { leituraContagemConfigurada } from '../../lib/particle-counts/leitura-openai.js';
import { caminhoDaFoto, consultarLeituras, lerFotoDeContagem } from '../../lib/particle-counts/leituras.js';
import { expensiveRouteLimit } from '../../lib/rate-limit.js';
import { requireAuth, requireModuleRole } from '../../middleware/auth.js';

// Leitura automática dos tickets de contagem de partículas no RDO (feature 045): quem preenche ou revisa o relatório.
// Cliente nunca acessa. Cada foto é autorizada pelo mesmo critério do download.
export const CONTAGEM_ROLES = ['rdo:manager', 'rdo:coordinator', 'rdo:collaborator'];
export const MAX_FOTOS_CONSULTA = 30;

const caminho = z.string().trim().min(1, 'Informe a foto.').max(500);
const lerSchema = z.object({ storagePath: caminho, refazer: z.boolean().optional() });
const consultarSchema = z.object({ storagePaths: z.array(caminho).min(1).max(MAX_FOTOS_CONSULTA, `No máximo ${MAX_FOTOS_CONSULTA} fotos.`) });

// uploads.js carrega o roteador de relatórios inteiro: só é importado quando a rota é usada (e nunca nos testes).
async function autorizarFotoPadrao(req, storagePath) {
  const { authorizeStoredFile } = await import('./uploads.js');
  return authorizeStoredFile(req, storagePath);
}
async function arquivoDaFotoPadrao(storagePath) {
  const { resolveStoredFilePath } = await import('./uploads.js');
  return resolveStoredFilePath(storagePath);
}

function responderErro(res, error) {
  if (!error?.codigo || !error?.status) throw error; // inesperado: segue para o tratador global
  return res.status(error.status).json({ error: error.message, codigo: error.codigo });
}

export function createParticleCountsRouter({
  authenticate = requireAuth,
  configurada = leituraContagemConfigurada,
  autorizarFoto = autorizarFotoPadrao,
  arquivoDaFoto = arquivoDaFotoPadrao,
  ler = lerFotoDeContagem,
  consultar = consultarLeituras,
  limites = expensiveRouteLimit('particle-count')
} = {}) {
  const router = Router();
  router.use(authenticate, requireModuleRole(...CONTAGEM_ROLES));

  defineRoute(router, rdoRoute('POST /ler', {
    tag: 'rdo-contagens-particulas',
    summary: 'Ler com IA os tickets de contagem de partículas de uma foto do RDO',
    body: lerSchema,
    responses: { 200: jsonObjectSchema },
    errors: [400, 401, 403, 404, 429, 502, 503, 504]
  }), ...limites, asyncHandler(async (req, res) => {
    const parsed = lerSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Foto inválida.', codigo: 'INVALIDA' });
    }
    if (!configurada()) {
      return res.status(503).json({ error: 'A leitura automática das contagens não está habilitada neste servidor.', codigo: 'DESABILITADA' });
    }
    const storagePath = caminhoDaFoto(parsed.data.storagePath);
    if (!storagePath) return res.status(400).json({ error: 'Foto inválida.', codigo: 'INVALIDA' });
    const arquivo = await arquivoDaFoto(storagePath);
    if (!arquivo) return res.status(404).json({ error: 'Foto não encontrada.' });
    if (!(await autorizarFoto(req, storagePath))) {
      return res.status(403).json({ error: 'Você não tem permissão para acessar esta foto.' });
    }
    try {
      const leitura = await ler({ storagePath, arquivo, refazer: parsed.data.refazer === true, usuarioId: req.auth.user.id });
      return res.json({ leitura });
    } catch (error) {
      return responderErro(res, error);
    }
  }));

  defineRoute(router, rdoRoute('POST /consultar', {
    tag: 'rdo-contagens-particulas',
    summary: 'Leituras já feitas dos tickets de contagem de partículas (sem chamar a IA)',
    body: consultarSchema,
    responses: { 200: jsonObjectSchema },
    errors: [400, 401, 403]
  }), asyncHandler(async (req, res) => {
    const parsed = consultarSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Fotos inválidas.', codigo: 'INVALIDA' });
    }
    // O formulário identifica a foto pela referência gravada no RDO (que pode ser de formato antigo, como
    // "/uploads/..."): a resposta devolve cada leitura com a referência pedida, não com o caminho normalizado.
    const pedidosPorCaminho = new Map();
    for (const pedido of new Set(parsed.data.storagePaths)) {
      const caminho = caminhoDaFoto(pedido);
      if (!caminho) continue;
      if (!pedidosPorCaminho.has(caminho)) pedidosPorCaminho.set(caminho, []);
      pedidosPorCaminho.get(caminho).push(pedido);
    }
    // Sequencial de propósito: até 30 autorizações sem disputar o pool do banco com o resto do RDO.
    const autorizados = [];
    for (const storagePath of pedidosPorCaminho.keys()) {
      if (await autorizarFoto(req, storagePath)) autorizados.push(storagePath);
    }
    const leituras = (await consultar(autorizados))
      .flatMap(leitura => (pedidosPorCaminho.get(leitura.storagePath) || []).map(pedido => ({ ...leitura, storagePath: pedido })));
    return res.json({ leituras, habilitada: configurada() });
  }));

  return router;
}

export default createParticleCountsRouter();
