import assert from 'node:assert/strict';
import test from 'node:test';

import { locateAddresses } from '../src/lib/projects/commercialapp-client.js';

/*
 * Cliente da rota de localização do Precifica (feature 043). Endereços e coordenadas
 * fictícios; nenhuma chamada sai do processo.
 */

const CONNECTION = { apiUrl: 'http://localhost:4100/', token: 'token-ficticio', production: false };

function location(extra = {}) {
  return {
    latitude: -23.5, longitude: -46.6, placeId: 'place-ficticio', enderecoEncontrado: 'Endereço encontrado fictício',
    confianca: 'exata', locationType: 'ROOFTOP', motivo: '', ...extra
  };
}

function transportReturning(body, { status = 200, headers = {} } = {}) {
  const calls = [];
  const transport = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json', ...headers }
    });
  };
  return { calls, transport };
}

test('envia os endereços com o token de serviço e traduz a resposta', async () => {
  const { calls, transport } = transportReturning({
    sede: location({ enderecoEncontrado: 'Sede fictícia' }),
    itens: [{ id: 'd1', ...location() }, { id: 'd2', ...location({ latitude: null, longitude: null, confianca: 'nenhuma', locationType: null, motivo: 'Limite diário' }) }]
  });
  const result = await locateAddresses([{ id: 'd1', endereco: 'Rua A' }, { id: 'd2', endereco: 'Rua B' }], { ...CONNECTION, transport });
  assert.equal(calls[0].url, 'http://localhost:4100/api/integrations/filtroapp/localizacoes');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token-ficticio');
  assert.equal(calls[0].init.redirect, 'error');
  assert.ok(calls[0].init.signal);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    itens: [{ id: 'd1', endereco: 'Rua A' }, { id: 'd2', endereco: 'Rua B' }], incluirSede: true
  });
  assert.deepEqual(result.items[0], {
    id: 'd1', latitude: -23.5, longitude: -46.6, placeId: 'place-ficticio', foundAddress: 'Endereço encontrado fictício',
    confidence: 'exata', locationType: 'ROOFTOP', reason: ''
  });
  assert.equal(result.items[1].latitude, null);
  assert.equal(result.items[1].reason, 'Limite diário');
  assert.equal(result.sede.foundAddress, 'Sede fictícia');
});

test('pode pedir sem a Sede', async () => {
  const { calls, transport } = transportReturning({ sede: null, itens: [] });
  const result = await locateAddresses([], { ...CONNECTION, transport, includeSede: false });
  assert.equal(JSON.parse(calls[0].init.body).incluirSede, false);
  assert.equal(result.sede, null);
});

test('sem URL ou token falha antes de chamar', async () => {
  let called = false;
  const transport = async () => { called = true; };
  await assert.rejects(locateAddresses([], { apiUrl: '', token: 'x', transport }), { code: 'COMERCIALAPP_NOT_CONFIGURED' });
  await assert.rejects(locateAddresses([], { apiUrl: 'http://localhost:4100/', token: '', transport }), { code: 'COMERCIALAPP_NOT_CONFIGURED' });
  assert.equal(called, false);
});

test('erro HTTP, resposta grande demais, contrato inválido e falha de rede viram códigos próprios', async () => {
  await assert.rejects(
    locateAddresses([], { ...CONNECTION, transport: transportReturning({ error: 'x' }, { status: 503 }).transport }),
    { code: 'COMERCIALAPP_HTTP_503' }
  );
  await assert.rejects(
    locateAddresses([], { ...CONNECTION, transport: transportReturning({ sede: null, itens: [] }, { headers: { 'content-length': String(300 * 1024) } }).transport }),
    { code: 'COMERCIALAPP_RESPONSE_TOO_LARGE' }
  );
  await assert.rejects(
    locateAddresses([], { ...CONNECTION, transport: transportReturning({ itens: 'não é lista' }).transport }),
    { code: 'COMERCIALAPP_CONTRACT_INVALID' }
  );
  const timeout = async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); };
  await assert.rejects(locateAddresses([], { ...CONNECTION, transport: timeout }), { code: 'COMERCIALAPP_UNAVAILABLE' });
});
