import prisma from '../prisma.js';
import { getAllocationTrailsForRange } from '../acompanhamento/allocation-audit.js';
import { isSedeCostCenterCode } from '../acompanhamento/sede-cost-centers.js';
import { punchLocationCutoff, saoPauloDateKey } from '../pontomais/punch-locations.js';
import { haversineMeters, isValidCoordinate } from './geo.js';
import {
  MAX_RELIABLE_ACCURACY_M,
  OBSERVATION_CLUSTER_LINK_M,
  OBSERVATION_MIN_DAYS,
  OBSERVATION_MIN_PUNCHES,
  OBSERVATION_WINDOW_DAYS,
  RECONCILIATION_DISTANCE_M
} from './thresholds.js';

/*
 * Local observado pelo GPS e conciliação com os locais da obra (feature 043, US4, research R8).
 *
 * Amostra: batidas confiáveis dos últimos 60 dias de colaborador-dias em que a etiqueta do
 * ponto aponta UM projeto e o RDO ou a conferência confirmam o mesmo projeto. Etiqueta errada
 * não contamina o local. Agrupamento por ligação simples (10 km): frentes distantes da mesma
 * obra viram observações separadas. Nada muda nos locais sem decisão humana (D3).
 */

const DAY_MS = 86_400_000;
const ACTIVE = new Set(['SUGGESTED', 'CONFIRMED']);

function dateKeyOf(value) {
  return typeof value === 'string' ? value.slice(0, 10) : new Date(value).toISOString().slice(0, 10);
}

function shiftKey(key, days) {
  return new Date(new Date(`${key}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// p90 por posição mais próxima (nearest-rank).
function percentile90(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.9 * sorted.length) - 1)];
}

function isEvidencePunch(punch) {
  if (punch.source !== 'APP' && punch.source !== 'APP_OFFLINE') return false;
  if (punch.noFix || !isValidCoordinate(punch.latitude, punch.longitude)) return false;
  if (punch.accuracyM == null) return punch.source === 'APP_OFFLINE';
  return Number(punch.accuracyM) <= MAX_RELIABLE_ACCURACY_M;
}

/*
 * Amostras por projeto. `confirmedProjects`: Map("colaborador|data" → Set(projetos)) vinda dos
 * RDOs e dos dias salvos da conferência. `projectIds`: projetos considerados (ativos, sem Sede).
 */
export function collectObservationSamples({ punches = [], trails = new Map(), confirmedProjects = new Map(), projectIds = new Set() }) {
  const samples = new Map();
  for (const punch of punches) {
    if (!punch.collaboratorId || !isEvidencePunch(punch)) continue;
    const date = dateKeyOf(punch.workDate);
    const tagged = [...new Set(trails.get(punch.collaboratorId)?.get(date)?.tagProjectIds || [])];
    if (tagged.length !== 1 || !projectIds.has(tagged[0])) continue;
    const projectId = tagged[0];
    if (!confirmedProjects.get(`${punch.collaboratorId}|${date}`)?.has(projectId)) continue;
    const list = samples.get(projectId) || [];
    list.push({ latitude: punch.latitude, longitude: punch.longitude, date });
    samples.set(projectId, list);
  }
  return samples;
}

// Agrupamento por ligação simples: pontos a até 10 km de algum ponto do grupo entram nele.
function clusters(points) {
  const parent = points.map((_, index) => index);
  const find = index => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      if (haversineMeters(points[i], points[j]) <= OBSERVATION_CLUSTER_LINK_M) parent[find(i)] = find(j);
    }
  }
  const groups = new Map();
  points.forEach((point, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) || []), point]);
  });
  return [...groups.values()];
}

export function buildObservations(points = []) {
  return clusters(points).flatMap(group => {
    const days = [...new Set(group.map(point => point.date))].sort();
    if (group.length < OBSERVATION_MIN_PUNCHES || days.length < OBSERVATION_MIN_DAYS) return [];
    const center = { latitude: median(group.map(point => point.latitude)), longitude: median(group.map(point => point.longitude)) };
    return [{
      ...center,
      spreadM: Math.round(percentile90(group.map(point => haversineMeters(center, point)))),
      punchCount: group.length,
      dayCount: days.length,
      periodStart: days[0],
      periodEnd: days.at(-1)
    }];
  });
}

/*
 * Tipo de conciliação de uma observação contra os locais ativos da obra (FR-021):
 *   - NO_SITE: a obra não tem local;
 *   - nada: há local preciso a até 3 km;
 *   - REFINE_REGION: o observado está dentro de um local só de cidade;
 *   - FAR_FROM_SITE: longe de todo local preciso e fora de todo local de cidade.
 */
export function classifyObservation(observation, sites = []) {
  const active = sites.filter(site => ACTIVE.has(site.status));
  if (!active.length) return { kind: 'NO_SITE', siteId: null, distanceM: null };
  const measured = active.map(site => ({ site, distanceM: haversineMeters(observation, site) }));
  if (measured.some(item => item.site.precision === 'PRECISE' && item.distanceM <= RECONCILIATION_DISTANCE_M)) return null;
  const region = measured
    .filter(item => item.site.precision === 'REGION' && item.distanceM <= Number(item.site.radiusM))
    .sort((a, b) => a.distanceM - b.distanceM)[0];
  if (region) return { kind: 'REFINE_REGION', siteId: region.site.id, distanceM: Math.round(region.distanceM) };
  const nearest = measured.sort((a, b) => a.distanceM - b.distanceM)[0];
  return { kind: 'FAR_FROM_SITE', siteId: nearest.site.id, distanceM: Math.round(nearest.distanceM) };
}

function nearExisting(observation, reconciliation) {
  return haversineMeters(observation, { latitude: reconciliation.observedLatitude, longitude: reconciliation.observedLongitude }) < RECONCILIATION_DISTANCE_M;
}

/*
 * Plano de conciliações de uma obra: abre as novas, atualiza a amostra das abertas próximas e
 * fecha sozinha a aberta cuja observação passou a ser coberta por um local (FR-022: resolvida
 * não reabre enquanto o observado não se mover mais de 3 km).
 */
export function planReconciliations({ observations = [], sites = [], existing = [] }) {
  const plan = { create: [], update: [], autoResolve: [] };
  const open = existing.filter(item => item.status === 'OPEN');
  for (const observation of observations) {
    const classification = classifyObservation(observation, sites);
    const openNear = open.find(item => nearExisting(observation, item));
    if (!classification) {
      if (openNear && !plan.autoResolve.includes(openNear.id)) plan.autoResolve.push(openNear.id);
      continue;
    }
    const sample = {
      kind: classification.kind,
      siteId: classification.siteId,
      distanceM: classification.distanceM,
      observedLatitude: observation.latitude,
      observedLongitude: observation.longitude,
      observedSpreadM: observation.spreadM,
      punchCount: observation.punchCount,
      dayCount: observation.dayCount
    };
    if (openNear) {
      plan.update.push({ id: openNear.id, data: sample });
      continue;
    }
    if (existing.some(item => item.status === 'RESOLVED' && nearExisting(observation, item))) continue;
    plan.create.push({ projectId: observation.projectId, status: 'OPEN', ...sample });
  }
  return plan;
}

function nearestSiteOf(observation, sites) {
  let best = null;
  for (const site of sites.filter(item => ACTIVE.has(item.status))) {
    const distanceM = haversineMeters(observation, site);
    if (!best || distanceM < best.distanceM) best = { siteId: site.id, distanceM };
  }
  return best;
}

export async function computeWorkSiteObservations({ db = prisma, now = new Date(), getTrails = range => getAllocationTrailsForRange(range, { database: db }) } = {}) {
  const today = saoPauloDateKey(now);
  const windowStart = shiftKey(today, -(OBSERVATION_WINDOW_DAYS - 1));
  const cutoff = punchLocationCutoff(now);
  const from = windowStart > cutoff ? windowStart : cutoff;
  const range = { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${today}T00:00:00.000Z`) };

  const projects = (await db.project.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, code: true } }))
    .filter(project => !isSedeCostCenterCode(project.code));
  const projectIds = new Set(projects.map(project => project.id));
  const ids = [...projectIds];

  const [punches, reports, reviewDays, sites, existing, trails] = await Promise.all([
    db.pontoPunchLocation.findMany({
      where: { workDate: range, collaboratorId: { not: null }, purgedAt: null },
      select: { collaboratorId: true, workDate: true, latitude: true, longitude: true, accuracyM: true, source: true, noFix: true }
    }),
    db.report.findMany({
      where: { deletedAt: null, reportType: 'RDO', reportDate: range, projectId: { in: ids } },
      select: { projectId: true, reportDate: true, collaborators: { select: { collaboratorId: true } } }
    }),
    db.allocationReviewDay.findMany({
      where: { workDate: range, kind: { in: ['PROJECT', 'TRAVEL', 'VISITA_TECNICA'] } },
      select: { collaboratorId: true, workDate: true, projects: { select: { projectId: true } } }
    }),
    db.workSiteLocation.findMany({ where: { scope: 'PROJECT', status: { in: [...ACTIVE] }, projectId: { in: ids } } }),
    db.workSiteReconciliation.findMany({ where: { projectId: { in: ids } } }),
    getTrails({ from, to: today })
  ]);

  const confirmedProjects = new Map();
  const confirm = (collaboratorId, date, projectId) => {
    const key = `${collaboratorId}|${dateKeyOf(date)}`;
    const set = confirmedProjects.get(key) || new Set();
    set.add(projectId);
    confirmedProjects.set(key, set);
  };
  for (const report of reports) for (const link of report.collaborators || []) if (link.collaboratorId) confirm(link.collaboratorId, report.reportDate, report.projectId);
  for (const day of reviewDays) for (const item of day.projects || []) confirm(day.collaboratorId, day.workDate, item.projectId);

  const samples = collectObservationSamples({ punches, trails, confirmedProjects, projectIds });
  const sitesByProject = new Map();
  for (const site of sites) sitesByProject.set(site.projectId, [...(sitesByProject.get(site.projectId) || []), site]);
  const existingByProject = new Map();
  for (const item of existing) existingByProject.set(item.projectId, [...(existingByProject.get(item.projectId) || []), item]);

  const observationRows = [];
  const totals = { observations: 0, opened: 0, updated: 0, autoResolved: 0 };
  const plans = [];
  for (const projectId of ids) {
    const observations = buildObservations(samples.get(projectId) || []).map(item => ({ ...item, projectId }));
    const projectSites = sitesByProject.get(projectId) || [];
    for (const observation of observations) {
      const nearest = nearestSiteOf(observation, projectSites);
      observationRows.push({
        projectId,
        latitude: observation.latitude,
        longitude: observation.longitude,
        spreadM: observation.spreadM,
        punchCount: observation.punchCount,
        dayCount: observation.dayCount,
        periodStart: new Date(`${observation.periodStart}T00:00:00.000Z`),
        periodEnd: new Date(`${observation.periodEnd}T00:00:00.000Z`),
        nearestSiteId: nearest?.siteId || null,
        nearestDistanceM: nearest ? Math.round(nearest.distanceM) : null,
        computedAt: now
      });
    }
    plans.push(planReconciliations({ observations, sites: projectSites, existing: existingByProject.get(projectId) || [] }));
  }

  await db.$transaction(async tx => {
    await tx.workSiteObservation.deleteMany({ where: { projectId: { in: ids } } });
    if (observationRows.length) await tx.workSiteObservation.createMany({ data: observationRows });
    for (const plan of plans) {
      for (const data of plan.create) { await tx.workSiteReconciliation.create({ data }); totals.opened += 1; }
      for (const item of plan.update) { await tx.workSiteReconciliation.update({ where: { id: item.id }, data: item.data }); totals.updated += 1; }
      for (const id of plan.autoResolve) {
        // Resolvida sem decisão humana: o local passou a cobrir o observado (cadastrado pela lista).
        await tx.workSiteReconciliation.update({ where: { id }, data: { status: 'RESOLVED', decidedAt: now } });
        totals.autoResolved += 1;
      }
    }
  });
  totals.observations = observationRows.length;
  return totals;
}
