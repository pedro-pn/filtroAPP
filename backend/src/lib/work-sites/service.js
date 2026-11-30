import prisma from '../prisma.js';
import { isSedeCostCenterCode } from '../acompanhamento/sede-cost-centers.js';
import { normalizeName } from '../pontomais/normalize.js';
import { parseCoordinates } from './geo.js';
import { createWorkSiteSchema, fieldErrors, resolveReconciliationSchema, updateWorkSiteSchema } from './schemas.js';
import { PRECISE_SITE_RADIUS_M } from './thresholds.js';

/*
 * Locais das obras (feature 043, US3): listagem e decisões do responsável pela conferência
 * (D3). Toda alteração grava um WorkSiteLocationEvent com autor, antes e depois (FR-017).
 */

export class WorkSiteError extends Error {
  constructor(status, code, message, fields = undefined) {
    super(message);
    this.name = 'WorkSiteError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const ACTIVE_STATUSES = ['SUGGESTED', 'CONFIRMED'];
const TRANSITIONS = {
  CONFIRM: { from: ['SUGGESTED'], to: 'CONFIRMED', event: 'CONFIRMED' },
  UPDATE: { from: ['SUGGESTED', 'CONFIRMED'], to: 'CONFIRMED', event: 'UPDATED' },
  DISMISS: { from: ['SUGGESTED', 'CONFIRMED'], to: 'DISMISSED', event: 'DISMISSED' },
  RESTORE: { from: ['DISMISSED'], to: 'SUGGESTED', event: 'RESTORED' }
};

function snapshot(site) {
  return {
    status: site.status,
    latitude: site.latitude,
    longitude: site.longitude,
    radiusM: site.radiusM,
    precision: site.precision,
    label: site.label
  };
}

function parseInput(schema, input) {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) {
    throw new WorkSiteError(400, 'VALIDATION_ERROR', 'Confira os campos destacados.', fieldErrors(parsed.error));
  }
  return parsed.data;
}

function coordinatesOrThrow(text) {
  const point = parseCoordinates(text);
  if (!point) {
    throw new WorkSiteError(400, 'INVALID_COORDINATES', 'Coordenada inválida.', {
      coordinates: 'Use "latitude, longitude" ou cole o link do Google Maps.'
    });
  }
  return point;
}

export async function createManualSite({ db = prisma, input, userId, now = new Date() }) {
  const data = parseInput(createWorkSiteSchema, input);
  const point = coordinatesOrThrow(data.coordinates);
  if (data.scope === 'PROJECT') {
    const project = await db.project.findUnique({ where: { id: data.projectId }, select: { id: true } });
    if (!project) throw new WorkSiteError(404, 'PROJECT_NOT_FOUND', 'Projeto não encontrado.');
  }
  const radiusM = Math.round(data.radiusKm * 1000);
  return db.workSiteLocation.create({
    data: {
      scope: data.scope,
      projectId: data.scope === 'PROJECT' ? data.projectId : null,
      origin: 'MANUAL',
      status: 'CONFIRMED',
      precision: 'PRECISE',
      latitude: point.latitude,
      longitude: point.longitude,
      radiusM,
      label: data.label,
      referenceAddress: data.referenceAddress || null,
      decidedByUserId: userId || null,
      decidedAt: now,
      events: {
        create: {
          type: 'CREATED',
          actorUserId: userId || null,
          after: { status: 'CONFIRMED', latitude: point.latitude, longitude: point.longitude, radiusM, precision: 'PRECISE', label: data.label }
        }
      }
    }
  });
}

export async function updateSite({ db = prisma, id, input, userId, now = new Date() }) {
  const data = parseInput(updateWorkSiteSchema, input);
  const site = await db.workSiteLocation.findUnique({ where: { id } });
  if (!site) throw new WorkSiteError(404, 'WORK_SITE_NOT_FOUND', 'Local não encontrado.');
  const transition = TRANSITIONS[data.action];
  if (!transition.from.includes(site.status)) {
    throw new WorkSiteError(409, 'WORK_SITE_STATE_CONFLICT', 'Este local mudou de situação. Atualize a lista e tente de novo.');
  }
  const changes = { status: transition.to, decidedByUserId: userId || null, decidedAt: now };
  if (data.action === 'UPDATE') {
    if (data.coordinates !== undefined) {
      const point = coordinatesOrThrow(data.coordinates);
      // Coordenada informada pelo responsável é ponto preciso, mesmo que a sugestão fosse de cidade.
      Object.assign(changes, { latitude: point.latitude, longitude: point.longitude, precision: 'PRECISE' });
    }
    if (data.radiusKm !== undefined) changes.radiusM = Math.round(data.radiusKm * 1000);
    if (data.label !== undefined) changes.label = data.label;
  }
  const before = snapshot(site);
  return db.workSiteLocation.update({
    where: { id },
    data: {
      ...changes,
      events: {
        create: {
          type: transition.event,
          actorUserId: userId || null,
          before,
          after: snapshot({ ...site, ...changes }),
          note: data.note || null
        }
      }
    }
  });
}

function siteView(site, usersById) {
  return {
    id: site.id,
    scope: site.scope,
    projectId: site.projectId || null,
    origin: site.origin,
    status: site.status,
    precision: site.precision,
    latitude: site.latitude,
    longitude: site.longitude,
    radiusM: site.radiusM,
    label: site.label,
    referenceAddress: site.referenceAddress || null,
    geocodeConfidence: site.geocodeConfidence || null,
    sourceDetail: site.sourceDetail || null,
    decidedBy: site.decidedByUserId ? usersById.get(site.decidedByUserId) || { id: site.decidedByUserId, name: null } : null,
    decidedAt: site.decidedAt || null,
    updatedAt: site.updatedAt || null
  };
}

function statusFilter(status) {
  if (status === 'ALL') return null;
  if (status === 'ACTIVE') return new Set(ACTIVE_STATUSES);
  return new Set([status]);
}

/*
 * Lista para "Locais das obras": Sede no topo, depois os projetos ativos (exceto centros de
 * custo da Sede), com locais, observações do GPS e conciliação aberta (US4).
 */
export async function listWorkSites({ db = prisma, status = 'ACTIVE', pendingOnly = false, search = '' } = {}) {
  const [projects, sites, observations, reconciliations, syncState] = await Promise.all([
    db.project.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true, clientName: true, isActive: true, offshore: true },
      orderBy: { code: 'asc' }
    }),
    db.workSiteLocation.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'asc' }] }),
    db.workSiteObservation.findMany({ orderBy: { punchCount: 'desc' } }),
    db.workSiteReconciliation.findMany({ where: { status: 'OPEN' } }),
    db.pontoSyncState.findUnique({ where: { id: 'pontomais' }, select: { workSitesPreparedAt: true, workSitesPreparationWarnings: true } })
  ]);
  const userIds = [...new Set(sites.map(site => site.decidedByUserId).filter(Boolean))];
  const users = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const usersById = new Map(users.map(user => [user.id, user]));
  const allowed = statusFilter(status);
  const visible = sites.filter(site => !allowed || allowed.has(site.status));
  const active = sites.filter(site => ACTIVE_STATUSES.includes(site.status));
  const openByProject = new Map(reconciliations.map(item => [item.projectId, item]));
  const query = normalizeName(search);

  const projectRows = projects
    .filter(project => !isSedeCostCenterCode(project.code))
    .map(project => ({
      project: { id: project.id, code: project.code, name: project.name, clientName: project.clientName || null, isActive: project.isActive, offshore: Boolean(project.offshore) },
      sites: visible.filter(site => site.scope === 'PROJECT' && site.projectId === project.id).map(site => siteView(site, usersById)),
      observations: observations.filter(item => item.projectId === project.id),
      openReconciliation: reconciliationView(openByProject.get(project.id) || null)
    }))
    .filter(row => !query || normalizeName(`${row.project.code} ${row.project.name} ${row.project.clientName || ''}`).includes(query))
    .filter(row => !pendingOnly || row.openReconciliation);

  const activeProjectIds = new Set(active.filter(site => site.scope === 'PROJECT').map(site => site.projectId));
  return {
    sede: visible.filter(site => site.scope === 'SEDE').map(site => siteView(site, usersById)),
    projects: projectRows,
    counts: {
      suggested: active.filter(site => site.status === 'SUGGESTED').length,
      confirmed: active.filter(site => site.status === 'CONFIRMED').length,
      reconciliationsOpen: reconciliations.length,
      projectsWithoutSite: projects.filter(project => !isSedeCostCenterCode(project.code) && !activeProjectIds.has(project.id)).length
    },
    lastPreparedAt: syncState?.workSitesPreparedAt ? new Date(syncState.workSitesPreparedAt).toISOString() : null,
    preparationWarnings: syncState?.workSitesPreparationWarnings?.warnings || []
  };
}

// --- Conciliação com o local observado (US4, FR-021/FR-022) --------------------------------

// Raio do local observado: max(2 km, 1,5 × dispersão), arredondado a 100 m (research R8).
export function observedRadiusM(spreadM) {
  return Math.max(PRECISE_SITE_RADIUS_M, Math.round((1.5 * Number(spreadM || 0)) / 100) * 100);
}

export function reconciliationView(item) {
  if (!item) return null;
  return {
    id: item.id,
    projectId: item.projectId,
    kind: item.kind,
    status: item.status,
    siteId: item.siteId || null,
    recommendedDecision: item.kind === 'FAR_FROM_SITE' ? null : 'USE_OBSERVED',
    observedLatitude: item.observedLatitude,
    observedLongitude: item.observedLongitude,
    observedSpreadM: item.observedSpreadM,
    punchCount: item.punchCount,
    dayCount: item.dayCount,
    distanceM: item.distanceM ?? null,
    decision: item.decision || null,
    decidedAt: item.decidedAt || null,
    createdAt: item.createdAt || null
  };
}

async function confirmIfSuggested(tx, site, userId, now) {
  if (!site || site.status !== 'SUGGESTED') return;
  await tx.workSiteLocation.update({
    where: { id: site.id },
    data: {
      status: 'CONFIRMED', decidedByUserId: userId || null, decidedAt: now,
      events: { create: { type: 'CONFIRMED', actorUserId: userId || null, before: snapshot(site), after: snapshot({ ...site, status: 'CONFIRMED' }), note: 'Mantido na conciliação com o GPS.' } }
    }
  });
}

async function dismissCompared(tx, site, userId, now) {
  if (!site || site.status === 'DISMISSED') return;
  await tx.workSiteLocation.update({
    where: { id: site.id },
    data: {
      status: 'DISMISSED', decidedByUserId: userId || null, decidedAt: now,
      events: { create: { type: 'DISMISSED', actorUserId: userId || null, before: snapshot(site), after: snapshot({ ...site, status: 'DISMISSED' }), note: 'Substituído na conciliação com o GPS.' } }
    }
  });
}

/*
 * Decisão do responsável sobre uma conciliação (D3): usar o observado, manter o existente,
 * manter os dois ou ajustar manualmente. Tudo numa transação, com eventos e autor.
 */
export async function resolveReconciliation({ db = prisma, id, input, userId, now = new Date() }) {
  const data = parseInput(resolveReconciliationSchema, input);
  const manualPoint = data.decision === 'MANUAL' ? coordinatesOrThrow(data.manual.coordinates) : null;
  return db.$transaction(async tx => {
    const reconciliation = await tx.workSiteReconciliation.findUnique({ where: { id } });
    if (!reconciliation) throw new WorkSiteError(404, 'RECONCILIATION_NOT_FOUND', 'Conciliação não encontrada.');
    if (reconciliation.status !== 'OPEN') {
      throw new WorkSiteError(409, 'RECONCILIATION_ALREADY_RESOLVED', 'Esta conciliação já foi resolvida. Atualize a lista.');
    }
    const compared = reconciliation.siteId ? await tx.workSiteLocation.findUnique({ where: { id: reconciliation.siteId } }) : null;
    if (data.decision === 'KEEP_EXISTING' && !compared) {
      throw new WorkSiteError(400, 'VALIDATION_ERROR', 'Esta obra não tem local para manter.', { decision: 'Escolha usar o observado ou ajustar manualmente.' });
    }

    let created = null;
    if (data.decision === 'USE_OBSERVED' || data.decision === 'KEEP_BOTH') {
      const radiusM = observedRadiusM(reconciliation.observedSpreadM);
      created = await tx.workSiteLocation.create({
        data: {
          scope: 'PROJECT', projectId: reconciliation.projectId, origin: 'OBSERVED', status: 'CONFIRMED', precision: 'PRECISE',
          latitude: reconciliation.observedLatitude, longitude: reconciliation.observedLongitude, radiusM,
          label: `Observado pelo GPS (${reconciliation.punchCount} batidas)`, referenceAddress: null,
          sourceDetail: { reconciliationId: reconciliation.id }, decidedByUserId: userId || null, decidedAt: now,
          events: { create: { type: 'CREATED', actorUserId: userId || null, after: { status: 'CONFIRMED', latitude: reconciliation.observedLatitude, longitude: reconciliation.observedLongitude, radiusM, precision: 'PRECISE', label: 'Observado pelo GPS' } } }
        }
      });
    }
    if (data.decision === 'MANUAL') {
      const radiusM = Math.round(data.manual.radiusKm * 1000);
      created = await tx.workSiteLocation.create({
        data: {
          scope: 'PROJECT', projectId: reconciliation.projectId, origin: 'MANUAL', status: 'CONFIRMED', precision: 'PRECISE',
          latitude: manualPoint.latitude, longitude: manualPoint.longitude, radiusM, label: data.manual.label,
          sourceDetail: { reconciliationId: reconciliation.id }, decidedByUserId: userId || null, decidedAt: now,
          events: { create: { type: 'CREATED', actorUserId: userId || null, after: { status: 'CONFIRMED', latitude: manualPoint.latitude, longitude: manualPoint.longitude, radiusM, precision: 'PRECISE', label: data.manual.label } } }
        }
      });
    }
    if (data.decision === 'USE_OBSERVED' || data.decision === 'MANUAL') await dismissCompared(tx, compared, userId, now);
    if (data.decision === 'KEEP_EXISTING' || data.decision === 'KEEP_BOTH') await confirmIfSuggested(tx, compared, userId, now);

    const resolved = await tx.workSiteReconciliation.update({
      where: { id: reconciliation.id },
      data: { status: 'RESOLVED', decision: data.decision, createdSiteId: created?.id || null, decidedByUserId: userId || null, decidedAt: now }
    });
    const sites = await tx.workSiteLocation.findMany({ where: { projectId: reconciliation.projectId } });
    return { reconciliation: { ...reconciliationView(resolved), createdSiteId: resolved.createdSiteId || null, decidedByUserId: resolved.decidedByUserId || null }, sites };
  });
}
