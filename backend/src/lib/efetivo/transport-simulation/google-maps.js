import env from '../../../config/env.js';
import { COUNTER_KINDS, brasiliaDayStart, incrementUsageCounter } from '../../abuse/usage-counters.js';
import { createKeyedTtlCache } from '../../ttl-cache.js';

/*
 * Adaptador do Google Maps para o simulador de transporte (feature 044), trazido do Precifica
 * (backend/src/comercial/distancias.js) e ampliado com o tempo de estrada e a cidade/UF do endereço.
 *
 *   Places Autocomplete (New)  texto digitado → sugestões com placeId
 *   Geocoding                  endereço → endereço oficial, cidade/UF e nível de confiança
 *   Routes                     distância e tempo de carro entre dois pontos, e horários das linhas de ônibus
 *
 * São três APIs a habilitar no mesmo projeto do Google, todas no nível Essentials (10.000 chamadas grátis por mês
 * cada, somando o Precifica quando a chave é do mesmo projeto). O teto diário fica no banco: um laço acidental para
 * de consultar em vez de aparecer só na fatura. Modos: off (padrão), fake (testes) e real.
 */

const GEOCODING_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const REQUEST_TIMEOUT_MS = 8000;
export const MIN_SUGGESTION_LENGTH = 4;
const MAX_SUGGESTIONS = 6;

// Tipos que significam "achei a região, não o lugar": a distância até o centro da cidade parece certa e não é.
const REGION_TYPES = new Set([
  'locality', 'political', 'administrative_area_level_1', 'administrative_area_level_2', 'country', 'postal_code'
]);

const addressCache = createKeyedTtlCache(24 * 60 * 60 * 1000, 500);
const routeCache = createKeyedTtlCache(6 * 60 * 60 * 1000, 500);

export class TransportSimulationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'TransportSimulationError';
    this.status = status;
    this.code = code;
  }
}

async function consumeQuota(kind, limit, message) {
  const row = await incrementUsageCounter({ kind, periodStart: brasiliaDayStart(), count: 1 });
  if (row.count > limit) throw new TransportSimulationError(429, 'MAPS_DAILY_LIMIT', message);
}

const defaults = {
  config: env,
  request: (...args) => fetch(...args),
  consumeCall: config => consumeQuota(COUNTER_KINDS.MAPS_CALLS_DAY, config.googleMapsDailyCalls,
    `Limite diário de consultas ao mapa atingido (${config.googleMapsDailyCalls}). Informe os tempos manualmente.`),
  consumeSuggestion: config => consumeQuota(COUNTER_KINDS.MAPS_SUGGESTIONS_DAY, config.googleMapsDailySuggestions,
    `Limite diário de sugestões de endereço atingido (${config.googleMapsDailySuggestions}). Digite o endereço completo.`)
};

export function mapsAvailable(config = env) {
  return config.googleMapsMode === 'fake' || (config.googleMapsMode === 'real' && Boolean(config.googleMapsApiKey));
}

function assertAvailable(config) {
  if (mapsAvailable(config)) return;
  throw new TransportSimulationError(503, 'MAPS_DISABLED', config.googleMapsMode === 'real'
    ? 'A chave do Google Maps não está configurada neste servidor.'
    : 'A busca de endereços está desligada neste servidor.');
}

function normalizeText(value) {
  return String(value || '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
}

async function callGoogle(request, url, options = {}) {
  let response;
  try {
    response = await request(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new TransportSimulationError(503, 'MAPS_UNAVAILABLE', 'Não foi possível falar com o Google Maps. Tente novamente.');
  }
  const body = await response.json().catch(() => null);
  // O corpo do erro diz a causa (API não habilitada, chave restrita); vai para o log, nunca para a tela.
  if (!response.ok || !body || body.error) {
    console.warn(JSON.stringify({ evento: 'google_maps_recusou', status: response.status, motivo: body?.error?.status ?? null }));
    throw new TransportSimulationError(502, 'MAPS_REJECTED', 'O Google Maps recusou a consulta. Avise o administrador se continuar.');
  }
  return body;
}

function postJson(body, fieldMask, config) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.googleMapsApiKey, 'X-Goog-FieldMask': fieldMask },
    body: JSON.stringify(body)
  };
}

/** Sugestões enquanto se digita. A espera entre teclas fica na tela; aqui valem o mínimo de letras e a cota própria. */
export async function suggestAddresses(term, overrides = {}) {
  const { config, request, consumeSuggestion } = { ...defaults, ...overrides };
  const input = String(term || '').trim();
  if (input.length < MIN_SUGGESTION_LENGTH) return [];
  assertAvailable(config);
  if (config.googleMapsMode === 'fake') {
    return [{ placeId: `fake:${normalizeText(input)}`, text: `${input} (modo de teste)` }];
  }
  await consumeSuggestion(config);
  const body = await callGoogle(request, AUTOCOMPLETE_URL, postJson(
    { input, languageCode: 'pt-BR', regionCode: 'BR', includedRegionCodes: ['br'] },
    'suggestions.placePrediction.placeId,suggestions.placePrediction.text', config
  ));
  return (body.suggestions || [])
    .map(item => ({ placeId: item.placePrediction?.placeId, text: item.placePrediction?.text?.text }))
    .filter(item => item.placeId && item.text)
    .slice(0, MAX_SUGGESTIONS);
}

function addressComponent(components, types, field) {
  for (const type of types) {
    const found = components.find(component => component.types?.includes(type));
    if (found?.[field]) return found[field];
  }
  return null;
}

function toLocation(result) {
  const types = result.types || [];
  const components = result.address_components || [];
  let confidence = 'EXACT';
  let warning = null;
  if (result.partial_match) {
    confidence = 'PARTIAL';
    warning = `O Google não achou exatamente o que foi digitado e usou "${result.formatted_address}". Confira antes de seguir.`;
  } else if (types.length && types.every(type => REGION_TYPES.has(type))) {
    confidence = 'REGION';
    warning = `Só a cidade foi localizada (${result.formatted_address}). Os traslados são contados até o centro dela.`;
  }
  return {
    address: result.formatted_address,
    placeId: result.place_id,
    city: addressComponent(components, ['locality', 'administrative_area_level_2'], 'long_name'),
    state: addressComponent(components, ['administrative_area_level_1'], 'short_name'),
    confidence,
    warning
  };
}

/** Endereço digitado (ou placeId escolhido na lista) → endereço oficial, cidade e UF. */
export async function locateAddress({ address, placeId = '' }, overrides = {}) {
  const { config, request, consumeCall } = { ...defaults, ...overrides };
  const text = String(address || '').trim();
  assertAvailable(config);
  if (config.googleMapsMode === 'fake') {
    return { address: `${text} (modo de teste)`, placeId: `fake:${normalizeText(text)}`, city: text.split(',')[0], state: 'SC', confidence: 'EXACT', warning: null };
  }
  return addressCache.get(placeId ? `place:${placeId}` : `text:${normalizeText(text)}`, async () => {
    await consumeCall(config);
    const url = new URL(GEOCODING_URL);
    // O placeId é o lugar exato que a pessoa viu na lista; geocodificar o texto de novo poderia cair em outro ponto.
    if (placeId) url.searchParams.set('place_id', placeId);
    else url.searchParams.set('address', text);
    url.searchParams.set('region', 'br');
    url.searchParams.set('language', 'pt-BR');
    url.searchParams.set('key', config.googleMapsApiKey);
    const body = await callGoogle(request, url.toString());
    if (body.status === 'OK' && body.results?.length) return toLocation(body.results[0]);
    if (['ZERO_RESULTS', 'NOT_FOUND', 'INVALID_REQUEST'].includes(body.status)) {
      throw new TransportSimulationError(422, 'ADDRESS_NOT_FOUND', `Endereço não encontrado: "${text}". Confira ou escolha uma sugestão da lista.`);
    }
    console.warn(JSON.stringify({ evento: 'google_maps_recusou', status: body.status }));
    throw new TransportSimulationError(502, 'MAPS_REJECTED', 'O Google Maps recusou a consulta. Avise o administrador se continuar.');
  });
}

function waypoint(point) {
  return point.placeId ? { placeId: point.placeId } : { address: point.address };
}

function routeKey(from, to) {
  return [from, to].map(point => point.placeId || normalizeText(point.address)).join('>');
}

/** Distância e tempo de carro, sem trânsito. Null quando não há rota rodoviária. */
export async function drivingRoute(from, to, overrides = {}) {
  const { config, request, consumeCall } = { ...defaults, ...overrides };
  assertAvailable(config);
  if (config.googleMapsMode === 'fake') return { km: 100, minutes: 90 };
  return routeCache.get(routeKey(from, to), async () => {
    await consumeCall(config);
    const body = await callGoogle(request, ROUTES_URL, postJson(
      { origin: waypoint(from), destination: waypoint(to), travelMode: 'DRIVE', languageCode: 'pt-BR', regionCode: 'BR' },
      'routes.distanceMeters,routes.duration', config
    ));
    const route = body.routes?.[0];
    const seconds = Number.parseInt(route?.duration, 10);
    if (!Number.isFinite(seconds)) return null;
    return { km: Math.round((route.distanceMeters || 0) / 1000), minutes: Math.round(seconds / 60) };
  });
}

// Trecho menor que isto é ônibus urbano até a rodoviária: o traslado já é contado à parte.
const INTERCITY_MINUTES = 45;

/** Terça-feira, 6 h de Brasília, daqui a 2 a 8 dias: um dia comum, dentro dos 100 dias que o Google aceita. */
function ordinaryDeparture(now = new Date()) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 2, 9));
  date.setUTCDate(date.getUTCDate() + (2 - date.getUTCDay() + 7) % 7);
  return date.toISOString();
}

/** Do primeiro embarque ao último desembarque dos ônibus de estrada, com a espera nas baldeações. */
function busJourney(route) {
  const rides = (route.legs || []).flatMap(leg => leg.steps || []).flatMap(step => {
    const start = Date.parse(step.transitDetails?.stopDetails?.departureTime);
    const end = Date.parse(step.transitDetails?.stopDetails?.arrivalTime);
    return end > start ? [{ start, end }] : [];
  });
  const intercity = rides.filter(ride => ride.end - ride.start >= INTERCITY_MINUTES * 60_000);
  const used = intercity.length ? intercity : rides;
  return used.length ? { buses: used.length, minutes: Math.round((used.at(-1).end - used[0].start) / 60_000) } : null;
}

/**
 * Tempo de ônibus entre duas rodoviárias, pelos horários das linhas. O Google devolve várias viagens: valem as com menos
 * ônibus, e entre elas a de duração do meio. Null quando não há linha cadastrada.
 */
export async function busRoute(from, to, overrides = {}) {
  const { config, request, consumeCall } = { ...defaults, ...overrides };
  assertAvailable(config);
  if (config.googleMapsMode === 'fake') return { minutes: 120, buses: 1 };
  return routeCache.get(`bus:${routeKey(from, to)}`, async () => {
    await consumeCall(config);
    const body = await callGoogle(request, ROUTES_URL, postJson(
      {
        origin: waypoint(from), destination: waypoint(to), travelMode: 'TRANSIT', computeAlternativeRoutes: true,
        departureTime: ordinaryDeparture(), transitPreferences: { allowedTravelModes: ['BUS'] }, languageCode: 'pt-BR', regionCode: 'BR'
      },
      'routes.legs.steps.transitDetails.stopDetails.departureTime,routes.legs.steps.transitDetails.stopDetails.arrivalTime', config
    ));
    const journeys = (body.routes || []).map(busJourney).filter(Boolean);
    const buses = Math.min(...journeys.map(journey => journey.buses));
    const direct = journeys.filter(journey => journey.buses === buses).sort((a, b) => a.minutes - b.minutes);
    return direct.length ? direct[(direct.length - 1) >> 1] : null;
  });
}

/** Só para os testes: a memória de um caso não pode vazar para o outro. */
export function clearMapsCache() {
  addressCache.clear();
  routeCache.clear();
}
