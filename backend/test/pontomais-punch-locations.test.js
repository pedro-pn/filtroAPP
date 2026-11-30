import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildPunchLocations,
  extractCity,
  normalizePunchLocation,
  punchLocationCutoff,
  punchRetentionStart,
  punchSourceOf
} from '../src/lib/pontomais/punch-locations.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/pontomais-time-cards-location.json', import.meta.url), 'utf8'));
const [appCard, offlineCard, whatsappCard, adjustmentCard, noFixCard, plusCodeCard] = FIXTURE.timeCards;

test('origem vem de software_method', () => {
  assert.equal(punchSourceOf('Registro de ponto pelo aplicativo MiniApp'), 'APP');
  assert.equal(punchSourceOf('Registro de ponto offline pelo aplicativo MiniApp'), 'APP_OFFLINE');
  assert.equal(punchSourceOf('Registro de ponto pelo WhatsApp'), 'WHATSAPP');
  assert.equal(punchSourceOf('Inserido por ajuste de ponto'), 'ADJUSTMENT');
  assert.equal(punchSourceOf('Relógio de ponto'), 'OTHER');
  assert.equal(punchSourceOf(null), 'OTHER');
});

test('batida pelo app guarda coordenadas, precisão, tipo, hora e cidade', () => {
  const punch = normalizePunchLocation(appCard, 0);
  assert.equal(punch.workDate, '2026-11-26');
  assert.equal(punch.sequence, 0);
  assert.equal(punch.punchTime, '07:02');
  assert.equal(punch.punchType, '1ª Entrada');
  assert.equal(punch.source, 'APP');
  assert.equal(punch.sourceLabel, 'Registro de ponto pelo aplicativo MiniApp');
  assert.equal(punch.latitude, -23.55052);
  assert.equal(punch.longitude, -46.63331);
  assert.equal(punch.originalLatitude, -23.55052);
  assert.equal(punch.accuracyM, 18.5);
  assert.equal(punch.noFix, false);
  assert.equal(punch.city, 'São Paulo - SP');
  assert.equal(punch.detectedAddress, appCard.original_address);
  assert.equal(punch.declaredAddress, null);
});

test('precisão 0 ou ausente vira nula; WhatsApp guarda as duas coordenadas', () => {
  const offline = normalizePunchLocation(offlineCard, 1);
  assert.equal(offline.source, 'APP_OFFLINE');
  assert.equal(offline.accuracyM, null);
  assert.equal(offline.city, 'Curitiba - PR');

  const whatsapp = normalizePunchLocation(whatsappCard, 2);
  assert.equal(whatsapp.source, 'WHATSAPP');
  assert.equal(whatsapp.accuracyM, null);
  assert.equal(whatsapp.latitude, -22.9056);
  assert.equal(whatsapp.originalLatitude, -22.90565);
  assert.equal(whatsapp.city, 'Campinas - SP');
});

test('ajuste de ponto não tem localização', () => {
  const punch = normalizePunchLocation(adjustmentCard, 3);
  assert.equal(punch.source, 'ADJUSTMENT');
  assert.equal(punch.latitude, null);
  assert.equal(punch.longitude, null);
  assert.equal(punch.noFix, false);
  assert.equal(punch.city, null);
});

test('0.0,0.0 vira sem GPS e o endereço digitado fica separado', () => {
  const punch = normalizePunchLocation(noFixCard, 0);
  assert.equal(punch.noFix, true);
  assert.equal(punch.latitude, null);
  assert.equal(punch.originalLatitude, null);
  assert.equal(punch.accuracyM, null);
  assert.equal(punch.detectedAddress, null);
  assert.equal(punch.declaredAddress, 'RUA INVENTADA, 10 - BAIRRO FICTICIO, Cidade Exemplo - SC');
  assert.equal(punch.city, null);
});

test('Plus Code sem localidade não tem cidade, mas mantém coordenada e precisão', () => {
  const punch = normalizePunchLocation(plusCodeCard, 1);
  assert.equal(punch.city, null);
  assert.equal(punch.latitude, -26);
  assert.equal(punch.accuracyM, 2400);
});

test('extrai "Cidade - UF" de endereço completo, Plus Code com localidade e estado por extenso', () => {
  assert.equal(extractCity('R. Exemplo, 100 - Centro, Itajaí - SC, 88300-000, Brazil'), 'Itajaí - SC');
  assert.equal(extractCity('QH57+WG Murici - Igarité, Barra - BA, Brazil'), 'Barra - BA');
  assert.equal(extractCity('3VR5+PG Niterói, State of Rio de Janeiro, Brazil'), 'Niterói - RJ');
  assert.equal(extractCity('8Q2W+2Q Curitiba, State of Paraná, Brazil'), 'Curitiba - PR');
  assert.equal(extractCity('Rua Inventada, 1 - Bairro, Cidade Exemplo - MG'), 'Cidade Exemplo - MG');
  assert.equal(extractCity('585MGFMC+JM'), null);
  assert.equal(extractCity(''), null);
  assert.equal(extractCity(null), null);
});

test('linha sem data ou hora válidas é descartada', () => {
  assert.equal(normalizePunchLocation({ ...appCard, date: 'sem data' }, 0), null);
  assert.equal(normalizePunchLocation({ ...appCard, time: '' }, 0), null);
});

test('monta as batidas por colaborador externo, com sequência por dia e vínculo resolvido', () => {
  const { punches, skipped } = buildPunchLocations({
    timeCards: FIXTURE.timeCards,
    employees: FIXTURE.employees,
    collaborators: FIXTURE.collaborators,
    externalLinks: FIXTURE.externalLinks
  });
  assert.equal(skipped, 0);
  assert.equal(punches.length, 6);
  const first = punches.filter(item => item.externalEmployeeId === '9101');
  assert.deepEqual(first.map(item => item.sequence), [0, 1, 2, 3]);
  assert.ok(first.every(item => item.collaboratorId === 'collab-ficticio-1'));
  const second = punches.filter(item => item.externalEmployeeId === '9102');
  assert.deepEqual(second.map(item => item.sequence), [0, 1]);
  assert.ok(second.every(item => item.collaboratorId === null));
});

test('vínculo persistido tem prioridade e linha sem colaborador externo conhecido é ignorada', () => {
  const { punches, skipped } = buildPunchLocations({
    timeCards: [...FIXTURE.timeCards, { ...appCard, registration_number: '7777', employee_name: 'Desconhecido Ficticio' }],
    employees: FIXTURE.employees,
    collaborators: [...FIXTURE.collaborators, { id: 'collab-ficticio-2', name: 'Outro Nome', registrationNumber: '5555' }],
    externalLinks: [{ externalEmployeeId: '9102', collaboratorId: 'collab-ficticio-2' }]
  });
  assert.equal(skipped, 1);
  assert.ok(punches.filter(item => item.externalEmployeeId === '9102').every(item => item.collaboratorId === 'collab-ficticio-2'));
});

test('corte de gravação é o maior entre o início da coleta e o início da retenção (90 dias contando hoje, data de São Paulo)', () => {
  assert.equal(punchLocationCutoff(new Date('2026-11-30T12:00:00.000Z')), '2026-11-25');
  assert.equal(punchRetentionStart(new Date('2027-03-10T12:00:00.000Z')), '2026-12-11');
  assert.equal(punchLocationCutoff(new Date('2027-03-10T12:00:00.000Z')), '2026-12-11');
  // 01h UTC ainda é o dia anterior em São Paulo.
  assert.equal(punchLocationCutoff(new Date('2027-03-11T01:00:00.000Z')), '2026-12-11');
});
