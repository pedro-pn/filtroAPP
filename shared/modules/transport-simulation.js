// Simulador de transporte do Efetivo (feature 044): para cada colaborador, compara todas as opções de passagem
// (ônibus e avião) somando a passagem, o traslado e o custo das horas em deslocamento, e escolhe a mais barata
// para ele. Função pura: o servidor calcula com o valor-hora, que não vai para o navegador de quem não pode vê-lo.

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
export function journeyMinutes(path) {
  if (!(path?.travelMinutes > 0)) return null;
  return path.travelMinutes + positive(path.transferMinutes) + positive(path.waitMinutes);
}

/** Opção que dá para calcular: passagem informada (zero vale) e tempo de viagem. */
export function isCompletePath(path) {
  return journeyMinutes(path) !== null && Number.isFinite(path.fare) && path.fare >= 0;
}

/**
 * Custo de uma opção para uma pessoa. O traslado (táxi, carro ou van até o embarque e do desembarque ao destino) é
 * por pessoa. Sem valor-hora, as horas e o total ficam null: tratar como zero favoreceria a opção mais demorada.
 */
export function pathCost(path, hourlyCost) {
  const minutes = journeyMinutes(path);
  const fare = cents(path.fare);
  const transfer = cents(positive(path.transferCost));
  const labor = hourlyCost > 0 ? cents((minutes / 60) * hourlyCost) : null;
  return { key: path.key, mode: path.mode, minutes, fare, transfer, labor, total: labor === null ? null : cents(fare + transfer + labor) };
}

// Empate no total: a passagem mais barata, depois a viagem mais curta.
function cheaper(a, b) {
  if (a.total !== b.total) return a.total < b.total;
  if (a.fare + a.transfer !== b.fare + b.transfer) return a.fare + a.transfer < b.fare + b.transfer;
  return a.minutes < b.minutes;
}

function cheapest(costs) {
  return costs.reduce((best, cost) => (cost.total !== null && (!best || cheaper(cost, best)) ? cost : best), null);
}

/**
 * Melhor opção de cada colaborador, o total da equipe e a economia em relação a mandar todos na passagem mais barata
 * (o que se faria sem contar as horas).
 */
export function simulateTeam({ collaborators, paths }) {
  const valid = paths.filter(isCompletePath);
  const people = collaborators.map(person => {
    const options = valid.map(path => pathCost(path, person.hourlyCost));
    const best = cheapest(options);
    const other = best ? cheapest(options.filter(option => option.mode !== best.mode)) : null;
    return {
      id: person.id,
      options,
      best: best?.key ?? null,
      total: best?.total ?? null,
      alternative: other ? { key: other.key, mode: other.mode, total: other.total, difference: cents(other.total - best.total) } : null
    };
  });
  const complete = people.length > 0 && people.every(person => person.total !== null);
  const total = complete ? cents(people.reduce((sum, person) => sum + person.total, 0)) : null;
  const choices = Object.fromEntries(valid.map(path => [path.key, people.filter(person => person.best === path.key).length]));

  const lowestFare = valid.reduce((best, path) => {
    if (!best) return path;
    const price = path.fare + positive(path.transferCost);
    const bestPrice = best.fare + positive(best.transferCost);
    return price < bestPrice || (price === bestPrice && journeyMinutes(path) < journeyMinutes(best)) ? path : best;
  }, null);
  const baselineTotal = lowestFare && complete
    ? cents(people.reduce((sum, person) => sum + person.options.find(option => option.key === lowestFare.key).total, 0))
    : null;
  return {
    people,
    total,
    choices,
    baseline: lowestFare ? { key: lowestFare.key, total: baselineTotal } : null,
    savings: baselineTotal !== null && total !== null ? cents(Math.max(0, baselineTotal - total)) : null,
    missingRates: people.filter(person => person.total === null && valid.length > 0).length
  };
}

/** Tira o custo das horas, de onde se chega ao valor-hora dividindo pelo tempo. Para quem não pode ver o valor-hora. */
export function withoutLabor(simulation) {
  return {
    ...simulation,
    people: simulation.people.map(person => ({ ...person, options: person.options.map(({ labor: _labor, ...option }) => option) }))
  };
}
