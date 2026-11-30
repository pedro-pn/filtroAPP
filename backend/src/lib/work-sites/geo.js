/*
 * Utilitários geográficos puros da feature 043 (localização das batidas e locais das obras).
 *
 * Pontos são objetos `{ latitude, longitude }` em graus decimais. Locais (`WorkSiteLocation`)
 * trazem `{ id, scope, projectId, status, latitude, longitude, radiusM }`; contenção e
 * distância são sempre medidas a partir do centro do local (FR-018).
 */

const EARTH_RADIUS_M = 6_371_008.8;
const NUMBER = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const AT_PATTERN = new RegExp(String.raw`@${NUMBER},\s*${NUMBER}`);
const QUERY_PATTERN = new RegExp(String.raw`[?&](?:q|query|ll|destination)=${NUMBER},\s*${NUMBER}`);
const PLAIN_PATTERN = new RegExp(String.raw`^\s*${NUMBER}\s*[,;\s]\s*${NUMBER}\s*$`);

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

export function haversineMeters(from, to) {
  const lat1 = toRadians(Number(from.latitude));
  const lat2 = toRadians(Number(to.latitude));
  const deltaLat = lat2 - lat1;
  const deltaLng = toRadians(Number(to.longitude) - Number(from.longitude));
  const h = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Faixas válidas e diferente de 0,0 — o Ponto Mais manda "0.0,0.0" quando o celular não tem GPS.
export function isValidCoordinate(latitude, longitude) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return false;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return false;
  return !(latitude === 0 && longitude === 0);
}

function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/*
 * Lê "lat, lng", "lat lng" ou um link do Google Maps (`@lat,lng,`, `q=`, `query=`, `ll=`).
 * Devolve `{ latitude, longitude }` ou `null` quando não há coordenada válida.
 */
export function parseCoordinates(input) {
  if (typeof input !== 'string') return null;
  const text = safeDecode(input.trim());
  if (!text) return null;
  const match = text.match(AT_PATTERN) || text.match(QUERY_PATTERN) || text.match(PLAIN_PATTERN);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return isValidCoordinate(latitude, longitude) ? { latitude, longitude } : null;
}

function activeSites(sites = []) {
  return sites.filter(site => site && site.status !== 'DISMISSED'
    && isValidCoordinate(Number(site.latitude), Number(site.longitude))
    && Number(site.radiusM) > 0);
}

/*
 * Donos de um ponto (FR-018): locais que o contêm e, a partir deles, os projetos e a Sede.
 * Área coberta por locais de donos diferentes é região compartilhada — o chamador decide.
 */
export function ownersAt(point, sites = []) {
  const siteIds = [];
  const projectIds = new Set();
  let sede = false;
  for (const site of activeSites(sites)) {
    if (haversineMeters(point, site) > Number(site.radiusM)) continue;
    siteIds.push(site.id);
    if (site.scope === 'SEDE') sede = true;
    else if (site.projectId) projectIds.add(site.projectId);
  }
  return { siteIds, projectIds: [...projectIds].sort(), sede };
}

// Local ativo mais próximo do ponto, com a distância ao centro. `null` sem locais.
export function nearestSite(point, sites = []) {
  let best = null;
  for (const site of activeSites(sites)) {
    const distanceM = haversineMeters(point, site);
    if (!best || distanceM < best.distanceM) best = { site, distanceM };
  }
  return best;
}
