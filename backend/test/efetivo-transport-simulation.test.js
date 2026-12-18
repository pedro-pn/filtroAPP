import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import express from 'express';
import OpenAI from 'openai';

process.env.OPENAI_API_KEY = '';
process.env.GOOGLE_MAPS_MODE = 'off';
const { bestTicketIndex, compareTransport, journeyMinutes, transportModeCost } = await import('../../shared/modules/transport-simulation.js');
const { canSimulateTransport } = await import('../src/lib/efetivo/access.js');
const { TRANSPORT_SIMULATION, normalizeEfetivoExtraPermissions } = await import('../../shared/modules/efetivo-permissions.js');
const { resolveAccountPayload } = await import('../src/routes/resources/users.js');
const { publicUser } = await import('../src/lib/auth.js');
const maps = await import('../src/lib/efetivo/transport-simulation/google-maps.js');
const tickets = await import('../src/lib/efetivo/transport-simulation/tickets.js');
const { findTickets, listSimulationCollaborators, locateTrip } = await import('../src/lib/efetivo/transport-simulation/service.js');
const { ticketSearchSchema } = await import('../src/lib/efetivo/transport-simulation/schemas.js');
const { createTransportSimulationRouter } = await import('../src/routes/resources/efetivo-transport-simulation.js');
const { ZodError } = await import('zod');

const trip = (patch = {}) => ({ fare: 100, travelMinutes: 600, transferMinutes: 0, waitMinutes: 0, transferCost: 0, ...patch });
const people = [{ id: 'a', hourlyCost: 60 }, { id: 'b', hourlyCost: 30 }];

test('passagem de ônibus mais barata pode sair mais cara que o avião quando as horas entram na conta', () => {
  const result = compareTransport({
    collaborators: people,
    trips: {
      BUS: trip({ fare: 250, travelMinutes: 18 * 60, transferMinutes: 30, waitMinutes: 30 }), // 19 h
      PLANE: trip({ fare: 700, travelMinutes: 2 * 60, transferMinutes: 60, waitMinutes: 120, transferCost: 80 }) // 5 h
    }
  });
  assert.deepEqual(result.modes.BUS.people[0], { id: 'a', fare: 250, transfer: 0, labor: 1140, total: 1390 });
  assert.deepEqual(result.modes.PLANE.people[0], { id: 'a', fare: 700, transfer: 40, labor: 300, total: 1040 });
  assert.equal(result.modes.BUS.total, 1390 + 820);
  assert.equal(result.modes.PLANE.total, 1040 + 890);
  assert.equal(result.cheaper, 'PLANE');
  assert.equal(result.difference, 280);
  // Por pessoa o resultado muda com o valor-hora: para quem custa menos, o ônibus ainda vale a pena.
  assert.deepEqual(result.people.map(item => item.cheaper), ['PLANE', 'BUS']);
});

test('colaborador sem valor-hora deixa a comparação incompleta em vez de contar como hora grátis', () => {
  const collaborators = [...people, { id: 'c', hourlyCost: null }];
  const cost = transportModeCost(trip(), collaborators);
  assert.equal(cost.total, null);
  assert.equal(cost.missingRates, 1);
  assert.equal(cost.people[2].labor, null);
  const result = compareTransport({ collaborators, trips: { BUS: trip(), PLANE: trip({ fare: 900, travelMinutes: 60 }) } });
  assert.equal(result.cheaper, null);
  assert.equal(result.people[0].cheaper, 'BUS');
});

test('sem passagem, sem tempo de viagem ou sem equipe não há custo; empate é informado', () => {
  assert.equal(journeyMinutes(trip({ travelMinutes: null, transferMinutes: 40 })), null);
  assert.equal(journeyMinutes(trip({ transferMinutes: null, waitMinutes: 30 })), 630);
  assert.equal(transportModeCost(trip({ fare: null }), people), null);
  assert.equal(transportModeCost(trip(), []), null);
  assert.equal(compareTransport({ collaborators: people, trips: { BUS: trip(), PLANE: trip() } }).cheaper, 'TIE');
});

test('a opção sugerida é a de menor custo total, não a de menor tarifa', () => {
  const options = [{ fare: 200, travelMinutes: 1500 }, { fare: 260, travelMinutes: 900 }];
  assert.equal(bestTicketIndex(options, people), 1);
  assert.equal(bestTicketIndex(options, []), 0);
  assert.equal(bestTicketIndex([], people), -1);
});

const viewer = { accountType: 'INTERNAL', role: 'COLLABORATOR', moduleRoles: ['efetivo:viewer'] };
const grant = [TRANSPORT_SIMULATION];

test('simulador exige a permissão própria e algum papel do Efetivo; administrador tem acesso automático', () => {
  assert.equal(canSimulateTransport({ accountType: 'ADMIN', moduleRoles: [] }), true);
  for (const roles of [['efetivo:viewer'], ['efetivo:manager'], ['efetivo:qsms'], ['efetivo:allocation-review']]) {
    assert.equal(canSimulateTransport({ ...viewer, moduleRoles: roles, efetivoExtraPermissions: grant }), true, roles[0]);
  }
  for (const user of [
    null,
    viewer,
    { ...viewer, moduleRoles: ['efetivo:manager', 'acompanhamento:manager'] },
    { ...viewer, moduleRoles: ['acompanhamento:viewer'], efetivoExtraPermissions: grant },
    { ...viewer, accountType: 'CLIENT', moduleRoles: ['rdo:client'], efetivoExtraPermissions: grant }
  ]) assert.equal(canSimulateTransport(user), false);
});

test('permissão na conta: começa desmarcada, sobrevive a outras edições, pode ser retirada e cai junto com o papel', () => {
  assert.deepEqual(resolveAccountPayload(viewer).efetivoExtraPermissions, []);
  const account = resolveAccountPayload({ ...viewer, efetivoExtraPermissions: grant });
  assert.deepEqual(account.efetivoExtraPermissions, grant);
  assert.deepEqual(resolveAccountPayload({ name: 'Novo nome' }, account).efetivoExtraPermissions, grant);
  assert.deepEqual(resolveAccountPayload({ moduleRoles: ['efetivo:manager'] }, account).efetivoExtraPermissions, grant);
  assert.deepEqual(resolveAccountPayload({ efetivoExtraPermissions: [] }, account).efetivoExtraPermissions, []);
  const withoutEfetivo = resolveAccountPayload({ moduleRoles: ['rdo:collaborator'] }, account);
  assert.deepEqual(withoutEfetivo.efetivoExtraPermissions, []);
  assert.deepEqual(resolveAccountPayload({ moduleRoles: viewer.moduleRoles }, withoutEfetivo).efetivoExtraPermissions, []);
  assert.deepEqual(publicUser({ ...viewer, id: 'u', moduleRoles: [{ module: 'EFETIVO', role: 'EFETIVO_VIEWER' }], efetivoExtraPermissions: grant }).efetivoExtraPermissions, grant);
});

test('só conta interna com papel do Efetivo recebe a permissão', () => {
  for (const account of [
    { ...viewer, moduleRoles: ['rdo:collaborator'] },
    { accountType: 'CLIENT', role: 'CLIENT', moduleRoles: ['rdo:client'] },
    { accountType: 'ADMIN', role: 'MANAGER', moduleRoles: ['efetivo:manager'] }
  ]) assert.throws(() => resolveAccountPayload({ ...account, efetivoExtraPermissions: grant }), /só podem ser concedidas/);
  assert.throws(() => normalizeEfetivoExtraPermissions(['OUTRA'], viewer), /inválida/);
  assert.deepEqual(normalizeEfetivoExtraPermissions([...grant, ...grant], viewer), grant);
});

// ---------------------------------------------------------------------------
// Google Maps
// ---------------------------------------------------------------------------

const realConfig = { googleMapsMode: 'real', googleMapsApiKey: 'chave-de-teste', googleMapsDailyCalls: 10, googleMapsDailySuggestions: 10 };
function google(handler) {
  const calls = [];
  return {
    calls,
    overrides: {
      config: realConfig,
      consumeCall: async () => {},
      consumeSuggestion: async () => {},
      request: async (url, options = {}) => {
        calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
        const { status = 200, body } = handler(String(url), options);
        return { ok: status < 400, status, json: async () => body };
      }
    }
  };
}
const geocoded = (patch = {}) => ({
  status: 'OK',
  results: [{
    formatted_address: 'Rua Exemplo, 10 - Cidade Alfa - SC, Brasil', place_id: 'p1', types: ['street_address'],
    address_components: [
      { long_name: 'Cidade Alfa', short_name: 'Cidade Alfa', types: ['administrative_area_level_2', 'political'] },
      { long_name: 'Santa Catarina', short_name: 'SC', types: ['administrative_area_level_1', 'political'] }
    ],
    ...patch
  }]
});

test.beforeEach(() => { maps.clearMapsCache(); tickets.clearTicketCache(); });

test('endereço: cidade e UF, aviso quando só a cidade foi achada e cache por lugar', async () => {
  const exact = google(() => ({ body: geocoded() }));
  const found = await maps.locateAddress({ address: 'rua exemplo 10', placeId: 'p1' }, exact.overrides);
  assert.equal(found.city, 'Cidade Alfa');
  assert.equal(found.state, 'SC');
  assert.equal(found.confidence, 'EXACT');
  assert.match(exact.calls[0].url, /place_id=p1/);
  await maps.locateAddress({ address: 'outro texto', placeId: 'p1' }, exact.overrides);
  assert.equal(exact.calls.length, 1);

  const region = google(() => ({ body: geocoded({ types: ['locality', 'political'] }) }));
  const city = await maps.locateAddress({ address: 'Unidade de Cidade Alfa' }, region.overrides);
  assert.equal(city.confidence, 'REGION');
  assert.match(city.warning, /Só a cidade/);

  const partial = google(() => ({ body: geocoded({ partial_match: true }) }));
  assert.equal((await maps.locateAddress({ address: 'rua quase' }, partial.overrides)).confidence, 'PARTIAL');
});

test('endereço não encontrado, recusa do Google e mapa desligado têm mensagens próprias, sem vazar a chave', async () => {
  const none = google(() => ({ body: { status: 'ZERO_RESULTS', results: [] } }));
  await assert.rejects(maps.locateAddress({ address: 'lugar nenhum' }, none.overrides), { status: 422, code: 'ADDRESS_NOT_FOUND' });
  const denied = google(() => ({ status: 403, body: { error: { status: 'PERMISSION_DENIED', message: 'API key chave-de-teste' } } }));
  await assert.rejects(maps.drivingRoute({ placeId: 'a' }, { placeId: 'b' }, denied.overrides), error => {
    assert.equal(error.status, 502);
    assert.doesNotMatch(error.message, /chave-de-teste/);
    return true;
  });
  await assert.rejects(maps.locateAddress({ address: 'qualquer' }), { status: 503, code: 'MAPS_DISABLED' });
});

test('rota devolve km e minutos; sem rota rodoviária devolve null', async () => {
  const road = google(() => ({ body: { routes: [{ distanceMeters: 152_400, duration: '7260s' }] } }));
  assert.deepEqual(await maps.drivingRoute({ placeId: 'a' }, { address: 'Rodoviária, Cidade Beta' }, road.overrides), { km: 152, minutes: 121 });
  assert.deepEqual(road.calls[0].body.origin, { placeId: 'a' });
  assert.deepEqual(road.calls[0].body.destination, { address: 'Rodoviária, Cidade Beta' });
  const none = google(() => ({ body: {} }));
  assert.equal(await maps.drivingRoute({ placeId: 'a' }, { placeId: 'ilha' }, none.overrides), null);
});

test('sugestão só consulta o Google a partir de 4 letras', async () => {
  const api = google(() => ({ body: { suggestions: [{ placePrediction: { placeId: 'p1', text: { text: 'Rua Exemplo' } } }, { queryPrediction: {} }] } }));
  assert.deepEqual(await maps.suggestAddresses('rua', api.overrides), []);
  assert.equal(api.calls.length, 0);
  assert.deepEqual(await maps.suggestAddresses('rua exemplo', api.overrides), [{ placeId: 'p1', text: 'Rua Exemplo' }]);
});

// ---------------------------------------------------------------------------
// Passagens
// ---------------------------------------------------------------------------

const option = (patch = {}) => ({
  empresa: 'Viação Exemplo', preco: 289.9, precoTipo: 'na_data', duracaoMinutos: 1080, paradas: 1,
  saida: { terminal: 'Rodoviária de Cidade Alfa', cidade: 'Cidade Alfa', uf: 'SC' },
  chegada: { terminal: 'Rodoviária de Cidade Beta', cidade: 'Cidade Beta', uf: 'rj' },
  fonteUrl: 'https://www.passagens.example/alfa-beta', observacao: null, ...patch
});
const ticketResponse = (opcoes, patch = {}) => ({
  status: 'completed', model: 'gpt-teste', output_text: JSON.stringify({ opcoes }),
  output: [{ type: 'web_search_call', action: { type: 'search', sources: [{ type: 'url', url: 'https://passagens.example/busca' }] } }],
  usage: { input_tokens: 5000, output_tokens: 400 }, ...patch
});
const query = {
  mode: 'BUS', date: '2030-05-10',
  origin: { city: 'Cidade Alfa', state: 'SC', address: 'Rua Particular, 99', placeId: 'p1' },
  destination: { city: 'Cidade Beta', state: 'RJ', address: 'Usina Beta', placeId: 'p2' }
};
function fakeSearch(response) {
  const params = [];
  const usage = { reserved: [], tokens: [] };
  return {
    params, usage,
    options: {
      userId: 'u1',
      openai: { responses: { create: async value => { params.push(value); if (response instanceof Error) throw response; return response; } } },
      budget: { reserve: async value => { usage.reserved.push(value); }, record: async value => { usage.tokens.push(value.tokens); } }
    }
  };
}

test('só cidade, UF e data vão para a OpenAI; nunca o endereço nem o usuário em claro', async () => {
  const search = fakeSearch(ticketResponse([option()]));
  await tickets.searchTickets(query, search.options);
  const [params] = search.params;
  assert.deepEqual(JSON.parse(params.input), { origem: 'Cidade Alfa, SC', destino: 'Cidade Beta, RJ', data: '2030-05-10' });
  assert.doesNotMatch(JSON.stringify(params), /Particular|Usina|"u1"/);
  assert.equal(params.store, false);
  assert.equal(params.tools[0].type, 'web_search');
  assert.equal(params.text.format.type, 'json_schema');
  assert.equal(search.usage.reserved[0].userId, 'passagens:u1');
  assert.deepEqual(search.usage.tokens, [5400]);
  // Mesma cidade e data: aproveita a busca anterior.
  await tickets.searchTickets(query, search.options);
  assert.equal(search.params.length, 1);
});

test('opção sem página realmente consultada, sem preço, sem duração ou com link inválido é descartada', async () => {
  const search = fakeSearch(ticketResponse([
    option({ fonteUrl: 'https://site-nao-consultado.example/x' }),
    option({ fonteUrl: 'javascript:alert(1)' }),
    option({ preco: 0 }),
    option({ duracaoMinutos: 5 }),
    option({ saida: { terminal: '', cidade: 'Cidade Alfa', uf: 'SC' } }),
    option({ precoTipo: 'referencia' })
  ]));
  const { options } = await tickets.searchTickets(query, search.options);
  assert.equal(options.length, 1);
  assert.equal(options[0].fareKind, 'REFERENCE');
  assert.equal(options[0].arrival.state, 'RJ');
  assert.equal(options[0].source.site, 'passagens.example');
});

test('falhas viram mensagem de passagem, e a busca com erro não fica no cache', async () => {
  const slow = fakeSearch(new OpenAI.APIConnectionTimeoutError());
  await assert.rejects(tickets.searchTickets(query, slow.options), { status: 504, message: /busca de passagens demorou/ });
  const cut = fakeSearch(ticketResponse([], { status: 'incomplete', output_text: '{"opc' }));
  await assert.rejects(tickets.searchTickets(query, cut.options), { status: 502, code: 'INVALID_RESPONSE' });
  const budget = fakeSearch(ticketResponse([]));
  budget.options.budget.reserve = async () => { throw Object.assign(new Error('x'), { status: 429, codigo: 'LIMITE_DIARIO' }); };
  await assert.rejects(tickets.searchTickets(query, budget.options), { status: 429, message: /buscas de passagem/ });
  await assert.rejects(tickets.searchTickets(query, { userId: 'u1' }), { status: 503, code: 'TICKETS_DISABLED' });
  const ok = fakeSearch(ticketResponse([option()]));
  assert.equal((await tickets.searchTickets(query, ok.options)).options.length, 1);
});

// ---------------------------------------------------------------------------
// Serviço e rotas
// ---------------------------------------------------------------------------

test('traslado soma as duas pontas; sem rota em uma delas fica para preencher à mão', async () => {
  const locate = async ({ address }) => ({ address, city: address, state: 'SC', placeId: address });
  const search = async () => ({ searchedAt: 'agora', options: [
    { company: 'A', departure: { name: 'T1', city: 'Alfa', state: 'SC' }, arrival: { name: 'T2', city: 'Beta', state: 'RJ' } },
    { company: 'B', departure: { name: 'T1', city: 'Alfa', state: 'SC' }, arrival: { name: 'Ilha', city: 'Gama', state: 'RJ' } }
  ] });
  const route = async (from, to) => {
    if (from.address.startsWith('Ilha')) throw new Error('sem rota');
    return { km: 10, minutes: to.address.startsWith('T1') ? 25 : 170 };
  };
  const result = await findTickets({ mode: 'PLANE', date: '2030-05-10', origin: { address: 'Alfa' }, destination: { address: 'Beta' } }, { userId: 'u1', locate, route, search });
  assert.deepEqual(result.options.map(item => item.transferMinutes), [195, null]);
  await assert.rejects(findTickets({ mode: 'BUS', date: '2030-05-10', origin: { address: 'x' }, destination: { address: 'y' } },
    { locate: async () => ({ address: 'Mar', city: null, state: null }), search }), { status: 422, code: 'CITY_NOT_FOUND' });
  // A falha da estrada não impede localizar os endereços.
  assert.equal((await locateTrip({ origin: { address: 'Alfa' }, destination: { address: 'Beta' } }, { locate, route: async () => { throw new Error('x'); } })).road, null);
});

test('colaboradores vêm com o valor-hora do cenário viagem; cargo sem parâmetros vem sem valor', async () => {
  const roles = { r1: { id: 'r1', name: 'Operador' }, r2: { id: 'r2', name: 'Cargo novo' } };
  const person = (id, role) => ({ id, name: `Pessoa ${id}`, jobRole: role, jobRoleHistory: [{ jobRoleId: role.id, effectiveDate: new Date('2020-01-01'), jobRole: role }] });
  let where;
  const result = await listSimulationCollaborators({ date: '2030-05-10' }, {
    database: { collaborator: { findMany: async args => { where = args.where; return [person('1', roles.r1), person('2', roles.r2)]; } } },
    loadRoleParams: async () => ({ paramsFor: role => role === 'Operador' ? { salarioBase: 3000, transferenciaPct: 0.25, cargaHoraria: 220 } : null }),
    loadAnnualCosts: async () => ({})
  });
  assert.equal(where.isActive, true);
  assert.equal(result[0].role, 'Operador');
  assert.ok(result[0].hourlyCost > 3000 / 220);
  assert.deepEqual(result[1], { id: '2', name: 'Pessoa 2', role: 'Cargo novo', hourlyCost: null });
});

test('data passada ou distante demais é recusada', () => {
  const base = { mode: 'BUS', origin: { address: 'Cidade Alfa' }, destination: { address: 'Cidade Beta' } };
  const inDays = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  assert.equal(ticketSearchSchema.safeParse({ ...base, date: inDays(10) }).success, true);
  assert.equal(ticketSearchSchema.safeParse({ ...base, date: inDays(-2) }).success, false);
  assert.equal(ticketSearchSchema.safeParse({ ...base, date: inDays(500) }).success, false);
});

async function withApi(user, dependencies, run) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { user }; next(); });
  app.use('/simulador', createTransportSimulationRouter(dependencies));
  app.use((error, _req, res, _next) => res.status(error instanceof ZodError ? 400 : 500).json({ error: 'erro' }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const call = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/simulador${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined
    });
    return { status: response.status, body: await response.json() };
  };
  try { await run(call); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('rotas: 403 sem acesso, 400 com dados inválidos e mensagem própria no erro esperado', async () => {
  let reached = false;
  await withApi({ id: 'u2', accountType: 'INTERNAL', moduleRoles: ['efetivo:manager', 'acompanhamento:manager'] }, { collaborators: async () => { reached = true; return []; } }, async call => {
    const denied = await call('GET', '/colaboradores?date=2030-05-10');
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'TRANSPORT_SIMULATION_FORBIDDEN');
    assert.equal((await call('POST', '/passagens', {})).status, 403);
  });
  assert.equal(reached, false);
  await withApi({ id: 'u3', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'], efetivoExtraPermissions: grant }, { collaborators: async () => [] }, async call => {
    assert.equal((await call('GET', '/colaboradores?date=2030-05-10')).status, 200);
  });

  const dependencies = {
    collaborators: async ({ date }) => [{ id: 'c1', date }],
    locate: async () => { throw new maps.TransportSimulationError(422, 'ADDRESS_NOT_FOUND', 'Endereço não encontrado.'); }
  };
  await withApi({ id: 'u1', accountType: 'ADMIN', moduleRoles: [] }, dependencies, async call => {
    assert.deepEqual((await call('GET', '/colaboradores?date=2030-05-10')).body, [{ id: 'c1', date: '2030-05-10' }]);
    assert.equal((await call('GET', '/colaboradores')).status, 400);
    assert.deepEqual((await call('GET', '/config')).body, { maps: false, tickets: false });
    const missing = await call('POST', '/trajeto', { origin: { address: 'Cidade Alfa' }, destination: { address: 'Cidade Beta' } });
    assert.equal(missing.status, 422);
    assert.deepEqual(missing.body, { error: 'Endereço não encontrado.', code: 'ADDRESS_NOT_FOUND' });
  });
});
