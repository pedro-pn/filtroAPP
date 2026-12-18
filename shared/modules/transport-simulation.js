// Simulador de transporte do Efetivo (feature 044): compara ônibus e avião somando a passagem e o custo das
// horas que o colaborador passa em deslocamento. Função pura, usada pela tela e coberta por backend/test.

export const TRANSPORT_MODES = ['BUS', 'PLANE'];

// Espera padrão no terminal antes do embarque; editável na tela.
export const DEFAULT_WAIT_MINUTES = { BUS: 30, PLANE: 120 };

function cents(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function positive(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Tempo porta a porta: traslados + espera no terminal + viagem. Null sem o tempo da viagem. */
export function journeyMinutes(trip) {
  if (!(trip?.travelMinutes > 0)) return null;
  return trip.travelMinutes + positive(trip.transferMinutes) + positive(trip.waitMinutes);
}

/**
 * Custo de um modal para a equipe. A passagem é por pessoa; o custo dos traslados é do grupo e é rateado.
 * Colaborador sem valor-hora fica com custo null: tratar como zero favoreceria o transporte mais demorado.
 */
export function transportModeCost(trip, collaborators) {
  const minutes = journeyMinutes(trip);
  if (minutes === null || !Number.isFinite(trip.fare) || trip.fare < 0 || !collaborators.length) return null;
  const transfer = cents(positive(trip.transferCost) / collaborators.length);
  const people = collaborators.map(person => {
    const labor = person.hourlyCost > 0 ? cents((minutes / 60) * person.hourlyCost) : null;
    return {
      id: person.id,
      fare: cents(trip.fare),
      transfer,
      labor,
      total: labor === null ? null : cents(trip.fare + transfer + labor)
    };
  });
  const sum = key => cents(people.reduce((total, person) => total + (person[key] ?? 0), 0));
  const complete = people.every(person => person.total !== null);
  return {
    minutes,
    people,
    fare: sum('fare'),
    transfer: sum('transfer'),
    labor: sum('labor'),
    total: complete ? sum('total') : null,
    missingRates: people.filter(person => person.total === null).length
  };
}

function cheaperOf(bus, plane) {
  if (!Number.isFinite(bus) || !Number.isFinite(plane)) return { cheaper: null, difference: null };
  const difference = cents(Math.abs(bus - plane));
  return { cheaper: difference === 0 ? 'TIE' : bus < plane ? 'BUS' : 'PLANE', difference };
}

/** Compara os dois modais para a equipe e para cada colaborador. */
export function compareTransport({ collaborators, trips }) {
  const bus = transportModeCost(trips.BUS, collaborators);
  const plane = transportModeCost(trips.PLANE, collaborators);
  return {
    modes: { BUS: bus, PLANE: plane },
    ...cheaperOf(bus?.total, plane?.total),
    people: collaborators.map((person, index) => {
      const busTotal = bus?.people[index].total ?? null;
      const planeTotal = plane?.people[index].total ?? null;
      return { id: person.id, bus: busTotal, plane: planeTotal, ...cheaperOf(busTotal, planeTotal) };
    })
  };
}

/**
 * Opção de passagem com o menor custo total (passagem + horas), não a de menor tarifa. Sem equipe ou sem
 * valor-hora, vale a menor tarifa. Devolve -1 quando não há opção.
 */
export function bestTicketIndex(options, collaborators, waitMinutes = 0) {
  const hourly = collaborators.reduce((total, person) => total + positive(person.hourlyCost), 0);
  const average = collaborators.length ? hourly / collaborators.length : 0;
  let best = -1;
  let bestCost = Infinity;
  options.forEach((option, index) => {
    const minutes = option.travelMinutes + positive(option.transferMinutes) + positive(waitMinutes);
    const cost = option.fare + (minutes / 60) * average;
    if (cost < bestCost) {
      best = index;
      bestCost = cost;
    }
  });
  return best;
}
