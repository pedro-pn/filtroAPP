import { Router } from 'express';

import asyncHandler from '../../lib/async-handler.js';
import { defineRoute } from '../../lib/api-contract/registry.js';
import { efetivoRoute, jsonResponseSchema } from '../../lib/api-contract/domains/efetivo.js';
import { canSeeTransportRates, requireTransportSimulation } from '../../lib/efetivo/access.js';
import { TransportSimulationError, suggestAddresses } from '../../lib/efetivo/transport-simulation/google-maps.js';
import { collaboratorsQuerySchema, costSchema, suggestionSchema, ticketSearchSchema, tripSchema } from '../../lib/efetivo/transport-simulation/schemas.js';
import { findTickets, listSimulationCollaborators, locateTrip, simulateCosts, simulationAvailability } from '../../lib/efetivo/transport-simulation/service.js';
import { createMemoryRateLimit } from '../../lib/rate-limit.js';

const ok = { responses: { 200: jsonResponseSchema } };
const byUser = name => req => `${name}:${req.auth?.user?.id || req.ip}`;

function limit(name, max, message) {
  return createMemoryRateLimit({ name, windowMs: 60 * 1000, max, keyGenerator: byUser(name), message });
}

// Erro esperado (endereço não encontrado, cota, busca indisponível) vira mensagem na tela; o resto segue para o
// tratador global. Os endereços vão no corpo, não na URL, para não ficarem nos logs de acesso.
function handle(action) {
  return asyncHandler(async (req, res) => {
    try {
      res.json(await action(req));
    } catch (error) {
      if (!(error instanceof TransportSimulationError)) throw error;
      res.status(error.status).json({ error: error.message, code: error.code });
    }
  });
}

export function createTransportSimulationRouter({
  availability = simulationAvailability,
  collaborators = listSimulationCollaborators,
  suggest = suggestAddresses,
  locate = locateTrip,
  tickets = findTickets,
  costs = simulateCosts
} = {}) {
  const router = Router();
  router.use(requireTransportSimulation);

  defineRoute(router, efetivoRoute('GET /config', { summary: 'Simulador de transporte: recursos disponíveis no servidor', ...ok }), handle(async () => availability()));

  // O valor-hora só sai para administradores e o Gestor do Efetivo; os demais recebem os custos já calculados.
  defineRoute(router, efetivoRoute('GET /colaboradores', { summary: 'Simulador de transporte: colaboradores e cargo (valor-hora só para o gestor)', query: collaboratorsQuerySchema, ...ok, errors: [400, 401, 403] }),
    handle(async req => collaborators(collaboratorsQuerySchema.parse(req.query), { canSeeRates: canSeeTransportRates(req.auth.user) })));

  defineRoute(router, efetivoRoute('POST /custos', { summary: 'Simulador de transporte: melhor opção e custo da viagem de cada colaborador', body: costSchema, ...ok, errors: [400, 401, 403, 429] }),
    limit('transporte-custos', 120, 'Muitos recálculos em sequência. Aguarde um minuto.'),
    handle(async req => costs(costSchema.parse(req.body), { canSeeRates: canSeeTransportRates(req.auth.user) })));

  defineRoute(router, efetivoRoute('POST /enderecos', { summary: 'Simulador de transporte: sugestões de endereço', body: suggestionSchema, ...ok, errors: [400, 401, 403, 429, 502, 503] }),
    limit('transporte-enderecos', 60, 'Muitas buscas de endereço em sequência. Aguarde um minuto.'),
    handle(async req => ({ items: await suggest(suggestionSchema.parse(req.body).term) })));

  defineRoute(router, efetivoRoute('POST /trajeto', { summary: 'Simulador de transporte: localizar origem e destino', body: tripSchema, ...ok, errors: [400, 401, 403, 422, 429, 502, 503] }),
    limit('transporte-trajeto', 20, 'Muitas simulações em sequência. Aguarde um minuto.'),
    handle(async req => locate(tripSchema.parse(req.body))));

  defineRoute(router, efetivoRoute('POST /passagens', { summary: 'Simulador de transporte: pesquisar trajetos de ônibus ou avião (sem preço)', body: ticketSearchSchema, ...ok, errors: [400, 401, 403, 422, 429, 502, 503, 504] }),
    limit('transporte-passagens', 10, 'Muitas buscas de passagem em sequência. Aguarde um minuto.'),
    handle(async req => tickets(ticketSearchSchema.parse(req.body), { userId: req.auth.user.id })));

  return router;
}
