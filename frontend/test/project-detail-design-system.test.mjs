import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { detail } from './fixtures/project-detail.mjs';

const source = path => readFileSync(new URL(`../src/components/projects/${path}`, import.meta.url), 'utf8');

test('detalhe: DS preserva valores, escopo, metas e apropriação', async t => {
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false }, esbuild: { jsx: 'automatic' }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
  try {
    const model = await server.ssrLoadModule('/src/components/projects/projectDetailModel.ts');
    const visuals = await server.ssrLoadModule('/src/components/projects/ProjectDetailVisuals.tsx');
    const costs = await server.ssrLoadModule('/src/components/projects/ProjectDetailCosts.tsx');
    const { ProjectDetailPeople } = await server.ssrLoadModule('/src/components/projects/ProjectDetailPeople.tsx');
    const { ProjectDetailOverview, ProjectDetailServiceComposition } = await server.ssrLoadModule('/src/components/projects/ProjectDetailOverview.tsx');
    const story = await server.ssrLoadModule('/src/components/projects/ProjectDetailStory.tsx');
    const { ProgressHistoryChart } = await server.ssrLoadModule('/src/components/projects/ProjectDetailHistory.tsx');
    const { ProjectScopeDailyTable } = await server.ssrLoadModule('/src/components/projects/ProjectScopeDailyTable.tsx');
    const render = (Component, props) => renderToStaticMarkup(createElement(Component, props)).replaceAll('&nbsp;', ' ');
    await t.test('consumo de gastos reúne composição, maiores gastos e custos manuais', () => {
      const html = render(story.ProjectFinancialSnapshot, { data: detail, children: 'Lista de custos manuais' });
      assert.match(html, /105\.000,00/);
      assert.match(html, /Acima do previsto/);
      assert.match(html, /Composição das propostas/);
      assert.match(html, /PROP-ADICIONAL-4069/);
      assert.match(html, /Maiores gastos/);
      assert.match(html, /Hospedagem/);
      assert.match(html, /Lista de custos manuais/);
      assert.ok(html.indexOf('Composição das propostas') < html.indexOf('Maiores gastos'));
      assert.ok(html.indexOf('Maiores gastos') < html.indexOf('Lista de custos manuais'));
      const editable = render(story.ProjectFinancialSnapshot, { data: detail, onViewAdditionalContribution() {} });
      assert.match(editable, /Ver contribuição da proposta adicional PROP-ADICIONAL-4069/);
      assert.equal((editable.match(/>Ver contribuição<\/span>/g) ?? []).length, 1);
      const excluded = render(story.ProjectFinancialSnapshot, { data: { ...detail, budgetBreakdown: {
        ...detail.budgetBreakdown, additionals: [{ ...detail.budgetBreakdown.additionals[0],
          salePrice: null, plannedTotalCost: null, expectedProfit: null, taxes: null }]
      } }, onViewAdditionalContribution() {} });
      assert.match(excluded, /Ver contribuição da proposta adicional PROP-ADICIONAL-4069/);
      const noBudget = render(story.ProjectFinancialSnapshot, { data: { ...detail, consumo: { ...detail.consumo, previsto: null }, maoDeObra: { ...detail.maoDeObra, custo: null }, maioresGastos: [] } });
      assert.match(noBudget, /75\.000,00/);
      assert.match(noBudget, /Sem gastos registrados/);
      assert.doesNotMatch(noBudget, /NaN|Infinity/);
    });
    await t.test('impostos continuam usando a base recebida da API sem recalcular tributos', () => {
      const html = render(costs.ProjectDetailTaxes, { data: detail });
      for (const value of ['130.000,00', '150.000,00', '12.500,00', '2.500,00', '7.150,00']) assert.ok(html.includes(value), value);
      assert.match(html, /Faturado Omie \(2 documentos\)/);
      assert.equal(render(costs.ProjectDetailTaxes, { data: { ...detail, presumedProfitTaxes: null } }), '');
    });
    await t.test('metas, horas e progresso mantém quantidade exata mesmo acima de 100%', () => {
      const hours = render(visuals.WorkedHoursMetric, { data: detail.workedHours });
      assert.match(hours, /260h \/ 400h · 65%/); assert.match(hours, /width:55%/); assert.match(hours, /width:10%/);
      assert.match(hours, /HE 40h/); assert.match(hours, /4 colab/);
      for (const [status, label] of [['REQUIRED', '125 m/semana'], ['OVERDUE', 'Prazo vencido'], ['DUE_TODAY', 'Concluir hoje'], ['COMPLETED', 'Meta concluída']]) {
        assert.ok(render(visuals.RequiredWeeklyProgressCard, { target: { ...detail.requiredWeeklyProgress, status } }).includes(label));
      }
      const physicalTarget = { ...detail.requiredWeeklyProgress, services: [{
        ...detail.requiredWeeklyProgress.services[0], systems: [
          { systemType: 'SISTEMA', unit: 'UN', requiredQtyPerWeek: 3 },
          { systemType: 'OLEO', unit: 'L', requiredQtyPerWeek: 250 }
        ]
      }] };
      assert.equal(model.weeklyPhysicalProgress(physicalTarget), '3 unidades/semana · 250 L de óleo/semana');
      assert.equal(model.SERVICE_LABELS.LIMPEZA_MECANICA, 'Limpeza mecânica');
      assert.match(render(visuals.PlannedScopeView, { scope: detail.plannedScope }), /Limpeza química/);
      assert.match(render(visuals.PlannedScopeView, {}), /Nenhum escopo cadastrado/);
      assert.match(render(ProgressHistoryChart, { points: detail.progressHistory }), /acp-detail-history-line/);
      assert.match(render(ProgressHistoryChart, { points: detail.progressHistory }), /acp-detail-history-bar/);
      assert.match(render(ProgressHistoryChart, { points: [{ date: 'inválida', progressPct: 30 }] }), /Sem histórico/);
    });
    await t.test('tabela de avanço diário ordena os lançamentos e calcula incrementos do recorte', () => {
      const html = render(ProjectScopeDailyTable, { filterLabel: 'Tubulação', points: [
        { date: '2026-09-01', progressPct: 10, services: [{ serviceType: 'LIMPEZA_QUIMICA', progressPct: 10, quantities: [{ unit: 'M', realizedQty: 100 }] }] },
        { date: '2026-09-03', progressPct: 35, services: [{ serviceType: 'LIMPEZA_QUIMICA', progressPct: 35, quantities: [{ unit: 'M', realizedQty: 350 }] }] }
      ] });
      assert.match(html, /Avanço diário do escopo/);
      assert.match(html, /<details class="acp-scope-daily__details" open=""/);
      assert.match(html, /Últimos lançamentos primeiro/);
      assert.match(html, /· Tubulação/);
      assert.ok(html.indexOf('03\/09\/2026') < html.indexOf('01\/09\/2026'));
      assert.match(html, /Total \(m\)/);
      assert.match(html, /250/);
      assert.match(html, /35%/);
      assert.match(html, /Limpeza química/);
      assert.doesNotMatch(html, /p\.p\./);
      const mixed = render(ProjectScopeDailyTable, { points: [
        { date: '2026-09-01', progressPct: 10, services: [
          { serviceType: 'LIMPEZA_QUIMICA', progressPct: 10, quantities: [{ unit: 'UN', realizedQty: 2 }] },
          { serviceType: 'FILTRAGEM', progressPct: 10, quantities: [{ unit: 'L', realizedQty: 100 }] }
        ] },
        { date: '2026-09-02', progressPct: 30, services: [
          { serviceType: 'LIMPEZA_QUIMICA', progressPct: 30, quantities: [{ unit: 'UN', realizedQty: 3 }] },
          { serviceType: 'FILTRAGEM', progressPct: 30, quantities: [{ unit: 'L', realizedQty: 250 }] }
        ] }
      ] });
      assert.match(mixed, /Unidades executadas/);
      assert.match(mixed, /Filtragem \(L de óleo\)/);
      assert.doesNotMatch(mixed, /Óleo filtrado/);
      assert.doesNotMatch(mixed, /Total \(L de óleo\)/);
      assert.match(mixed, /Executado no dia/);
      assert.match(mixed, /Avanço acumulado/);
      assert.match(mixed, /1 unidade/);
      assert.match(mixed, /150 L/);
      assert.doesNotMatch(mixed, /<summary>Ver por serviço<\/summary>/);
      assert.doesNotMatch(mixed, /p\.p\./);
      const multipleLitres = render(ProjectScopeDailyTable, { points: [{
        date: '2026-09-02', progressPct: 20, services: [
          { serviceType: 'FILTRAGEM', quantities: [{ unit: 'L', realizedQty: 150 }] },
          { serviceType: 'FLUSHING', quantities: [{ unit: 'L', realizedQty: 50 }] }
        ]
      }] });
      assert.match(multipleLitres, /Total \(L de óleo\)/);
      assert.match(multipleLitres, /Litros executados/);
      const sharedUnit = render(ProjectScopeDailyTable, { points: [
        { date: '2026-09-01', progressPct: 10, services: [
          { serviceType: 'LIMPEZA_QUIMICA', progressPct: 10, quantities: [{ unit: 'M', realizedQty: 100 }] },
          { serviceType: 'TESTE_PRESSAO', progressPct: 10, quantities: [{ unit: 'M', realizedQty: 50 }] }
        ] },
        { date: '2026-09-02', progressPct: 20, services: [
          { serviceType: 'LIMPEZA_QUIMICA', progressPct: 20, quantities: [{ unit: 'M', realizedQty: 150 }] },
          { serviceType: 'TESTE_PRESSAO', progressPct: 20, quantities: [{ unit: 'M', realizedQty: 70 }] }
        ] }
      ] });
      assert.match(sharedUnit, /Metros executados/);
      assert.match(sharedUnit, /70 m/);
      assert.match(sharedUnit, /<summary>Ver por serviço<\/summary>/);
      assert.match(sharedUnit, /<dd>50 m<\/dd>/);
      assert.match(sharedUnit, /<dd>20 m<\/dd>/);
      assert.match(render(ProjectScopeDailyTable, { points: [] }), /Ainda não há avanço diário/);
      const withoutQuantity = render(ProjectScopeDailyTable, { points: [{ date: '2026-09-01', progressPct: 10 }] });
      assert.match(withoutQuantity, /Sem quantitativos de execução/);
      const dayWithoutQuantity = render(ProjectScopeDailyTable, { points: [
        { date: '2026-09-01', progressPct: 10, services: [{ serviceType: 'LIMPEZA_QUIMICA', progressPct: 10, quantities: [{ unit: 'M', realizedQty: 100 }] }] },
        { date: '2026-09-02', progressPct: 15, services: [] }
      ] });
      assert.match(dayWithoutQuantity, /Sem produção física medida neste dia/);
    });
    await t.test('gráfico da Reframax rejeita o ano 0027 e mantém pontos distribuídos em 2026', () => {
      const html = render(ProgressHistoryChart, { points: [
        { date: '0027-10-08', progressPct: 1 },
        { date: '2026-07-25', progressPct: 3.5 },
        { date: '2026-08-01', progressPct: 12.4 },
        { date: '2026-10-09', progressPct: 106.9 }
      ] });
      assert.doesNotMatch(html, /0027/);
      assert.match(html, /Avanço de 25\/07 até 09\/10/);
      const positions = [...html.matchAll(/class="acp-detail-history-dot" cx="([^"]+)"/g)].map(([, x]) => Number(x));
      assert.equal(positions.length, 3);
      assert.ok(positions[1] > positions[0] + 10);
      assert.ok(positions[2] > positions[1] + 100);
      assert.match(render(ProgressHistoryChart, { points: [{ date: '0027-10-08', progressPct: 1 }] }), /Sem histórico/);
      assert.equal(model.fmtShortDate('2026-07-06'), '06/07');
      assert.equal(model.fmtShortDate('2026-10-09'), '09/10');
    });
    await t.test('último RDO e histórico preservam a data da API em qualquer fuso', () => {
      const originalTimezone = process.env.TZ;
      const dates = [
        ['2026-10-16', '16/10/2026'],
        ['2026-10-16T00:00:00.000Z', '16/10/2026'],
        ['2026-10-01T00:00:00.000Z', '01/10/2026'],
        ['2027-01-01T00:00:00.000Z', '01/01/2027'],
        ['2024-02-29T00:00:00.000Z', '29/02/2024'],
        ['2026-10-16T23:30:00.000Z', '16/10/2026']
      ];
      try {
        for (const timezone of ['America/Sao_Paulo', 'UTC', 'Pacific/Kiritimati']) {
          process.env.TZ = timezone;
          for (const [iso, expected] of dates) {
            assert.equal(model.fmtDate(iso), expected, `${timezone}: ${iso}`);
            assert.equal(model.fmtShortDate(iso), expected.slice(0, 5), `${timezone}: ${iso}`);
          }
          for (const value of [undefined, null, '', 'inválida', '2026-10-16Tinválida']) {
            assert.equal(model.fmtDate(value), '—');
            assert.equal(model.fmtShortDate(value), '—');
          }
          const time = render(story.ProjectReportsDetail, { data: {
            ...detail,
            header: { ...detail.header, lastRdoDate: '2026-10-16T00:00:00.000Z' },
            ultimosDias: [{ ...detail.ultimosDias[0], date: '2026-10-16T00:00:00.000Z' }]
          } });
          assert.match(time, /Último RDO<\/span><strong>16\/10\/2026<\/strong>/);
          assert.match(time, /16\/10\/2026: Trabalhado/);
          const chart = render(ProgressHistoryChart, { points: [
            { date: '2026-09-30T00:00:00.000Z', progressPct: 10 },
            { date: '2026-10-01T00:00:00.000Z', progressPct: 20 }
          ] });
          assert.match(chart, /Avanço de 30\/09 até 01\/10/);
          assert.match(chart, /Dia: 01\/10\/2026/);
        }
      } finally {
        if (originalTimezone === undefined) delete process.env.TZ;
        else process.env.TZ = originalTimezone;
      }
    });
    await t.test('gráfico e composição usam o recorte real sem recriar a visão geral', () => {
      const chart = render(ProjectDetailOverview, { progressHistory: detail.progressHistory, filterLabel: 'Tubulação' });
      assert.match(chart, /Histórico do avanço/);
      assert.match(chart, /Acumulado · Tubulação/);
      assert.match(chart, /Avanço de 01\/09 até 09\/09/);
      assert.doesNotMatch(chart, /Visão geral|Leitura rápida|Ritmo necessário/);
      assert.match(render(ProjectDetailOverview, { progressHistory: [], filterLabel: '' }), /Sem histórico/);
      const html = render(ProjectDetailServiceComposition, { target: detail.requiredWeeklyProgress });
      for (const value of ['625 m', 'de 1.000 m previstos', 'Limpeza química', 'Composição do avanço']) assert.ok(html.includes(value), value);
      const legacyScope = render(ProjectDetailServiceComposition, { fallbackServices: [{ serviceType: 'FILTRAGEM', weight: 100, executionPct: 40, systems: [{ systemType: 'OLEO', unit: 'L', plannedQty: 5000, realizedQty: 2000, pct: 40 }] }] });
      assert.match(legacyScope, /Filtragem/);
      assert.match(legacyScope, /2\.000 L/);
      assert.match(legacyScope, /de 5\.000 L previstos/);
      const over = render(ProjectDetailServiceComposition, { target: { ...detail.requiredWeeklyProgress, services: [{ ...detail.requiredWeeklyProgress.services[0], executionPct: 108 }] } });
      assert.match(over, /108%/);
      assert.match(over, /width:100%/);
      const empty = render(ProjectDetailServiceComposition, {});
      assert.match(empty, /Ainda não há composição de avanço/);
      assert.doesNotMatch(empty, /NaN|Infinity/);
    });
    await t.test('resumo em unidades mostra cada equipamento cadastrado com quantidade e avanço', () => {
      const html = render(ProjectDetailServiceComposition, {
        data: detail, progressPct: 60, filterLabel: '', teamCount: 2, deviationCount: null,
        target: { status: 'UNAVAILABLE', services: [{
          serviceType: 'LIMPEZA_QUIMICA', executionPct: 60, systems: [
            { projectSystemId: 's1', equipment: 'Bomba de alimentação', systemName: 'Circuito A', systemType: 'SISTEMA', unit: null, plannedQty: 3, realizedQty: 2 },
            { projectSystemId: 's2', equipment: 'Bomba de alimentação', systemName: 'Circuito B', systemType: 'SISTEMA', unit: null, plannedQty: 2, realizedQty: 1 },
            { projectSystemId: 's3', equipment: 'Filtro principal', systemName: 'Circuito C', systemType: 'SISTEMA', unit: null, plannedQty: 1, realizedQty: 1 }
          ]
        }] }
      });
      assert.match(html, /Bomba de alimentação/);
      assert.match(html, /3 unidades/);
      assert.match(html, /de 5 unidades previstas/);
      assert.match(html, /60%/);
      assert.match(html, /Filtro principal/);
      assert.match(html, /1 unidade/);
      assert.match(html, /de 1 unidade prevista/);
      const serviceCards = [...html.matchAll(/class="([^"]+)"/g)]
        .filter(([, classes]) => classes.split(' ').includes('acp-overview-service'));
      assert.equal(serviceCards.length, 2);
    });
    await t.test('resumo de missões mescladas mostra equipamento em unidades e serviço em metros', () => {
      const html = render(ProjectDetailServiceComposition, {
        data: detail, progressPct: 45, filterLabel: '', teamCount: 2, deviationCount: null,
        fallbackProgress: { hasScope: true, progressPct: 45, scopeGroups: [{
          scopeName: 'Principal', services: [{ serviceType: 'LIMPEZA_QUIMICA', executionPct: 45, systems: [
            { projectSystemId: 's1', equipment: 'Bomba de alimentação', systemName: 'Circuito A', systemType: 'SISTEMA', unit: null, plannedQty: 5, realizedQty: 2 },
            { systemType: 'TUBULACAO', unit: 'M', plannedQty: 100, realizedQty: 50 }
          ] }]
        }], services: [] }
      });
      assert.match(html, /Escopo: Principal/);
      assert.match(html, /Bomba de alimentação/);
      assert.match(html, /2 unidades/);
      assert.match(html, /de 5 unidades previstas/);
      assert.match(html, /40%/);
      assert.match(html, /50 m/);
      assert.match(html, /de 100 m previstos/);
      assert.match(html, /50%/);
      assert.doesNotMatch(html, /Ainda não há composição de avanço/);
    });
    await t.test('painéis de prazo, tempo e finanças usam dados da API sem inventar status', () => {
      const timeline = render(story.ProjectTimelineCard, { data: detail });
      assert.match(timeline, /2 dias antes do previsto/);
      assert.match(timeline, /30\/09\/2026/);
      const divisionTimeline = render(story.ProjectTimelineCard, { data: {
        ...detail,
        division: { key: 'escopo-a', startDate: '2026-09-10', endDate: '2026-10-03', mobilizationDate: '2026-09-04' },
        footer: { mobilizationDate: '2026-09-04', startDate: '2026-09-10', expectedEndDate: '2026-10-03', projectedEndByPace: null }
      } });
      assert.match(divisionTimeline, /Linha do tempo da divisão/);
      assert.match(divisionTimeline, /Mobilização do escopo<\/span><strong>04\/09\/2026/);
      assert.match(divisionTimeline, /Início do escopo<\/span><strong>10\/09\/2026/);
      assert.match(divisionTimeline, /Fim do escopo<\/span><strong>03\/10\/2026/);
      assert.doesNotMatch(divisionTimeline, /30\/08\/2026|01\/09\/2026|30\/09\/2026/);
      const noScopeEnd = render(story.ProjectTimelineCard, { data: {
        ...detail, division: { key: 'escopo-a', startDate: '2026-09-10', endDate: null, mobilizationDate: null }
      } });
      assert.match(noScopeEnd, /Fim do escopo<\/span><strong>—/);
      assert.match(noScopeEnd, /Mobilização do escopo<\/span><strong>—/);
      assert.match(noScopeEnd, /Início do escopo<\/span><strong>10\/09\/2026/);
      // Prazo: linha do tempo, dias e horas; as assinaturas ficam no detalhe de Relatórios.
      const time = render(story.ProjectTimeDetail, { data: detail, onOpenStandbyHistory() {} });
      assert.match(time, /2 dias antes do previsto/);
      assert.match(time, /9 \/ 30/);
      assert.match(time, /260h/);
      assert.match(time, /1 dia/);
      assert.match(time, /Dias úteis/);
      assert.equal((time.match(/class="acp-story-time-item"/g) ?? []).length, 6);
      assert.match(time, /Pausas por nossa conta/);
      assert.doesNotMatch(time, /RDOs assinados|Últimos dias/);
      assert.match(time, /acp-story-hours-meter/);
      assert.match(time, /Normais 220h/);
      assert.match(time, /HE 40h/);
      assert.match(time, /width:55%/);
      assert.match(time, /width:10%/);
      assert.doesNotMatch(time, /Horas extras totais/);
      assert.match(time, /Ver histórico de standby/);
      assert.doesNotMatch(render(story.ProjectTimeDetail, { data: detail }), /Ver histórico de standby/);
      // Simulação de término (feita no card Prazo): a linha do tempo troca a projeção pela data simulada.
      const simulated = render(story.ProjectTimeDetail, { data: detail, simulation: {
        date: '2026-10-10', paceEnd: detail.footer.projectedEndByPace, remainingDays: 20, totalDays: 39, requiredPctPerWeek: 2.5, currentPctPerWeek: 3
      } });
      assert.match(simulated, /Término simulado<\/span><strong>10\/10\/2026/);
      assert.match(simulated, /Simulação: 10 dias após a data prevista\. Pelo ritmo, a projeção seria 28\/09\/2026\./);
      assert.match(simulated, /precisa de 2,5 p\.p\.\/semana \(atual: 3 p\.p\.\/semana\)/);
      assert.doesNotMatch(time, /Término simulado/);
      const rental = render(story.ProjectTimeDetail, { data: { ...detail, rentalTracking: {
        startDate: '2026-09-01', endDate: '2026-09-30', plannedDays: 30, elapsedDays: 9, remainingDays: 21, status: 'ACTIVE'
      } } });
      assert.match(rental, /Período da locação/);
      assert.match(rental, /Dias de locação<\/span><strong>9 \/ 30/);
      const reports = render(story.ProjectReportsDetail, { data: detail, reportsAction: createElement('button', null, 'Ver relatórios') });
      assert.match(reports, /RDOs assinados<\/span><strong>5 \/ 8/);
      assert.match(reports, /Assinados \/ total de RDOs/);
      assert.match(reports, /Aguardando assinatura<\/span><strong>3</);
      assert.match(reports, /Último RDO<\/span><strong>09\/09\/2026/);
      const zeroRdos = render(story.ProjectReportsDetail, { data: { ...detail, rdoSignatures: { signed: 0, total: 0 } } });
      assert.match(zeroRdos, /RDOs assinados<\/span><strong>0 \/ 0/);
      assert.match(reports, /Últimos dias/);
      assert.match(reports, /acp-story-time-bar/);
      for (const status of ['green', 'yellow', 'red']) assert.match(reports, new RegExp(`acp-story-time-segment ${status}`));
      assert.match(reports, /09\/09\/2026: Parado/);
      assert.match(reports, /Ver relatórios/);
      const withoutReports = render(story.ProjectReportsDetail, { data: { ...detail, ultimosDias: [] } });
      assert.match(withoutReports, /Sem relatórios de execução/);
      assert.doesNotMatch(withoutReports, /acp-story-time-bar/);
      const costs = render(story.ProjectFinancialSnapshot, { data: detail });
      assert.match(costs, /R\$\s105\.000,00/);
      const meetingStatus = render(story.ProjectFinancialSnapshot, { data: detail, status: { tone: 'warning', label: 'À frente do avanço' } });
      assert.match(meetingStatus, /acp-story-status is-warning">À frente do avanço/);
      assert.doesNotMatch(meetingStatus, /Acima do previsto/);
      assert.match(costs, /R\$\s5\.000,00 acima do previsto/);
      for (const value of ['Compras Omie', 'Estoque', 'Custos manuais', 'Mão de obra']) assert.ok(costs.includes(value), value);
      const billing = render(story.ProjectBillingSnapshot, { data: detail });
      assert.match(billing, /R\$\s130\.000,00/);
      assert.match(billing, /Documentos/);
      const withoutDates = render(story.ProjectTimelineCard, { data: { ...detail, footer: { mobilizationDate: null, startDate: null, expectedEndDate: null, projectedEndByPace: null } } });
      assert.match(withoutDates, /Sem projeção comparável/);
      assert.doesNotMatch(withoutDates, /NaN|Infinity/);
    });
    await t.test('ponto e RDO abrem suas origens; estimativa não compõe os totais do ponto', () => {
      const html = render(ProjectDetailPeople, { data: detail, isGroup: false, onSelect() {} });
      assert.match(html, /Conferir os dias apropriados de João/);
      assert.match(html, /acp-detail-report-hours-trigger[^]*24h · RDO/);
      assert.match(html, /não compõe os totais do ponto/);
      assert.match(html, /já está incluído nas horas e no custo total/);
      assert.match(html, /1\.800,00/); assert.match(html, /400,00 do custo/);
      const group = render(ProjectDetailPeople, { data: detail, isGroup: true, onSelect() {} });
      assert.match(group, /Jornada sem sobreposição/); assert.match(group, /8h em sobreposição/);
      assert.match(render(ProjectDetailPeople, { data: { ...detail, colaboradores: [] }, isGroup: false, onSelect() {} }), /Nenhum colaborador/);
    });
    await t.test('estimativa RDO aparece sem ponto em tabela e cartões, sem alterar os totais', () => {
      for (const horasApropriadas of [null, 0]) {
        const collaborator = {
          ...detail.colaboradores[1], horas: 8.8, horasApropriadas,
          custoEstimadoRdo: 300, custoHoraEstimadoRdo: 300 / 8.8
        };
        const data = { ...detail, colaboradores: [collaborator] };
        const before = JSON.stringify(data);
        const tree = ProjectDetailPeople({ data, isGroup: false, onSelect() {}, onSelectRates() {} });
        const table = tree.props.children.props.children.find(node => node?.props?.ariaLabel === 'Colaboradores na obra');
        for (const layout of ['responsive', 'cards']) {
          const html = render(table.type, { ...table.props, layout });
          assert.match(html, /300,00/);
          assert.match(html, /34,09\/h/);
          assert.equal([...html.matchAll(/>Estimativa RDO</g)].length, 2);
        }
        const html = render(ProjectDetailPeople, { data, isGroup: false, onSelect() {}, onSelectRates() {} });
        assert.match(html, /não compõe os totais do ponto/);
        assert.equal(JSON.stringify(data), before);
      }
    });
    await t.test('apropriação do ponto prevalece sobre estimativa RDO em tabela e cartões', () => {
      const collaborator = { ...detail.colaboradores[0], custoEstimadoRdo: 9999, custoHoraEstimadoRdo: 777 };
      const tree = ProjectDetailPeople({ data: { ...detail, colaboradores: [collaborator] }, isGroup: false, onSelect() {}, onSelectRates() {} });
      const table = tree.props.children.props.children.find(node => node?.props?.ariaLabel === 'Colaboradores na obra');
      for (const layout of ['responsive', 'cards']) {
        const html = render(table.type, { ...table.props, layout });
        assert.match(html, /1\.800,00/);
        assert.match(html, /50,00\/h/);
        assert.doesNotMatch(html, /9\.999,00|777,00|Estimativa RDO/);
      }
    });
    await t.test('sem ponto e sem estimativa os custos continuam ausentes em tabela e cartões', () => {
      const collaborator = { ...detail.colaboradores[1], custoEstimadoRdo: null, custoHoraEstimadoRdo: null };
      const tree = ProjectDetailPeople({ data: { ...detail, colaboradores: [collaborator] }, isGroup: false, onSelect() {}, onSelectRates() {} });
      const table = tree.props.children.props.children.find(node => node?.props?.ariaLabel === 'Colaboradores na obra');
      for (const layout of ['responsive', 'cards']) {
        const html = render(table.type, { ...table.props, layout });
        assert.doesNotMatch(html, /R\$|Estimativa RDO/);
        assert.ok([...html.matchAll(/>—</g)].length >= 2);
      }
    });
    await t.test('gatilhos DS preservam a fonte POINT/REPORT do diálogo da main', () => {
      const selected = [];
      const tree = ProjectDetailPeople({ data: detail, isGroup: false, onSelect: (collaborator, origin) => selected.push([collaborator.id, origin]) });
      const table = tree.props.children.props.children.find(node => node?.props?.ariaLabel === 'Colaboradores na obra');
      const hours = table.props.columns.find(column => column.key === 'hours').render;
      const point = detail.colaboradores.find(item => item.horasApropriadas > 0);
      const report = detail.colaboradores.find(item => !item.horasApropriadas && item.horas > 0);
      assert.ok(point); assert.ok(report);
      hours(point).props.onClick();
      hours(report).props.onClick();
      assert.deepEqual(selected, [[point.id, 'POINT'], [report.id, 'REPORT']]);
      const main = source('ProjectDetailDashboard.tsx');
      assert.match(main, /setHoursDetail\(\{ collaborator, source \}\)/);
      assert.match(main, /source=\{hoursDetail\?\.source\}/);
    });
    await t.test('formulário monetário preserva formato brasileiro, limites, payload e erros', async () => {
      assert.equal(model.formatBrlCurrencyInput('123456'), 'R$ 1.234,56');
      const input = { description: '  Frete  ', amount: 'R$ 1.234,56', costDate: '', note: '  ' };
      assert.deepEqual(model.manualCostFormValuesToPayload(input), { description: 'Frete', amount: 1234.56, costDate: null, note: null });
      assert.equal(model.manualCostFormSchema.safeParse(input).success, true);
      for (const patch of [{ amount: '0' }, { amount: '' }, { amount: '999999999999' }, { description: '' }, { description: 'x'.repeat(121) }, { note: 'x'.repeat(501) }, { costDate: 'inválida' }]) {
        assert.equal(model.manualCostFormSchema.safeParse({ ...input, ...patch }).success, false);
      }
      const result = await model.manualCostFormResolver({ ...input, amount: '0' });
      assert.equal(result.errors.amount.message, 'Informe um valor maior que zero.');
    });
    await t.test('painel do projeto em abas e avanço diário limitado aos últimos lançamentos', async () => {
      const { ProjectDetailTabs } = await server.ssrLoadModule('/src/components/projects/ProjectDetailTabs.tsx');
      const tabs = [
        { key: 'team', label: 'Equipe', count: 2, content: 'Tabela de colaboradores' },
        { key: 'daily', label: 'Avanço diário', content: 'Tabela diária' }
      ];
      const closed = render(ProjectDetailTabs, { tabs, selected: null, onSelect() {} });
      assert.match(closed, /role="tablist"/);
      assert.match(closed, /Escolha uma aba para abrir/);
      assert.doesNotMatch(closed, /role="tabpanel"|Tabela de colaboradores|aria-controls/);
      assert.match(closed, /tabindex="0"[^>]*data-acp-detail-tab="team"/);
      const open = render(ProjectDetailTabs, { tabs, selected: 'daily', onSelect() {} });
      assert.match(open, /role="tabpanel"/);
      assert.match(open, /Tabela diária/);
      assert.doesNotMatch(open, /Tabela de colaboradores/);
      assert.match(open, /aria-selected="true" aria-controls="[^"]+" tabindex="0" data-acp-detail-tab="daily"/);
      assert.match(open, /Equipe<span class="acp-detail-tabs__count">2<\/span>/);

      const points = Array.from({ length: 20 }, (_, index) => ({
        date: `2026-09-${String(index + 1).padStart(2, '0')}`, progressPct: (index + 1) * 5,
        services: [{ serviceType: 'LIMPEZA_QUIMICA', progressPct: (index + 1) * 5, quantities: [{ unit: 'M', realizedQty: (index + 1) * 10 }] }]
      }));
      const limited = render(ProjectScopeDailyTable, { points, limit: 14 });
      assert.equal((limited.match(/<tr>/g) ?? []).length - 1, 14);
      assert.match(limited, /Últimos 14 de 20 lançamentos/);
      assert.match(limited, /Ver todos os 20 lançamentos/);
      assert.match(limited, /20\/09\/2026/);
      assert.doesNotMatch(limited, /06\/09\/2026/);
      // O incremento do lançamento mais antigo exibido continua relativo ao dia anterior oculto.
      assert.match(limited, /07\/09\/2026[\s\S]*?>10 m</);
      const full = render(ProjectScopeDailyTable, { points });
      assert.equal((full.match(/<tr>/g) ?? []).length - 1, 20);
      assert.doesNotMatch(full, /Ver todos/);
    });
  } finally { await server.close(); }
});

test('detalhe: estados e fronteira DS incluem cronograma e preservam diálogos de apoio', () => {
  const main = source('ProjectDetailDashboard.tsx');
  assert.match(main, /className="fv-ds acp-detail"/);
  assert.match(main, /Os dados exibidos podem estar desatualizados/);
  for (const state of ['planningContext', 'qualityDeviationQueries', 'projectNotesLoadError']) assert.ok(main.includes(state));
  assert.match(main, /acompanhamentoRefreshQueryOptions/);
  assert.match(main, /if \(!canManageManualCosts \|\| isGroup \|\| createManualCostMutation.isPending\) return/);
  assert.match(main, /if \(!canManageProjectNotes \|\| !activeNoteProjectId \|\| !content \|\| createProjectNoteMutation.isPending\) return/);
  assert.doesNotMatch(main, /mini-btn|page-card|className="badge|<input\b|<textarea\b/);
  // Propostas e PDFs: botão no card do cabeçalho, fora da cópia de apresentação.
  assert.match(main, /\{!data\.presentation \? <div className="acp-detail-header-actions">\s*<ProjectProposalsButton/);
  const proposals = source('ProjectProposalsDialog.tsx');
  assert.match(proposals, /appearance="design-system"/);
  assert.match(proposals, /downloadCommercialAppDocument/);
  assert.match(proposals, /downloadProjectProposalDocument/);
  assert.match(proposals, /rel="noopener noreferrer"/);
  // SharePoint: pasta informada pelo PrismaCRM; some quando a integração não está configurada.
  assert.match(proposals, /downloadProjectSharePointProposal/);
  assert.match(proposals, /data\?\.status === 'NOT_CONFIGURED'\) return null/);
  for (const dialog of ['ProjectRomaneiosDialog.tsx', 'ProjectStandbyHistoryDialog.tsx']) {
    assert.match(source(dialog), /appearance="design-system"/);
  }
  assert.match(main, /<ProjectReportsDialog/);
  assert.match(main, /<ProjectDetailOverview/);
  // A linha do tempo voltou dentro do detalhe do card Prazo (resumo de reunião).
  assert.match(main, /<ProjectTimeDetail /);
  assert.doesNotMatch(main, /<ProjectTimelineCard|<ProjectTimeSnapshot|Prazos com contexto/);
  assert.match(main, /<ProjectScopeDialog/);
  assert.match(source('ProjectScopeDialog.tsx'), /<PlannedScopeView/);
  assert.doesNotMatch(main, /Conferir cálculo de dias e horas|Detalhar metas e composição do avanço/);
  assert.match(source('ProjectDetailOverview.tsx'), /id="acp-progress"/);
  assert.match(main, /<ProjectFinancialSnapshot data=\{data\}[\s\S]*data-acp-manual-costs[\s\S]*<\/ProjectFinancialSnapshot>/);
  assert.doesNotMatch(main, /acp-detail-deep-dive--costs|Detalhar despesas, lançamentos e maiores gastos/);
  assert.match(main, /scheduleRef.current\?\.save\(\)/);
  assert.match(main, /appearance="design-system" size="lg"/);
  assert.doesNotMatch(source('ProjectDetailDashboard.ds.css'), /#[\da-f]{3,8}\b|rgba?\(|!important|--control-height-md/i);
});
