import assert from 'node:assert/strict';
import test from 'node:test';

import {
  haversineMeters,
  isValidCoordinate,
  nearestSite,
  ownersAt,
  parseCoordinates
} from '../src/lib/work-sites/geo.js';

// Coordenadas de centro de cidade, públicas; nenhuma batida real.
const SAO_PAULO = { latitude: -23.55052, longitude: -46.63331 };
const RIO = { latitude: -22.90685, longitude: -43.1729 };

function site(id, overrides = {}) {
  return {
    id,
    scope: 'PROJECT',
    projectId: `project-${id}`,
    status: 'CONFIRMED',
    precision: 'PRECISE',
    latitude: SAO_PAULO.latitude,
    longitude: SAO_PAULO.longitude,
    radiusM: 2000,
    ...overrides
  };
}

// Desloca um ponto para o norte em metros (aproximação suficiente para testes).
function north(point, meters) {
  return { latitude: point.latitude + meters / 111_320, longitude: point.longitude };
}

test('haversine devolve distâncias conhecidas', () => {
  assert.equal(haversineMeters(SAO_PAULO, SAO_PAULO), 0);
  const spRio = haversineMeters(SAO_PAULO, RIO);
  assert.ok(spRio > 355_000 && spRio < 362_000, `SP–Rio fora da faixa: ${spRio}`);
  const oneKm = haversineMeters(SAO_PAULO, north(SAO_PAULO, 1000));
  assert.ok(Math.abs(oneKm - 1000) < 5, `1 km aproximado: ${oneKm}`);
});

test('valida faixas e rejeita 0,0', () => {
  assert.equal(isValidCoordinate(-23.5, -46.6), true);
  assert.equal(isValidCoordinate(0, 0), false);
  assert.equal(isValidCoordinate(91, 10), false);
  assert.equal(isValidCoordinate(-10, -181), false);
  assert.equal(isValidCoordinate(Number.NaN, 10), false);
  assert.equal(isValidCoordinate('x', 10), false);
});

test('lê coordenada em texto e em links de mapa', () => {
  const expected = { latitude: -26.12345, longitude: -48.54321 };
  for (const text of [
    '-26.12345, -48.54321',
    '-26.12345,-48.54321',
    '-26.12345 -48.54321',
    '  -26.12345 ; -48.54321 ',
    'https://www.google.com/maps/@-26.12345,-48.54321,17z',
    'https://www.google.com/maps/place/Algum+Lugar/@-26.12345,-48.54321,15z/data=x',
    'https://maps.google.com/?q=-26.12345,-48.54321',
    'https://www.google.com/maps/search/?api=1&query=-26.12345,-48.54321',
    'https://www.google.com/maps/search/?api=1&query=-26.12345%2C-48.54321'
  ]) {
    assert.deepEqual(parseCoordinates(text), expected, text);
  }
});

test('recusa coordenada inválida, vazia, fora de faixa ou 0,0', () => {
  for (const text of ['', null, undefined, 'Rua Tal, 10', '0,0', '0.0, 0.0', '95, 10', '-20, 200', 'https://www.google.com/maps/place/Lugar']) {
    assert.equal(parseCoordinates(text), null, String(text));
  }
});

test('donos de um ponto só no local A', () => {
  const result = ownersAt(SAO_PAULO, [site('a')]);
  assert.deepEqual(result.siteIds, ['a']);
  assert.deepEqual(result.projectIds, ['project-a']);
  assert.equal(result.sede, false);
});

test('ponto na sobreposição de projeto e Sede tem os dois donos', () => {
  const sede = site('sede', { scope: 'SEDE', projectId: null, ...north(SAO_PAULO, 1500) });
  const result = ownersAt(north(SAO_PAULO, 750), [site('a'), sede]);
  assert.deepEqual(result.siteIds.sort(), ['a', 'sede']);
  assert.deepEqual(result.projectIds, ['project-a']);
  assert.equal(result.sede, true);
});

test('ponto na parte do local que não se sobrepõe continua exclusivo', () => {
  const sede = site('sede', { scope: 'SEDE', projectId: null, ...north(SAO_PAULO, 3000) });
  const result = ownersAt(north(SAO_PAULO, -1500), [site('a'), sede]);
  assert.deepEqual(result.siteIds, ['a']);
  assert.equal(result.sede, false);
});

test('local de região contém com o raio de 30 km medido do centro', () => {
  const region = site('r', { precision: 'REGION', radiusM: 30_000 });
  assert.deepEqual(ownersAt(north(SAO_PAULO, 25_000), [region]).siteIds, ['r']);
  assert.deepEqual(ownersAt(north(SAO_PAULO, 31_000), [region]).siteIds, []);
});

test('locais descartados são ignorados; dois locais do mesmo projeto contam um dono', () => {
  const dismissed = site('d', { status: 'DISMISSED' });
  assert.deepEqual(ownersAt(SAO_PAULO, [dismissed]).siteIds, []);
  const second = site('a2', { projectId: 'project-a', radiusM: 3000 });
  const result = ownersAt(SAO_PAULO, [site('a'), second]);
  assert.deepEqual(result.projectIds, ['project-a']);
  assert.deepEqual(result.siteIds.sort(), ['a', 'a2']);
});

test('local mais próximo devolve o local e a distância ao centro', () => {
  const far = site('far', { ...RIO, projectId: 'project-far' });
  const near = site('near', { ...north(SAO_PAULO, 5000), projectId: 'project-near' });
  const result = nearestSite(SAO_PAULO, [far, near, site('x', { status: 'DISMISSED' })]);
  assert.equal(result.site.id, 'near');
  assert.ok(Math.abs(result.distanceM - 5000) < 10);
  assert.equal(nearestSite(SAO_PAULO, []), null);
});
