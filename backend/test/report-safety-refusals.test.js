import assert from 'node:assert/strict';
import test from 'node:test';

import AdmZip from 'adm-zip';

import { buildReportDocx, buildSafetyRefusalDocxRows } from '../src/lib/report-docx.js';
import { normalizeSafetyRefusals } from '../src/lib/reports/safety-refusals.js';
import { readSafetyRefusals, safetyRefusalIssue, safetyRefusalTeamIds } from '../../shared/modules/rdo-safety-refusal.js';

const refusal = (overrides = {}) => ({
  id: 'r1',
  serviceType: 'pressao',
  serviceName: '',
  collaborators: [{ id: 'c1', name: 'Nome antigo' }],
  reason: 'Linha sem bloqueio confirmado; equipe aguardou liberação da PT.',
  ...overrides
});

const fakeTx = collaborators => ({
  collaborator: {
    findMany: async ({ where }) => collaborators.filter(item => where.id.in.includes(item.id))
  }
});

const baseReport = {
  reportType: 'RDO',
  sequenceNumber: 1,
  reportDate: '2026-12-07',
  arrivalTime: '08:00',
  departureTime: '17:00',
  lunchBreak: '01:00',
  daytimeCount: 1,
  project: { code: '5761', name: 'Projeto', clientName: 'Cliente', clientCnpj: '', location: 'Local', contractCode: '', operator: {} },
  services: [],
  collaborators: []
};

async function documentXml(specialConditions) {
  const zip = new AdmZip(await buildReportDocx({ ...baseReport, specialConditions }));
  return zip.readAsText('word/document.xml');
}

test('regras: serviço, quem recusou e relato são obrigatórios, na ordem do formulário', () => {
  assert.equal(safetyRefusalIssue([]).field, 'items');
  assert.equal(safetyRefusalIssue([refusal({ serviceType: '' })]).field, 'serviceType');
  assert.equal(safetyRefusalIssue([refusal({ serviceType: 'outro', serviceName: '  ' })]).field, 'serviceName');
  assert.equal(safetyRefusalIssue([refusal({ collaborators: [] })]).field, 'collaborators');
  assert.equal(safetyRefusalIssue([refusal({ reason: '   ' })]).field, 'reason');
  assert.equal(safetyRefusalIssue([refusal({ reason: 'x'.repeat(2001) })]).field, 'reason');
  assert.equal(safetyRefusalIssue([refusal()]), null);
  assert.equal(safetyRefusalIssue([refusal({ serviceType: 'outro', serviceName: 'Içamento da bomba' })]), null);
});

test('regras: quem recusou precisa estar na equipe do relatório e a mensagem indica a recusa', () => {
  const issue = safetyRefusalIssue([refusal(), refusal({ id: 'r2', collaborators: [{ id: 'fora', name: 'X' }] })], { teamIds: ['c1'] });
  assert.equal(issue.index, 1);
  assert.equal(issue.field, 'collaborators');
  assert.match(issue.message, /equipe do relatório \(recusa 2\)/);
  assert.equal(safetyRefusalIssue([refusal()], { teamIds: ['c1'] }), null);
});

test('equipe do relatório inclui o turno noturno somente quando ele está ativo', () => {
  const noturnoDetails = { enabled: true, collaboratorIds: ['n1'] };
  assert.deepEqual(safetyRefusalTeamIds(['c1'], { noturnoDetails }), ['c1', 'n1']);
  assert.deepEqual(safetyRefusalTeamIds(['c1'], { noturnoDetails: { ...noturnoDetails, enabled: false } }), ['c1']);
  assert.deepEqual(safetyRefusalTeamIds(['c1'], { noturno: true, noturnoDetails: { collaboratorIds: ['n1', 'c1'] } }), ['c1', 'n1']);
});

test('servidor grava nomes atuais, rótulo do serviço e id estável; relato é aparado', async () => {
  const next = await normalizeSafetyRefusals(fakeTx([{ id: 'c1', name: 'Maria Souza' }]), {
    workLocation: 'Área 1',
    safetyRefusal: true,
    safetyRefusals: [refusal({ reason: '  Sem PT.  ' }), refusal({ id: 'r1', serviceType: 'outro', serviceName: ' Içamento ' })]
  }, { reportType: 'RDO', collaboratorIds: ['c1'] });

  assert.equal(next.workLocation, 'Área 1');
  assert.equal(next.safetyRefusal, true);
  assert.deepEqual(next.safetyRefusals[0], {
    id: 'r1', serviceType: 'pressao', serviceName: 'Teste de pressão', collaborators: [{ id: 'c1', name: 'Maria Souza' }], reason: 'Sem PT.'
  });
  assert.equal(next.safetyRefusals[1].serviceName, 'Içamento');
  assert.notEqual(next.safetyRefusals[1].id, 'r1');
});

test('servidor recusa lista incompleta ou colaborador fora da equipe com 400', async () => {
  const tx = fakeTx([{ id: 'c1', name: 'Maria Souza' }]);
  await assert.rejects(
    normalizeSafetyRefusals(tx, { safetyRefusal: true, safetyRefusals: [refusal({ reason: '' })] }, { reportType: 'RDO', collaboratorIds: ['c1'] }),
    error => error.status === 400 && /Explique o que ocorreu/.test(error.message)
  );
  await assert.rejects(
    normalizeSafetyRefusals(tx, { safetyRefusal: true, safetyRefusals: [refusal()] }, { reportType: 'RDO', collaboratorIds: ['outro'] }),
    error => error.status === 400 && /equipe do relatório/.test(error.message)
  );
  await assert.rejects(
    normalizeSafetyRefusals(tx, { safetyRefusal: true, safetyRefusals: [] }, { reportType: 'RDO', collaboratorIds: ['c1'] }),
    error => error.status === 400
  );
});

test('marcação desligada, relatório sem o bloco ou relatório que não é RDO não guardam recusas', async () => {
  const tx = fakeTx([]);
  const untouched = { workLocation: 'Área 1' };
  assert.deepEqual(await normalizeSafetyRefusals(tx, untouched, { reportType: 'RDO', collaboratorIds: [] }), untouched);
  const off = await normalizeSafetyRefusals(tx, { safetyRefusal: false, safetyRefusals: [refusal()] }, { reportType: 'RDO', collaboratorIds: ['c1'] });
  assert.deepEqual([off.safetyRefusal, off.safetyRefusals], [false, []]);
  const derived = await normalizeSafetyRefusals(tx, { safetyRefusal: true, safetyRefusals: [refusal()] }, { reportType: 'RLQ', collaboratorIds: ['c1'] });
  assert.deepEqual([derived.safetyRefusal, derived.safetyRefusals], [false, []]);
});

test('leitura defensiva ignora bloco desligado, itens sem relato e tipos desconhecidos', () => {
  assert.deepEqual(readSafetyRefusals({}), []);
  assert.deepEqual(readSafetyRefusals({ safetyRefusal: false, safetyRefusals: [refusal()] }), []);
  const rows = readSafetyRefusals({ safetyRefusal: true, safetyRefusals: [refusal(), { reason: '' }, refusal({ serviceType: 'novo', serviceName: 'Algo' }), null] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].serviceName, 'Teste de pressão');
  assert.deepEqual([rows[1].serviceType, rows[1].serviceName], ['outro', 'Algo']);
});

test('linhas do DOCX juntam os nomes de quem recusou', () => {
  assert.deepEqual(buildSafetyRefusalDocxRows({
    safetyRefusal: true,
    safetyRefusals: [refusal({ collaborators: [{ id: 'c1', name: 'Maria Souza' }, { id: 'c2', name: 'João Lima' }] })]
  }), [{ refusalservice: 'Teste de pressão', refusalcollaborators: 'Maria Souza, João Lima', refusalreason: refusal().reason }]);
});

test('DOCX sem recusa não traz a tabela nem placeholders', async () => {
  const xml = await documentXml({});
  assert.doesNotMatch(xml, /RECUSA DE SERVIÇO POR SEGURANÇA/);
  assert.doesNotMatch(xml, /\{\{refusal/);
  assert.match(xml, /DDS – DIÁLOGO DIÁRIO DE SEGURANÇA|COLABORADORES/);
});

test('DOCX com recusas tem uma linha por recusa e preserva quebras de linha do relato', async () => {
  const xml = await documentXml({
    safetyRefusal: true,
    safetyRefusals: [
      refusal({ collaborators: [{ id: 'c1', name: 'Maria Souza' }], reason: 'Primeira linha\nSegunda linha' }),
      refusal({ id: 'r2', serviceType: 'outro', serviceName: 'Içamento da bomba', collaborators: [{ id: 'c2', name: 'João Lima' }], reason: 'Sem rigger.' })
    ]
  });
  assert.match(xml, /RECUSA DE SERVIÇO POR SEGURANÇA/);
  assert.match(xml, /Serviço não realizado/);
  assert.match(xml, /Teste de pressão/);
  assert.match(xml, /Içamento da bomba/);
  assert.match(xml, /Maria Souza/);
  assert.match(xml, /João Lima/);
  assert.match(xml, /Primeira linha<\/w:t><w:br\/><w:t>Segunda linha/);
  assert.doesNotMatch(xml, /\{\{refusal/);
});
