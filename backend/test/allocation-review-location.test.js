import assert from 'node:assert/strict';
import test from 'node:test';

import { assembleReviewWeek, weekDateKeys } from '../src/lib/efetivo/allocation-review/read-model.js';

/*
 * Fonte "Localização" na conferência (feature 043, US1) e invariância da D2 (FR-029).
 * Semana de 23/11/2026: segunda e terça são anteriores ao início da coleta (25/11).
 * Dados fictícios.
 */

const WEEK = '2026-11-23';
const NOW = new Date('2026-11-30T15:00:00.000Z');

function punch(date, sequence, extra = {}) {
  return {
    workDate: new Date(`${date}T00:00:00.000Z`), sequence, punchTime: sequence === 0 ? '07:00' : '12:00',
    punchType: sequence === 0 ? '1ª Entrada' : '1ª Saída', source: 'APP', latitude: -23.55052, longitude: -46.63331,
    accuracyM: 20, noFix: false, detectedAddress: 'Praça Fictícia, 1 - Centro, São Paulo - SP', declaredAddress: null,
    city: 'São Paulo - SP', purgedAt: null, retainedSummary: null,
    ...extra
  };
}

function trail(date, extra = {}) {
  return { date, normalHours: 8, he70Hours: 0, he100Hours: 0, tags: [], tagProjectIds: [], ...extra };
}

function context(overrides = {}) {
  const dates = weekDateKeys(WEEK);
  return {
    weekStart: WEEK,
    dates,
    trails: new Map([['c1', new Map(dates.slice(0, 5).map(date => [date, trail(date)]))]]),
    reports: [{
      id: 'r1', sequenceNumber: 10, status: 'APPROVED', projectId: 'pA',
      reportDate: new Date('2026-11-26T00:00:00.000Z'), collaborators: [{ collaboratorId: 'c1' }]
    }],
    effectiveIndex: new Map(),
    overrides: [],
    absences: [],
    holidays: [],
    holidayDates: new Set(),
    savedWeek: null,
    collaborators: [{ id: 'c1', name: 'Colaborador Ficticio', isActive: true, admissionDate: null, terminationDate: null, jobRole: { name: 'Técnico' } }],
    projects: [{ id: 'pA', code: '9901', name: 'Obra Fictícia', clientName: 'Cliente', clientCnpj: '00000000000191', isActive: true, deletedAt: null }],
    closedBy: null,
    ...overrides
  };
}

function withLocation(punches, overrides = {}) {
  const byDate = new Map();
  for (const item of punches) {
    const key = item.workDate.toISOString().slice(0, 10);
    byDate.set(key, [...(byDate.get(key) || []), item]);
  }
  return context({ punchLocations: new Map([['c1', byDate]]), workSites: [], ...overrides });
}

function dayOf(result, date) {
  return result.rows[0].days.find(day => day.date === date);
}

test('dias antes de 25/11/2026 ficam "não disponível"; dia sem batida fica sem GPS', () => {
  const result = assembleReviewWeek(withLocation([]), { now: NOW });
  assert.deepEqual(dayOf(result, '2026-11-23').location, {
    state: 'unavailable', reason: 'Localização não disponível para este dia.', unconfirmedSite: false,
    gpsProjectIds: [], gpsSede: false, sharedCandidates: [], travel: null, punches: []
  });
  assert.equal(dayOf(result, '2026-11-24').location.state, 'unavailable');
  assert.equal(dayOf(result, '2026-11-25').location.state, 'no_gps');
});

test('batidas aparecem em ordem, com flags e sem local de obra ficam inconclusivas', () => {
  const result = assembleReviewWeek(withLocation([
    punch('2026-11-26', 1, { source: 'APP_OFFLINE', accuracyM: null }),
    punch('2026-11-26', 0)
  ]), { now: NOW });
  const location = dayOf(result, '2026-11-26').location;
  assert.equal(location.state, 'inconclusive');
  assert.deepEqual(location.punches.map(item => item.sequence), [0, 1]);
  assert.deepEqual(location.punches[0], {
    sequence: 0, time: '07:00', type: '1ª Entrada', source: 'APP', city: 'São Paulo - SP',
    address: 'Praça Fictícia, 1 - Centro, São Paulo - SP', declaredAddress: null,
    latitude: -23.55052, longitude: -46.63331, accuracyM: 20, reliable: true, flags: [], nearest: null
  });
  assert.deepEqual(location.punches[1].flags, ['OFFLINE']);
  assert.equal(location.punches[1].reliable, true);
});

test('WhatsApp, sem GPS, imprecisa, ajuste e endereço digitado não contam como evidência', () => {
  const result = assembleReviewWeek(withLocation([
    punch('2026-11-27', 0, { source: 'WHATSAPP', accuracyM: null }),
    punch('2026-11-27', 1, { latitude: null, longitude: null, noFix: true, accuracyM: null, declaredAddress: 'Texto digitado' }),
    punch('2026-11-27', 2, { accuracyM: 2400 }),
    punch('2026-11-27', 3, { source: 'ADJUSTMENT', latitude: null, longitude: null, accuracyM: null, detectedAddress: null, city: null })
  ]), { now: NOW });
  const location = dayOf(result, '2026-11-27').location;
  assert.equal(location.state, 'no_gps');
  assert.deepEqual(location.punches.map(item => item.flags), [
    ['WHATSAPP'], ['NO_FIX', 'DECLARED_ADDRESS'], ['LOW_ACCURACY'], ['ADJUSTMENT']
  ]);
  assert.ok(location.punches.every(item => item.reliable === false));
});

test('depois de 90 dias coordenada e endereços somem da resposta, mesmo sem expurgo', () => {
  const later = new Date('2027-03-10T15:00:00.000Z');
  const result = assembleReviewWeek(withLocation([punch('2026-11-26', 0, { declaredAddress: 'Texto digitado' })]), { now: later });
  const [item] = dayOf(result, '2026-11-26').location.punches;
  assert.equal(item.latitude, null);
  assert.equal(item.longitude, null);
  assert.equal(item.address, null);
  assert.equal(item.declaredAddress, null);
  assert.equal(item.accuracyM, null);
  assert.equal(item.city, 'São Paulo - SP');
  assert.ok(item.flags.includes('PURGED'));
});

function stripLocation(result) {
  return {
    ...result,
    rows: result.rows.map(row => ({ ...row, days: row.days.map(({ location, ...day }) => day) }))
  };
}

test('D2/FR-029: a localização não muda sugestão, pendências, resumo, conferência nem fingerprint', () => {
  const punches = [
    punch('2026-11-25', 0), punch('2026-11-26', 0),
    punch('2026-11-27', 0, { latitude: -3.1, longitude: -60.0, city: 'Manaus - AM' })
  ];
  const sites = [{ id: 's1', scope: 'PROJECT', projectId: 'pX', status: 'CONFIRMED', precision: 'PRECISE', latitude: -23.55, longitude: -46.63, radiusM: 2000 }];
  const without = assembleReviewWeek(context(), { now: NOW });
  const withData = assembleReviewWeek(withLocation(punches, { workSites: sites }), { now: NOW });
  assert.deepEqual(stripLocation(withData), without);
  assert.ok(withData.rows[0].days.every(day => day.location));
  assert.ok(without.rows[0].days.every(day => !('location' in day)));
});

test('sem a opção de localização o dia não ganha o campo', () => {
  const result = assembleReviewWeek(context(), { now: NOW });
  assert.equal('location' in result.rows[0].days[3], false);
});
