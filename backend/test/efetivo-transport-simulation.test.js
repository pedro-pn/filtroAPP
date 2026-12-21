import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import express from 'express';
import OpenAI from 'openai';

process.env.OPENAI_API_KEY = '';
process.env.GOOGLE_MAPS_MODE = 'off';
const { journeyMinutes, pathCost, simulateTeam, withoutLabor } = await import('../../shared/modules/transport-simulation.js');
const { canSeeTransportRates, canSimulateTransport } = await import('../src/lib/efetivo/access.js');
const { TRANSPORT_SIMULATION, normalizeEfetivoExtraPermissions } = await import('../../shared/modules/efetivo-permissions.js');
const { resolveAccountPayload } = await import('../src/routes/resources/users.js');
const { publicUser } = await import('../src/lib/auth.js');
const maps = await import('../src/lib/efetivo/transport-simulation/google-maps.js');
const tickets = await import('../src/lib/efetivo/transport-simulation/tickets.js');
const { estimateTravel, flightTime } = await import('../src/lib/efetivo/transport-simulation/travel-times.js');
const { findTickets, listSimulationCollaborators, loadCollaboratorRates, locateTrip, simulateCosts } = await import('../src/lib/efetivo/transport-simulation/service.js');
const { costSchema, ticketSearchSchema } = await import('../src/lib/efetivo/transport-simulation/schemas.js');
const { createTransportSimulationRouter } = await import('../src/routes/resources/efetivo-transport-simulation.js');
const { ZodError } = await import('zod');

const path = (key, patch = {}) => ({ key, mode: key.split(':')[0], fare: 100, travelMinutes: 600, transferMinutes: 0, waitMinutes: 0, transferCost: 0, ...patch });
const people = [{ id: 'a', hourlyCost: 60 }, { id: 'b', hourlyCost: 30 }];

test('cada colaborador fica com a opção mais barata para ele: passagem + traslado + horas pelo valor-hora', () => {
  const bus = path('BUS:0', { fare: 250, travelMinutes: 18 * 60, transferMinutes: 30, waitMinutes: 30 }); // 19 h
  const plane = path('PLANE:0', { fare: 700, travelMinutes: 2 * 60, transferMinutes: 60, waitMinutes: 120, transferCost: 40 }); // 5 h
  const result = simulateTeam({ collaborators: people, paths: [bus, plane] });
  assert.deepEqual(result.people[0].options, [
    { key: 'BUS:0', mode: 'BUS', minutes: 1140, fare: 250, transfer: 0, labor: 1140, total: 1390 },
    { key: 'PLANE:0', mode: 'PLANE', minutes: 300, fare: 700, transfer: 40, labor: 300, total: 1040 }
  ]);
  // Quem custa mais vai de avião; para quem custa menos o ônibus ainda compensa.
  assert.deepEqual(result.people.map(person => [person.best, person.total]), [['PLANE:0', 1040], ['BUS:0', 820]]);
  assert.deepEqual(result.people[0].alternative, { key: 'BUS:0', mode: 'BUS', total: 1390, difference: 350 });
  assert.deepEqual(result.people[1].alternative, { key: 'PLANE:0', mode: 'PLANE', total: 890, difference: 70 });
  assert.equal(result.total, 1860);
  assert.deepEqual(result.choices, { 'BUS:0': 1, 'PLANE:0': 1 });
  // Sem contar as horas, todos iriam na passagem mais barata (ônibus): 1390 + 820.
  assert.deepEqual(result.baseline, { key: 'BUS:0', total: 2210 });
  assert.equal(result.savings, 350);
});

test('a melhor opção compara todas as passagens dos dois modais, não só uma de cada', () => {
  const paths = [path('BUS:0', { fare: 200, travelMinutes: 1500 }), path('BUS:1', { fare: 260, travelMinutes: 900 }), path('PLANE:0', { fare: 1500, travelMinutes: 180 })];
  const result = simulateTeam({ collaborators: people, paths });
  assert.deepEqual(result.people.map(person => person.best), ['BUS:1', 'BUS:1']);
  assert.equal(result.people[0].alternative.mode, 'PLANE');
  // Empate no total: fica a passagem mais barata.
  const tie = simulateTeam({ collaborators: [{ id: 'x', hourlyCost: 60 }], paths: [path('PLANE:0', { fare: 160, travelMinutes: 60 }), path('BUS:0', { fare: 100, travelMinutes: 120 })] });
  assert.equal(tie.people[0].best, 'BUS:0');
});

test('colaborador sem valor-hora fica sem melhor opção e deixa o total incompleto, em vez de contar como hora grátis', () => {
  const result = simulateTeam({ collaborators: [...people, { id: 'c', hourlyCost: null }], paths: [path('BUS:0'), path('PLANE:0', { fare: 900, travelMinutes: 60 })] });
  assert.equal(result.people[2].best, null);
  assert.equal(result.people[2].options[0].labor, null);
  assert.equal(result.total, null);
  assert.equal(result.savings, null);
  assert.equal(result.missingRates, 1);
  assert.equal(result.people[0].best, 'BUS:0');
});

test('opção sem passagem ou sem tempo de viagem fica de fora; sem opção, ninguém tem custo', () => {
  assert.equal(journeyMinutes(path('BUS:0', { travelMinutes: null, transferMinutes: 40 })), null);
  assert.equal(journeyMinutes(path('BUS:0', { transferMinutes: null, waitMinutes: 30 })), 630);
  const result = simulateTeam({ collaborators: people, paths: [path('BUS:0', { fare: null }), path('PLANE:0', { travelMinutes: null })] });
  assert.deepEqual(result.people.map(person => person.options.length), [0, 0]);
  assert.deepEqual([result.total, result.baseline, result.missingRates], [null, null, 0]);
  assert.equal(simulateTeam({ collaborators: [], paths: [path('BUS:0')] }).total, null);
  assert.equal(pathCost(path('BUS:0', { fare: 0 }), 60).total, 600);
});

test('sem permissão de ver o valor-hora, o custo das horas sai da resposta e o total fica', () => {
  const hidden = withoutLabor(simulateTeam({ collaborators: people, paths: [path('BUS:0')] }));
  assert.deepEqual(hidden.people[0].options[0], { key: 'BUS:0', mode: 'BUS', minutes: 600, fare: 100, transfer: 0, total: 700 });
  assert.equal(hidden.total, 1100);
});

const viewer = { accountType: 'INTERNAL', role: 'COLLABORATOR', moduleRoles: ['efetivo:viewer'] };
const grant = [TRANSPORT_SIMULATION];

test('valor-hora: só administrador e Gestor do Efetivo com acesso ao simulador', () => {
  assert.equal(canSeeTransportRates({ accountType: 'ADMIN', moduleRoles: [] }), true);
  assert.equal(canSeeTransportRates({ accountType: 'INTERNAL', moduleRoles: ['efetivo:manager'], efetivoExtraPermissions: grant }), true);
  assert.equal(canSeeTransportRates({ ...viewer, efetivoExtraPermissions: grant }), false);
  assert.equal(canSeeTransportRates({ accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer', 'acompanhamento:manager'], efetivoExtraPermissions: grant }), false);
  assert.equal(canSeeTransportRates({ accountType: 'INTERNAL', moduleRoles: ['efetivo:manager'] }), false);
});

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

test('ônibus: valem as viagens com menos baldeações e, entre elas, a do meio; ônibus urbano não conta', async () => {
  const ride = (start, end) => ({ transitDetails: { stopDetails: { departureTime: `2030-05-07T${start}:00Z`, arrivalTime: `2030-05-07T${end}:00Z` } } });
  const journey = (...steps) => ({ legs: [{ steps: [{}, ...steps] }] });
  const lines = google(() => ({ body: { routes: [
    // Duas baldeações, mais curta: fica de fora porque há linha direta.
    journey(ride('06:00', '08:00'), ride('08:30', '10:30')),
    journey(ride('07:00', '14:45')),
    // Urbano até a rodoviária antes da linha direta de 5h25: só a estrada conta.
    journey(ride('06:10', '06:30'), ride('07:00', '12:25')),
    journey(ride('09:00', '15:40'))
  ] } }));
  const from = { address: 'Rodoviária, Cidade Alfa' };
  const to = { address: 'Rodoviária, Cidade Beta' };
  assert.deepEqual(await maps.busRoute(from, to, lines.overrides), { buses: 1, minutes: 400 });
  const [{ body }] = lines.calls;
  assert.equal(body.travelMode, 'TRANSIT');
  assert.deepEqual(body.transitPreferences, { allowedTravelModes: ['BUS'] });
  // O Google recusa data a mais de 100 dias; vale um dia comum da próxima semana.
  const ahead = (Date.parse(body.departureTime) - Date.now()) / 86_400_000;
  assert.ok(ahead > 1 && ahead < 10, body.departureTime);
  assert.equal(new Date(body.departureTime).getUTCDay(), 2);
  // Mesmo trecho: do cache. O de carro, com os mesmos pontos, é outra consulta.
  await maps.busRoute(from, to, lines.overrides);
  assert.equal(lines.calls.length, 1);
  await maps.drivingRoute(from, to, lines.overrides);
  assert.equal(lines.calls.length, 2);

  // Com baldeação, a espera entre os ônibus entra no tempo.
  const change = google(() => ({ body: { routes: [journey(ride('06:00', '08:00'), ride('09:30', '12:00'))] } }));
  assert.deepEqual(await maps.busRoute(from, { address: 'Rodoviária, Cidade Gama' }, change.overrides), { buses: 2, minutes: 360 });
  const none = google(() => ({ body: {} }));
  assert.equal(await maps.busRoute(from, { address: 'Rodoviária, Cidade Delta' }, none.overrides), null);
});

test('avião: voo direto da ANAC ou a conexão mais curta com 2h de espera; aeroporto sem voo fica sem tempo', () => {
  const table = { AAA: { HUB: 60, LON: 200 }, HUB: { CCC: 70 }, LON: { CCC: 60 } };
  assert.deepEqual(flightTime('AAA', 'HUB', table), { minutes: 60, source: 'FLIGHT' });
  assert.deepEqual(flightTime('AAA', 'CCC', table), { minutes: 250, source: 'FLIGHT_CONNECTION' });
  assert.equal(flightTime('AAA', 'ZZZ', table), null);
  assert.equal(flightTime('ZZZ', 'AAA', table), null);
  // Tabela do repositório: ponte aérea perto de 1 h nos dois sentidos, e nenhuma duração absurda.
  for (const [from, to] of [['CGH', 'SDU'], ['SDU', 'CGH']]) {
    const { minutes, source } = flightTime(from, to);
    assert.equal(source, 'FLIGHT');
    assert.ok(minutes >= 50 && minutes <= 80, `${from}-${to}: ${minutes}`);
  }
});

test('tempo do trajeto: soma os trechos com a espera da troca (1h no ônibus, 2h no avião) e, sem linha de ônibus, usa o carro mais 40%', async () => {
  const stop = (city, iata = null) => ({ name: '', city, state: 'SC', iata });
  const legs = [{ departure: stop('Alfa'), arrival: stop('Polo') }, { departure: stop('Polo'), arrival: stop('Beta') }];
  const point = terminal => ({ address: terminal.city });
  const bus = async from => from.address === 'Alfa' ? { minutes: 300 } : null;
  const route = async () => ({ km: 500, minutes: 400 });
  assert.deepEqual(await estimateTravel('BUS', legs.slice(0, 1), point, { bus, route }), { estimatedMinutes: 300, estimateSource: 'BUS_LINE' });
  assert.deepEqual(await estimateTravel('BUS', legs, point, { bus, route }), { estimatedMinutes: 300 + 60 + 560, estimateSource: 'ROAD' });
  const flights = [{ departure: stop('Alfa', 'CGH'), arrival: stop('Polo', 'SDU') }, { departure: stop('Polo', 'SDU'), arrival: stop('Beta', 'CGH') }];
  assert.deepEqual(await estimateTravel('PLANE', flights, point), { estimatedMinutes: flightTime('CGH', 'SDU').minutes + 120 + flightTime('SDU', 'CGH').minutes, estimateSource: 'FLIGHT' });
  // Um trecho sem tempo deixa o trajeto sem estimativa: somar só o resto pareceria uma viagem curta.
  const none = { estimatedMinutes: null, estimateSource: null };
  assert.deepEqual(await estimateTravel('BUS', legs, point, { bus, route: async () => null }), none);
  assert.deepEqual(await estimateTravel('BUS', legs, point, { bus: async () => { throw new Error('limite'); }, route }), none);
  assert.deepEqual(await estimateTravel('PLANE', [{ departure: stop('Alfa', 'ZZZ'), arrival: stop('Beta', 'GRU') }], point, { bus, route }), none);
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

const terminal = (cidade, uf, iata = null) => ({ terminal: `Terminal de ${cidade}`, cidade, uf, iata });
const leg = (patch = {}) => ({
  saida: terminal('Cidade Alfa', 'SC'), chegada: terminal('Cidade Beta', 'rj'),
  fonteUrl: 'https://www.clickbus.com.br/onibus/alfa-beta', ...patch
});
const option = (...legs) => ({ trechos: legs.length ? legs : [leg()] });
const ticketResponse = (opcoes, patch = {}) => ({
  status: 'completed', model: 'gpt-teste', output_text: JSON.stringify({ opcoes }),
  output: [{ type: 'web_search_call', action: { type: 'search', sources: [
    { type: 'url', url: 'https://www.clickbus.com.br/busca' },
    { type: 'url', url: 'https://parceiros.clickbus.com.br/onibus/alfa-beta' },
    { type: 'url', url: 'https://passagens.example/busca' }
  ] } }],
  usage: { input_tokens: 5000, output_tokens: 400 }, ...patch
});
const query = {
  mode: 'BUS',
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

test('só cidade e UF vão para a OpenAI; nunca o endereço, a data nem o usuário em claro', async () => {
  const search = fakeSearch(ticketResponse([option()]));
  await tickets.searchTickets(query, search.options);
  const [params] = search.params;
  assert.deepEqual(JSON.parse(params.input), { origem: 'Cidade Alfa, SC', destino: 'Cidade Beta, RJ' });
  assert.doesNotMatch(JSON.stringify(params), /Particular|Usina|"u1"/);
  assert.equal(params.store, false);
  assert.equal(params.tools[0].type, 'web_search');
  assert.deepEqual(params.tools[0].filters, { allowed_domains: ['clickbus.com.br', 'queropassagem.com.br'] });
  assert.equal(params.text.format.type, 'json_schema');
  assert.equal(params.reasoning.effort, 'medium');
  assert.equal(search.usage.reserved[0].userId, 'passagens:u1');
  assert.deepEqual(search.usage.tokens, [5400]);
  // Mesmas cidades: aproveita a busca anterior.
  await tickets.searchTickets(query, search.options);
  assert.equal(search.params.length, 1);
});

test('a pesquisa não pede nem devolve preço ou duração: as páginas que ela lê só têm "a partir de", de outra data', async () => {
  const search = fakeSearch(ticketResponse([option(leg({ preco: 351, precoTipo: 'na_data', duracaoMinutos: 1080 }))]));
  const { options } = await tickets.searchTickets(query, search.options);
  assert.doesNotMatch(JSON.stringify(search.params[0].text.format.schema), /preco|duracao/i);
  for (const mode of ['BUS', 'PLANE']) assert.match(tickets.ticketInstructions(mode), /Não informe preço nem duração/);
  assert.equal(options.length, 1);
  assert.doesNotMatch(JSON.stringify(options), /351|fare|preco|1080|minutes/i);
});

test('pesquisa só nos sites onde a empresa compra: ônibus na ClickBus e na Quero Passagem, avião na Decolar', async () => {
  const search = fakeSearch(ticketResponse([]));
  await tickets.searchTickets({ ...query, mode: 'PLANE' }, search.options);
  assert.deepEqual(search.params[0].tools[0].filters, { allowed_domains: ['decolar.com'] });
  assert.match(search.params[0].instructions, /só compra em Decolar/);
  assert.match(tickets.ticketInstructions('BUS'), /só compra em ClickBus e Quero Passagem/);
  assert.doesNotMatch(tickets.ticketInstructions('PLANE') + tickets.ticketInstructions('BUS'), /Google Voos|Skyscanner|Buser|MaxMilhas/);
  assert.match(tickets.ticketInstructions('PLANE'), /livelo\.viagens\.decolar\.com/);
});

test('último recurso: sem filtro de sites, avisando que a opção é de outro site', async () => {
  const outside = { fonteUrl: 'https://passagens.example/busca' };
  const search = fakeSearch(ticketResponse([
    option(leg(outside)),
    option(leg({ chegada: terminal('Cidade Delta', 'RJ') })),
    // Um trecho fora já basta para o aviso.
    option(leg({ chegada: terminal('Cidade Polo', 'PR') }), leg({ saida: terminal('Cidade Polo', 'PR'), ...outside }))
  ]));
  const result = await tickets.searchTickets({ ...query, scope: 'OTHER_SITES' }, search.options);
  const [params] = search.params;
  assert.equal(params.tools[0].filters, undefined);
  assert.match(params.instructions, /não há trajeto entre estas cidades\. Pesquise em outros sites: Buser/);
  assert.equal(result.scope, 'OTHER_SITES');
  assert.deepEqual(result.options.map(item => item.otherSite), [true, false, true]);
  // Ainda exige página realmente consultada.
  const unseen = fakeSearch(ticketResponse([option(leg({ fonteUrl: 'https://site-nao-consultado.example/x' }))]));
  assert.equal((await tickets.searchTickets({ ...query, scope: 'OTHER_SITES', origin: { ...query.origin, city: 'Outra' } }, unseen.options)).options.length, 0);
  // Cada etapa tem o próprio cache: a primeira não aproveita o resultado da segunda.
  const first = fakeSearch(ticketResponse([]));
  assert.equal((await tickets.searchTickets(query, first.options)).scope, 'PURCHASE_SITES');
  assert.equal(first.params.length, 1);
});

test('trajeto sem página realmente consultada, sem terminal, repetido ou com link inválido é descartado', async () => {
  const search = fakeSearch(ticketResponse([
    option(leg({ fonteUrl: 'https://site-nao-consultado.example/x' })),
    // Página consultada, mas fora dos sites onde a empresa compra.
    option(leg({ fonteUrl: 'https://passagens.example/busca' })),
    option(leg({ fonteUrl: 'javascript:alert(1)' })),
    option(leg({ saida: { ...terminal('Cidade Alfa', 'SC'), terminal: '' } })),
    option(leg({ saida: terminal('Cidade Alfa', '') })),
    option(leg({ chegada: terminal('Cidade Alfa', 'SC') })),
    { trechos: [] },
    option(leg()),
    option(leg())
  ]));
  const { options } = await tickets.searchTickets(query, search.options);
  assert.equal(options.length, 1);
  assert.equal(options[0].arrival.state, 'RJ');
  assert.equal(options[0].legs[0].source.site, 'clickbus.com.br');
});

test('avião exige o código do aeroporto, que abre a busca na Decolar da Livelo', () => {
  const plane = (from, to) => option(leg({ saida: terminal('Cidade Alfa', 'SC', from), chegada: terminal('Cidade Beta', 'RJ', to), fonteUrl: 'https://www.decolar.com/voos' }));
  const { options, received } = tickets.normalizeTicketOptions({ opcoes: [plane('AAA', 'bbb'), plane('AAA', 'CCC'), plane('AAA', null), plane('AAA', '1234'), plane('AAA', 'AAA')] },
    new Set(['decolar.com']), { mode: 'PLANE' });
  assert.equal(received, 5);
  // Dois aeroportos na mesma cidade são trajetos diferentes.
  assert.deepEqual(options.map(item => [item.departure.iata, item.arrival.iata]), [['AAA', 'BBB'], ['AAA', 'CCC']]);
});

test('cidade pequena: trechos em sequência viram uma opção', () => {
  const sites = new Set(['clickbus.com.br', 'parceiros.clickbus.com.br', 'outro.example']);
  const first = leg({ chegada: terminal('Goiânia', 'GO') });
  const second = leg({ saida: terminal('GOIANIA', 'GO') });
  const { options } = tickets.normalizeTicketOptions({ opcoes: [
    option(first, second),
    // Trechos que não se encadeiam (chega em Goiânia, sai de outra cidade): descartada.
    option(first, leg()),
    // Um trecho sem fonte derruba a opção inteira.
    option(first, { ...second, fonteUrl: 'https://outro.example/x' }),
    option(leg(), leg(), leg(), leg()),
    // Subdomínio do site de compra vale; site consultado fora da lista, não.
    option(leg({ fonteUrl: 'https://parceiros.clickbus.com.br/onibus/alfa-beta' })),
    option(leg({ chegada: terminal('Cidade Gama', 'RJ'), fonteUrl: 'https://outro.example/x' }))
  ] }, sites, { mode: 'BUS' });
  assert.equal(options.length, 2);
  assert.equal(options[1].legs[0].source.site, 'parceiros.clickbus.com.br');
  assert.deepEqual(
    { from: options[0].departure.city, to: options[0].arrival.city, legs: options[0].legs.length },
    { from: 'Cidade Alfa', to: 'Cidade Beta', legs: 2 }
  );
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

test('traslado soma as duas pontas; sem rota em uma delas fica para preencher à mão; o tempo de viagem vem junto', async () => {
  const locate = async ({ address }) => ({ address, city: address, state: 'SC', placeId: address });
  const trip = (departure, arrival) => ({ departure, arrival, legs: [{ departure, arrival }] });
  const alfa = { name: 'T1', city: 'Alfa', state: 'SC', iata: 'CGH' };
  const search = async () => ({ searchedAt: 'agora', options: [
    trip(alfa, { name: 'T2', city: 'Beta', state: 'RJ', iata: 'SDU' }),
    trip(alfa, { name: 'Ilha', city: 'Gama', state: 'RJ', iata: 'ZZZ' })
  ] });
  const route = async (from, to) => {
    if (from.address.startsWith('Ilha')) throw new Error('sem rota');
    return { km: 10, minutes: to.address.startsWith('T1') ? 25 : 170 };
  };
  const result = await findTickets({ mode: 'PLANE', origin: { address: 'Alfa' }, destination: { address: 'Beta' } }, { userId: 'u1', locate, route, search });
  assert.deepEqual(result.options.map(item => item.transferMinutes), [195, null]);
  assert.deepEqual(result.options.map(item => item.estimateSource), ['FLIGHT', null]);
  assert.ok(result.options[0].estimatedMinutes > 0);
  // No ônibus, o Google procura pelo nome da rodoviária.
  const asked = [];
  const byBus = await findTickets({ mode: 'BUS', origin: { address: 'Alfa' }, destination: { address: 'Beta' } },
    { userId: 'u1', locate, route, search, bus: async (from, to) => { asked.push([from.address, to.address]); return { minutes: 480, buses: 1 }; } });
  assert.deepEqual(asked[0], ['T1, Alfa, SC, Brasil', 'T2, Beta, RJ, Brasil']);
  assert.deepEqual(byBus.options.map(item => [item.estimatedMinutes, item.estimateSource]), [[480, 'BUS_LINE'], [480, 'BUS_LINE']]);
  assert.equal(result.scope, 'PURCHASE_SITES');
  let query;
  const other = await findTickets({ mode: 'PLANE', scope: 'OTHER_SITES', origin: { address: 'Alfa' }, destination: { address: 'Beta' } },
    { userId: 'u1', locate, route, search: async value => { query = value; return search(); } });
  assert.equal(query.scope, 'OTHER_SITES');
  assert.equal(other.scope, 'OTHER_SITES');
  await assert.rejects(findTickets({ mode: 'BUS', origin: { address: 'x' }, destination: { address: 'y' } },
    { locate: async () => ({ address: 'Mar', city: null, state: null }), search }), { status: 422, code: 'CITY_NOT_FOUND' });
  // A falha da estrada não impede localizar os endereços.
  assert.equal((await locateTrip({ origin: { address: 'Alfa' }, destination: { address: 'Beta' } }, { locate, route: async () => { throw new Error('x'); } })).road, null);
});

test('colaboradores vêm com o valor-hora do cenário viagem; cargo sem parâmetros vem sem valor', async () => {
  const roles = { r1: { id: 'r1', name: 'Operador' }, r2: { id: 'r2', name: 'Cargo novo' } };
  const person = (id, role) => ({ id, name: `Pessoa ${id}`, jobRole: role, jobRoleHistory: [{ jobRoleId: role.id, effectiveDate: new Date('2020-01-01'), jobRole: role }] });
  let where;
  const result = await loadCollaboratorRates({ date: '2030-05-10' }, {
    database: { collaborator: { findMany: async args => { where = args.where; return [person('1', roles.r1), person('2', roles.r2)]; } } },
    loadRoleParams: async () => ({ paramsFor: role => role === 'Operador' ? { salarioBase: 3000, transferenciaPct: 0.25, cargaHoraria: 220 } : null }),
    loadAnnualCosts: async () => ({})
  });
  assert.equal(where.isActive, true);
  assert.equal(result[0].role, 'Operador');
  assert.ok(result[0].hourlyCost > 3000 / 220);
  assert.deepEqual(result[1], { id: '2', name: 'Pessoa 2', role: 'Cargo novo', hourlyCost: null });

  // Lista da tela: o valor-hora só para quem pode vê-lo.
  const loadRates = async () => [{ id: '1', name: 'Pessoa 1', role: 'Operador', hourlyCost: 25.5 }, { id: '2', name: 'Pessoa 2', role: null, hourlyCost: null }];
  assert.deepEqual(await listSimulationCollaborators({ date: '2030-05-10' }, { canSeeRates: false, loadRates }), [
    { id: '1', name: 'Pessoa 1', role: 'Operador', hasRate: true },
    { id: '2', name: 'Pessoa 2', role: null, hasRate: false }
  ]);
  assert.equal((await listSimulationCollaborators({ date: '2030-05-10' }, { canSeeRates: true, loadRates }))[0].hourlyCost, 25.5);
});

test('custos: calcula no servidor só com quem está na lista e tira o custo das horas de quem não vê o valor-hora', async () => {
  let asked;
  const loadRates = async ({ ids }) => { asked = ids; return [{ id: 'b', hourlyCost: 30 }, { id: 'a', hourlyCost: 60 }]; };
  const input = { date: '2030-05-10', collaboratorIds: ['a', 'saiu', 'b'], paths: [path('BUS:0')] };
  const hidden = await simulateCosts(input, { canSeeRates: false, loadRates });
  assert.deepEqual(asked, ['a', 'saiu', 'b']);
  assert.deepEqual(hidden.people.map(person => [person.id, person.total]), [['a', 700], ['b', 400]]);
  assert.equal('labor' in hidden.people[0].options[0], false);
  assert.equal(hidden.showRates, false);
  const shown = await simulateCosts(input, { canSeeRates: true, loadRates });
  assert.equal(shown.people[0].options[0].labor, 600);
  assert.equal(JSON.stringify(hidden).includes('hourlyCost'), false);
});

test('custos: opção com modal trocado, repetida ou valores fora do limite são recusados', () => {
  const base = { date: '2030-05-10', collaboratorIds: ['a'], paths: [path('BUS:0')] };
  assert.equal(costSchema.safeParse(base).success, true);
  assert.equal(costSchema.safeParse({ ...base, paths: [path('BUS:0', { mode: 'PLANE' })] }).success, false);
  assert.equal(costSchema.safeParse({ ...base, paths: [path('BUS:0'), path('BUS:0')] }).success, false);
  assert.equal(costSchema.safeParse({ ...base, paths: [path('BUS:0', { fare: -1 })] }).success, false);
  assert.equal(costSchema.safeParse({ ...base, paths: [path('BUS:0', { travelMinutes: 0 })] }).success, false);
  assert.equal(costSchema.safeParse({ ...base, collaboratorIds: ['a', 'a'] }).success, false);
  assert.equal(costSchema.safeParse({ ...base, paths: [] }).success, false);
});

test('a busca começa nos sites de compra, e só aceita as duas etapas conhecidas', () => {
  const base = { mode: 'BUS', origin: { address: 'Cidade Alfa' }, destination: { address: 'Cidade Beta' } };
  assert.equal(ticketSearchSchema.parse(base).scope, 'PURCHASE_SITES');
  assert.equal(ticketSearchSchema.safeParse({ ...base, scope: 'QUALQUER' }).success, false);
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
  const seen = [];
  const spy = { collaborators: async (_input, options) => { seen.push(['colaboradores', options.canSeeRates]); return []; }, costs: async (_input, options) => { seen.push(['custos', options.canSeeRates]); return {}; } };
  const costBody = { date: '2030-05-10', collaboratorIds: ['a'], paths: [path('BUS:0')] };
  await withApi({ id: 'u3', accountType: 'INTERNAL', moduleRoles: ['efetivo:viewer'], efetivoExtraPermissions: grant }, spy, async call => {
    assert.equal((await call('GET', '/colaboradores?date=2030-05-10')).status, 200);
    assert.equal((await call('POST', '/custos', costBody)).status, 200);
    assert.equal((await call('POST', '/custos', { ...costBody, paths: [] })).status, 400);
  });
  await withApi({ id: 'u4', accountType: 'INTERNAL', moduleRoles: ['efetivo:manager'], efetivoExtraPermissions: grant }, spy, async call => {
    assert.equal((await call('GET', '/colaboradores?date=2030-05-10')).status, 200);
    assert.equal((await call('POST', '/custos', costBody)).status, 200);
  });
  // Visualizador não recebe o valor-hora; o gestor recebe.
  assert.deepEqual(seen, [['colaboradores', false], ['custos', false], ['colaboradores', true], ['custos', true]]);

  const dependencies = {
    collaborators: async ({ date }, { canSeeRates }) => [{ id: 'c1', date, canSeeRates }],
    locate: async () => { throw new maps.TransportSimulationError(422, 'ADDRESS_NOT_FOUND', 'Endereço não encontrado.'); }
  };
  await withApi({ id: 'u1', accountType: 'ADMIN', moduleRoles: [] }, dependencies, async call => {
    assert.deepEqual((await call('GET', '/colaboradores?date=2030-05-10')).body, [{ id: 'c1', date: '2030-05-10', canSeeRates: true }]);
    assert.equal((await call('GET', '/colaboradores')).status, 400);
    assert.deepEqual((await call('GET', '/config')).body, { maps: false, tickets: false });
    const missing = await call('POST', '/trajeto', { origin: { address: 'Cidade Alfa' }, destination: { address: 'Cidade Beta' } });
    assert.equal(missing.status, 422);
    assert.deepEqual(missing.body, { error: 'Endereço não encontrado.', code: 'ADDRESS_NOT_FOUND' });
  });
});
