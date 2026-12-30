import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAlerts } from '../src/lib/acompanhamento/alerts.js';
import { projectProgressCalendar } from '../src/lib/acompanhamento/project-progress-projection.js';
import { deadlineReferenceDate, projectElapsedDays } from '../src/lib/acompanhamento/project-time-summary.js';

const today = new Date('2026-10-30T15:00:00Z');
const row = { startDate: new Date('2026-09-01T00:00:00Z'), plannedDays: 30, fieldCompletionDate: new Date('2026-09-20T00:00:00Z') };

test('conclusão de campo congela o prazo e não gera alertas de prazo ou de obra parada', () => {
  const calendar = projectProgressCalendar(row, null, '2026-09-20', today);
  assert.equal(calendar.elapsed, 19);
  assert.equal(calendar.siteReferenceDate, today);
  assert.deepEqual(computeAlerts({ ...row, lastRdoDate: '2026-09-20', progressPct: 95, now: calendar.referenceDate }), []);
  assert.equal(projectProgressCalendar({ ...row, fieldCompletionDate: null }, null, null, today).elapsed, 59);
});

test('início à meia-noite de Brasília mantém o mesmo total exibido no dia da conclusão', () => {
  const start = new Date('2026-09-01T03:00:00Z');
  const live = projectElapsedDays(start, new Date('2026-09-20T18:00:00Z'));
  assert.deepEqual(projectElapsedDays(start, deadlineReferenceDate(today, row.fieldCompletionDate)), live);
});

test('data futura não adianta a contagem e conclusão prevalece sobre o último RDO do arquivado', () => {
  assert.equal(deadlineReferenceDate(today, '2026-11-10'), today);
  assert.equal(projectProgressCalendar({ ...row, archived: true }, null, '2026-09-15', today).elapsed, 19);
  assert.equal(projectProgressCalendar({ ...row, archived: true, fieldCompletionDate: null }, null, '2026-09-15', today).elapsed, 14);
});

test('divisão para no que vier primeiro: seu fim ou a conclusão de campo', () => {
  const division = { mobilizationDate: '2026-09-05', plannedDays: 10, endDate: '2026-09-15' };
  assert.equal(projectProgressCalendar(row, division, null, today).elapsed, 10);
  assert.equal(projectProgressCalendar(row, { ...division, endDate: null }, null, today).elapsed, 15);
});

test('RDO posterior à conclusão de campo estende o prazo até o último RDO', () => {
  assert.equal(projectProgressCalendar(row, null, '2026-09-25', today).elapsed, 24);
  assert.equal(projectProgressCalendar({ ...row, archived: true }, null, '2026-09-25', today).elapsed, 24);
  assert.equal(projectProgressCalendar(row, null, '2026-09-15', today).elapsed, 19);
  assert.equal(projectProgressCalendar(row, { mobilizationDate: '2026-09-05', endDate: '2026-09-22' }, '2026-09-25', today).elapsed, 17);
});
