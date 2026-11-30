import assert from 'node:assert/strict';
import test from 'node:test';

import {
  confidenceLabel,
  formatRadius,
  observationText,
  originLabel,
  parseCoordinates,
  RECONCILIATION_TITLES,
  serverFieldErrors
} from '../src/pages/efetivo/components/workSitesPresentation.ts';

// Locais das obras (feature 043). Coordenadas fictícias.

test('lê coordenada em texto e em links do Google Maps, igual ao backend', () => {
  const expected = { latitude: -26.12345, longitude: -48.54321 };
  for (const text of [
    '-26.12345, -48.54321',
    '-26.12345 -48.54321',
    'https://www.google.com/maps/place/Lugar/@-26.12345,-48.54321,15z',
    'https://maps.google.com/?q=-26.12345,-48.54321',
    'https://www.google.com/maps/search/?api=1&query=-26.12345%2C-48.54321'
  ]) assert.deepEqual(parseCoordinates(text), expected, text);
  for (const text of ['', 'Rua Tal, 10', '0, 0', '95, 10', '-20, 200', null]) assert.equal(parseCoordinates(text), null, String(text));
});

test('rótulos de origem, confiança e raio', () => {
  assert.equal(originLabel({ scope: 'SEDE', origin: 'BUDGET' }), 'Precifica');
  assert.equal(originLabel({ scope: 'PROJECT', origin: 'BUDGET' }), 'Orçamento');
  assert.equal(originLabel({ scope: 'PROJECT', origin: 'OBSERVED' }), 'Observado pelo GPS');
  assert.equal(confidenceLabel('regiao'), 'só a cidade foi encontrada');
  assert.equal(confidenceLabel(null), null);
  assert.equal(formatRadius(500), '500 m');
  assert.equal(formatRadius(2000), '2 km');
  assert.equal(formatRadius(1500), '1,5 km');
  assert.equal(formatRadius(30_000), '30 km');
});

test('erros por campo do servidor viram mapa simples', () => {
  assert.deepEqual(serverFieldErrors({ coordinates: 'Use latitude, longitude.', outro: 1 }), { coordinates: 'Use latitude, longitude.' });
  assert.deepEqual(serverFieldErrors([{ path: 'label', message: 'Informe um nome.' }]), { label: 'Informe um nome.' });
  assert.deepEqual(serverFieldErrors(undefined), {});
});

test('local observado: confere, distante ou sem local para comparar (US4)', () => {
  const site = { id: 's1', label: 'Obra Fictícia', radiusM: 2000 };
  const observation = { id: 'o1', punchCount: 12, dayCount: 4, nearestSiteId: 's1', nearestDistanceM: 800 };
  assert.equal(observationText(observation, [site]), 'Observado pelo GPS: confere com "Obra Fictícia" (12 batidas em 4 dias).');
  assert.equal(observationText({ ...observation, nearestDistanceM: 39_000 }, [site]), 'Observado pelo GPS a 39 km de "Obra Fictícia" (12 batidas em 4 dias).');
  assert.equal(observationText({ ...observation, nearestSiteId: null, nearestDistanceM: null }, [site]), 'Observado pelo GPS (12 batidas em 4 dias); a obra não tem local para comparar.');
  assert.deepEqual(RECONCILIATION_TITLES, { FAR_FROM_SITE: 'Local divergente', REFINE_REGION: 'Refinar local', NO_SITE: 'Obra sem local' });
});
