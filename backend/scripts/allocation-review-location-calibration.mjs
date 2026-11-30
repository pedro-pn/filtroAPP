/*
 * Relatório de calibração do GPS das batidas na Conferência de alocação (feature 043, T085).
 *
 * Somente leitura: não grava nada, não chama serviço externo. A saída é JSON agregado, sem
 * nome de colaborador, sem id de pessoa e sem coordenada; só contagens, proporções e
 * distâncias em metros. Serve para revisar os limiares de src/lib/work-sites/thresholds.js e
 * medir SC-001 (estados por semana, dentro e fora da região da Sede) e SC-002 (acerto do selo
 * "GPS aqui" nos dias em que etiqueta e RDO divergem).
 *
 * Os estados vêm do mesmo read-model da tela (loadReviewWeekContext + assembleReviewWeek), para
 * o relatório medir exatamente o que a conferência mostrou.
 *
 * Uso (rode no servidor, dentro do container do backend):
 *   node scripts/allocation-review-location-calibration.mjs --from 2026-12-01 --to 2026-12-14
 */

import prisma from '../src/lib/prisma.js';
import {
  assembleReviewWeek,
  dayInputs,
  loadReviewWeekContext,
  mondayOf,
  utcDate
} from '../src/lib/efetivo/allocation-review/read-model.js';
import { saoPauloDateKey } from '../src/lib/pontomais/punch-locations.js';
import { haversineMeters } from '../src/lib/work-sites/geo.js';
import { FAR_FROM_ALLOCATION_M, LOCATION_COLLECTION_START } from '../src/lib/work-sites/thresholds.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export const CALIBRATION_GROUPS = Object.freeze({
  INSIDE_SEDE_REGION: 'obra_dentro_da_regiao_da_sede',
  OUTSIDE_SEDE_REGION: 'obra_fora_da_regiao_da_sede',
  PROJECT_WITHOUT_SITE: 'obra_sem_local',
  SEDE: 'sede',
  TRAVEL: 'viagem',
  OTHER: 'outros'
});

export function parseCalibrationArguments(argv, now = new Date()) {
  const options = { from: LOCATION_COLLECTION_START, to: saoPauloDateKey(now) };
  const errors = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--from' || argument === '--to') {
      const value = argv[index + 1];
      if (!DATE.test(value || '')) errors.push(`${argument} exige data AAAA-MM-DD.`);
      else options[argument.slice(2)] = value;
      index += 1;
    } else errors.push(`Argumento desconhecido: ${argument}`);
  }
  if (!errors.length && options.from > options.to) errors.push('--from não pode ser depois de --to.');
  return { options, errors };
}

function activeSites(sites = []) {
  return sites.filter(site => site && site.status !== 'DISMISSED');
}

/** Obra dentro da região da Sede quando todos os locais dela ficam a até 30 km de um local da Sede. */
export function projectRegions(sites = []) {
  const active = activeSites(sites);
  const sede = active.filter(site => site.scope === 'SEDE');
  const regions = new Map();
  for (const site of active) {
    if (site.scope === 'SEDE' || !site.projectId) continue;
    const near = sede.some(item => haversineMeters(site, item) <= FAR_FROM_ALLOCATION_M);
    const current = regions.get(site.projectId);
    const region = near ? CALIBRATION_GROUPS.INSIDE_SEDE_REGION : CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION;
    regions.set(site.projectId, current === CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION ? current : region);
  }
  return regions;
}

export function dayGroup(value, regions) {
  if (!value) return CALIBRATION_GROUPS.OTHER;
  if (value.kind === 'SEDE') return CALIBRATION_GROUPS.SEDE;
  if (value.kind === 'TRAVEL') return CALIBRATION_GROUPS.TRAVEL;
  if (value.kind !== 'PROJECT') return CALIBRATION_GROUPS.OTHER;
  const known = (value.projectIds || []).map(id => regions.get(id)).filter(Boolean);
  if (!known.length) return CALIBRATION_GROUPS.PROJECT_WITHOUT_SITE;
  return known.includes(CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION)
    ? CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION
    : CALIBRATION_GROUPS.INSIDE_SEDE_REGION;
}

/**
 * Um dia da conferência reduzido ao que a calibração usa. Sem nome, sem id de pessoa, sem
 * coordenada: só estado, grupo, projetos envolvidos e distâncias.
 */
export function calibrationDayRecord({ weekStart, row, day, input, regions }) {
  if (!day?.eligible || day.isFuture || !day.location) return null;
  const tagProjectIds = input?.ponto?.tagProjectIds || [];
  const rdoProjectIds = input?.rdoProjectIds || [];
  return {
    weekStart,
    group: dayGroup(day.value, regions),
    state: day.location.state,
    divergentTagRdo: tagProjectIds.length > 0 && rdoProjectIds.length > 0 && !tagProjectIds.some(id => rdoProjectIds.includes(id)),
    badge: { projectIds: [...(day.location.gpsProjectIds || [])], sede: Boolean(day.location.gpsSede) },
    decided: Boolean(day.saved || row?.confirmed),
    value: day.value ? { kind: day.value.kind, projectIds: [...(day.value.projectIds || [])] } : null,
    punches: (day.location.punches || []).map(punch => ({
      source: punch.source,
      reliable: Boolean(punch.reliable),
      distanceM: punch.nearest?.distanceM ?? null
    }))
  };
}

// Percentil pelo posto mais próximo; `null` sem amostra.
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return Math.round(sorted[rank - 1]);
}

function percentiles(values) {
  return { count: values.length, p50: percentile(values, 50), p75: percentile(values, 75), p90: percentile(values, 90), p95: percentile(values, 95) };
}

function ratio(part, total) {
  return total ? Math.round((part / total) * 1000) / 1000 : null;
}

function badgeShown(record) {
  return record.badge.projectIds.length > 0 || record.badge.sede;
}

function badgeHit(record) {
  if (!record.value) return false;
  if (record.value.kind === 'SEDE') return record.badge.sede;
  if (record.value.kind !== 'PROJECT') return false;
  return record.value.projectIds.some(id => record.badge.projectIds.includes(id));
}

export function aggregateCalibration({ from, to, records = [], observations = [], reconciliations = [], now = new Date() }) {
  const statesByWeek = {};
  const distances = [];
  const bySource = {};
  const gpsHere = { divergentDays: 0, withBadge: 0, decided: 0, hits: 0, hitRate: null };

  for (const record of records) {
    const week = (statesByWeek[record.weekStart] ||= {});
    const group = (week[record.group] ||= {});
    group[record.state] = (group[record.state] || 0) + 1;

    for (const punch of record.punches) {
      const source = (bySource[punch.source] ||= { total: 0, unreliable: 0, unreliableShare: null });
      source.total += 1;
      if (!punch.reliable) source.unreliable += 1;
      const projectDay = record.group === CALIBRATION_GROUPS.INSIDE_SEDE_REGION || record.group === CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION;
      if (projectDay && punch.reliable && Number.isFinite(punch.distanceM)) distances.push(punch.distanceM);
    }

    if (!record.divergentTagRdo) continue;
    gpsHere.divergentDays += 1;
    if (!badgeShown(record)) continue;
    gpsHere.withBadge += 1;
    if (!record.decided) continue;
    gpsHere.decided += 1;
    if (badgeHit(record)) gpsHere.hits += 1;
  }
  gpsHere.hitRate = ratio(gpsHere.hits, gpsHere.decided);
  for (const source of Object.values(bySource)) source.unreliableShare = ratio(source.unreliable, source.total);

  const openByKind = {};
  for (const item of reconciliations) {
    if (item.status && item.status !== 'OPEN') continue;
    openByKind[item.kind] = (openByKind[item.kind] || 0) + 1;
  }

  const sortedWeeks = Object.fromEntries(Object.keys(statesByWeek).sort().map(key => [key, statesByWeek[key]]));
  return {
    generatedAt: now.toISOString(),
    period: { from, to },
    days: records.length,
    statesByWeek: sortedWeeks,
    gpsHereBadge: gpsHere,
    distanceToSiteM: percentiles(distances),
    observedSpreadM: percentiles(observations.map(item => Number(item.spreadM)).filter(Number.isFinite)),
    punchesBySource: Object.fromEntries(Object.keys(bySource).sort().map(key => [key, bySource[key]])),
    reconciliationsOpenByKind: openByKind
  };
}

function addDays(dateKey, days) {
  return new Date(utcDate(dateKey).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export async function runCalibration({ from, to, db = prisma, now = new Date(), readModelDeps = { database: db } }) {
  const records = [];
  for (let weekStart = mondayOf(from); weekStart <= to; weekStart = addDays(weekStart, 7)) {
    const context = await loadReviewWeekContext({ weekStart, includeLocation: true }, readModelDeps);
    const week = assembleReviewWeek(context, { now });
    const regions = projectRegions(context.workSites || []);
    for (const row of week.rows) {
      for (const day of row.days) {
        if (day.date < from || day.date > to) continue;
        const { input } = dayInputs(context, row.collaborator.id, day.date);
        const record = calibrationDayRecord({ weekStart, row, day, input, regions });
        if (record) records.push(record);
      }
    }
  }
  const [observations, reconciliations] = await Promise.all([
    db.workSiteObservation.findMany({ select: { spreadM: true } }),
    db.workSiteReconciliation.findMany({ where: { status: 'OPEN' }, select: { kind: true, status: true } })
  ]);
  return aggregateCalibration({ from, to, records, observations, reconciliations, now });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { options, errors } = parseCalibrationArguments(process.argv.slice(2));
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 2;
  } else {
    runCalibration(options)
      .then(result => console.log(JSON.stringify(result, null, 2)))
      .catch(error => {
        console.error(error?.message || error);
        process.exitCode = 1;
      })
      .finally(() => prisma.$disconnect());
  }
}
