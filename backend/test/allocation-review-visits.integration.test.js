import assert from 'node:assert/strict';
import test from 'node:test';

import { loadConfirmedReviewDays } from '../src/lib/efetivo/allocation-review/confirmed-days.js';
import { getReviewMonth, getReviewWeek } from '../src/lib/efetivo/allocation-review/read-model.js';
import { confirmReviewRows, saveReviewDays } from '../src/lib/efetivo/allocation-review/service.js';
import { autoLinkVisits, linkVisit, listVisits, unlinkVisit } from '../src/lib/efetivo/allocation-review/visits.js';
import { applyReviewedDays } from '../src/lib/allocation-monthly-report.js';
import { listReviewAllocations } from '../src/lib/api-credentials/allocation-review.js';
import { manualProjectsByCollaborator, reviewedProjectDatesByCollaborator } from '../src/lib/acompanhamento/labor-cost.js';
import { loadLaborDayDecisions } from '../src/lib/acompanhamento/labor-day-decisions.js';
import { projectAccessExtension } from '../src/lib/projects/access-scope.js';
import { apiSimulationDatabase } from './helpers/api-simulation-db.js';

const WEEK = '2026-10-26';
const NOW = new Date('2026-11-03T15:00:00.000Z');
const range = { from: '2026-10-01', to: '2026-11-02' };
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code);

test('visita técnica: registra sem missão, vincula, conta no custo e desfaz', async t => {
  const local = await apiSimulationDatabase();
  t.after(() => local.close());
  const db = local.client.$extends(projectAccessExtension);
  const deps = {
    database: db,
    getTrails: async () => new Map(),
    loadEffectiveIndex: async () => new Map(),
    loadCalendar: async () => ({ holidays: [], holidayDates: new Set() })
  };
  const role = await db.jobRole.create({ data: { name: 'Técnica', normalizedKey: 'visita-tecnica' } });
  const person = (id, name) => db.collaborator.create({ data: { id, code: id, name, jobRoleId: role.id, admissionDate: new Date('2026-01-01'), allocationReviewEnabled: true } });
  await person('ana', 'Ana Exemplo');
  await person('bia', 'Bia Exemplo');
  const project = (code, extra = {}) => db.project.create({ data: {
    id: `p${code}`, code, name: 'Limpeza química', clientName: 'Aciaria Modelo S.A.', clientCnpj: '04988669000194',
    contractCode: 'x', location: 'Joinville', createdAt: new Date('2026-11-02T12:00:00Z'), ...extra
  } });
  const version = async () => (await db.allocationReviewWeek.findFirst())?.version || 0;
  const save = async items => saveReviewDays({ weekStart: WEEK, expectedVersion: await version(), user: null, now: NOW, items }, deps);
  const visitDay = (collaboratorId, date, extra) => ({ collaboratorId, date, kind: 'VISITA_TECNICA', projectIds: [], ...extra });
  const confirmed = async () => (await loadConfirmedReviewDays(range, db)).filter(day => day.kind === 'VISITA_TECNICA');

  // Mesmo nome (sem ligar para acento e caixa) é a mesma visita, mesmo em gravações separadas.
  await save([visitDay('ana', '2026-10-27', { visitName: 'Aciaria Modelo Joinville' }), visitDay('ana', '2026-10-28', { visitName: 'Aciaria Modelo Joinville' })]);
  await save([visitDay('bia', '2026-10-27', { visitName: 'ACIARIA modelo, joinville' })]);
  const [visit, ...others] = await db.allocationReviewVisit.findMany({ include: { days: true } });
  assert.equal(others.length, 0);
  assert.equal(visit.days.length, 3);
  await rejects(save([visitDay('ana', '2026-10-29', { visitId: 'nao-existe' })]), 'VISIT_NOT_FOUND');

  // Confere a Ana inteira; a Bia continua em rascunho.
  await save(['2026-10-26', '2026-10-29', '2026-10-30'].map(date => ({ collaboratorId: 'ana', date, kind: 'SEDE', projectIds: [] })));
  await confirmReviewRows({ weekStart: WEEK, collaboratorIds: ['ana'], expectedVersion: await version(), user: null, now: NOW }, deps);
  let days = await confirmed();
  assert.deepEqual(days.map(day => [day.date, day.projectIds, day.visitName]).sort(), [
    ['2026-10-27', [], 'Aciaria Modelo Joinville'], ['2026-10-28', [], 'Aciaria Modelo Joinville']
  ]);
  assert.equal(manualProjectsByCollaborator([], days).get('ana').get('2026-10-27').reviewKind, 'IDLE');
  assert.equal(reviewedProjectDatesByCollaborator(days).size, 0);
  const report = async () => (await applyReviewedDays({ entries: [], fromDate: range.from, toDate: range.to, client: db }))
    .entries.filter(entry => entry.kind === 'VISITA_TECNICA');
  assert.deepEqual((await report()).map(entry => [entry.projectName, entry.clientCnpj])[0], ['Visita técnica · Aciaria Modelo Joinville', '']);

  // Sem missão nova que combine, nada acontece.
  await project('5800', { createdAt: new Date('2026-09-01T12:00:00Z') });
  assert.deepEqual(await autoLinkVisits({ now: NOW }, { database: db }), { pending: 1, linked: 0 });

  // A missão é cadastrada: vincula sozinho, inclusive com a semana já fechada.
  await db.allocationReviewWeek.updateMany({ data: { status: 'CLOSED' } });
  await project('5870');
  const before = await version();
  assert.deepEqual((await listVisits({ now: NOW }, { database: db })).items[0].suggestions.map(item => item.code), ['5870']);
  assert.deepEqual(await autoLinkVisits({ now: NOW }, { database: db }), { pending: 0, linked: 1 });
  assert.equal(await version(), before + 1);
  days = await confirmed();
  assert.deepEqual(days.map(day => day.projectIds), [['p5870'], ['p5870']]);
  assert.deepEqual([...manualProjectsByCollaborator([], days).get('ana').get('2026-10-27')], ['p5870']);
  assert.deepEqual(reviewedProjectDatesByCollaborator(days).get('ana').sort(), ['2026-10-27', '2026-10-28']);
  const decisions = await loadLaborDayDecisions(db, { ...range, projects: [{ id: 'p5870' }] });
  assert.equal(decisions.confirmedReviewDays.filter(day => day.projectIds.includes('p5870')).length, 2);
  const [entry] = await report();
  assert.deepEqual([entry.projectId, entry.projectName, entry.clientCnpj], ['p5870', 'Visita técnica · 5870 - Limpeza química', '04.988.669/0001-94']);

  const listed = (await listVisits({ now: NOW }, { database: db })).items[0];
  assert.deepEqual([listed.project.code, listed.linkSource, listed.dayCount, listed.collaboratorCount], ['5870', 'AUTO', 3, 2]);
  const week = await getReviewWeek({ weekStart: WEEK, now: NOW }, deps);
  const cell = week.rows.find(row => row.collaborator.id === 'ana').days.find(day => day.date === '2026-10-27');
  assert.deepEqual(cell.value, { kind: 'VISITA_TECNICA', projectIds: ['p5870'], visitId: visit.id, visitName: 'Aciaria Modelo Joinville', visitLinkSource: 'AUTO' });
  const month = await getReviewMonth({ yearMonth: '2026-10', now: NOW }, deps);
  assert.equal(month.rows.find(row => row.collaborator.id === 'ana').totals.find(total => total.projectId === 'p5870').days, 2);

  const api = await listReviewAllocations(db, { from: '2026-10-27', to: '2026-10-27', collaboratorId: 'ana' }, {
    scopes: new Set(['efetivo.conferencia.read']), projectAccessMode: 'ALL', maxPageSize: 100, cursorKey: 'k'.repeat(40), credentialId: 'x'
  }, deps);
  assert.deepEqual([api.items[0].kind, api.items[0].technicalVisit, api.items[0].projects.map(item => item.code)],
    ['VISITA_TECNICA', { name: 'Aciaria Modelo Joinville' }, ['5870']]);

  // Regravar o dia pela visita atual mantém o vínculo.
  await db.allocationReviewWeek.updateMany({ data: { status: 'OPEN' } });
  await save([visitDay('bia', '2026-10-28', { visitId: visit.id })]);
  assert.equal(await db.allocationReviewDayProject.count({ where: { projectId: 'p5870' } }), 4);
  await rejects(linkVisit({ id: visit.id, projectId: 'p5800' }, { database: db }), 'VISIT_ALREADY_LINKED');

  // Desfazer limpa todos os dias e o app não insiste na mesma missão.
  await unlinkVisit({ id: visit.id }, { database: db });
  assert.equal(await db.allocationReviewDayProject.count(), 0);
  assert.deepEqual(await autoLinkVisits({ now: NOW }, { database: db }), { pending: 1, linked: 0 });
  await rejects(unlinkVisit({ id: visit.id }, { database: db }), 'VISIT_NOT_LINKED');

  // Vínculo manual aceita qualquer missão ativa; trocar a situação do dia solta a visita dele.
  await linkVisit({ id: visit.id, projectId: 'p5800', userId: 'u1' }, { database: db });
  await save([{ collaboratorId: 'bia', date: '2026-10-28', kind: 'FOLGA', projectIds: [] }]);
  assert.equal(await db.allocationReviewDay.count({ where: { visitId: visit.id } }), 3);
  assert.equal(await db.allocationReviewDayProject.count({ where: { projectId: 'p5800' } }), 3);
});
