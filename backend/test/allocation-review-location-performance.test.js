import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { locationEvidence } from '../src/lib/efetivo/allocation-review/location.js';

/*
 * Desempenho da fonte "Localização" (feature 043, meta do plano: no máximo +200 ms por
 * semana). Semana sintética: ~60 colaboradores × 7 dias × ~5 batidas e 50 locais.
 */

const NOW = new Date('2026-12-08T15:00:00.000Z');
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];

function seeded(seed) {
  let value = seed;
  return () => {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648;
    return value / 2_147_483_648;
  };
}

function scenario() {
  const random = seeded(43);
  const sites = Array.from({ length: 50 }, (_, index) => ({
    id: `s${index}`, scope: index === 0 ? 'SEDE' : 'PROJECT', projectId: index === 0 ? null : `P${index % 30}`,
    status: index % 5 === 0 ? 'SUGGESTED' : 'CONFIRMED', precision: index % 10 === 0 ? 'REGION' : 'PRECISE',
    latitude: -10 - random() * 20, longitude: -40 - random() * 15, radiusM: index % 10 === 0 ? 30_000 : 2000
  }));
  const days = [];
  for (let collaborator = 0; collaborator < 60; collaborator += 1) {
    for (const date of DAYS) {
      const anchor = sites[Math.floor(random() * sites.length)];
      const punches = Array.from({ length: 5 }, (_, sequence) => ({
        workDate: new Date(`${date}T00:00:00.000Z`), sequence, punchTime: '07:00', punchType: null,
        source: sequence === 4 ? 'WHATSAPP' : 'APP', latitude: anchor.latitude + (random() - 0.5) * 0.05,
        longitude: anchor.longitude + (random() - 0.5) * 0.05, accuracyM: 30, noFix: false, detectedAddress: null,
        declaredAddress: null, city: 'Cidade Fictícia', purgedAt: null, retainedSummary: null
      }));
      days.push({ date, punches, value: { kind: 'PROJECT', projectIds: [`P${Math.floor(random() * 30)}`] } });
    }
  }
  return { sites, days };
}

function evaluateWeek({ sites, days }) {
  for (const day of days) locationEvidence({ dateKey: day.date, punches: day.punches, sites, value: day.value, now: NOW });
}

test('avalia a semana inteira em menos de 200 ms', () => {
  const data = scenario();
  assert.ok(data.days.reduce((sum, day) => sum + day.punches.length, 0) >= 2000);
  evaluateWeek(data); // aquecimento
  const runs = [];
  for (let index = 0; index < 5; index += 1) {
    const started = performance.now();
    evaluateWeek(data);
    runs.push(performance.now() - started);
  }
  runs.sort((a, b) => a - b);
  const median = runs[2];
  assert.ok(median < 200, `mediana ${median.toFixed(1)} ms`);
});
