import assert from 'node:assert/strict';
import test from 'node:test';

import { createPontoMaisAutomationService, createPunchLocationMaintenanceSteps } from '../src/lib/pontomais/job.js';
import { backfillPunchLocations } from '../src/lib/pontomais/punch-locations.js';

/*
 * Manutenção diária da localização das batidas (feature 043, research R15). Roda depois da
 * etapa de sincronização em qualquer resultado; cada passo no máximo uma vez por dia (data de
 * São Paulo), com falha isolada. O lock é do runner do job: sem lock, runCycle nem é chamado.
 */

function fakeAutomationDb(initialState = {}) {
  let state = { id: 'pontomais', ...initialState };
  return {
    pontoSyncState: {
      async upsert() { return { ...state }; },
      async update({ data }) { state = { ...state, ...data }; return { ...state }; }
    },
    readState() { return { ...state }; }
  };
}

// Estado de quem já fez o histórico e a sincronização diária: runCycle devolve NOT_DUE.
function syncedState(targetDate) {
  return {
    bootstrapStatus: 'SUCCEEDED',
    dataRevision: 2,
    historyStart: new Date('2026-06-01T00:00:00.000Z'),
    historyThrough: new Date(`${targetDate}T00:00:00.000Z`),
    lastDailySyncDate: new Date(`${targetDate}T00:00:00.000Z`)
  };
}

function stepsRecorder({ fail = [] } = {}) {
  const calls = [];
  const step = name => async () => {
    calls.push(name);
    if (fail.includes(name)) throw new Error(`falha simulada em ${name}`);
    return name === 'prepareSites' ? { preparationWarnings: { warnings: [], failedLookups: {} } } : { ok: true };
  };
  return {
    calls,
    steps: { backfill: step('backfill'), prepareSites: step('prepareSites'), observe: step('observe'), purge: step('purge') }
  };
}

const syncService = { async runSync() { throw new Error('não deveria sincronizar'); } };
const quietLogger = { warn() {}, error() {}, log() {} };

test('roda depois do NOT_DUE, na ordem, e grava a data de cada passo', async () => {
  const db = fakeAutomationDb(syncedState('2026-11-30'));
  const { calls, steps } = stepsRecorder();
  const service = createPontoMaisAutomationService({
    db, syncService, maintenanceSteps: steps, logger: quietLogger,
    now: () => new Date('2026-12-01T12:00:00.000Z')
  });
  const result = await service.runCycle();
  assert.equal(result.status, 'NOT_DUE');
  assert.deepEqual(calls, ['backfill', 'prepareSites', 'observe', 'purge']);
  assert.deepEqual(result.maintenance, { backfill: 'DONE', prepareSites: 'DONE', observe: 'DONE', purge: 'DONE' });
  const state = db.readState();
  assert.ok(state.punchLocationsBackfilledAt instanceof Date);
  assert.ok(state.workSitesPreparedAt instanceof Date);
  assert.deepEqual(state.workSitesPreparationWarnings, { warnings: [], failedLookups: {} });
  assert.ok(state.workSiteObservationsAt instanceof Date);
  assert.equal(state.lastPunchPurgeDate.toISOString().slice(0, 10), '2026-12-01');
});

test('cada passo roda no máximo uma vez por dia; no dia seguinte o preenchimento não se repete', async () => {
  const db = fakeAutomationDb(syncedState('2026-11-30'));
  const { calls, steps } = stepsRecorder();
  let current = new Date('2026-12-01T12:00:00.000Z');
  const service = createPontoMaisAutomationService({ db, syncService, maintenanceSteps: steps, logger: quietLogger, now: () => current });
  await service.runCycle();
  calls.length = 0;
  current = new Date('2026-12-01T20:00:00.000Z');
  const again = await service.runCycle();
  assert.deepEqual(calls, []);
  assert.deepEqual(again.maintenance, { backfill: 'SKIPPED', prepareSites: 'SKIPPED', observe: 'SKIPPED', purge: 'SKIPPED' });

  // 01h UTC de 02/12 ainda é 01/12 em São Paulo.
  current = new Date('2026-12-02T01:00:00.000Z');
  await service.runCycle();
  assert.deepEqual(calls, []);

  // Dia seguinte, com a sincronização diária já feita: só a manutenção roda.
  current = new Date('2026-12-02T12:00:00.000Z');
  await db.pontoSyncState.update({ data: { lastDailySyncDate: new Date('2026-12-01T00:00:00.000Z') } });
  await service.runCycle();
  assert.deepEqual(calls, ['prepareSites', 'observe', 'purge']);
});

test('falha de um passo não impede os seguintes e não grava a data dele', async () => {
  const db = fakeAutomationDb(syncedState('2026-11-30'));
  const { calls, steps } = stepsRecorder({ fail: ['prepareSites'] });
  const service = createPontoMaisAutomationService({
    db, syncService, maintenanceSteps: steps, logger: quietLogger, now: () => new Date('2026-12-01T12:00:00.000Z')
  });
  const result = await service.runCycle();
  assert.deepEqual(calls, ['backfill', 'prepareSites', 'observe', 'purge']);
  assert.equal(result.maintenance.prepareSites, 'FAILED');
  assert.equal(db.readState().workSitesPreparedAt, undefined);
  assert.ok(db.readState().workSiteObservationsAt instanceof Date);
});

test('preenchimento que falha fica pendente e é tentado de novo só no dia seguinte', async () => {
  const db = fakeAutomationDb(syncedState('2026-11-30'));
  const recorder = stepsRecorder({ fail: ['backfill'] });
  let current = new Date('2026-12-01T12:00:00.000Z');
  const service = createPontoMaisAutomationService({ db, syncService, maintenanceSteps: recorder.steps, logger: quietLogger, now: () => current });
  await service.runCycle();
  assert.equal(db.readState().punchLocationsBackfilledAt, undefined);
  recorder.calls.length = 0;
  current = new Date('2026-12-01T18:00:00.000Z');
  await service.runCycle();
  assert.equal(recorder.calls.includes('backfill'), false);
  current = new Date('2026-12-02T12:00:00.000Z');
  await db.pontoSyncState.update({ data: { lastDailySyncDate: new Date('2026-12-01T00:00:00.000Z') } });
  await service.runCycle();
  assert.equal(recorder.calls.includes('backfill'), true);
});

test('falha da sincronização não impede a manutenção, e o erro continua subindo', async () => {
  const db = fakeAutomationDb({ ...syncedState('2026-11-29') });
  const { calls, steps } = stepsRecorder();
  const failingSync = { async runSync() { throw new Error('Ponto Mais fora do ar'); } };
  const service = createPontoMaisAutomationService({
    db, syncService: failingSync, maintenanceSteps: steps, logger: quietLogger, now: () => new Date('2026-12-01T12:00:00.000Z')
  });
  await assert.rejects(() => service.runCycle(), /Ponto Mais fora do ar/);
  assert.deepEqual(calls, ['backfill', 'prepareSites', 'observe', 'purge']);
});

test('passos não configurados ficam de fora; sem passos, o resultado não muda', async () => {
  const db = fakeAutomationDb(syncedState('2026-11-30'));
  const calls = [];
  const service = createPontoMaisAutomationService({
    db, syncService, logger: quietLogger, now: () => new Date('2026-12-01T12:00:00.000Z'),
    maintenanceSteps: { backfill: async () => calls.push('backfill'), purge: async () => calls.push('purge') }
  });
  const result = await service.runCycle();
  assert.deepEqual(calls, ['backfill', 'purge']);
  assert.equal(result.maintenance.prepareSites, 'NOT_CONFIGURED');
  assert.equal(result.maintenance.observe, 'NOT_CONFIGURED');

  const plain = createPontoMaisAutomationService({
    db: fakeAutomationDb(syncedState('2026-11-30')), syncService, now: () => new Date('2026-12-01T12:00:00.000Z')
  });
  assert.deepEqual(await plain.runCycle(), { status: 'NOT_DUE', targetDate: '2026-11-30' });
});

// --- preenchimento inicial (FR-006) ---------------------------------------------------

function backfillDb() {
  const writes = [];
  const db = {
    writes,
    collaborator: { async findMany() { return [{ id: 'collab-ficticio-1', name: 'Colaborador Ficticio Um', registrationNumber: '9001', cpf: null }]; } },
    pontoExternalEmployeeLink: { async findMany() { return []; } },
    pontoImport: { async create() { throw new Error('não pode criar import'); } },
    pontoPunchLocation: {
      async deleteMany({ where }) { writes.push(['delete', where.workDate.gte.toISOString().slice(0, 10), where.workDate.lte.toISOString().slice(0, 10)]); return { count: 0 }; },
      async createMany({ data }) { writes.push(['create', data.length]); return { count: data.length }; }
    },
    async $transaction(callback) { return callback(db); }
  };
  return db;
}

function backfillClient() {
  const windows = [];
  return {
    windows,
    async listEmployees() { return [{ id: 9101, name: 'Colaborador Ficticio Um', registration_number: '9001' }]; },
    async listTimeCards(startDate, endDate) {
      windows.push([startDate, endDate]);
      return [{
        employee_name: 'Colaborador Ficticio Um', registration_number: '9001', date: startDate.split('-').reverse().join('/'),
        time: '07:00', time_card_index: '1ª Entrada', software_method: 'Registro de ponto pelo aplicativo MiniApp',
        geolocation: '-23.5,-46.6', original_geolocation: '-23.5,-46.6', accuracy: 10, original_address: null, edited_address: null, tag_manager: null
      }];
    }
  };
}

test('preenchimento inicial percorre janelas de até 31 dias desde 2026-11-25 sem criar import', async () => {
  const db = backfillDb();
  const client = backfillClient();
  const result = await backfillPunchLocations({ db, client, from: '2026-11-25', to: '2027-01-10', apply: true, now: new Date('2027-01-10T12:00:00.000Z') });
  assert.deepEqual(client.windows, [['2026-11-25', '2026-12-25'], ['2026-12-26', '2027-01-10']]);
  assert.equal(result.windows, 2);
  assert.equal(result.written, 2);
  assert.deepEqual(result.bySource, { APP: 2 });
  assert.deepEqual(db.writes.filter(([kind]) => kind === 'delete').map(([, from, to]) => [from, to]),
    [['2026-11-25', '2026-12-25'], ['2026-12-26', '2027-01-10']]);
});

test('preenchimento em dry-run só conta, sem gravar', async () => {
  const db = backfillDb();
  const client = backfillClient();
  const result = await backfillPunchLocations({ db, client, from: '2026-11-25', to: '2026-11-30', apply: false, now: new Date('2026-11-30T12:00:00.000Z') });
  assert.equal(result.written, 0);
  assert.equal(result.punches, 1);
  assert.deepEqual(db.writes, []);
});

test('passos de produção incluem a preparação de locais, com os avisos para gravar no estado', async () => {
  const db = {
    project: { async findMany() { return [{ id: 'p1', code: '9901', name: 'Obra', location: 'Cidade Fictícia - MG', additionalWorkLocations: [], mobilizationDate: null }]; } },
    commercialAppProposal: { async findMany() { return []; } },
    workSiteLocation: { async findMany() { return []; }, async create({ data }) { return data; } },
    pontoSyncState: { async findUnique() { return null; } }
  };
  const located = [];
  const steps = createPunchLocationMaintenanceSteps({
    db, clientFactory: () => ({}), now: () => new Date('2026-12-01T12:00:00.000Z'),
    locate: async items => { located.push(...items); throw Object.assign(new Error('fora'), { code: 'COMERCIALAPP_UNAVAILABLE' }); }
  });
  assert.equal(typeof steps.backfill, 'function');
  assert.equal(typeof steps.observe, 'function');
  assert.equal(typeof steps.purge, 'function');
  const result = await steps.prepareSites();
  assert.deepEqual(located.map(item => item.endereco), ['Cidade Fictícia - MG']);
  assert.match(result.preparationWarnings.warnings[0].message, /Precifica/);
});
