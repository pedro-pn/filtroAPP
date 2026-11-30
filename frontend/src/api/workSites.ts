import { apiClient } from './client';

// Locais das obras usados pela localização das batidas (feature 043). Contrato em
// specs/043-localizacao-ponto-conferencia/contracts/conferencia-localizacao-api.md.

export const WORK_SITES_QUERY_KEY = 'allocation-review-work-sites';

export type WorkSiteScope = 'PROJECT' | 'SEDE';
export type WorkSiteOrigin = 'BUDGET' | 'REGISTRATION' | 'OBSERVED' | 'MANUAL';
export type WorkSiteStatus = 'SUGGESTED' | 'CONFIRMED' | 'DISMISSED';
export type WorkSitePrecision = 'PRECISE' | 'REGION';
export type WorkSiteAction = 'CONFIRM' | 'UPDATE' | 'DISMISS' | 'RESTORE';
export type WorkSiteStatusFilter = 'ACTIVE' | 'SUGGESTED' | 'CONFIRMED' | 'DISMISSED' | 'ALL';

export interface WorkSiteView {
  id: string;
  scope: WorkSiteScope;
  projectId: string | null;
  origin: WorkSiteOrigin;
  status: WorkSiteStatus;
  precision: WorkSitePrecision;
  latitude: number;
  longitude: number;
  radiusM: number;
  label: string;
  referenceAddress: string | null;
  geocodeConfidence: 'exata' | 'parcial' | 'regiao' | null;
  sourceDetail: Record<string, unknown> | null;
  decidedBy: { id: string; name: string | null } | null;
  decidedAt: string | null;
  updatedAt: string | null;
}

export interface WorkSiteObservationView {
  id: string;
  latitude: number;
  longitude: number;
  spreadM: number;
  punchCount: number;
  dayCount: number;
  periodStart: string;
  periodEnd: string;
  nearestSiteId: string | null;
  nearestDistanceM: number | null;
}

export interface ReconciliationView {
  id: string;
  projectId: string;
  kind: 'NO_SITE' | 'REFINE_REGION' | 'FAR_FROM_SITE';
  status: 'OPEN' | 'RESOLVED';
  siteId: string | null;
  recommendedDecision: 'USE_OBSERVED' | null;
  observedLatitude: number;
  observedLongitude: number;
  observedSpreadM: number;
  punchCount: number;
  dayCount: number;
  distanceM: number | null;
  decision: ReconciliationDecision | null;
  createdAt: string | null;
}

export type ReconciliationDecision = 'USE_OBSERVED' | 'KEEP_EXISTING' | 'KEEP_BOTH' | 'MANUAL';

export interface WorkSiteProjectRow {
  project: { id: string; code: string; name: string; clientName: string | null; isActive: boolean; offshore: boolean };
  sites: WorkSiteView[];
  observations: WorkSiteObservationView[];
  openReconciliation: ReconciliationView | null;
}

export interface WorkSitesResponse {
  sede: WorkSiteView[];
  projects: WorkSiteProjectRow[];
  counts: { suggested: number; confirmed: number; reconciliationsOpen: number; projectsWithoutSite: number };
  lastPreparedAt: string | null;
  preparationWarnings: Array<{ projectId: string | null; message: string }>;
}

export interface WorkSiteFormInput {
  coordinates: string;
  radiusKm: number;
  label: string;
  referenceAddress?: string;
}

const base = '/efetivo/conferencia-alocacao/locais';

export async function getWorkSites(params: { status?: WorkSiteStatusFilter; pendingOnly?: boolean; search?: string } = {}) {
  const { data } = await apiClient.get<WorkSitesResponse>(base, {
    params: {
      ...(params.status && params.status !== 'ACTIVE' ? { status: params.status } : {}),
      ...(params.pendingOnly ? { pendentes: 'true' } : {}),
      ...(params.search ? { busca: params.search } : {})
    }
  });
  return data;
}

export async function createWorkSite(input: WorkSiteFormInput & { scope: WorkSiteScope; projectId?: string }) {
  const { data } = await apiClient.post<WorkSiteView>(base, input);
  return data;
}

export async function updateWorkSite(id: string, input: Partial<WorkSiteFormInput> & { action: WorkSiteAction; note?: string }) {
  const { data } = await apiClient.patch<WorkSiteView>(`${base}/${id}`, input);
  return data;
}

export async function resolveReconciliation(id: string, input: { decision: ReconciliationDecision; manual?: { coordinates: string; radiusKm: number; label: string } }) {
  const { data } = await apiClient.post<{ reconciliation: ReconciliationView; sites: WorkSiteView[] }>(`${base}/conciliacoes/${id}/resolver`, input);
  return data;
}

export async function prepareWorkSites() {
  const { data } = await apiClient.post<{ created: number; superseded: number; warnings: Array<{ projectId: string | null; message: string }> }>(`${base}/preparar`);
  return data;
}
