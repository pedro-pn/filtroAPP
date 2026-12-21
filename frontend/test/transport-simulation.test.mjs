import assert from 'node:assert/strict';
import test from 'node:test';

import { dataUpdatesForRequest } from '../src/api/dataUpdates.ts';
import { draftFields, emptyDraft, fieldsToPath, formatDuration, invalidFields, missingText, modePaths, parseDuration, parseMoney, purchaseLinks, routeLabel } from '../src/utils/transportSimulation.ts';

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

test('os tempos vêm estimados e podem ser trocados; a passagem só vem do que a pessoa digitou', () => {
  const option = { estimatedMinutes: 130, transferMinutes: 45 };
  const draft = emptyDraft(120);
  assert.deepEqual(draftFields(draft, option), { fare: '', travel: '2h10', transfer: '0h45', transferCost: '', wait: '2h00' });
  assert.equal(draftFields(draft, { estimatedMinutes: null, transferMinutes: null }).travel, '');
  const edited = draftFields({ ...draft, edits: { 0: { fare: '1.289,90', travel: '3h40', transfer: '' } } }, option);
  assert.deepEqual(fieldsToPath('PLANE:0', 'PLANE', edited), { key: 'PLANE:0', mode: 'PLANE', fare: 1289.9, travelMinutes: 220, transferMinutes: null, waitMinutes: 120, transferCost: null });
  assert.deepEqual([...invalidFields({ ...edited, travel: 'logo' })], ['travel']);
  assert.equal(missingText(edited), null);
  assert.equal(missingText(draftFields(draft, option)), 'Falta preço');
  assert.equal(missingText({ ...edited, travel: ' ' }), 'Falta tempo');
  assert.equal(missingText(draftFields(draft, undefined)), 'Falta preço e tempo');
});

test('só entra na conta a opção com preço e tempo, cada uma com os próprios valores; sem opção vale a digitada à mão', () => {
  const options = [{ estimatedMinutes: 1110, transferMinutes: 30 }, { estimatedMinutes: 1560, transferMinutes: null }, { estimatedMinutes: 600, transferMinutes: 0 }];
  assert.deepEqual(modePaths('BUS', options, emptyDraft(30)), []);
  const draft = { choice: 1, wait: '0h30', edits: { 0: { fare: '289,90' }, 1: { fare: '200', travel: '26h', transferCost: '40' }, 2: { fare: '300', travel: 'x' } } };
  assert.deepEqual(modePaths('BUS', options, draft), [
    { key: 'BUS:0', mode: 'BUS', fare: 289.9, travelMinutes: 1110, transferMinutes: 30, waitMinutes: 30, transferCost: 0 },
    { key: 'BUS:1', mode: 'BUS', fare: 200, travelMinutes: 1560, transferMinutes: 0, waitMinutes: 30, transferCost: 40 }
  ]);
  assert.deepEqual(modePaths('PLANE', [], emptyDraft(120)), []);
  assert.deepEqual(modePaths('PLANE', [], { ...emptyDraft(120), edits: { 0: { fare: '700', travel: '2h' } } }).map(path => [path.key, path.fare, path.travelMinutes]), [['PLANE:0', 700, 120]]);
});

test('o link abre a busca do site de compra na data da viagem e, no avião, com os passageiros', () => {
  const terminal = (city, state, iata = null) => ({ name: '', city, state, iata });
  const plane = { departure: terminal('Navegantes', 'SC', 'NVT'), arrival: terminal('Rio de Janeiro', 'RJ', 'GIG') };
  const livelo = passengers => [{ site: 'Livelo', url: `https://livelo.viagens.decolar.com/shop/flights/results/oneway/NVT/GIG/2030-05-10/${passengers}/0/0` }];
  assert.deepEqual(purchaseLinks('PLANE', plane, '2030-05-10', 3), livelo(3));
  // Equipe ainda não escolhida: 1 passageiro. Acima de 8 a Livelo recusa a busca.
  assert.deepEqual(purchaseLinks('PLANE', plane, '2030-05-10', 0), livelo(1));
  assert.deepEqual(purchaseLinks('PLANE', plane, '2030-05-10', 12), livelo(8));
  assert.equal(routeLabel(plane), 'Navegantes (NVT) → Rio de Janeiro (GIG)');
  assert.deepEqual(purchaseLinks('BUS', { departure: terminal('São Paulo', 'SP'), arrival: terminal('Goiânia', 'GO') }, '2030-05-10', 3), [
    { site: 'ClickBus', url: 'https://www.clickbus.com.br/onibus/sao-paulo-sp-todos/goiania-go?departureDate=2030-05-10' },
    { site: 'Quero Passagem', url: 'https://queropassagem.com.br/onibus/sao-paulo-sp-para-goiania-go?ida=10-05-2030' }
  ]);
});

test('buscar endereço ou passagem não recarrega as outras telas', () => {
  for (const path of ['enderecos', 'trajeto', 'passagens', 'custos']) assert.deepEqual(dataUpdatesForRequest('post', `/efetivo/simulador-transporte/${path}`), []);
  assert.notEqual(dataUpdatesForRequest('post', '/efetivo/outra-gravacao').length, 0);
});
