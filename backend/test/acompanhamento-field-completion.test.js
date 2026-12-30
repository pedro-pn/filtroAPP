import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAlerts } from '../src/lib/acompanhamento/alerts.js';
import { projectProgressCalendar } from '../src/lib/acompanhamento/project-progress-projection.js';
import { closedDeadlineDate, closedDeadlineReferenceDate, projectElapsedDays } from '../src/lib/acompanhamento/project-time-summary.js';

const today = new Date('2026-10-30T15:00:00Z');
const row = { startDate: new Date('2026-09-01T00:00:00Z'), plannedDays: 30, fieldCompletionDate: new Date('2026-09-20T00:00:00Z') };

test('conclusão de campo congela o prazo e não gera alertas de prazo ou de obra parada', () => {
  const calendar = projectProgressCalendar(row, null, '2026-09-20', today);
  assert.equal(calendar.elapsed, 20);
  assert.equal(calendar.siteReferenceDate, today);
  assert.deepEqual(computeAlerts({ ...row, lastRdoDate: '2026-09-20', progressPct: 95, now: calendar.referenceDate }), []);
  assert.equal(projectProgressCalendar({ ...row, fieldCompletionDate: null }, null, null, today).elapsed, 59);
});

test('dia do término entra na contagem: 21/12 a 22/12 são 2 dias, desde o próprio dia 22', () => {
  for (const startDate of [new Date('2026-12-21T00:00:00Z'), new Date('2026-12-21T03:00:00Z')]) {
    for (const now of ['2026-12-22T10:00:00Z', '2026-12-23T10:00:00Z', '2026-12-30T15:00:00Z']) {
      const calendar = projectProgressCalendar({ startDate, plannedDays: 2, fieldCompletionDate: '2026-12-22' }, null, '2026-12-22', new Date(now));
      assert.equal(calendar.elapsed, 2);
      assert.deepEqual(projectElapsedDays(startDate, calendar.referenceDate), { elapsedDays: 2, businessDays: 2 });
    }
  }
});

test('data futura não adianta a contagem e conclusão prevalece sobre o último RDO do arquivado', () => {
  assert.equal(closedDeadlineDate(today, '2026-11-10'), null);
  assert.equal(closedDeadlineDate(new Date('2026-12-22T01:00:00Z'), '2026-12-22'), null);
  assert.equal(projectProgressCalendar({ ...row, fieldCompletionDate: '2026-11-10' }, null, null, today).elapsed, 59);
  assert.equal(projectProgressCalendar({ ...row, archived: true }, null, '2026-09-15', today).elapsed, 20);
  assert.equal(projectProgressCalendar({ ...row, archived: true, fieldCompletionDate: null }, null, '2026-09-15', today).elapsed, 14);
});

test('dias sem RDO são medidos até o término, sem o dia extra da contagem do prazo', () => {
  const closed = closedDeadlineDate(today, '2026-09-20');
  const input = { startDate: row.startDate, lastRdoDate: '2026-09-14', now: closedDeadlineReferenceDate(closed) };
  assert.deepEqual(computeAlerts({ ...input, inactivityDate: closed }), []);
});

test('divisão para no que vier primeiro: seu fim ou a conclusão de campo', () => {
  const division = { mobilizationDate: '2026-09-05', plannedDays: 10, endDate: '2026-09-15' };
  assert.equal(projectProgressCalendar(row, division, null, today).elapsed, 11);
  assert.equal(projectProgressCalendar(row, { ...division, endDate: null }, null, today).elapsed, 16);
});

test('RDO posterior à conclusão de campo estende o prazo até o último RDO', () => {
  assert.equal(projectProgressCalendar(row, null, '2026-09-25', today).elapsed, 25);
  assert.equal(projectProgressCalendar({ ...row, archived: true }, null, '2026-09-25', today).elapsed, 25);
  assert.equal(projectProgressCalendar(row, null, '2026-09-15', today).elapsed, 20);
  assert.equal(projectProgressCalendar(row, { mobilizationDate: '2026-09-05', endDate: '2026-09-22' }, '2026-09-25', today).elapsed, 18);
});

test('prazo encerrado não fica em risco, mas o estouro continua sinalizado', () => {
  const input = { startDate: '2026-12-21', now: closedDeadlineReferenceDate(new Date('2026-12-22T00:00:00Z')), deadlineClosed: true };
  assert.deepEqual(computeAlerts({ ...input, plannedDays: 2 }), []);
  assert.equal(computeAlerts({ ...input, plannedDays: 1 })[0].label, 'Prazo estourado');
});
