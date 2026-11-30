import assert from 'node:assert/strict';
import test from 'node:test';

import { locationEvidence } from '../src/lib/efetivo/allocation-review/location.js';

/*
 * Matriz de estados da fonte "Localização" (feature 043, FR-026), na ordem de precedência.
 * Coordenadas fictícias, a partir de um ponto de referência.
 */

const NOW = new Date('2026-12-02T15:00:00.000Z');
const DAY = '2026-12-01';
const BASE = { latitude: -20, longitude: -45 };

// Ponto a `km` ao norte (+) ou ao sul (-) da referência.
function at(km, from = BASE) {
  return { latitude: from.latitude + km / 111.32, longitude: from.longitude };
}

function site(id, overrides = {}) {
  return { id, scope: 'PROJECT', projectId: id.toUpperCase(), status: 'CONFIRMED', precision: 'PRECISE', ...BASE, radiusM: 2000, ...overrides };
}

function punch(sequence, point, overrides = {}) {
  return {
    workDate: new Date(`${DAY}T00:00:00.000Z`), sequence, punchTime: `0${7 + sequence}:00`, punchType: null,
    source: 'APP', latitude: point?.latitude ?? null, longitude: point?.longitude ?? null, accuracyM: 20, noFix: false,
    detectedAddress: null, declaredAddress: null, city: `Cidade ${sequence}`, purgedAt: null, retainedSummary: null,
    ...overrides
  };
}

const project = (...ids) => ({ kind: 'PROJECT', projectIds: ids });
const evaluate = (punches, sites, value, dateKey = DAY) => locationEvidence({ dateKey, punches, sites, value, now: NOW });

// Locais: A em BASE; B a 50 km; Sede a 1,5 km de A (sobrepõe parte de A); R de região a 200 km.
const A = site('a');
const B = site('b', at(50));
const SEDE = site('sede', { scope: 'SEDE', projectId: null, ...at(1.5) });
const REGION = site('r', { ...at(200), precision: 'REGION', radiusM: 30_000 });
const SITES = [A, B, SEDE, REGION];

test('1. não disponível antes de 25/11/2026, mesmo com batidas', () => {
  assert.equal(evaluate([punch(0, BASE)], SITES, project('A'), '2026-11-24').state, 'unavailable');
});

test('2. sem GPS: só WhatsApp, sem fix, imprecisa ou endereço digitado; app offline sem precisão conta', () => {
  const unreliable = [
    punch(0, BASE, { source: 'WHATSAPP', accuracyM: null }),
    punch(1, null, { noFix: true, accuracyM: null, declaredAddress: 'Texto digitado' }),
    punch(2, BASE, { accuracyM: 1500 })
  ];
  assert.equal(evaluate(unreliable, SITES, project('A')).state, 'no_gps');
  assert.equal(evaluate([punch(0, at(-1), { source: 'APP_OFFLINE', accuracyM: null })], SITES, project('A')).state, 'confirms');
});

test('3. confirma com batida exclusiva da alocação, inclusive com dois projetos e com a Sede', () => {
  const result = evaluate([punch(0, at(-1))], SITES, project('A'));
  assert.equal(result.state, 'confirms');
  assert.deepEqual(result.gpsProjectIds, ['A']);
  assert.equal(result.gpsSede, false);
  assert.equal(evaluate([punch(0, at(50))], SITES, project('A', 'B')).state, 'confirms');
  const sede = evaluate([punch(0, at(3))], SITES, { kind: 'SEDE', projectIds: [] });
  assert.equal(sede.state, 'confirms');
  assert.equal(sede.gpsSede, true);
});

test('3b. confirma prevalece sobre outra batida do dia em outro local', () => {
  const result = evaluate([punch(0, at(-1)), punch(1, at(50))], SITES, project('A'));
  assert.equal(result.state, 'confirms');
  assert.deepEqual(result.gpsProjectIds, ['A', 'B']);
});

test('4. ambíguo quando a batida cai na sobreposição da alocação com outro local', () => {
  const result = evaluate([punch(0, at(0.75))], SITES, project('A'));
  assert.equal(result.state, 'ambiguous');
  assert.deepEqual(result.sharedCandidates, [{ projectId: 'A', isSede: false }, { projectId: null, isSede: true }]);
  assert.deepEqual(result.gpsProjectIds, []);
  assert.equal(result.gpsSede, false);
});

test('5. viagem: confirma só no local de destino; senão inconclusivo, nunca diverge', () => {
  const travel = { kind: 'TRAVEL', projectIds: ['B'] };
  const arrived = evaluate([punch(0, at(-1)), punch(1, at(50))], SITES, travel);
  assert.equal(arrived.state, 'confirms');
  const onTheWay = evaluate([punch(0, at(-1)), punch(1, at(25))], SITES, travel);
  assert.equal(onTheWay.state, 'inconclusive');
  assert.deepEqual(onTheWay.travel, { fromCity: 'Cidade 0', toCity: 'Cidade 1' });
  assert.equal(evaluate([punch(0, at(-1))], SITES, travel).state, 'inconclusive');
});

test('6. diverge com batida só em outro local, ou com todas a mais de 30 km do local da alocação', () => {
  const elsewhere = evaluate([punch(0, at(50))], SITES, project('A'));
  assert.equal(elsewhere.state, 'diverges');
  assert.deepEqual(elsewhere.gpsProjectIds, ['B']);
  const sedeInstead = evaluate([punch(0, at(3))], SITES, project('A'));
  assert.equal(sedeInstead.state, 'diverges');
  assert.equal(sedeInstead.gpsSede, true);
  assert.equal(evaluate([punch(0, at(-40))], SITES, project('A')).state, 'diverges');
});

test('7. inconclusivo sem local da alocação ou fora do raio a menos de 30 km', () => {
  const noSite = evaluate([punch(0, at(-40))], SITES, project('X'));
  assert.equal(noSite.state, 'inconclusive');
  assert.match(noSite.reason, /não tem local/);
  assert.equal(evaluate([punch(0, at(-10))], SITES, project('A')).state, 'inconclusive');
  assert.equal(evaluate([punch(0, at(-10))], SITES, { kind: 'FOLGA', projectIds: [] }).state, 'inconclusive');
});

test('8. local de região casa pela região (raio de 30 km)', () => {
  const result = evaluate([punch(0, at(225))], SITES, project('R'));
  assert.equal(result.state, 'confirms');
  assert.match(result.reason, /região/);
});

test('9. avisa quando usou local ainda não confirmado', () => {
  const sites = [site('a', { status: 'SUGGESTED' })];
  assert.equal(evaluate([punch(0, BASE)], sites, project('A')).unconfirmedSite, true);
  assert.equal(evaluate([punch(0, BASE)], [A], project('A')).unconfirmedSite, false);
});

test('10. distância da batida é até o local da alocação quando ele existe', () => {
  const [item] = evaluate([punch(0, at(5))], SITES, project('B')).punches;
  assert.equal(item.nearest.siteId, 'b');
  assert.equal(item.nearest.inside, false);
  assert.ok(Math.abs(item.nearest.distanceM - 45_000) < 100);
});

test('11. batida expurgada é avaliada pelo resumo derivado', () => {
  const purged = punch(0, null, {
    purgedAt: new Date('2027-03-01T00:00:00.000Z'), accuracyM: null,
    retainedSummary: { insideSiteIds: ['b'], insideProjectIds: ['B'], insideSede: false, nearestSiteId: 'b', nearestProjectId: 'B', nearestIsSede: false, nearestDistanceM: 300 }
  });
  const result = evaluate([purged], SITES, project('A'));
  assert.equal(result.state, 'diverges');
  assert.deepEqual(result.gpsProjectIds, ['B']);
  assert.equal(result.punches[0].nearest.distanceM, 300);
});
