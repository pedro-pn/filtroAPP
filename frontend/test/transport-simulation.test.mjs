import assert from 'node:assert/strict';
import test from 'node:test';

import { dataUpdatesForRequest } from '../src/api/dataUpdates.ts';
import { draftFields, emptyDraft, fieldsToTrip, formatDuration, invalidFields, parseDuration, parseMoney } from '../src/utils/transportSimulation.ts';

// Simulador de transporte (feature 044). Dados fictícios.

test('duração aceita os formatos que as pessoas digitam', () => {
  for (const [text, minutes] of [['18h30', 1110], ['18:30', 1110], [' 18 h 30 min ', 1110], ['18h', 1080], ['18', 1080], ['45min', 45], ['0h30', 30], ['0', 0]]) {
    assert.equal(parseDuration(text), minutes, text);
  }
  for (const text of ['', 'abc', '2h75', '-3h', '1,5']) assert.equal(parseDuration(text), null, text);
  assert.equal(formatDuration(1110), '18h30');
  assert.equal(formatDuration(5), '0h05');
  assert.equal(formatDuration(null), '');
});

test('valor em reais com vírgula, ponto de milhar ou ponto decimal', () => {
  for (const [text, value] of [['289,90', 289.9], ['1.234,56', 1234.56], ['1.234', 1234], ['1234.56', 1234.56], ['R$ 250', 250], ['0', 0]]) {
    assert.equal(parseMoney(text), value, text);
  }
  for (const text of ['', 'abc', '-10', '1,234', '10,5,5']) assert.equal(parseMoney(text), null, text);
});

test('campo digitado vale sobre a opção; apagado fica vazio e inválido é apontado', () => {
  const option = { fare: 1289.9, travelMinutes: 130, transferMinutes: null };
  const draft = emptyDraft(120);
  assert.deepEqual(draftFields(draft, option), { fare: '1.289,90', travel: '2h10', transfer: '', wait: '2h00', transferCost: '' });
  assert.deepEqual(fieldsToTrip(draftFields(draft, option)), { fare: 1289.9, travelMinutes: 130, transferMinutes: null, waitMinutes: 120, transferCost: null });
  const edited = draftFields({ ...draft, fare: '', travel: 'logo' }, option);
  assert.equal(edited.fare, '');
  assert.deepEqual([...invalidFields(edited)], ['travel']);
});

test('buscar endereço ou passagem não recarrega as outras telas', () => {
  for (const path of ['enderecos', 'trajeto', 'passagens']) assert.deepEqual(dataUpdatesForRequest('post', `/efetivo/simulador-transporte/${path}`), []);
  assert.notEqual(dataUpdatesForRequest('post', '/efetivo/outra-gravacao').length, 0);
});
