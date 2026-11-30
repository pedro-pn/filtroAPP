import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterRows,
  formatDistance,
  LOCATION_FLAG_LABELS,
  LOCATION_STATE_LABELS,
  locationSourceState,
  locationStateTone,
  mapUrl,
  PUNCH_SOURCE_LABELS,
  rowHasGpsDivergence
} from '../src/pages/efetivo/components/allocationReviewPresentation.ts';
import { parseShowFilter } from '../src/pages/efetivo/components/allocationReviewParams.ts';

// Fonte "Localização" da conferência (feature 043). Coordenadas fictícias.

test('link de mapa só com coordenada válida', () => {
  assert.equal(mapUrl(-23.55052, -46.63331), 'https://www.google.com/maps/search/?api=1&query=-23.55052,-46.63331');
  assert.equal(mapUrl(null, -46.6), null);
  assert.equal(mapUrl(-23.5, null), null);
  assert.equal(mapUrl(Number.NaN, 1), null);
});

test('distância em metros arredondados ou em km', () => {
  assert.equal(formatDistance(null), null);
  assert.equal(formatDistance(37), '40 m');
  assert.equal(formatDistance(940), '940 m');
  assert.equal(formatDistance(1500), '1,5 km');
  assert.equal(formatDistance(31_200), '31 km');
});

test('estado da fonte vira ícone confirma/diverge/neutro', () => {
  assert.equal(locationSourceState('confirms'), 'confirms');
  assert.equal(locationSourceState('diverges'), 'diverges');
  for (const state of ['ambiguous', 'inconclusive', 'no_gps', 'unavailable', undefined]) {
    assert.equal(locationSourceState(state), 'none');
  }
});

test('todos os estados, avisos e origens têm rótulo em português', () => {
  assert.deepEqual(Object.keys(LOCATION_STATE_LABELS).sort(), ['ambiguous', 'confirms', 'diverges', 'inconclusive', 'no_gps', 'unavailable']);
  assert.deepEqual(Object.keys(LOCATION_FLAG_LABELS).sort(), ['ADJUSTMENT', 'DECLARED_ADDRESS', 'LOW_ACCURACY', 'NO_FIX', 'OFFLINE', 'PURGED', 'WHATSAPP']);
  assert.deepEqual(Object.keys(PUNCH_SOURCE_LABELS).sort(), ['ADJUSTMENT', 'APP', 'APP_OFFLINE', 'OTHER', 'WHATSAPP']);
  assert.ok(Object.values(LOCATION_FLAG_LABELS).every(label => label.trim().length > 0));
});

test('filtro "GPS diverge" vem da URL e mantém só linhas com dia divergente', () => {
  assert.equal(parseShowFilter('gps'), 'gps');
  assert.equal(parseShowFilter('outro'), 'all');
  const row = (id, states) => ({
    collaborator: { id, name: `Colaborador ${id}`, jobRole: null }, confirmed: false, pendingCount: 0,
    days: states.map(state => ({ location: state ? { state } : undefined, value: null }))
  });
  const rows = [row('a', ['confirms', 'diverges']), row('b', ['confirms', undefined]), row('c', [])];
  assert.deepEqual(filterRows(rows, 'gps', '', new Map()).map(item => item.collaborator.id), ['a']);
  assert.equal(rowHasGpsDivergence({ days: [{ locationState: 'diverges' }] }), true);
  assert.equal(rowHasGpsDivergence({ days: [{ locationState: 'ambiguous' }] }), false);
});

test('tom do estado da localização', () => {
  assert.equal(locationStateTone('confirms'), 'success');
  assert.equal(locationStateTone('diverges'), 'warning');
  assert.equal(locationStateTone('ambiguous'), 'info');
  assert.equal(locationStateTone('no_gps'), 'neutral');
});

test('novidade do GPS dura 10 dias corridos no fuso de São Paulo e é vista uma vez por usuário', async t => {
  const stored = new Map();
  globalThis.window = { localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) } };
  t.after(() => { delete globalThis.window; });
  const {
    ALLOCATION_REVIEW_LOCATION_NOVELTY_STARTS_AT: start,
    ALLOCATION_REVIEW_LOCATION_NOVELTY_EXPIRES_AT: end,
    markAllocationReviewLocationNoveltySeen: mark,
    shouldShowAllocationReviewLocationNovelty: show
  } = await import('../src/utils/allocationReviewLocationNovelty.ts');
  assert.equal(start.toISOString(), '2026-11-30T03:00:00.000Z');
  assert.equal(end.toISOString(), '2026-12-11T02:59:59.000Z');
  assert.equal(show('u1', start.getTime() - 1), false);
  assert.equal(show('u1', start.getTime()), true);
  assert.equal(show('u1', end.getTime()), true);
  assert.equal(show('u1', end.getTime() + 1), false, 'expira para todos, inclusive quem nunca viu');
  assert.equal(show('', start.getTime()), false);
  mark('');
  assert.equal(stored.size, 0);
  mark('u1');
  assert.equal(show('u1', start.getTime()), false);
  assert.equal(show('u2', start.getTime()), true);
  assert.deepEqual([...stored.keys()], ['filtrovali:allocation-review-location-novelty:v1:u1']);
});

test('novidade do GPS não quebra sem armazenamento disponível', async t => {
  globalThis.window = { get localStorage() { throw new Error('bloqueado'); } };
  t.after(() => { delete globalThis.window; });
  const { ALLOCATION_REVIEW_LOCATION_NOVELTY_STARTS_AT: start, markAllocationReviewLocationNoveltySeen: mark,
    shouldShowAllocationReviewLocationNovelty: show } = await import('../src/utils/allocationReviewLocationNovelty.ts');
  assert.doesNotThrow(() => mark('u1'));
  assert.equal(show('u1', start.getTime()), false, 'sem como lembrar, não mostra (não repete a cada visita)');
});
