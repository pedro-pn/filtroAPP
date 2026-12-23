import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { detail } from './fixtures/project-detail.mjs';

// Cenários da proposta aprovada em 29/10/2026: a missão medida (atrasada) e uma missão em dia.
const measured = {
  ...detail, avancoPct: 10.4, alerts: [{ code: 'PARADO', level: 'danger', label: 'Parado há 7 dia(s)' }, { code: 'CUSTO', level: 'warn', label: 'Custo em risco' }],
  diasCorridos: { elapsed: 296, planned: 546, pct: 54 },
  consumo: { ...detail.consumo, gasto: 268, previsto: 1000 }, maoDeObra: { ...detail.maoDeObra, custo: 0 },
  rdoSignatures: { signed: 24, total: 130 },
  footer: { ...detail.footer, expectedEndDate: '2027-07-06T12:00:00Z', projectedEndByPace: '2033-10-22T12:00:00Z' }
};
const onTrack = {
  ...detail, avancoPct: 67.5, alerts: [], diasCorridos: { elapsed: 40, planned: 61, pct: 66 },
  rdoSignatures: { signed: 30, total: 33 },
  footer: { ...detail.footer, expectedEndDate: '2026-11-13T12:00:00Z', projectedEndByPace: '2026-11-12T12:00:00Z' }
};

test('resumo de reunião: selos, nota ponderada, leitura e pontos de atenção', async t => {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, esbuild: { jsx: 'automatic' }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  try {
    const model = await server.ssrLoadModule('/src/components/projects/projectMeetingModel.ts');
    const { ProjectMeetingSummary } = await server.ssrLoadModule('/src/components/projects/ProjectMeetingSummary.tsx');
    const render = props => renderToStaticMarkup(createElement(ProjectMeetingSummary, props)).replaceAll(' ', ' ');

    await t.test('missão medida: gasto à frente do avanço e nota 1,65 (Em risco)', () => {
      const meeting = model.projectMeeting(measured, measured.avancoPct);
      assert.deepEqual(meeting.cost.status, { tone: 'warning', label: 'À frente do avanço' });
      assert.deepEqual(meeting.scope.status, { tone: 'danger', label: 'Atrás do prazo' });
      assert.deepEqual(meeting.reports.status, { tone: 'danger', label: '106 pendentes' });
      assert.deepEqual(meeting.time.status, { tone: 'danger', label: 'Projeção após o término' });
      assert.equal(meeting.health.score, 1.65);
      assert.deepEqual(meeting.health.status, { tone: 'danger', label: 'Em risco' });
      assert.deepEqual(meeting.health.contributors.map(item => item.key), ['time', 'scope', 'cost', 'rdo']);
      // Abaixo de 20% de avanço a projeção fica só no detalhe.
      assert.equal(meeting.cost.projection.showInCard, false);
      assert.equal(Math.round(meeting.cost.projection.factor * 10) / 10, 2.6);
      assert.ok(meeting.readout.some(sentence => sentence.includes('43,6 p.p. atrás do prazo decorrido (54%)')));
      assert.ok(meeting.readout.some(sentence => sentence.includes('cerca de 6 anos depois do previsto')));
      assert.ok(meeting.readout.every(sentence => !sentence.includes('No ritmo atual')));
      const labels = meeting.attention.map(item => item.label);
      assert.ok(labels.includes('Gasto à frente do avanço (26,8% × 10,4%)'));
      assert.ok(labels.includes('Parado há 7 dia(s)'));
      assert.ok(!labels.includes('Custo em risco'), 'o alerta de custo do backend é coberto pelo card Gastos');
      assert.equal(meeting.attention.at(-1).tone, 'warning');
    });

    await t.test('missão em dia: custo acima do previsto, nota 0,80 (Atenção) e projeção no card', () => {
      const meeting = model.projectMeeting(onTrack, onTrack.avancoPct);
      assert.deepEqual(meeting.cost.status, { tone: 'danger', label: 'Acima do previsto' });
      assert.deepEqual(meeting.scope.status, { tone: 'success', label: 'No ritmo' });
      assert.deepEqual(meeting.reports.status, { tone: 'warning', label: '3 pendentes' });
      assert.deepEqual(meeting.time.status, { tone: 'success', label: 'Antes do previsto' });
      assert.equal(meeting.health.score, 0.8);
      assert.equal(meeting.health.status.label, 'Atenção');
      assert.equal(meeting.cost.projection.showInCard, true);
      assert.equal(Math.round(meeting.cost.projection.amount), 155556);
      const html = render({ meeting, details: { cost: 'Detalhe do custo' } });
      assert.match(html, /No ritmo atual: <strong>≈ R\$ 155\.555,56<\/strong>/);
      assert.match(html, /Estimativa/);
      assert.match(html, /\+1,5 p\.p\.<\/strong> em relação ao prazo \(66%\)/);
      assert.match(html, /avanço 67,5%/);
      assert.match(html, /prazo 66%/);
      assert.doesNotMatch(html, /Detalhe do custo/);
      const opened = render({ meeting, details: { cost: 'Detalhe do custo' }, defaultOpen: 'cost' });
      assert.match(opened, /aria-expanded="true" aria-controls="acp-meeting-detail-cost"/);
      assert.match(opened, /Gastos<span> · detalhe/);
      assert.match(opened, /custo final fica em cerca de <strong>R\$ 155\.555,56<\/strong> \(1,6× o previsto\)/);
      assert.match(opened, /Detalhe do custo/);
    });

    await t.test('tolerâncias aprovadas: ±5 p.p., −15 p.p. e 7 dias', () => {
      const scope = progress => model.meetingScope(onTrack, progress).status.label;
      assert.equal(scope(61), 'No ritmo');
      assert.equal(scope(60), 'Pouco atrás');
      assert.equal(scope(51), 'Pouco atrás');
      assert.equal(scope(50), 'Atrás do prazo');
      const cost = gasto => model.meetingCost({ ...onTrack, consumo: { ...onTrack.consumo, gasto }, maoDeObra: { ...onTrack.maoDeObra, custo: 0 } }).status.label;
      assert.equal(cost(72500), 'Proporcional ao avanço');
      assert.equal(cost(72600), 'À frente do avanço');
      const time = projectedEndByPace => model.meetingTime({ ...onTrack, footer: { ...onTrack.footer, projectedEndByPace } }).status.label;
      assert.equal(time('2026-11-20T12:00:00Z'), '7 dias após');
      assert.equal(time('2026-11-21T12:00:00Z'), 'Projeção após o término');
      assert.equal(time(null), 'Sem projeção');
      const reports = signed => model.meetingReports({ ...onTrack, rdoSignatures: { signed, total: 100 } }).status.tone;
      assert.equal(reports(100), 'success');
      assert.equal(reports(90), 'warning');
      assert.equal(reports(89), 'danger');
    });

    await t.test('apresentação e locação redistribuem os pesos sem inventar indicadores', () => {
      const presentation = model.projectMeeting({ ...onTrack, presentation: { sourceCode: '5812' } }, onTrack.avancoPct);
      assert.deepEqual(presentation.cost.status, { tone: 'neutral', label: 'Custo realizado' });
      assert.equal(presentation.cost.projection, null);
      assert.equal(presentation.health.score, Math.round(0.1 / 0.65 * 100) / 100);
      const rental = model.projectMeeting({ ...onTrack, rentalTracking: {
        startDate: '2026-09-01', endDate: '2026-09-30', plannedDays: 30, elapsedDays: 28, remainingDays: 2, status: 'ACTIVE'
      } }, onTrack.avancoPct);
      assert.equal(rental.scope, null);
      assert.deepEqual(rental.time.status, { tone: 'warning', label: 'Termina em 2 dias' });
      const html = render({ meeting: rental, details: {} });
      assert.equal((html.match(/data-acp-meeting-kpi=/g) ?? []).length, 3);
      assert.match(html, /Dias de locação/);
      const empty = model.meetingHealth({});
      assert.deepEqual(empty, { status: { tone: 'neutral', label: 'Sem dados suficientes' }, score: null, contributors: [] });
      const noBudget = model.projectMeeting({ ...onTrack, consumo: { ...onTrack.consumo, previsto: null } }, onTrack.avancoPct);
      assert.deepEqual(noBudget.cost.status, { tone: 'neutral', label: 'Sem orçamento' });
      assert.doesNotMatch(render({ meeting: noBudget, details: {} }), /NaN|Infinity/);
    });

    await t.test('simulação de término recalcula prazo, ritmo e custo a partir da data escolhida', () => {
      const simulation = model.simulateProjectEnd(onTrack, '2026-12-31', '2026-12-17');
      assert.deepEqual(simulation, { date: '2026-12-31', paceEnd: '2026-11-12T12:00:00Z', remainingDays: 14, totalDays: 54,
        requiredPctPerWeek: 16.3, currentPctPerWeek: 11.8, plannedWorkedDays: 18 });
      // Gasto atual (105.000) + gasto médio por dia corrido (105.000 ÷ 40) × 14 dias até a data simulada.
      const cost = model.meetingCost(onTrack, simulation);
      assert.equal(Math.round(cost.projection.amount), 141750);
      // Pouco avanço não multiplica o custo: terminar em poucos dias soma só esses dias.
      const lowProgress = { ...onTrack, avancoPct: 25 };
      assert.equal(Math.round(model.meetingCost(lowProgress, model.simulateProjectEnd(lowProgress, '2026-12-24', '2026-12-17')).projection.amount), 123375);
      assert.equal(model.meetingCost(onTrack, model.simulateProjectEnd(onTrack, '2026-12-01', '2026-12-17')).projection.amount, 105000);
      assert.equal(cost.projection.simulated, true);
      assert.equal(cost.projection.showInCard, true);
      const time = model.meetingTime(onTrack, simulation);
      assert.equal(time.projectedEnd, '2026-12-31');
      assert.deepEqual(time.status, { tone: 'danger', label: 'Simulação após o término' });

      const meeting = model.projectMeeting(onTrack, onTrack.avancoPct, '2027-03-01');
      assert.equal(meeting.time.simulation.date, '2027-03-01');
      assert.ok(meeting.health.contributors.some(item => item.key === 'time'));
      assert.match(meeting.readout[0], /^Com término em 01\/03\/2027, o projeto fecha cerca de 4 meses depois do previsto\.$/);
      assert.ok(meeting.attention.some(item => item.label.startsWith('Término simulado')));
      const html = render({ meeting, details: {}, endSimulation: { onSimulate() {}, startDate: onTrack.footer.startDate } });
      assert.match(html, /data-acp-end-simulation-banner/);
      assert.match(html, /simulado <strong>01\/03\/2027<\/strong>/);
      assert.match(html, /Com término simulado: <strong>/);
      assert.match(html, /Encerrar simulação/);
      // Ícone discreto ao lado da data, fora do botão que abre o detalhe do card.
      assert.match(html, /simulado <strong>01\/03\/2027<\/strong><button[^>]*aria-label="Alterar término simulado"/);
      assert.doesNotMatch(html, /<button[^>]*acp-meeting-kpi__toggle[^>]*>(?:(?!<\/button>).)*<button/);
      assert.doesNotMatch(render({ meeting, details: {} }), /data-acp-end-simulation-open/);
      const plain = model.projectMeeting(onTrack, onTrack.avancoPct, null);
      assert.match(render({ meeting: plain, details: {}, endSimulation: { onSimulate() {}, startDate: null } }),
        /projeção <strong>12\/11\/2026<\/strong><button[^>]*aria-label="Simular data de término"/);
      assert.equal(plain.time.simulation, null);
      assert.doesNotMatch(render({ meeting: plain, details: {} }), /Simulação/);
      const rental = model.projectMeeting({ ...onTrack, rentalTracking: {
        startDate: '2026-09-01', endDate: '2026-09-30', plannedDays: 30, elapsedDays: 28, remainingDays: 2, status: 'ACTIVE'
      } }, onTrack.avancoPct, '2027-03-01');
      assert.equal(rental.time.simulation, undefined);
    });

    await t.test('dias úteis previstos: só da proposta ou da divisão, e proporcionais na simulação', () => {
      const withSource = plannedSource => ({ ...onTrack, diasTrabalhados: { worked: 30, planned: plannedSource === 'CALENDAR_DAYS' ? 61 : 44, pct: 68, plannedSource } });
      assert.deepEqual(model.plannedWorkedDays(withSource('PROPOSAL')), { worked: 30, planned: 44, fromPlan: true, partial: false });
      // Sem dias úteis na proposta (Precifica), os dias corridos repetidos não viram previsão.
      assert.deepEqual(model.plannedWorkedDays(withSource('CALENDAR_DAYS')), { worked: 30, planned: null, fromPlan: false, partial: false });
      assert.equal(model.plannedWorkedDays(withSource('MIXED')).partial, true);
      // Respostas sem origem: valor igual aos dias corridos é tratado como repetição.
      assert.equal(model.plannedWorkedDays({ ...onTrack, diasTrabalhados: { worked: 30, planned: 61, pct: 49 } }).planned, null);
      assert.equal(model.plannedWorkedDays({ ...onTrack, diasTrabalhados: { worked: 30, planned: 44, pct: 68 } }).planned, 44);

      const proposal = withSource('PROPOSAL');
      const html = render({ meeting: model.projectMeeting(proposal, proposal.avancoPct), details: {} });
      // Dias corridos e dias trabalhados (datas com RDO) com o mesmo destaque, cada um com a sua barra.
      const calendarDays = html.match(/data-acp-calendar-days[^>]*>(.*?)<\/span><\/span>(?=<span[^>]*data-acp-worked-days)/)?.[1] ?? '';
      assert.match(calendarDays, /Dias corridos/);
      assert.match(calendarDays, /acp-meeting-meter/);
      const workedDays = html.match(/data-acp-worked-days[^>]*>(.*)/)?.[1] ?? '';
      assert.match(workedDays, /Dias trabalhados \(RDO\)<\/span><span class="acp-meeting-kpi__value">30<small> \/ (<!-- -->)?44<\/small>/);
      assert.match(workedDays, /acp-meeting-meter__fill is-neutral" style="width:68\.\d+%"/);
      assert.match(workedDays, /Previstos na proposta/);
      const calendar = withSource('CALENDAR_DAYS');
      assert.match(render({ meeting: model.projectMeeting(calendar, calendar.avancoPct), details: {} }), /previsão não informada na proposta/i);
      // 44 úteis em 61 corridos; simulação com 54 dias corridos no total → 39 úteis.
      const simulation = model.simulateProjectEnd(proposal, '2026-12-31', '2026-12-17');
      assert.equal(simulation.plannedWorkedDays, 39);
      assert.equal(model.simulateProjectEnd(calendar, '2026-12-31', '2026-12-17').plannedWorkedDays, null);
    });

    await t.test('prazos longos ficam legíveis', () => {
      assert.equal(model.durationLabel(1), '1 dia');
      assert.equal(model.durationLabel(59), '59 dias');
      assert.equal(model.durationLabel(90), 'cerca de 3 meses');
      assert.equal(model.durationLabel(2300), 'cerca de 6 anos');
    });
  } finally { await server.close(); }
});
