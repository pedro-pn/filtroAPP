import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  aggregateCalibration,
  CALIBRATION_GROUPS,
  calibrationDayRecord,
  dayGroup,
  parseCalibrationArguments,
  percentile,
  projectRegions
} from '../scripts/allocation-review-location-calibration.mjs';

// Relatório de calibração do GPS (feature 043, T085). Coordenadas, nomes e ids fictícios.

const SEDE = { id: 's-sede', scope: 'SEDE', projectId: null, latitude: -26.9, longitude: -48.66, radiusM: 2000, status: 'CONFIRMED' };
const NEAR = { id: 's-near', scope: 'PROJECT', projectId: 'p-near', latitude: -26.95, longitude: -48.7, radiusM: 2000, status: 'CONFIRMED' };
const FAR = { id: 's-far', scope: 'PROJECT', projectId: 'p-far', latitude: -23.55, longitude: -46.63, radiusM: 2000, status: 'SUGGESTED' };
const DISMISSED_NEAR_OF_FAR = { id: 's-far-old', scope: 'PROJECT', projectId: 'p-far', latitude: -26.91, longitude: -48.67, radiusM: 2000, status: 'DISMISSED' };

test('argumentos: período padrão desde o início da coleta e validação das datas', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');
  assert.deepEqual(parseCalibrationArguments([], now), { options: { from: '2026-11-25', to: '2026-12-15' }, errors: [] });
  assert.deepEqual(parseCalibrationArguments(['--from', '2026-12-01', '--to', '2026-12-14'], now).options, { from: '2026-12-01', to: '2026-12-14' });
  assert.match(parseCalibrationArguments(['--from', '01/12/2026'], now).errors[0], /AAAA-MM-DD/);
  assert.match(parseCalibrationArguments(['--from', '2026-12-10', '--to', '2026-12-01'], now).errors[0], /depois/);
  assert.match(parseCalibrationArguments(['--apply'], now).errors[0], /desconhecido/);
});

test('região da Sede: obra perto da Sede fica dentro, longe fica fora; local descartado não conta', () => {
  const regions = projectRegions([SEDE, NEAR, FAR, DISMISSED_NEAR_OF_FAR]);
  assert.equal(regions.get('p-near'), CALIBRATION_GROUPS.INSIDE_SEDE_REGION);
  assert.equal(regions.get('p-far'), CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION);
  assert.equal(dayGroup({ kind: 'PROJECT', projectIds: ['p-near'] }, regions), CALIBRATION_GROUPS.INSIDE_SEDE_REGION);
  assert.equal(dayGroup({ kind: 'PROJECT', projectIds: ['p-near', 'p-far'] }, regions), CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION);
  assert.equal(dayGroup({ kind: 'PROJECT', projectIds: ['p-sem-local'] }, regions), CALIBRATION_GROUPS.PROJECT_WITHOUT_SITE);
  assert.equal(dayGroup({ kind: 'SEDE', projectIds: [] }, regions), CALIBRATION_GROUPS.SEDE);
  assert.equal(dayGroup({ kind: 'TRAVEL', projectIds: [] }, regions), CALIBRATION_GROUPS.TRAVEL);
  assert.equal(dayGroup({ kind: 'FOLGA', projectIds: [] }, regions), CALIBRATION_GROUPS.OTHER);
});

function day(extra = {}) {
  return {
    date: '2026-12-02', eligible: true, isFuture: false, saved: false,
    value: { kind: 'PROJECT', projectIds: ['p-far'] },
    location: {
      state: 'confirms', gpsProjectIds: ['p-far'], gpsSede: false,
      punches: [{ source: 'APP', reliable: true, latitude: -23.55, longitude: -46.63, address: 'Rua Fictícia, 1', nearest: { siteId: 's-far', distanceM: 120, inside: true } }]
    },
    ...extra
  };
}

test('registro do dia não carrega nome, id de pessoa nem coordenada', () => {
  const regions = projectRegions([SEDE, NEAR, FAR]);
  const row = { collaborator: { id: 'c-ficticio', name: 'Pessoa Fictícia' }, confirmed: true };
  const record = calibrationDayRecord({ weekStart: '2026-11-30', row, day: day(), input: { ponto: { tagProjectIds: ['p-near'] }, rdoProjectIds: ['p-far'] }, regions });
  assert.deepEqual(record, {
    weekStart: '2026-11-30', group: CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION, state: 'confirms', divergentTagRdo: true,
    badge: { projectIds: ['p-far'], sede: false }, decided: true, value: { kind: 'PROJECT', projectIds: ['p-far'] },
    punches: [{ source: 'APP', reliable: true, distanceM: 120 }]
  });
  const text = JSON.stringify(record);
  for (const leak of ['Pessoa Fictícia', 'c-ficticio', '-23.55', 'Rua Fictícia']) assert.equal(text.includes(leak), false, leak);
  assert.equal(calibrationDayRecord({ weekStart: '2026-11-30', row, day: day({ isFuture: true }), input: {}, regions }), null);
  assert.equal(calibrationDayRecord({ weekStart: '2026-11-30', row, day: day({ location: undefined }), input: {}, regions }), null);
  assert.equal(calibrationDayRecord({ weekStart: '2026-11-30', row, day: day({ eligible: false }), input: {}, regions }), null);
});

test('percentil pelo posto mais próximo', () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([10], 90), 10);
  assert.equal(percentile([40, 10, 30, 20], 50), 20);
  assert.equal(percentile([40, 10, 30, 20], 90), 40);
});

test('agregação: estados por semana e grupo, acerto do "GPS aqui", distâncias, origens e conciliações', () => {
  const base = { weekStart: '2026-11-30', group: CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION, state: 'confirms', divergentTagRdo: false, badge: { projectIds: [], sede: false }, decided: false, value: { kind: 'PROJECT', projectIds: ['p-far'] }, punches: [] };
  const records = [
    { ...base, punches: [{ source: 'APP', reliable: true, distanceM: 100 }, { source: 'WHATSAPP', reliable: false, distanceM: null }] },
    { ...base, state: 'diverges', punches: [{ source: 'APP', reliable: true, distanceM: 40_000 }] },
    { ...base, weekStart: '2026-12-07', group: CALIBRATION_GROUPS.INSIDE_SEDE_REGION, punches: [{ source: 'APP', reliable: false, distanceM: 900 }] },
    { ...base, group: CALIBRATION_GROUPS.SEDE, value: { kind: 'SEDE', projectIds: [] }, punches: [{ source: 'APP_OFFLINE', reliable: true, distanceM: 50 }] },
    // Dias com etiqueta × RDO divergentes: acerto, erro, sem decisão, sem selo e acerto pela Sede.
    { ...base, divergentTagRdo: true, decided: true, badge: { projectIds: ['p-far'], sede: false } },
    { ...base, divergentTagRdo: true, decided: true, badge: { projectIds: ['p-near'], sede: false } },
    { ...base, divergentTagRdo: true, decided: false, badge: { projectIds: ['p-far'], sede: false } },
    { ...base, divergentTagRdo: true, decided: true },
    { ...base, divergentTagRdo: true, decided: true, badge: { projectIds: [], sede: true }, value: { kind: 'SEDE', projectIds: [] } }
  ];
  const result = aggregateCalibration({
    from: '2026-11-30', to: '2026-12-13', records,
    observations: [{ spreadM: 800 }, { spreadM: 2400 }],
    reconciliations: [{ kind: 'FAR_FROM_SITE', status: 'OPEN' }, { kind: 'FAR_FROM_SITE', status: 'OPEN' }, { kind: 'NO_SITE', status: 'OPEN' }, { kind: 'NO_SITE', status: 'RESOLVED' }],
    now: new Date('2026-12-14T10:00:00.000Z')
  });

  assert.equal(result.generatedAt, '2026-12-14T10:00:00.000Z');
  assert.deepEqual(result.period, { from: '2026-11-30', to: '2026-12-13' });
  assert.equal(result.days, 9);
  assert.deepEqual(Object.keys(result.statesByWeek), ['2026-11-30', '2026-12-07']);
  assert.deepEqual(result.statesByWeek['2026-11-30'][CALIBRATION_GROUPS.OUTSIDE_SEDE_REGION], { confirms: 6, diverges: 1 });
  assert.deepEqual(result.statesByWeek['2026-12-07'][CALIBRATION_GROUPS.INSIDE_SEDE_REGION], { confirms: 1 });
  assert.deepEqual(result.gpsHereBadge, { divergentDays: 5, withBadge: 4, decided: 3, hits: 2, hitRate: 0.667 });
  // Só batidas confiáveis em dias de obra: a da Sede e as não confiáveis ficam fora.
  assert.deepEqual(result.distanceToSiteM, { count: 2, p50: 100, p75: 40_000, p90: 40_000, p95: 40_000 });
  assert.deepEqual(result.observedSpreadM, { count: 2, p50: 800, p75: 2400, p90: 2400, p95: 2400 });
  assert.deepEqual(result.punchesBySource, {
    APP: { total: 3, unreliable: 1, unreliableShare: 0.333 },
    APP_OFFLINE: { total: 1, unreliable: 0, unreliableShare: 0 },
    WHATSAPP: { total: 1, unreliable: 1, unreliableShare: 1 }
  });
  assert.deepEqual(result.reconciliationsOpenByKind, { FAR_FROM_SITE: 2, NO_SITE: 1 });
});

test('sem dados, o relatório sai vazio e sem divisão por zero', () => {
  const result = aggregateCalibration({ from: '2026-12-01', to: '2026-12-07', now: new Date('2026-12-08T00:00:00.000Z') });
  assert.equal(result.days, 0);
  assert.deepEqual(result.gpsHereBadge, { divergentDays: 0, withBadge: 0, decided: 0, hits: 0, hitRate: null });
  assert.deepEqual(result.distanceToSiteM, { count: 0, p50: null, p75: null, p90: null, p95: null });
});

test('o script é somente leitura: nenhuma escrita no banco', () => {
  const source = readFileSync(new URL('../scripts/allocation-review-location-calibration.mjs', import.meta.url), 'utf8');
  for (const write of ['.create(', '.createMany(', '.update(', '.updateMany(', '.upsert(', '.delete(', '.deleteMany(', '$executeRaw', '$transaction']) {
    assert.equal(source.includes(write), false, write);
  }
});

// Base falsa que só aceita leitura: qualquer outro método derruba o teste.
function readOnlyDatabase(models) {
  const READS = new Set(['findMany', 'findUnique', 'findFirst', 'count', 'groupBy', 'aggregate']);
  return new Proxy({}, {
    get(_target, model) {
      return new Proxy({}, {
        get(_inner, method) {
          if (!READS.has(method)) throw new Error(`escrita proibida: ${String(model)}.${String(method)}`);
          return async args => (models[model]?.[method] ? models[model][method](args) : []);
        }
      });
    }
  });
}

test('de ponta a ponta com o read-model real: só lê e agrega por semana', async () => {
  const { runCalibration } = await import('../scripts/allocation-review-location-calibration.mjs');
  const database = readOnlyDatabase({
    collaborator: { findMany: async () => [{ id: 'c1', name: 'Colaborador Ficticio', isActive: true, jobRole: { isActive: true } }] },
    allocationReviewWeek: { findUnique: async () => null },
    user: { findUnique: async () => null },
    pontoPunchLocation: {
      findMany: async () => [{
        collaboratorId: 'c1', workDate: new Date('2026-12-02T00:00:00.000Z'), sequence: 0, punchTime: '07:00', source: 'APP',
        latitude: -23.5501, longitude: -46.6301, accuracyM: 15, noFix: false
      }]
    },
    workSiteLocation: { findMany: async () => [SEDE, FAR] },
    workSiteObservation: { findMany: async () => [{ spreadM: 1200 }] },
    workSiteReconciliation: { findMany: async () => [{ kind: 'NO_SITE', status: 'OPEN' }] }
  });
  const result = await runCalibration({
    from: '2026-12-02', to: '2026-12-02', db: database, now: new Date('2026-12-10T12:00:00.000Z'),
    readModelDeps: { database, getTrails: async () => new Map(), loadEffectiveIndex: async () => new Map(), loadCalendar: async () => ({ holidays: [], holidayDates: new Set() }) }
  });
  assert.equal(result.days, 1);
  assert.deepEqual(Object.keys(result.statesByWeek), ['2026-11-30']);
  assert.deepEqual(result.punchesBySource, { APP: { total: 1, unreliable: 0, unreliableShare: 0 } });
  assert.deepEqual(result.observedSpreadM.count, 1);
  assert.deepEqual(result.reconciliationsOpenByKind, { NO_SITE: 1 });
  const text = JSON.stringify(result);
  for (const leak of ['Colaborador Ficticio', 'c1', '-23.55']) assert.equal(text.includes(leak), false, leak);
});
