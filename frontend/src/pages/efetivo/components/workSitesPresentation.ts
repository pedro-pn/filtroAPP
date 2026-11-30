import type { ReconciliationView, WorkSiteObservationView, WorkSiteOrigin, WorkSitePrecision, WorkSiteStatus, WorkSiteView } from '../../../api/workSites';

// Apresentação dos locais das obras (feature 043). A leitura de coordenada espelha a do
// backend (backend/src/lib/work-sites/geo.js) para o formulário avisar antes de enviar.

const NUMBER = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const AT_PATTERN = new RegExp(String.raw`@${NUMBER},\s*${NUMBER}`);
const QUERY_PATTERN = new RegExp(String.raw`[?&](?:q|query|ll|destination)=${NUMBER},\s*${NUMBER}`);
const PLAIN_PATTERN = new RegExp(String.raw`^\s*${NUMBER}\s*[,;\s]\s*${NUMBER}\s*$`);

export function parseCoordinates(input: string | null | undefined): { latitude: number; longitude: number } | null {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (!text) return null;
  try { text = decodeURIComponent(text); } catch { /* mantém o texto original */ }
  const match = text.match(AT_PATTERN) || text.match(QUERY_PATTERN) || text.match(PLAIN_PATTERN);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (latitude === 0 && longitude === 0) return null;
  return { latitude, longitude };
}

export const ORIGIN_LABELS: Record<WorkSiteOrigin, string> = {
  BUDGET: 'Orçamento',
  REGISTRATION: 'Cadastro',
  OBSERVED: 'Observado pelo GPS',
  MANUAL: 'Manual'
};

export const STATUS_LABELS: Record<WorkSiteStatus, string> = {
  SUGGESTED: 'Sugerido',
  CONFIRMED: 'Confirmado',
  DISMISSED: 'Removido'
};

export const PRECISION_LABELS: Record<WorkSitePrecision, string> = {
  PRECISE: 'Preciso',
  REGION: 'Só a cidade'
};

const CONFIDENCE_LABELS: Record<string, string> = {
  exata: 'endereço encontrado',
  parcial: 'endereço aproximado: confira',
  regiao: 'só a cidade foi encontrada'
};

// A Sede vem da configuração do Precifica, não de um orçamento.
export function originLabel(site: Pick<WorkSiteView, 'scope' | 'origin'>) {
  if (site.scope === 'SEDE' && site.origin === 'BUDGET') return 'Precifica';
  return ORIGIN_LABELS[site.origin];
}

export function confidenceLabel(confidence: string | null | undefined) {
  return confidence ? CONFIDENCE_LABELS[confidence] || null : null;
}

export function formatRadius(meters: number) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
}

export function formatCoordinates(latitude: number, longitude: number) {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

// Erros por campo do servidor ({ campo: mensagem } ou lista) → mapa simples.
export function serverFieldErrors(fields: unknown): Record<string, string> {
  if (Array.isArray(fields)) {
    return Object.fromEntries(fields
      .filter((item): item is { path: string; message: string } => Boolean(item) && typeof item.path === 'string')
      .map(item => [item.path, item.message]));
  }
  if (fields && typeof fields === 'object') {
    return Object.fromEntries(Object.entries(fields as Record<string, unknown>).filter(([, value]) => typeof value === 'string')) as Record<string, string>;
  }
  return {};
}

// Título da conciliação por tipo (US4).
export const RECONCILIATION_TITLES: Record<ReconciliationView['kind'], string> = {
  FAR_FROM_SITE: 'Local divergente',
  REFINE_REGION: 'Refinar local',
  NO_SITE: 'Obra sem local'
};

// Resumo do local observado pelo GPS de uma obra (US4).
export function observationText(observation: WorkSiteObservationView, sites: WorkSiteView[]) {
  const sample = `${observation.punchCount} batidas em ${observation.dayCount} dias`;
  const nearest = sites.find(site => site.id === observation.nearestSiteId);
  if (!nearest || observation.nearestDistanceM == null) return `Observado pelo GPS (${sample}); a obra não tem local para comparar.`;
  if (observation.nearestDistanceM <= nearest.radiusM) return `Observado pelo GPS: confere com "${nearest.label}" (${sample}).`;
  return `Observado pelo GPS a ${formatRadius(observation.nearestDistanceM)} de "${nearest.label}" (${sample}).`;
}
