import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { prepareWorkSiteSuggestions } from '../src/lib/work-sites/preparation.js';

/*
 * Locais sugeridos das obras (feature 043, US3/FR-015). Endereços e coordenadas fictícios.
 */

const { costBreakdown } = JSON.parse(readFileSync(new URL('./fixtures/commercialapp-cost-breakdown-destinations.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-01T12:00:00.000Z');

function fakeDb({ projects, proposals = [], sites = [], failedLookups = {} }) {
  const state = { sites: sites.map(site => ({ events: [], ...site })), sequence: 0 };
  const db = {
    state,
    project: { async findMany() { return projects; } },
    commercialAppProposal: {
      async findMany({ where }) {
        return proposals.filter(item => where.projectId.in.includes(item.projectId) && item.selectionStatus === where.selectionStatus);
      }
    },
    pontoSyncState: { async findUnique() { return { id: 'pontomais', workSitesPreparationWarnings: { warnings: [], failedLookups } }; } },
    workSiteLocation: {
      async findMany() { return state.sites; },
      async create({ data }) {
        const { events, ...rest } = data;
        const site = { id: `site-${++state.sequence}`, ...rest, events: events?.create ? [events.create] : [] };
        state.sites.push(site);
        return site;
      },
      async update({ where, data }) {
        const site = state.sites.find(item => item.id === where.id);
        const { events, ...rest } = data;
        Object.assign(site, rest);
        if (events?.create) site.events.push(events.create);
        return site;
      }
    }
  };
  return db;
}

function project(id, extra = {}) {
  return { id, code: id.replace('p', '99'), name: `Obra ${id}`, location: '', additionalWorkLocations: [], mobilizationDate: null, offshore: false, ...extra };
}

function located(id, extra = {}) {
  return { id, latitude: -20.1, longitude: -45.2, placeId: `place-${id}`, foundAddress: `Endereço ${id}`, confidence: 'exata', locationType: 'ROOFTOP', reason: '', ...extra };
}

function locateSpy(respond) {
  const calls = [];
  const locate = async (items, options) => { calls.push({ items, options }); return respond(items, options); };
  return { calls, locate };
}

test('destino com geo vira local de orçamento sem chamar o Precifica; destino só com texto é localizado', async () => {
  const db = fakeDb({
    projects: [project('p1')],
    proposals: [{ projectId: 'p1', selectionStatus: 'SELECTED', proposalCode: '4621', revisionNumber: 2, snapshot: { costBreakdown } }],
    sites: [{ id: 'sede-1', scope: 'SEDE', projectId: null, status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }]
  });
  const { calls, locate } = locateSpy(items => ({ sede: null, items: items.map(item => located(item.id, { confidence: 'regiao' })) }));
  const result = await prepareWorkSiteSuggestions({ db, locate, now: NOW });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].items.map(item => item.endereco), ['Cidade Exemplo - MG']);
  assert.equal(calls[0].options.includeSede, false);
  assert.equal(result.created, 2);
  const budget = db.state.sites.find(site => site.sourceKey === 'budget:4621:2:destino-com-geo');
  assert.equal(budget.origin, 'BUDGET');
  assert.equal(budget.status, 'SUGGESTED');
  assert.equal(budget.precision, 'PRECISE');
  assert.equal(budget.radiusM, 2000);
  assert.equal(budget.latitude, -23.55052);
  assert.equal(budget.geocodeConfidence, 'exata');
  assert.deepEqual(budget.sourceDetail, { proposalCode: '4621', revision: 2, destinationId: 'destino-com-geo', destinationName: 'Obra principal' });
  assert.equal(budget.events[0].type, 'CREATED');
  const region = db.state.sites.find(site => site.sourceKey === 'budget:4621:2:destino-so-texto');
  assert.equal(region.precision, 'REGION');
  assert.equal(region.radiusM, 30_000);
  assert.equal(db.state.sites.some(site => site.sourceKey?.includes('destino-vazio')), false);
});

test('projeto sem proposta selecionada usa o local do cadastro e os locais adicionais; a Sede vem do Precifica', async () => {
  const db = fakeDb({ projects: [project('p2', { location: 'Cidade Exemplo - PR', additionalWorkLocations: ['Outra Cidade - PR'] })] });
  const { calls, locate } = locateSpy(items => ({
    sede: located('sede', { foundAddress: 'Sede Fictícia, 1', placeId: 'place-sede' }),
    items: items.map(item => located(item.id))
  }));
  await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  assert.equal(calls[0].options.includeSede, true);
  const registration = db.state.sites.filter(site => site.origin === 'REGISTRATION');
  assert.equal(registration.length, 2);
  assert.ok(registration.every(site => site.projectId === 'p2' && site.sourceKey.startsWith('registration:p2:')));
  const sede = db.state.sites.find(site => site.scope === 'SEDE');
  assert.equal(sede.projectId, null);
  assert.equal(sede.sourceKey.startsWith('sede:precifica:'), true);
  assert.equal(sede.referenceAddress, 'Sede Fictícia, 1');
});

test('é idempotente: rodar de novo não recria nem consulta; local removido não volta', async () => {
  const db = fakeDb({ projects: [project('p2', { location: 'Cidade Exemplo - PR' })] });
  const { calls, locate } = locateSpy(items => ({ sede: located('sede'), items: items.map(item => located(item.id)) }));
  await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  const created = db.state.sites.length;
  db.state.sites.find(site => site.origin === 'REGISTRATION').status = 'DISMISSED';
  const again = await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  assert.equal(again.created, 0);
  assert.equal(db.state.sites.length, created);
  assert.equal(calls.length, 1);
});

test('sugestão cuja origem sumiu é substituída; local confirmado fica intocado', async () => {
  const db = fakeDb({
    projects: [project('p3', { location: 'Cidade Nova - SC' })],
    sites: [
      { id: 'old-suggested', scope: 'PROJECT', projectId: 'p3', status: 'SUGGESTED', origin: 'REGISTRATION', sourceKey: 'registration:p3:texto-antigo' },
      { id: 'old-confirmed', scope: 'PROJECT', projectId: 'p3', status: 'CONFIRMED', origin: 'REGISTRATION', sourceKey: 'registration:p3:outro-antigo' },
      { id: 'sede-1', scope: 'SEDE', projectId: null, status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }
    ]
  });
  const { locate } = locateSpy(items => ({ sede: null, items: items.map(item => located(item.id)) }));
  const result = await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  assert.equal(result.superseded, 1);
  const superseded = db.state.sites.find(site => site.id === 'old-suggested');
  assert.equal(superseded.status, 'DISMISSED');
  assert.equal(superseded.events.at(-1).type, 'SUPERSEDED');
  assert.equal(db.state.sites.find(site => site.id === 'old-confirmed').status, 'CONFIRMED');
});

test('Precifica indisponível gera aviso e não apaga nada', async () => {
  const db = fakeDb({
    projects: [project('p4', { location: 'Cidade Exemplo - RS' })],
    sites: [{ id: 'confirmed', scope: 'PROJECT', projectId: 'p4', status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }]
  });
  const locate = async () => { throw Object.assign(new Error('COMERCIALAPP_UNAVAILABLE'), { code: 'COMERCIALAPP_UNAVAILABLE' }); };
  const result = await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  assert.equal(result.created, 0);
  assert.equal(db.state.sites.length, 1);
  assert.equal(db.state.sites[0].status, 'CONFIRMED');
  assert.match(result.warnings[0].message, /Precifica/);
});

test('proteção de cota: no máximo 25 endereços por execução, prioridade para mobilização mais recente', async () => {
  const projects = Array.from({ length: 30 }, (_, index) => project(`p${index}`, {
    location: `Cidade ${index} - MG`,
    mobilizationDate: index === 29 ? new Date('2026-11-20T00:00:00.000Z') : new Date(`2026-0${(index % 9) + 1}-01T00:00:00.000Z`)
  }));
  const db = fakeDb({ projects, sites: [{ id: 'sede-1', scope: 'SEDE', projectId: null, status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }] });
  const { calls, locate } = locateSpy(items => ({ sede: null, items: items.map(item => located(item.id)) }));
  const result = await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  assert.equal(calls[0].items.length, 25);
  assert.equal(calls[0].items[0].endereco, 'Cidade 29 - MG');
  assert.equal(result.created, 25);
  assert.ok(result.warnings.some(item => /25/.test(item.message)));
});

test('endereço não localizado vai para failedLookups e só é tentado de novo depois de 7 dias', async () => {
  const db = fakeDb({
    projects: [project('p5', { location: 'Lugar Inexistente - XX' })],
    sites: [{ id: 'sede-1', scope: 'SEDE', projectId: null, status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }]
  });
  const { calls, locate } = locateSpy(items => ({
    sede: null,
    items: items.map(item => located(item.id, { latitude: null, longitude: null, confidence: 'nenhuma', reason: 'Não encontrei' }))
  }));
  const first = await prepareWorkSiteSuggestions({ db, locate, now: NOW });
  const failed = Object.values(first.preparationWarnings.failedLookups);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].motivo, 'Não encontrei');
  assert.ok(first.warnings.some(item => item.projectId === 'p5'));

  const retryDb = fakeDb({
    projects: [project('p5', { location: 'Lugar Inexistente - XX' })],
    sites: [{ id: 'sede-1', scope: 'SEDE', projectId: null, status: 'CONFIRMED', origin: 'MANUAL', sourceKey: null }],
    failedLookups: first.preparationWarnings.failedLookups
  });
  await prepareWorkSiteSuggestions({ db: retryDb, locate, now: new Date('2026-12-05T12:00:00.000Z') });
  assert.equal(calls.length, 1, 'antes de 7 dias não consulta de novo');
  await prepareWorkSiteSuggestions({ db: retryDb, locate, now: new Date('2026-12-09T12:00:00.000Z') });
  assert.equal(calls.length, 2, 'depois de 7 dias tenta de novo');
});
