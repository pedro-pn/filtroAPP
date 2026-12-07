import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

async function load(t) {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  t.after(() => server.close());
  return {
    ...await server.ssrLoadModule('/src/utils/safetyRefusal.ts'),
    ...await server.ssrLoadModule('/src/utils/reportDraft.ts'),
    ...await server.ssrLoadModule('/src/components/reports/manualReportOperationalData.ts'),
    ...await server.ssrLoadModule('/src/components/reports/SafetyRefusalFields.tsx'),
    ...await server.ssrLoadModule('/src/components/reports/ReportSafetyRefusalSummarySection.tsx')
  };
}

const item = (patch = {}) => ({ id: 'r1', serviceType: 'pressao', serviceName: '', collaborators: [{ id: 'c1', name: 'Pessoa A' }], reason: 'Linha sem bloqueio.', ...patch });

test('validação aponta o primeiro campo da recusa a corrigir e só aceita quem está na equipe', async t => {
  const { safetyRefusalFormIssue } = await load(t);
  assert.equal(safetyRefusalFormIssue({ enabled: false, items: [item({ reason: '' })] }, []), null);
  assert.equal(safetyRefusalFormIssue({ enabled: true, items: [item()] }, ['c1']), null);

  const cases = [
    [{ serviceType: '' }, 'serviceType'],
    [{ serviceType: 'outro', serviceName: '  ' }, 'serviceName'],
    [{ collaborators: [] }, 'collaborators'],
    [{ reason: '   ' }, 'reason']
  ];
  for (const [patch, field] of cases) {
    const issue = safetyRefusalFormIssue({ enabled: true, items: [item(patch)] }, ['c1']);
    assert.equal(issue.target, `header:safetyRefusal:r1:${field}`, field);
    assert.ok(issue.message.length > 10);
  }
  assert.equal(safetyRefusalFormIssue({ enabled: true, items: [] }, ['c1']).target, 'header:safetyRefusal');

  // Quem recusou precisa estar na equipe do dia (ou na noturna, quando há turno noturno).
  assert.equal(safetyRefusalFormIssue({ enabled: true, items: [item()] }, ['c9']).target, 'header:safetyRefusal:r1:collaborators');
  assert.equal(safetyRefusalFormIssue({ enabled: true, items: [item()] }, ['c9'], ['c1']), null);
  const second = safetyRefusalFormIssue({ enabled: true, items: [item(), item({ id: 'r2', reason: '' })] }, ['c1']);
  assert.equal(second.target, 'header:safetyRefusal:r2:reason');
  assert.match(second.message, /recusa 2/);
});

test('envio grava o bloco desligado explicitamente e apara os textos; leitura reabre o formulário', async t => {
  const { safetyRefusalSpecialConditions, safetyRefusalFromSpecialConditions, EMPTY_SAFETY_REFUSAL } = await load(t);
  assert.deepEqual(safetyRefusalSpecialConditions(EMPTY_SAFETY_REFUSAL), { safetyRefusal: false, safetyRefusals: [] });
  assert.deepEqual(safetyRefusalSpecialConditions({ enabled: true, items: [item({ serviceName: 'sobra', reason: '  Relato.  ' }), item({ id: 'r2', serviceType: 'outro', serviceName: ' Içamento ' })] }).safetyRefusals,
    [item({ reason: 'Relato.' }), item({ id: 'r2', serviceType: 'outro', serviceName: 'Içamento' })]);

  const stored = { safetyRefusal: true, safetyRefusals: [{ ...item(), serviceName: 'Teste de pressão' }, { ...item({ id: 'r2' }), serviceType: 'novo-tipo', serviceName: 'Novo' }] };
  assert.deepEqual(safetyRefusalFromSpecialConditions(stored), { enabled: true, items: [item(), item({ id: 'r2', serviceType: 'outro', serviceName: 'Novo' })] });
  assert.deepEqual(safetyRefusalFromSpecialConditions({ safetyRefusal: false, safetyRefusals: stored.safetyRefusals }), EMPTY_SAFETY_REFUSAL);
  assert.deepEqual(safetyRefusalFromSpecialConditions(null), EMPTY_SAFETY_REFUSAL);
});

test('rascunho guarda a recusa em preenchimento e descarta lixo', async t => {
  const { reportDraftToRdoState } = await load(t);
  const draft = { id: 'd1', reportDate: '2026-12-07', payload: { safetyRefusal: { enabled: true, items: [{ id: 'r1', serviceType: '', collaborators: [{ id: 'c1', name: 'Pessoa A' }, { name: 'sem id' }], reason: 'Em andamento' }] } } };
  assert.deepEqual(reportDraftToRdoState(draft).safetyRefusal, { enabled: true, items: [{ id: 'r1', serviceType: '', serviceName: '', collaborators: [{ id: 'c1', name: 'Pessoa A' }], reason: 'Em andamento' }] });
  assert.deepEqual(reportDraftToRdoState({ id: 'd2', payload: { safetyRefusal: 'x' } }).safetyRefusal, { enabled: false, items: [] });
  assert.deepEqual(reportDraftToRdoState({ id: 'd3', payload: {} }).safetyRefusal, { enabled: false, items: [] });
});

test('campos: pergunta sempre visível; ao marcar, serviço, quem recusou (só da equipe) e relato obrigatório', async t => {
  const { SafetyRefusalFields, EMPTY_SAFETY_REFUSAL } = await load(t);
  const collaborators = [{ id: 'c1', name: 'Pessoa A' }, { id: 'c2', name: 'Pessoa B' }, { id: 'c3', name: 'Fora do dia' }];
  const render = props => renderToStaticMarkup(createElement(SafetyRefusalFields, { collaborators, teamIds: ['c1', 'c2'], onChange() {}, ...props }));

  const off = render({ value: EMPTY_SAFETY_REFUSAL });
  assert.match(off, /Algum serviço deixou de ser feito por segurança\?/);
  assert.doesNotMatch(off, /Recusa 1|O que ocorreu/);

  const on = render({ value: { enabled: true, items: [item({ serviceType: 'outro', collaborators: [{ id: 'c1', name: 'Pessoa A' }, { id: 'c3', name: 'Fora do dia' }] })] }, invalidTarget: 'header:safetyRefusal:r1:reason' });
  for (const text of ['Recusa 1', 'Serviço não realizado', 'Teste de pressão', 'Outro serviço', 'Qual serviço?', 'Quem recusou', 'O que ocorreu', '+ Adicionar outra recusa', 'Fora do dia (fora da equipe)']) {
    assert.ok(on.includes(text), text);
  }
  assert.match(on, /<option value="c2">Pessoa B<\/option>/);
  assert.doesNotMatch(on, /<option value="c3">/);
  assert.doesNotMatch(on, /<option value="c1">/);
  assert.match(on, /data-invalid-target="header:safetyRefusal:r1:reason"/);
  assert.match(on, /aria-invalid="true"/);
  assert.doesNotMatch(on, /Remover recusa 1/);

  const readOnly = render({ value: { enabled: true, items: [item(), item({ id: 'r2' })] }, disabled: true });
  assert.doesNotMatch(readOnly, /Adicionar outra recusa|Remover recusa/);
});

test('edição do relatório: alternância do design system, rótulos e selects das demais condições especiais', async t => {
  const { SafetyRefusalFields, EMPTY_SAFETY_REFUSAL } = await load(t);
  const collaborators = [{ id: 'c1', name: 'Pessoa A' }, { id: 'c2', name: 'Pessoa B' }, { id: 'c3', name: 'Fora do dia' }];
  const render = props => renderToStaticMarkup(createElement(SafetyRefusalFields, { collaborators, teamIds: ['c1', 'c2'], appearance: 'legacy', onChange() {}, ...props }));

  const off = render({ value: EMPTY_SAFETY_REFUSAL });
  // Mesma alternância das demais condições especiais (standby, turno noturno): o Switch do design system.
  assert.match(off, /<div class="rdo-condition-switch"><label class="fv-switch"/);
  assert.match(off, /<span class="fv-switch__label">Algum serviço deixou de ser feito por segurança\?<\/span>/);
  assert.doesNotMatch(off, /tog-row|tog-sl/);

  const on = render({ value: { enabled: true, items: [item({ serviceType: 'outro', collaborators: [{ id: 'c1', name: 'Pessoa A' }, { id: 'c3', name: 'Fora do dia' }] }), item({ id: 'r2' })] },
    invalidTarget: 'header:safetyRefusal:r1:reason' });
  // Sem os componentes do design system (que destoavam do turno noturno ao lado) e sem cartão aninhado.
  assert.doesNotMatch(on, /fv-select|fv-field|fv-textarea|fv-badge/);
  assert.match(on, /<label for="rdo-refusal-r1-service">Serviço não realizado<\/label><select id="rdo-refusal-r1-service"/);
  assert.match(on, /<label for="rdo-refusal-r1-name-control">Qual serviço\?<\/label>/);
  assert.match(on, /class="colab-tag report-collaborator-tag safety-refusal-person--outside"><span>Fora do dia \(fora da equipe\)<\/span>/);
  assert.match(on, /<select aria-label="Adicionar quem recusou \(recusa 1\)"[^>]*><option value=""[^>]*>Adicionar...<\/option><option value="c2">Pessoa B<\/option><\/select>/);
  assert.match(on, /class="field-group field-invalid" data-invalid-target="header:safetyRefusal:r1:reason"><label for="rdo-refusal-r1-reason">O que ocorreu<\/label><textarea id="rdo-refusal-r1-reason" rows="4"[^>]*aria-invalid="true"/);
  for (const text of ['Recusa 1', 'Recusa 2', 'Remover recusa 1', '+ Adicionar outra recusa', 'Qual risco foi identificado']) assert.ok(on.includes(text), text);

  const readOnly = render({ value: { enabled: true, items: [item()] }, disabled: true });
  assert.doesNotMatch(readOnly, /Adicionar outra recusa|Remover recusa|colab-tag__remove/);
});

test('resumo do relatório lista serviço, quem recusou e relato; some sem recusa', async t => {
  const { ReportSafetyRefusalSummarySection } = await load(t);
  const html = renderToStaticMarkup(createElement(ReportSafetyRefusalSummarySection, { specialConditions: {
    safetyRefusal: true, safetyRefusals: [{ ...item({ reason: 'Primeira linha\nSegunda linha' }), serviceName: 'Teste de pressão', collaborators: [{ id: 'c1', name: 'Pessoa A' }, { id: 'c2', name: 'Pessoa B' }] }]
  } }));
  for (const text of ['Recusa de serviço por segurança', 'Teste de pressão', 'Quem recusou: Pessoa A, Pessoa B', 'Primeira linha\nSegunda linha']) assert.ok(html.includes(text), text);
  assert.equal(renderToStaticMarkup(createElement(ReportSafetyRefusalSummarySection, { specialConditions: { safetyRefusal: false } })), '');
});

test('DDS incompleto usa a mesma regra no envio manual e na edição do RDO', async t => {
  const { ddsIncompleteMessage, validateManualReportOperationalFields, emptyManualReportOperationalFields } = await load(t);
  const base = { ...emptyManualReportOperationalFields(), arrivalTime: '07:00', departureTime: '17:00' };
  assert.equal(ddsIncompleteMessage({ ...base, ddsDay: true }), 'Informe início e término do DDS.');
  assert.equal(ddsIncompleteMessage({ ...base, ddsDay: true, ddsDayStart: '07:00', ddsDayEnd: '07:15' }), 'Adicione ao menos um tema do DDS.');
  assert.equal(ddsIncompleteMessage({ ...base, ddsNight: true }), null);
  assert.equal(ddsIncompleteMessage({ ...base, noturno: true, ddsNight: true }), 'Informe início e término do DDS noturno.');
  assert.equal(ddsIncompleteMessage({ ...base, noturno: true, ddsNight: true, ddsNightStart: '19:00', ddsNightEnd: '19:15' }), 'Adicione ao menos um tema do DDS noturno.');
  assert.equal(validateManualReportOperationalFields({ ...base, ddsDay: true }, { reportType: 'RDO', label: 'arquivo.pdf' }), 'Informe início e término do DDS em arquivo.pdf.');
  assert.equal(validateManualReportOperationalFields({ ...base, ddsDay: true }, { reportType: 'RLQ' }), null);
});
