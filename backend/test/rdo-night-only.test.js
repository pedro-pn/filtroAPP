import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isNightOnlyRdo,
  normalizeNightOnlySpecialConditions,
  rdoMainShiftLabels
} from '../../shared/modules/rdo-night-only.js';
import { calculateReportOvertime } from '../src/lib/overtime.js';
import { buildDdsDocxFields, buildDocxData, hasEnabledDds } from '../src/lib/report-docx.js';
import { buildReportCollaboratorRows, resolveCollaboratorsByShift } from '../src/lib/report-collaborators.js';
import { buildDailyReport } from '../src/routes/resources/statistics.js';

// RDO só com turno noturno: os campos principais (chegada, saída, intervalo, equipe e dds.diurno) são da noite.
const project = { workdayHours: '09:00', weekendWorkdayHours: '08:00', includesSaturday: false, includesSunday: false };
const nightOnlyPayload = {
  reportDate: '2026-12-08', // terça-feira
  arrivalTime: '19:00',
  departureTime: '07:00',
  lunchBreak: '01:00:00',
  specialConditions: {
    somenteNoturno: true,
    // Bloco extra de turno noturno esquecido ligado: não pode somar horas.
    noturno: true,
    noturnoDetails: { enabled: true, inicio: '08:00', termino: '12:00', intervalo: '00:00:00', collaboratorIds: ['c9'] }
  }
};

test('marcação somente noturno é lida só quando vale true', () => {
  assert.equal(isNightOnlyRdo({ somenteNoturno: true }), true);
  assert.equal(isNightOnlyRdo({ somenteNoturno: 'true' }), false);
  assert.equal(isNightOnlyRdo({}), false);
  assert.equal(isNightOnlyRdo(null), false);
  assert.equal(rdoMainShiftLabels(true).breakLabel, 'Intervalo de janta');
  assert.equal(rdoMainShiftLabels({}).team, 'Equipe diurna');
});

test('gravação com somente noturno desliga o turno noturno extra e o DDS noturno', () => {
  const normalized = normalizeNightOnlySpecialConditions({
    ...nightOnlyPayload.specialConditions,
    dds: { diurno: { enabled: true }, noturno: { enabled: true, inicio: '19:00' } }
  });
  assert.equal(normalized.somenteNoturno, true);
  assert.equal(normalized.noturno, false);
  assert.equal(normalized.noturnoDetails.enabled, false);
  assert.deepEqual(normalized.noturnoDetails.collaboratorIds, []);
  assert.equal(normalized.dds.noturno.enabled, false);
  assert.equal(normalized.dds.diurno.enabled, true);
});

test('gravação sem somente noturno não deixa a chave solta nem mexe no turno noturno', () => {
  const special = { noturno: true, noturnoDetails: { enabled: true, collaboratorIds: ['c1'] } };
  assert.equal(normalizeNightOnlySpecialConditions(special), special);
  assert.deepEqual(normalizeNightOnlySpecialConditions({ ...special, somenteNoturno: false }), special);
});

test('horas do RDO somente noturno entram no turno noturno e ignoram o turno extra', () => {
  const result = calculateReportOvertime(project, nightOnlyPayload);
  assert.equal(result.daytimeWorkedMinutes, 0);
  assert.equal(result.daytimeOvertimeMinutes, 0);
  assert.equal(result.nighttimeWorkedMinutes, 660);
  assert.equal(result.nighttimeOvertimeMinutes, 120);
  assert.equal(result.totalOvertimeMinutes, 120);
});

test('RDO com turno diurno continua igual', () => {
  const result = calculateReportOvertime(project, { ...nightOnlyPayload, arrivalTime: '07:00', departureTime: '17:00', specialConditions: {} });
  assert.equal(result.daytimeWorkedMinutes, 540);
  assert.equal(result.nighttimeWorkedMinutes, 0);
});

test('DOCX do RDO somente noturno preenche as colunas do turno noturno e deixa as do dia vazias', () => {
  const data = buildDocxData({
    reportType: 'RDO',
    sequenceNumber: 7,
    reportDate: '2026-12-08',
    arrivalTime: '19:00',
    departureTime: '07:00',
    lunchBreak: '01:00:00',
    daytimeCount: 3,
    daytimeOvertimeMinutes: 0,
    nighttimeOvertimeMinutes: 120,
    project: { code: '9001', name: 'Projeto', clientName: 'Cliente', clientCnpj: '', location: 'Local', contractCode: '', operator: {} },
    services: [],
    collaborators: [],
    specialConditions: normalizeNightOnlySpecialConditions({
      ...nightOnlyPayload.specialConditions,
      dds: { diurno: { enabled: true, inicio: '19:00', termino: '19:15', temas: [{ id: 't1', name: 'Fadiga' }] } }
    })
  });
  assert.equal(data.daystarttime, '');
  assert.equal(data.dayexittime, '');
  assert.equal(data.lunchinterval, '');
  assert.equal(data.daycollaboratorscount, '');
  assert.equal(data.nightstarttime, '19:00');
  assert.equal(data.nightexittime, '07:00');
  assert.equal(data.dinnerinterval, '01:00:00');
  assert.equal(data.nightcollaboratorscount, '3');
  assert.equal(data.nightcollaboratoscount, '3');
  assert.equal(data.dayovertime, '');
  assert.equal(data.nightovertime, '02:00');
  assert.equal(data.ddsdaystart, '');
  assert.equal(data.ddsnightstart, '19:00');
  assert.equal(data.ddsnightthemes, 'Fadiga');
});

test('DDS do RDO somente noturno vai para o turno noturno e o DDS noturno extra é ignorado', () => {
  const special = {
    somenteNoturno: true,
    noturno: true,
    dds: {
      diurno: { enabled: true, inicio: '19:00', termino: '19:15', temas: ['Fadiga'] },
      noturno: { enabled: true, inicio: '23:00', termino: '23:10', temas: ['Outro'] }
    }
  };
  assert.deepEqual(buildDdsDocxFields(special), {
    ddsdaystart: '',
    ddsdayend: '',
    ddsdaythemes: '',
    ddsnightstart: '19:00',
    ddsnightend: '19:15',
    ddsnightthemes: 'Fadiga'
  });
  assert.equal(hasEnabledDds({ somenteNoturno: true, noturno: true, dds: { noturno: { enabled: true } } }), false);
  assert.equal(hasEnabledDds({ somenteNoturno: true, dds: { diurno: { enabled: true } } }), true);
});

test('equipe do RDO somente noturno sai como turno noturno no DOCX e nos relatórios derivados', () => {
  const report = {
    collaborators: [
      { collaboratorId: 'c1', roleNameSnapshot: 'Técnico', collaborator: { name: 'Colaborador Um', jobRole: { name: 'Técnico' } } }
    ],
    specialConditions: { somenteNoturno: true, noturnoDetails: { enabled: false, collaboratorIds: [] } }
  };
  assert.deepEqual(buildReportCollaboratorRows(report).map(row => row.collaboratorshift), ['Noturno']);
  assert.deepEqual(
    resolveCollaboratorsByShift(report, [{ id: 'c1', name: 'Colaborador Um' }, { id: 'c2', name: 'Fora da equipe' }]).map(item => item.shift),
    ['Noturno', 'Noturno']
  );
});

test('estatística diária conta a equipe do RDO somente noturno como noturna', () => {
  const daily = buildDailyReport({
    id: 'r1',
    reportDate: new Date('2026-12-08T12:00:00Z'),
    sequenceNumber: 1,
    status: 'APPROVED',
    daytimeCount: 4,
    daytimeWorkedMinutes: 0,
    nighttimeWorkedMinutes: 660,
    specialConditions: { somenteNoturno: true },
    services: []
  });
  assert.equal(daily.daytimeCollaborators, 0);
  assert.equal(daily.nighttimeCollaborators, 4);
});
