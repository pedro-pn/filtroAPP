import { readFileSync } from 'node:fs';

import { busRoute, drivingRoute } from './google-maps.js';

/*
 * Tempo de viagem estimado de cada trajeto (feature 044), para a tela já vir preenchida. Quem simula ajusta quando o site
 * de compra mostra outro. Nenhum valor vem da IA:
 *
 * - Ônibus: horários das linhas no Google Maps. Sem linha cadastrada, tempo de carro com acréscimo.
 * - Avião: o Google não tem voos na API. Vale a duração dos voos regulares registrados na ANAC (flight-times.json,
 *   refeito por scripts/update-flight-times.mjs), direto ou com uma conexão.
 */

const { minutes: FLIGHT_MINUTES } = JSON.parse(readFileSync(new URL('./flight-times.json', import.meta.url), 'utf8'));

// Ônibus parado em rodoviária e lanche: nas 8 rotas comparadas com a Quero Passagem em 21/12/2026, a viagem levou de
// 1,2 a 1,85 vez o tempo de carro, com 1,4 no meio.
const BUS_ROAD_FACTOR = 1.4;
// Espera típica na conexão: a malha de janeiro de 2027 dá de 1h15 (melhor voo) a 2h30 (voo mediano) nas rotas com oferta.
const CONNECTION_MINUTES = 120;
// Espera em cada troca de bilhete, num trajeto em trechos. A tela informa os mesmos valores.
const CHANGE_MINUTES = { BUS: 60, PLANE: CONNECTION_MINUTES };

/** Duração do voo entre dois aeroportos: direto, se houver; senão, com a conexão mais curta. Null sem nenhum dos dois. */
export function flightTime(from, to, table = FLIGHT_MINUTES) {
  const direct = table[from]?.[to];
  if (direct) return { minutes: direct, source: 'FLIGHT' };
  const connections = Object.entries(table[from] || {}).flatMap(([hub, first]) => {
    const second = table[hub]?.[to];
    return second ? [first + second] : [];
  });
  return connections.length ? { minutes: Math.min(...connections) + CONNECTION_MINUTES, source: 'FLIGHT_CONNECTION' } : null;
}

async function busTime(from, to, { bus, route }) {
  const line = await bus(from, to);
  if (line) return { minutes: line.minutes, source: 'BUS_LINE' };
  const road = await route(from, to);
  return road ? { minutes: Math.round(road.minutes * BUS_ROAD_FACTOR), source: 'ROAD' } : null;
}

/**
 * Tempo do trajeto inteiro, com as trocas entre trechos, e de onde ele veio. Trecho sem tempo deixa o trajeto sem
 * estimativa: a tela pede o valor. "point" transforma o terminal no lugar que o Google procura.
 */
export async function estimateTravel(mode, legs, point, { bus = busRoute, route = drivingRoute } = {}) {
  const times = await Promise.all(legs.map(({ departure, arrival }) => mode === 'PLANE'
    ? flightTime(departure.iata, arrival.iata)
    : busTime(point(departure), point(arrival), { bus, route }).catch(() => null)));
  if (times.some(time => !time)) return { estimatedMinutes: null, estimateSource: null };
  // Com trechos de origens diferentes, vale avisar da menos precisa.
  const source = ['ROAD', 'FLIGHT_CONNECTION'].find(value => times.some(time => time.source === value)) || times[0].source;
  return { estimatedMinutes: times.reduce((sum, time) => sum + time.minutes, 0) + (times.length - 1) * CHANGE_MINUTES[mode], estimateSource: source };
}
