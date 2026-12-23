import { buildCollaboratorHourlyRates } from '../../acompanhamento/collaborator-hourly-rates.js';
import { getRoleParamsResolver } from '../../acompanhamento/labor-cost.js';
import { getAnnualCollaboratorCosts } from '../../acompanhamento/settings.js';
import { collaboratorVisibilityWhere } from '../../collaborators/workforce-policy.js';
import prisma from '../../prisma.js';
import { simulateTeam, withoutLabor } from '../../../../../shared/modules/transport-simulation.js';
import { TransportSimulationError, busRoute, drivingRoute, locateAddress, mapsAvailable } from './google-maps.js';
import { searchTickets, ticketSearchAvailable } from './tickets.js';
import { estimateTravel } from './travel-times.js';

/*
 * Simulador de transporte (feature 044). Só leitura: nada da simulação é gravado. O cálculo fica em
 * shared/modules/transport-simulation.js e roda aqui, porque o valor-hora só vai para quem pode vê-lo.
 */

export function simulationAvailability() {
  return { maps: mapsAvailable(), tickets: mapsAvailable() && ticketSearchAvailable() };
}

/**
 * Colaboradores ativos com o valor-hora do cenário "viagem" (com adicional de transferência) na data da viagem: o mesmo
 * número do diálogo "Valor/hora do colaborador" do Acompanhamento.
 */
export async function loadCollaboratorRates({ date, ids = null }, {
  database = prisma,
  loadRoleParams = getRoleParamsResolver,
  loadAnnualCosts = getAnnualCollaboratorCosts
} = {}) {
  const [collaborators, roleParams, annualCosts] = await Promise.all([
    database.collaborator.findMany({
      where: { isActive: true, ...collaboratorVisibilityWhere('EFETIVO'), ...(ids ? { id: { in: ids } } : {}) },
      select: {
        id: true,
        name: true,
        jobRole: { select: { id: true, name: true } },
        jobRoleHistory: { select: { jobRoleId: true, effectiveDate: true, jobRole: { select: { id: true, name: true } } } }
      },
      orderBy: { name: 'asc' }
    }),
    loadRoleParams(),
    loadAnnualCosts()
  ]);
  return collaborators.map(collaborator => {
    const rates = buildCollaboratorHourlyRates({ collaborator, referenceDate: date, roleParams, annualCosts });
    return {
      id: collaborator.id,
      name: collaborator.name,
      role: rates.role || collaborator.jobRole?.name || null,
      hourlyCost: rates.scenarios.find(item => item.scenario === 'viagem')?.hourlyCost ?? null
    };
  });
}

/** Lista da tela: o valor-hora só para quem pode vê-lo; os demais sabem apenas se o cargo tem custo cadastrado. */
export async function listSimulationCollaborators({ date }, { canSeeRates, loadRates = loadCollaboratorRates }) {
  const collaborators = await loadRates({ date });
  return collaborators.map(({ hourlyCost, ...person }) => ({
    ...person,
    hasRate: hourlyCost > 0,
    ...(canSeeRates ? { hourlyCost } : {})
  }));
}

/**
 * Melhor opção de cada colaborador. Quem não vê o valor-hora recebe o custo total, sem o custo das horas. Colaborador
 * que saiu da lista (desligado ou fora do Efetivo) fica de fora.
 */
export async function simulateCosts({ date, collaboratorIds, paths }, { canSeeRates, loadRates = loadCollaboratorRates }) {
  const found = new Map((await loadRates({ date, ids: collaboratorIds })).map(person => [person.id, person]));
  const collaborators = collaboratorIds.flatMap(id => found.get(id) || []);
  const simulation = simulateTeam({ collaborators, paths });
  return { ...(canSeeRates ? simulation : withoutLabor(simulation)), showRates: canSeeRates };
}

async function locateEnds({ origin, destination }, locate) {
  const [from, to] = await Promise.all([locate(origin), locate(destination)]);
  return { origin: from, destination: to };
}

/** Localiza os dois endereços e a distância entre eles por estrada. */
export async function locateTrip(input, { locate = locateAddress, route = drivingRoute } = {}) {
  const ends = await locateEnds(input, locate);
  const road = await route(ends.origin, ends.destination).catch(() => null);
  return { ...ends, road };
}

function terminalPoint(terminal) {
  return { address: [terminal.name, terminal.city, terminal.state, 'Brasil'].filter(Boolean).join(', ') };
}

/**
 * Trajetos de um modal, com o tempo de viagem estimado e o tempo de carro do endereço até o terminal nas duas pontas. O
 * traslado decide muita comparação (um aeroporto a três horas da obra), então entra no tempo da viagem. Tempo que não
 * deu para calcular fica null e a tela pede o valor.
 */
export async function findTickets({ mode, scope = 'PURCHASE_SITES', ...input }, {
  userId,
  locate = locateAddress,
  route = drivingRoute,
  bus = busRoute,
  search = searchTickets
} = {}) {
  const { origin, destination } = await locateEnds(input, locate);
  for (const point of [origin, destination]) {
    if (!point.city || !point.state) {
      throw new TransportSimulationError(422, 'CITY_NOT_FOUND', `Não foi possível identificar a cidade de "${point.address}". Informe um endereço com cidade e estado.`);
    }
  }
  const { options, searchedAt } = await search({ mode, scope, origin, destination }, { userId });
  const leg = (from, to) => route(from, to).catch(() => null);
  return {
    mode,
    scope,
    searchedAt,
    options: await Promise.all(options.map(async option => {
      const [travel, toTerminal, fromTerminal] = await Promise.all([
        estimateTravel(mode, option.legs, terminalPoint, { bus, route }),
        leg(origin, terminalPoint(option.departure)),
        leg(terminalPoint(option.arrival), destination)
      ]);
      return {
        ...option,
        ...travel,
        transfers: { toTerminal, fromTerminal },
        transferMinutes: toTerminal && fromTerminal ? toTerminal.minutes + fromTerminal.minutes : null
      };
    }))
  };
}
