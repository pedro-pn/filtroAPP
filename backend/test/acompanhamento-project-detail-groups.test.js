import assert from 'node:assert/strict';
import { test } from 'node:test';

import { combineRecentDays, groupProjectDetails, groupProgressProjection } from '../src/lib/acompanhamento/project-detail-groups.js';

function group() {
  return {
    id: 'g1',
    name: 'Cliente A - 1001 + 1002',
    status: 'ACTIVE',
    members: [
      { projectId: 'p1', order: 0, project: { id: 'p1', code: '1001', name: 'A', clientName: 'Cliente A', clientCnpj: '11222333000144' } },
      { projectId: 'p2', order: 1, project: { id: 'p2', code: '1002', name: 'B', clientName: 'Cliente A', clientCnpj: '11222333000144' } }
    ]
  };
}

function detail(overrides = {}) {
  return {
    header: {
      code: overrides.code ?? '1001',
      clientName: overrides.clientName ?? 'Cliente A',
      clientCnpj: overrides.clientCnpj ?? '11222333000144',
      proposalCode: overrides.proposalCode ?? 'PROP-1',
      lastRdoDate: overrides.lastRdoDate ?? '2026-07-10T00:00:00.000Z',
      segment: overrides.segment ?? 'Industria'
    },
    alerts: overrides.alerts ?? [],
    avancoMethod: overrides.avancoMethod ?? 'RDO',
    diasCorridos: overrides.diasCorridos ?? { elapsed: 4, planned: 10, pct: 40 },
    diasTrabalhados: overrides.diasTrabalhados ?? { worked: 3, planned: 8, pct: 38 },
    rdoSignatures: overrides.rdoSignatures ?? { signed: 2, total: 3 },
    consumo: overrides.consumo ?? {
      gasto: 50,
      omie: 40,
      pago: 30,
      previstoPagar: 10,
      estoque: 10,
      manual: 0,
      previsto: 100,
      pct: 50
    },
    faturamento: overrides.faturamento ?? { previsto: 120, realizado: 80, notas: 1 },
    maoDeObra: overrides.maoDeObra ?? {
      custo: 20,
      custoBase: 18,
      horas: 5,
      periodStart: '2026-07-01T00:00:00.000Z',
      periodEnd: '2026-07-31T00:00:00.000Z'
    },
    presumedProfitTaxes: overrides.presumedProfitTaxes ?? { outOfInvoiceTaxTotal: 7, invoiceTaxTotal: 3, basisSource: 'EXPECTED_SALE' },
    workedHours: overrides.workedHours ?? {
      normalWorkedHours: 8,
      overtimeWorkedHours: 2,
      totalWorkedHours: 10,
      plannedNormalHours: 16,
      plannedOvertimeHours: 4,
      plannedTotalHours: 20,
      normalPct: 40,
      overtimePct: 10,
      totalPct: 50,
      roleCounts: [{ roleName: 'Operador', collaboratorCount: 1, usedHours: 10, pctOfPlannedTotal: 50 }]
    },
    maioresGastos: overrides.maioresGastos ?? [{ categoria: 'Quimicos', total: 30 }],
    manualCosts: overrides.manualCosts ?? [],
    avancoPct: overrides.avancoPct ?? 50,
    progressHistory: overrides.progressHistory ?? [],
    dailyProgressHistory: overrides.dailyProgressHistory ?? [],
    standby: overrides.standby ?? { count: 1, minutes: 60 },
    ultimosDias: overrides.ultimosDias ?? [
      { date: '2026-07-09', status: 'TRABALHADO', workedMinutes: 480, standbyMinutes: 0 }
    ],
    overtimeMinutes: overrides.overtimeMinutes ?? 120,
    colaboradores: overrides.colaboradores ?? [{
      name: 'Ana',
      role: 'Operador',
      horas: 5,
      horasLancadas: 5,
      horasApropriadas: 3,
      horasDeslocamento: 1,
      diasApropriados: [{
        data: '2026-07-09', horas: 3, horasNormais: 3, horasExtras: 0, emViagem: true,
        rdos: [{ numero: 4, projetoId: 'p1', projetoCodigo: '1001' }]
      }],
      sobreposicaoHoras: 0,
      horasRelatoriosPorData: [{ data: '2026-07-09', horas: 5 }],
      custo: 20,
      custoHora: 20 / 3,
      custoDeslocamento: 6
    }],
    equipamentos: overrides.equipamentos ?? [{ name: 'Bomba', days: 3, since: '2026-07-07T00:00:00.000Z' }],
    footer: overrides.footer ?? {
      mobilizationDate: '2026-06-30T00:00:00.000Z',
      startDate: '2026-07-01T00:00:00.000Z',
      expectedEndDate: '2026-07-11T00:00:00.000Z',
      projectedEndByPace: '2026-07-20T00:00:00.000Z'
    }
  };
}

test('grupo preserva o vínculo do colaborador e mantém homônimos separados', () => {
  const members = group().members;
  const entries = members.map(member => ({
    projectId: member.projectId, member,
    detail: detail({ colaboradores: [
      { ...detail().colaboradores[0], collaboratorId: 'ana-1' },
      { ...detail().colaboradores[0], collaboratorId: 'ana-2' }
    ] })
  }));
  const people = groupProjectDetails(group(), entries).colaboradores;
  assert.equal(people.length, 2);
  assert.deepEqual(people.map(person => person.collaboratorId), ['ana-1', 'ana-2']);
  assert.ok(people.every(person => person.horasApropriadas === 6));
});

test('grupo soma RDOs assinados e totais apenas das missões com detalhe visível', () => {
  const members = group().members;
  const entries = members.map((member, index) => ({
    projectId: member.projectId, member,
    detail: detail({ rdoSignatures: index ? { signed: 1, total: 4 } : { signed: 2, total: 3 } })
  }));
  assert.deepEqual(groupProjectDetails(group(), entries).rdoSignatures, { signed: 3, total: 7 });
  assert.deepEqual(groupProjectDetails(group(), [entries[0], { ...entries[1], detail: null }]).rdoSignatures,
    { signed: 2, total: 3 });
  assert.deepEqual(groupProjectDetails(group(), entries.map(entry => ({
    ...entry, detail: detail({ rdoSignatures: { signed: 0, total: 0 } })
  }))).rdoSignatures, { signed: 0, total: 0 });
});

test('histórico diário agrupado preserva quantidades físicas de cada missão', () => {
  const grouped = groupProjectDetails(group(), [
    {
      projectId: 'p1', member: group().members[0], detail: detail({
        dailyProgressHistory: [
          { date: '2026-07-01', progressPct: 10, services: [{ serviceType: 'LIMPEZA_QUIMICA', quantities: [{ unit: 'M', realizedQty: 100 }] }] },
          { date: '2026-07-03', progressPct: 30, services: [{ serviceType: 'LIMPEZA_QUIMICA', quantities: [{ unit: 'M', realizedQty: 150 }] }] }
        ]
      })
    },
    {
      projectId: 'p2', member: group().members[1], detail: detail({
        dailyProgressHistory: [
          { date: '2026-07-02', progressPct: 20, services: [{ serviceType: 'FILTRAGEM', quantities: [{ unit: 'L', realizedQty: 20 }] }] }
        ]
      })
    }
  ]);
  assert.deepEqual(grouped.dailyProgressHistory.map(point => point.date), ['2026-07-01', '2026-07-02', '2026-07-03']);
  assert.deepEqual(grouped.dailyProgressHistory[1].services.map(service => [service.serviceType, service.quantities]), [
    ['LIMPEZA_QUIMICA', [{ unit: 'M', realizedQty: 100 }]],
    ['FILTRAGEM', [{ unit: 'L', realizedQty: 20 }]]
  ]);
  assert.deepEqual(grouped.dailyProgressHistory[2].services.map(service => [service.serviceType, service.quantities]), [
    ['LIMPEZA_QUIMICA', [{ unit: 'M', realizedQty: 150 }]],
    ['FILTRAGEM', [{ unit: 'L', realizedQty: 20 }]]
  ]);
});

test('grupo mantém RDOs das duas missões e considera somente a maior jornada por data', () => {
  const first = { id: 'r1', tipo: 'RDO', numero: 7, projetoId: 'p1', projetoCodigo: '1001', horas: 8 };
  const second = { id: 'r2', tipo: 'RDO', numero: 7, projetoId: 'p2', projetoCodigo: '1002', horas: 5 };
  const third = { id: 'r3', tipo: 'RDO', numero: 8, projetoId: 'p2', projetoCodigo: '1002', horas: 2 };
  const result = groupProjectDetails(group(), group().members.map((member, index) => ({
    projectId: member.projectId,
    member,
    detail: detail({ colaboradores: [{
      name: 'Aldo', role: 'Assistente', horas: index ? 7 : 8, horasLancadas: index ? 7 : 8,
      horasApropriadas: null, custo: null,
      horasRelatoriosPorData: index ? [
        { data: '2026-02-18', horas: 5, relatorios: [second] },
        { data: '2026-02-19', horas: 2, relatorios: [third] }
      ] : [{ data: '2026-02-18', horas: 8, relatorios: [first] }]
    }] })
  })));
  const collaborator = result.colaboradores[0];
  assert.equal(collaborator.horas, 10);
  assert.equal(collaborator.horasLancadas, 15);
  assert.equal(collaborator.sobreposicaoHoras, 5);
  assert.equal(collaborator.horasApropriadas, null);
  assert.deepEqual(collaborator.horasRelatoriosPorData, [
    { data: '2026-02-18', horas: 8, relatorios: [first, second] },
    { data: '2026-02-19', horas: 2, relatorios: [third] }
  ]);
});

test('grupo preserva dias de custo sem atividade sem adicioná-los à jornada dos relatórios', () => {
  const member = group().members[0];
  const result = groupProjectDetails(group(), [{ projectId: member.projectId, member, detail: detail({
    colaboradores: [{
      name: 'Ana', role: 'Operador', horas: 0, horasLancadas: 0, horasApropriadas: 8.8,
      horasRelatoriosPorData: [], custo: 100,
      diasApropriados: [{
        data: '2026-09-20', horas: 8.8, horasNormais: 8.8, horasExtras: 0,
        emViagem: false, semAtividade: true, rdos: []
      }]
    }]
  }) }]);
  const person = result.colaboradores[0];
  assert.equal(person.horas, 0);
  assert.equal(person.horasApropriadas, 8.8);
  assert.equal(person.diasApropriados[0].semAtividade, true);
  assert.equal(person.diasApropriados[0].emViagem, false);
  assert.deepEqual(person.horasRelatoriosPorData, []);
});

test('grupo mantém sem valor o colaborador excluído manualmente da estimativa', () => {
  const input = group().members.map(member => ({
    projectId: member.projectId, member,
    detail: detail({ colaboradores: [{
      name: 'Coordenador sem ponto', role: 'Coordenador', horas: 8, horasLancadas: 8,
      horasApropriadas: null, custo: null, custoHora: null,
      custoEstimadoRdo: null, custoHoraEstimadoRdo: null,
      horasRelatoriosPorData: [{ data: '2026-09-02', horas: 8, custoEstimado: null }]
    }] })
  }));
  const collaborator = groupProjectDetails(group(), input).colaboradores[0];
  assert.equal(collaborator.horas, 8);
  assert.equal(collaborator.custo, null);
  assert.equal(collaborator.custoHora, null);
  assert.equal(collaborator.custoEstimadoRdo, null);
  assert.equal(collaborator.custoHoraEstimadoRdo, null);
  assert.equal(collaborator.horasRelatoriosPorData[0].custoEstimado, null);
});

test('estimativa do grupo acompanha a maior jornada por data, sem somar sobreposição', () => {
  const input = group().members.map((member, index) => ({
    projectId: member.projectId, member,
    detail: detail({ colaboradores: [{
      name: 'Ana', role: 'Operador', horasApropriadas: null, custo: null,
      horas: index ? 7 : 8, horasLancadas: index ? 7 : 8,
      horasRelatoriosPorData: index ? [
        { data: '2026-09-02', horas: 5, custoEstimado: 150 },
        { data: '2026-09-04', horas: 2, custoEstimado: 40 }
      ] : [{ data: '2026-09-02', horas: 8, custoEstimado: 160 }]
    }] })
  }));
  for (const details of [input, [...input].reverse()]) {
    const result = groupProjectDetails(group(), details).colaboradores[0];
    assert.equal(result.horas, 10);
    assert.equal(result.custoEstimadoRdo, 200);
    assert.equal(result.custoHoraEstimadoRdo, 20);
  }
  input[0].detail.colaboradores[0].horasApropriadas = 8;
  input[0].detail.colaboradores[0].custo = 250;
  const withPoint = groupProjectDetails(group(), input).colaboradores[0];
  assert.equal(withPoint.custo, 250);
  assert.equal(withPoint.custoEstimadoRdo, null);
});

test('combineRecentDays mantém até 10 dias distintos nos grupos', () => {
  const recentDays = Array.from({ length: 12 }, (_, index) => {
    const day = String(index + 1).padStart(2, '0');
    return {
      date: `2026-08-${day}`,
      status: 'TRABALHADO',
      workedMinutes: 480,
      standbyMinutes: 0
    };
  });

  const result = combineRecentDays([{ detail: { ultimosDias: recentDays } }]);

  assert.equal(result.length, 10);
  assert.equal(result[0].date, '2026-08-03');
  assert.equal(result[9].date, '2026-08-12');
});

test('groupProjectDetails returns one consolidated project detail shape', () => {
  const result = groupProjectDetails(group(), [
    {
      projectId: 'p1',
      member: group().members[0],
      detail: detail({
        code: '1001',
        avancoPct: 25,
        progressHistory: [{ date: '2026-07-01', progressPct: 25 }],
        consumo: { gasto: 40, omie: 30, pago: 20, previstoPagar: 10, estoque: 10, manual: 0, previsto: 100, pct: 40 }
      }),
      plannedScope: {
        services: [{ serviceType: 'FLUSHING', weight: 60, systems: [{ systemType: 'OLEO', quantity: 100, unit: 'L' }] }],
        normalHours: [{ roleName: 'Operador', collaboratorCount: 1, hours: 8 }],
        overtime: []
      }
    },
    {
      projectId: 'p2',
      member: group().members[1],
      detail: detail({
        code: '1002',
        proposalCode: 'PROP-2',
        lastRdoDate: '2026-07-12T00:00:00.000Z',
        avancoPct: 75,
        progressHistory: [
          { date: '2026-07-01', progressPct: 50 },
          { date: '2026-07-08', progressPct: 75 }
        ],
        consumo: { gasto: 160, omie: 120, pago: 80, previstoPagar: 40, estoque: 30, manual: 10, previsto: 300, pct: 53 },
        faturamento: { previsto: 300, realizado: 220, notas: 2 },
        diasCorridos: { elapsed: 6, planned: 20, pct: 30 },
        diasTrabalhados: { worked: 4, planned: 12, pct: 33 },
        maoDeObra: { custo: 30, custoBase: 25, horas: 7, periodStart: '2026-07-02T00:00:00.000Z', periodEnd: '2026-08-01T00:00:00.000Z' },
        maioresGastos: [{ categoria: 'Quimicos', total: 50 }, { categoria: 'Filtros', total: 20 }, { categoria: 'Manual: Cliente pagou direto', total: 10 }],
        manualCosts: [{ id: 'm1', projectId: 'p2', projectCode: '1002', description: 'Cliente pagou direto', amount: 10 }],
        standby: { count: 2, minutes: 90 },
        ultimosDias: [
          { date: '2026-07-09', status: 'STANDBY', workedMinutes: 360, standbyMinutes: 60 },
          { date: '2026-07-12', status: 'PARADO', workedMinutes: 0, standbyMinutes: 480 }
        ],
        colaboradores: [
          {
            name: 'Ana',
            role: 'Operador',
            horas: 7,
            horasLancadas: 7,
            horasApropriadas: 4,
            horasDeslocamento: 2,
            diasApropriados: [
              {
                data: '2026-07-09', horas: 2, horasNormais: 2, horasExtras: 0, emViagem: false,
                rdos: [{ numero: 7, projetoId: 'p2', projetoCodigo: '1002' }]
              },
              { data: '2026-07-10', horas: 2, horasNormais: 1, horasExtras: 1, emViagem: true, rdos: [] }
            ],
            sobreposicaoHoras: 0,
            horasRelatoriosPorData: [
              { data: '2026-07-09', horas: 5 },
              { data: '2026-07-10', horas: 2 }
            ],
            custo: 30,
            custoHora: 7.5,
            custoDeslocamento: 15
          },
          {
            name: 'Bruno',
            role: 'Supervisor',
            horas: 4,
            horasLancadas: 4,
            horasApropriadas: 5,
            horasDeslocamento: 0,
            diasApropriados: [{
              data: '2026-07-10', horas: 5, horasNormais: 5, horasExtras: 0, emViagem: false,
              rdos: [{ numero: 7, projetoId: 'p2', projetoCodigo: '1002' }]
            }],
            sobreposicaoHoras: 0,
            horasRelatoriosPorData: [{ data: '2026-07-10', horas: 4 }],
            custo: 40,
            custoHora: 8,
            custoDeslocamento: null
          }
        ],
        equipamentos: [
          { name: 'Bomba', days: 5, since: '2026-07-07T00:00:00.000Z' },
          { name: 'Filtro', days: 2, since: '2026-07-10T00:00:00.000Z' }
        ],
        footer: {
          mobilizationDate: '2026-07-01T00:00:00.000Z',
          startDate: '2026-07-02T00:00:00.000Z',
          expectedEndDate: '2026-07-22T00:00:00.000Z',
          projectedEndByPace: '2026-07-30T00:00:00.000Z'
        }
      }),
      plannedScope: {
        services: [{ serviceType: 'FLUSHING', weight: 80, systems: [{ systemType: 'OLEO', quantity: 50, unit: 'L' }] }],
        normalHours: [{ roleName: 'Operador', collaboratorCount: 2, hours: 12 }],
        overtime: [{ roleName: 'Supervisor', collaboratorCount: 1, hours: 4 }]
      }
    }
  ]);

  assert.equal(result.group.id, 'g1');
  assert.equal(result.header.code, '1001 + 1002');
  assert.equal(result.header.name, group().name);
  assert.equal(result.header.clientName, 'Cliente A');
  assert.equal(result.header.proposalCode, 'PROP-1 + PROP-2');
  assert.deepEqual(result.group.members.map(member => member.progressPct), [25, 75]);
  assert.equal(result.header.lastRdoDate, '2026-07-12T00:00:00.000Z');
  assert.deepEqual(result.diasCorridos, { elapsed: 10, planned: 30, pct: 33 });
  // Membros sem origem dos dias úteis (respostas antigas) não inventam uma fonte para o grupo.
  assert.deepEqual(result.diasTrabalhados, { worked: 7, planned: 20, pct: 35, plannedSource: null });
  assert.equal(result.consumo.gasto, 200);
  assert.equal(result.consumo.manual, 10);
  assert.equal(result.consumo.previsto, 400);
  assert.equal(result.faturamento.previsto, 420);
  assert.equal(result.faturamento.realizado, 300);
  assert.equal(result.faturamento.notas, 3);
  assert.equal(result.maoDeObra.custo, 50);
  assert.equal(result.avancoMethod, 'GROUP_WEIGHTED');
  assert.equal(result.avancoPct, 62.5);
  assert.deepEqual(result.progressHistory, [
    { date: '2026-07-01', progressPct: 43.8 },
    { date: '2026-07-08', progressPct: 62.5 }
  ]);
  assert.deepEqual(result.maioresGastos, [
    { categoria: 'Quimicos', total: 80 },
    { categoria: 'Filtros', total: 20 },
    { categoria: 'Manual: Cliente pagou direto', total: 10 }
  ]);
  assert.deepEqual(result.manualCosts, [{ id: 'm1', projectId: 'p2', projectCode: '1002', description: 'Cliente pagou direto', amount: 10 }]);
  assert.deepEqual(result.standby, { count: 3, minutes: 150 });
  assert.deepEqual(result.internalStandby, { count: 0, minutes: 0 });
  assert.deepEqual(result.ultimosDias, [
    { date: '2026-07-09', status: 'STANDBY', workedMinutes: 840, standbyMinutes: 60, internalStandbyMinutes: 0 },
    { date: '2026-07-12', status: 'PARADO', workedMinutes: 0, standbyMinutes: 480, internalStandbyMinutes: 0 }
  ]);
  assert.deepEqual(result.colaboradores.map(item => ({
    name: item.name,
    horasSemSobreposicao: item.horas,
    horasLancadas: item.horasLancadas,
    horasApropriadas: item.horasApropriadas,
    horasDeslocamento: item.horasDeslocamento,
    sobreposicaoHoras: item.sobreposicaoHoras,
    custo: item.custo,
    custoDeslocamento: item.custoDeslocamento
  })), [
    { name: 'Ana', horasSemSobreposicao: 7, horasLancadas: 12, horasApropriadas: 7, horasDeslocamento: 3, sobreposicaoHoras: 5, custo: 50, custoDeslocamento: 21 },
    { name: 'Bruno', horasSemSobreposicao: 4, horasLancadas: 4, horasApropriadas: 5, horasDeslocamento: 0, sobreposicaoHoras: 0, custo: 40, custoDeslocamento: null }
  ]);
  assert.equal(result.colaboradores[0].custoHora, 50 / 7);
  assert.deepEqual(result.colaboradores[0].diasApropriados, [
    {
      data: '2026-07-09',
      horas: 5,
      horasNormais: 5,
      horasExtras: 0,
      emViagem: true,
      rdos: [
        { numero: 4, projetoId: 'p1', projetoCodigo: '1001' },
        { numero: 7, projetoId: 'p2', projetoCodigo: '1002' }
      ]
    },
    { data: '2026-07-10', horas: 2, horasNormais: 1, horasExtras: 1, emViagem: true, rdos: [] }
  ]);
  assert.deepEqual(result.equipamentos.map(item => [item.name, item.days]), [['Bomba', 5], ['Filtro', 2]]);
  assert.equal(result.plannedScope.services[0].weight, 70);
  assert.equal(result.plannedScope.services[0].systems[0].quantity, 150);
  assert.deepEqual(result.plannedScope.normalHours, [{ jobRoleId: null, roleName: 'Operador', collaboratorCount: 3, hours: 20 }]);
  assert.deepEqual(result.plannedScope.overtime, [{ jobRoleId: null, roleName: 'Supervisor', collaboratorCount: 1, hours: 4 }]);
  assert.equal(result.footer.startDate, '2026-07-01T00:00:00.000Z');
  assert.equal(result.footer.expectedEndDate, '2026-07-22T00:00:00.000Z');
});

test('groupProjectDetails exposes each mission progress for completed schedule highlighting', () => {
  const g = group();
  const result = groupProjectDetails(g, g.members.map((member, index) => ({
    projectId: member.projectId,
    member,
    detail: detail({ avancoPct: index === 0 ? 100 : 99.9 }),
    progress: { hasScope: false, progressPct: index === 0 ? 100 : 99.9, progressMethod: 'RDO', services: [] }
  })));

  assert.deepEqual(result.group.members.map(member => member.progressPct), [100, 99.9]);
});

test('groupProjectDetails compares grouped client by CNPJ and recalculates physical scope progress', () => {
  const g = group();
  g.members[0].project.clientName = 'Cliente Matriz';
  g.members[1].project.clientName = 'Cliente Obra';

  const result = groupProjectDetails(g, [
    {
      projectId: 'p1',
      member: g.members[0],
      detail: detail({ code: '1001', clientName: 'Cliente Matriz', clientCnpj: '11222333000144', avancoPct: 55 }),
      plannedScope: null,
      progress: {
        hasScope: true,
        progressPct: 55,
        progressMethod: 'RDO',
        services: [{
          serviceType: 'FLUSHING',
          weight: 100,
          executionPct: 55,
          systems: [{ systemType: 'OLEO', unit: 'L', plannedQty: 100, realizedQty: 55, pct: 55 }]
        }]
      }
    },
    {
      projectId: 'p2',
      member: g.members[1],
      detail: detail({ code: '1002', clientName: 'Cliente Obra', clientCnpj: '11222333000144', avancoPct: 75 }),
      plannedScope: null,
      progress: {
        hasScope: true,
        progressPct: 75,
        progressMethod: 'RDO',
        services: [{
          serviceType: 'FLUSHING',
          weight: 100,
          executionPct: 75,
          systems: [{ systemType: 'OLEO', unit: 'L', plannedQty: 300, realizedQty: 225, pct: 75 }]
        }]
      }
    }
  ]);

  assert.equal(result.header.clientName, 'Cliente Matriz');
  assert.equal(result.avancoMethod, 'GROUP_SCOPE');
  assert.equal(result.avancoPct, 70);
});

test('grupo entrega avanço por equipamento em unidades junto ao escopo em metros', () => {
  const g = group();
  const units = {
    serviceType: 'LIMPEZA_QUIMICA', weight: 1, executionPct: 40,
    systems: [{ projectSystemId: 's1', equipment: 'Bomba de alimentação', systemName: 'Circuito A',
      systemType: 'SISTEMA', unit: null, plannedQty: 5, realizedQty: 2, pct: 40 }]
  };
  const meters = {
    serviceType: 'LIMPEZA_QUIMICA', weight: 1, executionPct: 50,
    systems: [{ systemType: 'TUBULACAO', unit: 'M', plannedQty: 100, realizedQty: 50, pct: 50 }]
  };
  const result = groupProjectDetails(g, [
    { projectId: 'p1', member: g.members[0], detail: detail(), progress: {
      hasScope: true, progressPct: 40, services: [units], scopeGroups: [{ scopeName: 'Unidades', services: [units] }]
    } },
    { projectId: 'p2', member: g.members[1], detail: detail(), progress: {
      hasScope: true, progressPct: 50, services: [meters], scopeGroups: [{ scopeName: 'Tubulação', services: [meters] }]
    } }
  ]);

  assert.deepEqual(result.progressBreakdown.scopeGroups.map(scope => scope.scopeName), ['Unidades', 'Tubulação']);
  assert.deepEqual(result.progressBreakdown.services[0].systems.map(system => [system.equipment, system.realizedQty, system.plannedQty, system.pct]), [
    ['Bomba de alimentação', 2, 5, 40],
    [undefined, 50, 100, 50]
  ]);
});

test('grouped planned scope preserves the umbrella name instead of merging equal service types across scopes', () => {
  const g = group();
  const result = groupProjectDetails(g, g.members.map((member, index) => ({
    projectId: member.projectId, member, detail: detail({ code: member.project.code }),
    plannedScope: { services: [{ scopeName: index === 0 ? 'Principal' : 'Adicional', serviceType: 'LIMPEZA_QUIMICA', weight: 100,
      systems: [{ systemType: 'TUBULACAO', unit: 'M', quantity: 100 }] }], normalHours: [], overtime: [] }
  })));
  assert.deepEqual(result.plannedScope.services.map(service => service.scopeName), ['Principal', 'Adicional']);
  assert.deepEqual(result.plannedScope.services.map(service => service.systems[0].quantity), [100, 100]);
});


test('detalhe do grupo soma dias úteis e parados sem usar só os últimos dias', () => {
  const result = groupProjectDetails(group(), group().members.map((member, index) => ({
    projectId: member.projectId, member,
    detail: { ...detail(), businessDays: index ? 10 : 7, stoppedDays: index ? 3 : 1 }
  })));
  assert.equal(result.businessDays, 17);
  assert.equal(result.stoppedDays, 4);
});

test('progress-only group preserves manual weighting without cost or billing response fields', () => {
  const entries = [20, 80].map((value, index) => ({
    projectId: `p${index}`, progress: { hasScope: false, progressPct: value, services: [] },
    detail: { avancoPct: value, progressRevision: `r${index}`,
      consumo: { previsto: (index + 1) * 100, previstoIntegral: 1000 }, faturamento: { previsto: '2000' },
      progressHistory: [{ date: '2026-10-01', progressPct: value }],
      dailyProgressHistory: [{ date: '2026-10-01', progressPct: value, services: [] }] }
  }));
  const expected = groupProgressProjection(entries, { includeRevision: true });
  const projected = entries.map(entry => {
    const { consumo, faturamento, ...progressDetail } = entry.detail;
    return { ...entry, detail: progressDetail, dashboardRow: {
      plannedTotalCost: String(consumo.previsto), fullPlannedTotalCost: consumo.previstoIntegral, salePrice: faturamento.previsto
    } };
  });
  assert.deepEqual(groupProgressProjection(projected, { includeRevision: true }), expected);
  assert.equal(expected.avancoPct, 60);
});

test('grupo respeita avanço manual forçado mesmo com metas e medições no projeto', () => {
  const entries = [60, 20].map((value, index) => ({
    projectId: `p${index}`, detail: { avancoPct: value },
    progress: { hasScope: true, progressPct: value, progressMethod: index === 0 ? 'MANUAL' : 'RDO',
      services: [{ serviceType: 'LIMPEZA_QUIMICA', weight: 100, systems: [{ systemType: 'TUBULACAO', unit: 'M', plannedQty: 100, realizedQty: 20 }] }] }
  }));
  const result = groupProgressProjection(entries, { progressMode: 'current' });
  assert.equal(result.avancoPct, 40);
  assert.equal(result.avancoMethod, 'GROUP_WEIGHTED');
  assert.equal(result.progressBreakdown.progressPct, 40);
  assert.equal(result.progressBreakdown.services[0].executionPct, 20, 'as medições continuam disponíveis');
});
