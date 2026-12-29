import { punchRetentionStart } from '../../pontomais/punch-locations.js';
import { haversineMeters, isValidCoordinate, nearestSite, ownersAt } from '../../work-sites/geo.js';
import { FAR_FROM_ALLOCATION_M, LOCATION_COLLECTION_START, MAX_RELIABLE_ACCURACY_M } from '../../work-sites/thresholds.js';

/*
 * Fonte "Localização" da conferência de alocação (feature 043).
 *
 * Função pura: recebe as batidas do dia, os locais ativos e a alocação vigente (salva ou
 * sugerida) e devolve o estado e a lista de batidas para exibir. É anexada ao dia DEPOIS da
 * sugestão, do fingerprint e das pendências e não alimenta nenhum deles (D2/FR-029).
 *
 * Estados e precedência (FR-026): Não disponível → Sem GPS → Confirma → Ambíguo →
 * Inconclusivo (viagem) → Diverge → Inconclusivo. Os "donos" de uma batida são os projetos
 * e/ou a Sede cujos locais a contêm, medindo do centro de cada local (FR-018).
 */

const EVIDENCE_SOURCES = new Set(['APP', 'APP_OFFLINE']);
const ALLOCATION_KINDS = new Set(['PROJECT', 'TRAVEL', 'SEDE', 'VISITA_TECNICA']);
const SEDE_KEY = 'sede';
const REASONS = Object.freeze({
  unavailable: 'Localização não disponível para este dia.',
  noPunches: 'Nenhuma batida no dia.',
  noReliable: 'Nenhuma batida com GPS confiável no dia.',
  confirms: 'Há batida dentro do local da alocação do dia.',
  confirmsRegion: 'Há batida na região (cidade) da alocação do dia; o local cadastrado é só de cidade.',
  ambiguous: 'As batidas caíram numa área com mais de um local (região compartilhada).',
  visit: 'Visita técnica ainda sem missão: não há local para comparar.',
  travel: 'Dia de viagem: as batidas mostram o trajeto.',
  divergesOther: 'Há batida no local de outra obra ou da Sede, e nenhuma no local da alocação.',
  divergesFar: 'Todas as batidas ficaram a mais de 30 km do local da alocação.',
  noAllocationSite: 'A alocação do dia não tem local cadastrado para comparar.',
  outsideRadius: 'As batidas ficaram fora do raio do local da alocação, a menos de 30 km.'
});

function dateKeyOf(value) {
  if (!value) return null;
  return typeof value === 'string' ? value.slice(0, 10) : new Date(value).toISOString().slice(0, 10);
}

function isPurged(punch, retentionStart) {
  return Boolean(punch.purgedAt) || dateKeyOf(punch.workDate) < retentionStart;
}

/*
 * Batida que conta como evidência (FR-025): coordenada, origem app ou app offline e precisão
 * de até 1 km; a do app offline sem precisão informada também conta. Batida expurgada conta
 * pelo resumo derivado quando a origem era confiável.
 */
export function isReliablePunch(punch) {
  if (!EVIDENCE_SOURCES.has(punch.source)) return false;
  if (punch.latitude == null && punch.retainedSummary) {
    return Boolean(punch.retainedSummary.nearestSiteId || punch.retainedSummary.insideSiteIds?.length);
  }
  if (punch.noFix || !isValidCoordinate(punch.latitude, punch.longitude)) return false;
  if (punch.accuracyM == null) return punch.source === 'APP_OFFLINE';
  return Number(punch.accuracyM) <= MAX_RELIABLE_ACCURACY_M;
}

function flagsOf(punch) {
  const flags = [];
  if (punch.noFix) flags.push('NO_FIX');
  if (punch.accuracyM != null && Number(punch.accuracyM) > MAX_RELIABLE_ACCURACY_M) flags.push('LOW_ACCURACY');
  if (punch.source === 'WHATSAPP') flags.push('WHATSAPP');
  if (punch.source === 'APP_OFFLINE') flags.push('OFFLINE');
  if (punch.source === 'ADJUSTMENT') flags.push('ADJUSTMENT');
  if (punch.declaredAddress) flags.push('DECLARED_ADDRESS');
  return flags;
}

function nearestOf(punch, sites) {
  if (!sites.length) return null;
  if (isValidCoordinate(punch.latitude, punch.longitude)) {
    const nearest = nearestSite({ latitude: punch.latitude, longitude: punch.longitude }, sites);
    if (!nearest) return null;
    return {
      siteId: nearest.site.id,
      projectId: nearest.site.scope === 'SEDE' ? null : nearest.site.projectId || null,
      isSede: nearest.site.scope === 'SEDE',
      distanceM: Math.round(nearest.distanceM),
      inside: nearest.distanceM <= Number(nearest.site.radiusM)
    };
  }
  const summary = punch.retainedSummary;
  if (!summary?.nearestSiteId) return null;
  return {
    siteId: summary.nearestSiteId,
    projectId: summary.nearestProjectId || null,
    isSede: Boolean(summary.nearestIsSede),
    distanceM: summary.nearestDistanceM,
    inside: (summary.insideSiteIds || []).includes(summary.nearestSiteId)
  };
}

/*
 * Projeção de uma batida para a tela. Depois de 90 dias (ou do expurgo) coordenada, precisão
 * e endereços nunca saem do servidor, mesmo que o expurgo ainda não tenha rodado (D1).
 */
export function serializePunch(punch, { sites = [], retentionStart }) {
  const hidden = isPurged(punch, retentionStart);
  const flags = flagsOf(punch);
  if (hidden) flags.push('PURGED');
  return {
    sequence: punch.sequence,
    time: punch.punchTime,
    type: punch.punchType || null,
    source: punch.source,
    city: punch.city || null,
    address: hidden ? null : punch.detectedAddress || null,
    declaredAddress: hidden ? null : punch.declaredAddress || null,
    latitude: hidden ? null : punch.latitude ?? null,
    longitude: hidden ? null : punch.longitude ?? null,
    accuracyM: hidden ? null : punch.accuracyM ?? null,
    reliable: isReliablePunch(punch),
    flags,
    // Distância e local são derivados: continuam visíveis depois dos 90 dias (D1).
    nearest: nearestOf(punch, sites)
  };
}

export function serializePunches(punches = [], { sites = [], now = new Date() } = {}) {
  const retentionStart = punchRetentionStart(now);
  return [...punches]
    .sort((a, b) => a.sequence - b.sequence)
    .map(punch => serializePunch(punch, { sites, retentionStart }));
}

function emptyEvidence(state, reason) {
  return {
    state,
    reason,
    unconfirmedSite: false,
    gpsProjectIds: [],
    gpsSede: false,
    sharedCandidates: [],
    travel: null,
    punches: []
  };
}

function ownerKeysOf(punch, sites) {
  if (isValidCoordinate(punch.latitude, punch.longitude)) {
    const owners = ownersAt({ latitude: punch.latitude, longitude: punch.longitude }, sites);
    return { keys: [...owners.projectIds, ...(owners.sede ? [SEDE_KEY] : [])], siteIds: owners.siteIds };
  }
  const summary = punch.retainedSummary || {};
  return {
    keys: [...(summary.insideProjectIds || []), ...(summary.insideSede ? [SEDE_KEY] : [])],
    siteIds: summary.insideSiteIds || []
  };
}

function allocationKeysOf(value) {
  if (!value || !ALLOCATION_KINDS.has(value.kind)) return new Set();
  if (value.kind === 'SEDE') return new Set([SEDE_KEY]);
  return new Set(value.projectIds || []);
}

function siteKey(site) {
  return site.scope === 'SEDE' ? SEDE_KEY : site.projectId;
}

function candidateOf(key) {
  return key === SEDE_KEY ? { projectId: null, isSede: true } : { projectId: key, isSede: false };
}

function sortKeys(keys) {
  return [...keys].sort((a, b) => (a === SEDE_KEY) - (b === SEDE_KEY) || String(a).localeCompare(String(b)));
}

function travelCities(serialized) {
  const withCity = serialized.filter(item => item.city);
  if (!withCity.length) return { fromCity: null, toCity: null };
  return { fromCity: withCity[0].city, toCity: withCity.at(-1).city };
}

/*
 * Evidência de localização de um dia. `value` é a alocação vigente (salva ou sugerida): é
 * contra os locais dela que a batida confirma ou diverge. Só informativa (D2).
 */
export function locationEvidence({ dateKey, punches = [], sites = [], value = null, now = new Date() }) {
  if (dateKey < LOCATION_COLLECTION_START) return emptyEvidence('unavailable', REASONS.unavailable);
  const activeSites = sites.filter(site => site && site.status !== 'DISMISSED');
  const allocationKeys = allocationKeysOf(value);
  const allocationSites = activeSites.filter(site => allocationKeys.has(siteKey(site)));
  const serialized = serializePunches(punches, { sites: allocationSites.length ? allocationSites : activeSites, now });
  if (!serialized.length) return emptyEvidence('no_gps', REASONS.noPunches);

  const travel = value?.kind === 'TRAVEL' ? travelCities(serialized) : null;
  const reliable = [...punches].sort((a, b) => a.sequence - b.sequence).filter(isReliablePunch);
  if (!reliable.length) return { ...emptyEvidence('no_gps', REASONS.noReliable), travel, punches: serialized };

  const exclusiveOwners = new Set();
  const sharedOwners = new Set();
  const usedSiteIds = new Set();
  let confirmsByAllocation = false;
  let shared = false;
  let otherOnly = false;
  for (const punch of reliable) {
    const { keys, siteIds } = ownerKeysOf(punch, activeSites);
    if (!keys.length) continue;
    const ownsAllocation = keys.some(key => allocationKeys.has(key));
    const ownsOther = keys.some(key => !allocationKeys.has(key));
    if (keys.length === 1) exclusiveOwners.add(keys[0]);
    if (ownsAllocation && !ownsOther) {
      confirmsByAllocation = true;
      for (const id of siteIds) usedSiteIds.add(id);
    } else if (ownsAllocation && ownsOther) {
      shared = true;
      for (const key of keys) sharedOwners.add(key);
      for (const id of siteIds) usedSiteIds.add(id);
    } else {
      otherOnly = true;
    }
  }

  const gpsKeys = sortKeys(exclusiveOwners);
  const base = {
    ...emptyEvidence('inconclusive', REASONS.noAllocationSite),
    gpsProjectIds: gpsKeys.filter(key => key !== SEDE_KEY),
    gpsSede: exclusiveOwners.has(SEDE_KEY),
    travel,
    punches: serialized,
    unconfirmedSite: activeSites.some(site => usedSiteIds.has(site.id) && site.status === 'SUGGESTED')
      || (!usedSiteIds.size && allocationSites.some(site => site.status === 'SUGGESTED'))
  };

  if (confirmsByAllocation) {
    const region = activeSites.filter(site => usedSiteIds.has(site.id)).every(site => site.precision === 'REGION');
    return { ...base, state: 'confirms', reason: region ? REASONS.confirmsRegion : REASONS.confirms };
  }
  if (shared) {
    return { ...base, state: 'ambiguous', reason: REASONS.ambiguous, sharedCandidates: sortKeys(sharedOwners).map(candidateOf) };
  }
  if (value?.kind === 'TRAVEL') return { ...base, state: 'inconclusive', reason: REASONS.travel };
  if (value?.kind === 'VISITA_TECNICA' && !allocationKeys.size) return { ...base, reason: REASONS.visit };
  if (otherOnly) return { ...base, state: 'diverges', reason: REASONS.divergesOther };
  if (allocationSites.length) {
    const located = reliable.filter(punch => isValidCoordinate(punch.latitude, punch.longitude));
    const allFar = located.length > 0 && located.every(punch => allocationSites.every(site => haversineMeters(punch, site) > FAR_FROM_ALLOCATION_M));
    if (allFar) return { ...base, state: 'diverges', reason: REASONS.divergesFar };
    return { ...base, state: 'inconclusive', reason: REASONS.outsideRadius };
  }
  return base;
}
