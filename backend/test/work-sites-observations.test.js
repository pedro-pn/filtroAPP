import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildObservations,
  collectObservationSamples,
  computeWorkSiteObservations
} from '../src/lib/work-sites/observations.js';

/*
 * Local observado pelo GPS (feature 043, US4/FR-020). Coordenadas fictícias.
 */

const BASE = { latitude: -20, longitude: -45 };
const at = (km, from = BASE) => ({ latitude: from.latitude + km / 111.32, longitude: from.longitude });

function punch(collaboratorId, date, point, extra = {}) {
  return { collaboratorId, workDate: new Date(`${date}T00:00:00.000Z`), source: 'APP', accuracyM: 20, noFix: false, ...point, ...extra };
}

function trails(entries) {
  const map = new Map();
  for (const [collaboratorId, date, tagProjectIds] of entries) {
    const days = map.get(collaboratorId) || new Map();
    days.set(date, { date, tags: tagProjectIds.map(id => `Missão ${id}`), tagProjectIds });
    map.set(collaboratorId, days);
  }
  return map;
}

test('amostra: batida confiável, etiqueta de um projeto só e confirmação por RDO ou pela conferência', () => {
  const samples = collectObservationSamples({
    punches: [
      punch('c1', '2026-12-01', BASE),
      punch('c1', '2026-12-01', at(0.1), { source: 'WHATSAPP', accuracyM: null }),
      punch('c2', '2026-12-01', BASE),
      punch('c3', '2026-12-02', BASE),
      punch('c4', '2026-12-02', BASE),
      punch('c5', '2026-12-02', BASE, { accuracyM: 2500 })
    ],
    trails: trails([
      ['c1', '2026-12-01', ['P1']],
      ['c2', '2026-12-01', ['P1']],
      ['c3', '2026-12-02', ['P1']],
      ['c4', '2026-12-02', ['P1', 'P2']],
      ['c5', '2026-12-02', ['P1']]
    ]),
    confirmedProjects: new Map([
      ['c1|2026-12-01', new Set(['P1'])],
      ['c3|2026-12-02', new Set(['P1'])],
      ['c4|2026-12-02', new Set(['P1'])],
      ['c5|2026-12-02', new Set(['P1'])]
    ]),
    projectIds: new Set(['P1', 'P2'])
  });
  // c1: confiável e confirmada; WhatsApp fora. c2: sem confirmação. c4: duas etiquetas. c5: imprecisa.
  assert.deepEqual([...samples.keys()], ['P1']);
  assert.equal(samples.get('P1').length, 2);
  assert.deepEqual(samples.get('P1').map(item => item.date).sort(), ['2026-12-01', '2026-12-02']);
});

test('agrupamento separa frentes a 31 km e mantém obra espalhada por 2,5 km', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
  const near = [0, 0.5, 1, 1.5, 2.5, 2, 1.2].map((km, index) => ({ ...at(km), date: days[index % 3] }));
  const far = [31, 31.2, 31.4, 31.1, 31.3].map((km, index) => ({ ...at(km), date: days[index % 2] }));
  const observations = buildObservations([...near, ...far]);
  assert.equal(observations.length, 2);
  const [first, second] = observations.sort((a, b) => a.latitude - b.latitude);
  assert.equal(first.punchCount, 7);
  assert.equal(first.dayCount, 3);
  assert.equal(second.punchCount, 5);
  assert.equal(second.dayCount, 2);
});

test('exige 5 batidas em 2 dias; centro é a mediana e a dispersão é o p90', () => {
  const sameDay = [0, 0.1, 0.2, 0.3, 0.4].map(km => ({ ...at(km), date: '2026-12-01' }));
  assert.equal(buildObservations(sameDay).length, 0);
  const four = [0, 0.1, 0.2, 0.3].map((km, index) => ({ ...at(km), date: index % 2 ? '2026-12-01' : '2026-12-02' }));
  assert.equal(buildObservations(four).length, 0);

  const points = [0, 0, 0, 0, 0, 0, 0, 0, 0, 5].map((km, index) => ({ ...at(km), date: index % 2 ? '2026-12-01' : '2026-12-02' }));
  const [observation] = buildObservations(points);
  assert.ok(Math.abs(observation.latitude - BASE.latitude) < 1e-9, 'mediana ignora o ponto afastado');
  assert.ok(observation.spreadM < 100, `p90 ignora o 10º ponto: ${observation.spreadM}`);
  assert.equal(observation.periodStart, '2026-12-01');
  assert.equal(observation.periodEnd, '2026-12-02');
});

test('cálculo diário usa a janela de 60 dias, regrava as observações e ignora centros de custo da Sede', async () => {
  const calls = {};
  const db = {
    project: { async findMany() { return [{ id: 'P1', code: '9901' }, { id: 'SEDE', code: '5000' }]; } },
    pontoPunchLocation: { async findMany(args) { calls.punches = args; return []; } },
    report: { async findMany(args) { calls.reports = args; return []; } },
    allocationReviewDay: { async findMany(args) { calls.reviewDays = args; return []; } },
    workSiteLocation: { async findMany() { return []; } },
    workSiteReconciliation: { async findMany() { return []; } },
    workSiteObservation: {
      async deleteMany(args) { calls.deleted = args; return { count: 0 }; },
      async createMany(args) { calls.created = args; return { count: 0 }; }
    },
    async $transaction(callback) { return callback(db); }
  };
  const result = await computeWorkSiteObservations({
    db, now: new Date('2027-03-10T12:00:00.000Z'), getTrails: async range => { calls.trails = range; return new Map(); }
  });
  assert.equal(calls.punches.where.workDate.gte.toISOString().slice(0, 10), '2027-01-10');
  assert.equal(calls.punches.where.workDate.lte.toISOString().slice(0, 10), '2027-03-10');
  assert.deepEqual(calls.trails, { from: '2027-01-10', to: '2027-03-10' });
  assert.deepEqual(calls.deleted.where.projectId.in, ['P1']);
  assert.equal(result.observations, 0);
});
