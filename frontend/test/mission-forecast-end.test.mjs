import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createServer } from 'vite';

const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname, server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
const { forecastEndConflictMessage, minimumForecastEnd } = await server.ssrLoadModule('/src/utils/missionForecastEnd.ts');
const { unavailableReasonText } = await server.ssrLoadModule('/src/utils/collaboratorAvailability.ts');
await server.close();

const read = file => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

// Caso real com dados fictícios: obra em campo, término previsto 06/10, colaborador admitido em 20/10.
const conflict = { collaboratorName: 'Pessoa Exemplo', admissionDate: '2026-10-20', entryDate: '2026-12-01', requiredDate: '2026-12-01', forecastEnd: '2026-10-06' };

test('explica que o colaborador foi contratado depois do término previsto', () => {
  assert.equal(forecastEndConflictMessage(conflict), 'Pessoa Exemplo foi contratado em 20/10/2026, depois do término previsto do projeto (06/10/2026).');
  assert.equal(
    forecastEndConflictMessage({ ...conflict, admissionDate: '2025-01-10' }),
    'A entrada de Pessoa Exemplo em 01/12/2026 é posterior ao término previsto do projeto (06/10/2026).'
  );
});

test('a nova previsão precisa cobrir a alocação e ficar depois do término atual', () => {
  assert.equal(minimumForecastEnd(conflict), '2026-12-01');
  assert.equal(minimumForecastEnd({ requiredDate: '2026-10-06', forecastEnd: '2026-10-06' }), '2026-10-07');
});

test('quem fica fora do quadro aparece com o motivo', () => {
  const period = { startDate: '2026-10-06', endDate: '2026-10-06' };
  const person = { id: 'p', name: 'Pessoa Exemplo', admissionDate: '2026-10-20', terminationDate: null, rhStatus: 'ACTIVE', isActive: true };
  assert.equal(
    unavailableReasonText({ collaborator: person, reason: 'OUTSIDE_EMPLOYMENT', absence: null }, period),
    'Admitido em 20/10/2026, depois da data de entrada (06/10/2026)'
  );
  assert.equal(
    unavailableReasonText({ collaborator: { ...person, admissionDate: '2025-01-10', terminationDate: '2026-09-30' }, reason: 'OUTSIDE_EMPLOYMENT', absence: null }, period),
    'Desligado em 30/09/2026'
  );
  assert.equal(
    unavailableReasonText({ collaborator: person, reason: 'ABSENCE', absence: { type: 'FOLGA', startDate: '2026-10-01', endDate: '2026-10-08' } }, period),
    'Folga de 01/10/2026 a 08/10/2026'
  );
});

test('modal de equipe não prende a entrada à previsão vencida e pede a nova previsão ao alocar', () => {
  const modal = read('pages/efetivo/components/MissionAllocationModal.tsx');
  assert.match(modal, /max=\{canExtendForecast \? undefined : bounds\.demobilizationDate\}/);
  assert.match(modal, /if \(!exceedsForecast\) \{\s*add\.mutate\(payload\);/);
  assert.match(modal, /extendPlanningMissionForecastEnd\(mission!\.id, mission!\.version, executionEndDate\)/);
  assert.match(modal, /<MissionForecastEndDialog/);
  const dialog = read('pages/efetivo/components/MissionForecastEndDialog.tsx');
  assert.match(dialog, /title="Atualizar previsão de término"/);
  assert.match(dialog, /Atualizar e alocar/);
  const selector = read('pages/efetivo/components/MissionTeamSelector.tsx');
  assert.match(selector, /Ver quem e por quê/);
});
